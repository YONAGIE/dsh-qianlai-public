import { setTimeout as pause } from 'node:timers/promises'

import type { BrowserContext, Frame, Page } from 'playwright-core'

import { isCalendarDate } from './period.js'
import type { TaxPortal } from './tax-portals.js'

const QUERY_TITLES = ['纳税人信息查询', '纳税人信息', '纳税人基本信息', '基础信息']
const QUERY_PATH = ['纳税人信息查询', '一户式查询', '我要查询']
const TAX_TABS = ['税费种认定信息', '税（费）种认定信息', '税(费)种认定信息']
const TAX_TAB_PATTERN = /^税[（(]?费[)）]?种认定(?:信息)?$/
const QUAL_TAB_PATTERN = /^资格信息(?:查询)?$/
const INCOME_TAB_PATTERN = /^核定征收(?:信息)?$/
const PORTAL_HOME_TIMEOUT = 30_000
const PORTAL_LOGIN_BTN_TIMEOUT = 40_000
const PORTAL_QR_READY_TIMEOUT = 45_000
const PORTAL_QUERY_TIMEOUT = 60_000
const PORTAL_TAX_TAB_TIMEOUT = 18_000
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

export type TaxTabKey = 'basic' | 'tax' | 'qualification' | 'income'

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
  // Context-level routing also covers the first request of a login popup.
  await context.route('**/*', async route => {
    const request = route.request()
    if (request.isNavigationRequest() && !officialUrl(site, request.url(), true)) return route.abort('blockedbyclient')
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
      /[0-9A-Z]{15,20}/.test(textVal) || /^[\d\s./-]{4,}$/.test(textVal) || /^(?:京|浙|沪|粤|苏)?ICP备|网站标识码|^[A-Za-z]$/.test(textVal)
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

async function clickQueryLabel(site: TaxPortal, page: Page, label: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!officialUrl(site, page.url(), false)) return false
  for (const frame of page.frames()) {
    if (!officialUrl(site, frame.url(), false)) continue
    const locator = frame.getByText(label, { exact: true }).filter({ visible: true })
    const count = await locator.count().catch(() => 0)
    if (count < 1 || !officialUrl(site, frame.url(), false)) continue
    if (count > 1 && typeof locator.first !== 'function') continue
    const target = count === 1 ? locator : locator.first()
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
  if (!target) return false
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
      if (!tabTarget) continue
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

  // 自动补充检查第 3 页签「资格信息查询」（获取一般纳税人 / 小规模纳税人身份），顺手保存保底截图
  if (await isRealDomFrame(frame)) {
    const openedQual = await clickVisibleTabByPattern(
      site, frame, QUAL_TAB_PATTERN, '查看「资格信息查询」', '正在查看「资格信息查询」核对纳税人身份…', signal,
    )
    if (openedQual) {
      let qualText = await readFrameBodyText(frame)
      if (/共\s*0\s*项数据|暂无数据/.test(qualText) && await clickSearchButtonIfEmpty(site, frame, signal)) {
        qualText = await readFrameBodyText(frame)
      }
      await snapTabScreenshot(site, portal, 'qualification', '资格信息查询', qualText, signal)
      if (!profile.taxpayerQualification) {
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
  }

  // 自动补充检查第 4 页签「核定征收信息」（获取查账征收 / 核定征收），顺手保存保底截图
  if (!profile.incomeMethod) {
    const fromOb = profile.obligations.find(o => /企业所得税/.test(o.taxItem) && /(?:查账|核定)/.test(`${o.taxItem}${o.taxCategory ?? ''}`))
    if (fromOb) {
      profile.incomeMethod = /核定/.test(`${fromOb.taxItem}${fromOb.taxCategory ?? ''}`) ? '核定征收' : '查账征收'
    }
  }
  if (await isRealDomFrame(frame)) {
    const openedIncome = await clickVisibleTabByPattern(
      site, frame, INCOME_TAB_PATTERN, '查看「核定征收信息」', '正在查看「核定征收信息」核对所得税征收方式…', signal,
    )
    if (openedIncome) {
      let incText = await readFrameBodyText(frame)
      if (/共\s*0\s*项数据|暂无数据/.test(incText) && await clickSearchButtonIfEmpty(site, frame, signal)) {
        incText = await readFrameBodyText(frame)
      }
      await snapTabScreenshot(site, portal, 'income', '核定征收信息', incText, signal)
      if (!profile.incomeMethod) {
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

  emitActivity(signal, {
    detail: `已完整读取企业、税务与税费种信息（${profile.obligations.length} 项），已同步至建档表单待核对`,
    status: 'done',
    actionKind: 'extract',
    scanning: false,
    capturedFields: capturedFieldsFromProfile(profile),
  })
  return profile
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
  const seenAcct = new Set<string>()
  const pushBank = (rawNum: unknown, rawBank?: unknown, rawHolder?: unknown, rawOpened?: unknown) => {
    if (typeof rawNum !== 'string') return
    const digits = rawNum.replace(/[^0-9]/g, '')
    if (!/^\d{6,34}$/.test(digits) || seenAcct.has(digits)) return
    seenAcct.add(digits)
    const bank = cleanStr(rawBank)
    const holder = cleanStr(rawHolder) ?? companyName
    const openedOn = cleanStr(rawOpened)
    bankAccounts.push({
      number: digits,
      ...(bank ? { bank } : {}),
      ...(holder ? { holder } : {}),
      ...(openedOn && isCalendarDate(openedOn) ? { openedOn } : {}),
    })
  }
  if (Array.isArray(raw.bankAccounts)) {
    for (const item of raw.bankAccounts) {
      if (typeof item === 'string') pushBank(item)
      else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>
        pushBank(rec.number ?? rec.account, rec.bank, rec.holder, rec.openedOn)
      }
    }
  } else if (typeof raw.depositAccount === 'string') {
    for (const part of raw.depositAccount.split(/[,，;；、\s]+/)) pushBank(part)
  }
  if (bankAccounts.length) profile.bankAccounts = bankAccounts
  return profile
}
