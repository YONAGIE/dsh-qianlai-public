export const PERIOD_KEY = /^\d{4}-(0[1-9]|1[0-2])$/

export type Refusal = { readonly accepted: false; readonly code: string; readonly message: string; readonly details?: unknown }

export const refuse = (code: string, message: string, details?: unknown): Refusal =>
  details === undefined ? { accepted: false, code, message } : { accepted: false, code, message, details }

/** `YYYY-MM-DD` 且是日历上真有的一天。 */
export function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
}

/** 某月的第一天与最后一天。 */
export function monthRange(periodKey: string): { from: string; to: string } {
  const [year, month] = periodKey.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { from: `${periodKey}-01`, to: `${periodKey}-${String(last).padStart(2, '0')}` }
}

export function previousPeriod(periodKey: string): string {
  const [year, month] = periodKey.split('-').map(Number) as [number, number]
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`
}

export function nextPeriod(periodKey: string): string {
  const [year, month] = periodKey.split('-').map(Number) as [number, number]
  return month === 12 ? String(year + 1).padStart(4, '0') + '-01'
    : periodKey.slice(0, 5) + String(month + 1).padStart(2, '0')
}

/** 对 YYYY-MM 加减指定月数。 */
export function addMonths(periodKey: string, delta: number): string {
  const [year, month] = periodKey.split('-').map(Number) as [number, number]
  const total = year * 12 + (month - 1) + delta
  const nextYear = Math.floor(total / 12)
  const nextMonth = ((total % 12) + 12) % 12 + 1
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`
}

/** 两个 YYYY-MM 之间相差的月数（to - from）。 */
export function monthsBetween(fromPeriod: string, toPeriod: string): number {
  const [fy, fm] = fromPeriod.split('-').map(Number) as [number, number]
  const [ty, tm] = toPeriod.split('-').map(Number) as [number, number]
  return (ty - fy) * 12 + (tm - fm)
}

/** 两个 YYYY-MM-DD 之间相差的自然日数（toDate - fromDate）。 */
export function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`)
  const b = Date.parse(`${toDate}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

/** 某月份所属季度编号（YYYY-Q1..Q4）及该季三个月份 YYYY-MM。 */
export function quarterOfMonth(periodKey: string): {
  readonly key: string
  readonly year: number
  readonly quarter: 1 | 2 | 3 | 4
  readonly months: readonly [string, string, string]
} {
  const [year, month] = periodKey.split('-').map(Number) as [number, number]
  const quarter = (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4
  const startMonth = (quarter - 1) * 3 + 1
  const pad = (m: number) => `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}`
  return {
    key: `${year}-Q${quarter}`,
    year,
    quarter,
    months: [pad(startMonth), pad(startMonth + 1), pad(startMonth + 2)],
  }
}

/** YYYY-MM -> 中文月份标题（如 2026年11月）。 */
export function formatPeriodCn(periodKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(periodKey)
  if (!match) return periodKey
  return `${match[1]}年${Number(match[2])}月`
}

/** 记账按固定东八区（UTC+8，无夏令时）算日子：`now` 在北京时间是哪一天，YYYY-MM-DD。 */
export function todayInChina(now: Date): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10)
}
