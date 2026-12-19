import { prepareOpenBook, prepareOpeningBalances, type OpeningBalanceInput } from './book.js'
import { prepareClosePeriod } from './closing.js'
import { prepareReverseVoucher, prepareVoidVoucher, recordEntry, type RecordEntryInput } from './entries.js'
import type { LoadedPack } from './pack.js'
import type { Refusal } from './period.js'
import { balanceTransferItems } from './reports.js'
import type { BookStore } from './store.js'

/** 宿主通过 Markdown 组件渲染原生确认详情，需对标点转义保留原样。 */
export const questionDetail = (text: string): string =>
  text.split('\n').map(line => line.replace(/[!-/:-@\x5b-\x60{-~]/g, '\\$&')).join('  \n')

/** 仅转义用户自由文本里的 Markdown 语法字符，用于嵌入结构化确认卡表格或引用块。 */
export const escapeMarkdownInline = (text: string): string =>
  cleanLine(text).replace(/[\\`*_[\]<>|]/g, '\\$&')

/** 为确认卡金额补千分位逗号（如 36000.00 -> 36,000.00）。 */
export function formatApprovalAmount(raw: unknown): string {
  const str = cleanLine(raw)
  const m = str.match(/^([+-]?)(\d[\d,]*)(\.\d+)?$/)
  if (!m) return str
  const [, sign = '', intPart = '', decPart = ''] = m
  return `${sign}${intPart.replace(/,/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${decPart}`
}

/** 构造带标题引用和要点列表的结构化 Markdown 确认详情（防注入转义所有用户字段）。 */
export function buildStructuredCardDetail(
  headline: string,
  items: readonly string[],
  footer?: string,
): string {
  const safeHeadline = escapeMarkdownInline(headline)
  const safeItems = items
    .map(item => escapeMarkdownInline(item))
    .filter(Boolean)
    .map(item => `- ${item}`)
  const parts = [`> **${safeHeadline}**`]
  if (safeItems.length) parts.push(safeItems.join('\n'))
  if (footer) parts.push(`*${escapeMarkdownInline(footer)}*`)
  return parts.join('\n\n')
}

/** 稳定键序序列化，用于将宿主审批回执精确绑定到当次规范化参数。 */
export const canonical = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item)

/**
 * DSH 运行时会校验工具返回值必须为 lossless JSON（对象不能含值为 undefined 的键、bigint 或 NaN/Infinity）。
 * 统一清理所有工具返回结构，保留 `imageAttachments` 原宿主附件句柄不动。
 */
export function toLosslessJson(value: unknown, preserveKey = ''): unknown {
  if (preserveKey === 'imageAttachments' && Array.isArray(value)) return value
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number' && !Number.isFinite(value)) return null
  if (Array.isArray(value)) return value.map(item => (item === undefined ? null : toLosslessJson(item)))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined) continue
    out[key] = toLosslessJson(item, key)
  }
  return out
}

export const onboardingCardQuestion = new RegExp([
  '建档|重新核对(?:企业)?(?:情况|资料)|企业(?:全称|名称|实际开展)|统一社会信用代码|成立日期',
  '纳税人(?:身份|类型|资格|状态)|税务(?:登记的?)?状态|主管税务机关|企业所得税征收方式|会计制度',
  '实际经营|以上都没有|银行账户情况|银行账号|开户(?:行|日期)',
  '(?:旧账|代账公司).{0,25}(?:做到|记到|哪[个一]?月)|起账月份?|开始记账的月份|发薪(?:安排|日)|社保情况',
].join('|'), 'u')

export function asksSeveralFacts(question: string): boolean {
  const marks = question.match(/[?？]/gu)?.length ?? 0
  const items = question.match(/(?:^|\n)\s*(?:[-*]|[1-9]\d*[、.)）])\s*\S/gu)?.length ?? 0
  return marks > 1 || items > 1
}

export function questionResult(data: unknown, callId: string): 'answered' | 'unanswered' | undefined {
  const message = (data as { message?: {
    source?: { kind?: string; callId?: string }; toolCallId?: string; isError?: boolean
    content?: { type?: string; text?: string }[]
  } } | undefined)?.message
  if (message?.source?.kind !== 'tool' || (message.source.callId ?? message.toolCallId) !== callId) return undefined
  const part = message.content?.[0]
  if (message.isError || part?.type !== 'text' || typeof part.text !== 'string') return 'unanswered'
  try {
    const result = JSON.parse(part.text) as { answers?: { selected?: unknown; custom?: unknown }[] }
    if (!Array.isArray(result?.answers) || result.answers.length !== 1) return 'unanswered'
    const answer = result.answers[0]
    if ((Array.isArray(answer?.selected) && answer.selected.some(value => typeof value === 'string' && value.trim())) ||
      (typeof answer?.custom === 'string' && answer.custom.trim())) return 'answered'
  } catch { /* Only an actual native answer releases the pending question. */ }
  return 'unanswered'
}

const cleanLine = (value: unknown) => String(value ?? '').replace(/[\s\u202a-\u202e\u2066-\u2069]+/g, ' ').trim()
const formatMonth = (monthKey: string) => {
  const [year, month] = monthKey.split('-')
  return `${year} 年 ${Number(month)} 月`
}

export interface CriticalQuestionPrompt {
  readonly header: string
  readonly question: string
  readonly confirmLabel: string
  readonly confirmDescription: string
  readonly deferLabel: string
  readonly deferDescription: string
  readonly pendingCode: string
  readonly pendingMessage: string
  readonly decisionPendingCode: string
  readonly decisionPendingMessage: string
  readonly unavailableCode: string
  readonly unavailableMessage: string
  readonly deferredCode: string
  readonly deferredMessage: string
  readonly permissionChangedCode: string
  readonly permissionChangedMessage: string
}

const CRITICAL_QUESTION_PROMPTS: Readonly<Record<string, CriticalQuestionPrompt>> = {
  moneycome_record_entry: {
    header: '凭证确认',
    question: '这笔凭证要现在记账吗？',
    confirmLabel: '确认记账',
    confirmDescription: '正式生成本月记账凭证并同步更新右侧工作台',
    deferLabel: '暂缓记账',
    deferDescription: '暂不入账，留在对话中继续核对',
    pendingCode: 'ENTRY_CONFIRMATION_PENDING',
    pendingMessage: '当前凭证的确认卡正在等待选择。',
    decisionPendingCode: 'ENTRY_DECISION_PENDING',
    decisionPendingMessage: '当前资料还待确认。这笔凭证仍待记。',
    unavailableCode: 'ENTRY_CONFIRMATION_UNAVAILABLE',
    unavailableMessage: '当前未能显示记账确认卡。这笔凭证仍待记。',
    deferredCode: 'ENTRY_CONFIRMATION_DEFERRED',
    deferredMessage: '这笔凭证仍待记。',
    permissionChangedCode: 'ENTRY_PERMISSION_CHANGED',
    permissionChangedMessage: '确认期间会话权限已变化。这笔凭证仍待记，需按当前会话权限重新核对。',
  },
  moneycome_open_book: {
    header: '开账确认',
    question: '确认现在建立企业正式账本吗？',
    confirmLabel: '确认开账',
    confirmDescription: '建立企业正式账本（若当前为样本账将清空替换）',
    deferLabel: '暂缓开账',
    deferDescription: '暂不建账，保持当前账本不变',
    pendingCode: 'APPROVAL_PENDING',
    pendingMessage: '当前有一项账务确认卡正在等待选择。',
    decisionPendingCode: 'APPROVAL_DECISION_PENDING',
    decisionPendingMessage: '当前资料还待确认，暂未执行开账操作。',
    unavailableCode: 'APPROVAL_UNAVAILABLE',
    unavailableMessage: '当前未能显示开账确认卡，没有改动账本。',
    deferredCode: 'APPROVAL_REQUIRED',
    deferredMessage: '本次开账未获得确认，账本保持不变。',
    permissionChangedCode: 'APPROVAL_PERMISSION_CHANGED',
    permissionChangedMessage: '确认期间会话权限已变化，未执行开账，请重新核对。',
  },
  moneycome_set_opening_balances: {
    header: '期初余额确认',
    question: '确认保存这组期初余额吗？',
    confirmLabel: '确认保存期初',
    confirmDescription: '将借贷平衡的期初余额写入起账月',
    deferLabel: '暂缓保存',
    deferDescription: '暂不写入，继续核对期初余额',
    pendingCode: 'APPROVAL_PENDING',
    pendingMessage: '当前有一项账务确认卡正在等待选择。',
    decisionPendingCode: 'APPROVAL_DECISION_PENDING',
    decisionPendingMessage: '当前资料还待确认，暂未写入期初余额。',
    unavailableCode: 'APPROVAL_UNAVAILABLE',
    unavailableMessage: '当前未能显示期初余额确认卡，没有改动账本。',
    deferredCode: 'APPROVAL_REQUIRED',
    deferredMessage: '本次期初余额未获得确认，账本保持不变。',
    permissionChangedCode: 'APPROVAL_PERMISSION_CHANGED',
    permissionChangedMessage: '确认期间会话权限已变化，未写入期初余额，请重新核对。',
  },
  moneycome_void_voucher: {
    header: '作废凭证确认',
    question: '确认作废这张凭证吗？',
    confirmLabel: '确认作废',
    confirmDescription: '作废该未结月凭证并释放关联发票和银行流水',
    deferLabel: '暂缓作废',
    deferDescription: '保留原凭证有效，暂不作废',
    pendingCode: 'APPROVAL_PENDING',
    pendingMessage: '当前有一项账务确认卡正在等待选择。',
    decisionPendingCode: 'APPROVAL_DECISION_PENDING',
    decisionPendingMessage: '当前资料还待确认，暂未作废凭证。',
    unavailableCode: 'APPROVAL_UNAVAILABLE',
    unavailableMessage: '当前未能显示作废确认卡，凭证保持有效。',
    deferredCode: 'APPROVAL_REQUIRED',
    deferredMessage: '本次作废未获得确认，凭证保持有效。',
    permissionChangedCode: 'APPROVAL_PERMISSION_CHANGED',
    permissionChangedMessage: '确认期间会话权限已变化，未作废凭证，请重新核对。',
  },
  moneycome_reverse_voucher: {
    header: '冲销凭证确认',
    question: '确认在未结月份生成反向冲销凭证吗？',
    confirmLabel: '确认冲销',
    confirmDescription: '在指定未结月生成反向冲销凭证（不改动已结月）',
    deferLabel: '暂缓冲销',
    deferDescription: '暂不生成冲销凭证，账本保持不变',
    pendingCode: 'APPROVAL_PENDING',
    pendingMessage: '当前有一项账务确认卡正在等待选择。',
    decisionPendingCode: 'APPROVAL_DECISION_PENDING',
    decisionPendingMessage: '当前资料还待确认，暂未生成冲销凭证。',
    unavailableCode: 'APPROVAL_UNAVAILABLE',
    unavailableMessage: '当前未能显示冲销确认卡，账本保持不变。',
    deferredCode: 'APPROVAL_REQUIRED',
    deferredMessage: '本次冲销未获得确认，账本保持不变。',
    permissionChangedCode: 'APPROVAL_PERMISSION_CHANGED',
    permissionChangedMessage: '确认期间会话权限已变化，未执行冲销，请重新核对。',
  },
  moneycome_close_period: {
    header: '月末结账确认',
    question: '确认执行本期损益结转并锁月吗？',
    confirmLabel: '确认结账锁月',
    confirmDescription: '执行损益结转并锁定本月，锁月后不可反结账',
    deferLabel: '暂缓结账',
    deferDescription: '本月保持未结账状态，继续核对',
    pendingCode: 'APPROVAL_PENDING',
    pendingMessage: '当前有一项账务确认卡正在等待选择。',
    decisionPendingCode: 'APPROVAL_DECISION_PENDING',
    decisionPendingMessage: '当前资料还待确认，暂未结账锁月。',
    unavailableCode: 'APPROVAL_UNAVAILABLE',
    unavailableMessage: '当前未能显示结账确认卡，本月保持未结账。',
    deferredCode: 'APPROVAL_REQUIRED',
    deferredMessage: '本次结账未获得确认，本月保持未结账。',
    permissionChangedCode: 'APPROVAL_PERMISSION_CHANGED',
    permissionChangedMessage: '确认期间会话权限已变化，未执行结账，请重新核对。',
  },
}

const DEFAULT_QUESTION_PROMPT: CriticalQuestionPrompt = {
  header: '账务确认',
  question: '确认执行这项账务操作吗？',
  confirmLabel: '确认执行',
  confirmDescription: '确认并写入本机账本',
  deferLabel: '暂缓执行',
  deferDescription: '暂不改动账本，继续核对',
  pendingCode: 'APPROVAL_PENDING',
  pendingMessage: '当前有一项账务确认卡正在等待选择。',
  decisionPendingCode: 'APPROVAL_DECISION_PENDING',
  decisionPendingMessage: '当前资料还待确认，暂未执行该操作。',
  unavailableCode: 'APPROVAL_UNAVAILABLE',
  unavailableMessage: '当前未能显示账务确认卡，没有改动账本。',
  deferredCode: 'APPROVAL_REQUIRED',
  deferredMessage: '本次账务操作未获得确认，没有改动账本。',
  permissionChangedCode: 'APPROVAL_PERMISSION_CHANGED',
  permissionChangedMessage: '确认期间会话权限已变化，未执行本次操作，请重新核对。',
}

export function criticalQuestionPrompt(name: string): CriticalQuestionPrompt {
  return CRITICAL_QUESTION_PROMPTS[name] ?? DEFAULT_QUESTION_PROMPT
}

/**
 * 为 6 类高危写账操作预演并生成面向老板的中文业务影响审批摘要；
 * 前置校验不通过时直接返回对应 Refusal，避免无效弹出审批卡。
 */
export function buildCriticalApprovalReason(
  store: BookStore,
  pack: LoadedPack,
  name: string,
  args: Record<string, unknown>,
  useQuestionCard: boolean,
  now: Date,
): { readonly accepted: true; readonly reason: string; readonly detail?: string } | Refusal {
  const transferKinds = balanceTransferItems(pack.payload).map((item) => item.itemId)
  const book = store.company()?.name ?? '未开账'

  if (name === 'moneycome_record_entry') {
    const preview = recordEntry(store, pack, { ...args, preview: true } as unknown as RecordEntryInput, now)
    if (!preview.accepted) return preview
    const reason = [
      `账本：${cleanLine(book)}`,
      '操作：正式记账',
      `日期：${cleanLine(args.date)}`,
      `摘要：${cleanLine(args.summary)}`,
      '',
      '本次分录',
      ...preview.legs.map(leg => `${leg.side}\u3000${cleanLine(leg.subjectName)}（${leg.subjectCode}）\u3000${leg.amount} 元`),
      ...(args.invoiceNumber ? [`发票号码：${cleanLine(args.invoiceNumber)}`] : []),
      ...(Array.isArray(args.statementLineIds) && args.statementLineIds.length ? [`关联流水：${args.statementLineIds.length} 笔`] : []),
      '',
      useQuestionCard ? '确认后将生成本笔凭证。' : '允许一次后将正式生成凭证。拒绝或取消时，本次操作不入账。',
    ].join('\n')
    const extras: string[] = []
    if (args.invoiceNumber) extras.push(`发票号码 \`${escapeMarkdownInline(String(args.invoiceNumber))}\``)
    if (Array.isArray(args.statementLineIds) && args.statementLineIds.length) extras.push(`关联银行流水 **${args.statementLineIds.length} 笔**`)
    const detail = useQuestionCard
      ? [
          `> **${escapeMarkdownInline(String(args.date ?? ''))} · 正式记账** · ${escapeMarkdownInline(book)}`,
          `> 摘要：**${escapeMarkdownInline(String(args.summary ?? ''))}**`,
          '',
          '| 方向 | 会计科目 | 金额（元） |',
          '| :---: | :--- | ---: |',
          ...preview.legs.map(leg =>
            `| **${leg.side}** | ${escapeMarkdownInline(leg.subjectName)} \`${escapeMarkdownInline(leg.subjectCode)}\` | **${formatApprovalAmount(leg.amount)}** |`),
          ...(extras.length ? ['', extras.join(' · ')] : []),
          '',
          '*确认后将生成本笔凭证。*',
        ].join('\n')
      : undefined
    return { accepted: true, reason, ...(detail ? { detail } : {}) }
  }

  if (name === 'moneycome_set_opening_balances') {
    const preview = prepareOpeningBalances(store, pack, args.balances as OpeningBalanceInput[])
    if (!preview.accepted) return preview
    const { accountingStartMonth, balances, debitTotal, creditTotal } = preview.summary
    const actionTail = useQuestionCard
      ? (preview.replacesExisting ? '确认后将整体替换已录入的期初余额。' : '确认后将上述期初余额保存到账本。')
      : (preview.replacesExisting ? '选择「允许一次」后，本次结果将整体替换已录入的期初余额。' : '选择「允许一次」后，将上述期初余额保存到账本。')
    const detail = useQuestionCard
      ? buildStructuredCardDetail(
          `${formatMonth(accountingStartMonth)} · 期初余额录入 · ${preview.companyName}`,
          balances.length
            ? [
                ...balances.map(item => `${item.subjectName}（${item.subjectCode}）${item.side}方 ${formatApprovalAmount(item.balance)} 元`),
                `借方合计 ${formatApprovalAmount(debitTotal)} 元，贷方合计 ${formatApprovalAmount(creditTotal)} 元，其余科目按 0 元录入`,
              ]
            : ['各科目的期初余额均按 0 元录入'],
          actionTail,
        )
      : undefined
    return {
      accepted: true,
      reason: [
        '录入期初余额。',
        `账本为「${cleanLine(preview.companyName)}」。`,
        `起账月份为 ${formatMonth(accountingStartMonth)}。`,
        ...(balances.length ? [
          ...balances.map(item => `${cleanLine(item.subjectName)}（${item.subjectCode}）${item.side}方余额为 ${item.balance} 元。`),
          `借方合计 ${debitTotal} 元，贷方合计 ${creditTotal} 元。其余科目按 0 元录入。`,
        ] : ['各科目的期初余额按 0 元录入。']),
        actionTail,
      ].join('\n'),
      ...(detail ? { detail } : {}),
    }
  }

  if (name === 'moneycome_open_book') {
    const preview = prepareOpenBook(store, {
      companyName: String(args.companyName ?? ''),
      ...(typeof args.taxId === 'string' ? { taxId: args.taxId } : {}),
      accountingStartMonth: String(args.accountingStartMonth ?? ''),
      ...(args.replaceSampleBook === true ? { replaceSampleBook: true } : {}),
    })
    if (!preview.accepted) return preview
    const actionTail = useQuestionCard
      ? (preview.replacesSampleBook
          ? `确认后将清空当前样本账并建立「${cleanLine(preview.companyName)}」的正式账本，样本账数据不会保留。`
          : `确认后将建立「${cleanLine(preview.companyName)}」的正式账本。`)
      : (preview.replacesSampleBook
          ? `允许一次后将清空当前样本账并建立「${cleanLine(preview.companyName)}」的正式账本，样本账数据不会保留。拒绝或取消时，账本保持不变。`
          : `允许一次后将建立「${cleanLine(preview.companyName)}」的正式账本。拒绝或取消时，不创建账本。`)
    const detail = useQuestionCard
      ? buildStructuredCardDetail(
          preview.replacesSampleBook ? '替换样本账并建立企业账本' : '建立企业正式账本',
          [
            `企业全称：${preview.companyName}`,
            ...(preview.taxId ? [`纳税人识别号：${preview.taxId}`] : []),
            `起账月份：${formatMonth(preview.accountingStartMonth)}`,
            ...(preview.previousSampleName ? [`原样本账：${preview.previousSampleName}`] : []),
          ],
          actionTail,
        )
      : undefined
    return {
      accepted: true,
      reason: [
        preview.replacesSampleBook ? '操作：替换样本账并建立企业账本' : '操作：建立企业账本',
        `企业：${cleanLine(preview.companyName)}`,
        ...(preview.taxId ? [`纳税人识别号：${cleanLine(preview.taxId)}`] : []),
        `起账月份：${formatMonth(preview.accountingStartMonth)}`,
        ...(preview.previousSampleName ? [`原样本账：${cleanLine(preview.previousSampleName)}`] : []),
        '',
        actionTail,
      ].join('\n'),
      ...(detail ? { detail } : {}),
    }
  }

  if (name === 'moneycome_void_voucher') {
    const preview = prepareVoidVoucher(store, transferKinds, {
      voucherNo: String(args.voucherNo ?? ''),
      reason: String(args.reason ?? ''),
    })
    if (!preview.accepted) return preview
    const actionTail = useQuestionCard
      ? '确认后将作废该凭证，凭证号不再复用。'
      : '允许一次后将作废该凭证，凭证号不再复用。拒绝或取消时，凭证保持有效。'
    const detail = useQuestionCard
      ? buildStructuredCardDetail(
          `${formatMonth(preview.periodKey)} · 作废凭证 ${preview.voucher.voucherNo} · ${preview.companyName}`,
          [
            `原日期与摘要：${preview.voucher.voucherDate} · ${preview.voucher.summary}`,
            `作废原因：${preview.reason}`,
            ...preview.legs.map(leg => `${leg.side} ${leg.subjectName}（${leg.subjectCode}）${formatApprovalAmount(leg.amount)} 元`),
            ...(preview.linkedInvoiceNumber ? [`解除发票 ${preview.linkedInvoiceNumber} 关联，可重新记账`] : []),
            ...(preview.linkedStatementLineCount > 0 ? [`解除 ${preview.linkedStatementLineCount} 笔银行流水关联`] : []),
          ],
          actionTail,
        )
      : undefined
    return {
      accepted: true,
      reason: [
        `账本：${cleanLine(preview.companyName)}`,
        '操作：作废凭证',
        `账期：${formatMonth(preview.periodKey)}`,
        `凭证号：${cleanLine(preview.voucher.voucherNo)}`,
        `原日期：${cleanLine(preview.voucher.voucherDate)}`,
        `原摘要：${cleanLine(preview.voucher.summary)}`,
        `作废原因：${cleanLine(preview.reason)}`,
        '',
        '原凭证分录',
        ...preview.legs.map(leg => `${leg.side}\u3000${cleanLine(leg.subjectName)}（${leg.subjectCode}）\u3000${leg.amount} 元`),
        ...(preview.linkedInvoiceNumber ? [`关联释放：将解除发票 ${cleanLine(preview.linkedInvoiceNumber)} 的入账关联，可重新记账。`] : []),
        ...(preview.linkedStatementLineCount > 0 ? [`关联释放：将解除 ${preview.linkedStatementLineCount} 笔银行流水的入账关联，需重新核对记账。`] : []),
        '',
        actionTail,
      ].join('\n'),
      ...(detail ? { detail } : {}),
    }
  }

  if (name === 'moneycome_reverse_voucher') {
    const preview = prepareReverseVoucher(store, pack, transferKinds, {
      voucherNo: String(args.voucherNo ?? ''),
      date: String(args.date ?? ''),
      reason: String(args.reason ?? ''),
      ...(typeof args.intent === 'string' ? { intent: args.intent } : {}),
      ...(typeof args.replacementPeriod === 'string' ? { replacementPeriod: args.replacementPeriod } : {}),
    }, now)
    if (!preview.accepted) return preview
    const intentLine = preview.intent === 'cancel'
      ? '整笔撤销（无需补记）'
      : preview.intent === 'correct' && preview.replacementPeriod
        ? `冲销后补记（计划在 ${formatMonth(preview.replacementPeriod)} 补记更正凭证）`
        : '待后续确认是否补记'
    const actionTail = useQuestionCard
      ? `确认后将在 ${formatMonth(preview.periodKey)} 生成反向冲销凭证，不改动已结账月份；仅冲销账面记录，不退税、不退款、不作废发票。`
      : `允许一次后将在 ${formatMonth(preview.periodKey)} 生成反向冲销凭证，不改动已结账月份，但会影响冲销当月的损益或科目余额；仅冲销账面记录，不退税、不退款、不作废发票。拒绝或取消时，账本保持不变。`
    const detail = useQuestionCard
      ? buildStructuredCardDetail(
          `${formatMonth(preview.periodKey)} · 冲销已结账凭证 ${preview.original.voucherNo} · ${preview.companyName}`,
          [
            `原凭证：${preview.original.voucherDate}（${formatMonth(preview.originalPeriod)}已结账）· ${preview.original.summary}`,
            `冲销日期：${preview.date} · 原因：${preview.reason}`,
            `后续处理：${intentLine}`,
            ...preview.legs.map(leg => `${leg.side} ${leg.subjectName}（${leg.subjectCode}）${formatApprovalAmount(leg.amount)} 元`),
          ],
          actionTail,
        )
      : undefined
    return {
      accepted: true,
      reason: [
        `账本：${cleanLine(preview.companyName)}`,
        '操作：冲销已结账月份凭证',
        `原凭证：${cleanLine(preview.original.voucherNo)}（${cleanLine(preview.original.voucherDate)}，${formatMonth(preview.originalPeriod)}已结账）`,
        `原摘要：${cleanLine(preview.original.summary)}`,
        `冲销日期：${cleanLine(preview.date)}（记入 ${formatMonth(preview.periodKey)}）`,
        `冲销原因：${cleanLine(preview.reason)}`,
        `后续处理：${intentLine}`,
        '',
        '本次冲销分录',
        ...preview.legs.map(leg => `${leg.side}\u3000${cleanLine(leg.subjectName)}（${leg.subjectCode}）\u3000${leg.amount} 元`),
        '',
        actionTail,
      ].join('\n'),
      ...(detail ? { detail } : {}),
    }
  }

  if (name === 'moneycome_close_period') {
    const preview = prepareClosePeriod(store, pack, String(args.periodKey ?? ''), now)
    if (!preview.accepted) return preview
    const actionTail = useQuestionCard
      ? `确认后将执行本期损益结转并锁定 ${formatMonth(preview.periodKey)}；锁月后不能在该月新增或作废凭证，后续差错须在未结月份冲销处理。`
      : `允许一次后将执行本期损益结转并锁定 ${formatMonth(preview.periodKey)}；锁月后不能在该月新增、作废凭证、补凭据或导入流水，后续差错须在未结月份冲销处理。拒绝或取消时，本月保持未结账。`
    const detail = useQuestionCard
      ? buildStructuredCardDetail(
          `${formatMonth(preview.periodKey)} · 月末结账并锁月 · ${preview.companyName}`,
          [
            `本期有效凭证：${preview.voucherCount} 张`,
            ...(preview.profit
              ? [`本期利润摘要：营业收入 ${formatApprovalAmount(preview.profit.revenue)} 元，费用 ${formatApprovalAmount(preview.profit.expense)} 元，净利润 ${formatApprovalAmount(preview.profit.profit)} 元`]
              : []),
            ...(preview.transferItems.length ? [`自动结转：${preview.transferItems.join('、')}`] : []),
          ],
          actionTail,
        )
      : undefined
    return {
      accepted: true,
      reason: [
        `账本：${cleanLine(preview.companyName)}`,
        '操作：月末结账并锁月',
        `结账月份：${formatMonth(preview.periodKey)}`,
        `本期凭证：${preview.voucherCount} 张`,
        ...(preview.profit ? [
          `本期利润摘要：营业收入 ${preview.profit.revenue} 元，费用 ${preview.profit.expense} 元，净利润 ${preview.profit.profit} 元`,
        ] : []),
        ...(preview.transferItems.length ? [`自动结转：${preview.transferItems.map(cleanLine).join('、')}`] : []),
        '',
        actionTail,
      ].join('\n'),
      ...(detail ? { detail } : {}),
    }
  }

  return {
    accepted: true,
    reason: `账本：${book}\n操作：${name}\n参数：${canonical(args)}\n只批准本次操作；拒绝或取消不会执行。`,
  }
}
