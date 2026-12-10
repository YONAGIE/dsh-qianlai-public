import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { beforeEach, expect, it, vi } from 'vitest'

import { openTaxBrowser } from '../src/tax-browser.js'
import { registerTaxOnboarding, type TaxDraftAccess, type TaxOnboardingAiServices } from '../src/tax-onboarding.js'
import { openTaxPortalLogin, readTaxProfile, TaxPortalError, waitForTaxPortalLogin, type TaxPortalHooks, type TaxProfile } from '../src/tax-portal.js'
import { taxPortalFor } from '../src/tax-portals.js'

const capturedPortalHooks = new WeakMap<AbortSignal, TaxPortalHooks>()
vi.mock('../src/tax-browser.js', () => ({ openTaxBrowser: vi.fn() }))
vi.mock('../src/tax-portal.js', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown> & {
    bindTaxPortalHooks: (signal: AbortSignal, hooks: TaxPortalHooks) => void
  }>()
  return {
    ...actual,
    bindTaxPortalHooks: vi.fn((signal: AbortSignal, hooks: TaxPortalHooks) => {
      capturedPortalHooks.set(signal, hooks)
      actual.bindTaxPortalHooks(signal, hooks)
    }),
    openTaxPortalLogin: vi.fn(),
    readTaxProfile: vi.fn(),
    waitForTaxPortalLogin: vi.fn(),
  }
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(waitForTaxPortalLogin).mockImplementation(() => new Promise(() => {}))
})

function fixture(
  access: TaxDraftAccess,
  draftId = randomUUID(),
  sessionId = 'synthetic-session',
  dshHome = process.cwd(),
  getServices?: () => TaxOnboardingAiServices,
) {
  let route: ((request: Request) => Promise<Response>) | undefined
  const unregister = registerTaxOnboarding({ fetch: { register(definition) {
    route = definition.fetch
    return async () => {}
  } } }, dshHome, access, getServices)
  const id = randomUUID()
  const call = async (action: string, payload = {}, signal?: AbortSignal) => {
    const response = await route!(new Request('http://localhost/api/qianlai/tax-onboarding', {
      method: 'POST', ...(signal ? { signal } : {}),
      body: JSON.stringify({ type: 'client-request', method: 'qianlai/tax-onboarding', rpcId: randomUUID(), payload: { id, action, draftId, sessionId, ...payload } }),
    }))
    return (await response.json() as { result: { ok: boolean; value?: unknown } }).result
  }
  return { call, id, unregister }
}

const beijing = {
  province: '北京市', city: '北京市', companyName: '合成服务企业', taxId: '91110000MA00000000',
}

function deferred<Value>() {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>(done => { resolve = done })
  return { promise, resolve }
}

