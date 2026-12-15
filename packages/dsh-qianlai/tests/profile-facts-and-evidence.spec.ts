import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { bookStatus, setCompanyFacts, setOpeningBalances } from '../src/book.js'
import { closingCheck, EVIDENCE_ROLE_NAMES, evidenceRoleName } from '../src/closing.js'
import { CompanyOnboarding, effectiveCompanyFacts } from '../src/company-onboarding.js'
import { dueSoon, upcomingDeadlines } from '../src/deadlines.js'
import { listVouchers, recordEntry } from '../src/entries.js'
import { checkInvoice } from '../src/invoices.js'
import { loadPack } from '../src/pack.js'
import { previewReport } from '../src/report-export.js'
import { exportReviewPack } from '../src/review-pack.js'
import { BookStore } from '../src/store.js'

const pack = loadPack()
const stores: BookStore[] = []
const tempDirs: string[] = []
const NOW = new Date('2026-12-04T02:00:00Z')

afterEach(() => {
  for (const store of stores.splice(0)) store.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const enterprise = {
  companyName: '合成咨询服务有限公司',
  taxId: '91330106MA2K880001',
  establishedOn: '2026-11-01',
  province: '浙江省',
  city: '杭州市',
  taxpayerIdentity: 'small-scale',
  taxStatus: '正常',
  taxAuthority: '国家税务总局杭州市西湖区税务局',
  incomeMethod: '查账征收',
  accountingSystem: '小企业会计准则',
  business: ['none'],
  bankStatus: 'none',
  accounts: [],
}

function onboardedBook(payroll: { payroll: 'scheduled' | 'none'; payday?: number; social: 'all' | 'partial' | 'none' | 'unknown' }) {
  const store = new BookStore(':memory:')
  stores.push(store)
  const wizard = new CompanyOnboarding(store, () => NOW)
  const s1 = wizard.save(1, 0, enterprise)
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, { history: 'new', lastMonth: '', startMonth: '2026-11' })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, payroll)
  if (!s3.accepted) throw Error(s3.message)
  const done = wizard.confirm(s3.revision, false)
  if (!done.accepted) throw Error(done.message)
  setOpeningBalances(store, pack, [], NOW)
  return store
}

