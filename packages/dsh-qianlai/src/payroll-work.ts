import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { formatCents, parseAmountToCents } from '@moneycome/fintax-core'

import { onboardingBookStatus } from './company-onboarding.js'
import { isCalendarDate, monthRange, PERIOD_KEY, refuse, todayInChina } from './period.js'
import type { BookStore, WorkEvent } from './store.js'

const SCHEDULE = 'local-work:payroll-schedule'
const DRAFT = 'local-work:payroll-draft'
const PAYMENT = 'local-work:payroll-payment'
const PAYMENT_BATCH = 'local-work:payroll-payment-batch'
const PAYMENT_STATUS = 'local-work:payroll-payment-status'

const amounts = ['gross', 'personalSocial', 'personalHousing', 'individualTax', 'otherDeduction', 'net'] as const
type AmountKey = typeof amounts[number]
const contributionFields = { insurance: 'personalSocial', housing: 'personalHousing' } as const
const deductionLabels = { personalSocial: '个人社保扣款', personalHousing: '个人公积金扣款' } as const
type DeductionField = keyof typeof deductionLabels
type PayrollRow = Readonly<Record<AmountKey, string>> & {
  employeeId: string; name: string; deductionOverrides?: Partial<Record<DeductionField, string>>
}
interface Draft { materialId?: number; rows: PayrollRow[] }
interface Schedule { mode: 'recurring' | 'once' | 'paused'; payday?: number }
interface Payment { employeeId: string; paidOn: string; amount: string; statementLineId?: number; materialId?: number; reference?: string }
interface PaymentBatch { statementLineId: number; paidOn: string; totalAmount: string; payments: Payment[] }
interface PaymentStatus { employeeId: string; status: 'unpaid' | 'unknown' }

export interface PayrollStatementMatch {
  readonly kind: 'batch-all' | 'single-employee'
  readonly statementLineId: number
  readonly accountRef: string
  readonly paidOn: string
  readonly amount: string
  readonly availableAmount: string
  readonly counterparty: string
  readonly description: string
  readonly allocations: readonly { readonly employeeId: string; readonly name: string; readonly amount: string }[]
}

export type PayrollProposal =
  | { operation: typeof SCHEDULE; periodKey: string; revision: number; value: Schedule; summary: string[] }
  | { operation: typeof DRAFT; periodKey: string; revision: number; value: Draft; summary: string[] }
  | { operation: typeof PAYMENT; periodKey: string; revision: number; value: Payment; summary: string[] }
  | { operation: typeof PAYMENT_BATCH; periodKey: string; revision: number; value: PaymentBatch; summary: string[] }
  | { operation: typeof PAYMENT_STATUS; periodKey: string; revision: number; value: PaymentStatus; summary: string[] }

const clean = (value: unknown, limit: number): string => typeof value === 'string' && !/[\p{C}]/u.test(value)
  ? value.trim().normalize('NFC').slice(0, limit + 1) : ''
const keyText = (value: unknown, limit: number): string => {
  const result = clean(value, limit)
  return result.length <= limit ? result : ''
}
const positiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const money = (value: unknown): bigint | undefined => {
  if (typeof value !== 'string' || !/^\d{1,12}(\.\d{1,2})?$/.test(value.trim())) return undefined
  return parseAmountToCents(value)
}

const events = (store: BookStore, operation: string, periodKey?: string) =>
  store.workEventsByOperation(operation).filter(item => periodKey === undefined || item.request.periodKey === periodKey)
const eventValue = <T>(event: WorkEvent): T => event.result as unknown as T

function scheduleAt(store: BookStore, periodKey: string) {
  const current = events(store, SCHEDULE)
    .filter(e => e.request.periodKey === periodKey || (String(e.request.periodKey) < periodKey && e.result.mode !== 'once'))
    .sort((left, right) => String(right.request.periodKey).localeCompare(String(left.request.periodKey)))[0]
  const onboarding = current ? undefined : onboardingBookStatus(store)
  const saved = onboarding && 'payroll' in onboarding ? onboarding.payroll : undefined
  const schedule: Schedule | undefined = current ? eventValue<Schedule>(current) : saved?.payroll === 'scheduled' && saved.payday !== undefined
    ? { mode: 'recurring', payday: saved.payday } : saved?.payroll === 'none' ? { mode: 'paused' } : undefined
  if (!schedule) return null
  const effectiveMonth = String(current?.request.periodKey ?? store.company()!.accountingStartMonth)
  const day = schedule.payday
  const lastDay = Number(monthRange(periodKey).to.slice(-2))
  return {
    ...schedule, effectiveMonth, revision: current?.id ?? 0,
    plannedDate: day === undefined ? undefined : periodKey + '-' + String(Math.min(day, lastDay)).padStart(2, '0'),
  }
}