it.each([
  { province: '浙江省', city: '杭州市', taxId: '91330000MA00000000', authority: '国家税务总局杭州市某区税务局', region: 'zhejiang', prefilled: true },
  { province: '北京市', city: '北京市', taxId: '91110000MA00000000', authority: '国家税务总局北京市某区税务局', region: 'beijing', prefilled: false },
])('$province 在选择企业后自动取数，来源会话确认后才回填', async ({ province, city, taxId, authority, region, prefilled }) => {
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  const login = deferred<Page>()
  const loggedInPage = {} as Page
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)
  const expected = { companyName: '合成服务企业', taxId }
  const initialIdentity = prefilled ? expected : { companyName: '', taxId: '' }
  const target = { province, city, ...initialIdentity }
  const profile: TaxProfile = {
    ...expected, authority, obligations: [{ taxItem: '增值税', filingCycle: '按季' }],
    obligationCoverage: 'visible_page', observedAt: '2026-11-15T08:00:00.000Z',
    sourceUrl: `https://etax.${region}.chinatax.gov.cn:8443/`,
  }
  vi.mocked(readTaxProfile).mockResolvedValue(profile)
  const draftId = randomUUID()
  const sessionId = 'synthetic-session'
  const access = {
    check: vi.fn((target: { draftId: string; sessionId: string }) => target.draftId === draftId && target.sessionId === sessionId
      ? { accepted: true as const }
      : { accepted: false as const, message: '这份建档已变更。' }),
    apply: vi.fn(async () => ({ accepted: true as const })),
  }
  const { call, id, unregister } = fixture(access, draftId, sessionId)
  try {
    expect(await call('start', { province: '浙江省', city: '上海市', ...expected })).toMatchObject({ ok: false })
    expect(await call('start', { province: '浙江省', city: '宁波市', ...expected })).toMatchObject({ ok: false })
    expect(await call('start', { province: '上海市', city: '上海市', ...expected })).toMatchObject({ ok: false })
    expect(await call('start', { ...target, sessionId: 'other-session' })).toMatchObject({ ok: false })
    expect(await call('start', { ...target, draftId: randomUUID() })).toMatchObject({ ok: false })
    expect(openTaxBrowser).not.toHaveBeenCalled()
    expect(await call('start', target)).toMatchObject({ value: { phase: 'opening' } })
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'waiting' } }))
    const site = taxPortalFor(province, city)
    expect(openTaxPortalLogin).toHaveBeenCalledWith(expect.objectContaining({
      loginOrigin: `https://tpass.${region}.chinatax.gov.cn:8443`,
    }), expect.anything(), expect.any(AbortSignal))
    expect(readTaxProfile).not.toHaveBeenCalled()
    login.resolve(loggedInPage)
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'ready', profile } }))
    expect(readTaxProfile).toHaveBeenCalledTimes(1)
    expect(readTaxProfile).toHaveBeenCalledWith(site, loggedInPage, initialIdentity, expect.any(AbortSignal))
    expect(await call('status', { id: randomUUID() })).toMatchObject({ value: { phase: 'idle' } })
    expect(await call('status', { draftId: randomUUID() })).toMatchObject({ value: { phase: 'idle' } })
    expect(await call('submit', { sessionId: 'other-session' })).toMatchObject({ value: { phase: 'idle' } })
    expect(await call('cancel', { sessionId: 'other-session' })).toMatchObject({ value: { phase: 'idle' } })
    expect(await call('cancel', { draftId: randomUUID() })).toMatchObject({ value: { phase: 'idle' } })
    expect(browser.close).not.toHaveBeenCalled()
    expect(access.apply).not.toHaveBeenCalled()
    await call('submit', { profile: { ...profile, taxpayerQualification: '伪造资格' } })
    await call('submit')
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'submitted', sandbox: { connected: true } } }))
    expect(browser.close).not.toHaveBeenCalled()
    expect(access.apply).toHaveBeenCalledTimes(1)
    expect(access.apply).toHaveBeenCalledWith({ sessionId, draftId, ...target }, profile, id, expect.any(AbortSignal))
    expect(await call('cancel')).toMatchObject({ value: { phase: 'idle' } })
    expect(browser.close).toHaveBeenCalledTimes(1)
  } finally {
    unregister()
  }
})

it.each(['cancel', 'abort'])('%s 中断尚未核对完成的扫码，迟到的核对结果不会开启浏览器或关闭新的扫码', async method => {
  const pendingCheck = deferred<{ accepted: true }>()
  const check = vi.fn<TaxDraftAccess['check']>().mockResolvedValue({ accepted: true }).mockReturnValueOnce(pendingCheck.promise)
  const apply = vi.fn<TaxDraftAccess['apply']>()
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  const { call, unregister } = fixture({ check, apply })
  try {
    const request = new AbortController()
    const first = call('start', beijing, request.signal)
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1))
    if (method === 'cancel') expect(await call('cancel')).toMatchObject({ value: { phase: 'idle' } })
    else request.abort()
    expect(check.mock.calls[0]?.[1].aborted).toBe(true)
    expect(openTaxBrowser).not.toHaveBeenCalled()

    const nextId = randomUUID()
    expect(await call('start', { ...beijing, id: nextId })).toMatchObject({ value: { phase: 'opening' } })
    pendingCheck.resolve({ accepted: true })
    expect(await first).toMatchObject({ value: { phase: 'idle' } })
    expect(await call('cancel')).toMatchObject({ value: { phase: 'idle' } })
    expect(await call('status', { id: nextId })).toMatchObject({ value: { phase: 'waiting' } })
    expect(openTaxBrowser).toHaveBeenCalledTimes(1)
    expect(browser.close).not.toHaveBeenCalled()
  } finally { unregister() }
})

