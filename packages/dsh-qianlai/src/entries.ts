import { randomUUID } from 'node:crypto'

import {
  formatCents,
  isSkipRule,
  VOID_REASON_MAX_LENGTH,
  VOID_REASON_MIN_LENGTH,
  LedgerPostingError,
  matchRule,
  parseAmountToCents,
  postParsedEvent,
  type AccountingPackPayload,
  type LedgerPosting,
} from '@moneycome/fintax-core'

import { evidenceRoleName } from './closing.js'
import { bankSubjectCode, protectedAdjustmentSubjects } from './pack-meta.js'
import type { LoadedPack } from './pack.js'
import { isCalendarDate, PERIOD_KEY, refuse, todayInChina, type Refusal } from './period.js'
import { verifyPersonalAdvanceRepayment } from './personal-advances.js'
import { verifyReferencedBalance } from './referenced-balances.js'
import type { BookStore, InvoiceRecord, StatementLine } from './store.js'

const EVENT_KIND = 'event.kind'

/** 受控手工调整凭证业务类型（不走常规规则表，须校验会计包科目目录、严格借贷平衡、业务理由与审批确认）。 */
export const MANUAL_ADJUSTMENT_KIND = 'manual.adjustment'
const ADJUSTMENT_REASON_KEY = 'adjustment.reason'
const ADJUSTMENT_BANK_CONFIRMED_KEY = 'adjustment.bank_confirmed'

/**
 * 推导凭证的有效凭据角色：
 * - 非个人垫付（`settlement.method !== 'personal_card'`）且非手工调整凭证时，
 *   正式验真发票（`invoice`）的财税效力严格高于普通收据/小票（`receipt`），自动视作已满足 `receipt`；
 * - 个人垫付（`personal_card`）仍须保留 `receipt`（个人付款凭证或报销说明），以确保明确垫付人与报销依据。
 */
export function effectiveEvidenceRoles(
  evidenceRoles: readonly string[],
  facts: Readonly<Record<string, string>>,
  eventKind?: string,
): readonly string[] {
  if (
    evidenceRoles.includes('invoice') &&
    !evidenceRoles.includes('receipt') &&
    facts['settlement.method'] !== 'personal_card' &&
    eventKind !== MANUAL_ADJUSTMENT_KIND
  ) {
    return [...evidenceRoles, 'receipt']
  }
  return evidenceRoles
}

export function missingEvidenceRoles(
  requiredRoles: readonly string[],
  evidenceRoles: readonly string[],
  facts: Readonly<Record<string, string>>,
  eventKind?: string,
): string[] {
  const effective = new Set(effectiveEvidenceRoles(evidenceRoles, facts, eventKind))
  return requiredRoles.filter((role) => !effective.has(role))
}

// 按企业在业务中的身份验票；没有明确购销方向的往来、结算等业务不在这里推断。
const invoiceDirection: Readonly<Record<string, 'input' | 'output' | undefined>> = {
  sale_service: 'output', sale_hardware: 'output',
  purchase_goods: 'input', purchase_service: 'input', equipment_purchase: 'input',
  office_supply: 'input', rent: 'input', travel: 'input', meal: 'input', utility: 'input',
}

/** 包里参数表的一项；没声明时为 undefined。 */
export function packParameter(pack: AccountingPackPayload, parameterId: string): string | undefined {
  return pack.parameters.find((p) => p.parameterId === parameterId)?.value
}

function kindName(pack: AccountingPackPayload, eventKind: string): string | undefined {
  return (
    pack.evidenceRequirements.find((e) => e.eventKind === eventKind)?.eventKindName ??
    pack.closingItems.find((c) => c.itemId === eventKind)?.itemName
  )
}

/**
 * 记账说明：不带 `eventKind` 时列出会计包认得的全部业务种类（含受控手工调整凭证）；带上时列出这类业务要说清哪几件事、
 * 每件事可选哪些值、要给哪些金额、要哪些凭据。全部从会计包的规则表推出来，不另写一份。
 */
