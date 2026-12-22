import { extractTaxObligationsFromText, type ExtractedTaxObligation } from './onboarding-document.js'

export type TriageCategory =
  | 'invoice'
  | 'tax_registration'
  | 'tax_receipt'
  | 'tax_form'
  | 'tax_portal_screenshot'
  | 'opening_balance_sheet'
  | 'bank_statement'
  | 'payroll'
  | 'social_insurance'
  | 'personal_advance'
  | 'bank_receipt'
  | 'contract'
  | 'voucher_summary'
  | 'unknown'

export const TRIAGE_CATEGORY_LABELS: Readonly<Record<TriageCategory, string>> = {
  invoice: '发票',
  tax_registration: '税务登记表',
  tax_receipt: '已申报回执',
  tax_form: '待申报税表',
  tax_portal_screenshot: '税务端/报税提醒截图',
  opening_balance_sheet: '期初科目余额表',
  bank_statement: '银行对账单',
  payroll: '工资资料',
  social_insurance: '社保资料',
  personal_advance: '个人垫付报销单',
  bank_receipt: '银行电子回单',
  contract: '合同与交付单',
  voucher_summary: '票据汇总单',
  unknown: '待归类材料',
}

export type TaxPortalScreenshotKind = 'etax_app' | 'etax_web' | 'iit_client' | 'iit_app'

export interface MaterialTriage {
  readonly fileName: string
  readonly category: TriageCategory
  readonly categoryLabel: string
  readonly period: string | null
  readonly companyName?: string
  readonly bankName?: string
  readonly accountTail?: string
  readonly amount?: string
  readonly invoiceNumber?: string
  readonly alreadyFiled?: boolean
  readonly obligations?: readonly ExtractedTaxObligation[]
  readonly portalKind?: TaxPortalScreenshotKind
  readonly portalHint?: string
  readonly suggestedTaxKind?: 'vat' | 'income-prepayment' | 'income-annual' | 'payroll-withholding'
  readonly needsAttention: boolean
  readonly attentionReason?: string
  readonly suggestedMissing?: string
  readonly summary: string
}

export interface BatchTriageSummary {
  readonly total: number
  readonly autoFiled: readonly MaterialTriage[]
  readonly needsAttention: readonly MaterialTriage[]
  readonly headline: string
}

function compactSpaces(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t\u3000]+/g, ' ')
}

function normalizeCompany(name: string): string {
  return name.normalize('NFKC').replace(/[\s（）()]/g, '')
}