it.each(['status', 'start'])('切回手填后的 %s 会关闭旧窗口，迟到的官方结果无法回填', async action => {
  const pendingRead = deferred<TaxProfile>()
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  vi.mocked(readTaxProfile).mockReturnValueOnce(pendingRead.promise)
  const profile: TaxProfile = {
    companyName: beijing.companyName, taxId: beijing.taxId, authority: '国家税务总局北京市某区税务局',
    obligations: [], obligationCoverage: 'visible_page', observedAt: '2026-11-16T08:00:00.000Z',
    sourceUrl: 'https://etax.beijing.chinatax.gov.cn:8443/',
  }
  let manual = false
  const check = vi.fn<TaxDraftAccess['check']>(() => manual
    ? { accepted: false, message: '这份建档已切换为手工填写。' }
    : { accepted: true })
  const apply = vi.fn<TaxDraftAccess['apply']>()
  const { call, unregister } = fixture({ check, apply })
  try {
    await call('start', beijing)
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'waiting' } }))
    expect(await call('read')).toMatchObject({ value: { phase: 'reading' } })
    await vi.waitFor(() => expect(readTaxProfile).toHaveBeenCalledTimes(1))
    const readSignal = vi.mocked(readTaxProfile).mock.calls[0]?.[3]

    manual = true
    expect(await call(action, beijing)).toMatchObject({ value: { phase: 'failed', message: '这份建档已切换为手工填写。' } })
    expect(readSignal?.aborted).toBe(true)
    pendingRead.resolve(profile)
    expect(await call('submit')).toMatchObject({ value: { phase: 'failed' } })
    expect((await call('status')).value).not.toHaveProperty('profile')
    expect(browser.close).toHaveBeenCalledTimes(1)
    expect(apply).not.toHaveBeenCalled()
  } finally { unregister() }
})

it('聊天切换建档方式后，即使原卡片停止轮询也会关闭旧扫码页', async () => {
  vi.useFakeTimers()
  const login = deferred<Page>()
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)
  const isCurrent = vi.fn(() => true)
  const { call, id, unregister } = fixture({ check: () => ({ accepted: true }), isCurrent, apply: vi.fn() })
  try {
    expect(await call('start', beijing)).toMatchObject({ value: { phase: 'opening' } })
    // Simulate a natural-language method change without a browser status RPC.
    isCurrent.mockReturnValue(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isCurrent).toHaveBeenCalledWith(expect.objectContaining(beijing), id)
    expect(browser.close).toHaveBeenCalledTimes(1)
    expect(vi.mocked(waitForTaxPortalLogin).mock.calls[0]?.[2].aborted).toBe(true)
    login.resolve({} as Page)
    await Promise.resolve()
    expect(readTaxProfile).not.toHaveBeenCalled()
    expect(await call('status')).toMatchObject({ value: { phase: 'failed', message: expect.stringContaining('切换') } })
  } finally {
    unregister()
    vi.useRealTimers()
  }
})

it.each(['cancel', 'timeout'])('%s 后停止等待登录，迟到的授权页面无法触发取数', async action => {
  vi.useFakeTimers()
  const login = deferred<Page>()
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)
  const { call, unregister } = fixture({ check: () => ({ accepted: true }), apply: vi.fn() })
  try {
    await call('start', { province: beijing.province, city: beijing.city })
    expect(await call('status')).toMatchObject({ value: { phase: 'waiting' } })
    if (action === 'cancel') {
      expect(await call('cancel')).toMatchObject({ value: { phase: 'idle' } })
    } else {
      await vi.advanceTimersByTimeAsync(15 * 60_000)
      expect(await call('status')).toMatchObject({ value: { phase: 'failed', message: expect.stringContaining('超时') } })
    }
    expect(vi.mocked(waitForTaxPortalLogin).mock.calls[0]?.[2].aborted).toBe(true)
    login.resolve({} as Page)
    await Promise.resolve()
    expect(readTaxProfile).not.toHaveBeenCalled()
    expect(browser.close).toHaveBeenCalledTimes(1)
  } finally {
    unregister()
    vi.useRealTimers()
  }
})

