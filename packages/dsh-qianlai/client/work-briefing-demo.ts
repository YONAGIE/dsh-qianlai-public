/**
 * 纯前端静态脱敏演示样例（仅在用户主动点击「查看演示效果 / 查看完整样例」时展示）。
 * 严禁读取真实账本、严禁写入 SQLite、严禁带入原型调试模拟条。
 */
import type { RhythmCell, WorkBriefingResult } from './rpc-contracts.js'

function makeDemoCells(
  currentMonth: number,
  activeMonths: readonly number[],
  doneLabel: string,
  dueLabel: string,
  planLabel: string,
  isAuto = false,
): RhythmCell[] {
  return Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1
    if (!activeMonths.includes(m)) {
      return { month: m, state: 'na', symbol: '—', label: '非办理窗口', detail: `${m}月无需办理此项。` }
    }
    if (m < currentMonth) {
      return {
        month: m,
        state: isAuto ? 'done-auto' : 'done-receipt',
        symbol: isAuto ? '●' : '✓',
        label: doneLabel,
        detail: `示例企业 ${m}月已完成（${doneLabel}）。`,
      }
    }
    if (m === currentMonth) {
      return {
        month: m,
        state: 'due-now',
        symbol: '●',
        label: dueLabel,
        detail: `示例企业 ${m}月当前节点：${dueLabel}。`,
      }
    }
    return {
      month: m,
      state: 'planned',
      symbol: '○',
      label: planLabel,
      detail: `示例企业 ${m}月计划安排：${planLabel}。`,
    }
  })
}