function nextMonth(periodKey: string): string {
  const [y, m] = periodKey.split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

function suggestPayrollStatements(
  store: BookStore,
  periodKey: string,
  rows: readonly (PayrollRow & { remaining: string })[],
): PayrollStatementMatch[] {
  const unpaid = rows
    .map(row => ({ employeeId: row.employeeId, name: row.name, remaining: row.remaining, cents: parseAmountToCents(row.remaining) ?? 0n }))
    .filter(row => row.cents > 0n)
  if (!unpaid.length) return []
  const remainingTotal = unpaid.reduce((sum, row) => sum + row.cents, 0n)
  const allPayments = events(store, PAYMENT)
  const usedInOtherPeriod = new Set<number>()
  const usedInThisPeriod = new Map<number, bigint>()
  for (const event of allPayments) {
    const lineId = event.result.statementLineId
    if (!positiveId(lineId)) continue
    if (event.request.periodKey !== periodKey) {
      usedInOtherPeriod.add(lineId)
    } else {
      const amt = parseAmountToCents(String(event.result.amount ?? '')) ?? 0n
      usedInThisPeriod.set(lineId, (usedInThisPeriod.get(lineId) ?? 0n) + amt)
    }
  }
  const from = monthRange(periodKey).from
  const to = monthRange(nextMonth(periodKey)).to
  const candidates: (PayrollStatementMatch & { score: number })[] = []
  for (const line of store.statementLines({ from, to })) {
    if (line.signedCents >= 0n || usedInOtherPeriod.has(line.id)) continue
    const outflow = -line.signedCents
    const available = outflow - (usedInThisPeriod.get(line.id) ?? 0n)
    if (available <= 0n) continue
    const keywordBonus = /工资|代发|薪/.test((line.description ?? '') + ' ' + (line.counterparty ?? '')) ? 10 : 0
    if (unpaid.length > 1 && available === remainingTotal) {
      candidates.push({
        score: 100 + keywordBonus,
        kind: 'batch-all',
        statementLineId: line.id,
        accountRef: line.accountRef,
        paidOn: line.occurredOn,
        amount: formatCents(outflow),
        availableAmount: formatCents(available),
        counterparty: line.counterparty ?? '',
        description: line.description ?? '',
        allocations: unpaid.map(row => ({ employeeId: row.employeeId, name: row.name, amount: row.remaining })),
      })
      continue
    }
    const single = unpaid.filter(row => row.cents === available)
    if (single.length === 1) {
      const target = single[0]!
      candidates.push({
        score: 50 + keywordBonus,
        kind: 'single-employee',
        statementLineId: line.id,
        accountRef: line.accountRef,
        paidOn: line.occurredOn,
        amount: formatCents(outflow),
        availableAmount: formatCents(available),
        counterparty: line.counterparty ?? '',
        description: line.description ?? '',
        allocations: [{ employeeId: target.employeeId, name: target.name, amount: target.remaining }],
      })
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.paidOn.localeCompare(b.paidOn) || a.statementLineId - b.statementLineId)
  return candidates.map(({ score: _score, ...rest }) => rest)
}

function readPayroll(store: BookStore, periodKey: string, now: Date) {
  const draft = events(store, DRAFT, periodKey)[0]
  const payments = events(store, PAYMENT, periodKey)
  const knownStates = events(store, PAYMENT_STATUS, periodKey).map(eventValue<PaymentStatus>)
  const rows = (draft ? eventValue<Draft>(draft).rows : []).map(row => {
    const receiptRows = payments.map(e => ({ id: e.id, ...eventValue<Payment>(e) })).filter(e => e.employeeId === row.employeeId)
    const paid = receiptRows.reduce((sum, receipt) => sum + parseAmountToCents(receipt.amount)!, 0n)
    const remainder = parseAmountToCents(row.net)! - paid
    const stated = knownStates.find(o => o.employeeId === row.employeeId || o.employeeId === '')
    const paymentStatus = remainder === 0n ? paid > 0n ? 'complete' : 'not-due'
      : paid > 0n ? 'partial' : stated?.status === 'unpaid' ? 'unpaid' : 'unconfirmed'
    return { ...row, paid: formatCents(paid), remaining: formatCents(remainder), receipts: receiptRows, paymentStatus }
  })
  const schedule = scheduleAt(store, periodKey)
  const suggestedStatementMatches = draft ? suggestPayrollStatements(store, periodKey, rows) : []
  const nextAction = !draft ? {
    kind: schedule?.mode === 'paused' ? 'paused' : 'collect-sheet',
    message: schedule?.mode === 'paused' ? '这个月已暂停发薪安排。' : '请发这个月的工资表，我先按员工核对应发、实发和扣款。',
  } : periodKey > todayInChina(now).slice(0, 7) ? {
    kind: 'future', message: '工资准备稿已保存。实际发放后再核对付款凭据。',
  } : rows.every(row => row.paymentStatus === 'unpaid' || row.paymentStatus === 'not-due') ? {
    kind: 'unpaid', message: '付款仍未开始。先保留工资准备稿，实际支付后再核对。',
  } : rows.some(row => row.paymentStatus === 'partial' || row.paymentStatus === 'unconfirmed' || row.paymentStatus === 'unpaid') ? {
    kind: 'collect-payment-proof',
    message: suggestedStatementMatches.length
      ? '已从已导入银行流水中命中可能的工资发放记录，请确认按员工核对。'
      : '请发已支付部分的银行回单。我会按员工逐笔核对并保留待确认的金额。',
  } : {
    kind: 'complete', message: '本期实发金额已逐笔核对。凭证和个税状态仍以相关账本和申报记录为准。',
  }
  return {
    accepted: true as const,
    periodKey,
    schedule,
    revision: draft?.id ?? 0,
    ...(draft?.result.materialId !== undefined ? { sourceMaterialId: draft.result.materialId } : {}),
    rows,
    suggestedStatementMatches,
    nextAction,
  }
}

function readRow(input: unknown): PayrollRow | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined
  const data = input as Record<string, unknown>
  const employeeId = keyText(data.employeeId, 64)
  const name = keyText(data.name, 80)
  if (!employeeId || !name) return undefined
  const cents = Object.fromEntries(amounts.map(key => [key, money(data[key])])) as Record<AmountKey, bigint | undefined>
  const { gross, personalSocial, personalHousing, individualTax, otherDeduction, net } = cents
  if (gross === undefined || personalSocial === undefined || personalHousing === undefined ||
    individualTax === undefined || otherDeduction === undefined || net === undefined ||
    gross !== net + personalSocial + personalHousing + individualTax + otherDeduction) return undefined
  return { employeeId, name, gross: formatCents(gross), personalSocial: formatCents(personalSocial),
    personalHousing: formatCents(personalHousing), individualTax: formatCents(individualTax),
    otherDeduction: formatCents(otherDeduction), net: formatCents(net),
    ...(data.deductionOverrides ? { deductionOverrides: data.deductionOverrides as PayrollRow['deductionOverrides'] & object } : {}),
  }
}

function verifiedDeductions(store: BookStore, periodKey: string) {
  const seen = new Set<number>()
  const results = new Map<string, Partial<Record<DeductionField, bigint>>>()
  for (const event of events(store, 'local-work:benefit-contribution')) {
    const origin = positiveId(event.result.originId) ? event.result.originId : event.id
    if (seen.has(origin)) continue
    seen.add(origin)
    const benefit = event.request.benefit
    if ((benefit !== 'insurance' && benefit !== 'housing') || event.request.periodKey !== periodKey
      || !event.result.paid || !Array.isArray(event.result.rows)) continue
    const source = contributionFields[benefit]
    for (const row of event.result.rows as Record<string, unknown>[]) {
      const id = keyText(row.employeeId, 64)
      const personal = money(row.personalAmount)
      if (!id || personal === undefined) continue
      results.set(id, { ...results.get(id), [source]: personal })
    }
  }
  return results
}

function reviewDeductions(input: unknown, deductions: ReturnType<typeof verifiedDeductions>) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { normalized: input }
  const data = input as Record<string, unknown>
  const normalized = { ...data }
  delete normalized.deductionOverrides
  const employeeId = keyText(data.employeeId, 64)
  const known = deductions.get(employeeId)
  if (!known) return { normalized }
  const overrides: Partial<Record<DeductionField, string>> = {}
  for (const field of ['personalSocial', 'personalHousing'] as const) {
    const expected = known[field]
    if (expected === undefined) continue
    const actual = data[field]
    if (actual === undefined || typeof actual === 'string' && !actual.trim()) {
      normalized[field] = formatCents(expected)
      continue
    }
    const offered = money(actual)
    if (offered === undefined || offered === expected) continue
    const override = keyText(data[field + 'OverrideReason'], 180)
    if (!override) return { conflict: refuse('PAYROLL_DEDUCTION_CONFLICT',
      deductionLabels[field] + '与同一员工、同月的已核对缴费资料不同。请只核对这一项的扣款来源。', {
        employeeId, field, label: deductionLabels[field], payrollAmount: formatCents(offered), contributionAmount: formatCents(expected),
      }) }
    overrides[field] = override
  }
  if (Object.keys(overrides).length) normalized.deductionOverrides = overrides
  return { normalized }
}

