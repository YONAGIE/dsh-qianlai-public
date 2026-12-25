import { formatCents } from '@moneycome/fintax-core'

import { accountDigits, bankFromRef, bankRegistrationView, sameBank } from './bank-accounts.js'
import { reviewBenefit } from './benefit-work.js'
import { closingCheck, evidenceRoleName, shortEvidenceLabel } from './closing.js'
import { effectiveCompanyFacts, onboardingBookStatus } from './company-onboarding.js'
import { currentWork, pendingPayrollPeriod, pendingTaxReview, staleFinancialReport } from './current-work.js'
import { deadlineTaxKind, recordedFilingReceipts, registeredVatCadence, upcomingDeadlines } from './deadlines.js'
import { missingEvidenceRoles } from './entries.js'
import { resolveTaxpayerIdentity } from './finance-metrics.js'
import { bankSubjectCode, payrollAndSocialEventKinds } from './pack-meta.js'
import { buildOnboardingBrief, type OnboardingBrief } from './onboarding-brief.js'
import { readOnboardingPractice, type OnboardingPracticeState } from './onboarding-practice.js'
import type { LoadedPack } from './pack.js'
import { reviewPayroll } from './payroll-work.js'
import { monthRange, PERIOD_KEY, previousPeriod, todayInChina } from './period.js'
import { readPersonalAdvances } from './personal-advances.js'
import { previewReport } from './report-export.js'
import { readProfit } from './reports.js'
import type { BookStore } from './store.js'
import { buildTaxFilingBrief, type TaxFilingBrief } from './tax-filing-guide.js'
import { buildWorkbenchSankey, type WorkbenchSankeyModel } from './workbench-sankey.js'

export type WorkbenchSubpage = 'home' | 'progress' | 'funds' | 'reports' | 'archive' | 'profile'
export type WorkbenchMenuKey = 'progress' | 'funds' | 'reports' | 'archive'

export interface WorkbenchAction {
  readonly label: string
  readonly intent: 'pick-files' | 'send-prompt' | 'open-subpage'
  readonly prompt?: string
  readonly subpage?: WorkbenchSubpage
}

export interface WorkbenchSnapshot {
  readonly accepted: true
  readonly ready: boolean
  readonly businessDate: string
  readonly company: {
    readonly name: string
    readonly taxIdTail?: string
    readonly accountingStartMonth: string
    readonly taxpayerIdentity: string
    readonly taxAuthority: string
    readonly accountingSystem: string
    readonly vatCadence: 'monthly' | 'quarterly' | 'unknown'
    readonly hasPayroll: boolean
    readonly hasSocial: boolean
    readonly openingBalancesEntered: boolean
    readonly onboardingSummary: readonly { readonly label: string; readonly value: string }[]
  } | null
  readonly activePeriod: string
  readonly periods: readonly {
    readonly periodKey: string
    readonly label: string
    readonly closed: boolean
    readonly historical: boolean
    readonly pendingCount: number
  }[]
  readonly pill: {
    readonly text: string
    readonly tone: 'ready' | 'attention' | 'done'
  }
  readonly dock: {
    readonly kind: string
    readonly label: string
    readonly summary: string
    readonly primaryAction: WorkbenchAction
    readonly secondarySubpage?: WorkbenchMenuKey
    readonly secondaryLabel?: string
  }
  readonly hero: {
    readonly badge: string
    readonly headline: string
    readonly detail: string
    readonly completedSteps: number
    readonly totalSteps: number
    readonly percent: number
    readonly ctaLabel: string
    readonly ctaIntent: WorkbenchAction['intent']
    readonly ctaPrompt?: string
    readonly ctaSubpage?: WorkbenchSubpage
  }
  readonly onboardingBrief?: OnboardingBrief
  readonly practice?: OnboardingPracticeState
  readonly sankey?: WorkbenchSankeyModel
  readonly menu: readonly {
    readonly key: WorkbenchMenuKey
    readonly title: string
    readonly subtitle: string
    readonly badge: string
    readonly tone: 'neutral' | 'attention' | 'done'
  }[]
  readonly subpages: {
    readonly progress: {
      readonly items: readonly {
        readonly id: string
        readonly title: string
        readonly status: 'done' | 'attention' | 'pending' | 'skipped'
        readonly statusText: string
        readonly detail: string
        readonly prompt?: string
      }[]
      readonly hiddenNotes: readonly string[]
      readonly exceptions: readonly {
        readonly id: string
        readonly kind: string
        readonly title: string
        readonly detail: string
        readonly actionLabel: string
        readonly intent: 'pick-files' | 'send-prompt'
        readonly prompt?: string
        readonly secondaryActionLabel?: string
        readonly secondaryPrompt?: string
      }[]
    }
    readonly funds: {
      readonly totalBalance: string
      readonly accounts: readonly {
        readonly accountRef: string
        readonly balance: string
        readonly openingBalance: string | null
        readonly coveredFrom: string | null
        readonly coveredTo: string | null
        readonly lineCount: number
        readonly unexplainedCount: number
      }[]
      readonly personalAdvanceNote?: string
      readonly personalAdvances?: {
        readonly totalRemaining: string
        readonly items: readonly {
          readonly sourceEvent: string
          readonly summary: string
          readonly creditor: string | null
          readonly originalAmount: string
          readonly repaidAmount: string
          readonly remainingAmount: string
        }[]
      }
      readonly recentLines: readonly {
        readonly id: number
        readonly accountRef: string
        readonly date: string
        readonly amount: string
        readonly counterparty: string
        readonly description: string
        readonly matched: boolean
        readonly voucherNo: string | null
      }[]
    }
    readonly reports: {
      readonly periodKey: string
      readonly stale: boolean
      readonly staleReason?: string
      readonly profitSummary: { readonly revenue: string; readonly expense: string; readonly profit: string } | null
      readonly financialVersions: readonly {
        readonly id: string
        readonly version: number
        readonly fileName: string
        readonly createdAt: string
        readonly latest: boolean
        readonly stale: boolean
      }[]
      readonly ledgerVersions: readonly {
        readonly id: string
        readonly version: number
        readonly fileName: string
        readonly createdAt: string
        readonly latest: boolean
      }[]
      readonly taxItems: readonly {
        readonly title: string
        readonly period: string
        readonly dueDate: string
        readonly status: 'filed' | 'review-needed' | 'upcoming' | 'overdue'
        readonly statusText: string
        readonly note: string
      }[]
      readonly filingBrief?: TaxFilingBrief
    }
    readonly archive: {
      readonly count: number
      readonly files: readonly {
        readonly id: number
        readonly name: string
        readonly category: string
        readonly period: string | null
        readonly status: string
        readonly updatedAt: string
      }[]
    }
  }
}

