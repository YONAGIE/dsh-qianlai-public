/**
 * 钱来张姐 · 老板工作汇报双 Tab 财税诊断与全年法定节奏引擎（1221 V2 适配版）。
 *
 * 铁律：
 * 1. 全量金额采用 bigint 整数分精确计算，严禁浮点数误差或编造假数据；
 * 2. 缺流水/缺工资时绝不造假分：五维雷达标 `pending: true`、中心显 `已核 X/5 维`，未导流水绝不展示「公私安全 ¥0 安全」；
 * 3. 30 万免税线采用提示口径：法定季度 ≤ 30 万（含本数）普票免征增值税（专票不免，计税基数含普票+专票+未开票收入），接近（≥80%）或达到 30 万触发高风险预警；
 * 4. 全年法定节奏按企业建账月、系统当年年份、已登记税种周期与已归档报税回执动态生成，严禁硬编码年份或省市；
 * 5. 守住 3 态底线：「待处理」「处理中 · 等税局结果」「已办结（有回执）」。
 */
import { formatCents, parseAmountToCents } from '@moneycome/fintax-core'

import { effectiveCompanyFacts } from './company-onboarding.js'
import { recordedFilingReceipts, registeredVatCadence, type RecordedFilingReceipt } from './deadlines.js'
import { payrollAndSocialEventKinds } from './pack-meta.js'
import type { LoadedPack } from './pack.js'
import { monthRange, todayInChina } from './period.js'
import { balanceTransferItems, readProfit } from './reports.js'
import type { BookStore } from './store.js'
import {
  buildTaxFilingBrief,
  NON_INVOICE_PERSONAL_LIMIT_NOTE,
  type TaxFilingBrief,
} from './tax-filing-guide.js'
import type { WorkbenchSnapshot } from './workbench.js'

export type DataCompleteness = 'full' | 'partial' | 'empty'

export type BriefingOverviewMode = 'profit' | 'loss' | 'expense-only' | 'invoice-only' | 'empty'

export interface BriefingBreakdownItem {
  readonly id: string
  readonly label: string
  readonly amountYuan: string
  readonly sharePct: string
  readonly tone: 'green' | 'blue' | 'amber' | 'coral' | 'neutral'
}

export interface BriefingCashCard {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly note: string
  readonly tone: 'ok' | 'warn' | 'neutral'
}

export interface BriefingQuarterMonthPoint {
  readonly month: string
  readonly label: string
  readonly amountYuan: string
  readonly pctOfMax: number
}

export interface BriefingTaxSavingItem {
  readonly id: string
  readonly title: string
  readonly savedYuan: string
  readonly basis: string
  readonly status: 'enjoyed' | 'zero' | 'estimated'
  readonly muted?: boolean
}

export interface BriefingRadarDimension {
  readonly id: 'compliance' | 'tax_opt' | 'invoice' | 'payroll' | 'privacy'
  readonly label: string
  readonly score: number | null
  readonly pending: boolean
  readonly deduct: number
  readonly summary: string
  readonly tip?: boolean
}

export interface BriefingRiskDefenseItem {
  readonly id: string
  readonly title: string
  readonly tone: 'ok' | 'warn' | 'danger' | 'neutral'
  readonly statusLabel: string
  readonly detail: string
}

export type ChecklistThreeState = 'pending' | 'in-progress' | 'completed'

export interface BriefingChecklistItem {
  readonly id: string
  readonly title: string
  readonly period: string
  readonly status: ChecklistThreeState
  readonly statusLabel: '待处理' | '处理中 · 等税局结果' | '已办结（有回执）'
  readonly detail: string
  readonly urgent: boolean
}

export interface WorkBriefingDiagnostics {
  readonly dataCompleteness: DataCompleteness
  readonly completenessLabel: string
  readonly dataSources: {
    readonly hasVouchers: boolean
    readonly hasStatements: boolean
    readonly hasPeriodStatements: boolean
    readonly hasInvoices: boolean
    readonly hasPayrollData: boolean
    readonly statementCoverageText: string
  }
  readonly overview: {
    readonly mode: BriefingOverviewMode
    readonly headline: string
    readonly note?: string
    readonly revenueYuan: string
    readonly expenseYuan: string
    readonly profitYuan: string
    readonly taxExclVatYuan: string
    readonly breakdown: readonly BriefingBreakdownItem[]
    readonly cashCards: readonly BriefingCashCard[]
  }
  readonly taxThresholds: {
    readonly isSmallScale: boolean
    readonly taxpayerIdentity: string
    readonly quarterVat: {
      readonly quarterKey: string
      readonly thresholdYuan: string
      readonly usedYuan: string
      readonly usedPct: number
      readonly remainingYuan: string
      readonly ordinarySalesYuan: string
      readonly specialSalesYuan: string
      readonly status: 'safe' | 'warn' | 'danger'
      readonly statusLabel: string
      readonly ruleNote: string
      readonly months: readonly BriefingQuarterMonthPoint[]
    }
    readonly rolling12m500w: {
      readonly windowLabel: string
      readonly thresholdYuan: string
      readonly usedYuan: string
      readonly usedPct: number
      readonly remainingYuan: string
      readonly status: 'safe' | 'warn' | 'danger'
      readonly statusLabel: string
    }
  }
  readonly taxSavings: {
    readonly totalEstimatedYuan: string
    readonly hasAnyItem: boolean
    readonly items: readonly BriefingTaxSavingItem[]
    readonly summaryNote: string
  }
  readonly healthRadar: {
    readonly evaluatedCount: number
    readonly totalCount: 5
    readonly overallScore: number | null
    readonly headline: string
    readonly pendingHint?: string
    readonly disclaimer: string
    readonly dimensions: readonly BriefingRadarDimension[]
  }
  readonly riskDefenses: {
    readonly taxAuthority: string
    readonly taxpayerIdentity: string
    readonly hotline: string
    readonly snapshotDate: string
    readonly items: readonly BriefingRiskDefenseItem[]
  }
  readonly checklist: {
    readonly items: readonly BriefingChecklistItem[]
  }
}

export type RhythmCellState =
  | 'before-start'
  | 'done-receipt'
  | 'done-auto'
  | 'due-now'
  | 'overdue'
  | 'planned'
  | 'na'

export interface RhythmCell {
  readonly month: number
  readonly state: RhythmCellState
  readonly symbol: string
  readonly label: string
  readonly detail: string
}

export interface RhythmRow {
  readonly id: string
  readonly freq: string
  readonly name: string
  readonly needMe: boolean
  readonly cells: readonly RhythmCell[]
}

export interface RhythmTier {
  readonly key: 'redline' | 'coop' | 'auto'
  readonly num: string
  readonly title: string
  readonly subtitle: string
  readonly rows: readonly RhythmRow[]
}

export interface WorkBriefingAnnualRhythm {
  readonly year: number
  readonly currentMonth: number
  readonly accountingStartMonth: string
  readonly headline: string
  readonly tiers: readonly RhythmTier[]
}

export const HEALTH_RADAR_DISCLAIMER =
  '本评分为钱来 AI 内部财税健康参考分，非税务机关官方纳税信用评级。'