function proposeSchedule(store: BookStore, periodKey: string, input: Record<string, unknown>) {
  const mode = input.mode
  if (mode !== 'recurring' && mode !== 'once' && mode !== 'paused')
    return refuse('PAYROLL_MODE_INVALID', '请选择长期发薪、仅本月发薪或从本月起暂停。')
  const payday = input.payday
  if (mode !== 'paused' && (!positiveId(payday) || payday > 31))
    return refuse('PAYROLL_PAYDAY_INVALID', '请选择 1–31 日作为发薪日。遇到没有该日期的月份，使用月末最后一天。')
  const value: Schedule = mode === 'paused' ? { mode } : { mode, payday: payday as number }
  const revision = events(store, SCHEDULE)[0]?.id ?? 0
  return { operation: SCHEDULE, periodKey, revision, value, summary: [
    '生效月份 ' + periodKey,
    mode === 'paused' ? '从这个月起暂停发薪安排。' :
      (mode === 'once' ? '只安排这个月' : '以后每个月安排') + '在 ' + value.payday + ' 日发薪。短月取月末。',
    '已经保存的工资和付款记录会保留。',
  ] } satisfies PayrollProposal
}

function diagnoseRowFailure(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { recovery: '每名员工须传对象，包含 employeeId、name 及各项金额（元）。' }
  }
  const data = input as Record<string, unknown>
  const missingFields: string[] = []
  const invalidAmounts: string[] = []
  if (!keyText(data.employeeId, 64)) missingFields.push('employeeId')
  if (!keyText(data.name, 80)) missingFields.push('name')
  const parsed: Partial<Record<AmountKey, bigint>> = {}
  for (const key of amounts) {
    const raw = data[key]
    if (raw === undefined || (typeof raw === 'string' && !raw.trim())) {
      missingFields.push(key)
      continue
    }
    const val = money(raw)
    if (val === undefined) invalidAmounts.push(key)
    else parsed[key] = val
  }
  const details: Record<string, unknown> = {}
  if (missingFields.length) details.missingFields = missingFields
  if (invalidAmounts.length) details.invalidAmounts = invalidAmounts
  if (
    parsed.gross !== undefined && parsed.personalSocial !== undefined && parsed.personalHousing !== undefined &&
    parsed.individualTax !== undefined && parsed.otherDeduction !== undefined && parsed.net !== undefined
  ) {
    const sum = parsed.net + parsed.personalSocial + parsed.personalHousing + parsed.individualTax + parsed.otherDeduction
    if (parsed.gross !== sum) {
      details.arithmetic = { gross: formatCents(parsed.gross), sumOfNetAndDeductions: formatCents(sum) }
    }
  }
  details.recovery = missingFields.length
    ? '缺项字段若已确认无扣款请传 "0.00"（如不交公积金传 personalHousing="0.00"）；若原件留空未核实请先向老板确认，不要猜填零。'
    : '请核对各金额为非负元，且 gross 必须等于 net + personalSocial + personalHousing + individualTax + otherDeduction。'
  return details
}

