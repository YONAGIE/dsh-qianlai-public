import { parseAmountToCents, type AccountingPackPayload } from '@moneycome/fintax-core'

import { checkPeriod } from './balances.js'
import { effectiveCompanyFacts, registeredTaxObligations } from './company-onboarding.js'
import {
  quarterFilingPrep,
  recordedFilingReceipts,
  registeredVatCadence,
  type RecordedFilingReceipt,
} from './deadlines.js'
import { readProfitMetricsCents, resolveTaxpayerIdentity } from './finance-metrics.js'
import { formatCnySigned, parseDecimalToCentsSafe } from './format-money.js'
import { parseInvoiceTaxRate } from './invoices.js'
import { payrollAndSocialEventKinds } from './pack-meta.js'
import type { LoadedPack } from './pack.js'
import { reviewPayroll } from './payroll-work.js'
import {
  addMonths,
  daysBetween,
  formatPeriodCn,
  isCalendarDate,
  monthRange,
  PERIOD_KEY,
  previousPeriod,
  quarterOfMonth,
  refuse,
  todayInChina,
  type Refusal,
} from './period.js'
import { balanceTransferItems, readProfit } from './reports.js'
import type { BookStore } from './store.js'
import { taxPortalFor } from './tax-portals.js'

export const TAX_FILING_CHECK_EVENT = 'local-work:tax-filing-check'

export type TaxFilingKind = 'vat' | 'income-prepayment' | 'income-annual' | 'payroll-withholding'
export type TaxFilingUrgency = 'overdue-unconfirmed' | 'due-soon' | 'open'
export type TaxFilingReadiness = 'ready-draft' | 'zero-filing-candidate' | 'missing-books'
export type OfficialFilingStatus = 'filed' | 'unfiled' | 'overdue' | 'unknown'

export interface OfficialFilingCheckItem {
  readonly taxItem: string
  readonly taxKind?: TaxFilingKind
  readonly periodKey?: string
  readonly dueDate?: string
  readonly officialStatus: OfficialFilingStatus
  readonly rawStatus?: string
}

export interface OfficialFilingCheckSnapshot {
  readonly checkedAt: string
  readonly region: string
  readonly sourceUrl?: string
  readonly companyName: string
  readonly taxId?: string
  readonly items: readonly OfficialFilingCheckItem[]
  readonly summary: string
}

export interface TaxFilingDraftFigure {
  readonly label: string
  readonly value: string
  readonly note?: string
}

export interface TaxFilingActionItem {
  readonly taxKind: TaxFilingKind
  readonly title: string
  readonly periodKey: string
  readonly cadence: 'monthly' | 'quarterly' | 'yearly'
  readonly dueDate: string
  readonly daysLeft: number
  readonly urgency: TaxFilingUrgency
  readonly urgencyLabel: string
  readonly filingReadiness: TaxFilingReadiness
  readonly readinessLabel: string
  readonly readinessDetail: string
  readonly portalName: string
  readonly portalHint: string
  readonly linkedSurcharges?: readonly string[]
  readonly draftFigures: readonly TaxFilingDraftFigure[]
  readonly warnings: readonly string[]
  readonly steps: readonly string[]
  readonly officialCheck?: {
    readonly status: OfficialFilingStatus
    readonly checkedAt: string
    readonly label: string
  }
}

export interface TaxFilingExemptItem {
  readonly taxKind: TaxFilingKind
  readonly title: string
  readonly reason: string
  readonly nextPeriodKey?: string
  readonly nextDueDate?: string
  readonly daysUntilNext?: number
  readonly previewSummary?: string
}

export interface TaxFilingFiledItem {
  readonly taxKind: TaxFilingKind
  readonly title: string
  readonly periodKey: string
  readonly receiptName: string
  readonly filedDate?: string
  readonly amount?: string
  readonly note: string
}

export interface OtherRegisteredObligation {
  readonly taxItem: string
  readonly filingCycle?: string
  readonly dueThisMonth: boolean
  readonly note: string
}

export interface TaxFilingSandboxCheckInfo {
  readonly supported: boolean
  readonly province?: string
  readonly city?: string
  readonly regionLabel?: string
  readonly reason: string
  readonly latest?: OfficialFilingCheckSnapshot
}

export interface TaxFilingBrief {
  readonly accepted: true
  readonly asOfDate: string
  readonly filingMonth: string
  readonly filingMonthLabel: string
  readonly company: string
  readonly isSampleBook: boolean
  readonly vatCadence: 'monthly' | 'quarterly' | 'unknown'
  readonly hasPayroll: boolean
  readonly headline: string
  readonly reassurance: string
  readonly actionItems: readonly TaxFilingActionItem[]
  readonly exemptItems: readonly TaxFilingExemptItem[]
  readonly filedItems: readonly TaxFilingFiledItem[]
  readonly otherObligations: readonly OtherRegisteredObligation[]
  readonly sandboxCheck: TaxFilingSandboxCheckInfo
  readonly complianceNotice: string
}

const REVENUE_LINE = 'line.revenue'
const VAT_QUARTER_EXEMPT_THRESHOLD_CENTS = 300_000_00n
const VAT_QUARTER_APPROACH_THRESHOLD_CENTS = 240_000_00n
const VAT_MONTH_EXEMPT_THRESHOLD_CENTS = 100_000_00n
const VAT_MONTH_APPROACH_THRESHOLD_CENTS = 80_000_00n
export const NON_INVOICE_PERSONAL_LIMIT_NOTE =
  '1,000 元以下无需发票仅适用于依法无需办理税务登记的按次纳税个人（单次/日 < ¥1,000），对方为企业时无论金额大小均须取得合规发票。'
const COMPLIANCE_NOTICE =
  '以上数字均据本机账本确定性汇总，仅作报税核对参考底稿；最终应纳税额、免征适用与申报状态以电子税务局 / 自然人电子税务局官方计算为准。钱来张姐绝不静默代报或自动扣款。'

const TAX_KIND_TITLES: Readonly<Record<TaxFilingKind, string>> = {
  vat: '增值税及附加',
  'income-prepayment': '企业所得税季度预缴',
  'income-annual': '企业所得税年度汇算清缴',
  'payroll-withholding': '工资个人所得税',
}

const SURCHARGE_PATTERN = /(?:城市维护建设税|城建税|教育费附加|地方教育附加)/
const CORE_TAX_PATTERN = /(?:增值税|企业所得税|个人所得税)/

const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumSignificantDigits: 15 })

function formatMonthCn(month: string): string {
  return formatPeriodCn(month)
}

function formatYuan(cents: bigint): string {
  return formatCnySigned(cents)
}

function formatYuanString(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '¥0.00'
  return formatCnySigned(parseDecimalToCentsSafe(trimmed))
}

function quarterEndMonth(quarterKey: string): string {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarterKey)
  if (!m) return quarterKey
  return `${m[1]}-${String(Number(m[2]) * 3).padStart(2, '0')}`
}

function lookupDueDate(
  pack: AccountingPackPayload,
  deadlineId: string,
  periodKey: string,
  fallbackDueDate: string,
): string {
  const def = pack.deadlines.find((d) => d.deadlineId === deadlineId)
  const entry = def?.calendar?.find((c) => c.periodKey === periodKey)
  return entry?.dueDate ?? fallbackDueDate
}

function conventionalMonthDueDate(filingMonth: string): string {
  return `${filingMonth}-15`
}

function invoiceFieldText(facts: Readonly<Record<string, unknown>>, key: 'amountExclTax' | 'taxAmount' | 'taxRate'): string | undefined {
  const unreadable = facts.unreadable
  if (Array.isArray(unreadable) && (unreadable.includes(key) || unreadable.includes(`${key}Cents`))) return undefined
  const value = facts[key]
  return typeof value === 'string' ? value : undefined
}

