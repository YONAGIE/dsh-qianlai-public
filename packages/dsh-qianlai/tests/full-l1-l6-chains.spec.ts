import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { reviewBenefit, saveBenefit } from '../src/benefit-work.js'
import { setCompanyFacts, setOpeningBalances } from '../src/book.js'
import { closingCheck } from '../src/closing.js'
import { CompanyOnboarding, recordTaxObligations } from '../src/company-onboarding.js'
import { upcomingDeadlines } from '../src/deadlines.js'
import { recordEntry } from '../src/entries.js'
import { commitHistoricalBackfill, prepareHistoricalBackfill } from '../src/historical-backfill.js'
import { confirmHistoricalHandoff, planHistoricalHandoff, recordHandoffBalance } from '../src/historical-handoff.js'
import { checkInvoice } from '../src/invoices.js'
import { loadPack } from '../src/pack.js'
import { reviewPayroll, savePayroll } from '../src/payroll-work.js'
import { generateReport, previewReport } from '../src/report-export.js'
import { readStatements } from '../src/reports.js'
import { importStatement } from '../src/statements.js'
import { BookStore } from '../src/store.js'
import { taxWork } from '../src/tax-work.js'
import { readWorkbench } from '../src/workbench.js'

const pack = loadPack()
const NOW = new Date('2026-12-04T02:00:00Z')
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn()
})

function commitPayroll(store: BookStore, args: Record<string, unknown>) {
  const proposal = reviewPayroll(store, args, NOW, '')
  if (!('operation' in proposal) || proposal.operation === undefined) throw Error(JSON.stringify(proposal))
  return savePayroll(store, proposal, args, NOW)
}

function commitBenefit(store: BookStore, args: Record<string, unknown>) {
  const proposal = reviewBenefit(store, args, NOW)
  if (!('operation' in proposal) || proposal.operation === undefined) throw Error(JSON.stringify(proposal))
  return saveBenefit(store, proposal, args, NOW)
}

function setupEnterprise(opts: {
  filePath?: string
  taxpayerIdentity?: 'small-scale' | 'general' | 'unknown'
  startMonth?: string
  history?: 'previous' | 'new'
  lastMonth?: string
  payroll?: 'scheduled' | 'none'
  payday?: number
  social?: 'all' | 'none'
  accounts?: { holder: string; bank: string; number: string; currency: string; openedOn: string }[]
} = {}) {
  const store = new BookStore(opts.filePath ?? ':memory:')
  cleanup.push(() => { try { store.close() } catch { /* already closed */ } })
  const wizard = new CompanyOnboarding(store, () => NOW)
  const accounts = opts.accounts ?? [
    { holder: '合成全链路咨询有限公司', bank: '合成工商银行文新支行', number: '6222021202000006789', currency: 'CNY', openedOn: '2025-01-10' },
  ]
  const s1 = wizard.save(1, 0, {
    companyName: '合成全链路咨询有限公司',
    taxId: '91330100MA2SYN0018',
    establishedOn: '2024-12-08',
    province: '浙江省',
    city: '杭州市',
    taxpayerIdentity: opts.taxpayerIdentity ?? 'small-scale',
    taxStatus: '正常',
    taxAuthority: '国家税务总局合成区税务局',
    incomeMethod: '查账征收',
    accountingSystem: '小企业会计准则',
    business: ['none'],
    bankStatus: accounts.length ? 'provided' : 'none',
    accounts,
  })
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, {
    history: opts.history ?? 'previous',
    lastMonth: opts.history === 'new' ? '' : (opts.lastMonth ?? '2026-10'),
    startMonth: opts.startMonth ?? '2026-11',
  })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, {
    payroll: opts.payroll ?? 'scheduled',
    ...(opts.payroll === 'none' ? {} : { payday: opts.payday ?? 28 }),
    social: opts.social ?? 'all',
  })
  if (!s3.accepted) throw Error(s3.message)
  const done = wizard.confirm(s3.revision, false)
  if (!done.accepted) throw Error(done.message)
  return store
}

