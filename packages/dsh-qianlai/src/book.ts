import { formatCents, parseAmountToCents } from '@moneycome/fintax-core'

import { bankRegistrationView } from './bank-accounts.js'
import { effectiveCompanyFacts } from './company-onboarding.js'
import { dueSoon } from './deadlines.js'
import { optionalCompanyFactLabels } from './pack-meta.js'
import type { LoadedPack } from './pack.js'
import { PERIOD_KEY, previousPeriod, refuse, todayInChina } from './period.js'
import { readPersonalAdvances } from './personal-advances.js'
import { openingReferencedBalanceUsages } from './referenced-balances.js'
import { balanceTransferItems } from './reports.js'
import { bankAccounts, unrecordedStatementLines } from './statements.js'
import type { BookStore, SubjectMovement } from './store.js'

/** 账本现在是什么样：哪家企业、是不是样本账、记到哪个月、结到哪个月、还有什么没处理、近期要办的事。 */
export function bookStatus(
  store: BookStore,
  options?: { pack: LoadedPack; now?: Date; includeDeadlines?: boolean },
) {
  const company = store.company()
  if (!company) return refuse('NO_BOOK', '本机还没有账本。')
  const facts = effectiveCompanyFacts(store)
  const effectiveNow = options?.now ?? new Date()
  const registration = bankRegistrationView(store, todayInChina(effectiveNow))
  const advances = options?.pack && !company.isSample ? readPersonalAdvances(store, options.pack.payload) : undefined
  const includeDeadlines = Boolean(options?.pack && options?.now && options.includeDeadlines !== false)
  return {
    accepted: true as const,
    company: company.name,
    isSampleBook: company.isSample,
    accountingStartMonth: company.accountingStartMonth,
    openingBalancesEntered: store.openingBalancesSetAt() !== undefined,
    bankAccounts: bankAccounts(store),
    bankRegistration: registration,
    postedPeriods: store.postedPeriods(),
    closedPeriods: store.lockedPeriods(),
    companyFacts: facts,
    invoicesNotRecorded: store.pendingInvoices().map((i) => ({ invoiceNumber: i.invoiceNumber, issueDate: i.issueDate })),
    statementLinesNotRecorded: unrecordedStatementLines(store).length,
    ...(advances
      ? {
          personalAdvances: {
            totalRemaining: advances.totalRemaining,
            openingSourceEvent: advances.openingSourceEvent,
            unpaid: advances.items
              .filter(item => item.remainingCents > 0n)
              .map(item => ({
                sourceEvent: item.sourceEvent,
                summary: item.summary,
                creditor: item.creditor,
                original: item.originalAmount,
                repaid: item.repaidAmount,
                remaining: item.remainingAmount,
              })),
          },
        }
      : {}),
    recentWork: store.workEvents(undefined, 5),
    continuation: 'recentWork 是同一本机账本的业务记录，笔记未核实，preview 不代表已记账或已获确认；有记录时先核对当前事项再继续，不重复已完成操作。更多记录可用 moneycome_work_progress 分页读取。',
    ...(includeDeadlines
      ? { businessDate: todayInChina(options!.now!), dueSoon: dueSoon(store, options!.pack, options!.now!) }
      : {}),
  }
}

/** 校验开账参数与当前账本状态，供审批和开账共用。 */
export function prepareOpenBook(
  store: BookStore,
  input: { companyName: string; taxId?: string; accountingStartMonth: string; replaceSampleBook?: boolean },
) {
  const name = input.companyName.trim()
  if (!name) return refuse('NAME_REQUIRED', '要老板公司的全称。')
  if (!PERIOD_KEY.test(input.accountingStartMonth))
    return refuse('PERIOD_INVALID', `建账月份要写成 YYYY-MM，收到的是 ${input.accountingStartMonth}。`)
  const current = store.company()
  if (current && !current.isSample)
    return refuse('BOOK_EXISTS', `本机已经有「${current.name}」的账了。体验版一台电脑只记一家公司的账。`)
  if (current?.isSample && input.replaceSampleBook !== true)
    return refuse('CONFIRM_REQUIRED', '开账会清掉现在的样本账。老板同意后，带上 replaceSampleBook: true 再开。')
  const taxId = input.taxId?.trim() || undefined
  return {
    accepted: true as const,
    companyName: name,
    ...(taxId ? { taxId } : {}),
    accountingStartMonth: input.accountingStartMonth,
    replacesSampleBook: Boolean(current?.isSample),
    ...(current?.isSample ? { previousSampleName: current.name } : {}),
  }
}