function toCents(value: string | undefined): bigint | null {
  if (value === undefined) return null
  return parseAmountToCents(value.replace(/[¥￥,\s]/g, '')) ?? null
}

function buildMonthlyVatDraft(store: BookStore, pack: LoadedPack, month: string) {
  const company = store.company()!
  const range = monthRange(month)
  const closed = store.lockedPeriods().includes(month)
  const revenueCodes = new Set(pack.payload.reportLines.filter((l) => l.lineId === REVENUE_LINE).flatMap((l) => l.subjectCodes))
  const transfers = balanceTransferItems(pack.payload).map((i) => i.itemId)
  const inBook = checkPeriod(store, month)
  const revenueCents = !('accepted' in inBook)
    ? -store.movements(month, month, transfers).filter((m) => revenueCodes.has(m.subjectCode)).reduce((s, m) => s + m.netDebitCents, 0n)
    : 0n

  const byRate = new Map<string, { count: number; net: bigint | null; tax: bigint | null }>()
  let invoiceCount = 0
  let unrecordedCount = 0
  let incompleteCount = 0
  for (const inv of store.invoices({ from: range.from, to: range.to, direction: 'output' })) {
    invoiceCount += 1
    const net = toCents(invoiceFieldText(inv.facts, 'amountExclTax'))
    const tax = toCents(invoiceFieldText(inv.facts, 'taxAmount'))
    const parsedRate = parseInvoiceTaxRate(invoiceFieldText(inv.facts, 'taxRate') ?? '')
    const rate = parsedRate === undefined ? '未读到税率' : percent.format(parsedRate)
    if (net === null || tax === null || parsedRate === undefined) incompleteCount += 1
    const bucket = byRate.get(rate) ?? { count: 0, net: 0n, tax: 0n }
    bucket.count += 1
    bucket.net = bucket.net === null || net === null ? null : bucket.net + net
    bucket.tax = bucket.tax === null || tax === null ? null : bucket.tax + tax
    byRate.set(rate, bucket)
    if (!inv.voucherNo) unrecordedCount += 1
  }

  let invoicedNetCents: bigint | null = 0n
  let invoicedTaxCents: bigint | null = 0n
  for (const g of byRate.values()) {
    invoicedNetCents = invoicedNetCents === null || g.net === null ? null : invoicedNetCents + g.net
    invoicedTaxCents = invoicedTaxCents === null || g.tax === null ? null : invoicedTaxCents + g.tax
  }

  const figures: TaxFilingDraftFigure[] = [
    { label: '税款所属期', value: month },
    {
      label: '销项开票不含税金额',
      value: invoicedNetCents === null ? '部分发票待补核' : formatYuan(invoicedNetCents),
      note: `共 ${invoiceCount} 张销项发票`,
    },
    {
      label: '销项税额合计',
      value: invoicedTaxCents === null ? '部分发票待补核' : formatYuan(invoicedTaxCents),
    },
    {
      label: '账上营业收入',
      value: formatYuan(revenueCents),
      note: closed ? '当月已结账' : '当月尚未结账',
    },
  ]
  for (const [rate, g] of byRate) {
    figures.push({
      label: `其中 ${rate} 销项（${g.count} 张）`,
      value: g.net === null ? '待补核' : formatYuan(g.net),
      ...(g.tax !== null ? { note: `税额 ${formatYuan(g.tax)}` } : {}),
    })
  }
  const diffCents = invoicedNetCents === null ? null : revenueCents - invoicedNetCents
  if (diffCents !== null && diffCents !== 0n) {
    figures.push({
      label: '账面营收与开票差额',
      value: formatYuan(diffCents),
      note: diffCents > 0n ? '可能含未开票收入' : '可能有已开票未记账',
    })
  }

  const warnings: string[] = []
  if (month < company.accountingStartMonth) warnings.push(`该月早于本机起账月 ${company.accountingStartMonth}，请另核历史原件。`)
  if (!closed) warnings.push(`${month} 尚未月结，补录票据后数字可能变化。`)
  if (incompleteCount > 0) warnings.push(`有 ${incompleteCount} 张销项发票金额或税率待补核。`)
  if (unrecordedCount > 0) warnings.push(`有 ${unrecordedCount} 张销项发票尚未生成凭证。`)
  if (diffCents !== null && diffCents !== 0n) warnings.push('账上收入与销项开票金额存在差额，填表前请核对是否有未开票收入或漏记发票。')
  const taxpayer = resolveTaxpayerIdentity(store)
  const baseForThreshold = invoicedNetCents !== null && invoicedNetCents > revenueCents ? invoicedNetCents : revenueCents
  if (!taxpayer.isGeneral) {
    if (baseForThreshold > 0n && baseForThreshold < VAT_MONTH_EXEMPT_THRESHOLD_CENTS) {
      if (baseForThreshold >= VAT_MONTH_APPROACH_THRESHOLD_CENTS) {
        warnings.push('高风险预警：本机账上月度销售额（含普票、专票及未开票收入口径）已接近 10 万元免征临界线；法定月度 ≤ 10 万元（含本数）普票免征增值税，专票部分不免，请控制后续开票节奏并以电子税务局实际计算为准。')
      } else {
        warnings.push('本机账上月度销售额（含普票、专票及未开票收入口径）在 10 万元以内；法定月度 ≤ 10 万元（含本数）普票免征增值税，专票部分不免，接近或达到 10 万元将触发高风险预警（最终以电子税务局实际计算为准）。')
      }
    } else if (baseForThreshold === VAT_MONTH_EXEMPT_THRESHOLD_CENTS) {
      warnings.push('高风险预警：本机账上月度销售额已正好达到 10 万元临界点；法定 ≤ 10 万元（含本数）普票免征，但只要再增加任何普票、专票或未开票收入即超线全额计税，请务必核对当月全部收入并在电子税务局最终确认。')
    } else if (baseForThreshold > VAT_MONTH_EXEMPT_THRESHOLD_CENTS) {
      warnings.push('本机账上月度销售额（含普票、专票及未开票收入口径）已超过 10 万元免征线，将按规定全额计税，请核对适用征收率及附加税费（最终以电子税务局计算为准）。')
    }
  }

  const hasActivity = invoiceCount > 0 || revenueCents !== 0n
  const readiness: TaxFilingReadiness = hasActivity
    ? 'ready-draft'
    : closed
      ? 'zero-filing-candidate'
      : 'missing-books'
  const readinessLabel = readiness === 'ready-draft'
    ? '底稿已就绪'
    : readiness === 'zero-filing-candidate'
      ? '疑似可零申报 · 请核实'
      : '账务未齐 · 建议先核对'
  const readinessDetail = readiness === 'ready-draft'
    ? `${month} 账上已汇总 ${invoiceCount} 张销项发票、营业收入 ${formatYuan(revenueCents)}，可直接对照底稿填报。`
    : readiness === 'zero-filing-candidate'
      ? `${month} 已结账且账上无开票、无收入；若实际也无未开票收入，可在电子税务局核对零申报。`
      : `${month} 账上暂无销项发票和收入且尚未结账；若当月有开票或收款请先补传材料，确实无业务再零申报。`

  return { figures, warnings, readiness, readinessLabel, readinessDetail }
}