const VAT_QUARTER_LIMIT_CENTS = 300_000_00n
const VAT_QUARTER_WARN_CENTS = 240_000_00n
const ROLLING_500W_LIMIT_CENTS = 5_000_000_00n
const ROLLING_500W_WARN_CENTS = 4_000_000_00n
const SMALL_MICRO_PROFIT_LIMIT_CENTS = 3_000_000_00n

function formatGroupedYuan(cents: bigint): string {
  const negative = cents < 0n
  const abs = negative ? -cents : cents
  const raw = formatCents(abs)
  const [intPart = '0', decPart = '00'] = raw.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}.${decPart}`
}

function parseDecimalToCents(raw: string): bigint {
  return parseAmountToCents(raw.replace(/[¥￥,\s]/g, '')) ?? 0n
}

function pctNum(part: bigint, total: bigint): number {
  if (total <= 0n || part <= 0n) return 0
  return Math.min(999, Math.round(Number((part * 1000n) / total) / 10))
}

function pctText(part: bigint, total: bigint): string {
  if (total <= 0n || part <= 0n) return '0.0%'
  const tenths = (part * 1000n + total / 2n) / total
  return `${(Number(tenths) / 10).toFixed(1)}%`
}

function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const total = y * 12 + (m - 1) + delta
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

function quarterInfo(month: string): { key: string; months: [string, string, string] } {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const q = Math.floor((m - 1) / 3) + 1
  const start = (q - 1) * 3 + 1
  return {
    key: `${y}-Q${q}`,
    months: [
      `${y}-${String(start).padStart(2, '0')}`,
      `${y}-${String(start + 1).padStart(2, '0')}`,
      `${y}-${String(start + 2).padStart(2, '0')}`,
    ],
  }
}

function isSpecialInvoice(facts: Readonly<Record<string, unknown>>): boolean {
  const rawType = typeof facts.invoiceType === 'string'
    ? facts.invoiceType
    : typeof facts.invoiceKind === 'string'
      ? facts.invoiceKind
      : ''
  if (/专票|专用发票|special/i.test(rawType)) return true
  const lineItems = Array.isArray(facts.lineItems) ? facts.lineItems.join(' ') : ''
  return /增值税专用发票/.test(lineItems)
}

function invoiceExclTaxCents(inv: { readonly totalCents: bigint | null; readonly facts: Readonly<Record<string, unknown>> }): bigint {
  const rawExcl = typeof inv.facts.amountExclTax === 'string' ? inv.facts.amountExclTax : undefined
  if (rawExcl) {
    const parsed = parseAmountToCents(rawExcl.replace(/[¥￥,\s]/g, ''))
    if (parsed !== undefined && parsed >= 0n) return parsed
  }
  const rawTax = typeof inv.facts.taxAmount === 'string' ? inv.facts.taxAmount : undefined
  if (inv.totalCents !== null && rawTax) {
    const tax = parseAmountToCents(rawTax.replace(/[¥￥,\s]/g, ''))
    if (tax !== undefined && inv.totalCents >= tax) return inv.totalCents - tax
  }
  return inv.totalCents !== null && inv.totalCents > 0n ? inv.totalCents : 0n
}

function readMonthRevenueCents(store: BookStore, pack: LoadedPack, periodKey: string): bigint {
  const profit = readProfit(store, pack, periodKey)
  if (!profit.accepted || !profit.month.totals) return 0n
  const c = parseDecimalToCents(profit.month.totals.revenue)
  return c > 0n ? c : 0n
}

function readPeriodLineSum(
  store: BookStore,
  pack: LoadedPack,
  periodKey: string,
  lineIds: readonly string[],
): bigint {
  const exclude = balanceTransferItems(pack.payload).map(i => i.itemId)
  const normal = new Map(pack.payload.catalogs[0]!.subjects.map(s => [s.subjectCode, s.normalBalance]))
  const moveMap = new Map(store.movements(periodKey, periodKey, exclude).map(m => [m.subjectCode, m.netDebitCents]))
  let total = 0n
  for (const line of pack.payload.reportLines) {
    if (line.reportId !== 'report.profit' || !lineIds.includes(line.lineId)) continue
    for (const code of line.subjectCodes) {
      const raw = moveMap.get(code) ?? 0n
      const signed = normal.get(code) === 'debit' ? raw : -raw
      const oriented = line.sign === 'negative' ? -signed : signed
      if (oriented > 0n) total += oriented
    }
  }
  return total
}

function hasReceiptFor(
  receipts: readonly RecordedFilingReceipt[],
  kind: string,
  periodKey: string,
): RecordedFilingReceipt | undefined {
  return receipts.find(r => r.kind === kind && r.periodKey === periodKey)
}

function payrollRowCountForPeriod(store: BookStore, periodKey: string): number {
  const latest = store.workEventsByOperation('local-work:payroll-draft')
    .find(e => e.request.periodKey === periodKey)
  if (!latest) return 0
  return Array.isArray(latest.result.rows) ? latest.result.rows.length : 0
}

function buildAnnualRhythm(
  store: BookStore,
  wb: WorkbenchSnapshot,
  filingBrief: TaxFilingBrief | undefined,
  receipts: readonly RecordedFilingReceipt[],
  now: Date,
): WorkBriefingAnnualRhythm {
  const businessDate = todayInChina(now)
  const year = Number(businessDate.slice(0, 4))
  const currentMonth = Number(businessDate.slice(5, 7))
  const company = store.company()!
  const startMonth = company.accountingStartMonth
  const vatCadence = registeredVatCadence(store, businessDate) ?? wb.company?.vatCadence ?? 'quarterly'
  const hasPayroll = wb.company?.hasPayroll !== false
  const locked = new Set(store.lockedPeriods())
  const posted = new Set(store.postedPeriods())
  const coverages = store.statementCoverage()

  const monthKeyOf = (m: number) => `${year}-${String(m).padStart(2, '0')}`
  const prevMonthKeyOf = (m: number) => addMonths(monthKeyOf(m), -1)
  const isBeforeStart = (m: number) => monthKeyOf(m) < startMonth
  const statementCovered = (ym: string) => {
    const r = monthRange(ym)
    return coverages.some(c => c.from <= r.to && c.to >= r.from)
  }

  const filingActionOf = (kind: string, periodKey: string) =>
    filingBrief?.actionItems.find(a => a.taxKind === kind && a.periodKey === periodKey)

  // 01 法定报税红线
  const vatRow: RhythmRow = {
    id: 'vat',
    freq: vatCadence === 'monthly' ? '每月' : '每季',
    name: vatCadence === 'monthly' ? '增值税及附加（月报）' : '增值税及附加（季报）',
    needMe: true,
    cells: Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1
      const isWindow = vatCadence === 'monthly' ? true : [1, 4, 7, 10].includes(m)
      if (!isWindow) {
        return { month: m, state: 'na', symbol: '—', label: '非季报征期', detail: `${m}月不是按季增值税申报窗口，本月无需办理。` }
      }
      const targetPeriod = vatCadence === 'monthly'
        ? prevMonthKeyOf(m)
        : (m === 1 ? `${year - 1}-Q4` : `${year}-Q${Math.floor((m - 1) / 3)}`)
      const targetLastMonth = vatCadence === 'monthly'
        ? targetPeriod
        : `${targetPeriod.slice(0, 4)}-${String(Number(targetPeriod.slice(-1)) * 3).padStart(2, '0')}`
      if (targetLastMonth < startMonth && m < currentMonth) {
        return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `所属期 ${targetPeriod} 早于本机起账月 ${startMonth}。` }
      }
      const receipt = hasReceiptFor(receipts, 'vat', targetPeriod)
      if (receipt) {
        return {
          month: m,
          state: 'done-receipt',
          symbol: '✓',
          label: '已办结（有回执）',
          detail: `${targetPeriod} 已留存申报回执「${receipt.name}」${receipt.date ? `（${receipt.date}）` : ''}。`,
        }
      }
      if (m === currentMonth) {
        const act = filingActionOf('vat', targetPeriod)
        const due = act?.dueDate ?? `${monthKeyOf(m)}-15`
        return {
          month: m,
          state: act?.urgency === 'overdue-unconfirmed' ? 'overdue' : 'due-now',
          symbol: '●',
          label: act?.urgency === 'overdue-unconfirmed' ? '逾期未确认' : '本月应报',
          detail: `${targetPeriod} 增值税及附加，常规截止 ${due}；报完后上传回执即可标已办结。`,
        }
      }
      if (m < currentMonth) {
        return {
          month: m,
          state: 'overdue',
          symbol: '!',
          label: '未见回执',
          detail: `${targetPeriod} 征期已过但本机未见申报回执，若已申报可补传回执归档。`,
        }
      }
      return {
        month: m,
        state: 'planned',
        symbol: '○',
        label: '计划申报',
        detail: `${m}月 15 日前办理 ${targetPeriod} 增值税及附加申报。`,
      }
    }),
  }

  const citQuarterRow: RhythmRow = {
    id: 'cit_quarter',
    freq: '每季',
    name: '企业所得税季度预缴',
    needMe: true,
    cells: Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1
      if (![1, 4, 7, 10].includes(m)) {
        return { month: m, state: 'na', symbol: '—', label: '非预缴月', detail: `${m}月非企业所得税季度预缴窗口。` }
      }
      const targetPeriod = m === 1 ? `${year - 1}-Q4` : `${year}-Q${Math.floor((m - 1) / 3)}`
      const targetLastMonth = `${targetPeriod.slice(0, 4)}-${String(Number(targetPeriod.slice(-1)) * 3).padStart(2, '0')}`
      if (targetLastMonth < startMonth && m < currentMonth) {
        return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `所属期 ${targetPeriod} 早于本机起账月 ${startMonth}。` }
      }
      const receipt = hasReceiptFor(receipts, 'income-prepayment', targetPeriod)
      if (receipt) {
        return { month: m, state: 'done-receipt', symbol: '✓', label: '已办结（有回执）', detail: `${targetPeriod} 已留存企税预缴回执「${receipt.name}」。` }
      }
      if (m === currentMonth) {
        const act = filingActionOf('income-prepayment', targetPeriod)
        return {
          month: m,
          state: act?.urgency === 'overdue-unconfirmed' ? 'overdue' : 'due-now',
          symbol: '●',
          label: act?.urgency === 'overdue-unconfirmed' ? '逾期未确认' : '本月应报',
          detail: `${targetPeriod} 企业所得税预缴，小微企业年应纳税所得额 ≤ 300 万享 5% 优惠税率。`,
        }
      }
      if (m < currentMonth) {
        return { month: m, state: 'overdue', symbol: '!', label: '未见回执', detail: `${targetPeriod} 企税预缴征期已过，本机未见回执记录。` }
      }
      return { month: m, state: 'planned', symbol: '○', label: '计划申报', detail: `${m}月 15 日前办理 ${targetPeriod} 企业所得税季度预缴。` }
    }),
  }

  const iitRow: RhythmRow | null = hasPayroll
    ? {
        id: 'iit_monthly',
        freq: '每月',
        name: '工资个人所得税扣缴',
        needMe: true,
        cells: Array.from({ length: 12 }, (_, idx) => {
          const m = idx + 1
          const targetPeriod = prevMonthKeyOf(m)
          if (targetPeriod < startMonth && m < currentMonth) {
            return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `${targetPeriod} 早于起账月 ${startMonth}。` }
          }
          const receipt = hasReceiptFor(receipts, 'payroll-withholding', targetPeriod)
          if (receipt) {
            return { month: m, state: 'done-receipt', symbol: '✓', label: '已办结（有回执）', detail: `${targetPeriod} 个税扣缴已留存回执「${receipt.name}」。` }
          }
          if (m === currentMonth) {
            const act = filingActionOf('payroll-withholding', targetPeriod)
            return {
              month: m,
              state: act?.urgency === 'overdue-unconfirmed' ? 'overdue' : 'due-now',
              symbol: '●',
              label: act?.urgency === 'overdue-unconfirmed' ? '逾期未确认' : '本月应报',
              detail: `每月 15 日前通过自然人电子税务局（扣缴端）申报 ${targetPeriod} 实发工资个税。`,
            }
          }
          if (m < currentMonth) {
            return { month: m, state: 'overdue', symbol: '!', label: '未见回执', detail: `${targetPeriod} 个税扣缴征期已过，本机未见回执记录。` }
          }
          return { month: m, state: 'planned', symbol: '○', label: '计划申报', detail: `${m}月 15 日前办理 ${targetPeriod} 工资个税扣缴申报。` }
        }),
      }
    : null

  const annualCitRow: RhythmRow = {
    id: 'cit_annual',
    freq: '每年',
    name: '企业所得税年度汇算清缴',
    needMe: true,
    cells: Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1
      const targetYear = String(year - 1)
      if (m < 1 || m > 5) {
        return { month: m, state: 'na', symbol: '—', label: '非汇算窗口', detail: '企业所得税年度汇算清缴窗口为次年 1 月至 5 月 31 日。' }
      }
      const receipt = hasReceiptFor(receipts, 'income-annual', targetYear)
      if (receipt) {
        return { month: m, state: 'done-receipt', symbol: '✓', label: '已办结（有回执）', detail: `${targetYear} 年度汇算清缴已归档回执「${receipt.name}」。` }
      }
      if (monthKeyOf(m) < startMonth) {
        return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `${monthKeyOf(m)} 早于本机起账月 ${startMonth}，历史年度汇算请以原账记录为准。` }
      }
      if (m === currentMonth) {
        return { month: m, state: 'due-now', symbol: '●', label: '可办窗口', detail: `${targetYear} 年度企业所得税汇算清缴，法定截止 ${year}-05-31。` }
      }
      if (m === 5 && currentMonth > 5) {
        return { month: m, state: 'overdue', symbol: '!', label: '未见回执', detail: `${targetYear} 年度汇算清缴截止日已过，本机未见回执记录。` }
      }
      return { month: m, state: 'planned', symbol: m === 5 ? '★' : '○', label: m === 5 ? '截止月' : '可办窗口', detail: `${year}-05-31 前完成 ${targetYear} 年度企业所得税汇算清缴。` }
    }),
  }

  const annualGsRow: RhythmRow = {
    id: 'annual_gs',
    freq: '每年',
    name: '工商企业年报（公示系统）',
    needMe: true,
    cells: Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1
      if (m > 6) {
        return { month: m, state: 'na', symbol: '—', label: '非年报窗口', detail: '工商企业年报窗口为每年 1 月 1 日至 6 月 30 日。' }
      }
      if (monthKeyOf(m) < startMonth) {
        return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `${monthKeyOf(m)} 早于本机起账月 ${startMonth}，历史工商年报请以公示系统为准。` }
      }
      if (m === currentMonth) {
        return { month: m, state: 'due-now', symbol: '●', label: '可办窗口', detail: `国家企业信用信息公示系统年度报告，法定截止 ${year}-06-30。` }
      }
      return { month: m, state: 'planned', symbol: m === 6 ? '★' : '○', label: m === 6 ? '截止月' : '可办窗口', detail: `${year}-06-30 前完成 ${year - 1} 年度工商年报。` }
    }),
  }

  // 02 常规配合
  const bankReconRow: RhythmRow = {
    id: 'bank_recon',
    freq: '每月',
    name: '对公银行流水核对',
    needMe: true,
    cells: Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1
      const ym = monthKeyOf(m)
      if (isBeforeStart(m)) return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `${ym} 早于本机起账月 ${startMonth}。` }
      if (statementCovered(ym)) {
        return { month: m, state: 'done-receipt', symbol: '✓', label: '已导流水', detail: `${ym} 已导入对公银行流水并纳入核对。` }
      }
      if (m === currentMonth) {
        return { month: m, state: 'due-now', symbol: '●', label: '待上传', detail: `月末或次月初把 ${ym} 对公银行对账单发给张姐自动核对。` }
      }
      if (m < currentMonth) {
        return { month: m, state: 'overdue', symbol: '!', label: '缺流水', detail: `${ym} 尚未导入对公银行流水，建议补传以便交叉查缺票。` }
      }
      return { month: m, state: 'planned', symbol: '○', label: '例行配合', detail: `每月例行上传 ${ym} 对公银行流水。` }
    }),
  }

  const payrollCoopRow: RhythmRow | null = hasPayroll
    ? {
        id: 'payroll_coop',
        freq: '每月',
        name: '工资表核对与社保增减员',
        needMe: true,
        cells: Array.from({ length: 12 }, (_, idx) => {
          const m = idx + 1
          const ym = monthKeyOf(m)
          if (isBeforeStart(m)) return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `${ym} 早于本机起账月 ${startMonth}。` }
          const count = payrollRowCountForPeriod(store, ym)
          if (count > 0) {
            return { month: m, state: 'done-receipt', symbol: '✓', label: '已核薪', detail: `${ym} 已核对 ${count} 人发薪明细。` }
          }
          if (m === currentMonth) {
            return { month: m, state: 'due-now', symbol: '●', label: '本月待核', detail: `发薪前把 ${ym} 工资表发给张姐核对个税与社保扣款。` }
          }
          return { month: m, state: 'planned', symbol: '○', label: '月度提醒', detail: `${ym} 例行发薪核对与社保增减员窗口。` }
        }),
      }
    : null

  // 03 张姐全托管
  const autoVoucherRow: RhythmRow = {
    id: 'auto_voucher',
    freq: '每月',
    name: '票据归类、制证与月末结账',
    needMe: false,
    cells: Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1
      const ym = monthKeyOf(m)
      if (isBeforeStart(m)) return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `${ym} 早于起账月 ${startMonth}。` }
      if (locked.has(ym)) {
        return { month: m, state: 'done-auto', symbol: '●', label: '已结账锁月', detail: `${ym} 已由张姐完成制证核对并结账锁定。` }
      }
      if (posted.has(ym)) {
        return { month: m, state: 'due-now', symbol: '◐', label: '持续记账中', detail: `${ym} 已有入账凭证，收齐月末资料后自动结账出表。` }
      }
      if (m <= currentMonth) {
        return { month: m, state: 'planned', symbol: '○', label: '待收齐票据', detail: `${ym} 收到发票或流水后张姐自动归类制证。` }
      }
      return { month: m, state: 'planned', symbol: '○', label: '自动托管', detail: `${ym} 自动执行票据归类、制证与月末结账。` }
    }),
  }

  const autoReportRow: RhythmRow = {
    id: 'auto_report',
    freq: '每月',
    name: '月度资产负债表 / 利润表生成',
    needMe: false,
    cells: Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1
      const ym = monthKeyOf(m)
      if (isBeforeStart(m)) return { month: m, state: 'before-start', symbol: '', label: '起账前', detail: `${ym} 早于起账月 ${startMonth}。` }
      const arts = store.reportArtifacts(ym, 'financial')
      if (arts.length > 0) {
        return { month: m, state: 'done-auto', symbol: '●', label: `已出 V${arts[0]!.version}`, detail: `${ym} 已生成财务报表（最新 V${arts[0]!.version}）。` }
      }
      if (m <= currentMonth) {
        return { month: m, state: 'planned', symbol: '○', label: '待生成', detail: `${ym} 业务收齐后自动生成资产负债表与利润表 XLSX。` }
      }
      return { month: m, state: 'planned', symbol: '○', label: '自动出表', detail: `${ym} 月末自动出具规范财务报表。` }
    }),
  }

  const tiers: RhythmTier[] = [
    {
      key: 'redline',
      num: '01',
      title: '法定报税红线',
      subtitle: '张姐算好参考底稿 · 到点您在官方税务端确认申报',
      rows: [vatRow, citQuarterRow, ...(iitRow ? [iitRow] : []), annualCitRow, annualGsRow],
    },
    {
      key: 'coop',
      num: '02',
      title: '常规配合',
      subtitle: '按月同步银行流水与发薪资料，其余交给张姐核平',
      rows: [bankReconRow, ...(payrollCoopRow ? [payrollCoopRow] : [])],
    },
    {
      key: 'auto',
      num: '03',
      title: '张姐全托管',
      subtitle: '收齐资料自动制证、出表、归档，老板零繁琐操作',
      rows: [autoVoucherRow, autoReportRow],
    },
  ]

  return {
    year,
    currentMonth,
    accountingStartMonth: startMonth,
    headline: `${year} 年动态办税与做账节奏（起账月 ${startMonth}，${vatCadence === 'monthly' ? '增值税按月' : '增值税按季'}${hasPayroll ? ' · 含月度工资个税' : ' · 暂不发薪'}）`,
    tiers,
  }
}

export function buildWorkBriefingDiagnosticsAndRhythm(params: {
  readonly store: BookStore
  readonly pack: LoadedPack
  readonly wb: WorkbenchSnapshot
  readonly activePeriod: string
  readonly revCents: bigint
  readonly expCents: bigint
  readonly netCents: bigint
  readonly directCostCents: bigint
  readonly receivableCents: bigint
  readonly now: Date
}): {
  readonly diagnostics: WorkBriefingDiagnostics
  readonly annualRhythm: WorkBriefingAnnualRhythm
} {
  const { store, pack, wb, activePeriod, revCents, expCents, netCents, directCostCents, receivableCents, now } = params
  const facts = effectiveCompanyFacts(store)
  const businessDate = todayInChina(now)
  const range = monthRange(activePeriod)
  const exclude = balanceTransferItems(pack.payload).map(i => i.itemId)

  const periodVouchers = store.vouchers({ periodKey: activePeriod }).filter(v => !v.voided && !exclude.includes(v.eventKind))
  const allPostedPeriods = store.postedPeriods()
  const hasAnyVouchers = periodVouchers.length > 0 || allPostedPeriods.length > 0
  const hasAnyStatements = store.hasStatementLines()
  const periodStatements = store.statementLines(range)
  const hasPeriodStatements = periodStatements.length > 0
  const periodInvoices = store.invoices({ from: range.from, to: range.to })
  const hasInvoices = periodInvoices.length > 0 || store.pendingInvoices().length > 0

  const hasPayrollCompany = wb.company?.hasPayroll !== false
  const payrollKindsMeta = payrollAndSocialEventKinds(pack.payload)
  const payrollKinds = new Set([
    ...payrollKindsMeta.payrollPaid,
    ...payrollKindsMeta.payrollAccrual,
    ...payrollKindsMeta.socialPaid,
    ...payrollKindsMeta.socialAccrual,
  ])
  const hasPeriodPayrollVouchers = periodVouchers.some(v => payrollKinds.has(v.eventKind))
  const payrollRowCount = payrollRowCountForPeriod(store, activePeriod)
  const hasPayrollData = hasPeriodPayrollVouchers || payrollRowCount > 0

  const coverages = store.statementCoverage()
  const latestCoverage = coverages[0]
  const statementCoverageText = hasPeriodStatements
    ? `${activePeriod} 已核对 ${periodStatements.length} 笔银行流水`
    : hasAnyStatements && latestCoverage
      ? `已有历史流水至 ${latestCoverage.to}，缺 ${activePeriod} 当月对公流水`
      : '尚未导入银行对账单流水'

  // 数据完备度（full / partial / empty）
  let dataCompleteness: DataCompleteness
  if (!hasAnyVouchers && !hasAnyStatements && !hasInvoices) {
    dataCompleteness = 'empty'
  } else if (hasPeriodStatements && periodVouchers.length > 0 && (!hasPayrollCompany || hasPayrollData)) {
    dataCompleteness = 'full'
  } else {
    dataCompleteness = 'partial'
  }
  const completenessLabel = dataCompleteness === 'full'
    ? '账本资料齐备 · 全维核验'
    : dataCompleteness === 'partial'
      ? '部分取数 · 已按实有资料核验'
      : '暂无业务数据 · 等待入账'

  // 01 经营与资金流向拆解（税费严格不含增值税：仅税金及附加 + 企业所得税）
  const taxExclVatCents = readPeriodLineSum(store, pack, activePeriod, ['line.tax_surcharge', 'line.income_tax'])
  const opexAndOtherCents = expCents > directCostCents + taxExclVatCents
    ? expCents - directCostCents - taxExclVatCents
    : 0n

  let overviewMode: BriefingOverviewMode
  if (revCents === 0n && expCents === 0n) {
    overviewMode = 'empty'
  } else if (revCents > 0n && expCents === 0n) {
    overviewMode = 'invoice-only'
  } else if (revCents === 0n && expCents > 0n) {
    overviewMode = 'expense-only'
  } else if (netCents < 0n) {
    overviewMode = 'loss'
  } else {
    overviewMode = 'profit'
  }

  const baseForShare = revCents > expCents ? revCents : expCents
  const breakdown: BriefingBreakdownItem[] = []
  if (directCostCents > 0n) {
    breakdown.push({
      id: 'direct_cost',
      label: '业务成本',
      amountYuan: formatGroupedYuan(directCostCents),
      sharePct: pctText(directCostCents, baseForShare),
      tone: 'amber',
    })
  }
  if (opexAndOtherCents > 0n) {
    breakdown.push({
      id: 'opex',
      label: '运营与人力费用',
      amountYuan: formatGroupedYuan(opexAndOtherCents),
      sharePct: pctText(opexAndOtherCents, baseForShare),
      tone: 'blue',
    })
  }
  if (taxExclVatCents > 0n) {
    breakdown.push({
      id: 'tax_excl_vat',
      label: '税费（不含增值税）',
      amountYuan: formatGroupedYuan(taxExclVatCents),
      sharePct: pctText(taxExclVatCents, baseForShare),
      tone: 'coral',
    })
  }
  if (netCents > 0n) {
    breakdown.push({
      id: 'net_profit',
      label: overviewMode === 'invoice-only' ? '暂估结余（未扣费用）' : '税后净利润',
      amountYuan: formatGroupedYuan(netCents),
      sharePct: pctText(netCents, baseForShare),
      tone: 'green',
    })
  }

  const overviewHeadline = overviewMode === 'empty'
    ? `${activePeriod} 暂未入账收支凭证，上传发票或银行流水即可自动核算。`
    : overviewMode === 'invoice-only'
      ? `本期仅录收入 ¥${formatGroupedYuan(revCents)}、尚无成本与费用记录（暂不代表真实净利）。`
      : overviewMode === 'expense-only'
        ? `本期已录支出 ¥${formatGroupedYuan(expCents)}，暂未录收入（补传销项发票或回款后自动核平）。`
        : overviewMode === 'loss'
          ? `本期支出高于营收，净亏损 ¥${formatGroupedYuan(-netCents)}，已自动切换为收支数字卡视图。`
          : `本期营收 ¥${formatGroupedYuan(revCents)}，扣减成本、费用与税费（不含增值税）后净利 ¥${formatGroupedYuan(netCents)}。`

  const overviewNote = overviewMode === 'invoice-only'
    ? (hasAnyStatements
        ? '当前已入账收入凭证，尚缺成本、费用或工资入账凭证，利润尚未核平。'
        : '当前仅见收入票据或收入凭证，尚未导入银行流水、费用发票与工资表，利润尚未核平。')
    : overviewMode === 'loss' || overviewMode === 'expense-only'
      ? '为避免亏损或零开票态造成流向图失真，此处以简洁收支数字卡如实呈现。'
      : '说明：利润口径中的「税费（不含增值税）」仅包含税金及附加与企业所得税，价外增值税不计入费用。'

  const personalAdvanceCents = parseDecimalToCents(wb.subpages.funds.personalAdvances?.totalRemaining ?? '0.00')
  const cashCards: BriefingCashCard[] = [
    {
      id: 'bank_balance',
      label: '对公银行余额',
      value: `¥${formatGroupedYuan(parseDecimalToCents(wb.subpages.funds.totalBalance))}`,
      note: hasAnyStatements
        ? `${wb.subpages.funds.accounts.length || 1} 个账户核算`
        : '暂按期初/账面核算（待补对账单）',
      tone: hasPeriodStatements ? 'ok' : 'neutral',
    },
    {
      id: 'receivable',
      label: '客户待收尾款',
      value: `¥${formatGroupedYuan(receivableCents)}`,
      note: receivableCents > 0n ? '请核对客户回款节奏' : '当前无大额挂账应收',
      tone: receivableCents > 0n ? 'warn' : 'ok',
    },
    {
      id: 'personal_advance',
      label: '老板垫付可还',
      value: `¥${formatGroupedYuan(personalAdvanceCents)}`,
      note: personalAdvanceCents > 0n ? '有合法凭证可从公户合规归还' : '当前无未还个人垫付',
      tone: 'neutral',
    },
  ]
  // 铁律：仅在真实导入过银行流水时才展示公私安全/股东往来快报，绝不在未导流水时伪造「¥0 安全」
  if (hasAnyStatements) {
    const shareholderUnexplained = periodStatements.filter(
      l => !l.voucherNo && l.signedCents < 0n && /(?:个人|股东|借款|私户|微信|支付宝)/.test(`${l.counterparty ?? ''} ${l.description ?? ''}`),
    )
    cashCards.push({
      id: 'shareholder_loan',
      label: '公私往来巡检',
      value: shareholderUnexplained.length > 0 ? `${shareholderUnexplained.length} 笔待核` : '已传流水暂未发现异常',
      note: hasPeriodStatements ? '基于已导入对公流水扫描' : `仅覆盖至 ${latestCoverage?.to ?? '历史期'}，本月待补流水`,
      tone: shareholderUnexplained.length > 0 ? 'warn' : 'ok',
    })
  }

  // 02 两条税务红线（季度 30 万 + 近 12 月 500 万）
  const taxpayerIdentity = wb.company?.taxpayerIdentity || (facts['entity.taxpayer_type'] === 'general' ? '一般纳税人' : '小规模纳税人')
  const isSmallScale = !/一般纳税人/.test(taxpayerIdentity)
  const qInfo = quarterInfo(activePeriod)
  let quarterTotalCents = 0n
  let quarterOrdinaryCents = 0n
  let quarterSpecialCents = 0n
  const qMonthValues: { month: string; label: string; cents: bigint }[] = []

  for (const m of qInfo.months) {
    const r = monthRange(m)
    const rev = readMonthRevenueCents(store, pack, m)
    const outInvs = store.invoices({ from: r.from, to: r.to, direction: 'output' })
    let invTotal = 0n
    let invSpec = 0n
    for (const inv of outInvs) {
      const excl = invoiceExclTaxCents(inv)
      invTotal += excl
      if (isSpecialInvoice(inv.facts)) invSpec += excl
    }
    const effectiveMonthSales = invTotal > rev ? invTotal : rev
    quarterTotalCents += effectiveMonthSales
    quarterSpecialCents += invSpec
    quarterOrdinaryCents += effectiveMonthSales > invSpec ? effectiveMonthSales - invSpec : 0n
    qMonthValues.push({ month: m, label: `${Number(m.slice(-2))}月`, cents: effectiveMonthSales })
  }
  const maxQMonth = qMonthValues.reduce((mx, x) => (x.cents > mx ? x.cents : mx), 0n)
  const qMonths: BriefingQuarterMonthPoint[] = qMonthValues.map(x => ({
    month: x.month,
    label: x.label,
    amountYuan: formatGroupedYuan(x.cents),
    pctOfMax: maxQMonth > 0n ? Math.max(x.cents > 0n ? 12 : 0, Math.round(Number((x.cents * 100n) / maxQMonth))) : 0,
  }))

  const qUsedPct = pctNum(quarterTotalCents, VAT_QUARTER_LIMIT_CENTS)
  const qRemainingCents = quarterTotalCents < VAT_QUARTER_LIMIT_CENTS ? VAT_QUARTER_LIMIT_CENTS - quarterTotalCents : 0n
  const qStatus: 'safe' | 'warn' | 'danger' = quarterTotalCents >= VAT_QUARTER_LIMIT_CENTS
    ? 'danger'
    : quarterTotalCents >= VAT_QUARTER_WARN_CENTS
      ? 'warn'
      : 'safe'
  const qStatusLabel = quarterTotalCents > VAT_QUARTER_LIMIT_CENTS
    ? '已超 30 万 · 全额计税'
    : quarterTotalCents === VAT_QUARTER_LIMIT_CENTS
      ? '正好触达 30 万临界 · 高风险预警'
      : quarterTotalCents >= VAT_QUARTER_WARN_CENTS
        ? '临近 30 万免征线 · 高风险预警'
        : '免税安全区间'
  const qRuleNote = !isSmallScale
    ? '当前登记为一般纳税人，不适用小规模 30 万免征口径，此处仅作季度营收汇总参考。'
    : quarterTotalCents > VAT_QUARTER_LIMIT_CENTS
      ? '计税基数含普票、专票及未开票收入；本季已超过 30 万免征线，将按规定全额计税（最终以电子税务局为准）。'
      : quarterTotalCents === VAT_QUARTER_LIMIT_CENTS
        ? '法定季度销售额 ≤ 30 万（含本数）普票免征、专票不免；当前正好触及 30 万临界点，再增任何收入即超线全额计税。'
        : '法定季度销售额 ≤ 30 万（含本数）普票免征增值税（专票不免，计税基数含普票+专票+未开票收入），接近或达到 30 万触发高风险预警。'

  // 近 12 个月 500 万红线
  let rolling12mCents = 0n
  const start12m = addMonths(activePeriod, -11)
  for (let i = 0; i < 12; i++) {
    const m = addMonths(start12m, i)
    const r = monthRange(m)
    const rev = readMonthRevenueCents(store, pack, m)
    const outInvs = store.invoices({ from: r.from, to: r.to, direction: 'output' })
    const invSum = outInvs.reduce((acc, inv) => acc + invoiceExclTaxCents(inv), 0n)
    rolling12mCents += invSum > rev ? invSum : rev
  }
  const r500Pct = pctNum(rolling12mCents, ROLLING_500W_LIMIT_CENTS)
  const r500Remaining = rolling12mCents < ROLLING_500W_LIMIT_CENTS ? ROLLING_500W_LIMIT_CENTS - rolling12mCents : 0n
  const r500Status: 'safe' | 'warn' | 'danger' = rolling12mCents >= ROLLING_500W_LIMIT_CENTS
    ? 'danger'
    : rolling12mCents >= ROLLING_500W_WARN_CENTS
      ? 'warn'
      : 'safe'
  const r500Label = !isSmallScale
    ? '已为一般纳税人'
    : r500Status === 'danger'
      ? '已达 500 万升一般人红线'
      : r500Status === 'warn'
        ? '临近 500 万红线 · 需关注'
        : '小规模空间充裕'

  // 法定减免测算卡（缺项自动隐藏并实时重算总额）
  const savingItems: BriefingTaxSavingItem[] = []
  let totalSavedCents = 0n
  if (isSmallScale && quarterTotalCents > 0n) {
    if (quarterTotalCents <= VAT_QUARTER_LIMIT_CENTS && quarterOrdinaryCents > 0n) {
      // 普票不含税额 × 1% 估算（严格排除专票）
      const vatSaved = (quarterOrdinaryCents * 1n + 50n) / 100n
      totalSavedCents += vatSaved
      savingItems.push({
        id: 'vat_30w',
        title: '季度增值税减免（小规模普票）',
        savedYuan: formatGroupedYuan(vatSaved),
        basis: quarterSpecialCents > 0n
          ? `按非专票口径 ¥${formatGroupedYuan(quarterOrdinaryCents)} × 1% 估算（已排除专票 ¥${formatGroupedYuan(quarterSpecialCents)}）`
          : `按本季普票/未开票口径 ¥${formatGroupedYuan(quarterOrdinaryCents)} × 1% 估算（专票不免）`,
        status: 'enjoyed',
      })
    } else if (quarterTotalCents > VAT_QUARTER_LIMIT_CENTS) {
      savingItems.push({
        id: 'vat_30w',
        title: '季度增值税减免（小规模普票）',
        savedYuan: '0.00',
        basis: '本季销售额已超 30 万免征线，不享受免征优惠',
        status: 'zero',
        muted: true,
      })
    }
  }

  if (hasAnyVouchers && (revCents > 0n || expCents > 0n)) {
    if (netCents > 0n && netCents <= SMALL_MICRO_PROFIT_LIMIT_CENTS) {
      // 小微企业 5% 对比法定 25% 基准税率减负估算 = 利润 × 20%
      const citSaved = (netCents * 20n + 50n) / 100n
      totalSavedCents += citSaved
      savingItems.push({
        id: 'cit_5pct',
        title: '小微企业所得税优惠（5% 档）',
        savedYuan: formatGroupedYuan(citSaved),
        basis: `本期账面利润 ¥${formatGroupedYuan(netCents)} 按 5% 较 25% 基准税率测算（以年度汇算为准）`,
        status: 'estimated',
      })
    } else if (netCents <= 0n) {
      savingItems.push({
        id: 'cit_5pct',
        title: '小微企业所得税优惠（5% 档）',
        savedYuan: '0.00',
        basis: '本期账面亏损或持平，暂无需预缴企业所得税',
        status: 'zero',
        muted: true,
      })
    }
  }

  if (payrollRowCount > 0) {
    if (payrollRowCount <= 30) {
      savingItems.push({
        id: 'disability_fund',
        title: '残保金小微免征（≤ 30 人）',
        savedYuan: '免征资格',
        basis: `按已核对工资表 ${payrollRowCount} 人估算，在职人数 ≤ 30 人暂免征收残保金`,
        status: 'enjoyed',
      })
    }
  }

  // 五维财税健康参考分（绝不造假分：缺流水/缺工资标 pending=true）
  const filingBrief = wb.subpages.reports.filingBrief ?? (() => {
    const b = buildTaxFilingBrief(store, pack, now)
    return b.accepted ? b : undefined
  })()
  const receipts = recordedFilingReceipts(store)
  const overdueTaxItems = wb.subpages.reports.taxItems.filter(t => t.status === 'overdue')
  const missingEvidenceEx = wb.subpages.progress.exceptions.filter(e => e.kind === 'evidence_missing')
  const unexplainedEx = wb.subpages.progress.exceptions.filter(e => e.kind === 'unexplained_transaction')

  const complianceDeduct = Math.min(40, overdueTaxItems.length * 15)
  const complianceDim: BriefingRadarDimension = {
    id: 'compliance',
    label: '合规信用',
    score: 100 - complianceDeduct,
    pending: false,
    deduct: complianceDeduct,
    summary: overdueTaxItems.length > 0
      ? `发现 ${overdueTaxItems.length} 项申报窗口已过但本机未见回执，请及时核实或补传回执归档。`
      : '当前已登记税种无未确认逾期项，账期与建档档案正常。',
  }

  const taxOptDeduct = qStatus === 'danger' && isSmallScale ? 10 : 0
  const taxOptDim: BriefingRadarDimension = {
    id: 'tax_opt',
    label: '税负优化',
    score: 100 - taxOptDeduct,
    pending: false,
    deduct: taxOptDeduct,
    tip: qStatus === 'warn' || r500Status === 'warn',
    summary: isSmallScale
      ? (qStatus === 'danger'
          ? `本季销售额 ¥${formatGroupedYuan(quarterTotalCents)} 已触及或超过 30 万免征线，建议关注开票节奏与进项成本票留存。`
          : `本季销售额 ¥${formatGroupedYuan(quarterTotalCents)} / 30 万，小微法定优惠条件已自动监测。`)
      : '一般纳税人进销项结构持续追踪，请确保采购专票按期取得。',
  }

  const invoiceDim: BriefingRadarDimension = !hasAnyStatements && periodVouchers.length === 0
    ? {
        id: 'invoice',
        label: '票据规范',
        score: null,
        pending: true,
        deduct: 0,
        summary: `尚未导入银行对账单与业务凭证，无法交叉核验是否存在缺票（零假分，上传资料后立即重评）。${NON_INVOICE_PERSONAL_LIMIT_NOTE}`,
      }
    : (() => {
        const deduct = Math.min(35, missingEvidenceEx.length * 10 + (hasPeriodStatements ? 0 : 5))
        return {
          id: 'invoice' as const,
          label: '票据规范',
          score: 100 - deduct,
          pending: false,
          deduct,
          summary: missingEvidenceEx.length > 0
            ? `有 ${missingEvidenceEx.length} 笔凭证待补齐发票/合同原件（${NON_INVOICE_PERSONAL_LIMIT_NOTE}）。`
            : hasPeriodStatements
              ? '本期已入账凭证与流水核对未发现明显缺票项。'
              : `已核对本期凭证，补传 ${activePeriod} 银行对账单后可进一步交叉排查公户缺票。`,
        }
      })()

  const payrollDim: BriefingRadarDimension = !hasPayrollCompany
    ? {
        id: 'payroll',
        label: '薪酬社保',
        score: 100,
        pending: false,
        deduct: 0,
        summary: '当前企业登记为暂不发薪，已自动免除月度算薪与社保核对；招人后随时开启。',
      }
    : !hasPayrollData
      ? {
          id: 'payroll',
          label: '薪酬社保',
          score: null,
          pending: true,
          deduct: 0,
          summary: `尚未录入 ${activePeriod} 工资表或薪酬计提，暂不评分（上传工资表后自动核对个税与社保）。`,
        }
      : {
          id: 'payroll',
          label: '薪酬社保',
          score: 100,
          pending: false,
          deduct: 0,
          summary: `${activePeriod} 薪酬/社保已入账${payrollRowCount > 0 ? `（已核 ${payrollRowCount} 人明细）` : ''}，请于次月 15 日前完成个税扣缴申报。`,
        }

  const privacyDim: BriefingRadarDimension = !hasAnyStatements
    ? {
        id: 'privacy',
        label: '公私安全',
        score: null,
        pending: true,
        deduct: 0,
        summary: '尚未导入对公银行流水，无法扫描公转私与股东往来风险（绝不伪造满分，导入流水后自动核验）。',
      }
    : (() => {
        const deduct = Math.min(30, unexplainedEx.length * 10)
        return {
          id: 'privacy' as const,
          label: '公私安全',
          score: 100 - deduct,
          pending: false,
          deduct,
          summary: unexplainedEx.length > 0
            ? `有 ${unexplainedEx.length} 笔银行流水待确认用途，请尽快说明以防范公私混同风险。`
            : `已导入对公流水暂未发现异常公私混同；个人垫付余额 ¥${formatGroupedYuan(personalAdvanceCents)} 已独立挂账管理。`,
        }
      })()

  const dimensions: readonly BriefingRadarDimension[] = [complianceDim, taxOptDim, invoiceDim, payrollDim, privacyDim]
  const evaluatedDims = dimensions.filter(d => !d.pending && d.score !== null)
  const evaluatedCount = evaluatedDims.length
  const overallScore = evaluatedCount === 5
    ? Math.round(evaluatedDims.reduce((sum, d) => sum + (d.score ?? 0), 0) / 5)
    : null
  const radarHeadline = overallScore !== null
    ? (overallScore >= 95 ? `5 维全核 · ${overallScore} 分（较健康）` : `5 维全核 · ${overallScore} 分（有待补强项）`)
    : `已核 ${evaluatedCount}/5 维`
  const pendingHint = overallScore === null
    ? '补齐银行流水与工资资料后解锁全 5 维参考分'
    : undefined

  // 03 税务情况预警（严格 3 条只读防线）
  const taxAuthority = wb.company?.taxAuthority || '主管税务机关（见建档资料）'
  const defenseItems: BriefingRiskDefenseItem[] = [
    {
      id: 'threshold_line',
      title: '小规模 30 万 / 500 万红线防线',
      tone: qStatus === 'danger' || r500Status === 'danger' ? 'danger' : qStatus === 'warn' || r500Status === 'warn' ? 'warn' : 'ok',
      statusLabel: qStatusLabel,
      detail: `${qInfo.key} 销售额 ¥${formatGroupedYuan(quarterTotalCents)}（30 万线 ${qUsedPct}%），近 12 月累计 ¥${formatGroupedYuan(rolling12mCents)}（500 万线 ${r500Pct}%）。`,
    },
    {
      id: 'public_private',
      title: '公私往来与股东借款防线',
      tone: !hasAnyStatements ? 'neutral' : unexplainedEx.length > 0 ? 'warn' : 'ok',
      statusLabel: !hasAnyStatements ? '待导流水核验' : unexplainedEx.length > 0 ? `${unexplainedEx.length} 笔待核用途` : '已传流水暂未发现异常',
      detail: !hasAnyStatements
        ? '当前未导入对公银行流水，系统暂未扫描公转私或股东跨年借款风险，导入流水后自动核验。'
        : `已核对银行对账单；个人合法垫付余额 ¥${formatGroupedYuan(personalAdvanceCents)} 独立核算，不混淆对公资金。`,
    },
    {
      id: 'invoice_payroll',
      title: '缺票成本与个税社保防线',
      tone: missingEvidenceEx.length > 0 ? 'warn' : 'ok',
      statusLabel: missingEvidenceEx.length > 0 ? `缺凭据 ${missingEvidenceEx.length} 笔` : '当前正常',
      detail: missingEvidenceEx.length > 0
        ? `本期有 ${missingEvidenceEx.length} 笔支出缺合规发票/合同。${NON_INVOICE_PERSONAL_LIMIT_NOTE}`
        : `当前未见未补齐的缺票凭证。提示：${NON_INVOICE_PERSONAL_LIMIT_NOTE}`,
    },
  ]

  // 04 张姐日常工作清单（守住 3 态底线：待处理 / 处理中 · 等税局结果 / 已办结（有回执））
  const checklistItems: BriefingChecklistItem[] = []
  if (filingBrief) {
    for (const act of filingBrief.actionItems) {
      const inProgress = act.officialCheck?.status === 'unknown'
      checklistItems.push({
        id: `tax-${act.taxKind}-${act.periodKey}`,
        title: `${act.title}（${act.periodKey}）`,
        period: act.dueDate,
        status: inProgress ? 'in-progress' : 'pending',
        statusLabel: inProgress ? '处理中 · 等税局结果' : '待处理',
        detail: `${act.readinessLabel} · ${act.urgencyLabel}，请在${act.portalName}核对申报后上传回执。`,
        urgent: act.urgency === 'overdue-unconfirmed' || act.urgency === 'due-soon',
      })
    }
    for (const filed of filingBrief.filedItems.slice(0, 4)) {
      checklistItems.push({
        id: `filed-${filed.taxKind}-${filed.periodKey}`,
        title: `${filed.title}（${filed.periodKey}）`,
        period: filed.filedDate || filed.periodKey,
        status: 'completed',
        statusLabel: '已办结（有回执）',
        detail: `已归档回执「${filed.receiptName}」，系统已自动停止重复催报。`,
        urgent: false,
      })
    }
  }
  for (const ex of wb.subpages.progress.exceptions.slice(0, 4)) {
    checklistItems.push({
      id: `ex-${ex.id}`,
      title: ex.title,
      period: activePeriod,
      status: 'pending',
      statusLabel: '待处理',
      detail: ex.detail,
      urgent: ex.kind === 'evidence_missing' || ex.kind === 'report-stale' || ex.kind === 'unexplained_transaction',
    })
  }

  const diagnostics: WorkBriefingDiagnostics = {
    dataCompleteness,
    completenessLabel,
    dataSources: {
      hasVouchers: hasAnyVouchers,
      hasStatements: hasAnyStatements,
      hasPeriodStatements,
      hasInvoices,
      hasPayrollData,
      statementCoverageText,
    },
    overview: {
      mode: overviewMode,
      headline: overviewHeadline,
      ...(overviewNote ? { note: overviewNote } : {}),
      revenueYuan: formatGroupedYuan(revCents),
      expenseYuan: formatGroupedYuan(expCents),
      profitYuan: formatGroupedYuan(netCents),
      taxExclVatYuan: formatGroupedYuan(taxExclVatCents),
      breakdown,
      cashCards,
    },
    taxThresholds: {
      isSmallScale,
      taxpayerIdentity,
      quarterVat: {
        quarterKey: qInfo.key,
        thresholdYuan: '300,000.00',
        usedYuan: formatGroupedYuan(quarterTotalCents),
        usedPct: qUsedPct,
        remainingYuan: formatGroupedYuan(qRemainingCents),
        ordinarySalesYuan: formatGroupedYuan(quarterOrdinaryCents),
        specialSalesYuan: formatGroupedYuan(quarterSpecialCents),
        status: qStatus,
        statusLabel: qStatusLabel,
        ruleNote: qRuleNote,
        months: qMonths,
      },
      rolling12m500w: {
        windowLabel: `${start12m} 至 ${activePeriod}`,
        thresholdYuan: '5,000,000.00',
        usedYuan: formatGroupedYuan(rolling12mCents),
        usedPct: r500Pct,
        remainingYuan: formatGroupedYuan(r500Remaining),
        status: r500Status,
        statusLabel: r500Label,
      },
    },
    taxSavings: {
      totalEstimatedYuan: formatGroupedYuan(totalSavedCents),
      hasAnyItem: savingItems.length > 0,
      items: savingItems,
      summaryNote: savingItems.length > 0
        ? '以上为基于当前已入账数据与法定小微/小规模优惠口径的参考测算，实际应纳税额以电子税务局核算为准。'
        : '补传开票与成本费用资料后，系统将自动按法定优惠口径为您测算可享减免额。',
    },
    healthRadar: {
      evaluatedCount,
      totalCount: 5,
      overallScore,
      headline: radarHeadline,
      ...(pendingHint ? { pendingHint } : {}),
      disclaimer: HEALTH_RADAR_DISCLAIMER,
      dimensions,
    },
    riskDefenses: {
      taxAuthority,
      taxpayerIdentity,
      hotline: '12366',
      snapshotDate: businessDate,
      items: defenseItems,
    },
    checklist: {
      items: checklistItems.slice(0, 8),
    },
  }

  const annualRhythm = buildAnnualRhythm(store, wb, filingBrief, receipts, now)

  return { diagnostics, annualRhythm }
}
