import { isSkipRule, type AccountingPackPayload } from '@moneycome/fintax-core'

/** 从会计包 parameters 读取指定参数值，不在插件壳层硬编码科目号或业务常量。 */
export function readPackParameter(pack: AccountingPackPayload, parameterId: string): string | undefined {
  return pack.parameters.find((p) => p.parameterId === parameterId)?.value
}

/** 银行存款主科目编码（从会计包 `transaction.account.bank.subject` 读取）。 */
export function bankSubjectCode(pack: AccountingPackPayload): string | undefined {
  return readPackParameter(pack, 'transaction.account.bank.subject')
}

function ruleEventKind(when: readonly { readonly factKey: string; readonly equals?: string }[]): string | undefined {
  return when.find((w) => w.factKey === 'event.kind')?.equals
}

function collectRuleSubjects(pack: AccountingPackPayload, eventKindPredicate: (eventKind: string) => boolean): Set<string> {
  const subjects = new Set<string>()
  for (const table of pack.decisionTables) {
    for (const rule of table.rules) {
      if (isSkipRule(rule)) continue
      const kind = ruleEventKind(rule.when)
      if (!kind || !eventKindPredicate(kind)) continue
      for (const leg of rule.legs) subjects.add(leg.subjectCode)
    }
  }
  return subjects
}

export interface HousingFundPackMetadata {
  readonly closingItemId: string
  readonly closingItemName: string
  readonly optOutFactKey: string
  readonly paymentEventKinds: readonly string[]
  readonly withholdingSubjectCodes: readonly string[]
}

/**
 * 从会计包 `closingItems` 与 `decisionTables` 推导住房公积金相关元数据：
 * - 结账项 ID 与名称（如 `closing.housing_fund_accrual` / `住房公积金计提`）
 * - 发放/缴费事件类型（如 `housing_fund`）
 * - 个人代扣负债科目（自动从公积金缴费规则中剔除银行科目与薪资共用应付科目得出，无需硬编码 `224104`）
 */
export function housingFundMetadata(pack: AccountingPackPayload): HousingFundPackMetadata | undefined {
  const closingItem = pack.closingItems.find(
    (item) => /housing_fund/i.test(item.itemId) || /公积金/.test(item.itemName),
  )
  if (!closingItem) return undefined

  const bankSubject = bankSubjectCode(pack)
  const paymentEventKinds: string[] = []
  const housingSubjects = new Set<string>()
  for (const table of pack.decisionTables) {
    for (const rule of table.rules) {
      if (isSkipRule(rule)) continue
      const kind = ruleEventKind(rule.when)
      if (!kind || !/housing_fund/i.test(kind) || kind === closingItem.itemId) continue
      if (!paymentEventKinds.includes(kind)) paymentEventKinds.push(kind)
      for (const leg of rule.legs) housingSubjects.add(leg.subjectCode)
    }
  }

  // 与工资计提/社保缴费共用的科目（如应付职工薪酬）不属于公积金专属代扣科目
  const closingAccrualSubjects = collectRuleSubjects(pack, (kind) => kind === closingItem.itemId)
  const withholdingSubjectCodes = [...housingSubjects].filter(
    (code) => code !== bankSubject && !closingAccrualSubjects.has(code),
  )

  const optOutFactKey = readPackParameter(pack, 'closing.housing_fund.opt_out_fact') ?? 'entity.has_housing_fund'
  return {
    closingItemId: closingItem.itemId,
    closingItemName: closingItem.itemName,
    optOutFactKey,
    paymentEventKinds,
    withholdingSubjectCodes,
  }
}

/**
 * 返回可供 `moneycome_set_company_facts` 配置的附加企业事实键（如发薪小微企业明确确认不交公积金）。
 * 仅当当前会计包含对应结账项时开放，名称直接来自会计包 `closingItems`。
 */
export function optionalCompanyFactLabels(pack: AccountingPackPayload): Map<string, string[]> {
  const map = new Map<string, string[]>()
  const housing = housingFundMetadata(pack)
  if (housing) {
    map.set(housing.optOutFactKey, [housing.closingItemName])
  }
  return map
}

export interface PayrollAndSocialEventKinds {
  readonly payrollPaid: ReadonlySet<string>
  readonly payrollAccrual: ReadonlySet<string>
  readonly socialPaid: ReadonlySet<string>
  readonly socialAccrual: ReadonlySet<string>
}

/** 从会计包规则与结账项推导工资/社保/公积金相关的事件类型集合，供工作台状态聚合使用。 */
export function payrollAndSocialEventKinds(pack: AccountingPackPayload): PayrollAndSocialEventKinds {
  const payrollPaid = new Set<string>()
  const payrollAccrual = new Set<string>()
  const socialPaid = new Set<string>()
  const socialAccrual = new Set<string>()

  for (const item of pack.closingItems) {
    if (/payroll/i.test(item.itemId) || /工资/.test(item.itemName)) payrollAccrual.add(item.itemId)
    if (/social|housing_fund/i.test(item.itemId) || /社保|公积金/.test(item.itemName)) socialAccrual.add(item.itemId)
  }

  for (const table of pack.decisionTables) {
    for (const rule of table.rules) {
      if (isSkipRule(rule)) continue
      const kind = ruleEventKind(rule.when)
      if (!kind) continue
      if (payrollAccrual.has(kind) || socialAccrual.has(kind)) continue
      if (/^payroll$/i.test(kind)) payrollPaid.add(kind)
      else if (/^(?:social_insurance|housing_fund)$/i.test(kind)) socialPaid.add(kind)
    }
  }

  return { payrollPaid, payrollAccrual, socialPaid, socialAccrual }
}

/**
 * 从会计包推导禁止由 `manual.adjustment` 手工调整直接修改的受控科目（无硬编码科目号）：
 * - 月结损益结转目标科目（如 `4103` 本年利润，仅能由结账流程生成）
 * - 个人垫付逐笔核销台账科目（如 `224102`）
 * - 余额引用规则逐笔追踪的源科目与累计抵减科目（如 `1601`/`1602`/`1123`/`222101`/`224103`）
 */
export function protectedAdjustmentSubjects(pack: AccountingPackPayload): Map<string, string> {
  const subjects = new Map<string, string>()
  for (const item of pack.closingItems) {
    const target = item.balanceTransfer?.toSubjectCode
    if (target) subjects.set(target, `月结「${item.itemName}」专用科目`)
  }
  for (const table of pack.decisionTables) {
    for (const rule of table.rules) {
      if (isSkipRule(rule)) continue
      if (rule.settlesPostedEvent) {
        subjects.set(rule.settlesPostedEvent.liabilitySubjectCode, '个人垫付逐笔台账受控科目')
      }
      if (rule.referencedBalance) {
        subjects.set(rule.referencedBalance.subjectCode, '余额引用逐笔台账受控科目')
        if (rule.referencedBalance.consumptionSubjectCode) {
          subjects.set(rule.referencedBalance.consumptionSubjectCode, '余额引用累计抵减受控科目')
        }
      }
    }
  }
  return subjects
}
