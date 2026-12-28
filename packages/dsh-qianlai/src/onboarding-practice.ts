/**
 * 钱来张姐 · 新手演练（X/6）持久化与真活自动点亮引擎（左对话直驱 + 右工作台看进度）。
 *
 * 6 项演练构成：
 * - 1 项「公司资金流向图」（sankey）
 * - 5 项「日常财税业务体验」（invoice / vat / report / payroll / missing）
 *
 * 铁律：
 * 1. 通过 store.recordWork 轻量落盘（零 SQLite 表结构迁移），示范演练绝不污染正式凭证/流水/余额表；
 * 2. 只要老板在左对话完成了对应的真实业务（发过票、核过税、出过报表、算过工资或暂不发薪、关联过流水/补过凭据），
 *    对应演练项自动点亮，绝不强迫真账用户重复做假练习。
 */
import { effectiveCompanyFacts } from './company-onboarding.js'
import { TAX_WORK_EVENT } from './deadlines.js'
import { payrollAndSocialEventKinds } from './pack-meta.js'
import type { LoadedPack } from './pack.js'
import type { BookStore } from './store.js'
import { TAX_FILING_CHECK_EVENT } from './tax-filing-guide.js'

export const PRACTICE_WORK_EVENT = 'local-work:onboarding-practice'

export const PRACTICE_TASK_IDS = ['sankey', 'invoice', 'vat', 'report', 'payroll', 'missing'] as const
export type PracticeTaskId = (typeof PRACTICE_TASK_IDS)[number]
export type DailyPracticeTaskId = Exclude<PracticeTaskId, 'sankey'>

export const DAILY_PRACTICE_TASK_IDS: readonly DailyPracticeTaskId[] = [
  'invoice',
  'vat',
  'report',
  'payroll',
  'missing',
]

export interface OnboardingPracticeState {
  readonly completedIds: readonly PracticeTaskId[]
  readonly completedCount: number
  readonly totalCount: 6
  readonly dailyCompletedCount: number
  readonly dailyTotalCount: 5
  readonly allDone: boolean
  readonly sankeySkipped: boolean
  readonly guideDismissed: boolean
  readonly hasRealVouchers?: boolean
  readonly hasRealBusinessData?: boolean
}

export function isPracticeTaskId(value: unknown): value is PracticeTaskId {
  return typeof value === 'string' && (PRACTICE_TASK_IDS as readonly string[]).includes(value)
}

export function readOnboardingPractice(
  store: BookStore,
  options: {
    readonly hasRealVouchers?: boolean
    readonly activePeriod?: string
    readonly hasPayroll?: boolean
    readonly pack?: LoadedPack
  } = {},
): OnboardingPracticeState {
  const done = new Set<PracticeTaskId>()
  let sankeySkipped = false
  let guideDismissed = false

  // 1. 显式点选演练、跳过步骤或永久跳过新手引导的落盘记录
  for (const event of store.workEventsByOperation(PRACTICE_WORK_EVENT)) {
    if (event.request.action === 'complete') {
      const taskId = event.request.taskId
      if (isPracticeTaskId(taskId)) done.add(taskId)
    } else if (event.request.action === 'skip-sankey') {
      sankeySkipped = true
    } else if (event.request.action === 'dismiss-guide') {
      guideDismissed = true
    }
  }

  // 2. 真活自动点亮：在左侧真实对话做过对应业务即自动达标
  const postedPeriods = store.postedPeriods()
  const hasRealVouchers = options.hasRealVouchers ?? postedPeriods.length > 0
  if (hasRealVouchers) {
    done.add('sankey')
  }

  if (!done.has('invoice')) {
    if (store.hasInvoices()) done.add('invoice')
  }

  if (!done.has('vat')) {
    const hasVatWork = store.workEventsByOperation(TAX_WORK_EVENT).some(ev => {
      const kind = ev.request.kind
      return kind === 'vat' || kind === undefined
    })
    const hasTaxCheck = store.workEventsByOperation(TAX_FILING_CHECK_EVENT, { limit: 1 }).length > 0
    if (hasVatWork || hasTaxCheck) done.add('vat')
  }

  if (!done.has('report')) {
    const periodsToCheck = new Set<string>(postedPeriods)
    if (options.activePeriod) periodsToCheck.add(options.activePeriod)
    for (const p of periodsToCheck) {
      if (store.reportArtifacts(p, 'financial').length > 0) {
        done.add('report')
        break
      }
    }
  }

  if (!done.has('payroll')) {
    if (options.hasPayroll === false) {
      done.add('payroll')
    } else if (store.workEventsByOperation('local-work:payroll-draft', { limit: 1 }).length > 0) {
      done.add('payroll')
    } else if (options.pack && postedPeriods.length > 0) {
      const kinds = payrollAndSocialEventKinds(options.pack.payload)
      const payrollKinds = new Set([...kinds.payrollPaid, ...kinds.payrollAccrual])
      for (const p of postedPeriods) {
        if (store.vouchers({ periodKey: p }).some(v => payrollKinds.has(v.eventKind))) {
          done.add('payroll')
          break
        }
      }
    }
  }

  if (!done.has('missing')) {
    const hasLinkedLine = store.hasLinkedStatementLines()
    const hasEvidenceEvent = store.workEventsByOperation('moneycome_add_evidence', { limit: 1 }).length > 0
    if (hasLinkedLine || hasEvidenceEvent) done.add('missing')
  }

  const completedIds = PRACTICE_TASK_IDS.filter(id => done.has(id))
  const dailyCompletedCount = DAILY_PRACTICE_TASK_IDS.filter(id => done.has(id)).length
  const allDone = completedIds.length === PRACTICE_TASK_IDS.length
  const hasRealBusinessData =
    hasRealVouchers ||
    store.recentWorkMaterials().length > 0 ||
    store.hasStatementLines() ||
    store.hasInvoices() ||
    store.pendingWorkMatters().length > 0 ||
    store.workEventsByOperation('local-work:payroll-draft', { limit: 1 }).length > 0
  return {
    completedIds,
    completedCount: completedIds.length,
    totalCount: 6,
    dailyCompletedCount,
    dailyTotalCount: 5,
    allDone,
    sankeySkipped,
    guideDismissed: guideDismissed || allDone || hasRealBusinessData,
    hasRealVouchers,
    hasRealBusinessData,
  }
}