export function postingGuide(pack: AccountingPackPayload, eventKind?: string) {
  const rules = pack.decisionTables.flatMap((t) => t.rules)
  const kindOf = (rule: (typeof rules)[number]) => rule.when.find((w) => w.factKey === EVENT_KIND)?.equals
  if (!eventKind) {
    const kinds = [...new Set(rules.map(kindOf).filter((k): k is string => k !== undefined))]
    return {
      accepted: true as const,
      eventKinds: [
        ...kinds.map((k) => ({ eventKind: k, name: kindName(pack, k) ?? null })),
        { eventKind: MANUAL_ADJUSTMENT_KIND, name: '受控手工调整凭证（兜底重分类/差额调整）' },
      ],
    }
  }
  if (eventKind === MANUAL_ADJUSTMENT_KIND) {
    return {
      accepted: true as const,
      eventKind: MANUAL_ADJUSTMENT_KIND,
      name: '受控手工调整凭证（兜底重分类/差额调整）',
      facts: {
        [ADJUSTMENT_REASON_KEY]: ['必填：不少于 6 个字的调整理由与依据'],
        [ADJUSTMENT_BANK_CONFIRMED_KEY]: ['仅当分录涉及银行存款且无对账单流水行时填 yes'],
      },
      amountSources: [],
      evidenceRoles: ['receipt'],
      variants: [{
        when: {},
        amountSources: [],
        treatment: '通过 adjustmentLegs 显式指定借贷分录（所有科目须在会计包科目目录内、严格借贷平衡），须经原生确认/审批卡片留痕。',
      }],
    }
  }
  const matched = rules.filter((r) => kindOf(r) === eventKind)
  if (matched.length === 0)
    return refuse('UNKNOWN_EVENT_KIND', `会计包里没有 ${eventKind} 这类业务。不带 eventKind 再查一次看全部种类。`)
  const facts: Record<string, string[]> = {}
  const amounts = new Set<string>()
  const variants = matched.map((rule) => {
    const when = Object.fromEntries(rule.when.filter((w) => w.factKey !== EVENT_KIND).map((w) => [w.factKey, w.equals]))
    for (const [key, value] of Object.entries(when)) facts[key] = [...new Set([...(facts[key] ?? []), value])]
    const legs = isSkipRule(rule) ? [] : rule.legs
    for (const leg of legs) amounts.add(leg.amountSource)
    const recognition = isSkipRule(rule) ? undefined : rule.recognitionPeriodFactKey
    const settles = !isSkipRule(rule) && rule.settlesPostedEvent
      ? {
          requiredFacts: [
            rule.settlesPostedEvent.sourceEventFactKey,
            rule.settlesPostedEvent.creditorFactKey,
            rule.settlesPostedEvent.sourceEvidenceFactKey,
          ],
          openingSourceEvent: `opening:${rule.settlesPostedEvent.liabilitySubjectCode}`,
          note: `需逐笔核实原垫付凭证号（或已确认期初余额 opening:${rule.settlesPostedEvent.liabilitySubjectCode}）、垫付人、已读取的原件材料编号或文件名，且累计还款不能超过剩余未偿余额。`,
        }
      : undefined
    const referenced = !isSkipRule(rule) && rule.referencedBalance
      ? {
          requiredFacts: [rule.referencedBalance.sourceEventFactKey],
          openingSourceEvent: `opening:${rule.referencedBalance.subjectCode}`,
          subjectCode: rule.referencedBalance.subjectCode,
          ...(rule.referencedBalance.schedule
            ? {
                scheduleFacts: [
                  rule.referencedBalance.schedule.startPeriodFactKey,
                  rule.referencedBalance.schedule.monthCountFactKey,
                  ...(rule.referencedBalance.schedule.residualAmountFactKey ? [rule.referencedBalance.schedule.residualAmountFactKey] : []),
                ],
              }
            : {}),
          note: `需在 facts.${rule.referencedBalance.sourceEventFactKey} 指定原事项凭证号（或已确认期初余额 opening:${rule.referencedBalance.subjectCode}），累计核销/计提不得超过剩余余额，排期类同月不得重复计提。`,
        }
      : undefined
    return {
      when,
      amountSources: [...new Set(legs.map((l) => l.amountSource))],
      ...(recognition ? { periodFactKey: recognition } : {}),
      ...(settles ? { settlesAdvance: settles } : {}),
      ...(referenced ? { referencedBalance: referenced } : {}),
      ...('treatment' in rule && rule.treatment ? { treatment: rule.treatment } : {}),
    }
  })
  return {
    accepted: true as const,
    eventKind,
    name: kindName(pack, eventKind) ?? null,
    facts,
    amountSources: [...amounts],
    evidenceRoles: pack.evidenceRequirements.find((e) => e.eventKind === eventKind)?.requiredRoles ?? [],
    variants,
  }
}

export interface AdjustmentLegInput {
  readonly direction: 'debit' | 'credit'
  readonly subjectCode: string
  readonly amount: string
}

export interface RecordEntryInput {
  readonly date: string
  readonly summary: string
  readonly eventKind: string
  readonly facts: Readonly<Record<string, string>>
  readonly amounts: Readonly<Record<string, string>>
  /** 仅 `eventKind === 'manual.adjustment'` 时使用：显式借贷分录。 */
  readonly adjustmentLegs?: readonly AdjustmentLegInput[]
  /** 老板说手上有的凭据种类，如 contract、payroll_sheet。发票和流水由下面两项自动算进来。 */
  readonly evidenceRoles?: readonly string[]
  readonly invoiceNumber?: string
  readonly statementLineIds?: readonly number[]
  /** 只推分录给老板看，不落账。 */
  readonly preview?: boolean
  /** 这一笔是哪张已结账凭证的更正：那张要先用冲销凭证冲掉。 */
  readonly correctsVoucherNo?: string
}

/** 冲销凭证的业务种类。它不来自会计包：分录是原凭证逐行反向，不经记账规则。 */
export const REVERSAL_KIND = 'correction.reversal'

const POSTING_MESSAGES: Record<string, string> = {
  LEDGER_NO_RULE_MATCHED: '会计包里没有和这几件事对得上的记法。先用 moneycome_posting_guide 查这类业务要说清哪几件事、可选哪些值。',
  LEDGER_AMBIGUOUS_RULE: '这几件事没说全，能对上不止一种记法。先用 moneycome_posting_guide 查还差哪件事。',
  LEDGER_RULE_SKIPS_EVENT: '会计包对这种情况的处理是这一笔不记账。',
  LEDGER_AMOUNT_SOURCE_MISSING: '缺一个金额，见 details.amountSource。',
  LEDGER_AMOUNT_INVALID: '金额要写成不带逗号、最多两位小数的非负数，如 1280.00。',
  LEDGER_RECOGNITION_PERIOD_MISMATCH: '这类业务要在 facts 里写明所属月份（YYYY-MM），并且要和记账日期所在的月份一致。',
  LEDGER_REFERENCED_BALANCE_REQUIRED: '这类业务需要核对原事项的剩余余额，当前插件无法自动入账。请将原始凭证、对应月份的计算明细和剩余金额交会计复核。',
  LEDGER_UNKNOWN_SUBJECT: '会计包的记账规则引用了目录里没有的科目，这是会计包的问题，这一笔先不记。',
  LEDGER_UNBALANCED: '按会计包推出来的分录借贷不平，这是会计包的问题，这一笔先不记。',
}

const legView = (legs: readonly { direction: 'debit' | 'credit'; subjectCode: string; subjectName: string; amount: string }[]) =>
  legs
    .filter((l) => l.amount !== '0.00')
    .map((l) => ({ side: l.direction === 'debit' ? '借' as const : '贷' as const, subjectCode: l.subjectCode, subjectName: l.subjectName, amount: l.amount }))

