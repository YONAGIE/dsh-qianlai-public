import { bankRegistrationView } from './bank-accounts.js'
import { effectiveCompanyFacts, onboardingBookStatus } from './company-onboarding.js'
import { registeredVatCadence } from './deadlines.js'
import type { LoadedPack } from './pack.js'
import { todayInChina } from './period.js'
import type { BookStore } from './store.js'

export interface LocalTaxTip {
  readonly title: string
  readonly summary: string
}

export interface OnboardingBrief {
  readonly generatedDate: string
  readonly autoShow: boolean
  readonly companyName: string
  readonly shortName: string
  readonly taxIdTail?: string
  readonly taxSourceLabel: string
  readonly establishedOn: string
  readonly startMonth: string
  readonly taxpayerIdentity: string
  readonly taxSub: string
  readonly payrollTitle: string
  readonly payrollSub: string
  readonly bankTitle: string
  readonly bankSub: string
  readonly regionLabel: string
  readonly taxAuthority: string
  readonly accountingSystem: string
  readonly cadence: {
    readonly monthlyDate: string
    readonly monthlyItems: readonly string[]
    readonly quarterlyDate: string
    readonly quarterlyItems: readonly string[]
    readonly yearlyDate: string
    readonly yearlyItems: readonly string[]
  }
  readonly localTax: {
    readonly tips: readonly LocalTaxTip[]
    readonly hotline: string
    readonly hotlineNote: string
  }
  readonly bookkeepingHighlights: readonly {
    readonly title: string
    readonly summary: string
    readonly badge: string
    readonly tone: 'green' | 'blue' | 'purple'
  }[]
  readonly quickPrompts: readonly string[]
}

interface RegionGuide {
  readonly match: RegExp
  readonly taxSite: string
  readonly hotlineNote: string
  readonly tips: readonly LocalTaxTip[]
}

const REGION_GUIDES: readonly RegionGuide[] = [
  {
    match: /浙江|杭州|宁波|温州|嘉兴|湖州|绍兴|金华|衢州|舟山|台州|丽水/,
    taxSite: '浙江省电子税务局',
    hotlineNote: '浙江省纳税服务热线（按语音转当地人工）',
    tips: [
      { title: '浙江电税实名授权', summary: '法人或财务负责人变更后，记得同步办税员授权。' },
      { title: '季度 30 万免征红线', summary: '数电票临近季度 30 万免征额时，我会提前预警。' },
      { title: '报完回执发我就停催', summary: '申报截图微信发我，系统自动标已报、不再打扰。' },
    ],
  },
  {
    match: /北京/,
    taxSite: '北京市电子税务局',
    hotlineNote: '北京市纳税服务热线（按语音转主管区局人工）',
    tips: [
      { title: '对公户 15 日内报备', summary: '新开对公账户后，需在北京市电税做存款账户报告。' },
      { title: '零收入也须按季申报', summary: '没开票也要在季后 15 日前申报，避免非正常户。' },
      { title: '报完回执发我就停催', summary: '申报截图微信发我，系统自动标已报、不再打扰。' },
    ],
  },
  {
    match: /上海/,
    taxSite: '上海市电子税务局',
    hotlineNote: '上海市纳税服务热线（按语音转当地人工）',
    tips: [
      { title: '一网通办与实名核验', summary: '办税人员变动后及时更新实名绑定与开票授权。' },
      { title: '季度 30 万免征监测', summary: '小规模开票临近免征门槛时，我会提前给您预警。' },
      { title: '报完回执发我就停催', summary: '申报回执微信发我，自动归档并停止重复提醒。' },
    ],
  },
  {
    match: /广东|深圳|广州|东莞|佛山|珠海/,
    taxSite: '广东省电子税务局',
    hotlineNote: '广东/深圳纳税服务热线（按语音转当地人工）',
    tips: [
      { title: '电税实名与数电票额度', summary: '留意电子税务局实名认证有效期及数电票月度额度。' },
      { title: '季度 30 万免征监测', summary: '不含税销售额临近免征线前，我会提前提醒您把控。' },
      { title: '报完回执发我就停催', summary: '报税回执随时发我，归档后该属期不再重复催报。' },
    ],
  },
  {
    match: /江苏|南京|苏州|无锡|常州|南通/,
    taxSite: '江苏省电子税务局',
    hotlineNote: '江苏省纳税服务热线（按语音转当地人工）',
    tips: [
      { title: '江苏电税实名授权', summary: '法定代表人与办税员实名信息保持一致，办税更顺畅。' },
      { title: '季度 30 万免征监测', summary: '开票临近季度 30 万免征门槛时，我会提前提示。' },
      { title: '报完回执发我就停催', summary: '完成申报把回执发我，系统自动记录并停催。' },
    ],
  },
]

