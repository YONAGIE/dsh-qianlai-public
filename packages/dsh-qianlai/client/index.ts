/**
 * 张姐会话的浏览器端入口（模块化 TypeScript，由 scripts/build-client.mjs 经 esbuild 单文件打包至 lib/client.js）。
 * 头像 © 钱来，保留所有权利，仅随本插件展示使用，见 assets/zhangjie/NOTICE.md。
 */
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { jsx } from 'react/jsx-runtime'

import { registerBatchTriageChat } from './batch-triage-chat.js'
import {
  ensureQianlaiStyles,
  V11,
  V11_CARD_STYLE,
  V11_DSH_TOKENS,
  V11_GHOST_BUTTON,
  V11_INPUT_STYLE,
  V11_PRIMARY_BUTTON,
  V11_SOFT_GREEN_BUTTON,
} from './brand-v11.js'
import { registerClosingActionChat } from './closing-action-chat.js'
import { registerInvoiceUpload } from './invoice-chat.js'
import { registerMaterialArchiveChat } from './material-archive-chat.js'
import { registerMaterialRetry } from './material-chat.js'
import { createOnboardingBriefModal } from './onboarding-brief-modal.js'
import { onboardingFieldError, registerOnboardingChat } from './onboarding-chat.js'
import { createOnboardingDateInput } from './onboarding-date.js'
import { registerPayrollForm } from './payroll-work.js'
import { createQianlaiSelect } from './qianlai-select.js'
import { registerCompanyReportChat } from './report-chat.js'
import type { ClientContext, ClientInjectScope, OnboardingView, WorkbenchClientState } from './rpc-contracts.js'
import { extractToolCallId, extractToolText, safeParseJsonObject } from './shared/utils.js'
import { registerStatementClaimChat } from './statement-claim-chat.js'
import { registerTaxFilingChat } from './tax-filing-chat.js'
import { TaxSandboxPanel, type TaxSandboxHostState } from './tax-sandbox.js'
import { createWorkbenchClient, registerWorkbenchDock } from './workbench-dock.js'
import { createWorkbenchPanelComponents, workbenchTabLabel } from './workbench-panel.js'
const PRESET = 'moneycome-zhangjie'
const QUESTION_HISTORY = 'moneycome-question-history'
const TAX_REGION_CITIES = __QIANLAI_TAX_REGION_CITIES__
const TAX_FIELDS = __QIANLAI_TAX_FIELDS__
const TAX_SCAN_CITIES = __QIANLAI_TAX_SCAN_CITIES__
const AVATAR = __QIANLAI_AVATAR_DATA_URL__
const WELCOME_IMG = __QIANLAI_WELCOME_DATA_URL__
const EXPLAIN_IMG = __QIANLAI_EXPLAIN_DATA_URL__
const REASSURE_IMG = __QIANLAI_REASSURE_DATA_URL__
const LOGO_HORIZONTAL = __QIANLAI_LOGO_HORIZONTAL_URL__
const LOGO_SYMBOL = __QIANLAI_LOGO_SYMBOL_URL__
const buttonStyle = V11_SOFT_GREEN_BUTTON
let connection: ClientInjectScope['connection']
let sessions: ClientInjectScope['sessions']

function WechatPanel({ sessionId }) {
  const titleId = useId()
  const [open, setOpen] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [state, setState] = useState<Record<string, unknown> & { status: string }>({ status: 'disconnected' })
  const latestState = useRef(state)
  useEffect(() => {
    latestState.current = state
  }, [state])
  const statusFailures = useRef(0)
  const dialog = useRef<{ open?: boolean; showModal?: () => void } | null>(null)
  const control = useRef<AbortController | null>(null)
  const disconnectControl = useRef<AbortController | null>(null)
  const sequence = useRef(0)
  const labels = { disconnected: '微信尚未连接', loading: '正在获取二维码…', waiting: '等待微信扫码', scanned: '已扫码，请在微信确认', connected: '微信已连接', expired: '二维码已过期', error: '连接未完成' }
  const buttonLabels = { disconnected: '连接微信', loading: '正在连接微信…', waiting: '等待微信扫码', scanned: '已扫码，待确认', connected: '微信已连接', expired: '重新连接微信', error: '微信连接异常，点击查看' }
  const request = useCallback(async (action: string) => {
    if (action === 'status' && control.current) return
    const isDisconnect = action === 'disconnect'
    const version = ++sequence.current
    if (isDisconnect) {
      disconnectControl.current?.abort()
    } else {
      control.current?.abort()
    }
    const abort = new AbortController()
    if (isDisconnect) disconnectControl.current = abort
    else control.current = abort
    const timer = setTimeout(() => abort.abort(), 15000)
    try {
      if (!connection) throw Error('微信接入服务尚未就绪，请稍后重试。')
      const result = await connection.rpc.call('/api', 'qianlai/wechat', { action, ...(sessionId ? { sessionId } : {}) }, abort.signal)
      if (!isDisconnect && (version !== sequence.current || abort.signal.aborted)) return
      if (!result.ok) throw Error(result.error.message)
      if (action === 'status') statusFailures.current = 0
      const value = result.value as Record<string, unknown> & { status: string }
      setState(value)
      return value
    } catch (error) {
      if (isDisconnect || version === sequence.current) {
        if (action === 'status' && latestState.current.status === 'connected' && ++statusFailures.current < 3) return
        const previous = isDisconnect ? latestState.current : { status: 'error' }
        setState({ ...previous, message: (error as Error)?.message || '请求失败，请重试。' })
      }
    } finally {
      clearTimeout(timer)
      if (isDisconnect && disconnectControl.current === abort) disconnectControl.current = null
      if (!isDisconnect && version === sequence.current) control.current = null
    }
  }, [sessionId])
  const cancelPending = useCallback(() => {
    sequence.current++
    control.current?.abort()
    control.current = null
  }, [])
  const disconnect = async () => {
    setDisconnecting(true)
    try {
      const result = await request('disconnect')
      if (result?.status === 'disconnected') setOpen(false)
    } finally { setDisconnecting(false) }
  }
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) {
      try { dialog.current.showModal?.() } catch { /* ignore already-open native dialog */ }
    }
  }, [open])
  useEffect(() => {
    let cancelled = false
    // Viewing the existing binding must not start a desktop handoff.
    void Promise.resolve().then(async () => {
      if (cancelled) return
      const result = await request('status')
      if (!cancelled && open && result && !result.canDisconnect && ['disconnected', 'expired', 'error'].includes(result.status))
        void request('start')
    })
    // 弹窗打开时每 2 秒轮询扫码；弹窗收起时降频至 15 秒检查连接态，避免后台持续空打 RPC
    const timer = setInterval(() => {
      if (!cancelled) void request('status')
    }, open ? 2000 : 15_000)
    return () => {
      cancelled = true
      clearInterval(timer)
      cancelPending()
    }
  }, [open, request, cancelPending])
  const canDisconnect = state.status === 'connected' || Boolean(state.canDisconnect)
  const isError = state.status === 'error' || state.status === 'expired'
  return jsx('span', { children: [
    jsx('button', {
      type: 'button',
      className: isError ? 'ql-btn-ghost' : 'ql-btn-soft',
      onClick: () => setOpen(true),
      style: {
        border: isError ? `1px solid ${V11.coralBorder}` : `1px solid ${V11.greenBorder}`,
        borderRadius: 9,
        padding: '4px 9px',
        fontSize: 12,
        fontWeight: 580,
        color: V11.ink,
        background: isError ? V11.coralTint : V11.greenTint,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        flexShrink: 0,
      },
      children: buttonLabels[state.status] || '连接微信',
    }),
    // eslint-disable-next-line react-hooks/refs -- manual jsx() runtime call; dialog ref and click handler are never read during render
    open ? jsx('dialog', {
      ref: dialog,
      className: 'ql-dialog',
      'aria-labelledby': titleId,
      onCancel: () => setOpen(false),
      style: {
        border: `1px solid ${V11.line}`,
        borderRadius: 18,
        padding: 24,
        width: 'min(420px, calc(100vw - 40px))',
        color: V11.ink,
        background: V11.white,
        boxShadow: '0 24px 56px rgba(26, 28, 26, 0.2)',
      },
      children: [
        jsx('h2', { id: titleId, style: { margin: '0 0 8px', fontSize: 19, fontWeight: 700, color: V11.ink }, children: '把张姐接到微信' }),
        jsx('p', { style: { margin: '0 0 12px', fontSize: 13.5, color: V11.body, lineHeight: 1.6 }, children: '用本人微信扫码后，可以发票据、查账，并继续这台电脑上的财务事项。' }),
        jsx('p', {
          role: 'status',
          'aria-live': 'polite',
          style: {
            margin: '0 0 14px',
            padding: '6px 10px',
            borderRadius: 8,
            background: isError ? V11.coralTint : V11.greenTint,
            color: V11.ink,
            fontSize: 12.5,
            fontWeight: 600,
          },
          children: labels[state.status] || state.status,
        }),
        state.qrDataUrl ? jsx('img', {
          src: state.qrDataUrl,
          alt: '当前微信登录二维码',
          style: { display: 'block', width: '100%', maxWidth: 260, margin: '0 auto 12px', padding: 10, borderRadius: 12, border: `1px solid ${V11.line}`, background: V11.white, boxSizing: 'border-box' },
        }) : null,
        state.message ? jsx('p', { style: { fontSize: 13, lineHeight: 1.6, color: V11.body, margin: '8px 0 0' }, children: state.message }) : null,
        jsx('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }, children: [
          jsx('button', { type: 'button', className: 'ql-btn-ghost', style: V11_GHOST_BUTTON, onClick: () => setOpen(false), children: '关闭' }),
          canDisconnect
            ? jsx('button', { type: 'button', className: 'ql-btn-ghost', style: { ...V11_GHOST_BUTTON, borderColor: V11.coralBorder, background: V11.coralTint, color: V11.ink, fontWeight: 620 }, disabled: disconnecting, onClick: () => void disconnect(), children: disconnecting ? '正在断开…' : '断开连接' })
            // eslint-disable-next-line react-hooks/refs -- manual jsx() runtime call; request() only runs on click
            : jsx('button', { type: 'button', className: 'ql-btn-primary', style: V11_PRIMARY_BUTTON, disabled: state.status === 'loading', onClick: () => void request(state.status === 'disconnected' ? 'start' : 'refresh'), children: state.status === 'disconnected' ? '获取二维码' : '刷新二维码' }),
        ] }),
      ],
    }) : null,
  ] })
}


