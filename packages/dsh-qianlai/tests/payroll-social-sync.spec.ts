import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { setCompanyFacts, setOpeningBalances } from '../src/book.js'
import { closingCheck } from '../src/closing.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
import { apply } from '../src/index.js'
import { loadPack } from '../src/pack.js'
import { BookStore } from '../src/store.js'
import { readWorkbench } from '../src/workbench.js'

const pack = loadPack()
const NOW = new Date('2026-12-07T02:00:00Z')
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn()
})

function createPayrollCompany() {
  const dir = mkdtempSync(join(tmpdir(), 'qianlai-e1-sync-'))
  const bookPath = join(dir, 'book.sqlite')
  const store = new BookStore(bookPath)
  cleanup.push(() => {
    try { store.close() } catch { /* already closed */ }
    rmSync(dir, { recursive: true, force: true })
  })
  const wizard = new CompanyOnboarding(store, () => NOW)
  const s1 = wizard.save(1, 0, {
    companyName: '合成工资社保联动有限公司',
    taxId: '91330100MA2E100018',
    establishedOn: '2024-12-08',
    province: '浙江省',
    city: '杭州市',
    taxpayerIdentity: 'small-scale',
    taxStatus: '正常',
    taxAuthority: '国家税务总局合成区税务局',
    incomeMethod: '查账征收',
    accountingSystem: '小企业会计准则',
    business: ['none'],
    bankStatus: 'provided',
    accounts: [{ holder: '合成工资社保联动有限公司', bank: '合成工商银行支行', number: '1202000000000006789', currency: 'CNY', openedOn: '2025-01-10' }],
  })
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, { history: 'previous', lastMonth: '2026-10', startMonth: '2026-11' })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, { payroll: 'scheduled', payday: 28, social: 'all' })
  if (!s3.accepted) throw Error(s3.message)
  const done = wizard.confirm(s3.revision, false)
  if (!done.accepted) throw Error(done.message)
  setOpeningBalances(store, pack, [
    { subjectCode: '1002', side: 'debit', amount: '50000.00' },
    { subjectCode: '4001', side: 'credit', amount: '50000.00' },
  ], NOW)
  return { dir, bookPath, store }
}

