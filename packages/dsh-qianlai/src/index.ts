import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

import {
  asksSeveralFacts,
  buildCriticalApprovalReason,
  canonical,
  onboardingCardQuestion,
  questionDetail,
  questionResult,
  toLosslessJson,
} from './approval-summary.js'
import { checkArgs } from './args.js'
import { checkOnboardingBookOpen, CompanyOnboarding } from './company-onboarding.js'
import { createDiagnosticLogger, extractSafeToolMeta } from './diagnostics.js'
import { registerMaterialArchive } from './material-archive.js'
import { triageDocumentText } from './material-triage.js'
import { companyTaxDraftAccess, registerCompanyOnboarding, type OnboardingHostServices, type OnboardingSessions } from './onboarding-rpc.js'
import { loadPack } from './pack.js'
import { hasFullAccess, type PermissionPresets } from './permissions.js'
import { refuse } from './period.js'
import { buildStagePrompt } from './prompt-context.js'
import {
  createPdfReferences,
  type PdfReferenceApproval as Approval,
  type PdfReferenceEvent,
  type PdfReferenceExecution as Execution,
  type PdfReferenceFileSystem,
  type PdfReferenceSession,
} from './referenced-pdf.js'
import { REPORT_TITLES } from './report-export.js'
import { registerCompanyReport, reportSessionAccess, type ReportSessionQuery } from './report-rpc.js'
import { BookStore } from './store.js'
import { registerTaxOnboarding } from './tax-onboarding.js'
import {
  registerAllMoneycomeTools,
  type QuestionTurnState,
  type RecentReportState,
  type UserQuestionAnswer,
  type UserQuestions,
} from './tool-catalog.js'
import type { MaterialSource, UploadResult } from './uploads.js'
import { isIntroductionSession, isWechatSession } from './wechat/control.js'
import { compactWechatWorkResult } from './wechat/work-privacy.js'
import { checkMatterPosting, WORK_OPERATIONS } from './work-progress.js'
import { registerWorkbench } from './workbench-rpc.js'

/**
 * DSH 插件入口。
 *
 * 不 import 任何 `@deepseek-ai/*` 运行时包：以 `link:` 装进 DSH 时这些包解析不到。
 * 工具直接以 JSON Schema 定义交给 `ctx.tools.register`。
 */
export const inject = ['tools']

export interface Config {
  /** 账本文件。省略时放在 `$DSH_HOME/moneycome/book.sqlite`。 */
  readonly bookPath?: string
  /**
   * `ui`：宿主层入口，提供张姐界面、建档和报表服务。
   * 省略时是张姐会话里的工具。
   */
  readonly mode?: 'tools' | 'ui'
}

interface ToolDefinition {
  readonly name: string
  readonly description: string
  readonly parameters: object
  readonly output: { schema: object; render: (args: unknown, value: unknown) => ({ type: 'text'; text: string } | { type: 'image'; attachment: unknown })[] }
  execute(args: Record<string, unknown>, exec?: Execution): Promise<unknown>
}

const CRITICAL_WRITES = new Set([
  'moneycome_open_book', 'moneycome_set_opening_balances', 'moneycome_record_entry',
  'moneycome_void_voucher', 'moneycome_reverse_voucher', 'moneycome_close_period',
])

/** 严格只读的同步工具集合：走 WAL 非阻塞 BEGIN DEFERRED 只读快照事务，不抢写锁。 */
const READ_ONLY_TOOLS = new Set([
  'moneycome_book_status',
  'moneycome_read_balances',
  'moneycome_read_profit',
  'moneycome_financial_statements',
  'moneycome_list_vouchers',
  'moneycome_posting_guide',
  'moneycome_upcoming',
  'moneycome_quarter_filing_prep',
  'moneycome_closing_check',
  'moneycome_unrecorded_statement_lines',
  'moneycome_work_progress',
  'moneycome_material_archive',
  'moneycome_company_report',
  'moneycome_export_review_pack',
])