function buildQuarterlyVatDraft(store: BookStore, pack: LoadedPack, quarterKey: string, now: Date) {
  const prep = quarterFilingPrep(store, pack, quarterKey, now)
  if (!prep.accepted) {
    return {
      figures: [{ label: '税款所属期', value: quarterKey }] as TaxFilingDraftFigure[],
      warnings: [prep.message],
      readiness: 'missing-books' as TaxFilingReadiness,
      readinessLabel: '需核对历史原件',
      readinessDetail: prep.message,
    }
  }
  const figures: TaxFilingDraftFigure[] = [
    { label: '税款所属期', value: quarterKey },
    {
      label: '季度销项开票不含税金额',
      value: prep.invoicedAmountExclTax === null ? '部分发票待补核' : formatYuanString(prep.invoicedAmountExclTax),
    },
    {
      label: '季度账上营业收入',
      value: formatYuanString(prep.revenueOnBooks),
      note: prep.months.map((m) => `${m.month.slice(-2)}月${m.closed ? '已结' : '未结'}`).join(' · '),
    },
  ]
  for (const group of prep.outputInvoices) {
    figures.push({
      label: `其中 ${group.taxRate} 销项（${group.count} 张）`,
      value: group.amountExclTax === null ? '待补核' : formatYuanString(group.amountExclTax),
      ...(group.tax !== null ? { note: `税额 ${formatYuanString(group.tax)}` } : {}),
    })
  }
  if (prep.revenueMinusInvoiced && prep.revenueMinusInvoiced !== '0.00') {
    figures.push({
      label: '账面营收与开票差额',
      value: formatYuanString(prep.revenueMinusInvoiced),
      note: '请核对是否有未开票收入或漏记发票',
    })
  }

  const taxpayer = resolveTaxpayerIdentity(store)
  const warnings = [...prep.warnings]
  const revCents = parseAmountToCents(prep.revenueOnBooks) ?? 0n
  const invCents = prep.invoicedAmountExclTax ? (parseAmountToCents(prep.invoicedAmountExclTax) ?? 0n) : 0n
  const maxSales = invCents > revCents ? invCents : revCents
  if (!taxpayer.isGeneral) {
    if (maxSales > 0n && maxSales < VAT_QUARTER_EXEMPT_THRESHOLD_CENTS) {
      if (maxSales >= VAT_QUARTER_APPROACH_THRESHOLD_CENTS) {
        warnings.push('高风险预警：本机账上季度销售额（含普票、专票及未开票收入口径）已接近 30 万元免征临界线；法定季度 ≤ 30 万元（含本数）普票免征增值税，专票部分不免，请控制后续开票节奏并以电子税务局计算为准。')
      } else {
        warnings.push('本机账上季度销售额（含普票、专票及未开票收入口径）在 30 万元以内；法定季度 ≤ 30 万元（含本数）普票免征增值税，专票部分不免，接近或达到 30 万元将触发高风险预警（最终以电子税务局计算为准）。')
      }
    } else if (maxSales === VAT_QUARTER_EXEMPT_THRESHOLD_CENTS) {
      warnings.push('高风险预警：本机账上季度销售额已正好达到 30 万元临界点；法定 ≤ 30 万元（含本数）普票免征，但只要再增加任何普票、专票或未开票收入即超线全额计税，请务必核对当季全部收入并在电子税务局最终确认。')
    } else if (maxSales > VAT_QUARTER_EXEMPT_THRESHOLD_CENTS) {
      warnings.push('本机账上季度销售额（含普票、专票及未开票收入口径）已超过 30 万元免征线，将按规定全额计税，请核对适用征收率及附加税费（最终以电子税务局计算为准）。')
    }
  }

  const hasActivity = prep.outputInvoices.length > 0 || revCents !== 0n
  const allClosed = prep.months.length > 0 && prep.months.every((m) => m.closed)
  const readiness: TaxFilingReadiness = hasActivity
    ? 'ready-draft'
    : allClosed
      ? 'zero-filing-candidate'
      : 'missing-books'
  const readinessLabel = readiness === 'ready-draft'
    ? '底稿已就绪'
    : readiness === 'zero-filing-candidate'
      ? '疑似可零申报 · 请核实'
      : '账务未齐 · 建议先核对'
  const readinessDetail = readiness === 'ready-draft'
    ? `${quarterKey} 账上已汇总季度营业收入 ${formatYuanString(prep.revenueOnBooks)}，可直接对照底稿核对申报表。`
    : readiness === 'zero-filing-candidate'
      ? `${quarterKey} 各月已结账且账上无开票、无收入；若实际也无未开票收入，可在电子税务局核对零申报。`
      : `${quarterKey} 账上暂无开票和收入且仍有未结月份；若有业务请先补传发票与流水，确实无收入再零申报。`

  return { figures, warnings, readiness, readinessLabel, readinessDetail }
}

function buildPayrollIitDraft(store: BookStore, pack: LoadedPack, month: string, now: Date) {
  const closed = store.lockedPeriods().includes(month)
  const payroll = reviewPayroll(store, { action: 'status', periodKey: month }, now, '')
  const rows = payroll && 'accepted' in payroll && payroll.accepted && 'rows' in payroll ? payroll.rows : []
  const { payrollPaid, payrollAccrual } = payrollAndSocialEventKinds(pack.payload)
  const vouchers = store.vouchers({ periodKey: month }).filter((v) => !v.voided)
  const payrollVouchers = vouchers.filter((v) => payrollPaid.has(v.eventKind) || payrollAccrual.has(v.eventKind))

  if (rows.length > 0) {
    let grossCents = 0n
    let socialCents = 0n
    let housingCents = 0n
    let taxCents = 0n
    let netCents = 0n
    let paidCount = 0
    for (const row of rows) {
      grossCents += parseAmountToCents(row.gross) ?? 0n
      socialCents += parseAmountToCents(row.personalSocial) ?? 0n
      housingCents += parseAmountToCents(row.personalHousing) ?? 0n
      taxCents += parseAmountToCents(row.individualTax) ?? 0n
      netCents += parseAmountToCents(row.net) ?? 0n
      if (row.paymentStatus === 'complete') paidCount += 1
    }
    const figures: TaxFilingDraftFigure[] = [
      { label: '税款所属期（实发工资月）', value: month },
      { label: '工资表人数', value: `${rows.length} 人`, note: paidCount === rows.length ? '实发已全员核对' : `已核实发 ${paidCount}/${rows.length} 人` },
      { label: '应发工资总额', value: formatYuan(grossCents) },
      { label: '个人社保 / 公积金扣款', value: `${formatYuan(socialCents)} / ${formatYuan(housingCents)}` },
      { label: '工资表列示个税合计', value: formatYuan(taxCents), note: '最终以扣缴端累计预扣计算为准' },
      { label: '实发工资总额', value: formatYuan(netCents) },
    ]
    const warnings: string[] = []
    if (paidCount < rows.length) {
      warnings.push(`尚有 ${rows.length - paidCount} 人实发回单未核对；个税按「实际发放月」申报，请确认工资确在 ${month} 实际发放。`)
    }
    if (!closed) warnings.push(`${month} 尚未月结，若工资表有更正请同步更新。`)
    return {
      figures,
      warnings,
      readiness: 'ready-draft' as TaxFilingReadiness,
      readinessLabel: '底稿已就绪',
      readinessDetail: `已汇总 ${month} 共 ${rows.length} 人、应发 ${formatYuan(grossCents)} 的工资表底稿，可直接去电脑端「自然人电子税务局（扣缴端）」核对填报。`,
    }
  }

  if (payrollVouchers.length > 0) {
    let accrualCents = 0n
    for (const v of payrollVouchers) {
      const debit = v.legs.filter((l) => l.direction === 'debit').reduce((s, l) => s + l.amountCents, 0n)
      if (payrollAccrual.has(v.eventKind)) accrualCents += debit
    }
    if (accrualCents === 0n) {
      for (const v of payrollVouchers) {
        accrualCents += v.legs.filter((l) => l.direction === 'debit').reduce((s, l) => s + l.amountCents, 0n)
      }
    }
    return {
      figures: [
        { label: '税款所属期', value: month },
        { label: '已入账工资凭证', value: `${payrollVouchers.length} 张` },
        { label: '账面工资发生额参考', value: formatYuan(accrualCents), note: '未录分人花名册，填报时请对照每人明细' },
      ] as TaxFilingDraftFigure[],
      warnings: [
        '账上已记工资凭证但未录分人明细，请按公司工资表核对每位员工的应发、三险一金与专项附加扣除。',
        '个税按实际发放月申报；若该月仅计提未实际发放到员工卡上，请按实际发放月归属。',
      ],
      readiness: 'ready-draft' as TaxFilingReadiness,
      readinessLabel: '已入账 · 待核分人明细',
      readinessDetail: `${month} 账上已有工资凭证（参考额 ${formatYuan(accrualCents)}），填报扣缴端时对照公司分人工资表核对即可。`,
    }
  }

  if (closed) {
    return {
      figures: [
        { label: '税款所属期', value: month },
        { label: '本机工资记录', value: '0 条（当月已结账）' },
      ] as TaxFilingDraftFigure[],
      warnings: ['若公司在扣缴端登记有在职受雇人员但当月未发薪，一般仍需打开扣缴端做 0 工资全员全额申报。'],
      readiness: 'zero-filing-candidate' as TaxFilingReadiness,
      readinessLabel: '疑似可零申报 · 请核实',
      readinessDetail: `${month} 已结账且无工资发生；如确认当月未发薪且有在职登记人员，请在扣缴端确认零申报。`,
    }
  }

  return {
    figures: [
      { label: '税款所属期', value: month },
      { label: '本机工资记录', value: '暂未录入' },
    ] as TaxFilingDraftFigure[],
    warnings: [
      `账本里还没有 ${month} 的工资表：如果 ${month} 确实发过工资，请先把工资表发给张姐核对后再报税。`,
      '如果当月确实没发工资但扣缴端登记有在职员工，仍需打开电脑端扣缴端核实是否零申报。',
    ],
    readiness: 'missing-books' as TaxFilingReadiness,
    readinessLabel: '未录工资 · 请先核实',
    readinessDetail: `本机尚未录入 ${month} 工资表；有发薪请先发工资表出底稿，确认未发薪再核实零申报。`,
  }
}

