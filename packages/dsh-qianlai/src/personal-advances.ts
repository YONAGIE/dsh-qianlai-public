import {
  formatCents,
  isSkipRule,
  parseAmountToCents,
  type AccountingPackPayload,
  type AccountingPackRule,
} from '@moneycome/fintax-core'

import { historicalHandoffProgress } from './historical-handoff.js'
import { refuse, type Refusal } from './period.js'
import type { ActiveVoucherWithFacts, BookStore } from './store.js'

export type AdvanceSettlementSpec = NonNullable<
  Extract<AccountingPackRule, { settlesPostedEvent?: unknown }>['settlesPostedEvent']
>

export interface PersonalAdvanceRepaymentRecord {
  readonly voucherNo: string
  readonly date: string
  readonly amount: string
  readonly amountCents: bigint
  readonly creditor: string
  readonly material: string
}

export interface PersonalAdvanceItem {
  readonly sourceEvent: string
  readonly aliases: readonly string[]
  readonly kind: 'voucher' | 'opening'
  readonly periodKey: string
  readonly date: string
  readonly summary: string
  readonly creditor: string | null
  readonly hasReceipt: boolean
  readonly originalCents: bigint
  readonly repaidCents: bigint
  readonly remainingCents: bigint
  readonly originalAmount: string
  readonly repaidAmount: string
  readonly remainingAmount: string
  readonly repayments: readonly PersonalAdvanceRepaymentRecord[]
}

export interface PersonalAdvancesSummary {
  readonly liabilitySubjectCode: string
  readonly openingSourceEvent: string
  readonly totalOriginal: string
  readonly totalRepaid: string
  readonly totalRemaining: string
  readonly totalRemainingCents: bigint
  readonly items: readonly PersonalAdvanceItem[]
}

