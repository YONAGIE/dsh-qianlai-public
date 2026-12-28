import { describe, expect, it } from 'vitest'

import { openBook, setOpeningBalances } from '../src/book.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
import { readProfitMetricsCents, readQuarterVatSalesCents, resolveTaxpayerIdentity } from '../src/finance-metrics.js'
import { checkInvoice } from '../src/invoices.js'
import { completeOnboardingPracticeTask, readOnboardingPractice } from '../src/onboarding-practice.js'
import { loadPack } from '../src/pack.js'
import { buildStagePrompt } from '../src/prompt-context.js'
import { buildTrialSeedFromFormalModel } from '../src/sankey-trial.js'
import { BookStore } from '../src/store.js'
import { buildTaxFilingBrief } from '../src/tax-filing-guide.js'
import { buildWorkbenchSankey } from '../src/workbench-sankey.js'
import { readWorkbench } from '../src/workbench.js'

const pack = loadPack()
const NOW = new Date('2026-12-10T10:00:00+08:00')

function setupCompany(
  store: BookStore,
  opts: {
    readonly taxpayerIdentity?: 'small-scale' | 'general' | 'unknown'
    readonly payroll?: 'scheduled' | 'none'
    readonly social?: 'all' | 'none'
    readonly startMonth?: string
  } = {},
) {
  const wizard = new CompanyOnboarding(store, () => NOW)
  const s1 = wizard.save(1, 0, {
    companyName: '杭州云岫数字科技有限公司',
    taxId: '91330106MA2K880099',
    establishedOn: '2025-01-08',
    province: '浙江省',
    city: '杭州市',
    taxpayerIdentity: opts.taxpayerIdentity ?? 'small-scale',
    taxStatus: '正常',
    taxAuthority: '国家税务总局杭州市西湖区税务局',
    incomeMethod: '查账征收',
    accountingSystem: '小企业会计准则',
    business: ['none'],
    bankStatus: 'none',
    accounts: [],
  })
  expect(s1.accepted).toBe(true)
  const s2 = wizard.save(2, s1.accepted ? s1.revision : 0, {
    history: 'new',
    lastMonth: '',
    startMonth: opts.startMonth ?? '2026-11',
  })
  expect(s2.accepted).toBe(true)
  const s3 = wizard.save(3, s2.accepted ? s2.revision : 0, {
    payroll: opts.payroll ?? 'none',
    payday: opts.payroll === 'scheduled' ? 15 : 0,
    social: opts.social ?? 'none',
  })
  expect(s3.accepted).toBe(true)
  const done = wizard.confirm(s3.accepted ? s3.revision : 0, false)
  expect(done.accepted).toBe(true)
}

