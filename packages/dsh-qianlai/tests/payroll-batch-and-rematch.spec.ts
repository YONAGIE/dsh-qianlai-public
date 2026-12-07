import { afterEach, describe, expect, it } from 'vitest'

import { reviewBenefit, saveBenefit } from '../src/benefit-work.js'
import { openBook } from '../src/book.js'
import { reviewPayroll, savePayroll } from '../src/payroll-work.js'
import { importStatement } from '../src/statements.js'
import { BookStore } from '../src/store.js'

const NOW = new Date('2026-12-04T02:00:00Z')
const stores: BookStore[] = []
afterEach(() => { for (const store of stores.splice(0)) store.close() })

const empA = {
  employeeId: 'e1', name: '合成员工甲', gross: '6500.00',
  personalSocial: '500.00', personalHousing: '0.00', individualTax: '30.00', otherDeduction: '0.00', net: '5970.00',
}
const empB = {
  employeeId: 'e2', name: '合成员工乙', gross: '5000.00',
  personalSocial: '400.00', personalHousing: '0.00', individualTax: '0.00', otherDeduction: '0.00', net: '4600.00',
}

function setupBookWithStatement() {
  const store = new BookStore(':memory:')
  stores.push(store)
  openBook(store, { companyName: '合成批量代发咨询有限公司', accountingStartMonth: '2026-11' })
  const imported = importStatement(store, {
    accountRef: '合成工行 尾号 6789',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    printedPeriodStart: '2026-11-01',
    printedPeriodEnd: '2026-11-30',
    printedOpeningBalance: '50000.00',
    printedClosingBalance: '35830.00',
    printedRowCount: 2,
    rows: [
      { rowNumber: 1, occurredAt: '2026-11-18', direction: '支出', amount: '3600.00', balanceAfter: '46400.00', counterpartyName: '税务社保扣款', rawDescription: '扣缴2026年11月社会保险费' },
      { rowNumber: 2, occurredAt: '2026-11-28', direction: '支出', amount: '10570.00', balanceAfter: '35830.00', counterpartyName: '批量代发工资', rawDescription: '代发2026年11月员工工资' },
    ],
  }, NOW)
  expect(imported).toMatchObject({ accepted: true })
  const lines = store.statementLines({ from: '2026-11-01', to: '2026-11-30' })
  const socialLine = lines.find(l => l.signedCents === -360000n)!
  const payrollLine = lines.find(l => l.signedCents === -1057000n)!
  return { store, socialLine, payrollLine }
}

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

