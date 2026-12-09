/**
 * 张姐内置可视化税务只读沙箱（钱来品牌 V1.1 规范）。
 * 渲染后台隔离浏览器的 CDP 实时画面流、AI 操作高亮坐标与轨迹，并支持用户直接点击画面接管操作。
 */
import { useEffect, useState } from 'react'
import { jsx } from 'react/jsx-runtime'

import { V11 } from './brand-v11.js'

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
}

export interface TaxSandboxStepItem {
  readonly status: 'done' | 'active' | 'warn'
  readonly text: string
}

export interface TaxSandboxSnapshot {
  readonly mode: 'embedded' | 'window'
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly frameDataUrl?: string
  readonly frameSeq: number
  readonly frameUnchanged?: boolean
  readonly pageUrl?: string
  readonly activity?: string
  readonly cursor?: TaxSandboxCursor
  readonly steps: readonly TaxSandboxStepItem[]
}

export interface TaxSandboxHostState {
  readonly draftId?: string
  readonly phase: string
  readonly message?: string
  readonly retryRead?: boolean
  readonly sandbox?: TaxSandboxSnapshot
  readonly onRead?: () => void
  readonly onCancel?: () => void
  readonly onSwitchMode?: (mode: 'embedded' | 'window') => void
  readonly onRetryStart?: () => void
  readonly onInteract?: (payload: { kind: 'click'; x: number; y: number } | { kind: 'wheel'; deltaY: number } | { kind: 'refresh' }) => void
}

const PHASE_META: Record<string, { label: string; tone: 'green' | 'blue' | 'coral' | 'muted' }> = {
  opening: { label: '连接中', tone: 'blue' },
  waiting: { label: '等待扫码', tone: 'green' },
  reading: { label: 'AI 自动读取中', tone: 'green' },
  ready: { label: '已读取待核对', tone: 'green' },
  submitting: { label: '回填保存中', tone: 'blue' },
  failed: { label: '未完成', tone: 'coral' },
}

const PULSE_CSS = `
@keyframes ql-sb-pulse {
  0%, 100% { transform: translate(-50%, -50%) scale(1); opacity: 0.95; }
  50% { transform: translate(-50%, -50%) scale(1.24); opacity: 0.65; }
}
@keyframes ql-sb-dot {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
`

const barButtonStyle = {
  font: 'inherit',
  fontSize: 12,
  fontWeight: 600,
  padding: '4px 10px',
  borderRadius: 7,
  border: '1px solid rgba(255,255,255,0.2)',
  background: 'rgba(255,255,255,0.08)',
  color: '#F2F5F0',
  cursor: 'pointer',
  whiteSpace: 'nowrap' as const,
}

const barPrimaryStyle = {
  ...barButtonStyle,
  border: `1px solid ${V11.green}`,
  background: V11.green,
  color: V11.ink,
  fontWeight: 700,
}

function shortHost(url?: string): string {
  if (!url) return '官方电子税务局'
  try {
    const u = new URL(url)
    return u.host + (u.pathname && u.pathname !== '/' ? u.pathname.slice(0, 22) : '')
  } catch {
    return '官方电子税务局'
  }
}

interface TaxSandboxViewportProps {
  readonly sandbox?: TaxSandboxSnapshot
  readonly phase: string
  readonly message?: string
  readonly canInteract: boolean
  readonly fullModal: boolean
  readonly onInteract?: (payload: Record<string, unknown>) => void
}

let lastWheelStamp = 0

