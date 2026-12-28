/**
 * 桑基图「经营试玩沙盘」纯前端/服务端共享引擎（零 Node 依赖、零 SQLite 写入）。
 *
 * 设计铁律（对齐《张姐办公室-建档后新手村与玩法中心产品逻辑方案》）：
 * 1. 严格隔离：所有示例试玩、口述/截图试算与假设推演均仅在独立沙盘内存态运行，绝不污染正式账本与对话记忆；
 * 2. 局部数据温和容错：仅收入 / 仅支出均画半边虚线占位，存疑数字标黄可原地改数，无关图人话接住不甩红字报错；
 * 3. 与正式账本共用同一套几何布局与色板，支持一键「把本月真账克隆进沙盘推演」。
 */

export type SankeyTone =
  | 'income'
  | 'income2'
  | 'income3'
  | 'hub'
  | 'profit'
  | 'net'
  | 'cost'
  | 'costWarm'
  | 'costSoft'
  | 'amber'
  | 'muted'

export interface SankeyKpiItem {
  readonly label: string
  readonly value: string
  readonly sub: string
  readonly tone: '' | 'profit' | 'loss'
}

export interface SankeyDrillItem {
  readonly id: string
  readonly title: string
  readonly date?: string
  readonly voucherNo?: string
  readonly amountCents: number
  readonly formattedAmount: string
  readonly category?: 'revenue' | 'direct_cost' | 'opex' | 'tax'
  readonly uncertain?: boolean
  readonly uncertainReason?: string
}

export interface SankeyNodeData {
  readonly id: string
  readonly col: number
  readonly label: string
  readonly valueCents: number
  readonly formattedAmount: string
  readonly pctText: string
  readonly tone: SankeyTone
  readonly insight: string
  readonly askPrompt: string
  readonly dashed?: boolean
  readonly accent?: boolean
  readonly accentLoss?: boolean
  readonly labelPos?: 'top' | 'bottom'
  readonly uncertain?: boolean
  readonly uncertainReason?: string
  readonly category?: 'revenue' | 'direct_cost' | 'opex' | 'tax'
  readonly drillItems?: readonly SankeyDrillItem[]
}

export interface SankeyLinkData {
  readonly source: string
  readonly target: string
  readonly valueCents: number
  readonly formattedAmount: string
  readonly pctText: string
  readonly tone: SankeyTone
  readonly dashed?: boolean
}

export interface WorkbenchSankeyModel {
  readonly mode: 'empty' | 'profit' | 'loss' | 'partial' | 'partial_expense'
  readonly badge: string
  readonly badgeTone: 'green' | 'amber' | 'coral' | 'neutral'
  readonly title: string
  readonly emptyHeadline?: string
  readonly emptyDetail?: string
  readonly commentary?: string
  readonly isTrial?: boolean
  readonly kpis: readonly SankeyKpiItem[]
  readonly colTitles: readonly string[]
  readonly baseTotalCents: number
  readonly nodes: readonly SankeyNodeData[]
  readonly links: readonly SankeyLinkData[]
}

export type SankeyTrialCategory = 'revenue' | 'direct_cost' | 'opex' | 'tax'

export interface SankeyTrialItem {
  readonly id: string
  readonly label: string
  readonly amountCents: number
  readonly category: SankeyTrialCategory
  readonly uncertain?: boolean
  readonly uncertainReason?: string
}

export type SankeyTrialDocumentClass = 'sample' | 'informal_draft' | 'formal_compliant'

export interface SankeyTrialDraft {
  readonly title: string
  readonly sourceLabel: string
  readonly documentClass: SankeyTrialDocumentClass
  readonly fileName?: string
  readonly gentleNotice?: string
  readonly rawPreviewLines?: readonly string[]
  readonly items: readonly SankeyTrialItem[]
}

export interface SankeyTrialLevers {
  /** 增招员工人数（每人按 ¥15,000/月综合人力成本推演） */
  readonly extraHeadcount: number
  /** 新签项目单数（每单按 ¥80,000 营收推演） */
  readonly extraDeals: number
  /** 期间费用降本比例（如 15 表示 -15%） */
  readonly opexCutPct: number
}

export const DEFAULT_TRIAL_LEVERS: SankeyTrialLevers = {
  extraHeadcount: 0,
  extraDeals: 0,
  opexCutPct: 0,
}

export interface SankeyTrialParseResult {
  readonly status: 'ok' | 'irrelevant'
  readonly documentClass: 'informal_draft' | 'formal_compliant'
  readonly items: readonly SankeyTrialItem[]
  readonly gentleMessage?: string
  readonly sourceLabel?: string
}

const INCOME_TONES: readonly SankeyTone[] = ['income', 'income2', 'income3']
const DIRECT_TONES: readonly SankeyTone[] = ['cost', 'costWarm', 'costSoft']
const OPEX_TONES: readonly SankeyTone[] = ['costWarm', 'cost', 'costSoft', 'amber', 'muted']

export function formatTrialCny(cents: number, compactZeroCents = true): string {
  const negative = cents < 0
  const abs = Math.round(Math.abs(cents))
  const yuan = Math.floor(abs / 100)
  const dec = abs % 100
  const grouped = String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const body = compactZeroCents && dec === 0 ? grouped : `${grouped}.${String(dec).padStart(2, '0')}`
  return `${negative ? '-' : ''}¥${body}`
}

export function formatTrialPct(part: number, total: number): string {
  if (total <= 0 || part <= 0) return '0.0%'
  return `${((part / total) * 100).toFixed(1)}%`
}