export function completeOnboardingPracticeTask(
  store: BookStore,
  taskId: PracticeTaskId,
  now: Date = new Date(),
  options: { readonly activePeriod?: string; readonly pack?: LoadedPack } = {},
): { readonly accepted: true; readonly taskId: PracticeTaskId; readonly practice: OnboardingPracticeState } {
  const practice = store.transaction(() => {
    const facts = effectiveCompanyFacts(store)
    const readOpts = {
      hasRealVouchers: store.postedPeriods().length > 0,
      hasPayroll: facts['entity.has_payroll'] !== 'no',
      ...(options.activePeriod ? { activePeriod: options.activePeriod } : {}),
      ...(options.pack ? { pack: options.pack } : {}),
    }
    const existing = readOnboardingPractice(store, readOpts)
    if (!existing.completedIds.includes(taskId)) {
      store.recordWork(
        PRACTICE_WORK_EVENT,
        { action: 'complete', taskId },
        { completedAt: now.toISOString() },
        now,
      )
    }
    return readOnboardingPractice(store, readOpts)
  })
  return { accepted: true, taskId, practice }
}

export function skipOnboardingSankeyStep(
  store: BookStore,
  now: Date = new Date(),
  options: { readonly activePeriod?: string; readonly pack?: LoadedPack } = {},
): { readonly accepted: true; readonly practice: OnboardingPracticeState } {
  const practice = store.transaction(() => {
    const facts = effectiveCompanyFacts(store)
    const readOpts = {
      hasRealVouchers: store.postedPeriods().length > 0,
      hasPayroll: facts['entity.has_payroll'] !== 'no',
      ...(options.activePeriod ? { activePeriod: options.activePeriod } : {}),
      ...(options.pack ? { pack: options.pack } : {}),
    }
    const existing = readOnboardingPractice(store, readOpts)
    if (!existing.sankeySkipped) {
      store.recordWork(
        PRACTICE_WORK_EVENT,
        { action: 'skip-sankey' },
        { skippedAt: now.toISOString() },
        now,
      )
    }
    return readOnboardingPractice(store, readOpts)
  })
  return { accepted: true, practice }
}

export function dismissOnboardingPracticeGuide(
  store: BookStore,
  now: Date = new Date(),
  options: { readonly activePeriod?: string; readonly pack?: LoadedPack } = {},
): { readonly accepted: true; readonly practice: OnboardingPracticeState } {
  const practice = store.transaction(() => {
    const facts = effectiveCompanyFacts(store)
    const readOpts = {
      hasRealVouchers: store.postedPeriods().length > 0,
      hasPayroll: facts['entity.has_payroll'] !== 'no',
      ...(options.activePeriod ? { activePeriod: options.activePeriod } : {}),
      ...(options.pack ? { pack: options.pack } : {}),
    }
    const existing = readOnboardingPractice(store, readOpts)
    if (!existing.guideDismissed) {
      store.recordWork(
        PRACTICE_WORK_EVENT,
        { action: 'dismiss-guide' },
        { dismissedAt: now.toISOString() },
        now,
      )
    }
    return readOnboardingPractice(store, readOpts)
  })
  return { accepted: true, practice }
}