/**
 * 开老板自己公司的账。账本里是样本账时，要老板同意清掉样本账（`replaceSampleBook: true`）才开；
 * 已经是老板自己的账时拒绝，免得把真账清掉。
 */
export function openBook(
  store: BookStore,
  input: { companyName: string; taxId?: string; accountingStartMonth: string; replaceSampleBook?: boolean },
) {
  const prepared = prepareOpenBook(store, input)
  if (!prepared.accepted) return prepared
  store.transaction(() => {
    store.clearBook()
    store.createCompany({
      name: prepared.companyName,
      ...(prepared.taxId ? { taxId: prepared.taxId } : {}),
      accountingStartMonth: prepared.accountingStartMonth,
      isSample: false,
    })
  })
  return { accepted: true as const, company: prepared.companyName, accountingStartMonth: prepared.accountingStartMonth }
}

/** 校验公司基本情况参数，防止写入空对象、未知键或非法取值。 */
export function prepareCompanyFacts(store: BookStore, pack: LoadedPack, facts: Readonly<Record<string, string>>) {
  const company = store.company()
  if (!company) return refuse('NO_BOOK', '本机还没有账本。')
  if (company.isSample) return refuse('SAMPLE_BOOK', '样本账的情况是编好的，不改。先用 moneycome_open_book 开老板自己的账。')
  const entries = Object.entries(facts)
  if (!entries.length) return refuse('FACT_EMPTY', '请至少提供一项要记录的公司情况。')
  const known = new Map<string, string[]>()
  for (const item of pack.payload.closingItems)
    for (const cond of item.requiredWhen) known.set(cond.factKey, [...(known.get(cond.factKey) ?? []), item.itemName])
  for (const [factKey, labels] of optionalCompanyFactLabels(pack.payload)) {
    if (!known.has(factKey)) known.set(factKey, labels)
  }
  const unknown = entries.map(([k]) => k).filter((k) => !known.has(k))
  if (unknown.length)
    return refuse('FACT_UNKNOWN', `会计包里没有这些情况：${unknown.join('、')}。`, {
      knownFacts: Object.fromEntries([...known].map(([k, items]) => [k, items.join('、')])),
    })
  const invalid = entries.filter(([, v]) => v !== 'yes' && v !== 'no')
  if (invalid.length) return refuse('FACT_VALUE_INVALID', '取值只能是 yes 或 no。', Object.fromEntries(invalid))
  return {
    accepted: true as const,
    companyName: company.name,
    items: entries.map(([key, value]) => ({
      factKey: key,
      value,
      affects: (known.get(key) ?? []).join('、'),
    })),
  }
}

/**
 * 记下公司的几件基本情况（有没有固定资产、有没有发工资……），结账检查靠它判断哪些月末事项要做。
 * 只收会计包期末事项里用到的那几项，取值 yes 或 no。
 */
export function setCompanyFacts(store: BookStore, pack: LoadedPack, facts: Readonly<Record<string, string>>) {
  const prepared = prepareCompanyFacts(store, pack, facts)
  if (!prepared.accepted) return prepared
  store.transaction(() => {
    for (const item of prepared.items) store.setCompanyFact(item.factKey, item.value)
  })
  return { accepted: true as const, companyFacts: store.companyFacts() }
}

export interface OpeningBalanceInput {
  readonly subjectCode: string
  /** 余额在借方（debit）还是贷方（credit）。 */
  readonly side: string
  /** 元，不带符号。 */
  readonly amount: string
}

const openingView = (rows: readonly SubjectMovement[]) =>
  rows.map((r) => ({
    subjectCode: r.subjectCode,
    subjectName: r.subjectName,
    side: r.netDebitCents > 0n ? ('借' as const) : ('贷' as const),
    balance: formatCents(r.netDebitCents > 0n ? r.netDebitCents : -r.netDebitCents),
  }))