const ONBOARDING_TAB = 'moneycome-onboarding'
const SANDBOX_TAB = 'moneycome-tax-sandbox'
let sidebarRight: ClientInjectScope['sidebarRight']
let layoutHost: ClientInjectScope['layout']
const sandboxWidenedSessions = new Set<string>()
const workbenchWidenedSessions = new Set<string>()
const onboardingListeners = new Set<(sessionId: string, payload: { view?: OnboardingView }) => void>()
const onboardingTaxPreviews = new Map<string, { profile: unknown; draftId?: string }>()
const onboardingTaxSandboxes = new Map<string, TaxSandboxHostState>()
const onboardingTaxSandboxFrames = new Map<string, { seq: number; dataUrl: string }>()
const steps = ['企业信息', '记账准备', '工资社保', '确认建档']
const taxpayerTypes = { 'small-scale': '小规模纳税人', general: '一般纳税人', unknown: '待核实' }
const businessTypes = { goods: '买卖商品或有库存', production: '生产或加工', 'cross-border': '有境外往来或外币收付款', 'multiple-entities': '有多个经营主体', none: '以上都没有' }
const bankStates = { provided: '有银行账户', none: '没有银行账户', pending: '账户资料待补' }
const histories = { previous: '已有旧账', unrecorded: '成立后未记账', new: '刚成立' }
const payrollStates = { scheduled: '定期发工资', none: '暂时不发工资' }
const socialStates = { all: '所有人都交', partial: '部分人交', none: '都没交', unknown: '待核实' }
const currencies = { CNY: '人民币 (CNY)', USD: '美元 (USD)', HKD: '港元 (HKD)', EUR: '欧元 (EUR)', JPY: '日元 (JPY)', GBP: '英镑 (GBP)', SGD: '新加坡元 (SGD)', AUD: '澳元 (AUD)', CAD: '加拿大元 (CAD)' }
const readoutGrid = {
  display: 'grid', gap: '8px 16px', margin: 0,
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, max(11rem, 45%)), 1fr))',
}
const muted = 'var(--dsw-alias-label-secondary, #5F665D)'
const readoutBorder = `1px solid ${V11.line}`
const panelSectionStyle = V11_CARD_STYLE
const panelSectionHeading = { margin: '0 0 12px', fontSize: 14, fontWeight: 700, color: V11.ink }
const panelAction = { ...V11_GHOST_BUTTON, minHeight: 36 }
const panelInput = V11_INPUT_STYLE
const sectionLabels = {
  company: '公司资料', tax: '税务资料', bank: '银行账户', accounting: '记账准备', payroll: '工资社保',
}
const paydays = Object.fromEntries(Array.from({ length: 31 }, (_, index) => [index + 1, (index + 1) + ' 日']))
const blankAccount = () => ({ holder: '', number: '', bank: '', currency: 'CNY', openedOn: '' })

function refreshOnboarding(sessionId, view) {
  if (!view) return
  const preview = onboardingTaxPreviews.get(sessionId)
  if (preview && (view.completed || view.mode === 'manual' || (preview.draftId && preview.draftId !== view.draftId))) {
    onboardingTaxPreviews.delete(sessionId)
  }
  const sandbox = onboardingTaxSandboxes.get(sessionId)
  if (sandbox && (view.completed || view.mode === 'manual' || (sandbox.draftId && sandbox.draftId !== view.draftId))) {
    onboardingTaxSandboxes.delete(sessionId)
    onboardingTaxSandboxFrames.delete(sessionId)
    if (sandbox.sandbox?.connected || (sandbox.sandbox?.snapshots?.length ?? 0) > 0) {
      if (sandbox.flowId && sandbox.draftId) {
        void taxRequest('cancel', sandbox.flowId, sessionId, sandbox.draftId).catch(() => {})
      } else {
        sandbox.onCancel?.()
      }
    }
  }
  for (const update of onboardingListeners) update(sessionId, { view })
  if (view.completed) {
    closeTaxSandboxTab(sessionId, { focusOnboarding: true })
    void workbenchClient?.refresh(sessionId)
  } else if (view.mode === 'manual') {
    closeTaxSandboxTab(sessionId)
  }
}

function subscribeOnboarding(listener) {
  onboardingListeners.add(listener)
  return () => onboardingListeners.delete(listener)
}

function previewOnboardingTax(sessionId, profile, draftId) {
  if (profile) onboardingTaxPreviews.set(sessionId, { profile, draftId })
  else onboardingTaxPreviews.delete(sessionId)
  for (const update of onboardingListeners) update(sessionId, {})
}

function setRightbarWidthRatio(ratio: number, minChatClearance = 0, minWorkbenchWidth = 580) {
  const setRightbar = layoutHost?.panels?.setRightbar
  if (typeof setRightbar !== 'function') return false
  const vw = typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 0
  if (vw < 800) return false
  const desired = Math.max(minWorkbenchWidth, Math.round(vw * ratio))
  const maxSafe = minChatClearance > 0
    ? Math.min(Math.round(vw * 0.68), Math.max(640, vw - minChatClearance))
    : Math.round(vw * 0.72)
  const width = Math.min(desired, maxSafe)
  try {
    setRightbar(width)
    return true
  } catch {
    // 宿主不支持或当前处于折叠态时静默跳过
    return false
  }
}

function widenWorkbenchOnce(sessionId: string, force = false) {
  if (!sessionId || workbenchWidenedSessions.has(sessionId)) return
  if (!force && !sidebarRight?.isExpanded()) return
  workbenchWidenedSessions.add(sessionId)
  const applyWide = () => { setRightbarWidthRatio(0.62, 440, 820) }
  applyWide()
  setTimeout(applyWide, 80)
  setTimeout(applyWide, 240)
}

