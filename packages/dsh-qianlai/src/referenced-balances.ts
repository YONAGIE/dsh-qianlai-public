import {
  formatCents,
  parseAmountToCents,
  type AccountingPackPayload,
  type AccountingPackRule,
} from '@moneycome/fintax-core'

import { PERIOD_KEY, refuse, type Refusal } from './period.js'
import type { ActiveVoucherWithFacts, BookStore } from './store.js'

export type ReferencedBalanceSpec = NonNullable<
  Extract<AccountingPackRule, { referencedBalance?: unknown }>['referencedBalance']
>

export interface ReferencedBalanceItem {
  readonly sourceEvent: string
  readonly aliases: readonly string[]
  readonly kind: 'voucher' | 'opening'
  readonly periodKey: string
  readonly date: string
  readonly summary: string
  readonly subjectCode: string
  readonly consumptionSubjectCode: string
  readonly originalCents: bigint
  readonly residualCents: bigint
  readonly consumedCents: bigint
  /** 仅针对期初项：不含期初备抵科目（如期初 1602 累计折旧），纯粹由后续正式凭证累计消耗的金额。 */
  readonly voucherConsumedCents?: bigint
  readonly remainingCents: bigint
  readonly sourceFacts: Readonly<Record<string, string>>
}

function addMonths(periodKey: string, offset: number): string {
  const [y, m] = periodKey.split('-').map(Number) as [number, number]
  const total = y * 12 + (m - 1) + offset
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

function monthsBetween(startPeriod: string, targetPeriod: string): number {
  const [sy, sm] = startPeriod.split('-').map(Number) as [number, number]
  const [ty, tm] = targetPeriod.split('-').map(Number) as [number, number]
  return (ty - sy) * 12 + (tm - sm)
}

/** 整数分直线法月均摊销/折旧（四舍五入到分，最后一期自动消化尾差使总额严丝合缝）。 */
function computeScheduledCents(
  depreciableCents: bigint,
  remainingCents: bigint,
  months: number,
  periodIndex: number,
): bigint {
  if (periodIndex >= months - 1) return remainingCents
  const m = BigInt(months)
  const monthly = (depreciableCents * 2n + m) / (m * 2n)
  return monthly > remainingCents ? remainingCents : monthly
}

function legCents(voucher: ActiveVoucherWithFacts, subjectCode: string, direction: 'debit' | 'credit'): bigint {
  return voucher.legs
    .filter(leg => leg.subjectCode === subjectCode && leg.direction === direction)
    .reduce((sum, leg) => sum + leg.amountCents, 0n)
}

function nonReversedVouchers(store: BookStore): ActiveVoucherWithFacts[] {
  const active = store.activeVouchersWithFacts()
  const reversedNos = new Set(
    active
      .map(v => v.facts['correction.reverses'])
      .filter((no): no is string => typeof no === 'string' && no.length > 0),
  )
  return active.filter(v => !reversedNos.has(v.voucherNo))
}

function matchesSourceFacts(
  voucherFacts: Readonly<Record<string, string>>,
  requiredFacts: ReferencedBalanceSpec['sourceFacts'],
): boolean {
  if (!requiredFacts?.length) return true
  return requiredFacts.every(req => voucherFacts[req.factKey] === req.equals)
}

/**
 * 推导任意余额引用规则（固定资产折旧、预付摊销、暂估费用结算、小规模免征增值税结转等）的剩余可核销/可计提台账。
 * 全程纯整数分只读推导，作废或冲销后续凭证后余额自动恢复。
 */
export function readReferencedBalances(
  store: BookStore,
  spec: ReferencedBalanceSpec,
  options?: { readonly periodKey?: string; readonly historicalPeriod?: string },
): ReferencedBalanceItem[] {
  const company = store.company()
  if (!company || company.isSample) return []

  const vouchers = nonReversedVouchers(store)
  const cutoffPeriod = options?.historicalPeriod ?? options?.periodKey
  const sourceRuleSet = new Set(spec.sourceRuleIds)
  const consumptionSubject = spec.consumptionSubjectCode ?? spec.subjectCode
  const consumptionDirection: 'debit' | 'credit' = spec.sourceDirection === 'debit' ? 'credit' : 'debit'
  const openingKey = `opening:${spec.subjectCode}`

  const consumerVouchers = vouchers.filter(v => {
    if (cutoffPeriod && v.periodKey > cutoffPeriod) return false
    const src = v.facts[spec.sourceEventFactKey]
    return typeof src === 'string' && src.length > 0 && legCents(v, consumptionSubject, consumptionDirection) > 0n
  })

  const sumConsumed = (keys: readonly string[], periodFilter?: (pk: string) => boolean): bigint => {
    const keySet = new Set(keys)
    return consumerVouchers
      .filter(v => keySet.has(v.facts[spec.sourceEventFactKey] ?? '') && (!periodFilter || periodFilter(v.periodKey)))
      .reduce((sum, v) => sum + legCents(v, consumptionSubject, consumptionDirection), 0n)
  }

  const items: ReferencedBalanceItem[] = []

  // 1. 期初或历史补账期初余额
  const useHistorical = options?.historicalPeriod !== undefined
    ? options.historicalPeriod
    : (options?.periodKey && options.periodKey < company.accountingStartMonth ? options.periodKey : undefined)

  const openingRows = useHistorical
    ? (store.historicalOpening(useHistorical) ?? [])
    : (store.openingBalancesSetAt() !== undefined ? store.openingBalances() : [])

  if (openingRows.length > 0) {
    const row = openingRows.find(r => r.subjectCode === spec.subjectCode)
    const originalCents = row ? (spec.sourceDirection === 'debit' ? row.netDebitCents : -row.netDebitCents) : 0n
    if (originalCents > 0n) {
      const openingPeriod = useHistorical ?? company.accountingStartMonth
      const scopedKey = `opening:${openingPeriod}:${spec.subjectCode}`
      const keys = useHistorical ? [scopedKey, openingKey] : [openingKey, scopedKey]
      const periodFilter = useHistorical
        ? (pk: string) => pk === useHistorical
        : (pk: string) => pk >= company.accountingStartMonth

      // 对固定资产期初余额（1601），同时扣减期初已提累计折旧（1602）贷方余额，确保折旧总额不超原值。
      let openingConsumed = 0n
      if (spec.consumptionSubjectCode) {
        const contraRow = openingRows.find(r => r.subjectCode === spec.consumptionSubjectCode)
        const contraCents = contraRow
          ? (consumptionDirection === 'credit' ? -contraRow.netDebitCents : contraRow.netDebitCents)
          : 0n
        if (contraCents > 0n) openingConsumed = contraCents
      }

      const voucherConsumedCents = sumConsumed(keys, periodFilter)
      const consumedCents = openingConsumed + voucherConsumedCents
      const remainingCents = originalCents > consumedCents ? originalCents - consumedCents : 0n
      items.push({
        sourceEvent: useHistorical ? scopedKey : openingKey,
        aliases: useHistorical ? [openingKey] : [scopedKey],
        kind: 'opening',
        periodKey: openingPeriod,
        date: `${openingPeriod}-01`,
        summary: `${openingPeriod} 期初${row?.subjectName ?? spec.subjectCode}`,
        subjectCode: spec.subjectCode,
        consumptionSubjectCode: consumptionSubject,
        originalCents,
        residualCents: 0n,
        consumedCents,
        voucherConsumedCents,
        remainingCents,
        sourceFacts: {},
      })
    }
  }

  // 2. 本账本已入账、未作废、未冲销的原业务凭证
  for (const v of vouchers) {
    if (cutoffPeriod && v.periodKey > cutoffPeriod) continue
    if (!sourceRuleSet.has(v.ruleId)) continue
    if (!matchesSourceFacts(v.facts, spec.sourceFacts)) continue
    const originalCents = legCents(v, spec.subjectCode, spec.sourceDirection)
    if (originalCents <= 0n) continue

    let residualCents = 0n
    if (spec.schedule?.residualAmountFactKey) {
      const rawResidual = v.facts[spec.schedule.residualAmountFactKey]
      const parsed = rawResidual ? parseAmountToCents(rawResidual) : undefined
      if (parsed !== undefined && parsed > 0n && parsed < originalCents) residualCents = parsed
    }

    const maxConsumable = originalCents > residualCents ? originalCents - residualCents : 0n
    const consumedCents = sumConsumed([v.voucherNo])
    const remainingCents = maxConsumable > consumedCents ? maxConsumable - consumedCents : 0n
    items.push({
      sourceEvent: v.voucherNo,
      aliases: [],
      kind: 'voucher',
      periodKey: v.periodKey,
      date: v.voucherDate,
      summary: v.summary,
      subjectCode: spec.subjectCode,
      consumptionSubjectCode: consumptionSubject,
      originalCents,
      residualCents,
      consumedCents,
      remainingCents,
      sourceFacts: v.facts,
    })
  }

  return items
}

export interface VerifiedReferencedBalance {
  readonly accepted: true
  readonly source: ReferencedBalanceItem
  readonly requestedCents: bigint
  readonly scheduledCents?: bigint
  readonly remainingAfterCents: bigint
}

/** 校验余额引用规则的来源凭证/期初项、折旧/摊销排期、同月防重复计提与防超额核销。 */
export function verifyReferencedBalance(
  store: BookStore,
  _pack: AccountingPackPayload,
  spec: ReferencedBalanceSpec,
  ruleId: string,
  input: {
    readonly date: string
    readonly facts: Readonly<Record<string, string>>
    readonly amounts: Readonly<Record<string, string>>
  },
  periodKey: string,
  historicalPeriod?: string,
): VerifiedReferencedBalance | Refusal {
  const openItems = readReferencedBalances(store, spec, { periodKey, ...(historicalPeriod ? { historicalPeriod } : {}) })
  const rawSource = input.facts[spec.sourceEventFactKey]?.trim()
  if (!rawSource) {
    const candidates = openItems
      .filter(i => i.remainingCents > 0n)
      .map(i => ({ sourceEvent: i.sourceEvent, summary: i.summary, remaining: formatCents(i.remainingCents) }))
    return refuse(
      'REFERENCED_SOURCE_REQUIRED',
      `这类业务须在 facts.${spec.sourceEventFactKey} 指明原事项凭证号（或期初余额 opening:${spec.subjectCode}）。`,
      { requiredFact: spec.sourceEventFactKey, openSources: candidates },
    )
  }

  const source = openItems.find(i => i.sourceEvent === rawSource || i.aliases.includes(rawSource))
  if (!source) {
    return refuse(
      'REFERENCED_SOURCE_NOT_FOUND',
      `找不到可核销或计提的原事项 ${rawSource}（可能尚未入账、已作废/冲销、不满足源规则/专票限制，或期初科目 ${spec.subjectCode} 无余额）。`,
      { sourceEvent: rawSource, subjectCode: spec.subjectCode },
    )
  }

  if (source.kind === 'voucher' && input.date < source.date) {
    return refuse(
      'REFERENCED_BEFORE_SOURCE',
      `本次记账日期（${input.date}）不能早于原事项日期（${source.date}，${source.sourceEvent}）。`,
      { sourceEvent: source.sourceEvent, sourceDate: source.date, date: input.date },
    )
  }

  // 排期类规则（折旧 / 预付摊销）：校验起止月份、直线法当期应提金额、跨月参数一致与同月防重复计提
  let residualCents = source.residualCents
  let scheduleMonths: number | undefined
  let schedulePeriodIndex: number | undefined
  if (spec.schedule) {
    const matchKeys = new Set([source.sourceEvent, ...source.aliases])
    const priorConsumers = nonReversedVouchers(store).filter(v =>
      v.ruleId === ruleId && matchKeys.has(v.facts[spec.sourceEventFactKey] ?? ''),
    )

    // 同一原事项、同一规则在同一个月不得重复计提/摊销
    const duplicate = priorConsumers.find(v => v.periodKey === periodKey)
    if (duplicate) {
      return refuse(
        'SCHEDULE_ALREADY_POSTED_IN_PERIOD',
        `${source.sourceEvent} 在 ${periodKey} 已经入账（凭证 ${duplicate.voucherNo}），不能在同月重复计提或摊销。`,
        { sourceEvent: source.sourceEvent, periodKey, existingVoucherNo: duplicate.voucherNo },
      )
    }

    const firstConsumerFacts = priorConsumers[0]?.facts ?? {}
    const lockedStart = (source.sourceFacts[spec.schedule.startPeriodFactKey] ?? firstConsumerFacts[spec.schedule.startPeriodFactKey])?.trim()
    const inputStart = input.facts[spec.schedule.startPeriodFactKey]?.trim()
    if (lockedStart && inputStart && inputStart !== lockedStart) {
      return refuse(
        'SCHEDULE_PARAMETER_DRIFT',
        `${source.sourceEvent} 的起始月份已锁定为 ${lockedStart}，不能变更为 ${inputStart}。`,
        { sourceEvent: source.sourceEvent, factKey: spec.schedule.startPeriodFactKey, locked: lockedStart, provided: inputStart },
      )
    }
    const startRaw = lockedStart ?? inputStart

    const lockedMonths = (source.sourceFacts[spec.schedule.monthCountFactKey] ?? firstConsumerFacts[spec.schedule.monthCountFactKey])?.trim()
    const inputMonths = input.facts[spec.schedule.monthCountFactKey]?.trim()
    if (lockedMonths && inputMonths && inputMonths !== lockedMonths) {
      return refuse(
        'SCHEDULE_PARAMETER_DRIFT',
        `${source.sourceEvent} 的分摊/折旧月数已锁定为 ${lockedMonths} 个月，不能变更为 ${inputMonths} 个月。`,
        { sourceEvent: source.sourceEvent, factKey: spec.schedule.monthCountFactKey, locked: lockedMonths, provided: inputMonths },
      )
    }
    const monthsRaw = lockedMonths ?? inputMonths

    if (startRaw) {
      if (!PERIOD_KEY.test(startRaw)) {
        return refuse('SCHEDULE_PERIOD_INVALID', `${spec.schedule.startPeriodFactKey} 应写成 YYYY-MM，收到的是 ${startRaw}。`)
      }
      const effectiveStart = addMonths(startRaw, spec.schedule.startOffsetMonths)
      if (periodKey < effectiveStart) {
        return refuse(
          'SCHEDULE_BEFORE_START',
          `${source.sourceEvent} 应从 ${effectiveStart} 起开始计提/摊销，${periodKey} 尚未到达起始月份。`,
          { sourceEvent: source.sourceEvent, effectiveStart, periodKey },
        )
      }
      if (monthsRaw) {
        const months = Number(monthsRaw)
        if (!Number.isSafeInteger(months) || months < 1) {
          return refuse('SCHEDULE_MONTHS_INVALID', `${spec.schedule.monthCountFactKey} 必须是正整数月数。`)
        }
        const effectiveEnd = addMonths(effectiveStart, months - 1)
        if (periodKey > effectiveEnd) {
          return refuse(
            'SCHEDULE_EXPIRED',
            `${source.sourceEvent} 计提/摊销期为 ${effectiveStart} 至 ${effectiveEnd}（共 ${months} 个月），${periodKey} 已超过期限。`,
            { sourceEvent: source.sourceEvent, effectiveStart, effectiveEnd, periodKey },
          )
        }
        scheduleMonths = months
        schedulePeriodIndex = monthsBetween(effectiveStart, periodKey)
      }
    }

    if (spec.schedule.residualAmountFactKey) {
      const lockedResRaw = (source.sourceFacts[spec.schedule.residualAmountFactKey] ?? firstConsumerFacts[spec.schedule.residualAmountFactKey])?.trim()
      const inputResidual = input.facts[spec.schedule.residualAmountFactKey]?.trim()
      let inputResCents: bigint | undefined
      if (inputResidual) {
        inputResCents = parseAmountToCents(inputResidual)
        if (inputResCents === undefined || inputResCents < 0n || inputResCents >= source.originalCents) {
          return refuse('SCHEDULE_RESIDUAL_INVALID', '预计净残值须为小于资产原值的非负金额。')
        }
      }
      // 若原凭证和首期消费凭证均未填写残值（首期已按 0.00 元计提），后续月份亦锁定为 0.00 元防止跨月篡改
      const lockedResCents = lockedResRaw
        ? parseAmountToCents(lockedResRaw)
        : (priorConsumers.length > 0 ? 0n : undefined)
      if (lockedResCents !== undefined && inputResCents !== undefined && lockedResCents !== inputResCents) {
        return refuse(
          'SCHEDULE_PARAMETER_DRIFT',
          `${source.sourceEvent} 的预计净残值已锁定为 ${formatCents(lockedResCents)} 元，不能变更为 ${formatCents(inputResCents)} 元。`,
          { sourceEvent: source.sourceEvent, factKey: spec.schedule.residualAmountFactKey, locked: formatCents(lockedResCents), provided: formatCents(inputResCents) },
        )
      }
      if (residualCents === 0n) {
        if (lockedResRaw) {
          const parsedLocked = parseAmountToCents(lockedResRaw)
          if (parsedLocked === undefined || parsedLocked < 0n || parsedLocked >= source.originalCents) {
            return refuse('SCHEDULE_RESIDUAL_INVALID', '预计净残值须为小于资产原值的非负金额。')
          }
          residualCents = parsedLocked
        } else if (inputResCents !== undefined) {
          residualCents = inputResCents
        }
      }
    }
  }

  const rawRequested = input.amounts[spec.amountSource]
  const requestedCents = rawRequested !== undefined ? parseAmountToCents(rawRequested) : undefined
  if (requestedCents === undefined || requestedCents <= 0n) {
    return refuse('REFERENCED_AMOUNT_INVALID', `请在 amounts.${spec.amountSource} 填入大于 0 的金额。`)
  }

  const effectiveCap = source.originalCents > residualCents ? source.originalCents - residualCents : 0n
  const effectiveRemaining = effectiveCap > source.consumedCents ? effectiveCap - source.consumedCents : 0n
  if (requestedCents > effectiveRemaining) {
    return refuse(
      'REFERENCED_BALANCE_EXCEEDED',
      `本次金额 ${formatCents(requestedCents)} 元超过 ${source.sourceEvent} 的剩余可核销/可计提余额 ${formatCents(effectiveRemaining)} 元（原值 ${formatCents(source.originalCents)} 元，已累计 ${formatCents(source.consumedCents)} 元${residualCents > 0n ? `，净残值 ${formatCents(residualCents)} 元` : ''}）。`,
      {
        sourceEvent: source.sourceEvent,
        original: formatCents(source.originalCents),
        consumed: formatCents(source.consumedCents),
        remaining: formatCents(effectiveRemaining),
        requested: formatCents(requestedCents),
      },
    )
  }

  let scheduledCents: bigint | undefined
  if (spec.schedule) {
    if (scheduleMonths !== undefined && schedulePeriodIndex !== undefined) {
      scheduledCents = computeScheduledCents(effectiveCap, effectiveRemaining, scheduleMonths, schedulePeriodIndex)
      if (requestedCents !== scheduledCents) {
        return refuse(
          'SCHEDULE_AMOUNT_MISMATCH',
          `${source.sourceEvent} 在 ${periodKey} 按直线法应计提/摊销 ${formatCents(scheduledCents)} 元，收到的是 ${formatCents(requestedCents)} 元。请核对原值、残值与分摊月数。`,
          { sourceEvent: source.sourceEvent, expected: formatCents(scheduledCents), requested: formatCents(requestedCents) },
        )
      }
    } else if (source.kind === 'opening') {
      // 仅期初存量资产/预付款未附完整起止排期时，按核验通过的当期请求金额作为排期额传入引擎
      scheduledCents = requestedCents
    } else {
      return refuse(
        'SCHEDULE_FACTS_REQUIRED',
        `新购或本期入账的原事项 ${source.sourceEvent} 缺少完整排期参数（${spec.schedule.startPeriodFactKey} 与 ${spec.schedule.monthCountFactKey}），无法跳过直线法分期校验。`,
        {
          sourceEvent: source.sourceEvent,
          requiredFacts: [spec.schedule.startPeriodFactKey, spec.schedule.monthCountFactKey],
        },
      )
    }
  }

  return {
    accepted: true,
    source: { ...source, residualCents, remainingCents: effectiveRemaining },
    requestedCents,
    ...(scheduledCents !== undefined ? { scheduledCents } : {}),
    remainingAfterCents: effectiveRemaining - requestedCents,
  }
}

export interface OpeningReferencedBalanceUsage {
  readonly subjectCode: string
  readonly subjectName: string
  readonly sourceDirection: 'debit' | 'credit'
  readonly consumptionSubjectCode?: string
  readonly consumedCents: bigint
  readonly consumedAmount: string
}

/** 汇总所有已被有效折旧/摊销/免征结转/暂估结算凭证消耗的期初余额，供重录期初时防孤儿凭证拦截。 */
export function openingReferencedBalanceUsages(
  store: BookStore,
  pack: AccountingPackPayload,
): OpeningReferencedBalanceUsage[] {
  const subjectNames = new Map(pack.catalogs[0]?.subjects.map(s => [s.subjectCode, s.subjectName]) ?? [])
  const seen = new Set<string>()
  const usages: OpeningReferencedBalanceUsage[] = []
  for (const table of pack.decisionTables) {
    for (const rule of table.rules) {
      if (!('referencedBalance' in rule) || !rule.referencedBalance) continue
      const spec = rule.referencedBalance
      const key = `${spec.subjectCode}|${spec.sourceDirection}|${spec.consumptionSubjectCode ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      const opening = readReferencedBalances(store, spec).find(item => item.kind === 'opening')
      const voucherConsumed = opening?.voucherConsumedCents ?? 0n
      if (!opening || voucherConsumed <= 0n) continue
      usages.push({
        subjectCode: spec.subjectCode,
        subjectName: subjectNames.get(spec.subjectCode) ?? spec.subjectCode,
        sourceDirection: spec.sourceDirection,
        ...(spec.consumptionSubjectCode ? { consumptionSubjectCode: spec.consumptionSubjectCode } : {}),
        consumedCents: voucherConsumed,
        consumedAmount: formatCents(voucherConsumed),
      })
    }
  }
  return usages
}