/** 校验交接科目表。损益科目以当期结转后的余额衔接，借贷必须平衡。 */
export function validateOpeningRows(pack: LoadedPack, balances: readonly OpeningBalanceInput[]) {
  const subjects = new Map(pack.payload.catalogs[0]!.subjects.map((s) => [s.subjectCode, s.subjectName]))
  const profitScope = new Set(
    balanceTransferItems(pack.payload).flatMap((item) =>
      pack.payload.reportLines.filter((l) => l.reportId === item.balanceTransfer!.fromReportId).flatMap((l) => l.subjectCodes),
    ),
  )
  const codes = balances.map((b) => b.subjectCode)
  const unknown = codes.filter((c) => !subjects.has(c))
  if (unknown.length) return refuse('SUBJECT_UNKNOWN', `会计包的科目表里没有这些科目：${unknown.join('、')}。`)
  const profitAndLoss = codes.filter((c) => profitScope.has(c))
  if (profitAndLoss.length)
    return refuse(
      'SUBJECT_PROFIT_AND_LOSS',
      `损益类科目没有期初余额：${profitAndLoss.map((c) => `${c} ${subjects.get(c)}`).join('、')}。年内的累计利润录在本年利润（4103），以前年度的录在利润分配—未分配利润（4104）。`,
    )
  const repeated = codes.filter((c, i) => codes.indexOf(c) !== i)
  if (repeated.length) return refuse('SUBJECT_REPEATED', `同一个科目录了不止一次：${[...new Set(repeated)].join('、')}。`)
  const badSide = balances.filter((b) => b.side !== 'debit' && b.side !== 'credit').map((b) => b.subjectCode)
  if (badSide.length) return refuse('SIDE_INVALID', `side 只能是 debit 或 credit：${badSide.join('、')}。`)
  const badAmount = balances.filter((b) => {
    const cents = parseAmountToCents(b.amount)
    return cents === undefined || cents < 0n
  })
  if (badAmount.length)
    return refuse('AMOUNT_INVALID', '金额写成不带符号的元，如 12345.60。', Object.fromEntries(badAmount.map((b) => [b.subjectCode, b.amount])))

  const rows: SubjectMovement[] = balances
    .map((b) => {
      const cents = parseAmountToCents(b.amount)!
      return { subjectCode: b.subjectCode, subjectName: subjects.get(b.subjectCode)!, netDebitCents: b.side === 'debit' ? cents : -cents }
    })
    .filter((r) => r.netDebitCents !== 0n)
  const debit = rows.reduce((sum, r) => (r.netDebitCents > 0n ? sum + r.netDebitCents : sum), 0n)
  const credit = rows.reduce((sum, r) => (r.netDebitCents < 0n ? sum - r.netDebitCents : sum), 0n)
  if (debit !== credit)
    return refuse('OPENING_UNBALANCED', '期初余额借方合计和贷方合计不相等。', {
      debitTotal: formatCents(debit),
      creditTotal: formatCents(credit),
      difference: formatCents(debit > credit ? debit - credit : credit - debit),
    })
  return { accepted: true as const, rows, debit, credit }
}

export function firstBalanceDifference(actual: readonly SubjectMovement[], expected: readonly SubjectMovement[]) {
  const actualByCode = new Map(actual.map(row => [row.subjectCode, row]))
  const expectedByCode = new Map(expected.map(row => [row.subjectCode, row]))
  const codes = [...new Set([...actualByCode.keys(), ...expectedByCode.keys()])].sort()
  for (const subjectCode of codes) {
    const found = actualByCode.get(subjectCode)
    const reference = expectedByCode.get(subjectCode)
    const got = found?.netDebitCents ?? 0n
    const want = reference?.netDebitCents ?? 0n
    if (got === want) continue
    const text = (cents: bigint) => cents === 0n ? '0.00' : (cents < 0n ? '贷方 ' : '借方 ') + formatCents(cents < 0n ? -cents : cents)
    return { subjectCode, subjectName: (found ?? reference)!.subjectName, actual: text(got), expected: text(want),
      difference: formatCents(got > want ? got - want : want - got) }
  }
  return undefined
}