function parseDate(raw: string): string | undefined {
  const cn = /(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(raw)
  if (cn) return `${cn[1]}-${cn[2]!.padStart(2, '0')}-${cn[3]!.padStart(2, '0')}`
  const iso = /(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(raw)
  if (iso) return `${iso[1]}-${iso[2]!.padStart(2, '0')}-${iso[3]!.padStart(2, '0')}`
  return undefined
}

function parsePeriod(raw: string): string | null {
  const joined = raw.replace(/(20\d{2}-)\s*\n\s*(\d{2})/g, '$1$2')
  const qCn = /(20\d{2})\s*年\s*第?\s*([1-4])\s*季度/.exec(joined)
  if (qCn) return `${qCn[1]}-Q${qCn[2]}`
  const qEn = /(20\d{2})\s*-?\s*Q([1-4])/i.exec(joined)
  if (qEn) return `${qEn[1]}-Q${qEn[2]}`
  const dateRange = /(20\d{2})[-/.](0[1-9]|1[0-2])[-/.]01\s*(?:至|~|-)\s*(20\d{2})[-/.](0[1-9]|1[0-2])/.exec(joined)
  if (dateRange) {
    const startM = Number(dateRange[2])
    const endM = Number(dateRange[4])
    if (dateRange[1] === dateRange[3] && endM - startM === 2 && startM % 3 === 1) {
      return `${dateRange[1]}-Q${Math.floor(endM / 3)}`
    }
    return `${dateRange[1]}-${dateRange[2]}`
  }
  const ymCn = /(20\d{2})\s*年\s*(\d{1,2})\s*月/.exec(joined)
  if (ymCn) return `${ymCn[1]}-${ymCn[2]!.padStart(2, '0')}`
  const ym = /(20\d{2})-(0[1-9]|1[0-2])/.exec(joined)
  if (ym) return `${ym[1]}-${ym[2]}`
  return null
}

function extractAmount(text: string): string | undefined {
  const patterns = [
    /(?:价税合计|实缴社保费总额|收款金额|合同总价款|垫付含税金额|本期应纳税额|本期应补（退）税额|实发工资)[^\n]{0,60}?[¥￥]\s*([\d,]+\.\d{2})/,
    /（小写）\s*[¥￥]?\s*([\d,]+\.\d{2})/,
    /(?:期末余额（元）|期末余额)\s*([\d,]+\.\d{2})/,
    /合\s*计[^\n]{0,40}?([\d,]+\.\d{2})\s*元?/,
    /[¥￥]\s*([\d,]+\.\d{2})/,
  ]
  for (const pattern of patterns) {
    const m = pattern.exec(text)
    if (m?.[1]) return m[1].replace(/,/g, '')
  }
  return undefined
}

function extractTail(text: string): string | undefined {
  const tailExplicit = /尾号\s*[:：]?\s*(\d{4})/.exec(text)
  if (tailExplicit?.[1]) return tailExplicit[1]
  const acct = /(?:银行)?账号\s*[:：]?\s*\d{6,}(\d{4})/.exec(text)
  if (acct?.[1]) return acct[1]
  return undefined
}

function extractBank(text: string): string | undefined {
  const bank = /(中国工商银行|工商银行|招商银行|中国建设银行|建设银行|中国农业银行|农业银行|中国银行|交通银行|平安银行|兴业银行|浦发银行|民生银行|中信银行|光大银行|杭州银行|宁波银行|浙商银行)/.exec(text)
  return bank?.[1]
}

function extractLabeledCompany(text: string): string | undefined {
  const patterns = [
    /(?:缴费人[（(]单位[）)]名称|参保单位名称|纳税人名称|编制单位|承担主体|企业名称|收款人户名)\s*[:：]?\s*([^\n\r ]{2,60}(?:有限公司|有限责任公司|股份有限公司|事务所|中心|工作室|经营部))/,
    /乙方[（(]受托方[）)]\s*[:：]?\s*([^\n\r（(]{2,60}(?:有限公司|有限责任公司|股份有限公司))/,
    /(?<![收付]款人)户名\s*[:：]?\s*([^\n\r ]{2,60}(?:有限公司|有限责任公司|股份有限公司|事务所|中心|工作室|经营部))/,
  ]
  for (const p of patterns) {
    const m = p.exec(text)
    if (m?.[1]) return m[1].trim()
  }
  return undefined
}

function extractInvoiceParties(text: string): { buyer?: string; seller?: string } {
  const collapsed = text
    .replace(/购\s*\n\s*买\s*\n\s*方\s*\n\s*信\s*\n\s*息/g, '购买方信息')
    .replace(/销\s*\n\s*售\s*\n\s*方\s*\n\s*信\s*\n\s*息/g, '销售方信息')
  const buyerIdx = collapsed.indexOf('购买方信息')
  const sellerIdx = collapsed.indexOf('销售方信息')
  const nameRe = /名\s*称\s*[:：]\s*([^\n\r]{2,80})/
  const buyer = buyerIdx >= 0
    ? nameRe.exec(collapsed.slice(buyerIdx, sellerIdx > buyerIdx ? sellerIdx : buyerIdx + 220))?.[1]?.trim()
    : undefined
  const seller = sellerIdx >= 0
    ? nameRe.exec(collapsed.slice(sellerIdx, sellerIdx + 220))?.[1]?.trim()
    : undefined
  return { ...(buyer ? { buyer } : {}), ...(seller ? { seller } : {}) }
}

function classifyDocument(text: string, fileName: string): TriageCategory {
  const normalized = compactSpaces(text)
  const flattened = normalized.replace(/\s+/g, '')
  const head = flattened.slice(0, 600)

  // 1. 个人垫付费用确认单（优先于发票，因为第 2 页或正文常引用所附数电票号码）
  if (/个人垫付费用(?:报销)?确认单|股东个人垫付费用|(?:个人垫付|员工垫付|股东垫付).{0,20}(?:报销单|确认单|明细)/.test(head)) return 'personal_advance'
  // 2. 税务登记及税（费）种认定信息表
  if (/税务登记及税[（(]费[）)]种认定信息表|纳税人税务登记|税[（(]费[）)]种认定/.test(head)) return 'tax_registration'
  // 3. 已申报税务回执（优先于待申报税表与普通税务端首页截图；兼容电子税务局与自然人扣缴端申报成功截图）
  if (/(?:申报回执|季报回执|月报回执|已申报成功|申报成功|受理成功|扣缴申报已完成|电子受理专用章|税收完税证明|电子缴款凭证|电子税务局申报回执)/.test(flattened)
    && !/申报期截止至.{0,20}距离结束还有/.test(flattened)) {
    return 'tax_receipt'
  }
  // 4. 待申报税表/核对表
  if (/(?:申报数据核对表|待申报税表|待最终提交申报|增值税及附加税费申报表|扣缴个人所得税报告表)/.test(flattened)) return 'tax_form'
  // 4.5 电子税务局 App / 网页版 / 自然人扣缴端 / 个税 App 报税提醒与首页截图（甩图即懂）
  if (/(?:申报期截止至|距离(?:申报)?结束还有\d+天|办税进度及结果信息查询|纳税缴费信用管理|维护重要办税信息|全量发票查询|延期申报申请|本期应申报|自然人电子税务局|扣缴端|综合所得申报|扣缴义务人登录|我要办税)/.test(flattened)) {
    return 'tax_portal_screenshot'
  }
  // 5. 期初科目余额表（兼容金蝶/用友/好会计/柠檬云常见标题）
  if (/(?:科目余额表|发生额及余额表|总账科目余额表|试算平衡表)/.test(head)) return 'opening_balance_sheet'
  // 6. 数电/增值税发票（优先级高于银行对账单，防止备注栏的收款账号导致误判！）
  if (/(?:数电电子发票|电子发票[（(]普通发票[）)]|电子发票[（(]增值税专用发票[）)]|发票联[（(]电子归档[）)]|发票号码[:：]?\d{8,20})/.test(head)
    || (/购买方信息/.test(flattened) && /销售方信息/.test(flattened) && /价税合计/.test(flattened))) {
    return 'invoice'
  }
  // 7. 银行对账单 / 交易明细（兼容工农中建招等真实网银 PDF，不再要求必须同时打印「期初余额」与「期末余额」）
  const hasBankTableMarkers = /(?:交易日期|记账日期|入账日期|交易时间)/.test(flattened)
    && /(?:借方|贷方|支出|收入|交易金额|发生额)/.test(flattened)
    && /余额/.test(flattened)
  if ((/(?:对公账户电子对账单|银行对账单|对账起止日期|历史交易明细|活期交易明细|账户交易明细|对公活期明细|交易明细清单|银行流水|账务明细)/.test(head) && (hasBankTableMarkers || (/期初余额|上期余额|起始余额/.test(flattened) && /期末余额|当前余额/.test(flattened))))
    || (extractBank(normalized) && hasBankTableMarkers && !/(?:电子回单专用章|回单编号[:：]|客户入账电子回单)/.test(head))) {
    return 'bank_statement'
  }
  // 8. 员工工资发放表 / 薪酬汇总 / 代发工资明细（可能内嵌批量代发回单，优先归为工资资料）
  if (/(?:员工工资发放表|员工工资更正|工资绩效补发|工资所属月份|应发工资.*实发工资|薪酬汇总表|工资明细表|代发工资明细)/.test(flattened)) {
    return 'payroll'
  }
  // 9. 社保缴费证明 / 参保人员名册 / 公积金汇缴
  if (/(?:社会保险费缴费证明|社会保险费.*完税证明|社保缴费清单|参保人员名册|参保人员增加申报表|社会保险信息系统|单位社保编号|住房公积金汇缴)/.test(flattened)) {
    return 'social_insurance'
  }
  // 10. 经营票据及往来还款汇总表
  if (/(?:经营票据及往来还款汇总表|补账期间收支票据)/.test(head)) return 'voucher_summary'
  // 11. 单笔银行客户入账/付款电子回单（优先于合同，避免回单备注中提及「交付确认单/合同」导致误判）
  if (/(?:客户入账电子回单|电子回单专用章|回单编号[:：]|银行电子回单|业务回单|收款回单|付款回单|网上银行电子回单)/.test(head)) return 'bank_receipt'
  // 12. 技术/服务/采购/租赁合同及交付确认单
  if (/(?:技术咨询服务合同|服务合同核心条款|项目成果交付确认回执|交付确认单|甲方[（(]委托方[）)]|(?:技术服务|咨询服务|采购|房屋租赁|办公租赁)合同|项目验收单)/.test(flattened)) {
    return 'contract'
  }
  if (/入账日期/.test(head)) return 'bank_receipt'

  // 文件名兜底（当 PDF 为纯扫描无文字层时）
  if (/发票/.test(fileName)) return 'invoice'
  if (/税务登记/.test(fileName)) return 'tax_registration'
  if (/回执/.test(fileName) && /税|季报|月报/.test(fileName)) return 'tax_receipt'
  if (/税表/.test(fileName)) return 'tax_form'
  if (/余额表/.test(fileName)) return 'opening_balance_sheet'
  if (/对账单|流水/.test(fileName)) return 'bank_statement'
  if (/工资/.test(fileName)) return 'payroll'
  if (/社保|参保/.test(fileName)) return 'social_insurance'
  if (/垫付/.test(fileName)) return 'personal_advance'
  if (/合同|交付/.test(fileName)) return 'contract'
  if (/回单/.test(fileName)) return 'bank_receipt'
  return 'unknown'
}

function extractPeriodByCategory(category: TriageCategory, text: string, fileName: string): string | null {
  const normalized = compactSpaces(text)
  const tryLabel = (re: RegExp) => {
    const m = re.exec(normalized)
    return m?.[1] ? parsePeriod(m[1]) : null
  }
  switch (category) {
    case 'bank_statement':
      return tryLabel(/(?:对账起止日期|查询起止日期|交易起止日期|统计区间|查询区间|起止日期|明细期间)\s*[:：]?\s*([^\n]{6,45})/)
        ?? parsePeriod(normalized)
        ?? parsePeriod(fileName)
    case 'invoice': {
      const issue = /开票日期\s*[:：]?\s*([^\n]{6,30})/.exec(normalized)?.[1]
      const d = issue ? parseDate(issue) : undefined
      return d ? d.slice(0, 7) : parsePeriod(fileName)
    }
    case 'payroll':
      return tryLabel(/(?:工资所属月份|所属期间)\s*[:：]?\s*([^\n]{6,40})/) ?? parsePeriod(fileName)
    case 'social_insurance':
      return tryLabel(/(?:增员生效月份|费款所属期|名册所属月份|所属期)\s*[:：]?\s*([^\n]{6,45}(?:\n\s*\d{2}[）)])?)/) ?? parsePeriod(fileName)
    case 'tax_receipt':
    case 'tax_form':
      return tryLabel(/税款所属期\s*[:：]?\s*([^\n]{6,50}(?:\n[^\n]{0,20})?)/) ?? parsePeriod(fileName)
    case 'opening_balance_sheet':
      return tryLabel(/(?:会计期间|所属期间|期间|账期)\s*[:：]?\s*([^\n]{6,40})/) ?? parsePeriod(fileName)
    case 'personal_advance': {
      const d = parseDate(/业务发生日期\s*[:：]?\s*([^\n]{6,30})/.exec(normalized)?.[1] ?? '')
      return d ? d.slice(0, 7) : parsePeriod(fileName)
    }
    case 'bank_receipt': {
      const d = parseDate(/入账日期\s*[:：]?\s*([^\n]{6,30})/.exec(normalized)?.[1] ?? '')
      return d ? d.slice(0, 7) : parsePeriod(fileName)
    }
    case 'contract': {
      return tryLabel(/委托服务内容\s*[:：]?\s*([^\n]{4,40})/)
        ?? (parseDate(/交付确认日\s*[:：]?\s*([^\n]{6,30})/.exec(normalized)?.[1] ?? '')?.slice(0, 7) ?? null)
        ?? (parseDate(/签订日期\s*[:：]?\s*([^\n]{6,30})/.exec(normalized)?.[1] ?? '')?.slice(0, 7) ?? null)
        ?? parsePeriod(fileName)
    }
    case 'voucher_summary':
      return tryLabel(/归属会计期间\s*[:：]?\s*([^\n]{6,40})/) ?? parsePeriod(fileName)
    case 'tax_registration':
      return null
    default:
      return parsePeriod(normalized) ?? parsePeriod(fileName)
  }
}

function inferSuggestedTaxKind(text: string): 'vat' | 'income-prepayment' | 'income-annual' | 'payroll-withholding' | undefined {
  const flat = text.replace(/\s+/g, '')
  if (/(?:个人所得税|扣缴个人所得税|综合所得申报|工资薪金所得|自然人电子税务局)/.test(flat)) return 'payroll-withholding'
  if (/汇算清缴|企业所得税年度/.test(flat)) return 'income-annual'
  if (/企业所得税/.test(flat)) return 'income-prepayment'
  if (/(?:增值税|附加税费)/.test(flat)) return 'vat'
  return undefined
}

function detectTaxPortalScreenshot(text: string): { portalKind: TaxPortalScreenshotKind; portalHint: string } {
  const flat = text.replace(/\s+/g, '')
  if (/(?:扣缴端|综合所得申报|正常工资薪金所得|扣缴义务人)/.test(flat)) {
    return {
      portalKind: 'iit_client',
      portalHint: '这是电脑端「自然人电子税务局（扣缴端）」界面，专门用于申报公司发薪代扣个人所得税；可先调 moneycome_tax_work(action="filing-brief") 核对本期工资个税底稿。',
    }
  }
  if (/(?:个人所得税APP|个人所得税App|综合所得年度汇算|专项附加扣除填报)/.test(flat)) {
    return {
      portalKind: 'iit_app',
      portalHint: '这是个人使用的「个人所得税 App」界面，公司代扣代缴员工工资个税需在电脑端「自然人电子税务局（扣缴端）」办理，企业增值税/企税在「电子税务局」办理。',
    }
  }
  if (/(?:办税进度及结果信息查询|纳税缴费信用管理|维护重要办税信息|办&查|身份切换|申报期截止至)/.test(flat)) {
    return {
      portalKind: 'etax_app',
      portalHint: '这是手机「电子税务局 App」界面（不是公司个税扣缴端）；请立刻调用 moneycome_tax_work(action="filing-brief") 核对本月哪些税必报、哪些按季本月不用管，并写清对应办理入口与参考底稿。',
    }
  }
  return {
    portalKind: 'etax_web',
    portalHint: '这是「电子税务局」企业办税页面；请调用 moneycome_tax_work(action="filing-brief") 对照本机账本核对本期必报项、免管项与应填参考底稿。',
  }
}

/**
 * 0 模型费用的确定性单据分诊器：
 * 识别 13 类中国真实财税原件与税务端提醒截图，抽取真实归属月/季、银行尾号、金额、税务周期和待补件提示。
 */
export function triageDocumentText(fileName: string, text: string, expectedCompanyName?: string): MaterialTriage {
  const normalized = compactSpaces(text)
  const category = classifyDocument(normalized, fileName)
  const categoryLabel = TRIAGE_CATEGORY_LABELS[category]
  const period = extractPeriodByCategory(category, normalized, fileName)
  const amount = extractAmount(normalized)
  const bankName = category === 'bank_statement' || category === 'bank_receipt' ? extractBank(normalized) : undefined
  const accountTail = category === 'bank_statement' || category === 'bank_receipt' || category === 'contract' || category === 'voucher_summary'
    ? extractTail(normalized)
    : undefined
  const invoiceNumber = category === 'invoice'
    ? /发票号码\s*[:：]?\s*(\d{8,20})/.exec(normalized)?.[1]
    : undefined
  const obligations = category === 'tax_registration' ? extractTaxObligationsFromText(normalized) : undefined
  const portalInfo = category === 'tax_portal_screenshot' ? detectTaxPortalScreenshot(normalized) : undefined
  const suggestedTaxKind = category === 'tax_receipt' || category === 'tax_form'
    ? inferSuggestedTaxKind(`${fileName}\n${normalized}`)
    : undefined

  let companyName = extractLabeledCompany(normalized)
  if (!companyName && category === 'tax_portal_screenshot') {
    const m = /([^\s\n\r]{2,40}(?:有限公司|有限责任公司|股份有限公司|事务所|中心|工作室|经营部))/.exec(normalized)
    if (m?.[1]) companyName = m[1].trim()
  }
  let needsAttention = false
  let attentionReason: string | undefined
  let suggestedMissing: string | undefined

  if (category === 'invoice') {
    const parties = extractInvoiceParties(normalized)
    if (expectedCompanyName) {
      const target = normalizeCompany(expectedCompanyName)
      const matchBuyer = parties.buyer && normalizeCompany(parties.buyer) === target
      const matchSeller = parties.seller && normalizeCompany(parties.seller) === target
      companyName = matchBuyer ? parties.buyer : matchSeller ? parties.seller : (parties.buyer ?? parties.seller)
      if ((parties.buyer || parties.seller) && !matchBuyer && !matchSeller) {
        needsAttention = true
        attentionReason = '发票购销方抬头均与当前公司名称不一致，请核对是否传错抬头。'
      }
    } else {
      companyName = parties.buyer ?? parties.seller
    }
  } else if (expectedCompanyName && companyName && normalizeCompany(companyName) !== normalizeCompany(expectedCompanyName)) {
    needsAttention = true
    attentionReason = `材料抬头「${companyName}」与当前账本企业不一致，请核对原件。`
  }

  if (category === 'bank_receipt' && /待补合同|暂未随本回单附送|用印流程中|合同尚未签订/.test(normalized)) {
    needsAttention = true
    suggestedMissing = '正式合同及交付确认单'
    attentionReason = '该笔银行收款回单备注合同尚未附送，建议先挂账暂存待办，补齐合同后再确认收入。'
  }

  const alreadyFiled = category === 'tax_receipt' ? true : undefined
  const parts = [
    categoryLabel,
    ...(period ? [period] : []),
    ...(accountTail ? [`尾号 ${accountTail}`] : []),
    ...(amount ? [`${amount} 元`] : []),
    ...(alreadyFiled ? ['已报归档'] : []),
  ]
  return {
    fileName,
    category,
    categoryLabel,
    period,
    ...(companyName ? { companyName } : {}),
    ...(bankName ? { bankName } : {}),
    ...(accountTail ? { accountTail } : {}),
    ...(amount ? { amount } : {}),
    ...(invoiceNumber ? { invoiceNumber } : {}),
    ...(alreadyFiled ? { alreadyFiled } : {}),
    ...(obligations?.length ? { obligations } : {}),
    ...(portalInfo ? { portalKind: portalInfo.portalKind, portalHint: portalInfo.portalHint } : {}),
    ...(suggestedTaxKind ? { suggestedTaxKind } : {}),
    needsAttention,
    ...(attentionReason ? { attentionReason } : {}),
    ...(suggestedMissing ? { suggestedMissing } : {}),
    summary: parts.join(' · '),
  }
}

/** 将同轮多份原件分诊结果归类为「可静默归档」与「需老板关注/确认」两桶，供左侧批量受理卡展示。 */
export function triageBatch(items: readonly MaterialTriage[]): BatchTriageSummary {
  const autoFiled = items.filter(item => !item.needsAttention)
  const needsAttention = items.filter(item => item.needsAttention)
  const headline = needsAttention.length === 0
    ? `已自动识别并归档 ${autoFiled.length} 份材料`
    : autoFiled.length === 0
      ? `收到 ${needsAttention.length} 份材料，有 ${needsAttention.length} 项待您确认或补件`
      : `已静默归档 ${autoFiled.length} 份材料，另发现 ${needsAttention.length} 项待处理`
  return { total: items.length, autoFiled, needsAttention, headline }
}
