/**
 * 钱来品牌视觉规范 V1.1 共享样式层（零外部依赖，兼容 DSH 浅色/深色宿主与 Vitest Node 环境）。
 */
import type { JsxFn } from './rpc-contracts.js'

export const V11 = {
  // 品牌主色（钱来绿）
  green: '#9AE36D',
  greenHover: '#8BD85C',
  greenDeep: '#5CBB3A',
  greenGrad: 'linear-gradient(90deg, #B6EF8F 0%, #7BD352 100%)',
  greenTint: '#EEF4E7',
  greenBorder: '#CFE2C1',

  // 产品分类辅助色
  blue: '#86C5F5',
  blueDeep: '#2F8FD6',
  blueGrad: 'linear-gradient(90deg, #AEDDFF 0%, #5EB4F0 100%)',
  blueTint: '#E8F2FC',
  blueBorder: '#CBE2F7',

  coral: '#FF9E8A',
  coralDeep: '#E5603F',
  coralGrad: 'linear-gradient(90deg, #FFC2B3 0%, #FF8F78 100%)',
  coralTint: '#FDECE7',
  coralBorder: '#F4C4B7',

  purple: '#BBA6F5',
  purpleDeep: '#7D5FD6',
  purpleGrad: 'linear-gradient(90deg, #D6C6FF 0%, #A98CF0 100%)',
  purpleTint: '#F0EBFC',
  purpleBorder: '#DACFF9',

  // 7 档中性色（V1.1 第 08 节 + 第 09 节 WCAG 2.2 对比度）
  ink: '#1A1C1A',
  body: '#2A2D28',
  muted: '#5F665D',
  weak: '#8A8F88',
  tagGray: '#9AA096',
  disabled: '#C2C7BE',
  line: '#DCE0D9',
  lineSoft: '#E8ECE6',
  paper: '#F4F5F4',
  white: '#FFFFFF',
  danger: '#C94429',
} as const

/**
 * 注入给 DSH 宿主的 V1.1 钱来绿主题色阶。
 * 保持与钱来绿 #9AE36D 一致的轻盈鲜明感，同时兼顾 DSH 宿主按钮/气泡/焦点环的可读对比度。
 */
export const V11_DSH_SCALE: Readonly<Record<number, string>> = {
  50: '#F4F9EF',
  100: '#EEF4E7',
  200: '#D8ECC8',
  300: '#B6EF8F',
  400: '#9AE36D',
  450: '#7BD352',
  500: '#5CBB3A',
  600: '#3D8F24',
  800: '#2A2D28',
  900: '#1A1C1A',
}

export const V11_DSH_TOKENS = {
  ...Object.fromEntries(
    Object.entries(V11_DSH_SCALE).map(([step, value]) => [`--dsw-static-deepseek-${step}`, { light: value, dark: value }]),
  ),
  '--dsw-specific-sidebar-fill': { light: V11.paper, dark: 'var(--dsw-static-neutral-bluish-900)' },
  '--dsw-alias-label-primary-bluish': { light: V11.ink, dark: 'var(--dsw-static-neutral-bluish-50)' },
} as const

export const V11_PRIMARY_BUTTON = {
  font: 'inherit',
  fontSize: 13,
  fontWeight: 650,
  padding: '7px 14px',
  borderRadius: 9,
  border: `1px solid ${V11.green}`,
  background: V11.green,
  color: V11.ink,
  cursor: 'pointer',
  transition: 'background 150ms ease, transform 120ms ease',
} as const

export const V11_INK_BUTTON = {
  font: 'inherit',
  fontSize: 13,
  fontWeight: 650,
  padding: '8px 18px',
  borderRadius: 999,
  border: `1px solid ${V11.ink}`,
  background: V11.ink,
  color: V11.white,
  cursor: 'pointer',
  transition: 'background 150ms ease',
} as const