describe('C-3 银行单笔批量代发工资拆分核对与先导流水自动重匹', () => {
  it('先导银行流水后传工资表，自动命中 10,570.00 批量代发候选并可一键 payment-batch 结清', () => {
    const { store, payrollLine } = setupBookWithStatement()
    const draft = commitPayroll(store, { action: 'draft', periodKey: '2026-11', revision: 0, rows: [empA, empB] })
    expect(draft).toMatchObject({
      accepted: true,
      suggestedStatementMatches: [
        expect.objectContaining({
          kind: 'batch-all',
          statementLineId: payrollLine.id,
          paidOn: '2026-11-28',
          amount: '10570.00',
          allocations: [
            { employeeId: 'e1', name: '合成员工甲', amount: '5970.00' },
            { employeeId: 'e2', name: '合成员工乙', amount: '4600.00' },
          ],
        }),
      ],
    })
    if (!('revision' in draft)) throw Error('missing revision')

    // 一键批量拆分确认
    const batch = commitPayroll(store, {
      action: 'payment-batch',
      periodKey: '2026-11',
      revision: draft.revision,
      statementLineId: payrollLine.id,
      paidOn: '2026-11-28',
    })
    expect(batch).toMatchObject({ accepted: true, savedCount: 2, nextAction: { kind: 'complete' } })

    const status = reviewPayroll(store, { action: 'status', periodKey: '2026-11' }, NOW, '')
    expect(status).toMatchObject({
      accepted: true,
      suggestedStatementMatches: [],
      nextAction: { kind: 'complete' },
      rows: [
        { employeeId: 'e1', paid: '5970.00', remaining: '0.00', paymentStatus: 'complete' },
        { employeeId: 'e2', paid: '4600.00', remaining: '0.00', paymentStatus: 'complete' },
      ],
    })
  })

  it('同一笔批量代发流水支持逐人分摊核对，严控超额、无关大额流水和跨月复用', () => {
    const { store, payrollLine } = setupBookWithStatement()
    // 再导入一笔 50,000 元大额货款支出，验证不能被误用于工资
    importStatement(store, {
      accountRef: '合成招行 尾号 8890',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      printedPeriodStart: '2026-11-01',
      printedPeriodEnd: '2026-11-30',
      printedOpeningBalance: '60000.00',
      printedClosingBalance: '10000.00',
      printedRowCount: 1,
      rows: [{ rowNumber: 1, occurredAt: '2026-11-28', direction: '支出', amount: '50000.00', balanceAfter: '10000.00', counterpartyName: '合成大额供应商', rawDescription: '大额采购款' }],
    }, NOW)
    const bigLine = store.statementLines({ from: '2026-11-01', to: '2026-11-30' }).find(l => l.signedCents === -5000000n)!

    const draft = commitPayroll(store, { action: 'draft', periodKey: '2026-11', revision: 0, rows: [empA, empB] })
    if (!('revision' in draft)) throw Error('missing revision')

    // 拒绝超出工资表总额的无关大额流水
    expect(reviewPayroll(store, {
      action: 'payment', periodKey: '2026-11', revision: draft.revision,
      employeeId: 'e1', paidOn: '2026-11-28', amount: '5970.00', statementLineId: bigLine.id,
    }, NOW, '')).toMatchObject({ accepted: false, code: 'PAYROLL_PAYMENT_SOURCE_INVALID' })

    // 逐人分摊同一笔 10,570 批量代发流水
    const payA = commitPayroll(store, {
      action: 'payment', periodKey: '2026-11', revision: draft.revision,
      employeeId: 'e1', paidOn: '2026-11-28', amount: '5970.00', statementLineId: payrollLine.id,
    })
    expect(payA).toMatchObject({ accepted: true })
    // 同一员工幂等重交返回 duplicate
    expect(reviewPayroll(store, {
      action: 'payment', periodKey: '2026-11', revision: draft.revision,
      employeeId: 'e1', paidOn: '2026-11-28', amount: '5970.00', statementLineId: payrollLine.id,
    }, NOW, '')).toMatchObject({ accepted: true, duplicate: true })

    // 另一员工超额分摊会被拒绝
    expect(reviewPayroll(store, {
      action: 'payment', periodKey: '2026-11', revision: draft.revision,
      employeeId: 'e2', paidOn: '2026-11-28', amount: '4600.01', statementLineId: payrollLine.id,
    }, NOW, '')).toMatchObject({ accepted: false, code: 'PAYROLL_PAYMENT_SOURCE_INVALID' })

    // 另一员工正常分摊 4,600.00 后全员结清
    expect(commitPayroll(store, {
      action: 'payment', periodKey: '2026-11', revision: draft.revision,
      employeeId: 'e2', paidOn: '2026-11-28', amount: '4600.00', statementLineId: payrollLine.id,
    })).toMatchObject({ accepted: true, nextAction: { kind: 'complete' } })

    // 跨月复用同一笔银行支出流水必须拒绝
    const decDraft = commitPayroll(store, { action: 'draft', periodKey: '2026-12', revision: 0, rows: [empA] })
    if (!('revision' in decDraft)) throw Error('missing revision')
    expect(reviewPayroll(store, {
      action: 'payment', periodKey: '2026-12', revision: decDraft.revision,
      employeeId: 'e1', paidOn: '2026-11-28', amount: '5970.00', statementLineId: payrollLine.id,
    }, NOW, '')).toMatchObject({ accepted: false, code: 'PAYROLL_PAYMENT_ALREADY_USED' })
  })

  it('先导流水后传社保明细，自动命中 3,600.00 社保扣缴流水并支持直接用 statementLineId 核对实缴', () => {
    const { store, socialLine } = setupBookWithStatement()
    const saved = commitBenefit(store, {
      action: 'contribution',
      benefit: 'insurance',
      periodKey: '2026-11',
      revision: 0,
      rows: [
        { employeeId: 'e1', name: '合成员工甲', companyAmount: '1500.00', personalAmount: '500.00' },
        { employeeId: 'e2', name: '合成员工乙', companyAmount: '1200.00', personalAmount: '400.00' },
      ],
    })
    expect(saved).toMatchObject({
      accepted: true,
      suggestedStatementMatches: [
        expect.objectContaining({
          statementLineId: socialLine.id,
          paidOn: '2026-11-18',
          amount: '3600.00',
        }),
      ],
    })
    if (!('revision' in saved)) throw Error('missing revision')

    const paid = commitBenefit(store, {
      action: 'paid',
      benefit: 'insurance',
      periodKey: '2026-11',
      revision: saved.revision,
      paidOn: '2026-11-18',
      paidTotal: '3600.00',
      statementLineId: socialLine.id,
    })
    expect(paid).toMatchObject({ accepted: true, nextAction: { kind: 'complete' } })
  })
})