function TaxSandboxViewport({ sandbox, phase, message, canInteract, fullModal, onInteract }: TaxSandboxViewportProps) {
  const vw = sandbox?.viewportWidth || 1360
  const vh = sandbox?.viewportHeight || 900
  const cursor = sandbox?.cursor

  const handleClick = (event: MouseEvent & { currentTarget: HTMLElement }) => {
    if (!canInteract || !onInteract) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    onInteract({ kind: 'click', x, y })
  }

  const handleWheel = (event: WheelEvent) => {
    if (!canInteract || !onInteract) return
    const stamp = typeof event.timeStamp === 'number' && event.timeStamp > 0 ? event.timeStamp : lastWheelStamp + 160
    if (stamp - lastWheelStamp < 160) return
    lastWheelStamp = stamp
    event.preventDefault()
    onInteract({ kind: 'wheel', deltaY: event.deltaY })
  }

  return jsx('div', {
    role: canInteract ? 'button' : undefined,
    tabIndex: canInteract ? 0 : undefined,
    'aria-label': canInteract ? '实时税务沙箱画面，点击可直接操作官方页面' : '实时税务沙箱画面',
    onClick: handleClick,
    onWheel: handleWheel,
    style: {
      position: 'relative',
      width: '100%',
      aspectRatio: `${vw} / ${vh}`,
      maxHeight: fullModal ? 'calc(100vh - 150px)' : 440,
      margin: '0 auto',
      background: '#111311',
      borderRadius: 10,
      overflow: 'hidden',
      cursor: canInteract ? 'pointer' : 'default',
      border: phase === 'reading' ? `2px solid ${V11.green}` : '1px solid rgba(255,255,255,0.12)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    },
    children: [
      sandbox?.mode === 'window'
        ? jsx('div', {
          style: { padding: '28px 20px', textAlign: 'center', color: '#DCE2D8', fontSize: 13.5, lineHeight: 1.7 },
          children: [
            jsx('div', { style: { fontSize: 15, fontWeight: 700, color: V11.green, marginBottom: 6 }, children: '当前在独立浏览器窗口中运行' }),
            jsx('div', { children: message || '请在弹出的官方浏览器窗口中扫码并选择企业。' }),
          ],
        })
        : sandbox?.frameDataUrl
          ? jsx('img', {
            src: sandbox.frameDataUrl,
            alt: '官方电子税务局实时画面',
            draggable: false,
            style: { display: 'block', width: '100%', height: '100%', objectFit: 'contain', userSelect: 'none' },
          })
          : jsx('div', {
            style: { padding: '32px 20px', textAlign: 'center', color: '#C8CEC5', fontSize: 13.5, lineHeight: 1.6 },
            children: [
              jsx('div', {
                style: {
                  width: 12, height: 12, borderRadius: '50%', background: V11.green, margin: '0 auto 12px',
                  animation: 'ql-sb-dot 1.2s ease-in-out infinite',
                },
              }),
              jsx('div', { style: { fontWeight: 650, color: '#FFFFFF', marginBottom: 4 }, children: sandbox?.activity || '正在拉起本机只读税务沙箱…' }),
              jsx('div', { style: { fontSize: 12, color: '#9AA096' }, children: '首次加载官方页面约需 10–30 秒，画面出现后可直接扫码或点击操作' }),
            ],
          }),
      // AI 操作元素高亮框
      sandbox?.mode === 'embedded' && sandbox.frameDataUrl && cursor?.box ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          left: `${(cursor.box.x / vw) * 100}%`,
          top: `${(cursor.box.y / vh) * 100}%`,
          width: `${(cursor.box.width / vw) * 100}%`,
          height: `${(cursor.box.height / vh) * 100}%`,
          border: `2.5px solid ${V11.green}`,
          background: 'rgba(154, 227, 109, 0.22)',
          borderRadius: 6,
          pointerEvents: 'none',
          boxShadow: '0 0 0 3px rgba(26, 28, 26, 0.45)',
        },
      }) : null,
      // AI / 手动点击脉冲光标与操作标签
      sandbox?.mode === 'embedded' && sandbox.frameDataUrl && cursor ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          left: `${(cursor.x / vw) * 100}%`,
          top: `${(cursor.y / vh) * 100}%`,
          pointerEvents: 'none',
          zIndex: 5,
        },
        children: [
          jsx('span', {
            style: {
              position: 'absolute',
              left: 0,
              top: 0,
              width: 24,
              height: 24,
              borderRadius: '50%',
              border: `3px solid ${V11.green}`,
              background: 'rgba(154, 227, 109, 0.35)',
              animation: 'ql-sb-pulse 1s ease-in-out infinite',
            },
          }),
          cursor.label ? jsx('span', {
            style: {
              position: 'absolute',
              left: 16,
              top: -12,
              background: V11.ink,
              color: V11.green,
              border: `1px solid ${V11.green}`,
              fontSize: 12,
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 6,
              whiteSpace: 'nowrap',
              boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
            },
            children: cursor.label,
          }) : null,
        ],
      }) : null,
    ],
  })
}

