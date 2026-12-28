import { describe, expect, it } from 'vitest'

import { openBook, setCompanyFacts, setOpeningBalances } from '../src/book.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
import { checkInvoice } from '../src/invoices.js'
import { triageDocumentText } from '../src/material-triage.js'
import { loadPack } from '../src/pack.js'
import { reviewPayroll, savePayroll } from '../src/payroll-work.js'
import { BookStore } from '../src/store.js'
import {
  buildTaxFilingBrief,
  NON_INVOICE_PERSONAL_LIMIT_NOTE,
  recordOfficialFilingCheck,
  type TaxFilingBrief,
} from '../src/tax-filing-guide.js'
import { isSafeFilingChecklistNavLabel, parseOfficialFilingChecklist, TaxPortalError } from '../src/tax-portal.js'
import { taxPortalFor } from '../src/tax-portals.js'
import { taxWork } from '../src/tax-work.js'
import { readWorkbench } from '../src/workbench.js'

const pack = loadPack()

function makeFormalBook(
  startMonth = '2026-11',
  options: {
    companyName?: string
    taxId?: string
    province?: string
    city?: string
    taxAuthority?: string
    obligations?: Array<{ taxItem: string; filingCycle?: string }>
    payroll?: 'scheduled' | 'none'
  } = {},
) {
  const store = new BookStore(':memory:')
  const companyName = options.companyName ?? '北京初趣科技有限公司'
  const taxId = options.taxId ?? '91110108MA01234567'
  openBook(store, { companyName, taxId, accountingStartMonth: startMonth })
  setOpeningBalances(store, pack, [], new Date('2026-11-01T08:00:00+08:00'))
  // 写入标准建档信息以便工作台、税种认定与地区只读沙箱联动
  const onboarding = new CompanyOnboarding(store)
  store.saveCompanyOnboarding({
    draftId: '11111111-1111-4111-8111-111111111111',
    revision: 1,
    completedAt: '2026-11-01T08:00:00.000Z',
    mode: 'manual',
    enterprise: {
      companyName,
      taxId,
      province: options.province ?? '北京市',
      city: options.city ?? '北京市',
      taxAuthority: options.taxAuthority ?? '国家税务总局北京市海淀区税务局',
      taxpayerIdentity: 'small-scale',
      taxStatus: '正常',
      incomeMethod: '查账征收',
      accountingSystem: '小企业会计准则',
      business: ['none'],
      bankStatus: 'none',
      taxObligations: options.obligations ?? [
        { taxItem: '增值税', filingCycle: '按季' },
        { taxItem: '城市维护建设税', filingCycle: '按季' },
        { taxItem: '教育费附加', filingCycle: '按季' },
        { taxItem: '地方教育附加', filingCycle: '按季' },
        { taxItem: '企业所得税', filingCycle: '按季' },
        { taxItem: '个人所得税', filingCycle: '按月' },
        { taxItem: '印花税', filingCycle: '按季' },
      ],
    },
    accounting: {
      history: 'new',
      startMonth,
    },
    payroll: {
      payroll: options.payroll ?? 'scheduled',
      ...(options.payroll === 'none' ? {} : { payday: 10 }),
      social: options.payroll === 'none' ? 'none' : 'all',
    },
  } as unknown as Parameters<BookStore['saveCompanyOnboarding']>[0])
  if (options.payroll === 'none') {
    setCompanyFacts(store, pack, { 'entity.has_payroll': 'no' })
  }
  void onboarding
  return store
}

function addPayrollDraft(store: BookStore, periodKey: string, now: Date) {
  const input = {
    action: 'draft',
    periodKey,
    revision: 0,
    rows: [
      {
        employeeId: 'E01',
        name: '王明',
        gross: '20000.00',
        personalSocial: '2100.00',
        personalHousing: '1200.00',
        individualTax: '350.00',
        otherDeduction: '0.00',
        net: '16350.00',
      },
      {
        employeeId: 'E02',
        name: '李琳',
        gross: '16000.00',
        personalSocial: '1680.00',
        personalHousing: '960.00',
        individualTax: '180.00',
        otherDeduction: '0.00',
        net: '13180.00',
      },
    ],
  }
  const proposal = reviewPayroll(store, input, now, '')
  if (!('operation' in proposal) || !proposal.operation) {
    throw new Error('Failed to prepare payroll proposal: ' + JSON.stringify(proposal))
  }
  const saved = savePayroll(store, proposal, input, now)
  expect(saved.accepted).toBe(true)
}