function closeTaxSandboxTab(sessionId: string, { focusOnboarding = false }: { focusOnboarding?: boolean } = {}) {
  const sidebar = sidebarRight
  if (!sidebar) return false
  const target = sidebar.commandTarget(null)
  const onScreen = !target || target.sessionId === sessionId
  const openList = sidebar.openTabs?.getSnapshot?.() ?? []
  const tabIds = openList
    .filter(item => item.kind === SANDBOX_TAB && (!item.sessionId || item.sessionId === sessionId))
    .map(item => item.tabId ?? item.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
  if (!tabIds.length && onScreen) {
    const active = sidebar.active?.()
    if (active?.kind === SANDBOX_TAB && typeof active.id === 'string' && active.id) {
      tabIds.push(active.id)
    }
  }
  if (!tabIds.length) {
    if (sandboxWidenedSessions.delete(sessionId)) setRightbarWidthRatio(0.62)
    return false
  }
  if (focusOnboarding && onScreen && target && sidebar.isExpanded()) {
    if (sidebar.active?.()?.kind === SANDBOX_TAB) sidebar.openTabFromTarget(ONBOARDING_TAB, target)
  }
  let closed = false
  if (typeof sidebar.close === 'function' && onScreen) {
    for (const tabId of tabIds) {
      try {
        sidebar.close(tabId)
        closed = true
      } catch {
        // 宿主状态竞态时静默跳过
      }
    }
  }
  if (sandboxWidenedSessions.delete(sessionId)) setRightbarWidthRatio(0.62)
  return closed
}

function openTaxSandbox(sessionId: string) {
  const sidebar = sidebarRight
  const target = sidebar?.commandTarget(null)
  if (!sidebar || !target || target.sessionId !== sessionId) return false
  const alreadyActive = sidebar.isExpanded() && sidebar.active()?.kind === SANDBOX_TAB
  if (!alreadyActive) sidebar.openTabFromTarget(SANDBOX_TAB, target)
  // 打开沙箱页时自动把右侧栏拉到宿主最大安全比例（70%），呈现完整高清画面
  sandboxWidenedSessions.add(sessionId)
  setRightbarWidthRatio(0.7)
  setTimeout(() => setRightbarWidthRatio(0.7), 60)
  return true
}

function updateOnboardingTaxSandbox(sessionId: string, next: TaxSandboxHostState | null) {
  const prevPhase = onboardingTaxSandboxes.get(sessionId)?.phase
  if (next) {
    onboardingTaxSandboxes.set(sessionId, next)
    if (next.sandbox?.frameDataUrl) {
      onboardingTaxSandboxFrames.set(sessionId, { seq: next.sandbox.frameSeq || 0, dataUrl: next.sandbox.frameDataUrl })
    }
  } else {
    onboardingTaxSandboxes.delete(sessionId)
    onboardingTaxSandboxFrames.delete(sessionId)
  }
  const nextPhase = next?.phase
  const isFilingCheck = next?.draftId === 'filing-check'
  const enteringLive = Boolean(next && nextPhase && ['opening', 'waiting', 'reading'].includes(nextPhase)
    && (!prevPhase || !['opening', 'waiting', 'reading'].includes(prevPhase)))
  if (enteringLive && next?.sandbox?.mode !== 'window') {
    openTaxSandbox(sessionId)
  } else if (nextPhase === 'ready' && prevPhase !== 'ready' && !isFilingCheck) {
    openOnboarding(sessionId)
    if (sandboxWidenedSessions.delete(sessionId)) {
      setRightbarWidthRatio(0.48)
    }
  }
  for (const update of onboardingListeners) update(sessionId, {})
}

function toggleOnboardingSidebar(sessionId: string) {
  const sidebar = sidebarRight
  const target = sidebar?.commandTarget(null)
  if (!sidebar || !target || target.sessionId !== sessionId) return false
  if (sidebar.isExpanded() && sidebar.active()?.kind === ONBOARDING_TAB) {
    if (typeof sidebar.close === 'function') {
      sidebar.close()
      return false
    }
    if (typeof sidebar.collapse === 'function') {
      sidebar.collapse()
      return false
    }
    return true
  }
  sidebar.openTabFromTarget(ONBOARDING_TAB, target)
  if (workbenchClient.getState(sessionId)?.snapshot?.ready) widenWorkbenchOnce(sessionId, true)
  return true
}

function openOnboarding(sessionId: string, { view }: { view?: OnboardingView; mode?: string } = {}) {
  refreshOnboarding(sessionId, view)
  const sidebar = sidebarRight
  const target = sidebar?.commandTarget(null)
  if (!sidebar || !target || target.sessionId !== sessionId) return false
  if (sidebar.isExpanded() && sidebar.active()?.kind === ONBOARDING_TAB) {
    if (workbenchClient.getState(sessionId)?.snapshot?.ready) widenWorkbenchOnce(sessionId, true)
    return true
  }
  sidebar.openTabFromTarget(ONBOARDING_TAB, target)
  if (workbenchClient.getState(sessionId)?.snapshot?.ready) widenWorkbenchOnce(sessionId, true)
  return true
}

const WORKBENCH_MUTATING_TOOLS = new Set([
  'moneycome_record_entry',
  'moneycome_void_voucher',
  'moneycome_reverse_voucher',
  'moneycome_add_evidence',
  'moneycome_import_statement',
  'moneycome_link_statement',
  'moneycome_rename_bank_account',
  'moneycome_check_invoice',
  'moneycome_set_opening_balances',
  'moneycome_open_book',
  'moneycome_close_period',
  'moneycome_work_matter',
  'moneycome_funds_schedule',
  'moneycome_historical_handoff',
  'moneycome_set_company_facts',
  'moneycome_onboarding',
  'moneycome_payroll',
  'moneycome_benefits',
  'moneycome_tax_work',
  'moneycome_receipt_match',
  'moneycome_company_report',
  'moneycome_historical_backfill',
  'moneycome_read_upload',
  'moneycome_read_referenced_pdf',
])

const REAL_BUSINESS_GUIDE_RETIRE_TOOLS = new Set([
  'moneycome_read_upload',
  'moneycome_read_referenced_pdf',
  'moneycome_import_statement',
  'moneycome_check_invoice',
  'moneycome_record_entry',
  'moneycome_add_evidence',
  'moneycome_payroll',
])

const WORKING_TOOL_META: Readonly<Record<string, { readonly label: string; readonly short: string; readonly target?: 'sankey' | 'progress' | 'funds' | 'reports' | 'archive' }>> = {
  moneycome_onboarding: { label: '正在推进企业建档与档案核对…', short: '核对档案', target: 'progress' },
  moneycome_set_opening_balances: { label: '正在核对并录入期初余额…', short: '录入期初', target: 'funds' },
  moneycome_set_company_facts: { label: '正在更新企业财税事实设置…', short: '更新档案', target: 'progress' },
  moneycome_read_upload: { label: '正在读取并识别上传原件…', short: '读取原件', target: 'archive' },
  moneycome_read_referenced_pdf: { label: '正在读取并解析附件原件…', short: '读取原件', target: 'archive' },
  moneycome_check_invoice: { label: '正在核验发票抬头、金额与税额…', short: '核验发票', target: 'archive' },
  moneycome_import_statement: { label: '正在自查并导入银行对账单流水…', short: '导入流水', target: 'funds' },
  moneycome_unrecorded_statement_lines: { label: '正在整理待认领的银行流水…', short: '核对流水', target: 'funds' },
  moneycome_link_statement: { label: '正在把银行流水关联到对应凭证…', short: '关联流水', target: 'funds' },
  moneycome_receipt_match: { label: '正在核对分次回款与收款凭证…', short: '核对回款', target: 'funds' },
  moneycome_record_entry: { label: '正在匹配规则并生成会计凭证…', short: '记账凭证', target: 'sankey' },
  moneycome_void_voucher: { label: '正在作废误记凭证…', short: '作废凭证', target: 'sankey' },
  moneycome_reverse_voucher: { label: '正在编制冲销凭证…', short: '冲销凭证', target: 'sankey' },
  moneycome_add_evidence: { label: '正在补挂合同或凭据原件…', short: '补挂凭据', target: 'archive' },
  moneycome_work_matter: { label: '正在更新跨会话财务待办…', short: '更新待办', target: 'progress' },
  moneycome_funds_schedule: { label: '正在登记资金收付安排…', short: '登记收付', target: 'funds' },
  moneycome_payroll: { label: '正在核对工资表、社保与个税…', short: '核对工资', target: 'progress' },
  moneycome_benefits: { label: '正在核对社保与公积金缴费明细…', short: '核对社保', target: 'progress' },
  moneycome_tax_work: { label: '正在核算本期报税底稿与回执…', short: '核算报税', target: 'reports' },
  moneycome_upcoming: { label: '正在核查近期税费申报截止日…', short: '检查征期', target: 'reports' },
  moneycome_read_balances: { label: '正在汇总科目余额明细…', short: '汇总余额', target: 'reports' },
  moneycome_read_profit: { label: '正在核算本期与本年累计利润…', short: '核算利润', target: 'sankey' },
  moneycome_financial_statements: { label: '正在汇总资产负债表与利润表…', short: '汇总报表', target: 'reports' },
  moneycome_closing_check: { label: '正在执行月末结账体检…', short: '结账体检', target: 'progress' },
  moneycome_close_period: { label: '正在执行月末结转并锁定账期…', short: '月末结账', target: 'progress' },
  moneycome_company_report: { label: '正在编制月度资产负债表与利润表…', short: '生成报表', target: 'reports' },
  moneycome_export_review_pack: { label: '正在打包全套复核材料…', short: '打包复核', target: 'reports' },
  moneycome_historical_backfill: { label: '正在处理历史缺月补账…', short: '历史补账', target: 'sankey' },
  moneycome_work_briefing: { label: '正在汇总老板财务工作汇报…', short: '生成简报', target: 'reports' },
  moneycome_book_status: { label: '正在核对当前账本进度…', short: '核对进度', target: 'progress' },
  ask_user_question: { label: '等待您在左对话点选确认…', short: '待您确认', target: 'progress' },
}

function watchOnboarding(sessionId) {
  const source = sessions?.binding(sessionId)?.eventSource
  if (!source) return
  let revision = source.getSnapshot().revision
  const starts = new Set()
  const openings = new Set()
  const mutatingCalls = new Set()
  let mutatedInTurn = false
  let refreshTimer: ReturnType<typeof setTimeout> | null = null
  let stepSeq = 0
  let currentLabel = '张姐正在处理您的对话安排…'
  const turnSteps: Array<{
    id: string
    label: string
    target?: 'sankey' | 'progress' | 'funds' | 'reports' | 'archive'
    inFlight: number
    count: number
  }> = []
  const callToStep = new Map<string, string>()

  const pushWorkingStatus = () => {
    const running = [...turnSteps].reverse().find(s => s.inFlight > 0)
    const activeTarget = running?.target ?? turnSteps[turnSteps.length - 1]?.target
    const steps = turnSteps.slice(-5).map(s => ({
      id: s.id,
      label: s.label,
      ...(s.target ? { target: s.target } : {}),
      status: (s.inFlight > 0 ? 'running' : 'done') as 'running' | 'done',
      count: s.count,
    }))
    workbenchClient?.setWorkingStatus?.(sessionId, {
      active: true,
      label: currentLabel,
      ...(activeTarget ? { activeTarget } : {}),
      ...(steps.length > 0 ? { steps } : {}),
    })
  }

  const resetTurnSteps = () => {
    turnSteps.length = 0
    callToStep.clear()
    currentLabel = '张姐正在处理您的对话安排…'
  }

  const scheduleWorkbenchRefresh = (immediate = false) => {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer)
      refreshTimer = null
    }
    if (immediate) {
      void workbenchClient?.refresh(sessionId)
      return
    }
    refreshTimer = setTimeout(() => {
      refreshTimer = null
      void workbenchClient?.refresh(sessionId)
    }, 180)
  }

  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      scheduleWorkbenchRefresh(false)
    }
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisibility)
  }

  const unsubscribe = source.subscribe(() => {
    const next = source.getSnapshot()
    if (next.revision === revision) return
    const incremental = next.revision === revision + 1
    revision = next.revision
    // Loading conversation history or replace must clear stale in-flight working indicators.
    if (!incremental || next.change.kind === 'replace') {
      starts.clear()
      openings.clear()
      mutatingCalls.clear()
      mutatedInTurn = false
      resetTurnSteps()
      workbenchClient?.setWorkingStatus?.(sessionId, null)
    }
    if (!incremental || next.change.kind !== 'append') return
    for (const { event } of next.change.entries) {
      if (event.type === 'turn/start') {
        resetTurnSteps()
        pushWorkingStatus()
      }
      if (event.type === 'turn/end') {
        const shouldRefresh = event.data?.reason?.kind === 'completed' || mutatedInTurn
        starts.clear()
        openings.clear()
        mutatingCalls.clear()
        mutatedInTurn = false
        resetTurnSteps()
        workbenchClient?.setWorkingStatus?.(sessionId, null)
        if (shouldRefresh) scheduleWorkbenchRefresh(true)
      }
      if (event.type === 'tool/call') {
        const toolName = event.data?.name
        const callId = event.data?.callId
        if (typeof toolName === 'string' && Object.hasOwn(WORKING_TOOL_META, toolName)) {
          const meta = WORKING_TOOL_META[toolName]!
          currentLabel = meta.label
          const lastStep = turnSteps[turnSteps.length - 1]
          if (lastStep && lastStep.label === meta.short) {
            lastStep.inFlight += 1
            lastStep.count += 1
            if (typeof callId === 'string') callToStep.set(callId, lastStep.id)
          } else {
            const id = `step-${++stepSeq}`
            turnSteps.push({
              id,
              label: meta.short,
              ...(meta.target ? { target: meta.target } : {}),
              inFlight: 1,
              count: 1,
            })
            if (typeof callId === 'string') callToStep.set(callId, id)
          }
          pushWorkingStatus()
        }
        if (typeof toolName === 'string' && REAL_BUSINESS_GUIDE_RETIRE_TOOLS.has(toolName)) {
          const curPractice = workbenchClient?.getState?.(sessionId)?.snapshot?.practice
          if (curPractice && !curPractice.guideDismissed && !curPractice.allDone) {
            void workbenchClient?.dismissPracticeGuide?.(sessionId)
          }
        }
        if (toolName === 'moneycome_onboarding' && callId) {
          const action = parseJson(event.data.arguments)?.action
          if (action === 'start') starts.add(callId)
          if (action === 'confirm' || action === 'complete') openings.add(callId)
        }
        if (toolName === 'moneycome_set_opening_balances' && callId) openings.add(callId)
        if (typeof toolName === 'string' && WORKBENCH_MUTATING_TOOLS.has(toolName) && callId) {
          mutatingCalls.add(callId)
        }
      }
      if (event.type !== 'tool/result') continue
      const callId = extractToolCallId(event)
      if (!callId) continue
      const finishedStepId = callToStep.get(callId)
      if (finishedStepId) {
        callToStep.delete(callId)
        const targetStep = turnSteps.find(s => s.id === finishedStepId)
        if (targetStep && targetStep.inFlight > 0) {
          targetStep.inFlight -= 1
          pushWorkingStatus()
        }
      }
      const showOnboarding = starts.delete(callId)
      const refreshHandoff = openings.delete(callId)
      const isMutating = mutatingCalls.delete(callId)
      if (!showOnboarding && !refreshHandoff && !isMutating) continue
      const result = safeParseJsonObject(extractToolText(event) ?? toolResultText(event))
      if (result?.accepted !== true) continue
      if (showOnboarding && result.card) openOnboarding(sessionId)
      if (refreshHandoff) void onboardingRequest(sessionId, 'status')
        .then(view => refreshOnboarding(sessionId, view), () => {})
      if (isMutating && result.preview !== true) {
        mutatedInTurn = true
        scheduleWorkbenchRefresh(false)
      }
    }
  })

  return () => {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer)
      refreshTimer = null
    }
    workbenchClient?.setWorkingStatus?.(sessionId, null)
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibility)
    }
    unsubscribe?.()
  }
}

function useCurrentOnboardingReply(sessionId: string, turn: number) {
  const source = sessions?.binding(sessionId)?.eventSource
  const subscribe = useCallback((listener: () => void) => source?.subscribe(listener) ?? (() => {}), [source])
  const snapshot = useCallback(() => {
    const latest = source?.getSnapshot().entries.findLast(({ event }) =>
      event.type === 'turn/start' || event.type === 'turn/end')?.event
    return latest?.type === 'turn/end' && latest.data?.turn === turn && latest.data?.reason?.kind === 'completed'
  }, [source, turn])
  return useSyncExternalStore(subscribe, snapshot)
}

function sendOnboardingReply(sessionId, text) {
  const conversation = sessions?.scope(sessionId)?.get('conversation')
  if (!conversation) throw Error('当前对话暂时无法发送消息。')
  // 左对话点击任何交互卡发送业务指令时，右侧工作台立即切回主视图，方便直接观看实时进度与桑基图变化
  if (workbenchClient.getState(sessionId)?.snapshot?.ready) {
    workbenchClient.setSubpage(sessionId, 'home')
  }
  return conversation.send(text)
}

function pickOnboardingAttachment(sessionId) {
  const input = sessions?.scope(sessionId)?.get('conversation')?.input
  if (typeof input?.pickFiles !== 'function' || !input.canPickFiles?.(sessionId)) return false
  input.pickFiles(sessionId)
  return true
}

async function onboardingRequest(
  sessionId: string,
  action: string,
  extra: Record<string, unknown> = {},
  signal = AbortSignal.timeout(action === 'recognize' ? 120000 : 10000),
): Promise<Record<string, unknown> & OnboardingView> {
  if (!connection) throw Error('建档服务还没就绪，请稍后重试。')
  const result = await connection.rpc.call('/api', 'qianlai/company-onboarding', { action, sessionId, ...extra }, signal)
  if (!result.ok) throw Error(result.error.message)
  const value = result.value as Record<string, unknown> | undefined
  if (value?.accepted !== true) throw Object.assign(Error(String(value?.message || '建档操作未完成，请重试。')), {
    code: value?.code, details: value?.details,
  })
  return value as Record<string, unknown> & OnboardingView
}

function readOnboardingFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1])
    reader.onerror = () => reject(Error('未能读取这份文件。'))
    reader.onabort = () => reject(Error('文件读取已取消。'))
    reader.readAsDataURL(file)
  })
}

async function taxRequest(action, id, sessionId, draftId, extra = {}, signal = AbortSignal.timeout(10000)) {
  if (!connection) throw Error('建档服务还没就绪，请稍后重试。')
  const result = await connection.rpc.call('/api', 'qianlai/tax-onboarding', { action, id, sessionId, draftId, ...extra }, signal)
  if (!result.ok) throw Error(result.error.message)
  return result.value
}

function readoutRow(label, value) {
  return jsx('div', { children: [
    jsx('dt', { style: { color: muted, fontSize: 12 }, children: label }),
    jsx('dd', { style: { margin: '2px 0 0', overflowWrap: 'anywhere' }, children: value || '待补' }),
  ] }, label)
}

function readoutGroup(title, rows) {
  return jsx('section', { style: panelSectionStyle, children: [
    jsx('h3', { style: panelSectionHeading, children: title }),
    jsx('dl', { style: readoutGrid, children: rows }),
  ] })
}