function buildCitPrepaymentDraft(store: BookStore, pack: LoadedPack, quarterKey: string) {
  const company = store.company()!
  const endMonth = quarterEndMonth(quarterKey)
  const year = quarterKey.slice(0, 4)
  const startOfYear = `${year}-01`
  const qMonths = quarterOfMonth(endMonth).months.filter((m) => m >= company.accountingStartMonth)
  let profit = readProfit(store, pack, endMonth)
  if (!profit.accepted) {
    for (const candidate of [...qMonths].reverse()) {
      const attempt = readProfit(store, pack, candidate)
      if (attempt.accepted) {
        profit = attempt
        break
      }
    }
  }
  if (!profit.accepted || !profit.yearToDate.totals) {
    return {
      figures: [{ label: '税款所属期', value: quarterKey }] as TaxFilingDraftFigure[],
      warnings: [profit.accepted ? '当前会计包未声明利润表汇总口径，请结合财务报表核对。' : profit.message],
      readiness: 'missing-books' as TaxFilingReadiness,
      readinessLabel: '账务未齐 · 建议先核对',
      readinessDetail: `暂无法汇总 ${quarterKey} 的累计利润底稿，请先核对账期与损益凭证。`,
    }
  }

  const ytd = profit.yearToDate
  const ytdMetrics = readProfitMetricsCents(store, pack.payload, ytd.from, ytd.to)
  const revCents = ytdMetrics.operatingRevenueCents
  const expExclCitCents = ytdMetrics.totalExpenseCents - ytdMetrics.incomeTaxCents
  const profitCents = ytdMetrics.profitBeforeTaxCents
  const unclosed = qMonths.filter((m) => !store.lockedPeriods().includes(m))

  const figures: TaxFilingDraftFigure[] = [
    { label: '税款所属期', value: quarterKey },
    { label: '累计统计区间', value: `${ytd.from} 至 ${ytd.to}` },
    { label: '本年累计营业收入', value: formatYuan(revCents) },
    { label: '本年累计成本与费用（不含企税）', value: formatYuan(expExclCitCents) },
    { label: '本年累计利润总额', value: formatYuan(profitCents), note: '税前利润总额参考（未扣所得税费用），最终应纳税所得额以税局申报表为准' },
  ]

  const warnings: string[] = []
  if (ytd.from > startOfYear) {
    warnings.push(`本机仅覆盖 ${ytd.from} 至 ${ytd.to}；企业所得税预缴按「年初至本季末累计」申报，请叠加 ${startOfYear} 至 ${previousPeriod(ytd.from)} 的旧账累计数。`)
  }
  if (unclosed.length > 0) {
    warnings.push(`本季尚有未结账月份（${unclosed.join('、')}），补录票据或折旧摊销后利润总额可能变化。`)
  }
  if (profitCents <= 0n && (revCents !== 0n || expExclCitCents !== 0n)) {
    warnings.push('本机累计利润总额为 0 或亏损，仍须在征期内按规定完成企业所得税季度预缴申报（不可跳过不报）。')
  }

  const hasActivity = revCents !== 0n || expExclCitCents !== 0n
  const readiness: TaxFilingReadiness = hasActivity
    ? 'ready-draft'
    : unclosed.length === 0
      ? 'zero-filing-candidate'
      : 'missing-books'
  const readinessLabel = readiness === 'ready-draft'
    ? '底稿已就绪'
    : readiness === 'zero-filing-candidate'
      ? '疑似可零申报 · 请核实'
      : '账务未齐 · 建议先核对'
  const readinessDetail = readiness === 'ready-draft'
    ? `本机 ${ytd.from} 至 ${ytd.to} 累计营收 ${formatYuan(revCents)}、利润总额 ${formatYuan(profitCents)}，可对照电子税务局预缴表核对。`
    : readiness === 'zero-filing-candidate'
      ? `${quarterKey} 账上无收支且已结账，可在电子税务局核对零申报。`
      : `${quarterKey} 账上暂无收支且仍有未结月份，请先确认是否漏记费用或收入。`

  return { figures, warnings, readiness, readinessLabel, readinessDetail }
}

function buildCitAnnualDraft(store: BookStore, pack: LoadedPack, year: string) {
  const endMonth = `${year}-12`
  const profit = readProfit(store, pack, endMonth)
  const figures: TaxFilingDraftFigure[] = [{ label: '汇算年度', value: `${year} 年度` }]
  const warnings: string[] = ['年度汇算清缴涉及纳税调增/调减及以前年度亏损弥补，建议由执业会计复核财务报表后提交。']
  if (profit.accepted && profit.yearToDate.totals) {
    const t = profit.yearToDate.totals
    figures.push(
      { label: '本机覆盖区间', value: `${profit.yearToDate.from} 至 ${profit.yearToDate.to}` },
      { label: '账面累计收入', value: formatYuanString(t.revenue) },
      { label: '账面累计成本与费用', value: formatYuanString(t.expense) },
      { label: '账面累计利润总额', value: formatYuanString(t.profit) },
    )
    if (profit.yearToDate.from > `${year}-01`) {
      warnings.unshift(`本机仅覆盖 ${profit.yearToDate.from} 起的数据，请补齐 ${year} 年全年旧账报表后再汇算。`)
    }
    return {
      figures,
      warnings,
      readiness: 'ready-draft' as TaxFilingReadiness,
      readinessLabel: '有账面参考 · 建议会计复核',
      readinessDetail: `已汇总 ${profit.yearToDate.from} 至 ${profit.yearToDate.to} 的账面收支供汇算参考。`,
    }
  }
  return {
    figures,
    warnings,
    readiness: 'missing-books' as TaxFilingReadiness,
    readinessLabel: '请备齐全年账表',
    readinessDetail: `本机未完整覆盖 ${year} 年度，请先备齐全年资产负债表与利润表。`,
  }
}