describe('t20 报税期省心闭环：确定性作战单、甩图纠偏、回执消警与只读沙箱核对', () => {
  it('12 月非季度征期（12-10，距 12-15 还有 5 天）：仅列 11 月工资个税为必办并纠偏入口，按季增值税与企税明确归入「本月不用管」', () => {
    const store = makeFormalBook('2026-11')
    try {
      const dec10 = new Date('2026-12-10T10:00:00+08:00')
      addPayrollDraft(store, '2026-11', dec10)

      const brief = taxWork(store, pack, { action: 'filing-brief' }, dec10)
      expect(brief.accepted).toBe(true)
      if (!brief.accepted) return
      const b = brief as unknown as TaxFilingBrief

      expect(b.filingMonth).toBe('2026-12')
      expect(b.actionItems).toHaveLength(1)
      const iit = b.actionItems[0]!
      expect(iit.taxKind).toBe('payroll-withholding')
      expect(iit.periodKey).toBe('2026-11')
      expect(iit.dueDate).toBe('2026-12-15')
      expect(iit.daysLeft).toBe(5)
      expect(iit.urgency).toBe('due-soon')
      expect(iit.filingReadiness).toBe('ready-draft')
      expect(iit.portalName).toContain('自然人电子税务局（扣缴端')
      expect(iit.portalHint).toContain('电子税务局 App')
      expect(iit.draftFigures.find(f => f.label === '应发工资总额')?.value).toBe('¥36,000.00')
      expect(iit.draftFigures.find(f => f.label === '工资表人数')?.value).toBe('2 人')
      expect(iit.steps.length).toBeGreaterThanOrEqual(4)

      // 增值税、企业所得税预缴、年度汇算均归入「本月不用管」
      const exemptKinds = b.exemptItems.map(e => e.taxKind)
      expect(exemptKinds).toEqual(expect.arrayContaining(['vat', 'income-prepayment', 'income-annual']))
      const vatExempt = b.exemptItems.find(e => e.taxKind === 'vat')!
      expect(vatExempt.nextPeriodKey).toBe('2026-Q4')
      expect(vatExempt.nextDueDate).toBe('2027-01-15')
      expect(vatExempt.reason).toContain('城市维护建设税')

      // 税种认定表中的印花税透明展示且标明 12 月非季度月免管
      expect(b.otherObligations.some(o => o.taxItem === '印花税' && !o.dueThisMonth)).toBe(true)
      // 北京正式账本支持内置只读电税沙箱核对
      expect(b.sandboxCheck.supported).toBe(true)
      expect(b.sandboxCheck.regionLabel).toContain('北京')
      expect(b.complianceNotice).toContain('绝不静默代报')
    } finally {
      store.close()
    }
  })

  it('按月核定增值税纳税人在 12 月征期同时出「按月增值税」与「工资个税」底稿；上传回执后自动消警移入 filedItems', () => {
    const store = makeFormalBook('2026-11', {
      obligations: [
        { taxItem: '增值税', filingCycle: '按月' },
        { taxItem: '企业所得税', filingCycle: '按季' },
        { taxItem: '个人所得税', filingCycle: '按月' },
      ],
    })
    try {
      const dec10 = new Date('2026-12-10T10:00:00+08:00')
      checkInvoice(store, {
        invoiceNumber: '26110000001234567890',
        issueDate: '2026-11-18',
        buyerName: '客户甲有限公司',
        sellerName: '北京初趣科技有限公司',
        amountExclTax: '50000.00',
        taxAmount: '500.00',
        totalInclTax: '50500.00',
        taxRate: '1%',
      }, dec10)
      const posted = recordEntry(store, pack, {
        date: '2026-11-18',
        summary: '技术服务收入',
        eventKind: 'sale_service',
        facts: { 'settlement.method': 'bank' },
        amounts: { invoice_net: '50000.00', invoice_tax: '500.00', invoice_total: '50500.00' },
        invoiceNumber: '26110000001234567890',
      }, dec10)
      expect(posted.accepted).toBe(true)

      const before = buildTaxFilingBrief(store, pack, dec10)
      expect(before.accepted).toBe(true)
      if (!before.accepted) return
      expect(before.vatCadence).toBe('monthly')
      expect(before.actionItems.map(i => i.taxKind)).toEqual(expect.arrayContaining(['vat', 'payroll-withholding']))
      const vat = before.actionItems.find(i => i.taxKind === 'vat')!
      expect(vat.periodKey).toBe('2026-11')
      expect(vat.cadence).toBe('monthly')
      expect(vat.filingReadiness).toBe('ready-draft')
      expect(vat.draftFigures.find(f => f.label === '销项开票不含税金额')?.value).toBe('¥50,000.00')
      expect(vat.draftFigures.find(f => f.label === '账上营业收入')?.value).toBe('¥50,000.00')
      expect(vat.warnings.some(w => w.includes('10 万元'))).toBe(true)

      // 归档 2026-11 增值税申报回执 → 立刻从 actionItems 消警并进入 filedItems
      const mat = store.saveWorkMaterial('sha-vat-receipt-1', '2026-11_增值税申报回执.pdf', 'read', null)
      const attached = taxWork(store, pack, {
        action: 'attach',
        kind: 'vat',
        periodKey: '2026-11',
        sourceCompany: '北京初趣科技有限公司',
        sourcePeriod: '2026-11',
        sourceTaxKind: 'vat',
        materialId: mat.id,
        evidenceKind: 'filing-receipt',
        evidenceDate: '2026-12-10',
        evidenceAmount: '0.00',
      }, dec10)
      expect(attached.accepted).toBe(true)

      const after = buildTaxFilingBrief(store, pack, dec10)
      expect(after.accepted).toBe(true)
      if (!after.accepted) return
      expect(after.actionItems.some(i => i.taxKind === 'vat')).toBe(false)
      expect(after.filedItems.some(f => f.taxKind === 'vat' && f.periodKey === '2026-11')).toBe(true)
    } finally {
      store.close()
    }
  })

  it('季度大征期（1 月 10 日）：同时输出 Q4 增值税、Q4 企业所得税预缴与 12 月个税三套确定性底稿；不发薪企业个税免管', () => {
    const store = makeFormalBook('2026-11', {
      province: '上海市',
      city: '上海市',
      taxAuthority: '国家税务总局上海市浦东新区税务局',
      payroll: 'none',
    })
    try {
      const jan10 = new Date('2027-01-10T10:00:00+08:00')
      checkInvoice(store, {
        invoiceNumber: '26120000008888888888',
        issueDate: '2026-12-08',
        buyerName: '客户乙科技有限公司',
        sellerName: '北京初趣科技有限公司',
        amountExclTax: '120000.00',
        taxAmount: '1200.00',
        totalInclTax: '121200.00',
        taxRate: '1%',
      }, jan10)
      const posted = recordEntry(store, pack, {
        date: '2026-12-08',
        summary: '软件开发服务收入',
        eventKind: 'sale_service',
        facts: { 'settlement.method': 'bank' },
        amounts: { invoice_net: '120000.00', invoice_tax: '1200.00', invoice_total: '121200.00' },
        invoiceNumber: '26120000008888888888',
      }, jan10)
      expect(posted.accepted).toBe(true)

      const brief = buildTaxFilingBrief(store, pack, jan10)
      expect(brief.accepted).toBe(true)
      if (!brief.accepted) return

      // 不发薪企业：工资个税在 exemptItems，本期必办为 Q4 增值税 + Q4 企业所得税预缴
      expect(brief.actionItems.map(i => i.taxKind)).toEqual(['vat', 'income-prepayment'])
      expect(brief.exemptItems.some(e => e.taxKind === 'payroll-withholding')).toBe(true)

      const vat = brief.actionItems.find(i => i.taxKind === 'vat')!
      expect(vat.periodKey).toBe('2026-Q4')
      expect(vat.draftFigures.find(f => f.label === '季度销项开票不含税金额')?.value).toBe('¥120,000.00')
      expect(vat.warnings.some(w => w.includes('30 万元'))).toBe(true)

      const cit = brief.actionItems.find(i => i.taxKind === 'income-prepayment')!
      expect(cit.periodKey).toBe('2026-Q4')
      expect(cit.draftFigures.find(f => f.label === '本年累计营业收入')?.value).toBe('¥120,000.00')
      expect(cit.warnings.some(w => w.includes('2026-01 至 2026-10'))).toBe(true)

      // 上海地区诚实标明未接内置沙箱，引导发截图核对
      expect(brief.sandboxCheck.supported).toBe(false)
      expect(brief.sandboxCheck.reason).toContain('截图')
    } finally {
      store.close()
    }
  })

  it('甩图分诊：精准识别电子税务局 App 提醒截图并纠偏入口，识别申报成功截图为已申报回执', () => {
    const etaxAppShot = triageDocumentText(
      'IMG_3021.jpg',
      '北京\n北京初趣科技有限公司 身份切换\n申报期截止至12月15日，距离结束还有 5 天\n办税进度及结果信息查询\n纳税缴费信用管理\n维护重要办税信息\n涉税查询\n全量发票查询 延期申报申请',
      '北京初趣科技有限公司',
    )
    expect(etaxAppShot.category).toBe('tax_portal_screenshot')
    expect(etaxAppShot.portalKind).toBe('etax_app')
    expect(etaxAppShot.portalHint).toContain('不是公司个税扣缴端')
    expect(etaxAppShot.portalHint).toContain('filing-brief')
    expect(etaxAppShot.needsAttention).toBe(false)

    const iitSuccessShot = triageDocumentText(
      '个税申报成功截图.png',
      '自然人电子税务局（扣缴端）\n纳税人名称：北京初趣科技有限公司\n扣缴个人所得税报告表\n税款所属期：2026-11\n申报状态：申报成功\n本期应补（退）税额 ¥530.00',
      '北京初趣科技有限公司',
    )
    expect(iitSuccessShot.category).toBe('tax_receipt')
    expect(iitSuccessShot.alreadyFiled).toBe(true)
    expect(iitSuccessShot.suggestedTaxKind).toBe('payroll-withholding')
    expect(iitSuccessShot.period).toBe('2026-11')
    expect(iitSuccessShot.amount).toBe('530.00')
  })

  it('电税只读沙箱「本期应申报」安全红线、解析、身份校验与作战单并排融合', () => {
    // 严格白名单校验：放行纯查询入口，硬拦截所有申报/填写/提交/缴款按钮
    expect(isSafeFilingChecklistNavLabel('我要查询')).toBe(true)
    expect(isSafeFilingChecklistNavLabel('申报信息查询')).toBe(true)
    expect(isSafeFilingChecklistNavLabel('本期应申报')).toBe(true)
    expect(isSafeFilingChecklistNavLabel('填写申报表')).toBe(false)
    expect(isSafeFilingChecklistNavLabel('立即申报')).toBe(false)
    expect(isSafeFilingChecklistNavLabel('确认提交')).toBe(false)
    expect(isSafeFilingChecklistNavLabel('税款缴款')).toBe(false)

    const bj = taxPortalFor('北京市', '北京市')!
    const snapshot = parseOfficialFilingChecklist(
      bj,
      {
        url: 'https://etax.beijing.chinatax.gov.cn:8443/sbzx/query',
        text: '纳税人名称：北京初趣科技有限公司\n统一社会信用代码：91110108MA01234567',
        tables: [[
          ['征收项目', '税款所属期', '申报期限', '申报状态'],
          ['个人所得税（工资薪金所得）', '2026-11-01 至 2026-11-30', '2026-12-15', '未申报'],
          ['增值税及附加税费', '2026-07-01 至 2026-09-30', '2026-10-15', '已申报'],
        ]],
      },
      { companyName: '北京初趣科技有限公司', taxId: '91110108MA01234567' },
      new Date('2026-12-10T11:00:00+08:00'),
    )
    expect(snapshot.items).toHaveLength(2)
    expect(snapshot.items[0]).toMatchObject({
      taxKind: 'payroll-withholding',
      periodKey: '2026-11',
      dueDate: '2026-12-15',
      officialStatus: 'unfiled',
    })
    expect(snapshot.items[1]).toMatchObject({
      taxKind: 'vat',
      periodKey: '2026-Q3',
      officialStatus: 'filed',
    })

    // 非官方域名与错误企业主体一律硬拒绝
    expect(() => parseOfficialFilingChecklist(
      bj,
      { url: 'https://evil.example.com/sbzx', text: '' },
      { companyName: '北京初趣科技有限公司', taxId: '91110108MA01234567' },
    )).toThrowError(TaxPortalError)
    expect(() => parseOfficialFilingChecklist(
      bj,
      { url: 'https://etax.beijing.chinatax.gov.cn:8443/sbzx/query', text: '纳税人名称：另一家公司有限公司' },
      { companyName: '北京初趣科技有限公司', taxId: '91110108MA01234567' },
    )).toThrowError(TaxPortalError)

    // 写入只读核对快照后，作战单和工作台快照自动融合官方对比徽章
    const store = makeFormalBook('2026-11')
    try {
      const dec10 = new Date('2026-12-10T11:05:00+08:00')
      recordOfficialFilingCheck(store, snapshot, dec10)
      const wb = readWorkbench(store, pack, dec10, '2026-11')
      const brief = wb.subpages.reports.filingBrief!
      expect(brief).toBeDefined()
      expect(brief.sandboxCheck.latest?.items).toHaveLength(2)
      expect(brief.actionItems[0]?.officialCheck?.status).toBe('unfiled')
      expect(wb.subpages.reports.taxItems.every(t => !t.note.includes('插件不知道'))).toBe(true)
    } finally {
      store.close()
    }
  })

  it('1221 V2 税负临界提示口径：季度 30 万区分安全 / 临近高风险 / 正好 30 万临界 / 超线，并导出 1,000 元按次纳税个人限定', () => {
    expect(NON_INVOICE_PERSONAL_LIMIT_NOTE).toContain('按次纳税个人')
    expect(NON_INVOICE_PERSONAL_LIMIT_NOTE).toContain('对方为企业时无论金额大小均须取得合规发票')

    // 正好 30 万元临界点：触发「正好达到 30 万元临界点」高风险预警，同时写明法定 ≤ 30 万（含本数）
    const storeExact = makeFormalBook('2026-10')
    try {
      const res = recordEntry(storeExact, pack, {
        date: '2026-11-15',
        summary: '季度技术服务收入',
        eventKind: 'sale_service',
        facts: { 'settlement.method': 'bank' },
        amounts: { invoice_total: '303000.00', invoice_net: '300000.00', invoice_tax: '3000.00' },
      }, new Date('2027-01-05T10:00:00+08:00'))
      expect(res.accepted).toBe(true)
      const brief = buildTaxFilingBrief(storeExact, pack, new Date('2027-01-05T10:00:00+08:00'))
      expect(brief.accepted).toBe(true)
      if (!brief.accepted) return
      const vat = brief.actionItems.find(a => a.taxKind === 'vat')
      expect(vat).toBeDefined()
      const warnText = vat!.warnings.join(' ')
      expect(warnText).toContain('正好达到 30 万元临界点')
      expect(warnText).toContain('≤ 30 万元（含本数）')
    } finally {
      storeExact.close()
    }
  })
})
