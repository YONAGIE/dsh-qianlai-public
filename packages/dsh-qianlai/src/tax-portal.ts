import { setTimeout as pause } from 'node:timers/promises'

import type { BrowserContext, Frame, Page } from 'playwright-core'

import { isCalendarDate } from './period.js'
import type { OfficialFilingCheckItem, OfficialFilingCheckSnapshot, OfficialFilingStatus, TaxFilingKind } from './tax-filing-guide.js'
import type { TaxPortal } from './tax-portals.js'

const QUERY_TITLES = ['纳税人信息查询', '纳税人信息', '纳税人基本信息', '基础信息']
const QUERY_PATH = ['纳税人信息查询', '一户式查询', '我要查询']
const TAX_TABS = ['税费种认定信息', '税（费）种认定信息', '税(费)种认定信息']
const TAX_TAB_PATTERN = /^税[（(]?费[)）]?种认定(?:信息)?$/
const QUAL_TAB_PATTERN = /^资格信息(?:查询)?$/
const INCOME_TAB_PATTERN = /^核定征收(?:信息)?$/
const BANK_REPORT_PATH = '/xxbg/view/ztxxbg/ckzhzhbg'
const BANK_REPORT_LABEL = '存款账户账号报告'
// 严格只读红线（对齐 Harness 规范）：任何写/新增/变更/删除/注销/保存/提交/签约类控件一律硬拦截，AI 绝不触碰
const FORBIDDEN_WRITE_LABEL_PATTERN = /(?:新增|添加|新建|增加|修改|变更|编辑|删除|移除|注销|撤销|作废|保存|暂存|提交|确认提交|签协议|签订|签署|申报|缴款|扣款|退税申请)/
const FORBIDDEN_HTTP_METHODS = new Set(['PUT', 'DELETE', 'PATCH'])
const DATA_RESOURCE_TYPES = new Set(['xhr', 'fetch', 'websocket', 'eventsource'])
const FORBIDDEN_POST_SEGMENT_PATTERN = /(?:^|[/_-])(?:save|submit|insert|create|add|update|edit|modify|delete|remove|cancel|revoke|void|apply|declare|pay|deduct|sign|commit)(?:$|[/_.-])/i
const FORBIDDEN_POST_CAMEL_PATTERN = /\/(?:[Ss]ave|[Ss]ubmit|[Ii]nsert|[Cc]reate|[Aa]dd|[Uu]pdate|[Ee]dit|[Mm]odify|[Dd]elete|[Rr]emove|[Cc]ancel|[Rr]evoke|[Vv]oid|[Aa]pply|[Dd]eclare|[Pp]ay|[Dd]educt|[Ss]ign|[Cc]ommit)[A-Z]/
const isForbiddenWritePath = (pathname: string) =>
  FORBIDDEN_POST_SEGMENT_PATTERN.test(pathname) || FORBIDDEN_POST_CAMEL_PATTERN.test(pathname)
const SAT_SHARED_HOSTS = new Set([
  'etax.chinatax.gov.cn',
  'tpass.chinatax.gov.cn',
  'dppt.chinatax.gov.cn',
  'sso.chinatax.gov.cn',
])
const PORTAL_HOME_TIMEOUT = 30_000
const PORTAL_LOGIN_BTN_TIMEOUT = 40_000
const PORTAL_QR_READY_TIMEOUT = 45_000
const PORTAL_QUERY_TIMEOUT = 60_000
const PORTAL_TAX_TAB_TIMEOUT = 18_000
const PORTAL_BANK_REPORT_TIMEOUT = 22_000

export function isSafeReadOnlyLabel(text: string | undefined): boolean {
  if (!text) return false
  const cleaned = text.normalize('NFKC').replace(/\s+/g, '')
  return Boolean(cleaned) && !FORBIDDEN_WRITE_LABEL_PATTERN.test(cleaned)
}
const LABELS = {
  companyName: ['纳税人名称', '企业名称', '单位名称'],
  taxId: ['统一社会信用代码', '纳税人识别号', '统一社会信用代码/纳税人识别号', '统一社会信用代码(纳税人识别号)', '统一社会信用代码（纳税人识别号）'],
  authority: ['主管税务机关', '主管税务机关名称'],
  establishedOn: ['成立日期', '企业成立日期', '成立时间', '开业(设立)日期', '开业（设立）日期', '开业设立日期', '设立日期'],
  registrationStatus: ['税务登记状态', '登记状态'],
  registrationDate: ['税务登记日期', '登记日期'],
  taxpayerStatus: ['纳税人状态'],
  taxpayerQualification: ['增值税纳税人资格', '增值税纳税人类型', '纳税人资格', '纳税人身份', '纳税人资格类型'],
  incomeMethod: ['企业所得税征收方式'],
  accountingSystem: ['会计制度', '适用会计制度'],
  depositAccount: ['存款账户', '基本存款账户', '银行账号', '银行账户', '存款账号'],
  depositBank: ['开户银行', '开户行', '基本存款账户开户行'],
  enterpriseFlag: ['企业标志', '居民企业标志'],
} as const
const LABEL_PATTERNS: Partial<Record<keyof typeof LABELS, RegExp>> = {
  companyName: /(?:纳税人名称|企业名称|单位名称)/,
  taxId: /(?:统一社会信用代码|纳税人识别号|社会信用代码|税号)/,
  authority: /^(?:主管税务机关(?:名称)?|主管机关)$/,
  establishedOn: /(?:成立日期|开业[（(]?设立[)）]?日期|设立日期|成立时间)/,
  registrationStatus: /(?:税务登记状态|登记状态)/,
  registrationDate: /(?:税务登记日期|登记日期)/,
  taxpayerStatus: /纳税人状态/,
  taxpayerQualification: /(?:增值税纳税人资格|增值税纳税人类型|纳税人资格|纳税人身份)/,
  incomeMethod: /(?:企业所得税征收方式|所得税征收方式)/,
  accountingSystem: /会计制度/,
  depositAccount: /^(?:基本)?(?:存款账户|存款账号|银行账号)$/,
  depositBank: /(?:开户银行|开户行)/,
  enterpriseFlag: /企业标志/,
}
const TAX_COLUMNS = {
  taxItem: ['征收项目', '税种', '税种名称', '税费种', '税费种名称'],
  taxCategory: ['征收品目', '品目'],
  filingCycle: ['纳税期限', '申报周期', '申报期限'],
  effectiveFrom: ['认定有效期起', '税费种认定有效期起', '有效期起', '有效期起始日期', '认定有效期起始日期'],
  effectiveTo: ['认定有效期止', '税费种认定有效期止', '有效期止', '有效期终止日期', '认定有效期终止日期'],
} as const

export interface TaxSubject {
  companyName: string
  taxId: string
}

type Obligation = {
  taxItem: string
  taxCategory?: string
  filingCycle?: string
  effectiveFrom?: string
  effectiveTo?: string
}

export interface TaxBankAccount {
  readonly number: string
  readonly bank?: string
  readonly holder?: string
  readonly currency?: string
  readonly openedOn?: string
}

export interface TaxProfile extends TaxSubject {
  authority: string
  establishedOn?: string
  registrationStatus?: string
  registrationDate?: string
  taxpayerStatus?: string
  taxpayerQualification?: string
  incomeMethod?: string
  accountingSystem?: string
  bankAccounts?: TaxBankAccount[]
  obligations: Obligation[]
  obligationCoverage: 'visible_page'
  observedAt: string
  sourceUrl: string
}

export interface TaxSandboxBox {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface TaxSandboxCursor {
  readonly x: number
  readonly y: number
  readonly label?: string
  readonly box?: TaxSandboxBox
  readonly kind?: 'move' | 'click' | 'scan' | 'user'
}

export interface TaxSandboxCapturedField {
  readonly key: string
  readonly label: string
  readonly value: string
  readonly group: 'company' | 'tax' | 'obligations'
}

export interface TaxSandboxActivity {
  readonly detail: string
  readonly status?: 'done' | 'active' | 'warn'
  readonly cursor?: TaxSandboxCursor
  readonly actionKind?: 'navigate' | 'click' | 'scan' | 'extract' | 'user'
  readonly scanning?: boolean
  readonly capturedFields?: readonly TaxSandboxCapturedField[]
}

export interface TaxPortalObservation {
  readonly url: string
  readonly headings: readonly string[]
  readonly labels: readonly string[]
  readonly tableHeaders: readonly string[]
}

export type TaxTabKey = 'basic' | 'tax' | 'qualification' | 'income' | 'bank'

export interface TaxTabSnapshot {
  readonly tabKey: TaxTabKey
  readonly title: string
  readonly url: string
  readonly bytes: Buffer
  readonly textSnippet?: string
  readonly capturedAt: string
}

export interface TaxPortalHooks {
  readonly onPage?: (page: Page) => void
  readonly onActivity?: (event: TaxSandboxActivity) => void
  readonly onObserve?: (observation: TaxPortalObservation) => void
  readonly onSnapshot?: (snapshot: TaxTabSnapshot) => void
}

const PORTAL_HOOKS = new WeakMap<AbortSignal, TaxPortalHooks>()

export function bindTaxPortalHooks(signal: AbortSignal, hooks: TaxPortalHooks): void {
  PORTAL_HOOKS.set(signal, hooks)
}

function emitActivity(signal: AbortSignal, event: TaxSandboxActivity): void {
  PORTAL_HOOKS.get(signal)?.onActivity?.(event)
}

function emitPage(signal: AbortSignal, page: Page): void {
  PORTAL_HOOKS.get(signal)?.onPage?.(page)
}

function emitObservation(signal: AbortSignal, observation: TaxPortalObservation): void {
  PORTAL_HOOKS.get(signal)?.onObserve?.(observation)
}

function emitSnapshot(signal: AbortSignal, snapshot: TaxTabSnapshot): void {
  PORTAL_HOOKS.get(signal)?.onSnapshot?.(snapshot)
}

async function snapTabScreenshot(
  site: TaxPortal,
  page: Page,
  tabKey: TaxTabKey,
  title: string,
  textSnippet: string | undefined,
  signal: AbortSignal,
): Promise<Buffer | undefined> {
  if (signal.aborted || page.isClosed() || typeof page.screenshot !== 'function') return undefined
  const parsed = officialUrl(site, page.url(), false)
  if (!parsed) return undefined
  const bytes = await page.screenshot({ type: 'jpeg', quality: 86 }).catch(() => undefined)
  if (!bytes || !Buffer.isBuffer(bytes) || bytes.length < 100) return undefined
  emitSnapshot(signal, {
    tabKey,
    title,
    url: parsed.origin + parsed.pathname,
    bytes,
    ...(textSnippet ? { textSnippet: textSnippet.slice(0, 8_000) } : {}),
    capturedAt: new Date().toISOString(),
  })
  return bytes
}

async function cursorForLocator(
  locator: unknown,
  label: string,
  kind: TaxSandboxCursor['kind'] = 'click',
): Promise<TaxSandboxCursor | undefined> {
  const target = locator as { boundingBox?: () => Promise<TaxSandboxBox | null> }
  if (typeof target.boundingBox !== 'function') return undefined
  const box = await target.boundingBox().catch(() => null)
  if (!box || box.width <= 0 || box.height <= 0) return undefined
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), label, box, kind }
}

async function dwellForCursor(cursor: TaxSandboxCursor | undefined, signal: AbortSignal, ms = 320): Promise<void> {
  if (!cursor) return
  await pause(ms, undefined, { signal }).catch(() => {})
}

function normalizeCurrencyCode(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const s = raw.normalize('NFKC').replace(/\s+/g, '').toUpperCase()
  if (/^(?:人民币|RMB|CNY|CNY人民币|人民币元)$/.test(s)) return 'CNY'
  if (/^(?:美元|USD)$/.test(s)) return 'USD'
  if (/^(?:港元|港币|HKD)$/.test(s)) return 'HKD'
  if (/^(?:欧元|EUR)$/.test(s)) return 'EUR'
  if (/^(?:日元|JPY)$/.test(s)) return 'JPY'
  if (/^(?:英镑|GBP)$/.test(s)) return 'GBP'
  if (/^(?:新加坡元|SGD)$/.test(s)) return 'SGD'
  if (/^(?:澳元|AUD)$/.test(s)) return 'AUD'
  if (/^(?:加元|加拿大元|CAD)$/.test(s)) return 'CAD'
  return /^[A-Z]{3}$/.test(s) ? s : undefined
}

function normalizeCalendarDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const m = raw.normalize('NFKC').replace(/\s+/g, '').match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/)
  if (!m) return undefined
  const formatted = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  return isCalendarDate(formatted) ? formatted : undefined
}

function cleanBankHeadName(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const val = raw.normalize('NFKC').replace(/\s+/g, '').trim()
  if (!val || val.length < 4 || val.length > 24) return undefined
  if (!/^[\u4e00-\u9fa5]{2,18}(?:银行|信用社|农商行|村镇银行)$/.test(val)) return undefined
  if (/^(?:国有商业银行|股份制商业银行|城市商业银行|农村商业银行|政策性银行|外资银行|其他银行|商业银行|人民银行|开户银行|存款银行|付款银行|收款银行|境外收款银行|主办银行|基本户银行|合作银行|银行类别|银行名称|银行账号|银行账户)$/.test(val)) {
    return undefined
  }
  if (/(?:新增|添加|修改|变更|删除|注销|查询|提示|账户|账号|报告)/.test(val)) return undefined
  return val
}

function cleanBankBranchName(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  let val = raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
  // 清理同格/同行可能拼接的标签前缀与操作按钮后缀
  val = val
    .replace(/^(?:基本存款账户|一般存款账户|专用存款账户|临时存款账户|首选账户|默认账户|主账户|开户日期|开户银行(?:名称)?|开户行(?:名称)?|银行营业网点(?:名称)?)\s*[:：]?\s*/g, '')
    .replace(/\s*(?:变更|注销|删除|编辑|修改|详情|查看)+$/g, '')
    .trim()
  if (!val || val.length < 4 || val.length > 120) return undefined
  // 遵循 Harness 只读事实红线：不把泛泛的银行大类/行别当作具体开户行网点名称
  if (/^(?:国有商业银行|股份制商业银行|城市商业银行|农村商业银行|政策性银行|外资银行|其他银行|商业银行|人民银行|银行类别|暂无|无|[-—]+)$/.test(val)) {
    return undefined
  }
  if (/(?:新增|添加|境外收款银行账户)/.test(val)) return undefined
  return val
}

