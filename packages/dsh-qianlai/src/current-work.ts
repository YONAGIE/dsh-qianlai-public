import { readFileSync } from 'node:fs'

import { parseAmountToCents } from '@moneycome/fintax-core'

import { evidenceRoleName } from './closing.js'
import { onboardingBookStatus } from './company-onboarding.js'
import { dueSoon, TAX_WORK_EVENT } from './deadlines.js'
import { missingEvidenceRoles } from './entries.js'
import type { LoadedPack } from './pack.js'
import { todayInChina } from './period.js'
import { previewReport } from './report-export.js'
import type { BookStore } from './store.js'
import { taxWork } from './tax-work.js'

const metadata = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

function nextMonthKey(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

function payrollReceiptPending(store: BookStore, month: string): boolean {
  const draft = store.workEventsByOperation('local-work:payroll-draft').find(event => event.request.periodKey === month)
  if (!Array.isArray(draft?.result.rows)) return false
  const paidByEmployee = new Map<string, bigint>()
  for (const payment of store.workEventsByOperation('local-work:payroll-payment')) {
    const { employeeId, amount } = payment.result
    if (payment.request.periodKey !== month || typeof employeeId !== 'string' || typeof amount !== 'string') continue
    const cents = parseAmountToCents(amount)
    if (cents !== undefined) paidByEmployee.set(employeeId, (paidByEmployee.get(employeeId) ?? 0n) + cents)
  }
  return draft.result.rows.some(row => {
    if (!row || typeof row.employeeId !== 'string' || typeof row.net !== 'string') return false
    const expected = parseAmountToCents(row.net)
    return expected !== undefined && expected > (paidByEmployee.get(row.employeeId) ?? 0n)
  })
}

/** 扫描账本起账月到当月所有未锁账期间，找出最早一个存在未核对付款的工资草稿月份。 */
export function pendingPayrollPeriod(store: BookStore, todayMonth: string): string | undefined {
  const company = store.company()
  if (!company) return undefined
  const locked = new Set(store.lockedPeriods())
  let cursor = company.accountingStartMonth
  let guard = 0
  while (cursor <= todayMonth && guard++ < 60) {
    if (!locked.has(cursor) && payrollReceiptPending(store, cursor)) return cursor
    cursor = nextMonthKey(cursor)
  }
  return undefined
}

/** 检测未锁账期间已生成的最新月度财务报表是否因新增/修改凭证而过期，需重算生成新版。 */
export function staleFinancialReport(store: BookStore, pack: LoadedPack, now: Date): { period: string; version: number; nextVersion: number } | undefined {
  const locked = new Set(store.lockedPeriods())
  const candidates = [...new Set(store.postedPeriods())].filter(p => !locked.has(p)).sort().reverse()
  for (const period of candidates) {
    const latest = store.reportArtifacts(period, 'financial')[0]
    if (!latest) continue
    const preview = previewReport(store, pack, period, 'financial', now)
    if (preview.accepted && preview.fingerprint !== latest.fingerprint) {
      return { period, version: latest.version, nextVersion: latest.version + 1 }
    }
  }
  return undefined
}

/** 检测已核对过的本地税务准备资料是否因账务变动变为 needs-review。 */
export function pendingTaxReview(store: BookStore, pack: LoadedPack, now: Date): { kind: string; title: string; period: string } | undefined {
  const seen = new Set<string>()
  for (const event of store.workEventsByOperation(TAX_WORK_EVENT)) {
    if (event.request.action !== 'review') continue
    const kind = typeof event.request.kind === 'string' ? event.request.kind : ''
    const periodKey = typeof event.request.periodKey === 'string' ? event.request.periodKey : ''
    if (!kind || !periodKey) continue
    const key = `${kind}|${periodKey}`
    if (seen.has(key)) continue
    seen.add(key)
    const status = taxWork(store, pack, { action: 'status', kind, periodKey }, now)
    if (status.accepted && status.reviewStatus === 'needs-review') {
      return { kind, title: String(status.title ?? '税务资料'), period: periodKey }
    }
  }
  return undefined
}

export function currentWork(store: BookStore, pack: LoadedPack, now: Date) {
  const company = store.company()
  const identity = { company: company?.name ?? null, version: metadata.version, scope: 'current-local-book' as const }
  const date = todayInChina(now)
  const currentMonth = date.slice(0, 7)
  if (!company || company.isSample) return { date, identity, reminders: [],
    nextAction: { kind: 'onboarding' as const, message: '可以开始企业建档。' } }
  if (company.accountingStartMonth > currentMonth) return { date, identity, reminders: [],
    nextAction: { kind: 'scheduled-start' as const, message: '已约定从 ' + company.accountingStartMonth + ' 开始记账。' } }

  const reminders = dueSoon(store, pack, now)
  const onboarding = onboardingBookStatus(store)
  if (onboarding?.completed === false) return { date, identity, reminders: [],
    nextAction: { kind: 'onboarding' as const, message: onboarding.guidance } }
  if (!store.openingBalancesSetAt()) return { date, identity, reminders: [],
    nextAction: { kind: 'opening' as const, message: onboarding?.completed ? onboarding.guidance : '请核对起账月初的余额。' } }

  // 1. 已逾期期限始终优先提醒。
  const overdue = reminders.find(item => item.daysLeft < 0)
  if (overdue) return { date, identity, reminders, nextAction: {
    kind: 'deadline' as const, message: overdue.label, period: overdue.period, source: overdue.source,
  } }

  // 2. 具体待补材料（如缺合同/缺票）优先于尚未逾期的普通截止提醒（跳过已结账月份或已补齐/作废凭证的僵尸待办）。
  const lockedSet = new Set(store.lockedPeriods())
  const unresolved = store.pendingWorkMatters().find(matter => {
    if (matter.missing.length === 0) return false
    if (matter.period && (matter.period > currentMonth || lockedSet.has(matter.period))) return false
    const refNo = matter.voucherNo ?? matter.title.match(/PZ-\d{6}-\d{3,}/)?.[0]
    if (refNo) {
      const [voucher] = store.vouchers({ voucherNo: refNo })
      if (voucher && (voucher.voided || missingEvidenceRoles(voucher.requiredRoles, voucher.evidenceRoles, voucher.facts, voucher.eventKind).length === 0)) return false
    }
    return true
  })
  if (unresolved) return { date, identity, reminders, nextAction: {
    kind: 'material' as const, matterId: unresolved.id, message: '请补「' + unresolved.title + '」的' + evidenceRoleName(unresolved.missing[0]!) + '。',
  } }

  // 3. 已生成月报因补录凭证/漏票已过时，提示重算生成新版（如 V2）。
  const stale = staleFinancialReport(store, pack, now)
  if (stale) return { date, identity, reminders, nextAction: {
    kind: 'report-stale' as const,
    period: stale.period,
    version: stale.version,
    nextVersion: stale.nextVersion,
    message: `${stale.period} 账务有新变动，第 ${stale.version} 版财务报表已过期，请重算生成第 ${stale.nextVersion} 版。`,
  } }

  // 4. 扫描最早未结月份至今的待核对工资（严守隐私，不透出员工姓名和具体金额）。
  const payrollPeriod = pendingPayrollPeriod(store, currentMonth)
  if (payrollPeriod) return { date, identity, reminders, nextAction: {
    kind: 'payroll' as const, period: payrollPeriod, message: '这期工资还有付款情况待核对。已付款的部分可以直接发回单。',
  } }

  // 5. 已核对的税务准备资料因报表变化需复核。
  const taxReview = pendingTaxReview(store, pack, now)
  if (taxReview) return { date, identity, reminders, nextAction: {
    kind: 'tax-review' as const, period: taxReview.period,
    message: `${taxReview.period} ${taxReview.title}因账务变动需要重新核对本地准备资料。`,
  } }

  // 6. 其余未逾期但 3 天内将到期的结账或报税提醒。
  const due = reminders[0]
  if (due) return { date, identity, reminders, nextAction: {
    kind: 'deadline' as const, message: due.label, period: due.period, source: due.source,
  } }

  return { date, identity, reminders, nextAction: {
    kind: 'ready' as const, message: '当前没有要您处理的待补事项。收到新的发票、流水或工资资料后，我会接着办。',
  } }
}
