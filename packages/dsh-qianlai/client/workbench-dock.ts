import {
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_INK_BUTTON,
  V11_INSET_PANEL,
  V11_PRIMARY_BUTTON,
  V11_SURFACE_CARD,
  v11BadgeStyle,
  v11DotColor,
} from './brand-v11.js'
import { createOnboardingGuideCard } from './onboarding-guide-card.js'
import type { SankeyTrialDraft, SankeyTrialLaunchRequest } from './rpc-contracts.js'
import {
  computeWorkbenchDelta,
  type WorkbenchDeltaKey,
  type WorkbenchLiveDelta,
  type WorkbenchWorkingStatus,
} from './workbench-delta.js'

export { computeWorkbenchDelta, type WorkbenchDeltaKey, type WorkbenchLiveDelta, type WorkbenchWorkingStatus }

export function createWorkbenchClient({ getConnection, openSidebar, toggleSidebar, sendReply, pickFiles }) {
  const states = new Map()
  const listeners = new Set<(sessionId: string, entry: unknown) => void>()
  const practiceInFlight = new Set<string>()

  function scheduleLiveDeltaClear(sessionId: string, entry: Record<string, unknown>, deltaSeq: number) {
    if (entry.liveDeltaTimer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
      window.clearTimeout(entry.liveDeltaTimer as ReturnType<typeof setTimeout>)
      entry.liveDeltaTimer = null
    }
    // 左对话仍在干活时暂缓倒计时，避免被「处理中」状态条遮住到过期；等回合结束后再完整展示 10 秒
    if ((entry.workingStatus as WorkbenchWorkingStatus | null)?.active) return
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      entry.liveDeltaTimer = window.setTimeout(() => {
        entry.liveDeltaTimer = null
        if ((entry.liveDelta as WorkbenchLiveDelta | null)?.seq === deltaSeq) {
          entry.liveDelta = null
          notify(sessionId)
        }
      }, 10_000)
    }
  }

  function ensure(sessionId) {
    let entry = states.get(sessionId)
    if (!entry) {
      entry = {
        snapshot: null,
        periodKey: undefined,
        subpage: 'home',
        loading: false,
        error: '',
        seq: 0,
        deltaSeq: 0,
        initialized: false,
        briefOpen: false,
        briefMode: 'steps',
        briefAutoShown: false,
        trialLaunch: null as SankeyTrialLaunchRequest | null,
        workingStatus: null as WorkbenchWorkingStatus | null,
        liveDelta: null as WorkbenchLiveDelta | null,
        liveDeltaTimer: null as ReturnType<typeof setTimeout> | null,
      }
      states.set(sessionId, entry)
    }
    return entry
  }

  function notify(sessionId) {
    const entry = states.get(sessionId)
    if (!entry) return
    for (const listener of listeners) listener(sessionId, entry)
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function getState(sessionId) {
    return ensure(sessionId)
  }

  async function refresh(sessionId: string, requestedPeriod?: string) {
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) return null
    const entry = ensure(sessionId)
    const targetPeriod = requestedPeriod !== undefined ? requestedPeriod : entry.periodKey
    const seq = ++entry.seq
    entry.loading = true
    entry.error = ''
    entry.initialized = true
    notify(sessionId)
    const abort = new AbortController()
    const timer = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
      ? window.setTimeout(() => abort.abort(), 10_000)
      : null
    try {
      const response = await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'snapshot',
        sessionId,
        ...(targetPeriod ? { periodKey: targetPeriod } : {}),
      }, abort.signal)
      if (seq !== entry.seq) return null
      if (!response?.ok) {
        entry.loading = false
        entry.error = response?.error?.message || '工作台状态读取失败。'
        notify(sessionId)
        return null
      }
      const value = response.value
      entry.loading = false
      if (value?.accepted === true) {
        const prevSnapshot = entry.snapshot
        entry.snapshot = value
        if (value.ready && value.activePeriod) entry.periodKey = value.activePeriod
        if (value.ready && value.onboardingBrief?.autoShow && !entry.briefAutoShown) {
          entry.briefAutoShown = true
          entry.briefOpen = true
          entry.briefMode = 'steps'
        }
        // 切换账期或企业时立即清空上一账期的同步脉冲，杜绝跨期串台
        if (
          prevSnapshot?.ready &&
          value.ready &&
          (prevSnapshot.activePeriod !== value.activePeriod || prevSnapshot.company?.name !== value.company?.name)
        ) {
          if (entry.liveDeltaTimer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
            window.clearTimeout(entry.liveDeltaTimer)
            entry.liveDeltaTimer = null
          }
          entry.liveDelta = null
        } else {
          const delta = computeWorkbenchDelta(prevSnapshot, value, ++entry.deltaSeq)
          if (delta) {
            entry.liveDelta = delta
            scheduleLiveDeltaClear(sessionId, entry, delta.seq)
          }
        }
        entry.error = ''
      } else {
        entry.error = value?.message || ''
      }
      notify(sessionId)
      return entry.snapshot
    } catch (error) {
      if (seq === entry.seq) {
        entry.loading = false
        entry.error = (error as Error)?.name === 'AbortError'
          ? '工作台读取超时，请稍后重试。'
          : ((error as Error)?.message || '工作台读取失败，请稍后重试。')
        notify(sessionId)
      }
      return null
    } finally {
      if (timer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
        window.clearTimeout(timer)
      }
    }
  }

  function setSubpage(sessionId, subpage) {
    const entry = ensure(sessionId)
    if (entry.subpage === subpage) return
    entry.subpage = subpage
    notify(sessionId)
  }

  function openSubpage(sessionId, subpage = 'home') {
    const entry = ensure(sessionId)
    entry.subpage = subpage
    notify(sessionId)
    openSidebar(sessionId)
    void refresh(sessionId)
  }

  function togglePanel(sessionId) {
    const toggled = toggleSidebar(sessionId)
    if (toggled) void refresh(sessionId)
    return toggled
  }

  function openBrief(sessionId: string, mode: 'steps' | 'onepage' = 'steps') {
    const entry = ensure(sessionId)
    entry.briefMode = mode
    entry.briefOpen = true
    notify(sessionId)
  }

  async function dismissBrief(sessionId: string) {
    const entry = ensure(sessionId)
    entry.briefOpen = false
    if (entry.snapshot?.onboardingBrief) {
      entry.snapshot = {
        ...entry.snapshot,
        onboardingBrief: { ...entry.snapshot.onboardingBrief, autoShow: false },
      }
    }
    notify(sessionId)
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) return
    try {
      await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'dismiss-brief',
        sessionId,
      }, typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8_000) : undefined)
    } catch {
      // 关闭汇报弹层不应被偶发网络抖动阻断
    }
  }

  async function downloadReport(sessionId, { id, kind, periodKey }) {
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) return { accepted: false, message: '服务暂未就绪。' }
    const response = await conn.rpc.call('/api', 'qianlai/workbench', {
      action: 'download-report',
      sessionId,
      id,
      kind,
      periodKey,
    }, AbortSignal.timeout(25_000))
    return response?.ok ? response.value : { accepted: false, message: '报表暂时无法下载，请重试。' }
  }

  async function fetchBriefing(sessionId, { scope = 'month', periodKey }: { scope?: 'month' | 'week'; periodKey?: string } = {}) {
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) {
      return { accepted: false, message: '服务暂未就绪，请稍后重试。' }
    }
    try {
      const response = await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'briefing',
        sessionId,
        scope,
        ...(periodKey ? { periodKey } : {}),
      }, AbortSignal.timeout(15_000))
      return response?.ok ? response.value : { accepted: false, message: '老板简报暂时读取失败，请重试。' }
    } catch {
      return { accepted: false, message: '老板简报读取超时，请稍后重试。' }
    }
  }

  async function runSankeyTrial(sessionId, payload) {
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) {
      return { accepted: false, message: '当前连接未就绪，请稍后重试。' }
    }
    try {
      const response = await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'sankey-trial',
        sessionId,
        ...payload,
      }, AbortSignal.timeout(45_000))
      return response?.ok ? response.value : { accepted: false, message: '试算解析暂时未响应，请重试。' }
    } catch {
      return { accepted: false, message: '试算解析超时，可以换一张更清晰的图或直接打字口述试试。' }
    }
  }

  function openSankeyTrial(sessionId, mode: 'sample' | 'input' = 'sample') {
    const entry = ensure(sessionId)
    entry.subpage = 'home'
    entry.trialLaunch = { mode, seq: (entry.trialLaunch?.seq ?? 0) + 1 }
    openSidebar(sessionId)
    notify(sessionId)
  }

  function launchSankeyTrialDraft(sessionId: string, draft: SankeyTrialDraft) {
    const entry = ensure(sessionId)
    entry.subpage = 'home'
    entry.trialLaunch = { mode: 'draft', draft, seq: (entry.trialLaunch?.seq ?? 0) + 1 }
    openSidebar(sessionId)
    notify(sessionId)
  }

  async function skipSankeyPracticeStep(sessionId: string) {
    const entry = ensure(sessionId)
    const prevPractice = entry.snapshot?.practice ?? null
    if (prevPractice?.sankeySkipped) return { accepted: true, practice: prevPractice }
    if (prevPractice && entry.snapshot) {
      entry.snapshot = { ...entry.snapshot, practice: { ...prevPractice, sankeySkipped: true } }
      notify(sessionId)
    }
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) return { accepted: true, practice: entry.snapshot?.practice }
    try {
      const response = await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'practice-skip-sankey',
        sessionId,
        ...(entry.periodKey ? { periodKey: entry.periodKey } : {}),
      }, typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8_000) : undefined)
      if (response?.ok && response.value?.accepted && response.value.practice && entry.snapshot) {
        entry.snapshot = { ...entry.snapshot, practice: response.value.practice }
        notify(sessionId)
        return response.value
      }
    } catch {
      // 跳过步骤保持乐观生效，不打断用户体验
    }
    return { accepted: true, practice: entry.snapshot?.practice }
  }

  function exitSankeyTrial(sessionId: string, mode: 'exit' | 'exit-sample' = 'exit') {
    const entry = ensure(sessionId)
    entry.trialLaunch = { mode, seq: (entry.trialLaunch?.seq ?? 0) + 1 }
    notify(sessionId)
  }

  async function dismissPracticeGuide(sessionId: string) {
    const entry = ensure(sessionId)
    const prevPractice = entry.snapshot?.practice ?? null
    // 跳过或完成新手引导时，同步令右侧立即退出演示沙盘，切回真实企业账本态
    entry.trialLaunch = { mode: 'exit', seq: (entry.trialLaunch?.seq ?? 0) + 1 }
    if (prevPractice?.guideDismissed) {
      notify(sessionId)
      return { accepted: true, practice: prevPractice }
    }
    if (prevPractice && entry.snapshot) {
      entry.snapshot = { ...entry.snapshot, practice: { ...prevPractice, guideDismissed: true } }
    }
    notify(sessionId)
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) return { accepted: true, practice: entry.snapshot?.practice }
    try {
      const response = await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'practice-dismiss-guide',
        sessionId,
        ...(entry.periodKey ? { periodKey: entry.periodKey } : {}),
      }, typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8_000) : undefined)
      if (response?.ok && response.value?.accepted && response.value.practice && entry.snapshot) {
        entry.snapshot = { ...entry.snapshot, practice: response.value.practice }
        notify(sessionId)
        return response.value
      }
    } catch {
      // 跳过引导保持乐观生效，不打断用户体验
    }
    return { accepted: true, practice: entry.snapshot?.practice }
  }

  async function completePracticeTask(sessionId: string, taskId: string) {
    const entry = ensure(sessionId)
    const flightKey = `${sessionId}:${taskId}`
    // 已完成或同任务正在提交时直接幂等返回，避免双重 RPC
    if (entry.snapshot?.practice?.completedIds?.includes(taskId) || practiceInFlight.has(flightKey)) {
      return { accepted: true, taskId, practice: entry.snapshot?.practice }
    }
    const prevPractice = entry.snapshot?.practice ?? null
    if (prevPractice) {
      const nextIds = [...prevPractice.completedIds, taskId]
      const dailyDone = nextIds.filter(id => id !== 'sankey').length
      entry.snapshot = {
        ...entry.snapshot,
        practice: {
          ...prevPractice,
          completedIds: nextIds,
          completedCount: nextIds.length,
          dailyCompletedCount: dailyDone,
          allDone: nextIds.length >= 6,
        },
      }
      notify(sessionId)
    }
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) {
      if (prevPractice && entry.snapshot) {
        entry.snapshot = { ...entry.snapshot, practice: prevPractice }
        notify(sessionId)
      }
      return { accepted: false, message: '服务暂未就绪。' }
    }
    practiceInFlight.add(flightKey)
    try {
      const response = await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'practice-complete',
        sessionId,
        taskId,
        ...(entry.periodKey ? { periodKey: entry.periodKey } : {}),
      }, typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8_000) : undefined)
      if (response?.ok && response.value?.accepted && response.value.practice && entry.snapshot) {
        entry.snapshot = { ...entry.snapshot, practice: response.value.practice }
        notify(sessionId)
        return response.value
      }
      // RPC 失败时回滚乐观更新，避免假亮勾
      if (prevPractice && entry.snapshot) {
        entry.snapshot = { ...entry.snapshot, practice: prevPractice }
        notify(sessionId)
      }
      return response?.ok ? response.value : { accepted: false, message: '演练进度保存失败。' }
    } catch {
      if (prevPractice && entry.snapshot) {
        entry.snapshot = { ...entry.snapshot, practice: prevPractice }
        notify(sessionId)
      }
      return { accepted: false, message: '演练进度保存超时。' }
    } finally {
      practiceInFlight.delete(flightKey)
    }
  }

  function setWorkingStatus(sessionId: string, status: WorkbenchWorkingStatus | null) {
    const entry = states.get(sessionId) ?? (status ? ensure(sessionId) : null)
    if (!entry) return
    const prevActive = entry.workingStatus?.active ?? false
    const prevLabel = entry.workingStatus?.label ?? ''
    const prevTarget = entry.workingStatus?.activeTarget
    const prevStepsKey = (entry.workingStatus?.steps ?? []).map(s => `${s.id}:${s.status}:${s.count ?? 1}`).join('|')
    const nextActive = status?.active ?? false
    const nextLabel = status?.label ?? ''
    const nextTarget = status?.activeTarget
    const nextStepsKey = (status?.steps ?? []).map(s => `${s.id}:${s.status}:${s.count ?? 1}`).join('|')
    if (
      prevActive === nextActive &&
      prevLabel === nextLabel &&
      prevTarget === nextTarget &&
      prevStepsKey === nextStepsKey
    ) {
      return
    }
    entry.workingStatus = status
    // 左对话新发起干活时，右侧自动切回主工作台首页；若已完成/跳过新手引导，同时自动退出残留的「示例企业」假演示
    if (!prevActive && nextActive) {
      if (entry.subpage !== 'home') entry.subpage = 'home'
      const guideOver = Boolean(entry.snapshot?.practice?.guideDismissed || entry.snapshot?.practice?.allDone)
      if (guideOver) {
        entry.trialLaunch = { mode: 'exit-sample', seq: (entry.trialLaunch?.seq ?? 0) + 1 }
      }
    }
    // 回合结束解除 workingStatus 时，若已有未过期的 liveDelta，立即开启完整 10 秒展示倒计时
    if (!nextActive && entry.liveDelta) {
      scheduleLiveDeltaClear(sessionId, entry, entry.liveDelta.seq)
    }
    notify(sessionId)
  }

  function clearLiveDelta(sessionId: string) {
    const entry = states.get(sessionId)
    if (!entry) return
    if (entry.liveDeltaTimer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
      window.clearTimeout(entry.liveDeltaTimer)
      entry.liveDeltaTimer = null
    }
    if (!entry.liveDelta) return
    entry.liveDelta = null
    notify(sessionId)
  }

  function clearTrialLaunch(sessionId) {
    const entry = states.get(sessionId)
    if (!entry?.trialLaunch) return
    entry.trialLaunch = null
    notify(sessionId)
  }

  function runAction(sessionId, action) {
    if (!action || !sessionId) return false
    const safeSend = (prompt: string) => {
      try {
        const res = sendReply(sessionId, prompt)
        if (res && typeof (res as Promise<unknown>).catch === 'function') {
          void (res as Promise<unknown>).catch(() => {})
        }
        return true
      } catch {
        return false
      }
    }
    const isPracticeDemoAction =
      String(action.label || '').startsWith('演练：') || String(action.prompt || '').includes('新手演练')
    if (action.intent === 'pick-files') {
      exitSankeyTrial(sessionId, 'exit-sample')
      if (pickFiles(sessionId)) return true
      if (action.prompt) return safeSend(action.prompt)
      return false
    }
    if (action.intent === 'open-subpage') {
      openSubpage(sessionId, action.subpage || 'home')
      return true
    }
    if (action.intent === 'send-prompt' && action.prompt) {
      const entry = ensure(sessionId)
      let changed = false
      if (entry.subpage !== 'home') {
        entry.subpage = 'home'
        changed = true
      }
      if (!isPracticeDemoAction) {
        entry.trialLaunch = { mode: 'exit-sample', seq: (entry.trialLaunch?.seq ?? 0) + 1 }
        changed = true
      }
      if (changed) notify(sessionId)
      return safeSend(action.prompt)
    }
    return false
  }

  function dispose() {
    for (const entry of states.values()) {
      if (entry.liveDeltaTimer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
        window.clearTimeout(entry.liveDeltaTimer)
        entry.liveDeltaTimer = null
      }
    }
    states.clear()
    listeners.clear()
    practiceInFlight.clear()
  }

  return {
    subscribe,
    getState,
    refresh,
    setSubpage,
    openSubpage,
    togglePanel,
    openBrief,
    dismissBrief,
    downloadReport,
    fetchBriefing,
    runSankeyTrial,
    openSankeyTrial,
    launchSankeyTrialDraft,
    exitSankeyTrial,
    completePracticeTask,
    skipSankeyPracticeStep,
    dismissPracticeGuide,
    setWorkingStatus,
    clearLiveDelta,
    clearTrialLaunch,
    runAction,
    dispose,
  }
}