function composeBankName(bankHead: string | undefined, branch: string | undefined): string | undefined {
  const head = cleanBankHeadName(bankHead)
  const sub = cleanBankBranchName(branch)
  if (head && sub) {
    if (sub.includes(head) || /银行|信用社|农商行/.test(sub)) return sub
    return `${head}${sub}`
  }
  return sub ?? head
}

function extractMaskedOrFullTail(raw: string | undefined): { digits?: string; tail?: string } {
  if (!raw) return {}
  const compact = raw.normalize('NFKC').replace(/\s+/g, '')
  const pureDigits = compact.replace(/[^0-9]/g, '')
  if (/^\d{6,34}$/.test(pureDigits) && !/[*＊•·]/.test(compact)) {
    return { digits: pureDigits, tail: pureDigits.slice(-4) }
  }
  // 兼容金税四期按 4 位分组的脱敏账号，例如 "**** **** ***1 234"、"**** **** **** ***1 234"、"****1234"、"6222 **** **** 1234"
  const masked = compact.match(/[*＊•·]{2,}(\d{3,6})$/)
    ?? compact.match(/[*＊•·]{2,}(\d{4})(?:[^\d]|$)/)
    ?? compact.match(/尾号[:：]?(\d{4})(?:[^\d]|$)/)
  if (masked?.[1]) {
    const d = masked[1]
    return { tail: d.length >= 4 ? d.slice(-4) : d }
  }
  return {}
}

/**
 * 纯只读解析「存款账户账号报告」页面（/xxbg/view/ztxxbg/ckzhzhbg）的表格或卡片数据，
 * 并按账号/尾号把明确展示的开户行、开户日期、币种和户名合并到已有存款账户上；
 * 页面未明示的字段绝不臆断补齐。
 */
export function parseBankAccountsFromReport(
  report: {
    readonly facts?: readonly string[][]
    readonly tables?: readonly string[][][]
    readonly cards?: readonly string[]
    readonly bodyText?: string
  },
  existing: readonly TaxBankAccount[],
  fallbackHolder?: string,
): TaxBankAccount[] {
  interface ReportBankHint {
    digits?: string
    tail?: string
    bank?: string
    holder?: string
    currency?: string
    openedOn?: string
  }
  const hints: ReportBankHint[] = []

  // 1. 优先解析标准表格行（表头明确标注账号、开户银行/营业网点、开户日期、币种、账户名称）
  for (const table of report.tables ?? []) {
    if (table.length < 2) continue
    const headers = table[0] ?? []
    const findCol = (pattern: RegExp) => headers.findIndex(h => pattern.test(normal(h)))
    const numCol = findCol(/^(?:银行账号|存款账号|账号)$/)
    const headCol = findCol(/^(?:开户银行|银行名称|所属银行|开户金融机构)$/)
    const bankCol = findCol(/^(?:银行营业网点(?:名称)?|开户银行(?:名称)?|开户行(?:名称)?|开户金融机构(?:名称)?|营业网点(?:名称)?)$/)
    const holderCol = findCol(/^(?:账户名称|银行账户名称|户名|存款账户名称)$/)
    const dateCol = findCol(/^(?:开户日期|开立日期)$/)
    const currCol = findCol(/^(?:币种|账户币种)$/)
    if (numCol < 0 && bankCol < 0) continue
    for (const row of table.slice(1)) {
      const idInfo = extractMaskedOrFullTail(numCol >= 0 ? row[numCol] : undefined)
      const headVal = headCol >= 0 && headCol !== bankCol ? row[headCol] : undefined
      const branchVal = bankCol >= 0 ? row[bankCol] : undefined
      const bank = composeBankName(headVal, branchVal)
      const holder = holderCol >= 0 ? visibleValue(row[holderCol]) : undefined
      const openedOn = normalizeCalendarDate(dateCol >= 0 ? row[dateCol] : undefined)
      const currency = normalizeCurrencyCode(currCol >= 0 ? row[currCol] : undefined)
      if (!idInfo.digits && !idInfo.tail && !bank) continue
      hints.push({ ...idInfo, ...(bank ? { bank } : {}), ...(holder ? { holder } : {}), ...(currency ? { currency } : {}), ...(openedOn ? { openedOn } : {}) })
    }
  }

  // 2. 解析卡片/键值视图（如全国统一金税四期存款账户报告键值对）
  if (!hints.length && report.facts?.length) {
    let cur: ReportBankHint = {}
    let curHead: string | undefined
    const flush = () => {
      const bank = composeBankName(curHead, cur.bank)
      if (bank) cur.bank = bank
      if (cur.digits || cur.tail || cur.bank) hints.push(cur)
      cur = {}
      curHead = undefined
    }
    for (const [label, value] of report.facts) {
      if (!label || !value) continue
      const key = normal(label)
      if (/^(?:银行账号|存款账号|账号)$/.test(key)) {
        if (cur.digits || cur.tail) flush()
        Object.assign(cur, extractMaskedOrFullTail(value))
      } else if (/^(?:开户银行|银行名称|所属银行)$/.test(key)) {
        const h = cleanBankHeadName(value)
        if (h) curHead = h
        else {
          const b = cleanBankBranchName(value)
          if (b) cur.bank = b
        }
      } else if (/^(?:银行营业网点(?:名称)?|开户银行(?:名称)?|开户行(?:名称)?|营业网点(?:名称)?)$/.test(key)) {
        const b = cleanBankBranchName(value)
        if (b) cur.bank = b
      } else if (/^(?:账户名称|户名|存款账户名称)$/.test(key)) {
        const h = visibleValue(value)
        if (h) cur.holder = h
      } else if (/^(?:开户日期|开立日期)$/.test(key)) {
        const d = normalizeCalendarDate(value)
        if (d) cur.openedOn = d
      } else if (/^(?:币种|账户币种)$/.test(key)) {
        const c = normalizeCurrencyCode(value)
        if (c) cur.currency = c
      }
    }
    flush()
  }

  const parseCardText = (cardText: string): ReportBankHint | undefined => {
    const lines = cardText.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    if (!lines.length) return undefined
    let idInfo: { digits?: string; tail?: string } = {}
    for (const line of lines) {
      if (/(?:[*＊•·]\s*){3,}/.test(line)) {
        const parsed = extractMaskedOrFullTail(line)
        if (parsed.tail || parsed.digits) {
          idInfo = parsed
          break
        }
      }
      const fullMatch = line.match(/(?:银行账号|存款账号|账号)\s*[:：]?\s*(\d{6,34})\b/)
      if (fullMatch?.[1]) {
        idInfo = { digits: fullMatch[1], tail: fullMatch[1].slice(-4) }
        break
      }
    }
    if (!idInfo.tail && !idInfo.digits) return undefined

    let bankHead: string | undefined
    let branch: string | undefined
    for (const line of lines) {
      if (/(?:新增账户|新增境外|温馨提示|变更\s*注销|^变更$|^注销$)/.test(line)) continue
      const labeledBank = line.match(/(?:银行营业网点(?:名称)?|开户银行(?:名称)?|开户行(?:名称)?)\s*[:：]?\s*(.{4,80})$/)
      if (labeledBank?.[1]) {
        const candidate = cleanBankBranchName(labeledBank[1])
        if (candidate) { branch = candidate; continue }
      }
      const branchMatch = line.match(/([\u4e00-\u9fa5A-Za-z0-9()（）]{2,50}(?:支行|分行|营业部|分理处|储蓄所))/)
      if (branchMatch?.[1]) {
        const candidate = cleanBankBranchName(branchMatch[1])
        if (candidate && (!branch || candidate.length > branch.length)) branch = candidate
      }
      if (!bankHead) {
        const exactHead = cleanBankHeadName(line)
        if (exactHead) {
          bankHead = exactHead
        } else {
          const inlineHead = line.match(/([\u4e00-\u9fa5]{2,14}(?:银行|信用社|农商行|村镇银行))/)
          const candidateHead = cleanBankHeadName(inlineHead?.[1])
          if (candidateHead) bankHead = candidateHead
        }
      }
    }

    const joined = lines.join('\n')
    const dateMatch = joined.match(/开户日期\s*[:：]?\s*(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)/)
    const holderMatch = joined.match(/(?:账户名称|户名)\s*[:：]?\s*([^\n\r]{2,80})/)
    const currMatch = joined.match(/币种\s*[:：]?\s*([^\n\r]{2,16})/)
    const bank = composeBankName(bankHead, branch)
    const openedOn = normalizeCalendarDate(dateMatch?.[1])
    const holder = visibleValue(holderMatch?.[1])
    const currency = normalizeCurrencyCode(currMatch?.[1])
    return {
      ...idInfo,
      ...(bank ? { bank } : {}),
      ...(holder ? { holder } : {}),
      ...(currency ? { currency } : {}),
      ...(openedOn ? { openedOn } : {}),
    }
  }

  // 3. 解析 DOM 独立卡片块（如全国统一金税四期存款账户报告卡片：示例银行 + **** **** ***1 234 + 开户日期 + 北京示例支行）
  if (!hints.length && report.cards?.length) {
    for (const card of report.cards) {
      const hint = parseCardText(card)
      if (hint) hints.push(hint)
    }
  }

  // 4. 兜底按行窗口解析正文卡片（兼容单换行与双换行，自动按脱敏账号行切分多张卡）
  if (!hints.length && report.bodyText) {
    const rawLines = report.bodyText.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    const anchorIndexes: number[] = []
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i]!
      if (/(?:[*＊•·]\s*){3,}[\d\s]{3,8}/.test(line) || /(?:银行账号|存款账号|账号)\s*[:：]?\s*\d{6,34}\b/.test(line)) {
        anchorIndexes.push(i)
      }
    }
    for (let idx = 0; idx < anchorIndexes.length; idx++) {
      const anchor = anchorIndexes[idx]!
      const prevAnchor = idx > 0 ? anchorIndexes[idx - 1]! : -1
      const nextAnchor = idx + 1 < anchorIndexes.length ? anchorIndexes[idx + 1]! : rawLines.length
      const start = Math.max(prevAnchor + 1, anchor - 4)
      let end = Math.min(nextAnchor, anchor + 7)
      for (let j = anchor + 1; j < end; j++) {
        if (/^(?:\+?\s*新增账户|\+?\s*新增境外收款银行账户)$/.test(rawLines[j]!)) {
          end = j
          break
        }
      }
      const hint = parseCardText(rawLines.slice(start, end).join('\n'))
      if (hint) hints.push(hint)
    }
  }

  if (!hints.length) return [...existing]

  const merged: TaxBankAccount[] = existing.map(acct => {
    const acctTail = acct.number.slice(-4)
    const matched = hints.find(h =>
      (h.digits && h.digits === acct.number)
      || (h.tail && (h.tail === acctTail || (h.tail.length === 3 && acctTail.endsWith(h.tail) && existing.length === 1))),
    )
      ?? (existing.length === 1 && hints.length === 1 && !hints[0]!.digits && !hints[0]!.tail ? hints[0] : undefined)
    if (!matched) return acct
    const bank = acct.bank ?? matched.bank
    const holder = acct.holder ?? matched.holder
    const currency = acct.currency ?? matched.currency
    const openedOn = acct.openedOn ?? matched.openedOn
    return {
      number: acct.number,
      ...(bank ? { bank } : {}),
      ...(holder ? { holder } : {}),
      ...(currency ? { currency } : {}),
      ...(openedOn ? { openedOn } : {}),
    }
  })

  const seenNums = new Set(merged.map(a => a.number))
  for (const h of hints) {
    if (!h.digits || seenNums.has(h.digits) || merged.length >= 20) continue
    seenNums.add(h.digits)
    const holder = h.holder ?? fallbackHolder
    merged.push({
      number: h.digits,
      ...(h.bank ? { bank: h.bank } : {}),
      ...(holder ? { holder } : {}),
      ...(h.currency ? { currency: h.currency } : {}),
      ...(h.openedOn ? { openedOn: h.openedOn } : {}),
    })
  }
  return merged
}

function parseBankAccountsFromBasic(basic: TaxPageData, holder: string): TaxBankAccount[] {
  const rawAccount = readFactByKey(basic, 'depositAccount')
  if (!rawAccount) return []
  const bank = readFactByKey(basic, 'depositBank')
  const numbers = rawAccount.split(/[,，;；、\s]+/)
    .map(part => part.replace(/[^0-9]/g, ''))
    .filter(digits => /^\d{6,34}$/.test(digits))
  const unique = [...new Set(numbers)]
  return unique.map(number => ({
    number,
    ...(bank ? { bank } : {}),
    ...(holder ? { holder } : {}),
  }))
}

function capturedFieldsFromBasic(basic: TaxPageData): TaxSandboxCapturedField[] {
  const fields: TaxSandboxCapturedField[] = []
  const push = (key: string, label: string, value: string | undefined, group: TaxSandboxCapturedField['group']) => {
    if (value) fields.push({ key, label, value, group })
  }
  const companyName = readFactByKey(basic, 'companyName')
  push('companyName', '企业全称', companyName, 'company')
  const rawTaxId = readFactByKey(basic, 'taxId')
  push('taxId', '统一社会信用代码', rawTaxId ? identityId(rawTaxId) : undefined, 'company')
  push('establishedOn', '成立日期', readFactByKey(basic, 'establishedOn'), 'company')
  push('authority', '主管税务机关', readFactByKey(basic, 'authority'), 'tax')
  push('taxpayerQualification', '纳税人身份', readFactByKey(basic, 'taxpayerQualification'), 'tax')
  push('taxpayerStatus', '纳税人状态', readFactByKey(basic, 'taxpayerStatus'), 'tax')
  push('incomeMethod', '企业所得税征收方式', readFactByKey(basic, 'incomeMethod'), 'tax')
  push('accountingSystem', '会计制度', readFactByKey(basic, 'accountingSystem'), 'tax')
  const accounts = parseBankAccountsFromBasic(basic, companyName ?? '')
  if (accounts[0]) {
    push('depositAccount', '银行存款账户', `尾号 ${accounts[0].number.slice(-4)}`, 'company')
  }
  return fields
}

