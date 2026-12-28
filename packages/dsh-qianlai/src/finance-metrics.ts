/**
 * 财务指标与税务红线单一事实源（SSOT）。
 *
 * 解决多处模块各自重算导致的口径冲突：
 * 1. 增值税 30 万 / 10 万 / 500 万红线仅计「营业收入」（`line.revenue`），严禁混入 `6301 营业外收入` 或小规模免征结转收益；
 * 2. 销项发票不含税销售额允许红字发票负值冲减（月度净额汇总后再钳位 >= 0n）；
 * 3. 显式区分「利润总额（税前，`profitBeforeTaxCents`）」与「净利润（税后，`netProfitCents`）」，企业所得税预缴与小微 5% 资格严格以本年累计利润总额为准；
 * 4. 统一 `resolveTaxpayerIdentity(store)`，优先建档登记、次选 `effectiveCompanyFacts['entity.taxpayer_type']`，不再将一般纳税人误判为小规模纳税人。
 */
import { type AccountingPackPayload } from '@moneycome/fintax-core'

import { effectiveCompanyFacts } from './company-onboarding.js'
import { parseDecimalToCentsSafe } from './format-money.js'
import { readPackParameter } from './pack-meta.js'
import { monthRange, previousPeriod, quarterOfMonth } from './period.js'
import { balanceTransferItems } from './reports.js'
import type { BookStore, InvoiceRecord } from './store.js'

const PROFIT_REPORT = 'report.profit'

export interface ResolvedTaxpayerIdentity {
  readonly label: '一般纳税人' | '小规模纳税人' | '待核实'
  readonly isGeneral: boolean
  readonly isSmallScale: boolean
  readonly isUnverified: boolean
}

/** 唯一纳税人身份判定：先读建档企业登记，未明确时回退到有效企业事实 `entity.taxpayer_type`。 */
export function resolveTaxpayerIdentity(store: BookStore): ResolvedTaxpayerIdentity {
  const raw = store.companyOnboarding()?.enterprise?.taxpayerIdentity?.trim()
  if (raw === 'general' || raw === '一般纳税人') {
    return { label: '一般纳税人', isGeneral: true, isSmallScale: false, isUnverified: false }
  }
  if (raw === 'small-scale' || raw === '小规模纳税人') {
    return { label: '小规模纳税人', isGeneral: false, isSmallScale: true, isUnverified: false }
  }
  if (raw === 'unknown' || raw === '待核实') {
    const factType = effectiveCompanyFacts(store)['entity.taxpayer_type']
    if (factType === 'general') return { label: '一般纳税人', isGeneral: true, isSmallScale: false, isUnverified: false }
    if (factType === 'small-scale' || factType === 'small_scale') {
      return { label: '小规模纳税人', isGeneral: false, isSmallScale: true, isUnverified: false }
    }
    return { label: '待核实', isGeneral: false, isSmallScale: false, isUnverified: true }
  }
  const factType = effectiveCompanyFacts(store)['entity.taxpayer_type']
  if (factType === 'general') {
    return { label: '一般纳税人', isGeneral: true, isSmallScale: false, isUnverified: false }
  }
  return { label: '小规模纳税人', isGeneral: false, isSmallScale: true, isUnverified: false }
}

/** 判断一张发票是否为增值税专用发票（不享受小规模 30 万/10 万普票免征）。 */
export function isSpecialVatInvoice(facts: Readonly<Record<string, unknown>>): boolean {
  const strOf = (k: string) => (typeof facts[k] === 'string' ? facts[k] : '')
  const raw = `${strOf('invoiceType')} ${strOf('invoiceKind')} ${strOf('invoice.type')} ${strOf('invoice.kind')} ${strOf('invoice.vat_type')}`
  if (/special|专票|专用发票/i.test(raw)) return true
  const lineItems = Array.isArray(facts.lineItems) ? facts.lineItems.join(' ') : ''
  return /增值税专用发票/.test(lineItems)
}

/**
 * 提取单张销项发票的不含税金额（整分 bigint，允许红字发票负值冲减）。
 * 同时兼容 camelCase (`amountExclTax`/`taxAmount`) 与 dot-case 事实键；缺省时回退 `totalCents - taxCents`。
 */
export function invoiceExclTaxCentsSigned(inv: InvoiceRecord): bigint {
  const strOf = (k: string) => (typeof inv.facts[k] === 'string' ? inv.facts[k] : undefined)
  const netRaw = strOf('amountExclTax') ?? strOf('invoice.net_amount') ?? strOf('invoice.amount_excluding_tax')
  if (netRaw) {
    const parsed = parseDecimalToCentsSafe(netRaw)
    if (parsed !== 0n) return parsed
  }
  const taxRaw = strOf('taxAmount') ?? strOf('invoice.tax_amount')
  const taxCents = taxRaw ? parseDecimalToCentsSafe(taxRaw) : 0n
  if (inv.totalCents !== null) {
    return inv.totalCents - taxCents
  }
  return 0n
}

export interface ProfitMetricsCents {
  readonly operatingRevenueCents: bigint
  readonly nonOperatingIncomeCents: bigint
  readonly totalRevenueCents: bigint
  readonly totalExpenseCents: bigint
  readonly incomeTaxCents: bigint
  readonly profitBeforeTaxCents: bigint
  readonly netProfitCents: bigint
}

/**
 * 纯账本利润多口径整分汇总（排除损益结转凭证）：
 * - `operatingRevenueCents`: 仅 `line.revenue`（增值税应税营业收入口径，不含营业外收入）
 * - `profitBeforeTaxCents`: 利润总额（`netProfitCents + incomeTaxCents`，企税预缴与小微 300 万判定唯一口径）
 * - `netProfitCents`: 净利润（税后）
 */