const POST_ENTRY = '确认记账'
const DEFER_ENTRY = '暂缓记账'
const NON_POSTING_KEYS = new Set(['preview', 'requestApproval', 'workMatterRevision'])

interface Context {
  effect(fn: () => () => void): void
  inject?(dependencies: string[], fn: (scope: Context) => void): void
  on?(event: 'session/event', listener: (session: PdfReferenceSession, event: PdfReferenceEvent) => void): () => void
  tools: {
    register(tool: ToolDefinition): () => void
    guard?(check: (execution: { name: string; callId?: string; agent?: Execution['agent']; arguments?: { questions?: unknown } }) => string | undefined): () => void
  }
  get?(name: string): unknown
}

interface SystemPromptContext {
  context(contribution: {
    name: string
    order: number
    required: true
    interpolate: false
    text(input: { agent?: Execution['agent'] }): string
  }): () => void
}

/** bigint 不能直接进 JSON；工具结果里的金额都已格式化成字符串，这里只兜底。 */
const renderJson = (_args: unknown, value: unknown) => [
  { type: 'text' as const, text: JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) },
]

const renderUpload = (args: unknown, value: unknown) => {
  const { imageAttachments = [], ...text } = value as UploadResult & { imageAttachments?: unknown[] }
  return [...renderJson(args, text), ...imageAttachments.map(attachment => ({ type: 'image' as const, attachment }))]
}