function sectionValues(view, section) {
  const { enterprise, accounting, payroll } = view
  const accountValues = account => ({ ...blankAccount(), ...account, number: '' })
  switch (section) {
    case 'company':
      return { companyName: enterprise?.companyName ?? '', taxId: enterprise?.taxId ?? '',
        establishedOn: enterprise?.establishedOn ?? '', business: enterprise?.business ?? [] }
    case 'tax':
      return Object.fromEntries(TAX_FIELDS.map(({ key }) => [key,
        key === 'taxpayerIdentity' && enterprise?.[key] === 'unknown' ? '' : enterprise?.[key] ?? '']))
    case 'bank':
      return { bankStatus: enterprise?.bankStatus ?? '', accounts: (enterprise?.accounts ?? []).map(accountValues) }
    case 'accounting':
      return { history: accounting?.history ?? '', lastMonth: accounting?.lastMonth ?? '', startMonth: accounting?.startMonth ?? '' }
    case 'payroll':
      return { payroll: payroll?.payroll ?? '', payday: payroll?.payday ?? '', social: payroll?.social ?? '' }
    default:
      return {}
  }
}

const sameDraftValue = (left, right) => JSON.stringify(left) === JSON.stringify(right)

function serializeSectionPatch(changed) {
  if (!changed.accounts) return changed
  return { ...changed, accounts: changed.accounts.map(({ id, holder, bank, currency, openedOn, number }) => ({
    ...(id ? { id } : {}), holder, bank, currency, openedOn, ...(number ? { number } : {}),
  })) }
}

function pendingTaxPreviewValue(profile: Record<string, unknown> | undefined, fieldName: string): string {
  if (!profile) return ''
  const map: Record<string, unknown> = {
    companyName: profile.companyName,
    taxId: profile.taxId,
    establishedOn: profile.establishedOn,
    taxAuthority: profile.authority,
    taxpayerIdentity: profile.taxpayerQualification,
    taxStatus: profile.taxpayerStatus || profile.registrationStatus,
    incomeMethod: profile.incomeMethod,
    accountingSystem: profile.accountingSystem,
  }
  const value = map[fieldName]
  return typeof value === 'string' ? value.trim() : ''
}

function OnboardingEditor({ sessionId, view, section, profile = undefined }: { sessionId: string; view: OnboardingView; section: string; profile?: Record<string, unknown> }) {
  const errorPrefix = useId()
  const [edits, setEdits] = useState<Record<string, { value: unknown; initial: unknown }>>({})
  const [error, setError] = useState('')
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({})
  const [serverIssue, setServerIssue] = useState<{ name: string; message: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [recognizing, setRecognizing] = useState(false)
  const pendingSave = useRef(false)
  const uploadInput = useRef<HTMLInputElement | null>(null)
  const officialTax = view.enterprise?.officialTax
  const uploadKind = !officialTax && section === 'company' ? 'license' : !officialTax && section === 'tax' ? 'tax' : null
  const current = sectionValues(view, section)
  const changed = Object.entries(edits).filter(([key, edit]) => !sameDraftValue(current[key], edit.value))
  const patch = Object.fromEntries(changed.map(([key, { value }]) => [key, value]))
  const input = { ...current, ...patch }
  const conflicts = new Set(changed.filter(([key, edit]) => !sameDraftValue(current[key], edit.initial)).map(([key]) => key))
  const title = sectionLabels[section]

  function inputErrors() {
    const candidates = {}
    if (section === 'bank' && input.bankStatus === 'provided') {
      for (const [index, account] of input.accounts.entries()) {
        for (const key of ['holder', 'bank', 'number', 'currency', 'openedOn']) {
          const message = onboardingFieldError(key, account[key], { savedNumber: Boolean(account.id && account.maskedNumber) })
          if (message) candidates['account-' + index + '-' + key] = message
        }
      }
    } else {
      for (const key of ['taxId', 'establishedOn', 'startMonth']) {
        const message = onboardingFieldError(key, input[key], {
          lastMonth: input.history === 'previous' ? input.lastMonth : undefined,
        })
        if (message) candidates[key] = message
      }
    }
    return candidates
  }

  const errors = inputErrors()

  function change(key: string | Record<string, unknown>, value?: unknown) {
    const changes = typeof key === 'string' ? { [key]: value } : key
    setError('')
    setServerIssue(null)
    setNotice('')
    setEdits(previous => {
      const next = { ...previous }
      for (const [name, proposed] of Object.entries(changes)) {
        if (sameDraftValue(current[name], proposed)) delete next[name]
        else next[name] = { value: proposed, initial: previous[name]?.initial ?? current[name] }
      }
      return next
    })
  }

  async function save(form) {
    if (pendingSave.current || !changed.length) return
    if (section === 'tax') {
      const detail = TAX_FIELDS.find(field => field.requiredWhen && input[field.requiredWhen] === '其他' && !input[field.key]?.trim())
      if (detail) {
        setError('请填写' + detail.label + '。')
        form?.elements.namedItem(detail.key)?.focus()
        return
      }
    }
    const invalid = Object.keys(errors).filter(key => !key.startsWith('account-') || Object.hasOwn(patch, 'accounts'))
    if (invalid.length) {
      setReviewed(previous => ({ ...previous, ...Object.fromEntries(invalid.map(key => [key, true])) }))
      form?.elements.namedItem(invalid[0])?.focus()
      return
    }
    pendingSave.current = true
    setSaving(true)
    setError('')
    setServerIssue(null)
    setNotice('')
    const submittedPatch = { ...patch }
    try {
      const draft = await onboardingRequest(sessionId, 'edit-section', {
        draftId: view.draftId, revision: view.revision, section, input: serializeSectionPatch(submittedPatch),
      })
      onboardingTaxPreviews.delete(sessionId)
      refreshOnboarding(sessionId, draft)
      // 仅清除本次已提交且期间未被再次修改的键，保留保存飞行期间用户新输入的编辑
      setEdits(prev => {
        const remaining: Record<string, { value: unknown; initial: unknown }> = {}
        for (const [k, v] of Object.entries(prev)) {
          if (!Object.hasOwn(submittedPatch, k) || v.value !== submittedPatch[k]) remaining[k] = v
        }
        return remaining
      })
      setNotice('已保存到建档草稿')
    } catch (error) {
      const err = error as Error & { code?: string; details?: { field?: string; index?: number } }
      const { field, index } = err.details ?? {}
      if (section === 'bank' && Number.isInteger(index) && ['holder', 'number', 'bank', 'currency', 'openedOn'].includes(field ?? '')) {
        const name = 'account-' + index + '-' + field
        setServerIssue({ name, message: err.message })
        form?.elements.namedItem(name)?.focus()
      } else setError(err.message)
      if (['DRAFT_STALE', 'ONBOARDING_CHANGED'].includes(err.code ?? '')) {
        try { refreshOnboarding(sessionId, await onboardingRequest(sessionId, 'status')) } catch { /* Keep the input for retry. */ }
      }
    } finally {
      pendingSave.current = false
      setSaving(false)
    }
  }

  const field = (
    label: string,
    name: string,
    options: {
      type?: string
      list?: Record<string, string>
      locked?: boolean
      fullWidth?: boolean
      placeholder?: string
      maxLength?: number
      required?: boolean
      value?: unknown
      set?: (next: unknown) => void
    } = {},
  ) => {
    const { type = 'text', list, locked, fullWidth, placeholder, maxLength, required = false,
      value = locked ? current[name] : input[name], set = next => change(name, next) } = options
    const fieldError = !locked && ((reviewed[name] && errors[name]) || (serverIssue?.name === name && serverIssue.message))
    const pendingPreview = !locked && !edits[name] ? pendingTaxPreviewValue(profile, name) : ''
    const hasPendingPreview = Boolean(pendingPreview && String(value ?? '').trim() !== pendingPreview)
    const errorId = errorPrefix + '-' + name + '-error'
    const fieldId = errorPrefix + '-' + name
    const isDate = type === 'date' || type === 'month'
    const isList = Boolean(list)
    const props = { id: fieldId, name, value: value ?? '', 'aria-required': required || undefined,
      disabled: saving || Boolean(list && !Object.keys(list).length),
      onChange: event => set(event.target.value), onBlur: () => setReviewed(previous => ({ ...previous, [name]: true })),
      'aria-invalid': fieldError ? true : undefined, 'aria-describedby': fieldError ? errorId : undefined,
      style: fieldError
        ? { ...panelInput, borderColor: V11.danger }
        : hasPendingPreview
          ? { ...panelInput, borderColor: V11.greenBorder, background: V11.greenTint }
          : panelInput }
    const selectOptions = list ? Object.entries(list).map(([key, text]) => ({ value: key, label: text })) : []
    return jsx(isDate || isList ? 'div' : 'label', { style: { display: 'grid', alignContent: 'start', gap: 4, minWidth: 0,
      ...(fullWidth ? { gridColumn: '1 / -1' } : {}) }, children: [
      jsx((isDate || isList) && !locked ? 'label' : 'span', { htmlFor: (isDate || isList) && !locked ? fieldId : undefined,
        style: { color: muted, fontSize: 12 }, children: label }),
      locked ? jsx('span', { title: '来自已核对的税务资料', style: { overflowWrap: 'anywhere' }, children: value || '待补' }) : list
        ? jsx(QianlaiSelect, { ...props, required, placeholder: placeholder || '请选择', options: selectOptions })
        : isDate
          ? jsx(OnboardingDateInput, { ...props, type, label, establishedOn: view.enterprise?.establishedOn,
            lastMonth: input.history === 'previous' ? input.lastMonth : undefined })
          : jsx('input', { ...props, type, placeholder, maxLength, autoComplete: 'off',
            inputMode: name.endsWith('-number') ? 'numeric' : undefined }),
      hasPendingPreview ? jsx('span', {
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '2px 8px',
          borderRadius: 6,
          background: V11.greenTint,
          border: `1px solid ${V11.greenBorder}`,
          color: V11.ink,
          fontSize: 11.5,
          fontWeight: 600,
          overflowWrap: 'anywhere',
        },
        children: `✓ 税务局已提取（待确认）：${pendingPreview}`,
      }) : null,
      fieldError ? jsx('span', { id: errorId, role: 'alert', style: { color: V11.danger, fontSize: 12 }, children: fieldError }) : null,
      !locked && conflicts.has(name) ? jsx('span', { style: { color: muted, fontSize: 12, overflowWrap: 'anywhere' },
        children: '草稿当前值 · ' + (list?.[current[name]] || current[name] || '待补') }) : null,
    ] }, name)
  }

  const updateAccount = (index, key, value) =>
    change('accounts', input.accounts.map((account, row) => row === index ? { ...account, [key]: value } : account))
  let fields
  switch (section) {
    case 'company':
      fields = [
        field('企业全称', 'companyName', { maxLength: 200, fullWidth: true, locked: Boolean(officialTax) }),
        field('统一社会信用代码', 'taxId', { maxLength: 18, locked: Boolean(officialTax) }),
        field('成立日期', 'establishedOn', { type: 'date' }),
        jsx('fieldset', { style: { gridColumn: '1 / -1', border: 0, margin: 0, padding: 0, minWidth: 0 }, children: [
          jsx('legend', { style: { color: muted, fontSize: 12, marginBottom: 6 }, children: '实际经营' }),
          jsx('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }, children: Object.entries(businessTypes).map(([key, label]) => jsx('label', {
            style: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 30 },
            children: [jsx('input', {
              type: 'checkbox', name: 'business', value: key, checked: input.business.includes(key), disabled: saving,
              onChange: event => {
                const business = input.business.filter(item => item !== key && item !== 'none')
                change('business', event.target.checked ? key === 'none' ? ['none'] : [...business, key] : input.business.filter(item => item !== key))
              },
            }), label],
          }, key)) }),
        ] }),
      ]
      break
    case 'tax': {
      const lockedFields = {
        taxpayerIdentity: officialTax?.taxpayerIdentity && officialTax.taxpayerIdentity !== 'unknown',
        taxAuthority: officialTax?.taxAuthority, taxStatus: officialTax?.taxStatus,
        incomeMethod: officialTax?.incomeMethod, accountingSystem: officialTax?.accountingSystem,
      }
      fields = [
        ...TAX_FIELDS.filter(item => !item.requiredWhen || input[item.requiredWhen] === '其他').map(item => {
          const list = item.options && Object.fromEntries(item.options.map(({ value, label }) => [value, label]))
          const locked = !!lockedFields[item.key]
          return field(item.label, item.key, {
            list, locked, required: true, maxLength: item.maxLength,
            fullWidth: item.key === 'taxAuthority' || Boolean(item.requiredWhen),
            ...(item.requiredWhen ? { placeholder: '请按税务登记资料填写' } : {}),
            ...(locked && list ? { value: list[current[item.key]] ?? current[item.key] } : {}),
          })
        }),
      ]
      break
    }
    case 'bank':
      fields = [
        field('账户情况', 'bankStatus', { list: bankStates }),
        ...(input.bankStatus === 'provided' ? [
          ...input.accounts.map((account, index) => jsx('fieldset', {
            style: { gridColumn: '1 / -1', border: readoutBorder, borderRadius: 10, margin: 0, padding: '10px 12px', minWidth: 0 },
            children: [
              jsx('legend', { style: { fontSize: 12, color: muted }, children: account.maskedNumber || '银行账户 ' + (index + 1) }),
              jsx('div', { style: readoutGrid, children: (
                [
                  ['账户户名', 'holder', { maxLength: 200 }],
                  ['开户行', 'bank', { maxLength: 200 }],
                  ['银行账号', 'number', { maxLength: 48, placeholder: account.maskedNumber ? '留空保留 ' + account.maskedNumber : undefined }],
                  ['币种', 'currency', { maxLength: 3 }],
                  ['开户日期', 'openedOn', { type: 'date' }],
                ] as Array<[string, string, Record<string, unknown>]>
              ).map(([label, key, options]) => field(label, 'account-' + index + '-' + key,
                { ...options, value: account[key], set: value => updateAccount(index, key, value) })) }),
              jsx('button', { type: 'button', style: { ...panelAction, marginTop: 8 }, disabled: saving,
                onClick: () => {
                  // 移除账户后清理按索引存储的校验态，避免旧账户报错张冠李戴到后移的下一账户
                  setReviewed(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith('account-'))))
                  setServerIssue(prev => (prev?.name?.startsWith('account-') ? null : prev))
                  change('accounts', input.accounts.filter((_, row) => row !== index))
                }, children: '移除账户' }),
            ],
          }, account.id ?? index)),
          jsx('div', { style: { gridColumn: '1 / -1' }, children: jsx('button', {
            type: 'button', style: panelAction, disabled: saving || input.accounts.length >= 20,
            onClick: () => change('accounts', [...input.accounts, blankAccount()]), children: '新增账户',
          }) }),
        ] : []),
      ]
      break
    case 'accounting':
      fields = [
        field('旧账情况', 'history', { list: histories }),
        input.history === 'previous' ? field('旧账做到的月份', 'lastMonth', { type: 'month' }) : null,
        field('开始记账的月份', 'startMonth', { type: 'month' }),
      ]
      break
    case 'payroll':
      fields = [field('发薪安排', 'payroll', { list: payrollStates }),
        input.payroll === 'scheduled' ? field('每月发薪日', 'payday', { list: paydays }) : null,
        field('社保情况', 'social', { list: socialStates })]
      break
  }
  async function recognizeUpload(file) {
    if (!file || !uploadKind || recognizing || saving) return
    if (file.size > 8 * 1024 * 1024) {
      setError('请选择 8 MB 以内的文件。')
      return
    }
    setRecognizing(true)
    setError('')
    setServerIssue(null)
    setNotice('正在识别 ' + file.name + '…')
    try {
      const base64 = await readOnboardingFile(file)
      const res = await onboardingRequest(sessionId, 'recognize', {
        draftId: view.draftId,
        revision: view.revision,
        kind: uploadKind,
        file: { name: file.name, mimeType: file.type || '', base64 },
      })
      const recognizedFields = res.fields && typeof res.fields === 'object' ? res.fields : {}
      // 保留识别飞行期间用户已经手动编辑的字段，不静默覆盖手填内容
      const allowed = Object.fromEntries(
        Object.entries(recognizedFields).filter(
          ([key, val]) => Object.hasOwn(current, key) && !Object.hasOwn(edits, key) && typeof val === 'string' && val.trim(),
        ),
      )
      const count = Object.keys(allowed).length
      if (count > 0) {
        change(allowed)
        setNotice(file.name + ' · 已识别 ' + count + ' 项，请核对后点击「保存」。')
      } else {
        setNotice(file.name + ' · 未读到可直接填入本组的字段，请手动补充。')
      }
    } catch (err) {
      setNotice('')
      setError((err as Error)?.message || '证件识别未完成，请重试或手动填写。')
    } finally {
      setRecognizing(false)
      if (uploadInput.current) uploadInput.current.value = ''
    }
  }

  // eslint-disable-next-line react-hooks/refs -- manual jsx() runtime call; form onSubmit, file input ref, and click handler are never read during render
  return jsx('form', {
    'aria-label': title, style: panelSectionStyle,
    onSubmit: event => { event.preventDefault(); void save(event.currentTarget) },
    children: [
      jsx('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }, children: [
        jsx('h3', { style: { ...panelSectionHeading, margin: 0 }, children: title }),
        uploadKind ? jsx('span', { style: { display: 'inline-flex', alignItems: 'center' }, children: [
          // eslint-disable-next-line react-hooks/refs -- manual jsx() runtime call; attaching DOM ref
          jsx('input', {
            ref: uploadInput,
            type: 'file',
            accept: '.pdf,image/png,image/jpeg,image/webp',
            style: { display: 'none' },
            onChange: event => { void recognizeUpload(event.target.files?.[0]) },
          }),
          // eslint-disable-next-line react-hooks/refs -- manual jsx() runtime call; uploadInput.current is only read inside onClick
          jsx('button', {
            type: 'button',
            className: 'ql-btn-soft',
            disabled: saving || recognizing,
            onClick: () => uploadInput.current?.click(),
            style: { ...V11_SOFT_GREEN_BUTTON, minHeight: 28, padding: '3px 10px', fontSize: 12 },
            children: recognizing ? '识别中…' : uploadKind === 'license' ? '从执照识别' : '从税务表识别',
          }),
        ] }) : null,
      ] }),
      jsx('div', { style: { ...readoutGrid, gap: '12px 16px' }, children: fields }),
      error ? jsx('p', { role: 'alert', style: { margin: '10px 0 0', color: V11.danger }, children: error }) : null,
      notice ? jsx('p', { role: 'status', style: { color: muted, margin: '10px 0 0' }, children: notice }) : null,
      changed.length ? jsx('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 }, children: [
        jsx('span', { role: 'status', style: { marginInlineEnd: 'auto', color: muted, fontSize: 12 },
          children: conflicts.size ? '资料有更新，已保留你的输入。保存前请核对。' : '有未保存的修改' }),
        jsx('button', { type: 'button', className: 'ql-btn-ghost', style: panelAction, disabled: saving, onClick: () => {
          setEdits({})
          setReviewed({})
          setServerIssue(null)
          setError('')
        }, children: '放弃修改' }),
        jsx('button', { type: 'submit', className: 'ql-btn-primary', style: { ...V11_PRIMARY_BUTTON, minHeight: 36 },
          disabled: saving, children: saving ? '保存中…' : conflicts.size ? '保存我的修改' : '保存' }),
      ] }) : null,
    ],
  })
}