function capturedFieldsFromProfile(profile: TaxProfile): TaxSandboxCapturedField[] {
  const fields: TaxSandboxCapturedField[] = [
    { key: 'companyName', label: '企业全称', value: profile.companyName, group: 'company' },
    { key: 'taxId', label: '统一社会信用代码', value: profile.taxId, group: 'company' },
  ]
  if (profile.establishedOn) fields.push({ key: 'establishedOn', label: '成立日期', value: profile.establishedOn, group: 'company' })
  fields.push({ key: 'authority', label: '主管税务机关', value: profile.authority, group: 'tax' })
  if (profile.taxpayerQualification) fields.push({ key: 'taxpayerQualification', label: '纳税人身份', value: profile.taxpayerQualification, group: 'tax' })
  if (profile.taxpayerStatus) fields.push({ key: 'taxpayerStatus', label: '纳税人状态', value: profile.taxpayerStatus, group: 'tax' })
  if (profile.incomeMethod) fields.push({ key: 'incomeMethod', label: '企业所得税征收方式', value: profile.incomeMethod, group: 'tax' })
  if (profile.accountingSystem) fields.push({ key: 'accountingSystem', label: '会计制度', value: profile.accountingSystem, group: 'tax' })
  if (profile.bankAccounts?.length) {
    const tails = profile.bankAccounts.map(a => `${a.bank ? a.bank + ' ' : ''}尾号 ${a.number.slice(-4)}`).join('、')
    fields.push({ key: 'depositAccount', label: '银行存款账户', value: tails, group: 'company' })
  }
  const obSummary = profile.obligations.length
    ? profile.obligations.slice(0, 2).map(o => [o.taxItem, o.filingCycle].filter(Boolean).join('·')).join('、')
      + (profile.obligations.length > 2 ? ` 等 ${profile.obligations.length} 项` : '')
    : '当前页无税费种记录'
  fields.push({ key: 'obligations', label: '税费种认定', value: obSummary, group: 'obligations' })
  return fields
}

export class TaxPortalError extends Error {
  constructor(
    readonly code: 'TAX_LOGIN_UNAVAILABLE' | 'TAX_LOGIN_PENDING' | 'TAX_QUERY_UNRECOGNIZED' | 'TAX_IDENTITY_MISMATCH' | 'TAX_AUTHORITY_UNVERIFIED',
    message: string,
  ) { super(message) }
}

function officialUrl(site: TaxPortal, text: string, includeLogin: boolean) {
  const url = URL.parse(text)
  if (!url || url.username || url.password ||
      !(site.portalOrigins.includes(url.origin) || (includeLogin && url.origin === site.loginOrigin))) return undefined
  return url
}

function provinceTaxDomainSuffix(site: TaxPortal): string | undefined {
  const home = URL.parse(site.homeOrigin)
  const match = home?.hostname.toLowerCase().match(/\.([a-z0-9-]+\.chinatax\.gov\.cn)$/)
  return match ? `.${match[1]}` : undefined
}

/**
 * 校验电子税务局数据接口请求（XHR/Fetch/WebSocket/POST）的目标域名：
 * 允许当前省局已登记源、同省 `*.<province>.chinatax.gov.cn` 官方子域（如 dppt/sso/无端口 tpass）
 * 以及总局统一认证/门户域名，拒绝跨省域名与外部第三方域名。
 */
export function isOfficialTaxDataOrigin(site: TaxPortal, text: string): boolean {
  const url = URL.parse(text)
  if (!url || url.username || url.password || url.protocol !== 'https:') return false
  if (officialUrl(site, text, true)) return true
  const host = url.hostname.toLowerCase()
  if (SAT_SHARED_HOSTS.has(host)) return true
  const suffix = provinceTaxDomainSuffix(site)
  return Boolean(suffix && host.endsWith(suffix))
}

function isTaxLoginOrigin(site: TaxPortal, url: URL): boolean {
  if (url.origin === site.loginOrigin) return true
  const host = url.hostname.toLowerCase()
  return host.startsWith('tpass.') && isOfficialTaxDataOrigin(site, url.href)
}

/** 税务局只读沙箱网络层硬拦截判断：返回拦截原因，undefined 表示放行。 */
export function isBlockedTaxRequest(
  site: TaxPortal,
  request: { url: string; method: string; resourceType: string; isNavigation: boolean },
): string | undefined {
  const parsed = URL.parse(request.url)
  const method = request.method.toUpperCase()
  if (request.isNavigation) {
    if (!officialUrl(site, request.url, true)) return 'non-official-navigation'
    if (FORBIDDEN_HTTP_METHODS.has(method)) return 'forbidden-http-method'
    if (method === 'POST' && parsed && !isTaxLoginOrigin(site, parsed) && isForbiddenWritePath(parsed.pathname)) {
      return 'forbidden-post-path'
    }
    return undefined
  }
  if (FORBIDDEN_HTTP_METHODS.has(method)) return 'forbidden-http-method'
  if (DATA_RESOURCE_TYPES.has(request.resourceType) && !isOfficialTaxDataOrigin(site, request.url)) {
    return 'non-official-data-request'
  }
  if (method === 'POST') {
    if (!parsed || !isOfficialTaxDataOrigin(site, request.url)) return 'non-official-post'
    // 登录域（tpass）上的 POST 用于扫码会话创建、轮询与 SSO 换票，不套用业务写路径拦截；
    // 业务门户域上的写语义 POST 路径一律阻断（覆盖小写、camelCase 与金税四期 PascalCase）。
    if (!isTaxLoginOrigin(site, parsed) && isForbiddenWritePath(parsed.pathname)) {
      return 'forbidden-post-path'
    }
  }
  return undefined
}

export function isOfficialTaxUrl(site: TaxPortal, text: string, includeLogin: boolean): boolean {
  return Boolean(officialUrl(site, text, includeLogin))
}

async function waitFor<T>(read: () => Promise<T | undefined>, signal: AbortSignal, timeout: number, interval = 180) {
  const end = Date.now() + timeout
  do {
    signal.throwIfAborted()
    const value = await read()
    if (value !== undefined) return value
    await pause(interval, undefined, { signal })
  } while (Date.now() < end)
  signal.throwIfAborted()
}

export async function openTaxPortalLogin(site: TaxPortal, context: BrowserContext, signal: AbortSignal): Promise<Page> {
  signal.throwIfAborted()
  // Context-level routing also covers the first request of a login popup and enforces read-only network boundaries.
  await context.route('**/*', async route => {
    const request = route.request()
    const blocked = isBlockedTaxRequest(site, {
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType(),
      isNavigation: request.isNavigationRequest(),
    })
    if (blocked) {
      const parsed = URL.parse(request.url())
      const safeTarget = parsed ? `${parsed.host}${parsed.pathname}` : 'unknown'
      emitActivity(signal, {
        detail: `只读安全网已拦截请求（${blocked}）：${safeTarget}`,
        status: 'warn',
        actionKind: 'navigate',
      })
      return route.abort('blockedbyclient')
    }
    await route.fallback()
  })
  context.on('page', page => {
    emitPage(signal, page)
    // A navigation that completes outside the verified origins (such as a server redirect)
    // must never be used for credentials or data. Blank popup documents are transitional.
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame() && frame.url() !== 'about:blank' && !officialUrl(site, frame.url(), true))
        void page.close().catch(() => {})
    })
  })
  let stage: 'home' | 'origin' | 'login_btn' | 'qr_wait' = 'home'
  try {
    const page = await context.newPage()
    emitPage(signal, page)
    emitActivity(signal, { detail: `正在打开${site.name}电子税务局首页…`, status: 'active', actionKind: 'navigate' })
    await page.goto(site.homeOrigin + '/', { waitUntil: 'domcontentloaded', timeout: PORTAL_HOME_TIMEOUT })
    signal.throwIfAborted()
    if (officialUrl(site, page.url(), true)?.origin !== site.loginOrigin) {
      stage = 'origin'
      if (!officialUrl(site, page.url(), false)) throw Error('origin')
      stage = 'login_btn'
      emitActivity(signal, { detail: '页面加载中，等待「登录」入口出现…', status: 'active', actionKind: 'navigate' })
      const loginBtn = page.locator('span.loginBtn').filter({ visible: true })
      const firstBtn = typeof loginBtn.first === 'function' ? loginBtn.first() : loginBtn
      if (typeof firstBtn.waitFor === 'function') {
        await firstBtn.waitFor({ state: 'visible', timeout: PORTAL_LOGIN_BTN_TIMEOUT })
      }
      const cursor = await cursorForLocator(firstBtn, '点击「登录」', 'click')
      emitActivity(signal, {
        detail: '正在点击「登录」进入官方企业扫码页…',
        status: 'active',
        actionKind: 'click',
        ...(cursor ? { cursor } : {}),
      })
      await dwellForCursor(cursor, signal)
      await firstBtn.click({ timeout: PORTAL_LOGIN_BTN_TIMEOUT })
    }
    stage = 'qr_wait'
    emitActivity(signal, { detail: '正在加载官方企业扫码二维码…', status: 'active', actionKind: 'navigate' })
    const ready = await waitFor(async () => {
      for (const candidate of context.pages()) {
        if (officialUrl(site, candidate.url(), true)?.origin !== site.loginOrigin) continue
        const ready = await candidate.evaluate(() => {
          const qr = document.querySelector<HTMLImageElement>('img[alt="Scan me!"]')
          return !!(qr?.complete && qr.naturalWidth > 0 && qr.getClientRects().length &&
            document.querySelector('span.activeCls')?.textContent?.trim() === '企业业务' &&
            /电子税务局APP扫一扫/.test(document.body.innerText))
        }).catch(() => false)
        if (ready && officialUrl(site, candidate.url(), true)?.origin === site.loginOrigin) return candidate
      }
    }, signal, PORTAL_QR_READY_TIMEOUT)
    if (ready) {
      emitPage(signal, ready)
      emitActivity(signal, { detail: '官方二维码已就绪，请用电子税务局 App 扫码授权', status: 'done', actionKind: 'navigate' })
      return ready
    }
  } catch {
    signal.throwIfAborted()
  }
  const err = new TaxPortalError('TAX_LOGIN_UNAVAILABLE', `未打开${site.name}电子税务局的企业扫码页，请重试或上传官方资料。`)
  ;(err as Error & { cause?: unknown }).cause = stage
  throw err
}

export interface TaxPageData {
  url: string
  headings: string[]
  facts: string[][]
  tables: string[][][]
  emptyRecognitions?: boolean
}

const normal = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').replace(/[：:]$/, '')
const identityId = (value: string) => normal(value).toUpperCase()
const visibleValue = (value?: string) => value?.trim() && !/^(?:[-—]+|暂无|请选择|未显示)$/.test(value.trim()) ? value.trim() : undefined

function unrecognized() {
  return new TaxPortalError('TAX_QUERY_UNRECOGNIZED', '请在对应的电子税务局打开「纳税人信息查询」，核对基本信息和税费种认定信息后重试。也可上传官方导出或截图。')
}

function readFact(data: TaxPageData, candidates: readonly string[], fallbackPattern?: RegExp) {
  const keys = new Set(candidates.map(normal))
  const exactValues = data.facts.flatMap(([label, value]) => label && keys.has(normal(label)) && visibleValue(value) ? [value!.trim()] : [])
  const values = exactValues.length > 0 || !fallbackPattern
    ? exactValues
    : data.facts.flatMap(([label, value]) => label && fallbackPattern.test(normal(label)) && visibleValue(value) ? [value!.trim()] : [])
  const identities = new Set(values.map(normal))
  if (identities.size > 1) throw unrecognized()
  return values[0]
}

function readFactByKey(data: TaxPageData, key: keyof typeof LABELS) {
  return readFact(data, LABELS[key], LABEL_PATTERNS[key])
}

function labelMatchesKey(label: string | undefined, key: keyof typeof LABELS): boolean {
  if (!label) return false
  const cleaned = normal(label)
  if (LABELS[key].some(candidate => normal(candidate) === cleaned)) return true
  const pattern = LABEL_PATTERNS[key]
  return Boolean(pattern && pattern.test(cleaned))
}

function requireSubject(site: TaxPortal, data: TaxPageData, expected: TaxSubject) {
  if (!officialUrl(site, data.url, false) || !data.headings.some(label => QUERY_TITLES.some(title => normal(title) === normal(label)))) throw unrecognized()
  const companyName = readFactByKey(data, 'companyName')
  const taxId = readFactByKey(data, 'taxId')
  if (!companyName || !taxId || !/^[0-9A-Z]{18}$/.test(identityId(taxId))) throw unrecognized()
  if ((expected.companyName && normal(companyName) !== normal(expected.companyName)) ||
      (expected.taxId && identityId(taxId) !== identityId(expected.taxId)))
    throw new TaxPortalError('TAX_IDENTITY_MISMATCH', '税务局当前企业与建档企业不一致。请切换到对应企业后重试。')
  const authority = readFactByKey(data, 'authority')
  if (!authority || !site.acceptsAuthority(authority) || !/(?:税务局|税务分局|税务所|税务机关)/.test(authority))
    throw new TaxPortalError('TAX_AUTHORITY_UNVERIFIED', `无法核对${site.name}主管税务机关，请核对当前企业的税务地区或上传官方资料。`)
  return { companyName, taxId: identityId(taxId), authority }
}

function recognizedTable(data: TaxPageData) {
  const matches = data.tables.filter(table => table.length > 1 &&
    table[0]?.some(cell => TAX_COLUMNS.taxItem.some(label => normal(cell) === normal(label))))
  if (new Set(matches.map(table => JSON.stringify(table))).size > 1) throw unrecognized()
  return matches[0]
}