function proposeDraft(store: BookStore, periodKey: string, input: Record<string, unknown>) {
  const current = events(store, DRAFT, periodKey)[0]
  const revision = current?.id ?? 0
  if (input.revision !== revision) return refuse('PAYROLL_REVISION_CHANGED', '工资草稿已更新，请先打开这个月的最新版本。', {
    currentRevision: revision,
    recovery: '请改用 details.currentRevision 重试，或先调 moneycome_payroll(action="status") 核对最新草稿。',
  })
  if (input.materialId !== undefined && (!positiveId(input.materialId) || store.workMaterial(input.materialId)?.status !== 'read'))
    return refuse('PAYROLL_SOURCE_INVALID', '找不到这份已读取的工资表。请先上传并读取原件，或直接核对表单资料。')
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 100)
    return refuse('PAYROLL_ROWS_INVALID', '请填写 1 至 100 名员工的工资资料。')
  const supplied = new Map<string, PayrollRow>()
  const deductions = verifiedDeductions(store, periodKey)
  for (const [index, item] of input.rows.entries()) {
    const reviewed = reviewDeductions(item, deductions)
    if (reviewed.conflict) return reviewed.conflict
    const row = readRow(reviewed.normalized)
    if (!row) return refuse('PAYROLL_ROW_INVALID', '请核对这一行。应发工资须等于实发与所有已确认扣款之和，空金额不能按零处理。', {
      row: index + 1,
      ...diagnoseRowFailure(reviewed.normalized),
    })
    if (supplied.has(row.employeeId)) return refuse('PAYROLL_EMPLOYEE_DUPLICATE', '同一份工资表中员工编号重复。', { row: index + 1 })
    supplied.set(row.employeeId, row)
  }
  const rows = new Map((current ? eventValue<Draft>(current).rows : []).map(row => [row.employeeId, row]))
  for (const [id, row] of supplied) rows.set(id, row)
  if (rows.size > 100) return refuse('PAYROLL_ROWS_INVALID', '此账期最多保存 100 名员工的工资资料。')
  const receipts = events(store, PAYMENT, periodKey).map(eventValue<Payment>)
  for (const [id, row] of supplied) {
    const total = receipts.filter(payment => payment.employeeId === id).reduce((sum, payment) => sum + parseAmountToCents(payment.amount)!, 0n)
    if (total > parseAmountToCents(row.net)!)
      return refuse('PAYROLL_PAID_EXCEEDS_NET', '本次更正后的实发金额小于已核对付款。先核对付款差额再更正工资。', { employeeId: id, paid: formatCents(total) })
  }
  const sourceId = input.materialId as number | undefined
  const value: Draft = { rows: [...rows.values()], ...(sourceId === undefined ? {} : { materialId: sourceId }) }
  const gross = value.rows.reduce((sum, row) => sum + parseAmountToCents(row.gross)!, 0n)
  const net = value.rows.reduce((sum, row) => sum + parseAmountToCents(row.net)!, 0n)
  return { operation: DRAFT, periodKey, revision, value, summary: [
    '工资所属月 ' + periodKey,
    '本次更新 ' + supplied.size + ' 人，汇总 ' + rows.size + ' 人。',
    '合计应发 ' + formatCents(gross) + ' 元，实发计划 ' + formatCents(net) + ' 元。',
    '保存工资准备稿。已核对的付款保留。',
  ] } satisfies PayrollProposal
}

