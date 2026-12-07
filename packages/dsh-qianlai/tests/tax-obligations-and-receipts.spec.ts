import { afterEach, describe, expect, it } from 'vitest'

import { CompanyOnboarding, recordTaxObligations } from '../src/company-onboarding.js'
import { dueSoon, upcomingDeadlines } from '../src/deadlines.js'
import { extractTaxObligationsFromText } from '../src/onboarding-document.js'
import { loadPack } from '../src/pack.js'
import { BookStore } from '../src/store.js'
import { taxWork } from '../src/tax-work.js'

const pack = loadPack()
const stores: BookStore[] = []
afterEach(() => { for (const store of stores.splice(0)) store.close() })

const enterprise = {
  companyName: '合成税务周期咨询有限公司',
  taxId: '91330106MA2K880002',
  establishedOn: '2025-01-08',
  province: '浙江省',
  city: '杭州市',
  taxpayerIdentity: 'small-scale',
  taxStatus: '正常',
  taxAuthority: '国家税务总局合成区税务局',
  incomeMethod: '查账征收',
  accountingSystem: '小企业会计准则',
  business: ['none'],
  bankStatus: 'none',
  accounts: [],
}

function onboard(now: Date, obligationsText: string) {
  const store = new BookStore(':memory:')
  stores.push(store)
  const wizard = new CompanyOnboarding(store, () => now)
  const obligations = extractTaxObligationsFromText(obligationsText)
  const s1 = wizard.save(1, 0, { ...enterprise, taxObligations: obligations })
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, { history: 'previous', lastMonth: '2026-09', startMonth: '2026-10' })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, { payroll: 'scheduled', payday: 10, social: 'all' })
  if (!s3.accepted) throw Error(s3.message)
  const done = wizard.confirm(s3.revision, false)
  if (!done.accepted) throw Error(done.message)
  return store
}

const QUARTERLY_TAX_TEXT = `
纳税人税务登记及税（费）种认定信息表
适用会计制度 小企业会计准则 增值税申报周期 按季度
征收项目 征收品目 纳税期限 认定有效期起 认定有效期止 征收方式
增值税（10101） 现代服务—咨询服务 按季 2025-01-08 长期有效 查账征收（小规模）
城市维护建设税及附
加 市区/教育费附加 按季 2025-01-08 长期有效 随增值税附征
企业所得税
（10104） 居民企业所得税预缴 按季 2025-01-08 长期有效 查账征收
个人所得税
（10106） 工资、薪金所得 按月 2025-01-08 长期有效 代扣代缴
`

const MONTHLY_TAX_TEXT = QUARTERLY_TAX_TEXT
  .replace('增值税申报周期 按季度', '增值税申报周期 按月')
  .replace('现代服务—咨询服务 按季', '现代服务—咨询服务 按月')
  .replace('市区/教育费附加 按季', '市区/教育费附加 按月')