it('官方登录完成后遇到未知查询页面，只在可手动重试时提示重试', async () => {
  const login = deferred<Page>()
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  const profile: TaxProfile = {
    companyName: beijing.companyName, taxId: beijing.taxId, authority: '国家税务总局北京市某区税务局',
    obligations: [], obligationCoverage: 'visible_page', observedAt: '2026-11-16T08:00:00.000Z',
    sourceUrl: 'https://etax.beijing.chinatax.gov.cn:8443/',
  }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)
  vi.mocked(readTaxProfile).mockRejectedValueOnce(new TaxPortalError('TAX_QUERY_UNRECOGNIZED', '合成查询失败'))
    .mockResolvedValueOnce(profile)
  const { call, unregister } = fixture({ check: () => ({ accepted: true }), apply: vi.fn() })
  try {
    await call('start', beijing)
    const waiting = await call('status')
    expect(waiting.value).toMatchObject({ phase: 'waiting' })
    expect(waiting.value).not.toHaveProperty('retryRead')
    login.resolve({} as Page)
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'waiting', retryRead: true } }))
    expect(browser.close).not.toHaveBeenCalled()
    await call('read')
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'ready', profile } }))
    expect((await call('status')).value).not.toHaveProperty('retryRead')
    expect(readTaxProfile).toHaveBeenCalledTimes(2)
  } finally { unregister() }
})

it('默认启用内嵌无头沙箱并流式回传画面，支持增量轮询、官方页交互透传与切回独立窗口', async () => {
  let screencastListener: ((event: { data: string; sessionId: number }) => void) | undefined
  const cdpSend = vi.fn(async () => ({}))
  const cdpDetach = vi.fn(async () => {})
  const mouseClick = vi.fn(async () => {})
  const mouseWheel = vi.fn(async () => {})
  let currentUrl = 'https://tpass.beijing.chinatax.gov.cn:8443/login'
  const page = {
    url: () => currentUrl,
    isClosed: () => false,
    on: vi.fn(),
    context: () => context,
    mouse: { click: mouseClick, wheel: mouseWheel },
    reload: vi.fn(async () => {}),
    screenshot: vi.fn(async () => Buffer.from('fallback-jpeg')),
  }
  const cdp = {
    send: cdpSend,
    detach: cdpDetach,
    on: vi.fn((event: string, listener: (payload: { data: string; sessionId: number }) => void) => {
      if (event === 'Page.screencastFrame') screencastListener = listener
    }),
  }
  const context = {
    newCDPSession: vi.fn(async () => cdp),
    pages: () => [page],
  }
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => context) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue(page as never)
  const { call, unregister } = fixture({ check: () => ({ accepted: true }), apply: vi.fn() })
  try {
    expect(await call('start', beijing)).toMatchObject({ value: { phase: 'opening', sandbox: { mode: 'embedded' } } })
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'waiting' } }))
    expect(openTaxBrowser).toHaveBeenNthCalledWith(1, expect.any(String), expect.any(AbortSignal), { headless: true })
    expect(cdpSend).toHaveBeenCalledWith('Page.startScreencast', expect.objectContaining({ format: 'jpeg' }))

    screencastListener?.({ data: 'ZmFrZS1qcGVn', sessionId: 42 })
    expect(cdpSend).toHaveBeenCalledWith('Page.screencastFrameAck', { sessionId: 42 })

    const firstFrame = await call('status')
    expect(firstFrame.value).toMatchObject({
      phase: 'waiting',
      sandbox: {
        mode: 'embedded',
        frameSeq: 1,
        frameDataUrl: 'data:image/jpeg;base64,ZmFrZS1qcGVn',
        pageUrl: 'https://tpass.beijing.chinatax.gov.cn:8443/login',
      },
    })

    const unchanged = await call('status', { lastFrameSeq: 1 })
    expect(unchanged.value).toMatchObject({
      phase: 'waiting',
      sandbox: { frameSeq: 1, frameUnchanged: true },
    })
    expect((unchanged.value as { sandbox?: { frameDataUrl?: string } }).sandbox?.frameDataUrl).toBeUndefined()

    await call('interact', { kind: 'click', x: 0.5, y: 0.5 })
    await call('interact', { kind: 'wheel', deltaY: 240 })
    expect(mouseClick).toHaveBeenCalledWith(680, 450)
    expect(mouseWheel).toHaveBeenCalledWith(0, 240)
    const afterInteract = await call('status', { lastFrameSeq: 1 })
    expect((afterInteract.value as { sandbox?: { trail?: Array<{ kind: string; x?: number; y?: number }> } }).sandbox?.trail)
      .toContainEqual(expect.objectContaining({ kind: 'user', x: 680, y: 450 }))

    const configured = await call('configure', { quality: 'eco' })
    expect(configured.value).toMatchObject({
      sandbox: { quality: 'eco', effectiveTier: 'eco', targetFps: 3 },
    })
    expect(cdpSend).toHaveBeenCalledWith('Page.startScreencast', expect.objectContaining({
      maxWidth: 1080,
      maxHeight: 715,
      quality: 76,
    }))

    currentUrl = 'https://evil.example.test/phish'
    await call('interact', { kind: 'click', x: 0.2, y: 0.2 })
    expect(mouseClick).toHaveBeenCalledTimes(1)

    expect(await call('start', { ...beijing, sandboxMode: 'window' })).toMatchObject({
      value: { phase: 'opening', sandbox: { mode: 'window' } },
    })
    await vi.waitFor(() => expect(openTaxBrowser).toHaveBeenNthCalledWith(2, expect.any(String), expect.any(AbortSignal), { headless: false }))
  } finally { unregister() }
})