export function buildExecutiveCommentary(params: {
  readonly periodLabel: string
  readonly totalRevenueCents: number
  readonly directCostCents: number
  readonly periodExpenseCents: number
  readonly taxCents: number
  readonly topExpenseLabel?: string | undefined
  readonly topExpenseCents?: number | undefined
  readonly uncertainCount?: number | undefined
  readonly isTrial?: boolean | undefined
}): string {
  const {
    periodLabel,
    totalRevenueCents,
    directCostCents,
    periodExpenseCents,
    taxCents,
    topExpenseLabel,
    topExpenseCents = 0,
    uncertainCount = 0,
    isTrial = false,
  } = params
  const prefix = isTrial ? '沙盘点评：' : '张姐点评：'
  const totalExpenseCents = directCostCents + periodExpenseCents + taxCents
  const uncertainTail = uncertainCount > 0 ? ` 有 ${uncertainCount} 笔识别存疑（已标黄），点节点核对金额即可实时重算。` : ''

  if (totalRevenueCents > 0 && totalExpenseCents === 0) {
    return `${prefix}${periodLabel}已入账收入 ${formatTrialCny(totalRevenueCents)}，补齐房租、工资或采购支出后马上算出真实利润。${uncertainTail}`
  }
  if (totalRevenueCents === 0 && totalExpenseCents > 0) {
    return `${prefix}${periodLabel}已汇总支出 ${formatTrialCny(totalExpenseCents)}${topExpenseLabel ? `（大头为「${topExpenseLabel}」${formatTrialCny(topExpenseCents)}）` : ''}，补齐本月收入或随手口述营收，利润即刻成形。${uncertainTail}`
  }
  const netCents = totalRevenueCents - totalExpenseCents
  if (netCents < 0) {
    const gap = -netCents
    const topHint = topExpenseLabel ? `当前最大支出项是「${topExpenseLabel}」（${formatTrialCny(topExpenseCents)}），` : ''
    return `${prefix}${periodLabel}支出高于营收 ${formatTrialCny(gap)}，${topHint}建议优先核对大额成本或确认是否有未开票/未入账收入。${uncertainTail}`
  }
  const grossPct = directCostCents > 0
    ? `毛利率 ${formatTrialPct(totalRevenueCents - directCostCents, totalRevenueCents)}，`
    : ''
  const netPct = formatTrialPct(netCents, totalRevenueCents)
  const netRatio = totalRevenueCents > 0 ? netCents / totalRevenueCents : 0
  const health = netRatio >= 0.2 ? '整体盈利质量较健康' : netRatio >= 0.08 ? '盈利处于稳健区间' : '利润空间偏薄，建议重点盯紧费用占比'
  const topHint = topExpenseLabel && topExpenseCents > 0
    ? `；最大支出项为「${topExpenseLabel}」（占营收 ${formatTrialPct(topExpenseCents, totalRevenueCents)}）`
    : ''
  return `${prefix}${periodLabel}${grossPct}净利率 ${netPct}，${health}${topHint}。${uncertainTail}`
}

/** 建档后「公司资金流向图」内置示例（接地气小微科技服务公司月度手记，严格仅在沙盘内存运行）。 */
export const SAMPLE_SANKEY_TRIAL: SankeyTrialDraft = {
  title: '示例企业 · 11 月经营资金流向',
  sourceLabel: '示例：微信手记 + 零散账单（3 秒自动成图）',
  documentClass: 'sample',
  rawPreviewLines: [
    '【模拟原始手记 · 老板随手记在备忘录里的 11 月流水】',
    '11.05 收到星澜互动技术开发尾款 10.8 万',
    '11.11 明川企业顾问咨询费进账 4.2 万',
    '11.16 配套智能终端硬件卖了 1.8 万',
    '11.08 办公室房租转出 13,000 元',
    '11.12 研发外包打款 2.6 万；阿里云服务器 1.2 万',
    '11.15 发 4 个人工资合计 4.4 万，公司社保扣了 1.1 万',
    '11.22 客户差旅 + 招待餐费零碎报销大概 6,000？（手写字迹较草）',
    '11.30 预估本月附加税 + 企业所得税 3,200 元',
  ],
  items: [
    { id: 'sm_rev_1', label: '技术开发服务', amountCents: 10_800_000, category: 'revenue' },
    { id: 'sm_rev_2', label: '企业顾问咨询', amountCents: 4_200_000, category: 'revenue' },
    { id: 'sm_rev_3', label: '配套硬件销售', amountCents: 1_800_000, category: 'revenue' },
    { id: 'sm_dc_1', label: '研发外包服务', amountCents: 2_600_000, category: 'direct_cost' },
    { id: 'sm_dc_2', label: '云服务器算力', amountCents: 1_200_000, category: 'direct_cost' },
    { id: 'sm_op_1', label: '员工工资薪酬', amountCents: 4_400_000, category: 'opex' },
    { id: 'sm_op_2', label: '单位社保缴费', amountCents: 1_100_000, category: 'opex' },
    { id: 'sm_op_3', label: '办公场地房租', amountCents: 1_300_000, category: 'opex' },
    {
      id: 'sm_op_4',
      label: '差旅与招待费',
      amountCents: 600_000,
      category: 'opex',
      uncertain: true,
      uncertainReason: '示例手写草稿写着「大概 6,000？」——点击这里可直接改数体验实时重算',
    },
    { id: 'sm_tx_1', label: '税费（不含增值税）', amountCents: 320_000, category: 'tax' },
  ],
}

export function applyTrialLevers(
  baseItems: readonly SankeyTrialItem[],
  levers: SankeyTrialLevers,
): SankeyTrialItem[] {
  const cutFactor = levers.opexCutPct > 0 ? Math.max(0.1, (100 - levers.opexCutPct) / 100) : 1
  const out: SankeyTrialItem[] = baseItems
    .filter(item => item.amountCents > 0)
    .map(item => {
      if (item.category === 'opex' && cutFactor < 1) {
        return {
          ...item,
          amountCents: Math.max(100, Math.round(item.amountCents * cutFactor)),
        }
      }
      return { ...item }
    })

  if (levers.extraDeals > 0) {
    out.push({
      id: '__lever_deals__',
      label: `推演·新签${levers.extraDeals}个大单`,
      amountCents: levers.extraDeals * 8_000_000,
      category: 'revenue',
    })
  }
  if (levers.extraHeadcount > 0) {
    out.push({
      id: '__lever_hire__',
      label: `推演·增招${levers.extraHeadcount}人成本`,
      amountCents: levers.extraHeadcount * 1_500_000,
      category: 'opex',
    })
  }
  return out
}

function capTrialGroup(
  items: readonly SankeyTrialItem[],
  maxCount: number,
  otherId: string,
  otherLabel: string,
  category: SankeyTrialCategory,
): { readonly id: string; readonly label: string; readonly amountCents: number; readonly members: readonly SankeyTrialItem[] }[] {
  const sorted = [...items].filter(i => i.amountCents > 0).sort((a, b) => b.amountCents - a.amountCents)
  if (sorted.length <= maxCount) {
    return sorted.map(i => ({ id: i.id, label: i.label, amountCents: i.amountCents, members: [i] }))
  }
  const head = sorted.slice(0, maxCount - 1).map(i => ({ id: i.id, label: i.label, amountCents: i.amountCents, members: [i] }))
  const tail = sorted.slice(maxCount - 1)
  const tailSum = tail.reduce((s, i) => s + i.amountCents, 0)
  return [
    ...head,
    { id: otherId, label: `${otherLabel}(${tail.length}项)`, amountCents: tailSum, members: tail.map(t => ({ ...t, category })) },
  ]
}

function toDrillItems(members: readonly SankeyTrialItem[]): SankeyDrillItem[] {
  return members.map(m => ({
    id: m.id,
    title: m.label,
    amountCents: m.amountCents,
    formattedAmount: formatTrialCny(m.amountCents),
    category: m.category,
    ...(m.uncertain ? { uncertain: true, uncertainReason: m.uncertainReason } : {}),
  }))
}

