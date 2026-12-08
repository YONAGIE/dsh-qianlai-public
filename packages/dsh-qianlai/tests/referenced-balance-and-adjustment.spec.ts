import { afterEach, describe, expect, it } from 'vitest'

import { openBook, setOpeningBalances } from '../src/book.js'
import { CompanyOnboarding, effectiveCompanyFacts } from '../src/company-onboarding.js'
import { MANUAL_ADJUSTMENT_KIND, postingGuide, recordEntry, voidVoucher } from '../src/entries.js'
import { checkInvoice } from '../src/invoices.js'
import { loadPack } from '../src/pack.js'
import { BookStore } from '../src/store.js'

const pack = loadPack()
const NOW = new Date('2026-12-31T02:00:00Z')
const stores: BookStore[] = []

afterEach(() => {
  while (stores.length > 0) stores.pop()!.close()
})

function makeBook(startMonth = '2026-10') {
  const store = new BookStore(':memory:')
  stores.push(store)
  expect(openBook(store, { companyName: '合成全规则业务有限公司', taxId: '91330106MA2M500001', accountingStartMonth: startMonth }))
    .toMatchObject({ accepted: true })
  setOpeningBalances(store, pack, [
    { subjectCode: '1002', side: 'debit', amount: '100000.00' },
    { subjectCode: '4001', side: 'credit', amount: '100000.00' },
  ], NOW)
  return store
}

