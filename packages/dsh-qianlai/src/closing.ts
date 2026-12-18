import {
  formatCents,
  runClosingChecks,
  type ClosingBlocker,
  type ClosingCheckId,
  type LedgerPosting,
} from '@moneycome/fintax-core'

import { effectiveCompanyFacts } from './company-onboarding.js'
import { effectiveEvidenceRoles, postingGuide } from './entries.js'
import { bankSubjectCode, housingFundMetadata, type HousingFundPackMetadata } from './pack-meta.js'
import type { LoadedPack } from './pack.js'
import { monthRange, PERIOD_KEY, previousPeriod, refuse, todayInChina } from './period.js'
import { balanceTransferItems, readProfit } from './reports.js'
import { lineView } from './statements.js'
import type { BookStore } from './store.js'

const CHECK_NAMES: Record<ClosingCheckId, string> = {
  statement_complete: '银行流水这个月每一天都交齐了',
  funds_explained: '每笔流水都说清了是什么钱、记了账',
  evidence_sufficient: '每笔账该有的凭据都有',
  ledger_balanced: '每张凭证借贷平衡',
  closing_items_done: '月末该做的计提、结转都做了',
  previous_period_locked: '上个月已经结账',
}

export const EVIDENCE_ROLE_NAMES: Readonly<Record<string, string>> = {
  invoice: '发票',
  contract: '合同',
  settlement: '银行回单或流水',
  payroll_sheet: '工资表',
  tax_certificate: '完税凭证',
  receipt: '付款凭证或报销说明',
  bank_statement: '银行对账单',
  bank_receipt: '银行回单',
  social_receipt: '社保缴费证明',
  housing_fund_receipt: '公积金缴费证明',
  reimbursement: '报销单',
  expense_note: '报销说明',
  payment_voucher: '付款凭证',
  voucher: '凭据',
}

const EVIDENCE_ROLE_SHORT_LABELS: Readonly<Record<string, string>> = {
  invoice: '发票',
  contract: '合同',
  settlement: '银行回单',
  payroll_sheet: '工资表',
  tax_certificate: '完税凭证',
  receipt: '收据或凭据',
  bank_statement: '银行流水',
  bank_receipt: '银行回单',
  social_receipt: '社保证明',
  housing_fund_receipt: '公积金证明',
  reimbursement: '报销单',
  expense_note: '报销说明',
  payment_voucher: '付款凭证',
  voucher: '凭据',
  付款凭证或报销说明: '收据或凭据',
  银行回单或流水: '银行回单',
}

const AUTOMATIC_EVIDENCE_ROLES = new Set(['invoice', 'settlement'])

export function evidenceRoleName(role: string): string {
  const trimmed = role.trim()
  const lower = trimmed.toLowerCase()
  return EVIDENCE_ROLE_NAMES[trimmed] ?? EVIDENCE_ROLE_NAMES[lower] ?? trimmed
}

/** 面向按钮的简短中文补传标签，避免把长句或英文角色码直接拼进 CTA 按钮。 */
export function shortEvidenceLabel(role: string): string {
  const trimmed = role.trim()
  const lower = trimmed.toLowerCase()
  const hit = EVIDENCE_ROLE_SHORT_LABELS[trimmed] ?? EVIDENCE_ROLE_SHORT_LABELS[lower]
  if (hit) return hit
  const normalized = evidenceRoleName(trimmed)
  const hitAfter = EVIDENCE_ROLE_SHORT_LABELS[normalized]
  if (hitAfter) return hitAfter
  return normalized.length <= 6 ? normalized : '材料'
}

const BANK_BALANCE_CHECK = '账上银行存款和银行流水的余额对得上'

/** 还没交过流水、但这个月有银行收付的账户，在结账检查里用这个名字。 */
const UNREGISTERED_BANK_ACCOUNT = '银行账户（还没交过流水）'

function validPeriod(store: BookStore, periodKey: string, now: Date) {
  const company = store.company()
  if (!company) return refuse('NO_BOOK', '本机还没有账本。')
  if (!PERIOD_KEY.test(periodKey)) return refuse('PERIOD_INVALID', `月份要写成 YYYY-MM，收到的是 ${periodKey}。`)
  if (periodKey < company.accountingStartMonth && !store.historicalOpening(periodKey))
    return refuse('PERIOD_BEFORE_BOOK', `这本账从 ${company.accountingStartMonth} 开始记，没有 ${periodKey} 的账。`)
  if (periodKey > todayInChina(now).slice(0, 7)) return refuse('PERIOD_FUTURE', `${periodKey} 还没到。`)
  return company
}

