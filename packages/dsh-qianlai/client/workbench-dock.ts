
export function createWorkbenchClient({ getConnection, openSidebar, toggleSidebar, sendReply, pickFiles }) {
  const states = new Map()
  const listeners = new Set<(sessionId: string, entry: unknown) => void>()

  function ensure(sessionId) {
    let entry = states.get(sessionId)
    if (!entry) {
      entry = { snapshot: null, periodKey: undefined, subpage: 'home', loading: false, error: '', seq: 0, initialized: false }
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
        entry.snapshot = value
        if (value.ready && value.activePeriod) entry.periodKey = value.activePeriod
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

  return { subscribe, getState, refresh, setSubpage, openSubpage, togglePanel, downloadReport, runAction }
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

  function WorkbenchHeaderPill({ sessionId, active }) {
    const state = useWorkbenchState(sessionId, active)
    const snapshot = state?.snapshot
    if (!active || !snapshot?.ready || !snapshot.pill) return null
    const attention = snapshot.pill.tone === 'attention'
    return jsx('button', {
      type: 'button',
      'data-qianlai-workbench-pill': true,
      title: '展开或收起张姐工作台',
      onClick: () => workbenchClient.togglePanel(sessionId),
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        border: attention ? '1px solid #ebd2b4' : '1px solid #c4eacf',
        borderRadius: 999,
        padding: '4px 10px',
        font: 'inherit',
        fontSize: 12.5,
        fontWeight: 560,
        cursor: 'pointer',
        background: attention ? '#fff8ef' : '#edf8f1',
        color: attention ? '#9e5310' : '#1b6f4a',
      },
      children: [
        jsx('span', {
          'aria-hidden': true,
          style: {
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: attention ? '#d97706' : '#1f8a5b',
            flexShrink: 0,
          },
        }),
        snapshot.pill.text,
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
        padding: '8px 12px',
        borderRadius: 'var(--dsw-radius-lg, 12px)',
        border: attention ? '1px solid #ebd2b4' : '1px solid #c4eacf',
        background: attention
          ? 'color-mix(in srgb, #f59e0b 7%, var(--dsw-alias-fill-primary, #fff))'
          : 'color-mix(in srgb, #1f8a5b 5%, var(--dsw-alias-fill-primary, #fff))',
        color: 'var(--dsw-alias-label-primary, #24433a)',
        fontSize: 13,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 200px' },
          children: [
            jsx('span', {
              style: {
                flexShrink: 0,
                padding: '2px 7px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 620,
                background: attention ? '#fef3c7' : '#dcf2e4',
                color: attention ? '#9e5310' : '#1b6f4a',
              },
              children: dock.label,
            }),
            jsx('span', {
              style: {
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'var(--dsw-alias-label-primary, #24433a)',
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
              onClick: () => workbenchClient.openSubpage(sessionId, dock.secondarySubpage),
              style: {
                font: 'inherit',
                fontSize: 12.5,
                padding: '4px 9px',
                borderRadius: 8,
                border: '1px solid color-mix(in srgb, currentColor 16%, transparent)',
                background: 'transparent',
                color: 'var(--dsw-alias-label-secondary, #476257)',
                cursor: 'pointer',
              },
              children: dock.secondaryLabel + ' ›',
            }) : null,
            jsx('button', {
              type: 'button',
              onClick: () => workbenchClient.runAction(sessionId, dock.primaryAction),
              style: {
                font: 'inherit',
                fontSize: 12.5,
                fontWeight: 600,
                padding: '5px 12px',
                borderRadius: 8,
                border: '1px solid #1b6f4a',
                background: '#1b6f4a',
                color: '#fff',
                cursor: 'pointer',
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

  return { WorkbenchHeaderPill, useWorkbenchState }
}