export function parseTaxProfile(
  site: TaxPortal, basic: TaxPageData, tax: TaxPageData, expected: TaxSubject, now: Date,
): TaxProfile {
  const subject = requireSubject(site, basic, expected)
  const url = officialUrl(site, tax.url, false)
  if (!url || url.origin !== officialUrl(site, basic.url, false)?.origin ||
    !tax.headings.some(label => [...QUERY_TITLES, ...TAX_TABS].some(title => normal(title) === normal(label))))
    throw unrecognized()

  const name = readFactByKey(tax, 'companyName')
  const taxId = readFactByKey(tax, 'taxId')
  if ((name && normal(name) !== normal(subject.companyName)) || (taxId && identityId(taxId) !== subject.taxId))
    throw new TaxPortalError('TAX_IDENTITY_MISMATCH', '查询期间税务局的企业主体发生变化，请核对后重试。')
  const authority = readFactByKey(tax, 'authority')
  if (authority && normal(authority) !== normal(subject.authority))
    throw new TaxPortalError('TAX_AUTHORITY_UNVERIFIED', '查询期间主管税务机关发生变化，请核对后重试。')

  const table = recognizedTable(tax)
  if (!table && !tax.emptyRecognitions) throw unrecognized()
  const [headers = [], ...rows] = table ?? []
  const column = (name: keyof typeof TAX_COLUMNS) =>
    headers.findIndex(header => TAX_COLUMNS[name].some(label => normal(label) === normal(header)))
  const indexes = Object.fromEntries(Object.keys(TAX_COLUMNS).map(name => [name, column(name as keyof typeof TAX_COLUMNS)]))
  const obligations = rows.flatMap(row => {
    const taxItem = visibleValue(row[indexes.taxItem!])
    if (!taxItem || /^(暂无数据|没有数据|无数据)$/.test(taxItem)) return []
    const result: Obligation = { taxItem }
    for (const name of ['taxCategory', 'filingCycle', 'effectiveFrom', 'effectiveTo'] as const) {
      const value = visibleValue(row[indexes[name]!])
      if (value) result[name] = value
    }
    return [result]
  })
  if (!obligations.length && !tax.emptyRecognitions) throw unrecognized()
  const profile: TaxProfile = {
    ...subject, obligations, obligationCoverage: 'visible_page',
    observedAt: now.toISOString(), sourceUrl: url.origin + url.pathname,
  }
  const establishment = readFactByKey(basic, 'establishedOn')
  if (establishment) {
    const date = establishment.normalize('NFKC').replace(/\s/g, '').match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
    if (date) {
      const establishedOn = `${date[1]}-${date[2]!.padStart(2, '0')}-${date[3]!.padStart(2, '0')}`
      if (isCalendarDate(establishedOn)) profile.establishedOn = establishedOn
    }
  }
  for (const name of ['registrationStatus', 'registrationDate', 'taxpayerStatus', 'taxpayerQualification', 'incomeMethod', 'accountingSystem'] as const) {
    const value = readFactByKey(basic, name)
    if (value) profile[name] = value
  }
  const bankAccounts = parseBankAccountsFromBasic(basic, subject.companyName)
  if (bankAccounts.length) profile.bankAccounts = bankAccounts
  return profile
}

interface CapturedPageSnapshot extends TaxPageData {
  readonly observedHeadings?: string[]
  readonly observedLabels?: string[]
  readonly observedTableHeaders?: string[]
}

async function capture(site: TaxPortal, frame: Frame, signal?: AbortSignal): Promise<TaxPageData | undefined> {
  if (!officialUrl(site, frame.url(), false)) return undefined
  const snapshot = await frame.evaluate(({ titles, taxTabs, taxHeaders }) => {
    const isVisible = (element: HTMLElement) =>
      element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
    const clean = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').replace(/[:：]$/, '')
    const text = (element?: Element | null) => element instanceof HTMLElement && isVisible(element) ? element.innerText.trim() : ''
    const fullLabel = (element: HTMLElement) => {
      const raw = text(element)
      if (!raw) return ''
      const title = element.getAttribute('title')?.trim()
      if (title && title.length >= raw.length && title.length <= 60 && (/[.…]{1,3}$/.test(raw) || title.startsWith(raw.replace(/[.…]+$/, '')))) {
        return title
      }
      return raw
    }
    const knownHeadings = new Set([...titles, ...taxTabs].map(clean))
    const headingEls = Array.from(document.querySelectorAll(
      'h1,h2,h3,h4,[role="tab"],.el-tabs__item,.ant-tabs-tab,.t-tabs__nav-item,.el-breadcrumb__inner,.ant-breadcrumb-link,.t-breadcrumb__inner,span,a',
    ))
    const observedHeadingSet = new Set<string>()
    const headings: string[] = []
    for (const el of headingEls) {
      const val = text(el)
      if (!val || val.length > 28) continue
      const norm = clean(val)
      if (knownHeadings.has(norm) || /^税[（(]?费[)）]?种认定(?:信息)?$/.test(norm)) {
        headings.push(val)
      }
      if (el.matches('h1,h2,h3,h4,[role="tab"],.el-tabs__item,.ant-tabs-tab,.t-tabs__nav-item,.el-breadcrumb__inner,.ant-breadcrumb-link,.t-breadcrumb__inner')) {
        if (observedHeadingSet.size < 24) observedHeadingSet.add(val)
      }
    }

    // 放开通用键值抓取：不按硬编码白名单丢弃未知字段，同时支持 table、descriptions 与 div 网格布局
    const facts: string[][] = []
    const seenPairs = new Set<string>()
    const observedLabelSet = new Set<string>()
    const isLikelySensitiveOrNoise = (textVal: string) =>
      /[0-9A-Z]{15,20}/.test(textVal)
      || /^[\d\s./-]{4,}$/.test(textVal)
      || /^(?:京|浙|沪|粤|苏)?ICP备|网站标识码|^[A-Za-z]$/.test(textVal)
      || /(?:有限公司|股份有限公司|合伙企业|工作室|事务所)$/.test(textVal)
    const add = (label: string, value: string) => {
      const cleanLabel = label.replace(/\s+/g, ' ').replace(/[:：]\s*$/, '').trim()
      const cleanVal = value.replace(/\s+/g, ' ').trim()
      if (!cleanLabel || cleanLabel.length > 48 || !cleanVal || cleanVal.length > 180) return
      if (clean(cleanLabel) === clean(cleanVal)) return
      const key = `${clean(cleanLabel)}=${clean(cleanVal)}`
      if (seenPairs.has(key)) return
      seenPairs.add(key)
      facts.push([cleanLabel, cleanVal])
      if (observedLabelSet.size < 80 && !isLikelySensitiveOrNoise(cleanLabel) && /[\u4e00-\u9fa5]/.test(cleanLabel)) {
        observedLabelSet.add(cleanLabel)
      }
    }

    for (const element of Array.from(document.querySelectorAll(
      'dt,th,td,label,.el-descriptions__label,.ant-descriptions-item-label,.t-descriptions__label,.t-form__label,span,div',
    ))) {
      if (!(element instanceof HTMLElement) || !isVisible(element)) continue
      // 对 div 仅检查叶子/近叶子节点，避免把整块布局容器当成标签
      if (element.tagName === 'DIV' && element.children.length > 2) continue
      const label = fullLabel(element)
      if (!label || label.length < 2 || label.length > 48 || /\n/.test(label)) continue
      if (/^[\d\s./-]{4,}$/.test(label) || /^[0-9A-Z]{15,20}$/.test(label)) continue
      const directSibling = text(element.nextElementSibling)
      const cellHost = element.closest('td,th,.el-descriptions__label,.ant-descriptions-item-label,.t-descriptions__label')
      const cellSibling = cellHost && cellHost !== element && text(cellHost) === text(element)
        ? text(cellHost.nextElementSibling)
        : ''
      const container = element.closest('.el-form-item,.ant-form-item,.van-field,.el-descriptions__cell,.t-form__item')
      const mapped = container?.querySelector('.el-form-item__content,.ant-form-item-control,.van-field__value,.el-descriptions__content,.t-form__controls')
      const value = directSibling || cellSibling || text(mapped)
      if (value && !/\n/.test(value)) add(label, value)
    }

    const readRows = (rows: HTMLCollectionOf<HTMLTableRowElement>) =>
      Array.from(rows).filter(isVisible).slice(0, 501).map(row => Array.from(row.cells).map(cell => text(cell).slice(0, 180)))
    const matrices = Array.from(document.querySelectorAll('table')).filter(isVisible).map(table => readRows(table.rows))
    for (const wrapper of Array.from(document.querySelectorAll('.el-table, .ant-table-container, .t-table'))) {
      const header = wrapper.querySelector<HTMLTableSectionElement>('.el-table__header-wrapper thead, .ant-table-header thead, .t-table__header thead')
      const body = wrapper.querySelector<HTMLTableSectionElement>('.el-table__body-wrapper tbody, .ant-table-body tbody, .t-table__body tbody')
      if (header && body) matrices.push([...readRows(header.rows), ...readRows(body.rows)])
    }
    const observedTableHeaderSet = new Set<string>()
    for (const matrix of matrices) {
      const firstRow = matrix[0]
      if (firstRow && firstRow.length >= 2) {
        for (const h of firstRow) {
          if (h && h.length <= 28 && observedTableHeaderSet.size < 40) observedTableHeaderSet.add(h)
        }
      }
    }
    const tables = matrices.flatMap(matrix => {
      const header = matrix.findIndex(row => row.some(value => {
        const c = clean(value)
        return taxHeaders.some(label => clean(label) === c) || /(?:征收项目|税费种|税种名称)/.test(c)
      }))
      return header >= 0 ? [matrix.slice(header)] : []
    })
    const emptyRecognitions = tables.some(table => table.slice(1).some(row => row.some(cell => /^(暂无数据|没有数据|无数据)$/.test(cell))))
    if (!headings.length && !tables.length && facts.length < 2) return
    return {
      url: location.origin + location.pathname,
      headings,
      facts,
      tables,
      emptyRecognitions,
      observedHeadings: [...observedHeadingSet],
      observedLabels: [...observedLabelSet],
      observedTableHeaders: [...observedTableHeaderSet],
    }
  }, {
    titles: QUERY_TITLES, taxTabs: TAX_TABS, taxHeaders: TAX_COLUMNS.taxItem,
  }).catch(() => undefined) as CapturedPageSnapshot | undefined
  if (!snapshot || !officialUrl(site, snapshot.url, false)) return undefined
  if (signal && (snapshot.observedLabels?.length || snapshot.observedHeadings?.length || snapshot.observedTableHeaders?.length)) {
    emitObservation(signal, {
      url: snapshot.url,
      headings: snapshot.observedHeadings ?? snapshot.headings,
      labels: snapshot.observedLabels ?? [],
      tableHeaders: snapshot.observedTableHeaders ?? [],
    })
  }
  return snapshot
}

async function querySurface(site: TaxPortal, page: Page, signal: AbortSignal) {
  for (const frame of page.frames()) {
    signal.throwIfAborted()
    const data = await capture(site, frame, signal)
    if (!data?.headings.some(title => QUERY_TITLES.some(known => normal(known) === normal(title)))) continue
    const hasCompany = data.facts.some(([label]) => labelMatchesKey(label, 'companyName'))
    const hasTaxId = data.facts.some(([label]) => labelMatchesKey(label, 'taxId'))
    if (hasCompany && hasTaxId) return { frame, data }
  }
}

/** Wait for the user to finish their own sign-in and choose an enterprise. */
export async function waitForTaxPortalLogin(site: TaxPortal, login: Page, signal: AbortSignal): Promise<Page> {
  const context = login.context()
  const ready = await waitFor(async () => {
    for (const candidate of context.pages()) {
      signal.throwIfAborted()
      if (candidate.isClosed() || !officialUrl(site, candidate.url(), false)) continue
      if (await querySurface(site, candidate, signal) && officialUrl(site, candidate.url(), false)) return candidate
      for (const frame of candidate.frames()) {
        signal.throwIfAborted()
        const frameUrl = officialUrl(site, frame.url(), false)
        if (!frameUrl) continue
        const signedOut = await frame.getByText(/^登\s*录$/).filter({ visible: true }).count().catch(() => 0)
        if (signedOut) continue
        const query = await frame.getByText(/^(?:我要查询|一户式查询|纳税人信息查询)$/)
          .filter({ visible: true }).count().catch(() => 0)
        if (!query) continue
        const signedIn = await frame.getByText(/^(?:身份切换|切换身份|退出登录|安全退出|退出|我要办税|我的待办|我的提醒|账户中心|场景办税)$/)
          .filter({ visible: true }).count().catch(() => 0)
        const loggedInPath = /^\/loginb(?:\/|$)/i.test(frameUrl.pathname)
        if ((signedIn || loggedInPath) && officialUrl(site, candidate.url(), false)) return candidate
      }
    }
  }, signal, 15 * 60_000, 850)
  if (!ready) throw new TaxPortalError('TAX_LOGIN_PENDING', '未能确认已进入企业业务，请重新扫码并选择企业。')
  emitPage(signal, ready)
  emitActivity(signal, { detail: '已检测到企业登录成功，开始自动读取纳税人信息…', status: 'done', actionKind: 'navigate' })
  return ready
}

/**
 * 点击前对目标控件做 fail-closed 只读核验：
 * - 真实 DOM 定位器优先读 innerText，为空时回退 textContent / title / aria-label；
 * - 读取异常或所有文本均为空时一律拒绝（fail-closed）；
 * - 仅在无 DOM 读取方法的单测桩对象上使用已验证的 exactSafeLabel。
 */