/**
 * 月末账上银行存款，和各账户流水推出的月末余额之和核对。
 * 每个账户的月末余额 = 盖住月末那份流水的期初余额 + 这份流水里月末及以前的收支。
 * 流水没交齐时先不核，免得同一个缺口报两遍。
 */
export function bankBalanceCheck(store: BookStore, bankSubject: string, periodKey: string, statementsComplete: boolean) {
  const blockers: Record<string, unknown>[] = []
  if (!statementsComplete) {
    blockers.push({ kind: 'bank_balance_pending', message: '银行流水交齐以后再核对余额。' })
    return { check: BANK_BALANCE_CHECK, passed: false, blockers }
  }
  const monthEnd = monthRange(periodKey).to
  const imports = store.statementCoverage()
  const accounts: { account: string; balance: string }[] = []
  let statementTotal = 0n
  for (const account of [...new Set(imports.map((i) => i.accountRef))]) {
    const covering = imports.find((i) => i.accountRef === account && i.from <= monthEnd && i.to >= monthEnd)
    // 流水只到月中、之后再没交过的账户，结账检查的「流水交齐」已经管了，这里不重复报。
    if (!covering) continue
    if (covering.openingBalanceCents === null) {
      blockers.push({ kind: 'statement_balance_unknown', account, from: covering.from, to: covering.to })
      continue
    }
    const moved = store.statementLines({ importId: covering.id, to: monthEnd }).reduce((sum, l) => sum + l.signedCents, 0n)
    const balance = covering.openingBalanceCents + moved
    statementTotal += balance
    accounts.push({ account, balance: formatCents(balance) })
  }
  if (blockers.length) return { check: BANK_BALANCE_CHECK, passed: false, blockers }
  const book = store.movements(periodKey).find((m) => m.subjectCode === bankSubject)?.netDebitCents ?? 0n
  if (book !== statementTotal)
    blockers.push({
      kind: 'bank_balance_mismatch',
      bookBalance: formatCents(book),
      statementBalance: formatCents(statementTotal),
      difference: formatCents(book - statementTotal),
      accounts,
      openingBalancesEntered: store.openingBalancesSetAt() !== undefined,
    })
  return { check: BANK_BALANCE_CHECK, passed: blockers.length === 0, blockers }
}

/** 当月无公积金参保/缴费/凭证记录，且老板已明确确认不交公积金或核对工资表全员个人公积金均为 0 时，不强求零金额公积金计提。 */
function housingFundConfirmedZero(
  store: BookStore,
  periodKey: string,
  housing: HousingFundPackMetadata,
  vouchers: readonly { readonly eventKind: string; readonly legs: readonly { readonly subjectCode: string }[] }[],
): boolean {
  const paymentKinds = new Set(housing.paymentEventKinds)
  const withholdingCodes = new Set(housing.withholdingSubjectCodes)
  if (vouchers.some(v => paymentKinds.has(v.eventKind) || v.legs.some(l => withholdingCodes.has(l.subjectCode)))) return false
  const housingContrib = store.workEventsByOperation('local-work:benefit-contribution', { periodKey, subKey: 'housing' })
  if (housingContrib.length > 0) return false
  const housingEnroll = store.workEventsByOperation('local-work:benefit-enrollment', { periodKey, subKey: 'housing' })
  if (housingEnroll.length > 0) return false
  if (store.companyFacts()[housing.optOutFactKey] === 'no') return true
  const draft = store.workEventsByOperation('local-work:payroll-draft', { periodKey })[0]
  const rows = Array.isArray(draft?.result?.rows) ? (draft.result.rows as { personalHousing?: string }[]) : []
  return rows.length > 0 && rows.every(r => r.personalHousing === '0.00')
}