function buildManualAdjustmentPosting(
  pack: LoadedPack,
  eventId: string,
  input: RecordEntryInput,
): { readonly accepted: true; readonly posting: LedgerPosting; readonly treatment: string; readonly requiredRoles: readonly string[] } | Refusal {
  const reason = (input.facts[ADJUSTMENT_REASON_KEY] ?? '').trim()
  if (reason.length < 6 || reason.length > 300) {
    return refuse('ADJUSTMENT_REASON_REQUIRED', '受控手工调整凭证须在 facts["adjustment.reason"] 写清 6–300 字调整理由与依据。')
  }
  const rawLegs = input.adjustmentLegs
  if (!Array.isArray(rawLegs) || rawLegs.length < 2 || rawLegs.length > 20) {
    return refuse('ADJUSTMENT_LEGS_INVALID', '受控手工调整凭证须提供 2–20 条显式借贷分录（adjustmentLegs）。')
  }
  const subjects = new Map(pack.payload.catalogs[0]!.subjects.map((s) => [s.subjectCode, s.subjectName]))
  const protectedSubjects = protectedAdjustmentSubjects(pack.payload)
  const bankSubject = bankSubjectCode(pack.payload)
  let debitCents = 0n
  let creditCents = 0n
  let touchesBank = false
  const legs: LedgerPosting['legs'][number][] = []

  for (const leg of rawLegs) {
    if (leg.direction !== 'debit' && leg.direction !== 'credit') {
      return refuse('ADJUSTMENT_LEG_INVALID', `分录方向只能是 debit 或 credit，收到的是 ${String(leg.direction)}。`)
    }
    const subjectName = subjects.get(leg.subjectCode)
    if (!subjectName) {
      return refuse('SUBJECT_UNKNOWN', `会计包科目目录中不存在科目 ${leg.subjectCode}，受控调整凭证拒绝自造科目。`)
    }
    const protectedReason = protectedSubjects.get(leg.subjectCode)
    if (protectedReason) {
      return refuse(
        'ADJUSTMENT_PROTECTED_SUBJECT',
        `科目 ${subjectName}（${leg.subjectCode}）属于${protectedReason}，不能通过手工调整凭证直接修改，请使用对应专项规则以保持总账与明细台账一致。`,
        { subjectCode: leg.subjectCode, subjectName, reason: protectedReason },
      )
    }
    const cents = parseAmountToCents(leg.amount)
    if (cents === undefined || cents <= 0n) {
      return refuse('LEDGER_AMOUNT_INVALID', `分录 ${leg.subjectCode} 金额无效：${leg.amount}，应为大于 0 的元（最多两位小数）。`)
    }
    if (bankSubject && leg.subjectCode === bankSubject) touchesBank = true
    if (leg.direction === 'debit') debitCents += cents
    else creditCents += cents
    legs.push({ direction: leg.direction, subjectCode: leg.subjectCode, subjectName, amount: formatCents(cents), amountSource: 'manual_adjustment' })
  }

  if (debitCents <= 0n || debitCents !== creditCents) {
    return refuse('ADJUSTMENT_UNBALANCED', `受控手工调整凭证借贷不平：借方合计 ${formatCents(debitCents)} 元，贷方合计 ${formatCents(creditCents)} 元。`, {
      debitTotal: formatCents(debitCents),
      creditTotal: formatCents(creditCents),
    })
  }
  if (touchesBank && !(input.statementLineIds?.length) && input.facts[ADJUSTMENT_BANK_CONFIRMED_KEY] !== 'yes') {
    return refuse(
      'ADJUSTMENT_BANK_GUARD',
      '调整凭证涉及银行存款科目时，须关联银行流水（statementLineIds）或在 facts["adjustment.bank_confirmed"] 明确确认 yes。',
    )
  }

  const posting: LedgerPosting = {
    eventId,
    ruleId: MANUAL_ADJUSTMENT_KIND,
    packRef: pack.packRef,
    legs,
  }
  return {
    accepted: true,
    posting,
    treatment: '受控手工调整凭证（已校验科目与借贷平衡，建议会计复核）',
    requiredRoles: ['receipt'],
  }
}

/**
 * 记一笔账。业务事实交给会计包的规则推分录，插件不自己判科目；受控手工调整凭证（`manual.adjustment`）仅接受包内合法科目与严格借贷平衡分录。
 *
 * 落账前依次挡：样本账、日期、已结账的月份、包里没有的记法、发票没核过或已记过或金额和票面不符、
 * 流水已记过或不在这个月或金额对不上。
 */