/** 根据沙盘条目 + 推演筹码构建完整的动态桑基图模型（零外部依赖，可直接在浏览器 1ms 内重算）。 */
export function buildTrialSankeyModel(
  draft: SankeyTrialDraft,
  levers: SankeyTrialLevers = DEFAULT_TRIAL_LEVERS,
): WorkbenchSankeyModel {
  const effective = applyTrialLevers(draft.items, levers)
  const revs = effective.filter(i => i.category === 'revenue')
  const directs = effective.filter(i => i.category === 'direct_cost')
  const opexs = effective.filter(i => i.category === 'opex')
  const taxes = effective.filter(i => i.category === 'tax')

  const totalRevenue = revs.reduce((s, i) => s + i.amountCents, 0)
  const directTotal = directs.reduce((s, i) => s + i.amountCents, 0)
  const opexTotal = opexs.reduce((s, i) => s + i.amountCents, 0)
  const taxTotal = taxes.reduce((s, i) => s + i.amountCents, 0)
  const totalExpense = directTotal + opexTotal + taxTotal
  const uncertainCount = effective.filter(i => i.uncertain).length

  const allExpensesSorted = [...directs, ...opexs, ...taxes].sort((a, b) => b.amountCents - a.amountCents)
  const topExpense = allExpensesSorted[0]

  const leverTag = [
    levers.extraDeals > 0 ? `+${levers.extraDeals}大单` : '',
    levers.extraHeadcount > 0 ? `+${levers.extraHeadcount}人` : '',
    levers.opexCutPct > 0 ? `费用-${levers.opexCutPct}%` : '',
  ].filter(Boolean).join(' · ')
  const badgePrefix = draft.documentClass === 'sample' ? '演示示例' : '试算沙盘'
  const badgeSuffix = leverTag ? ` · 推演(${leverTag})` : ' · 不写入正式账本'

  if (totalRevenue === 0 && totalExpense === 0) {
    return {
      mode: 'empty',
      isTrial: true,
      badge: `${badgePrefix}${badgeSuffix}`,
      badgeTone: 'neutral',
      title: draft.title,
      emptyHeadline: '还没有试算收支数据',
      emptyDetail: '随手输入几笔收支或上传一张账单截图，3 秒生成动态流向图。',
      kpis: [
        { label: '试算总营收', value: '¥0', sub: '等待输入', tone: '' },
        { label: '试算总支出', value: '¥0', sub: '等待输入', tone: '' },
        { label: '预计净利润', value: '¥0', sub: '输入后实时算', tone: '' },
      ],
      colTitles: [],
      baseTotalCents: 0,
      nodes: [],
      links: [],
    }
  }

  const revGroups = capTrialGroup(revs, 5, 'tr_rev_other', '其他收入', 'revenue')
  const directGroups = capTrialGroup(directs, 3, 'tr_dc_other', '其他成本', 'direct_cost')
  const opexGroups = capTrialGroup(opexs, 5, 'tr_op_other', '其他费用', 'opex')
  const taxGroups = capTrialGroup(taxes, 2, 'tr_tx_other', '其他税费（不含增值税）', 'tax')

  const commentary = buildExecutiveCommentary({
    periodLabel: '本次试算',
    totalRevenueCents: totalRevenue,
    directCostCents: directTotal,
    periodExpenseCents: opexTotal,
    taxCents: taxTotal,
    topExpenseLabel: topExpense?.label,
    topExpenseCents: topExpense?.amountCents,
    uncertainCount,
    isTrial: true,
  })

  // 1. 仅有收入、尚无支出：右侧虚线占位（不伪造假预估金额）
  if (totalRevenue > 0 && totalExpense === 0) {
    const estCost = Math.round(totalRevenue * 0.55)
    const estNet = totalRevenue - estCost
    const nodes: SankeyNodeData[] = [
      ...revGroups.map((g, idx) => {
        const unc = g.members.find(m => m.uncertain)
        return {
          id: g.id,
          col: 0,
          label: g.label,
          valueCents: g.amountCents,
          formattedAmount: formatTrialCny(g.amountCents),
          pctText: formatTrialPct(g.amountCents, totalRevenue),
          tone: INCOME_TONES[idx % INCOME_TONES.length]!,
          insight: `试算收入 ${formatTrialCny(g.amountCents)}（占总收入 ${formatTrialPct(g.amountCents, totalRevenue)}）。`,
          askPrompt: '',
          ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
          drillItems: toDrillItems(g.members),
        }
      }),
      {
        id: 'rev_total',
        col: 1,
        label: '已输入总收入',
        valueCents: totalRevenue,
        formattedAmount: formatTrialCny(totalRevenue),
        pctText: '100.0%',
        tone: 'hub',
        labelPos: 'top',
        insight: `当前已输入收入 ${formatTrialCny(totalRevenue)}，补一句支出即可算出利润。`,
        askPrompt: '',
        drillItems: toDrillItems(revs),
      },
      {
        id: 'wait_net',
        col: 2,
        label: '预计净利（待补支出）',
        valueCents: estNet,
        formattedAmount: '待核算',
        pctText: '补支出即出',
        tone: 'net',
        dashed: true,
        insight: '在上方口述框补一句房租、工资等支出，右边净利立刻活起来。',
        askPrompt: '',
      },
      {
        id: 'wait_cost',
        col: 2,
        label: '成本与费用（待补）',
        valueCents: estCost,
        formattedAmount: '待补录',
        pctText: '点击可口述补齐',
        tone: 'muted',
        dashed: true,
        insight: '随手输入如「房租 1.2 万，工资 4 万」，立刻自动补全右侧支出流向。',
        askPrompt: '',
      },
    ]
    const links: SankeyLinkData[] = [
      ...revGroups.map((g, idx) => ({
        source: g.id,
        target: 'rev_total',
        valueCents: g.amountCents,
        formattedAmount: formatTrialCny(g.amountCents),
        pctText: formatTrialPct(g.amountCents, totalRevenue),
        tone: INCOME_TONES[idx % INCOME_TONES.length]!,
      })),
      { source: 'rev_total', target: 'wait_net', valueCents: estNet, formattedAmount: '待核算', pctText: '待补', tone: 'net', dashed: true },
      { source: 'rev_total', target: 'wait_cost', valueCents: estCost, formattedAmount: '待补录', pctText: '待补', tone: 'muted', dashed: true },
    ]
    return {
      mode: 'partial',
      isTrial: true,
      badge: `${badgePrefix} · 已录收入，支出待补`,
      badgeTone: 'amber',
      title: '已画出收入流向，补一句支出即算净利',
      commentary,
      kpis: [
        { label: '试算总营收', value: formatTrialCny(totalRevenue), sub: `${revs.length} 笔收入`, tone: '' },
        { label: '成本与费用', value: '待补录', sub: '口述或传图即补全', tone: '' },
        { label: '预计净利润', value: '待核算', sub: '补齐支出后实时算出', tone: '' },
      ],
      colTitles: ['收入来源', '已输入总收入', '去向（待补）'],
      baseTotalCents: totalRevenue,
      nodes,
      links,
    }
  }

  // 2. 仅有支出、尚无收入：左侧虚线占位「收入待补」（对齐 md L114）
  if (totalRevenue === 0 && totalExpense > 0) {
    const expGroups = capTrialGroup([...directs, ...opexs, ...taxes], 6, 'tr_exp_other', '其他支出', 'opex')
    const nodes: SankeyNodeData[] = [
      {
        id: 'wait_rev',
        col: 0,
        label: '本月收入（待补）',
        valueCents: totalExpense,
        formattedAmount: '待补录',
        pctText: '口述收入即算净利',
        tone: 'income',
        dashed: true,
        insight: '已先画出支出结构；补一句本月大概收入，即可立刻算出盈亏。',
        askPrompt: '',
      },
      {
        id: 'expense_pool',
        col: 1,
        label: '已汇总总支出',
        valueCents: totalExpense,
        formattedAmount: formatTrialCny(totalExpense),
        pctText: '100.0%',
        tone: 'hub',
        labelPos: 'top',
        insight: `已识别 ${allExpensesSorted.length} 笔支出，合计 ${formatTrialCny(totalExpense)}。`,
        askPrompt: '',
        drillItems: toDrillItems(allExpensesSorted),
      },
      ...expGroups.map((g, idx) => {
        const unc = g.members.find(m => m.uncertain)
        return {
          id: g.id,
          col: 2,
          label: g.label,
          valueCents: g.amountCents,
          formattedAmount: formatTrialCny(g.amountCents),
          pctText: formatTrialPct(g.amountCents, totalExpense),
          tone: OPEX_TONES[idx % OPEX_TONES.length]!,
          insight: `占已录支出 ${formatTrialPct(g.amountCents, totalExpense)}。`,
          askPrompt: '',
          ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
          drillItems: toDrillItems(g.members),
        }
      }),
    ]
    const links: SankeyLinkData[] = [
      { source: 'wait_rev', target: 'expense_pool', valueCents: totalExpense, formattedAmount: '待补录', pctText: '待补', tone: 'income', dashed: true },
      ...expGroups.map((g, idx) => ({
        source: 'expense_pool',
        target: g.id,
        valueCents: g.amountCents,
        formattedAmount: formatTrialCny(g.amountCents),
        pctText: formatTrialPct(g.amountCents, totalExpense),
        tone: OPEX_TONES[idx % OPEX_TONES.length]!,
      })),
    ]
    return {
      mode: 'partial_expense',
      isTrial: true,
      badge: `${badgePrefix} · 已录支出，收入待补`,
      badgeTone: 'amber',
      title: '已画出支出结构，补一句收入即算净利',
      commentary,
      kpis: [
        { label: '试算总营收', value: '待补录', sub: '口述收入即算出净利', tone: '' },
        { label: '已汇总支出', value: formatTrialCny(totalExpense), sub: `${allExpensesSorted.length} 笔支出`, tone: '' },
        { label: '预计净利润', value: '待核算', sub: '补齐收入后实时算出', tone: '' },
      ],
      colTitles: ['收入（待补）', '已汇总总支出', '支出明细'],
      baseTotalCents: totalExpense,
      nodes,
      links,
    }
  }

  // 3. 亏损态（收入 > 0 且 支出 > 收入）
  if (totalExpense > totalRevenue) {
    const gap = totalExpense - totalRevenue
    const base = totalExpense
    const otherGroups = capTrialGroup([...opexs, ...taxes], 5, 'tr_loss_other', '其他费用', 'opex')
    const otherTotal = opexTotal + taxTotal
    const useFourCols = directTotal > 0 && otherTotal > 0
    const nodes: SankeyNodeData[] = [
      ...revGroups.map((g, idx) => {
        const unc = g.members.find(m => m.uncertain)
        return {
          id: g.id,
          col: 0,
          label: g.label,
          valueCents: g.amountCents,
          formattedAmount: formatTrialCny(g.amountCents),
          pctText: formatTrialPct(g.amountCents, base),
          tone: INCOME_TONES[idx % INCOME_TONES.length]!,
          insight: `试算收入 ${formatTrialCny(g.amountCents)}。`,
          askPrompt: '',
          ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
          drillItems: toDrillItems(g.members),
        }
      }),
      {
        id: 'loss_gap',
        col: 0,
        label: '经营亏损缺口',
        valueCents: gap,
        formattedAmount: formatTrialCny(gap),
        pctText: formatTrialPct(gap, base),
        tone: 'cost',
        dashed: true,
        accentLoss: true,
        insight: `当前推演/试算下支出高于营收 ${formatTrialCny(gap)}，需动用留存资金补口。`,
        askPrompt: '',
      },
      {
        id: 'expense_pool',
        col: 1,
        label: '总资金支出池',
        valueCents: base,
        formattedAmount: formatTrialCny(base),
        pctText: '100.0%',
        tone: 'hub',
        labelPos: 'top',
        insight: `营收 ${formatTrialCny(totalRevenue)} + 亏损缺口 ${formatTrialCny(gap)} = 总支出 ${formatTrialCny(base)}。`,
        askPrompt: '',
        drillItems: toDrillItems(allExpensesSorted),
      },
    ]
    const links: SankeyLinkData[] = [
      ...revGroups.map((g, idx) => ({
        source: g.id,
        target: 'expense_pool',
        valueCents: g.amountCents,
        formattedAmount: formatTrialCny(g.amountCents),
        pctText: formatTrialPct(g.amountCents, base),
        tone: INCOME_TONES[idx % INCOME_TONES.length]!,
      })),
      {
        source: 'loss_gap',
        target: 'expense_pool',
        valueCents: gap,
        formattedAmount: formatTrialCny(gap),
        pctText: formatTrialPct(gap, base),
        tone: 'cost',
        dashed: true,
      },
    ]
    if (useFourCols) {
      nodes.push(
        {
          id: 'period_expense',
          col: 2,
          label: '期间费用与税费',
          valueCents: otherTotal,
          formattedAmount: formatTrialCny(otherTotal),
          pctText: formatTrialPct(otherTotal, base),
          tone: 'costWarm',
          labelPos: 'top',
          insight: `期间费用与税费合计 ${formatTrialCny(otherTotal)}。`,
          askPrompt: '',
          drillItems: toDrillItems([...opexs, ...taxes]),
        },
        {
          id: 'direct_cost',
          col: 2,
          label: '直接业务成本',
          valueCents: directTotal,
          formattedAmount: formatTrialCny(directTotal),
          pctText: formatTrialPct(directTotal, base),
          tone: 'cost',
          labelPos: 'bottom',
          insight: `直接成本合计 ${formatTrialCny(directTotal)}。`,
          askPrompt: '',
          drillItems: toDrillItems(directs),
        },
      )
      links.push(
        { source: 'expense_pool', target: 'period_expense', valueCents: otherTotal, formattedAmount: formatTrialCny(otherTotal), pctText: formatTrialPct(otherTotal, base), tone: 'costWarm' },
        { source: 'expense_pool', target: 'direct_cost', valueCents: directTotal, formattedAmount: formatTrialCny(directTotal), pctText: formatTrialPct(directTotal, base), tone: 'cost' },
      )
      for (const [idx, g] of otherGroups.entries()) {
        const unc = g.members.find(m => m.uncertain)
        const tone = OPEX_TONES[idx % OPEX_TONES.length]!
        nodes.push({
          id: g.id,
          col: 3,
          label: g.label,
          valueCents: g.amountCents,
          formattedAmount: formatTrialCny(g.amountCents),
          pctText: formatTrialPct(g.amountCents, base),
          tone,
          insight: `占总支出 ${formatTrialPct(g.amountCents, base)}。`,
          askPrompt: '',
          ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
          drillItems: toDrillItems(g.members),
        })
        links.push({ source: 'period_expense', target: g.id, valueCents: g.amountCents, formattedAmount: formatTrialCny(g.amountCents), pctText: formatTrialPct(g.amountCents, base), tone })
      }
      for (const [idx, g] of directGroups.entries()) {
        const unc = g.members.find(m => m.uncertain)
        const tone = DIRECT_TONES[idx % DIRECT_TONES.length]!
        nodes.push({
          id: g.id,
          col: 3,
          label: g.label,
          valueCents: g.amountCents,
          formattedAmount: formatTrialCny(g.amountCents),
          pctText: formatTrialPct(g.amountCents, base),
          tone,
          insight: `直接成本，占总支出 ${formatTrialPct(g.amountCents, base)}。`,
          askPrompt: '',
          ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
          drillItems: toDrillItems(g.members),
        })
        links.push({ source: 'direct_cost', target: g.id, valueCents: g.amountCents, formattedAmount: formatTrialCny(g.amountCents), pctText: formatTrialPct(g.amountCents, base), tone })
      }
    } else {
      const flat = capTrialGroup([...directs, ...opexs, ...taxes], 6, 'tr_flat_exp', '其他支出', 'opex')
      for (const [idx, g] of flat.entries()) {
        const unc = g.members.find(m => m.uncertain)
        const tone = OPEX_TONES[idx % OPEX_TONES.length]!
        nodes.push({
          id: g.id,
          col: 2,
          label: g.label,
          valueCents: g.amountCents,
          formattedAmount: formatTrialCny(g.amountCents),
          pctText: formatTrialPct(g.amountCents, base),
          tone,
          insight: `占总支出 ${formatTrialPct(g.amountCents, base)}。`,
          askPrompt: '',
          ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
          drillItems: toDrillItems(g.members),
        })
        links.push({ source: 'expense_pool', target: g.id, valueCents: g.amountCents, formattedAmount: formatTrialCny(g.amountCents), pctText: formatTrialPct(g.amountCents, base), tone })
      }
    }
    return {
      mode: 'loss',
      isTrial: true,
      badge: `${badgePrefix} · 支出超营收${badgeSuffix}`,
      badgeTone: 'coral',
      title: draft.title,
      commentary,
      kpis: [
        { label: '试算总营收', value: formatTrialCny(totalRevenue), sub: `${revs.length} 项收入`, tone: '' },
        { label: '成本与费用', value: formatTrialCny(totalExpense), sub: `超出营收 ${formatTrialCny(gap)}`, tone: 'loss' },
        { label: '预计净利润', value: formatTrialCny(-gap), sub: '经营亏损（自动补口）', tone: 'loss' },
      ],
      colTitles: useFourCols ? ['资金来源与补口', '总资金池', '成本与费用', '支出明细'] : ['资金来源与补口', '总资金池', '支出明细'],
      baseTotalCents: base,
      nodes,
      links,
    }
  }

  // 4. 盈利态（自然展开 3 / 4 / 5 列）
  const grossProfit = totalRevenue - directTotal
  const operatingProfit = grossProfit - opexTotal
  const netProfit = totalRevenue - totalExpense

  const hasDirect = directTotal > 0
  const hasOpex = opexTotal > 0
  const hasTax = taxTotal > 0

  const useFiveCols = hasDirect && (hasOpex || hasTax)
  const useFourCols = !useFiveCols && ((hasDirect && directGroups.length > 1) || (hasOpex && (opexGroups.length > 1 || hasTax)))

  const finalCol = useFiveCols ? 4 : useFourCols ? 3 : 2
  const colTitles = useFiveCols
    ? ['收入来源', '总营收', '毛利与成本', '利润与费用', '最终去向']
    : useFourCols
      ? hasDirect
        ? ['收入来源', '总营收', '毛利与成本', '最终去向']
        : ['收入来源', '总营收', '利润与费用', '最终去向']
      : ['收入来源', '总营收', '利润与支出']

  const nodes: SankeyNodeData[] = [
    ...revGroups.map((g, idx) => {
      const unc = g.members.find(m => m.uncertain)
      return {
        id: g.id,
        col: 0,
        label: g.label,
        valueCents: g.amountCents,
        formattedAmount: formatTrialCny(g.amountCents),
        pctText: formatTrialPct(g.amountCents, totalRevenue),
        tone: INCOME_TONES[idx % INCOME_TONES.length]!,
        insight: `占总营收 ${formatTrialPct(g.amountCents, totalRevenue)}。`,
        askPrompt: '',
        ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
        drillItems: toDrillItems(g.members),
      }
    }),
    {
      id: 'rev_total',
      col: 1,
      label: '总营收',
      valueCents: totalRevenue,
      formattedAmount: formatTrialCny(totalRevenue),
      pctText: '100.0%',
      tone: 'hub',
      labelPos: 'top',
      insight: `试算总营收 ${formatTrialCny(totalRevenue)}，由 ${revs.length} 笔收入汇总。`,
      askPrompt: '',
      drillItems: toDrillItems(revs),
    },
  ]

  const links: SankeyLinkData[] = revGroups.map((g, idx) => ({
    source: g.id,
    target: 'rev_total',
    valueCents: g.amountCents,
    formattedAmount: formatTrialCny(g.amountCents),
    pctText: formatTrialPct(g.amountCents, totalRevenue),
    tone: INCOME_TONES[idx % INCOME_TONES.length]!,
  }))

  const pushNetNode = (sourceId: string) => {
    if (netProfit <= 0) return
    nodes.push({
      id: 'net_profit',
      col: finalCol,
      label: '预计净利润',
      valueCents: netProfit,
      formattedAmount: formatTrialCny(netProfit),
      pctText: formatTrialPct(netProfit, totalRevenue),
      tone: 'net',
      accent: true,
      insight: `扣完成本费用与税费后净赚 ${formatTrialCny(netProfit)}，净利率 ${formatTrialPct(netProfit, totalRevenue)}。`,
      askPrompt: '',
    })
    links.push({
      source: sourceId,
      target: 'net_profit',
      valueCents: netProfit,
      formattedAmount: formatTrialCny(netProfit),
      pctText: formatTrialPct(netProfit, totalRevenue),
      tone: 'net',
    })
  }

  const pushGroupList = (
    sourceId: string,
    groups: readonly { readonly id: string; readonly label: string; readonly amountCents: number; readonly members: readonly SankeyTrialItem[] }[],
    tones: readonly SankeyTone[],
    kindDesc: string,
  ) => {
    for (const [idx, g] of groups.entries()) {
      const unc = g.members.find(m => m.uncertain)
      const tone = tones[idx % tones.length]!
      nodes.push({
        id: g.id,
        col: finalCol,
        label: g.label,
        valueCents: g.amountCents,
        formattedAmount: formatTrialCny(g.amountCents),
        pctText: formatTrialPct(g.amountCents, totalRevenue),
        tone,
        insight: `${kindDesc}，占总营收 ${formatTrialPct(g.amountCents, totalRevenue)}。`,
        askPrompt: '',
        ...(unc ? { uncertain: true, uncertainReason: unc.uncertainReason } : {}),
        drillItems: toDrillItems(g.members),
      })
      links.push({
        source: sourceId,
        target: g.id,
        valueCents: g.amountCents,
        formattedAmount: formatTrialCny(g.amountCents),
        pctText: formatTrialPct(g.amountCents, totalRevenue),
        tone,
      })
    }
  }

  if (useFiveCols) {
    nodes.push(
      {
        id: 'gross_profit',
        col: 2,
        label: '毛利润',
        valueCents: grossProfit,
        formattedAmount: formatTrialCny(grossProfit),
        pctText: formatTrialPct(grossProfit, totalRevenue),
        tone: 'profit',
        labelPos: 'top',
        insight: `扣除直接成本后的毛利润，毛利率 ${formatTrialPct(grossProfit, totalRevenue)}。`,
        askPrompt: '',
      },
      {
        id: 'direct_cost',
        col: 2,
        label: '直接业务成本',
        valueCents: directTotal,
        formattedAmount: formatTrialCny(directTotal),
        pctText: formatTrialPct(directTotal, totalRevenue),
        tone: 'cost',
        labelPos: 'bottom',
        insight: `直接成本合计 ${formatTrialCny(directTotal)}，占营收 ${formatTrialPct(directTotal, totalRevenue)}。`,
        askPrompt: '',
        drillItems: toDrillItems(directs),
      },
    )
    links.push(
      { source: 'rev_total', target: 'gross_profit', valueCents: grossProfit, formattedAmount: formatTrialCny(grossProfit), pctText: formatTrialPct(grossProfit, totalRevenue), tone: 'profit' },
      { source: 'rev_total', target: 'direct_cost', valueCents: directTotal, formattedAmount: formatTrialCny(directTotal), pctText: formatTrialPct(directTotal, totalRevenue), tone: 'cost' },
    )
    if (operatingProfit > 0) {
      nodes.push({
        id: 'operating_profit',
        col: 3,
        label: '营业利润',
        valueCents: operatingProfit,
        formattedAmount: formatTrialCny(operatingProfit),
        pctText: formatTrialPct(operatingProfit, totalRevenue),
        tone: 'profit',
        labelPos: 'top',
        insight: `扣完期间费用后的营业利润 ${formatTrialCny(operatingProfit)}。`,
        askPrompt: '',
      })
      links.push({ source: 'gross_profit', target: 'operating_profit', valueCents: operatingProfit, formattedAmount: formatTrialCny(operatingProfit), pctText: formatTrialPct(operatingProfit, totalRevenue), tone: 'profit' })
    }
    if (hasOpex) {
      nodes.push({
        id: 'period_expense',
        col: 3,
        label: '期间费用',
        valueCents: opexTotal,
        formattedAmount: formatTrialCny(opexTotal),
        pctText: formatTrialPct(opexTotal, totalRevenue),
        tone: 'costWarm',
        labelPos: 'bottom',
        insight: `期间费用合计 ${formatTrialCny(opexTotal)}，占营收 ${formatTrialPct(opexTotal, totalRevenue)}。`,
        askPrompt: '',
        drillItems: toDrillItems(opexs),
      })
      links.push({ source: 'gross_profit', target: 'period_expense', valueCents: opexTotal, formattedAmount: formatTrialCny(opexTotal), pctText: formatTrialPct(opexTotal, totalRevenue), tone: 'costWarm' })
    }
    const netSource = operatingProfit > 0 ? 'operating_profit' : 'gross_profit'
    pushNetNode(netSource)
    if (hasTax) pushGroupList(netSource, taxGroups, ['amber', 'costSoft'], '税费（不含增值税）')
    if (hasOpex) pushGroupList('period_expense', opexGroups, OPEX_TONES, '期间费用')
    pushGroupList('direct_cost', directGroups, DIRECT_TONES, '直接成本')
  } else if (useFourCols) {
    if (hasDirect) {
      nodes.push(
        {
          id: 'gross_profit',
          col: 2,
          label: '毛利润',
          valueCents: grossProfit,
          formattedAmount: formatTrialCny(grossProfit),
          pctText: formatTrialPct(grossProfit, totalRevenue),
          tone: 'profit',
          labelPos: 'top',
          insight: `毛利率 ${formatTrialPct(grossProfit, totalRevenue)}。`,
          askPrompt: '',
        },
        {
          id: 'direct_cost',
          col: 2,
          label: '直接业务成本',
          valueCents: directTotal,
          formattedAmount: formatTrialCny(directTotal),
          pctText: formatTrialPct(directTotal, totalRevenue),
          tone: 'cost',
          labelPos: 'bottom',
          insight: `直接成本合计 ${formatTrialCny(directTotal)}。`,
          askPrompt: '',
          drillItems: toDrillItems(directs),
        },
      )
      links.push(
        { source: 'rev_total', target: 'gross_profit', valueCents: grossProfit, formattedAmount: formatTrialCny(grossProfit), pctText: formatTrialPct(grossProfit, totalRevenue), tone: 'profit' },
        { source: 'rev_total', target: 'direct_cost', valueCents: directTotal, formattedAmount: formatTrialCny(directTotal), pctText: formatTrialPct(directTotal, totalRevenue), tone: 'cost' },
      )
      pushNetNode('gross_profit')
      pushGroupList('direct_cost', directGroups, DIRECT_TONES, '直接成本')
    } else {
      if (operatingProfit > 0) {
        nodes.push({
          id: 'operating_profit',
          col: 2,
          label: '营业利润',
          valueCents: operatingProfit,
          formattedAmount: formatTrialCny(operatingProfit),
          pctText: formatTrialPct(operatingProfit, totalRevenue),
          tone: 'profit',
          labelPos: 'top',
          insight: `扣完期间费用后的营业利润 ${formatTrialCny(operatingProfit)}。`,
          askPrompt: '',
        })
        links.push({ source: 'rev_total', target: 'operating_profit', valueCents: operatingProfit, formattedAmount: formatTrialCny(operatingProfit), pctText: formatTrialPct(operatingProfit, totalRevenue), tone: 'profit' })
      }
      nodes.push({
        id: 'period_expense',
        col: 2,
        label: '期间费用',
        valueCents: opexTotal,
        formattedAmount: formatTrialCny(opexTotal),
        pctText: formatTrialPct(opexTotal, totalRevenue),
        tone: 'costWarm',
        labelPos: 'bottom',
        insight: `期间费用合计 ${formatTrialCny(opexTotal)}。`,
        askPrompt: '',
        drillItems: toDrillItems(opexs),
      })
      links.push({ source: 'rev_total', target: 'period_expense', valueCents: opexTotal, formattedAmount: formatTrialCny(opexTotal), pctText: formatTrialPct(opexTotal, totalRevenue), tone: 'costWarm' })
      const netSource = operatingProfit > 0 ? 'operating_profit' : 'rev_total'
      pushNetNode(netSource)
      if (hasTax) pushGroupList(netSource, taxGroups, ['amber', 'costSoft'], '税费（不含增值税）')
      pushGroupList('period_expense', opexGroups, OPEX_TONES, '期间费用')
    }
  } else {
    pushNetNode('rev_total')
    const allOut = capTrialGroup([...directs, ...opexs, ...taxes], 5, 'tr_all_out', '其他支出', 'opex')
    pushGroupList('rev_total', allOut, OPEX_TONES, '成本费用')
  }

  return {
    mode: 'profit',
    isTrial: true,
    badge: `${badgePrefix}${badgeSuffix}`,
    badgeTone: uncertainCount > 0 ? 'amber' : 'green',
    title: draft.title,
    commentary,
    kpis: [
      { label: '试算总营收', value: formatTrialCny(totalRevenue), sub: `${revs.length} 项收入`, tone: '' },
      { label: '成本与费用', value: formatTrialCny(totalExpense), sub: `占比 ${formatTrialPct(totalExpense, totalRevenue)}`, tone: '' },
      {
        label: '预计净利润',
        value: formatTrialCny(netProfit),
        sub: `净利率 ${formatTrialPct(netProfit, totalRevenue)}${hasDirect ? ` · 毛利率 ${formatTrialPct(grossProfit, totalRevenue)}` : ''}`,
        tone: 'profit',
      },
    ],
    colTitles,
    baseTotalCents: totalRevenue,
    nodes,
    links,
  }
}