function OnboardingReadout({ sessionId, view, profile, activeSandbox = undefined as TaxSandboxHostState | undefined }) {
  const { enterprise, accounting, payroll } = view
  const section = (name, rows) => !view.completed
    ? jsx(OnboardingEditor, { sessionId, view, section: name, profile: name === 'company' || name === 'tax' ? profile : undefined }, view.draftId + ':' + name)
    : readoutGroup(sectionLabels[name], rows)
  const accountText = enterprise?.accounts?.map(account =>
    [account.holder, account.bank, account.maskedNumber, currencies[account.currency] ?? account.currency, account.openedOn]
      .filter(Boolean).join(' · '),
  ).filter(Boolean).join('；')
  const profileBanks = Array.isArray(profile?.bankAccounts)
    ? profile.bankAccounts.map((item: { number?: string; bank?: string }) => {
      const digits = typeof item?.number === 'string' ? item.number.replace(/\D/g, '') : ''
      const tail = digits.length >= 4 ? `尾号 ${digits.slice(-4)}` : ''
      return [item?.bank, tail].filter(Boolean).join(' ')
    }).filter(Boolean).join('；')
    : ''
  const previewRows = profile && !view.completed ? [
    readoutRow('企业全称', profile.companyName),
    readoutRow('统一社会信用代码', profile.taxId),
    ...(profile.establishedOn ? [readoutRow('成立日期', profile.establishedOn)] : []),
    readoutRow('主管税务机关', profile.authority),
    readoutRow('纳税人身份', profile.taxpayerQualification),
    ...(profile.incomeMethod ? [readoutRow('企业所得税征收方式', profile.incomeMethod)] : []),
    ...(profile.accountingSystem ? [readoutRow('会计制度', profile.accountingSystem)] : []),
    ...(profile.registrationStatus ? [readoutRow('登记状态', profile.registrationStatus)] : []),
    ...(profile.taxpayerStatus ? [readoutRow('纳税人状态', profile.taxpayerStatus)] : []),
    ...(profileBanks ? [readoutRow('银行存款账户', profileBanks)] : []),
  ] : null
  return [
    previewRows ? jsx('section', {
      style: {
        ...panelSectionStyle,
        background: V11.greenTint,
        border: `1.5px solid ${V11.greenBorder}`,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 },
          children: [
            jsx('h3', { style: { ...panelSectionHeading, margin: 0 }, children: '已读取的税务资料 · 待核对' }),
            jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', gap: 6 },
              children: [
                activeSandbox ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  onClick: () => openTaxSandbox(sessionId),
                  style: { ...V11_GHOST_BUTTON, minHeight: 30, padding: '4px 10px', fontSize: 12 },
                  children: '查看 AI 轨迹',
                }) : null,
                activeSandbox?.onConfirm ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-primary',
                  onClick: activeSandbox.onConfirm,
                  style: { ...V11_PRIMARY_BUTTON, minHeight: 30, padding: '4px 12px', fontSize: 12 },
                  children: '核对无误，回填税务资料',
                }) : null,
              ],
            }),
          ],
        }),
        jsx('dl', { style: readoutGrid, children: previewRows }),
      ],
    }) : null,
    section('company', [
      readoutRow('企业全称', enterprise?.companyName),
      readoutRow('统一社会信用代码', enterprise?.taxId),
      readoutRow('成立日期', enterprise?.establishedOn),
      readoutRow('实际经营', (enterprise?.business ?? []).map(key => businessTypes[key]).filter(Boolean).join('、')),
    ]),
    section('tax', [
      ...TAX_FIELDS.filter(item => !item.requiredWhen || enterprise?.[item.requiredWhen] === '其他').map(item =>
        readoutRow(item.label, item.key === 'taxpayerIdentity' ? taxpayerTypes[enterprise?.taxpayerIdentity] : enterprise?.[item.key])),
    ]),
    section('bank', [
      readoutRow('账户情况', bankStates[enterprise?.bankStatus]),
      ...(enterprise?.bankStatus === 'provided' ? [readoutRow('账户资料', accountText)] : []),
    ]),
    section('accounting', [
      readoutRow('旧账情况', histories[accounting?.history]),
      ...(accounting?.history === 'previous' ? [readoutRow('旧账做到', accounting.lastMonth)] : []),
      readoutRow('开始记账', accounting?.startMonth),
    ]),
    section('payroll', [
      readoutRow('发薪安排', payrollStates[payroll?.payroll]),
      ...(payroll?.payroll === 'scheduled' ? [readoutRow('发薪日', payroll.payday ? '每月 ' + payroll.payday + ' 日' : '')] : []),
      readoutRow('社保情况', socialStates[payroll?.social]),
    ]),
  ]
}