it('内嵌沙箱在回填后持续保活至建档最终确认，建档完成后自动关闭浏览器连接', async () => {
  vi.useFakeTimers()
  const login = deferred<Page>()
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)
  const profile: TaxProfile = {
    companyName: beijing.companyName,
    taxId: beijing.taxId,
    authority: '北京顺义税务局',
    obligations: [{ taxItem: '增值税', filingCycle: '按季' }],
    bankAccounts: [{ number: '620000000001234' }],
    obligationCoverage: 'visible_page',
    observedAt: '2026-11-16T08:00:00.000Z',
    sourceUrl: 'https://etax.beijing.chinatax.gov.cn:8443/szzh/zhcx/nsrxxcx',
  }
  vi.mocked(readTaxProfile).mockResolvedValue(profile)
  let draftOpen = true
  const { call, unregister } = fixture({
    check: () => ({ accepted: true }),
    isCurrent: () => false,
    isDraftOpen: () => draftOpen,
    apply: vi.fn(async () => ({ accepted: true as const })),
  })
  try {
    await call('start', beijing)
    await vi.advanceTimersByTimeAsync(10)
    login.resolve({} as Page)
    await vi.advanceTimersByTimeAsync(10)
    expect(await call('status')).toMatchObject({ value: { phase: 'ready', sandbox: { connected: true } } })
    await call('submit')
    await vi.advanceTimersByTimeAsync(10)
    expect(await call('status')).toMatchObject({ value: { phase: 'submitted', sandbox: { connected: true } } })
    expect(browser.close).not.toHaveBeenCalled()
    // 建档确认完成，isDraftOpen 变为 false，后台 watcher 自动关闭浏览器
    draftOpen = false
    await vi.advanceTimersByTimeAsync(1_000)
    expect(browser.close).toHaveBeenCalledTimes(1)
    expect(await call('status')).toMatchObject({ value: { phase: 'idle' } })
  } finally {
    unregister()
    vi.useRealTimers()
  }
})

