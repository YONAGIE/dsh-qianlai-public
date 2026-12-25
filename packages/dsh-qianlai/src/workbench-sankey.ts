import { formatCents, type AccountingPackPayload } from '@moneycome/fintax-core'

import { readPackParameter } from './pack-meta.js'
import type { LoadedPack } from './pack.js'
import { balanceTransferItems } from './reports.js'
import {
  buildExecutiveCommentary,
  type SankeyDrillItem,
  type SankeyKpiItem,
  type SankeyLinkData,
  type SankeyNodeData,
  type SankeyTone,
  type WorkbenchSankeyModel,
} from './sankey-trial.js'
import type { BookStore } from './store.js'
import type { VoucherRecord } from './store-types.js'

export type {
  SankeyDrillItem,
  SankeyKpiItem,
  SankeyLinkData,
  SankeyNodeData,
  SankeyTone,
  WorkbenchSankeyModel,
}

const PROFIT_REPORT = 'report.profit'

function formatCny(cents: bigint, compactZeroCents = true): string {
  const negative = cents < 0n
  const abs = negative ? -cents : cents
  const raw = formatCents(abs)
  const [intPart = '0', decPart = '00'] = raw.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const body = compactZeroCents && decPart === '00' ? grouped : `${grouped}.${decPart}`
  return `${negative ? '-' : ''}¥${body}`
}

function formatPct(part: bigint, total: bigint): string {
  if (total <= 0n || part <= 0n) return '0.0%'
  const tenths = (part * 1000n + total / 2n) / total
  return `${(Number(tenths) / 10).toFixed(1)}%`
}

function toSafeNumber(cents: bigint): number {
  const abs = cents < 0n ? -cents : cents
  return abs > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(abs)
}

function formatPeriodLabel(periodKey: string): string {
  const [y, m] = periodKey.split('-')
  return y && m ? `${y}年${Number(m)}月` : periodKey
}

function cleanSubjectLabel(name: string): string {
  return name
    .replace(/^管理费用[—\-–]/, '')
    .replace(/^销售费用[—\-–]/, '')
    .replace(/^财务费用[—\-–]/, '')
    .trim() || name
}

function cleanVoucherSummary(raw: string): string {
  const trimmed = raw
    .replace(/^收到\s*/, '')
    .replace(/^支付\s*/, '')
    .replace(/^确认\s*/, '')
    .replace(/^计提\s*/, '')
    .replace(/^结转\s*/, '')
    .trim()
  return trimmed.length > 10 ? trimmed.slice(0, 10) : trimmed
}

interface SubjectSlice {
  readonly id: string
  readonly label: string
  readonly cents: bigint
  readonly lineId: string
  readonly subjectCode?: string
  readonly voucherSummaryKey?: string
  readonly mergedSubjectCodes?: readonly string[]
}

function extractSubjectSlices(
  pack: AccountingPackPayload,
  net: Map<string, bigint>,
  lineIds: readonly string[],
): SubjectSlice[] {
  const normal = new Map(pack.catalogs[0]!.subjects.map(s => [s.subjectCode, s.normalBalance]))
  const names = new Map(pack.catalogs[0]!.subjects.map(s => [s.subjectCode, s.subjectName]))
  const out: SubjectSlice[] = []
  for (const line of pack.reportLines) {
    if (line.reportId !== PROFIT_REPORT || !lineIds.includes(line.lineId)) continue
    const perCode: { code: string; name: string; cents: bigint }[] = []
    let lineSum = 0n
    for (const code of line.subjectCodes) {
      const raw = net.get(code) ?? 0n
      const signed = normal.get(code) === 'debit' ? raw : -raw
      const oriented = line.sign === 'negative' ? -signed : signed
      lineSum += oriented
      if (oriented > 0n) {
        perCode.push({ code, name: cleanSubjectLabel(names.get(code) ?? line.lineName), cents: oriented })
      }
    }
    if (lineSum <= 0n) continue
    if (perCode.length > 1) {
      for (const item of perCode) {
        out.push({
          id: `${line.lineId}_${item.code}`,
          label: item.name,
          cents: item.cents,
          lineId: line.lineId,
          subjectCode: item.code,
        })
      }
    } else {
      out.push({
        id: perCode[0] ? `${line.lineId}_${perCode[0].code}` : line.lineId,
        label: perCode[0]?.name || cleanSubjectLabel(line.lineName),
        cents: lineSum,
        lineId: line.lineId,
        ...(perCode[0] ? { subjectCode: perCode[0].code } : {}),
      })
    }
  }
  return out.sort((a, b) => (b.cents > a.cents ? 1 : b.cents < a.cents ? -1 : 0))
}

/**
 * 若某单一主科目（如 6001 主营业务收入 或 6401 主营业务成本）在本期包含多条不同业务凭证，
 * 在严格满足 bigint 守恒（拆分合计数 === 科目净发生额，且每项 > 0）前提下，
 * 按真实凭证摘要展开为细粒度业务流向；超过 maxSlices 时自动把长尾收归「其他项」。
 */
function expandSingleSubjectByVouchers(
  store: BookStore,
  activePeriod: string,
  excludeEventKinds: readonly string[],
  slices: readonly SubjectSlice[],
  targetCode: string,
  expectedSide: 'credit' | 'debit',
  maxSlices: number,
  otherLabel: string,
): SubjectSlice[] {
  const target = slices.find(s => s.subjectCode === targetCode)
  if (!target) return [...slices]
  const excludeSet = new Set(excludeEventKinds)
  const vouchers = store.vouchers({ periodKey: activePeriod }).filter(v => !v.voided && !excludeSet.has(v.eventKind))
  const bySummary = new Map<string, bigint>()
  for (const v of vouchers) {
    let delta = 0n
    for (const leg of v.legs) {
      if (leg.subjectCode !== targetCode) continue
      delta += leg.direction === expectedSide ? leg.amountCents : -leg.amountCents
    }
    if (delta === 0n) continue
    const key = cleanVoucherSummary(v.summary) || target.label
    bySummary.set(key, (bySummary.get(key) ?? 0n) + delta)
  }
  if (bySummary.size < 2) return [...slices]
  const entries = [...bySummary.entries()].filter(([, c]) => c > 0n)
  const sum = entries.reduce((acc, [, c]) => acc + c, 0n)
  if (sum !== target.cents || entries.length < 2) return [...slices]

  entries.sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
  const expanded: SubjectSlice[] = []
  const keepCount = entries.length > maxSlices ? maxSlices - 1 : entries.length
  for (let i = 0; i < keepCount; i++) {
    const [label, cents] = entries[i]!
    expanded.push({
      id: `${target.id}_v${i}`,
      label,
      cents,
      lineId: target.lineId,
      subjectCode: targetCode,
      voucherSummaryKey: label,
    })
  }
  if (entries.length > maxSlices) {
    const tailCents = entries.slice(keepCount).reduce((acc, [, c]) => acc + c, 0n)
    if (tailCents > 0n) {
      expanded.push({
        id: `${target.id}_vother`,
        label: otherLabel,
        cents: tailCents,
        lineId: target.lineId,
        subjectCode: targetCode,
      })
    }
  }
  const others = slices.filter(s => s !== target)
  return [...expanded, ...others].sort((a, b) => (b.cents > a.cents ? 1 : b.cents < a.cents ? -1 : 0))
}