/** 把当前正式账本桑基图节点克隆为独立沙盘草稿，供老板直接做「多招 2 人 / 降本 15%」假设推演（零写入真账）。 */
export function buildTrialSeedFromFormalModel(model: WorkbenchSankeyModel): SankeyTrialDraft | null {
  if (model.mode === 'empty' || model.nodes.length === 0) return null
  const items: SankeyTrialItem[] = []
  let seq = 1
  const maxCol = Math.max(...model.nodes.map(n => n.col))
  for (const n of model.nodes) {
    if (n.dashed || n.id === 'loss_gap' || n.id === 'net_profit') continue
    if (n.col === 0 && n.valueCents > 0) {
      items.push({ id: `real_r_${seq++}`, label: n.label, amountCents: n.valueCents, category: 'revenue' })
    } else if (n.col === maxCol && n.valueCents > 0) {
      const cat: SankeyTrialCategory = n.category && n.category !== 'revenue'
        ? n.category
        : n.id.includes('tax') || n.label.includes('税')
          ? 'tax'
          : n.id.includes('dc') || n.id.includes('direct') || n.id.startsWith('line.cost') || n.insight.includes('直接成本') || n.insight.includes('直接业务成本')
            ? 'direct_cost'
            : 'opex'
      items.push({ id: `real_e_${seq++}`, label: n.label, amountCents: n.valueCents, category: cat })
    }
  }
  if (items.length === 0) return null
  return {
    title: '基于本月真账 · 经营沙盘推演',
    sourceLabel: '已克隆本月正式账本数字（沙盘内任意改动均不影响真账）',
    documentClass: 'informal_draft',
    items,
  }
}