export function recordEntry(store: BookStore, pack: LoadedPack, input: RecordEntryInput, now: Date, historicalPeriod?: string) {
  const company = store.company()
  if (!company) return refuse('NO_BOOK', '本机还没有账本。')
  if (company.isSample)
    return refuse('SAMPLE_BOOK', '现在是样本账，不能往里记。老板要记自己公司的账，先用 moneycome_open_book 开账。')
  if (!isCalendarDate(input.date)) return refuse('DATE_INVALID', `日期要写成 YYYY-MM-DD，收到的是 ${input.date}。`)
  if (input.date > todayInChina(now)) return refuse('DATE_IN_FUTURE', `${input.date} 还没到，不能先记。`)
  const periodKey = input.date.slice(0, 7)
  if (periodKey < company.accountingStartMonth && periodKey !== historicalPeriod)
    return refuse('PERIOD_BEFORE_BOOK', `这本账从 ${company.accountingStartMonth} 开始记，${input.date} 在建账之前。`)
  if (store.lockedPeriods().includes(periodKey))
    return refuse('PERIOD_LOCKED', `${periodKey} 已经结账，不能再往里记。`)

  const automatic = [...new Set(input.evidenceRoles ?? [])].filter((role) => AUTOMATIC_ROLES.has(role))
  if (automatic.length)
    return refuse(
      'ROLE_AUTOMATIC',
      '发票和流水不能手填为凭据：发票要先核对并带 invoiceNumber，流水要带 statementLineIds 或用 moneycome_link_statement 关联。',
      {
        roles: automatic,
        recovery: '请从 evidenceRoles 中移除 invoice/settlement；发票用 invoiceNumber，银行流水用 statementLineIds。',
      },
    )
  const reserved = Object.keys(input.facts).filter(key => key.startsWith('correction.'))
  if (reserved.length)
    return refuse('FACT_RESERVED', 'correction.* 是系统更正关系，不能作为普通业务事实填写。请使用冲销工具或 correctsVoucherNo。', { facts: reserved })

  const facts: Record<string, string> = { ...input.facts, [EVENT_KIND]: input.eventKind }
  const eventId = `entry-${randomUUID()}`
  const event = { eventId, facts, amounts: input.amounts, periodKey }
  let rule: ReturnType<typeof matchRule> | undefined
  let posting: LedgerPosting
  let manualMeta: { readonly treatment: string; readonly requiredRoles: readonly string[] } | undefined
  let verifiedAdvance: Extract<ReturnType<typeof verifyPersonalAdvanceRepayment>, { accepted: true }> | undefined
  let verifiedReference: Extract<ReturnType<typeof verifyReferencedBalance>, { accepted: true }> | undefined

  if (input.eventKind === MANUAL_ADJUSTMENT_KIND) {
    const manual = buildManualAdjustmentPosting(pack, eventId, input)
    if (!manual.accepted) return manual
    posting = manual.posting
    manualMeta = { treatment: manual.treatment, requiredRoles: manual.requiredRoles }
  } else {
    try {
      rule = matchRule(pack.payload, event)
      let referencedBalancePayload: {
        readonly sourceEventId: string
        readonly subjectCode: string
        readonly sourceDirection: 'debit' | 'credit'
        readonly availableAmount: string
        readonly scheduledAmount?: string
      } | undefined
      if (!isSkipRule(rule) && rule.referencedBalance) {
        const refCheck = verifyReferencedBalance(store, pack.payload, rule.referencedBalance, rule.ruleId, input, periodKey, historicalPeriod)
        if (!refCheck.accepted) return refCheck
        verifiedReference = refCheck
        facts[rule.referencedBalance.sourceEventFactKey] = refCheck.source.sourceEvent
        referencedBalancePayload = {
          sourceEventId: refCheck.source.sourceEvent,
          subjectCode: rule.referencedBalance.subjectCode,
          sourceDirection: rule.referencedBalance.sourceDirection,
          availableAmount: formatCents(refCheck.source.remainingCents),
          ...(refCheck.scheduledCents !== undefined ? { scheduledAmount: formatCents(refCheck.scheduledCents) } : {}),
        }
      }
      if (!isSkipRule(rule) && rule.settlesPostedEvent) {
        const check = verifyPersonalAdvanceRepayment(store, pack.payload, rule.settlesPostedEvent, input, periodKey, historicalPeriod)
        if (!check.accepted) return check
        verifiedAdvance = check
        facts[rule.settlesPostedEvent.sourceEventFactKey] = check.source.sourceEvent
        facts[rule.settlesPostedEvent.creditorFactKey] = check.creditor
        facts[rule.settlesPostedEvent.sourceEvidenceFactKey] = check.materialName
      }
      posting = postParsedEvent(
        pack.payload,
        pack.packRef,
        referencedBalancePayload ? { ...event, referencedBalance: referencedBalancePayload } : event,
      )
    } catch (error) {
      if (!(error instanceof LedgerPostingError)) throw error
      const details = error.code === 'LEDGER_AMOUNT_SOURCE_MISSING' && error.details && typeof error.details === 'object'
        ? {
            ...(error.details as Record<string, unknown>),
            recovery: typeof (error.details as { amountSource?: unknown }).amountSource === 'string'
              && (error.details as { amountSource: string }).amountSource.startsWith('allocation_')
              ? 'allocation_ 开头金额为按用途拆分项，各项相加等于总额，未发生项请传 "0.00"。'
              : `请先调 moneycome_posting_guide({ eventKind: "${input.eventKind}" }) 核对所需金额来源并按原件补齐。`,
          }
        : error.details
      return refuse(error.code, POSTING_MESSAGES[error.code] ?? error.message, details)
    }
  }

  const legs = legView(posting.legs)
  if (!legs.length)
    return refuse('ZERO_POSTING', '这笔业务的所有分录金额都是零，不生成凭证。请核实金额。')

  const evidence = new Set(input.evidenceRoles ?? [])
  let corrected: string | undefined
  let inheritedInvoice: InvoiceRecord | undefined
  if (input.correctsVoucherNo !== undefined) {
    const [original] = store.vouchers({ voucherNo: input.correctsVoucherNo })
    if (!original) return refuse('VOUCHER_NOT_FOUND', `没有凭证 ${input.correctsVoucherNo}。`)
    const reversalNo = store.voucherLinkedTo('correction.reverses', original.voucherNo)
    const reversal = reversalNo ? store.vouchers({ voucherNo: reversalNo })[0] : undefined
    if (!reversal || reversal.voided || reversal.eventKind !== REVERSAL_KIND)
      return refuse('NOT_REVERSED', `${original.voucherNo} 还没冲销。先用 moneycome_reverse_voucher 冲掉它，再记更正后的这一笔。`)
    if (store.voucherReference(reversal.voucherNo, 'correction.intent') === 'cancel')
      return refuse('REVERSAL_CANCEL_ONLY', `${reversal.voucherNo} 已按整笔撤销确认，无需重记。如果该决定有误，先核对原凭证和冲销月份。`)
    const due = store.voucherReference(reversal.voucherNo, 'correction.replacementPeriod')
    if (due && periodKey !== due)
      return refuse('CORRECTION_PERIOD_MISMATCH', `${reversal.voucherNo} 已确认在 ${due} 补记，请核对更正所属月份。`)
    const reversalPeriod = reversal.voucherDate.slice(0, 7)
    if (periodKey < reversalPeriod)
      return refuse('CORRECTION_BEFORE_REVERSAL', `更正凭证不能记到冲销之前的月份。${reversal.voucherNo} 在 ${reversalPeriod}，更正要记在该月或以后尚未结账的月份。`, {
        reversalVoucherNo: reversal.voucherNo, reversalPeriod, correctionPeriod: periodKey,
      })
    const existing = store.voucherLinkedTo('correction.of', original.voucherNo)
    if (existing) return refuse('ALREADY_CORRECTED', `${original.voucherNo} 已经有更正凭证 ${existing} 了。`)
    // 继承发票时仍须按更正后的业务和金额验票，其余凭据沿用。
    for (const role of original.evidenceRoles) if (role !== 'invoice') evidence.add(role)
    if (original.evidenceRoles.includes('invoice')) inheritedInvoice = store.invoiceForVoucher(original.id)
    corrected = original.voucherNo
  }
  const invoice = input.invoiceNumber === undefined ? inheritedInvoice : store.invoice(input.invoiceNumber)
  if (input.invoiceNumber !== undefined && !invoice)
    return refuse('INVOICE_NOT_CHECKED', `发票 ${input.invoiceNumber} 还没核对过，先用 moneycome_check_invoice 核一遍。`)
  if (invoice) {
    if (invoice.voucherNo && invoice.invoiceNumber !== inheritedInvoice?.invoiceNumber)
      return refuse('INVOICE_ALREADY_RECORDED', `发票 ${invoice.invoiceNumber} 已经记在 ${invoice.voucherNo} 里了，同一张票不能记两次。`)
    const expected = invoiceDirection[input.eventKind]
    if (expected && invoice.direction !== expected)
      return refuse('INVOICE_DIRECTION_MISMATCH', `发票 ${invoice.invoiceNumber} 的购销方向和这笔业务不符，需要本企业作为${expected === 'input' ? '买方的进项' : '卖方的销项'}发票。`, {
        expected, actual: invoice.direction,
      })
    const differs = invoiceAmountMismatch(invoice, input.amounts)
    if (differs) return differs
    evidence.add('invoice')
  }

  const lineIds = [...new Set(input.statementLineIds ?? [])]
  if (lineIds.length > 0) {
    const lines = store.statementLines({ ids: lineIds })
    const missing = lineIds.filter((id) => !lines.some((l) => l.id === id))
    if (missing.length) return refuse('STATEMENT_LINE_NOT_FOUND', `没有这些流水行：${missing.join('、')}。`)
    const taken = lines.filter((l) => l.voucherNo)
    if (taken.length)
      return refuse(
        'STATEMENT_LINE_ALREADY_RECORDED',
        `这些流水已经记过了：${taken.map((l) => `${l.id}（${l.voucherNo}）`).join('、')}。`,
      )
    const elsewhere = otherPeriodLines(lines, periodKey)
    if (elsewhere) return elsewhere
    const mismatch = statementMismatch(pack.payload, posting, lines)
    if (mismatch) return mismatch
    evidence.add('settlement')
  }

  const ruleRoles = rule && 'evidenceRoles' in rule ? (rule.evidenceRoles as readonly string[] | undefined) : undefined
  const requiredRoles = manualMeta
    ? manualMeta.requiredRoles
    : (ruleRoles ?? pack.payload.evidenceRequirements.find((e) => e.eventKind === input.eventKind)?.requiredRoles ?? [])
  const treatmentText = manualMeta?.treatment ?? (rule && 'treatment' in rule && rule.treatment ? rule.treatment : undefined)
  const followUpTitle = rule && 'requiresTask' in rule && rule.requiresTask ? rule.requiresTask.title : undefined
  const view = {
    periodKey,
    legs,
    ...(treatmentText ? { treatment: treatmentText } : {}),
    ...(followUpTitle ? { followUp: followUpTitle } : {}),
    ...(verifiedAdvance
      ? {
          personalAdvance: {
            sourceEvent: verifiedAdvance.source.sourceEvent,
            creditor: verifiedAdvance.creditor,
            materialId: verifiedAdvance.materialId,
            remainingBefore: formatCents(verifiedAdvance.source.remainingCents),
            remainingAfter: formatCents(verifiedAdvance.remainingAfterCents),
          },
        }
      : {}),
    ...(verifiedReference
      ? {
          referencedBalance: {
            sourceEvent: verifiedReference.source.sourceEvent,
            subjectCode: verifiedReference.source.subjectCode,
            remainingBefore: formatCents(verifiedReference.source.remainingCents),
            remainingAfter: formatCents(verifiedReference.remainingAfterCents),
          },
        }
      : {}),
    missingEvidence: missingEvidenceRoles(requiredRoles, [...evidence], facts, input.eventKind),
  }
  if (input.preview) return { accepted: true as const, preview: true, ...view }

  const voucher = store.transaction(() => {
    const saved = store.postVoucher({
      periodKey,
      voucherDate: input.date,
      summary: input.summary,
      eventKind: input.eventKind,
      facts: corrected ? { ...facts, 'correction.of': corrected } : facts,
      posting,
      requiredRoles,
      evidenceRoles: [...evidence],
      now,
    })
    // 原票保留在历史凭证上；更正时新提供的替代票挂在本次凭证上。
    if (invoice && !invoice.voucherNo) store.attachInvoice(invoice.invoiceNumber, saved.id)
    for (const id of lineIds) store.attachStatementLine(id, saved.id)
    return saved
  })
  return { accepted: true as const, voucherNo: voucher.voucherNo, ...(corrected ? { correctsVoucherNo: corrected } : {}), ...view }
}