export function registerWorkbenchDock(
  ctx,
  {
    jsx,
    useEffect,
    useState,
    useRef = undefined as (<T>(initial: T) => { current: T }) | undefined,
    usePreset,
    workbenchClient,
  },
) {
  const OnboardingGuideCard = createOnboardingGuideCard({ jsx, useState, useEffect, ...(useRef ? { useRef } : {}) })
  function useWorkbenchState(sessionId, active) {
    const [tick, setTick] = useState(0)
    useEffect(() => {
      if (!active || !sessionId) return undefined
      const unsubscribe = workbenchClient.subscribe(target => {
        if (target === sessionId) setTick(n => n + 1)
      })
      const current = workbenchClient.getState(sessionId)
      if (!current.initialized) void workbenchClient.refresh(sessionId)
      return unsubscribe
    }, [active, sessionId])
    void tick
    return active && sessionId ? workbenchClient.getState(sessionId) : null
  }

  function WorkbenchHeaderPill({ sessionId, active }) {
    const state = useWorkbenchState(sessionId, active)
    const snapshot = state?.snapshot
    if (!active || !snapshot?.ready || !snapshot.pill) return null
    const attention = snapshot.pill.tone === 'attention'
    return jsx('button', {
      type: 'button',
      className: attention ? 'ql-btn-ghost' : 'ql-btn-primary',
      'data-qianlai-workbench-pill': true,
      title: `${snapshot.pill.text} · 展开或收起张姐工作台`,
      onClick: () => workbenchClient.togglePanel(sessionId),
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        border: attention ? `1px solid ${V11.coralBorder}` : `1px solid ${V11.green}`,
        borderRadius: 999,
        padding: '4px 9px',
        font: 'inherit',
        fontSize: 12,
        fontWeight: 650,
        cursor: 'pointer',
        background: attention ? V11.coralTint : V11.green,
        color: V11.ink,
        whiteSpace: 'nowrap',
        minWidth: 0,
        overflow: 'hidden',
      },
      children: [
        jsx('span', {
          'aria-hidden': true,
          style: {
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: attention ? V11.coralDeep : V11.ink,
            flexShrink: 0,
          },
        }),
        jsx('span', {
          style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
          children: snapshot.pill.text,
        }),
      ],
    })
  }

  function WorkbenchInputDock({ sessionId, useSessions }) {
    const active = usePreset(sessionId, useSessions) === 'moneycome-zhangjie'
    const state = useWorkbenchState(sessionId, active)
    const [pendingOpenForSession, setPendingOpenForSession] = useState('')
    const snapshot = state?.snapshot
    if (!active || !snapshot?.ready || !snapshot.dock) return null
    const dock = snapshot.dock
    const attention = ['material', 'report-stale', 'evidence_missing', 'unexplained_transaction', 'deadline', 'payroll'].includes(dock.kind)
    const progressExceptions = snapshot.subpages?.progress?.exceptions ?? []
    const progressAttentionItems = (snapshot.subpages?.progress?.items ?? []).filter(item => item.status === 'attention')
    const attentionCount = progressExceptions.length > 0 ? progressExceptions.length : progressAttentionItems.length
    // 只要存在待确认事项，左侧行动条次按钮一律留在对话内展开「待确认 (N)」，不再把老板踢去右侧子页
    const showPendingSecondary = attentionCount > 0
    const pendingDrawerOpen = showPendingSecondary && pendingOpenForSession === sessionId
    const practice = snapshot.practice
    const showOnboardingGuide = Boolean(
      snapshot.sankey?.mode === 'empty' &&
      practice &&
      !practice.allDone &&
      !practice.guideDismissed &&
      !practice.hasRealVouchers &&
      !practice.hasRealBusinessData &&
      !(snapshot.subpages?.archive?.materials?.length) &&
      !pendingDrawerOpen,
    )

    const pendingRows = progressExceptions.length > 0
      ? progressExceptions.slice(0, 5).map(ex => ({
          id: ex.id,
          title: ex.title,
          detail: ex.detail,
          primary: { label: ex.actionLabel, intent: ex.intent, prompt: ex.prompt },
          secondary: ex.secondaryActionLabel && ex.secondaryPrompt
            ? { label: ex.secondaryActionLabel, intent: 'send-prompt', prompt: ex.secondaryPrompt }
            : null,
        }))
      : progressAttentionItems.slice(0, 5).map(item => ({
          id: item.id,
          title: `${item.title} · ${item.statusText}`,
          detail: item.detail,
          primary: {
            label: '交给张姐处理',
            intent: 'send-prompt',
            prompt: item.prompt || `请帮我处理「${item.title}」这项待确认事项，直接给我操作选项。`,
          },
          secondary: null,
        }))

    const runPendingAction = (action) => {
      setPendingOpenForSession('')
      workbenchClient.runAction(sessionId, action)
    }

    const barStyle = {
      boxSizing: 'border-box',
      width: 'calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px))',
      maxWidth: 'var(--dsh-composer-card-max-width, 712px)',
      minWidth: 0,
      flex: 'none',
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px 12px',
      margin: '0 auto',
      padding: '10px 14px',
      borderRadius: 12,
      border: `1px solid ${V11.line}`,
      borderLeft: `3px solid ${attention ? V11.coralDeep : V11.greenDeep}`,
      background: V11.white,
      color: V11.ink,
      fontSize: 13.5,
      overflow: 'hidden',
    }

    const renderDockBar = (inWrapper: boolean) => jsx('div', {
      role: 'region',
      'aria-label': '当前下一步行动条',
      'data-qianlai-workbench-dock': dock.kind,
      style: inWrapper
        ? { ...barStyle, width: '100%', maxWidth: '100%', margin: 0 }
        : barStyle,
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 140px', maxWidth: '100%', overflow: 'hidden' },
          children: [
            jsx('span', {
              style: {
                ...v11BadgeStyle(attention ? 'attention' : 'done'),
                flexShrink: 0,
              },
              children: [
                jsx('span', {
                  'aria-hidden': true,
                  style: { width: 6, height: 6, borderRadius: '50%', background: v11DotColor(attention ? 'attention' : 'done') },
                }),
                dock.label,
              ],
            }),
            jsx('span', {
              style: {
                minWidth: 0,
                flex: '1 1 auto',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: V11.body,
                fontWeight: 550,
              },
              title: dock.summary,
              children: dock.summary,
            }),
          ],
        }),
        jsx('div', {
          style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginLeft: 'auto', maxWidth: '100%' },
          children: [
            (showPendingSecondary || (dock.secondarySubpage && dock.secondaryLabel)) ? jsx('button', {
              type: 'button',
              className: pendingDrawerOpen ? 'ql-btn-ink' : 'ql-btn-ghost',
              'data-qianlai-dock-pending-toggle': showPendingSecondary ? 'true' : undefined,
              'aria-expanded': showPendingSecondary ? pendingDrawerOpen : undefined,
              onClick: () => {
                if (showPendingSecondary) {
                  setPendingOpenForSession(prev => prev === sessionId ? '' : sessionId)
                } else {
                  workbenchClient.openSubpage(sessionId, dock.secondarySubpage)
                }
              },
              style: pendingDrawerOpen
                ? {
                    ...V11_INK_BUTTON,
                    padding: '6px 12px',
                    fontSize: 13,
                    maxWidth: '100%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }
                : {
                    ...V11_GHOST_BUTTON,
                    padding: '6px 12px',
                    fontSize: 13,
                    maxWidth: '100%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  },
              children: showPendingSecondary
                ? [
                    pendingDrawerOpen ? `收起待确认 (${attentionCount})` : `待确认 (${attentionCount})`,
                    jsx('span', {
                      'aria-hidden': true,
                      className: pendingDrawerOpen ? 'ql-chevron is-open' : 'ql-chevron',
                      children: qlIcon(jsx, 'down', 13),
                    }),
                  ]
                : dock.secondaryLabel + ' ›',
            }) : null,
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary',
              onClick: () => runPendingAction(dock.primaryAction),
              style: {
                ...V11_PRIMARY_BUTTON,
                padding: '6px 14px',
                fontSize: 13,
                maxWidth: '100%',
              },
              children: dock.primaryAction.label,
            }),
          ],
        }),
      ],
    })

    if (!pendingDrawerOpen && !showOnboardingGuide) return renderDockBar(false)

    if (showOnboardingGuide && practice) {
      return jsx('div', {
        style: {
          boxSizing: 'border-box',
          width: 'calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px))',
          maxWidth: 'var(--dsh-composer-card-max-width, 712px)',
          minWidth: 0,
          flex: 'none',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          overflow: 'hidden',
        },
        children: [
          jsx(OnboardingGuideCard, {
            practice,
            onTrySankeySample: () => {
              void workbenchClient.completePracticeTask?.(sessionId, 'sankey')
              workbenchClient.openSankeyTrial?.(sessionId, 'sample')
            },
            onLaunchSankeyDraft: (draft) => {
              void workbenchClient.completePracticeTask?.(sessionId, 'sankey')
              workbenchClient.launchSankeyTrialDraft?.(sessionId, draft)
            },
            onRunSankeyTrial: typeof workbenchClient.runSankeyTrial === 'function'
              ? payload => workbenchClient.runSankeyTrial(sessionId, payload)
              : undefined,
            onSkipSankey: () => {
              void workbenchClient.skipSankeyPracticeStep?.(sessionId)
            },
            onPickDailyTask: (task) => {
              const ok = workbenchClient.runAction(sessionId, {
                intent: 'send-prompt',
                label: `演练：${task.title}`,
                prompt: task.demoPrompt,
              })
              if (ok !== false) void workbenchClient.completePracticeTask?.(sessionId, task.id)
            },
            onDismissGuide: () => {
              void workbenchClient.dismissPracticeGuide?.(sessionId)
            },
          }),
        ],
      })
    }

    return jsx('div', {
      style: {
        boxSizing: 'border-box',
        width: 'calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px))',
        maxWidth: 'var(--dsh-composer-card-max-width, 712px)',
        minWidth: 0,
        flex: 'none',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        overflow: 'hidden',
      },
      children: [
        jsx('section', {
          role: 'region',
          'aria-label': '对话内待确认事项清单',
          'data-qianlai-dock-pending-drawer': 'true',
          className: 'ql-drawer-up',
          style: {
            ...V11_SURFACE_CARD,
            width: '100%',
            maxWidth: '100%',
            padding: '16px',
            boxShadow: '0 8px 24px rgba(26, 28, 26, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            maxHeight: 'min(48vh, 380px)',
            overflowY: 'auto',
            overflowX: 'hidden',
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', minWidth: 0 },
              children: [
                jsx('strong', {
                  style: { fontSize: 15, fontWeight: 700, color: V11.ink, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.4 },
                  children: `当前有 ${attentionCount} 项待确认 · 点一下直接在对话办完`,
                }),
                pendingRows.length > 1 ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-primary',
                  'data-qianlai-dock-walkthrough': 'true',
                  onClick: () => runPendingAction({
                    label: '交给张姐逐项带办',
                    intent: 'send-prompt',
                    prompt: `请按优先级把 ${snapshot.activePeriod || '本月'} 这 ${attentionCount} 项待确认事项逐一弹选择卡递给我确认或补传，一次只问我最关键的一件事。`,
                  }),
                  style: { ...V11_PRIMARY_BUTTON, padding: '7px 14px', fontSize: 13, maxWidth: '100%' },
                  children: '让张姐逐项递给我办',
                }) : null,
              ],
            }),
            jsx('div', {
              style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 },
              children: pendingRows.map(row => jsx('div', {
                'data-qianlai-dock-pending-item': row.id,
                style: {
                  ...V11_INSET_PANEL,
                  width: '100%',
                  borderLeft: `3px solid ${V11.coralDeep}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px 12px',
                  flexWrap: 'wrap',
                },
                children: [
                  jsx('div', {
                    style: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 170px', minWidth: 0 },
                    children: [
                      jsx('strong', { style: { fontSize: 14, fontWeight: 650, color: V11.ink, lineHeight: 1.45, overflowWrap: 'anywhere', wordBreak: 'break-word' }, children: row.title }),
                      row.detail ? jsx('span', { style: { fontSize: 13, color: V11.muted, lineHeight: 1.5, overflowWrap: 'anywhere', wordBreak: 'break-word' }, children: row.detail }) : null,
                    ],
                  }),
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', marginLeft: 'auto', maxWidth: '100%' },
                    children: [
                      row.secondary ? jsx('button', {
                        type: 'button',
                        className: 'ql-btn-ghost',
                        onClick: () => runPendingAction(row.secondary),
                        style: { ...V11_GHOST_BUTTON, padding: '6px 12px', fontSize: 13, maxWidth: '100%' },
                        children: row.secondary.label,
                      }) : null,
                      jsx('button', {
                        type: 'button',
                        className: 'ql-btn-primary',
                        onClick: () => runPendingAction(row.primary),
                        style: { ...V11_PRIMARY_BUTTON, padding: '6px 14px', fontSize: 13, maxWidth: '100%' },
                        children: row.primary.label,
                      }),
                    ],
                  }),
                ],
              }, row.id)),
            }),
          ],
        }),
        renderDockBar(true),
      ],
    })
  }

  ctx.slots.inject('conversation.input.dock', () =>
    ctx.slots.register(
      { name: 'conversation.input.dock', id: 'moneycome-workbench-dock', order: 10 },
      WorkbenchInputDock,
    ),
  )

  return { WorkbenchHeaderPill, useWorkbenchState }
}
