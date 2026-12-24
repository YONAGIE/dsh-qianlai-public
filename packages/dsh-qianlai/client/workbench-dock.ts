import {
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_PRIMARY_BUTTON,
  v11BadgeStyle,
  v11DotColor,
} from './brand-v11.js'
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
        trialLaunch: null as null | { readonly mode: 'sample' | 'input'; readonly seq: number },
        workingStatus: null as WorkbenchWorkingStatus | null,
        liveDelta: null as WorkbenchLiveDelta | null,
        liveDeltaTimer: null as ReturnType<typeof setTimeout> | null,
      }
      states.set(sessionId, entry)
    }
    return entry
  }

  function notify(sessionId) {
    const entry = ensure(sessionId)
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
    if (requestedPeriod !== undefined) entry.periodKey = requestedPeriod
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
        const delta = computeWorkbenchDelta(prevSnapshot, value, ++entry.deltaSeq)
        if (delta) {
          entry.liveDelta = delta
          if (entry.liveDeltaTimer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
            window.clearTimeout(entry.liveDeltaTimer)
          }
          if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
            entry.liveDeltaTimer = window.setTimeout(() => {
              entry.liveDeltaTimer = null
              if (entry.liveDelta?.seq === delta.seq) {
                entry.liveDelta = null
                notify(sessionId)
              }
            }, 10_000)
          }
        }
        entry.error = ''
      } else {
        entry.error = value?.message || ''
      }
      notify(sessionId)
      return entry.snapshot
    } catch {
      if (seq === entry.seq) {
        entry.loading = false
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
    void refresh(sessionId)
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

  async function completePracticeTask(sessionId: string, taskId: string) {
    const entry = ensure(sessionId)
    if (entry.snapshot?.practice && !entry.snapshot.practice.completedIds.includes(taskId)) {
      const nextIds = [...entry.snapshot.practice.completedIds, taskId]
      const dailyDone = nextIds.filter(id => id !== 'sankey').length
      entry.snapshot = {
        ...entry.snapshot,
        practice: {
          ...entry.snapshot.practice,
          completedIds: nextIds,
          completedCount: nextIds.length,
          dailyCompletedCount: dailyDone,
          allDone: nextIds.length >= 6,
        },
      }
      notify(sessionId)
    }
    const conn = getConnection()
    if (!sessionId || !conn?.rpc?.call) return { accepted: false, message: '服务暂未就绪。' }
    try {
      const response = await conn.rpc.call('/api', 'qianlai/workbench', {
        action: 'practice-complete',
        sessionId,
        taskId,
      }, typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8_000) : undefined)
      if (response?.ok && response.value?.accepted && response.value.practice && entry.snapshot) {
        entry.snapshot = { ...entry.snapshot, practice: response.value.practice }
        notify(sessionId)
      }
      return response?.ok ? response.value : { accepted: false, message: '演练进度保存失败。' }
    } catch {
      return { accepted: false, message: '演练进度保存超时。' }
    }
  }

  function setWorkingStatus(sessionId: string, status: WorkbenchWorkingStatus | null) {
    const entry = ensure(sessionId)
    const prevActive = entry.workingStatus?.active ?? false
    const prevLabel = entry.workingStatus?.label ?? ''
    const nextActive = status?.active ?? false
    const nextLabel = status?.label ?? ''
    if (prevActive === nextActive && prevLabel === nextLabel) return
    entry.workingStatus = status
    notify(sessionId)
  }

  function clearLiveDelta(sessionId: string) {
    const entry = ensure(sessionId)
    if (entry.liveDeltaTimer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
      window.clearTimeout(entry.liveDeltaTimer)
      entry.liveDeltaTimer = null
    }
    if (!entry.liveDelta) return
    entry.liveDelta = null
    notify(sessionId)
  }

  function clearTrialLaunch(sessionId) {
    const entry = ensure(sessionId)
    if (!entry.trialLaunch) return
    entry.trialLaunch = null
    notify(sessionId)
  }

  function runAction(sessionId, action) {
    if (!action || !sessionId) return false
    if (action.intent === 'pick-files') {
      if (pickFiles(sessionId)) return true
      if (action.prompt) {
        void sendReply(sessionId, action.prompt)
        return true
      }
      return false
    }
    if (action.intent === 'open-subpage') {
      openSubpage(sessionId, action.subpage || 'home')
      return true
    }
    if (action.intent === 'send-prompt' && action.prompt) {
      void sendReply(sessionId, action.prompt)
      return true
    }
    return false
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
    completePracticeTask,
    setWorkingStatus,
    clearLiveDelta,
    clearTrialLaunch,
    runAction,
  }
}