describe('C-2 手动税务登记周期解析与已报回执消警', () => {
  it('确定性解析按季/按月《税务登记信息表》的税种周期，兼容跨行税种名称', () => {
    const quarterly = extractTaxObligationsFromText(QUARTERLY_TAX_TEXT)
    expect(quarterly).toEqual(expect.arrayContaining([
      expect.objectContaining({ taxItem: '增值税', filingCycle: '按季', effectiveFrom: '2025-01-08' }),
      expect.objectContaining({ taxItem: '企业所得税', filingCycle: '按季', effectiveFrom: '2025-01-08' }),
      expect.objectContaining({ taxItem: '个人所得税', filingCycle: '按月', effectiveFrom: '2025-01-08' }),
    ]))

    const monthly = extractTaxObligationsFromText(MONTHLY_TAX_TEXT)
    expect(monthly).toEqual(expect.arrayContaining([
      expect.objectContaining({ taxItem: '增值税', filingCycle: '按月', effectiveFrom: '2025-01-08' }),
      expect.objectContaining({ taxItem: '企业所得税', filingCycle: '按季', effectiveFrom: '2025-01-08' }),
      expect.objectContaining({ taxItem: '个人所得税', filingCycle: '按月', effectiveFrom: '2025-01-08' }),
    ]))
  })

  it('手动上传按季税务登记表后，taxWork 不再卡申报周期，且归档 2026-Q3 回执后不再重复催报', () => {
    const oct25 = new Date('2026-10-25T02:00:00Z')
    const store = onboard(oct25, QUARTERLY_TAX_TEXT)

    // 按月会因与已登记按季周期冲突而被拦截
    expect(taxWork(store, pack, { action: 'prepare', kind: 'vat', periodKey: '2026-10' }, oct25))
      .toMatchObject({ accepted: false, code: 'TAX_CADENCE_MISMATCH' })

    const q3 = taxWork(store, pack, { action: 'prepare', kind: 'vat', periodKey: '2026-Q3' }, oct25)
    expect(q3.accepted).toBe(true)
    if (q3.accepted) {
      expect(q3.missing).not.toContain('核对税务登记上的申报周期')
    }

    // 归档前 2026-10-25 距离 2026-Q3 截止日（2026-10-26）剩 1 天，处于 dueSoon
    expect(dueSoon(store, pack, oct25).some(d => d.title.includes('增值税') && d.period === '2026-Q3')).toBe(true)

    const material = store.saveWorkMaterial('synthetic-q3', '合成2026Q3季报回执.pdf', 'read', null)
    const attached = taxWork(store, pack, {
      action: 'attach',
      kind: 'vat',
      periodKey: '2026-Q3',
      sourceCompany: enterprise.companyName,
      sourcePeriod: '2026-Q3',
      sourceTaxKind: 'vat',
      materialId: material.id,
      evidenceKind: 'filing-receipt',
      evidenceDate: '2026-10-14',
      evidenceAmount: '0.00',
    }, oct25)
    expect(attached).toMatchObject({
      accepted: true,
      filingStatus: 'verification-required',
      receiptRecorded: true,
      historicalPeriod: true,
    })

    // 归档后不再重复催报，且 upcomingDeadlines 标记 done: true
    const after = upcomingDeadlines(store, pack, oct25)
    expect(after.accepted).toBe(true)
    if (after.accepted) {
      const vatItem = after.items.find(item => item.deadlineId === 'vat.quarterly')
      expect(vatItem).toMatchObject({ period: '2026-Q3', done: true, receiptRecorded: true })
    }
    expect(dueSoon(store, pack, oct25).some(d => d.title.includes('增值税') && d.period === '2026-Q3')).toBe(false)
  })

  it('手动上传按月税务登记表后，办税日历切换为按月增值税，且归档 2026-10 月报回执后消警', () => {
    const nov14 = new Date('2026-11-14T02:00:00Z')
    const store = onboard(nov14, MONTHLY_TAX_TEXT)

    // 按季会被拦截，按月直接通过周期核对
    expect(taxWork(store, pack, { action: 'prepare', kind: 'vat', periodKey: '2026-Q3' }, nov14))
      .toMatchObject({ accepted: false, code: 'TAX_CADENCE_MISMATCH' })
    const oct = taxWork(store, pack, { action: 'prepare', kind: 'vat', periodKey: '2026-10' }, nov14)
    expect(oct.accepted).toBe(true)
    if (oct.accepted) {
      expect(oct.missing).not.toContain('核对税务登记上的申报周期')
    }

    const before = upcomingDeadlines(store, pack, nov14)
    expect(before.accepted).toBe(true)
    if (before.accepted) {
      expect(before.vatCadence).toBe('monthly')
      expect(before.items.find(item => item.deadlineId === 'vat.monthly')).toMatchObject({
        title: '月度报税（增值税及附加）',
        period: '2026-10',
        done: null,
      })
      expect(before.items.some(item => item.deadlineId === 'vat.quarterly')).toBe(false)
    }
    expect(dueSoon(store, pack, nov14).some(d => d.title.includes('月度报税') && d.period === '2026-10')).toBe(true)

    const material = store.saveWorkMaterial('synthetic-m10', '合成202610月报回执.pdf', 'read', null)
    expect(taxWork(store, pack, {
      action: 'attach',
      kind: 'vat',
      periodKey: '2026-10',
      sourceCompany: enterprise.companyName,
      sourcePeriod: '2026-10',
      sourceTaxKind: 'vat',
      materialId: material.id,
      evidenceKind: 'filing-receipt',
      evidenceDate: '2026-11-12',
      evidenceAmount: '273.96',
    }, nov14)).toMatchObject({ accepted: true, receiptRecorded: true })

    expect(dueSoon(store, pack, nov14).some(d => d.title.includes('月度报税') && d.period === '2026-10')).toBe(false)

    // 建档后调用 recordTaxObligations 补更新回按季也即时生效
    expect(recordTaxObligations(store, extractTaxObligationsFromText(QUARTERLY_TAX_TEXT))).toMatchObject({ accepted: true })
    const switched = upcomingDeadlines(store, pack, nov14)
    expect(switched.accepted && switched.vatCadence).toBe('quarterly')
  })
})