function CompanyOnboardingReadout({ sessionId }) {
  const [view, setView] = useState<(OnboardingView & { handoffWarning?: string }) | null>(null)
  const [preview, setPreview] = useState(() => onboardingTaxPreviews.get(sessionId))
  const [sandboxState, setSandboxState] = useState<TaxSandboxHostState | undefined>(() => onboardingTaxSandboxes.get(sessionId))
  const [message, setMessage] = useState('')
  const [continuing, setContinuing] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    let changed = false
    const sync = (source: string, { view: draft }: { view?: OnboardingView & { handoffWarning?: string } }) => {
      if (source !== sessionId) return
      setPreview(onboardingTaxPreviews.get(sessionId))
      setSandboxState(onboardingTaxSandboxes.get(sessionId))
      if (!draft) return
      changed = true
      setView(previous =>
        previous && draft.draftId === previous.draftId && draft.revision < previous.revision ? previous : draft,
      )
    }
    const unsubscribe = subscribeOnboarding(sync)
    void onboardingRequest(sessionId, 'status', {}, AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]))
      .then(draft => { if (!abort.signal.aborted && !changed) sync(sessionId, { view: draft }) })
      .catch(error => { if (!abort.signal.aborted && !changed) setMessage((error as Error)?.message || '') })
    return () => {
      abort.abort()
      unsubscribe()
    }
  }, [sessionId])
  const profile = !preview?.draftId || preview.draftId === view?.draftId ? preview?.profile : undefined
  const activeSandbox = sandboxState && !view?.completed && (!sandboxState.draftId || !view?.draftId || sandboxState.draftId === view.draftId)
    ? sandboxState : undefined
  const continueOnboarding = async () => {
    if (continuing) return
    setContinuing(true)
    try {
      await sendOnboardingReply(sessionId, '请按最新资料继续建档。')
    } catch (err) {
      setMessage((err as Error)?.message || '当前对话暂时无法发送消息。')
    } finally {
      setContinuing(false)
    }
  }
  return jsx('section', { 'aria-label': '建档资料', 'data-qianlai-onboarding': true, style: {
    display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden',
    boxSizing: 'border-box', background: V11.paper, color: 'var(--dsw-alias-label-primary, #1A1C1A)', fontSize: 14,
  }, children: [
    jsx('div', { style: {
      flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '16px clamp(10px, 3.5%, 22px)',
      boxSizing: 'border-box',
    }, children: [
      jsx('header', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
        gap: '6px 12px', padding: '0 2px 12px', marginBottom: 12, borderBottom: readoutBorder }, children: [
        jsx('h2', { style: { margin: 0, fontSize: 17, fontWeight: 700, color: V11.ink }, children: '建档资料' }),
        jsx('p', { role: 'status', style: { margin: 0, color: V11.ink, fontSize: 12, fontWeight: 600, lineHeight: 1.5,
          padding: '3px 10px', borderRadius: 999, border: `1px solid ${V11.greenBorder}`, background: V11.greenTint },
          children: view?.completed ? '建档完成' : view ? view.step + '/4 · ' + steps[view.step - 1] : message || '正在读取建档进度…',
        }),
      ] }),
      view?.handoffWarning ? jsx('p', { children: view.handoffWarning }) : null,
      activeSandbox && ['opening', 'waiting', 'reading'].includes(activeSandbox.phase) ? jsx('div', {
        role: 'status',
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '10px 12px',
          marginBottom: 12,
          borderRadius: 12,
          background: V11.ink,
          color: '#F4F7F2',
          border: `1px solid ${V11.green}`,
        },
        children: [
          jsx('span', {
            style: { fontSize: 12.5, fontWeight: 600 },
            children: `● 张姐税务沙箱运行中：${activeSandbox.sandbox?.activity || '正在连接官方页面…'}`,
          }),
          jsx('button', {
            type: 'button',
            onClick: () => openTaxSandbox(sessionId),
            style: {
              border: `1px solid ${V11.green}`,
              borderRadius: 8,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 700,
              background: V11.green,
              color: V11.ink,
              cursor: 'pointer',
            },
            children: '切到「张姐税务沙箱」→',
          }),
        ],
      }) : null,
      view ? jsx(OnboardingReadout, { sessionId, view, profile, activeSandbox }) : null,
    ] }),
    view && !view.completed ? jsx('div', {
      'data-qianlai-onboarding-footer': true,
      style: {
        flex: '0 0 auto',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 10,
        padding: '10px clamp(12px, 3.5%, 22px)',
        borderTop: `1px solid ${V11.line}`,
        background: 'rgba(255, 255, 255, 0.96)',
        backdropFilter: 'blur(8px)',
        boxShadow: '0 -4px 14px rgba(26, 28, 26, 0.05)',
      },
      children: [
        jsx('span', { style: { marginInlineEnd: 'auto', fontSize: 12, color: muted }, children: '各组修改保存后可直接推进建档' }),
        jsx('button', {
          type: 'button',
          className: 'ql-btn-primary',
          disabled: continuing,
          onClick: () => { void continueOnboarding() },
          style: { ...V11_PRIMARY_BUTTON, minHeight: 36 },
          children: continuing ? '推进中…' : '按最新资料继续建档 ›',
        }),
      ],
    }) : null,
  ] })
}

let useWorkbenchState: (sessionId: string, active: boolean) => WorkbenchClientState | null = () => null
let ZhangjieWorkbenchPanel: (props: { sessionId: string; state: WorkbenchClientState }) => unknown = () => null

const detachedSerialBySession = new Map<string, number>()

function CompanyTaxSandboxTab({ sessionId }: { sessionId: string }) {
  const [sandboxState, setSandboxState] = useState<TaxSandboxHostState | undefined>(() => onboardingTaxSandboxes.get(sessionId))
  const [draftView, setDraftView] = useState<OnboardingView | null>(null)
  const [reopening, setReopening] = useState(false)
  const [reopenError, setReopenError] = useState('')

  useEffect(() => {
    const abort = new AbortController()
    const sync = (source: string, payload?: { view?: OnboardingView }) => {
      if (source !== sessionId) return
      setSandboxState(onboardingTaxSandboxes.get(sessionId))
      if (payload?.view) setDraftView(payload.view)
    }
    const unsub = subscribeOnboarding(sync)
    void onboardingRequest(sessionId, 'status', {}, AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]))
      .then(view => { if (!abort.signal.aborted) setDraftView(view) })
      .catch(() => {})
    return () => {
      abort.abort()
      unsub()
    }
  }, [sessionId])

  const detachedOwned = Boolean(sandboxState && (sandboxState.phase === 'submitted' || sandboxState.standalone))
  const detachedFlowId = detachedOwned ? sandboxState?.flowId : undefined
  const detachedDraftId = detachedOwned ? sandboxState?.draftId : undefined
  const detachedLive = Boolean(
    detachedOwned
    && sandboxState
    && (sandboxState.sandbox?.connected || ['opening', 'waiting', 'reading'].includes(sandboxState.phase))
    && detachedFlowId
    && detachedDraftId,
  )

  const mergeAndPublishDetached = useCallback((raw: Record<string, unknown> | undefined) => {
    if (!raw || typeof raw !== 'object') return
    const phase = typeof raw.phase === 'string' ? raw.phase : undefined
    if (!phase || phase === 'idle') {
      updateOnboardingTaxSandbox(sessionId, null)
      return
    }
    const rawSb = raw.sandbox && typeof raw.sandbox === 'object'
      ? raw.sandbox as NonNullable<TaxSandboxHostState['sandbox']>
      : undefined
    let sb = rawSb
    const cached = onboardingTaxSandboxFrames.get(sessionId)
    if (rawSb?.frameDataUrl) {
      onboardingTaxSandboxFrames.set(sessionId, { seq: rawSb.frameSeq || 0, dataUrl: rawSb.frameDataUrl })
    } else if (rawSb?.frameUnchanged && cached?.dataUrl) {
      sb = { ...rawSb, frameDataUrl: cached.dataUrl }
    }
    const prev = onboardingTaxSandboxes.get(sessionId)
    updateOnboardingTaxSandbox(sessionId, {
      ...(prev ?? {}),
      flowId: detachedFlowId ?? prev?.flowId,
      draftId: detachedDraftId ?? prev?.draftId,
      ...(prev?.standalone ? { standalone: true } : {}),
      phase,
      message: typeof raw.message === 'string' ? raw.message : prev?.message,
      sandbox: sb ?? prev?.sandbox,
    })
    if (detachedDraftId === 'filing-check' && raw.filingCheck && phase === 'ready' && prev?.phase !== 'ready') {
      void workbenchClient?.refresh(sessionId)
    }
  }, [sessionId, detachedFlowId, detachedDraftId])

  useEffect(() => {
    if (!detachedLive || !detachedFlowId || !detachedDraftId) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const pollMs = sandboxState?.phase === 'submitted' ? 450 : 180
    const tick = async () => {
      if (cancelled) return
      const reqSerial = detachedSerialBySession.get(sessionId) ?? 0
      try {
        const cached = onboardingTaxSandboxFrames.get(sessionId)
        const extra = cached && cached.seq > 0 ? { lastFrameSeq: cached.seq } : {}
        const raw = await taxRequest('status', detachedFlowId, sessionId, detachedDraftId, extra) as Record<string, unknown>
        if (cancelled || (detachedSerialBySession.get(sessionId) ?? 0) !== reqSerial) return
        mergeAndPublishDetached(raw)
        if (!raw || raw.phase === 'idle') return
        if (raw.phase === 'failed') return
        if (raw.phase === 'submitted' && !(raw.sandbox as { connected?: boolean } | undefined)?.connected) return
      } catch {
        // 保持静默重试，直到连接关闭或建档完成
      }
      if (!cancelled) timer = setTimeout(() => { void tick() }, pollMs)
    }
    timer = setTimeout(() => { void tick() }, pollMs)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [detachedLive, detachedFlowId, detachedDraftId, sessionId, sandboxState?.phase, mergeAndPublishDetached])

  const sendDetached = useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
    if (!detachedFlowId || !detachedDraftId) return
    const reqSerial = (detachedSerialBySession.get(sessionId) ?? 0) + 1
    detachedSerialBySession.set(sessionId, reqSerial)
    try {
      const raw = await taxRequest(action, detachedFlowId, sessionId, detachedDraftId, payload) as Record<string, unknown>
      if (detachedSerialBySession.get(sessionId) !== reqSerial) return
      mergeAndPublishDetached(raw)
    } catch {
      if (action === 'cancel') updateOnboardingTaxSandbox(sessionId, null)
    }
  }, [detachedFlowId, detachedDraftId, sessionId, mergeAndPublishDetached])

  const loadDetachedSnapshot = useCallback(async (tabKey: string) => {
    if (!detachedFlowId || !detachedDraftId) return null
    try {
      const loaded = await taxRequest('snapshot', detachedFlowId, sessionId, detachedDraftId, { tabKey }) as {
        tabKey?: string; title?: string; capturedAt?: string; dataUrl?: string
      } | null
      return loaded && typeof loaded.dataUrl === 'string' && loaded.tabKey && loaded.title && loaded.capturedAt
        ? { tabKey: loaded.tabKey, title: loaded.title, capturedAt: loaded.capturedAt, dataUrl: loaded.dataUrl }
        : null
    } catch {
      return null
    }
  }, [detachedFlowId, detachedDraftId, sessionId])

  const isCompleted = Boolean(draftView?.completed)
  useEffect(() => {
    if (!isCompleted || sandboxState?.draftId === 'filing-check') return
    closeTaxSandboxTab(sessionId, { focusOnboarding: true })
  }, [isCompleted, sandboxState?.draftId, sessionId])

  const canReopenSandbox = Boolean(
    draftView
    && !draftView.completed
    && draftView.draftId
    && draftView.enterprise?.province
    && draftView.enterprise?.city,
  )

  const reopenSandbox = async () => {
    if (reopening || !canReopenSandbox || !draftView?.draftId || !draftView.enterprise) return
    setReopening(true)
    setReopenError('')
    try {
      const flowId = window.crypto.randomUUID()
      const { province, city, companyName = '', taxId = '' } = draftView.enterprise
      const raw = await taxRequest('start', flowId, sessionId, draftView.draftId, {
        province, city, companyName, taxId, browseOnly: true,
      }) as Record<string, unknown>
      updateOnboardingTaxSandbox(sessionId, {
        flowId,
        draftId: draftView.draftId,
        standalone: true,
        phase: typeof raw?.phase === 'string' ? raw.phase : 'opening',
        message: typeof raw?.message === 'string' ? raw.message : undefined,
        sandbox: raw?.sandbox as TaxSandboxHostState['sandbox'],
      })
    } catch (err) {
      setReopenError((err as Error)?.message || '暂时无法重新打开税务沙箱，请重试。')
    } finally {
      setReopening(false)
    }
  }

  const panelState: TaxSandboxHostState | undefined = sandboxState
    ? {
      ...sandboxState,
      onOpenForm: () => openOnboarding(sessionId),
      ...(detachedFlowId && detachedDraftId ? {
        onLoadSnapshot: loadDetachedSnapshot,
      } : {}),
      ...(detachedLive ? {
        onInteract: (payload: Record<string, unknown>) => { void sendDetached('interact', payload) },
        onTakeover: () => { void sendDetached('takeover') },
        onHandback: () => { void sendDetached('handback') },
        ...(detachedDraftId === 'filing-check' ? { onRead: () => { void sendDetached('read') } } : {}),
        onChangeQuality: (quality: 'auto' | 'ultra' | 'balanced' | 'eco') => { void sendDetached('configure', { quality }) },
        onCancel: () => { void sendDetached('cancel') },
      } : {}),
      ...(sandboxState.standalone && sandboxState.phase === 'failed' ? {
        onRetryStart: () => { void reopenSandbox() },
      } : {}),
    }
    : undefined

  return jsx('div', {
    style: {
      height: '100%',
      width: '100%',
      minHeight: 0,
      overflow: 'hidden',
      background: '#111311',
      color: '#F4F7F2',
      display: 'flex',
      flexDirection: 'column',
    },
    children: panelState
      ? jsx(TaxSandboxPanel, { state: panelState }, panelState.flowId ?? 'default')
      : jsx('div', {
        style: {
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: '32px 24px',
        },
        children: [
          jsx('div', {
            style: { width: 10, height: 10, borderRadius: '50%', background: V11.green, marginBottom: 14, boxShadow: '0 0 12px rgba(154,227,109,0.7)' },
          }),
          jsx('h3', {
            style: { margin: '0 0 8px', fontSize: 15, fontWeight: 700, color: '#FFFFFF' },
            children: isCompleted
              ? '企业建档已完成，税务沙箱已自动关闭'
              : canReopenSandbox
                ? '张姐税务沙箱已关闭'
                : '张姐税务沙箱尚未开启',
          }),
          jsx('p', {
            style: { margin: '0 0 18px', maxWidth: 380, fontSize: 13, color: '#9BA498', lineHeight: 1.65 },
            children: isCompleted
              ? '官方只读会话与临时保底截图均已自动清理，可回到「张姐工作台」继续后续记账与期初衔接。'
              : canReopenSandbox
                ? `当前建档地区为「${draftView?.enterprise?.province} ${draftView?.enterprise?.city}」。如果需要回电子税务局核对资料，可直接点下方按钮重新打开只读沙箱。`
                : '在左侧对话选择「扫码建档」并确认税务地区后，这里会自动呈现官方电子税务局实时画面与 AI 操作拖尾。',
          }),
          reopenError ? jsx('p', {
            role: 'alert',
            style: { margin: '0 0 14px', maxWidth: 380, fontSize: 12.5, color: '#FF9A8B' },
            children: reopenError,
          }) : null,
          jsx('div', {
            style: { display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
            children: [
              canReopenSandbox ? jsx('button', {
                type: 'button',
                className: 'ql-btn-primary',
                disabled: reopening,
                onClick: () => { void reopenSandbox() },
                style: V11_PRIMARY_BUTTON,
                children: reopening ? '正在重新打开…' : '重新打开税务沙箱',
              }) : null,
              jsx('button', {
                type: 'button',
                className: canReopenSandbox ? 'ql-btn-ghost' : 'ql-btn-primary',
                onClick: () => openOnboarding(sessionId),
                style: canReopenSandbox
                  ? { ...V11_GHOST_BUTTON, background: 'rgba(255,255,255,0.06)', color: '#E6ECE3', borderColor: 'rgba(255,255,255,0.18)' }
                  : V11_PRIMARY_BUTTON,
                children: isCompleted ? '进入「张姐工作台」' : '回到「企业建档」表单',
              }),
            ],
          }),
        ],
      }),
  })
}

