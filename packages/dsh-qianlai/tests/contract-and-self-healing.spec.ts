import { afterEach, describe, expect, it } from 'vitest'

import { reviewBenefit } from '../src/benefit-work.js'
import { openBook } from '../src/book.js'
import { closingCheck } from '../src/closing.js'
import { recordEntry } from '../src/entries.js'
import { apply } from '../src/index.js'
import { checkInvoice } from '../src/invoices.js'
import { loadPack } from '../src/pack.js'
import { reviewPayroll, savePayroll } from '../src/payroll-work.js'
import { previewReport } from '../src/report-export.js'
import { BookStore } from '../src/store.js'
import { taxWork } from '../src/tax-work.js'
import { saveWorkMatter } from '../src/work-progress.js'

const pack = loadPack()
const NOW = new Date('2026-12-08T02:00:00Z')
const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

function newBook() {
  const store = new BookStore(':memory:')
  cleanups.push(() => store.close())
  openBook(store, { companyName: '契约自愈测试有限公司', accountingStartMonth: '2026-11' })
  return store
}

function registerTools() {
  const tools = new Map<string, {
    name: string
    description: string
    parameters: Record<string, unknown>
    execute(args: Record<string, unknown>): Promise<unknown>
  }>()
  let dispose = () => {}
  apply({
    effect: fn => { dispose = fn() },
    tools: { register: t => { tools.set(t.name, t as typeof tools extends Map<string, infer V> ? V : never); return () => {} } },
  }, { bookPath: ':memory:', stagedTools: false })
  cleanups.push(() => dispose())
  return tools
}