const DEFAULT_GUIDE: Omit<RegionGuide, 'match'> = {
  taxSite: '当地电子税务局',
  hotlineNote: '全国统一纳税服务热线（按语音转主管税务机关）',
  tips: [
    { title: '电子税务局实名授权', summary: '法人或办税员变动后，及时在电税更新实名绑定。' },
    { title: '零收入也须按期申报', summary: '小规模无论有无开票，均须在征期内完成申报。' },
    { title: '报完回执发我就停催', summary: '申报回执发给张姐归档，该属期不再重复提醒。' },
  ],
}

function shortenCompanyName(name: string): string {
  const cleaned = name.trim()
  const short = cleaned
    .replace(/有限责任公司$/, '')
    .replace(/股份有限公司$/, '')
    .replace(/有限公司$/, '')
  return short.length >= 4 ? short : cleaned
}

function resolveRegionLabel(province?: string, city?: string, authority?: string): string {
  if (province && city) {
    const p = province.replace(/(?:省|市|自治区|特别行政区)$/, '')
    const c = city.replace(/市$/, '')
    return p === c ? p : `${p} · ${c}`
  }
  if (city) return city.replace(/市$/, '')
  if (province) return province.replace(/(?:省|市|自治区)$/, '')
  const text = authority ?? ''
  const cityMatch = text.match(/([\u4e00-\u9fa5]{2,4})市([\u4e00-\u9fa5]{2,4}[区县市])?/)
  if (cityMatch) return cityMatch[2] ? `${cityMatch[1]} · ${cityMatch[2].replace(/[区县市]$/, '')}` : cityMatch[1]!
  const provMatch = text.match(/([\u4e00-\u9fa5]{2,3})(?:省|市)/)
  if (provMatch) return provMatch[1]!
  return '注册地'
}

function resolveRegionGuide(regionText: string): Omit<RegionGuide, 'match'> {
  return REGION_GUIDES.find(guide => guide.match.test(regionText)) ?? DEFAULT_GUIDE
}

function resolveSocialLabel(social?: string, hasPayroll?: boolean): { title: string; sub: string } {
  if (!hasPayroll) {
    return { title: '暂不发薪', sub: '已静音多余工资催办' }
  }
  switch (social) {
    case 'all':
      return { title: '全员参保', sub: '工资与社保同步核对' }
    case 'partial':
      return { title: '部分参保', sub: '按实缴名单逐人核对' }
    case 'none':
      return { title: '暂未参保', sub: '后续参保随时开启' }
    default:
      return { title: '社保待核实', sub: '核对回执后自动补齐' }
  }
}