function stepsForKind(
  kind: TaxFilingKind,
  periodKey: string,
  cadence: 'monthly' | 'quarterly' | 'yearly',
  portalName: string,
  isGeneralTaxpayer = false,
): string[] {
  if (kind === 'payroll-withholding') {
    return [
      `在电脑上打开「${portalName}」，选择当前公司并确认顶部税款所属期为 ${periodKey}。`,
      '进入「综合所得申报 → 正常工资薪金所得」，按上方人数与应发/社保公积金扣款底稿核对或导入本期工资表。',
      '依次点击「税款计算 → 附表填写（如有） → 申报表报送 → 发送申报」，等待反馈变为「申报成功」；如有应补税款按提示完成缴款。',
      `申报完成后，把「申报成功」截图或回执 PDF 发回本对话，张姐会自动归档并消除 ${periodKey} 催报提醒。`,
    ]
  }
  if (kind === 'vat') {
    const formTitle = isGeneralTaxpayer
      ? '增值税及附加税费申报（一般纳税人适用）'
      : '增值税及附加税费申报（小规模纳税人）'
    return [
      `登录「${portalName}」（企业业务身份），进入「我要办税 → 税费申报及缴纳 → ${formTitle}」。`,
      `核对税款所属期为 ${periodKey}（${cadence === 'monthly' ? '按月' : '按季'}）；系统通常会自动带出数电发票数据，请对照上方「销项开票不含税金额」${isGeneralTaxpayer ? '及进项抵扣勾选数据' : ''}核验是否一致。`,
      '若有未开票收入按实际补填；确认附加税费（城建税/教育费附加/地方教育附加）已联动生成，核对无误后由您本人点击确认申报（如有应纳税额再缴款）。',
      `申报完成后，把「申报回执 PDF」或「申报成功截图」发回本对话，张姐会自动归档消警。`,
    ]
  }
  if (kind === 'income-prepayment') {
    return [
      `登录「${portalName}」（企业业务身份），进入「我要办税 → 税费申报及缴纳 → 企业所得税（A类/B类）季度预缴申报」。`,
      `核对所属期为 ${periodKey}，重点核对「本年累计营业收入、营业成本、利润总额」与上方账本参考底稿（如建账前有旧账须叠加年初至今累计数）。`,
      '核对从业人数、资产总额与小型微利企业判定栏（以系统校验为准），确认无误后由您本人点击申报并按需缴款。',
      `申报完成后，把「企业所得税申报回执」或成功截图发回本对话，张姐会自动归档消警。`,
    ]
  }
  return [
    `登录「${portalName}」（企业业务身份），进入「我要办税 → 税费申报及缴纳 → 企业所得税年度纳税申报（汇算清缴）」。`,
    `先导出 ${periodKey} 全年财务报表，并由会计复核纳税调增/调减事项后填写主表与附表。`,
    `由您本人确认提交并留存汇算清缴回执，发回本对话自动归档消警。`,
  ]
}

function classifyOfficialStatusLabel(status: OfficialFilingStatus): string {
  if (status === 'filed') return '官方沙箱核对：已申报（建议留存回执 PDF）'
  if (status === 'unfiled') return '官方沙箱核对：尚未申报（请按下方底稿办理）'
  if (status === 'overdue') return '官方沙箱核对：已逾期未报（请尽快补报）'
  return '官方沙箱已查：状态待人工核对'
}

/** 读取本账本最近一次电税只读沙箱「本期应申报」核对快照（如有）。 */
export function latestOfficialFilingCheck(store: BookStore): OfficialFilingCheckSnapshot | undefined {
  const latest = store.workEventsByOperation(TAX_FILING_CHECK_EVENT, { limit: 1 })[0]
  if (!latest) return undefined
  const res = latest.result as Record<string, unknown>
  if (typeof res.checkedAt !== 'string' || typeof res.region !== 'string' || !Array.isArray(res.items)) return undefined
  return {
    checkedAt: res.checkedAt,
    region: res.region,
    ...(typeof res.sourceUrl === 'string' ? { sourceUrl: res.sourceUrl } : {}),
    companyName: typeof res.companyName === 'string' ? res.companyName : '',
    ...(typeof res.taxId === 'string' ? { taxId: res.taxId } : {}),
    items: res.items as OfficialFilingCheckItem[],
    summary: typeof res.summary === 'string' ? res.summary : '',
  }
}

/** 保存一次官方只读沙箱抓取到的「本期应申报」核对结果（纯只读核对留痕，不替代申报回执、不写入凭证）。 */
export function recordOfficialFilingCheck(
  store: BookStore,
  snapshot: OfficialFilingCheckSnapshot,
  now: Date,
): OfficialFilingCheckSnapshot {
  store.recordWork(
    TAX_FILING_CHECK_EVENT,
    { action: 'filing-check', region: snapshot.region, checkedAt: snapshot.checkedAt },
    {
      checkedAt: snapshot.checkedAt,
      region: snapshot.region,
      ...(snapshot.sourceUrl ? { sourceUrl: snapshot.sourceUrl } : {}),
      companyName: snapshot.companyName,
      ...(snapshot.taxId ? { taxId: snapshot.taxId } : {}),
      items: snapshot.items,
      summary: snapshot.summary,
    },
    now,
  )
  return snapshot
}

function matchOfficialCheck(
  snapshot: OfficialFilingCheckSnapshot | undefined,
  taxKind: TaxFilingKind,
  periodKey: string,
  filingMonth: string,
): TaxFilingActionItem['officialCheck'] | undefined {
  if (!snapshot) return undefined
  const checkedMonth = snapshot.checkedAt.slice(0, 7)
  const matched = snapshot.items.find((item) => {
    if (item.taxKind !== taxKind) return false
    if (item.periodKey) return item.periodKey === periodKey
    // 未返回属期时，仅当抓拍时间与当前征期同月才允许匹配，避免历史月快照误套新属期
    return checkedMonth === filingMonth
  })
  if (!matched) return undefined
  return {
    status: matched.officialStatus,
    checkedAt: snapshot.checkedAt,
    label: classifyOfficialStatusLabel(matched.officialStatus),
  }
}

function matchReceipt(receipts: readonly RecordedFilingReceipt[], kind: TaxFilingKind, periodKey: string) {
  return receipts.find((r) => r.kind === kind && r.periodKey === periodKey)
}

function resolveSandboxCheckInfo(store: BookStore): TaxFilingSandboxCheckInfo {
  const latest = latestOfficialFilingCheck(store)
  const company = store.company()
  if (!company || company.isSample) {
    return {
      supported: false,
      reason: '示范账本不支持连接真实电子税务局；建立正式账本后，北京与浙江企业可直接打开内置只读税务沙箱核对官方应申报清单。',
      ...(latest ? { latest } : {}),
    }
  }
  const draft = store.companyOnboarding()
  const province = draft?.enterprise?.officialTax?.province || draft?.enterprise?.province || ''
  const city = draft?.enterprise?.officialTax?.city || draft?.enterprise?.city || ''
  const authority = draft?.enterprise?.taxAuthority || ''
  let resolvedProvince = province
  let resolvedCity = city
  if (!resolvedProvince && /北京/.test(authority)) {
    resolvedProvince = '北京市'
    resolvedCity = '北京市'
  } else if (!resolvedProvince && /(?:浙江|杭州|温州|嘉兴|湖州|绍兴|金华|衢州|舟山|台州|丽水)/.test(authority) && !/宁波/.test(authority)) {
    resolvedProvince = '浙江省'
    resolvedCity = '杭州市'
  }
  const portal = resolvedProvince && resolvedCity ? taxPortalFor(resolvedProvince, resolvedCity) : undefined
  if (portal) {
    return {
      supported: true,
      province: resolvedProvince,
      city: resolvedCity,
      regionLabel: `${portal.name}电子税务局`,
      reason: `当前企业支持打开内置只读「${portal.name}电子税务局沙箱」，扫码后只读核对官方「本期应申报」与已申报状态（严守不代报红线）。`,
      ...(latest ? { latest } : {}),
    }
  }
  return {
    supported: false,
    ...(resolvedProvince ? { province: resolvedProvince } : {}),
    ...(resolvedCity ? { city: resolvedCity } : {}),
    reason: '当前仅北京与浙江电子税务局已接入内置只读沙箱；其他地区可直接把电子税务局「本期应申报」页面截图发到对话，张姐 1 秒对照账本核对。',
    ...(latest ? { latest } : {}),
  }
}