/** 校验当前账本起账月的月初余额，供审批和写入共用。 */
export function prepareOpeningBalances(store: BookStore, pack: LoadedPack, balances: readonly OpeningBalanceInput[]) {
  const company = store.company()
  if (!company) return refuse('NO_BOOK', '本机还没有账本。')
  if (company.isSample) return refuse('SAMPLE_BOOK', '样本账的期初是编好的，不改。先用 moneycome_open_book 开老板自己的账。')
  if (store.lockedPeriods().includes(company.accountingStartMonth))
    return refuse('PERIOD_LOCKED', `建账那个月 ${company.accountingStartMonth} 已经结账，期初余额不能再改。`)

  const checked = validateOpeningRows(pack, balances)
  if (!checked.accepted) return checked
  const { rows, debit, credit } = checked
  const prior = previousPeriod(company.accountingStartMonth)
  if (store.historicalOpening(prior)) {
    const difference = firstBalanceDifference(rows, store.movements(prior))
    if (difference) return refuse('OPENING_LINKED_TO_HISTORY',
      `期初已与 ${prior} 的正式补账衔接。请先核对${difference.subjectName}的差异，再按账务更正处理。`, difference)
  }
  const currentAdvances = readPersonalAdvances(store, pack.payload)
  const openingAdvance = currentAdvances.items.find(item => item.kind === 'opening')
  if (openingAdvance && openingAdvance.repaidCents > 0n) {
    const nextRow = rows.find(row => row.subjectCode === currentAdvances.liabilitySubjectCode)
    const nextCredit = nextRow ? -nextRow.netDebitCents : 0n
    if (nextCredit < openingAdvance.repaidCents) {
      return refuse(
        'OPENING_ADVANCE_ALREADY_REPAID',
        `期初个人垫付已有 ${openingAdvance.repaidAmount} 元有效还款凭证，修改后的期初余额不能小于已还金额。请先作废对应还款凭证。`,
        { repaid: openingAdvance.repaidAmount, subjectCode: currentAdvances.liabilitySubjectCode },
      )
    }
  }
  for (const usage of openingReferencedBalanceUsages(store, pack.payload)) {
    const nextRow = rows.find(row => row.subjectCode === usage.subjectCode)
    const nextBalance = nextRow
      ? (usage.sourceDirection === 'debit' ? nextRow.netDebitCents : -nextRow.netDebitCents)
      : 0n
    // 若同时存在期初累计折旧等备抵科目，修改后的净额也不能低于已经消耗的累计金额
    let contraCents = 0n
    if (usage.consumptionSubjectCode && usage.consumptionSubjectCode !== usage.subjectCode) {
      const contraRow = rows.find(row => row.subjectCode === usage.consumptionSubjectCode)
      if (contraRow) {
        contraCents = usage.sourceDirection === 'debit' ? -contraRow.netDebitCents : contraRow.netDebitCents
        if (contraCents < 0n) contraCents = 0n
      }
    }
    if (nextBalance < usage.consumedCents + contraCents) {
      return refuse(
        'OPENING_REFERENCED_BALANCE_CONSUMED',
        `期初${usage.subjectName}（${usage.subjectCode}）已有 ${usage.consumedAmount} 元后续折旧、摊销、免征结转或暂估结算凭证，修改后的期初余额不能小于已消耗金额。请先作废对应后续凭证。`,
        { consumed: usage.consumedAmount, subjectCode: usage.subjectCode },
      )
    }
  }
  return {
    accepted: true as const,
    companyName: company.name,
    replacesExisting: store.openingBalancesSetAt() !== undefined,
    rows,
    summary: {
      accountingStartMonth: company.accountingStartMonth,
      balances: openingView(rows),
      debitTotal: formatCents(debit),
      creditTotal: formatCents(credit),
    },
  }
}

export function setOpeningBalances(store: BookStore, pack: LoadedPack, balances: readonly OpeningBalanceInput[], now: Date) {
  return store.transaction(() => {
    const prepared = prepareOpeningBalances(store, pack, balances)
    if (!prepared.accepted) return prepared
    store.setOpeningBalances(prepared.rows, now)
    return { accepted: true as const, ...prepared.summary }
  })
}