function proposePayment(store: BookStore, periodKey: string, input: Record<string, unknown>, now: Date) {
  const employeeId = keyText(input.employeeId, 64)
  const paidOn = typeof input.paidOn === 'string' ? input.paidOn : ''
  const amount = money(input.amount)
  const company = store.company()!
  if (!isCalendarDate(paidOn) || paidOn < monthRange(company.accountingStartMonth).from || paidOn > todayInChina(now))
    return refuse('PAYROLL_PAYMENT_DATE_INVALID', '请填写账本期间内已经发生的实际付款日期。')
  if (!employeeId || amount === undefined || amount <= 0n)
    return refuse('PAYROLL_PAYMENT_INVALID', '请选择已核对的员工，并填写这次实际支付的金额。')
  const draft = events(store, DRAFT, periodKey)[0]
  const draftRows = draft ? eventValue<Draft>(draft).rows : []
  const row = draftRows.find(employee => employee.employeeId === employeeId)
  if (!draft || !row) return refuse('PAYROLL_EMPLOYEE_UNKNOWN', '请先核对这个月该员工的工资资料。', {
    knownEmployeeIds: draftRows.map(employee => employee.employeeId),
    recovery: draft ? '请按 details.knownEmployeeIds 中的员工编号关联付款。' : '请先用 moneycome_payroll(action="draft") 保存本月工资草稿。',
  })
  if (input.revision !== draft.id) return refuse('PAYROLL_REVISION_CHANGED', '工资草稿已更新，请先核对最新版本。', {
    currentRevision: draft.id,
    recovery: '请改用 details.currentRevision 重试，或先调 moneycome_payroll(action="status") 核对最新草稿。',
  })
  const receipts = events(store, PAYMENT)
  let value: Payment
  if (positiveId(input.statementLineId) && input.materialId === undefined && input.reference === undefined) {
    const line = store.statementLines({ ids: [input.statementLineId] })[0]
    if (!line || line.occurredOn !== paidOn || line.signedCents >= 0n)
      return refuse('PAYROLL_PAYMENT_SOURCE_INVALID', '流水日期、支出方向或金额与这一笔付款不符。请核对回单。')
    value = { employeeId, paidOn, amount: formatCents(amount), statementLineId: input.statementLineId }
    const sameLine = receipts.filter(e => e.result.statementLineId === input.statementLineId)
    const exactDuplicate = sameLine.find(e => e.request.periodKey === periodKey && JSON.stringify(e.result) === JSON.stringify(value))
    if (exactDuplicate)
      return { accepted: true as const, duplicate: true, paymentId: exactDuplicate.id, message: '这笔付款已经核对。' }
    if (sameLine.some(e => e.request.periodKey !== periodKey || e.result.employeeId === employeeId))
      return refuse('PAYROLL_PAYMENT_ALREADY_USED', '这笔付款凭据已用于工资核对，请先查看原记录。', { paymentId: sameLine[0]!.id })
    const outflow = -line.signedCents
    const allocated = sameLine.reduce((sum, e) => sum + (parseAmountToCents(String(e.result.amount ?? '')) ?? 0n), 0n)
    const draftNetTotal = draftRows.reduce((sum, item) => sum + (parseAmountToCents(item.net) ?? 0n), 0n)
    if (allocated + amount > outflow || (outflow !== amount && outflow > draftNetTotal))
      return refuse('PAYROLL_PAYMENT_SOURCE_INVALID', '流水日期、支出方向或金额与这一笔付款不符。请核对回单。')
  } else if (positiveId(input.materialId) && input.statementLineId === undefined && store.workMaterial(input.materialId)?.status === 'read') {
    const reference = keyText(input.reference, 100)
    if (!reference) return refuse('PAYROLL_RECEIPT_REFERENCE_NEEDED', '请先核对回单的交易号或原件中唯一的付款行号。')
    value = { employeeId, paidOn, amount: formatCents(amount), materialId: input.materialId, reference }
    const duplicate = receipts.find(e => e.result.materialId === value.materialId && e.result.reference === value.reference)
    if (duplicate) {
      if (JSON.stringify(duplicate.result) === JSON.stringify(value) && duplicate.request.periodKey === periodKey)
        return { accepted: true as const, duplicate: true, paymentId: duplicate.id, message: '这笔付款已经核对。' }
      return refuse('PAYROLL_PAYMENT_ALREADY_USED', '这笔付款凭据已用于工资核对，请先查看原记录。', { paymentId: duplicate.id })
    }
  } else {
    return refuse('PAYROLL_PAYMENT_SOURCE_NEEDED', '需要已导入的银行流水，或已读取的付款回单。', {
      recovery: '请二选一：传 statementLineId（不要同时传 materialId 或 reference），或传已读取的 materialId + reference（不要同时传 statementLineId）。',
    })
  }
  const paid = receipts.filter(e => e.request.periodKey === periodKey && e.result.employeeId === employeeId)
    .reduce((sum, receipt) => sum + parseAmountToCents(String(receipt.result.amount))!, 0n)
  if (paid + amount > parseAmountToCents(row.net)!)
    return refuse('PAYROLL_OVERPAYMENT', '这笔付款加上已核对付款，会超过这名员工本月实发金额。请先核对差额。')
  return { operation: PAYMENT, periodKey, revision: receipts[0]?.id ?? 0, value, summary: [
    row.name, '工资所属月 ' + periodKey, '实付日 ' + paidOn, '核对付款 ' + value.amount + ' 元。',
    '本次只保存付款核对结果。',
  ] } satisfies PayrollProposal
}