function runChecks(store: BookStore, pack: LoadedPack, periodKey: string, startMonth: string, now: Date) {
  const range = monthRange(periodKey)
  const businessDate = todayInChina(now)
  const periodEnded = range.to < businessDate
  const statementRange = { from: range.from, to: periodEnded ? range.to : businessDate }
  const transferIds = new Set(balanceTransferItems(pack.payload).map((i) => i.itemId))
  const vouchers = store.vouchers({ periodKey }).filter((v) => !transferIds.has(v.eventKind))
  const lines = store.statementLines(range)

  const coverage = new Map<string, { from: string; to: string }[]>()
  for (const c of store.statementCoverage()) {
    if (c.to >= startMonth + '-01') coverage.set(c.accountRef, [...(coverage.get(c.accountRef) ?? []), c])
  }
  const bankSubject = bankSubjectCode(pack.payload)
  if (coverage.size === 0 && bankSubject && vouchers.some((v) => v.legs.some((l) => l.subjectCode === bankSubject)))
    coverage.set(UNREGISTERED_BANK_ACCOUNT, [])

  const completedClosingItemIds = [...new Set(vouchers.map((v) => v.eventKind))]
  const housing = housingFundMetadata(pack.payload)
  if (housing && housingFundConfirmedZero(store, periodKey, housing, vouchers) && !completedClosingItemIds.includes(housing.closingItemId)) {
    completedClosingItemIds.push(housing.closingItemId)
  }

  const prev = previousPeriod(periodKey)
  const report = runClosingChecks({
    periodRange: range,
    previousPeriod:
      periodKey === startMonth
        ? { kind: 'first_period' }
        : { kind: store.lockedPeriods().includes(prev) ? 'locked' : 'open', periodKey: prev },
    accounts: [...coverage].map(([accountRef, coveredRanges]) => ({ accountRef, coveredRanges, requiredRange: statementRange })),
    unexplainedTransactionRefs: lines.filter((l) => !l.voucherNo).map((l) => String(l.id)),
    events: vouchers.map((v) => ({
      eventRef: v.voucherNo,
      eventKind: v.eventKind,
      evidenceRoles: effectiveEvidenceRoles(v.evidenceRoles, v.facts, v.eventKind),
      requiredRoles: v.requiredRoles,
      postingIssue: null,
    })),
    vouchers: vouchers.map((v) => ({
      voucherRef: v.voucherNo,
      debitMinor: v.legs.filter((l) => l.direction === 'debit').reduce((s, l) => s + l.amountCents, 0n),
      creditMinor: v.legs.filter((l) => l.direction === 'credit').reduce((s, l) => s + l.amountCents, 0n),
    })),
    completedClosingItemIds,
    entityFacts: effectiveCompanyFacts(store),
    pack: {
      evidenceRequirements: pack.payload.evidenceRequirements,
      // 按余额结转的那一项（损益结转）是结账这一步自己做的，不在检查里等它。
      closingItems: pack.payload.closingItems.filter((i) => !transferIds.has(i.itemId)),
    },
  })

  const lineById = new Map(lines.map((l) => [String(l.id), l]))
  const voucherByNo = new Map(vouchers.map((v) => [v.voucherNo, v]))
  const itemName = (id: string) => pack.payload.closingItems.find((i) => i.itemId === id)?.itemName ?? id
  const recoveryHints: {
    readonly kind: string
    readonly target?: string
    readonly missingRoles?: readonly string[]
    readonly action: string
  }[] = []
  const seenRecovery = new Set<string>()
  const addRecovery = (hint: { kind: string; target?: string; missingRoles?: readonly string[]; action: string }) => {
    const key = `${hint.kind}:${hint.target ?? ''}`
    if (seenRecovery.has(key)) return
    seenRecovery.add(key)
    recoveryHints.push(hint)
  }

  const describe = (b: ClosingBlocker) => {
    switch (b.kind) {
      case 'statement_gap':
        addRecovery({
          kind: b.kind,
          target: `${b.accountRef} ${b.from}..${b.to}`,
          action: '补传该缺口日期段的银行对账单并用 moneycome_import_statement 导入。',
        })
        return { kind: b.kind, account: b.accountRef, from: b.from, to: b.to }
      case 'unexplained_transaction': {
        const line = lineById.get(b.transactionRef)
        addRecovery({
          kind: b.kind,
          action: '问清未关联流水用途后，未记账用 moneycome_record_entry(statementLineIds) 入账；已按发票记过账用 moneycome_link_statement 关联。',
        })
        return { kind: b.kind, ...(line ? lineView(line) : { lineId: b.transactionRef }) }
      }
      case 'evidence_missing': {
        const v = voucherByNo.get(b.eventRef)
        const declarable = b.missingRoles.filter(r => !AUTOMATIC_EVIDENCE_ROLES.has(r))
        addRecovery({
          kind: b.kind,
          target: b.eventRef,
          missingRoles: [...b.missingRoles],
          action: declarable.length
            ? `老板确认手上已有对应材料即可直接调 moneycome_add_evidence({ voucherNo: "${b.eventRef}", roles: ${JSON.stringify(declarable)} }) 补挂（无需上传合同或报销单原件）；发票走 moneycome_check_invoice，流水走 moneycome_link_statement。`
            : '发票须先用 moneycome_check_invoice 核对并关联，银行流水须用 moneycome_link_statement 关联，不走 moneycome_add_evidence。',
        })
        return {
          kind: b.kind,
          voucherNo: b.eventRef,
          summary: v?.summary,
          missing: b.missingRoles.map(evidenceRoleName),
        }
      }
      case 'closing_item_pending': {
        const item = { kind: b.kind, itemId: b.itemId, itemName: itemName(b.itemId) }
        const guide = postingGuide(pack.payload, b.itemId)
        if (guide.accepted && guide.variants?.length) {
          const unsupported = guide.variants.filter(
            (v): v is typeof v & { supported: false; reason: string } =>
              'supported' in v && v.supported === false && 'reason' in v && typeof v.reason === 'string',
          )
          if (unsupported.length === guide.variants.length) {
            const reasons = [...new Set(unsupported.map(v => v.reason))]
            return { ...item, requiresManualReview: true, message: reasons.join(' ') }
          }
        }
        addRecovery({
          kind: b.kind,
          target: b.itemId,
          action: `先调 moneycome_posting_guide({ eventKind: "${b.itemId}" }) 查看所需 facts 与金额来源，再用 moneycome_record_entry 入账。`,
        })
        return item
      }
      case 'entity_fact_unknown':
        addRecovery({
          kind: b.kind,
          target: b.factKey,
          action: `向老板明确确认后，用 moneycome_set_company_facts({ facts: { "${b.factKey}": "yes" 或 "no" } }) 记录。`,
        })
        return { kind: b.kind, factKey: b.factKey, itemName: itemName(b.itemId) }
      case 'voucher_unbalanced':
        return {
          kind: b.kind,
          voucherNo: b.voucherRef,
          debit: formatCents(b.debitMinor),
          credit: formatCents(b.creditMinor),
        }
      default:
        return b
    }
  }
  const checks: { check: string; passed: boolean; blockers: object[] }[] = report.checks.map((c) => ({
    check: c.checkId === 'statement_complete' && !periodEnded
      ? `银行流水覆盖检查截至 ${statementRange.to}`
      : CHECK_NAMES[c.checkId],
    passed: c.passed,
    blockers: c.blockers.map(describe),
  }))
  if (bankSubject) {
    const complete = report.checks.find((c) => c.checkId === 'statement_complete')?.passed ?? true
    const bankCheck = periodEnded
      ? bankBalanceCheck(store, bankSubject, periodKey, complete)
      : { check: BANK_BALANCE_CHECK, passed: false, blockers: [{ kind: 'bank_balance_pending', message: '月末余额待本期结束后核对。' }] }
    if (bankCheck.blockers.some(b => (b as { kind?: string }).kind === 'bank_balance_mismatch')) {
      addRecovery({
        kind: 'bank_balance_mismatch',
        action: '核对期初银行存款余额、是否漏导银行流水，以及已记凭证银行存款金额是否与流水一致。',
      })
    }
    checks.push(bankCheck)
  }
  const openingConfirmed = store.openingBalancesSetAt() !== undefined
  const corrections = store.pendingCorrections(periodKey)
  if (corrections.length) {
    addRecovery({
      kind: 'correction_pending',
      action: '请用 moneycome_record_entry 并传 correctsVoucherNo 在本月补记更正凭证。',
    })
    checks.push({
      check: '已确认在本月补记的更正凭证已入账', passed: false,
      blockers: corrections.map(row => ({ kind: 'correction_pending', ...row, replacementPeriod: periodKey })),
    })
  }
  if (!openingConfirmed) {
    addRecovery({
      kind: 'opening_balances_unconfirmed',
      action: '用 moneycome_set_opening_balances 录入起账月初科目余额（若老板明确确认全为零则传空列表 []）。',
    })
  }
  checks.push(
    { check: '期初余额已经确认（含全零）', passed: openingConfirmed, blockers: openingConfirmed ? [] : [{ kind: 'opening_balances_unconfirmed' }] },
    { check: '本月业务期间已经结束', passed: periodEnded, blockers: periodEnded ? [] : [{ kind: 'period_not_ended', periodKey }] },
  )
  return {
    businessDate,
    periodEnded,
    statementRange,
    canClose: checks.every((c) => c.passed),
    checks,
    ...(recoveryHints.length ? { recoveryHints } : {}),
    atClose: [...transferIds].map(itemName),
  }
}