describe('E-1 工资社保凭证兜底联动工作台进度、零公积金事实与审批回退', () => {
  it('未登记工资/社保草稿但已正式入账凭证时，工作台准确反映已计提/已入账，不再误报待上传', () => {
    const { store } = createPayrollCompany()

    // 仅计提工资未发 -> 进度为 attention（已计提待发）
    const accruePay = recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '计提 2026-11 工资',
      eventKind: 'closing.payroll_accrual',
      facts: { 'recognition.period': '2026-11' },
      amounts: { payroll_gross_delivery: '0.00', payroll_gross_admin: '11500.00', payroll_gross_selling: '0.00', payroll_gross: '11500.00' },
    }, NOW)
    expect(accruePay.accepted).toBe(true)

    const wbAccrued = readWorkbench(store, pack, NOW, '2026-11')
    const payAccruedItem = wbAccrued.subpages.progress.items.find(i => i.id === 'payroll')
    expect(payAccruedItem).toMatchObject({ status: 'attention', statusText: '已计提待发' })

    // 正式发放工资 + 计提/缴纳社保凭证 -> 工作台工资与社保均为 done（已入账）
    const payDisburse = recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '代发 2026-11 工资',
      eventKind: 'payroll',
      facts: { 'settlement.method': 'bank' },
      amounts: {
        payroll_gross: '11500.00',
        payroll_net: '10570.00',
        payroll_personal_social: '900.00',
        payroll_personal_tax: '30.00',
        housing_fund_personal: '0.00',
      },
      evidenceRoles: ['payroll_sheet'],
    }, NOW)
    expect(payDisburse.accepted).toBe(true)

    const socialAccrue = recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '计提 2026-11 单位社保',
      eventKind: 'closing.social_accrual',
      facts: { 'recognition.period': '2026-11' },
      amounts: {
        allocation_delivery: '0.00', allocation_admin: '2700.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00', allocation_development: '0.00',
        allocation_construction: '0.00', payroll_company_social: '2700.00',
      },
    }, NOW)
    expect(socialAccrue.accepted).toBe(true)
    expect(readWorkbench(store, pack, NOW, '2026-11').subpages.progress.items.find(i => i.id === 'social'))
      .toMatchObject({ status: 'attention', statusText: '已计提待缴' })

    const socialPay = recordEntry(store, pack, {
      date: '2026-11-18',
      summary: '缴纳 2026-11 社保',
      eventKind: 'social_insurance',
      facts: { 'settlement.method': 'bank' },
      amounts: { payroll_personal_social: '900.00', payroll_company_social: '2700.00', settlement: '3600.00' },
      evidenceRoles: ['tax_certificate'],
    }, NOW)
    expect(socialPay.accepted).toBe(true)

    const wbDone = readWorkbench(store, pack, NOW, '2026-11')
    expect(wbDone.subpages.progress.items.find(i => i.id === 'payroll')).toMatchObject({ status: 'done', statusText: '已入账' })
    expect(wbDone.subpages.progress.items.find(i => i.id === 'social')).toMatchObject({ status: 'done', statusText: '已入账' })
  })

  it('通过 setCompanyFacts 记录 entity.has_housing_fund=no 后，结账检查不再卡在住房公积金计提', () => {
    const { store } = createPayrollCompany()
    const before = closingCheck(store, pack, '2026-11', NOW)
    expect(before.accepted).toBe(true)
    if (!before.accepted || !('checks' in before)) throw Error('expected closing check report')
    const beforeBlockers = before.checks.flatMap(c => c.blockers as { itemId?: string }[])
    expect(beforeBlockers.some(b => b.itemId === 'closing.housing_fund_accrual')).toBe(true)

    const setRes = setCompanyFacts(store, pack, { 'entity.has_housing_fund': 'no' })
    expect(setRes.accepted).toBe(true)

    const after = closingCheck(store, pack, '2026-11', NOW)
    expect(after.accepted).toBe(true)
    if (!after.accepted || !('checks' in after)) throw Error('expected closing check report')
    const afterBlockers = after.checks.flatMap(c => c.blockers as { itemId?: string }[])
    expect(afterBlockers.some(b => b.itemId === 'closing.housing_fund_accrual')).toBe(false)
  })

  it('宿主缺少 userQuestions 控件时，moneycome_payroll 与 moneycome_benefits 自动回退到 approval.request 确认并保存', async () => {
    const { bookPath, store } = createPayrollCompany()
    store.close()

    type RegisteredTool = Parameters<Parameters<typeof apply>[0]['tools']['register']>[0]
    const tools = new Map<string, RegisteredTool>()
    const approvalRequest = vi.fn(async () => 'allowed-once' as const)
    let dispose: (() => void) | undefined
    apply({
      effect(fn) { dispose = fn() },
      tools: {
        register(def) {
          tools.set(def.name, def)
          return () => tools.delete(def.name)
        },
      },
      get(name) {
        if (name === 'approval') return { request: approvalRequest }
        return undefined
      },
    }, { bookPath })
    cleanup.push(() => dispose?.())

    const exec = {
      callId: 'call-e1-1',
      signal: new AbortController().signal,
      agent: { session: { id: 'sess-e1-fallback' } },
    }

    const payrollRes = await tools.get('moneycome_payroll')!.execute({
      action: 'draft',
      periodKey: '2026-11',
      revision: 0,
      rows: [{
        employeeId: 'e1', name: '合成员工甲', gross: '6500', personalSocial: '500',
        personalHousing: '0', individualTax: '30', otherDeduction: '0', net: '5970',
      }],
    }, exec) as { accepted: boolean }
    expect(payrollRes.accepted).toBe(true)
    expect(approvalRequest).toHaveBeenCalledTimes(1)

    const benefitRes = await tools.get('moneycome_benefits')!.execute({
      action: 'contribution',
      benefit: 'insurance',
      periodKey: '2026-11',
      revision: 0,
      rows: [{ employeeId: 'e1', name: '合成员工甲', companyAmount: '1500', personalAmount: '500' }],
    }, { ...exec, callId: 'call-e1-2' }) as { accepted: boolean }
    expect(benefitRes.accepted).toBe(true)
    expect(approvalRequest).toHaveBeenCalledTimes(2)
  })
})