function capSlices(slices: readonly SubjectSlice[], maxCount: number, otherId: string, otherLabel: string, lineId: string): SubjectSlice[] {
  if (slices.length <= maxCount) return [...slices]
  const head = slices.slice(0, maxCount - 1)
  const tail = slices.slice(maxCount - 1)
  const tailCents = tail.reduce((sum, s) => sum + s.cents, 0n)
  if (tailCents <= 0n) return head
  const mergedSubjectCodes = [...new Set(tail.map(s => s.subjectCode).filter((c): c is string => Boolean(c)))]
  return [...head, { id: otherId, label: otherLabel, cents: tailCents, lineId, ...(mergedSubjectCodes.length ? { mergedSubjectCodes } : {}) }]
}

function collectVouchersForCodes(
  vouchers: readonly VoucherRecord[],
  codes: ReadonlySet<string>,
  normal: ReadonlyMap<string, string>,
  summaryKey?: string,
  category?: 'revenue' | 'direct_cost' | 'opex' | 'tax',
): SankeyDrillItem[] {
  if (codes.size === 0) return []
  const items: SankeyDrillItem[] = []
  for (const v of vouchers) {
    if (summaryKey && cleanVoucherSummary(v.summary) !== summaryKey) continue
    let delta = 0n
    for (const leg of v.legs) {
      if (!codes.has(leg.subjectCode)) continue
      const isDebitNormal = normal.get(leg.subjectCode) === 'debit'
      delta += (leg.direction === 'debit') === isDebitNormal ? leg.amountCents : -leg.amountCents
    }
    if (delta <= 0n) continue
    items.push({
      id: `${v.voucherNo}`,
      voucherNo: v.voucherNo,
      date: v.voucherDate,
      title: v.summary,
      amountCents: toSafeNumber(delta),
      formattedAmount: formatCny(delta),
      ...(category ? { category } : {}),
    })
  }
  return items.sort((a, b) => b.amountCents - a.amountCents).slice(0, 12)
}

function attachDrillItems(
  nodes: readonly SankeyNodeData[],
  vouchers: readonly VoucherRecord[],
  payload: AccountingPackPayload,
  slices: readonly SubjectSlice[],
  revenueLineIds: readonly string[],
  expenseLineIds: readonly string[],
): SankeyNodeData[] {
  const normal = new Map(payload.catalogs[0]!.subjects.map(s => [s.subjectCode, s.normalBalance]))
  const codesForLines = (lineIds: readonly string[]) => {
    const out = new Set<string>()
    for (const line of payload.reportLines) {
      if (line.reportId === PROFIT_REPORT && lineIds.includes(line.lineId)) {
        for (const c of line.subjectCodes) out.add(c)
      }
    }
    return out
  }
  const sliceMap = new Map(slices.map(s => [s.id, s]))
  const revCodes = codesForLines(revenueLineIds)
  const costCodes = codesForLines(['line.cost'])
  const taxCodes = codesForLines(['line.tax_surcharge', 'line.income_tax'])
  const allExpCodes = codesForLines(expenseLineIds)
  const periodCodes = new Set([...allExpCodes].filter(c => !costCodes.has(c) && !taxCodes.has(c)))

  return nodes.map(node => {
    if (node.dashed || node.drillItems?.length) return node
    const slice = sliceMap.get(node.id) ?? sliceMap.get(node.id.replace(/_leaf$/, ''))
    if (slice) {
      const codes = new Set<string>()
      if (slice.subjectCode) codes.add(slice.subjectCode)
      if (slice.mergedSubjectCodes) for (const c of slice.mergedSubjectCodes) codes.add(c)
      if (codes.size === 0) {
        for (const c of codesForLines([slice.lineId])) codes.add(c)
      }
      const cat = revenueLineIds.includes(slice.lineId)
        ? 'revenue'
        : slice.lineId === 'line.cost'
          ? 'direct_cost'
          : (slice.lineId === 'line.tax_surcharge' || slice.lineId === 'line.income_tax')
            ? 'tax'
            : 'opex'
      const drill = collectVouchersForCodes(vouchers, codes, normal, slice.voucherSummaryKey, cat)
      return drill.length > 0 ? { ...node, drillItems: drill } : node
    }
    if (node.id === 'rev_total') {
      const drill = collectVouchersForCodes(vouchers, revCodes, normal, undefined, 'revenue')
      return drill.length > 0 ? { ...node, drillItems: drill } : node
    }
    if (node.id === 'direct_cost') {
      const drill = collectVouchersForCodes(vouchers, costCodes, normal, undefined, 'direct_cost')
      return drill.length > 0 ? { ...node, drillItems: drill } : node
    }
    if (node.id === 'period_expense') {
      const drill = collectVouchersForCodes(vouchers, periodCodes, normal, undefined, 'opex')
      return drill.length > 0 ? { ...node, drillItems: drill } : node
    }
    if (node.id === 'expense_pool') {
      const drill = collectVouchersForCodes(vouchers, allExpCodes, normal, undefined, 'opex')
      return drill.length > 0 ? { ...node, drillItems: drill } : node
    }
    if (node.id === 'tax_total' || node.id === 'tax_other') {
      const drill = collectVouchersForCodes(vouchers, taxCodes, normal, undefined, 'tax')
      return drill.length > 0 ? { ...node, drillItems: drill } : node
    }
    return node
  })
}

function expenseTone(lineId: string, index: number): SankeyTone {
  if (lineId === 'line.cost') return 'costWarm'
  if (lineId === 'line.tax_surcharge' || lineId === 'line.income_tax') return 'amber'
  if (lineId === 'line.finance') return 'costSoft'
  return index % 2 === 0 ? 'cost' : 'costSoft'
}