export interface TaxFilingBriefOptions {
  /** 可选指定评估日期（YYYY-MM-DD）或目标征期月份（YYYY-MM），默认按北京时间今天。 */
  readonly asOfDate?: string
}

/**
 * 确定性生成「本期报税作战单」（t20 核心引擎）：
 * 融合税费种认定 + 工资记录 + 销项发票与利润表 + 已归档申报回执 + 最新只读沙箱核对结果，
 * 清晰拆出「本期必办 / 本月不用管 / 已归档回执 / 其他已认定税种」，所有金额均为整数分确定性计算。
 */
export function buildTaxFilingBrief(
  store: BookStore,
  pack: LoadedPack,
  now: Date,
  options: TaxFilingBriefOptions = {},
): TaxFilingBrief | Refusal {
  return store.readTransaction(() => {
    const company = store.company()
    if (!company) return refuse('NO_BOOK', '本机还没有账本，请先完成企业建档。')

    let today = todayInChina(now)
    if (options.asOfDate) {
      if (isCalendarDate(options.asOfDate)) {
        today = options.asOfDate
      } else if (PERIOD_KEY.test(options.asOfDate)) {
        today = `${options.asOfDate}-10`
      } else {
        return refuse('TAX_DATE_INVALID', '请使用 YYYY-MM-DD 或 YYYY-MM 格式的日期。')
      }
    }

    const filingMonth = today.slice(0, 7)
    // 由有效评估日派生 effectiveNow，确保传入 asOfDate 跨月预查时不会把未来已到属期误报 PERIOD_FUTURE
    const effectiveNow = options.asOfDate ? new Date(`${today}T12:00:00+08:00`) : now
    const [yearNum, monthNum] = filingMonth.split('-').map(Number) as [number, number]
    const prevMonth = previousPeriod(filingMonth)
    const isQuarterFilingMonth = monthNum === 1 || monthNum === 4 || monthNum === 7 || monthNum === 10
    const prevQuarter = quarterOfMonth(prevMonth)
    const currentQuarter = quarterOfMonth(filingMonth)
    const facts = effectiveCompanyFacts(store)
    const hasPayroll = facts['entity.has_payroll'] !== 'no'
    const taxpayer = resolveTaxpayerIdentity(store)
    const vatCadence = registeredVatCadence(store, today) ?? 'unknown'
    const effectiveVatCadence: 'monthly' | 'quarterly' = vatCadence === 'monthly'
      ? 'monthly'
      : taxpayer.isGeneral && vatCadence === 'unknown'
        ? 'monthly'
        : 'quarterly'
    const obligations = registeredTaxObligations(store)
    const linkedSurcharges = [...new Set(obligations.map((o) => o.taxItem).filter((item) => SURCHARGE_PATTERN.test(item)))]
    const receipts = recordedFilingReceipts(store)
    const latestCheck = latestOfficialFilingCheck(store)

    const actionItems: TaxFilingActionItem[] = []
    const exemptItems: TaxFilingExemptItem[] = []
    const filedItems: TaxFilingFiledItem[] = []
    const seenFiledKeys = new Set<string>()

    const pushFiled = (kind: TaxFilingKind, periodKey: string, receipt: RecordedFilingReceipt, isCurrentWindow: boolean) => {
      const key = `${kind}|${periodKey}`
      if (seenFiledKeys.has(key)) return
      seenFiledKeys.add(key)
      filedItems.push({
        taxKind: kind,
        title: TAX_KIND_TITLES[kind],
        periodKey,
        receiptName: receipt.name,
        ...(receipt.date ? { filedDate: receipt.date } : {}),
        ...(receipt.amount ? { amount: receipt.amount } : {}),
        note: isCurrentWindow
          ? '本期申报回执已归档，不再重复催报（官方最终结果以电子税务局为准）。'
          : '历史属期申报回执已归档，无需重复申报。',
      })
    }

    const makeUrgency = (dueDate: string): { daysLeft: number; urgency: TaxFilingUrgency; urgencyLabel: string } => {
      const daysLeft = daysBetween(today, dueDate)
      if (daysLeft < 0) {
        return {
          daysLeft,
          urgency: 'overdue-unconfirmed',
          urgencyLabel: `征期已过 ${Math.abs(daysLeft)} 天 · 待传回执或补报`,
        }
      }
      if (daysLeft === 0) {
        return { daysLeft: 0, urgency: 'due-soon', urgencyLabel: '今天截止 · 请尽快核对办理' }
      }
      if (daysLeft <= 5) {
        return { daysLeft, urgency: 'due-soon', urgencyLabel: `距截止还有 ${daysLeft} 天` }
      }
      return { daysLeft, urgency: 'open', urgencyLabel: `距截止 ${daysLeft} 天` }
    }

    // 1. 工资个人所得税（月报：每个月征期报上月实发工资）
    {
      const periodKey = prevMonth
      const receipt = matchReceipt(receipts, 'payroll-withholding', periodKey)
      const dueDate = lookupDueDate(pack.payload, 'iit.monthly', periodKey, conventionalMonthDueDate(filingMonth))
      const iitDraft = buildPayrollIitDraft(store, pack, periodKey, effectiveNow)
      const hasAnyPayrollRecord = iitDraft.readiness === 'ready-draft'
      if (receipt) {
        pushFiled('payroll-withholding', periodKey, receipt, true)
      } else if (!hasPayroll && !hasAnyPayrollRecord) {
        exemptItems.push({
          taxKind: 'payroll-withholding',
          title: '工资个人所得税（月报）',
          reason: `已按企业画像设为「暂时不发工资」，且账本中未见 ${periodKey} 工资记录，本月无需发薪个税底稿（若扣缴端登记有在职人员仍需零申报，请另行核实）。`,
        })
      } else if (periodKey < company.accountingStartMonth && !store.historicalOpening(periodKey)) {
        exemptItems.push({
          taxKind: 'payroll-withholding',
          title: '工资个人所得税（月报）',
          reason: `${periodKey} 早于本机起账月 ${company.accountingStartMonth}，请以旧账为准；下一属期 ${filingMonth} 将在 ${addMonths(filingMonth, 1)}-15 前申报。`,
          nextPeriodKey: filingMonth,
          nextDueDate: lookupDueDate(pack.payload, 'iit.monthly', filingMonth, `${addMonths(filingMonth, 1)}-15`),
        })
      } else {
        const u = makeUrgency(dueDate)
        const portalName = '自然人电子税务局（扣缴端 · 电脑软件）'
        const officialCheck = matchOfficialCheck(latestCheck, 'payroll-withholding', periodKey, filingMonth)
        actionItems.push({
          taxKind: 'payroll-withholding',
          title: '工资个人所得税',
          periodKey,
          cadence: 'monthly',
          dueDate,
          ...u,
          filingReadiness: iitDraft.readiness,
          readinessLabel: iitDraft.readinessLabel,
          readinessDetail: iitDraft.readinessDetail,
          portalName,
          portalHint: '注意入口：手机上的「电子税务局 App」看的是企业大征期，公司发薪代扣个税要到电脑端「自然人电子税务局（扣缴端）」申报。',
          draftFigures: iitDraft.figures,
          warnings: iitDraft.warnings,
          steps: stepsForKind('payroll-withholding', periodKey, 'monthly', portalName),
          ...(officialCheck ? { officialCheck } : {}),
        })
      }
    }

    // 2. 增值税及附加（支持按月 / 按季双口径；默认小规模纳税人按季申报）
    {
      if (effectiveVatCadence === 'monthly') {
        const periodKey = prevMonth
        const receipt = matchReceipt(receipts, 'vat', periodKey)
        const dueDate = lookupDueDate(pack.payload, 'iit.monthly', periodKey, conventionalMonthDueDate(filingMonth))
        if (receipt) {
          pushFiled('vat', periodKey, receipt, true)
        } else if (periodKey < company.accountingStartMonth && !store.historicalOpening(periodKey)) {
          const nextDueDate = lookupDueDate(pack.payload, 'iit.monthly', filingMonth, `${addMonths(filingMonth, 1)}-15`)
          exemptItems.push({
            taxKind: 'vat',
            title: '增值税及附加（按月）',
            reason: `${periodKey} 早于起账月 ${company.accountingStartMonth}，历史属期请以旧账为准；下期 ${filingMonth} 截止 ${nextDueDate}。`,
            nextPeriodKey: filingMonth,
            nextDueDate,
            daysUntilNext: daysBetween(today, nextDueDate),
          })
        } else {
          const u = makeUrgency(dueDate)
          const draft = buildMonthlyVatDraft(store, pack, periodKey)
          const portalName = '电子税务局（网页版或手机 App）'
          const officialCheck = matchOfficialCheck(latestCheck, 'vat', periodKey, filingMonth)
          actionItems.push({
            taxKind: 'vat',
            title: '增值税及附加（按月）',
            periodKey,
            cadence: 'monthly',
            dueDate,
            ...u,
            filingReadiness: draft.readiness,
            readinessLabel: draft.readinessLabel,
            readinessDetail: draft.readinessDetail,
            portalName,
            portalHint: linkedSurcharges.length
              ? `已认定 ${linkedSurcharges.join('、')}，在电子税务局与增值税一表集成申报，无需单独跑表。`
              : `${taxpayer.isGeneral ? '一般纳税人' : '小规模'}增值税与城建税、教育费附加在电子税务局一表集成申报。`,
            ...(linkedSurcharges.length ? { linkedSurcharges } : {}),
            draftFigures: draft.figures,
            warnings: draft.warnings,
            steps: stepsForKind('vat', periodKey, 'monthly', portalName, taxpayer.isGeneral),
            ...(officialCheck ? { officialCheck } : {}),
          })
        }
      } else {
        // 按季申报（1 / 4 / 7 / 10 月征期报上季度）
        if (isQuarterFilingMonth) {
          const periodKey = prevQuarter.key
          const receipt = matchReceipt(receipts, 'vat', periodKey)
          const dueDate = lookupDueDate(pack.payload, 'vat.quarterly', periodKey, conventionalMonthDueDate(filingMonth))
          if (receipt) {
            pushFiled('vat', periodKey, receipt, true)
          } else if (prevQuarter.months[2] < company.accountingStartMonth && !store.historicalOpening(prevQuarter.months[2])) {
            const nextDueDate = lookupDueDate(pack.payload, 'vat.quarterly', currentQuarter.key, `${addMonths(currentQuarter.months[2], 1)}-15`)
            exemptItems.push({
              taxKind: 'vat',
              title: '增值税及附加（按季）',
              reason: `${periodKey} 早于本机起账月 ${company.accountingStartMonth}，历史属期请以旧账为准；下次申报属期 ${currentQuarter.key}，截止 ${nextDueDate}。`,
              nextPeriodKey: currentQuarter.key,
              nextDueDate,
              daysUntilNext: daysBetween(today, nextDueDate),
            })
          } else {
            const u = makeUrgency(dueDate)
            const draft = buildQuarterlyVatDraft(store, pack, periodKey, effectiveNow)
            const portalName = '电子税务局（网页版或手机 App）'
            const officialCheck = matchOfficialCheck(latestCheck, 'vat', periodKey, filingMonth)
            actionItems.push({
              taxKind: 'vat',
              title: '增值税及附加（按季）',
              periodKey,
              cadence: 'quarterly',
              dueDate,
              ...u,
              filingReadiness: draft.readiness,
              readinessLabel: draft.readinessLabel,
              readinessDetail: draft.readinessDetail,
              portalName,
              portalHint: linkedSurcharges.length
                ? `已认定 ${linkedSurcharges.join('、')}，在电子税务局与季度增值税一表集成申报，无需单独跑表。`
                : '小规模季度增值税与附加税费在电子税务局一表集成申报。',
              ...(linkedSurcharges.length ? { linkedSurcharges } : {}),
              draftFigures: draft.figures,
              warnings: draft.warnings,
              steps: stepsForKind('vat', periodKey, 'quarterly', portalName, taxpayer.isGeneral),
              ...(officialCheck ? { officialCheck } : {}),
            })
          }
        } else {
          const nextPeriodKey = currentQuarter.key
          const nextFilingMonth = addMonths(currentQuarter.months[2], 1)
          const nextDueDate = lookupDueDate(pack.payload, 'vat.quarterly', nextPeriodKey, `${nextFilingMonth}-15`)
          const daysUntilNext = daysBetween(today, nextDueDate)
          const prep = quarterFilingPrep(store, pack, nextPeriodKey, effectiveNow)
          const previewSummary = prep.accepted
            ? `截至当前 ${nextPeriodKey} 账上营业收入 ${formatYuanString(prep.revenueOnBooks)}${prep.invoicedAmountExclTax ? `、销项开票 ${formatYuanString(prep.invoicedAmountExclTax)}` : ''}，下月征期前补齐即可。`
            : undefined
          exemptItems.push({
            taxKind: 'vat',
            title: '增值税及附加（按季）',
            reason: `${vatCadence === 'quarterly' ? '按已登记税种认定为按季申报' : '小规模纳税人常规按季申报'}，${monthNum} 月无需申报，下次报 ${nextPeriodKey}（截止 ${nextDueDate}）。${linkedSurcharges.length ? `附带的 ${linkedSurcharges.join('、')} 亦同季一表申报，本月免管。` : ''}`,
            nextPeriodKey,
            nextDueDate,
            daysUntilNext,
            ...(previewSummary ? { previewSummary } : {}),
          })
        }
      }
    }

    // 3. 企业所得税季度预缴（按季：1 / 4 / 7 / 10 月征期报上季度）
    {
      if (isQuarterFilingMonth) {
        const periodKey = prevQuarter.key
        const receipt = matchReceipt(receipts, 'income-prepayment', periodKey)
        const dueDate = lookupDueDate(pack.payload, 'cit.prepay.quarterly', periodKey, conventionalMonthDueDate(filingMonth))
        if (receipt) {
          pushFiled('income-prepayment', periodKey, receipt, true)
        } else if (prevQuarter.months[2] < company.accountingStartMonth && !store.historicalOpening(prevQuarter.months[2])) {
          const nextDueDate = lookupDueDate(pack.payload, 'cit.prepay.quarterly', currentQuarter.key, `${addMonths(currentQuarter.months[2], 1)}-15`)
          exemptItems.push({
            taxKind: 'income-prepayment',
            title: '企业所得税季度预缴',
            reason: `${periodKey} 早于本机起账月 ${company.accountingStartMonth}，历史属期请以旧账为准；下次报 ${currentQuarter.key}，截止 ${nextDueDate}。`,
            nextPeriodKey: currentQuarter.key,
            nextDueDate,
            daysUntilNext: daysBetween(today, nextDueDate),
          })
        } else {
          const u = makeUrgency(dueDate)
          const draft = buildCitPrepaymentDraft(store, pack, periodKey)
          const portalName = '电子税务局（网页版或手机 App）'
          const officialCheck = matchOfficialCheck(latestCheck, 'income-prepayment', periodKey, filingMonth)
          actionItems.push({
            taxKind: 'income-prepayment',
            title: '企业所得税季度预缴',
            periodKey,
            cadence: 'quarterly',
            dueDate,
            ...u,
            filingReadiness: draft.readiness,
            readinessLabel: draft.readinessLabel,
            readinessDetail: draft.readinessDetail,
            portalName,
            portalHint: '与季度增值税同一入口（电子税务局），按「本年年初至本季末累计」营收、成本与利润总额申报。',
            draftFigures: draft.figures,
            warnings: draft.warnings,
            steps: stepsForKind('income-prepayment', periodKey, 'quarterly', portalName),
            ...(officialCheck ? { officialCheck } : {}),
          })
        }
      } else {
        const nextPeriodKey = currentQuarter.key
        const nextFilingMonth = addMonths(currentQuarter.months[2], 1)
        const nextDueDate = lookupDueDate(pack.payload, 'cit.prepay.quarterly', nextPeriodKey, `${nextFilingMonth}-15`)
        exemptItems.push({
          taxKind: 'income-prepayment',
          title: '企业所得税季度预缴',
          reason: `按季预缴，${monthNum} 月无需申报，下次报 ${nextPeriodKey}（截止 ${nextDueDate}）。`,
          nextPeriodKey,
          nextDueDate,
          daysUntilNext: daysBetween(today, nextDueDate),
        })
      }
    }

    // 4. 企业所得税年度汇算清缴（每年 1–5 月办理上一年度；3–5 月列为本期重点关注，其余月份归入本月不用管）
    {
      const targetYear = monthNum <= 5 ? String(yearNum - 1) : String(yearNum)
      const dueDate = lookupDueDate(pack.payload, 'cit.annual', targetYear, `${Number(targetYear) + 1}-05-31`)
      const receipt = matchReceipt(receipts, 'income-annual', targetYear)
      const inAnnualFocusWindow = monthNum >= 3 && monthNum <= 5 && company.accountingStartMonth <= `${targetYear}-12`
      if (receipt) {
        pushFiled('income-annual', targetYear, receipt, inAnnualFocusWindow)
      } else if (inAnnualFocusWindow) {
        const u = makeUrgency(dueDate)
        const draft = buildCitAnnualDraft(store, pack, targetYear)
        const portalName = '电子税务局（网页版）'
        const officialCheck = matchOfficialCheck(latestCheck, 'income-annual', targetYear, filingMonth)
        actionItems.push({
          taxKind: 'income-annual',
          title: '企业所得税年度汇算清缴',
          periodKey: targetYear,
          cadence: 'yearly',
          dueDate,
          ...u,
          filingReadiness: draft.readiness,
          readinessLabel: draft.readinessLabel,
          readinessDetail: draft.readinessDetail,
          portalName,
          portalHint: '每年 5 月 31 日前完成上一年度企业所得税汇算清缴，建议由会计核对财务报表与纳税调整后申报。',
          draftFigures: draft.figures,
          warnings: draft.warnings,
          steps: stepsForKind('income-annual', targetYear, 'yearly', portalName),
          ...(officialCheck ? { officialCheck } : {}),
        })
      } else {
        exemptItems.push({
          taxKind: 'income-annual',
          title: '企业所得税年度汇算清缴',
          reason: monthNum <= 2
            ? `${targetYear} 年度汇算清缴窗口延续至 ${dueDate}，当前优先完成日常账务与季度申报即可。`
            : `每年 1–5 月办理上一年度汇算清缴，${monthNum} 月无需办理（下一次截止 ${dueDate}）。`,
          nextPeriodKey: targetYear,
          nextDueDate: dueDate,
          daysUntilNext: daysBetween(today, dueDate),
        })
      }
    }

    // 5. 补充其余已归档的历史申报回执
    for (const r of receipts) {
      if (r.kind === 'vat' || r.kind === 'income-prepayment' || r.kind === 'income-annual' || r.kind === 'payroll-withholding') {
        pushFiled(r.kind, r.periodKey, r, false)
      }
    }

    // 6. 透明列出税种认定表中的其他税种（如印花税、房产税、残保金等，不静默漏掉）
    const otherObligations: OtherRegisteredObligation[] = []
    const seenOther = new Set<string>()
    for (const ob of obligations) {
      if (CORE_TAX_PATTERN.test(ob.taxItem) || SURCHARGE_PATTERN.test(ob.taxItem)) continue
      if (ob.effectiveFrom && ob.effectiveFrom > today) continue
      if (ob.effectiveTo && ob.effectiveTo < today) continue
      const key = `${ob.taxItem}|${ob.filingCycle ?? ''}`
      if (seenOther.has(key)) continue
      seenOther.add(key)
      const cycle = ob.filingCycle ?? ''
      const dueThisMonth = /月/.test(cycle) || (/季/.test(cycle) && isQuarterFilingMonth)
      otherObligations.push({
        taxItem: ob.taxItem,
        ...(cycle ? { filingCycle: cycle } : {}),
        dueThisMonth,
        note: dueThisMonth
          ? `已认定为「${cycle}」，属于 ${monthNum} 月征期范围，请在电子税务局「本期应申报」一并确认（无应税合同/业务一般可零申报）。`
          : cycle
            ? `已认定为「${cycle}」，${/季/.test(cycle) ? `${monthNum} 月非季度申报月，本月不用管。` : '按实际发生或规定征期在电子税务局核对。'}`
            : '具体申报周期以电子税务局「税（费）种认定」为准。',
      })
    }

    const filingMonthLabel = `${formatMonthCn(filingMonth)}征期`
    const sandboxCheck = resolveSandboxCheckInfo(store)

    let headline: string
    let reassurance: string
    if (actionItems.length === 0) {
      const nextExempt = exemptItems.find((e) => e.nextDueDate)
      headline = filedItems.length > 0
        ? `${filingMonthLabel}应办报税已全部归档回执，本月无需再操心报税。`
        : `${filingMonthLabel}暂无必须立刻办理的报税项。`
      reassurance = nextExempt
        ? `下一波集中报税为 ${nextExempt.nextPeriodKey}（截止 ${nextExempt.nextDueDate}），现在按节奏记好本月日常账即可。`
        : '当前所有已识别税种均已归档或不在本月征期内。'
    } else {
      const names = actionItems.map((i) => `${i.periodKey} ${i.title}`).join('、')
      const urgentCount = actionItems.filter((i) => i.urgency !== 'open').length
      const exemptNames = exemptItems.filter((e) => e.taxKind !== 'income-annual').map((e) => e.title)
      headline = `${filingMonthLabel}只需关注 ${actionItems.length} 项（${names}）${exemptNames.length ? `；${exemptNames.join('、')}本月不用管` : ''}。`
      reassurance = urgentCount > 0
        ? '看到电子税务局 App 提示申报期快到不用慌——下方已把每一项去哪个软件、填哪些参考数字、怎么点都列好了，报完把成功截图发回对话就能自动消警。'
        : '下方已按本机账本备好本期应填参考底稿与操作步骤，核对无误后由您本人提交，传回执即可自动消警。'
    }

    return {
      accepted: true,
      asOfDate: today,
      filingMonth,
      filingMonthLabel,
      company: company.name,
      isSampleBook: company.isSample,
      vatCadence,
      hasPayroll,
      headline,
      reassurance,
      actionItems,
      exemptItems,
      filedItems,
      otherObligations,
      sandboxCheck,
      complianceNotice: COMPLIANCE_NOTICE,
    }
  })
}