/** 某月能不能结账：逐项检查，不短路，每一项卡在哪都列出来。 */
export function closingCheck(store: BookStore, pack: LoadedPack, periodKey: string, now: Date) {
  const company = validPeriod(store, periodKey, now)
  if ('accepted' in company) return company
  if (store.lockedPeriods().includes(periodKey)) {
    const history = periodKey < company.accountingStartMonth
    return { accepted: true as const, periodKey, locked: true, canClose: false,
      message: history ? `${periodKey} 的历史补账已核对并确认。` : `${periodKey} 已经结过账了。` }
  }
  return {
    accepted: true as const,
    periodKey,
    isSampleBook: company.isSample,
    locked: false,
    ...runChecks(store, pack, periodKey, company.accountingStartMonth, now),
  }
}

/** 按会计包结转当月损益。调用者在核对通过的事务内执行。 */
export function postBalanceTransfers(store: BookStore, pack: LoadedPack, periodKey: string, now: Date): string[] {
  const subjects = new Map(pack.payload.catalogs[0]!.subjects.map((s) => [s.subjectCode, s]))
  const posted: string[] = []
  for (const item of balanceTransferItems(pack.payload)) {
    const transfer = item.balanceTransfer!
    const inScope = new Set(
      pack.payload.reportLines.filter((l) => l.reportId === transfer.fromReportId).flatMap((l) => l.subjectCodes),
    )
    const legs: LedgerPosting['legs'][number][] = []
    let net = 0n
    for (const m of store.movements(periodKey, periodKey)) {
      if (!inScope.has(m.subjectCode) || m.netDebitCents === 0n) continue
      // 借方余额就贷方冲平，贷方余额就借方冲平。
      const debit = m.netDebitCents < 0n
      const amount = debit ? -m.netDebitCents : m.netDebitCents
      net += debit ? amount : -amount
      legs.push({ direction: debit ? 'debit' : 'credit', subjectCode: m.subjectCode, subjectName: m.subjectName, amount: formatCents(amount), amountSource: 'balance' })
    }
    if (legs.length === 0) continue
    const target = subjects.get(transfer.toSubjectCode)!
    if (net !== 0n)
      legs.push({
        direction: net > 0n ? 'credit' : 'debit',
        subjectCode: target.subjectCode,
        subjectName: target.subjectName,
        amount: formatCents(net > 0n ? net : -net),
        amountSource: 'balance',
      })
    const saved = store.postVoucher({
      periodKey,
      voucherDate: monthRange(periodKey).to,
      summary: `${periodKey} ${item.itemName}`,
      eventKind: item.itemId,
      facts: {},
      posting: { eventId: `close-${periodKey}-${item.itemId}`, packRef: pack.packRef, ruleId: item.itemId, legs },
      requiredRoles: [],
      evidenceRoles: [],
      now,
    })
    posted.push(saved.voucherNo)
  }
  return posted
}