export const V11_GHOST_BUTTON = {
  font: 'inherit',
  fontSize: 12.5,
  fontWeight: 550,
  padding: '6px 11px',
  borderRadius: 8,
  border: `1px solid ${V11.line}`,
  background: 'var(--dsw-alias-fill-primary, #FFFFFF)',
  color: 'var(--dsw-alias-label-primary, #1A1C1A)',
  cursor: 'pointer',
  transition: 'background 150ms ease, border-color 150ms ease, color 150ms ease',
} as const

export const V11_SOFT_GREEN_BUTTON = {
  font: 'inherit',
  fontSize: 13,
  fontWeight: 600,
  padding: '6px 12px',
  borderRadius: 8,
  border: `1px solid ${V11.greenBorder}`,
  background: V11.greenTint,
  color: V11.ink,
  cursor: 'pointer',
  transition: 'background 150ms ease, border-color 150ms ease, color 150ms ease',
} as const

export const V11_INPUT_STYLE = {
  background: 'var(--dsw-alias-fill-primary, #FFFFFF)',
  color: 'var(--dsw-alias-label-primary, #1A1C1A)',
  border: `1px solid ${V11.line}`,
  borderRadius: 9,
  width: '100%',
  boxSizing: 'border-box' as const,
  minWidth: 0,
  minHeight: 38,
  padding: '6px 10px',
  font: 'inherit',
}

export const V11_CARD_STYLE = {
  border: `1px solid ${V11.line}`,
  borderRadius: 12,
  margin: '0 0 12px',
  padding: '14px clamp(12px, 4%, 18px)',
  minWidth: 0,
  background: 'var(--dsw-alias-fill-primary, #FFFFFF)',
  color: 'var(--dsw-alias-label-primary, #1A1C1A)',
  boxShadow: '0 1px 3px rgba(26, 28, 26, 0.04)',
}

export type V11BadgeTone = 'done' | 'attention' | 'blue' | 'purple' | 'neutral'

export function v11BadgeStyle(tone: V11BadgeTone) {
  const palette = {
    done: { bg: V11.greenTint, border: V11.greenBorder, color: V11.ink },
    attention: { bg: V11.coralTint, border: V11.coralBorder, color: V11.ink },
    blue: { bg: V11.blueTint, border: V11.blueBorder, color: V11.ink },
    purple: { bg: V11.purpleTint, border: V11.purpleBorder, color: V11.ink },
    neutral: { bg: V11.paper, border: V11.lineSoft, color: V11.body },
  }[tone]
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: '3px 9px',
    borderRadius: 999,
    border: `1px solid ${palette.border}`,
    fontSize: 11.5,
    fontWeight: 600,
    lineHeight: 1.3,
    whiteSpace: 'nowrap' as const,
    background: palette.bg,
    color: palette.color,
    fontVariantNumeric: 'tabular-nums' as const,
  }
}

export function v11DotColor(tone: V11BadgeTone): string {
  if (tone === 'done') return V11.greenDeep
  if (tone === 'attention') return V11.coralDeep
  if (tone === 'blue') return V11.blueDeep
  if (tone === 'purple') return V11.purpleDeep
  return V11.weak
}

export function v11IconBadge(tone: 'green' | 'blue' | 'coral' | 'purple' | 'neutral', size = 30) {
  const colors = {
    green: { bg: V11.greenTint, color: V11.ink },
    blue: { bg: V11.blueTint, color: V11.blueDeep },
    coral: { bg: V11.coralTint, color: V11.coralDeep },
    purple: { bg: V11.purpleTint, color: V11.purpleDeep },
    neutral: { bg: V11.paper, color: V11.body },
  }[tone]
  return {
    width: size,
    height: size,
    borderRadius: 8,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    background: colors.bg,
    color: colors.color,
  }
}

import { formatCurrency } from './shared/utils.js'

export { formatCurrency }

/**
 * 为纯数字或含币符金额补充千分位逗号，且始终保持正负号位于 ¥ 之前（如 `-¥12,500.00`）。
 * 保留既有调用约定：若入参未带 ¥，则返回纯带逗号数字；若入参已带 ¥，则返回带 ¥ 且符号前置的规范格式。
 */