describe('L1–L6 全链路与全面排查审计回归', () => {
  it('L1 + L5：先导流水后传工资合笔拆分、社保增员与自动重匹、出表后补漏票出 V2 留 V1，且银行尾号去重不裂卡', () => {
    const store = setupEnterprise({ startMonth: '2026-11', history: 'previous', lastMonth: '2026-10', payroll: 'scheduled', social: 'all' })
    setOpeningBalances(store, pack, [
      { subjectCode: '1002', side: 'debit', amount: '50000.00' },
      { subjectCode: '4001', side: 'credit', amount: '50000.00' },
    ], NOW)
    recordTaxObligations(store, [
      { taxItem: '增值税及附加', filingCycle: '按季' },
      { taxItem: '个人所得税（工资薪金）', filingCycle: '按月' },
    ])

    // 1. 导入 2026-11 银行流水（含合笔工资 10570、社保 3600、收入 25250、房租 3500、办公 1200）
    const stmtMat = store.saveWorkMaterial('fp-l1-stmt', '2026-11_合成工行6789对账单.pdf', 'read', null)
    const imported = importStatement(store, {
      accountRef: '合成工商银行 尾号 6789',
      sourceBank: '合成工商银行',
      sourceAccountTail: '6789',
      materialId: stmtMat.id,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      printedOpeningBalance: '50000.00',
      rows: [
        { rowNumber: 1, occurredAt: '2026-11-06', direction: 'in', amount: '25250.00', balanceAfter: '75250.00', counterpartyName: '合成客户甲', rawDescription: '管理咨询费' },
        { rowNumber: 2, occurredAt: '2026-11-10', direction: 'out', amount: '3500.00', balanceAfter: '71750.00', counterpartyName: '合成物业', rawDescription: '办公室租金' },
        { rowNumber: 3, occurredAt: '2026-11-12', direction: 'out', amount: '1200.00', balanceAfter: '70550.00', counterpartyName: '合成办公商贸', rawDescription: '办公用品' },
        { rowNumber: 4, occurredAt: '2026-11-18', direction: 'out', amount: '3600.00', balanceAfter: '66950.00', counterpartyName: '合成社保税务扣款', rawDescription: '2026年11月社保费扣缴' },
        { rowNumber: 5, occurredAt: '2026-11-28', direction: 'out', amount: '10570.00', balanceAfter: '56380.00', counterpartyName: '批量代发工资', rawDescription: '2026-11月员工工资代发' },
      ],
    }, NOW)
    expect(imported.accepted).toBe(true)
    const lines = store.statementLines({ from: '2026-11-01', to: '2026-11-30' })

    // 审计项验证：建档写「合成工商银行文新支行 6789」，流水写「合成工商银行 尾号 6789」，工作台应归一化为 1 个账户不裂卡
    const wbMid = readWorkbench(store, pack, NOW, '2026-11')
    expect(wbMid.subpages.funds.accounts).toHaveLength(1)
    expect(wbMid.subpages.funds.totalBalance).toBe('56380.00')

    // 2. 先流水后工资表：自动命中 10570.00 批量代发并按员工拆清
    const payMat = store.saveWorkMaterial('fp-l1-pay', '2026-11_工资表.pdf', 'read', null)
    const savedDraft = commitPayroll(store, {
      action: 'draft',
      periodKey: '2026-11',
      revision: 0,
      materialId: payMat.id,
      rows: [
        { employeeId: 'e1', name: '合成员工甲', gross: '6500.00', personalSocial: '500.00', personalHousing: '0.00', individualTax: '30.00', otherDeduction: '0.00', net: '5970.00' },
        { employeeId: 'e2', name: '合成员工乙', gross: '5000.00', personalSocial: '400.00', personalHousing: '0.00', individualTax: '0.00', otherDeduction: '0.00', net: '4600.00' },
      ],
    })
    if (!savedDraft.accepted || !('suggestedStatementMatches' in savedDraft) || !('revision' in savedDraft)) throw Error('save draft failed')
    expect(savedDraft.suggestedStatementMatches).toHaveLength(1)
    expect(savedDraft.suggestedStatementMatches[0]?.kind).toBe('batch-all')

    const savedBatch = commitPayroll(store, {
      action: 'payment-batch',
      periodKey: '2026-11',
      revision: savedDraft.revision,
      statementLineId: lines[4]!.id,
      paidOn: '2026-11-28',
    })
    expect(savedBatch.accepted).toBe(true)

    // 3. 社保：先登记 2 人参保 + 保存缴费明细命中 3600 流水 → 确认实缴；再模拟 L5 新增第 3 人参保（不覆写前两人）
    const rosterMat = store.saveWorkMaterial('fp-l1-roster', '2026-11_社保名册.pdf', 'read', null)
    for (const [employeeId, name] of [['e1', '合成员工甲'], ['e2', '合成员工乙']] as const) {
      expect(commitBenefit(store, {
        action: 'enrollment', benefit: 'insurance', periodKey: '2026-11', employeeId, name, status: 'verified', materialId: rosterMat.id,
      }).accepted).toBe(true)
    }
    const savedContrib = commitBenefit(store, {
      action: 'contribution',
      benefit: 'insurance',
      periodKey: '2026-11',
      revision: 0,
      materialId: rosterMat.id,
      rows: [
        { employeeId: 'e1', name: '合成员工甲', companyAmount: '1500.00', personalAmount: '500.00' },
        { employeeId: 'e2', name: '合成员工乙', companyAmount: '1200.00', personalAmount: '400.00' },
      ],
    })
    if (!savedContrib.accepted || !('suggestedStatementMatches' in savedContrib)) throw Error('save contrib failed')
    expect(savedContrib.suggestedStatementMatches).toHaveLength(1)
    expect(commitBenefit(store, {
      action: 'paid',
      benefit: 'insurance',
      periodKey: '2026-11',
      revision: savedContrib.revision,
      paidOn: '2026-11-18',
      paidTotal: '3600.00',
      statementLineId: lines[3]!.id,
    }).accepted).toBe(true)

    // L5 增员第 3 人
    const addMat = store.saveWorkMaterial('fp-l5-add', '2026-11_新员工增员.pdf', 'read', null)
    expect(commitBenefit(store, {
      action: 'enrollment', benefit: 'insurance', periodKey: '2026-11', employeeId: 'e3', name: '合成员工丙', status: 'verified', materialId: addMat.id,
    }).accepted).toBe(true)

    // 4. 记齐 5 笔银行凭证并生成 2026-11 财务报表 V1
    const saleInv = checkInvoice(store, {
      invoiceNumber: '26332000002611000001', issueDate: '2026-11-05',
      buyerName: '合成客户甲', sellerName: '合成全链路咨询有限公司',
      amountExclTax: '25000.00', taxAmount: '250.00', totalInclTax: '25250.00',
    }, NOW)
    expect(saleInv.accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-06', summary: '收到管理咨询费', eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank', 'tax.small_scale_rate': '1pct' },
      amounts: { invoice_net: '25000.00', invoice_tax: '250.00', invoice_total: '25250.00' },
      invoiceNumber: '26332000002611000001', statementLineIds: [lines[0]!.id],
    }, NOW).accepted).toBe(true)
    const rentInv = checkInvoice(store, {
      invoiceNumber: '26332000002611000010', issueDate: '2026-11-10',
      buyerName: '合成全链路咨询有限公司', sellerName: '合成物业',
      amountExclTax: '3500.00', taxAmount: '0.00', totalInclTax: '3500.00',
    }, NOW)
    const officeInv = checkInvoice(store, {
      invoiceNumber: '26332000002611000011', issueDate: '2026-11-12',
      buyerName: '合成全链路咨询有限公司', sellerName: '合成办公商贸',
      amountExclTax: '1200.00', taxAmount: '0.00', totalInclTax: '1200.00',
    }, NOW)
    expect(rentInv.accepted && officeInv.accepted).toBe(true)
    const adminAlloc = (amt: string) => ({
      allocation_delivery: '0.00', allocation_admin: amt, allocation_selling: '0.00',
      allocation_production: '0.00', allocation_research: '0.00', allocation_development: '0.00',
      allocation_construction: '0.00', invoice_total: amt,
    })
    expect(recordEntry(store, pack, {
      date: '2026-11-10', summary: '支付办公室租金', eventKind: 'rent',
      facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
      amounts: adminAlloc('3500.00'), evidenceRoles: ['contract'], invoiceNumber: '26332000002611000010', statementLineIds: [lines[1]!.id],
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-12', summary: '购买办公用品', eventKind: 'office_supply',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '1200.00' }, invoiceNumber: '26332000002611000011', statementLineIds: [lines[2]!.id],
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-18', summary: '缴纳11月社保费', eventKind: 'social_insurance',
      facts: { 'settlement.method': 'bank' },
      amounts: { payroll_personal_social: '900.00', payroll_company_social: '2700.00', settlement: '3600.00' },
      evidenceRoles: ['tax_certificate'], statementLineIds: [lines[3]!.id],
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-28', summary: '发放11月工资', eventKind: 'payroll',
      facts: { 'settlement.method': 'bank' },
      amounts: { payroll_gross: '11500.00', payroll_net: '10570.00', payroll_personal_social: '900.00', payroll_personal_tax: '30.00', housing_fund_personal: '0.00' },
      evidenceRoles: ['payroll_sheet'], statementLineIds: [lines[4]!.id],
    }, NOW).accepted).toBe(true)

    // 确认本企业非适用期末事项为 no，并计提工资与单位社保（故意不计提公积金，验证不交公积金的小团队不死锁）
    const nonPayrollFacts = Object.fromEntries(
      pack.payload.closingItems
        .flatMap(item => item.requiredWhen.map(cond => cond.factKey))
        .filter(k => k !== 'entity.has_payroll')
        .map(k => [k, 'no']),
    )
    expect(setCompanyFacts(store, pack, { ...nonPayrollFacts, 'entity.has_payroll': 'yes' }).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-30', summary: '计提11月工资', eventKind: 'closing.payroll_accrual',
      facts: { 'recognition.period': '2026-11' },
      amounts: { payroll_gross_delivery: '0.00', payroll_gross_admin: '11500.00', payroll_gross_selling: '0.00', payroll_gross: '11500.00' },
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-30', summary: '计提11月单位社保', eventKind: 'closing.social_accrual',
      facts: { 'recognition.period': '2026-11' },
      amounts: {
        allocation_delivery: '0.00', allocation_admin: '2700.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00', allocation_development: '0.00',
        allocation_construction: '0.00', payroll_company_social: '2700.00',
      },
    }, NOW).accepted).toBe(true)

    const p1 = previewReport(store, pack, '2026-11', 'financial', NOW)
    if (!p1.accepted) throw Error(JSON.stringify(p1))
    expect(p1.accepted).toBe(true)
    const v1 = generateReport(store, pack, '2026-11', 'financial', p1.fingerprint, NOW)
    expect(v1.accepted && v1.artifact.version).toBe(1)

    // 5. L5 补录 1,800 元员工垫付差旅费 → 工作台立即检测 V1 过期需重算 V2 + 资金页显示待还个人垫付 1800.00 + 社保在保 3 人
    expect(checkInvoice(store, {
      invoiceNumber: '26332000002611000012', issueDate: '2026-11-26',
      buyerName: '合成全链路咨询有限公司', sellerName: '合成会务公司',
      amountExclTax: '1800.00', taxAmount: '0.00', totalInclTax: '1800.00',
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-26', summary: '补录员工垫付差旅会务费', eventKind: 'travel',
      facts: { 'settlement.method': 'personal_card', 'source.creditor': '合成员工甲' },
      amounts: { invoice_total: '1800.00' }, evidenceRoles: ['receipt'], invoiceNumber: '26332000002611000012',
    }, NOW).accepted).toBe(true)

    const wbStale = readWorkbench(store, pack, NOW, '2026-11')
    expect(wbStale.subpages.reports.stale).toBe(true)
    expect(wbStale.dock.kind).toBe('report-stale')
    expect(wbStale.subpages.funds.totalBalance).toBe('56380.00')
    expect(wbStale.subpages.funds.personalAdvances).toMatchObject({
      totalRemaining: '1800.00',
      items: [expect.objectContaining({ creditor: '合成员工甲', remainingAmount: '1800.00' })],
    })
    const socialStep = wbStale.subpages.progress.items.find(i => i.id === 'social')
    expect(socialStep?.status).toBe('done')
    expect(socialStep?.detail).toContain('3 人')

    // 重算生成 V2，保留 V1
    const p2 = previewReport(store, pack, '2026-11', 'financial', NOW)
    if (!p2.accepted) throw Error(p2.message)
    const v2 = generateReport(store, pack, '2026-11', 'financial', p2.fingerprint, NOW)
    expect(v2.accepted && v2.artifact.version).toBe(2)
    expect(readWorkbench(store, pack, NOW, '2026-11').subpages.reports.financialVersions.map(v => v.version)).toEqual([2, 1])
  })

  it('L2 + 审计项：一人初创动态隐藏工资与社保、个人垫付不扣对公银行户、无硬编码纳税人身份文案', () => {
    const store = setupEnterprise({
      taxpayerIdentity: 'small-scale',
      startMonth: '2026-11',
      history: 'new',
      payroll: 'none',
      social: 'none',
    })
    setOpeningBalances(store, pack, [], NOW)

    const inv = checkInvoice(store, {
      invoiceNumber: '26332000002611000002', issueDate: '2026-11-10',
      buyerName: '合成品牌客户', sellerName: '合成全链路咨询有限公司',
      amountExclTax: '12000.00', taxAmount: '120.00', totalInclTax: '12120.00',
    }, NOW)
    expect(inv.accepted).toBe(true)
    const imported = importStatement(store, {
      accountRef: '合成工商银行 尾号 6789',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      printedOpeningBalance: '0.00',
      rows: [
        { rowNumber: 1, occurredAt: '2026-11-03', direction: 'in', amount: '20000.00', balanceAfter: '20000.00', counterpartyName: '合成股东', rawDescription: '注册资本注资' },
        { rowNumber: 2, occurredAt: '2026-11-10', direction: 'in', amount: '12120.00', balanceAfter: '32120.00', counterpartyName: '合成品牌客户', rawDescription: '品牌咨询费' },
        { rowNumber: 3, occurredAt: '2026-11-15', direction: 'out', amount: '800.00', balanceAfter: '31320.00', counterpartyName: '合成云服务', rawDescription: '云服务器' },
      ],
    }, NOW)
    expect(imported.accepted).toBe(true)
    const lines = store.statementLines({ from: '2026-11-01', to: '2026-11-30' })

    expect(recordEntry(store, pack, {
      date: '2026-11-03', summary: '收到股东出资款', eventKind: 'capital_contribution',
      facts: { 'settlement.method': 'bank', 'capital.nature': 'registeredCapital' }, amounts: { contract: '20000.00' },
      evidenceRoles: ['contract'], statementLineIds: [lines[0]!.id],
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-10', summary: '首笔品牌咨询收入', eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank', 'tax.small_scale_rate': '1pct' },
      amounts: { invoice_net: '12000.00', invoice_tax: '120.00', invoice_total: '12120.00' },
      invoiceNumber: '26332000002611000002', statementLineIds: [lines[1]!.id],
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-15', summary: '云服务器月费', eventKind: 'purchase_service',
      facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
      amounts: {
        allocation_delivery: '0.00', allocation_admin: '800.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00', allocation_development: '0.00',
        allocation_construction: '0.00', invoice_total: '800.00',
      },
      statementLineIds: [lines[2]!.id],
    }, NOW).accepted).toBe(true)
    expect(recordEntry(store, pack, {
      date: '2026-11-18', summary: '老板个人垫付办公采购', eventKind: 'office_supply',
      facts: { 'settlement.method': 'personal_card', 'source.creditor': '合成股东' },
      amounts: { invoice_total: '1500.00' }, evidenceRoles: ['receipt'],
    }, NOW).accepted).toBe(true)

    const stmt = readStatements(store, pack, '2026-11')
    expect(stmt.accepted && stmt.balanceSheet.balanced).toBe(true)
    const wb = readWorkbench(store, pack, NOW, '2026-11')
    expect(wb.company?.taxpayerIdentity).toBe('小规模纳税人')
    expect(wb.company?.hasPayroll).toBe(false)
    expect(wb.company?.hasSocial).toBe(false)
    expect(wb.subpages.progress.hiddenNotes.length).toBeGreaterThanOrEqual(2)
    expect(wb.subpages.funds.totalBalance).toBe('31320.00')
    expect(wb.subpages.funds.personalAdvances?.totalRemaining).toBe('1500.00')

    // 验证一般纳税人档案展示不会被硬编码覆盖
    const savedRecord = store.companyOnboarding()!
    store.saveCompanyOnboarding({
      ...savedRecord,
      enterprise: { ...savedRecord.enterprise!, taxpayerIdentity: 'general' },
    })
    expect(readWorkbench(store, pack, NOW, '2026-11').company?.taxpayerIdentity).toBe('一般纳税人')

    // 结账检查不出现英文 receipt 且无个税催报
    const check = closingCheck(store, pack, '2026-11', NOW)
    expect(JSON.stringify(check)).not.toContain('receipt')
    const dl = upcomingDeadlines(store, pack, NOW)
    expect(dl.accepted && dl.items.some(i => i.deadlineId === 'iit.monthly')).toBe(false)
  })

  it('L3：断档补齐 2026-10（含偿还 2,000 元期初股东垫款）并与 2026-11 无缝衔接，切回 10 月资金余额准确', () => {
    const store = setupEnterprise({ startMonth: '2026-11', history: 'previous', lastMonth: '2026-09', payroll: 'none', social: 'none' })
    // 2026-11 承接期初（10月还完 2000 垫款并净增 10000 后：银行 50000，本年利润 10000，实收资本 40000，224102 归零）
    setOpeningBalances(store, pack, [
      { subjectCode: '1002', side: 'debit', amount: '50000.00' },
      { subjectCode: '4001', side: 'credit', amount: '40000.00' },
      { subjectCode: '4103', side: 'credit', amount: '10000.00' },
    ], NOW)

    const scopeMat = store.saveWorkMaterial('fp-l3-scope', '2026-09末_期初余额表与垫款说明.pdf', 'read', null)
    const stmt10Mat = store.saveWorkMaterial('fp-l3-stmt10', '2026-10_工行6789流水.pdf', 'read', null)
    const repayMat = store.saveWorkMaterial('fp-l3-repay', '2026-10_股东垫款偿还说明.pdf', 'read', null)
    const sale10Mat = store.saveWorkMaterial('fp-l3-sale10', '2026-10_咨询收入票.pdf', 'read', null)

    const plan = planHistoricalHandoff(store, { materialId: scopeMat.id, coveredMonths: [] }, NOW)
    if (!plan.accepted || !('handoffId' in plan)) throw Error('plan failed')
    expect(plan.missingMonths).toEqual(['2026-10'])
    expect(confirmHistoricalHandoff(store, plan.handoffId, 'confirmed', NOW).accepted).toBe(true)

    const handoffAdj = recordHandoffBalance(store, {
      handoffBalanceKind: 'owner_advance',
      handoffAmount: '2000.00',
      note: '2026-09末遗留股东垫款',
      materialId: scopeMat.id,
    }, NOW)
    if (!handoffAdj.accepted) throw Error(handoffAdj.message)

    // 10 月补账预演与落账：2026-09 末期初银行 42000 / 股东垫款 2000 / 实收资本 40000；10 月收咨询费 10000（免税）+ 还股东垫款 2000 → 期末银行 50000，精准衔接 11 月期初！
    const inv10 = checkInvoice(store, {
      invoiceNumber: '26332000002610000001', issueDate: '2026-10-12',
      buyerName: '合成十月客户', sellerName: '合成全链路咨询有限公司',
      amountExclTax: '10000.00', taxAmount: '0.00', totalInclTax: '10000.00',
    }, NOW)
    expect(inv10.accepted).toBe(true)

    const prepared = prepareHistoricalBackfill(store, pack, {
      handoffId: plan.handoffId,
      periods: [{
        periodKey: '2026-10',
        opening: {
          materialId: scopeMat.id,
          balances: [
            { subjectCode: '1002', side: 'debit', amount: '42000.00' },
            { subjectCode: '224102', side: 'credit', amount: '2000.00' },
            { subjectCode: '4001', side: 'credit', amount: '40000.00' },
          ],
        },
        statements: [{
          materialId: stmt10Mat.id,
          accountRef: '合成工商银行 尾号 6789',
          sourceBank: '合成工商银行',
          sourceAccountTail: '6789',
          periodStart: '2026-10-01',
          periodEnd: '2026-10-31',
          printedOpeningBalance: '42000.00',
          rows: [
            { rowNumber: 1, occurredAt: '2026-10-12', direction: 'in', amount: '10000.00', balanceAfter: '52000.00', counterpartyName: '合成十月客户', rawDescription: '十月咨询费' },
            { rowNumber: 2, occurredAt: '2026-10-20', direction: 'out', amount: '2000.00', balanceAfter: '50000.00', counterpartyName: '合成股东', rawDescription: '偿还期初股东垫款' },
          ],
        }],
        entries: [
          {
            materialId: sale10Mat.id,
            sourceRef: 'inv-10-1',
            date: '2026-10-12',
            summary: '10月咨询服务收入',
            eventKind: 'sale_service',
            facts: { 'settlement.method': 'bank', 'tax.small_scale_rate': 'exempt' },
            amounts: { invoice_net: '10000.00', invoice_tax: '0.00', invoice_total: '10000.00' },
            invoiceNumber: '26332000002610000001',
            statementRows: [{ materialId: stmt10Mat.id, rowNumber: 1 }],
          },
          {
            materialId: repayMat.id,
            sourceRef: 'repay-10-1',
            date: '2026-10-20',
            summary: '偿还2026-09末股东垫款',
            eventKind: 'personal_advance_repayment',
            facts: {
              'settlement.method': 'bank',
              'source.event': 'opening:224102',
              'source.creditor': '合成股东',
              'source.material': String(repayMat.id),
            },
            amounts: { settlement: '2000.00' },
            statementRows: [{ materialId: stmt10Mat.id, rowNumber: 2 }],
          },
        ],
      }],
    }, NOW)
    if (!prepared.accepted) throw Error(JSON.stringify(prepared))

    const committed = commitHistoricalBackfill(store, pack, prepared.draftId, NOW)
    expect(committed.accepted).toBe(true)
    if (!committed.accepted) throw Error(committed.message)
    const repayVoucherNo = committed.months[0]!.vouchers[1]!.voucherNo

    // 联动交接记录结清历史股东垫款
    const reconciled = recordHandoffBalance(store, {
      adjustmentId: handoffAdj.adjustment.id,
      handoffBalanceKind: 'owner_advance',
      handoffVoucherNo: repayVoucherNo,
    }, NOW)
    expect(reconciled.accepted && reconciled.adjustment.state).toBe('reconciled')

    // 再导入 2026-11 流水（期初 50000 → 期末 56000），验证切回 2026-10 时余额仍精准为 50000.00 而非错取 11 月的 56000.00
    expect(importStatement(store, {
      accountRef: '合成工商银行 尾号 6789',
      sourceBank: '合成工商银行',
      sourceAccountTail: '6789',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      printedOpeningBalance: '50000.00',
      rows: [
        { rowNumber: 1, occurredAt: '2026-11-05', direction: 'in', amount: '6000.00', balanceAfter: '56000.00', counterpartyName: '合成十一月客户', rawDescription: '十一月咨询费' },
      ],
    }, NOW).accepted).toBe(true)

    const wbOct = readWorkbench(store, pack, NOW, '2026-10')
    const wbNov = readWorkbench(store, pack, NOW, '2026-11')
    expect(wbOct.subpages.funds.totalBalance).toBe('50000.00')
    expect(wbOct.subpages.funds.personalAdvances?.totalRemaining).toBe('0.00')
    expect(wbNov.subpages.funds.totalBalance).toBe('56000.00')
  })

  it('L4：增值税按季 vs 按月双路径切换 + 已申报回执自动消警不再重复催报', () => {
    // 路径 A：按季度 + 2026-Q3 已报回执
    const storeQ = setupEnterprise({ startMonth: '2026-11', history: 'previous', lastMonth: '2026-10', payroll: 'none', social: 'none' })
    recordTaxObligations(storeQ, [{ taxItem: '增值税及附加', filingCycle: '按季' }])
    const q3Mat = storeQ.saveWorkMaterial('fp-l4-q3', '2026Q3_已申报季报回执.pdf', 'read', null)
    expect(taxWork(storeQ, pack, {
      action: 'attach', kind: 'vat', periodKey: '2026-Q3',
      sourceCompany: '合成全链路咨询有限公司', sourcePeriod: '2026-Q3', sourceTaxKind: 'vat',
      materialId: q3Mat.id, evidenceKind: 'filing-receipt', evidenceDate: '2026-10-14', evidenceAmount: '0.00',
    }, NOW).accepted).toBe(true)
    const wbQ = readWorkbench(storeQ, pack, NOW, '2026-11')
    expect(wbQ.company?.vatCadence).toBe('quarterly')
    expect(wbQ.subpages.reports.taxItems.some(t => t.period === '2026-Q3' && t.status === 'filed')).toBe(true)

    // 路径 B：按月 + 2026-10 已报回执消警 + 2026-11 征期提醒仍保留
    const storeM = setupEnterprise({ startMonth: '2026-10', history: 'previous', lastMonth: '2026-09', payroll: 'none', social: 'none' })
    recordTaxObligations(storeM, [{ taxItem: '增值税及附加', filingCycle: '按月' }])
    const octMat = storeM.saveWorkMaterial('fp-l4-oct', '2026-10_已申报月报回执.pdf', 'read', null)
    expect(taxWork(storeM, pack, {
      action: 'attach', kind: 'vat', periodKey: '2026-10',
      sourceCompany: '合成全链路咨询有限公司', sourcePeriod: '2026-10', sourceTaxKind: 'vat',
      materialId: octMat.id, evidenceKind: 'filing-receipt', evidenceDate: '2026-11-12', evidenceAmount: '273.96',
    }, NOW).accepted).toBe(true)
    const wbM = readWorkbench(storeM, pack, NOW, '2026-11')
    expect(wbM.company?.vatCadence).toBe('monthly')
    expect(wbM.subpages.reports.taxItems.some(t => t.period === '2026-10' && t.status === 'filed')).toBe(true)
    expect(wbM.subpages.reports.taxItems.some(t => t.period === '2026-11' && t.status === 'upcoming')).toBe(true)
  })

  it('L6：双银行卡防串户 + 缺合同待办经 SQLite 重启持久保留并在补件后消警', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qianlai-l6-'))
    const dbPath = join(dir, 'book.sqlite')
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))

    const store1 = setupEnterprise({
      filePath: dbPath,
      startMonth: '2026-11',
      history: 'previous',
      lastMonth: '2026-10',
      payroll: 'none',
      social: 'none',
      accounts: [
        { holder: '合成全链路咨询有限公司', bank: '合成工商银行文新支行', number: '6222021202000006789', currency: 'CNY', openedOn: '2025-01-10' },
        { holder: '合成全链路咨询有限公司', bank: '合成招商银行科技支行', number: '6214855710000008890', currency: 'CNY', openedOn: '2025-06-01' },
      ],
    })
    setOpeningBalances(store1, pack, [
      { subjectCode: '1002', side: 'debit', amount: '60000.00' },
      { subjectCode: '4001', side: 'credit', amount: '60000.00' },
    ], NOW)
    expect(importStatement(store1, {
      accountRef: '合成工商银行 尾号 6789', sourceBank: '合成工商银行', sourceAccountTail: '6789',
      periodStart: '2026-11-01', periodEnd: '2026-11-30', printedOpeningBalance: '50000.00',
      rows: [{ rowNumber: 1, occurredAt: '2026-11-05', direction: 'in', amount: '6380.00', balanceAfter: '56380.00', counterpartyName: '合成客户甲', rawDescription: '咨询费' }],
    }, NOW).accepted).toBe(true)
    expect(importStatement(store1, {
      accountRef: '合成招商银行 尾号 8890', sourceBank: '合成招商银行', sourceAccountTail: '8890',
      periodStart: '2026-11-01', periodEnd: '2026-11-30', printedOpeningBalance: '10000.00',
      rows: [{ rowNumber: 1, occurredAt: '2026-11-22', direction: 'in', amount: '8000.00', balanceAfter: '18000.00', counterpartyName: '合成软件客户', rawDescription: '技术咨询款（待补合同）' }],
    }, NOW).accepted).toBe(true)

    const matter = store1.createWorkMatter('合成软件客户 8000 元收款待补合同', '2026-11', ['正式合同及交付确认单'])
    store1.close()

    // 模拟重启重新打开同一个 SQLite 文件
    const store2 = new BookStore(dbPath)
    cleanup.push(() => store2.close())
    const wbAfterRestart = readWorkbench(store2, pack, NOW, '2026-11')
    expect(wbAfterRestart.subpages.funds.accounts).toHaveLength(2)
    expect(wbAfterRestart.subpages.funds.totalBalance).toBe('74380.00')
    expect(wbAfterRestart.dock.kind).toBe('material')
    expect(wbAfterRestart.dock.summary).toContain('正式合同及交付确认单')

    // 补齐合同并结清该待办
    const contractMat = store2.saveWorkMaterial('fp-l6-contract', '2026-11_正式咨询合同及交付确认单.pdf', 'read', null)
    const reloaded = store2.workMatter(matter.id)!
    store2.updateWorkMatter({
      ...reloaded,
      missing: [],
      materialLinks: [{ materialId: contractMat.id }],
    })
    const wbCleared = readWorkbench(store2, pack, NOW, '2026-11')
    expect(wbCleared.subpages.progress.exceptions.some(e => e.id === `matter-${matter.id}`)).toBe(false)
  })
})