export function buildOnboardingBrief(store: BookStore, _pack: LoadedPack, now: Date): OnboardingBrief | undefined {
  const company = store.company()
  if (!company || company.isSample) return undefined
  const record = store.companyOnboarding()
  const status = onboardingBookStatus(store)
  const facts = effectiveCompanyFacts(store)
  const today = todayInChina(now)
  const enterprise = record?.enterprise
  const payroll = record?.payroll
  const accounting = record?.accounting

  const taxAuthority = enterprise?.taxAuthority?.trim() || '当地主管税务机关'
  const regionLabel = resolveRegionLabel(enterprise?.province, enterprise?.city, taxAuthority)
  const guide = resolveRegionGuide([enterprise?.province, enterprise?.city, taxAuthority, company.name].filter(Boolean).join(' '))

  const hasPayroll = payroll ? payroll.payroll === 'scheduled' : facts['entity.has_payroll'] !== 'no'
  const vatCadence = registeredVatCadence(store, today) ?? 'quarterly'

  const socialInfo = resolveSocialLabel(payroll?.social, hasPayroll)
  const payrollTitle = hasPayroll
    ? (payroll?.payday ? `每月 ${payroll.payday} 日发薪` : '定期发薪')
    : socialInfo.title
  const payrollSub = hasPayroll
    ? (payroll?.social === 'all' ? '全员参保 · 工资社保同核'
      : payroll?.social === 'partial' ? '部分参保 · 逐人核对'
      : payroll?.social === 'none' ? '暂未参保 · 仅核工资个税'
      : '社保待核实 · 按实核对')
    : socialInfo.sub

  const bankView = bankRegistrationView(store, company.accountingStartMonth)
  const firstAccount = enterprise?.accounts?.[0]
  const rawBankName = firstAccount?.bank?.trim() || '对公银行'
  const shortBankName = rawBankName.replace(/^(.*?(?:银行|信用社|农商行)).*$/, '$1')
  const tail = firstAccount?.number ? firstAccount.number.slice(-4) : ''
  const bankTitle = firstAccount
    ? `${shortBankName}${tail ? ` · ${tail}` : ''}`
    : bankView.accounts.length > 0
      ? bankView.accounts[0]!.label
      : enterprise?.bankStatus === 'none'
        ? '暂无对公账户'
        : '对公账户待补'
  const bankSub = enterprise?.accounts && enterprise.accounts.length > 1
    ? `已登记 ${enterprise.accounts.length} 个对公户`
    : firstAccount
      ? (rawBankName !== shortBankName ? rawBankName : '对公户已登记 · 支持流水对账')
      : bankView.accounts.length > 0
        ? '对公户已登记 · 支持流水对账'
        : enterprise?.bankStatus === 'none'
          ? '后续开户拍照发我即可'
          : '开户后拍照发我即可补录'

  const taxpayerIdentity = enterprise?.taxpayerIdentity === 'general'
    ? '一般纳税人'
    : enterprise?.taxpayerIdentity === 'unknown'
      ? '待核实纳税人'
      : '小规模纳税人'
  const taxStatus = enterprise?.taxStatus || '正常'
  const accountingSystem = enterprise?.accountingSystem || '小企业会计准则'
  const establishedOn = enterprise?.establishedOn ? enterprise.establishedOn.replace(/-/g, '.') : '已登记'

  const monthlyItems: string[] = []
  if (hasPayroll) {
    monthlyItems.push('申报个人所得税')
    monthlyItems.push(payroll?.social === 'none' ? '核对工资发放表' : '核对工资与社保')
  } else {
    monthlyItems.push('工资个税自动静默')
    monthlyItems.push('登记费用与老板垫付')
  }
  if (vatCadence === 'monthly') {
    monthlyItems.push('申报月度增值税及附加')
  } else {
    monthlyItems.push('月结并出利润表')
  }

  const quarterlyItems = vatCadence === 'monthly'
    ? ['申报企业所得税预缴', '季度经营利润复盘', '核对往来与垫付余额']
    : ['申报增值税及附加', '申报企业所得税预缴', '盯紧 30 万免征线']

  const yearlyItems = ['企业所得税汇算清缴', '市场监管工商年报', '全年账簿凭证归档']

  const handoffKind = status?.completed ? status.handoff.kind : undefined
  const firstPrompt = handoffKind === 'confirm-opening-balances'
    ? '确认一下咱们期初余额是否为零'
    : handoffKind === 'prior-period-balances'
      ? '我来发上月末科目余额表核对期初'
      : handoffKind === 'reconstruct-opening-balances'
        ? '帮我一起核对一下期初余额'
        : handoffKind === 'review-book-periods'
          ? '核对一下旧账衔接月份怎么处理'
          : '这个月我还差哪些资料？'

  const quickPrompts = [
    firstPrompt,
    hasPayroll ? '这个月工资和个税怎么核？' : '下个季度什么时候报税？',
    '老板垫付的钱怎么记？',
  ]

  const bookkeepingHighlights: OnboardingBrief['bookkeepingHighlights'] = [
    {
      title: '这笔到账的钱，对应哪单生意？',
      summary: '银行回单、发票和合同合在一起看，笔笔有据可查。',
      badge: '回单 ↔ 发票合同',
      tone: 'green',
    },
    hasPayroll
      ? {
          title: '发工资前，每个人的数都能核',
          summary: '工资表与社保扣款一表对齐，计提与实发不重不漏。',
          badge: '工资 ⇄ 社保同步',
          tone: 'blue',
        }
      : {
          title: '票据流水自动分类，月末一键体检',
          summary: '收入、费用、折旧与免税结转按准则自动校验防重。',
          badge: '月结自动体检',
          tone: 'blue',
        },
    {
      title: '老板垫付单独立账，先预演再落账',
      summary: '公私往来清清楚楚，每笔正式入账前先让您看清再确认。',
      badge: '预演确认 → 落账',
      tone: 'purple',
    },
  ]

  const taxSourceLabel = enterprise?.officialTax
    ? guide.taxSite
    : record?.mode === 'scan'
      ? guide.taxSite
      : '企业建档与工商税务资料'

  const autoShow = Boolean(record?.completedAt && !record.briefDismissedAt)

  return {
    generatedDate: today,
    autoShow,
    companyName: company.name,
    shortName: shortenCompanyName(company.name),
    ...(company.taxId ? { taxIdTail: company.taxId.slice(-4) } : {}),
    taxSourceLabel,
    establishedOn,
    startMonth: accounting?.startMonth || company.accountingStartMonth,
    taxpayerIdentity,
    taxSub: `${taxStatus} · ${taxAuthority.replace(/^国家税务总局/, '')}`,
    payrollTitle,
    payrollSub,
    bankTitle,
    bankSub,
    regionLabel,
    taxAuthority,
    accountingSystem,
    cadence: {
      monthlyDate: hasPayroll || vatCadence === 'monthly' ? '15 日' : '每月底',
      monthlyItems,
      quarterlyDate: '次月 15 日',
      quarterlyItems,
      yearlyDate: '5–6 月',
      yearlyItems,
    },
    localTax: {
      tips: guide.tips,
      hotline: '12366',
      hotlineNote: guide.hotlineNote,
    },
    bookkeepingHighlights,
    quickPrompts,
  }
}

export function dismissOnboardingBrief(store: BookStore, now: Date): { accepted: true; dismissedAt: string } {
  const dismissedAt = now.toISOString()
  store.transaction(() => {
    const record = store.companyOnboarding()
    if (!record) return
    if (record.briefDismissedAt) return
    store.saveCompanyOnboarding({ ...record, briefDismissedAt: dismissedAt })
  })
  return { accepted: true, dismissedAt }
}