export function formatMoney(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '0.00'
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? formatCurrency(raw, { prefix: '' }) : '—'
  }
  const str = String(raw).trim()
  if (!str) return '0.00'
  const hasYuan = /[¥￥]/.test(str)
  return formatCurrency(str, { prefix: hasYuan ? '¥' : '' })
}

export type QlIconName =
  | 'check'
  | 'alert'
  | 'progress'
  | 'wallet'
  | 'report'
  | 'folder'
  | 'chevron'
  | 'back'
  | 'phone'
  | 'chat'
  | 'layout'
  | 'spark'
  | 'close'
  | 'down'
  | 'calendar'
  | 'printer'
  | 'brief'
  | 'wechat'

export function qlIcon(jsx: JsxFn, name: QlIconName, size = 15) {
  const base = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: name === 'check' ? 2.4 : 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    style: { display: 'block', flexShrink: 0 },
  }
  const paths: Record<QlIconName, unknown[]> = {
    check: [jsx('polyline', { points: '20 6 9 17 4 12' }, 'p1')],
    alert: [
      jsx('circle', { cx: 12, cy: 12, r: 10 }, 'p1'),
      jsx('line', { x1: 12, y1: 8, x2: 12, y2: 12 }, 'p2'),
      jsx('line', { x1: 12, y1: 16, x2: 12.01, y2: 16 }, 'p3'),
    ],
    progress: [
      jsx('path', { d: 'M9 11l3 3L22 4' }, 'p1'),
      jsx('path', { d: 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' }, 'p2'),
    ],
    wallet: [
      jsx('rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }, 'p1'),
      jsx('line', { x1: 2, y1: 10, x2: 22, y2: 10 }, 'p2'),
    ],
    report: [
      jsx('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }, 'p1'),
      jsx('polyline', { points: '14 2 14 8 20 8' }, 'p2'),
      jsx('line', { x1: 16, y1: 13, x2: 8, y2: 13 }, 'p3'),
      jsx('line', { x1: 16, y1: 17, x2: 8, y2: 17 }, 'p4'),
    ],
    folder: [
      jsx('path', { d: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' }, 'p1'),
    ],
    chevron: [jsx('polyline', { points: '9 18 15 12 9 6' }, 'p1')],
    back: [jsx('polyline', { points: '15 18 9 12 15 6' }, 'p1')],
    down: [jsx('polyline', { points: '6 9 12 15 18 9' }, 'p1')],
    close: [jsx('path', { d: 'M18 6L6 18M6 6l12 12' }, 'p1')],
    calendar: [
      jsx('rect', { x: 3, y: 4, width: 18, height: 18, rx: 2 }, 'p1'),
      jsx('line', { x1: 16, y1: 2, x2: 16, y2: 6 }, 'p2'),
      jsx('line', { x1: 8, y1: 2, x2: 8, y2: 6 }, 'p3'),
      jsx('line', { x1: 3, y1: 10, x2: 21, y2: 10 }, 'p4'),
    ],
    phone: [
      jsx('rect', { x: 5, y: 2, width: 14, height: 20, rx: 2 }, 'p1'),
      jsx('line', { x1: 12, y1: 18, x2: 12.01, y2: 18 }, 'p2'),
    ],
    chat: [
      jsx('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }, 'p1'),
    ],
    layout: [
      jsx('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }, 'p1'),
      jsx('line', { x1: 3, y1: 9, x2: 21, y2: 9 }, 'p2'),
      jsx('line', { x1: 9, y1: 21, x2: 9, y2: 9 }, 'p3'),
    ],
    spark: [
      jsx('path', { d: 'M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3z' }, 'p1'),
    ],
    printer: [
      jsx('polyline', { points: '6 9 6 2 18 2 18 9' }, 'p1'),
      jsx('path', { d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' }, 'p2'),
      jsx('rect', { x: 6, y: 14, width: 12, height: 8 }, 'p3'),
    ],
    brief: [
      jsx('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }, 'p1'),
      jsx('path', { d: 'M14 2v6h6' }, 'p2'),
      jsx('path', { d: 'M8 13h8' }, 'p3'),
      jsx('path', { d: 'M8 17h5' }, 'p4'),
    ],
    wechat: [
      jsx('path', { d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z' }, 'p1'),
    ],
  }
  return jsx('svg', { ...base, children: paths[name] })
}

const GLOBAL_STYLE_ID = 'qianlai-v11-global-styles'

const GLOBAL_CSS = `
/* 钱来 V1.1 交互动效、焦点环、自定义弹窗与打印排版 */
.ql-btn-primary:hover:not(:disabled) { background: #8BD85C !important; border-color: #8BD85C !important; }
.ql-btn-primary:active:not(:disabled) { transform: translateY(1px); }
.ql-btn-ghost:hover:not(:disabled) { background: #F4F5F4 !important; border-color: #C2C7BE !important; }
.ql-btn-soft:hover:not(:disabled) { background: #E3EED8 !important; }
.ql-btn-ink:hover:not(:disabled) { background: #2A2D28 !important; }
.ql-btn-danger-active:hover:not(:disabled) { background: #9A1C13 !important; border-color: #9A1C13 !important; }
.ql-menu-card:hover { border-color: #BAC4B4 !important; transform: translateY(-1px); box-shadow: 0 3px 10px rgba(26, 28, 26, 0.05); }
.ql-pill-tab:hover:not(:disabled) { border-color: #BAC4B4 !important; }
.ql-brief-prompt:hover { background: #9AE36D !important; border-color: #9AE36D !important; transform: translateY(-1px); }
.ql-dialog::backdrop { background: rgba(26, 28, 26, 0.46); backdrop-filter: blur(7px); }
.ql-brief-dialog::backdrop { background: rgba(26, 28, 26, 0.48); backdrop-filter: blur(7px); }
.ql-brief-dialog:focus { outline: none !important; }
.ql-select-trigger:hover:not(:disabled) { border-color: #B4BDB0 !important; }
.ql-select-trigger:focus-visible, .ql-btn-primary:focus-visible, .ql-btn-ghost:focus-visible, .ql-btn-ink:focus-visible, .ql-menu-card:focus-visible {
  outline: 2px solid #1A1C1A !important;
  outline-offset: 2px !important;
}
.ql-select-option:hover:not(:disabled) { background: #EEF4E7 !important; }
.ql-select-option[aria-selected="true"] { background: #9AE36D !important; color: #1A1C1A !important; font-weight: 650 !important; }
.ql-select-option[aria-selected="true"]:hover { background: #8BD85C !important; }
[data-qianlai-onboarding] input[type="checkbox"], [data-qianlai-workbench] input[type="checkbox"] {
  accent-color: #1A1C1A;
}
.ql-num { font-variant-numeric: tabular-nums; }
@keyframes ql-live-dot-pulse {
  0%, 100% { transform: scale(1); opacity: 1; box-shadow: 0 0 0 0 rgba(92, 187, 58, 0.55); }
  50% { transform: scale(1.22); opacity: 0.9; box-shadow: 0 0 0 7px rgba(92, 187, 58, 0); }
}
@keyframes ql-live-breath {
  0%, 100% {
    box-shadow: 0 2px 10px rgba(92, 187, 58, 0.14), 0 0 0 0 rgba(123, 211, 82, 0.36);
    border-color: #6CC744;
  }
  50% {
    box-shadow: 0 6px 22px rgba(92, 187, 58, 0.28), 0 0 0 5px rgba(154, 227, 109, 0.22);
    border-color: #3D9B24;
  }
}
@keyframes ql-live-shimmer {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(220%); }
}
@keyframes ql-live-card-glow {
  0% { box-shadow: 0 0 0 0 rgba(92, 187, 58, 0.42); border-color: #49A82C; }
  65% { box-shadow: 0 0 0 7px rgba(92, 187, 58, 0); border-color: #9AE36D; }
  100% { box-shadow: 0 0 0 0 rgba(92, 187, 58, 0); }
}
.ql-live-dot { animation: ql-live-dot-pulse 1.5s ease-in-out infinite; }
.ql-live-strip-working {
  position: relative;
  overflow: hidden;
  animation: ql-live-breath 2s ease-in-out infinite;
}
.ql-live-strip-working::after {
  content: '';
  position: absolute;
  inset: 0;
  width: 45%;
  background: linear-gradient(90deg, transparent 0%, rgba(154, 227, 109, 0.28) 50%, transparent 100%);
  animation: ql-live-shimmer 2.1s ease-in-out infinite;
  pointer-events: none;
}
.ql-live-strip-updated {
  animation: ql-live-breath 2.2s ease-in-out infinite;
}
.ql-live-changed { animation: ql-live-card-glow 1.9s ease-out 3; border-color: #6CC744 !important; background: linear-gradient(180deg, #F1FBE6 0%, #FFFFFF 100%) !important; }
@media (prefers-reduced-motion: reduce) {
  .ql-live-dot, .ql-live-changed, .ql-live-strip-working, .ql-live-strip-updated { animation: none !important; }
  .ql-live-strip-working::after { animation: none !important; display: none !important; }
}
/* 右侧所有二级子页：限制超宽留白、保护半屏不裁切，并随容器宽窄自动放大字号 */
.ql-subpage {
  container-type: inline-size;
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  box-sizing: border-box;
  min-width: 0;
}
.ql-subpage *, .ql-subpage *::before, .ql-subpage *::after {
  box-sizing: border-box;
}
.ql-sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-bottom: 14px;
  margin-bottom: 4px;
  border-bottom: 1px solid #DCE0D9;
}
.ql-sub-title { font-size: 17px !important; font-weight: 800 !important; }
.ql-sub-section-title { font-size: 15px !important; font-weight: 750 !important; }
.ql-sub-card { padding: 15px 17px !important; border-radius: 14px !important; min-width: 0; }
.ql-sub-body { font-size: 14px !important; line-height: 1.6 !important; }
.ql-sub-meta { font-size: 13px !important; line-height: 1.5 !important; }
.ql-sub-btn { font-size: 13.5px !important; padding: 7px 15px !important; border-radius: 999px !important; white-space: nowrap; }
.ql-sub-kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.ql-sub-kpi-val { font-size: 20px !important; font-weight: 800 !important; letter-spacing: -0.02em; }
.ql-sub-kpi-label { font-size: 13px !important; }
.ql-sub-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  min-width: 0;
}
@container (max-width: 540px) {
  .ql-sub-kpi-grid { grid-template-columns: 1fr !important; }
}
@container (min-width: 760px) {
  .ql-sub-title { font-size: 19px !important; }
  .ql-sub-section-title { font-size: 16px !important; }
  .ql-sub-card { padding: 18px 20px !important; }
  .ql-sub-body { font-size: 15px !important; }
  .ql-sub-meta { font-size: 13.5px !important; }
  .ql-sub-btn { font-size: 14px !important; padding: 8px 17px !important; }
  .ql-sub-kpi-val { font-size: 23px !important; }
  .ql-sub-kpi-label { font-size: 13.5px !important; }
}
.ql-wb-dock { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
@container (max-width: 500px) {
  .ql-wb-dock { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
/* 宽栏与全屏放大模式：顶部与底部内容随桑基图 SVG 同比例放大，避免全屏时下方字号显得过小 */
@container (min-width: 960px) {
  .ql-wb-header { padding-bottom: 6px !important; gap: 12px !important; }
  .ql-wb-company { font-size: 17.5px !important; }
  .ql-wb-meta { font-size: 13px !important; }
  .ql-wb-header .ql-pill-tab, .ql-wb-header button { font-size: 13px !important; padding: 5px 12px !important; }
  .ql-sankey-title { font-size: 17.5px !important; }
  .ql-sankey-badge { font-size: 12.5px !important; padding: 3px 10px !important; }
  .ql-sankey-hint { font-size: 12.5px !important; }
  .ql-sankey-action { font-size: 13px !important; padding: 5px 12px !important; }
  .ql-sankey-kpi { padding: 10px 20px !important; gap: 24px !important; }
  .ql-sankey-kpi-label { font-size: 13px !important; }
  .ql-sankey-kpi-val { font-size: 18px !important; }
  .ql-sankey-kpi-sub { font-size: 12.5px !important; }
  .ql-sankey-drill { padding: 13px 20px !important; gap: 10px !important; }
  .ql-drill-title { font-size: 15px !important; }
  .ql-drill-amt { font-size: 14.5px !important; }
  .ql-drill-insight { font-size: 13.5px !important; }
  .ql-drill-row { padding: 8px 14px !important; font-size: 13.5px !important; border-radius: 10px !important; }
  .ql-drill-meta { font-size: 12.5px !important; }
  .ql-drill-btn { font-size: 13px !important; padding: 5px 13px !important; }
  .ql-sankey-commentary { padding: 11px 20px !important; font-size: 13.5px !important; gap: 10px !important; }
  .ql-wb-hero { padding: 12px 18px !important; gap: 12px !important; }
  .ql-wb-hero > div:first-child > span:first-child { font-size: 13px !important; padding: 4px 11px !important; }
  .ql-wb-hero-title { font-size: 15px !important; }
  .ql-wb-hero-meta { font-size: 13px !important; }
  .ql-wb-hero-btn { font-size: 13.5px !important; padding: 7px 14px !important; }
  .ql-wb-dock { gap: 12px !important; }
  .ql-menu-card { padding: 13px 16px !important; gap: 6px !important; }
  .ql-menu-title { font-size: 14px !important; gap: 7px !important; }
  .ql-menu-value { font-size: 17px !important; }
  .ql-menu-sub { font-size: 12.5px !important; }
}
@container (min-width: 1260px) {
  .ql-wb-header { padding-bottom: 8px !important; gap: 14px !important; }
  .ql-wb-company { font-size: 20px !important; }
  .ql-wb-meta { font-size: 14px !important; }
  .ql-wb-header .ql-pill-tab, .ql-wb-header button { font-size: 14px !important; padding: 6px 14px !important; }
  .ql-sankey-title { font-size: 19px !important; }
  .ql-sankey-badge { font-size: 13.5px !important; padding: 4px 12px !important; }
  .ql-sankey-hint { font-size: 13.5px !important; }
  .ql-sankey-action { font-size: 14px !important; padding: 6px 14px !important; }
  .ql-sankey-kpi { padding: 12px 24px !important; gap: 30px !important; }
  .ql-sankey-kpi-label { font-size: 14.5px !important; }
  .ql-sankey-kpi-val { font-size: 21px !important; }
  .ql-sankey-kpi-sub { font-size: 13.5px !important; }
  .ql-sankey-drill { padding: 16px 24px !important; gap: 12px !important; }
  .ql-drill-title { font-size: 17px !important; }
  .ql-drill-amt { font-size: 16px !important; }
  .ql-drill-insight { font-size: 15px !important; }
  .ql-drill-row { padding: 10px 16px !important; font-size: 15px !important; }
  .ql-drill-meta { font-size: 13.5px !important; }
  .ql-drill-btn { font-size: 14.5px !important; padding: 6px 16px !important; }
  .ql-sankey-commentary { padding: 13px 24px !important; font-size: 15px !important; gap: 11px !important; }
  .ql-wb-hero { padding: 14px 22px !important; gap: 14px !important; }
  .ql-wb-hero > div:first-child > span:first-child { font-size: 14px !important; padding: 5px 12px !important; }
  .ql-wb-hero-title { font-size: 16.5px !important; }
  .ql-wb-hero-meta { font-size: 14px !important; }
  .ql-wb-hero-btn { font-size: 14.5px !important; padding: 8px 18px !important; }
  .ql-wb-dock { gap: 14px !important; }
  .ql-menu-card { padding: 16px 20px !important; gap: 8px !important; }
  .ql-menu-title { font-size: 15.5px !important; gap: 8px !important; }
  .ql-menu-value { font-size: 20px !important; }
  .ql-menu-sub { font-size: 14px !important; }
}
:has(> * > [data-qianlai-header-actions]) {
  flex: 0 0 auto !important;
  min-width: 0 !important;
  max-width: calc(100% - 56px) !important;
  overflow: hidden !important;
}
:has(> [data-qianlai-header-actions]) {
  min-width: 0 !important;
  max-width: 100% !important;
}
[data-qianlai-header-actions] {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}
[data-qianlai-workbench-pill="true"] {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}
/* 仅在钱来张姐主题激活时放宽原生确认卡及外层容器高度上限并美化 Markdown 凭证表格，让常规凭证确认一屏展全、零滚动条 */
html[data-qianlai-theme="active"] [data-question-scroll],
html[data-qianlai-theme="active"] :has(> [data-question-scroll]),
html[data-qianlai-theme="active"] :has(> * > [data-question-scroll]) {
  max-height: min(80vh, 740px) !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] blockquote {
  margin: 0 0 8px !important;
  padding: 7px 12px !important;
  border-left: 3px solid #75CE3F !important;
  background: #F6FBF2 !important;
  border-radius: 0 8px 8px 0 !important;
  color: #1A1C1A !important;
  font-size: 13.5px !important;
  line-height: 1.5 !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] blockquote p {
  margin: 0 !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] table {
  width: 100% !important;
  border-collapse: separate !important;
  border-spacing: 0 !important;
  margin: 6px 0 8px !important;
  border: 1px solid #E3E7E1 !important;
  border-radius: 10px !important;
  overflow: hidden !important;
  font-size: 13.5px !important;
  font-variant-numeric: tabular-nums !important;
  background: #FFFFFF !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] thead th {
  background: #F4F7F2 !important;
  color: #4D554B !important;
  font-weight: 650 !important;
  font-size: 12.5px !important;
  padding: 6px 11px !important;
  border-bottom: 1px solid #E3E7E1 !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] tbody td {
  padding: 6px 11px !important;
  border-bottom: 1px solid #EFF2ED !important;
  color: #1A1C1A !important;
  vertical-align: middle !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] tbody tr:last-child td {
  border-bottom: none !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] p {
  margin: 4px 0 !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] code {
  padding: 1px 6px !important;
  border-radius: 5px !important;
  background: #F1F3F0 !important;
  color: #4D554B !important;
  font-size: 11.5px !important;
}
@media (max-width: 760px) {
  .ql-brief-s1-grid, .ql-brief-s2-wrap, .ql-brief-s3-grid, .ql-brief-s4-grid, .ql-brief-s5-ch, .ql-brief-s5-start,
  .ql-brief-op4, .ql-brief-op3, .ql-brief-op2 { grid-template-columns: 1fr !important; }
  .ql-brief-pose-hide { display: none !important; }
}
@media print {
  body.ql-printing-brief > *:not(dialog.ql-brief-dialog) { display: none !important; }
  dialog.ql-brief-dialog {
    position: static !important; width: 100% !important; max-width: none !important; max-height: none !important;
    margin: 0 !important; border: 0 !important; box-shadow: none !important; overflow: visible !important;
  }
  .ql-brief-no-print { display: none !important; }
}
`

export function ensureQianlaiStyles(): void {
  if (typeof document === 'undefined' || !document.head) return
  if (document.getElementById(GLOBAL_STYLE_ID)) return
  const style = document.createElement('style')
  style.id = GLOBAL_STYLE_ID
  style.textContent = GLOBAL_CSS
  document.head.appendChild(style)
}