function ZhangjieSandboxTab({ sessionId, useSessions }) {
  const active = usePreset(sessionId, useSessions) === PRESET
  if (!active || !sessionId) return null
  return jsx(CompanyTaxSandboxTab, { sessionId }, 'sandbox:' + sessionId)
}

function ZhangjieSandboxTabTitle({ sessionId, useSessions }) {
  const active = usePreset(sessionId, useSessions) === PRESET
  const [meta, setMeta] = useState<{ phase?: string; connected?: boolean }>(() => {
    const sb = onboardingTaxSandboxes.get(sessionId)
    return { phase: sb?.phase, connected: sb?.sandbox?.connected }
  })
  useEffect(() => {
    if (!sessionId) return undefined
    const sync = (source: string) => {
      if (source !== sessionId) return
      const sb = onboardingTaxSandboxes.get(sessionId)
      setMeta({ phase: sb?.phase, connected: sb?.sandbox?.connected })
    }
    // 切会话时立刻同步新 sessionId 的沙箱态，杜绝残留上一会话绿点与标题
    sync(sessionId)
    return subscribeOnboarding(sync)
  }, [sessionId])
  if (!active) return jsx('span', { children: '张姐税务沙箱' })
  const live = meta.phase === 'opening' || meta.phase === 'waiting' || meta.phase === 'reading'
  const connected = live || Boolean(meta.connected)
  return jsx('span', {
    style: { display: 'inline-flex', alignItems: 'center', gap: 6 },
    children: [
      connected ? jsx('span', {
        'aria-hidden': true,
        style: { width: 7, height: 7, borderRadius: '50%', background: V11.green, display: 'inline-block' },
      }) : null,
      live
        ? '张姐税务沙箱'
        : connected
          ? '张姐税务沙箱 · 保持连接'
          : meta.phase === 'ready' || meta.phase === 'submitted'
            ? '张姐税务沙箱 · 已完成'
            : '张姐税务沙箱',
    ],
  })
}

function ZhangjieOnboardingTab({ sessionId, useSessions }) {
  const active = usePreset(sessionId, useSessions) === PRESET
  const wbState = useWorkbenchState(sessionId, active)
  const ready = Boolean(active && sessionId && wbState?.snapshot?.ready)
  useEffect(() => {
    if (ready) widenWorkbenchOnce(sessionId)
  }, [ready, sessionId])
  if (!active || !sessionId) return null
  if (wbState?.snapshot?.ready) return jsx(ZhangjieWorkbenchPanel, { sessionId, state: wbState }, 'wb:' + sessionId)
  return jsx(CompanyOnboardingReadout, { sessionId }, sessionId)
}

function ZhangjieTabTitle({ sessionId, useSessions }) {
  const active = usePreset(sessionId, useSessions) === PRESET
  const wbState = useWorkbenchState(sessionId, active)
  return jsx('span', { children: active ? workbenchTabLabel(wbState) : '企业建档' })
}

// 钱来 V1.1 配色层。DSH 的主色、气泡、选中态、焦点环都引用 deepseek 色阶，统一对齐《钱来品牌视觉规范 V1.1》。
const TOKENS = V11_DSH_TOKENS

// 新会话页和会话头部可能同时挂着张姐组件，按引用计数叠一次、最后一个离开时撤掉。
let theme: ClientInjectScope['theme']
let holders = 0
let release: (() => void) | undefined
const applyLayer = () => {
  ensureQianlaiStyles()
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-qianlai-theme', 'active')
  }
  if (theme && holders > 0 && !release) release = theme.overrideTokens('dsh-qianlai', TOKENS)
}
const dropLayer = () => {
  release?.()
  release = undefined
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.removeAttribute('data-qianlai-theme')
  }
}
function useQianlaiTheme(active) {
  useEffect(() => {
    if (!active) return undefined
    holders += 1
    applyLayer()
    return () => {
      holders -= 1
      if (holders === 0) dropLayer()
    }
  }, [active])
}

function usePreset(sessionId, useSessions) {
  return useSessions((state) => {
    const value = state.byId[sessionId]?.projectionValues?.agentPreset
    return typeof value === 'string' ? value : undefined
  })
}

function Avatar() {
  return jsx('img', {
    src: AVATAR,
    alt: '张姐',
    title: '钱来张姐：小企业财务助手',
    width: 24,
    height: 24,
    style: { borderRadius: '50%', objectFit: 'cover', display: 'block' },
  })
}

let WorkbenchHeaderPill: (props: { sessionId: string; active: boolean }) => unknown = () => null

function WorkbenchBriefHost({ sessionId, active }: { sessionId: string; active: boolean }) {
  const wbState = useWorkbenchState(sessionId, active) as (WorkbenchClientState & { briefOpen?: boolean; briefMode?: 'steps' | 'onepage' }) | null
  const brief = wbState?.snapshot?.ready ? wbState.snapshot.onboardingBrief : null
  if (!active || !brief || !wbState?.briefOpen) return null
  return jsx(OnboardingBriefModal, {
    open: true,
    brief,
    initialMode: wbState.briefMode || 'steps',
    onClose: () => { void workbenchClient.dismissBrief(sessionId) },
    onEnterWorkbench: (prompt?: string) => {
      void workbenchClient.dismissBrief(sessionId)
      workbenchClient.openSubpage(sessionId, 'home')
      if (prompt) void sendOnboardingReply(sessionId, prompt)
    },
  })
}

function ZhangjieAvatar({ sessionId, useSessions }) {
  const active = usePreset(sessionId, useSessions) === PRESET
  useQianlaiTheme(active)
  useEffect(() => active ? watchOnboarding(sessionId) : undefined, [active, sessionId])
  return active ? jsx('span', {
    'data-qianlai-header-actions': true,
    style: { display: 'inline-flex', gap: 6, alignItems: 'center', minWidth: 0, maxWidth: '100%' },
    children: [
      jsx(Avatar, {}),
      jsx(WechatPanel, { sessionId }, 'wechat:' + (sessionId || 'new')),
      jsx(WorkbenchHeaderPill, { sessionId, active }),
      jsx(WorkbenchBriefHost, { sessionId, active }),
    ],
  }) : null
}