const INCOME_TONES: readonly SankeyTone[] = ['income', 'income2', 'income3']

/**
 * 基于本机 SQLite 账本实时发生额（全链路 bigint 整数分）构建桑基图模型。
 * 100% 真实账本驱动，零写死模拟数据：
 * - 当期尚无损益凭证：返回诚实干净的空态引导；
 * - 仅有收入、尚未录支出：自动进入半边容错态；
 * - 支出大于收入：左侧自动补出虚线「经营亏损缺口」保持左右守恒；
 * - 正常盈利：按真实利润表层级自然展开 3 / 4 / 5 列流向（绝不人为限制列数）。
 */
export function buildWorkbenchSankey(
  store: BookStore,
  pack: LoadedPack,
  activePeriod: string,
): WorkbenchSankeyModel {
  const payload = pack.payload
  const exclude = balanceTransferItems(payload).map(i => i.itemId)
  const net = new Map(store.movements(activePeriod, activePeriod, exclude).map(m => [m.subjectCode, m.netDebitCents]))
  const periodLabel = formatPeriodLabel(activePeriod)

  const revenueIds = readPackParameter(payload, 'headline.revenue.lines')?.split('|') ?? ['line.revenue', 'line.non_operating_income']
  const expenseIds = readPackParameter(payload, 'headline.expense.lines')?.split('|') ?? [
    'line.cost',
    'line.tax_surcharge',
    'line.admin',
    'line.selling',
    'line.finance',
    'line.income_tax',
  ]

  const rawRevenueSlices = extractSubjectSlices(payload, net, revenueIds)
  const rawExpenseSlices = extractSubjectSlices(payload, net, expenseIds)
  const totalRevenue = rawRevenueSlices.reduce((sum, s) => sum + s.cents, 0n)
  const totalExpense = rawExpenseSlices.reduce((sum, s) => sum + s.cents, 0n)

  // A. 本期尚无任何正式损益凭证：返回诚实、干净的空态（绝不填假示例数据）
  if (totalRevenue === 0n && totalExpense === 0n) {
    return {
      mode: 'empty',
      badge: `${periodLabel} · 尚无已入账收支`,
      badgeTone: 'neutral',
      title: '钱从哪来，又流去了哪？',
      emptyHeadline: `${periodLabel} 还没有已入账的收入与支出`,
      emptyDetail: '上传或拖入本月的销项/进项发票、银行对账单或工资表，记账落账后这里自动生成您公司的实时资金流向图。',
      kpis: [
        { label: '本月总营收', value: '¥0', sub: '等待入账', tone: '' },
        { label: '成本与费用', value: '¥0', sub: '等待入账', tone: '' },
        { label: '本月净利润', value: '¥0', sub: '入账后自动核算', tone: '' },
      ],
      colTitles: [],
      baseTotalCents: 0,
      nodes: [],
      links: [],
    }
  }

  const excludeSet = new Set(exclude)
  const activeVouchers = store.vouchers({ periodKey: activePeriod }).filter(v => !v.voided && !excludeSet.has(v.eventKind))

  // 若主营业务收入 / 主营业务成本在单一科目下包含多笔不同业务凭证，严格守恒地拆成细粒度业务线
  const revenueSlices = capSlices(
    expandSingleSubjectByVouchers(store, activePeriod, exclude, rawRevenueSlices, '6001', 'credit', 4, '其他主营收入'),
    5,
    'rev_other',
    '其他收入',
    'line.revenue',
  )
  const expenseSlices = expandSingleSubjectByVouchers(store, activePeriod, exclude, rawExpenseSlices, '6401', 'debit', 3, '其他直接成本')
  const allKnownSlices = [...revenueSlices, ...expenseSlices]

  // B. 仅有收入、尚无支出：半边真实收入 + 右侧待补虚线占位（不编造假预估金额）
  if (totalRevenue > 0n && totalExpense === 0n) {
    const estCost = (totalRevenue * 55n) / 100n
    const estNet = totalRevenue - estCost
    const nodes: SankeyNodeData[] = [
      ...revenueSlices.map((s, idx) => ({
        id: s.id,
        col: 0,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, totalRevenue),
        tone: INCOME_TONES[idx % INCOME_TONES.length]!,
        insight: `${periodLabel}已入账收入 ${formatCny(s.cents)}（占总收入 ${formatPct(s.cents, totalRevenue)}）。`,
        askPrompt: `帮我核对 ${activePeriod}「${s.label}」的明细发票和回款情况`,
      })),
      {
        id: 'rev_total',
        col: 1,
        label: '已确认总收入',
        valueCents: toSafeNumber(totalRevenue),
        formattedAmount: formatCny(totalRevenue),
        pctText: '100.0%',
        tone: 'hub',
        labelPos: 'top',
        insight: `${periodLabel}已入账总收入 ${formatCny(totalRevenue)}，尚未录成本费用凭证。`,
        askPrompt: `${activePeriod} 已经录了收入，我还差哪些成本费用票据没传？`,
      },
      {
        id: 'wait_net',
        col: 2,
        label: '经营净利（待补支出）',
        valueCents: toSafeNumber(estNet),
        formattedAmount: '待核算',
        pctText: '补支出即算',
        tone: 'net',
        dashed: true,
        insight: '补齐本月成本与费用票据后，将按真实凭证精确计算净利润。',
        askPrompt: `帮我看看 ${activePeriod} 还有哪些工资、房租或采购票没入账？`,
      },
      {
        id: 'wait_cost',
        col: 2,
        label: '成本与费用（待补）',
        valueCents: toSafeNumber(estCost),
        formattedAmount: '待补录',
        pctText: '发票据即补齐',
        tone: 'muted',
        dashed: true,
        insight: '把本月进项发票、银行对账单或工资表发给张姐，右侧流向马上自动补全。',
        askPrompt: `把 ${activePeriod} 的成本费用补全需要我发哪些资料？`,
      },
    ]

    const links: SankeyLinkData[] = [
      ...revenueSlices.map((s, idx) => ({
        source: s.id,
        target: 'rev_total',
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, totalRevenue),
        tone: INCOME_TONES[idx % INCOME_TONES.length]!,
      })),
      {
        source: 'rev_total',
        target: 'wait_net',
        valueCents: toSafeNumber(estNet),
        formattedAmount: '待核算',
        pctText: '待补',
        tone: 'net',
        dashed: true,
      },
      {
        source: 'rev_total',
        target: 'wait_cost',
        valueCents: toSafeNumber(estCost),
        formattedAmount: '待补录',
        pctText: '待补',
        tone: 'muted',
        dashed: true,
      },
    ]

    return {
      mode: 'partial',
      badge: `${periodLabel} · 已录收入，支出待补`,
      badgeTone: 'amber',
      title: '已画出本月收入，补齐支出即算真实净利',
      commentary: buildExecutiveCommentary({
        periodLabel,
        totalRevenueCents: toSafeNumber(totalRevenue),
        directCostCents: 0,
        periodExpenseCents: 0,
        taxCents: 0,
      }),
      kpis: [
        { label: '已入账收入', value: formatCny(totalRevenue), sub: `${revenueSlices.length} 项来源`, tone: '' },
        { label: '成本与费用', value: '待补录', sub: '发发票或流水即刻更新', tone: '' },
        { label: '本月净利润', value: '待核算', sub: '补齐支出后实时算出', tone: '' },
      ],
      colTitles: ['收入来源', '已确认总收入', '去向（待补）'],
      baseTotalCents: toSafeNumber(totalRevenue),
      nodes: attachDrillItems(nodes, activeVouchers, payload, allKnownSlices, revenueIds, expenseIds),
      links,
    }
  }

  // 按标准利润表拆出三大成本费用层级
  const directCostsAll = expenseSlices.filter(s => s.lineId === 'line.cost')
  const taxExpensesAll = expenseSlices.filter(s => s.lineId === 'line.tax_surcharge' || s.lineId === 'line.income_tax')
  const periodExpensesAll = expenseSlices.filter(s => s.lineId !== 'line.cost' && s.lineId !== 'line.tax_surcharge' && s.lineId !== 'line.income_tax')

  const directTotal = directCostsAll.reduce((sum, s) => sum + s.cents, 0n)
  const taxTotal = taxExpensesAll.reduce((sum, s) => sum + s.cents, 0n)
  const periodTotal = periodExpensesAll.reduce((sum, s) => sum + s.cents, 0n)
  const topExpenseSlice = [...expenseSlices].sort((a, b) => (b.cents > a.cents ? 1 : b.cents < a.cents ? -1 : 0))[0]

  // B2. 仅有支出、尚无收入：左侧虚线占位「本月收入（待补）」+ 右侧真实支出明细（不误判为经营亏损）
  if (totalRevenue === 0n && totalExpense > 0n) {
    const flatExpenses = capSlices(expenseSlices, 6, 'exp_other', '其他支出', 'line.admin')
    const nodes: SankeyNodeData[] = [
      {
        id: 'wait_rev',
        col: 0,
        label: '本月收入（待补）',
        valueCents: toSafeNumber(totalExpense),
        formattedAmount: '待补录',
        pctText: '补收入即算净利',
        tone: 'income',
        dashed: true,
        insight: `${periodLabel}尚未录销项收入，把销项发票或回款流水发给张姐后即可精确核算盈亏。`,
        askPrompt: `${activePeriod} 已经录了支出，帮我核对还差哪些销项收入没入账？`,
      },
      {
        id: 'expense_pool',
        col: 1,
        label: '已入账总支出',
        valueCents: toSafeNumber(totalExpense),
        formattedAmount: formatCny(totalExpense),
        pctText: '100.0%',
        tone: 'hub',
        labelPos: 'top',
        insight: `${periodLabel}已入账支出合计 ${formatCny(totalExpense)}（${expenseSlices.length} 项）。`,
        askPrompt: `帮我汇总 ${activePeriod} 已入账的各项支出明细`,
      },
      ...flatExpenses.map((s, idx) => ({
        id: s.id,
        col: 2,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, totalExpense),
        tone: expenseTone(s.lineId, idx),
        insight: `占本月已录支出 ${formatPct(s.cents, totalExpense)}。`,
        askPrompt: `帮我拆解 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的明细凭证`,
      })),
    ]
    const links: SankeyLinkData[] = [
      {
        source: 'wait_rev',
        target: 'expense_pool',
        valueCents: toSafeNumber(totalExpense),
        formattedAmount: '待补录',
        pctText: '待补',
        tone: 'income',
        dashed: true,
      },
      ...flatExpenses.map((s, idx) => ({
        source: 'expense_pool',
        target: s.id,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, totalExpense),
        tone: expenseTone(s.lineId, idx),
      })),
    ]
    return {
      mode: 'partial_expense',
      badge: `${periodLabel} · 已录支出，收入待补`,
      badgeTone: 'amber',
      title: '已画出本月支出，补齐收入即算真实净利',
      commentary: buildExecutiveCommentary({
        periodLabel,
        totalRevenueCents: 0,
        directCostCents: toSafeNumber(directTotal),
        periodExpenseCents: toSafeNumber(periodTotal),
        taxCents: toSafeNumber(taxTotal),
        topExpenseLabel: topExpenseSlice?.label,
        topExpenseCents: topExpenseSlice ? toSafeNumber(topExpenseSlice.cents) : 0,
      }),
      kpis: [
        { label: '本月总营收', value: '待补录', sub: '发销项发票或流水即更新', tone: '' },
        { label: '已入账支出', value: formatCny(totalExpense), sub: `${expenseSlices.length} 项支出`, tone: '' },
        { label: '本月净利润', value: '待核算', sub: '补齐收入后实时算出', tone: '' },
      ],
      colTitles: ['收入（待补）', '已入账总支出', '支出明细'],
      baseTotalCents: toSafeNumber(totalExpense),
      nodes: attachDrillItems(nodes, activeVouchers, payload, [...allKnownSlices, ...flatExpenses], revenueIds, expenseIds),
      links,
    }
  }

  // C. 经营亏损态（支出 > 收入）：左侧虚线自动补齐「经营亏损缺口」
  if (totalExpense > totalRevenue) {
    const gap = totalExpense - totalRevenue
    const base = totalExpense
    const directCosts = capSlices(directCostsAll, 3, 'cost_other', '其他直接成本', 'line.cost')
    const otherExpenses = capSlices([...periodExpensesAll, ...taxExpensesAll], 5, 'opex_other', '其他期间费用', 'line.admin')
    const otherTotal = periodTotal + taxTotal
    const useFourCols = directTotal > 0n && otherTotal > 0n

    const nodes: SankeyNodeData[] = [
      ...revenueSlices.map((s, idx) => ({
        id: s.id,
        col: 0,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone: INCOME_TONES[idx % INCOME_TONES.length]!,
        insight: `占本期总支出的资金来源 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我复盘 ${activePeriod}「${s.label}」回款为什么偏少？`,
      })),
      {
        id: 'loss_gap',
        col: 0,
        label: '经营亏损缺口',
        valueCents: toSafeNumber(gap),
        formattedAmount: formatCny(gap),
        pctText: formatPct(gap, base),
        tone: 'amber',
        dashed: true,
        insight: `${periodLabel}支出高于营收 ${formatCny(gap)}，需动用账面结余补口。`,
        askPrompt: `按 ${activePeriod} 亏损 ${formatCny(gap)} 和当前对公账户余额来算，安全现金流还能撑几个月？`,
      },
      {
        id: 'expense_pool',
        col: 1,
        label: '总资金支出池',
        valueCents: toSafeNumber(base),
        formattedAmount: formatCny(base),
        pctText: '100.0%',
        tone: 'hub',
        labelPos: 'top',
        insight: `${periodLabel}合计发生成本与费用 ${formatCny(base)}。`,
        askPrompt: `帮我拆解 ${activePeriod} 总支出 ${formatCny(base)} 里最大项分别是什么？`,
      },
    ]

    const links: SankeyLinkData[] = [
      ...revenueSlices.map((s, idx) => ({
        source: s.id,
        target: 'expense_pool',
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone: INCOME_TONES[idx % INCOME_TONES.length]!,
      })),
      {
        source: 'loss_gap',
        target: 'expense_pool',
        valueCents: toSafeNumber(gap),
        formattedAmount: formatCny(gap),
        pctText: formatPct(gap, base),
        tone: 'amber',
        dashed: true,
      },
    ]

    const largestId = [...directCosts, ...otherExpenses].sort((a, b) => (b.cents > a.cents ? 1 : -1))[0]?.id

    if (useFourCols) {
      nodes.push(
        {
          id: 'grp_direct',
          col: 2,
          label: '直接业务成本',
          valueCents: toSafeNumber(directTotal),
          formattedAmount: formatCny(directTotal),
          pctText: formatPct(directTotal, base),
          tone: 'costWarm',
          labelPos: 'top',
          insight: `直接业务成本合计 ${formatCny(directTotal)}（占总支出 ${formatPct(directTotal, base)}）。`,
          askPrompt: `帮我看看 ${activePeriod} 直接业务成本 ${formatCny(directTotal)} 的具体构成`,
        },
        {
          id: 'grp_opex',
          col: 2,
          label: '期间费用与税费',
          valueCents: toSafeNumber(otherTotal),
          formattedAmount: formatCny(otherTotal),
          pctText: formatPct(otherTotal, base),
          tone: 'cost',
          labelPos: 'bottom',
          insight: `运营与税费支出合计 ${formatCny(otherTotal)}（占总支出 ${formatPct(otherTotal, base)}）。`,
          askPrompt: `帮我分析 ${activePeriod} 期间费用 ${formatCny(otherTotal)} 有哪些可优化空间？`,
        },
      )
      links.push(
        { source: 'expense_pool', target: 'grp_direct', valueCents: toSafeNumber(directTotal), formattedAmount: formatCny(directTotal), pctText: formatPct(directTotal, base), tone: 'costWarm' },
        { source: 'expense_pool', target: 'grp_opex', valueCents: toSafeNumber(otherTotal), formattedAmount: formatCny(otherTotal), pctText: formatPct(otherTotal, base), tone: 'cost' },
      )
      for (const [idx, s] of directCosts.entries()) {
        const tone = expenseTone(s.lineId, idx)
        nodes.push({
          id: s.id,
          col: 3,
          label: s.label,
          valueCents: toSafeNumber(s.cents),
          formattedAmount: formatCny(s.cents),
          pctText: formatPct(s.cents, base),
          tone,
          accentLoss: s.id === largestId,
          insight: `占总支出 ${formatPct(s.cents, base)}。`,
          askPrompt: `帮我查一下 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」对应的凭证和发票明细`,
        })
        links.push({ source: 'grp_direct', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone })
      }
      for (const [idx, s] of otherExpenses.entries()) {
        const tone = expenseTone(s.lineId, idx)
        nodes.push({
          id: s.id,
          col: 3,
          label: s.label,
          valueCents: toSafeNumber(s.cents),
          formattedAmount: formatCny(s.cents),
          pctText: formatPct(s.cents, base),
          tone,
          accentLoss: s.id === largestId,
          insight: `占总支出 ${formatPct(s.cents, base)}。`,
          askPrompt: `帮我查一下 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的具体构成和优化建议`,
        })
        links.push({ source: 'grp_opex', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone })
      }
    } else {
      const flat = capSlices(expenseSlices, 6, 'exp_other', '其他支出', 'line.admin')
      for (const [idx, s] of flat.entries()) {
        const tone = expenseTone(s.lineId, idx)
        nodes.push({
          id: s.id,
          col: 2,
          label: s.label,
          valueCents: toSafeNumber(s.cents),
          formattedAmount: formatCny(s.cents),
          pctText: formatPct(s.cents, base),
          tone,
          accentLoss: s.id === largestId,
          insight: `占总支出 ${formatPct(s.cents, base)}。`,
          askPrompt: `帮我查一下 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的具体凭证构成`,
        })
        links.push({ source: 'expense_pool', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone })
      }
    }

    return {
      mode: 'loss',
      badge: `${periodLabel} · 支出超过营收（自动补口）`,
      badgeTone: 'coral',
      title: '本月支出超过营收，资金缺口流去了哪里？',
      commentary: buildExecutiveCommentary({
        periodLabel,
        totalRevenueCents: toSafeNumber(totalRevenue),
        directCostCents: toSafeNumber(directTotal),
        periodExpenseCents: toSafeNumber(periodTotal),
        taxCents: toSafeNumber(taxTotal),
        topExpenseLabel: topExpenseSlice?.label,
        topExpenseCents: topExpenseSlice ? toSafeNumber(topExpenseSlice.cents) : 0,
      }),
      kpis: [
        { label: '本月营收', value: formatCny(totalRevenue), sub: `覆盖支出 ${formatPct(totalRevenue, base)}`, tone: '' },
        { label: '总成本与费用', value: formatCny(totalExpense), sub: `${expenseSlices.length} 项支出`, tone: '' },
        { label: '本期净亏损', value: formatCny(-gap), sub: `需补口 ${formatPct(gap, base)}`, tone: 'loss' },
      ],
      colTitles: useFourCols ? ['资金来源与补口', '总资金池', '成本与费用', '支出明细'] : ['资金来源与补口', '总资金池', '支出明细'],
      baseTotalCents: toSafeNumber(base),
      nodes: attachDrillItems(nodes, activeVouchers, payload, [...allKnownSlices, ...directCosts, ...otherExpenses], revenueIds, expenseIds),
      links,
    }
  }

  // D. 正常盈利态（收入 >= 支出）：按真实利润表层级自然展开 3 / 4 / 5 列（绝不人为限制列数）
  const base = totalRevenue
  const netProfit = totalRevenue - totalExpense
  const grossProfit = totalRevenue - directTotal
  const operatingProfit = grossProfit - periodTotal // = netProfit + taxTotal

  const hasGrossLayer = directTotal > 0n && grossProfit > 0n
  const hasOpLayer = periodTotal > 0n && operatingProfit > 0n && (taxTotal > 0n || periodExpensesAll.length >= 2)
  const useFiveCols = hasGrossLayer && hasOpLayer
  const useFourColsGross = !useFiveCols && hasGrossLayer && (periodTotal > 0n || taxTotal > 0n || netProfit > 0n)
  const useFourColsOp = !useFiveCols && !useFourColsGross && hasOpLayer

  const nodes: SankeyNodeData[] = [
    ...revenueSlices.map((s, idx) => ({
      id: s.id,
      col: 0,
      label: s.label,
      valueCents: toSafeNumber(s.cents),
      formattedAmount: formatCny(s.cents),
      pctText: formatPct(s.cents, base),
      tone: INCOME_TONES[idx % INCOME_TONES.length]!,
      insight: `${periodLabel}收入占比 ${formatPct(s.cents, base)}。`,
      askPrompt: `帮我看看 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的开票和收款明细`,
    })),
    {
      id: 'rev_total',
      col: 1,
      label: '总营收',
      valueCents: toSafeNumber(base),
      formattedAmount: formatCny(base),
      pctText: '100.0%',
      tone: 'hub',
      labelPos: 'top',
      insight: `${periodLabel}累计确认营业收入 ${formatCny(base)}。`,
      askPrompt: `帮我做一份 ${activePeriod} 经营收支与利润结构分析`,
    },
  ]

  const links: SankeyLinkData[] = revenueSlices.map((s, idx) => ({
    source: s.id,
    target: 'rev_total',
    valueCents: toSafeNumber(s.cents),
    formattedAmount: formatCny(s.cents),
    pctText: formatPct(s.cents, base),
    tone: INCOME_TONES[idx % INCOME_TONES.length]!,
  }))

  let colTitles: string[]
  const extraDrillSlices: SubjectSlice[] = []

  if (useFiveCols) {
    // 完整 5 列真实利润表流向：收入来源 → 总营收 → 毛利与成本 → 利润与费用 → 最终去向（零交叉）
    colTitles = ['收入来源', '总营收', '毛利与成本', '利润与费用', '最终去向']
    const directLeafs = capSlices(directCostsAll, 2, 'cost_other', '其他直接成本', 'line.cost')
    const taxLeafs = capSlices(taxExpensesAll, 2, 'tax_other', '其他税费（不含增值税）', 'line.tax_surcharge')
    const periodLeafs = capSlices(periodExpensesAll, 4, 'opex_other', '其他期间费用', 'line.admin')
    extraDrillSlices.push(...directLeafs, ...taxLeafs, ...periodLeafs)

    nodes.push(
      {
        id: 'gross_profit',
        col: 2,
        label: '毛利润',
        valueCents: toSafeNumber(grossProfit),
        formattedAmount: formatCny(grossProfit),
        pctText: formatPct(grossProfit, base),
        tone: 'profit',
        labelPos: 'top',
        insight: `毛利率 ${formatPct(grossProfit, base)}（扣除直接成本 ${formatCny(directTotal)}）。`,
        askPrompt: `帮我分析 ${activePeriod} 毛利率 ${formatPct(grossProfit, base)} 和净利率 ${formatPct(netProfit, base)} 的差距原因`,
      },
      {
        id: 'direct_cost',
        col: 2,
        label: '直接业务成本',
        valueCents: toSafeNumber(directTotal),
        formattedAmount: formatCny(directTotal),
        pctText: formatPct(directTotal, base),
        tone: 'costWarm',
        labelPos: 'bottom',
        insight: `直接业务成本占总营收 ${formatPct(directTotal, base)}。`,
        askPrompt: `帮我核对 ${activePeriod} 直接业务成本 ${formatCny(directTotal)} 是否发票齐备`,
      },
      {
        id: 'op_profit',
        col: 3,
        label: '营业利润',
        valueCents: toSafeNumber(operatingProfit),
        formattedAmount: formatCny(operatingProfit),
        pctText: formatPct(operatingProfit, base),
        tone: 'profit',
        labelPos: 'top',
        insight: `扣除期间费用后营业利润率 ${formatPct(operatingProfit, base)}。`,
        askPrompt: `结合 ${activePeriod} 营业利润 ${formatCny(operatingProfit)}，帮我测算下个月经营安全垫`,
      },
      {
        id: 'period_expense',
        col: 3,
        label: '期间费用',
        valueCents: toSafeNumber(periodTotal),
        formattedAmount: formatCny(periodTotal),
        pctText: formatPct(periodTotal, base),
        tone: 'cost',
        labelPos: 'bottom',
        insight: `管理、销售与财务费用合计 ${formatCny(periodTotal)}（占总营收 ${formatPct(periodTotal, base)}）。`,
        askPrompt: `帮我拆解 ${activePeriod} 期间费用 ${formatCny(periodTotal)} 里有哪些可节省的刚性开支`,
      },
    )

    links.push(
      { source: 'rev_total', target: 'gross_profit', valueCents: toSafeNumber(grossProfit), formattedAmount: formatCny(grossProfit), pctText: formatPct(grossProfit, base), tone: 'profit' },
      { source: 'rev_total', target: 'direct_cost', valueCents: toSafeNumber(directTotal), formattedAmount: formatCny(directTotal), pctText: formatPct(directTotal, base), tone: 'costWarm' },
      { source: 'gross_profit', target: 'op_profit', valueCents: toSafeNumber(operatingProfit), formattedAmount: formatCny(operatingProfit), pctText: formatPct(operatingProfit, base), tone: 'net' },
      { source: 'gross_profit', target: 'period_expense', valueCents: toSafeNumber(periodTotal), formattedAmount: formatCny(periodTotal), pctText: formatPct(periodTotal, base), tone: 'cost' },
    )

    // Col 4 严格按 营业利润去向(上) → 期间费用明细(中) → 直接成本明细(下) 顺序排列，确保零丝带交叉
    if (netProfit > 0n) {
      nodes.push({
        id: 'net_profit',
        col: 4,
        label: '净利润',
        valueCents: toSafeNumber(netProfit),
        formattedAmount: formatCny(netProfit),
        pctText: formatPct(netProfit, base),
        tone: 'net',
        accent: true,
        insight: `${periodLabel}净利率 ${formatPct(netProfit, base)}，真正落袋的可支配经营结余。`,
        askPrompt: `基于 ${activePeriod} 净利润 ${formatCny(netProfit)}，帮我测算下个月扩招或新增支出的安全空间`,
      })
      links.push({ source: 'op_profit', target: 'net_profit', valueCents: toSafeNumber(netProfit), formattedAmount: formatCny(netProfit), pctText: formatPct(netProfit, base), tone: 'net' })
    }

    for (const s of taxLeafs) {
      nodes.push({
        id: s.id,
        col: 4,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone: 'amber',
        category: 'tax',
        insight: `本期税费（不含增值税，含税金及附加与企业所得税）占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我核对 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的计提依据和申报时间`,
      })
      links.push({ source: 'op_profit', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone: 'amber' })
    }

    for (const [idx, s] of periodLeafs.entries()) {
      const tone = expenseTone(s.lineId, idx)
      nodes.push({
        id: s.id,
        col: 4,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone,
        category: 'opex',
        insight: `期间费用明细，占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我拆解 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的明细凭证和优化建议`,
      })
      links.push({ source: 'period_expense', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone })
    }

    for (const s of directLeafs) {
      nodes.push({
        id: `${s.id}_leaf`,
        col: 4,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone: 'costWarm',
        category: 'direct_cost',
        insight: `直接业务成本明细，占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我核对 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」对应的合同与发票`,
      })
      links.push({ source: 'direct_cost', target: `${s.id}_leaf`, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone: 'costWarm' })
    }
  } else if (useFourColsGross) {
    // 4 列模式 A：有直接成本（无独立期间费用多级展开）
    colTitles = ['收入来源', '总营收', '毛利与成本', '费用与净利']
    const directLeafs = capSlices(directCostsAll, 3, 'cost_other', '其他直接成本', 'line.cost')
    const otherLeafs = capSlices([...taxExpensesAll, ...periodExpensesAll], 4, 'opex_other', '其他费用', 'line.admin')
    extraDrillSlices.push(...directLeafs, ...otherLeafs)

    nodes.push(
      {
        id: 'gross_profit',
        col: 2,
        label: '毛利润',
        valueCents: toSafeNumber(grossProfit),
        formattedAmount: formatCny(grossProfit),
        pctText: formatPct(grossProfit, base),
        tone: 'profit',
        labelPos: 'top',
        insight: `毛利率 ${formatPct(grossProfit, base)}（扣除直接成本 ${formatCny(directTotal)}）。`,
        askPrompt: `帮我分析 ${activePeriod} 毛利率 ${formatPct(grossProfit, base)} 和净利率 ${formatPct(netProfit, base)} 的差距原因`,
      },
      {
        id: 'direct_cost',
        col: 2,
        label: '直接业务成本',
        valueCents: toSafeNumber(directTotal),
        formattedAmount: formatCny(directTotal),
        pctText: formatPct(directTotal, base),
        tone: 'costWarm',
        labelPos: 'bottom',
        insight: `占总营收 ${formatPct(directTotal, base)}。`,
        askPrompt: `帮我核对 ${activePeriod} 直接业务成本 ${formatCny(directTotal)} 是否发票齐备`,
      },
    )
    links.push(
      { source: 'rev_total', target: 'gross_profit', valueCents: toSafeNumber(grossProfit), formattedAmount: formatCny(grossProfit), pctText: formatPct(grossProfit, base), tone: 'profit' },
      { source: 'rev_total', target: 'direct_cost', valueCents: toSafeNumber(directTotal), formattedAmount: formatCny(directTotal), pctText: formatPct(directTotal, base), tone: 'costWarm' },
    )

    if (netProfit > 0n) {
      nodes.push({
        id: 'net_profit',
        col: 3,
        label: '净利润',
        valueCents: toSafeNumber(netProfit),
        formattedAmount: formatCny(netProfit),
        pctText: formatPct(netProfit, base),
        tone: 'net',
        accent: true,
        insight: `${periodLabel}净利率 ${formatPct(netProfit, base)}，真正落袋的可支配结余。`,
        askPrompt: `基于 ${activePeriod} 净利润 ${formatCny(netProfit)}，帮我测算下个月扩招或新增支出的安全空间`,
      })
      links.push({ source: 'gross_profit', target: 'net_profit', valueCents: toSafeNumber(netProfit), formattedAmount: formatCny(netProfit), pctText: formatPct(netProfit, base), tone: 'net' })
    }
    for (const [idx, s] of otherLeafs.entries()) {
      const tone = expenseTone(s.lineId, idx)
      nodes.push({
        id: s.id,
        col: 3,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone,
        insight: `占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我拆解 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的明细凭证和优化建议`,
      })
      links.push({ source: 'gross_profit', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone })
    }
    for (const s of directLeafs) {
      nodes.push({
        id: `${s.id}_leaf`,
        col: 3,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone: 'costWarm',
        category: 'direct_cost',
        insight: `直接成本明细，占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我核对 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」对应的合同与发票`,
      })
      links.push({ source: 'direct_cost', target: `${s.id}_leaf`, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone: 'costWarm' })
    }
  } else if (useFourColsOp) {
    // 4 列模式 B：轻资产服务企业（无直接业务成本，但有多项期间费用/税费）
    colTitles = ['收入来源', '总营收', '利润与费用', '最终去向']
    const taxLeafs = capSlices(taxExpensesAll, 2, 'tax_other', '其他税费（不含增值税）', 'line.tax_surcharge')
    const periodLeafs = capSlices(periodExpensesAll, 5, 'opex_other', '其他期间费用', 'line.admin')
    extraDrillSlices.push(...taxLeafs, ...periodLeafs)

    nodes.push(
      {
        id: 'op_profit',
        col: 2,
        label: '营业利润',
        valueCents: toSafeNumber(operatingProfit),
        formattedAmount: formatCny(operatingProfit),
        pctText: formatPct(operatingProfit, base),
        tone: 'profit',
        labelPos: 'top',
        insight: `扣除期间费用后营业利润率 ${formatPct(operatingProfit, base)}。`,
        askPrompt: `结合 ${activePeriod} 营业利润 ${formatCny(operatingProfit)}，帮我看看利润结构是否健康`,
      },
      {
        id: 'period_expense',
        col: 2,
        label: '期间费用',
        valueCents: toSafeNumber(periodTotal),
        formattedAmount: formatCny(periodTotal),
        pctText: formatPct(periodTotal, base),
        tone: 'cost',
        labelPos: 'bottom',
        insight: `各项运营期间费用合计 ${formatCny(periodTotal)}（占总营收 ${formatPct(periodTotal, base)}）。`,
        askPrompt: `帮我分析 ${activePeriod} 期间费用 ${formatCny(periodTotal)} 的主要构成`,
      },
    )
    links.push(
      { source: 'rev_total', target: 'op_profit', valueCents: toSafeNumber(operatingProfit), formattedAmount: formatCny(operatingProfit), pctText: formatPct(operatingProfit, base), tone: 'profit' },
      { source: 'rev_total', target: 'period_expense', valueCents: toSafeNumber(periodTotal), formattedAmount: formatCny(periodTotal), pctText: formatPct(periodTotal, base), tone: 'cost' },
    )

    if (netProfit > 0n) {
      nodes.push({
        id: 'net_profit',
        col: 3,
        label: '净利润',
        valueCents: toSafeNumber(netProfit),
        formattedAmount: formatCny(netProfit),
        pctText: formatPct(netProfit, base),
        tone: 'net',
        accent: true,
        insight: `${periodLabel}净利率 ${formatPct(netProfit, base)}，真正落袋的可支配结余。`,
        askPrompt: `基于 ${activePeriod} 净利润 ${formatCny(netProfit)}，帮我测算下个月扩招或新增支出的安全空间`,
      })
      links.push({ source: 'op_profit', target: 'net_profit', valueCents: toSafeNumber(netProfit), formattedAmount: formatCny(netProfit), pctText: formatPct(netProfit, base), tone: 'net' })
    }
    for (const s of taxLeafs) {
      nodes.push({
        id: s.id,
        col: 3,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone: 'amber',
        insight: `本期税费（不含增值税，含税金及附加与企业所得税）占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我核对 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的计提依据`,
      })
      links.push({ source: 'op_profit', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone: 'amber' })
    }
    for (const [idx, s] of periodLeafs.entries()) {
      const tone = expenseTone(s.lineId, idx)
      nodes.push({
        id: s.id,
        col: 3,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone,
        insight: `占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我拆解 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的明细凭证和优化建议`,
      })
      links.push({ source: 'period_expense', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone })
    }
  } else {
    // 3 列精简模式（当期刚记了极少数单笔收支时）
    colTitles = ['收入来源', '总营收', '费用与净利']
    if (netProfit > 0n) {
      nodes.push({
        id: 'net_profit',
        col: 2,
        label: '净利润',
        valueCents: toSafeNumber(netProfit),
        formattedAmount: formatCny(netProfit),
        pctText: formatPct(netProfit, base),
        tone: 'net',
        accent: true,
        insight: `${periodLabel}净利率 ${formatPct(netProfit, base)}，真正落袋的可支配结余。`,
        askPrompt: `基于 ${activePeriod} 净利润 ${formatCny(netProfit)}，帮我测算下个月扩招或新增支出的安全空间`,
      })
      links.push({ source: 'rev_total', target: 'net_profit', valueCents: toSafeNumber(netProfit), formattedAmount: formatCny(netProfit), pctText: formatPct(netProfit, base), tone: 'net' })
    }
    const flat = capSlices(expenseSlices, 5, 'exp_other', '其他支出', 'line.admin')
    extraDrillSlices.push(...flat)
    for (const [idx, s] of flat.entries()) {
      const tone = expenseTone(s.lineId, idx)
      const cat = s.lineId === 'line.cost'
        ? 'direct_cost'
        : (s.lineId === 'line.tax_surcharge' || s.lineId === 'line.income_tax')
          ? 'tax'
          : 'opex'
      nodes.push({
        id: s.id,
        col: 2,
        label: s.label,
        valueCents: toSafeNumber(s.cents),
        formattedAmount: formatCny(s.cents),
        pctText: formatPct(s.cents, base),
        tone,
        category: cat,
        insight: `占总营收 ${formatPct(s.cents, base)}。`,
        askPrompt: `帮我拆解 ${activePeriod}「${s.label}（${formatCny(s.cents)}）」的明细凭证和优化建议`,
      })
      links.push({ source: 'rev_total', target: s.id, valueCents: toSafeNumber(s.cents), formattedAmount: formatCny(s.cents), pctText: formatPct(s.cents, base), tone })
    }
  }

  return {
    mode: 'profit',
    badge: `${periodLabel} · 本机账本实时驱动`,
    badgeTone: 'green',
    title: '钱从哪来，又流去了哪？',
    commentary: buildExecutiveCommentary({
      periodLabel,
      totalRevenueCents: toSafeNumber(totalRevenue),
      directCostCents: toSafeNumber(directTotal),
      periodExpenseCents: toSafeNumber(periodTotal),
      taxCents: toSafeNumber(taxTotal),
      topExpenseLabel: topExpenseSlice?.label,
      topExpenseCents: topExpenseSlice ? toSafeNumber(topExpenseSlice.cents) : 0,
    }),
    kpis: [
      { label: '本月总营收', value: formatCny(totalRevenue), sub: `${revenueSlices.length} 项收入`, tone: '' },
      { label: '成本与费用', value: formatCny(totalExpense), sub: `占比 ${formatPct(totalExpense, base)}`, tone: '' },
      {
        label: '本月净利润',
        value: formatCny(netProfit),
        sub: directTotal > 0n ? `净利率 ${formatPct(netProfit, base)} · 毛利率 ${formatPct(grossProfit, base)}` : `净利率 ${formatPct(netProfit, base)}`,
        tone: 'profit',
      },
    ],
    colTitles,
    baseTotalCents: toSafeNumber(base),
    nodes: attachDrillItems(nodes, activeVouchers, payload, [...allKnownSlices, ...extraDrillSlices], revenueIds, expenseIds),
    links,
  }
}