export function readProfitMetricsCents(
  store: BookStore,
  pack: AccountingPackPayload,
  fromPeriod: string,
  toPeriod: string,
): ProfitMetricsCents {
  const exclude = balanceTransferItems(pack).map(i => i.itemId)
  const net = new Map(store.movements(toPeriod, fromPeriod, exclude).map(m => [m.subjectCode, m.netDebitCents]))
  const normal = new Map(pack.catalogs[0]!.subjects.map(s => [s.subjectCode, s.normalBalance]))
  const byLine = new Map<string, bigint>()
  for (const line of pack.reportLines) {
    if (line.reportId !== PROFIT_REPORT) continue
    const cents = line.subjectCodes.reduce((sum, code) => {
      const value = net.get(code) ?? 0n
      return sum + (normal.get(code) === 'debit' ? value : -value)
    }, 0n)
    byLine.set(line.lineId, line.sign === 'negative' ? -cents : cents)
  }

  const revenueIds = readPackParameter(pack, 'headline.revenue.lines')?.split('|') ?? ['line.revenue']
  const expenseIds = readPackParameter(pack, 'headline.expense.lines')?.split('|') ?? []
  const sumLines = (ids: readonly string[]) => ids.reduce((s, id) => s + (byLine.get(id) ?? 0n), 0n)

  const operatingRevenueCents = byLine.get('line.revenue') ?? 0n
  const nonOperatingIncomeCents = byLine.get('line.non_operating_income') ?? 0n
  const totalRevenueCents = sumLines(revenueIds)
  const totalExpenseCents = sumLines(expenseIds)
  const incomeTaxCents = byLine.get('line.income_tax') ?? 0n
  const netProfitCents = totalRevenueCents - totalExpenseCents
  const profitBeforeTaxCents = netProfitCents + incomeTaxCents

  return {
    operatingRevenueCents,
    nonOperatingIncomeCents,
    totalRevenueCents,
    totalExpenseCents,
    incomeTaxCents,
    profitBeforeTaxCents,
    netProfitCents,
  }
}

/** 计算指定月份所在年度的 YTD 起始月份（兼容建账起账月与已确认的历史补账期）。 */
export function resolveYtdFromPeriod(store: BookStore, periodKey: string): string {
  const startOfYear = `${periodKey.slice(0, 4)}-01`
  const company = store.company()
  const takeover = company?.accountingStartMonth ?? startOfYear
  const covered = new Set(store.historicalPeriods())
  let ytdFrom = periodKey < takeover ? periodKey : startOfYear > takeover ? startOfYear : takeover
  while (ytdFrom > startOfYear && covered.has(previousPeriod(ytdFrom))) {
    ytdFrom = previousPeriod(ytdFrom)
  }
  return ytdFrom
}

/** 仅读取指定月份的营业收入（不含营业外收入，已钳位 >= 0n），用于增值税销售额口径。 */
export function readOperatingRevenueCents(
  store: BookStore,
  pack: AccountingPackPayload,
  periodKey: string,
): bigint {
  const company = store.company()
  if (!company) return 0n
  if (periodKey < company.accountingStartMonth && !store.historicalOpening(periodKey)) return 0n
  const { operatingRevenueCents } = readProfitMetricsCents(store, pack, periodKey, periodKey)
  return operatingRevenueCents > 0n ? operatingRevenueCents : 0n
}

export interface MonthVatSalesSummary {
  readonly month: string
  readonly effectiveTotalCents: bigint
  readonly ordinarySalesCents: bigint
  readonly specialSalesCents: bigint
}

/** 单月增值税销售额（不含税）：允许红票冲减，取「销项开票净额」与「账面营业收入」较大值并区分专票/普票与未开票。 */
export function readMonthVatSalesCents(
  store: BookStore,
  pack: AccountingPackPayload,
  periodKey: string,
): MonthVatSalesSummary {
  const r = monthRange(periodKey)
  const rev = readOperatingRevenueCents(store, pack, periodKey)
  const outInvs = store.invoices({ from: r.from, to: r.to, direction: 'output' })
  let invTotal = 0n
  let invSpec = 0n
  for (const inv of outInvs) {
    const excl = invoiceExclTaxCentsSigned(inv)
    invTotal += excl
    if (isSpecialVatInvoice(inv.facts)) invSpec += excl
  }
  const clampedInvTotal = invTotal > 0n ? invTotal : 0n
  const clampedSpec = invSpec > 0n ? invSpec : 0n
  const effectiveTotalCents = clampedInvTotal > rev ? clampedInvTotal : rev
  const specialSalesCents = clampedSpec > effectiveTotalCents ? effectiveTotalCents : clampedSpec
  const ordinarySalesCents = effectiveTotalCents - specialSalesCents
  return {
    month: periodKey,
    effectiveTotalCents,
    ordinarySalesCents,
    specialSalesCents,
  }
}

/** 按季汇总增值税销售额（同一口径供报税作战单与老板财税诊断共享）。 */
export function readQuarterVatSalesCents(
  store: BookStore,
  pack: AccountingPackPayload,
  periodKey: string,
) {
  const q = quarterOfMonth(periodKey)
  const months = q.months.map(m => readMonthVatSalesCents(store, pack, m))
  let totalCents = 0n
  let ordinaryCents = 0n
  let specialCents = 0n
  for (const m of months) {
    totalCents += m.effectiveTotalCents
    ordinaryCents += m.ordinarySalesCents
    specialCents += m.specialSalesCents
  }
  return {
    quarterKey: q.key,
    months,
    totalCents,
    ordinaryCents,
    specialCents,
  }
}