function proposePaymentBatch(store: BookStore, periodKey: string, input: Record<string, unknown>, now: Date) {
  const paidOn = typeof input.paidOn === 'string' ? input.paidOn : ''
  const company = store.company()!
  if (!isCalendarDate(paidOn) || paidOn < monthRange(company.accountingStartMonth).from || paidOn > todayInChina(now))
    return refuse('PAYROLL_PAYMENT_DATE_INVALID', '请填写账本期间内已经发生的实际付款日期。')
  if (!positiveId(input.statementLineId))
    return refuse('PAYROLL_PAYMENT_SOURCE_NEEDED', '请选择用于批量代发工资的已导入银行支出流水。')
  const draft = events(store, DRAFT, periodKey)[0]
  if (!draft) return refuse('PAYROLL_DRAFT_MISSING', '请先核对并保存这个月的工资准备稿。')
  if (input.revision !== draft.id) return refuse('PAYROLL_REVISION_CHANGED', '工资草稿已更新，请先核对最新版本。', {
    currentRevision: draft.id,
    recovery: '请改用 details.currentRevision 重试，或先调 moneycome_payroll(action="status") 核对最新草稿。',
  })
  const line = store.statementLines({ ids: [input.statementLineId] })[0]
  if (!line || line.occurredOn !== paidOn || line.signedCents >= 0n)
    return refuse('PAYROLL_PAYMENT_SOURCE_INVALID', '流水日期、支出方向或金额与本次批量代发不符。请核对银行对账单。')
  const receipts = events(store, PAYMENT)
  const sameLine = receipts.filter(e => e.result.statementLineId === input.statementLineId)
  if (sameLine.some(e => e.request.periodKey !== periodKey))
    return refuse('PAYROLL_PAYMENT_ALREADY_USED', '这笔银行支出流水已用于其他月份的工资核对。')
  const draftRows = eventValue<Draft>(draft).rows
  const rowById = new Map(draftRows.map(row => [row.employeeId, row]))
  const paidByEmployee = new Map<string, bigint>()
  for (const e of receipts) {
    if (e.request.periodKey !== periodKey) continue
    const id = String(e.result.employeeId ?? '')
    const amt = parseAmountToCents(String(e.result.amount ?? '')) ?? 0n
    paidByEmployee.set(id, (paidByEmployee.get(id) ?? 0n) + amt)
  }
  const outflow = -line.signedCents
  const allocatedOnLine = sameLine.reduce((sum, e) => sum + (parseAmountToCents(String(e.result.amount ?? '')) ?? 0n), 0n)
  const availableOnLine = outflow - allocatedOnLine
  const rawAllocations = input.allocations === undefined
    ? draftRows.flatMap(row => {
      const rem = (parseAmountToCents(row.net) ?? 0n) - (paidByEmployee.get(row.employeeId) ?? 0n)
      return rem > 0n ? [{ employeeId: row.employeeId, amount: formatCents(rem) }] : []
    })
    : input.allocations
  if (!Array.isArray(rawAllocations) || !rawAllocations.length)
    return refuse('PAYROLL_PAYMENT_INVALID', '没有待核对的员工实发金额。')
  const seen = new Set<string>()
  const payments: Payment[] = []
  let batchTotal = 0n
  for (const entry of rawAllocations) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      return refuse('PAYROLL_PAYMENT_INVALID', '请按员工核对每笔分摊金额。')
    const rec = entry as Record<string, unknown>
    const empId = keyText(rec.employeeId, 64)
    const amt = money(rec.amount)
    const row = rowById.get(empId)
    if (!empId || !row || amt === undefined || amt <= 0n || seen.has(empId))
      return refuse('PAYROLL_PAYMENT_INVALID', '请按已核对的员工填写不重复的实发分摊金额。')
    if (sameLine.some(e => e.result.employeeId === empId))
      return refuse('PAYROLL_PAYMENT_ALREADY_USED', `${row.name}已在这笔银行流水中核对过，请勿重复分摊。`)
    seen.add(empId)
    const alreadyPaid = paidByEmployee.get(empId) ?? 0n
    if (alreadyPaid + amt > (parseAmountToCents(row.net) ?? 0n))
      return refuse('PAYROLL_OVERPAYMENT', `${row.name}的分摊金额超出本月剩余实发金额。`)
    batchTotal += amt
    payments.push({ employeeId: empId, paidOn, amount: formatCents(amt), statementLineId: input.statementLineId })
  }
  if (batchTotal !== availableOnLine)
    return refuse('PAYROLL_PAYMENT_SOURCE_INVALID', `员工分摊合计 ${formatCents(batchTotal)} 元，与该笔银行流水可用支出 ${formatCents(availableOnLine)} 元不一致。请核对明细。`)
  const namesSummary = payments.map(p => `${rowById.get(p.employeeId)!.name} ${p.amount} 元`).join('；')
  const value: PaymentBatch = { statementLineId: input.statementLineId, paidOn, totalAmount: formatCents(batchTotal), payments }
  return { operation: PAYMENT_BATCH, periodKey, revision: receipts[0]?.id ?? 0, value, summary: [
    '工资所属月 ' + periodKey,
    `银行批量代发 ${paidOn} 共 ${value.totalAmount} 元（${line.accountRef}）`,
    namesSummary,
    '本次按员工分别保存付款核对结果。',
  ] } satisfies PayrollProposal
}

