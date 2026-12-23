/**
 * 钱来张姐 · 新手演练（X/6）持久化状态引擎（1221 V2 适配 + 合并升级 t17）。
 *
 * 6 项演练构成：
 * - 1 项「生成第一张公司资金流向图」（sankey）
 * - 5 项「日常财税小任务」（invoice / vat / report / payroll / missing）
 *
 * 铁律：
 * 1. 通过 store.recordWork 轻量落盘（零 SQLite 表结构迁移）；
 * 2. 示范体验全程不向凭证、发票、流水或余额表写入任何虚构数据，绝不污染正式账本；
 * 3. 若正式账本已有真实入账凭证，资金流向图（sankey）自动视为已达标。
 */
import type { BookStore } from './store.js'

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
}

export function isPracticeTaskId(value: unknown): value is PracticeTaskId {
  return typeof value === 'string' && (PRACTICE_TASK_IDS as readonly string[]).includes(value)
}

export function readOnboardingPractice(
  store: BookStore,
  options: { readonly hasRealVouchers?: boolean } = {},
): OnboardingPracticeState {
  const done = new Set<PracticeTaskId>()
  for (const event of store.workEventsByOperation(PRACTICE_WORK_EVENT)) {
    if (event.request.action !== 'complete') continue
    const taskId = event.request.taskId
    if (isPracticeTaskId(taskId)) done.add(taskId)
  }
  if (options.hasRealVouchers) {
    done.add('sankey')
  }
  const completedIds = PRACTICE_TASK_IDS.filter(id => done.has(id))
  const dailyCompletedCount = DAILY_PRACTICE_TASK_IDS.filter(id => done.has(id)).length
  return {
    completedIds,
    completedCount: completedIds.length,
    totalCount: 6,
    dailyCompletedCount,
    dailyTotalCount: 5,
    allDone: completedIds.length === PRACTICE_TASK_IDS.length,
  }
}

export function completeOnboardingPracticeTask(
  store: BookStore,
  taskId: PracticeTaskId,
  now: Date = new Date(),
): { readonly accepted: true; readonly taskId: PracticeTaskId; readonly practice: OnboardingPracticeState } {
  const practice = store.transaction(() => {
    const existing = readOnboardingPractice(store)
    if (!existing.completedIds.includes(taskId)) {
      store.recordWork(
        PRACTICE_WORK_EVENT,
        { action: 'complete', taskId },
        { completedAt: now.toISOString() },
        now,
      )
    }
    const hasRealVouchers = store.postedPeriods().length > 0
    return readOnboardingPractice(store, { hasRealVouchers })
  })
  return { accepted: true, taskId, practice }
}
