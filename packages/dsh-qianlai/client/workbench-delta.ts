/**
 * 右侧工作台实时变化 Diff 引擎（纯函数，零副作用）。
 * 在左侧对话触发张姐干活并刷新快照后，精确提炼「刚刚改了哪几项」，驱动顶部同步条与卡片微脉冲高亮。
 */
import type { WorkbenchSnapshot } from './rpc-contracts.js'
import { formatCurrency } from './shared/utils.js'

export type WorkbenchDeltaKey = 'sankey' | 'hero' | 'progress' | 'funds' | 'reports' | 'archive' | 'practice'

export interface WorkbenchLiveDelta {
  readonly seq: number
  readonly summary: string
  readonly chips: readonly string[]
  readonly changedKeys: readonly WorkbenchDeltaKey[]
  readonly updatedAt: number
}

export interface WorkbenchWorkingStep {
  readonly id: string
  readonly label: string
  readonly target?: WorkbenchDeltaKey
  readonly status: 'running' | 'done'
  readonly count?: number
}

export interface WorkbenchWorkingStatus {
  readonly active: boolean
  readonly label: string
  readonly activeTarget?: WorkbenchDeltaKey
  readonly steps?: readonly WorkbenchWorkingStep[]
}

export function computeWorkbenchDelta(
  prev: WorkbenchSnapshot | null | undefined,
  next: WorkbenchSnapshot | null | undefined,
  seq = 1,
): WorkbenchLiveDelta | null {
  if (!prev?.ready || !next?.ready) return null
  if (prev.company?.name !== next.company?.name) return null
  if (prev.activePeriod !== next.activePeriod) return null

  const chips: string[] = []
  const keys = new Set<WorkbenchDeltaKey>()

  if (
    prev.hero && next.hero &&
    (prev.hero.completedSteps !== next.hero.completedSteps || prev.hero.totalSteps !== next.hero.totalSteps)
  ) {
    chips.push(`本月进度 ${prev.hero.completedSteps}/${prev.hero.totalSteps} → ${next.hero.completedSteps}/${next.hero.totalSteps}`)
    keys.add('hero')
    keys.add('progress')
  }

  const prevEx = prev.subpages?.progress?.exceptions?.length ?? 0
  const nextEx = next.subpages?.progress?.exceptions?.length ?? 0
  if (prevEx !== nextEx) {
    if (nextEx === 0) chips.push('待确认项已清空')
    else if (nextEx < prevEx) chips.push(`待确认 -${prevEx - nextEx} 项`)
    else chips.push(`新增待确认 +${nextEx - prevEx} 项`)
    keys.add('progress')
    keys.add('hero')
  }

  const prevBal = prev.subpages?.funds?.totalBalance
  const nextBal = next.subpages?.funds?.totalBalance
  if (prevBal !== undefined && nextBal !== undefined && prevBal !== nextBal) {
    chips.push(`对公余额更新至 ${formatCurrency(nextBal)}`)
    keys.add('funds')
  }

  const prevProfit = prev.subpages?.reports?.profitSummary
  const nextProfit = next.subpages?.reports?.profitSummary
  if (
    prevProfit?.revenue !== nextProfit?.revenue ||
    prevProfit?.expense !== nextProfit?.expense ||
    prevProfit?.profit !== nextProfit?.profit ||
    prev.sankey?.mode !== next.sankey?.mode
  ) {
    const mode = next.sankey?.mode
    if (mode === 'partial' && nextProfit) {
      chips.push(`收支与桑基图已刷新（已录收入 ${formatCurrency(nextProfit.revenue)}，待补支出）`)
    } else if (mode === 'partial_expense' && nextProfit) {
      chips.push(`收支与桑基图已刷新（已录支出 ${formatCurrency(nextProfit.expense)}，待补收入）`)
    } else if (mode === 'loss' && nextProfit) {
      chips.push(`收支与桑基图已刷新（净亏 ${formatCurrency(nextProfit.profit.replace(/^-/, ''))}）`)
    } else {
      chips.push(nextProfit ? `收支与桑基图已刷新（净利 ${formatCurrency(nextProfit.profit)}）` : '资金流向图已实时刷新')
    }
    keys.add('sankey')
    keys.add('reports')
  }

  const prevFinV = prev.subpages?.reports?.financialVersions?.[0]?.version ?? 0
  const nextFinV = next.subpages?.reports?.financialVersions?.[0]?.version ?? 0
  if (nextFinV > prevFinV) {
    chips.push(`已生成 V${nextFinV} 月度财务报表`)
    keys.add('reports')
  }

  const prevFiled = prev.subpages?.reports?.filingBrief?.filedItems?.length
    ?? prev.subpages?.reports?.taxItems?.filter(t => t.status === 'filed').length
    ?? 0
  const nextFiled = next.subpages?.reports?.filingBrief?.filedItems?.length
    ?? next.subpages?.reports?.taxItems?.filter(t => t.status === 'filed').length
    ?? 0
  if (nextFiled > prevFiled) {
    chips.push('报税回执已归档消警')
    keys.add('reports')
  }

  const prevArc = prev.subpages?.archive?.count ?? 0
  const nextArc = next.subpages?.archive?.count ?? 0
  if (nextArc > prevArc) {
    chips.push(`归档原件 +${nextArc - prevArc} 份`)
    keys.add('archive')
  }

  const prevPrac = prev.practice?.completedCount ?? 0
  const nextPrac = next.practice?.completedCount ?? 0
  if (nextPrac > prevPrac) {
    chips.push(`新手演练 ${nextPrac}/6`)
    keys.add('practice')
  }

  if (chips.length === 0) return null
  return {
    seq,
    summary: `刚刚已自动同步：${chips.slice(0, 3).join(' · ')}`,
    chips: chips.slice(0, 4),
    changedKeys: [...keys],
    updatedAt: Date.now(),
  }
}