export async function verifyLocatorReadOnly(target: unknown, exactSafeLabel?: string): Promise<boolean> {
  const loc = target as {
    innerText?: () => Promise<string>
    textContent?: () => Promise<string | null>
    getAttribute?: (name: string) => Promise<string | null>
  }
  const hasDomReader = typeof loc.innerText === 'function'
    || typeof loc.textContent === 'function'
    || typeof loc.getAttribute === 'function'
  if (!hasDomReader) return isSafeReadOnlyLabel(exactSafeLabel)
  try {
    const candidates: string[] = []
    if (typeof loc.innerText === 'function') {
      const text = await loc.innerText()
      if (text.trim()) candidates.push(text)
    }
    if (!candidates.length && typeof loc.textContent === 'function') {
      const text = await loc.textContent()
      if (text?.trim()) candidates.push(text)
    }
    if (!candidates.length && typeof loc.getAttribute === 'function') {
      const title = await loc.getAttribute('title')
      if (title?.trim()) candidates.push(title)
      const aria = await loc.getAttribute('aria-label')
      if (aria?.trim()) candidates.push(aria)
    }
    if (!candidates.length) return false
    return candidates.every(text => isSafeReadOnlyLabel(text))
  } catch {
    return false
  }
}

async function clickQueryLabel(site: TaxPortal, page: Page, label: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!isSafeReadOnlyLabel(label) || !officialUrl(site, page.url(), false)) return false
  for (const frame of page.frames()) {
    if (!officialUrl(site, frame.url(), false)) continue
    const locator = frame.getByText(label, { exact: true }).filter({ visible: true })
    const count = await locator.count().catch(() => 0)
    if (count < 1 || !officialUrl(site, frame.url(), false)) continue
    if (count > 1 && typeof locator.first !== 'function') continue
    const target = count === 1 ? locator : locator.first()
    if (!await verifyLocatorReadOnly(target, label)) continue
    const inBreadcrumb = typeof target.evaluate === 'function'
      ? await target.evaluate(el => Boolean((el as Element).closest?.('.el-breadcrumb,.ant-breadcrumb,.t-breadcrumb'))).catch(() => false)
      : false
    if (inBreadcrumb) continue
    signal.throwIfAborted()
    const cursor = await cursorForLocator(target, `点击「${label}」`, 'click')
    emitActivity(signal, {
      detail: `正在只读导航：点击「${label}」…`,
      status: 'active',
      actionKind: 'click',
      ...(cursor ? { cursor } : {}),
    })
    await dwellForCursor(cursor, signal)
    if (await target.click({ timeout: 3000 }).then(() => true, () => false)) return true
  }
  return false
}

async function isFrameLoading(frame: Frame): Promise<boolean> {
  const result = await frame.evaluate(() => {
    if (typeof document === 'undefined') return false
    if (document.readyState !== 'complete') return true
    const selectors = [
      '.el-loading-mask',
      '.el-loading-spinner',
      '.ant-spin-spinning',
      '.t-loading--center',
      '.t-loading--fullscreen',
      '.t-loading__overlay',
      '.t-loading__gradient',
      '.t-icon-loading',
      'svg.t-icon-loading',
      '.el-icon-loading',
      '[aria-busy="true"]',
    ]
    for (const sel of selectors) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        if (!(el instanceof HTMLElement)) continue
        const style = getComputedStyle(el)
        if (el.getClientRects().length > 0 && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || '1') > 0.05) {
          return true
        }
      }
    }
    return false
  }).catch(() => false)
  return result === true
}

async function isRealDomFrame(frame: Frame): Promise<boolean> {
  const result = await frame.evaluate(() => typeof document !== 'undefined' && Boolean(document.body)).catch(() => false)
  return result === true
}

async function waitForFrameSettle(
  frame: Frame,
  signal: AbortSignal,
  { minWaitMs = 600, maxWaitMs = 14_000 }: { minWaitMs?: number; maxWaitMs?: number } = {},
): Promise<void> {
  if (!await isRealDomFrame(frame)) return
  if (minWaitMs > 0) await pause(minWaitMs, undefined, { signal }).catch(() => {})
  const deadline = Date.now() + maxWaitMs
  let clearSince = 0
  while (Date.now() < deadline) {
    signal.throwIfAborted()
    const loading = await isFrameLoading(frame)
    if (loading) {
      clearSince = 0
    } else {
      if (!clearSince) clearSince = Date.now()
      if (Date.now() - clearSince >= 600) return
    }
    await pause(260, undefined, { signal }).catch(() => {})
  }
}

async function readFrameBodyText(frame: Frame): Promise<string> {
  const raw = await frame.evaluate(() => {
    if (typeof document === 'undefined' || !document.body) return ''
    return document.body.innerText.trim().replace(/\n{3,}/g, '\n\n').slice(0, 10_000)
  }).catch(() => '')
  return typeof raw === 'string' ? raw : ''
}

async function clickVisibleTabByPattern(
  site: TaxPortal,
  frame: Frame,
  pattern: RegExp,
  cursorLabel: string,
  activityText: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (!officialUrl(site, frame.url(), false)) return false
  signal.throwIfAborted()
  const tab = frame.getByText(pattern).filter({ visible: true })
  const count = await tab.count().catch(() => 0)
  if (count < 1) return false
  const target = count === 1 ? tab : (typeof tab.first === 'function' ? tab.first() : undefined)
  if (!target || !await verifyLocatorReadOnly(target, cursorLabel)) return false
  const cursor = await cursorForLocator(target, cursorLabel, 'click')
  emitActivity(signal, {
    detail: activityText,
    status: 'active',
    actionKind: 'click',
    scanning: true,
    ...(cursor ? { cursor } : {}),
  })
  await dwellForCursor(cursor, signal)
  const ok = await target.click({ timeout: 3000 }).then(() => true, () => false)
  if (ok) await waitForFrameSettle(frame, signal, { minWaitMs: 650, maxWaitMs: 14_000 })
  return ok
}

async function clickSearchButtonIfEmpty(site: TaxPortal, frame: Frame, signal: AbortSignal): Promise<boolean> {
  if (!officialUrl(site, frame.url(), false)) return false
  const btn = frame.getByText(/^查\s*询$/).filter({ visible: true })
  const count = await btn.count().catch(() => 0)
  if (count < 1 || typeof btn.first !== 'function') return false
  const target = btn.first()
  if (!await verifyLocatorReadOnly(target, '查询')) return false
  const cursor = await cursorForLocator(target, '点击「查询」', 'click')
  emitActivity(signal, {
    detail: '税费种表尚未返回数据，点击「查询」并等待加载完成…',
    status: 'active',
    actionKind: 'click',
    scanning: true,
    ...(cursor ? { cursor } : {}),
  })
  await dwellForCursor(cursor, signal)
  const ok = await target.click({ timeout: 3000 }).then(() => true, () => false)
  if (ok) await waitForFrameSettle(frame, signal, { minWaitMs: 700, maxWaitMs: 14_000 })
  return ok
}

export async function readTaxProfile(site: TaxPortal, page: Page, expected: TaxSubject, signal: AbortSignal): Promise<TaxProfile> {
  signal.throwIfAborted()
  const context = page.context()
  const officialPages = () => [...new Set([...context.pages().reverse(), page])]
    .filter(candidate => !candidate.isClosed() && officialUrl(site, candidate.url(), false))
  // 记录进入读取前原本已存在的 tpass 登录标签页，避免旧登录页残留导致误判为“正在 SSO 跳转”而卡住菜单点击
  const initialLoginTabs = new Set(
    context.pages().filter(candidate => !candidate.isClosed() && officialUrl(site, candidate.url(), true)?.origin === site.loginOrigin),
  )
  const hasTransitioningTab = async (hasOfficialCandidates: boolean) => {
    for (const candidate of context.pages()) {
      if (candidate.isClosed()) continue
      const u = candidate.url()
      if (!u || u === 'about:blank') return true
      if (officialUrl(site, u, true)?.origin === site.loginOrigin) {
        if (!hasOfficialCandidates || !initialLoginTabs.has(candidate)) return true
      }
      for (const f of candidate.frames()) {
        if (officialUrl(site, f.url(), false) && await isFrameLoading(f)) return true
      }
    }
    return false
  }
  const clicked = new Set<string>()
  let announcedLoading = false
  const query = await waitFor(async () => {
    const candidates = officialPages()
    if (!candidates.length) {
      if (await hasTransitioningTab(false)) {
        if (!announcedLoading) {
          announcedLoading = true
          emitActivity(signal, { detail: '税务局页面正在跳转加载，请稍候…', status: 'active', actionKind: 'navigate' })
        }
        return undefined
      }
      throw new TaxPortalError('TAX_LOGIN_PENDING', '请先在浏览器里扫码并完成企业身份确认。')
    }
    for (const candidate of candidates) {
      const surface = await querySurface(site, candidate, signal)
      if (surface && officialUrl(site, candidate.url(), false)) return { portal: candidate, ...surface }
    }
    if (await hasTransitioningTab(true)) {
      if (!announcedLoading) {
        announcedLoading = true
        emitActivity(signal, { detail: '正在等待税务局查询页加载完成…', status: 'active', actionKind: 'navigate' })
      }
      return undefined
    }
    for (const label of QUERY_PATH) {
      if (clicked.has(label)) continue
      const [portal] = candidates
      if (portal && await clickQueryLabel(site, portal, label, signal)) {
        clicked.add(label)
        announcedLoading = false
        break
      }
    }
  }, signal, PORTAL_QUERY_TIMEOUT, 350)
  if (!query) throw unrecognized()
  const { portal, data: basic, frame } = query
  emitPage(signal, portal)
  await waitForFrameSettle(frame, signal, { minWaitMs: 300, maxWaitMs: 8_000 })
  const freshBasic = (await capture(site, frame, signal)) ?? basic
  emitActivity(signal, {
    detail: '已进入「纳税人信息查询」，正在扫描提取企业基础信息…',
    status: 'active',
    actionKind: 'scan',
    scanning: true,
  })
  requireSubject(site, freshBasic, expected)
  const basicBodyText = await readFrameBodyText(frame)
  await snapTabScreenshot(site, portal, 'basic', '纳税人基本信息', basicBodyText, signal)
  const basicFields = capturedFieldsFromBasic(freshBasic)
  emitActivity(signal, {
    detail: `已捕获企业基础信息 ${basicFields.length} 项，正在核对税费种认定…`,
    status: 'active',
    actionKind: 'extract',
    scanning: true,
    capturedFields: basicFields,
  })

  let taxData: TaxPageData | undefined
  if (recognizedTable(freshBasic) || freshBasic.emptyRecognitions) {
    taxData = freshBasic
  } else {
    let clickedTaxTab = false
    for (const label of TAX_TABS) {
      if (!officialUrl(site, frame.url(), false)) throw unrecognized()
      signal.throwIfAborted()
      const tab = frame.getByText(label, { exact: true }).filter({ visible: true })
      const tabCount = await tab.count().catch(() => 0)
      if (tabCount < 1) continue
      const tabTarget = tabCount === 1 ? tab : (typeof tab.first === 'function' ? tab.first() : undefined)
      if (!tabTarget || !await verifyLocatorReadOnly(tabTarget, label)) continue
      const cursor = await cursorForLocator(tabTarget, `切换「${label}」`, 'click')
      emitActivity(signal, {
        detail: `正在切换并等待「${label}」加载完成…`,
        status: 'active',
        actionKind: 'click',
        scanning: true,
        ...(cursor ? { cursor } : {}),
      })
      await dwellForCursor(cursor, signal)
      await tabTarget.click({ timeout: 3000 }).catch(() => {})
      await waitForFrameSettle(frame, signal, { minWaitMs: 650, maxWaitMs: 14_000 })
      clickedTaxTab = true
      break
    }
    if (!clickedTaxTab) {
      await clickVisibleTabByPattern(site, frame, TAX_TAB_PATTERN, '切换「税费种认定」', '正在切换并等待「税费种认定信息」加载完成…', signal)
    }
    let retriedSearch = false
    taxData = await waitFor(async () => {
      if (await isFrameLoading(frame)) return undefined
      const observed = await capture(site, frame, signal)
      if (!observed) return undefined
      const table = recognizedTable(observed)
      if (table && table.length > 1) {
        const hasRealRow = table.slice(1).some(row => row.some(cell => visibleValue(cell) && !/^(暂无数据|没有数据|无数据)$/.test(cell)))
        if (hasRealRow) return observed
      }
      const bodyText = await readFrameBodyText(frame)
      const looksEmpty = Boolean(observed.emptyRecognitions) || /共\s*0\s*项数据|暂无数据|没有数据/.test(bodyText)
      if (looksEmpty) {
        if (!retriedSearch && await isRealDomFrame(frame)) {
          retriedSearch = true
          if (await clickSearchButtonIfEmpty(site, frame, signal)) return undefined
        }
        return { ...observed, emptyRecognitions: true }
      }
      if (table) return observed
      return undefined
    }, signal, PORTAL_TAX_TAB_TIMEOUT, 350)
  }

  if (!taxData || !officialUrl(site, portal.url(), false)) throw unrecognized()
  const taxBodyText = await readFrameBodyText(frame)
  await snapTabScreenshot(site, portal, 'tax', '税费种认定信息', taxBodyText, signal)
  const profile = parseTaxProfile(site, freshBasic, taxData, expected, new Date())
  emitActivity(signal, {
    detail: `已读取税费种认定（${profile.obligations.length} 项），继续检查纳税人资格与征收方式…`,
    status: 'active',
    actionKind: 'extract',
    scanning: true,
    capturedFields: capturedFieldsFromProfile(profile),
  })

  // 按需检查第 3 页签「资格信息查询」（第 1 页已读出纳税人身份则跳过，避免无用点击）
  if (!profile.taxpayerQualification && await isRealDomFrame(frame)) {
    const openedQual = await clickVisibleTabByPattern(
      site, frame, QUAL_TAB_PATTERN, '查看「资格信息查询」', '正在查看「资格信息查询」核对纳税人身份…', signal,
    )
    if (openedQual) {
      let qualText = await readFrameBodyText(frame)
      if (/共\s*0\s*项数据|暂无数据/.test(qualText) && await clickSearchButtonIfEmpty(site, frame, signal)) {
        qualText = await readFrameBodyText(frame)
      }
      await snapTabScreenshot(site, portal, 'qualification', '资格信息查询', qualText, signal)
      if (/增值税一般纳税人/.test(qualText) && !/共\s*0\s*项数据|暂无数据/.test(qualText)) {
        profile.taxpayerQualification = '一般纳税人'
      } else if (/小规模纳税人/.test(qualText)) {
        profile.taxpayerQualification = '小规模纳税人'
      } else if (/共\s*0\s*项数据|暂无数据/.test(qualText)) {
        const hasQuarterlyVat = profile.obligations.some(o => /增值税/.test(o.taxItem) && /季/.test(o.filingCycle ?? ''))
        if (hasQuarterlyVat) profile.taxpayerQualification = '小规模纳税人'
      }
    }
  }

  // 按需检查第 4 页签「核定征收信息」（已读出所得税征收方式则跳过）
  if (!profile.incomeMethod) {
    const fromOb = profile.obligations.find(o => /企业所得税/.test(o.taxItem) && /(?:查账|核定)/.test(`${o.taxItem}${o.taxCategory ?? ''}`))
    if (fromOb) {
      profile.incomeMethod = /核定/.test(`${fromOb.taxItem}${fromOb.taxCategory ?? ''}`) ? '核定征收' : '查账征收'
    } else if (await isRealDomFrame(frame)) {
      const openedIncome = await clickVisibleTabByPattern(
        site, frame, INCOME_TAB_PATTERN, '查看「核定征收信息」', '正在查看「核定征收信息」核对所得税征收方式…', signal,
      )
      if (openedIncome) {
        let incText = await readFrameBodyText(frame)
        if (/共\s*0\s*项数据|暂无数据/.test(incText) && await clickSearchButtonIfEmpty(site, frame, signal)) {
          incText = await readFrameBodyText(frame)
        }
        await snapTabScreenshot(site, portal, 'income', '核定征收信息', incText, signal)
        if (/核定征收/.test(incText) && /企业所得税/.test(incText) && !/共\s*0\s*项数据|暂无数据/.test(incText)) {
          profile.incomeMethod = '核定征收'
        } else if (/共\s*0\s*项数据|暂无数据/.test(incText)) {
          const isResident = /居民企业/.test(readFactByKey(freshBasic, 'enterpriseFlag') ?? '')
          const hasCit = profile.obligations.some(o => /企业所得税/.test(o.taxItem))
          if (isResident || hasCit) profile.incomeMethod = '查账征收'
        }
      }
    }
  }

  // 智能按需补查「存款账户账号报告」：仅在基本信息已存在「存款账户」且缺少开户行/开户日期时，走纯界面只读路径补齐
  if (profile.bankAccounts?.length && profile.bankAccounts.some(a => !a.bank || !a.openedOn) && await isRealDomFrame(frame)) {
    const enrichedBanks = await enrichBankAccountsViaUiReport(site, context, profile.bankAccounts, profile.companyName, signal)
      .catch(() => undefined)
    if (enrichedBanks?.length) profile.bankAccounts = enrichedBanks
  } else if (!profile.bankAccounts?.length && await isRealDomFrame(frame)) {
    emitActivity(signal, {
      detail: '基本信息未登记存款账户，跳过银行账户报告查询，继续完成同步…',
      status: 'active',
      actionKind: 'extract',
      scanning: false,
    })
  }

  emitActivity(signal, {
    detail: '已完整读取企业、税务与账户信息，已同步至建档表单待核对',
    status: 'done',
    actionKind: 'extract',
    scanning: false,
    capturedFields: capturedFieldsFromProfile(profile),
  })
  return profile
}