const DIRECT_COST_RE = /外包|采购|直接成本|主营业务成本|进货|原料|材料|云算力|云服务器|服务器|阿里云|腾讯云|带宽|硬件成本|渠道分成|供应链/
const TAX_RE = /所得税|增值税|附加税|城建税|印花税|税费|缴税|交税/
const EXPENSE_RE = /工资|薪资|薪酬|发薪|人力|社保|公积金|房租|租金|物业|水电|差旅|报销|招待|餐费|吃饭|聚餐|办公|快递|推广|营销|广告|软件|订阅|交通|打车|滴滴|费用|支出|花了|花费|付了|付款|买|成本|扣款/
const REVENUE_RE = /收入|营收|回款|进账|卖|销项|收款|收到|开发费|服务费|技术开发|咨询费|顾问|项目款|订单|营业额|业绩|赚/
const UNCERTAIN_RE = /大概|大约|左右|好像|疑似|模糊|看不清|约|[?？]/

function classifyLabelCategory(rawLabel: string, fallback: SankeyTrialCategory): SankeyTrialCategory {
  if (TAX_RE.test(rawLabel)) return 'tax'
  if (DIRECT_COST_RE.test(rawLabel)) return 'direct_cost'
  if (EXPENSE_RE.test(rawLabel)) return 'opex'
  if (REVENUE_RE.test(rawLabel)) return 'revenue'
  return fallback
}