/** 校验原凭证是否仍被有效后续凭证（个人垫付还款、折旧、摊销、免征结转或暂估结算）引用，区分准确错误码与文案。 */
function checkActiveSourceConsumers(store: BookStore, voucherNo: string, actionLabel: '作废' | '冲销'): Refusal | undefined {
  const activeConsumers = store.activeVouchersByFact('source.event', voucherNo)
  if (!activeConsumers.length) return undefined
  const consumerKinds = activeConsumers.map(no => store.vouchers({ voucherNo: no })[0]?.eventKind)
  const allPersonalAdvanceRepayments = consumerKinds.length > 0 && consumerKinds.every(k => k === 'personal_advance_repayment')
  if (allPersonalAdvanceRepayments) {
    return refuse(
      'ADVANCE_HAS_REPAYMENTS',
      `${voucherNo} 还有有效的个人垫付还款凭证（${activeConsumers.join('、')}），请先作废或冲销对应的还款凭证，再${actionLabel}原垫付凭证。`,
      { repaymentVouchers: activeConsumers },
    )
  }
  return refuse(
    'REFERENCED_SOURCE_HAS_CONSUMERS',
    `${voucherNo} 还有有效的后续关联凭证（${activeConsumers.join('、')}，如折旧、摊销、免征结转或暂估结算），请先作废或冲销对应的后续凭证，再${actionLabel}原凭证。`,
    { consumerVouchers: activeConsumers },
  )
}

