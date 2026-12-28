/**
 * 张姐独立可视化税务只读沙箱（全暗黑科技风 · 钱来品牌 V1.1 荧光绿）。
 * 整屏锁死不滚动：顶栏 HUD + 中间容器等比自适应高清画面（SVG 流光拖尾/平滑指针/点击波纹/扫描光带）
 * + 底部一体式暗黑同步状态条与 3 行实时终端轨迹（完整历史可浮层展开）。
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
  readonly kind?: 'move' | 'click' | 'scan' | 'user'
}

export interface TaxSandboxStepItem {
  readonly status: 'done' | 'active' | 'warn'
  readonly text: string
}

export interface TaxSandboxTrailPoint {
  readonly seq: number
  readonly elapsedMs: number
  readonly kind: 'navigate' | 'click' | 'scan' | 'extract' | 'user'
  readonly label: string
  readonly pageUrl?: string
  readonly x?: number
  readonly y?: number
  readonly box?: TaxSandboxBox
}

export interface TaxSandboxCapturedField {
  readonly key: string
  readonly label: string
  readonly value: string
  readonly group: 'company' | 'tax' | 'obligations'
}

export type TaxSandboxQuality = 'auto' | 'ultra' | 'balanced' | 'eco'
export type TaxSandboxTier = 'ultra' | 'balanced' | 'eco'

export interface TaxSandboxSavedSnapshotMeta {
  readonly tabKey: string
  readonly title: string
  readonly capturedAt: string
}

export interface TaxSandboxSavedSnapshotImage extends TaxSandboxSavedSnapshotMeta {
  readonly dataUrl: string
}

export interface TaxSandboxSnapshot {
  readonly mode: 'embedded' | 'window'
  readonly connected?: boolean
  readonly humanTakeover?: boolean
  readonly quality?: TaxSandboxQuality
  readonly effectiveTier?: TaxSandboxTier
  readonly targetPollMs?: number
  readonly targetFps?: number
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly frameSeq: number
  readonly frameDataUrl?: string
  readonly frameUnchanged?: boolean
  readonly pageUrl?: string
  readonly activity?: string
  readonly scanning?: boolean
  readonly cursor?: TaxSandboxCursor
  readonly snapshots?: readonly TaxSandboxSavedSnapshotMeta[]
  readonly trail?: readonly TaxSandboxTrailPoint[]
  readonly capturedFields?: readonly TaxSandboxCapturedField[]
  readonly steps?: readonly TaxSandboxStepItem[]
}

export interface TaxSandboxHostState {
  readonly flowId?: string
  readonly draftId?: string
  readonly standalone?: boolean
  readonly phase: string
  readonly message?: string
  readonly retryRead?: boolean
  readonly sandbox?: TaxSandboxSnapshot
  readonly onRead?: () => void
  readonly onRereadSnapshots?: () => void
  readonly onLoadSnapshot?: (tabKey: string) => Promise<TaxSandboxSavedSnapshotImage | null>
  readonly onTakeover?: () => void
  readonly onHandback?: () => void
  readonly onConfirm?: () => void
  readonly onCancel?: () => void
  readonly onRetryStart?: () => void
  readonly onOpenForm?: () => void
  readonly onSwitchMode?: (mode: 'embedded' | 'window') => void
  readonly onChangeQuality?: (quality: TaxSandboxQuality) => void
  readonly onInteract?: (payload: Record<string, unknown>) => void
}

const SANDBOX_STYLE_ID = 'ql-tax-sandbox-keyframes'

function ensureSandboxStyles() {
  if (typeof document === 'undefined' || document.getElementById(SANDBOX_STYLE_ID)) return
  const style = document.createElement('style')
  style.id = SANDBOX_STYLE_ID
  style.textContent = [
    '@keyframes ql-sb-ripple { 0%{transform:translate(-50%,-50%) scale(0.32);opacity:0.92} 100%{transform:translate(-50%,-50%) scale(2.35);opacity:0} }',
    '@keyframes ql-sb-dot { 0%,100%{opacity:1} 50%{opacity:0.35} }',
    '@keyframes ql-sb-comet { 0%{stroke-dashoffset:46;opacity:0.15} 20%{stroke-dashoffset:14;opacity:0.98} 64%{stroke-dashoffset:-54;opacity:0.9} 100%{stroke-dashoffset:-100;opacity:0} }',
    '@keyframes ql-sb-scan { 0%{top:-8%;opacity:0} 15%{opacity:0.95} 85%{opacity:0.95} 100%{top:102%;opacity:0} }',
    '@keyframes ql-sb-pop { 0%{transform:scale(0.94);opacity:0.5} 100%{transform:scale(1);opacity:1} }',
    '@keyframes ql-sb-aura-spin { from{transform:translate(-50%,-50%) rotate(0deg)} to{transform:translate(-50%,-50%) rotate(360deg)} }',
    '@keyframes ql-sb-aura-breathe { 0%,100%{opacity:0.45} 50%{opacity:1} }',
    '@keyframes ql-sb-rim-breathe { 0%,100%{opacity:0.52} 50%{opacity:1} }',
    '@keyframes ql-sb-nudge { 0%,100%{transform:translateX(-50%) scale(1)} 40%{transform:translateX(-50%) scale(1.04)} }',
  ].join('\n')
  document.head.appendChild(style)
}

const PHASE_META: Record<string, { label: string; tone: 'green' | 'amber' | 'coral' | 'muted' }> = {
  opening: { label: '启动沙箱', tone: 'green' },
  waiting: { label: '等待扫码', tone: 'amber' },
  reading: { label: 'AI 自动取数', tone: 'green' },
  ready: { label: '读取完成', tone: 'green' },
  submitting: { label: '正在回填', tone: 'green' },
  submitted: { label: '已回填建档', tone: 'green' },
  failed: { label: '需要重试', tone: 'coral' },
}

const DARK_ACTION_TAG: Record<TaxSandboxTrailPoint['kind'], { label: string; bg: string; color: string }> = {
  navigate: { label: '导航', bg: 'rgba(255,255,255,0.08)', color: '#B7C0B3' },
  click: { label: '点击', bg: 'rgba(154,227,109,0.18)', color: V11.green },
  scan: { label: '扫描', bg: 'rgba(105,210,255,0.18)', color: '#7AD7FF' },
  extract: { label: '提取', bg: V11.green, color: V11.ink },
  user: { label: '人工', bg: 'rgba(255,196,107,0.2)', color: '#FFC46B' },
}

const TIER_LABEL: Record<TaxSandboxTier, string> = {
  ultra: '超清',
  balanced: '均衡',
  eco: '省电',
}

function nextQualityChoice(current: TaxSandboxQuality | undefined, effective: TaxSandboxTier): TaxSandboxQuality {
  if (!current || current === 'auto') {
    return effective === 'ultra' ? 'balanced' : effective === 'balanced' ? 'eco' : 'ultra'
  }
  if (current === 'ultra') return 'balanced'
  if (current === 'balanced') return 'eco'
  return 'auto'
}

const SYNC_SLOTS = [
  { key: 'companyName', label: '企业全称' },
  { key: 'taxId', label: '信用代码' },
  { key: 'authority', label: '主管税务机关' },
  { key: 'taxpayerQualification', label: '纳税人身份' },
  { key: 'extra', label: '登记·会计' },
  { key: 'depositAccount', label: '银行账户' },
] as const

const barButtonStyle = {
  border: '1px solid rgba(255,255,255,0.16)',
  borderRadius: 7,
  padding: '4px 9px',
  fontSize: 12,
  fontWeight: 600,
  color: '#E6ECE3',
  background: 'rgba(255,255,255,0.06)',
  cursor: 'pointer',
  lineHeight: 1.35,
  whiteSpace: 'nowrap' as const,
}

const barPrimaryStyle = {
  border: `1px solid ${V11.green}`,
  borderRadius: 7,
  padding: '4px 11px',
  fontSize: 12,
  fontWeight: 700,
  color: V11.ink,
  background: V11.green,
  cursor: 'pointer',
  lineHeight: 1.35,
  whiteSpace: 'nowrap' as const,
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

function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '+0.0s'
  return `+${(ms / 1000).toFixed(1)}s`
}

function compactValue(text: string, max = 10): string {
  if (text.length <= max) return text
  return text.slice(0, max - 1) + '…'
}

function buildSyncRows(captured: readonly TaxSandboxCapturedField[]) {
  const byKey = new Map(captured.map(item => [item.key, item]))
  const extraParts = ['establishedOn', 'accountingSystem', 'incomeMethod', 'taxpayerStatus']
    .map(key => byKey.get(key))
    .filter((item): item is TaxSandboxCapturedField => Boolean(item))
    .map(item => item.value)
  return SYNC_SLOTS.map(slot => {
    if (slot.key === 'extra') {
      return { key: slot.key, label: slot.label, value: extraParts.join(' · ') }
    }
    return { key: slot.key, label: slot.label, value: byKey.get(slot.key)?.value ?? '' }
  })
}

interface TaxSandboxViewportProps {
  readonly sandbox?: TaxSandboxSnapshot
  readonly phase: string
  readonly message?: string
  readonly isLive: boolean
  readonly canTakeover: boolean
  readonly humanControl: boolean
  readonly lockNudgeSeq: number
  readonly fullModal: boolean
  readonly onToggleControl: (human: boolean) => void
  readonly onLockedTouch: () => void
  readonly onInteract?: (payload: Record<string, unknown>) => void
}

let lastWheelStamp = 0

function TaxSandboxViewport({
  sandbox,
  phase,
  message,
  isLive,
  canTakeover,
  humanControl,
  lockNudgeSeq,
  fullModal,
  onToggleControl,
  onLockedTouch,
  onInteract,
}: TaxSandboxViewportProps) {
  const canInteract = humanControl && canTakeover && Boolean(onInteract)
  const vw = sandbox?.viewportWidth || 1360
  const vh = sandbox?.viewportHeight || 900
  const currentUrl = sandbox?.pageUrl
  // 仅绘制当前页面内的空间轨迹，切到新页面后绝不残留上一页的错位绿框
  const spatialTrail = (sandbox?.trail ?? []).filter(
    (pt): pt is TaxSandboxTrailPoint & { x: number; y: number } =>
      typeof pt.x === 'number' && typeof pt.y === 'number'
      && (!currentUrl || !pt.pageUrl || pt.pageUrl === currentUrl),
  ).slice(-6)
  const latestTrail = spatialTrail[spatialTrail.length - 1]
  const activeCursor = sandbox?.cursor ?? (
    (phase === 'opening' || phase === 'reading') && latestTrail
      ? {
        x: latestTrail.x,
        y: latestTrail.y,
        label: latestTrail.label,
        box: latestTrail.box,
        kind: latestTrail.kind === 'user' ? 'user' as const : 'click' as const,
      }
      : undefined
  )
  const rippleKey = latestTrail ? `r-${latestTrail.seq}` : activeCursor ? `c-${activeCursor.x}-${activeCursor.y}` : 'none'
  const showOverlay = sandbox?.mode === 'embedded' && Boolean(sandbox.frameDataUrl)
  const isConnected = isLive || Boolean(sandbox?.connected)
  const aiOperating = isConnected && !humanControl && (phase === 'opening' || phase === 'reading' || Boolean(sandbox?.scanning))
  const aiLockedIdle = isConnected && !humanControl && !aiOperating

  // 边缘自适应翻转，避免靠右或靠顶按钮的气泡被裁出画面
  const flipLeft = Boolean(activeCursor && activeCursor.x / vw > 0.6)
  const flipDown = Boolean(activeCursor && activeCursor.y / vh < 0.14)

  const handleClick = (event: MouseEvent & { currentTarget: HTMLElement }) => {
    if (!isConnected || sandbox?.mode !== 'embedded') return
    if (!canInteract || !onInteract) {
      onLockedTouch()
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    onInteract({ kind: 'click', x, y })
  }

  const handleWheel = (event: WheelEvent) => {
    if (!isConnected || sandbox?.mode !== 'embedded') return
    // 默认 AI 接管锁定时直接吞掉滚轮，防止鼠标移过画面误滚网页
    if (!canInteract || !onInteract) {
      event.preventDefault()
      return
    }
    const stamp = typeof event.timeStamp === 'number' && event.timeStamp > 0 ? event.timeStamp : lastWheelStamp + 160
    if (stamp - lastWheelStamp < 160) return
    lastWheelStamp = stamp
    event.preventDefault()
    onInteract({ kind: 'wheel', deltaY: event.deltaY })
  }

  // 计算丝滑流星拖尾贝塞尔弧线（单次随指针划过并自然消散，不再画常驻连线与编号圆点）
  const comet = (() => {
    if (!latestTrail) return undefined
    if (phase !== 'opening' && phase !== 'reading' && latestTrail.kind !== 'user') return undefined
    const x2 = latestTrail.x
    const y2 = latestTrail.y
    const prev = spatialTrail.length >= 2 ? spatialTrail[spatialTrail.length - 2] : undefined
    let x1: number
    let y1: number
    if (prev) {
      x1 = prev.x
      y1 = prev.y
    } else {
      const cx0 = vw * 0.5
      const cy0 = vh * 0.55
      const d0 = Math.hypot(x2 - cx0, y2 - cy0)
      const step = Math.min(200, Math.max(95, d0 * 0.45))
      const ux = d0 > 1 ? (cx0 - x2) / d0 : -0.7
      const uy = d0 > 1 ? (cy0 - y2) / d0 : 0.7
      x1 = Math.max(16, Math.min(vw - 16, x2 + ux * step))
      y1 = Math.max(16, Math.min(vh - 16, y2 + uy * step))
    }
    const dist = Math.hypot(x2 - x1, y2 - y1)
    if (dist < 14) return undefined
    const mx = (x1 + x2) / 2
    const my = (y1 + y2) / 2
    const nx = -(y2 - y1) / dist
    const ny = (x2 - x1) / dist
    const bend = Math.min(56, dist * 0.14) * (latestTrail.seq % 2 === 0 ? 1 : -1)
    const cpx = mx + nx * bend
    const cpy = my + ny * bend
    const isUser = latestTrail.kind === 'user'
    return {
      key: `comet-${fullModal ? 'm' : 'p'}-${latestTrail.seq}`,
      gradId: `ql-comet-grad-${fullModal ? 'm' : 'p'}-${latestTrail.seq}`,
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cpx.toFixed(1)} ${cpy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      x1,
      y1,
      x2,
      y2,
      headColor: isUser ? '#FFD27D' : V11.green,
      midColor: isUser ? '#FF9F43' : '#52E5A8',
    }
  })()
  const frameBoxStyle = fullModal
    ? {
      width: `min(100%, calc((100vh - 110px) * ${vw} / ${vh}))`,
      aspectRatio: `${vw} / ${vh}`,
    }
    : {
      width: `min(100cqw, calc(100cqh * ${vw} / ${vh}))`,
      height: `min(100cqh, calc(100cqw * ${vh} / ${vw}))`,
    }

  const outerShadow = humanControl
    ? '0 0 0 1px rgba(255, 196, 107, 0.55), 0 0 24px rgba(255, 196, 107, 0.24)'
    : aiOperating
      ? '0 0 0 1px rgba(154, 227, 109, 0.45), 0 0 28px rgba(154, 227, 109, 0.32)'
      : aiLockedIdle
        ? '0 0 0 1px rgba(154, 227, 109, 0.35), 0 0 20px rgba(154, 227, 109, 0.22)'
        : '0 8px 28px rgba(0, 0, 0, 0.45)'

  const rimGlowShadow = humanControl
    ? 'inset 0 0 32px 6px rgba(255, 196, 107, 0.56), inset 0 0 10px 2px rgba(255, 196, 107, 0.88)'
    : aiOperating
      ? 'inset 0 0 36px 7px rgba(110, 224, 128, 0.54), inset 0 0 12px 2px rgba(154, 227, 109, 0.92)'
      : aiLockedIdle
        ? 'inset 0 0 30px 5px rgba(110, 224, 128, 0.44), inset 0 0 9px 1px rgba(154, 227, 109, 0.8)'
        : 'none'

  return jsx('div', {
    // 3px 丝滑流光外框 + 画面四边 24-30px 柔和内沿呼吸光晕（零颗粒感、不遮挡中心二维码与表格）
    style: {
      position: 'relative',
      ...frameBoxStyle,
      padding: 3,
      boxSizing: 'border-box',
      borderRadius: 12,
      overflow: 'hidden',
      background: humanControl
        ? 'rgba(255, 196, 107, 0.85)'
        : isConnected
          ? 'rgba(154, 227, 109, 0.32)'
          : 'rgba(255, 255, 255, 0.12)',
      boxShadow: outerShadow,
      transition: 'box-shadow 300ms ease, background 300ms ease',
    },
    children: [
      // GPU 丝滑旋转流光带（仅在 2.5px 外框缝隙中显现，不进入画面一像素）
      aiOperating ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: '185%',
          aspectRatio: '1 / 1',
          background: 'conic-gradient(from 0deg, transparent 0deg, rgba(154,227,109,0.18) 38deg, #9AE36D 88deg, #52E5A8 118deg, transparent 168deg, transparent 210deg, rgba(154,227,109,0.22) 265deg, #9AE36D 302deg, transparent 345deg)',
          animation: 'ql-sb-aura-spin 3.4s linear infinite',
          pointerEvents: 'none',
          zIndex: 0,
        },
      }) : null,
      aiLockedIdle ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          inset: 0,
          background: 'linear-gradient(135deg, rgba(154,227,109,0.72), rgba(82,229,168,0.22) 48%, rgba(154,227,109,0.62))',
          animation: 'ql-sb-aura-breathe 4.2s ease-in-out infinite',
          pointerEvents: 'none',
          zIndex: 0,
        },
      }) : null,
      // 内部纯净画面视口（零遮挡、零雾化）
      jsx('div', {
        role: canInteract ? 'button' : undefined,
        tabIndex: canInteract ? 0 : undefined,
        'aria-label': canInteract
          ? '人工接管中：点击与滚轮可直接操作官方页面'
          : '张姐 AI 接管中：画面已锁定防误触',
        onClick: handleClick,
        onWheel: handleWheel,
        style: {
          position: 'relative',
          zIndex: 1,
          width: '100%',
          height: '100%',
          background: '#0C0E0C',
          borderRadius: 9.5,
          overflow: 'hidden',
          cursor: canInteract ? 'pointer' : 'default',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        },
        children: [
      sandbox?.mode === 'window'
        ? jsx('div', {
          style: { padding: '24px 20px', textAlign: 'center', color: '#DCE2D8', fontSize: 13.5, lineHeight: 1.7 },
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
            style: {
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'fill',
              userSelect: 'none',
              opacity: !isConnected && (phase === 'ready' || phase === 'submitted') ? 0.74 : 1,
              transition: 'opacity 240ms ease',
            },
          })
          : jsx('div', {
            style: { padding: '28px 20px', textAlign: 'center', color: '#C8CEC5', fontSize: 13.5, lineHeight: 1.6 },
            children: [
              jsx('div', {
                style: {
                  width: 12, height: 12, borderRadius: '50%', background: V11.green, margin: '0 auto 12px',
                  boxShadow: '0 0 12px rgba(154,227,109,0.75)',
                  animation: 'ql-sb-dot 1.2s ease-in-out infinite',
                },
              }),
              jsx('div', { style: { fontWeight: 650, color: '#FFFFFF', marginBottom: 4 }, children: sandbox?.activity || '正在拉起本机只读税务沙箱…' }),
              jsx('div', { style: { fontSize: 12, color: '#8F988C' }, children: '首次加载官方页面约需 10–30 秒，画面出现后可直接扫码或观察 AI 操控轨迹' }),
            ],
          }),
      // 流光渐隐拖尾层（指针划过时带出一段柔光流星尾迹，抵达点击后自然消散）
      showOverlay && comet ? jsx('svg', {
        viewBox: `0 0 ${vw} ${vh}`,
        preserveAspectRatio: 'none',
        'aria-hidden': true,
        style: {
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 3,
          overflow: 'visible',
        },
        children: [
          jsx('defs', {
            children: jsx('linearGradient', {
              id: comet.gradId,
              gradientUnits: 'userSpaceOnUse',
              x1: comet.x1,
              y1: comet.y1,
              x2: comet.x2,
              y2: comet.y2,
              children: [
                jsx('stop', { offset: '0%', stopColor: comet.midColor, stopOpacity: 0 }),
                jsx('stop', { offset: '45%', stopColor: comet.midColor, stopOpacity: 0.42 }),
                jsx('stop', { offset: '84%', stopColor: comet.headColor, stopOpacity: 0.88 }),
                jsx('stop', { offset: '100%', stopColor: '#FFFFFF', stopOpacity: 0.98 }),
              ],
            }),
          }),
          // 外层柔和光晕尾翼
          jsx('path', {
            d: comet.d,
            pathLength: 100,
            fill: 'none',
            stroke: `url(#${comet.gradId})`,
            strokeWidth: 14,
            strokeLinecap: 'round',
            strokeDasharray: '46 110',
            style: {
              filter: 'blur(5px)',
              animation: 'ql-sb-comet 880ms cubic-bezier(0.22, 1, 0.36, 1) forwards',
            },
          }),
          // 内层丝滑主光带拖尾
          jsx('path', {
            d: comet.d,
            pathLength: 100,
            fill: 'none',
            stroke: `url(#${comet.gradId})`,
            strokeWidth: 4.5,
            strokeLinecap: 'round',
            strokeDasharray: '46 110',
            style: {
              filter: `drop-shadow(0 0 6px ${comet.headColor})`,
              animation: 'ql-sb-comet 880ms cubic-bezier(0.22, 1, 0.36, 1) forwards',
            },
          }),
        ],
      }, comet.key) : null,
      // 随指针滑行的两层柔光残影粒子（停下时自动汇入指针尖端隐藏）
      ...(showOverlay && activeCursor ? [
        { delay: '45ms', duration: '540ms', size: 10, opacity: 0.48 },
        { delay: '95ms', duration: '640ms', size: 6, opacity: 0.24 },
      ].map((ghost, idx) => jsx('span', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          left: `${(activeCursor.x / vw) * 100}%`,
          top: `${(activeCursor.y / vh) * 100}%`,
          width: ghost.size,
          height: ghost.size,
          borderRadius: '50%',
          transform: 'translate(-50%, -50%)',
          background: activeCursor.kind === 'user' ? '#FFC46B' : V11.green,
          boxShadow: activeCursor.kind === 'user'
            ? '0 0 12px 3px rgba(255, 196, 107, 0.65)'
            : '0 0 12px 3px rgba(154, 227, 109, 0.7)',
          opacity: ghost.opacity,
          pointerEvents: 'none',
          transition: `left ${ghost.duration} cubic-bezier(0.22, 1, 0.36, 1) ${ghost.delay}, top ${ghost.duration} cubic-bezier(0.22, 1, 0.36, 1) ${ghost.delay}`,
          zIndex: 5,
        },
      }, `ghost-${idx}`)) : []),
      // AI 目标元素绿色高亮框
      showOverlay && activeCursor?.box ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          left: `${(activeCursor.box.x / vw) * 100}%`,
          top: `${(activeCursor.box.y / vh) * 100}%`,
          width: `${(activeCursor.box.width / vw) * 100}%`,
          height: `${(activeCursor.box.height / vh) * 100}%`,
          border: `2.5px solid ${V11.green}`,
          background: 'rgba(154, 227, 109, 0.22)',
          borderRadius: 6,
          pointerEvents: 'none',
          boxShadow: '0 0 0 3px rgba(15, 17, 15, 0.55), 0 0 18px rgba(154, 227, 109, 0.5)',
          transition: 'all 360ms cubic-bezier(0.22, 1, 0.36, 1)',
          zIndex: 4,
        },
      }) : null,
      // 平滑移动的张姐 AI 虚拟指针 + 单次消散点击波纹 + 边缘自适应气泡
      showOverlay && activeCursor ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          left: `${(activeCursor.x / vw) * 100}%`,
          top: `${(activeCursor.y / vh) * 100}%`,
          pointerEvents: 'none',
          transition: 'left 420ms cubic-bezier(0.22, 1, 0.36, 1), top 420ms cubic-bezier(0.22, 1, 0.36, 1)',
          zIndex: 6,
        },
        children: [
          jsx('span', {
            style: {
              position: 'absolute',
              left: 0,
              top: 0,
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: `2.5px solid ${activeCursor.kind === 'user' ? '#FFC46B' : V11.green}`,
              animation: 'ql-sb-ripple 860ms ease-out 1 forwards',
            },
          }, rippleKey),
          jsx('svg', {
            width: 24,
            height: 24,
            viewBox: '0 0 24 24',
            style: {
              position: 'absolute',
              left: -3,
              top: -2,
              filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.65))',
            },
            children: jsx('path', {
              d: 'M4 2 L20 11.5 L12.8 13.4 L9.6 21 Z',
              fill: activeCursor.kind === 'user' ? '#FFC46B' : V11.green,
              stroke: V11.ink,
              strokeWidth: 1.8,
              strokeLinejoin: 'round',
            }),
          }),
          activeCursor.label ? jsx('span', {
            style: {
              position: 'absolute',
              ...(flipLeft ? { right: 16, left: 'auto' } : { left: 20, right: 'auto' }),
              top: flipDown ? 22 : -12,
              background: 'rgba(18, 20, 18, 0.94)',
              color: activeCursor.kind === 'user' ? '#FFC46B' : V11.green,
              border: `1px solid ${activeCursor.kind === 'user' ? '#FFC46B' : V11.green}`,
              fontSize: 12,
              fontWeight: 700,
              padding: '3px 9px',
              borderRadius: 7,
              whiteSpace: 'nowrap',
              boxShadow: '0 6px 16px rgba(0,0,0,0.55)',
            },
            children: activeCursor.kind === 'user' ? activeCursor.label : `张姐 · ${activeCursor.label}`,
          }) : null,
        ],
      }) : null,
      // 页面字段扫描光带动画
      showOverlay && sandbox?.scanning ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 7,
          overflow: 'hidden',
        },
        children: [
          jsx('div', {
            style: {
              position: 'absolute',
              left: 0,
              right: 0,
              height: 44,
              background: 'linear-gradient(180deg, rgba(154,227,109,0) 0%, rgba(154,227,109,0.28) 50%, rgba(154,227,109,0.85) 100%)',
              borderBottom: `2px solid ${V11.green}`,
              animation: 'ql-sb-scan 1.9s ease-in-out infinite',
            },
          }),
          jsx('span', {
            style: {
              position: 'absolute',
              right: 12,
              top: 12,
              background: 'rgba(18,20,18,0.9)',
              color: V11.green,
              border: `1px solid ${V11.green}`,
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 700,
            },
            children: '正在扫描提取官方字段…',
          }),
        ],
      }) : null,
      // 四边柔和丝滑内沿呼吸光晕（约 24-30px 渐变透明，显眼但绝不挡中心内容、无粗颗粒）
      isConnected && sandbox?.mode === 'embedded' ? jsx('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          inset: 0,
          borderRadius: 9,
          pointerEvents: 'none',
          zIndex: 8,
          boxShadow: rimGlowShadow,
          animation: aiOperating
            ? 'ql-sb-rim-breathe 2.1s ease-in-out infinite'
            : 'ql-sb-rim-breathe 2.9s ease-in-out infinite',
        },
      }) : null,
      // Ego 风格轻悬浮接管胶囊（建档未完成且连接存活期间常驻，随时可点人工接管/交回 AI）
      isConnected && sandbox?.mode === 'embedded' ? jsx('div', {
        onClick: (event: MouseEvent) => event.stopPropagation(),
        onWheel: (event: WheelEvent) => event.stopPropagation(),
        style: {
          position: 'absolute',
          bottom: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 9,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 10,
          padding: '6px 10px 6px 13px',
          borderRadius: 999,
          background: 'rgba(18, 21, 18, 0.88)',
          backdropFilter: 'blur(12px)',
          border: humanControl
            ? '1px solid rgba(255, 196, 107, 0.75)'
            : '1px solid rgba(154, 227, 109, 0.6)',
          boxShadow: '0 10px 26px rgba(0, 0, 0, 0.48)',
          maxWidth: 'calc(100% - 24px)',
          animation: lockNudgeSeq > 0 ? 'ql-sb-nudge 320ms ease-out' : 'none',
        },
        children: [
          jsx('span', {
            'aria-hidden': true,
            style: {
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: humanControl ? '#FFC46B' : V11.green,
              boxShadow: humanControl ? '0 0 8px rgba(255,196,107,0.85)' : '0 0 8px rgba(154,227,109,0.85)',
              animation: 'ql-sb-dot 1.4s ease-in-out infinite',
              flexShrink: 0,
            },
          }),
          jsx('span', {
            style: {
              fontSize: 12,
              fontWeight: 650,
              color: '#F4F7F2',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            },
            children: humanControl
              ? '人工接管中 · 操作完点右侧可随时还给张姐 AI'
              : phase === 'reading'
                ? '张姐 AI 接管中 · 正在自动读取资料'
                : phase === 'ready' || phase === 'submitted'
                  ? '张姐 AI 保持连接待命中 · 点右侧可手动接管'
                  : lockNudgeSeq > 0
                    ? '张姐 AI 接管中（已锁定防误触）· 点右侧按钮可手动接管'
                    : '张姐 AI 接管中 · 画面已锁定防误触',
          }),
          canTakeover ? jsx('button', {
            type: 'button',
            onClick: () => onToggleControl(!humanControl),
            style: humanControl
              ? {
                border: `1px solid ${V11.green}`,
                borderRadius: 999,
                padding: '3px 11px',
                fontSize: 11.5,
                fontWeight: 700,
                background: V11.green,
                color: V11.ink,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }
              : {
                border: '1px solid rgba(255, 255, 255, 0.28)',
                borderRadius: 999,
                padding: '3px 11px',
                fontSize: 11.5,
                fontWeight: 650,
                background: 'rgba(255, 255, 255, 0.1)',
                color: '#FFFFFF',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              },
            children: humanControl ? '交回张姐 AI' : '人工接管',
          }) : null,
        ],
      }, `pill-${lockNudgeSeq}`) : null,
      // 仅在连接已安全断开后显示收尾提示
      !isConnected && (phase === 'ready' || phase === 'submitted') && sandbox?.frameDataUrl ? jsx('div', {
        style: {
          position: 'absolute',
          bottom: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(18,20,18,0.92)',
          color: '#FFFFFF',
          border: `1px solid ${V11.green}`,
          borderRadius: 999,
          padding: '5px 14px',
          fontSize: 12,
          fontWeight: 650,
          whiteSpace: 'nowrap',
          zIndex: 8,
          boxShadow: '0 8px 20px rgba(0,0,0,0.5)',
        },
        children: phase === 'submitted'
          ? '✓ 已回填至「企业建档」并安全关闭税务沙箱'
          : '✓ 官方资料已提取完毕并关闭连接 · 已同步至「企业建档」',
      }) : null,
        ],
      }),
    ],
  })
}

const snapLoadSeqByFlow = new Map<string, number>()

export function TaxSandboxPanel({ state }: { state: TaxSandboxHostState }) {
  const [expanded, setExpanded] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [snapshotOpen, setSnapshotOpen] = useState(false)
  const [activeSnapKey, setActiveSnapKey] = useState('')
  const [snapCache, setSnapCache] = useState<Record<string, TaxSandboxSavedSnapshotImage>>({})
  const [snapLoading, setSnapLoading] = useState(false)
  const [pendingTakeover, setPendingTakeover] = useState<{ target: boolean; fromServer: boolean } | null>(null)
  const [lockNudgeSeq, setLockNudgeSeq] = useState(0)
  const sandbox = state.sandbox
  const phase = state.phase
  const isLive = phase === 'opening' || phase === 'waiting' || phase === 'reading'
  const isConnected = isLive || Boolean(sandbox?.connected)
  const isExpanded = expanded && isConnected
  const snapshots = sandbox?.snapshots ?? []
  const isSnapshotViewerOpen = snapshotOpen && snapshots.length > 0
  // 任何存活阶段（含 AI 读取中）都允许人工接管并随时交回张姐 AI 续跑
  const canTakeover = sandbox?.mode === 'embedded' && isConnected && Boolean(state.onInteract)
  const serverTakeover = Boolean(sandbox?.humanTakeover)
  const desiredTakeover = pendingTakeover && pendingTakeover.fromServer === serverTakeover
    ? pendingTakeover.target
    : serverTakeover
  const effectiveHumanControl = canTakeover && desiredTakeover
  const meta = PHASE_META[phase] ?? { label: phase, tone: 'muted' as const }

  const handleToggleControl = (next: boolean) => {
    setPendingTakeover({ target: next, fromServer: serverTakeover })
    if (next) {
      setLockNudgeSeq(0)
      state.onTakeover?.()
    } else {
      state.onHandback?.()
    }
  }

  const flowKey = state.flowId || 'default'

  const loadSnapshotTab = async (tabKey: string) => {
    const seq = (snapLoadSeqByFlow.get(flowKey) ?? 0) + 1
    snapLoadSeqByFlow.set(flowKey, seq)
    setActiveSnapKey(tabKey)
    if (snapCache[tabKey] || !state.onLoadSnapshot) {
      setSnapLoading(false)
      return
    }
    setSnapLoading(true)
    try {
      const loaded = await state.onLoadSnapshot(tabKey)
      if (loaded) setSnapCache(prev => ({ ...prev, [tabKey]: loaded }))
    } finally {
      if (snapLoadSeqByFlow.get(flowKey) === seq) setSnapLoading(false)
    }
  }

  const openSnapshotViewer = (tabKey?: string) => {
    const targetKey = tabKey || snapshots[0]?.tabKey
    if (!targetKey) return
    setDrawerOpen(false)
    setSnapshotOpen(true)
    void loadSnapshotTab(targetKey)
  }

  useEffect(() => {
    ensureSandboxStyles()
  }, [])

  useEffect(() => {
    if (!isExpanded && !drawerOpen && !isSnapshotViewerOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpanded(false)
        setDrawerOpen(false)
        setSnapshotOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isExpanded, drawerOpen, isSnapshotViewerOpen])

  const badgeBg = meta.tone === 'green' ? V11.green : meta.tone === 'amber' ? '#FFE8A3' : meta.tone === 'coral' ? V11.coral : '#3A3E3A'
  const badgeColor = meta.tone === 'coral' ? '#FFFFFF' : V11.ink
  const captured = sandbox?.capturedFields ?? []
  const syncRows = buildSyncRows(captured)
  const capturedCount = syncRows.filter(row => Boolean(row.value)).length
  const trail = sandbox?.trail ?? []
  const steps = sandbox?.steps ?? []
  const recentTrail = trail.slice(-3)
  const recentSteps = steps.slice(-3)
  const totalCount = trail.length || steps.length

  return jsx('section', {
    'aria-label': '张姐税务只读沙箱',
    'data-qianlai-tax-sandbox': phase,
    style: {
      position: 'relative',
      height: '100%',
      width: '100%',
      minHeight: 0,
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      background: '#111311',
      color: '#F4F7F2',
    },
    children: [
      // 1. 顶部暗黑工具栏（固定不滚动）
      jsx('header', {
        style: {
          flexShrink: 0,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px 10px',
          padding: '9px 14px',
          borderBottom: '1px solid rgba(255,255,255,0.09)',
          background: '#161916',
        },
        children: [
          jsx('div', {
            style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' },
            children: [
              jsx('span', {
                'aria-hidden': true,
                style: {
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: phase === 'failed' ? V11.coral : V11.green,
                  boxShadow: isLive ? '0 0 8px rgba(154,227,109,0.85)' : 'none',
                  animation: isLive ? 'ql-sb-dot 1.4s ease-in-out infinite' : 'none',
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
                  color: badgeColor,
                },
                children: meta.label,
              }),
              jsx('span', {
                title: sandbox?.pageUrl || '官方电子税务局',
                style: {
                  fontSize: 11.5,
                  color: '#9BA498',
                  maxWidth: 210,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
                children: shortHost(sandbox?.pageUrl),
              }),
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
              phase === 'ready' && state.onConfirm ? jsx('button', {
                type: 'button',
                onClick: state.onConfirm,
                style: barPrimaryStyle,
                children: '核对无误，回填税务资料',
              }) : null,
              phase === 'ready' && isConnected && state.onRead ? jsx('button', {
                type: 'button',
                onClick: state.onRead,
                style: barButtonStyle,
                children: '重新读取',
              }) : null,
              (phase === 'ready' || phase === 'waiting') && snapshots.length > 0 && state.onRereadSnapshots ? jsx('button', {
                type: 'button',
                title: '直接对照已保存的官方页签保底截图补读缺失字段（建档成功后自动销毁）',
                onClick: state.onRereadSnapshots,
                style: { ...barButtonStyle, borderColor: 'rgba(154,227,109,0.45)', color: V11.green },
                children: '看截图补读',
              }) : null,
              state.onOpenForm ? jsx('button', {
                type: 'button',
                onClick: state.onOpenForm,
                style: barButtonStyle,
                children: phase === 'ready' ? '去建档表核对 →' : '建档表',
              }) : null,
              canTakeover ? jsx('button', {
                type: 'button',
                onClick: () => state.onInteract?.({ kind: 'refresh' }),
                style: barButtonStyle,
                children: '刷新',
              }) : null,
              isConnected && sandbox?.mode === 'embedded' && state.onChangeQuality ? (() => {
                const eff: TaxSandboxTier = sandbox.effectiveTier ?? 'balanced'
                const pref = sandbox.quality ?? 'auto'
                const fps = sandbox.targetFps ?? (eff === 'ultra' ? 9 : eff === 'balanced' ? 6 : 3)
                return jsx('button', {
                  type: 'button',
                  title: pref === 'auto'
                    ? `当前按设备性能自动适配为「${TIER_LABEL[eff]} · ${fps}fps」，点击切换画质档位`
                    : `当前手动锁定「${TIER_LABEL[eff]} · ${fps}fps」，点击切换下一档或恢复自动`,
                  onClick: () => state.onChangeQuality?.(nextQualityChoice(pref, eff)),
                  style: {
                    ...barButtonStyle,
                    borderColor: eff === 'ultra' ? 'rgba(154,227,109,0.5)' : 'rgba(255,255,255,0.16)',
                    color: eff === 'ultra' ? V11.green : '#E6ECE3',
                  },
                  children: `${pref === 'auto' ? '自动·' : ''}${TIER_LABEL[eff]} ${fps}fps`,
                })
              })() : null,
              isConnected && sandbox?.mode === 'embedded' && sandbox.frameDataUrl ? jsx('button', {
                type: 'button',
                onClick: () => setExpanded(true),
                style: barButtonStyle,
                children: '放大 ⤢',
              }) : null,
              isLive && state.onSwitchMode ? jsx('button', {
                type: 'button',
                onClick: () => state.onSwitchMode?.(sandbox?.mode === 'window' ? 'embedded' : 'window'),
                style: barButtonStyle,
                children: sandbox?.mode === 'window' ? '切回沙箱' : '独立窗口',
              }) : null,
              isConnected && (phase === 'ready' || phase === 'submitted' || state.standalone) && state.onCancel ? jsx('button', {
                type: 'button',
                onClick: state.onCancel,
                style: { ...barButtonStyle, borderColor: 'rgba(255, 138, 128, 0.45)', color: '#FFC9C2' },
                children: '关闭沙箱',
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
      // 2. 中间全自适应暗黑主舞台（flex: 1，严格不溢出不滚动）
      jsx('div', {
        style: {
          flex: '1 1 0',
          minHeight: 0,
          width: '100%',
          padding: '10px 14px',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        children: jsx('div', {
          style: {
            width: '100%',
            height: '100%',
            containerType: 'size',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          },
          children: jsx(TaxSandboxViewport, {
            sandbox,
            phase,
            message: state.message,
            isLive,
            canTakeover,
            humanControl: effectiveHumanControl,
            lockNudgeSeq,
            fullModal: false,
            onToggleControl: handleToggleControl,
            onLockedTouch: () => setLockNudgeSeq(n => n + 1),
            onInteract: state.onInteract,
          }),
        }),
      }),
      // 3. 底部一体式暗黑科技风 HUD（单行荧光字段胶囊 + 3 行暗黑绿勾实时轨迹）
      jsx('footer', {
        style: {
          flexShrink: 0,
          background: '#161916',
          borderTop: '1px solid rgba(154,227,109,0.16)',
          padding: '8px 14px 10px',
          display: 'grid',
          gap: 7,
        },
        children: [
          // 实时状态 + 6 颗暗黑荧光字段捕获胶囊（一行紧凑排布）
          jsx('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 },
                children: [
                  jsx('span', {
                    style: {
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: capturedCount > 0 ? V11.ink : '#9BA498',
                      background: capturedCount > 0 ? V11.green : 'rgba(255,255,255,0.08)',
                      padding: '2px 7px',
                      borderRadius: 999,
                      flexShrink: 0,
                    },
                    children: `字段同步 ${capturedCount}/${syncRows.length}`,
                  }),
                  ...syncRows.map(row => {
                    const filled = Boolean(row.value)
                    return jsx('span', {
                      title: filled ? `${row.label}：${row.value}` : `${row.label}：等待 AI 提取`,
                      style: {
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 11.5,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: filled ? 'rgba(154,227,109,0.15)' : 'rgba(255,255,255,0.04)',
                        border: filled ? `1px solid rgba(154,227,109,0.65)` : '1px solid rgba(255,255,255,0.1)',
                        color: filled ? '#EFF9E6' : '#7E877B',
                        fontWeight: filled ? 620 : 450,
                        animation: filled ? 'ql-sb-pop 280ms ease-out' : 'none',
                      },
                      children: [
                        jsx('span', {
                          style: { color: filled ? V11.green : '#5A6258', fontWeight: 800, fontSize: 10.5 },
                          children: filled ? '✓' : '○',
                        }),
                        jsx('span', { children: filled ? `${row.label} ${compactValue(row.value, 8)}` : row.label }),
                      ],
                    }, row.key)
                  }),
                ],
              }),
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 },
                children: [
                  jsx('span', {
                    style: { fontSize: 11.5, color: effectiveHumanControl ? '#FFC46B' : '#838C80' },
                    children: effectiveHumanControl ? '人工接管中 · 随时可交回 AI' : 'AI 接管锁定 · 仅只读隔离',
                  }),
                  snapshots.length > 0 && state.onLoadSnapshot ? jsx('button', {
                    type: 'button',
                    title: '查看各页签临时保底截图（建档成功后自动删除）',
                    onClick: () => openSnapshotViewer(),
                    style: {
                      border: '1px solid rgba(154,227,109,0.38)',
                      background: isSnapshotViewerOpen ? 'rgba(154,227,109,0.22)' : 'rgba(255,255,255,0.05)',
                      color: '#E6F7DA',
                      borderRadius: 6,
                      padding: '2px 8px',
                      fontSize: 11.5,
                      fontWeight: 650,
                      cursor: 'pointer',
                    },
                    children: `保底截图 (${snapshots.length})`,
                  }) : null,
                  totalCount > 0 ? jsx('button', {
                    type: 'button',
                    onClick: () => {
                      setSnapshotOpen(false)
                      setDrawerOpen(prev => !prev)
                    },
                    style: {
                      border: '1px solid rgba(154,227,109,0.35)',
                      background: drawerOpen ? 'rgba(154,227,109,0.2)' : 'rgba(255,255,255,0.05)',
                      color: V11.green,
                      borderRadius: 6,
                      padding: '2px 8px',
                      fontSize: 11.5,
                      fontWeight: 650,
                      cursor: 'pointer',
                    },
                    children: drawerOpen ? '收起轨迹 ▾' : `全部轨迹 (${totalCount}) ▴`,
                  }) : null,
                ],
              }),
            ],
          }),
          // 经典暗黑科技风 3 行实时轨迹（固定最多 3 行，绝不把页面撑出滚动条）
          jsx('div', {
            style: {
              borderTop: '1px solid rgba(255,255,255,0.07)',
              paddingTop: 6,
              display: 'grid',
              gap: 4,
            },
            children: recentTrail.length > 0
              ? recentTrail.map((pt, idx) => {
                const isLatest = idx === recentTrail.length - 1
                const activeRow = isLatest && isLive
                const tag = DARK_ACTION_TAG[pt.kind] ?? DARK_ACTION_TAG.navigate
                return jsx('div', {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    fontSize: 12,
                    lineHeight: 1.4,
                    color: activeRow ? '#FFFFFF' : '#B5BEB1',
                    fontWeight: activeRow ? 620 : 450,
                  },
                  children: [
                    jsx('span', {
                      style: {
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 15,
                        height: 15,
                        borderRadius: '50%',
                        fontSize: 9.5,
                        fontWeight: 800,
                        flexShrink: 0,
                        background: activeRow ? 'rgba(154,227,109,0.2)' : V11.green,
                        color: activeRow ? V11.green : V11.ink,
                        border: activeRow ? `1px solid ${V11.green}` : 'none',
                      },
                      children: activeRow ? '▶' : '✓',
                    }),
                    jsx('span', {
                      style: {
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: '0px 5px',
                        borderRadius: 4,
                        background: tag.bg,
                        color: tag.color,
                        flexShrink: 0,
                      },
                      children: tag.label,
                    }),
                    jsx('span', {
                      style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                      title: pt.label,
                      children: pt.label,
                    }),
                    jsx('span', {
                      style: { fontSize: 11, color: '#7D877B', fontVariantNumeric: 'tabular-nums', flexShrink: 0 },
                      children: formatElapsed(pt.elapsedMs),
                    }),
                  ],
                }, `hud-${pt.seq}`)
              })
              : recentSteps.map((item, idx) => jsx('div', {
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontSize: 12,
                  lineHeight: 1.4,
                  color: item.status === 'active' ? '#FFFFFF' : item.status === 'warn' ? V11.coral : '#B5BEB1',
                  fontWeight: item.status === 'active' ? 620 : 450,
                },
                children: [
                  jsx('span', {
                    style: {
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 15,
                      height: 15,
                      borderRadius: '50%',
                      fontSize: 9.5,
                      fontWeight: 800,
                      flexShrink: 0,
                      background: item.status === 'done' ? V11.green : item.status === 'active' ? 'rgba(154,227,109,0.2)' : V11.coral,
                      color: item.status === 'active' ? V11.green : V11.ink,
                      border: item.status === 'active' ? `1px solid ${V11.green}` : 'none',
                    },
                    children: item.status === 'done' ? '✓' : item.status === 'warn' ? '!' : '▶',
                  }),
                  jsx('span', {
                    style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    children: item.text,
                  }),
                ],
              }, `st-${idx}-${item.text}`)),
          }),
        ],
      }),
      // 暗黑半透明完整轨迹与字段明细浮层（按需点击展开，绝不破坏一屏锁定）
      drawerOpen ? jsx('div', {
        role: 'region',
        'aria-label': '完整 AI 轨迹与捕获字段明细',
        style: {
          position: 'absolute',
          left: 14,
          right: 14,
          bottom: 118,
          maxHeight: '62%',
          zIndex: 12,
          borderRadius: 12,
          border: `1px solid rgba(154,227,109,0.45)`,
          background: 'rgba(18, 21, 18, 0.96)',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.65)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        },
        children: [
          jsx('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '9px 14px',
              borderBottom: '1px solid rgba(255,255,255,0.09)',
            },
            children: [
              jsx('strong', { style: { fontSize: 13, color: V11.green }, children: `完整 AI 操作轨迹（${totalCount} 步）与字段明细` }),
              jsx('button', {
                type: 'button',
                onClick: () => setDrawerOpen(false),
                style: barButtonStyle,
                children: '收起 (Esc)',
              }),
            ],
          }),
          jsx('div', {
            style: { overflowY: 'auto', padding: '10px 14px', display: 'grid', gap: 10 },
            children: [
              captured.length > 0 ? jsx('div', {
                style: {
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))',
                  gap: 6,
                },
                children: captured.map(field => jsx('div', {
                  style: {
                    padding: '6px 9px',
                    borderRadius: 8,
                    background: 'rgba(154,227,109,0.1)',
                    border: '1px solid rgba(154,227,109,0.35)',
                  },
                  children: [
                    jsx('div', { style: { fontSize: 11, color: '#9BA498' }, children: field.label }),
                    jsx('div', { style: { fontSize: 12.5, fontWeight: 650, color: '#FFFFFF', marginTop: 2, overflowWrap: 'anywhere' }, children: field.value }),
                  ],
                }, field.key)),
              }) : null,
              jsx('ol', {
                style: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 5 },
                children: trail.map(pt => {
                  const tag = DARK_ACTION_TAG[pt.kind] ?? DARK_ACTION_TAG.navigate
                  return jsx('li', {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '5px 8px',
                      borderRadius: 7,
                      background: 'rgba(255,255,255,0.04)',
                      fontSize: 12,
                      color: '#E6ECE3',
                    },
                    children: [
                      jsx('span', { style: { fontSize: 11, color: '#838C80', minWidth: 20, fontVariantNumeric: 'tabular-nums' }, children: String(pt.seq).padStart(2, '0') }),
                      jsx('span', {
                        style: { fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: tag.bg, color: tag.color, flexShrink: 0 },
                        children: tag.label,
                      }),
                      jsx('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' }, children: pt.label }),
                      jsx('span', { style: { fontSize: 11, color: '#838C80', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }, children: formatElapsed(pt.elapsedMs) }),
                    ],
                  }, `all-${pt.seq}`)
                }),
              }),
            ],
          }),
        ],
      }) : null,
      // 保底页签截图预览弹层（建档期间随时回看核对或一键按截图补读，建档完成自动销毁）
      isSnapshotViewerOpen ? (() => {
        const currentKey = activeSnapKey || snapshots[0]?.tabKey || ''
        const loaded = snapCache[currentKey]
        return jsx('div', {
          role: 'dialog',
          'aria-modal': true,
          'aria-label': '官方页签保底截图',
          className: 'ql-overlay-backdrop',
          onClick: (event: MouseEvent) => { if (event.target === event.currentTarget) setSnapshotOpen(false) },
          style: {
            position: 'fixed',
            inset: 0,
            zIndex: 9998,
            background: 'rgba(11, 13, 11, 0.92)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
            gap: 10,
          },
          children: [
            jsx('div', {
              style: {
                width: 'min(1140px, 94vw)',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                color: '#FFFFFF',
              },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx('strong', { style: { fontSize: 14.5, color: V11.green }, children: `官方页签保底截图（共 ${snapshots.length} 页）` }),
                    jsx('span', {
                      style: {
                        fontSize: 11.5,
                        color: '#CBE7B8',
                        background: 'rgba(154,227,109,0.14)',
                        border: '1px solid rgba(154,227,109,0.35)',
                        padding: '2px 8px',
                        borderRadius: 999,
                      },
                      children: '仅本地暂存 · 建档成功后自动删除',
                    }),
                  ],
                }),
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', gap: 8 },
                  children: [
                    (phase === 'ready' || phase === 'waiting') && state.onRereadSnapshots ? jsx('button', {
                      type: 'button',
                      onClick: () => {
                        setSnapshotOpen(false)
                        state.onRereadSnapshots?.()
                      },
                      style: barPrimaryStyle,
                      children: '按这组截图补读',
                    }) : null,
                    jsx('button', {
                      type: 'button',
                      onClick: () => setSnapshotOpen(false),
                      style: barButtonStyle,
                      children: '关闭 (Esc)',
                    }),
                  ],
                }),
              ],
            }),
            jsx('div', {
              style: { width: 'min(1140px, 94vw)', display: 'flex', gap: 6, flexWrap: 'wrap' },
              children: snapshots.map(snap => {
                const selected = snap.tabKey === currentKey
                return jsx('button', {
                  type: 'button',
                  onClick: () => { void loadSnapshotTab(snap.tabKey) },
                  style: {
                    ...barButtonStyle,
                    background: selected ? V11.green : 'rgba(255,255,255,0.06)',
                    color: selected ? V11.ink : '#E6ECE3',
                    borderColor: selected ? V11.green : 'rgba(255,255,255,0.16)',
                    fontWeight: selected ? 700 : 580,
                  },
                  children: snap.title,
                }, snap.tabKey)
              }),
            }),
            jsx('div', {
              style: {
                width: 'min(1140px, 94vw)',
                maxHeight: '76vh',
                borderRadius: 12,
                border: '1px solid rgba(154,227,109,0.45)',
                background: '#0C0E0C',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 320,
              },
              children: loaded?.dataUrl
                ? jsx('img', {
                  src: loaded.dataUrl,
                  alt: loaded.title,
                  style: { display: 'block', maxWidth: '100%', maxHeight: '76vh', objectFit: 'contain' },
                })
                : jsx('span', {
                  style: { fontSize: 13, color: '#9BA498' },
                  children: snapLoading ? '正在加载保底截图…' : '暂未获取到该页签截图',
                }),
            }),
          ],
        })
      })() : null,
      // 全屏放大互动弹层（大号扫码/人工点选）
      isExpanded ? jsx('div', {
        role: 'dialog',
        'aria-modal': true,
        'aria-label': '税务沙箱高清互动视图',
        className: 'ql-overlay-backdrop',
        onClick: (event: MouseEvent) => { if (event.target === event.currentTarget) setExpanded(false) },
        style: {
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          background: 'rgba(11, 13, 11, 0.94)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 18,
          gap: 10,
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
                  phase === 'ready' && isConnected && state.onRead ? jsx('button', {
                    type: 'button',
                    onClick: state.onRead,
                    style: barButtonStyle,
                    children: '重新读取',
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
            style: { width: 'min(1180px, 95vw)', display: 'flex', justifyContent: 'center' },
            children: jsx(TaxSandboxViewport, {
              sandbox,
              phase,
              message: state.message,
              isLive,
              canTakeover,
              humanControl: effectiveHumanControl,
              lockNudgeSeq,
              fullModal: true,
              onToggleControl: handleToggleControl,
              onLockedTouch: () => setLockNudgeSeq(n => n + 1),
              onInteract: state.onInteract,
            }),
          }),
        ],
      }) : null,
    ],
  })
}