function parseChineseAmountCents(numStr: string, unit: string): number {
  const num = Number(numStr.replace(/,/g, ''))
  if (!Number.isFinite(num) || num <= 0) return 0
  const u = unit.trim().toLowerCase()
  const multiplier = u === '万' || u === 'w' ? 10_000 : u === '千' || u === 'k' ? 1_000 : u === '百' ? 100 : 1
  return Math.round(num * multiplier * 100)
}

function cleanTrialLabel(raw: string, category: SankeyTrialCategory): string {
  const cleaned = raw
    .replace(/^(?:本月|这个月|上个月|上月|我们|公司|还有|另外|再加|加一笔|补一笔|补录|其中|包括|收到|付了|支付|花了|花费|扣了|大概|大约|约|一共|合计|总共)+/g, '')
    .replace(/(?:大概|大约|左右|合计|总共|共计|大概是|大约是|约|为|是|有|金额|元|块|人民币|¥|￥|:|：)+$/g, '')
    .replace(/[?？!！,，。；;、()（）[\]【】]/g, '')
    .trim()
  if (cleaned.length >= 2) return cleaned.slice(0, 12)
  if (category === 'revenue') return '经营收入'
  if (category === 'direct_cost') return '直接成本'
  if (category === 'tax') return '税费（不含增值税）'
  return '日常费用'
}