export function registerWorkbenchDock(ctx, { jsx, useEffect, useState, usePreset, workbenchClient }) {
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
    return sessionId ? workbenchClient.getState(sessionId) : null
  }

  function WorkbenchBriefButton({ sessionId, active }) {
    const state = useWorkbenchState(sessionId, active)
    const brief = state?.snapshot?.ready ? state.snapshot.onboardingBrief : null
    if (!active || !brief) return null
    return jsx('button', {
      type: 'button',
      className: 'ql-btn-ghost',
      'data-qianlai-brief-trigger': true,
      title: '重看张姐接账汇报（支持一页总览与打印存 PDF）',
      onClick: () => workbenchClient.openBrief(sessionId, 'steps'),
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        border: `1px solid ${V11.purpleBorder}`,
        borderRadius: 9,
        padding: '4px 8px',
        font: 'inherit',
        fontSize: 12,
        fontWeight: 580,
        cursor: 'pointer',
        background: V11.purpleTint,
        color: V11.ink,
        whiteSpace: 'nowrap',
        flexShrink: 0,
      },
      children: [qlIcon(jsx, 'brief', 13), '接账汇报'],
    })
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
    const snapshot = state?.snapshot
    if (!active || !snapshot?.ready || !snapshot.dock) return null
    const dock = snapshot.dock
    const attention = ['material', 'report-stale', 'evidence_missing', 'unexplained_transaction', 'deadline', 'payroll'].includes(dock.kind)
    const progressExceptions = snapshot.subpages?.progress?.exceptions ?? []
    const progressAttentionItems = (snapshot.subpages?.progress?.items ?? []).filter(item => item.status === 'attention')
    const attentionCount = progressExceptions.length > 0 ? progressExceptions.length : progressAttentionItems.length
    const showPendingSecondary = dock.secondarySubpage === 'progress' && attentionCount > 0
    return jsx('div', {
      role: 'region',
      'aria-label': '当前下一步行动条',
      'data-qianlai-workbench-dock': dock.kind,
      style: {
        boxSizing: 'border-box',
        width: 'calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px))',
        maxWidth: 'var(--dsh-composer-card-max-width, 712px)',
        flex: 'none',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px 12px',
        margin: '0 auto',
        padding: '9px 13px',
        borderRadius: 'var(--dsw-radius-lg, 12px)',
        border: attention ? `1px solid ${V11.coralBorder}` : `1px solid ${V11.greenBorder}`,
        background: attention ? V11.coralTint : V11.greenTint,
        color: V11.ink,
        fontSize: 13,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 200px' },
          children: [
            jsx('span', {
              style: {
                ...v11BadgeStyle(attention ? 'attention' : 'done'),
                background: V11.white,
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
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: V11.body,
              },
              title: dock.summary,
              children: dock.summary,
            }),
          ],
        }),
        jsx('div', {
          style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexShrink: 0 },
          children: [
            dock.secondarySubpage && dock.secondaryLabel ? jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              onClick: () => workbenchClient.openSubpage(sessionId, dock.secondarySubpage),
              style: showPendingSecondary
                ? {
                    ...V11_GHOST_BUTTON,
                    padding: '5px 10px',
                    fontSize: 12,
                    borderColor: V11.coralBorder,
                    background: V11.coralTint,
                    color: '#B42318',
                    fontWeight: 700,
                  }
                : {
                    ...V11_GHOST_BUTTON,
                    padding: '5px 10px',
                    fontSize: 12.5,
                    background: V11.white,
                  },
              children: showPendingSecondary ? `待确认 (${attentionCount}) ›` : dock.secondaryLabel + ' ›',
            }) : null,
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary',
              onClick: () => workbenchClient.runAction(sessionId, dock.primaryAction),
              style: {
                ...V11_PRIMARY_BUTTON,
                padding: '5px 13px',
                fontSize: 12.5,
              },
              children: dock.primaryAction.label,
            }),
          ],
        }),
      ],
    })
  }

  ctx.slots.inject('conversation.input.dock', () =>
    ctx.slots.register(
      { name: 'conversation.input.dock', id: 'moneycome-workbench-dock', order: 10 },
      WorkbenchInputDock,
    ),
  )

  return { WorkbenchHeaderPill, WorkbenchBriefButton, useWorkbenchState }
}