export function buildDemoWorkBriefing(referenceDate = '2026-12-12'): WorkBriefingResult {
  const year = Number(referenceDate.slice(0, 4)) || 2026
  const currentMonth = Number(referenceDate.slice(5, 7)) || 12
  const demoPeriod = `${year}-${String(Math.max(1, currentMonth - 1)).padStart(2, '0')}`

  return {
    accepted: true,
    scope: 'month',
    scopeLabel: '示例企业 · 完整财税诊断演示',
    company: '星禾智造科技有限公司（演示样例）',
    isSampleBook: true,
    periodKey: demoPeriod,
    dateRange: `${demoPeriod}-01 至 ${demoPeriod}-30`,
    businessDate: referenceDate,
    hasActivity: true,
    headline: '演示样例：本季普票营收 ¥186,000（距 30 万免征线尚余 ¥114,000），账面净利润 ¥46,800，5 维参考分 96 分。',
    workDone: {
      voucherCount: 14,
      materialCount: 9,
      statementLineCount: 11,
      statementLinkedCount: 11,
      completedSteps: 5,
      totalSteps: 6,
      periodClosed: false,
      reportStatus: 'fresh',
      latestReportVersion: 2,
      bullets: [
        '示例期内已记有效凭证 14 张，归档原始发票、合同与流水 9 份。',
        '银行对公流水 11 笔已全部交叉关联入账，发现 1 笔外包支出待补自然人代开普票。',
        '月度资产负债表与利润表 V2 已生成，报税参考底稿已备妥。',
      ],
    },
    cashAndProfit: {
      bankBalanceTotal: '268400.00',
      bankAccounts: [{ label: '招商银行基本户（示例尾号 6789）', balance: '268400.00' }],
      revenue: '150000.00',
      expense: '103200.00',
      profit: '46800.00',
      grossMarginText: '76.0%',
      netMarginText: '31.2%',
      momComparison: {
        prevPeriod: `${year}-${String(Math.max(1, currentMonth - 2)).padStart(2, '0')}`,
        revenueDiffText: '较上月 营收 +¥22,000.00（+17.2%）',
        profitDiffText: '较上月 净利 +¥8,400.00（+21.9%）',
      },
      receivableBalance: '18000.00',
      payableBalance: '3500.00',
      personalAdvanceRemaining: '3200.00',
    },
    topExpenses: [
      { label: '员工工资与社保', amount: '45000.00', shareOfRevenue: '30.0%', shareOfExpense: '43.6%' },
      { label: '研发外包与云算力', amount: '36000.00', shareOfRevenue: '24.0%', shareOfExpense: '34.9%' },
      { label: '办公场地房租水电', amount: '14200.00', shareOfRevenue: '9.5%', shareOfExpense: '13.8%' },
      { label: '差旅与客户招待', amount: '5000.00', shareOfRevenue: '3.3%', shareOfExpense: '4.8%' },
      { label: '税费（不含增值税）', amount: '3000.00', shareOfRevenue: '2.0%', shareOfExpense: '2.9%' },
    ],
    attention: {
      totalCount: 1,
      items: [
        {
          kind: 'evidence_missing',
          title: '外包设计费 ¥3,500 待补合规发票（示例）',
          detail: '单笔超过 ¥1,000 且需成本税前扣除，建议通知设计师在税务 App 自然人代开普票后上传归档。',
          urgent: true,
        },
      ],
      nextAction: {
        label: '退出演示，开始传我公司的材料',
        summary: '以上均为脱敏演示样例，上传您自己的发票或银行流水即可生成真实专属汇报。',
        prompt: '',
      },
    },
    boundaryNote: '说明：当前展示为纯前端脱敏演示样例，绝不写入您的正式账本，亦不代表真实税务结论。',
    copyText: '',
    diagnostics: {
      dataCompleteness: 'full',
      completenessLabel: '演示样例 · 全 5 维完整效果',
      dataSources: {
        hasVouchers: true,
        hasStatements: true,
        hasPeriodStatements: true,
        hasInvoices: true,
        hasPayrollData: true,
        statementCoverageText: '示例已核对 11 笔对公流水 + 4 人发薪明细',
      },
      overview: {
        mode: 'profit',
        headline: '示例本期营收 ¥150,000.00，扣除业务成本、运营人力与税费（不含增值税）后净利润 ¥46,800.00。',
        note: '说明：利润口径中的「税费（不含增值税）」仅包含税金及附加与企业所得税，价外增值税不计入费用。',
        revenueYuan: '150,000.00',
        expenseYuan: '103,200.00',
        profitYuan: '46,800.00',
        taxExclVatYuan: '3,000.00',
        breakdown: [
          { id: 'direct_cost', label: '业务成本', amountYuan: '36,000.00', sharePct: '24.0%', tone: 'amber' },
          { id: 'opex', label: '运营与人力费用', amountYuan: '64,200.00', sharePct: '42.8%', tone: 'blue' },
          { id: 'tax_excl_vat', label: '税费（不含增值税）', amountYuan: '3,000.00', sharePct: '2.0%', tone: 'coral' },
          { id: 'net_profit', label: '税后净利润', amountYuan: '46,800.00', sharePct: '31.2%', tone: 'green' },
        ],
        cashCards: [
          { id: 'bank_balance', label: '对公银行余额', value: '¥268,400.00', note: '示例招商银行基本户核算', tone: 'ok' },
          { id: 'receivable', label: '客户待收尾款', value: '¥18,000.00', note: '1 笔尾款待回款', tone: 'warn' },
          { id: 'personal_advance', label: '老板垫付可还', value: '¥3,200.00', note: '凭证齐全可合规归还', tone: 'neutral' },
          { id: 'shareholder_loan', label: '公私往来巡检', value: '已传流水暂未发现异常', note: '基于示例对公流水扫描', tone: 'ok' },
        ],
      },
      taxThresholds: {
        isSmallScale: true,
        taxpayerIdentity: '小规模纳税人',
        quarterVat: {
          quarterKey: `${year}-Q4`,
          thresholdYuan: '300,000.00',
          usedYuan: '186,000.00',
          usedPct: 62,
          remainingYuan: '114,000.00',
          ordinarySalesYuan: '186,000.00',
          specialSalesYuan: '0.00',
          status: 'safe',
          statusLabel: '免税安全区间',
          ruleNote: '法定季度销售额 ≤ 30 万（含本数）普票免征增值税（专票不免，计税基数含普票+专票+未开票收入），接近或达到 30 万触发高风险预警。',
          months: [
            { month: `${year}-10`, label: '10月', amountYuan: '36,000.00', pctOfMax: 24 },
            { month: `${year}-11`, label: '11月', amountYuan: '150,000.00', pctOfMax: 100 },
            { month: `${year}-12`, label: '12月', amountYuan: '0.00', pctOfMax: 0 },
          ],
        },
        rolling12m500w: {
          windowLabel: `${year}-01 至 ${year}-12`,
          thresholdYuan: '5,000,000.00',
          usedYuan: '1,240,000.00',
          usedPct: 25,
          remainingYuan: '3,760,000.00',
          status: 'safe',
          statusLabel: '小规模空间充裕',
        },
      },
      taxSavings: {
        totalEstimatedYuan: '11,220.00',
        hasAnyItem: true,
        items: [
          {
            id: 'vat_30w',
            title: '季度增值税减免（小规模普票）',
            savedYuan: '1,860.00',
            basis: '按本季普票口径 ¥186,000.00 × 1% 估算（专票不免）',
            status: 'enjoyed',
          },
          {
            id: 'cit_5pct',
            title: '小微企业所得税优惠（5% 档）',
            savedYuan: '9,360.00',
            basis: '本期利润 ¥46,800.00 按 5% 较 25% 基准税率测算',
            status: 'estimated',
          },
          {
            id: 'disability_fund',
            title: '残保金小微免征（≤ 30 人）',
            savedYuan: '免征资格',
            basis: '按示例工资表 4 人估算，在职人数 ≤ 30 人暂免征收',
            status: 'enjoyed',
          },
        ],
        summaryNote: '以上为脱敏演示测算口径，实际请以电子税务局核算为准。',
      },
      healthRadar: {
        evaluatedCount: 5,
        totalCount: 5,
        overallScore: 96,
        headline: '5 维全核 · 96 分（较健康）',
        disclaimer: '本评分为钱来 AI 内部财税健康参考分，非税务机关官方纳税信用评级。',
        dimensions: [
          { id: 'compliance', label: '合规信用', score: 100, pending: false, deduct: 0, summary: '按期申报 0 逾期，税种档案齐备。' },
          { id: 'tax_opt', label: '税负优化', score: 100, pending: false, deduct: 0, tip: true, summary: '季度普票尚余 ¥114,000 安全空间，小微优惠条件已挂齐。' },
          { id: 'invoice', label: '票据规范', score: 80, pending: false, deduct: 20, summary: '外包设计费 ¥3,500 待补普票（1,000 元以下无需发票仅适用于依法无需办理税务登记的按次纳税个人，对方为企业无论金额大小均须开票）。' },
          { id: 'payroll', label: '薪酬社保', score: 100, pending: false, deduct: 0, summary: '4 人发薪与社保扣款已核对，个税按期申报。' },
          { id: 'privacy', label: '公私安全', score: 100, pending: false, deduct: 0, summary: '已传对公流水未发现异常公转私，个人垫付 ¥3,200 独立挂账。' },
        ],
      },
      riskDefenses: {
        taxAuthority: '主管税务机关（演示示例）',
        taxpayerIdentity: '小规模纳税人',
        hotline: '12366',
        snapshotDate: referenceDate,
        items: [
          {
            id: 'threshold_line',
            title: '小规模 30 万 / 500 万红线防线',
            tone: 'ok',
            statusLabel: '免税安全区间',
            detail: '本季销售额 ¥186,000（30 万线 62%），近 12 月累计 ¥1,240,000（500 万线 25%）。',
          },
          {
            id: 'public_private',
            title: '公私往来与股东借款防线',
            tone: 'ok',
            statusLabel: '已传流水暂未发现异常',
            detail: '对公银行流水已核平；个人垫付 ¥3,200 独立入其他应付款，可合规归还。',
          },
          {
            id: 'invoice_payroll',
            title: '缺票成本与个税社保防线',
            tone: 'warn',
            statusLabel: '缺凭据 1 笔',
            detail: '外包设计费 ¥3,500 待补自然人代开普票；1,000 元以下无需发票仅适用于依法无需办理税务登记的按次纳税个人（单次/日 < ¥1,000），对方为企业无论金额大小均须开票。',
          },
        ],
      },
      checklist: {
        items: [
          {
            id: 'demo-iit',
            title: `工资个人所得税（${demoPeriod}）`,
            period: `${year}-${String(currentMonth).padStart(2, '0')}-15`,
            status: 'pending',
            statusLabel: '待处理',
            detail: '底稿已就绪 · 请在自然人电子税务局（扣缴端）确认申报并上传回执。',
            urgent: true,
          },
          {
            id: 'demo-vat',
            title: `增值税及附加（${year}-Q3）`,
            period: `${year}-10-15`,
            status: 'completed',
            statusLabel: '已办结（有回执）',
            detail: '已归档电子税务局申报回执，系统已自动停止重复催报。',
            urgent: false,
          },
          {
            id: 'demo-inv',
            title: '外包设计费 ¥3,500 待补发票',
            period: demoPeriod,
            status: 'pending',
            statusLabel: '待处理',
            detail: '待取得合规发票后上传归档，减少汇算清缴纳税调增。',
            urgent: true,
          },
        ],
      },
    },
    annualRhythm: {
      year,
      currentMonth,
      accountingStartMonth: `${year}-01`,
      headline: `${year} 年动态办税与做账节奏（演示样例 · 增值税按季 · 含月度工资个税）`,
      tiers: [
        {
          key: 'redline',
          num: '01',
          title: '法定报税红线',
          subtitle: '张姐算好参考底稿 · 到点您在官方税务端确认申报',
          rows: [
            { id: 'vat', freq: '每季', name: '增值税及附加（季报）', needMe: true, cells: makeDemoCells(currentMonth, [1, 4, 7, 10], '已办结（有回执）', '本月应报', '计划申报') },
            { id: 'cit_q', freq: '每季', name: '企业所得税季度预缴', needMe: true, cells: makeDemoCells(currentMonth, [1, 4, 7, 10], '已办结（有回执）', '本月应报', '计划申报') },
            { id: 'iit', freq: '每月', name: '工资个人所得税扣缴', needMe: true, cells: makeDemoCells(currentMonth, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], '已办结（有回执）', '本月应报', '计划申报') },
            { id: 'cit_a', freq: '每年', name: '企业所得税年度汇算清缴', needMe: true, cells: makeDemoCells(currentMonth, [1, 2, 3, 4, 5], '已办结（有回执）', '可办窗口', '5月31日前') },
          ],
        },
        {
          key: 'coop',
          num: '02',
          title: '常规配合',
          subtitle: '按月同步银行流水与发薪资料，其余交给张姐核平',
          rows: [
            { id: 'bank', freq: '每月', name: '对公银行流水核对', needMe: true, cells: makeDemoCells(currentMonth, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], '已导流水', '待上传', '例行配合') },
            { id: 'pay', freq: '每月', name: '工资表核对与社保增减员', needMe: true, cells: makeDemoCells(currentMonth, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], '已核薪', '本月待核', '月度提醒') },
          ],
        },
        {
          key: 'auto',
          num: '03',
          title: '张姐全托管',
          subtitle: '收齐资料自动制证、出表、归档，老板零繁琐操作',
          rows: [
            { id: 'voucher', freq: '每月', name: '票据归类、制证与月末结账', needMe: false, cells: makeDemoCells(currentMonth, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], '已结账锁月', '持续记账中', '自动托管', true) },
            { id: 'report', freq: '每月', name: '月度资产负债表 / 利润表生成', needMe: false, cells: makeDemoCells(currentMonth, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], '已出表', '待生成', '自动出表', true) },
          ],
        },
      ],
    },
  }
}
