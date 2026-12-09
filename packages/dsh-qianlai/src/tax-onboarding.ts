import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { Browser, CDPSession, Page } from 'playwright-core'

import { createDiagnosticLogger } from './diagnostics.js'
import { openTaxBrowser } from './tax-browser.js'
import {
  bindTaxPortalHooks,
  isOfficialTaxUrl,
  openTaxPortalLogin,
  readTaxProfile,
  TaxPortalError,
  waitForTaxPortalLogin,
  type TaxProfile,
  type TaxSandboxActivity,
  type TaxSandboxCursor,
} from './tax-portal.js'
import { isTaxRegion, taxPortalFor, type TaxPortal } from './tax-portals.js'
import type { RpcConnection } from './wechat/control.js'

type Phase = 'opening' | 'waiting' | 'reading' | 'ready' | 'submitting' | 'submitted' | 'failed'
export type TaxSandboxMode = 'embedded' | 'window'

interface TaxSandboxStep {
  readonly status: 'done' | 'active' | 'warn'
  readonly text: string
}

interface TaxSandboxState {
  mode: TaxSandboxMode
  viewportWidth: number
  viewportHeight: number
  frameDataUrl?: string
  frameSeq: number
  lastFrameAt: number
  pageUrl?: string
  activity?: string
  cursor?: TaxSandboxCursor
  cursorUntil?: number
  steps: TaxSandboxStep[]
}

interface Flow {
  id: string
  target: TaxOnboardingTarget
  site: TaxPortal
  phase: Phase
  abort: AbortController
  checked?: true
  expiry?: NodeJS.Timeout
  monitor?: NodeJS.Timeout
  fallbackFrameTimer?: NodeJS.Timeout
  browser?: Browser
  page?: Page
  livePage?: Page
  cdp?: CDPSession
  watchingLogin?: true
  retryRead?: true
  profile?: TaxProfile
  message?: string
  sandbox: TaxSandboxState
}

const SANDBOX_WIDTH = 1360
const SANDBOX_HEIGHT = 900

function safePortalUrl(url: string | undefined): string | undefined {
  if (!url || url === 'about:blank') return undefined
  const parsed = URL.parse(url)
  return parsed ? `${parsed.origin}${parsed.pathname}` : undefined
}

export interface TaxOnboardingTarget {
  sessionId: string
  draftId: string
  province: string
  city: string
  companyName: string
  taxId: string
}

type DraftAccessResult = { accepted: true } | { accepted: false; message: string }

export interface TaxDraftAccess {
  check(target: TaxOnboardingTarget, signal: AbortSignal, flowId: string): DraftAccessResult | Promise<DraftAccessResult>
  isCurrent?(target: TaxOnboardingTarget, flowId: string): boolean
  apply(target: TaxOnboardingTarget, profile: TaxProfile, flowId: string, signal: AbortSignal): DraftAccessResult | Promise<DraftAccessResult>
}