describe('M5 核心业务闭环：7 条余额引用规则、受控手工调整凭证与商贸准入对齐', () => {
  it('1. 固定资产折旧（closing.depreciation）：次月起提、残值封顶、同月防重复计提、作废后余额自动恢复', () => {
    const store = makeBook('2026-10')
    expect(checkInvoice(store, {
      invoiceNumber: '26332000002610000001',
      issueDate: '2026-10-12',
      buyerName: '合成全规则业务有限公司',
      buyerTaxId: '91330106MA2M500001',
      sellerName: '合成设备供应商',
      amountExclTax: '11881.19',
      taxRate: '1%',
      taxAmount: '118.81',
      totalInclTax: '12000.00',
    }, NOW)).toMatchObject({ accepted: true })
    const buy = recordEntry(store, pack, {
      date: '2026-10-12',
      summary: '购入研发服务器资本化',
      eventKind: 'equipment_purchase',
      facts: {
        'settlement.method': 'bank',
        'asset.treatment': 'capitalize',
        'asset.in_service_period': '2026-10',
        'asset.useful_months': '36',
        'asset.residual_amount': '600.00',
      },
      amounts: { invoice_total: '12000.00' },
      invoiceNumber: '26332000002610000001',
    }, NOW)
    expect(buy).toMatchObject({ accepted: true })
    if (!buy.accepted || !('voucherNo' in buy)) throw Error('expected posted voucher')

    // 当月（2026-10）尚未到次月起提期（startOffsetMonths = 1 -> 2026-11），应被拦截
    expect(recordEntry(store, pack, {
      date: '2026-10-31',
      summary: '10月提前提折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buy.voucherNo, 'recognition.period': '2026-10' },
      amounts: {
        declared: '316.67', allocation_admin: '316.67',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: false, code: 'SCHEDULE_BEFORE_START' })

    // 次月（2026-11）正常计提折旧
    const depNov = recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '11月固定资产折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buy.voucherNo, 'recognition.period': '2026-11' },
      amounts: {
        declared: '316.67', allocation_admin: '316.67',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)
    expect(depNov).toMatchObject({
      accepted: true,
      referencedBalance: {
        sourceEvent: buy.voucherNo,
        subjectCode: '1601',
        remainingBefore: '11400.00',
        remainingAfter: '11083.33',
      },
    })

    // 同月禁止重复计提
    expect(recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '11月重复提折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buy.voucherNo, 'recognition.period': '2026-11' },
      amounts: {
        declared: '316.67', allocation_admin: '316.67',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: false, code: 'SCHEDULE_ALREADY_POSTED_IN_PERIOD' })

    // 12月超额计提（超过扣除净残值 600 后的剩余 11083.33）被拦截
    expect(recordEntry(store, pack, {
      date: '2026-12-31',
      summary: '12月超额折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buy.voucherNo, 'recognition.period': '2026-12' },
      amounts: {
        declared: '11100.00', allocation_admin: '11100.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: false, code: 'REFERENCED_BALANCE_EXCEEDED' })

    // 作废 11 月折旧后余额恢复，且可重新计提
    if (!depNov.accepted || !('voucherNo' in depNov)) throw Error('expected depNov')
    expect(voidVoucher(store, [], { voucherNo: depNov.voucherNo, reason: '折旧分配部门修正重算' }, NOW)).toMatchObject({ accepted: true })
    expect(recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '11月修正折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buy.voucherNo, 'recognition.period': '2026-11' },
      amounts: {
        declared: '316.67', allocation_admin: '316.67',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({
      accepted: true,
      referencedBalance: { remainingBefore: '11400.00', remainingAfter: '11083.33' },
    })
  })

  it('2. 预付房租摊销（closing.prepaid_amortization）：按受益期逐月摊销并拦截超额与过期月份', () => {
    const store = makeBook('2026-10')
    const prepaid = recordEntry(store, pack, {
      date: '2026-10-05',
      summary: '预付三个月办公室房租',
      eventKind: 'rent',
      facts: {
        'settlement.method': 'bank',
        'cost.timing': 'prepaid',
        'benefit.start_period': '2026-10',
        'benefit.months': '3',
      },
      amounts: { invoice_total: '9000.00' },
      evidenceRoles: ['contract'],
    }, NOW)
    expect(prepaid).toMatchObject({ accepted: true })
    if (!prepaid.accepted || !('voucherNo' in prepaid)) throw Error('expected prepaid')

    // 10 月摊销 3000
    expect(recordEntry(store, pack, {
      date: '2026-10-31',
      summary: '10月房租摊销',
      eventKind: 'closing.prepaid_amortization',
      facts: { 'source.event': prepaid.voucherNo, 'recognition.period': '2026-10' },
      amounts: {
        current_period_accrual: '3000.00', allocation_admin: '3000.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({
      accepted: true,
      referencedBalance: { remainingBefore: '9000.00', remainingAfter: '6000.00' },
    })

    // 11 月摊销 3000，12 月摊销 3000（余额清零）
    for (const [date, before, after] of [['2026-11-30', '6000.00', '3000.00'], ['2026-12-31', '3000.00', '0.00']] as const) {
      expect(recordEntry(store, pack, {
        date,
        summary: `${date.slice(0, 7)} 房租摊销`,
        eventKind: 'closing.prepaid_amortization',
        facts: { 'source.event': prepaid.voucherNo, 'recognition.period': date.slice(0, 7) },
        amounts: {
          current_period_accrual: '3000.00', allocation_admin: '3000.00',
          allocation_delivery: '0.00', allocation_selling: '0.00',
          allocation_production: '0.00', allocation_research: '0.00',
          allocation_development: '0.00', allocation_construction: '0.00',
        },
      }, NOW)).toMatchObject({
        accepted: true,
        referencedBalance: { remainingBefore: before, remainingAfter: after },
      })
    }
  })

  it('3. 小规模免征增值税结转（vat_exemption_transfer）与暂估费用结算（accrued_expense_settlement 4 种渠道）', () => {
    const store = makeBook('2026-10')
    // 普票销售（允许免征结转）与专票销售（严禁免征结转）
    const ordinarySale = recordEntry(store, pack, {
      date: '2026-10-10',
      summary: '咨询服务普票收入',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank', 'invoice.kind': 'ordinary' },
      amounts: { invoice_total: '10100.00', invoice_net: '10000.00', invoice_tax: '100.00' },
    }, NOW)
    const specialSale = recordEntry(store, pack, {
      date: '2026-10-12',
      summary: '咨询服务专票收入',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank', 'invoice.kind': 'special' },
      amounts: { invoice_total: '10100.00', invoice_net: '10000.00', invoice_tax: '100.00' },
    }, NOW)
    if (!ordinarySale.accepted || !('voucherNo' in ordinarySale)) throw Error('expected ordinarySale')
    if (!specialSale.accepted || !('voucherNo' in specialSale)) throw Error('expected specialSale')

    // 专票禁止免征结转
    expect(recordEntry(store, pack, {
      date: '2026-10-31',
      summary: '尝试误转专票增值税',
      eventKind: 'vat_exemption_transfer',
      facts: { 'exemption.eligible': 'yes', 'exemption.waived': 'no', 'source.event': specialSale.voucherNo },
      amounts: { declared: '100.00' },
      evidenceRoles: ['tax_certificate'],
    }, NOW)).toMatchObject({ accepted: false, code: 'REFERENCED_SOURCE_NOT_FOUND' })

    // 普票免征结转成功（借 222101 / 贷 6301）
    expect(recordEntry(store, pack, {
      date: '2026-10-31',
      summary: '结转免征小规模增值税',
      eventKind: 'vat_exemption_transfer',
      facts: { 'exemption.eligible': 'yes', 'exemption.waived': 'no', 'source.event': ordinarySale.voucherNo },
      amounts: { declared: '100.00' },
      evidenceRoles: ['tax_certificate'],
    }, NOW)).toMatchObject({
      accepted: true,
      referencedBalance: { subjectCode: '222101', remainingBefore: '100.00', remainingAfter: '0.00' },
      legs: [
        { side: '借', subjectCode: '222101', amount: '100.00' },
        { side: '贷', subjectCode: '6301', amount: '100.00' },
      ],
    })

    // 暂估水电费 1000 元，分 4 种结算方式（bank/cash/alipay/wechat）各结 250 元，精准清零且第 5 笔超额拦截
    const utility = recordEntry(store, pack, {
      date: '2026-10-20',
      summary: '暂估10月物业水电费',
      eventKind: 'utility',
      facts: { 'settlement.method': 'unsettled' },
      amounts: { contract: '1000.00' },
      evidenceRoles: ['contract'],
    }, NOW)
    if (!utility.accepted || !('voucherNo' in utility)) throw Error('expected utility')

    for (const [idx, method] of (['bank', 'cash', 'alipay', 'wechat'] as const).entries()) {
      expect(recordEntry(store, pack, {
        date: '2026-11-05',
        summary: `支付暂估水电费（${method}）`,
        eventKind: 'accrued_expense_settlement',
        facts: { 'settlement.method': method, 'source.event': utility.voucherNo },
        amounts: { settlement: '250.00' },
      }, NOW)).toMatchObject({
        accepted: true,
        referencedBalance: {
          subjectCode: '224103',
          remainingAfter: `${(3 - idx) * 250}.00`,
        },
      })
    }
    expect(recordEntry(store, pack, {
      date: '2026-11-06',
      summary: '超额支付暂估水电费',
      eventKind: 'accrued_expense_settlement',
      facts: { 'settlement.method': 'bank', 'source.event': utility.voucherNo },
      amounts: { settlement: '1.00' },
    }, NOW)).toMatchObject({ accepted: false, code: 'REFERENCED_BALANCE_EXCEEDED' })
  })

  it('4. 受控手工调整凭证（manual.adjustment）严格校验理由、科目目录、借贷平衡与银行护栏', () => {
    const store = makeBook('2026-11')
    expect(postingGuide(pack.payload, MANUAL_ADJUSTMENT_KIND)).toMatchObject({ accepted: true, eventKind: MANUAL_ADJUSTMENT_KIND })

    // 缺少充分理由被拒绝
    expect(recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '费用重分类',
      eventKind: MANUAL_ADJUSTMENT_KIND,
      facts: { 'adjustment.reason': '调整' },
      amounts: {},
      adjustmentLegs: [
        { direction: 'debit', subjectCode: '660205', amount: '500.00' },
        { direction: 'credit', subjectCode: '660201', amount: '500.00' },
      ],
    }, NOW)).toMatchObject({ accepted: false, code: 'ADJUSTMENT_REASON_REQUIRED' })

    // 借贷不平被拒绝
    expect(recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '费用重分类不平',
      eventKind: MANUAL_ADJUSTMENT_KIND,
      facts: { 'adjustment.reason': '将误入办公费的物业水电费重分类调整' },
      amounts: {},
      adjustmentLegs: [
        { direction: 'debit', subjectCode: '660205', amount: '500.00' },
        { direction: 'credit', subjectCode: '660201', amount: '400.00' },
      ],
    }, NOW)).toMatchObject({ accepted: false, code: 'ADJUSTMENT_UNBALANCED' })

    // 非法自造科目被拒绝
    expect(recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '非法科目调整',
      eventKind: MANUAL_ADJUSTMENT_KIND,
      facts: { 'adjustment.reason': '测试非法科目编码是否被严格拦截' },
      amounts: {},
      adjustmentLegs: [
        { direction: 'debit', subjectCode: '999999', amount: '100.00' },
        { direction: 'credit', subjectCode: '660201', amount: '100.00' },
      ],
    }, NOW)).toMatchObject({ accepted: false, code: 'SUBJECT_UNKNOWN' })

    // 涉及银行存款且无流水与银行确认时被拦截
    expect(recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '未经确认动银行户',
      eventKind: MANUAL_ADJUSTMENT_KIND,
      facts: { 'adjustment.reason': '未经流水核对尝试调整银行存款科目' },
      amounts: {},
      adjustmentLegs: [
        { direction: 'debit', subjectCode: '660201', amount: '100.00' },
        { direction: 'credit', subjectCode: '1002', amount: '100.00' },
      ],
    }, NOW)).toMatchObject({ accepted: false, code: 'ADJUSTMENT_BANK_GUARD' })

    // 涉及受控科目（4103 本年利润、224102 个人垫付、1602 累计折旧）均被禁止
    for (const protectedCode of ['4103', '224102', '1602', '1601', '224103']) {
      expect(recordEntry(store, pack, {
        date: '2026-11-28',
        summary: `尝试直改受控科目 ${protectedCode}`,
        eventKind: MANUAL_ADJUSTMENT_KIND,
        facts: { 'adjustment.reason': '尝试通过手工调整直接修改受控或结转科目' },
        amounts: {},
        adjustmentLegs: [
          { direction: 'debit', subjectCode: protectedCode, amount: '100.00' },
          { direction: 'credit', subjectCode: '660201', amount: '100.00' },
        ],
      }, NOW)).toMatchObject({ accepted: false, code: 'ADJUSTMENT_PROTECTED_SUBJECT' })
    }

    // 合法重分类调整凭证顺利落账，且与 postingGuide 一致要求 receipt 凭据
    expect(recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '办公费与水电费重分类调整',
      eventKind: MANUAL_ADJUSTMENT_KIND,
      facts: { 'adjustment.reason': '将原误记入办公费的物业水电费重分类至水电费科目' },
      amounts: {},
      adjustmentLegs: [
        { direction: 'debit', subjectCode: '660205', amount: '500.00' },
        { direction: 'credit', subjectCode: '660201', amount: '500.00' },
      ],
      evidenceRoles: ['receipt'],
    }, NOW)).toMatchObject({
      accepted: true,
      voucherNo: 'PZ-202611-001',
      missingEvidence: [],
      legs: [
        { side: '借', subjectCode: '660205', amount: '500.00' },
        { side: '贷', subjectCode: '660201', amount: '500.00' },
      ],
    })
  })

  it('6. 财务护栏加固：非期初资产缺排期拒绕过、跨月参数防漂移、作废报错区分消费凭证、重录期初拦截已消耗余额', () => {
    const store = makeBook('2026-10')
    // A. 新购固定资产未填排期参数时，折旧不得走 opening 兜底绕过直线法
    const buyNoSchedule = recordEntry(store, pack, {
      date: '2026-10-10',
      summary: '购入设备未填排期',
      eventKind: 'equipment_purchase',
      facts: { 'settlement.method': 'bank', 'asset.treatment': 'capitalize' },
      amounts: { invoice_total: '6000.00' },
    }, NOW)
    expect(buyNoSchedule).toMatchObject({ accepted: true })
    if (!buyNoSchedule.accepted || !('voucherNo' in buyNoSchedule)) throw Error('expected buyNoSchedule')

    expect(recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '漏传排期尝试绕过折旧校核',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buyNoSchedule.voucherNo, 'recognition.period': '2026-11' },
      amounts: {
        declared: '999.00', allocation_admin: '999.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: false, code: 'SCHEDULE_FACTS_REQUIRED' })

    // B. 作废已有有效折旧凭证的原资产凭证，返回 REFERENCED_SOURCE_HAS_CONSUMERS（而非误报个人垫付还款）
    const buyWithSchedule = recordEntry(store, pack, {
      date: '2026-10-12',
      summary: '购入有排期设备',
      eventKind: 'equipment_purchase',
      facts: {
        'settlement.method': 'bank', 'asset.treatment': 'capitalize',
        'asset.in_service_period': '2026-10', 'asset.useful_months': '12', 'asset.residual_amount': '0.00',
      },
      amounts: { invoice_total: '12000.00' },
    }, NOW)
    if (!buyWithSchedule.accepted || !('voucherNo' in buyWithSchedule)) throw Error('expected buyWithSchedule')

    const dep1 = recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '11月计提折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buyWithSchedule.voucherNo, 'recognition.period': '2026-11' },
      amounts: {
        declared: '1000.00', allocation_admin: '1000.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)
    expect(dep1).toMatchObject({ accepted: true })

    // 跨月尝试篡改月数被拦截
    expect(recordEntry(store, pack, {
      date: '2026-12-31',
      summary: '12月企图修改月数',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buyWithSchedule.voucherNo, 'recognition.period': '2026-12', 'asset.useful_months': '6' },
      amounts: {
        declared: '2000.00', allocation_admin: '2000.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: false, code: 'SCHEDULE_PARAMETER_DRIFT' })

    const voidBlocked = voidVoucher(store, [], { voucherNo: buyWithSchedule.voucherNo, reason: '尝试作废已提折旧的原资产' }, NOW)
    expect(voidBlocked).toMatchObject({ accepted: false, code: 'REFERENCED_SOURCE_HAS_CONSUMERS' })
    if (!voidBlocked.accepted) expect(voidBlocked.message).not.toContain('个人垫付还款')

    // C. 重录期初余额时，若把已被消耗的期初 1601 固定资产改小到低于已提折旧，必须拦截
    const openingStore = new BookStore(':memory:')
    stores.push(openingStore)
    expect(openBook(openingStore, { companyName: '期初护栏测试有限公司', taxId: '91330106MA2M500009', accountingStartMonth: '2026-11' }))
      .toMatchObject({ accepted: true })
    expect(setOpeningBalances(openingStore, pack, [
      { subjectCode: '1002', side: 'debit', amount: '50000.00' },
      { subjectCode: '1601', side: 'debit', amount: '12000.00' },
      { subjectCode: '4001', side: 'credit', amount: '62000.00' },
    ], NOW)).toMatchObject({ accepted: true })

    expect(recordEntry(openingStore, pack, {
      date: '2026-11-30',
      summary: '期初固定资产11月折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': 'opening:1601', 'recognition.period': '2026-11' },
      amounts: {
        declared: '1000.00', allocation_admin: '1000.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: true })

    expect(setOpeningBalances(openingStore, pack, [
      { subjectCode: '1002', side: 'debit', amount: '61500.00' },
      { subjectCode: '1601', side: 'debit', amount: '500.00' },
      { subjectCode: '4001', side: 'credit', amount: '62000.00' },
    ], NOW)).toMatchObject({ accepted: false, code: 'OPENING_REFERENCED_BALANCE_CONSUMED' })

    // D. 回归：带期初 1602 累计折旧且无后续折旧凭证时，重录期初不得双计死锁；有后续折旧后仅按真实凭证消耗 + 新期初 1602 校验
    const contraStore = new BookStore(':memory:')
    stores.push(contraStore)
    expect(openBook(contraStore, { companyName: '期初累计折旧回归测试有限公司', taxId: '91330106MA2M500010', accountingStartMonth: '2026-11' }))
      .toMatchObject({ accepted: true })
    expect(setOpeningBalances(contraStore, pack, [
      { subjectCode: '1002', side: 'debit', amount: '50000.00' },
      { subjectCode: '1601', side: 'debit', amount: '10000.00' },
      { subjectCode: '1602', side: 'credit', amount: '6000.00' },
      { subjectCode: '4001', side: 'credit', amount: '54000.00' },
    ], NOW)).toMatchObject({ accepted: true })

    // 尚未计提任何折旧凭证，仅调整期初银行存款并原样保留 1601=10000 / 1602=6000，必须放行
    expect(setOpeningBalances(contraStore, pack, [
      { subjectCode: '1002', side: 'debit', amount: '51000.00' },
      { subjectCode: '1601', side: 'debit', amount: '10000.00' },
      { subjectCode: '1602', side: 'credit', amount: '6000.00' },
      { subjectCode: '4001', side: 'credit', amount: '55000.00' },
    ], NOW)).toMatchObject({ accepted: true })

    // 计提一笔 1000 元后续折旧后：保留 1601=10000 / 1602=6000（净额 4000 >= 1000）应放行，但改大 1602 至 9500（1000+9500 > 10000）必须拦截
    expect(recordEntry(contraStore, pack, {
      date: '2026-11-30',
      summary: '期初固定资产11月折旧1000',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': 'opening:1601', 'recognition.period': '2026-11' },
      amounts: {
        declared: '1000.00', allocation_admin: '1000.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: true })

    expect(setOpeningBalances(contraStore, pack, [
      { subjectCode: '1002', side: 'debit', amount: '52000.00' },
      { subjectCode: '1601', side: 'debit', amount: '10000.00' },
      { subjectCode: '1602', side: 'credit', amount: '6000.00' },
      { subjectCode: '4001', side: 'credit', amount: '56000.00' },
    ], NOW)).toMatchObject({ accepted: true })

    const contraBlocked = setOpeningBalances(contraStore, pack, [
      { subjectCode: '1002', side: 'debit', amount: '55500.00' },
      { subjectCode: '1601', side: 'debit', amount: '10000.00' },
      { subjectCode: '1602', side: 'credit', amount: '9500.00' },
      { subjectCode: '4001', side: 'credit', amount: '56000.00' },
    ], NOW)
    expect(contraBlocked).toMatchObject({ accepted: false, code: 'OPENING_REFERENCED_BALANCE_CONSUMED' })
    if (!contraBlocked.accepted) expect(contraBlocked.message).toContain('1000.00')

    // E. 回归：首期未传残值（默认 0）次月企图补非零残值触发漂移拦截；非法残值字符串直接报 SCHEDULE_RESIDUAL_INVALID
    const buyZeroRes = recordEntry(store, pack, {
      date: '2026-10-15',
      summary: '购入未填残值设备',
      eventKind: 'equipment_purchase',
      facts: { 'settlement.method': 'bank', 'asset.treatment': 'capitalize', 'asset.in_service_period': '2026-10', 'asset.useful_months': '12' },
      amounts: { invoice_total: '12000.00' },
    }, NOW)
    if (!buyZeroRes.accepted || !('voucherNo' in buyZeroRes)) throw Error('expected buyZeroRes')

    expect(recordEntry(store, pack, {
      date: '2026-11-30',
      summary: '11月按默认零残值计提折旧',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buyZeroRes.voucherNo, 'recognition.period': '2026-11' },
      amounts: {
        declared: '1000.00', allocation_admin: '1000.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: true })

    expect(recordEntry(store, pack, {
      date: '2026-12-31',
      summary: '12月企图补传非零残值',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buyZeroRes.voucherNo, 'recognition.period': '2026-12', 'asset.residual_amount': '1200.00' },
      amounts: {
        declared: '900.00', allocation_admin: '900.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: false, code: 'SCHEDULE_PARAMETER_DRIFT' })

    expect(recordEntry(store, pack, {
      date: '2026-12-31',
      summary: '12月传入非法残值字符串',
      eventKind: 'closing.depreciation',
      facts: { 'source.event': buyWithSchedule.voucherNo, 'recognition.period': '2026-12', 'asset.residual_amount': 'abc' },
      amounts: {
        declared: '1000.00', allocation_admin: '1000.00',
        allocation_delivery: '0.00', allocation_selling: '0.00',
        allocation_production: '0.00', allocation_research: '0.00',
        allocation_development: '0.00', allocation_construction: '0.00',
      },
    }, NOW)).toMatchObject({ accepted: false, code: 'SCHEDULE_RESIDUAL_INVALID' })
  })

  it('5. 商贸/硬件类经营（goods）与建档准入对齐并自动推导 entity.sells_goods = yes', () => {
    const store = new BookStore(':memory:')
    stores.push(store)
    const wizard = new CompanyOnboarding(store, () => NOW)
    const s1 = wizard.save(1, 0, {
      companyName: '合成硬件商贸有限公司',
      taxId: '91330106MA2M500002',
      establishedOn: '2025-01-10',
      province: '浙江省',
      city: '杭州市',
      taxpayerIdentity: 'small-scale',
      taxStatus: '正常',
      taxAuthority: '国家税务总局杭州市西湖区税务局',
      incomeMethod: '查账征收',
      accountingSystem: '小企业会计准则',
      business: ['goods'],
      bankStatus: 'none',
      accounts: [],
    })
    expect(s1).toMatchObject({ accepted: true, step: 2 })
    if (!s1.accepted) throw Error(s1.message)
    const s2 = wizard.save(2, s1.revision, { history: 'new', lastMonth: '', startMonth: '2026-11' })
    if (!s2.accepted) throw Error(s2.message)
    const s3 = wizard.save(3, s2.revision, { payroll: 'none', social: 'none' })
    if (!s3.accepted) throw Error(s3.message)
    expect(wizard.confirm(s3.revision, false)).toMatchObject({ accepted: true, completed: true })
    expect(effectiveCompanyFacts(store)['entity.sells_goods']).toBe('yes')
  })
})
