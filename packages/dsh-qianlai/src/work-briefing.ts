/**
 * 钱来张姐 · 确定性老板工作汇报引擎（月度工作汇报 / 周度经营简报）。
 *
 * 铁律：
 * 1. 全量数字由 SQLite 账本 + 会计包整数分精确计算，绝不让大模型口算汇总；
 * 2. 面向老板 30 秒读完的 4 段结构（干了啥 / 钱在哪与赚多少 / 花在哪 Top 费用 / 还差啥待拍板），不说借贷科目代码；
 * 3. 输出确定性一键复制转发纯文本（copyText）与无变动防打扰标记（hasActivity）；
 * 4. 严守合规边界：客观反映本机已入账凭证与归档材料，不构成税务筹划或经营决策建议。
 */
import { formatCents, naturalWeekOf } from '@moneycome/fintax-core'

import { readBalances } from './balances.js'
import { packParameter } from './entries.js'
import type { LoadedPack } from './pack.js'
import { monthRange, PERIOD_KEY, previousPeriod, refuse, todayInChina } from './period.js'
import { balanceTransferItems, readProfit } from './reports.js'
import type { BookStore } from './store.js'
import {
  buildWorkBriefingDiagnosticsAndRhythm,
  HEALTH_RADAR_DISCLAIMER,
  type BriefingBreakdownItem,
  type BriefingCashCard,
  type BriefingChecklistItem,
  type BriefingOverviewMode,
  type BriefingQuarterMonthPoint,
  type BriefingRadarDimension,
  type BriefingRiskDefenseItem,
  type BriefingTaxSavingItem,
  type ChecklistThreeState,
  type DataCompleteness,
  type RhythmCell,
  type RhythmCellState,
  type RhythmRow,
  type RhythmTier,
  type WorkBriefingAnnualRhythm,
  type WorkBriefingDiagnostics,
} from './work-briefing-diagnostics.js'
import { readWorkbench } from './workbench.js'

export {
  HEALTH_RADAR_DISCLAIMER,
  type BriefingBreakdownItem,
  type BriefingCashCard,
  type BriefingChecklistItem,
  type BriefingOverviewMode,
  type BriefingQuarterMonthPoint,
  type BriefingRadarDimension,
  type BriefingRiskDefenseItem,
  type BriefingTaxSavingItem,
  type ChecklistThreeState,
  type DataCompleteness,
  type RhythmCell,
  type RhythmCellState,
  type RhythmRow,
  type RhythmTier,
  type WorkBriefingAnnualRhythm,
  type WorkBriefingDiagnostics,
}

export type WorkBriefingScope = 'month' | 'week'

export interface WorkBriefingInput {
  readonly scope?: WorkBriefingScope
  readonly periodKey?: string
}

export interface WorkBriefingExpenseItem {
  readonly label: string
  readonly amount: string
  readonly shareOfRevenue?: string
  readonly shareOfExpense: string
}

export interface WorkBriefingAttentionItem {
  readonly kind: string
  readonly title: string
  readonly detail: string
  readonly urgent: boolean
}

export interface WorkBriefingResult {
  readonly accepted: true
  readonly scope: WorkBriefingScope
  readonly scopeLabel: string
  readonly company: string
  readonly isSampleBook: boolean
  readonly periodKey: string
  readonly weekKey?: string
  readonly dateRange: string
  readonly businessDate: string
  readonly hasActivity: boolean
  readonly quietNote?: string
  readonly headline: string
  readonly workDone: {
    readonly voucherCount: number
    readonly materialCount: number
    readonly statementLineCount: number
    readonly statementLinkedCount: number
    readonly completedSteps: number
    readonly totalSteps: number
    readonly periodClosed: boolean
    readonly reportStatus: 'fresh' | 'stale' | 'none'
    readonly latestReportVersion?: number
    readonly bullets: readonly string[]
  }
  readonly cashAndProfit: {
    readonly bankBalanceTotal: string
    readonly bankAccounts: readonly { readonly label: string; readonly balance: string }[]
    readonly revenue: string
    readonly expense: string
    readonly profit: string
    readonly grossMarginText?: string
    readonly netMarginText?: string
    readonly momComparison?: {
      readonly prevPeriod: string
      readonly revenueDiffText: string
      readonly profitDiffText: string
    }
    readonly receivableBalance: string
    readonly payableBalance: string
    readonly personalAdvanceRemaining: string
    readonly weeklyCash?: {
      readonly inflow: string
      readonly outflow: string
      readonly netFlow: string
    }
  }
  readonly topExpenses: readonly WorkBriefingExpenseItem[]
  readonly attention: {
    readonly totalCount: number
    readonly items: readonly WorkBriefingAttentionItem[]
    readonly nextAction: {
      readonly label: string
      readonly summary: string
      readonly prompt: string
    }
  }
  readonly boundaryNote: string
  readonly copyText: string
  readonly diagnostics?: WorkBriefingDiagnostics
  readonly annualRhythm?: WorkBriefingAnnualRhythm
}