function proposePaymentStatus(store: BookStore, periodKey: string, input: Record<string, unknown>) {
  const employeeId = input.employeeId === undefined ? '' : keyText(input.employeeId, 64)
  const draft = events(store, DRAFT, periodKey)[0]
  if (!draft || input.revision !== draft.id)
    return refuse('PAYROLL_REVISION_CHANGED', '请先打开该月最新的工资准备稿。', {
      currentRevision: draft?.id ?? 0,
      ...(draft ? {} : { draftMissing: true }),
      recovery: draft ? '请改用 details.currentRevision 重试。' : '请先用 moneycome_payroll(action="draft") 保存本月工资草稿。',
    })
  const row = eventValue<Draft>(draft).rows.find(employee => employee.employeeId === employeeId)
  if (input.employeeId !== undefined && !row) return refuse('PAYROLL_EMPLOYEE_UNKNOWN', '请选择已核对的员工。')
  const status = input.paymentStatus
  if (status !== 'unpaid' && status !== 'unknown')
    return refuse('PAYROLL_STATE_INVALID', '请选择确实未付或暂不确定。已付的金额请核对实际回单。')
  const paid = events(store, PAYMENT, periodKey)
  if (status === 'unpaid' && paid.some(e => !employeeId || e.result.employeeId === employeeId))
    return refuse('PAYROLL_PAYMENT_ALREADY_CONFIRMED', '已有付款已核对，不能整项改成未付。可以逐人补充实际状态。')
  const revision = events(store, PAYMENT_STATUS, periodKey)[0]?.id ?? 0
  return { operation: PAYMENT_STATUS, periodKey, revision, value: { employeeId, status }, summary: [
    '工资所属月 ' + periodKey,
    row?.name ?? '本期全部员工',
    status === 'unpaid' ? '已核对为未发放。' : '暂不确定发放情况，保留为待核对。',
  ] } satisfies PayrollProposal
}