function nextMonthKey(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

function formatMonthLabel(periodKey: string): string {
  const [y, m] = periodKey.split('-')
  return `${y}年${Number(m)}月`
}

function shortMonthLabel(periodKey: string): string {
  const [, m] = periodKey.split('-')
  return `${Number(m)}月账`
}

function inferMaterialCategory(name: string): string {
  if (/发票/.test(name)) return '发票'
  if (/对账单|流水/.test(name)) return '银行流水'
  if (/工资/.test(name)) return '工资资料'
  if (/社保|参保/.test(name)) return '社保资料'
  if (/公积金/.test(name)) return '公积金资料'
  if (/回执|税表|税务登记/.test(name)) return '税务资料'
  if (/合同|交付|协议/.test(name)) return '合同凭据'
  if (/余额表/.test(name)) return '期初余额表'
  if (/垫付|报销|回单/.test(name)) return '付款/报销单'
  return '归档原件'
}

function inferMaterialPeriod(name: string): string | null {
  const ym = /(20\d{2})[-年.]?(0[1-9]|1[0-2])/.exec(name)
  if (ym) return `${ym[1]}-${ym[2]}`
  const q = /(20\d{2})[- ]?Q([1-4])/i.exec(name)
  if (q) return `${q[1]}-Q${q[2]}`
  return null
}

function computePeriods(store: BookStore, startMonth: string, currentMonth: string): string[] {
  const set = new Set<string>([
    ...store.historicalPeriods(),
    ...store.postedPeriods(),
    ...store.lockedPeriods(),
  ])
  let cursor = startMonth
  let guard = 0
  while (cursor <= currentMonth && guard++ < 240) {
    set.add(cursor)
    cursor = nextMonthKey(cursor)
  }
  if (currentMonth >= startMonth) set.add(currentMonth)
  if (set.size === 0) set.add(startMonth)
  return [...set].sort().reverse()
}

function pickDefaultPeriod(store: BookStore, periods: readonly string[], startMonth: string, currentMonth: string): string {
  const locked = new Set(store.lockedPeriods())
  // 优先选最近一个已结束且尚未结账的业务月（如 12 月初默认收口 11 月）。
  const prev = previousPeriod(currentMonth)
  if (periods.includes(prev) && !locked.has(prev) && prev >= startMonth) return prev
  const openWithActivity = periods.find(p => !locked.has(p) && (
    store.vouchers({ periodKey: p }).length > 0
    || store.statementLines(monthRange(p)).length > 0
    || store.pendingWorkMatters().some(m => m.period === p)
  ))
  if (openWithActivity) return openWithActivity
  const earliestOpen = [...periods].reverse().find(p => !locked.has(p))
  return earliestOpen ?? periods[0] ?? currentMonth
}

/** 聚合本机账本真实状态，驱动方案 C v2（顶部进度丸、输入框行动条、右侧极简首页与 5 个二级子页）。完全只读，使用 WAL 非阻塞只读快照事务。 */
export function readWorkbench(store: BookStore, pack: LoadedPack, now: Date, requestedPeriod?: string): WorkbenchSnapshot {
  return store.readTransaction(() => readWorkbenchSnapshot(store, pack, now, requestedPeriod))
}

function readWorkbenchSnapshot(store: BookStore, pack: LoadedPack, now: Date, requestedPeriod?: string): WorkbenchSnapshot {
  const businessDate = todayInChina(now)
  const currentMonth = businessDate.slice(0, 7)
  const company = store.company()
  const onboarding = onboardingBookStatus(store)
  const draft = store.companyOnboarding()
  const ready = Boolean(company && !company.isSample && onboarding?.completed !== false)

  if (!ready || !company) {
    return {
      accepted: true,
      ready: false,
      businessDate,
      company: null,
      activePeriod: currentMonth,
      periods: [],
      pill: { text: '企业建档中', tone: 'ready' },
      dock: {
        kind: 'onboarding',
        label: '建档准备',
        summary: onboarding?.guidance ?? '完成企业建档后，张姐工作台会自动开启。',
        primaryAction: { label: '继续建档', intent: 'send-prompt', prompt: '继续建档' },
      },
      hero: {
        badge: '待建档',
        headline: '先完成企业建档',
        detail: '完成 4 步建档后，这里会自动切换为您的月度财务工作台。',
        completedSteps: 0,
        totalSteps: 4,
        percent: 0,
        ctaLabel: '继续建档',
        ctaIntent: 'send-prompt',
        ctaPrompt: '继续建档',
      },
      menu: [],
      subpages: {
        progress: { items: [], hiddenNotes: [], exceptions: [] },
        funds: { totalBalance: '0.00', accounts: [], recentLines: [] },
        reports: { periodKey: currentMonth, stale: false, profitSummary: null, financialVersions: [], ledgerVersions: [], taxItems: [] },
        archive: { count: 0, files: [] },
      },
    }
  }

  const facts = effectiveCompanyFacts(store)
  const vatCadence = registeredVatCadence(store, businessDate) ?? 'unknown'
  const hasPayroll = facts['entity.has_payroll'] !== 'no'
  const openingEntered = store.openingBalancesSetAt() !== undefined
  const locked = new Set(store.lockedPeriods())
  const historicalSet = new Set(store.historicalPeriods())
  const allPeriods = computePeriods(store, company.accountingStartMonth, currentMonth)
  const activePeriod = requestedPeriod && PERIOD_KEY.test(requestedPeriod) && allPeriods.includes(requestedPeriod)
    ? requestedPeriod
    : pickDefaultPeriod(store, allPeriods, company.accountingStartMonth, currentMonth)

  // 计算账期列表
  const mattersAll = store.pendingWorkMatters()
  const periods = allPeriods.map(periodKey => {
    const range = monthRange(periodKey)
    const unexplained = store.statementLines(range).filter(l => !l.voucherNo).length
    const periodMatters = mattersAll.filter(m => m.period === periodKey && m.missing.length > 0).length
    return {
      periodKey,
      label: formatMonthLabel(periodKey),
      closed: locked.has(periodKey),
      historical: historicalSet.has(periodKey),
      pendingCount: locked.has(periodKey) ? 0 : unexplained + periodMatters,
    }
  })

  const formatCommaYuan = (raw: string) => {
    const m = raw.trim().match(/^([+-]?)(\d+)(\.\d+)?$/)
    if (!m) return raw
    return `${m[1]}${m[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${m[3] ?? ''}`
  }

  // 当前选中账期的核心数据
  const range = monthRange(activePeriod)
  const isClosed = locked.has(activePeriod)
  const vouchers = store.vouchers({ periodKey: activePeriod }).filter(v => !v.voided)
  const voucherByNo = new Map(vouchers.map(v => [v.voucherNo, v]))
  const lines = store.statementLines(range)
  const unexplainedLines = lines.filter(l => !l.voucherNo)
  const closing = closingCheck(store, pack, activePeriod, now)
  const closingBlockers = closing.accepted && 'checks' in closing
    ? closing.checks.flatMap(c => c.blockers as Record<string, unknown>[])
    : []
  const missingEvidenceBlockers = closingBlockers.filter(b => b.kind === 'evidence_missing')
  const statementGapBlockers = closingBlockers.filter(b => b.kind === 'statement_gap')
  const missingEvidenceVoucherNos = new Set(missingEvidenceBlockers.map(b => String(b.voucherNo ?? '')).filter(Boolean))
  // 过滤已结账月份的待办、已补齐/作废凭证的僵尸待办，以及与「凭证待补凭据」重复指向同一张凭证的待办，避免双源重复计数。
  const periodMatters = isClosed
    ? []
    : mattersAll.filter(m => {
        if (m.missing.length === 0 || (m.period && m.period !== activePeriod)) return false
        const refNo = m.voucherNo ?? m.title.match(/PZ-\d{6}-\d{3,}/)?.[0]
        if (refNo) {
          if (missingEvidenceVoucherNos.has(refNo)) return false
          const [refVoucher] = voucherByNo.has(refNo) ? [voucherByNo.get(refNo)] : store.vouchers({ voucherNo: refNo })
          if (refVoucher && (refVoucher.voided || missingEvidenceRoles(refVoucher.requiredRoles, refVoucher.evidenceRoles, refVoucher.facts, refVoucher.eventKind).length === 0)) {
            return false
          }
        }
        return true
      })

  // 多银行账户隔离余额计算：合并已登记账户与已导流水，按银行+尾号归一化去重，按所选账期截止日取对应流水批次
  const coverage = store.statementCoverage()
  const registeredAccounts = bankRegistrationView(store, businessDate).accounts
  const coverageAccountRefs = [...new Set(coverage.map(c => c.accountRef))]
  const accountRefs = [...coverageAccountRefs]
  for (const reg of registeredAccounts) {
    const alreadyCovered = coverageAccountRefs.some(ref => {
      const digits = accountDigits(ref)
      if (digits.length < 4) return false
      const tailMatch = digits.endsWith(reg.tail) || reg.tail.endsWith(digits)
      return tailMatch && sameBank(reg.accountRef, bankFromRef(ref))
    })
    if (!alreadyCovered && !accountRefs.includes(reg.accountRef)) accountRefs.push(reg.accountRef)
  }
  let totalFundsCents = 0n
  let hasStatementBalance = false
  const fundAccounts = accountRefs.map(accountRef => {
    const imports = coverage.filter(c => c.accountRef === accountRef).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
    const targetImport = imports.filter(i => i.from <= range.to && i.openingBalanceCents !== null).at(-1)
      ?? imports.filter(i => i.from <= range.to).at(-1)
    let balanceCents = 0n
    let openingText: string | null = null
    if (targetImport && targetImport.openingBalanceCents !== null) {
      const moved = store.statementLines({ importId: targetImport.id, to: range.to }).reduce((s, l) => s + l.signedCents, 0n)
      balanceCents = targetImport.openingBalanceCents + moved
      openingText = formatCents(targetImport.openingBalanceCents)
      totalFundsCents += balanceCents
      hasStatementBalance = true
    }
    const acctLines = lines.filter(l => l.accountRef === accountRef)
    return {
      accountRef,
      balance: formatCents(balanceCents),
      openingBalance: openingText,
      coveredFrom: targetImport?.from ?? null,
      coveredTo: targetImport?.to ?? null,
      lineCount: acctLines.length,
      unexplainedCount: acctLines.filter(l => !l.voucherNo).length,
    }
  })
  const advancesSummary = readPersonalAdvances(store, pack.payload, { periodKey: activePeriod })
  const advanceSubjectCode = advancesSummary.liabilitySubjectCode
  const bankSubject = bankSubjectCode(pack.payload)
  // 无有效银行流水期初余额时，用账面 1002 银行存款余额兜底，不再静默归零
  if (!hasStatementBalance && bankSubject) {
    const bookBankNet = store.movements(activePeriod).find(m => m.subjectCode === bankSubject)?.netDebitCents ?? 0n
    if (bookBankNet !== 0n) {
      totalFundsCents = bookBankNet
    }
  }
  const hasPersonalAdvance = advancesSummary.items.length > 0 || (
    Boolean(advanceSubjectCode) && vouchers.some(v =>
      v.legs.some(l => l.subjectCode === advanceSubjectCode && l.direction === 'credit') &&
      (!bankSubject || !v.legs.some(l => l.subjectCode === bankSubject)),
    )
  )
  const personalAdvanceNote = hasPersonalAdvance
    ? advancesSummary.totalRemainingCents > 0n
      ? `个人垫付待还余额 ¥${advancesSummary.totalRemaining}，已独立计入其他应付款，不扣减对公银行账户余额。`
      : '个人垫付往来已独立核算并结清，全程不误扣对公银行账户余额。'
    : undefined

  // 工资与社保状态（仅聚合态，绝不泄露个人薪资明细；社保复用 reviewBenefit，同时兜底识别已正式入账的工资/社保凭证以免误报「待上传」）
  const payrollInfo = hasPayroll ? reviewPayroll(store, { action: 'status', periodKey: activePeriod }, now, '') : null
  const payrollRows = payrollInfo && 'accepted' in payrollInfo && payrollInfo.accepted && 'rows' in payrollInfo ? payrollInfo.rows : []
  const payrollDone = payrollRows.length > 0 && payrollRows.every(r => r.paymentStatus === 'complete' || r.paymentStatus === 'not-due')
  const payrollMatches = payrollInfo && 'accepted' in payrollInfo && payrollInfo.accepted && 'suggestedStatementMatches' in payrollInfo
    ? payrollInfo.suggestedStatementMatches.length
    : 0
  const { payrollPaid, payrollAccrual, socialPaid, socialAccrual } = payrollAndSocialEventKinds(pack.payload)
  const payrollVouchers = vouchers.filter(v => payrollPaid.has(v.eventKind) || payrollAccrual.has(v.eventKind))
  const payrollPaidPosted = payrollVouchers.some(v => payrollPaid.has(v.eventKind))
  const insuranceStatus = activePeriod >= company.accountingStartMonth
    ? reviewBenefit(store, { action: 'status', benefit: 'insurance', periodKey: activePeriod }, now)
    : null
  const housingStatus = activePeriod >= company.accountingStartMonth
    ? reviewBenefit(store, { action: 'status', benefit: 'housing', periodKey: activePeriod }, now)
    : null
  const insuranceContribution = insuranceStatus && 'accepted' in insuranceStatus && insuranceStatus.accepted && 'contribution' in insuranceStatus
    ? insuranceStatus.contribution
    : undefined
  const housingContribution = housingStatus && 'accepted' in housingStatus && housingStatus.accepted && 'contribution' in housingStatus
    ? housingStatus.contribution
    : undefined
  const insurancePeopleCount = insuranceStatus && 'accepted' in insuranceStatus && insuranceStatus.accepted && 'people' in insuranceStatus
    ? insuranceStatus.people.filter(p => p.status !== 'failed').length
    : 0
  const housingPeopleCount = housingStatus && 'accepted' in housingStatus && housingStatus.accepted && 'people' in housingStatus
    ? housingStatus.people.filter(p => p.status !== 'failed').length
    : 0
  const socialVouchers = vouchers.filter(v => socialPaid.has(v.eventKind) || socialAccrual.has(v.eventKind))
  const socialPaidPosted = socialVouchers.some(v => socialPaid.has(v.eventKind))
  const hasBenefitActivity = Boolean(insuranceContribution || housingContribution || insurancePeopleCount > 0 || housingPeopleCount > 0)
  const hasSocial = hasBenefitActivity || socialVouchers.length > 0 || (draft?.payroll?.social ? draft.payroll.social !== 'none' : hasPayroll)
  const socialDone = Boolean(insuranceContribution?.paid || housingContribution?.paid)
  const socialMatches = (insuranceStatus && 'accepted' in insuranceStatus && insuranceStatus.accepted && 'suggestedStatementMatches' in insuranceStatus
    ? insuranceStatus.suggestedStatementMatches.length : 0) +
    (housingStatus && 'accepted' in housingStatus && housingStatus.accepted && 'suggestedStatementMatches' in housingStatus
      ? housingStatus.suggestedStatementMatches.length : 0)

  // 报表与税务状态
  const profitRes = readProfit(store, pack, activePeriod)
  const profitSummary = profitRes.accepted && profitRes.month.totals ? profitRes.month.totals : null
  const financialArtifacts = store.reportArtifacts(activePeriod, 'financial')
  const ledgerArtifacts = store.reportArtifacts(activePeriod, 'ledger-review')
  const previewRes = previewReport(store, pack, activePeriod, 'financial', now)
  const latestFinancial = financialArtifacts[0]
  const reportStale = Boolean(latestFinancial && previewRes.accepted && previewRes.fingerprint !== latestFinancial.fingerprint)
  const staleReason = reportStale
    ? `账本在生成第 ${latestFinancial!.version} 版后有新变动，建议重算生成第 ${latestFinancial!.version + 1} 版。`
    : undefined

  const deadlinesRes = upcomingDeadlines(store, pack, now)
  const filedReceipts = recordedFilingReceipts(store)
  const taxReviewPending = pendingTaxReview(store, pack, now)
  const taxItems: WorkbenchSnapshot['subpages']['reports']['taxItems'][number][] = []
  const seenTaxKeys = new Set<string>()
  if (deadlinesRes.accepted) {
    for (const item of deadlinesRes.items) {
      if (item.deadlineId === 'period_close.monthly') continue
      const taxKind = deadlineTaxKind(item.deadlineId)
      if (taxKind) seenTaxKeys.add(`${taxKind}|${item.period}`)
      const isReviewNeeded = taxReviewPending?.period === item.period && item.title.includes(taxReviewPending.title.slice(0, 2))
      const status = item.done === true ? 'filed' as const
        : isReviewNeeded ? 'review-needed' as const
        : item.daysLeft < 0 ? 'overdue' as const
        : 'upcoming' as const
      taxItems.push({
        title: item.title,
        period: item.period,
        dueDate: item.dueDate,
        status,
        statusText: status === 'filed' ? '已报回执（不重催）' : status === 'review-needed' ? '账变待复核' : status === 'overdue' ? '已逾期' : `距截止 ${item.daysLeft} 天`,
        note: status === 'filed'
          ? ('note' in item && typeof item.note === 'string' ? item.note : '已归档申报回执，不再重复催报。')
          : '暂未归档申报回执；可查看下方本机参考底稿与步骤，报完传回执自动消警。',
      })
    }
  }
  // 补充历史已归档的报税回执（按「税种 + 所属期」联合去重，避免同月不同税种互相吞掉）
  for (const r of filedReceipts) {
    const key = `${r.kind}|${r.periodKey}`
    if (seenTaxKeys.has(key)) continue
    seenTaxKeys.add(key)
    const title = r.kind === 'vat'
      ? '增值税及附加'
      : r.kind === 'payroll-withholding'
        ? '工资个人所得税'
        : r.kind === 'income-prepayment'
          ? '企业所得税季度预缴'
          : r.kind === 'income-annual'
            ? '企业所得税汇算清缴'
            : '企业所得税'
    taxItems.push({
      title,
      period: r.periodKey,
      dueDate: r.date ?? '已归档',
      status: 'filed',
      statusText: '历史已报（无需重报）',
      note: `已归档回执：${r.name}${r.amount ? `（${r.amount} 元）` : ''}`,
    })
  }

  // 动态进度清单与例外队列
  const progressItems: WorkbenchSnapshot['subpages']['progress']['items'][number][] = [
    {
      id: 'opening',
      title: '期初余额衔接',
      status: openingEntered ? 'done' : 'attention',
      statusText: openingEntered ? '已确认' : '待确认',
      detail: openingEntered ? `${company.accountingStartMonth} 月初余额已落账衔接。` : '请先确认起账月初余额（或全零）。',
      ...(!openingEntered ? { prompt: '核对起账月初余额' } : {}),
    },
    {
      id: 'statements',
      title: '银行流水核对',
      status: lines.length === 0 ? 'pending' : (unexplainedLines.length === 0 && statementGapBlockers.length === 0 ? 'done' : 'attention'),
      statusText: lines.length === 0 ? '待上传' : unexplainedLines.length > 0 ? `待核 ${unexplainedLines.length} 笔` : statementGapBlockers.length > 0 ? '有断档' : '已齐备',
      detail: lines.length === 0
        ? `尚未导入 ${activePeriod} 银行对账单。`
        : `已导入 ${fundAccounts.filter(a => a.lineCount > 0).length || 1} 个账户共 ${lines.length} 笔流水，${unexplainedLines.length === 0 ? '全部已记账关联' : `尚有 ${unexplainedLines.length} 笔待说明用途`}。`,
      prompt: lines.length === 0 ? `导入 ${activePeriod} 银行对账单` : `核对 ${activePeriod} 未关联银行流水`,
    },
    {
      id: 'vouchers',
      title: '票据与业务凭证',
      status: vouchers.length === 0 ? 'pending' : (missingEvidenceBlockers.length === 0 && periodMatters.length === 0 ? 'done' : 'attention'),
      statusText: vouchers.length === 0 ? '待录入' : (missingEvidenceBlockers.length + periodMatters.length > 0 ? `缺件 ${missingEvidenceBlockers.length + periodMatters.length} 项` : `已记 ${vouchers.length} 张`),
      detail: vouchers.length === 0
        ? `尚未记入 ${activePeriod} 业务凭证。`
        : `本期已记 ${vouchers.length} 张凭证${missingEvidenceBlockers.length ? `，其中 ${missingEvidenceBlockers.length} 张待补凭据` : '，凭据齐备'}。`,
      prompt: `查看 ${activePeriod} 凭证和待补凭据`,
    },
  ]

  const hiddenNotes: string[] = []
  if (hasPayroll) {
    progressItems.push({
      id: 'payroll',
      title: '员工工资与发放核对',
      status: payrollDone || payrollPaidPosted ? 'done' : (payrollRows.length > 0 || payrollVouchers.length > 0) ? 'attention' : 'pending',
      statusText: payrollDone
        ? '已结清'
        : payrollRows.length > 0
          ? (payrollMatches ? '命中银行代发' : '待核实付')
          : payrollPaidPosted
            ? '已入账'
            : payrollVouchers.length > 0
              ? '已计提待发'
              : '待上传',
      detail: payrollDone
        ? `${activePeriod} 工资实发已全员核对完成。`
        : payrollRows.length > 0
          ? (payrollMatches ? '已从银行流水命中匹配代发支出，可一键确认。' : '工资表已保存，请核对实际发放流水或回单。')
          : payrollPaidPosted
            ? `${activePeriod} 工资已按原件正式入账（${payrollVouchers.length} 张凭证）；如需按员工导出明细稿，可继续补充工资花名册。`
            : payrollVouchers.length > 0
              ? `${activePeriod} 工资费用已计提入账，待核对银行实发流水或回单。`
              : '上传本月工资表后自动按员工核对并匹配银行代发流水。',
      prompt: `核对 ${activePeriod} 工资`,
    })
  } else {
    hiddenNotes.push('已按建档「暂时不发工资」画像自动隐藏工资表与个税催报。')
  }

  if (hasSocial) {
    const enrolledNote = insurancePeopleCount > 0 ? `当前在保 ${insurancePeopleCount} 人，` : ''
    progressItems.push({
      id: 'social',
      title: '社保 / 公积金缴费',
      status: socialDone || socialPaidPosted ? 'done' : (hasBenefitActivity || socialVouchers.length > 0) ? 'attention' : 'pending',
      statusText: socialDone
        ? '已核对'
        : hasBenefitActivity
          ? (socialMatches > 0 ? '命中扣款流水' : '待核实缴')
          : socialPaidPosted
            ? '已入账'
            : socialVouchers.length > 0
              ? '已计提待缴'
              : '待上传',
      detail: socialDone
        ? `${enrolledNote}${activePeriod} 社保/公积金缴费明细与实缴凭据已核对。`
        : hasBenefitActivity
          ? `${enrolledNote}${socialMatches > 0 ? '已从银行流水命中金额一致的社保扣款，可一键核对。' : '已登记部分社保资料，待补齐实缴凭据。'}`
          : socialPaidPosted
            ? `${enrolledNote}${activePeriod} 社保/公积金缴费已按原件正式入账（${socialVouchers.length} 张凭证）；如需维护分人在保名册，可继续补充登记。`
            : socialVouchers.length > 0
              ? `${enrolledNote}${activePeriod} 单位社保已计提入账，待核对实际扣款流水或缴费证明。`
              : '上传社保缴费证明或明细，自动拆分单位与个人部分。',
      prompt: `核对 ${activePeriod} 社保缴费`,
    })
  } else {
    hiddenNotes.push('已按建档「无参保」画像自动隐藏社保与公积金核对。')
  }

  progressItems.push({
    id: 'closing',
    title: '月度报表与结账',
    status: isClosed ? 'done' : reportStale ? 'attention' : latestFinancial ? 'done' : 'pending',
    statusText: isClosed ? '已结账' : reportStale ? `需重算 V${latestFinancial!.version + 1}` : latestFinancial ? `已出 V${latestFinancial.version}` : '待出表',
    detail: isClosed
      ? `${activePeriod} 已结账锁定。`
      : reportStale
        ? staleReason!
        : latestFinancial
          ? `已生成第 ${latestFinancial.version} 版月度财务报表，可核对后结账。`
          : '收齐本月业务后生成资产负债表与利润表 XLSX。',
    prompt: reportStale ? `重算并生成 ${activePeriod} 最新版月度财务报表` : `预览 ${activePeriod} 月度财务报表与结账检查`,
  })

  // 例外队列（精准、不堆砌，所有缺件名称统一转为中文展示）
  const exceptions: WorkbenchSnapshot['subpages']['progress']['exceptions'][number][] = []
  for (const m of periodMatters) {
    const missingNames = m.missing.map(evidenceRoleName)
    const btnShort = shortEvidenceLabel(m.missing[0] ?? '材料')
    exceptions.push({
      id: `matter-${m.id}`,
      kind: 'material',
      title: m.title,
      detail: `还缺：${missingNames.join('、')}`,
      actionLabel: `补传${btnShort}`,
      intent: 'pick-files',
    })
  }
  if (reportStale && latestFinancial) {
    exceptions.push({
      id: `report-stale-${activePeriod}`,
      kind: 'report-stale',
      title: `${activePeriod} 月度财务报表需重算`,
      detail: staleReason!,
      actionLabel: `重算生成 V${latestFinancial.version + 1}`,
      intent: 'send-prompt',
      prompt: `重算并生成 ${activePeriod} 月度财务报表`,
    })
  }
  for (const b of missingEvidenceBlockers.slice(0, 3)) {
    const vNo = String(b.voucherNo ?? '')
    const missingList = Array.isArray(b.missing) ? (b.missing as string[]).map(evidenceRoleName) : ['凭据']
    const missing = missingList.join('、')
    const btnShort = shortEvidenceLabel(missingList[0] ?? '凭据')
    exceptions.push({
      id: `evidence-${vNo}`,
      kind: 'evidence_missing',
      title: `凭证 ${vNo} 待补凭据`,
      detail: `${String(b.summary ?? '')} 还缺${missing}。`,
      actionLabel: `补传${btnShort}`,
      intent: 'pick-files',
      secondaryActionLabel: '已有原件 · 去确认',
      secondaryPrompt: `凭证 ${vNo} 对应的${missing}我手上已有，请帮我补挂凭据`,
    })
  }
  if (unexplainedLines.length > 0 && exceptions.length < 4) {
    const first = unexplainedLines[0]!
    exceptions.push({
      id: `line-${first.id}`,
      kind: 'unexplained_transaction',
      title: `尚有 ${unexplainedLines.length} 笔银行流水待核对用途`,
      detail: `例如 ${first.occurredOn} ${formatCommaYuan(formatCents(first.signedCents))} 元（${first.counterparty || first.description || first.accountRef}）。`,
      actionLabel: '逐笔核对流水',
      intent: 'send-prompt',
      prompt: `帮我核对 ${activePeriod} 还没记账的银行流水`,
    })
  }

  // 归档原件夹
  const materials = store.recentWorkMaterials()
  const archiveFiles = materials.map(m => ({
    id: m.id,
    name: m.name,
    category: inferMaterialCategory(m.name),
    period: inferMaterialPeriod(m.name),
    status: m.status === 'read' ? '已读取归档' : '待重传',
    updatedAt: m.updatedAt,
  }))

  // 进度统计
  const completedSteps = progressItems.filter(i => i.status === 'done').length
  const totalSteps = progressItems.length
  const percent = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0

  // 顶部绿丸 & 输入框行动条 & 首页 Hero（统一联动 currentWork）
  const cw = currentWork(store, pack, now)
  const globalStale = staleFinancialReport(store, pack, now)
  const pendingPayroll = pendingPayrollPeriod(store, currentMonth)
  const pendingCount = exceptions.length

  const pill: WorkbenchSnapshot['pill'] = isClosed
    ? { text: `${shortMonthLabel(activePeriod)} · 已结账`, tone: 'done' }
    : pendingCount > 0
      ? { text: `${shortMonthLabel(activePeriod)} · 待处理 ${pendingCount} 项`, tone: 'attention' }
      : { text: `${shortMonthLabel(activePeriod)} · ${completedSteps}/${totalSteps}`, tone: completedSteps === totalSteps ? 'done' : 'ready' }

  let dock: WorkbenchSnapshot['dock']
  if (!openingEntered) {
    dock = {
      kind: 'opening',
      label: '期初衔接',
      summary: cw.nextAction.message,
      primaryAction: { label: '去确认期初', intent: 'send-prompt', prompt: '核对起账月初余额' },
      secondarySubpage: 'progress',
      secondaryLabel: '看进度明细',
    }
  } else if (periodMatters.length > 0) {
    const m = periodMatters[0]!
    const firstMissing = evidenceRoleName(m.missing[0] ?? '材料')
    const btnShort = shortEvidenceLabel(m.missing[0] ?? '材料')
    dock = {
      kind: 'material',
      label: '待补件',
      summary: `「${m.title}」还缺${firstMissing}，补交后自动合并消警。`,
      primaryAction: { label: `补传${btnShort}`, intent: 'pick-files' },
      secondarySubpage: 'progress',
      secondaryLabel: '看进度明细',
    }
  } else if (reportStale && latestFinancial) {
    dock = {
      kind: 'report-stale',
      label: '报表需更新',
      summary: `${activePeriod} 账务已有变动，建议基于最新凭证重算 V${latestFinancial.version + 1} 报表。`,
      primaryAction: { label: `重算 V${latestFinancial.version + 1} 报表`, intent: 'send-prompt', prompt: `重算并生成 ${activePeriod} 最新版月度财务报表` },
      secondarySubpage: 'reports',
      secondaryLabel: '看版本与税表',
    }
  } else if (globalStale && globalStale.period !== activePeriod) {
    dock = {
      kind: 'report-stale',
      label: '报表需更新',
      summary: `${globalStale.period} 报表 V${globalStale.version} 已过期，建议重算生成 V${globalStale.nextVersion}。`,
      primaryAction: { label: `重算 ${globalStale.period} 报表`, intent: 'send-prompt', prompt: `重算并生成 ${globalStale.period} 最新版月度财务报表` },
      secondarySubpage: 'reports',
      secondaryLabel: '看版本与税表',
    }
  } else if (missingEvidenceBlockers.length > 0) {
    const b = missingEvidenceBlockers[0]!
    const rawMiss = Array.isArray(b.missing) ? String(b.missing[0] ?? '凭据') : '凭据'
    const miss = evidenceRoleName(rawMiss)
    const btnShort = shortEvidenceLabel(rawMiss)
    dock = {
      kind: 'evidence_missing',
      label: '补凭据',
      summary: `凭证 ${String(b.voucherNo ?? '')} 还缺${miss}，补齐即可出表结账。`,
      primaryAction: { label: `补传${btnShort}`, intent: 'pick-files' },
      secondarySubpage: 'progress',
      secondaryLabel: '看进度明细',
    }
  } else if (unexplainedLines.length > 0) {
    dock = {
      kind: 'unexplained_transaction',
      label: '核对流水',
      summary: `${activePeriod} 还有 ${unexplainedLines.length} 笔银行流水待核对用途。`,
      primaryAction: { label: '开始核对', intent: 'send-prompt', prompt: `核对 ${activePeriod} 未关联银行流水` },
      secondarySubpage: 'funds',
      secondaryLabel: '看资金对账',
    }
  } else if (pendingPayroll) {
    const pendingPayrollMatches = pendingPayroll === activePeriod
      ? payrollMatches
      : (() => {
          const info = reviewPayroll(store, { action: 'status', periodKey: pendingPayroll }, now, '')
          return info && 'accepted' in info && info.accepted && 'suggestedStatementMatches' in info
            ? info.suggestedStatementMatches.length
            : 0
        })()
    dock = {
      kind: 'payroll',
      label: '工资核对',
      summary: pendingPayrollMatches
        ? `${pendingPayroll} 已从银行流水命中批量代发工资，点击一键确认拆分。`
        : `${pendingPayroll} 工资实发待核对，可发回单或核对银行代发流水。`,
      primaryAction: { label: '核对工资发放', intent: 'send-prompt', prompt: `核对 ${pendingPayroll} 工资发放` },
      secondarySubpage: 'progress',
      secondaryLabel: '看进度明细',
    }
  } else if (cw.nextAction.kind === 'deadline') {
    dock = {
      kind: 'deadline',
      label: '临期提醒',
      summary: cw.nextAction.message,
      primaryAction: { label: '去核对办理', intent: 'send-prompt', prompt: `核对 ${activePeriod} 结账与报税进度` },
      secondarySubpage: 'reports',
      secondaryLabel: '看报税进度',
    }
  } else if (!isClosed) {
    dock = {
      kind: 'ready',
      label: '本月就绪',
      summary: vouchers.length === 0 ? `直接拖入或选择 ${activePeriod} 的发票、流水或工资资料即可开始。` : `${activePeriod} 账务基本齐备，可出报表或丢入补充材料。`,
      primaryAction: vouchers.length === 0
        ? { label: '上传本月材料', intent: 'pick-files' }
        : { label: '出报表 / 结账检查', intent: 'send-prompt', prompt: `预览 ${activePeriod} 月度财务报表与结账检查` },
      secondarySubpage: 'progress',
      secondaryLabel: '看进度明细',
    }
  } else {
    dock = {
      kind: 'closed',
      label: '已结账',
      summary: `${formatMonthLabel(activePeriod)}已结账锁定，可随时查看或下载历史报表。`,
      primaryAction: { label: '查看报表成果', intent: 'open-subpage', subpage: 'reports' },
      secondarySubpage: 'reports',
      secondaryLabel: '看报表版本',
    }
  }

  const hero: WorkbenchSnapshot['hero'] = {
    badge: isClosed ? '已结账' : pendingCount > 0 ? `待处理 ${pendingCount} 项` : completedSteps === totalSteps ? '已齐备' : '进行中',
    headline: isClosed
      ? `${formatMonthLabel(activePeriod)}账务已结清`
      : pendingCount > 0
        ? exceptions[0]!.title
        : vouchers.length === 0
          ? `把 ${formatMonthLabel(activePeriod)}材料丢进来就行`
          : `${formatMonthLabel(activePeriod)}已完成 ${completedSteps}/${totalSteps} 项`,
    detail: dock.summary,
    completedSteps,
    totalSteps,
    percent,
    ctaLabel: dock.primaryAction.label,
    ctaIntent: dock.primaryAction.intent,
    ...(dock.primaryAction.prompt ? { ctaPrompt: dock.primaryAction.prompt } : {}),
    ...(dock.primaryAction.subpage ? { ctaSubpage: dock.primaryAction.subpage } : {}),
  }

  // 右侧首页极简 4 个轻跳转目录行
  const menu: WorkbenchSnapshot['menu'] = [
    {
      key: 'progress',
      title: '本月进度与核对',
      subtitle: pendingCount > 0 ? `还有 ${pendingCount} 项待您确认或补件` : `已完成 ${completedSteps}/${totalSteps} 项核对`,
      badge: pendingCount > 0 ? `待办 ${pendingCount}` : `${completedSteps}/${totalSteps}`,
      tone: pendingCount > 0 ? 'attention' : completedSteps === totalSteps ? 'done' : 'neutral',
    },
    {
      key: 'funds',
      title: '资金与银行户',
      subtitle: fundAccounts.length
        ? `${fundAccounts.length} 个对公户独立核算 · 合计 ¥${formatCents(totalFundsCents)}`
        : '暂未登记或导入对公银行账户流水',
      badge: unexplainedLines.length > 0 ? `待核 ${unexplainedLines.length} 笔` : `¥${formatCents(totalFundsCents)}`,
      tone: unexplainedLines.length > 0 ? 'attention' : 'neutral',
    },
    {
      key: 'reports',
      title: '报表与报税成果',
      subtitle: reportStale
        ? `第 ${latestFinancial!.version} 版已过期，待重算 V${latestFinancial!.version + 1}`
        : latestFinancial
          ? `最新 V${latestFinancial.version} 已生成 · 共 ${financialArtifacts.length + ledgerArtifacts.length} 份文件`
          : profitSummary
            ? `本月净利润 ¥${profitSummary.profit}`
            : '收齐材料后一键生成资产负债表与利润表',
      badge: reportStale ? '需重算' : latestFinancial ? `V${latestFinancial.version}` : '待生成',
      tone: reportStale ? 'attention' : latestFinancial ? 'done' : 'neutral',
    },
    {
      key: 'archive',
      title: '原件档案夹',
      subtitle: archiveFiles.length ? `已自动归档 ${archiveFiles.length} 份原始材料` : '上传发票、流水、合同时会自动归类留存',
      badge: `${archiveFiles.length} 份`,
      tone: 'neutral',
    },
  ]

  const enterprise = draft?.enterprise
  const taxpayerIdentityLabel = resolveTaxpayerIdentity(store).label
  const onboardingSummary: { label: string; value: string }[] = [
    { label: '企业全称', value: company.name },
    ...(company.taxId ? [{ label: '信用代码', value: `尾号 ${company.taxId.slice(-4)}` }] : []),
    { label: '起账月份', value: company.accountingStartMonth },
    { label: '纳税人身份', value: taxpayerIdentityLabel },
    { label: '增值税周期', value: vatCadence === 'monthly' ? '按月申报' : vatCadence === 'quarterly' ? '按季申报' : '待核实' },
    { label: '会计制度', value: enterprise?.accountingSystem || '小企业会计准则' },
    { label: '主管税务机关', value: enterprise?.taxAuthority || '待核实' },
    { label: '发薪安排', value: hasPayroll ? (draft?.payroll?.payday ? `每月 ${draft.payroll.payday} 日发薪` : '正常发薪') : '暂时不发工资' },
    { label: '社保情况', value: hasSocial ? '正常参保' : '暂未参保' },
  ]

  const filingBriefRes = buildTaxFilingBrief(store, pack, now)
  const filingBrief = filingBriefRes.accepted ? filingBriefRes : undefined

  const onboardingBrief = buildOnboardingBrief(store, pack, now)
  const sankey = buildWorkbenchSankey(store, pack, activePeriod)

  return {
    accepted: true,
    ready: true,
    businessDate,
    company: {
      name: company.name,
      ...(company.taxId ? { taxIdTail: company.taxId.slice(-4) } : {}),
      accountingStartMonth: company.accountingStartMonth,
      taxpayerIdentity: taxpayerIdentityLabel,
      taxAuthority: enterprise?.taxAuthority || '',
      accountingSystem: enterprise?.accountingSystem || '小企业会计准则',
      vatCadence,
      hasPayroll,
      hasSocial,
      openingBalancesEntered: openingEntered,
      onboardingSummary,
    },
    activePeriod,
    periods,
    pill,
    dock,
    hero,
    ...(onboardingBrief ? { onboardingBrief } : {}),
    practice: readOnboardingPractice(store, {
      hasRealVouchers: store.postedPeriods().length > 0,
      activePeriod,
      hasPayroll,
      pack,
    }),
    sankey,
    menu,
    subpages: {
      progress: { items: progressItems, hiddenNotes, exceptions },
      funds: {
        totalBalance: formatCents(totalFundsCents),
        accounts: fundAccounts,
        ...(personalAdvanceNote ? { personalAdvanceNote } : {}),
        ...(advancesSummary.items.length
          ? {
              personalAdvances: {
                totalRemaining: advancesSummary.totalRemaining,
                items: advancesSummary.items.map(item => ({
                  sourceEvent: item.sourceEvent,
                  summary: item.summary,
                  creditor: item.creditor,
                  originalAmount: item.originalAmount,
                  repaidAmount: item.repaidAmount,
                  remainingAmount: item.remainingAmount,
                })),
              },
            }
          : {}),
        recentLines: lines.slice(0, 12).map(l => ({
          id: l.id,
          accountRef: l.accountRef,
          date: l.occurredOn,
          amount: formatCents(l.signedCents),
          counterparty: l.counterparty ?? '',
          description: l.description ?? '',
          matched: l.voucherNo !== null,
          voucherNo: l.voucherNo,
        })),
      },
      reports: {
        periodKey: activePeriod,
        stale: reportStale,
        ...(staleReason ? { staleReason } : {}),
        profitSummary,
        financialVersions: financialArtifacts.map((a, idx) => ({
          id: a.id,
          version: a.version,
          fileName: a.fileName,
          createdAt: a.createdAt,
          latest: idx === 0,
          stale: idx === 0 && reportStale,
        })),
        ledgerVersions: ledgerArtifacts.map((a, idx) => ({
          id: a.id,
          version: a.version,
          fileName: a.fileName,
          createdAt: a.createdAt,
          latest: idx === 0,
        })),
        taxItems,
        ...(filingBrief ? { filingBrief } : {}),
      },
      archive: {
        count: archiveFiles.length,
        files: archiveFiles,
      },
    },
  }
}