const BOUNDARY_NOTE = '说明：以上数据仅基于本机已入账凭证与归档材料客观汇总，不构成税务筹划或经营决策建议。'

function formatGroupedYuan(rawDecimal: string): string {
  const negative = rawDecimal.startsWith('-')
  const unsigned = negative ? rawDecimal.slice(1) : rawDecimal
  const [intPart = '0', decPart] = unsigned.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${decPart !== undefined ? `${grouped}.${decPart}` : grouped}`
}

function formatMoneyBadge(rawDecimal: string): string {
  return `¥${formatGroupedYuan(rawDecimal)}`
}

function parseDecimalToCents(rawDecimal: string): bigint {
  const trimmed = rawDecimal.trim()
  const negative = trimmed.startsWith('-')
  const unsigned = negative ? trimmed.slice(1) : trimmed
  const [whole = '0', frac = ''] = unsigned.split('.')
  const padded = (frac + '00').slice(0, 2)
  const cents = BigInt(whole.replace(/,/g, '') || '0') * 100n + BigInt(padded)
  return negative ? -cents : cents
}

function formatPctBigint(part: bigint, total: bigint): string {
  if (total <= 0n || part <= 0n) return '0.0%'
  const tenths = (part * 1000n + total / 2n) / total
  return `${(Number(tenths) / 10).toFixed(1)}%`
}

function formatPeriodTitle(periodKey: string): string {
  const [y, m] = periodKey.split('-')
  return y && m ? `${y}年${Number(m)}月` : periodKey
}

function formatShanghaiDate(date: Date): string {
  return todayInChina(date)
}

function cleanExpenseName(raw: string): string {
  return raw
    .replace(/^管理费用[—\-–]/, '')
    .replace(/^销售费用[—\-–]/, '')
    .replace(/^财务费用[—\-–]/, '')
    .trim() || raw
}

function formatDiffPhrase(current: bigint, prev: bigint, unitLabel: string): string {
  const delta = current - prev
  if (delta === 0n) return `与上月持平`
  const sign = delta > 0n ? '+' : '-'
  const absDelta = delta > 0n ? delta : -delta
  const pct = prev > 0n ? `（${sign}${formatPctBigint(absDelta, prev)}）` : ''
  return `较上月 ${unitLabel}${sign}¥${formatGroupedYuan(formatCents(absDelta))}${pct}`
}

function extractTopExpenses(
  store: BookStore,
  pack: LoadedPack,
  periodKey: string,
  revenueCents: bigint,
  totalExpenseCents: bigint,
  weekBounds?: { readonly from: string; readonly to: string },
): WorkBriefingExpenseItem[] {
  const payload = pack.payload
  const exclude = balanceTransferItems(payload).map(i => i.itemId)
  const expenseLineIds = packParameter(payload, 'headline.expense.lines')?.split('|') ?? [
    'line.cost',
    'line.tax_surcharge',
    'line.admin',
    'line.selling',
    'line.finance',
    'line.income_tax',
  ]
  const normal = new Map(payload.catalogs[0]!.subjects.map(s => [s.subjectCode, s.normalBalance]))
  const names = new Map(payload.catalogs[0]!.subjects.map(s => [s.subjectCode, s.subjectName]))

  const expenseCodes = new Set<string>()
  for (const line of payload.reportLines) {
    if (line.reportId === 'report.profit' && expenseLineIds.includes(line.lineId)) {
      for (const code of line.subjectCodes) expenseCodes.add(code)
    }
  }

  const byLabel = new Map<string, bigint>()
  if (weekBounds) {
    const excludeSet = new Set(exclude)
    const weekPeriods = weekBounds.from.slice(0, 7) === weekBounds.to.slice(0, 7)
      ? [weekBounds.from.slice(0, 7)]
      : [weekBounds.from.slice(0, 7), weekBounds.to.slice(0, 7)]
    const vouchers = weekPeriods.flatMap(p => store.vouchers({ periodKey: p })).filter(
      v => !v.voided && !excludeSet.has(v.eventKind) && v.voucherDate >= weekBounds.from && v.voucherDate <= weekBounds.to,
    )
    for (const v of vouchers) {
      for (const leg of v.legs) {
        if (!expenseCodes.has(leg.subjectCode)) continue
        const isDebitNormal = normal.get(leg.subjectCode) === 'debit'
        const delta = (leg.direction === 'debit') === isDebitNormal ? leg.amountCents : -leg.amountCents
        if (delta <= 0n) continue
        const label = cleanExpenseName(names.get(leg.subjectCode) ?? leg.subjectName)
        byLabel.set(label, (byLabel.get(label) ?? 0n) + delta)
      }
    }
  } else {
    const net = new Map(store.movements(periodKey, periodKey, exclude).map(m => [m.subjectCode, m.netDebitCents]))
    for (const code of expenseCodes) {
      const raw = net.get(code) ?? 0n
      const signed = normal.get(code) === 'debit' ? raw : -raw
      if (signed <= 0n) continue
      const label = cleanExpenseName(names.get(code) ?? code)
      byLabel.set(label, (byLabel.get(label) ?? 0n) + signed)
    }
  }

  const sorted = [...byLabel.entries()]
    .filter(([, cents]) => cents > 0n)
    .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
  const denomExpense = totalExpenseCents > 0n
    ? totalExpenseCents
    : sorted.reduce((sum, [, c]) => sum + c, 0n)

  return sorted.slice(0, 5).map(([label, cents]) => ({
    label,
    amount: formatCents(cents),
    ...(revenueCents > 0n ? { shareOfRevenue: formatPctBigint(cents, revenueCents) } : {}),
    shareOfExpense: formatPctBigint(cents, denomExpense),
  }))
}

function buildCopyText(result: Omit<WorkBriefingResult, 'copyText'>): string {
  const lines: string[] = [
    `【${result.company} · ${result.scopeLabel}】`,
    `统计范围：${result.dateRange}（生成于 ${result.businessDate}）`,
    '',
    `一句话结论：${result.headline}`,
    '',
    '一、干了啥（账务与材料进度）',
    ...result.workDone.bullets.map(b => `- ${b}`),
    '',
    '二、钱在哪与赚多少',
    `- 银行对公余额合计：${formatMoneyBadge(result.cashAndProfit.bankBalanceTotal)}${result.cashAndProfit.bankAccounts.length > 0 ? `（${result.cashAndProfit.bankAccounts.map(a => `${a.label} ${formatMoneyBadge(a.balance)}`).join('；')}）` : ''}`,
    ...(result.cashAndProfit.weeklyCash
      ? [`- 本周银行资金变动：流入 ${formatMoneyBadge(result.cashAndProfit.weeklyCash.inflow)} / 流出 ${formatMoneyBadge(result.cashAndProfit.weeklyCash.outflow)} / 净变动 ${formatMoneyBadge(result.cashAndProfit.weeklyCash.netFlow)}`]
      : []),
    `- 本期经营收支：收入 ${formatMoneyBadge(result.cashAndProfit.revenue)}，支出 ${formatMoneyBadge(result.cashAndProfit.expense)}，净利润 ${formatMoneyBadge(result.cashAndProfit.profit)}${result.cashAndProfit.netMarginText ? `（净利率 ${result.cashAndProfit.netMarginText}${result.cashAndProfit.grossMarginText ? `，毛利率 ${result.cashAndProfit.grossMarginText}` : ''}）` : ''}`,
    ...(result.cashAndProfit.momComparison
      ? [`- 环比上月（${result.cashAndProfit.momComparison.prevPeriod}）：${result.cashAndProfit.momComparison.revenueDiffText}，${result.cashAndProfit.momComparison.profitDiffText}`]
      : []),
    `- 往来与垫付：待收客户尾款 ${formatMoneyBadge(result.cashAndProfit.receivableBalance)}，待付供应商款 ${formatMoneyBadge(result.cashAndProfit.payableBalance)}，个人垫付待还 ${formatMoneyBadge(result.cashAndProfit.personalAdvanceRemaining)}`,
  ]

  if (result.topExpenses.length > 0) {
    lines.push('', '三、主要支出 Top 明细')
    for (const [idx, exp] of result.topExpenses.entries()) {
      lines.push(`- ${idx + 1}. ${exp.label}：${formatMoneyBadge(exp.amount)}（占支出 ${exp.shareOfExpense}${exp.shareOfRevenue ? `，占营收 ${exp.shareOfRevenue}` : ''}）`)
    }
  } else {
    lines.push('', '三、主要支出 Top 明细', '- 本统计期内暂无已入账成本费用支出。')
  }

  lines.push('', '四、还差啥（待您确认或关注）')
  if (result.attention.items.length === 0) {
    lines.push('- 当前暂无阻塞待办，账务与报税进度正常。')
  } else {
    for (const item of result.attention.items) {
      lines.push(`- ${item.urgent ? '【优先】' : ''}${item.title}：${item.detail}`)
    }
  }
  lines.push(`- 建议下一步：${result.attention.nextAction.summary}`)
  lines.push('', result.boundaryNote)
  return lines.join('\n')
}

export function readWorkBriefing(
  store: BookStore,
  pack: LoadedPack,
  input: WorkBriefingInput = {},
  now: Date = new Date(),
): WorkBriefingResult | ReturnType<typeof refuse> {
  return store.readTransaction(() => {
    const company = store.company()
    if (!company) return refuse('NO_BOOK', '本机还没有账本，请先完成企业建档后再生成工作汇报。')

    const scope: WorkBriefingScope = input.scope === 'week' ? 'week' : 'month'
    const businessDate = todayInChina(now)
    const requestedPeriod = input.periodKey?.trim()
    if (requestedPeriod && !PERIOD_KEY.test(requestedPeriod)) {
      return refuse('PERIOD_INVALID', `月份格式需为 YYYY-MM，收到的是 ${requestedPeriod}。`)
    }

    const wb = readWorkbench(store, pack, now, requestedPeriod)
    const activePeriod = wb.activePeriod
    const periodLabel = formatPeriodTitle(activePeriod)
    const range = monthRange(activePeriod)

    // 周度简报自然周区间（Asia/Shanghai 周一至周日）
    const natWeek = naturalWeekOf(now)
    const weekStartDate = formatShanghaiDate(natWeek.startsAt)
    const weekEndInclusive = formatShanghaiDate(new Date(natWeek.endsAt.getTime() - 1))
    const weekBounds = scope === 'week' ? { from: weekStartDate, to: weekEndInclusive } : undefined

    const excludeSet = new Set(balanceTransferItems(pack.payload).map(i => i.itemId))
    const monthVouchers = store.vouchers({ periodKey: activePeriod }).filter(v => !v.voided && !excludeSet.has(v.eventKind))
    const scopedVouchers = weekBounds
      ? (weekBounds.from.slice(0, 7) === weekBounds.to.slice(0, 7)
          ? [weekBounds.from.slice(0, 7)]
          : [weekBounds.from.slice(0, 7), weekBounds.to.slice(0, 7)])
          .flatMap(p => store.vouchers({ periodKey: p }))
          .filter(v => !v.voided && !excludeSet.has(v.eventKind) && v.voucherDate >= weekBounds.from && v.voucherDate <= weekBounds.to)
      : monthVouchers

    const scopedLines = weekBounds
      ? store.statementLines({ from: weekBounds.from, to: weekBounds.to })
      : store.statementLines(range)
    const linkedLinesCount = scopedLines.filter(l => Boolean(l.voucherNo)).length

    const allMaterials = wb.subpages.archive.files
    const scopedMaterials = weekBounds
      ? allMaterials.filter(m => {
          const day = m.updatedAt.slice(0, 10)
          return day >= weekBounds.from && day <= weekBounds.to
        })
      : allMaterials.filter(m => (m.period ? m.period === activePeriod : m.updatedAt.slice(0, 7) === activePeriod))

    const periodClosed = store.lockedPeriods().includes(activePeriod)
    const reportData = wb.subpages.reports
    const latestFin = reportData.financialVersions[0]
    const reportStatus: 'fresh' | 'stale' | 'none' = !latestFin
      ? 'none'
      : reportData.stale
        ? 'stale'
        : 'fresh'

    // 资金底数（复用工作台多账户隔离口径 + 科目余额读应收/应付）
    const fundsData = wb.subpages.funds
    const bankAccounts = fundsData.accounts.map(a => ({
      label: a.accountRef,
      balance: a.balance,
    }))

    const balRes = readBalances(store, activePeriod)
    let receivableCents = 0n
    let payableCents = 0n
    if (balRes.accepted) {
      for (const row of balRes.rows) {
        const cents = parseDecimalToCents(row.balance)
        if (row.subjectCode.startsWith('1122')) {
          receivableCents += row.side === '借' ? cents : -cents
        } else if (row.subjectCode.startsWith('2202')) {
          payableCents += row.side === '贷' ? cents : -cents
        }
      }
    }
    if (receivableCents < 0n) receivableCents = 0n
    if (payableCents < 0n) payableCents = 0n

    // 利润指标与环比
    const profitRes = readProfit(store, pack, activePeriod)
    const totals = profitRes.accepted && profitRes.month.totals
      ? profitRes.month.totals
      : { revenue: '0.00', expense: '0.00', profit: '0.00' }
    const revCents = parseDecimalToCents(totals.revenue)
    const expCents = parseDecimalToCents(totals.expense)
    const netCents = parseDecimalToCents(totals.profit)

    // 毛利率（扣直接成本 line.cost，与动态桑基图保持 100% 同口径）
    const costReportLine = pack.payload.reportLines.find(l => l.reportId === 'report.profit' && l.lineId === 'line.cost')
    let directCostCents = 0n
    if (costReportLine) {
      const normalMap = new Map(pack.payload.catalogs[0]!.subjects.map(s => [s.subjectCode, s.normalBalance]))
      const moveMap = new Map(store.movements(activePeriod, activePeriod, [...excludeSet]).map(m => [m.subjectCode, m.netDebitCents]))
      const sum = costReportLine.subjectCodes.reduce((acc, code) => {
        const raw = moveMap.get(code) ?? 0n
        return acc + (normalMap.get(code) === 'debit' ? raw : -raw)
      }, 0n)
      directCostCents = costReportLine.sign === 'negative' ? -sum : sum
    }
    const grossMarginText = revCents > 0n && directCostCents > 0n
      ? formatPctBigint(revCents - directCostCents, revCents)
      : undefined
    const netMarginText = revCents > 0n ? formatPctBigint(netCents > 0n ? netCents : 0n, revCents) : undefined

    let momComparison: WorkBriefingResult['cashAndProfit']['momComparison']
    const prevKey = previousPeriod(activePeriod)
    if (prevKey >= company.accountingStartMonth) {
      const prevProfit = readProfit(store, pack, prevKey)
      if (prevProfit.accepted && prevProfit.month.totals) {
        const prevRev = parseDecimalToCents(prevProfit.month.totals.revenue)
        const prevNet = parseDecimalToCents(prevProfit.month.totals.profit)
        if (prevRev > 0n || prevNet !== 0n) {
          momComparison = {
            prevPeriod: prevKey,
            revenueDiffText: formatDiffPhrase(revCents, prevRev, '营收 '),
            profitDiffText: formatDiffPhrase(netCents, prevNet, '净利 '),
          }
        }
      }
    }

    // 周度银行流入流出
    let weeklyCash: WorkBriefingResult['cashAndProfit']['weeklyCash']
    if (weekBounds) {
      let inflow = 0n
      let outflow = 0n
      for (const line of scopedLines) {
        if (line.signedCents >= 0n) inflow += line.signedCents
        else outflow += -line.signedCents
      }
      weeklyCash = {
        inflow: formatCents(inflow),
        outflow: formatCents(outflow),
        netFlow: formatCents(inflow - outflow),
      }
    }

    // Top 费用支出
    const topExpenses = extractTopExpenses(
      store,
      pack,
      weekBounds ? businessDate.slice(0, 7) : activePeriod,
      revCents,
      expCents,
      weekBounds,
    )

    // 待老板关注/拍板清单（严格过滤已归档回执与已解决事项）
    const attentionItems: WorkBriefingAttentionItem[] = []
    for (const ex of wb.subpages.progress.exceptions) {
      attentionItems.push({
        kind: ex.kind,
        title: ex.title,
        detail: ex.detail,
        urgent: ex.kind === 'report-stale' || ex.kind === 'evidence_missing' || ex.kind === 'unexplained_transaction',
      })
    }
    for (const item of wb.subpages.progress.items) {
      if (item.status !== 'attention') continue
      if (item.id === 'vouchers' && attentionItems.some(a => a.kind === 'evidence_missing')) continue
      if (item.id === 'closing' && attentionItems.some(a => a.kind === 'report-stale')) continue
      attentionItems.push({
        kind: item.id,
        title: `${item.title}（${item.statusText}）`,
        detail: item.detail,
        urgent: item.id === 'opening' || item.id === 'bank',
      })
    }
    for (const tax of wb.subpages.reports.taxItems) {
      if (tax.status === 'filed') continue
      if (tax.status === 'overdue' || tax.status === 'review-needed') {
        attentionItems.push({
          kind: 'tax',
          title: `${tax.title}（${tax.period} · ${tax.statusText}）`,
          detail: `截止 ${tax.dueDate}${tax.note ? `，${tax.note}` : ''}`,
          urgent: true,
        })
      }
    }

    const dedupAttention = attentionItems.slice(0, 6)
    const nextAction = {
      label: wb.hero.ctaLabel,
      summary: wb.hero.headline,
      prompt: wb.hero.ctaPrompt || `帮我推进 ${activePeriod} 当前最优先的一项账务工作`,
    }

    const hasActivity = scopedVouchers.length > 0 || scopedMaterials.length > 0 || scopedLines.length > 0
    const quietNote = !hasActivity
      ? (scope === 'week'
          ? `本周（${weekStartDate} 至 ${weekEndInclusive}）暂无新增入账、银行流水或材料归档，当前账务平稳。`
          : `${periodLabel} 尚未录入收支凭证或银行流水，把票据/对账单发给张姐即可自动出账。`)
      : undefined

    // 一、干了啥 bullets
    const workDoneBullets: string[] = []
    if (scope === 'week') {
      workDoneBullets.push(`本周新记凭证 ${scopedVouchers.length} 张，归档原始材料 ${scopedMaterials.length} 份。`)
      workDoneBullets.push(
        scopedLines.length > 0
          ? `本周银行流水 ${scopedLines.length} 笔，已关联入账 ${linkedLinesCount} 笔。`
          : '本周暂无新导入的银行对账单流水。',
      )
      workDoneBullets.push(`当前 ${periodLabel} 整体账务完成 ${wb.hero.completedSteps}/${wb.hero.totalSteps} 项${periodClosed ? '（已结账锁定）' : ''}。`)
    } else {
      workDoneBullets.push(`${periodLabel} 累计已记有效凭证 ${scopedVouchers.length} 张，归档原始材料 ${scopedMaterials.length} 份。`)
      workDoneBullets.push(
        scopedLines.length > 0
          ? `已核对银行流水 ${scopedLines.length} 笔（${linkedLinesCount === scopedLines.length ? '全部已关联入账' : `已关联 ${linkedLinesCount} 笔，剩余 ${scopedLines.length - linkedLinesCount} 笔待核`}）。`
          : '本月尚未导入银行对账单流水。',
      )
      workDoneBullets.push(
        periodClosed
          ? `${periodLabel} 已完成结账锁月${latestFin ? `，已生成第 ${latestFin.version} 版月度报表` : ''}。`
          : reportStatus === 'stale'
            ? `月度主流程完成 ${wb.hero.completedSteps}/${wb.hero.totalSteps} 项；第 ${latestFin!.version} 版报表因新入账需重算 V${latestFin!.version + 1}。`
            : reportStatus === 'fresh'
              ? `月度主流程完成 ${wb.hero.completedSteps}/${wb.hero.totalSteps} 项，第 ${latestFin!.version} 版月度报表已就绪。`
              : `月度主流程完成 ${wb.hero.completedSteps}/${wb.hero.totalSteps} 项，待收齐本月业务后生成月度报表。`,
      )
    }

    const scopeLabel = scope === 'week'
      ? `${natWeek.weekKey} 周度工作简报`
      : `${periodLabel} 财务工作汇报`
    const dateRange = scope === 'week'
      ? `${weekStartDate} 至 ${weekEndInclusive}`
      : `${range.from} 至 ${range.to}`

    const headline = !hasActivity
      ? quietNote!
      : scope === 'week'
        ? `本周新记 ${scopedVouchers.length} 张凭证，账上银行余额 ${formatMoneyBadge(fundsData.totalBalance)}，${dedupAttention.length > 0 ? `当前有 ${dedupAttention.length} 项待您确认。` : '目前暂无阻塞待办。'}`
        : `${periodLabel}已记 ${scopedVouchers.length} 张凭证，银行余额 ${formatMoneyBadge(fundsData.totalBalance)}，本月${netCents >= 0n ? '净利润' : '净亏损'} ${formatMoneyBadge(totals.profit)}${netMarginText && netCents >= 0n ? `（净利率 ${netMarginText}）` : ''}，${dedupAttention.length > 0 ? `还剩 ${dedupAttention.length} 项待您确认。` : '本月账务已齐备。'}`

    const { diagnostics, annualRhythm } = buildWorkBriefingDiagnosticsAndRhythm({
      store,
      pack,
      wb,
      activePeriod,
      revCents,
      expCents,
      netCents,
      directCostCents,
      receivableCents,
      now,
    })

    const base: Omit<WorkBriefingResult, 'copyText'> = {
      accepted: true,
      scope,
      scopeLabel,
      company: company.name,
      isSampleBook: company.isSample,
      periodKey: activePeriod,
      ...(scope === 'week' ? { weekKey: natWeek.weekKey } : {}),
      dateRange,
      businessDate,
      hasActivity,
      ...(quietNote ? { quietNote } : {}),
      headline,
      workDone: {
        voucherCount: scopedVouchers.length,
        materialCount: scopedMaterials.length,
        statementLineCount: scopedLines.length,
        statementLinkedCount: linkedLinesCount,
        completedSteps: wb.hero.completedSteps,
        totalSteps: wb.hero.totalSteps,
        periodClosed,
        reportStatus,
        ...(latestFin ? { latestReportVersion: latestFin.version } : {}),
        bullets: workDoneBullets,
      },
      cashAndProfit: {
        bankBalanceTotal: fundsData.totalBalance,
        bankAccounts,
        revenue: totals.revenue,
        expense: totals.expense,
        profit: totals.profit,
        ...(grossMarginText ? { grossMarginText } : {}),
        ...(netMarginText ? { netMarginText } : {}),
        ...(momComparison ? { momComparison } : {}),
        receivableBalance: formatCents(receivableCents),
        payableBalance: formatCents(payableCents),
        personalAdvanceRemaining: fundsData.personalAdvances?.totalRemaining ?? '0.00',
        ...(weeklyCash ? { weeklyCash } : {}),
      },
      topExpenses,
      attention: {
        totalCount: dedupAttention.length,
        items: dedupAttention,
        nextAction,
      },
      boundaryNote: BOUNDARY_NOTE,
      diagnostics,
      annualRhythm,
    }

    return {
      ...base,
      copyText: buildCopyText(base),
    }
  })
}