async function readBankReportSurface(site: TaxPortal, page: Page): Promise<{
  readonly tables: string[][][]
  readonly cards: string[]
  readonly bodyText: string
  readonly hasEmptyMarker: boolean
}> {
  const tables: string[][][] = []
  const cards: string[] = []
  const seenCardText = new Set<string>()
  const bodyParts: string[] = []
  let hasEmptyMarker = false

  for (const frame of page.frames()) {
    if (!officialUrl(site, frame.url(), false)) continue
    const data = await frame.evaluate(() => {
      if (typeof document === 'undefined' || !document.body) return null
      const isVisible = (element: HTMLElement) =>
        element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
      const textOf = (element?: Element | null) => element instanceof HTMLElement && isVisible(element) ? element.innerText.trim() : ''
      const bodyText = document.body.innerText.trim().replace(/\n{3,}/g, '\n\n').slice(0, 10_000)

      // 1. 提取所有可见表格（不限制税费种表头）
      const readRows = (rows: HTMLCollectionOf<HTMLTableRowElement>) =>
        Array.from(rows).filter(isVisible).slice(0, 101).map(row => Array.from(row.cells).map(cell => textOf(cell).slice(0, 180)))
      const frameTables: string[][][] = []
      for (const table of Array.from(document.querySelectorAll('table')).filter(isVisible)) {
        const matrix = readRows(table.rows)
        if (matrix.length >= 2) frameTables.push(matrix)
      }
      for (const wrapper of Array.from(document.querySelectorAll('.el-table, .ant-table-container, .t-table'))) {
        const header = wrapper.querySelector<HTMLTableSectionElement>('.el-table__header-wrapper thead, .ant-table-header thead, .t-table__header thead')
        const body = wrapper.querySelector<HTMLTableSectionElement>('.el-table__body-wrapper tbody, .ant-table-body tbody, .t-table__body tbody')
        if (header && body) {
          const matrix = [...readRows(header.rows), ...readRows(body.rows)]
          if (matrix.length >= 2) frameTables.push(matrix)
        }
      }

      // 2. 提取单账户卡片容器（从脱敏账号/账号叶子向上找最外层单卡，避免跨卡串联或混入「新增账户」）
      const accountPattern = /(?:[*＊•·]\s*){3,}[\d\s]{3,8}|(?:银行账号|存款账号|账号)\s*[:：]?\s*\d{6,34}\b/
      const accountGlobal = /(?:[*＊•·]\s*){3,}[\d\s]{3,8}/g
      const anchors: HTMLElement[] = []
      for (const el of Array.from(document.querySelectorAll('span,div,p,td,dd,li,strong,b'))) {
        if (!(el instanceof HTMLElement) || !isVisible(el)) continue
        const t = el.innerText.trim()
        if (!t || t.length > 80 || !accountPattern.test(t)) continue
        const childHas = Array.from(el.children).some(ch => ch instanceof HTMLElement && accountPattern.test(ch.innerText.trim()))
        if (!childHas) anchors.push(el)
      }
      const cardEls = new Set<HTMLElement>()
      for (const anchor of anchors) {
        let best: HTMLElement = anchor
        let cur: HTMLElement | null = anchor.parentElement
        for (let depth = 0; depth < 7 && cur && cur !== document.body; depth++, cur = cur.parentElement) {
          if (!isVisible(cur)) break
          const ct = cur.innerText.trim()
          if (!ct || ct.length > 520) break
          if (/新增账户|新增境外收款银行账户/.test(ct)) break
          const maskedMatches = ct.match(accountGlobal)
          if (maskedMatches && maskedMatches.length > 1) break
          best = cur
        }
        cardEls.add(best)
      }
      const frameCards: string[] = []
      for (const card of cardEls) {
        const cardText = card.innerText.trim()
        if (!cardText) continue
        const imgLabels: string[] = []
        for (const img of Array.from(card.querySelectorAll('img'))) {
          const alt = (img.getAttribute('alt') || img.getAttribute('title') || '').trim()
          if (alt && /银行|信用社|农商行/.test(alt) && !cardText.includes(alt) && !imgLabels.includes(alt)) {
            imgLabels.push(alt)
          }
        }
        frameCards.push(imgLabels.length ? `${imgLabels.join('\n')}\n${cardText}` : cardText)
      }

      const hasEmptyMarker = /新增账户|暂无数据|没有数据/.test(bodyText)
      return { tables: frameTables, cards: frameCards, bodyText, hasEmptyMarker }
    }).catch(() => null)
    if (!data) continue
    tables.push(...data.tables)
    for (const c of data.cards) {
      if (!seenCardText.has(c)) {
        seenCardText.add(c)
        cards.push(c)
      }
    }
    if (data.bodyText) bodyParts.push(data.bodyText)
    if (data.hasEmptyMarker) hasEmptyMarker = true
  }
  return { tables, cards, bodyText: bodyParts.join('\n\n').slice(0, 12_000), hasEmptyMarker }
}

/**
 * 纯界面只读导航至「存款账户账号报告」（/xxbg/view/ztxxbg/ckzhzhbg）：
 * - 优先复用已打开的报告页；否则在 /loginb/ 首页按「我要办税 → 综合信息报告 → 存款账户账号报告」或首页搜索框进入；
 * - 严格遵守只读红线：绝不点新增/修改/变更/删除/保存/提交，只读页面展示内容并顺手保存第 5 张保底截图；
 * - 任何异常或超时静默返回，绝不阻塞主建档流程。
 */
async function enrichBankAccountsViaUiReport(
  site: TaxPortal,
  context: BrowserContext,
  existing: readonly TaxBankAccount[],
  companyName: string,
  signal: AbortSignal,
): Promise<TaxBankAccount[] | undefined> {
  signal.throwIfAborted()
  const isBankReportPage = (p: Page) => {
    if (p.isClosed()) return false
    const u = officialUrl(site, p.url(), false)
    return Boolean(u && u.pathname.replace(/\/$/, '') === BANK_REPORT_PATH)
  }
  const findBankPage = () => context.pages().reverse().find(isBankReportPage)
  let bankPage = findBankPage()

  if (!bankPage) {
    const portalHome = context.pages().find(p => {
      if (p.isClosed()) return false
      const u = officialUrl(site, p.url(), false)
      return Boolean(u && /^\/loginb(?:\/|$)/i.test(u.pathname))
    })
    if (!portalHome) return undefined
    emitPage(signal, portalHome)
    emitActivity(signal, {
      detail: '检测到已登记存款账户，正在通过纯界面只读前往「存款账户账号报告」补齐开户行…',
      status: 'active',
      actionKind: 'navigate',
      scanning: true,
    })
    let clickedEntry = await clickQueryLabel(site, portalHome, BANK_REPORT_LABEL, signal)
    if (!clickedEntry) {
      if (!await clickQueryLabel(site, portalHome, '综合信息报告', signal)) {
        if (await clickQueryLabel(site, portalHome, '我要办税', signal)) {
          await pause(750, undefined, { signal }).catch(() => {})
          await clickQueryLabel(site, portalHome, '综合信息报告', signal)
        }
      }
      await pause(850, undefined, { signal }).catch(() => {})
      clickedEntry = await clickQueryLabel(site, portalHome, BANK_REPORT_LABEL, signal)
    }
    if (!clickedEntry) {
      // 首页搜索框兜底（纯界面操作，严格不碰内部接口）
      const searchBox = portalHome.locator('input[placeholder*="关键词"], input[placeholder*="搜索"]').filter({ visible: true })
      const count = await searchBox.count().catch(() => 0)
      if (count >= 1 && typeof searchBox.first === 'function') {
        const input = searchBox.first()
        const cursor = await cursorForLocator(input, '搜索「存款账户账号报告」', 'click')
        emitActivity(signal, {
          detail: '正在首页搜索「存款账户账号报告」只读入口…',
          status: 'active',
          actionKind: 'click',
          ...(cursor ? { cursor } : {}),
        })
        await dwellForCursor(cursor, signal)
        await input.click({ timeout: 3000 }).catch(() => {})
        await input.fill(BANK_REPORT_LABEL, { timeout: 3000 }).catch(() => {})
        await pause(1_200, undefined, { signal }).catch(() => {})
        clickedEntry = await clickQueryLabel(site, portalHome, BANK_REPORT_LABEL, signal)
      }
    }
    if (!clickedEntry) return undefined
    bankPage = await waitFor(async () => findBankPage(), signal, PORTAL_BANK_REPORT_TIMEOUT, 400)
  }

  if (!bankPage || bankPage.isClosed() || !officialUrl(site, bankPage.url(), false)) return undefined
  emitPage(signal, bankPage)
  const mainFrame = bankPage.mainFrame()
  await waitForFrameSettle(mainFrame, signal, { minWaitMs: 650, maxWaitMs: 12_000 })

  // 等待异步加载的银行账户卡片/表格真正渲染出内容（静态模板「新增账户」常先于 XHR 账户卡片出现）
  let surface = await readBankReportSurface(site, bankPage)
  const waitStart = Date.now()
  let emptySeenAt = surface.hasEmptyMarker ? waitStart : 0
  while (!surface.cards.length && !surface.tables.length && Date.now() - waitStart < 6_000) {
    if (emptySeenAt && Date.now() - emptySeenAt >= 2_800) break
    await pause(300, undefined, { signal }).catch(() => {})
    signal.throwIfAborted()
    surface = await readBankReportSurface(site, bankPage)
    if (surface.hasEmptyMarker && !emptySeenAt) emptySeenAt = Date.now()
  }

  const snapData = await capture(site, mainFrame, signal)
  const combinedTables = surface.tables.length ? surface.tables : (snapData?.tables ?? [])
  const snapshotText = surface.cards.length
    ? `${surface.cards.map((c, idx) => `【银行账户卡片 ${idx + 1}】\n${c}`).join('\n\n')}\n\n${surface.bodyText}`.slice(0, 10_000)
    : surface.bodyText
  const bankUrl = officialUrl(site, bankPage.url(), false)
  if (bankUrl) {
    emitObservation(signal, {
      url: bankUrl.origin + bankUrl.pathname,
      headings: [BANK_REPORT_LABEL],
      labels: [`bankCards:${surface.cards.length}`, `bankTables:${combinedTables.length}`],
      tableHeaders: [],
    })
  }
  await snapTabScreenshot(site, bankPage, 'bank', BANK_REPORT_LABEL, snapshotText, signal)
  const enriched = parseBankAccountsFromReport(
    {
      facts: snapData?.facts ?? [],
      tables: combinedTables,
      cards: surface.cards,
      bodyText: surface.bodyText,
    },
    existing,
    companyName,
  )
  const withBranch = enriched.filter(a => Boolean(a.bank)).length
  emitActivity(signal, {
    detail: withBranch > 0
      ? `已从「存款账户账号报告」只读补齐 ${withBranch} 个账户开户行，并保存保底截图`
      : '已查看「存款账户账号报告」并保存保底截图，未披露的开户行可由您在银行卡补填或跳过',
    status: 'active',
    actionKind: 'extract',
    scanning: false,
  })
  return enriched
}