it('读取时顺便落盘页签保底截图，支持看图查看与截图补读，建档完成及重启启动均彻底删除', async () => {
  vi.useFakeTimers()
  const tempHome = join(tmpdir(), `qianlai-snap-test-${randomUUID()}`)
  const moneycomeDir = join(tempHome, 'moneycome')
  const staleDir = join(moneycomeDir, 'tax-scan-cache', 'stale-orphan')
  mkdirSync(staleDir, { recursive: true })
  writeFileSync(join(staleDir, 'basic.jpg'), Buffer.from('stale-jpg'))

  const login = deferred<Page>()
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue({} as never)
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)

  const partialProfile: TaxProfile = {
    companyName: beijing.companyName,
    taxId: beijing.taxId,
    authority: '北京朝阳税务局',
    obligations: [],
    obligationCoverage: 'visible_page',
    observedAt: '2026-11-16T08:00:00.000Z',
    sourceUrl: 'https://etax.beijing.chinatax.gov.cn:8443/szzh/zhcx/nsrxxcx',
  }
  const fakeJpeg = Buffer.alloc(600, 0xaa)
  vi.mocked(readTaxProfile).mockImplementationOnce(async (_site, _page, _expected, signal) => {
    const hooks = capturedPortalHooks.get(signal)
    hooks?.onSnapshot?.({
      tabKey: 'basic',
      title: '纳税人基本信息',
      url: 'https://etax.beijing.chinatax.gov.cn:8443/szzh/zhcx/nsrxxcx',
      bytes: fakeJpeg,
      textSnippet: '纳税人名称 合成服务企业 存款账户 620000000001234',
      capturedAt: '2026-11-16T08:00:01.000Z',
    })
    hooks?.onSnapshot?.({
      tabKey: 'qualification',
      title: '资格信息查询',
      url: 'https://etax.beijing.chinatax.gov.cn:8443/szzh/zhcx/nsrxxcx',
      bytes: fakeJpeg,
      textSnippet: '增值税一般纳税人',
      capturedAt: '2026-11-16T08:00:02.000Z',
    })
    return partialProfile
  })

  const llmStream = vi.fn(async function* () {
    yield {
      type: 'text-delta',
      index: 0,
      text: JSON.stringify({
        companyName: beijing.companyName,
        taxId: beijing.taxId,
        authority: '北京朝阳税务局',
        taxpayerQualification: '一般纳税人',
        incomeMethod: '查账征收',
        bankAccounts: [{ number: '620000000001234' }],
        obligations: [{ taxItem: '增值税', filingCycle: '按月' }],
      }),
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })
  const aiServices: TaxOnboardingAiServices = {
    llm: {
      prepareCall: vi.fn(async () => ({ config: {}, inputModalities: ['text', 'image'], stream: llmStream })),
    },
    attachments: { saveImage: vi.fn(async () => ({ id: 'img-1' })) },
    agentDefaultModel: { currentSelection: () => ({ provider: 'mock', model: 'mock-vision' }) },
  }

  let draftOpen = true
  const { call, id, unregister } = fixture(
    {
      check: () => ({ accepted: true }),
      isCurrent: () => false,
      isDraftOpen: () => draftOpen,
      apply: vi.fn(async () => ({ accepted: true as const })),
    },
    randomUUID(),
    'synthetic-session',
    tempHome,
    () => aiServices,
  )

  try {
    // 1. 启动时自动清理上次遗留的孤儿截图目录
    expect(existsSync(staleDir)).toBe(false)

    await call('start', beijing)
    await vi.advanceTimersByTimeAsync(10)
    login.resolve({} as Page)
    await vi.advanceTimersByTimeAsync(30)

    const ready = await call('status')
    const flowDir = join(moneycomeDir, 'tax-scan-cache', id)
    // 2. 保底截图已落盘，且自动用截图补齐了原本缺失的资格/征收/银行账号/税费种
    expect(existsSync(join(flowDir, 'basic.jpg'))).toBe(true)
    expect(existsSync(join(flowDir, 'qualification.jpg'))).toBe(true)
    expect(ready.value).toMatchObject({
      phase: 'ready',
      profile: {
        taxpayerQualification: '一般纳税人',
        incomeMethod: '查账征收',
        bankAccounts: [{ number: '620000000001234' }],
        obligations: [{ taxItem: '增值税', filingCycle: '按月' }],
      },
      sandbox: {
        snapshots: [
          expect.objectContaining({ tabKey: 'basic', title: '纳税人基本信息' }),
          expect.objectContaining({ tabKey: 'qualification', title: '资格信息查询' }),
        ],
      },
    })

    // 3. 支持按需查看单张保底截图与主动触发看截图补读
    const snap = await call('snapshot', { tabKey: 'basic' })
    expect(snap.value).toMatchObject({
      tabKey: 'basic',
      dataUrl: `data:image/jpeg;base64,${fakeJpeg.toString('base64')}`,
    })
    await call('reread-snapshots')
    await vi.advanceTimersByTimeAsync(30)
    expect(await call('status')).toMatchObject({ value: { phase: 'ready' } })

    // 4. 回填后保底截图仍在；最终确认建档完成后，临时截图目录被彻底物理删除
    await call('submit')
    await vi.advanceTimersByTimeAsync(10)
    expect(await call('status')).toMatchObject({ value: { phase: 'submitted' } })
    expect(existsSync(flowDir)).toBe(true)

    draftOpen = false
    await vi.advanceTimersByTimeAsync(1_000)
    expect(existsSync(flowDir)).toBe(false)
    expect(browser.close).toHaveBeenCalledTimes(1)
  } finally {
    unregister()
    vi.useRealTimers()
    rmSync(tempHome, { recursive: true, force: true })
  }
})