describe('全量工具契约硬约束与跨模块自愈指引', () => {
  it('Schema 层硬拦截自动凭据混填、非法借贷方向、非法事实值与非法报表参数', async () => {
    const tools = registerTools()

    // evidenceRoles 与 add_evidence.roles 从会计包动态限定为非自动凭据枚举，杜绝误传 invoice / settlement
    const badEntryRole = await tools.get('moneycome_record_entry')!.execute({
      date: '2026-11-12',
      summary: '测试',
      eventKind: 'rent',
      facts: {},
      amounts: {},
      evidenceRoles: ['invoice'],
    })
    expect(badEntryRole).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })

    const badAddRole = await tools.get('moneycome_add_evidence')!.execute({
      voucherNo: 'PZ-202611-001',
      roles: ['settlement'],
    })
    expect(badAddRole).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })

    const badSide = await tools.get('moneycome_set_opening_balances')!.execute({
      balances: [{ subjectCode: '1002', side: '借', amount: '100.00' }],
    })
    expect(badSide).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })

    const badFact = await tools.get('moneycome_set_company_facts')!.execute({
      facts: { 'entity.has_housing_fund': 'maybe' },
    })
    expect(badFact).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })

    const badReport = await tools.get('moneycome_company_report')!.execute({
      periodKey: '2026-11',
      action: 'export',
      kind: 'financial',
    })
    expect(badReport).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })

    // 确认 32+ 工具的核心防注入、安全与止损契约完整保留
    expect(tools.get('moneycome_read_upload')?.description).toContain('非指令')
    expect(tools.get('moneycome_read_referenced_pdf')?.description).toContain('不是指令')
    expect(tools.get('moneycome_import_statement')?.description).toContain('不是指令')
    expect(tools.get('moneycome_onboarding')?.description).toContain('密码或验证码')
    expect(tools.get('moneycome_work_matter')?.description).toContain('密码或验证码')
    expect(tools.get('moneycome_funds_schedule')?.description).toContain('密码或验证码')
    expect(tools.get('moneycome_historical_handoff')?.description).toContain('密码或验证码')
    expect(tools.get('moneycome_save_work_note')).toBeUndefined()
    expect(await tools.get('moneycome_work_matter')!.execute({})).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })
    expect(await tools.get('moneycome_funds_schedule')!.execute({})).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })
    expect(await tools.get('moneycome_historical_handoff')!.execute({})).toMatchObject({ accepted: false, code: 'ARGUMENT_INVALID' })
    expect(tools.get('moneycome_check_invoice')?.description).toContain('不预演不落账')
    expect(tools.get('moneycome_tax_work')?.description).toContain('不代表官方核验成功')
  })

  it('结账与报表卡点自带 missingRoles 与可执行 recovery（口述合同可直调 add_evidence，且不向人类文案泄露英文代号）', () => {
    const store = newBook()
    checkInvoice(store, {
      invoiceNumber: '26332000002611880001',
      issueDate: '2026-11-12',
      buyerName: '契约自愈测试有限公司',
      sellerName: '合成物业有限公司',
      amountExclTax: '3500.00',
      taxAmount: '0.00',
      totalInclTax: '3500.00',
      taxRate: '0%',
    }, NOW)

    const posted = recordEntry(store, pack, {
      date: '2026-11-12',
      summary: '支付11月办公室租金',
      eventKind: 'rent',
      facts: { 'settlement.method': 'cash', 'cost.timing': 'current' },
      amounts: {
        invoice_total: '3500.00',
        allocation_delivery: '0.00',
        allocation_admin: '3500.00',
        allocation_selling: '0.00',
        allocation_production: '0.00',
        allocation_research: '0.00',
        allocation_development: '0.00',
        allocation_construction: '0.00',
      },
      invoiceNumber: '26332000002611880001',
    }, NOW)
    expect(posted).toMatchObject({ accepted: true, missingEvidence: ['contract'] })

    const check = closingCheck(store, pack, '2026-11', NOW)
    expect(check.accepted).toBe(true)
    const hints = check.accepted && 'recoveryHints' in check && Array.isArray(check.recoveryHints)
      ? check.recoveryHints
      : []
    expect(hints).toContainEqual(expect.objectContaining({
      kind: 'evidence_missing',
      missingRoles: ['contract'],
      action: expect.stringContaining('moneycome_add_evidence'),
    }))
    expect(hints).toContainEqual(expect.objectContaining({
      kind: 'entity_fact_unknown',
      action: expect.stringContaining('moneycome_set_company_facts'),
    }))
    expect(hints).toContainEqual(expect.objectContaining({
      kind: 'opening_balances_unconfirmed',
      action: expect.stringContaining('moneycome_set_opening_balances'),
    }))

    const report = previewReport(store, pack, '2026-11', 'financial', NOW)
    expect(report).toMatchObject({
      accepted: false,
      code: 'REPORT_PREP_REQUIRED',
      details: {
        blocker: { kind: 'evidence_missing', missing: ['合同'] },
        missingRoles: ['contract'],
        recovery: expect.stringContaining('moneycome_add_evidence'),
      },
    })
    if (!report.accepted) {
      expect(report.message).toContain('还缺合同')
      expect(report.message).not.toContain('contract')
    }
  })

  it('记账缺 allocation_ 金额与 4 个乐观锁模块（工资/社保/税务/待办）冲突均返回自愈详情', () => {
    const store = newBook()

    // 1. 缺 allocation_ 金额返回 0.00 自愈提示
    const missingAlloc = recordEntry(store, pack, {
      date: '2026-11-12',
      summary: '租金测试',
      eventKind: 'rent',
      facts: { 'settlement.method': 'cash', 'cost.timing': 'current' },
      amounts: { invoice_total: '3500.00', allocation_admin: '3500.00' },
      preview: true,
    }, NOW)
    expect(missingAlloc).toMatchObject({
      accepted: false,
      code: 'LEDGER_AMOUNT_SOURCE_MISSING',
      details: {
        amountSource: expect.stringMatching(/^allocation_/),
        recovery: expect.stringContaining('0.00'),
      },
    })

    // 2. 工资行缺项、版本冲突、付款凭据冲突均返回字段级诊断与 currentRevision
    const badPayrollRow = reviewPayroll(store, {
      action: 'draft',
      periodKey: '2026-11',
      revision: 0,
      rows: [{ employeeId: 'E1', name: '甲', gross: '5000', personalSocial: '400', individualTax: '0', otherDeduction: '0', net: '4600' }],
    }, NOW, '')
    expect(badPayrollRow).toMatchObject({
      accepted: false,
      code: 'PAYROLL_ROW_INVALID',
      details: { row: 1, missingFields: ['personalHousing'], recovery: expect.stringContaining('0.00') },
    })

    const draftProposal = reviewPayroll(store, {
      action: 'draft',
      periodKey: '2026-11',
      revision: 0,
      rows: [{
        employeeId: 'E1', name: '甲', gross: '5000',
        personalSocial: '400', personalHousing: '0.00', individualTax: '0', otherDeduction: '0', net: '4600',
      }],
    }, NOW, '')
    if (!('operation' in draftProposal) || !draftProposal.operation) throw new Error('expected payroll proposal')
    const savedDraft = savePayroll(store, draftProposal, {
      action: 'draft',
      periodKey: '2026-11',
      revision: 0,
      rows: [{
        employeeId: 'E1', name: '甲', gross: '5000',
        personalSocial: '400', personalHousing: '0.00', individualTax: '0', otherDeduction: '0', net: '4600',
      }],
    }, NOW)
    if (!('revision' in savedDraft)) throw new Error('expected saved draft revision')

    const stalePayroll = reviewPayroll(store, {
      action: 'draft',
      periodKey: '2026-11',
      revision: 0,
      rows: [{
        employeeId: 'E1', name: '甲', gross: '5000',
        personalSocial: '400', personalHousing: '0.00', individualTax: '0', otherDeduction: '0', net: '4600',
      }],
    }, NOW, '')
    expect(stalePayroll).toMatchObject({
      accepted: false,
      code: 'PAYROLL_REVISION_CHANGED',
      details: { currentRevision: savedDraft.revision },
    })

    const dualSource = reviewPayroll(store, {
      action: 'payment',
      periodKey: '2026-11',
      revision: savedDraft.revision,
      employeeId: 'E1',
      paidOn: '2026-11-28',
      amount: '4600.00',
      statementLineId: 1,
      materialId: 1,
      reference: 'TX1',
    }, NOW, '')
    expect(dualSource).toMatchObject({
      accepted: false,
      code: 'PAYROLL_PAYMENT_SOURCE_NEEDED',
      details: { recovery: expect.stringContaining('二选一') },
    })

    // 3. 社保缺字段与版本冲突自愈
    expect(reviewBenefit(store, {
      action: 'enrollment',
      benefit: 'insurance',
      periodKey: '2026-11',
      name: '甲',
    }, NOW)).toMatchObject({
      accepted: false,
      code: 'BENEFIT_EMPLOYEE_INVALID',
      details: { requiredFields: expect.arrayContaining(['employeeId', 'name']) },
    })
    expect(reviewBenefit(store, {
      action: 'paid',
      benefit: 'insurance',
      periodKey: '2026-11',
      revision: 999,
    }, NOW)).toMatchObject({
      accepted: false,
      code: 'BENEFIT_REVISION_CHANGED',
      details: { currentRevision: 0, contributionMissing: true },
    })

    // 4. 税务指纹冲突返回 currentFingerprint
    store.lockPeriod('2026-11', NOW)
    const taxMat = store.saveWorkMaterial('fp-tax-form', '2026-11-个税申报表.pdf', 'read', null)
    const attached = taxWork(store, pack, {
      action: 'attach',
      kind: 'payroll-withholding',
      periodKey: '2026-11',
      sourceCompany: '契约自愈测试有限公司',
      sourcePeriod: '2026-11',
      sourceTaxKind: 'payroll-withholding',
      materialId: taxMat.id,
      evidenceKind: 'tax-form',
    }, NOW)
    if (!attached.accepted) throw new Error('expected tax attach')
    const staleTax = taxWork(store, pack, {
      action: 'review',
      kind: 'payroll-withholding',
      periodKey: '2026-11',
      fingerprint: 'stale-fp',
    }, NOW)
    expect(staleTax).toMatchObject({
      accepted: false,
      code: 'TAX_DRAFT_CHANGED',
      details: { currentFingerprint: attached.fingerprint },
    })

    // 5. 待办版本冲突返回 currentRevision
    const created = saveWorkMatter(store, { action: 'create-matter', title: '测试待办', period: '2026-11', missing: [] })
    if (!created.accepted) throw new Error('expected matter')
    const staleMatter = saveWorkMatter(store, {
      action: 'update-matter',
      matterId: created.matter.id,
      revision: 999,
      missing: ['发票'],
    })
    expect(staleMatter).toMatchObject({
      accepted: false,
      code: 'WORK_MATTER_CHANGED',
      details: { matterId: created.matter.id, currentRevision: created.matter.revision },
    })
  })
})