/** 从会计包中读取个人垫付核销规格，不在插件里硬编码科目或原规则清单。 */
export function findAdvanceSettlementSpec(pack: AccountingPackPayload): AdvanceSettlementSpec | undefined {
  for (const table of pack.decisionTables) {
    for (const rule of table.rules) {
      if (!isSkipRule(rule) && rule.settlesPostedEvent) return rule.settlesPostedEvent
    }
  }
  return undefined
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

/**
 * 个人垫付逐笔未偿余额台账（纯只读整数分推导，作废或冲销还款凭证后余额自动恢复）：
 * 1. 本账期已入账且未作废/未冲销的 personal_card 个人垫付凭证；
 * 2. 已确认的期初余额（或历史补账月期初余额）中的应付个人垫付贷方余额（支持 L3 期初股东垫款 2,000 元核销）。
 */
export function readPersonalAdvances(
  store: BookStore,
  pack: AccountingPackPayload,
  options?: { readonly periodKey?: string; readonly historicalPeriod?: string; readonly spec?: AdvanceSettlementSpec },
): PersonalAdvancesSummary {
  const spec = options?.spec ?? findAdvanceSettlementSpec(pack)
  const liabilitySubjectCode = spec?.liabilitySubjectCode ?? ''
  const openingKey = liabilitySubjectCode ? `opening:${liabilitySubjectCode}` : 'opening'
  if (!spec) {
    return {
      liabilitySubjectCode,
      openingSourceEvent: openingKey,
      totalOriginal: '0.00',
      totalRepaid: '0.00',
      totalRemaining: '0.00',
      totalRemainingCents: 0n,
      items: [],
    }
  }

  const company = store.company()
  const vouchers = nonReversedVouchers(store)
  const cutoffPeriod = options?.historicalPeriod ?? options?.periodKey
  const sourceRuleSet = new Set(spec.sourceRuleIds)

  // 所有有效的还款凭证（按原垫付 sourceEvent 归组）
  const repaymentVouchers = vouchers.filter(v => {
    if (cutoffPeriod && v.periodKey > cutoffPeriod) return false
    const src = v.facts[spec.sourceEventFactKey]
    return typeof src === 'string' && src.length > 0 && legCents(v, spec.liabilitySubjectCode, spec.repaymentDirection) > 0n
  })

  const buildRepayments = (
    keys: readonly string[],
    periodFilter?: (periodKey: string) => boolean,
  ): PersonalAdvanceRepaymentRecord[] => {
    const keySet = new Set(keys)
    return repaymentVouchers
      .filter(v => keySet.has(v.facts[spec.sourceEventFactKey] ?? '') && (!periodFilter || periodFilter(v.periodKey)))
      .map(v => {
        const cents = legCents(v, spec.liabilitySubjectCode, spec.repaymentDirection)
        return {
          voucherNo: v.voucherNo,
          date: v.voucherDate,
          amount: formatCents(cents),
          amountCents: cents,
          creditor: v.facts[spec.creditorFactKey] ?? '',
          material: v.facts[spec.sourceEvidenceFactKey] ?? '',
        }
      })
  }

  const items: PersonalAdvanceItem[] = []
  const handoffNote = company && !company.isSample
    ? historicalHandoffProgress(store).balances.find(b => b.kind === 'owner_advance')?.note ?? null
    : null

  // 1. 期初 / 历史期初个人垫付余额
  if (company && !company.isSample) {
    const useHistorical = options?.historicalPeriod !== undefined
      ? options.historicalPeriod
      : (options?.periodKey && options.periodKey < company.accountingStartMonth ? options.periodKey : undefined)
    if (useHistorical) {
      const openingRows = store.historicalOpening(useHistorical) ?? []
      const row = openingRows.find(r => r.subjectCode === spec.liabilitySubjectCode)
      const originalCents = row ? (spec.sourceDirection === 'credit' ? -row.netDebitCents : row.netDebitCents) : 0n
      if (originalCents > 0n) {
        const scopedKey = `opening:${useHistorical}:${spec.liabilitySubjectCode}`
        const repayments = buildRepayments([scopedKey, openingKey], pk => pk === useHistorical)
        const repaidCents = repayments.reduce((sum, r) => sum + r.amountCents, 0n)
        const remainingCents = originalCents > repaidCents ? originalCents - repaidCents : 0n
        items.push({
          sourceEvent: scopedKey,
          aliases: [openingKey],
          kind: 'opening',
          periodKey: useHistorical,
          date: `${useHistorical}-01`,
          summary: handoffNote ? `${useHistorical} 期初个人垫付（${handoffNote}）` : `${useHistorical} 期初个人/股东垫款`,
          creditor: null,
          hasReceipt: true,
          originalCents,
          repaidCents,
          remainingCents,
          originalAmount: formatCents(originalCents),
          repaidAmount: formatCents(repaidCents),
          remainingAmount: formatCents(remainingCents),
          repayments,
        })
      }
    } else if (store.openingBalancesSetAt() !== undefined) {
      const openingRows = store.openingBalances()
      const row = openingRows.find(r => r.subjectCode === spec.liabilitySubjectCode)
      const originalCents = row ? (spec.sourceDirection === 'credit' ? -row.netDebitCents : row.netDebitCents) : 0n
      if (originalCents > 0n) {
        const scopedKey = `opening:${company.accountingStartMonth}:${spec.liabilitySubjectCode}`
        const repayments = buildRepayments(
          [openingKey, scopedKey],
          pk => pk >= company.accountingStartMonth,
        )
        const repaidCents = repayments.reduce((sum, r) => sum + r.amountCents, 0n)
        const remainingCents = originalCents > repaidCents ? originalCents - repaidCents : 0n
        items.push({
          sourceEvent: openingKey,
          aliases: [scopedKey],
          kind: 'opening',
          periodKey: company.accountingStartMonth,
          date: `${company.accountingStartMonth}-01`,
          summary: handoffNote ? `期初个人垫付（${handoffNote}）` : `${company.accountingStartMonth} 期初个人/股东垫款`,
          creditor: null,
          hasReceipt: true,
          originalCents,
          repaidCents,
          remainingCents,
          originalAmount: formatCents(originalCents),
          repaidAmount: formatCents(repaidCents),
          remainingAmount: formatCents(remainingCents),
          repayments,
        })
      }
    }
  }

  // 2. 已入账的个人垫付凭证
  for (const voucher of vouchers) {
    if (cutoffPeriod && voucher.periodKey > cutoffPeriod) continue
    if (!sourceRuleSet.has(voucher.ruleId)) continue
    const originalCents = legCents(voucher, spec.liabilitySubjectCode, spec.sourceDirection)
    if (originalCents <= 0n) continue
    const repayments = buildRepayments([voucher.voucherNo])
    const repaidCents = repayments.reduce((sum, r) => sum + r.amountCents, 0n)
    const remainingCents = originalCents > repaidCents ? originalCents - repaidCents : 0n
    const recordedCreditor = voucher.facts[spec.creditorFactKey]?.trim() || null
    items.push({
      sourceEvent: voucher.voucherNo,
      aliases: [],
      kind: 'voucher',
      periodKey: voucher.periodKey,
      date: voucher.voucherDate,
      summary: voucher.summary,
      creditor: recordedCreditor,
      hasReceipt: voucher.evidenceRoles.includes('receipt'),
      originalCents,
      repaidCents,
      remainingCents,
      originalAmount: formatCents(originalCents),
      repaidAmount: formatCents(repaidCents),
      remainingAmount: formatCents(remainingCents),
      repayments,
    })
  }

  const totalOriginalCents = items.reduce((sum, item) => sum + item.originalCents, 0n)
  const totalRepaidCents = items.reduce((sum, item) => sum + item.repaidCents, 0n)
  const totalRemainingCents = items.reduce((sum, item) => sum + item.remainingCents, 0n)

  return {
    liabilitySubjectCode,
    openingSourceEvent: openingKey,
    totalOriginal: formatCents(totalOriginalCents),
    totalRepaid: formatCents(totalRepaidCents),
    totalRemaining: formatCents(totalRemainingCents),
    totalRemainingCents,
    items,
  }
}

export function verifyPersonalAdvanceRepayment(
  store: BookStore,
  pack: AccountingPackPayload,
  spec: AdvanceSettlementSpec,
  input: {
    readonly date: string
    readonly facts: Readonly<Record<string, string>>
    readonly amounts: Readonly<Record<string, string>>
  },
  periodKey: string,
  historicalPeriod?: string,
):
  | {
      readonly accepted: true
      readonly source: PersonalAdvanceItem
      readonly creditor: string
      readonly materialId: number
      readonly materialName: string
      readonly remainingAfterCents: bigint
    }
  | Refusal {
  const sourceEvent = input.facts[spec.sourceEventFactKey]?.trim() ?? ''
  const creditor = input.facts[spec.creditorFactKey]?.trim() ?? ''
  const materialRef = input.facts[spec.sourceEvidenceFactKey]?.trim() ?? ''
  const openingHint = `opening:${spec.liabilitySubjectCode}`

  if (!sourceEvent || !creditor || !materialRef) {
    const missing: string[] = []
    if (!sourceEvent) missing.push(`${spec.sourceEventFactKey}（原垫付凭证号或 ${openingHint}）`)
    if (!creditor) missing.push(`${spec.creditorFactKey}（垫付人姓名）`)
    if (!materialRef) missing.push(`${spec.sourceEvidenceFactKey}（已读取的原件材料编号或文件名）`)
    return refuse(
      'ADVANCE_FACTS_REQUIRED',
      `归还个人垫付必须逐笔核实原垫付凭证、垫付人、付款材料和未偿余额。当前还缺：${missing.join('、')}。`,
      { missing },
    )
  }

  const material = store.findReadWorkMaterial(materialRef)
  if (!material) {
    return refuse(
      'ADVANCE_MATERIAL_UNVERIFIED',
      `账本里找不到已读取的垫付或还款原件材料「${materialRef}」。不能仅凭手填材料名核销个人垫付，请先上传并读取对应原件。`,
      { materialRef },
    )
  }

  const ledger = readPersonalAdvances(store, pack, {
    ...(historicalPeriod ? { historicalPeriod } : { periodKey }),
    spec,
  })
  const source = ledger.items.find(
    item => item.sourceEvent === sourceEvent || item.aliases.includes(sourceEvent),
  )
  if (!source) {
    return refuse(
      'ADVANCE_SOURCE_NOT_FOUND',
      `当前账本找不到可核销的原垫付记录「${sourceEvent}」（可能尚未入账、已作废或已冲销）。请先核对原垫付凭证号或已确认期初余额（${openingHint}）。`,
      {
        sourceEvent,
        availableSources: ledger.items
          .filter(item => item.remainingCents > 0n)
          .map(item => ({ sourceEvent: item.sourceEvent, summary: item.summary, remaining: item.remainingAmount })),
      },
    )
  }

  if (source.kind === 'voucher' && !source.hasReceipt) {
    return refuse(
      'ADVANCE_RECEIPT_REQUIRED',
      `原垫付凭证 ${source.sourceEvent} 还缺付款凭证或报销说明，请先补齐原垫付凭据再核销还款。`,
      { sourceEvent: source.sourceEvent },
    )
  }

  if (source.kind === 'voucher' && input.date < source.date) {
    return refuse(
      'ADVANCE_REPAYMENT_BEFORE_SOURCE',
      `还款日期 ${input.date} 不能早于原垫付凭证 ${source.sourceEvent} 的日期 ${source.date}。`,
      { sourceEvent: source.sourceEvent, sourceDate: source.date, repaymentDate: input.date },
    )
  }

  if (source.creditor && source.creditor !== creditor) {
    return refuse(
      'ADVANCE_CREDITOR_MISMATCH',
      `本次填写的垫付人「${creditor}」与原垫付凭证 ${source.sourceEvent} 记录的「${source.creditor}」不一致，请核对后再记。`,
      { sourceEvent: source.sourceEvent, expectedCreditor: source.creditor, actualCreditor: creditor },
    )
  }

  const rawAmount = input.amounts[spec.amountSource]
  const settlementCents = typeof rawAmount === 'string' ? parseAmountToCents(rawAmount) : undefined
  if (settlementCents === undefined || settlementCents <= 0n) {
    return refuse('LEDGER_AMOUNT_INVALID', '归还个人垫付金额要写成大于零、最多两位小数的数字，如 500.00。')
  }

  if (source.remainingCents <= 0n) {
    return refuse(
      'ADVANCE_ALREADY_SETTLED',
      `原垫付「${source.sourceEvent}」（原金额 ${source.originalAmount} 元）已经全部还清，当前剩余未偿余额为 0.00 元，不能重复还款。`,
      { sourceEvent: source.sourceEvent, original: source.originalAmount, repaid: source.repaidAmount, remaining: '0.00' },
    )
  }

  if (settlementCents > source.remainingCents) {
    return refuse(
      'ADVANCE_REPAYMENT_EXCEEDS_BALANCE',
      `本次还款 ${formatCents(settlementCents)} 元超过原垫付「${source.sourceEvent}」当前剩余未偿余额 ${source.remainingAmount} 元（原金额 ${source.originalAmount} 元、已还 ${source.repaidAmount} 元）。请核对还款金额。`,
      {
        sourceEvent: source.sourceEvent,
        requested: formatCents(settlementCents),
        original: source.originalAmount,
        repaid: source.repaidAmount,
        remaining: source.remainingAmount,
      },
    )
  }

  return {
    accepted: true,
    source,
    creditor,
    materialId: material.id,
    materialName: material.name,
    remainingAfterCents: source.remainingCents - settlementCents,
  }
}