export function reviewPayroll(store: BookStore, input: Record<string, unknown>, now: Date, exportRoot: string) {
  const company = store.company()
  if (!company || company.isSample) return refuse('PAYROLL_BOOK_NEEDED', '请先为公司建档，再核对工资。')
  const selected = todayInChina(now).slice(0, 7)
  const periodKey = typeof input.periodKey === 'string' ? input.periodKey : selected
  if (!PERIOD_KEY.test(periodKey) || periodKey < company.accountingStartMonth)
    return refuse('PAYROLL_PERIOD_INVALID', '请选择本账本的工资所属月。')
  if (input.action === 'schedule-form') {
    const schedule = scheduleAt(store, periodKey)
    const mode = input.mode === 'recurring' || input.mode === 'once' || input.mode === 'paused' ? input.mode : schedule?.mode
    const payday = positiveId(input.payday) && input.payday <= 31 ? input.payday : schedule?.payday
    return { accepted: true as const, payrollForm: {
      kind: 'schedule', earliestMonth: company.accountingStartMonth, currentMonth: selected,
      periodKey: input.periodKey === undefined ? '' : periodKey, mode, payday,
    } }
  }
  if (input.action === 'status') return readPayroll(store, periodKey, now)
  if (input.action === 'revisions') return { accepted: true as const, periodKey, revisions: events(store, DRAFT, periodKey).slice(0, 20)
    .map(e => ({ revision: e.id, time: e.createdAt, ...eventValue<Draft>(e) })) }
  if (input.action === 'download') return downloadPayroll(store, periodKey, now, exportRoot)
  if (input.periodKey === undefined) return refuse('PAYROLL_PERIOD_INVALID', '请先确定要办理的工资所属月。')
  if (input.action === 'schedule') return proposeSchedule(store, periodKey, input)
  if (input.action === 'draft') return proposeDraft(store, periodKey, input)
  if (input.action === 'payment') return proposePayment(store, periodKey, input, now)
  if (input.action === 'payment-batch') return proposePaymentBatch(store, periodKey, input, now)
  if (input.action === 'payment-state') return proposePaymentStatus(store, periodKey, input)
  return refuse('PAYROLL_ACTION_INVALID', '请选择当前需要办理的工资事项。')
}

export function savePayroll(store: BookStore, old: PayrollProposal, input: Record<string, unknown>, now: Date) {
  return store.transaction(() => {
    const next = reviewPayroll(store, input, now, '')
    if (!('operation' in next) || JSON.stringify(next) !== JSON.stringify(old))
      return refuse('PAYROLL_CHANGED', '确认期间工资资料有变动，请重新核对。')
    if (old.operation === PAYMENT_BATCH) {
      let lastId = 0
      for (const payment of old.value.payments) {
        lastId = store.recordWork(PAYMENT, { periodKey: old.periodKey }, payment, now)
      }
      const status = readPayroll(store, old.periodKey, now)
      return {
        accepted: true as const,
        periodKey: old.periodKey,
        revision: lastId,
        savedCount: old.value.payments.length,
        message: `已按银行批量代发记录核对 ${old.value.payments.length} 名员工实发付款。`,
        nextAction: status.nextAction,
        suggestedStatementMatches: status.suggestedStatementMatches,
      }
    }
    const current = events(store, old.operation, old.periodKey)[0]
    if (old.operation !== PAYMENT && current && JSON.stringify(current.result) === JSON.stringify(old.value))
      return { accepted: true as const, duplicate: true, periodKey: old.periodKey, revision: current.id }
    const id = store.recordWork(old.operation, { periodKey: old.periodKey }, old.value, now)
    const status = readPayroll(store, old.periodKey, now)
    return { accepted: true as const, periodKey: old.periodKey, revision: id,
      message: '已保存本次工资核对结果。', nextAction: status.nextAction,
      ...(status.suggestedStatementMatches.length ? { suggestedStatementMatches: status.suggestedStatementMatches } : {}) }
  })
}

function csv(value: string) {
  const text = /^[=+\-@\t\r]/.test(value) ? "'" + value : value
  return '"' + text.replaceAll('"', '""') + '"'
}

function downloadPayroll(store: BookStore, periodKey: string, now: Date, exportRoot: string) {
  const result = readPayroll(store, periodKey, now)
  if (!result.revision) return refuse('PAYROLL_DRAFT_MISSING', '请先确认这期的工资准备稿。')
  const columns = ['工资所属月', '员工号', '姓名', '应发', '个人社保', '个人公积金', '个税', '其他扣款', '计划实发', '已核对实发', '未核对实发']
  const records = result.rows.map(row => [periodKey, row.employeeId, row.name, ...amounts.map(key => row[key]), row.paid, row.remaining])
  mkdirSync(exportRoot, { recursive: true })
  const dir = mkdtempSync(join(exportRoot, 'payroll-' + periodKey + '-'))
  const path = join(dir, '工资准备稿.csv')
  try {
    writeFileSync(path, '\uFEFF' + [columns, ...records].map(row => row.map(csv).join(',')).join('\r\n') + '\r\n', { flag: 'wx' })
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
  return { accepted: true as const, periodKey, revision: result.revision, path,
    message: '工资准备稿已导出，可供核对。' }
}