const portalFallback = '暂未读到完整的税务资料。请打开官方页面的「纳税人信息查询」后重试，或上传官方导出或截图。'
const waitingForLogin = '请在官方页面扫码并选择企业。进入企业业务后，张姐会自动读取资料。'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function registerTaxOnboarding(connection: RpcConnection, dshHome: string, access: TaxDraftAccess) {
  let current: Flow | undefined
  const moneycomeDir = join(dshHome, 'moneycome')
  const diag = createDiagnosticLogger(join(moneycomeDir, 'book.sqlite'))
  function recordDiag(name: string, ok: boolean, startedAt: number, code?: string) {
    if (!existsSync(moneycomeDir)) return
    diag.record({ kind: 'tool', name, ok, ...(code ? { code } : {}), durationMs: Date.now() - startedAt, txMode: 'async', channel: 'desktop' })
  }

  function pushSandboxActivity(flow: Flow, event: TaxSandboxActivity) {
    const sb = flow.sandbox
    sb.activity = event.detail
    if (event.cursor) {
      sb.cursor = event.cursor
      sb.cursorUntil = Date.now() + 2600
    } else if (event.status === 'done') {
      delete sb.cursor
      delete sb.cursorUntil
    }
    const nextStatus = event.status ?? 'active'
    const steps = sb.steps.map(item => item.status === 'active' ? { ...item, status: 'done' as const } : item)
    const last = steps[steps.length - 1]
    if (last && last.text === event.detail) {
      steps[steps.length - 1] = { status: nextStatus, text: event.detail }
    } else {
      steps.push({ status: nextStatus, text: event.detail })
    }
    sb.steps = steps.slice(-6)
  }

  function detachScreencast(flow: Flow) {
    clearInterval(flow.fallbackFrameTimer)
    delete flow.fallbackFrameTimer
    const cdp = flow.cdp
    delete flow.cdp
    if (cdp) {
      void cdp.send('Page.stopScreencast').catch(() => {})
      void cdp.detach().catch(() => {})
    }
  }

  function storeFrame(flow: Flow, base64Jpeg: string, page?: Page) {
    if (flow.abort.signal.aborted) return
    flow.sandbox.frameDataUrl = `data:image/jpeg;base64,${base64Jpeg}`
    flow.sandbox.frameSeq += 1
    flow.sandbox.lastFrameAt = Date.now()
    const rawUrl = page && typeof page.url === 'function' ? page.url() : undefined
    const safeUrl = safePortalUrl(rawUrl)
    if (safeUrl) flow.sandbox.pageUrl = safeUrl
  }

  function attachLivePage(flow: Flow, page: Page) {
    if (flow.abort.signal.aborted || flow.livePage === page) return
    flow.livePage = page
    const rawUrl = typeof page.url === 'function' ? page.url() : undefined
    const safeUrl = safePortalUrl(rawUrl)
    if (safeUrl) flow.sandbox.pageUrl = safeUrl
    if (flow.sandbox.mode !== 'embedded') return
    detachScreencast(flow)

    const ctx = typeof page.context === 'function' ? page.context() : undefined
    if (ctx && typeof ctx.newCDPSession === 'function') {
      void ctx.newCDPSession(page).then(async cdp => {
        if (flow.abort.signal.aborted || flow.livePage !== page) {
          void cdp.detach().catch(() => {})
          return
        }
        flow.cdp = cdp
        cdp.on('Page.screencastFrame', (payload: { data: string; sessionId: number }) => {
          void cdp.send('Page.screencastFrameAck', { sessionId: payload.sessionId }).catch(() => {})
          if (flow.livePage === page && !flow.abort.signal.aborted) {
            storeFrame(flow, payload.data, page)
          }
        })
        await cdp.send('Page.startScreencast', {
          format: 'jpeg',
          quality: 80,
          maxWidth: 1080,
          maxHeight: 715,
          everyNthFrame: 1,
        }).catch(() => {})
      }).catch(() => {})
    }

    if (typeof page.on === 'function') {
      page.on('close', () => {
        if (flow.livePage !== page || flow.abort.signal.aborted) return
        const remaining = ctx && typeof ctx.pages === 'function' ? ctx.pages().filter(item => !item.isClosed()) : []
        const fallback = remaining.at(-1)
        if (fallback) attachLivePage(flow, fallback)
      })
    }

    if (typeof page.screenshot === 'function') {
      let capturing = false
      flow.fallbackFrameTimer = setInterval(() => {
        if (capturing || flow.abort.signal.aborted || flow.livePage !== page) return
        if (typeof page.isClosed === 'function' && page.isClosed()) return
        if (Date.now() - flow.sandbox.lastFrameAt < 1800) return
        capturing = true
        void page.screenshot({ type: 'jpeg', quality: 78 }).then(buf => {
          if (flow.livePage === page && !flow.abort.signal.aborted) {
            storeFrame(flow, buf.toString('base64'), page)
          }
        }).catch(() => {}).finally(() => { capturing = false })
      }, 1500)
      flow.fallbackFrameTimer.unref()
    }
  }

  function closeBrowser(flow: Flow) {
    detachScreencast(flow)
    const browser = flow.browser
    delete flow.browser
    delete flow.page
    delete flow.livePage
    if (browser) void browser.close().catch(() => undefined)
  }

  function end(flow: Flow) {
    clearTimeout(flow.expiry)
    clearInterval(flow.monitor)
    flow.abort.abort()
    closeBrowser(flow)
    delete flow.profile
    delete flow.retryRead
  }

  function fail(flow: Flow, message: string) {
    end(flow)
    flow.phase = 'failed'
    flow.message = message
    pushSandboxActivity(flow, { detail: message, status: 'warn' })
  }

  function discard(flow: Flow) {
    if (current === flow) current = undefined
    end(flow)
  }

  function stopIfObsolete(flow: Flow) {
    if (!access.isCurrent || ['submitting', 'submitted', 'failed'].includes(flow.phase)) return
    try {
      if (!access.isCurrent(flow.target, flow.id)) fail(flow, '建档已切换步骤，请在当前对话继续。')
    } catch {
      fail(flow, '暂时无法核对当前建档。请在对话里继续。')
    }
  }

  async function revalidate(flow: Flow, requestSignal: AbortSignal) {
    const draftCanChange = () => !['submitting', 'submitted', 'failed'].includes(flow.phase)
    if (!flow.checked || !draftCanChange()) return flow
    const signal = AbortSignal.any([requestSignal, flow.abort.signal])
    const result = await access.check(flow.target, signal, flow.id)
    if (current !== flow || signal.aborted) return undefined
    if (!result.accepted && draftCanChange()) fail(flow, result.message)
    return flow
  }

  async function open(flow: Flow) {
    const startedAt = Date.now()
    try {
      pushSandboxActivity(flow, {
        detail: flow.sandbox.mode === 'embedded' ? '正在启动隔离只读税务沙箱…' : '正在启动独立税务浏览器窗口…',
        status: 'active',
      })
      bindTaxPortalHooks(flow.abort.signal, {
        onPage: page => attachLivePage(flow, page),
        onActivity: event => pushSandboxActivity(flow, event),
      })
      const browser = await openTaxBrowser(
        join(dshHome, 'moneycome', 'tax-browser-cache'),
        flow.abort.signal,
        { headless: flow.sandbox.mode === 'embedded' },
      )
      if (flow.abort.signal.aborted) { await browser.close(); return }
      flow.browser = browser
      browser.on('disconnected', () => {
        if (flow.browser !== browser) return
        fail(flow, '官方登录窗口已关闭。可重新打开，或上传官方导出或截图。')
      })
      const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: SANDBOX_WIDTH, height: SANDBOX_HEIGHT }, acceptDownloads: false })
      if (typeof context.on === 'function') {
        context.on('page', nextPage => {
          if (!flow.abort.signal.aborted) attachLivePage(flow, nextPage)
        })
      }
      const page = await openTaxPortalLogin(flow.site, context, flow.abort.signal)
      if (flow.abort.signal.aborted) return
      flow.page = page
      attachLivePage(flow, page)
      flow.phase = 'waiting'
      flow.message = flow.sandbox.mode === 'embedded'
        ? '请在右侧沙箱内扫码并选择企业。进入企业业务后，张姐会自动读取资料。'
        : waitingForLogin
      recordDiag('tax_onboarding_open', true, startedAt)
      void watchLogin(flow, page)
    } catch (error) {
      if (flow.abort.signal.aborted) return
      const stage = error instanceof TaxPortalError && typeof error.cause === 'string' ? error.cause.toUpperCase() : ''
      const code = error instanceof TaxPortalError
        ? (stage ? `${error.code}.${stage}` : error.code)
        : 'TAX_BROWSER_OPEN_FAILED'
      recordDiag('tax_onboarding_open', false, startedAt, code)
      fail(flow, '未能打开官方企业扫码页面。请重试，或上传官方导出或截图。')
    }
  }

  async function watchLogin(flow: Flow, page: Page) {
    if (flow.watchingLogin) return
    flow.watchingLogin = true
    try {
      const portal = await waitForTaxPortalLogin(flow.site, page, flow.abort.signal)
      startRead(flow, portal)
    } catch {
      if (flow.phase === 'waiting' && !flow.abort.signal.aborted)
        fail(flow, '未能确认已进入企业业务。请重新扫码并选择企业，或上传官方导出或截图。')
    } finally {
      delete flow.watchingLogin
    }
  }

  function startRead(flow: Flow, page: Page) {
    if (current !== flow || flow.phase !== 'waiting' || flow.abort.signal.aborted) return
    attachLivePage(flow, page)
    flow.phase = 'reading'
    delete flow.message
    delete flow.retryRead
    void read(flow, page)
  }

  async function read(flow: Flow, page: Page) {
    const startedAt = Date.now()
    try {
      const signal = flow.abort.signal
      await revalidate(flow, signal)
      if (signal.aborted) return
      const { companyName, taxId } = flow.target
      const profile = await readTaxProfile(flow.site, page, { companyName, taxId }, signal)
      await revalidate(flow, signal)
      if (signal.aborted) return
      flow.profile = profile
      flow.phase = 'ready'
      recordDiag('tax_onboarding_read', true, startedAt)
      closeBrowser(flow)
    } catch (error) {
      if (flow.abort.signal.aborted) return
      const code = error instanceof TaxPortalError ? error.code : 'TAX_READ_FAILED'
      recordDiag('tax_onboarding_read', false, startedAt, code)
      flow.phase = 'waiting'
      if (error instanceof TaxPortalError && error.code === 'TAX_LOGIN_PENDING') {
        flow.message = waitingForLogin
        if (flow.page) void watchLogin(flow, flow.page)
        return
      }
      flow.retryRead = true
      if (error instanceof TaxPortalError && error.code === 'TAX_IDENTITY_MISMATCH') {
        flow.message = '官方页面的企业与本次填写的信息不一致。请核对所选企业后再读取。'
      } else if (error instanceof TaxPortalError && error.code === 'TAX_AUTHORITY_UNVERIFIED') {
        flow.message = '未能核对主管税务机关。请确认当前企业的税务地区，或提供官方资料。'
      } else {
        flow.message = portalFallback
      }
    }
  }

  async function submit(flow: Flow, profile: TaxProfile) {
    try {
      const signal = flow.abort.signal
      const result = await access.apply(flow.target, profile, flow.id, signal)
      if (signal.aborted) return
      flow.phase = result.accepted ? 'submitted' : 'ready'
      if (result.accepted) delete flow.profile
      else flow.message = result.message
    } catch {
      if (flow.abort.signal.aborted) return
      flow.phase = 'ready'
      flow.message = '税务资料暂时无法回填。请返回建档核对企业信息后重试。'
    }
  }

  const off = connection.fetch.register({
    path: '/api/qianlai/tax-onboarding', methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      let envelope: { type?: unknown; method?: unknown; rpcId?: unknown; payload?: Record<string, unknown> }
      try { envelope = await request.json() as typeof envelope } catch { return new Response('Invalid request', { status: 400 }) }
      if (!envelope || envelope.type !== 'client-request' || envelope.method !== 'qianlai/tax-onboarding'
          || typeof envelope.rpcId !== 'string' || envelope.rpcId.length > 128) return new Response('Invalid request', { status: 400 })
      const reply = (result: unknown) => Response.json({ type: 'server-response', rpcId: envelope.rpcId, result }, { headers: { 'Cache-Control': 'no-store' } })
      const refuse = (message: string) => reply({ ok: false, error: { code: 'invalid-argument', message, details: {} } })
      const payload = envelope.payload
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return refuse('请选择建档操作。')
      const { action, id, province, city, companyName, taxId, sessionId, draftId, sandboxMode, lastFrameSeq } = payload
      if (typeof id !== 'string' || !UUID.test(id) || typeof action !== 'string'
          || typeof sessionId !== 'string' || !/^[\w-]{1,128}$/.test(sessionId)
          || typeof draftId !== 'string' || !UUID.test(draftId)
          || !['start', 'status', 'read', 'cancel', 'submit', 'interact'].includes(action) || request.signal.aborted) return refuse('请选择建档操作。')
      const seenSeq = typeof lastFrameSeq === 'number' && Number.isSafeInteger(lastFrameSeq) && lastFrameSeq > 0 ? lastFrameSeq : 0
      const serializeSandbox = (flow: Flow) => {
        const sb = flow.sandbox
        if (sb.cursorUntil && Date.now() > sb.cursorUntil) {
          delete sb.cursor
          delete sb.cursorUntil
        }
        const unchanged = seenSeq > 0 && seenSeq === sb.frameSeq
        return {
          mode: sb.mode,
          viewportWidth: sb.viewportWidth,
          viewportHeight: sb.viewportHeight,
          frameSeq: sb.frameSeq,
          ...(unchanged ? { frameUnchanged: true } : sb.frameDataUrl ? { frameDataUrl: sb.frameDataUrl } : {}),
          ...(sb.pageUrl ? { pageUrl: sb.pageUrl } : {}),
          ...(sb.activity ? { activity: sb.activity } : {}),
          ...(sb.cursor ? { cursor: sb.cursor } : {}),
          steps: sb.steps,
        }
      }
      const value = (flow?: Flow) => reply({ ok: true, value: flow
        ? {
          phase: flow.phase,
          message: flow.message,
          profile: flow.profile,
          retryRead: flow.retryRead,
          sandbox: serializeSandbox(flow),
        }
        : { phase: 'idle' } })
      const findOwnFlow = () => current && current.id === id && current.target.sessionId === sessionId && current.target.draftId === draftId
        ? current
        : undefined
      if (action === 'start') {
        if (typeof province !== 'string' || typeof city !== 'string' || !isTaxRegion(province, city))
          return refuse('请先选择省份和城市或地区。')
        const site = taxPortalFor(province, city)
        if (!site)
          return refuse('所选地区暂未接入扫码取数。请提供该地区电子税务局的官方导出或截图。')
        const name = companyName === undefined ? '' : companyName
        const code = taxId === undefined ? '' : taxId
        if (typeof name !== 'string' || name.length > 200 || /[\p{Cc}\p{Cf}]/u.test(name)
            || typeof code !== 'string' || (code && !/^[0-9A-Z]{18}$/.test(code)))
          return refuse('请核对已填写的企业全称和 18 位统一社会信用代码。')
        const requestedMode: TaxSandboxMode = sandboxMode === 'window' ? 'window' : 'embedded'
        const target = { sessionId, draftId, province, city, companyName: name.trim(), taxId: code }
        if (current?.checked) stopIfObsolete(current)
        if (current && !['failed', 'submitted'].includes(current.phase)) {
          const own = findOwnFlow()
          const sameTarget = own && own.target.companyName === target.companyName && own.target.taxId === target.taxId
            && own.target.province === province && own.target.city === city
          if (!own || !sameTarget)
            return refuse('另一个建档窗口正在使用税务浏览器，请先完成或关闭它。')
          if (own.sandbox.mode === requestedMode) {
            try { return value(await revalidate(own, request.signal)) }
            catch { return refuse('暂时无法核对当前建档。请刷新后重试。') }
          }
          discard(own)
        }
        if (current) discard(current)
        const flow: Flow = {
          id, target, site, phase: 'opening', abort: new AbortController(),
          sandbox: {
            mode: requestedMode,
            viewportWidth: SANDBOX_WIDTH,
            viewportHeight: SANDBOX_HEIGHT,
            frameSeq: 0,
            lastFrameAt: 0,
            steps: [],
          },
        }
        current = flow
        flow.expiry = setTimeout(() => {
          if (current !== flow) return
          if (flow.phase === 'submitted') discard(flow)
          else fail(flow, '本次扫码取数已超时。请重新扫码，或上传官方导出或截图。')
        }, 15 * 60_000)
        flow.expiry.unref()
        // Reserve the operation before checking the session. Leaving scan mode
        // can now cancel it even if authorization is still in progress.
        const signal = AbortSignal.any([request.signal, flow.abort.signal])
        const abortStart = () => {
          if (current === flow) discard(flow)
        }
        signal.addEventListener('abort', abortStart, { once: true })
        try {
          signal.throwIfAborted()
          const result = await access.check(target, signal, id)
          if (current !== flow) return value()
          signal.throwIfAborted()
          if (!result.accepted) {
            discard(flow)
            return refuse(result.message)
          }
        } catch {
          if (current !== flow) return value()
          discard(flow)
          return refuse('暂时无法核对当前建档。请刷新后重试。')
        } finally {
          signal.removeEventListener('abort', abortStart)
        }
        flow.checked = true
        if (access.isCurrent) {
          // The draft can change through a chat turn while the tax card is offscreen.
          flow.monitor = setInterval(() => stopIfObsolete(flow), 1_000)
          flow.monitor.unref()
        }
        void open(flow)
        return value(flow)
      }
      const flow = findOwnFlow()
      if (!flow) return value()
      if (action === 'cancel') {
        discard(flow)
        return value()
      }
      try {
        if (!await revalidate(flow, request.signal)) return value()
      } catch {
        if (current !== flow || flow.abort.signal.aborted || request.signal.aborted) return value()
        return refuse('暂时无法核对当前建档。请刷新后重试。')
      }
      if (action === 'interact') {
        const targetPage = flow.livePage ?? flow.page
        const kind = payload.kind
        if (targetPage && ['opening', 'waiting'].includes(flow.phase)
            && !(typeof targetPage.isClosed === 'function' && targetPage.isClosed())
            && typeof targetPage.url === 'function' && isOfficialTaxUrl(flow.site, targetPage.url(), true)) {
          if (kind === 'click' && typeof payload.x === 'number' && typeof payload.y === 'number'
              && Number.isFinite(payload.x) && Number.isFinite(payload.y)
              && payload.x >= 0 && payload.x <= 1 && payload.y >= 0 && payload.y <= 1) {
            const px = Math.round(payload.x * SANDBOX_WIDTH)
            const py = Math.round(payload.y * SANDBOX_HEIGHT)
            flow.sandbox.cursor = { x: px, y: py, label: '手动点击' }
            flow.sandbox.cursorUntil = Date.now() + 1400
            await targetPage.mouse.click(px, py).catch(() => {})
          } else if (kind === 'wheel' && typeof payload.deltaY === 'number' && Number.isFinite(payload.deltaY)) {
            const dy = Math.max(-1200, Math.min(1200, Math.round(payload.deltaY)))
            await targetPage.mouse.wheel(0, dy).catch(() => {})
          } else if (kind === 'refresh' && typeof targetPage.reload === 'function') {
            pushSandboxActivity(flow, { detail: '正在刷新当前官方页面…', status: 'active' })
            await targetPage.reload({ waitUntil: 'domcontentloaded', timeout: 25_000 }).catch(() => {})
          }
          if (typeof targetPage.screenshot === 'function') {
            const buf = await targetPage.screenshot({ type: 'jpeg', quality: 80 }).catch(() => undefined)
            if (buf) storeFrame(flow, buf.toString('base64'), targetPage)
          }
        }
        return value(flow)
      }
      if (action === 'read' && (flow.livePage ?? flow.page)) startRead(flow, (flow.livePage ?? flow.page)!)
      if (action === 'submit' && flow.phase === 'ready' && flow.profile) {
        flow.phase = 'submitting'
        delete flow.message
        void submit(flow, flow.profile)
      }
      return value(flow)
    },
  })
  return () => {
    if (current) discard(current)
    void off()
  }
}