/**
 * 确定性中文口述/文本收支解析器（0 延迟、0 Token）：
 * 支持如「本月收入18万，其中技术开发12万、咨询6万；房租1.2万、工资5万、云服务器6千、餐费大概2000？」
 * 也支持增量补录（传入 existing 时自动保留原条目并追加/覆盖同名项）。
 */
export function parseQuickProseTrial(
  rawText: string,
  existing?: readonly SankeyTrialItem[],
): SankeyTrialParseResult {
  const text = rawText.trim()
  if (!text) {
    return {
      status: 'irrelevant',
      documentClass: 'informal_draft',
      items: [],
      gentleMessage: '随手打一句收支就行，比如「收入 15 万，房租 1.2 万，工资 6 万」，或者先点「用示例 3 秒体验」看效果。',
    }
  }

  // 识别常见正规票据/流水特征（仅用于文本/表格判断，手写与口述一律为 informal_draft）
  const looksFormal = /(?:发票号码|数电票|价税合计|银行对账单|交易日期[^\n]{0,30}借方|发生额[^\n]{0,30}余额)/.test(text)

  const segments = text
    .replace(/\r\n?/g, '\n')
    .split(/[\n，,；;。、]+/)
    .map(s => s.trim())
    .filter(Boolean)

  const parsed: SankeyTrialItem[] = []
  let activeHint: SankeyTrialCategory = 'opex'
  let seq = 1

  const amtPattern = /(?:¥|￥)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,2})?)\s*(万|w|W|千|k|K|百|元|块)?/g

  for (const seg of segments) {
    // 跳过明显的汇总总计行（如果后面还有“其中...”明细，避免重复加总）
    if (/^(?:总计|合计|共计|小计)/.test(seg)) continue
    if (/^(?:本月|这个月|上月)?(?:总)?(?:收入|营收|支出|费用)[^，,；;。]*其中/.test(seg)) {
      activeHint = REVENUE_RE.test(seg.split('其中')[0] ?? '') ? 'revenue' : 'opex'
      const afterWhere = seg.split('其中').slice(1).join('其中')
      if (afterWhere) segments.push(afterWhere)
      continue
    }

    const matches = [...seg.matchAll(amtPattern)]
    if (matches.length === 0) {
      if (REVENUE_RE.test(seg) && !EXPENSE_RE.test(seg)) activeHint = 'revenue'
      else if (DIRECT_COST_RE.test(seg)) activeHint = 'direct_cost'
      else if (TAX_RE.test(seg)) activeHint = 'tax'
      else if (EXPENSE_RE.test(seg)) activeHint = 'opex'
      continue
    }

    let cursor = 0
    for (const m of matches) {
      const idx = m.index ?? 0
      const numStr = m[1] ?? ''
      const unit = m[2] ?? ''
      // 跳过日期/年份/人数等非金额数字（例如 2026年、11月、15号、4人、2名）
      const tail = seg.slice(idx + m[0].length, idx + m[0].length + 2)
      const head = seg.slice(Math.max(0, idx - 2), idx)
      if (!unit && /^(?:年|月|日|号|人|名|个|笔|张|份|%|％)/.test(tail)) {
        cursor = idx + m[0].length
        continue
      }
      if (!unit && /^\d{4}$/.test(numStr) && (Number(numStr) >= 2020 && Number(numStr) <= 2035)) {
        cursor = idx + m[0].length
        continue
      }
      if (!unit && /[.\-/]$/.test(head)) {
        cursor = idx + m[0].length
        continue
      }

      const amountCents = parseChineseAmountCents(numStr, unit)
      if (amountCents < 100) {
        cursor = idx + m[0].length
        continue
      }

      const rawLabel = seg.slice(cursor, idx).trim()
      const category = classifyLabelCategory(rawLabel || seg, activeHint)
      activeHint = category
      const label = cleanTrialLabel(rawLabel || seg, category)
      const nearText = seg.slice(Math.max(0, idx - 6), Math.min(seg.length, idx + m[0].length + 4))
      const uncertain = UNCERTAIN_RE.test(nearText)

      parsed.push({
        id: `prose_${Date.now()}_${seq++}`,
        label,
        amountCents,
        category,
        ...(uncertain ? { uncertain: true, uncertainReason: `原话「${seg.slice(0, 22)}」含不确定表述，点击可核对修改` } : {}),
      })
      cursor = idx + m[0].length
    }
  }

  // 若同时出现「收入 18 万」以及紧跟着的多条分项且总和等于 18 万，自动去重总计项
  const revParsed = parsed.filter(i => i.category === 'revenue')
  if (revParsed.length >= 3) {
    const first = revParsed[0]!
    const restSum = revParsed.slice(1).reduce((s, i) => s + i.amountCents, 0)
    if (first.amountCents === restSum && /(?:收入|营收|总)/.test(first.label)) {
      const dropIdx = parsed.indexOf(first)
      if (dropIdx >= 0) parsed.splice(dropIdx, 1)
    }
  }

  if (parsed.length === 0) {
    return {
      status: 'irrelevant',
      documentClass: 'informal_draft',
      items: [],
      gentleMessage: '这段内容里还没读到明确的收支金额呢，可以试试写「收入 15 万，房租 1.2 万，工资 6 万」，或先点「用示例 3 秒体验」看效果。',
    }
  }

  const isAppend = Boolean(existing?.length) && /^(?:加|再|补|还有|另外|加上|补充)/.test(text)
  const merged = isAppend && existing
    ? [
        ...existing.filter(e => !parsed.some(p => p.label === e.label && p.category === e.category)),
        ...parsed,
      ]
    : existing?.length && (
        (existing.every(e => e.category === 'revenue') && parsed.every(p => p.category !== 'revenue'))
        || (existing.every(e => e.category !== 'revenue') && parsed.every(p => p.category === 'revenue'))
      )
      ? [...existing, ...parsed]
      : parsed

  const uncertainItems = merged.filter(i => i.uncertain)
  return {
    status: 'ok',
    documentClass: looksFormal ? 'formal_compliant' : 'informal_draft',
    items: merged,
    sourceLabel: looksFormal ? '识别到规范票据/流水摘要（沙盘试算）' : '口述 / 草稿即时试算（未入正式账本）',
    ...(uncertainItems.length > 0
      ? { gentleMessage: `已先为您画出流向图，其中「${uncertainItems[0]!.label}」金额存疑已标黄，点击节点即可直接核对修改。` }
      : {}),
  }
}