describe('C-1 凭据中文映射与建档画像同步企业事实', () => {
  it('会计包全部凭据角色均有中文映射，个人垫付缺报销说明不泄漏 receipt 英文', () => {
    const packRoles = new Set<string>()
    for (const req of pack.payload.evidenceRequirements) {
      for (const role of req.requiredRoles) packRoles.add(role)
    }
    for (const table of pack.payload.decisionTables) {
      for (const rule of table.rules) {
        if ('evidenceRoles' in rule && Array.isArray(rule.evidenceRoles)) {
          for (const role of rule.evidenceRoles) packRoles.add(role)
        }
      }
    }
    for (const role of packRoles) {
      expect(EVIDENCE_ROLE_NAMES[role]).toBeTruthy()
      expect(evidenceRoleName(role)).not.toMatch(/^[a-z_]+$/)
    }

    const store = onboardedBook({ payroll: 'none', social: 'none' })
    const inv = checkInvoice(store, {
      invoiceNumber: '26332000002611990001',
      issueDate: '2026-11-18',
      buyerName: '合成咨询服务有限公司',
      buyerTaxId: '91330106MA2K880001',
      sellerName: '合成办公用品有限公司',
      amountExclTax: '1485.15',
      taxRate: '1%',
      taxAmount: '14.85',
      totalInclTax: '1500.00',
    }, NOW)
    expect(inv).toMatchObject({ accepted: true })

    const posted = recordEntry(store, pack, {
      date: '2026-11-18',
      summary: '老板个人垫付办公采购',
      eventKind: 'office_supply',
      facts: { 'settlement.method': 'personal_card' },
      amounts: { invoice_total: '1500.00' },
      invoiceNumber: '26332000002611990001',
    }, NOW)
    expect(posted).toMatchObject({ accepted: true, missingEvidence: ['receipt'] })

    const closing = closingCheck(store, pack, '2026-11', NOW)
    expect(closing.accepted).toBe(true)
    const closingBlockers = closing.accepted && 'checks' in closing
      ? closing.checks.flatMap(c => c.blockers as Record<string, unknown>[])
      : []
    const missingBlocker = closingBlockers.find(b => b.kind === 'evidence_missing') as { missing?: string[] } | undefined
    expect(missingBlocker?.missing).toEqual(['付款凭证或报销说明'])

    const report = previewReport(store, pack, '2026-11', 'financial', NOW)
    expect(report).toMatchObject({ accepted: false, code: 'REPORT_PREP_REQUIRED' })
    if (!report.accepted) {
      expect(report.message).toContain('付款凭证或报销说明')
      expect(report.message).not.toContain('receipt')
    }

    const dir = mkdtempSync(join(tmpdir(), 'qianlai-c1-pack-'))
    tempDirs.push(dir)
    const exported = exportReviewPack(store, pack, '2026-11', dir, NOW)
    expect(exported.accepted).toBe(true)
    if (exported.accepted) {
      const csv = readFileSync(join(exported.dir, '3-凭证.csv'), 'utf8')
      expect(csv).toContain('付款凭证或报销说明')
      expect(csv).not.toContain('receipt')
    }
  })

  it('无员工无参保企业建档后自动跳过薪社/售货结账追问并隐藏工资个税催报，显式覆盖后恢复', () => {
    const store = onboardedBook({ payroll: 'none', social: 'none' })
    expect(store.companyFacts()).toEqual({})
    expect(effectiveCompanyFacts(store)).toMatchObject({
      'entity.has_payroll': 'no',
      'entity.sells_goods': 'no',
    })
    expect(bookStatus(store, { pack, now: NOW })).toMatchObject({
      companyFacts: { 'entity.has_payroll': 'no', 'entity.sells_goods': 'no' },
    })

    const closing = closingCheck(store, pack, '2026-11', NOW)
    expect(closing.accepted).toBe(true)
    const unknownFacts = closing.accepted && 'checks' in closing
      ? closing.checks.flatMap(c => c.blockers as Record<string, unknown>[])
        .filter(b => b.kind === 'entity_fact_unknown')
        .map(b => b.factKey)
      : []
    expect(unknownFacts).not.toContain('entity.has_payroll')
    expect(unknownFacts).not.toContain('entity.sells_goods')

    const deadlines = upcomingDeadlines(store, pack, new Date('2026-12-13T02:00:00Z'))
    expect(deadlines.accepted).toBe(true)
    if (deadlines.accepted) {
      expect(deadlines.items.some(item => item.deadlineId === 'iit.monthly')).toBe(false)
    }
    expect(dueSoon(store, pack, new Date('2026-12-13T02:00:00Z')).some(item => item.title.includes('个人所得税'))).toBe(false)

    // 显式登记发薪事实后立即恢复工资个税催报
    expect(setCompanyFacts(store, pack, { 'entity.has_payroll': 'yes' })).toMatchObject({ accepted: true })
    expect(effectiveCompanyFacts(store)['entity.has_payroll']).toBe('yes')
    const restored = upcomingDeadlines(store, pack, new Date('2026-12-13T02:00:00Z'))
    expect(restored.accepted && restored.items.some(item => item.deadlineId === 'iit.monthly')).toBe(true)
  })

  it('有发薪安排的小团队建档后推导 entity.has_payroll=yes 并保留工资个税提醒', () => {
    const store = onboardedBook({ payroll: 'scheduled', payday: 10, social: 'all' })
    expect(effectiveCompanyFacts(store)).toMatchObject({
      'entity.has_payroll': 'yes',
      'entity.sells_goods': 'no',
    })
    const deadlines = upcomingDeadlines(store, pack, new Date('2026-12-13T02:00:00Z'))
    expect(deadlines.accepted && deadlines.items.some(item => item.deadlineId === 'iit.monthly')).toBe(true)
  })

  it('对公付款餐饮费已挂正式发票时自动满足 receipt 不再误报缺收据，无票餐费仍提示缺 receipt', () => {
    const store = onboardedBook({ payroll: 'none', social: 'none' })
    const inv = checkInvoice(store, {
      invoiceNumber: '26332000002611990002',
      issueDate: '2026-11-22',
      buyerName: '合成咨询服务有限公司',
      buyerTaxId: '91330106MA2K880001',
      sellerName: '杭州楼外楼餐饮有限公司',
      amountExclTax: '1782.18',
      taxRate: '1%',
      taxAmount: '17.82',
      totalInclTax: '1800.00',
    }, NOW)
    expect(inv).toMatchObject({ accepted: true })

    // 有正规餐饮发票的对公餐费：自动视作已满足 receipt，不报缺件
    const mealWithInvoice = recordEntry(store, pack, {
      date: '2026-11-22',
      summary: '商务客户招待餐费',
      eventKind: 'meal',
      facts: { 'settlement.method': 'bank', 'meal.purpose': 'client_entertainment' },
      amounts: { invoice_total: '1800.00' },
      invoiceNumber: '26332000002611990002',
    }, NOW)
    expect(mealWithInvoice).toMatchObject({ accepted: true, missingEvidence: [] })

    // 既无发票也无收据的对公餐费：仍正常提示缺 receipt
    const mealWithoutProof = recordEntry(store, pack, {
      date: '2026-11-23',
      summary: '临时工作餐费',
      eventKind: 'meal',
      facts: { 'settlement.method': 'bank', 'meal.purpose': 'staff_welfare' },
      amounts: { invoice_total: '200.00' },
    }, NOW)
    expect(mealWithoutProof).toMatchObject({ accepted: true, missingEvidence: ['receipt'] })

    const vouchers = listVouchers(store, '2026-11')
    expect(vouchers.find(v => v.summary === '商务客户招待餐费')?.missingEvidence).toEqual([])
    expect(vouchers.find(v => v.summary === '临时工作餐费')?.missingEvidence).toEqual(['receipt'])

    const closing = closingCheck(store, pack, '2026-11', NOW)
    expect(closing.accepted).toBe(true)
    const missingSummaries = closing.accepted && 'checks' in closing
      ? closing.checks
          .flatMap(c => c.blockers as Record<string, unknown>[])
          .filter(b => b.kind === 'evidence_missing')
          .map(b => b.summary)
      : []
    expect(missingSummaries).not.toContain('商务客户招待餐费')
    expect(missingSummaries).toContain('临时工作餐费')
  })
})