/** 校验冲销条件并推算反向分录，供审批和冲销共用。 */
export function prepareReverseVoucher(
  store: BookStore,
  pack: LoadedPack,
  transferKinds: readonly string[],
  input: { voucherNo: string; date: string; reason: string; intent?: string; replacementPeriod?: string },
  now: Date,
) {
  const company = store.company()
  if (!company) return refuse('NO_BOOK', '本机还没有账本。')
  if (company.isSample) return refuse('SAMPLE_BOOK', '样本账不改。')
  const [original] = store.vouchers({ voucherNo: input.voucherNo })
  if (!original) return refuse('VOUCHER_NOT_FOUND', `没有凭证 ${input.voucherNo}。`)
  if (original.voided) return refuse('VOUCHER_VOIDED', `凭证 ${input.voucherNo} 已经作废了。`)
  const originalPeriod = original.voucherDate.slice(0, 7)
  const locked = store.lockedPeriods()
  if (!locked.includes(originalPeriod))
    return refuse('PERIOD_OPEN', `${originalPeriod} 还没结账，记错了直接用 moneycome_void_voucher 作废重记，不用冲销。`)
  if (transferKinds.includes(original.eventKind) || original.eventKind === REVERSAL_KIND)
    return refuse('NOT_REVERSIBLE', '结账生成的结转凭证和冲销凭证本身不能再冲销。')
  const existing = store.voucherLinkedTo('correction.reverses', original.voucherNo)
  if (existing) return refuse('ALREADY_REVERSED', `${original.voucherNo} 已经冲销过了，冲销凭证是 ${existing}。`)
  const consumerBlock = checkActiveSourceConsumers(store, original.voucherNo, '冲销')
  if (consumerBlock) return consumerBlock
  if (!isCalendarDate(input.date)) return refuse('DATE_INVALID', `日期要写成 YYYY-MM-DD，收到的是 ${input.date}。`)
  if (input.date > todayInChina(now)) return refuse('DATE_IN_FUTURE', `${input.date} 还没到。`)
  const periodKey = input.date.slice(0, 7)
  if (locked.includes(periodKey)) return refuse('PERIOD_LOCKED', `${periodKey} 已经结账，冲销凭证要记在还没结账的月份。`)
  if (periodKey < originalPeriod) return refuse('DATE_BEFORE_ORIGINAL', '冲销凭证的日期不能早于原凭证。')
  const { intent, replacementPeriod } = input
  if (intent !== undefined && intent !== 'cancel' && intent !== 'correct')
    return refuse('REVERSAL_INTENT_INVALID', '请确认原凭证是整笔撤销，还是需要补记。')
  if (intent === 'correct') {
    if (!replacementPeriod || !PERIOD_KEY.test(replacementPeriod) || replacementPeriod < periodKey || locked.includes(replacementPeriod))
      return refuse('CORRECTION_PERIOD_INVALID', '需要补记时，请提供老板确认的更正月份（YYYY-MM），应为冲销当月或以后的未结月份。')
  } else if (replacementPeriod !== undefined) {
    return refuse('CORRECTION_PERIOD_INVALID', '只有明确需要补记时才填写更正月份。')
  }
  const reason = input.reason.trim()
  if (reason.length < VOID_REASON_MIN_LENGTH || reason.length > VOID_REASON_MAX_LENGTH)
    return refuse('REASON_REQUIRED', `冲销要写清原因，${VOID_REASON_MIN_LENGTH} 到 ${VOID_REASON_MAX_LENGTH} 个字。`)

  const posting: LedgerPosting = {
    eventId: `reverse-${original.voucherNo}-${randomUUID()}`,
    packRef: pack.packRef,
    ruleId: REVERSAL_KIND,
    legs: original.legs.map((l) => ({
      direction: l.direction === 'debit' ? 'credit' : 'debit',
      subjectCode: l.subjectCode,
      subjectName: l.subjectName,
      amount: formatCents(l.amountCents),
      amountSource: 'reversal',
    })),
  }
  return {
    accepted: true as const,
    companyName: company.name,
    original,
    originalPeriod,
    periodKey,
    date: input.date,
    reason,
    ...(intent ? { intent } : {}),
    ...(replacementPeriod ? { replacementPeriod } : {}),
    posting,
    legs: legView(posting.legs),
  }
}

/**
 * 冲销一张已结账月份的凭证：在还没结账的月份里记一张逐行反向的凭证，金额相同、借贷对调。
 * 结了账的月份不动。只在老板确认需要补记时记录其更正月份。
 * 结账生成的结转凭证不能冲，同一张凭证不能冲两次。
 */
export function reverseVoucher(
  store: BookStore,
  pack: LoadedPack,
  transferKinds: readonly string[],
  input: { voucherNo: string; date: string; reason: string; intent?: string; replacementPeriod?: string },
  now: Date,
) {
  const prepared = prepareReverseVoucher(store, pack, transferKinds, input, now)
  if (!prepared.accepted) return prepared
  const { original, periodKey, date, reason, intent, replacementPeriod, posting, legs } = prepared
  const saved = store.transaction(() =>
    store.postVoucher({
      periodKey,
      voucherDate: date,
      summary: `冲销 ${original.voucherNo}：${reason}`,
      eventKind: REVERSAL_KIND,
      facts: {
        'correction.reverses': original.voucherNo,
        ...(intent ? { 'correction.intent': intent } : {}),
        ...(replacementPeriod ? { 'correction.replacementPeriod': replacementPeriod } : {}),
      },
      posting,
      requiredRoles: [],
      evidenceRoles: [],
      now,
    }),
  )
  return {
    accepted: true as const,
    voucherNo: saved.voucherNo,
    reverses: original.voucherNo,
    legs,
    ...(intent ? { intent } : {}),
    ...(replacementPeriod ? { replacementPeriod } : {}),
    next: intent === 'cancel'
      ? '已按整笔撤销处理，无需重记。月末仍按正常流程核对流水和报表。'
      : replacementPeriod
        ? `已确认在 ${replacementPeriod} 补记。请用 moneycome_record_entry 带 correctsVoucherNo="${original.voucherNo}" 记更正凭证。`
        : `请先确认原业务是否仍需入账。整笔误记撤销无需重记；需要更正时在未结月份使用 moneycome_record_entry，带 correctsVoucherNo="${original.voucherNo}"。`,
  }
}

/** 记账时报的发票金额，要和核票时读到的票面金额一致。只比本次用到的那几项。 */
function invoiceAmountMismatch(invoice: InvoiceRecord, amounts: Readonly<Record<string, string>>): Refusal | undefined {
  const onInvoice: Record<string, unknown> = {
    invoice_total: invoice.facts.totalInclTax,
    invoice_net: invoice.facts.amountExclTax,
    invoice_tax: invoice.facts.taxAmount,
  }
  const differs = Object.entries(onInvoice).filter(([source, printed]) => {
    if (amounts[source] === undefined) return false
    if (typeof printed !== 'string') return true
    const a = parseAmountToCents(printed.replace(/[¥￥,\s]/g, ''))
    const b = parseAmountToCents(amounts[source].replace(/[¥￥,\s]/g, ''))
    return a === undefined || b === undefined || a !== b
  })
  if (differs.length === 0) return undefined
  return refuse(
    'INVOICE_AMOUNT_MISMATCH',
    `这笔账的金额和发票 ${invoice.invoiceNumber} 票面上的对不上。按票面金额记，或者先问清老板。`,
    Object.fromEntries(differs.map(([source, printed]) => [source, { invoice: printed, entry: amounts[source] }])),
  )
}