export function TaxSandboxPanel({ state }: { state: TaxSandboxHostState }) {
  const [expanded, setExpanded] = useState(false)
  const sandbox = state.sandbox
  const phase = state.phase
  const isLive = phase === 'opening' || phase === 'waiting' || phase === 'reading'
  const isExpanded = expanded && isLive
  const canInteract = sandbox?.mode === 'embedded' && (phase === 'opening' || phase === 'waiting') && Boolean(state.onInteract)
  const meta = PHASE_META[phase] ?? { label: phase, tone: 'muted' as const }

  useEffect(() => {
    if (!isExpanded) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isExpanded])

  const badgeBg = meta.tone === 'green' ? V11.green : meta.tone === 'blue' ? V11.blue : meta.tone === 'coral' ? V11.coral : V11.paper
  const steps = sandbox?.steps ?? []

  return jsx('section', {
    'aria-label': '张姐税务只读沙箱',
    'data-qianlai-tax-sandbox': phase,
    style: {
      marginBottom: 14,
      borderRadius: 14,
      overflow: 'hidden',
      border: `1.5px solid ${V11.ink}`,
      background: V11.ink,
      color: V11.white,
      boxShadow: '0 8px 24px rgba(26, 28, 26, 0.14)',
    },
    children: [
      jsx('style', { children: PULSE_CSS }),
      // 顶部深色标题控制栏
      jsx('div', {
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px 10px',
          padding: '10px 14px',
          borderBottom: '1px solid rgba(255,255,255,0.12)',
        },
        children: [
          jsx('div', {
            style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' },
            children: [
              jsx('span', {
                style: {
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: isLive ? V11.green : meta.tone === 'coral' ? V11.coral : V11.disabled,
                  animation: isLive ? 'ql-sb-dot 1.4s ease-in-out infinite' : undefined,
                  flexShrink: 0,
                },
              }),
              jsx('strong', { style: { fontSize: 13.5, fontWeight: 700, color: '#FFFFFF' }, children: '张姐税务沙箱' }),
              jsx('span', {
                style: {
                  fontSize: 11.5,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: badgeBg,
                  color: V11.ink,
                },
                children: meta.label,
              }),
              sandbox?.pageUrl ? jsx('span', {
                style: {
                  fontSize: 11.5,
                  color: '#AEB5AA',
                  fontFamily: 'SFMono-Regular, Consolas, monospace',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  maxWidth: 240,
                },
                title: sandbox.pageUrl,
                children: shortHost(sandbox.pageUrl),
              }) : null,
            ],
          }),
          jsx('div', {
            style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
            children: [
              phase === 'waiting' && state.onRead ? jsx('button', {
                type: 'button',
                onClick: state.onRead,
                style: barPrimaryStyle,
                children: state.retryRead ? '重试读取' : '已登录，立即读取',
              }) : null,
              sandbox?.mode === 'embedded' && isLive && state.onInteract ? jsx('button', {
                type: 'button',
                onClick: () => state.onInteract?.({ kind: 'refresh' }),
                style: barButtonStyle,
                children: '刷新',
              }) : null,
              sandbox?.mode === 'embedded' && sandbox.frameDataUrl ? jsx('button', {
                type: 'button',
                onClick: () => setExpanded(true),
                style: barButtonStyle,
                children: '放大扫码 ⤢',
              }) : null,
              isLive && state.onSwitchMode ? jsx('button', {
                type: 'button',
                onClick: () => state.onSwitchMode?.(sandbox?.mode === 'window' ? 'embedded' : 'window'),
                style: barButtonStyle,
                children: sandbox?.mode === 'window' ? '切回内嵌沙箱' : '独立窗口打开',
              }) : null,
              phase === 'failed' && state.onRetryStart ? jsx('button', {
                type: 'button',
                onClick: state.onRetryStart,
                style: barPrimaryStyle,
                children: '重新打开沙箱',
              }) : null,
            ],
          }),
        ],
      }),
      // 实时画面容器
      jsx('div', {
        style: { padding: '10px 12px 8px' },
        children: [
          jsx(TaxSandboxViewport, {
            sandbox,
            phase,
            message: state.message,
            canInteract,
            fullModal: false,
            onInteract: state.onInteract,
          }),
          jsx('div', {
            style: {
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginTop: 8,
              fontSize: 12,
              color: '#C8CEC5',
            },
            children: [
              jsx('span', { style: { fontWeight: 550, color: '#EEF4E7' }, children: sandbox?.activity || state.message || '只读沙箱运行中…' }),
              jsx('span', { style: { color: '#9AA096' }, children: canInteract ? '可直接点击画面操作 · 仅只读查询' : '只读安全隔离' }),
            ],
          }),
        ],
      }),
      // AI 实时操作步骤轨迹
      steps.length ? jsx('div', {
        style: {
          padding: '8px 14px 12px',
          borderTop: '1px solid rgba(255,255,255,0.1)',
          background: 'rgba(255,255,255,0.03)',
          display: 'grid',
          gap: 5,
        },
        children: steps.slice(-4).map((item, idx) => jsx('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12.5,
            lineHeight: 1.45,
            color: item.status === 'active' ? '#FFFFFF' : item.status === 'warn' ? V11.coral : '#AEB5AA',
            fontWeight: item.status === 'active' ? 620 : 450,
          },
          children: [
            jsx('span', {
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 16,
                height: 16,
                borderRadius: '50%',
                fontSize: 10.5,
                fontWeight: 800,
                flexShrink: 0,
                background: item.status === 'done' ? V11.green : item.status === 'active' ? 'rgba(154,227,109,0.2)' : V11.coral,
                color: item.status === 'active' ? V11.green : V11.ink,
                border: item.status === 'active' ? `1px solid ${V11.green}` : 'none',
              },
              children: item.status === 'done' ? '✓' : item.status === 'warn' ? '!' : '▶',
            }),
            jsx('span', { children: item.text }),
          ],
        }, `${idx}-${item.text}`)),
      }) : null,
      // 全屏放大互动弹层（大号扫码/人工点选）
      isExpanded ? jsx('div', {
        role: 'dialog',
        'aria-modal': true,
        'aria-label': '税务沙箱高清互动视图',
        onClick: (event: MouseEvent) => { if (event.target === event.currentTarget) setExpanded(false) },
        style: {
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          background: 'rgba(14, 16, 14, 0.9)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20,
          gap: 12,
        },
        children: [
          jsx('div', {
            style: {
              width: 'min(1180px, 95vw)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              color: '#FFFFFF',
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
                children: [
                  jsx('strong', { style: { fontSize: 15, color: V11.green }, children: '张姐税务只读沙箱 · 高清互动视图' }),
                  jsx('span', { style: { fontSize: 13, color: '#C8CEC5' }, children: sandbox?.activity || state.message || '' }),
                ],
              }),
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 8 },
                children: [
                  phase === 'waiting' && state.onRead ? jsx('button', {
                    type: 'button',
                    onClick: state.onRead,
                    style: barPrimaryStyle,
                    children: state.retryRead ? '重试读取' : '已登录，立即读取',
                  }) : null,
                  jsx('button', {
                    type: 'button',
                    onClick: () => setExpanded(false),
                    style: barButtonStyle,
                    children: '收起 (Esc)',
                  }),
                ],
              }),
            ],
          }),
          jsx('div', {
            style: { width: 'min(1180px, 95vw)' },
            children: jsx(TaxSandboxViewport, {
              sandbox,
              phase,
              message: state.message,
              canInteract,
              fullModal: true,
              onInteract: state.onInteract,
            }),
          }),
        ],
      }) : null,
    ],
  })
}
