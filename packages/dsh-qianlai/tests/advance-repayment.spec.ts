import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { bookStatus, openBook, setOpeningBalances } from '../src/book.js'
import { postingGuide, recordEntry, voidVoucher } from '../src/entries.js'
import { loadPack } from '../src/pack.js'
import { readPersonalAdvances } from '../src/personal-advances.js'
import { importStatement } from '../src/statements.js'
import { BookStore } from '../src/store.js'

const pack = loadPack()
const now = new Date('2026-01-20T12:00:00Z')
const repayment = {
  date: '2026-01-15',
  eventKind: 'personal_advance_repayment',
  summary: '偿还个人垫付',
  facts: { 'settlement.method': 'bank' },
  amounts: { settlement: '100.00' },
}
let store: BookStore

beforeEach(() => {
  store = new BookStore(':memory:')
  openBook(store, { companyName: '合成个人垫付测试企业', accountingStartMonth: '2026-01' })
  setOpeningBalances(store, pack, [], now)
})
afterEach(() => store.close())

describe('归还个人垫付逐笔未偿余额台账与核销记账', () => {
  it('向导明示逐笔核销条件；空账、缺事实、手填未读取材料名均严格拒收', () => {
    expect(postingGuide(pack.payload, repayment.eventKind)).toMatchObject({
      accepted: true,
      variants: [
        {
          settlesAdvance: {
            requiredFacts: ['source.event', 'source.creditor', 'source.material'],
            openingSourceEvent: 'opening:224102',
          },
        },
      ],
    })
    // 缺核销三事实：预演与正式均拒绝
    for (const preview of [true, false]) {
      expect(recordEntry(store, pack, { ...repayment, preview }, now)).toMatchObject({
        accepted: false,
        code: 'ADVANCE_FACTS_REQUIRED',
      })
    }
    expect(store.vouchers({ periodKey: '2026-01' })).toEqual([])

    // 登记原垫付费用，但手填不存在的凭据名称仍必须拒收
    const source = recordEntry(store, pack, {
      date: '2026-01-03',
      eventKind: 'office_supply',
      summary: '员工垫付办公用品',
      facts: { 'settlement.method': 'personal_card' },
      amounts: { invoice_total: '500.00' },
      evidenceRoles: ['receipt'],
    }, now)
    expect(source).toMatchObject({ accepted: true, voucherNo: 'PZ-202601-001', missingEvidence: [] })

    const fakeMaterialFacts = {
      ...repayment.facts,
      'source.event': 'PZ-202601-001',
      'source.creditor': '合成员工',
      'source.material': '合成付款凭据',
    }
    for (const settlement of ['100.00', '500.00', '600.00']) {
      expect(recordEntry(store, pack, { ...repayment, facts: fakeMaterialFacts, amounts: { settlement } }, now)).toMatchObject({
        accepted: false,
        code: 'ADVANCE_MATERIAL_UNVERIFIED',
      })
    }
    expect(store.vouchers({ periodKey: '2026-01' }).map(v => v.voucherNo)).toEqual(['PZ-202601-001'])
  })

  it('核验已读取原件后支持分次与全额核销、拒绝超额与重复还款，并联动防作废及余额自动恢复', () => {
    const material = store.saveWorkMaterial('fp-advance-receipt-1', '2026-01_员工垫付办公报销单.pdf', 'read', null)
    const source = recordEntry(store, pack, {
      date: '2026-01-03',
      eventKind: 'office_supply',
      summary: '员工垫付办公用品',
      facts: { 'settlement.method': 'personal_card', 'source.creditor': '合成员工甲' },
      amounts: { invoice_total: '500.00' },
      evidenceRoles: ['receipt'],
    }, now)
    expect(source).toMatchObject({ accepted: true, voucherNo: 'PZ-202601-001' })

    // 垫付人不一致拒收
    expect(recordEntry(store, pack, {
      ...repayment,
      facts: {
        'settlement.method': 'bank',
        'source.event': 'PZ-202601-001',
        'source.creditor': '合成员工乙',
        'source.material': String(material.id),
      },
      amounts: { settlement: '200.00' },
    }, now)).toMatchObject({ accepted: false, code: 'ADVANCE_CREDITOR_MISMATCH' })

    // 早于原垫付日期拒收
    expect(recordEntry(store, pack, {
      ...repayment,
      date: '2026-01-02',
      facts: {
        'settlement.method': 'bank',
        'source.event': 'PZ-202601-001',
        'source.creditor': '合成员工甲',
        'source.material': String(material.id),
      },
      amounts: { settlement: '200.00' },
    }, now)).toMatchObject({ accepted: false, code: 'ADVANCE_REPAYMENT_BEFORE_SOURCE' })

    const validFacts = {
      'settlement.method': 'bank',
      'source.event': 'PZ-202601-001',
      'source.creditor': '合成员工甲',
      'source.material': String(material.id),
    }
    // 第一次部分还款 200.00
    const first = recordEntry(store, pack, { ...repayment, facts: validFacts, amounts: { settlement: '200.00' } }, now)
    expect(first).toMatchObject({
      accepted: true,
      voucherNo: 'PZ-202601-002',
      personalAdvance: { sourceEvent: 'PZ-202601-001', remainingBefore: '500.00', remainingAfter: '300.00' },
      legs: [
        { side: '借', subjectCode: '224102', amount: '200.00' },
        { side: '贷', subjectCode: '1002', amount: '200.00' },
      ],
    })

    // 超出剩余未偿余额 300.00 拒收
    expect(recordEntry(store, pack, { ...repayment, facts: validFacts, amounts: { settlement: '350.00' } }, now)).toMatchObject({
      accepted: false,
      code: 'ADVANCE_REPAYMENT_EXCEEDS_BALANCE',
    })

    // 原垫付尚有有效还款凭证时禁止直接作废原垫付
    expect(voidVoucher(store, [], { voucherNo: 'PZ-202601-001', reason: '尝试直接作废原垫付' }, now)).toMatchObject({
      accepted: false,
      code: 'ADVANCE_HAS_REPAYMENTS',
    })

    // 第二次还清剩余 300.00（支持传材料原文件名）
    const second = recordEntry(store, pack, {
      ...repayment,
      date: '2026-01-18',
      facts: { ...validFacts, 'source.material': material.name },
      amounts: { settlement: '300.00' },
    }, now)
    expect(second).toMatchObject({
      accepted: true,
      voucherNo: 'PZ-202601-003',
      personalAdvance: { remainingBefore: '300.00', remainingAfter: '0.00' },
    })

    // 已全额还清后再次还款拒收
    expect(recordEntry(store, pack, { ...repayment, facts: validFacts, amounts: { settlement: '10.00' } }, now)).toMatchObject({
      accepted: false,
      code: 'ADVANCE_ALREADY_SETTLED',
    })

    // 作废第二次还款后，未偿余额自动恢复为 300.00
    expect(voidVoucher(store, [], { voucherNo: 'PZ-202601-003', reason: '合成撤回第二笔还款' }, now)).toMatchObject({ accepted: true })
    const summary = readPersonalAdvances(store, pack.payload)
    expect(summary.totalRemaining).toBe('300.00')
    expect(summary.items[0]?.repaidAmount).toBe('200.00')
  })

  it('支持核销已确认期初股东/个人垫款（opening:224102）并防期初被篡改低于已还额', () => {
    setOpeningBalances(store, pack, [
      { subjectCode: '1002', side: 'debit', amount: '42000.00' },
      { subjectCode: '224102', side: 'credit', amount: '2000.00' },
      { subjectCode: '4001', side: 'credit', amount: '40000.00' },
    ], now)
    const statusBefore = bookStatus(store, { pack, now })
    expect(statusBefore.accepted && statusBefore.personalAdvances).toMatchObject({
      totalRemaining: '2000.00',
      openingSourceEvent: 'opening:224102',
      unpaid: [{ sourceEvent: 'opening:224102', original: '2000.00', remaining: '2000.00' }],
    })

    const mat = store.saveWorkMaterial('fp-opening-advance-repay', '2026-01_期初股东垫款偿还说明.pdf', 'read', null)
    const imported = importStatement(store, {
      accountRef: '合成银行 尾号 6789',
      periodStart: '2026-01-01',
      periodEnd: '2026-01-20',
      printedOpeningBalance: '42000.00',
      rows: [
        { rowNumber: 1, occurredAt: '2026-01-12', direction: 'out', amount: '2000.00', balanceAfter: '40000.00', counterpartyName: '合成股东', rawDescription: '偿还期初股东垫款' },
      ],
    }, now)
    expect(imported.accepted).toBe(true)
    const lineId = store.statementLines({ from: '2026-01-01', to: '2026-01-31' })[0]!.id

    const paid = recordEntry(store, pack, {
      date: '2026-01-12',
      eventKind: 'personal_advance_repayment',
      summary: '偿还期初股东垫款',
      facts: {
        'settlement.method': 'bank',
        'source.event': 'opening:224102',
        'source.creditor': '合成股东',
        'source.material': String(mat.id),
      },
      amounts: { settlement: '2000.00' },
      statementLineIds: [lineId],
    }, now)
    expect(paid).toMatchObject({
      accepted: true,
      missingEvidence: [],
      personalAdvance: { sourceEvent: 'opening:224102', remainingBefore: '2000.00', remainingAfter: '0.00' },
    })

    const statusAfter = bookStatus(store, { pack, now })
    expect(statusAfter.accepted && statusAfter.personalAdvances).toMatchObject({
      totalRemaining: '0.00',
      unpaid: [],
    })

    // 已经还了 2000 元后，不允许把期初 224102 改小
    expect(setOpeningBalances(store, pack, [
      { subjectCode: '1002', side: 'debit', amount: '40000.00' },
      { subjectCode: '4001', side: 'credit', amount: '40000.00' },
    ], now)).toMatchObject({ accepted: false, code: 'OPENING_ADVANCE_ALREADY_REPAID' })
  })
})