describe('防屎山与 P0 财务口径/事务/状态回归测试', () => {
  it('1. 30 万增值税红线排除 6301 营业外收入并允许红字销项发票冲减；企税预缴按税前利润总额计算', () => {
    const store = new BookStore(':memory:')
    try {
      setupCompany(store, { startMonth: '2026-10' })
      // 记一笔 10 万主营业务收入
      const sale = recordEntry(store, pack, {
        date: '2026-11-10',
        summary: '技术服务收入',
        eventKind: 'sale_service',
        facts: { 'settlement.method': 'bank' },
        amounts: { invoice_net: '100000.00', invoice_tax: '1000.00', invoice_total: '101000.00' },
      }, NOW)
      expect(sale.accepted).toBe(true)
      // 记一笔 25 万营业外收入（不应计入增值税 30 万销售额！）
      const nonOp = recordEntry(store, pack, {
        date: '2026-11-15',
        summary: '收到政府财政补助',
        eventKind: 'manual.adjustment',
        facts: { 'adjustment.reason': '收到杭州市科技型中小企业财政补助款项', 'adjustment.bank_confirmed': 'yes' },
        amounts: {},
        adjustmentLegs: [
          { subjectCode: '1002', direction: 'debit', amount: '250000.00' },
          { subjectCode: '6301', direction: 'credit', amount: '250000.00' },
        ],
      }, NOW)
      expect(nonOp.accepted).toBe(true)
      // 记一笔 1 万企业所得税费用计提
      const cit = recordEntry(store, pack, {
        date: '2026-11-30',
        summary: '计提 11 月企业所得税',
        eventKind: 'manual.adjustment',
        facts: { 'adjustment.reason': '按季度预缴测算计提本期企业所得税费用' },
        amounts: {},
        adjustmentLegs: [
          { subjectCode: '6801', direction: 'debit', amount: '10000.00' },
          { subjectCode: '222106', direction: 'credit', amount: '10000.00' },
        ],
      }, NOW)
      expect(cit.accepted).toBe(true)

      // 登记正数销项票 15 万 + 红字冲红销项票 -5 万 -> 净销项 10 万（与营业收入一致，均远低于 30 万）
      checkInvoice(store, {
        invoiceNumber: 'INV-POS-001',
        issueDate: '2026-11-10',
        buyerName: '客户A有限公司',
        sellerName: '杭州云岫数字科技有限公司',
        amountExclTax: '150000.00',
        taxAmount: '1500.00',
        totalInclTax: '151500.00',
        taxRate: '1%',
      }, NOW)
      checkInvoice(store, {
        invoiceNumber: 'INV-RED-002',
        issueDate: '2026-11-20',
        buyerName: '客户A有限公司',
        sellerName: '杭州云岫数字科技有限公司',
        amountExclTax: '-50000.00',
        taxAmount: '-500.00',
        totalInclTax: '-50500.00',
        taxRate: '1%',
      }, NOW)

      const qVat = readQuarterVatSalesCents(store, pack.payload, '2026-11')
      expect(qVat.totalCents).toBe(100_000_00n)

      const metrics = readProfitMetricsCents(store, pack.payload, '2026-10', '2026-12')
      expect(metrics.operatingRevenueCents).toBe(100_000_00n)
      expect(metrics.incomeTaxCents).toBe(10_000_00n)
      // 利润总额 = 350,000（营业10万 + 营业外25万），净利润 = 340,000（扣企税1万）
      expect(metrics.profitBeforeTaxCents).toBe(350_000_00n)
      expect(metrics.netProfitCents).toBe(340_000_00n)

      const brief = buildTaxFilingBrief(store, pack, new Date('2027-01-10T10:00:00+08:00'))
      expect(brief.accepted).toBe(true)
      if (!brief.accepted) return
      const citItem = brief.actionItems.find(i => i.taxKind === 'income-prepayment')!
      expect(citItem.draftFigures.find(f => f.label === '本年累计利润总额')?.value).toBe('¥350,000.00')
    } finally {
      store.close()
    }
  })

  it('2. 一般纳税人身份准确识别：不误弹小规模 10 万/30 万免征提示，且无流水时用 1002 账面余额兜底不归零', () => {
    const store = new BookStore(':memory:')
    try {
      // 模拟无建档草稿的老账本（或建档为 unknown）且通过 company_facts 写入 general 的真实 P0-3 场景
      const opened = openBook(store, { companyName: '杭州云岫一般纳税人科技有限公司', accountingStartMonth: '2026-11' })
      expect(opened.accepted).toBe(true)
      store.setCompanyFact('entity.taxpayer_type', 'general')
      expect(resolveTaxpayerIdentity(store).isGeneral).toBe(true)
      setOpeningBalances(store, pack, [
        { subjectCode: '1002', side: 'debit', amount: '500000.00' },
        { subjectCode: '4001', side: 'credit', amount: '500000.00' },
      ], NOW)
      const sale = recordEntry(store, pack, {
        date: '2026-11-12',
        summary: '一般纳税人技术服务收入',
        eventKind: 'sale_service',
        facts: { 'settlement.method': 'bank' },
        amounts: { invoice_net: '50000.00', invoice_tax: '3000.00', invoice_total: '53000.00' },
      }, NOW)
      expect(sale.accepted).toBe(true)

      const wb = readWorkbench(store, pack, NOW, '2026-11')
      expect(wb.ready).toBe(true)
      expect(wb.company?.taxpayerIdentity).toBe('一般纳税人')
      // 未导入银行流水时，用 1002 账面余额（500,000 + 53,000 = 553,000）兜底，不再静默归零
      expect(wb.subpages.funds.totalBalance).toBe('553000.00')

      const brief = buildTaxFilingBrief(store, pack, NOW)
      expect(brief.accepted).toBe(true)
      if (!brief.accepted) return
      const vatItem = brief.actionItems.find(i => i.taxKind === 'vat')!
      expect(vatItem.warnings.some(w => w.includes('10 万元') || w.includes('30 万元'))).toBe(false)
      expect(vatItem.steps.some(s => s.includes('一般纳税人'))).toBe(true)
    } finally {
      store.close()
    }
  })

  it('3. BookStore 严禁在 readTransaction 内原地升级写事务；暂不发薪企业点演练不掉勾且 moneycome_add_evidence 自动点亮 missing', () => {
    const store = new BookStore(':memory:')
    try {
      setupCompany(store, { payroll: 'none', social: 'none' })
      expect(() => store.readTransaction(() => store.transaction(() => 1))).toThrow(/Cannot start a write transaction/)

      // 暂不发薪企业初始自动点亮 payroll
      const before = readOnboardingPractice(store, { hasPayroll: false, pack })
      expect(before.completedIds).toContain('payroll')

      // 完成另一项演练后，payroll 不得掉勾
      const afterComplete = completeOnboardingPracticeTask(store, 'vat', NOW, { activePeriod: '2026-11', pack })
      expect(afterComplete.practice.completedIds).toEqual(expect.arrayContaining(['vat', 'payroll']))

      // 记录真实 moneycome_add_evidence 后自动点亮 missing
      store.recordWork('moneycome_add_evidence', { voucherNo: 'PZ-202611-001' }, { accepted: true }, NOW)
      const afterEv = readOnboardingPractice(store, { hasPayroll: false, pack })
      expect(afterEv.completedIds).toContain('missing')
    } finally {
      store.close()
    }
  })

  it('4. 5 列盈利态桑基图 _leaf 节点正确挂载下钻凭证，克隆进沙盘保留 direct_cost 分类；暂缓建档 Prompt 不再自相矛盾', () => {
    const store = new BookStore(':memory:')
    try {
      setupCompany(store, { startMonth: '2026-11' })
      const sale = recordEntry(store, pack, {
        date: '2026-11-05',
        summary: '技术服务收入',
        eventKind: 'sale_service',
        facts: { 'settlement.method': 'bank' },
        amounts: { invoice_net: '150000.00', invoice_tax: '1500.00', invoice_total: '151500.00' },
      }, NOW)
      expect(sale.accepted).toBe(true)
      const directCost = recordEntry(store, pack, {
        date: '2026-11-10',
        summary: '云算力采购直接成本',
        eventKind: 'manual.adjustment',
        facts: { 'adjustment.reason': '确认本期交付项目直接采购云算力成本', 'adjustment.bank_confirmed': 'yes' },
        amounts: {},
        adjustmentLegs: [
          { subjectCode: '6401', direction: 'debit', amount: '36000.00' },
          { subjectCode: '1002', direction: 'credit', amount: '36000.00' },
        ],
      }, NOW)
      expect(directCost.accepted).toBe(true)
      const opex = recordEntry(store, pack, {
        date: '2026-11-15',
        summary: '办公室房租',
        eventKind: 'manual.adjustment',
        facts: { 'adjustment.reason': '确认本期办公场地租赁管理费用支出', 'adjustment.bank_confirmed': 'yes' },
        amounts: {},
        adjustmentLegs: [
          { subjectCode: '660201', direction: 'debit', amount: '12000.00' },
          { subjectCode: '1002', direction: 'credit', amount: '12000.00' },
        ],
      }, NOW)
      expect(opex.accepted).toBe(true)

      const sankey = buildWorkbenchSankey(store, pack, '2026-11')
      expect(sankey.mode).toBe('profit')
      const directLeaf = sankey.nodes.find(n => n.id.endsWith('_leaf'))
      expect(directLeaf).toBeDefined()
      expect(directLeaf!.category).toBe('direct_cost')
      expect(directLeaf!.drillItems?.length ?? 0).toBeGreaterThan(0)

      const cloned = buildTrialSeedFromFormalModel(sankey)
      expect(cloned).not.toBeNull()
      expect(cloned!.items.some(i => i.category === 'direct_cost' && i.amountCents === 36_000_00)).toBe(true)
    } finally {
      store.close()
    }

    // 暂缓建档 Prompt 应返回暂缓态引导而非强推建档步骤
    const deferStore = new BookStore(':memory:')
    try {
      const ob = new CompanyOnboarding(deferStore, () => NOW)
      ob.guide('s-defer', 'defer-entry')
      const prompt = buildStagePrompt(deferStore, ob, 's-defer')
      expect(prompt).toContain('已暂缓')
      expect(prompt).not.toContain('顺势引到建档当前一步')
    } finally {
      deferStore.close()
    }
  })
})