export interface OfficialPortalAiContext {
  readonly sourceUrl: string
  readonly text: string
  readonly screenshotBase64?: string
  readonly tabScreenshots?: readonly { readonly tabKey: TaxTabKey; readonly title: string; readonly bytes: Buffer }[]
}

/**
 * 开放式官方页面可读内容抓取（仅限通过官方域名白名单校验的页面），供宿主大模型兜底读屏使用。
 * 会自动尝试翻看可见的「税费种认定」「资格信息查询」「核定征收信息」页签，并同步截取各页签保底截图。
 */
export async function captureOfficialPortalForAi(
  site: TaxPortal,
  page: Page,
  signal: AbortSignal,
): Promise<OfficialPortalAiContext | undefined> {
  signal.throwIfAborted()
  const context = typeof page.context === 'function' ? page.context() : undefined
  const findOfficial = () => {
    const pages = context && typeof context.pages === 'function'
      ? [...new Set([...context.pages().reverse(), page])]
      : [page]
    const valid = pages.filter(candidate => !candidate.isClosed() && officialUrl(site, candidate.url(), false))
    // 优先选择新弹出的查询详情页（如 /szzh/zhcx/nsrxxcx），而非旧的首页（如 /loginb/）
    return valid.find(candidate => !/\/loginb?\/?$/.test(new URL(candidate.url()).pathname)) ?? valid[0]
  }
  // 如果当前正处于 tpass SSO 跳转期，先耐心等到官方业务页落地
  const official = await waitFor(async () => {
    const candidate = findOfficial()
    if (!candidate) return undefined
    const anyLoading = (await Promise.all(candidate.frames().map(f =>
      officialUrl(site, f.url(), false) ? isFrameLoading(f) : Promise.resolve(false)))).some(Boolean)
    if (anyLoading) return undefined
    return candidate
  }, signal, 25_000, 400) ?? findOfficial()
  if (!official) return undefined
  const parsedUrl = officialUrl(site, official.url(), false)
  if (!parsedUrl) return undefined

  const readVisibleText = async (target: Page): Promise<string> => {
    const parts: string[] = []
    for (const frame of target.frames()) {
      if (!officialUrl(site, frame.url(), false)) continue
      const snippet = await readFrameBodyText(frame)
      if (snippet && snippet.length >= 20) parts.push(snippet)
    }
    return parts.join('\n---\n').slice(0, 10_000)
  }

  const sections: string[] = []
  const tabScreenshots: { tabKey: TaxTabKey; title: string; bytes: Buffer }[] = []
  const firstText = await readVisibleText(official)
  if (firstText) sections.push(`【当前官方页面（基础信息）】\n${firstText}`)

  let screenshotBase64: string | undefined
  const basicShot = await snapTabScreenshot(site, official, 'basic', '纳税人基本信息', firstText, signal)
  if (basicShot) {
    screenshotBase64 = basicShot.toString('base64')
    tabScreenshots.push({ tabKey: 'basic', title: '纳税人基本信息', bytes: basicShot })
  }

  // 依次完整翻看「税费种认定」「资格信息查询」「核定征收信息」，每次都等 loading 转圈彻底消失再读并截保底图
  const extraTabs: readonly { key: TaxTabKey; pattern: RegExp; title: string; clickQueryIfEmpty?: boolean }[] = [
    { key: 'tax', pattern: TAX_TAB_PATTERN, title: '税费种认定信息', clickQueryIfEmpty: true },
    { key: 'qualification', pattern: QUAL_TAB_PATTERN, title: '资格信息查询', clickQueryIfEmpty: true },
    { key: 'income', pattern: INCOME_TAB_PATTERN, title: '核定征收信息', clickQueryIfEmpty: true },
  ]
  for (const spec of extraTabs) {
    for (const frame of official.frames()) {
      if (!officialUrl(site, frame.url(), false)) continue
      const opened = await clickVisibleTabByPattern(
        site, frame, spec.pattern, `查看「${spec.title}」`, `正在等待「${spec.title}」加载并阅读…`, signal,
      )
      if (!opened) continue
      let tabText = await readVisibleText(official)
      if (spec.clickQueryIfEmpty && /共\s*0\s*项数据|暂无数据/.test(tabText)) {
        if (await clickSearchButtonIfEmpty(site, frame, signal)) {
          tabText = await readVisibleText(official)
        }
      }
      const tabShot = await snapTabScreenshot(site, official, spec.key, spec.title, tabText, signal)
      if (tabShot) tabScreenshots.push({ tabKey: spec.key, title: spec.title, bytes: tabShot })
      if (tabText && tabText !== firstText) {
        sections.push(`【${spec.title}】\n${tabText.slice(0, 6_000)}`)
      }
      break
    }
  }

  const combined = sections.join('\n\n').slice(0, 22_000)
  if (!combined && !screenshotBase64) return undefined
  return {
    sourceUrl: parsedUrl.origin + parsedUrl.pathname,
    text: combined,
    ...(screenshotBase64 ? { screenshotBase64 } : {}),
    ...(tabScreenshots.length ? { tabScreenshots } : {}),
  }
}

/**
 * 对宿主大模型读屏返回的 JSON 结果执行与确定性路径完全一致的安全核验与格式归一化。
 */
export function validateAiTaxProfile(
  site: TaxPortal,
  raw: Record<string, unknown>,
  sourceUrl: string,
  expected: TaxSubject,
  now: Date,
  existingBankAccounts?: readonly TaxBankAccount[],
): TaxProfile {
  const url = officialUrl(site, sourceUrl, false)
  if (!url) throw unrecognized()
  const cleanStr = (v: unknown) => typeof v === 'string' && visibleValue(v) ? v.trim() : undefined
  const companyName = cleanStr(raw.companyName)
  const rawTaxId = cleanStr(raw.taxId)
  const taxId = rawTaxId ? identityId(rawTaxId) : undefined
  if (!companyName || !taxId || !/^[0-9A-Z]{18}$/.test(taxId)) throw unrecognized()
  if ((expected.companyName && normal(companyName) !== normal(expected.companyName)) ||
      (expected.taxId && taxId !== identityId(expected.taxId))) {
    throw new TaxPortalError('TAX_IDENTITY_MISMATCH', '税务局当前企业与建档企业不一致。请切换到对应企业后重试。')
  }
  const authority = cleanStr(raw.authority)
  if (!authority || !site.acceptsAuthority(authority) || !/(?:税务局|税务分局|税务所|税务机关)/.test(authority)) {
    throw new TaxPortalError('TAX_AUTHORITY_UNVERIFIED', `无法核对${site.name}主管税务机关，请核对当前企业的税务地区或上传官方资料。`)
  }
  const obligations: Obligation[] = []
  if (Array.isArray(raw.obligations)) {
    for (const item of raw.obligations) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const rec = item as Record<string, unknown>
      const taxItem = cleanStr(rec.taxItem)
      if (!taxItem || /^(暂无数据|没有数据|无数据)$/.test(taxItem)) continue
      const entry: Obligation = { taxItem }
      const taxCategory = cleanStr(rec.taxCategory)
      const filingCycle = cleanStr(rec.filingCycle)
      const effectiveFrom = cleanStr(rec.effectiveFrom)
      const effectiveTo = cleanStr(rec.effectiveTo)
      if (taxCategory) entry.taxCategory = taxCategory
      if (filingCycle) entry.filingCycle = filingCycle
      if (effectiveFrom) entry.effectiveFrom = effectiveFrom
      if (effectiveTo) entry.effectiveTo = effectiveTo
      obligations.push(entry)
    }
  }
  const profile: TaxProfile = {
    companyName,
    taxId,
    authority,
    obligations,
    obligationCoverage: 'visible_page',
    observedAt: now.toISOString(),
    sourceUrl: url.origin + url.pathname,
  }
  const rawEst = cleanStr(raw.establishedOn)
  if (rawEst) {
    const date = rawEst.normalize('NFKC').replace(/\s/g, '').match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
    if (date) {
      const establishedOn = `${date[1]}-${date[2]!.padStart(2, '0')}-${date[3]!.padStart(2, '0')}`
      if (isCalendarDate(establishedOn)) profile.establishedOn = establishedOn
    }
  }
  for (const key of ['registrationStatus', 'registrationDate', 'taxpayerStatus', 'taxpayerQualification', 'incomeMethod', 'accountingSystem'] as const) {
    const value = cleanStr(raw[key])
    if (value) profile[key] = value
  }
  const bankAccounts: TaxBankAccount[] = []
  const byNumber = new Map<string, TaxBankAccount>()
  const tailHints: { tail: string; bank?: string; holder?: string; openedOn?: string; currency?: string }[] = []
  const upsertFull = (digits: string, bank?: string, holder?: string, openedOn?: string, currency?: string) => {
    const prev = byNumber.get(digits)
    if (prev) {
      const mergedBank = prev.bank ?? bank
      const mergedHolder = prev.holder ?? holder
      const mergedOpened = prev.openedOn ?? openedOn
      const mergedCurr = prev.currency ?? currency
      const updated: TaxBankAccount = {
        number: digits,
        ...(mergedBank ? { bank: mergedBank } : {}),
        ...(mergedHolder ? { holder: mergedHolder } : {}),
        ...(mergedCurr ? { currency: mergedCurr } : {}),
        ...(mergedOpened ? { openedOn: mergedOpened } : {}),
      }
      byNumber.set(digits, updated)
      const idx = bankAccounts.findIndex(a => a.number === digits)
      if (idx >= 0) bankAccounts[idx] = updated
      return
    }
    const created: TaxBankAccount = {
      number: digits,
      ...(bank ? { bank } : {}),
      ...(holder ? { holder } : {}),
      ...(currency ? { currency } : {}),
      ...(openedOn ? { openedOn } : {}),
    }
    byNumber.set(digits, created)
    bankAccounts.push(created)
  }
  const pushBank = (rawNum: unknown, rawBank?: unknown, rawHolder?: unknown, rawOpened?: unknown, rawCurrency?: unknown) => {
    if (typeof rawNum !== 'string') return
    const bankStr = cleanStr(rawBank)
    const bank = composeBankName(undefined, bankStr) ?? cleanBankBranchName(bankStr)
    const explicitHolder = cleanStr(rawHolder)
    const holder = explicitHolder ?? companyName
    const openedOn = normalizeCalendarDate(cleanStr(rawOpened))
    const currency = normalizeCurrencyCode(cleanStr(rawCurrency))
    const idInfo = extractMaskedOrFullTail(rawNum)
    if (idInfo.digits) {
      upsertFull(idInfo.digits, bank, holder, openedOn, currency)
      return
    }
    // 兼容 AI 从「存款账户账号报告」卡片返回的脱敏尾号（如 "**** **** ***1 234" 或 "1234"）
    const tail = idInfo.tail ?? (/^\d{4}$/.test(rawNum.trim()) ? rawNum.trim() : undefined)
    if (tail && (bank || openedOn || currency)) {
      tailHints.push({
        tail,
        ...(bank ? { bank } : {}),
        ...(explicitHolder ? { holder: explicitHolder } : {}),
        ...(openedOn ? { openedOn } : {}),
        ...(currency ? { currency } : {}),
      })
    }
  }
  if (Array.isArray(raw.bankAccounts)) {
    for (const item of raw.bankAccounts) {
      if (typeof item === 'string') pushBank(item)
      else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>
        pushBank(rec.number ?? rec.account, rec.bank, rec.holder, rec.openedOn, rec.currency)
      }
    }
  } else if (typeof raw.depositAccount === 'string') {
    for (const part of raw.depositAccount.split(/[,，;；、\s]+/)) pushBank(part)
  }
  for (const hint of tailHints) {
    const matchInCurrent = bankAccounts.find(a => a.number.slice(-4) === hint.tail)
    if (matchInCurrent) {
      upsertFull(matchInCurrent.number, hint.bank, hint.holder, hint.openedOn, hint.currency)
      continue
    }
    const matchInExisting = existingBankAccounts?.find(a => a.number.slice(-4) === hint.tail)
    if (matchInExisting) {
      upsertFull(
        matchInExisting.number,
        hint.bank ?? matchInExisting.bank,
        hint.holder ?? matchInExisting.holder ?? companyName,
        hint.openedOn ?? matchInExisting.openedOn,
        hint.currency ?? matchInExisting.currency,
      )
    }
  }
  if (bankAccounts.length) profile.bankAccounts = bankAccounts
  return profile
}

const SAFE_FILING_CHECKLIST_NAV_LABELS = new Set([
  '我要查询',
  '申报信息查询',
  '已申报查询',
  '办税进度及结果信息查询',
  '我的待办',
  '我的提醒',
  '本期应申报',
])

const FILING_CHECKLIST_FORBIDDEN_CLICK = /(?:填写申报表|我要申报|立即申报|去申报|确认申报|提交申报|确认提交|缴款|扣款|作废|更正申报|删除|注销|签协议|签署|退税申请)/

/**
 * 严格校验「本期应申报」只读核对允许点击的菜单/页签文案：
 * 仅放行显式白名单内的纯查询/待办展示入口，绝不触碰任何填写、申报、提交、缴款或更正按钮。
 */
export function isSafeFilingChecklistNavLabel(label: string | undefined | null): boolean {
  if (!label) return false
  const cleaned = label.normalize('NFKC').replace(/\s+/g, '').trim()
  if (!cleaned || FILING_CHECKLIST_FORBIDDEN_CLICK.test(cleaned)) return false
  return SAFE_FILING_CHECKLIST_NAV_LABELS.has(cleaned)
}