export function dshHome(): string {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

export function defaultBookPath(): string {
  return join(dshHome(), 'moneycome', 'book.sqlite')
}

export function apply(ctx: Context, config: Config = {}): void {
  if (config.mode === 'ui') {
    ctx.inject?.(['connection', 'sessionController'], scope => {
      const connection = scope.get?.('connection') as Parameters<typeof registerTaxOnboarding>[0] | undefined
      if (connection) scope.effect(() => {
        const store = new BookStore(config.bookPath ?? defaultBookPath())
        const onboarding = new CompanyOnboarding(store)
        const sessions = reportSessionAccess(
          scope.get?.('sessionController') as Partial<OnboardingSessions> | undefined,
          scope.get?.('sessionQuery') as ReportSessionQuery | undefined,
        )
        const services = (): OnboardingHostServices => ({
          llm: scope.get?.('llm') as OnboardingHostServices['llm'],
          attachments: scope.get?.('attachments') as OnboardingHostServices['attachments'],
          agentDefaultModel: scope.get?.('agentDefaultModel') as OnboardingHostServices['agentDefaultModel'],
          ocr: { cacheDir: join(dshHome(), 'qianlai-ocr') },
        })
        const pack = loadPack()
        const stopCompany = registerCompanyOnboarding(connection, onboarding, sessions, services)
        const stopReport = registerCompanyReport(connection, store, pack, sessions)
        const stopArchive = registerMaterialArchive(connection, store, sessions)
        const stopWorkbench = registerWorkbench(connection, store, pack, sessions, undefined, services)
        const stopTax = registerTaxOnboarding(connection, dshHome(), companyTaxDraftAccess(onboarding, sessions), services)
        return () => { stopTax(); stopWorkbench(); stopArchive(); stopReport(); stopCompany(); store.close() }
      })
    })
    return
  }

  ctx.effect(() => {
    const pack = loadPack()
    const resolvedBookPath = config.bookPath ?? defaultBookPath()
    const store = new BookStore(resolvedBookPath)
    const diagnostics = createDiagnosticLogger(resolvedBookPath)
    const entryQuestions = new Map<string, { receiptKey: string; argsHash: string }>()
    const pdfReferences = createPdfReferences(() => ctx.get?.('fs') as PdfReferenceFileSystem | undefined)
    const questionTurns = new WeakMap<PdfReferenceSession, QuestionTurnState>()
    const onboarding = new CompanyOnboarding(store)
    const recentReports = new WeakMap<PdfReferenceSession, RecentReportState>()

    const stopObserving = ctx.on?.('session/event', (session, event) => {
      pdfReferences.observe(session, event)
      if (event.type === 'turn/start') questionTurns.set(session, { guiding: false })
      if (event.type === 'turn/end') questionTurns.delete(session)
      if (event.type === 'tool/result') {
        const turn = questionTurns.get(session)
        if (!turn?.questionCallId || turn.question !== 'waiting') return
        const result = questionResult(event.data, turn.questionCallId)
        if (!result) return
        delete turn.questionCallId
        if (result === 'answered') delete turn.question
        else turn.question = 'unanswered'
      }
    })

    const systemPrompt = ctx.get?.('systemPrompt') as Partial<SystemPromptContext> | undefined
    const stopStagePrompt = systemPrompt?.context?.({
      name: 'moneycome-workflow:stage-guide',
      order: 319,
      required: true,
      interpolate: false,
      text({ agent }) {
        return buildStagePrompt(store, onboarding, agent?.session.id)
      },
    })
    const stopReportPrompt = systemPrompt?.context?.({
      name: 'moneycome-report:saved-state',
      order: 321,
      required: true,
      interpolate: false,
      text({ agent }) {
        const recent = agent && recentReports.get(agent.session)
        if (!recent || recent.company !== JSON.stringify(store.company())) return ''
        const saved = store.reportArtifacts(recent.periodKey, recent.kind)[0]
        const prefix = `本会话最近查看的 ${recent.periodKey}「${REPORT_TITLES[recent.kind]}」当前保存状态。只用于这个月份和种类，优先于聊天里的预览状态。`
        if (!saved) return prefix + '本次查询未找到已生成的 XLSX。'
        const summary = saved.fingerprint === recent.preview?.fingerprint
          ? `该版本的文件内容摘要。${recent.preview.description}`
          : '现有预览摘要无法核实这份已保存文件的内容。'
        return prefix + `已生成第 ${saved.version} 版，文件名 ${saved.fileName}。` + summary +
          '需要提供下载时，用 moneycome_company_report 的 list 显示报表卡和对应版本的下载按钮。文件名用纯文本。'
      },
    })
    const stopOnboardingPrompt = systemPrompt?.context?.({
      name: 'moneycome-onboarding:entry-state',
      order: 320,
      required: true,
      interpolate: false,
      text({ agent }) {
        const sessionId = agent?.session.id
        if (!sessionId || isIntroductionSession(sessionId)) return ''
        const entry = onboarding.entryState()
        if (!entry) return ''
        const wechat = isWechatSession(sessionId)
        if (entry === 'deferred' && !wechat)
          return '老板已经暂缓建档。照常回应当前的话，等他主动表示要办建档再用 moneycome_onboarding 的 start 恢复。'
        if (wechat)
          return '企业档案还未完成。先简短回应老板发来的内容，涉及本公司的账务时引导到桌面或网页的钱来张姐对话继续建档。'
        return (entry === 'continue' ? '企业已有未完成的建档草稿。' : '这家公司还未开始建档。') +
          '先简短回应老板这次发来的内容。能直接回答的先回答。有账务或材料就接住原来的事，建档后从原对话续办。' +
          '回复末尾自然带到建档的当前一步，界面会在正文后提供开始或继续入口。先回应再引导，不靠固定口令。' +
          '未实际打开表单时，请说可以开始或继续，别声称已经显示了表单。明确选择开始、继续、暂缓或提交当前资料时，用建档工具处理实际决定。'
      },
    })

    const currentGuide = (sessionId: string) => {
      if (!onboarding.hasGuide(sessionId) || onboarding.entryState() === 'deferred') return
      const result = onboarding.guide(sessionId, 'continue')
      if (result.accepted && 'card' in result) return result.card
    }

    const stopQuestionGuard = ctx.tools.guard?.((execution) => {
      if (execution.name !== 'ask_user_question') return
      const questions: unknown[] = Array.isArray(execution.arguments?.questions) ? execution.arguments.questions : []
      const session = execution.agent?.session
      const turn = session && questionTurns.get(session)
      if (turn?.profileCard) return '本轮已经提供企业档案更正卡，请等老板在卡片上保存当前项目。'
      if (session && entryQuestions.has(session.id)) return '当前凭证确认正在等待选择，请先完成这张卡。'

      if (session && (turn?.guiding || onboardingCardQuestion.test(JSON.stringify(questions)))) {
        const card = currentGuide(session.id)
        if (card) return '请用下方钱来建档表单完成当前步骤。当前建档卡：' + JSON.stringify(card)
      }

      if (turn?.question === 'waiting') return '本轮已提出一个待答问题。请等当前控件提交，再确认下一项。'
      if (turn?.question === 'unanswered') return '刚才的控件没有收到有效答复。请把这项保留待确认。'
      const question = (questions[0] as { question?: unknown } | null | undefined)?.question
      if (questions.length > 1 || (typeof question === 'string' && asksSeveralFacts(question)))
        return '每次只确认一个事实，请只问当前阻塞的一项。'
      if (turn && typeof question === 'string' && question.trim()) {
        turn.question = 'waiting'
        if (execution.callId) turn.questionCallId = execution.callId
      }
    })

    let disposed = false

    const attachPageImages = async ({ images = [], ...result }: UploadResult, page: number, signal?: AbortSignal): Promise<UploadResult> => {
      const attachments = ctx.get?.('attachments') as { saveImage(input: { data: Uint8Array; mediaType: string; name: string }): Promise<unknown> } | undefined
      if (images.length && !attachments) return refuse('IMAGE_SERVICE_UNAVAILABLE', '当前宿主未提供图片读取能力，无法完整读取 PDF，请在完整 DSH 中重试。没有导入或记账。')
      let imageAttachments: unknown[]
      try {
        imageAttachments = await Promise.all(images.map(image => attachments!.saveImage({ data: Buffer.from(image.data, 'base64'), mediaType: image.mediaType, name: `PDF 第 ${page} 页` })))
      } catch {
        return refuse('IMAGE_ATTACHMENT_FAILED', '这页图片未能打开，请重新发送这份材料。')
      }
      if (disposed || signal?.aborted) return refuse('TOOL_CANCELLED', '读取已取消，没有导入或记账。')
      return { ...result, imageAttachments }
    }

    const rememberMaterial = (company: string, source: MaterialSource | undefined, result: UploadResult, signal?: AbortSignal): UploadResult => {
      if (disposed || signal?.aborted) return refuse('TOOL_CANCELLED', '读取已取消，没有导入或记账。')
      if (!source || result.code === 'POSITION_INVALID') return result
      return store.transaction(() => {
        if (JSON.stringify(store.company()) !== company)
          return refuse('BOOK_CHANGED', '读取期间账本已切换，请核对当前公司后重新读取材料。没有导入或记账。')
        if (!store.company()) return result
        const code = typeof result.code === 'string' ? result.code : null
        const material = store.saveWorkMaterial(source.fingerprint, source.name, result.accepted ? 'read' : 'failed', code)
        store.saveWorkMaterialOriginal(material.id, source.bytes)
        const triageSource = [
          typeof result.text === 'string' ? result.text.trim() : '',
          typeof result.ocrText === 'string' ? result.ocrText.trim() : '',
        ].filter(Boolean).join('\n')
        const triage = result.accepted && triageSource
          ? triageDocumentText(source.name, triageSource, store.company()?.name)
          : undefined
        return { ...result, material, ...(triage ? { triage } : {}) }
      })
    }

    const tool = (
      name: string,
      description: string,
      properties: Record<string, object>,
      required: readonly string[],
      run: (args: Record<string, unknown>, signal?: AbortSignal, execution?: Execution) => unknown,
      asynchronous = false,
    ) => {
      const parameters = { type: 'object', properties, required }
      return ctx.tools.register({
        name,
        description,
        parameters,
        output: { schema: { type: 'object' }, render: asynchronous ? renderUpload : renderJson },
        async execute(raw, exec) {
          const startedAt = Date.now()
          const sessionId = exec?.agent?.session.id
          const channel: 'desktop' | 'wechat' = sessionId && (isWechatSession(sessionId) || isIntroductionSession(sessionId)) ? 'wechat' : 'desktop'
          let txMode: 'read' | 'write' | 'async' = asynchronous ? 'async' : 'write'
          const logOutcome = (output: unknown) => {
            const obj = output && typeof output === 'object' && !Array.isArray(output) ? output as Record<string, unknown> : undefined
            const ok = obj?.accepted !== false
            const code = !ok && typeof obj?.code === 'string' ? obj.code : undefined
            const meta = extractSafeToolMeta(output)
            diagnostics.record({
              kind: name === 'moneycome_read_upload' || name === 'moneycome_read_referenced_pdf' ? 'upload' : 'tool',
              name,
              ok,
              ...(code ? { code } : {}),
              durationMs: Date.now() - startedAt,
              txMode,
              channel,
              ...(meta ? { meta } : {}),
            })
            return output
          }
          const { args, problems } = checkArgs(parameters, raw)
          if (problems.length) return logOutcome(refuse('ARGUMENT_INVALID', `参数不对：${problems.join('；')}。按工具说明改好再调。`))
          try {
            if (disposed) return logOutcome(refuse('TOOL_CANCELLED', '插件已停止，没有改动账本。'))
            if (exec?.signal.aborted) return logOutcome(refuse('TOOL_CANCELLED', '操作已取消，没有改动账本。'))
            if (isIntroductionSession(exec?.agent?.session.id) && (WORK_OPERATIONS.has(name) || name === 'moneycome_save_work_note' || (name === 'moneycome_wechat' && args.action !== 'status')))
              return logOutcome(refuse('INTRODUCTION_READ_ONLY', '本轮只整理微信接入后的业务摘要，不执行或批准账务操作。请等老板明确提出后再办理。'))
            if (asynchronous) return logOutcome(toLosslessJson(await run(args, exec?.signal, exec)))
            const entryPreview = name === 'moneycome_record_entry' && args.preview === true
            const confirmEntry = name === 'moneycome_record_entry' && args.requestApproval === true
            if (entryPreview && confirmEntry) return logOutcome(refuse('ENTRY_MODE_CONFLICT', '请分别选择只看预演或发起正式记账确认。'))
            const tracksMatter = name === 'moneycome_record_entry' && (args.workMatterId !== undefined || args.workMatterRevision !== undefined)
            const postingHash = tracksMatter
              ? createHash('sha256').update(canonical(Object.fromEntries(Object.entries(args).filter(([key]) => !NON_POSTING_KEYS.has(key))))).digest('hex')
              : ''
            const matterConflict = () => tracksMatter ? checkMatterPosting(store, args, postingHash) : undefined
            const critical = CRITICAL_WRITES.has(name) && !entryPreview
            const openingConflict = () => name === 'moneycome_open_book'
              ? checkOnboardingBookOpen(store, String(args.companyName ?? ''), typeof args.taxId === 'string' ? args.taxId : undefined)
              : undefined
            let receiptKey: string | undefined
            let argsHash = ''
            let approvedRevision: string | undefined
            const previous = () => {
              const saved = receiptKey ? store.toolReceipt(receiptKey) : undefined
              if (!saved) return undefined
              return saved.operation === name && saved.argsHash === argsHash
                ? matterConflict() ?? saved.result
                : refuse('CALL_ID_CONFLICT', '同一次宿主调用的参数已变化，不能重复执行。请重新核对并取得新的确认。')
            }
            if (critical) {
              const agent = exec?.agent
              if (!agent?.session.id || !exec?.callId)
                return logOutcome(refuse('APPROVAL_UNAVAILABLE', '当前宿主无法确认这项账务操作，没有改动账本。请使用支持批准交互的 DSH 会话。'))
              const { session } = agent
              receiptKey = createHash('sha256').update(JSON.stringify([session.id, exec.callId])).digest('hex')
              argsHash = createHash('sha256').update(canonical(args)).digest('hex')
              const cached = previous()
              if (cached !== undefined) return logOutcome(cached)
              const pendingEntry = entryQuestions.get(session.id)
              if (pendingEntry?.receiptKey === receiptKey && pendingEntry.argsHash !== argsHash)
                return logOutcome(refuse('CALL_ID_CONFLICT', '同一次确认的参数已变化。这次没有记账。'))
              if (pendingEntry && name === 'moneycome_record_entry')
                return logOutcome(refuse('ENTRY_CONFIRMATION_PENDING', '当前凭证的确认卡正在等待选择。'))
              const decision = questionTurns.get(session)
              if (name === 'moneycome_record_entry' && (decision?.question || decision?.profileCard))
                return logOutcome(refuse('ENTRY_DECISION_PENDING', '当前资料还待确认。这笔凭证仍待记。'))
              const conflict = openingConflict()
              if (conflict) return logOutcome(conflict)
              const matterResult = matterConflict()
              if (matterResult) return logOutcome(matterResult)
              if (tracksMatter && !confirmEntry)
                return logOutcome(refuse('WORK_MATTER_CONFIRMATION_REQUIRED', '续办记账需要展示本笔资料并取得本轮确认。'))
              const presets = ctx.get?.('permissionPresets') as PermissionPresets | undefined
              const wechat = isWechatSession(session.id)
              const fullAccess = hasFullAccess(session, presets)
              const entryQuestion = confirmEntry && fullAccess && !wechat
              if (confirmEntry || wechat || !fullAccess) {
                const approval = ctx.get?.('approval') as Approval | undefined
                if (!entryQuestion && !approval?.request)
                  return logOutcome(refuse('APPROVAL_UNAVAILABLE', '当前宿主无法确认这项账务操作，没有改动账本。请使用支持批准交互的 DSH 会话。'))
                approvedRevision = store.approvalRevision()
                const prepared = buildCriticalApprovalReason(store, pack, name, args, entryQuestion, new Date())
                if (!prepared.accepted) return logOutcome(prepared)
                const { reason } = prepared
                if (entryQuestion) {
                  const unavailable = () => refuse('ENTRY_CONFIRMATION_UNAVAILABLE', '当前未能显示记账确认卡。这笔凭证仍待记。')
                  const userQuestions = ctx.get?.('userQuestions') as UserQuestions | undefined
                  if (!userQuestions?.ask) return logOutcome(unavailable())
                  entryQuestions.set(session.id, { receiptKey, argsHash })
                  let result: Awaited<ReturnType<UserQuestions['ask']>> | undefined
                  try {
                    result = await userQuestions.ask({ agent, signal: exec.signal, questions: [{
                      id: receiptKey,
                      header: '凭证确认',
                      question: '这笔凭证要现在记账吗？',
                      detail: prepared.detail ?? questionDetail(reason),
                      options: [
                        { label: POST_ENTRY, description: '正式生成本月记账凭证并同步更新右侧工作台' },
                        { label: DEFER_ENTRY, description: '暂不入账，留在对话中继续核对' },
                      ],
                    }] })
                  } catch {
                    // A closed or disconnected question is never a positive decision.
                  } finally {
                    entryQuestions.delete(session.id)
                  }
                  if (disposed || exec.signal.aborted) return logOutcome(refuse('TOOL_CANCELLED', '操作已取消，没有改动账本。'))
                  if (!result) return logOutcome(unavailable())
                  const answer = Array.isArray(result.answers) && result.answers.length === 1 ? result.answers[0] as UserQuestionAnswer : undefined
                  if (answer?.id !== receiptKey || !Array.isArray(answer.selected) || answer.selected.length !== 1
                    || answer.selected[0] !== POST_ENTRY || answer.custom !== undefined)
                    return logOutcome(refuse('ENTRY_CONFIRMATION_DEFERRED', '这笔凭证仍待记。'))
                  if (!hasFullAccess(session, presets) || isWechatSession(session.id))
                    return logOutcome(refuse('ENTRY_PERMISSION_CHANGED', '确认期间会话权限已变化。这笔凭证仍待记，需按当前会话权限重新核对。'))
                } else if (approval) {
                  const outcome = await approval.request({ agent, toolName: name, callId: exec.callId, reason, signal: exec.signal })
                  if (disposed || exec.signal.aborted) return logOutcome(refuse('TOOL_CANCELLED', '操作已取消，没有改动账本。'))
                  if (outcome !== 'allowed-once') return logOutcome(refuse('APPROVAL_REQUIRED', '本次账务操作未获得宿主批准，没有改动账本。', { outcome }))
                }
              }
            }

            // 纯读工具走 WAL 非阻塞只读快照事务（BEGIN DEFERRED）；写操作放进 BEGIN IMMEDIATE 写事务，消除跨连接写锁争抢。
            const isReadOnly = READ_ONLY_TOOLS.has(name) && !critical && !WORK_OPERATIONS.has(name) && !tracksMatter && !receiptKey
            txMode = isReadOnly ? 'read' : 'write'
            const runInTransaction = isReadOnly
              ? store.readTransaction.bind(store)
              : store.transaction.bind(store)
            return logOutcome(runInTransaction(() => {
              if (critical) {
                const cached = previous()
                if (cached !== undefined) return cached
                if (approvedRevision !== undefined && approvedRevision !== store.approvalRevision())
                  return refuse('BOOK_CHANGED', '等待确认期间账本已变化，请重新核对并确认。没有执行这项操作。')
              }
              const conflict = openingConflict()
              if (conflict) return conflict
              const matterResult = matterConflict()
              if (matterResult) return matterResult
              const result = run(args, exec?.signal, exec)
              if (tracksMatter && !entryPreview && (result as { accepted?: boolean })?.accepted === true) {
                const voucherNo = (result as { voucherNo?: unknown }).voucherNo
                if (typeof voucherNo !== 'string') throw new Error('正式记账缺少凭证回执')
                store.finishWorkMatter(args.workMatterId as number, args.workMatterRevision as number, voucherNo, postingHash)
              }
              if (WORK_OPERATIONS.has(name) && (result as { accepted?: boolean })?.accepted === true)
                store.recordWork(name, args, result)
              if (receiptKey && (result as { accepted?: boolean })?.accepted === true)
                store.saveToolReceipt(receiptKey, name, argsHash, result)
              if (sessionId && (isWechatSession(sessionId) || isIntroductionSession(sessionId)))
                return toLosslessJson(compactWechatWorkResult(name, result))
              return toLosslessJson(result)
            }))
          } catch (error) {
            // 出错时整个事务回滚，账本保持调用前的样子。
            return logOutcome(refuse('TOOL_FAILED', '这一步没做成，账本没有改动。可以稍后再试一次；还不行就照实告诉老板。', {
              error: error instanceof Error ? error.message : String(error),
            }))
          }
        },
      })
    }

    const disposers = registerAllMoneycomeTools({
      tool,
      store,
      pack,
      onboarding,
      resolvedBookPath,
      dshHome,
      getService: name => ctx.get?.(name),
      entryQuestions,
      questionTurns,
      recentReports,
      pdfReferences,
      currentGuide,
      attachPageImages,
      rememberMaterial,
      isDisposed: () => disposed,
    })

    return () => {
      disposed = true
      stopObserving?.()
      stopQuestionGuard?.()
      stopReportPrompt?.()
      stopStagePrompt?.()
      stopOnboardingPrompt?.()
      for (const dispose of disposers) dispose()
      store.close()
    }
  })
}
