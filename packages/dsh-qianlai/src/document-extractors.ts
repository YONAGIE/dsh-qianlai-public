import { inflateRawSync } from 'node:zlib'

import {
  formatCents,
  hasBlockingImportFailure,
  parseAmountToCents,
  parseChineseAmountToCents,
  runPrintedFigureChecks,
  runStatementImportChecks,
  type RawStatementRow,
} from '@moneycome/fintax-core'

export interface LayoutToken {
  readonly x: number
  readonly y: number
  readonly text: string
}

export interface PdfPageLayout {
  readonly width: number
  readonly height: number
  readonly tokens: readonly LayoutToken[]
}

export interface ExtractedInvoice {
  readonly kind: 'invoice'
  readonly engine: 'xml' | 'ofd' | 'pdf-layout'
  readonly verified: boolean
  readonly invoiceNumber?: string
  readonly issueDate?: string
  readonly buyerName?: string
  readonly buyerTaxId?: string
  readonly sellerName?: string
  readonly sellerTaxId?: string
  readonly amountExclTax?: string
  readonly taxAmount?: string
  readonly totalInclTax?: string
  readonly chineseTotal?: string
  readonly taxRate?: string
}

export interface ExtractedBankStatement {
  readonly kind: 'bank_statement'
  readonly engine: 'pdf-layout'
  readonly verified: boolean
  readonly bankName?: string
  readonly accountTail?: string
  readonly accountNumber?: string
  readonly holder?: string
  readonly periodStart?: string
  readonly periodEnd?: string
  readonly printedOpeningBalance?: string
  readonly printedClosingBalance?: string
  readonly rows: readonly RawStatementRow[]
}

export interface ExtractedTrialBalance {
  readonly kind: 'opening_balance'
  readonly engine: 'pdf-layout'
  readonly verified: boolean
  readonly periodKey?: string
  readonly debitTotal: string
  readonly creditTotal: string
  readonly balanced: boolean
  readonly balances: readonly {
    readonly subjectCode: string
    readonly subjectName: string
    readonly side: 'debit' | 'credit'
    readonly amount: string
  }[]
}

export interface ExtractedSocialProof {
  readonly kind: 'social_insurance_proof'
  readonly engine: 'pdf-layout' | 'text'
  readonly verified: boolean
  readonly companyName?: string
  readonly periodKey?: string
  readonly companyTotal?: string
  readonly personalTotal?: string
  readonly total?: string
}

export type StructuredExtraction =
  | ExtractedInvoice
  | ExtractedBankStatement
  | ExtractedTrialBalance
  | ExtractedSocialProof

const MAX_ZIP_ENTRIES = 200
const MAX_ZIP_TOTAL_BYTES = 8 * 1024 * 1024
const MAX_ZIP_ENTRY_BYTES = 2 * 1024 * 1024
const TAX_ID_PATTERN = /\b[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}\b/u

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
}

function normalizeDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const s = raw.trim()
  const cn = /(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(s)
  if (cn) return `${cn[1]}-${cn[2]!.padStart(2, '0')}-${cn[3]!.padStart(2, '0')}`
  const iso = /(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)
  if (iso) return `${iso[1]}-${iso[2]!.padStart(2, '0')}-${iso[3]!.padStart(2, '0')}`
  const compact = /^(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.exec(s)
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`
  return undefined
}

function normalizeMoney(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const cleaned = raw.replace(/[¥￥,\s元]/g, '').trim()
  const cents = parseAmountToCents(cleaned)
  return cents !== undefined ? formatCents(cents) : undefined
}

/** 纯字符串小数转百分比，彻底避免 JS 浮点乘法误差（如 0.07 * 100 === 7.000000000000001）。 */
function formatDecimalTaxRate(rawRate: string): string {
  const trimmed = rawRate.trim()
  const match = /^0?\.(\d+)$/.exec(trimmed)
  if (!match) return trimmed
  const padded = match[1]!.padEnd(2, '0')
  const intPart = padded.slice(0, 2).replace(/^0+(?=\d)/, '') || '0'
  const fracPart = padded.slice(2).replace(/0+$/, '')
  return fracPart ? `${intPart}.${fracPart}%` : `${intPart}%`
}

function verifyInvoiceAmounts(inv: {
  amountExclTax?: string
  taxAmount?: string
  totalInclTax?: string
  chineseTotal?: string
}): boolean {
  const total = inv.totalInclTax ? parseAmountToCents(inv.totalInclTax) : undefined
  if (total === undefined || total <= 0n) return false
  if (inv.amountExclTax !== undefined && inv.taxAmount !== undefined) {
    const excl = parseAmountToCents(inv.amountExclTax)
    const tax = parseAmountToCents(inv.taxAmount)
    if (excl === undefined || tax === undefined || excl + tax !== total) return false
  }
  if (inv.chineseTotal) {
    const cn = parseChineseAmountToCents(inv.chineseTotal)
    if (cn === undefined || BigInt(cn) !== total) return false
  }
  return true
}

function firstXmlTag(xml: string, names: readonly string[]): string | undefined {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`<(?:[\\w-]+:)?${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${escaped}>`, 'i')
    const match = re.exec(xml)
    if (match?.[1]) {
      const value = decodeXmlEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim()
      if (value) return value
    }
  }
  return undefined
}

/** 零依赖解析中国数电票原生 XML（兼容国税局标准 EInvoice 英文标签与常见简写标签）。 */
export function extractInvoiceFromXml(xmlText: string, engine: 'xml' | 'ofd' = 'xml'): ExtractedInvoice | undefined {
  if (!xmlText.trim() || !/<[A-Za-z_]/.test(xmlText)) return undefined
  const buyerBlock = firstXmlTag(xmlText, ['BuyerInformation', 'GmfInformation', 'Buyer']) ?? xmlText
  const sellerBlock = firstXmlTag(xmlText, ['SellerInformation', 'XsfInformation', 'Seller']) ?? xmlText

  const invoiceNumber = firstXmlTag(xmlText, ['InvoiceNumber', 'Fphm', 'InvoiceNo'])?.replace(/\s+/g, '')
  const issueDate = normalizeDate(firstXmlTag(xmlText, ['IssueTime', 'IssueDate', 'Kprq']))
  const buyerName = firstXmlTag(buyerBlock, ['BuyerName', 'GmfMc', 'Name'])
  const buyerTaxId = firstXmlTag(buyerBlock, ['BuyerIdNum', 'BuyerTaxId', 'GmfNsrsbh', 'IdNum'])?.toUpperCase()
  const sellerName = firstXmlTag(sellerBlock, ['SellerName', 'XsfMc', 'Name'])
  const sellerTaxId = firstXmlTag(sellerBlock, ['SellerIdNum', 'SellerTaxId', 'XsfNsrsbh', 'IdNum'])?.toUpperCase()
  const amountExclTax = normalizeMoney(firstXmlTag(xmlText, ['TotalAmount', 'TotalAmountExclTax', 'Hjje']))
  const taxAmount = normalizeMoney(firstXmlTag(xmlText, ['TotalTaxAmount', 'Hjse']))
  const totalInclTax = normalizeMoney(
    firstXmlTag(xmlText, ['TotalTax-includedAmount', 'TotalTaxIncludedAmount', 'TotalInclTax', 'Jshj']),
  )
  const chineseTotal = firstXmlTag(xmlText, ['TotalTax-includedAmountInChinese', 'TotalTaxIncludedAmountInChinese', 'JshjDx'])
  const rawRate = firstXmlTag(xmlText, ['TaxRate', 'Slv'])
  const taxRate = rawRate ? formatDecimalTaxRate(rawRate) : undefined

  if (!invoiceNumber && !totalInclTax && !buyerName && !sellerName) return undefined

  const base = {
    ...(invoiceNumber ? { invoiceNumber } : {}),
    ...(issueDate ? { issueDate } : {}),
    ...(buyerName ? { buyerName } : {}),
    ...(buyerTaxId ? { buyerTaxId } : {}),
    ...(sellerName ? { sellerName } : {}),
    ...(sellerTaxId ? { sellerTaxId } : {}),
    ...(amountExclTax ? { amountExclTax } : {}),
    ...(taxAmount ? { taxAmount } : {}),
    ...(totalInclTax ? { totalInclTax } : {}),
    ...(chineseTotal ? { chineseTotal } : {}),
    ...(taxRate ? { taxRate } : {}),
  }
  const verified = Boolean(invoiceNumber && issueDate && buyerName && sellerName && verifyInvoiceAmounts(base))
  return { kind: 'invoice', engine, verified, ...base }
}

/** 零依赖安全读取标准 ZIP 归档（带防 zip-bomb 条目数与解压总量上限），用于解析国税局 OFD 数电票。 */
export function extractZipEntries(bytes: Uint8Array): Map<string, Buffer> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const entries = new Map<string, Buffer>()
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return entries

  // 从末尾向前定位 End of Central Directory (0x06054b50)
  let eocdOffset = -1
  const minOffset = Math.max(0, buf.length - 65_557)
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset === -1) return entries

  const entryCount = buf.readUInt16LE(eocdOffset + 10)
  const cdOffset = buf.readUInt32LE(eocdOffset + 16)
  if (entryCount > MAX_ZIP_ENTRIES || cdOffset >= buf.length) return entries

  let pos = cdOffset
  let totalBytes = 0
  for (let i = 0; i < entryCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break
    const method = buf.readUInt16LE(pos + 10)
    const compressedSize = buf.readUInt32LE(pos + 20)
    const uncompressedSize = buf.readUInt32LE(pos + 24)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/') || uncompressedSize > MAX_ZIP_ENTRY_BYTES) continue
    if (totalBytes + uncompressedSize > MAX_ZIP_TOTAL_BYTES) break
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue

    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const dataEnd = dataStart + compressedSize
    if (dataEnd > buf.length) continue

    const raw = buf.subarray(dataStart, dataEnd)
    const remainingBudget = MAX_ZIP_TOTAL_BYTES - totalBytes
    if (remainingBudget <= 0) break
    let decoded: Buffer
    if (method === 0) {
      if (raw.length > MAX_ZIP_ENTRY_BYTES || raw.length > remainingBudget) continue
      decoded = Buffer.from(raw)
    } else if (method === 8) {
      try {
        decoded = inflateRawSync(raw, { maxOutputLength: Math.min(MAX_ZIP_ENTRY_BYTES, remainingBudget) })
      } catch {
        // 损坏的 Deflate 流或伪造未压缩长度的 zip-bomb，跳过该条目避免崩溃主线程
        continue
      }
    } else {
      continue
    }
    totalBytes += decoded.length
    if (totalBytes > MAX_ZIP_TOTAL_BYTES) break
    entries.set(name, decoded)
  }
  return entries
}

/** 零依赖直读中国数电票 OFD：优先读取包内结构化原 XML，缺省时汇总所有 Page Content.xml 的 TextCode 文本。 */
export function parseOfdDocument(bytes: Uint8Array): { readonly text: string; readonly structured?: ExtractedInvoice } | undefined {
  const entries = extractZipEntries(bytes)
  if (entries.size === 0) return undefined

  // 1. 优先找国税局数电票嵌入的结构化原 XML（如 Doc_0/Attachs/original_invoice.xml）
  const xmlCandidates = [...entries.entries()]
    .filter(([name]) => /\.xml$/i.test(name))
    .sort(([a], [b]) => {
      const rank = (n: string) => /invoice|fapiao|attach/i.test(n) ? 0 : /content\.xml$/i.test(n) ? 2 : 1
      return rank(a) - rank(b) || a.localeCompare(b)
    })

  for (const [, content] of xmlCandidates) {
    const text = content.toString('utf8')
    if (/InvoiceNumber|TotalTax-includedAmount|EInvoice|Fphm/i.test(text)) {
      const parsed = extractInvoiceFromXml(text, 'ofd')
      if (parsed) return { text: text.slice(0, 200_000), structured: parsed }
    }
  }

  // 2. 回退提取 OFD 页面 TextCode 文本
  const pageTexts: string[] = []
  for (const [name, content] of xmlCandidates) {
    if (!/content\.xml$/i.test(name)) continue
    const xml = content.toString('utf8')
    const re = /<(?:[\w-]+:)?TextCode(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?TextCode>/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(xml)) !== null) {
      const val = decodeXmlEntities(m[1]!).trim()
      if (val) pageTexts.push(val)
    }
  }
  if (!pageTexts.length) return undefined
  const joined = pageTexts.join('\n')
  return { text: joined.slice(0, 200_000) }
}

/** 按 Y 坐标将 PDF 文本 token 聚类成视觉行（从上到下，同行内从左到右）。 */
function groupLines(tokens: readonly LayoutToken[], yTolerance = 4): { readonly y: number; readonly tokens: LayoutToken[] }[] {
  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: { y: number; tokens: LayoutToken[] }[] = []
  for (const token of sorted) {
    const last = lines.at(-1)
    if (last && Math.abs(last.y - token.y) <= yTolerance) {
      last.tokens.push(token)
    } else {
      lines.push({ y: token.y, tokens: [token] })
    }
  }
  for (const line of lines) line.tokens.sort((a, b) => a.x - b.x)
  return lines
}

function joinLineTokens(tokens: readonly LayoutToken[]): string {
  return tokens.map(t => t.text).join(' ').replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, '').trim()
}

function extractPartyFromHalf(tokens: readonly LayoutToken[]): { name?: string; taxId?: string } {
  const lines = groupLines(tokens, 5).map(l => joinLineTokens(l.tokens))
  const joined = lines.join('\n')
  const nameMatch = /名\s*称\s*[:：]\s*([^\n]+)/u.exec(joined)
  const name = nameMatch?.[1]?.trim()
  const taxMatch = TAX_ID_PATTERN.exec(joined)
  return {
    ...(name ? { name } : {}),
    ...(taxMatch ? { taxId: taxMatch[0] } : {}),
  }
}

/** 利用 PDF (x, y) 坐标精确区分数电票左右购销方与合计行，并用 fintax-core 验证金额与大写一致。 */
export function extractInvoiceFromPdfLayout(layout: PdfPageLayout, rawText: string): ExtractedInvoice | undefined {
  const hasInvoiceMarker = /电子发票|增值税(?:专用|普通)发票|发票号码/.test(rawText) && /价税合计/.test(rawText)
  if (!hasInvoiceMarker) return undefined

  const lines = groupLines(layout.tokens, 5)
  const fullText = lines.map(l => joinLineTokens(l.tokens)).join('\n')

  const invoiceNumber = /发票号码\s*[:：]?\s*(\d{8,20})/.exec(fullText)?.[1]
    ?? /发票号码[\s\S]{0,30}?(\d{18,20})/.exec(rawText)?.[1]
  const issueDate = normalizeDate(/开票日期\s*[:：]?\s*([^\n]+)/.exec(fullText)?.[1])

  // 定位购买方/销售方所在垂直带：从「开票日期」下方到「项目名称/货物或应税劳务」上方
  const headerTopY = lines.find(l => /开票日期|发票号码/.test(joinLineTokens(l.tokens)))?.y ?? layout.height
  const tableHeaderY = lines.find(l => /项目名称|货物或应税劳务/.test(joinLineTokens(l.tokens)))?.y ?? layout.height * 0.5
  const partyTokens = layout.tokens.filter(t => t.y < headerTopY - 2 && t.y > tableHeaderY + 2)
  const midX = layout.width * 0.5
  const buyer = extractPartyFromHalf(partyTokens.filter(t => t.x < midX))
  const seller = extractPartyFromHalf(partyTokens.filter(t => t.x >= midX))

  // 合计行（不含税金额 + 税额）
  const totalLine = lines.find(l => {
    const s = joinLineTokens(l.tokens)
    return /^合计/.test(s) || (/合\s*计/.test(s) && !/价税合计/.test(s))
  })
  const totalMoneyTokens = totalLine
    ? [...joinLineTokens(totalLine.tokens).matchAll(/[¥￥]\s*([\d,]+\.\d{2})/g)].map(m => normalizeMoney(m[1]))
    : []
  const amountExclTax = totalMoneyTokens[0]
  let taxAmount = totalMoneyTokens[1]

  // 价税合计行（大写 + 小写）
  const grandLine = lines.find(l => /价税合计/.test(joinLineTokens(l.tokens)))
  const grandText = grandLine ? joinLineTokens(grandLine.tokens) : fullText
  const totalInclTax = normalizeMoney(/（小写）\s*[¥￥]?\s*([\d,]+\.\d{2})/.exec(grandText)?.[1])
    ?? normalizeMoney(/价税合计[^\n]{0,60}?[¥￥]\s*([\d,]+\.\d{2})/.exec(fullText)?.[1])
  const chineseTotal = /价税合计（大写）\s*[⊗ⓧ⊕○〇×X]?\s*([零壹贰叁肆伍陆柒捌玖拾佰仟万亿圆元角分整]+)/.exec(grandText)?.[1]

  // 免税票可能只有 1 个合计金额（税额为 0.00 / ***）
  if (amountExclTax && !taxAmount && totalInclTax && amountExclTax === totalInclTax) {
    taxAmount = '0.00'
  }
  const taxRate = /(?:\s|^)(1%|3%|5%|6%|9%|13%|免税|不征税)(?:\s|$)/.exec(fullText)?.[1]

  const base = {
    ...(invoiceNumber ? { invoiceNumber } : {}),
    ...(issueDate ? { issueDate } : {}),
    ...(buyer.name ? { buyerName: buyer.name } : {}),
    ...(buyer.taxId ? { buyerTaxId: buyer.taxId } : {}),
    ...(seller.name ? { sellerName: seller.name } : {}),
    ...(seller.taxId ? { sellerTaxId: seller.taxId } : {}),
    ...(amountExclTax ? { amountExclTax } : {}),
    ...(taxAmount ? { taxAmount } : {}),
    ...(totalInclTax ? { totalInclTax } : {}),
    ...(chineseTotal ? { chineseTotal } : {}),
    ...(taxRate ? { taxRate } : {}),
  }
  const verified = Boolean(invoiceNumber && issueDate && buyer.name && seller.name && verifyInvoiceAmounts(base))
  return { kind: 'invoice', engine: 'pdf-layout', verified, ...base }
}

function closestColumn(x: number, columns: readonly { readonly key: string; readonly x: number }[]): string {
  let best = columns[0]!
  let minDist = Math.abs(x - best.x)
  for (const col of columns.slice(1)) {
    const dist = Math.abs(x - col.x)
    if (dist < minDist) {
      minDist = dist
      best = col
    }
  }
  return best.key
}

/** 利用 PDF (x, y) 坐标还原中国网银电子对账单表格（兼容双栏借贷与单栏带符号/收支标志），并用 fintax-core 自查余额连续性。 */
export function extractBankStatementFromPdfLayout(layout: PdfPageLayout, rawText: string): ExtractedBankStatement | undefined {
  const hasBankHeader = /银行对账单|电子对账单|对公账户|交易明细|历史明细|账户明细|活期明细|银行流水|账务明细/.test(rawText)
  const hasDateHeader = /交易日期|记账日期|入账日期|交易时间/.test(rawText)
  if (!hasBankHeader || !hasDateHeader) return undefined

  const lines = groupLines(layout.tokens, 5)
  const fullText = lines.map(l => joinLineTokens(l.tokens)).join('\n')

  // 找表头 y 坐标（包含「交易日期/记账日期/入账日期/交易时间」）
  const dateHeaderToken = layout.tokens.find(t => /交易日期|记账日期|入账日期|交易时间/.test(t.text))
  if (!dateHeaderToken) return undefined
  const headerY = dateHeaderToken.y
  const headerBand = layout.tokens.filter(t => Math.abs(t.y - headerY) <= 16)

  const colX = (pattern: RegExp) => headerBand.find(t => pattern.test(t.text))?.x
  const dateX = dateHeaderToken.x
  const debitX = colX(/借方|支出/)
  const creditX = colX(/贷方|收入/)
  const signedAmountX = (debitX === undefined || creditX === undefined)
    ? colX(/交易金额|发生额|收支金额|金额/)
    : undefined
  const directionX = colX(/借贷标志|收支标志|收支方向|方向/)
  const balanceX = colX(/账户余额|联机余额|当前余额|余额/)
  if (balanceX === undefined) return undefined
  const dualColumn = debitX !== undefined && creditX !== undefined
  if (!dualColumn && signedAmountX === undefined) return undefined

  const refX = colX(/流水|凭证号|交易号/)
  const descX = colX(/摘要|用途|附言|交易类型|业务类型|备注/)
  const counterpartyX = colX(/对方户名|对方名称|交易对手|对方单位|收\/付款人|对手户名/)

  const columns: { key: string; x: number }[] = [
    { key: 'date', x: dateX },
    ...(refX !== undefined ? [{ key: 'ref', x: refX }] : []),
    ...(descX !== undefined ? [{ key: 'desc', x: descX }] : []),
    ...(dualColumn
      ? [{ key: 'debit', x: debitX }, { key: 'credit', x: creditX }]
      : [{ key: 'amount', x: signedAmountX! }]),
    ...(directionX !== undefined ? [{ key: 'dir', x: directionX }] : []),
    { key: 'balance', x: balanceX },
    ...(counterpartyX !== undefined ? [{ key: 'counterparty', x: counterpartyX }] : []),
  ]

  // 表尾截断 Y（合计行或对账说明开始处）
  const footerToken = layout.tokens
    .filter(t => t.y < headerY - 12 && /^(?:本期发生额|合计|对账说明|总计|交易笔数|打印时间|温馨提示)/.test(t.text))
    .sort((a, b) => b.y - a.y)[0]
  const footerY = footerToken ? footerToken.y + 4 : -Infinity

  // 在日期列寻找所有交易锚点行（支持 YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD / YYYYMMDD 及带时分秒）
  const dateTokenRe = /^(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/
  const dateAnchors = layout.tokens
    .filter(t => t.y < headerY - 12 && t.y > footerY && Math.abs(t.x - dateX) <= 45 && dateTokenRe.test(t.text.trim()))
    .sort((a, b) => b.y - a.y)
  if (!dateAnchors.length) return undefined

  const bodyTokens = layout.tokens.filter(t => t.y < headerY - 12 && t.y > footerY)
  const rows: RawStatementRow[] = []

  for (let i = 0; i < dateAnchors.length; i++) {
    const anchor = dateAnchors[i]!
    const upperBound = i === 0 ? headerY - 12 : (dateAnchors[i - 1]!.y + anchor.y) / 2
    const lowerBound = i === dateAnchors.length - 1 ? footerY : (anchor.y + dateAnchors[i + 1]!.y) / 2
    const rowTokens = bodyTokens
      .filter(t => t.y <= upperBound && t.y > lowerBound)
      .sort((a, b) => b.y - a.y || a.x - b.x)

    const buckets = new Map<string, string[]>()
    for (const tok of rowTokens) {
      const col = closestColumn(tok.x, columns)
      buckets.set(col, [...(buckets.get(col) ?? []), tok.text])
    }

    const occurredAt = normalizeDate(dateTokenRe.exec(anchor.text.trim())?.[1])
    const balanceText = buckets.get('balance')?.join('')
    const balanceAfter = normalizeMoney(balanceText)
    if (!occurredAt || !balanceAfter) continue

    let direction: 'in' | 'out' | undefined
    let amount: string | undefined

    if (dualColumn) {
      const debit = normalizeMoney(buckets.get('debit')?.join(''))
      const credit = normalizeMoney(buckets.get('credit')?.join(''))
      const hasDebit = debit !== undefined && parseAmountToCents(debit)! > 0n
      const hasCredit = credit !== undefined && parseAmountToCents(credit)! > 0n
      if ((!hasDebit && !hasCredit) || (hasDebit && hasCredit)) continue
      direction = hasCredit ? 'in' : 'out'
      amount = hasCredit ? credit! : debit!
    } else {
      const rawAmt = (buckets.get('amount')?.join('') ?? '').replace(/[¥￥,\s元]/g, '').trim()
      const dirHint = (buckets.get('dir')?.join('') ?? '').trim()
      const isNeg = rawAmt.startsWith('-') || /^(?:借|支出|出|付|D|DR)$/i.test(dirHint)
      const isPos = rawAmt.startsWith('+') || /^(?:贷|收入|入|收|C|CR)$/i.test(dirHint)
      const unsigned = rawAmt.replace(/^[+-]/, '')
      const normalizedAmt = normalizeMoney(unsigned)
      if (!normalizedAmt || parseAmountToCents(normalizedAmt)! <= 0n) continue
      if (!isNeg && !isPos) continue
      direction = isNeg ? 'out' : 'in'
      amount = normalizedAmt
    }

    rows.push({
      rowNumber: rows.length + 1,
      occurredAt,
      direction,
      amount,
      balanceAfter,
      counterpartyName: (buckets.get('counterparty') ?? []).join('').trim(),
      rawDescription: (buckets.get('desc') ?? []).join('').trim(),
    })
  }
  if (!rows.length) return undefined

  const periodMatch = /(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})\s*(?:至|到|~|-)\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})/.exec(fullText)
  const periodStart = normalizeDate(periodMatch?.[1])
  const periodEnd = normalizeDate(periodMatch?.[2])
  const printedOpeningBalance = normalizeMoney(/(?:期初余额|上期余额|起始余额)(?:（元）|\(元\))?\s*[:：]?\s*([¥￥]?[\d,]+\.\d{2})/.exec(fullText)?.[1])
  const printedClosingBalance = normalizeMoney(/(?:期末余额|当前余额|截至余额)(?:（元）|\(元\))?\s*[:：]?\s*([¥￥]?[\d,]+\.\d{2})/.exec(fullText)?.[1])
  const rawAcct = /(?:本方账号|银行账号|账号|账户|卡号)\s*[:：]?\s*([\d\s-]{10,30})/.exec(fullText)?.[1]
  const accountNumber = rawAcct?.replace(/[\s-]/g, '')
  const accountTail = /尾号\s*[:：]?\s*(\d{4,6})/.exec(fullText)?.[1]
    ?? (accountNumber && accountNumber.length >= 10 ? accountNumber.slice(-4) : undefined)
  const bankName = /(?:开户网点|开户行|开户机构|银行名称)\s*[:：]?\s*([^\n]+?)(?:\s+(?:账户性质|币种|账号)|$)/m.exec(fullText)?.[1]?.trim()
    ?? /(中国工商银行|工商银行|招商银行|中国建设银行|建设银行|中国农业银行|农业银行|中国银行|交通银行|平安银行|兴业银行|浦发银行|民生银行|中信银行|光大银行|杭州银行|宁波银行|浙商银行)/.exec(fullText)?.[1]
  const holder = /(?:^|\n)(?:户名|账户名称|客户名称)\s*[:：]?\s*([^\n]+?)(?:\s+(?:账号|币种|开户)|$)/m.exec(fullText)?.[1]?.trim()

  // 用 fintax-core 确定性自查余额首尾连续性与打印期初期末核对
  const checkStart = periodStart ?? rows[0]!.occurredAt
  const checkEnd = periodEnd ?? rows.at(-1)!.occurredAt
  const importChecks = runStatementImportChecks({
    rows,
    periodStart: checkStart,
    periodEnd: checkEnd,
  })
  const printedChecks = runPrintedFigureChecks({
    rows,
    periodStart: checkStart,
    periodEnd: checkEnd,
    ...(printedOpeningBalance ? { printedOpeningBalance } : {}),
    ...(printedClosingBalance ? { printedClosingBalance } : {}),
    ...(periodStart ? { printedPeriodStart: periodStart } : {}),
    ...(periodEnd ? { printedPeriodEnd: periodEnd } : {}),
  })
  const verified = !hasBlockingImportFailure(importChecks) && !hasBlockingImportFailure(printedChecks)

  return {
    kind: 'bank_statement',
    engine: 'pdf-layout',
    verified,
    ...(bankName ? { bankName } : {}),
    ...(accountTail ? { accountTail } : {}),
    ...(accountNumber ? { accountNumber } : {}),
    ...(holder ? { holder } : {}),
    ...(periodStart ? { periodStart } : {}),
    ...(periodEnd ? { periodEnd } : {}),
    ...(printedOpeningBalance ? { printedOpeningBalance } : {}),
    ...(printedClosingBalance ? { printedClosingBalance } : {}),
    rows,
  }
}

/** 利用 PDF 坐标抽取科目余额表（兼容金蝶/用友/好会计/柠檬云双栏借贷与单栏余额+方向，正确跳过 0.00 占位）并验证借贷平衡。 */
export function extractTrialBalanceFromPdfLayout(layout: PdfPageLayout, rawText: string): ExtractedTrialBalance | undefined {
  if (!/(?:科\s*目\s*余\s*额\s*表|发生额及余额表|试算平衡表)/.test(rawText)
    || !/(?:科目编码|科目代码|科目编号)/.test(rawText)) return undefined

  const closingHeader = layout.tokens.find(t => /期末余额|期末数/.test(t.text))
  const codeHeader = layout.tokens.find(t => /科目编码|科目代码|科目编号/.test(t.text))
  if (!closingHeader || !codeHeader) return undefined

  // 取「期末余额」列下方最邻近的一对「借方」「贷方」列坐标（兼容 6 栏/8 栏多组借贷表头）
  const subHeaders = layout.tokens
    .filter(t => t.y < closingHeader.y && t.y >= closingHeader.y - 40 && t.x >= closingHeader.x - 45 && /^(?:借方|贷方|方向|余额)$/.test(t.text))
    .sort((a, b) => a.x - b.x)
  const debitSub = subHeaders.find(t => t.text === '借方')
  const creditSub = subHeaders.find(t => t.text === '贷方')
  const dirSub = subHeaders.find(t => t.text === '方向')
  const singleMode = (!debitSub || !creditSub) && Boolean(dirSub)
  if (!singleMode && (!debitSub || !creditSub)) return undefined

  const debitX = debitSub?.x ?? closingHeader.x
  const creditX = creditSub?.x ?? closingHeader.x
  const closingMinX = singleMode ? Math.min(dirSub!.x, closingHeader.x) : Math.min(debitX, creditX)
  const headerBottomY = subHeaders.length > 0 ? Math.min(...subHeaders.map(t => t.y)) : closingHeader.y - 20
  const totalToken = layout.tokens
    .filter(t => t.y < headerBottomY && /^(?:合\s*计|总\s*计)/.test(t.text) && t.x < closingMinX)
    .sort((a, b) => b.y - a.y)[0]
  const footerY = totalToken ? totalToken.y + 4 : -Infinity

  const codeAnchors = layout.tokens
    .filter(t => t.y < headerBottomY - 5 && t.y > footerY && Math.abs(t.x - codeHeader.x) <= 35 && /^\d{4,8}$/.test(t.text))
    .sort((a, b) => b.y - a.y)
  if (!codeAnchors.length) return undefined

  const balances: { subjectCode: string; subjectName: string; side: 'debit' | 'credit'; amount: string }[] = []
  let debitCents = 0n
  let creditCents = 0n

  for (let i = 0; i < codeAnchors.length; i++) {
    const anchor = codeAnchors[i]!
    const upper = i === 0 ? headerBottomY - 5 : (codeAnchors[i - 1]!.y + anchor.y) / 2
    const lower = i === codeAnchors.length - 1 ? footerY : (anchor.y + codeAnchors[i + 1]!.y) / 2
    const rowTokens = layout.tokens.filter(t => t.y <= upper && t.y > lower).sort((a, b) => b.y - a.y || a.x - b.x)

    const nameTokens = rowTokens.filter(t => t.x > anchor.x + 15 && t.x < closingMinX - 45 && !/^-?[\d,]+\.\d{2}$/.test(t.text))
    const closingMoneyTokens = rowTokens.filter(t => t.x >= closingMinX - 30 && /^-?[\d,]+\.\d{2}$/.test(t.text))
    if (!closingMoneyTokens.length) continue

    let amount: string | undefined
    let cents = 0n
    let side: 'debit' | 'credit' | undefined

    if (singleMode) {
      const dirToken = rowTokens.find(t => Math.abs(t.x - dirSub!.x) <= 25 && /^(?:借|贷|平)$/.test(t.text))
      const valToken = closingMoneyTokens
        .sort((a, b) => Math.abs(a.x - closingHeader.x) - Math.abs(b.x - closingHeader.x))[0]
      if (!valToken || !dirToken || dirToken.text === '平') continue
      const parsedAmt = normalizeMoney(valToken.text.replace(/^-/, ''))
      if (!parsedAmt) continue
      cents = parseAmountToCents(parsedAmt)!
      if (cents <= 0n) continue
      amount = parsedAmt
      side = dirToken.text === '借' ? 'debit' : 'credit'
    } else {
      // 跳过打印为 0.00 的空列占位（金蝶/用友/柠檬云常见），精准命中非零的借方或贷方余额
      const nonZero = closingMoneyTokens
        .map(tok => ({ tok, amt: normalizeMoney(tok.text) }))
        .filter((x): x is { tok: LayoutToken; amt: string } => Boolean(x.amt && parseAmountToCents(x.amt)! > 0n))
      if (!nonZero.length) continue
      const target = nonZero[0]!
      amount = target.amt
      cents = parseAmountToCents(amount)!
      side = Math.abs(target.tok.x - debitX) <= Math.abs(target.tok.x - creditX) ? 'debit' : 'credit'
    }

    if (side === 'debit') debitCents += cents
    else creditCents += cents

    balances.push({
      subjectCode: anchor.text,
      subjectName: nameTokens.map(t => t.text).join('').trim() || anchor.text,
      side,
      amount,
    })
  }
  if (!balances.length) return undefined

  const periodMatch = /新账衔接起账日期\s*[:：]?\s*(20\d{2}-\d{2})/.exec(rawText)
    ?? /(?:会计期间|所属期间|期间|账期)\s*[:：]?\s*(20\d{2})\s*(?:年第?|-)\s*(\d{1,2})\s*[月期]?/.exec(rawText)
  const periodKey = periodMatch
    ? (periodMatch[2] ? `${periodMatch[1]}-${periodMatch[2].padStart(2, '0')}` : periodMatch[1])
    : undefined

  const balanced = debitCents > 0n && debitCents === creditCents
  return {
    kind: 'opening_balance',
    engine: 'pdf-layout',
    verified: balanced,
    ...(periodKey ? { periodKey } : {}),
    debitTotal: formatCents(debitCents),
    creditTotal: formatCents(creditCents),
    balanced,
    balances,
  }
}

/** 确定性抽取中国社保完税/缴费证明的单位与个人合计并验算加和。 */
export function extractSocialProofFromText(rawText: string): ExtractedSocialProof | undefined {
  if (!/社会保险费.*(?:完税证明|缴费证明|缴费明细)/.test(rawText)) return undefined
  const companyName = /(?:缴费人（单位）名称|缴费人名称|参保单位名称)\s*[:：]?\s*([^\n]{2,60}?)(?:\s+(?:纳税人识别号|统一社会信用代码|参保登记号)|$)/m.exec(rawText)?.[1]?.trim()
  const ym = /(?:费款所属期|所属期)\s*[:：]?\s*(20\d{2})[-年.]?(0[1-9]|1[0-2])/.exec(rawText)
  const periodKey = ym ? `${ym[1]}-${ym[2]}` : undefined
  const tripleRow = /合\s*计\s+[¥￥]?\s*([\d,]+\.\d{2})\s+[¥￥]?\s*([\d,]+\.\d{2})\s+[¥￥]?\s*([\d,]+\.\d{2})/.exec(rawText)
  const companyTotal = normalizeMoney(/单位(?:缴纳|承担|部分)(?:合计|小计|金额)?\s*[:：]?\s*[¥￥]?\s*([\d,]+\.\d{2})/.exec(rawText)?.[1])
    ?? normalizeMoney(tripleRow?.[1])
  const personalTotal = normalizeMoney(/个人(?:代扣)?(?:缴纳|承担|扣款|部分)(?:合计|小计|金额)?\s*[:：]?\s*[¥￥]?\s*([\d,]+\.\d{2})/.exec(rawText)?.[1])
    ?? normalizeMoney(tripleRow?.[2])
  const total = normalizeMoney(/实缴社保费总额[^\n]{0,60}?（小写）\s*[¥￥]?\s*([\d,]+\.\d{2})/.exec(rawText)?.[1])
    ?? normalizeMoney(/共计\s*[¥￥]?\s*([\d,]+\.\d{2})\s*元/.exec(rawText)?.[1])
    ?? normalizeMoney(tripleRow?.[3])
    ?? normalizeMoney(/(?:实缴|缴费|实扣)(?:总)?合计(?:金额)?\s*[:：]?\s*[¥￥]?\s*([\d,]+\.\d{2})/.exec(rawText)?.[1])
  if (!companyTotal && !personalTotal && !total) return undefined
  const verified = Boolean(
    companyTotal && personalTotal && total &&
    parseAmountToCents(companyTotal)! + parseAmountToCents(personalTotal)! === parseAmountToCents(total)!,
  )
  return {
    kind: 'social_insurance_proof',
    engine: 'text',
    verified,
    ...(companyName ? { companyName } : {}),
    ...(periodKey ? { periodKey } : {}),
    ...(companyTotal ? { companyTotal } : {}),
    ...(personalTotal ? { personalTotal } : {}),
    ...(total ? { total } : {}),
  }
}

/** 根据 PDF 页面坐标与文字层，按确定性顺序尝试零费用结构化抽取。 */
export function extractStructuredFromPdfLayout(layout: PdfPageLayout, rawText: string): StructuredExtraction | undefined {
  return (
    extractInvoiceFromPdfLayout(layout, rawText)
    ?? extractBankStatementFromPdfLayout(layout, rawText)
    ?? extractTrialBalanceFromPdfLayout(layout, rawText)
    ?? extractSocialProofFromText(rawText)
  )
}