function inferChecklistTaxKind(taxItem: string): TaxFilingKind | undefined {
  const flat = taxItem.replace(/\s+/g, '')
  if (/增值税/.test(flat)) return 'vat'
  if (/企业所得税.*(?:年度|汇算)/.test(flat)) return 'income-annual'
  if (/企业所得税/.test(flat)) return 'income-prepayment'
  if (/个人所得税/.test(flat)) return 'payroll-withholding'
  return undefined
}

function normalizeChecklistPeriod(raw: string): string | undefined {
  const joined = raw.normalize('NFKC').replace(/\s+/g, '')
  const qCn = /(20\d{2})年第?([1-4])季/.exec(joined)
  if (qCn) return `${qCn[1]}-Q${qCn[2]}`
  const qEn = /(20\d{2})-?Q([1-4])/i.exec(joined)
  if (qEn) return `${qEn[1]}-Q${qEn[2]}`
  const range = /(20\d{2})[-/.年](1[0-2]|0?[1-9])[-/.月]0?1日?(?:至|~|到|-)(20\d{2})[-/.年](1[0-2]|0?[1-9])/.exec(joined)
  if (range) {
    const startM = Number(range[2])
    const endM = Number(range[4])
    if (range[1] === range[3] && endM - startM === 2 && startM % 3 === 1) {
      return `${range[1]}-Q${Math.floor(endM / 3)}`
    }
    if (range[1] === range[3] && startM === 1 && endM === 12) return range[1]
    return `${range[1]}-${String(startM).padStart(2, '0')}`
  }
  const ym = /(20\d{2})[-/.年](1[0-2]|0?[1-9])(?:月)?/.exec(joined)
  if (ym) return `${ym[1]}-${String(Number(ym[2])).padStart(2, '0')}`
  return undefined
}

function classifyChecklistStatus(raw: string): OfficialFilingStatus {
  const flat = raw.replace(/\s+/g, '')
  if (/(?:已申报|申报成功|已受理|已完税|已完成|已报送)/.test(flat)) return 'filed'
  if (/(?:逾期未申报|已逾期|逾期未报|逾期)/.test(flat)) return 'overdue'
  if (/(?:未申报|待申报|应申报|未填写|未提交|待办理)/.test(flat)) return 'unfiled'
  return 'unknown'
}

export interface OfficialFilingChecklistInput {
  readonly url: string
  readonly text: string
  readonly tables?: readonly (readonly (readonly string[])[])[]
  readonly companyName?: string
  readonly taxId?: string
}

/**
 * 纯函数解析官方电子税务局页面中的「本期应申报 / 申报状态」清单（只读、零副作用，可脱离浏览器单测）。
 * 如页面明确出现与当前建档不一致的企业名称或税号，立即抛出 TAX_IDENTITY_MISMATCH。
 */
export function parseOfficialFilingChecklist(
  site: TaxPortal,
  input: OfficialFilingChecklistInput,
  expected: TaxSubject,
  now: Date = new Date(),
): OfficialFilingCheckSnapshot {
  const parsedUrl = officialUrl(site, input.url, false)
  if (!parsedUrl) {
    throw new TaxPortalError('TAX_QUERY_UNRECOGNIZED', `当前页面不在${site.name}电子税务局官方域名内，无法核对申报状态。`)
  }
  const pageText = input.text.normalize('NFKC')
  const detectedName = input.companyName?.trim()
    || /(?:纳税人名称|企业名称)\s*[:：]\s*([^\n\r]{2,60}(?:有限公司|有限责任公司|股份有限公司|事务所|中心|工作室|经营部))/.exec(pageText)?.[1]?.trim()
  const detectedTaxIdRaw = input.taxId?.trim()
    || /(?:统一社会信用代码|纳税人识别号)\s*[:：]\s*([0-9A-Za-z]{15,20})/.exec(pageText)?.[1]?.trim()
  const detectedTaxId = detectedTaxIdRaw ? identityId(detectedTaxIdRaw) : undefined

  if ((detectedName && expected.companyName && normal(detectedName) !== normal(expected.companyName)) ||
      (detectedTaxId && expected.taxId && detectedTaxId !== identityId(expected.taxId))) {
    throw new TaxPortalError('TAX_IDENTITY_MISMATCH', '电子税务局当前登录企业与本机账本不一致，请先切换为对应企业后再核对。')
  }

  const items: OfficialFilingCheckItem[] = []
  const seen = new Set<string>()
  const pushItem = (item: OfficialFilingCheckItem) => {
    const key = `${item.taxItem}|${item.periodKey ?? ''}|${item.officialStatus}`
    if (seen.has(key)) return
    seen.add(key)
    items.push(item)
  }

  const TAX_ITEM_RE = /(增值税(?:及附加税费)?|企业所得税(?:季度预缴|年度纳税申报|汇算清缴)?|个人所得税|城市维护建设税|教育费附加|地方教育附加|印花税|房产税|城镇土地使用税|残疾人就业保障金|水利建设基金)/

  for (const table of input.tables ?? []) {
    if (table.length < 2) continue
    const headers = table[0]!.map((c) => normal(c))
    const taxCol = headers.findIndex((h) => /(?:征收项目|税种|申报表|申报项目|税费种)/.test(h))
    const periodCol = headers.findIndex((h) => /(?:税款所属期|所属期|属期)/.test(h))
    const dueCol = headers.findIndex((h) => /(?:申报期限|截止日期|限缴日期|申报截止)/.test(h))
    const statusCol = headers.findIndex((h) => /(?:申报状态|办理状态|状态)/.test(h))
    if (taxCol < 0 && statusCol < 0) continue
    for (const row of table.slice(1)) {
      const joinedRow = row.join(' ')
      if (!joinedRow.trim() || /^(?:暂无数据|没有数据|无数据)$/.test(joinedRow.trim())) continue
      const rawTax = (taxCol >= 0 ? row[taxCol] : undefined)?.trim() || TAX_ITEM_RE.exec(joinedRow)?.[1]
      if (!rawTax) continue
      const periodText = periodCol >= 0 ? (row[periodCol] ?? '') : joinedRow
      const periodKey = normalizeChecklistPeriod(periodText)
      const dueText = dueCol >= 0 ? (row[dueCol] ?? '') : joinedRow
      const dueMatch = /(20\d{2})[-/.年](1[0-2]|0?[1-9])[-/.月](3[01]|[12]\d|0?[1-9])/.exec(dueText)
      const dueDate = dueMatch ? `${dueMatch[1]}-${dueMatch[2]!.padStart(2, '0')}-${dueMatch[3]!.padStart(2, '0')}` : undefined
      const rawStatus = (statusCol >= 0 ? row[statusCol] : undefined)?.trim()
        || /(已申报|申报成功|已受理|已完税|逾期未申报|已逾期|未申报|待申报|应申报)/.exec(joinedRow)?.[1]
      const officialStatus = classifyChecklistStatus(rawStatus ?? joinedRow)
      const taxKind = inferChecklistTaxKind(rawTax)
      pushItem({
        taxItem: rawTax,
        ...(taxKind ? { taxKind } : {}),
        ...(periodKey ? { periodKey } : {}),
        ...(dueDate ? { dueDate } : {}),
        officialStatus,
        ...(rawStatus ? { rawStatus } : {}),
      })
    }
  }

  if (items.length === 0) {
    for (const line of pageText.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.length > 220) continue
      const taxMatch = TAX_ITEM_RE.exec(trimmed)
      if (!taxMatch) continue
      const statusMatch = /(已申报|申报成功|已受理|已完税|逾期未申报|已逾期|未申报|待申报|应申报)/.exec(trimmed)
      if (!statusMatch) continue
      const rawTax = taxMatch[1]!
      const periodKey = normalizeChecklistPeriod(trimmed)
      const dueMatch = /(?:截止|期限)[^\d]{0,6}(20\d{2})[-/.年](1[0-2]|0?[1-9])[-/.月](3[01]|[12]\d|0?[1-9])/.exec(trimmed)
      const dueDate = dueMatch ? `${dueMatch[1]}-${dueMatch[2]!.padStart(2, '0')}-${dueMatch[3]!.padStart(2, '0')}` : undefined
      const taxKind = inferChecklistTaxKind(rawTax)
      pushItem({
        taxItem: rawTax,
        ...(taxKind ? { taxKind } : {}),
        ...(periodKey ? { periodKey } : {}),
        ...(dueDate ? { dueDate } : {}),
        officialStatus: classifyChecklistStatus(statusMatch[1]!),
        rawStatus: statusMatch[1]!,
      })
    }
  }

  const filedCount = items.filter((i) => i.officialStatus === 'filed').length
  const unfiledCount = items.filter((i) => i.officialStatus === 'unfiled').length
  const overdueCount = items.filter((i) => i.officialStatus === 'overdue').length
  const summary = items.length > 0
    ? `官方页面共核对 ${items.length} 项：已申报 ${filedCount} 项、未申报 ${unfiledCount} 项${overdueCount > 0 ? `、逾期 ${overdueCount} 项` : ''}。`
    : '已进入官方电子税务局，当前页未直接显示「本期应申报」列表；可点「人工接管」切到「申报信息查询 / 本期应申报」页后点「重新读取」。'

  return {
    checkedAt: now.toISOString(),
    region: `${site.name}电子税务局`,
    sourceUrl: parsedUrl.origin + parsedUrl.pathname,
    companyName: detectedName || expected.companyName || '',
    ...(detectedTaxId || expected.taxId ? { taxId: detectedTaxId ?? identityId(expected.taxId!) } : {}),
    items,
    summary,
  }
}

/**
 * 纯 UI 只读抓取官方电子税务局「本期应申报 / 申报信息查询」状态：
 * - 严守只读安全红线：仅点白名单纯查询菜单，绝不点击填写申报表、提交、申报或缴款按钮；
 * - 同步受网络层 `isBlockedTaxRequest` 保护（阻断 PUT/DELETE/PATCH 与业务写路径 POST）。
 */
export async function readTaxFilingChecklist(
  site: TaxPortal,
  page: Page,
  expected: TaxSubject,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<OfficialFilingCheckSnapshot> {
  signal.throwIfAborted()
  if (!officialUrl(site, page.url(), false)) {
    throw new TaxPortalError('TAX_LOGIN_PENDING', '尚未进入企业业务门户，请先扫码登录并选择企业。')
  }

  const scrapeCurrent = async (): Promise<OfficialFilingCheckSnapshot> => {
    const tables: string[][][] = []
    const textParts: string[] = []
    let activeUrl = page.url()
    for (const frame of page.frames()) {
      signal.throwIfAborted()
      if (!officialUrl(site, frame.url(), false)) continue
      const extracted = await frame.evaluate(() => {
        const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
        const isVis = (el: Element) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0
        }
        const readRows = (rows: HTMLCollectionOf<HTMLTableRowElement>) =>
          Array.from(rows).filter(isVis).slice(0, 120).map(r => Array.from(r.cells).map(c => clean(c.textContent).slice(0, 140)))
        const matrices: string[][][] = []
        for (const t of Array.from(document.querySelectorAll('table')).filter(isVis)) {
          const rows = readRows(t.rows)
          if (rows.length >= 2) matrices.push(rows)
        }
        for (const w of Array.from(document.querySelectorAll('.el-table, .ant-table-container, .t-table'))) {
          const h = w.querySelector<HTMLTableSectionElement>('.el-table__header-wrapper thead, .ant-table-header thead, .t-table__header thead')
          const b = w.querySelector<HTMLTableSectionElement>('.el-table__body-wrapper tbody, .ant-table-body tbody, .t-table__body tbody')
          if (h && b) {
            const rows = [...readRows(h.rows), ...readRows(b.rows)]
            if (rows.length >= 2) matrices.push(rows)
          }
        }
        const bodyText = (document.body?.innerText ?? '').slice(0, 14_000)
        return { url: location.origin + location.pathname, tables: matrices, text: bodyText }
      }).catch(() => undefined)
      if (!extracted) continue
      if (extracted.tables.length) {
        tables.push(...extracted.tables)
        activeUrl = extracted.url
      }
      if (extracted.text) textParts.push(extracted.text)
    }
    return parseOfficialFilingChecklist(site, { url: activeUrl, text: textParts.join('\n'), tables }, expected, now)
  }

  emitActivity(signal, { detail: '正在只读检查当前官方页面中的「本期应申报」状态…', status: 'active', actionKind: 'scan', scanning: true })
  let snapshot = await scrapeCurrent()
  if (snapshot.items.length > 0) return snapshot

  // 仅尝试白名单内的纯查询/待办展示入口，绝不碰任何申报填写/提交/缴款按钮
  const navOrder = ['我的待办', '我要查询', '申报信息查询', '已申报查询', '办税进度及结果信息查询'] as const
  for (const label of navOrder) {
    signal.throwIfAborted()
    if (!isSafeFilingChecklistNavLabel(label)) continue
    let clicked = false
    for (const frame of page.frames()) {
      if (!officialUrl(site, frame.url(), false)) continue
      const loc = frame.getByText(label, { exact: true }).filter({ visible: true }).first()
      if ((await loc.count().catch(() => 0)) === 0) continue
      const text = await loc.innerText().catch(() => '')
      if (!isSafeFilingChecklistNavLabel(text)) continue
      const cursor = await cursorForLocator(loc, `只读查看「${label}」`, 'click')
      emitActivity(signal, {
        detail: `正在只读打开「${label}」核对申报状态（绝不点击申报或缴款）…`,
        status: 'active',
        actionKind: 'click',
        ...(cursor ? { cursor } : {}),
      })
      await dwellForCursor(cursor, signal)
      await loc.click({ timeout: 8_000 }).catch(() => {})
      clicked = true
      await pause(1200, undefined, { signal })
      break
    }
    if (clicked) {
      snapshot = await scrapeCurrent()
      if (snapshot.items.length > 0) return snapshot
    }
  }
  return snapshot
}