/** 新会话页也提供微信入口。 */
function ZhangjieTheme({ sessionId, useSessions }) {
  const active = usePreset(sessionId, useSessions) === PRESET
  useQianlaiTheme(active)
  return active ? jsx(WechatPanel, { sessionId }, 'wechat:' + (sessionId || 'new')) : null
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function toolResultText(event) {
  const message = event.data.message
  const content = message?.content
  if (event.surfaceOp !== 'append' || message?.isError || message?.source?.kind !== 'tool'
    || content?.length !== 1 || content[0]?.type !== 'text') return null
  return typeof content[0].text === 'string' ? content[0].text : null
}

function questionHistoryDefinition(events) {
  return {
    kind: QUESTION_HISTORY,
    target: 'chat',
    match: {
      'tool/call': event => event.data.name === 'ask_user_question'
        ? { id: event.data.callId, role: 'start' }
        : null,
      'tool/result': event => {
        const text = toolResultText(event)
        // Only ask-user results can add a row. Keep matches when history
        // loads the result before its call, without retaining unrelated results.
        return text?.includes('"answers"')
          ? { id: event.data.message.source.callId, role: 'update' }
          : null
      },
    },
    start: (_context, { event }) => {
      const questions = parseJson(event.data.arguments)?.questions
      if (!Array.isArray(questions) || questions.length === 0
        || !questions.every(item => typeof item?.id === 'string' && typeof item.question === 'string')) return null
      return { questions, pairs: null }
    },
    update: ({ state }, { event }) => {
      if (state === null) return state
      const result = parseJson(toolResultText(event))
      if (result?.pending || !Array.isArray(result?.answers) || result.answers.length !== state.questions.length) return state
      const answers = new Map<string, { id?: string; selected?: unknown; custom?: unknown }>(
        result.answers.map(item => [item?.id, item]),
      )
      const pairs: Array<{ id: string; question: string; answer: string | null }> = []
      for (const { id, question } of state.questions) {
        const answer = answers.get(id)
        if (!Array.isArray(answer?.selected) || !answer.selected.every(value => typeof value === 'string')
          || (answer.custom !== undefined && typeof answer.custom !== 'string')) return state
        const values = [...answer.selected]
        if (answer.custom?.trim()) values.push(answer.custom)
        pairs.push({ id, question, answer: values.length ? values.join('、') : null })
      }
      return { ...state, pairs, anchorSeq: event.seq }
    },
    buildViewNode: ({ key, id, state, start }) => {
      if (!state?.pairs) return null
      // DSH 0.2.2 projects settled answers itself. Follow the installed
      // client capability so a host update cannot produce a duplicate.
      if (events.entries().some(definition => definition.kind === 'answered-user-question')) return null
      return {
        key, id, kind: QUESTION_HISTORY, target: 'chat', anchorSeq: state.anchorSeq,
        location: start.location, groupTree: 'turn', visibility: 'visible', data: state.pairs,
      }
    },
  }
}

function ZhangjieQuestionHistory({ node, sessionId, useSessions }) {
  if (usePreset(sessionId, useSessions) !== PRESET) return null
  return jsx('div', {
    role: 'group',
    'aria-label': '选择卡问答记录',
    'data-qianlai-question-answer': node.id,
    style: { display: 'flex', justifyContent: 'flex-end', padding: '4px 0' },
    children: jsx('dl', {
      style: {
        display: 'grid', gap: 8, maxWidth: 'min(85%, 44rem)', margin: 0, padding: '10px 16px',
        borderRadius: 'var(--dsw-radius-xl)', background: 'var(--dsw-specific-bubble)',
        color: 'var(--dsw-alias-label-primary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
      },
      children: node.data.map(({ id, question, answer }) => jsx('div', {
        children: [
          jsx('dt', { style: { color: 'var(--dsw-alias-label-secondary)' }, children: question }),
          jsx('dd', {
            style: { margin: '3px 0 0' },
            children: answer === null ? '已跳过' : [
              jsx('span', { style: { color: 'var(--dsw-alias-label-secondary)', marginInlineEnd: 8 }, children: '你的回答' }),
              answer,
            ],
          }),
        ],
      }, id)),
    }),
  })
}


const workbenchClient = createWorkbenchClient({
  getConnection: () => connection,
  openSidebar: sessionId => openOnboarding(sessionId),
  toggleSidebar: sessionId => toggleOnboardingSidebar(sessionId),
  sendReply: sendOnboardingReply,
  pickFiles: pickOnboardingAttachment,
})

const supportsPopover = typeof window.HTMLElement?.prototype.showPopover === 'function'
const OnboardingDateInput = createOnboardingDateInput({ jsx, useState, useRef, useEffect }, supportsPopover)
const QianlaiSelect = createQianlaiSelect({ jsx, useState, useRef, useEffect }, supportsPopover)
const OnboardingBriefModal = createOnboardingBriefModal({
  jsx,
  useState,
  useEffect,
  useRef,
  assets: {
    avatar: AVATAR,
    welcome: WELCOME_IMG,
    explain: EXPLAIN_IMG,
    reassure: REASSURE_IMG,
    logoHorizontal: LOGO_HORIZONTAL,
    logoSymbol: LOGO_SYMBOL,
  },
})

export const inject = ['slots'] as const

export function apply(ctx: ClientContext) {
  ctx.inject(['connection'], scope => {
    connection = scope.connection
    scope.effect(() => () => { connection = undefined }, 'dsh-qianlai: connection')
  })
  ctx.inject(['sessions', 'conversation'], scope => {
    sessions = scope.sessions
    scope.effect(() => () => { sessions = undefined }, 'dsh-qianlai: onboarding turns')
  })
  ctx.inject(['theme'], (scope) => {
    theme = scope.theme
    applyLayer()
    scope.effect(() => () => {
      dropLayer()
      theme = undefined
    }, 'dsh-qianlai: theme layer')
  })
  ctx.slots.inject('conversation.session.header.actions', () =>
    ctx.slots.register(
      { name: 'conversation.session.header.actions', id: 'moneycome-zhangjie', order: -20 },
      ZhangjieAvatar,
    ),
  )
  ctx.slots.inject('conversation.hero.options', () =>
    ctx.slots.register(
      { name: 'conversation.hero.options', id: 'moneycome-zhangjie', order: -20 },
      ZhangjieTheme,
    ),
  )
  ctx.inject(['layout'], scope => {
    layoutHost = scope.layout
    scope.effect(() => () => { layoutHost = undefined; sandboxWidenedSessions.clear(); workbenchWidenedSessions.clear() }, 'dsh-qianlai: layout host')
  })
  ctx.inject(['sidebarRight', 'sidebarRightTabs'], scope => {
    sidebarRight = scope.sidebarRight
    scope.effect(() => () => {
      sidebarRight = undefined
      onboardingTaxPreviews.clear()
      onboardingTaxSandboxes.clear()
      onboardingTaxSandboxFrames.clear()
      detachedSerialBySession.clear()
      workbenchClient.dispose()
    }, 'dsh-qianlai: onboarding sidebar')
    scope.effect(() => scope.sidebarRightTabs?.register({
      id: ONBOARDING_TAB, kind: ONBOARDING_TAB, title: () => '企业建档', keepMounted: true,
    }), 'dsh-qianlai: onboarding tab type')
    scope.effect(() => scope.sidebarRightTabs?.register({
      id: SANDBOX_TAB, kind: SANDBOX_TAB, title: () => '张姐税务沙箱', keepMounted: true,
    }), 'dsh-qianlai: tax sandbox tab type')
    scope.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () =>
      ctx.slots.register({ name: 'sidebar.right.pane.tab', key: ONBOARDING_TAB }, ZhangjieOnboardingTab),
    ), 'dsh-qianlai: onboarding tab body')
    scope.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () =>
      ctx.slots.register({ name: 'sidebar.right.pane.tab', key: SANDBOX_TAB }, ZhangjieSandboxTab),
    ), 'dsh-qianlai: tax sandbox tab body')
    scope.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () =>
      ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: ONBOARDING_TAB }, ZhangjieTabTitle),
    ), 'dsh-qianlai: onboarding tab title')
    scope.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () =>
      ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: SANDBOX_TAB }, ZhangjieSandboxTabTitle),
    ), 'dsh-qianlai: tax sandbox tab title')
  })
  const onboardingClient = {
    jsx, useEffect, useRef, useState, usePreset, useCurrentOnboardingReply, OnboardingDateInput, QianlaiSelect,
    openOnboarding, openTaxSandbox, refreshOnboarding, onboardingRequest,
    sendOnboardingReply, pickOnboardingAttachment, subscribeOnboarding, previewOnboardingTax, updateOnboardingTaxSandbox,
    readOnboardingFile, taxRequest,
    taxRegionCities: TAX_REGION_CITIES, taxScanCities: TAX_SCAN_CITIES,
  }
  window.__QIANLAI_TEST_HOOK__?.onOnboardingClient?.(onboardingClient)
  registerOnboardingChat(ctx, onboardingClient)
  registerCompanyReportChat(ctx, { jsx, useState, useRef, usePreset, toolResultText, buttonStyle, panelSectionStyle, workbenchClient })
  ctx.inject(['uiConversation'], scope => {
    const events = scope.uiConversation?.events
    if (events) scope.effect(() => events.register(questionHistoryDefinition(events)), 'dsh-qianlai: question history')
  })
  ctx.slots.inject('conversation.chat.node', () =>
    ctx.slots.register(
      { name: 'conversation.chat.node', key: QUESTION_HISTORY },
      ZhangjieQuestionHistory,
    ),
  )
  registerInvoiceUpload(ctx, { jsx, useState, usePreset, toolResultText, buttonStyle, panelSectionStyle })
  registerMaterialRetry(ctx, { jsx, useState, usePreset, buttonStyle, panelSectionStyle })
  registerMaterialArchiveChat(ctx, { jsx, useState, useRef, usePreset, toolResultText, buttonStyle, panelSectionStyle })
  registerPayrollForm(ctx, { jsx, useId, usePreset, useState, toolResultText, panelSectionStyle, buttonStyle,
    OnboardingDateInput, QianlaiSelect, sendOnboardingReply })
  const dockApi = registerWorkbenchDock(ctx, { jsx, useEffect, useState, useRef, usePreset, workbenchClient })
  WorkbenchHeaderPill = dockApi.WorkbenchHeaderPill
  useWorkbenchState = dockApi.useWorkbenchState
  const startTaxFilingCheck = async (
    sessionId: string,
    target: { province: string; city: string; companyName: string },
  ) => {
    const flowId = window.crypto.randomUUID()
    const raw = await taxRequest('start', flowId, sessionId, 'filing-check', {
      province: target.province,
      city: target.city,
      companyName: target.companyName,
      taxId: '',
      purpose: 'filing-check',
    }) as Record<string, unknown>
    updateOnboardingTaxSandbox(sessionId, {
      flowId,
      draftId: 'filing-check',
      standalone: true,
      phase: typeof raw?.phase === 'string' ? raw.phase : 'opening',
      message: typeof raw?.message === 'string' ? raw.message : undefined,
      sandbox: raw?.sandbox as TaxSandboxHostState['sandbox'],
    })
  }
  const panelApi = createWorkbenchPanelComponents({ jsx, useState, useEffect, useRef, workbenchClient, onStartTaxFilingCheck: startTaxFilingCheck })
  ZhangjieWorkbenchPanel = panelApi.ZhangjieWorkbenchPanel
  registerBatchTriageChat(ctx, { jsx, useState, usePreset, toolResultText, panelSectionStyle, workbenchClient, pickOnboardingAttachment })
  registerStatementClaimChat(ctx, { jsx, useState, usePreset, toolResultText, panelSectionStyle, sendReply: sendOnboardingReply, pickFiles: pickOnboardingAttachment })
  registerTaxFilingChat(ctx, {
    jsx,
    useState,
    usePreset,
    toolResultText,
    panelSectionStyle,
    pickFiles: pickOnboardingAttachment,
    openReportsSubpage: sid => workbenchClient.openSubpage(sid, 'reports'),
    onStartTaxFilingCheck: startTaxFilingCheck,
  })
  registerClosingActionChat(ctx, { jsx, useState, usePreset, toolResultText, panelSectionStyle, sendReply: sendOnboardingReply, pickFiles: pickOnboardingAttachment })
}