/** 流水上钱动的那天在哪个月，凭证就记在哪个月；不在同一个月的流水不能挂。 */
function otherPeriodLines(lines: readonly StatementLine[], periodKey: string): Refusal | undefined {
  const other = lines.filter((l) => l.occurredOn.slice(0, 7) !== periodKey)
  if (other.length === 0) return undefined
  return refuse(
    'STATEMENT_LINE_OTHER_PERIOD',
    `这些流水不在 ${periodKey}：${other.map((l) => `${l.id}（${l.occurredOn}）`).join('、')}。银行收付记在钱动的那个月，这笔要按流水日期另记。`,
  )
}

/**
 * 银行科目的借方发生额、贷方发生额分别对应银行流水收入、支出，不能把相反方向的流水相抵。
 * 银行科目号来自会计包参数 `transaction.account.bank.subject`；包没声明就不比。
 */
function statementMismatch(
  pack: AccountingPackPayload,
  posting: LedgerPosting,
  lines: readonly { signedCents: bigint }[],
): Refusal | undefined {
  const bankSubject = packParameter(pack, 'transaction.account.bank.subject')
  if (!bankSubject) return undefined
  let bankIn = 0n, bankOut = 0n
  for (const leg of posting.legs) {
    if (leg.subjectCode !== bankSubject) continue
    const cents = parseAmountToCents(leg.amount)!
    if (leg.direction === 'debit') bankIn += cents
    else bankOut += cents
  }
  let statementIn = 0n, statementOut = 0n
  for (const line of lines) {
    if (line.signedCents > 0n) statementIn += line.signedCents
    else statementOut -= line.signedCents
  }
  if ((bankIn > 0n || bankOut > 0n) && bankIn === statementIn && bankOut === statementOut) return undefined
  return refuse('STATEMENT_AMOUNT_MISMATCH', '凭证的银行存款收、付发生额必须分别对上所选流水。请核实是否选错凭证或流水行。', {
    bankAmount: formatCents(bankIn - bankOut), statementAmount: formatCents(statementIn - statementOut),
    bankIn: formatCents(bankIn), bankOut: formatCents(bankOut),
    statementIn: formatCents(statementIn), statementOut: formatCents(statementOut),
  })
}

/** 把流水挂到一张已有的凭证上，用于先按发票记了账、后来流水才到的情况。 */
export function linkStatementLines(store: BookStore, pack: LoadedPack, input: { voucherNo: string; statementLineIds: readonly number[] }) {
  if (store.company()?.isSample) return refuse('SAMPLE_BOOK', '样本账不改。')
  const [voucher] = store.vouchers({ voucherNo: input.voucherNo })
  if (!voucher) return refuse('VOUCHER_NOT_FOUND', `没有凭证 ${input.voucherNo}。`)
  if (voucher.voided) return refuse('VOUCHER_VOIDED', `凭证 ${input.voucherNo} 已经作废了。`)
  const periodKey = voucher.voucherDate.slice(0, 7)
  if (store.lockedPeriods().includes(periodKey)) return refuse('PERIOD_LOCKED', `${periodKey} 已经结账，凭证不能再改。`)
  const lineIds = [...new Set(input.statementLineIds)]
  if (lineIds.length === 0) return refuse('STATEMENT_LINES_REQUIRED', '至少提供一行真实流水，不能用空列表补结算凭据。')
  const lines = store.statementLines({ ids: lineIds })
  const missing = lineIds.filter((id) => !lines.some((l) => l.id === id))
  if (missing.length) return refuse('STATEMENT_LINE_NOT_FOUND', `没有这些流水行：${missing.join('、')}。`)
  const taken = lines.filter((l) => l.voucherNo && l.voucherNo !== input.voucherNo)
  if (taken.length)
    return refuse('STATEMENT_LINE_ALREADY_RECORDED', `这些流水已经记过了：${taken.map((l) => `${l.id}（${l.voucherNo}）`).join('、')}。`)
  const elsewhere = otherPeriodLines(lines, periodKey)
  if (elsewhere) return elsewhere
  const posting: LedgerPosting = {
    eventId: '',
    packRef: pack.packRef,
    ruleId: voucher.ruleId,
    legs: voucher.legs.map((l) => ({ ...l, amount: formatCents(l.amountCents), amountSource: '' })),
  }
  const allLines = [...new Map(
    [...store.statementLines({ voucherNo: input.voucherNo }), ...lines].map(line => [line.id, line]),
  ).values()]
  const mismatch = statementMismatch(pack.payload, posting, allLines)
  if (mismatch) return mismatch
  store.transaction(() => {
    for (const id of lineIds) store.attachStatementLine(id, voucher.id)
    store.addEvidence(voucher.id, 'settlement')
  })
  return { accepted: true as const, voucherNo: input.voucherNo, statementLineIds: lineIds }
}

/** 发票和流水由核票、挂流水那两步自动算作凭据，这里不收。 */
const AUTOMATIC_ROLES = new Set(['invoice', 'settlement'])

/**
 * 给一张已记的凭证补挂凭据（合同、收据、出资协议之类），用于记账时手上没有、后来拿到了的情况。
 * 只收这张凭证还缺的那几种；已结账的月份、作废的凭证不改。
 */