/** 校验月末结账条件并汇总本期凭证、利润与待结转项，供审批和结账共用。 */
export function prepareClosePeriod(store: BookStore, pack: LoadedPack, periodKey: string, now: Date) {
  const company = validPeriod(store, periodKey, now)
  if ('accepted' in company) return company
  if (company.isSample) return refuse('SAMPLE_BOOK', '样本账只用来演示，不结账。')
  if (store.lockedPeriods().includes(periodKey)) return refuse('PERIOD_LOCKED', `${periodKey} 已经结过账了。`)
  const checks = runChecks(store, pack, periodKey, company.accountingStartMonth, now)
  if (!checks.canClose) return refuse('CLOSING_BLOCKED', '还有没过的检查项，这个月先不能结账。', checks.checks.filter((c) => !c.passed))

  const profit = store.postedPeriods().includes(periodKey) ? readProfit(store, pack, periodKey) : undefined
  return {
    accepted: true as const,
    companyName: company.name,
    periodKey,
    voucherCount: store.vouchers({ periodKey }).length,
    transferItems: checks.atClose,
    ...(profit && profit.accepted ? { profit: profit.month.totals } : {}),
  }
}

/** 全部检查通过后结转并锁月。 */
export function closePeriod(store: BookStore, pack: LoadedPack, periodKey: string, now: Date) {
  const prepared = prepareClosePeriod(store, pack, periodKey, now)
  if (!prepared.accepted) return prepared

  const posted = store.transaction(() => {
    const vouchers = postBalanceTransfers(store, pack, periodKey, now)
    store.lockPeriod(periodKey, now)
    // 结账锁月通过后同步清空当月残留的缺件待办，防止锁月后继续挂出过期提醒。
    for (const matter of store.pendingWorkMatters()) {
      if (matter.period === periodKey && matter.missing.length > 0) {
        store.updateWorkMatter({ ...matter, missing: [] })
      }
    }
    return vouchers
  })
  return {
    accepted: true as const,
    periodKey,
    locked: true,
    transferVouchers: posted,
    ...(prepared.profit !== undefined ? { profit: prepared.profit } : {}),
  }
}