it('人工接管可随时暂停 AI 读取并自由操作，点「交回张姐 AI」后 AI 立即重新接手续读', async () => {
  const login = deferred<Page>()
  const firstRead = deferred<TaxProfile>()
  const mouseClick = vi.fn(async () => {})
  const portalPage = {
    url: () => 'https://etax.beijing.chinatax.gov.cn:8443/szzh/zhcx/nsrxxcx',
    isClosed: () => false,
    on: vi.fn(),
    mouse: { click: mouseClick, wheel: vi.fn(async () => {}) },
    screenshot: vi.fn(async () => Buffer.from('live-jpeg')),
  } as unknown as Page
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue(portalPage)
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)
  const profile: TaxProfile = {
    companyName: beijing.companyName,
    taxId: beijing.taxId,
    authority: '北京朝阳税务局',
    taxpayerQualification: '一般纳税人',
    incomeMethod: '查账征收',
    bankAccounts: [{ number: '620000000001234' }],
    obligations: [{ taxItem: '增值税', filingCycle: '按月' }],
    obligationCoverage: 'visible_page',
    observedAt: '2026-11-16T08:00:00.000Z',
    sourceUrl: 'https://etax.beijing.chinatax.gov.cn:8443/szzh/zhcx/nsrxxcx',
  }
  vi.mocked(readTaxProfile)
    .mockReturnValueOnce(firstRead.promise)
    .mockResolvedValueOnce(profile)

  const { call, unregister } = fixture({ check: () => ({ accepted: true }), apply: vi.fn(async () => ({ accepted: true as const })) })
  try {
    await call('start', beijing)
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'waiting' } }))
    login.resolve(portalPage)
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'reading' } }))
    const firstSignal = vi.mocked(readTaxProfile).mock.calls[0]?.[3]

    // AI 读取中途点击「人工接管」：暂停本次读取但不关闭浏览器，允许用户自由点击
    const taken = await call('takeover')
    expect(taken.value).toMatchObject({ phase: 'waiting', sandbox: { humanTakeover: true, connected: true } })
    expect(firstSignal?.aborted).toBe(true)
    expect(browser.close).not.toHaveBeenCalled()

    await call('interact', { kind: 'click', x: 0.4, y: 0.3 })
    expect(mouseClick).toHaveBeenCalledTimes(1)

    // 用户看完点击「交回张姐 AI」：AI 立即重新接管并自动从当前页面继续读取完成
    const handed = await call('handback')
    expect(handed.value).toMatchObject({ phase: 'reading', sandbox: { humanTakeover: false } })
    await vi.waitFor(async () => expect(await call('status')).toMatchObject({ value: { phase: 'ready', profile } }))
    expect(readTaxProfile).toHaveBeenCalledTimes(2)
  } finally {
    unregister()
  }
})

it('建档中关闭沙箱后，支持通过 browseOnly 重新打开只读税务沙箱并在建档完成后自动关闭', async () => {
  vi.useFakeTimers()
  const login = deferred<Page>()
  const portalPage = {
    url: () => 'https://etax.beijing.chinatax.gov.cn:8443/loginb/',
    isClosed: () => false,
    on: vi.fn(),
  } as unknown as Page
  const browser = { close: vi.fn(async () => {}), on: vi.fn(), newContext: vi.fn(async () => ({})) }
  vi.mocked(openTaxBrowser).mockResolvedValue(browser as never)
  vi.mocked(openTaxPortalLogin).mockResolvedValue(portalPage)
  vi.mocked(waitForTaxPortalLogin).mockReturnValueOnce(login.promise)
  let draftOpen = true
  const { call, unregister } = fixture({
    check: () => ({ accepted: false, message: '扫码卡已结束' }),
    checkBrowse: () => ({ accepted: true }),
    isCurrent: () => false,
    isDraftOpen: () => draftOpen,
    apply: vi.fn(async () => ({ accepted: true as const })),
  })
  try {
    expect(await call('start', { ...beijing, browseOnly: true })).toMatchObject({ value: { phase: 'opening' } })
    await vi.advanceTimersByTimeAsync(10)
    expect(await call('status')).toMatchObject({ value: { phase: 'waiting', sandbox: { connected: true } } })
    login.resolve(portalPage)
    await vi.advanceTimersByTimeAsync(10)
    expect(await call('status')).toMatchObject({ value: { phase: 'submitted', sandbox: { connected: true, humanTakeover: true } } })
    expect(readTaxProfile).not.toHaveBeenCalled()
    draftOpen = false
    await vi.advanceTimersByTimeAsync(1_000)
    expect(browser.close).toHaveBeenCalledTimes(1)
  } finally {
    unregister()
    vi.useRealTimers()
  }
})