export function addEvidence(store: BookStore, input: { voucherNo: string; roles: readonly string[] }) {
  const company = store.company()
  if (!company) return refuse('NO_BOOK', '本机还没有账本。')
  if (company.isSample) return refuse('SAMPLE_BOOK', '样本账不改。')
  const [voucher] = store.vouchers({ voucherNo: input.voucherNo })
  if (!voucher) return refuse('VOUCHER_NOT_FOUND', `没有凭证 ${input.voucherNo}。`)
  if (voucher.voided) return refuse('VOUCHER_VOIDED', `凭证 ${input.voucherNo} 已经作废了。`)
  const periodKey = voucher.voucherDate.slice(0, 7)
  if (store.lockedPeriods().includes(periodKey)) return refuse('PERIOD_LOCKED', `${periodKey} 已经结账，凭证不能再改。`)
  const roles = [...new Set(input.roles)]
  if (roles.length === 0) return refuse('ROLES_REQUIRED', '要说明补的是哪种凭据。')
  const automatic = roles.filter((r) => AUTOMATIC_ROLES.has(r))
  if (automatic.length)
    return refuse(
      'ROLE_AUTOMATIC',
      '发票要先用 moneycome_check_invoice 核过、记账时带上发票号；流水要用 moneycome_link_statement 挂上。这两种不在这里补。',
      {
        roles: automatic,
        recovery: 'moneycome_add_evidence 只用于补挂 contract/payroll_sheet/tax_certificate/receipt；发票走 check_invoice，流水走 link_statement。',
      },
    )
  const missing = missingEvidenceRoles(voucher.requiredRoles, voucher.evidenceRoles, voucher.facts, voucher.eventKind)
  const notNeeded = roles.filter((r) => !missing.includes(r))
  if (notNeeded.length)
    return refuse('ROLE_NOT_MISSING', `${input.voucherNo} 不缺这些凭据：${notNeeded.join('、')}。`, {
      missingEvidence: missing,
      recovery: missing.length ? `该凭证当前仅缺：${missing.join('、')}。` : '该凭证凭据已齐备，无需补挂。',
    })
  const remainingMissing = missing.filter((r) => !roles.includes(r))
  const resolvedNames = new Set(roles.flatMap((r) => [r.toLowerCase(), evidenceRoleName(r)]))
  store.transaction(() => {
    for (const role of roles) store.addEvidence(voucher.id, role)
    // 联动同步与该凭证关联的待办缺件，避免补齐凭据后残留僵尸待办。
    for (const matter of store.pendingWorkMatters()) {
      if (matter.missing.length === 0) continue
      const matchesVoucher = matter.voucherNo === voucher.voucherNo || matter.title.includes(voucher.voucherNo)
      if (!matchesVoucher) continue
      const nextMissing = remainingMissing.length === 0
        ? []
        : matter.missing.filter((item) => !resolvedNames.has(item.trim().toLowerCase()) && !resolvedNames.has(evidenceRoleName(item)))
      if (nextMissing.length !== matter.missing.length) {
        store.updateWorkMatter({ ...matter, missing: nextMissing })
      }
    }
  })
  return { accepted: true as const, voucherNo: input.voucherNo, added: roles, missingEvidence: remainingMissing }
}

/** 某月记了哪些凭证。 */
export function listVouchers(store: BookStore, periodKey: string) {
  return store.vouchers({ periodKey }).map((v) => ({
    voucherNo: v.voucherNo,
    date: v.voucherDate,
    summary: v.summary,
    legs: legView(v.legs.map((l) => ({ ...l, amount: formatCents(l.amountCents) }))),
    missingEvidence: missingEvidenceRoles(v.requiredRoles, v.evidenceRoles, v.facts, v.eventKind),
  }))
}

/** 校验作废条件并汇总原凭证与关联票据流水，供审批和作废共用。 */
export function prepareVoidVoucher(
  store: BookStore,
  transferKinds: readonly string[],
  input: { voucherNo: string; reason: string },
) {
  const [voucher] = store.vouchers({ voucherNo: input.voucherNo })
  if (!voucher) return refuse('VOUCHER_NOT_FOUND', `没有凭证 ${input.voucherNo}。`)
  if (voucher.voided) return refuse('VOUCHER_VOIDED', `凭证 ${input.voucherNo} 已经作废了。`)
  if (store.company()?.isSample) return refuse('SAMPLE_BOOK', '样本账不改。')
  const periodKey = voucher.voucherDate.slice(0, 7)
  if (store.lockedPeriods().includes(periodKey)) return refuse('PERIOD_LOCKED', `${periodKey} 已经结账，凭证不能再作废。`)
  if (transferKinds.includes(voucher.eventKind)) return refuse('TRANSFER_VOUCHER', '结账生成的结转凭证不能单独作废。')
  if (voucher.eventKind === REVERSAL_KIND) {
    const original = store.voucherReference(voucher.voucherNo, 'correction.reverses')
    const correction = original ? store.voucherLinkedTo('correction.of', original) : undefined
    if (correction)
      return refuse('CORRECTION_ACTIVE', `还有有效更正凭证 ${correction}。要撤回本次更正，请先作废尚未结账的更正凭证，再作废冲销凭证。`, { correctionVoucherNo: correction })
  }
  const consumerBlock = checkActiveSourceConsumers(store, voucher.voucherNo, '作废')
  if (consumerBlock) return consumerBlock
  const reason = input.reason.trim()
  if (reason.length < VOID_REASON_MIN_LENGTH || reason.length > VOID_REASON_MAX_LENGTH)
    return refuse('REASON_REQUIRED', `作废要写清原因，${VOID_REASON_MIN_LENGTH} 到 ${VOID_REASON_MAX_LENGTH} 个字。`)
  const linkedInvoiceNumber = store.invoiceForVoucher(voucher.id)?.invoiceNumber
  return {
    accepted: true as const,
    companyName: store.company()?.name ?? '未开账',
    voucher,
    periodKey,
    reason,
    legs: legView(voucher.legs.map((l) => ({ ...l, amount: formatCents(l.amountCents) }))),
    ...(linkedInvoiceNumber ? { linkedInvoiceNumber } : {}),
    linkedStatementLineCount: store.statementLines({ voucherNo: voucher.voucherNo }).length,
  }
}

/**
 * 作废一张记错的凭证。只能作废还没结账的月份里、按业务记的凭证；结账时生成的结转凭证不能单独作废。
 * 作废不删记录，挂在上面的发票和流水解开，可以重新记。
 */
export function voidVoucher(
  store: BookStore,
  transferKinds: readonly string[],
  input: { voucherNo: string; reason: string },
  now: Date,
) {
  const prepared = prepareVoidVoucher(store, transferKinds, input)
  if (!prepared.accepted) return prepared
  store.transaction(() => store.voidVoucher(prepared.voucher.id, prepared.reason, now))
  return { accepted: true as const, voucherNo: prepared.voucher.voucherNo, voided: true }
}
