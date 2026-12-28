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
  // 1221 §1.2 白瓷柔光边界与中性分段槽
  hairline: 'rgba(34, 44, 36, 0.08)',
  segTrough: 'rgba(26, 28, 26, 0.052)',
} as const

/** 1221 §1.2 钱来官方白瓷多层次柔光投影（主容器 / 独立卡片 / 立体按钮 / 分段激活胶囊） */
export const V11_PORCELAIN_SHADOW =
  'inset 0 1px 0 #FFFFFF, inset 0 -1px 0 rgba(72, 87, 65, 0.03), 0 3px 6px rgba(72, 87, 65, 0.03), 0 14px 30px -18px rgba(72, 87, 65, 0.18)'

export const V11_PORCELAIN_TILE_SHADOW =
  'inset 0 1px 0 #FFFFFF, 0 2px 6px rgba(72, 87, 65, 0.04), 0 10px 22px -14px rgba(72, 87, 65, 0.15)'

export const V11_PORCELAIN_BTN_SHADOW =
  'inset 0 1px 0 rgba(255, 255, 255, 0.88), 0 1px 2px rgba(72, 87, 65, 0.05), 0 4px 10px -6px rgba(72, 87, 65, 0.14)'

export const V11_PORCELAIN_TAB_SHADOW =
  '0 1px 2px rgba(17, 24, 19, 0.06), 0 4px 10px -2px rgba(17, 24, 19, 0.08), inset 0 1px 0 #FFFFFF'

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
  fontSize: 13.5,
  fontWeight: 600,
  padding: '8px 16px',
  borderRadius: 10,
  border: `1px solid ${V11.green}`,
  background: V11.green,
  color: V11.ink,
  cursor: 'pointer',
  transition: 'background 150ms ease, transform 120ms ease',
} as const

export const V11_INK_BUTTON = {
  font: 'inherit',
  fontSize: 13.5,
  fontWeight: 600,
  padding: '8px 16px',
  borderRadius: 10,
  border: `1px solid ${V11.ink}`,
  background: V11.ink,
  color: V11.white,
  cursor: 'pointer',
  transition: 'background 150ms ease, color 150ms ease',
} as const

export const V11_GHOST_BUTTON = {
  font: 'inherit',
  fontSize: 13.5,
  fontWeight: 550,
  padding: '8px 14px',
  borderRadius: 10,
  border: `1px solid ${V11.line}`,
  background: 'var(--dsw-alias-fill-primary, #FFFFFF)',
  color: 'var(--dsw-alias-label-primary, #1A1C1A)',
  cursor: 'pointer',
  transition: 'background 150ms ease, border-color 150ms ease, color 150ms ease',
} as const

export const V11_SOFT_GREEN_BUTTON = {
  font: 'inherit',
  fontSize: 13.5,
  fontWeight: 600,
  padding: '8px 14px',
  borderRadius: 10,
  border: `1px solid ${V11.greenTint}`,
  background: V11.greenTint,
  color: V11.ink,
  cursor: 'pointer',
  transition: 'background 150ms ease, border-color 150ms ease, color 150ms ease',
} as const

/** V1.1 净白主卡片（70% 中性留白 + 1px 中性细线 #DCE0D9 + 8–16px 克制圆角） */
export const V11_SURFACE_CARD = {
  border: `1px solid ${V11.line}`,
  borderRadius: 14,
  padding: '16px 18px',
  background: V11.white,
  color: V11.ink,
  boxSizing: 'border-box' as const,
  minWidth: 0,
} as const

/** V1.1 浅灰内嵌面板（#F4F5F4 页面底承托次级信息，绝不层层彩色描边套框） */
export const V11_INSET_PANEL = {
  border: `1px solid ${V11.lineSoft}`,
  borderRadius: 10,
  padding: '12px 14px',
  background: V11.paper,
  color: V11.ink,
  boxSizing: 'border-box' as const,
  minWidth: 0,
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
    done: { bg: V11.greenTint, color: V11.ink },
    attention: { bg: V11.coralTint, color: V11.ink },
    blue: { bg: V11.blueTint, color: V11.ink },
    purple: { bg: V11.purpleTint, color: V11.ink },
    neutral: { bg: V11.paper, color: V11.body },
  }[tone]
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '4px 10px',
    borderRadius: 8,
    border: '1px solid transparent',
    fontSize: 12.5,
    fontWeight: 600,
    lineHeight: 1.35,
    whiteSpace: 'nowrap' as const,
    background: palette.bg,
    color: palette.color,
    fontVariantNumeric: 'tabular-nums' as const,
  }
}

/** 钱来 AI 官方纯黑独立标志 SVG（严格保留 V1.1 规范原矢量路径与比例，不改色不加阴影） */
const QIANLAI_SYMBOL_PATH = 'M156.58,137.37c-.48.11-.95.24-1.42.41-.47.15-.94.33-1.39.53s-.9.41-1.34.65c-.44.24-.87.48-1.28.75-.42.27-.81.56-1.2.87s-.76.63-1.12.97-.7.71-1.03,1.08-.63.76-.94,1.16-.57.81-.84,1.23c-.28.41-.53.84-.81,1.24-.28.41-.55.81-.86,1.19-.31.37-.63.73-.99,1.07-.36.33-.74.62-1.13.91-.4.29-.81.55-1.23.81-.41.27-.84.53-1.24.81s-.81.58-1.19.89c-.39.31-.76.65-1.12.99s-.7.71-1.03,1.08c-.32.37-.63.76-.92,1.16s-.56.81-.81,1.24-.48.86-.7,1.31c-.21.45-.41.9-.58,1.36s-.32.94-.45,1.42c-.13.47-.24.97-.31,1.45-.08.48-.14.97-.18,1.48-.05.49-.05,1-.05,1.49s.02,1,.06,1.49c.05.49.11.99.19,1.48.08.48.19.97.33,1.45.13.47.29.94.46,1.41.18.46.37.91.58,1.36.21.44.45.88.7,1.3.26.42.53.84.83,1.23.29.4.61.78.94,1.16.33.37.68.73,1.03,1.07.36.34.73.68,1.12.99.39.31.78.61,1.19.89.41.29.83.55,1.24.83s.84.53,1.23.83.77.59,1.13.91c.36.33.68.7.97,1.07s.58.79.84,1.2c.28.41.53.84.81,1.24.28.41.56.83.86,1.23s.62.78.94,1.15c.33.37.68.73,1.04,1.07.36.34.73.68,1.12.99s.78.6,1.2.87c.41.27.84.52,1.28.75s.88.44,1.34.63c.45.19.92.37,1.39.52.47.15.94.28,1.42.37.48.11.97.18,1.47.24s.99.08,1.49.11h1.49c.49-.02,1-.06,1.48-.12.49-.06.97-.15,1.46-.26s.95-.24,1.42-.4c.47-.15.94-.33,1.39-.53.45-.21.9-.42,1.32-.65.43-.24.84-.49,1.23-.78s.76-.6,1.07-.94.58-.72.74-1.1c.18-.39.28-.81.28-1.2s-.1-.81-.27-1.13-.46-.65-.77-.87-.72-.37-1.13-.43-.84-.02-1.29.06-.88.26-1.33.43c-.44.18-.89.4-1.34.58s-.9.4-1.36.56-.94.31-1.42.42c-.47.11-.97.19-1.45.23-.48.05-.97.05-1.47.02-.48-.03-.97-.1-1.45-.19-.48-.1-.95-.23-1.42-.39s-.91-.36-1.35-.58c-.43-.23-.84-.48-1.26-.77-.4-.28-.77-.6-1.13-.94-.36-.33-.68-.71-1-1.08s-.6-.78-.88-1.19-.53-.84-.81-1.26-.53-.84-.81-1.24c-.28-.41-.58-.81-.89-1.18-.32-.37-.66-.73-1.02-1.07-.37-.33-.75-.63-1.15-.92s-.83-.55-1.23-.83c-.42-.27-.84-.52-1.26-.79-.41-.28-.83-.55-1.21-.86-.39-.3-.76-.62-1.12-.97s-.68-.72-.97-1.1-.57-.79-.81-1.23c-.24-.43-.45-.87-.62-1.33-.18-.45-.31-.92-.42-1.41-.11-.47-.18-.97-.23-1.45s-.05-.99-.03-1.47.08-.97.18-1.46c.08-.48.21-.95.37-1.42s.34-.91.56-1.35.47-.86.75-1.26.59-.78.92-1.13.7-.68,1.08-1c.37-.31.78-.6,1.19-.88s.84-.53,1.26-.81.84-.53,1.26-.81.81-.57,1.18-.89c.37-.32.73-.65,1.07-1.02.33-.37.65-.75.94-1.15s.56-.81.83-1.23.53-.84.79-1.26.55-.83.84-1.23c.3-.39.61-.77.95-1.13s.71-.68,1.08-.99c.39-.3.79-.58,1.21-.81s.87-.45,1.32-.62.92-.31,1.39-.42.97-.18,1.45-.23.99-.05,1.48-.03c.49.02.99.06,1.47.15s.97.19,1.42.34.92.33,1.35.53c.44.21.86.46,1.26.74s.78.59,1.15.91c.36.33.7.7,1,1.07s.6.78.88,1.19.53.84.81,1.26.53.84.81,1.26.57.81.88,1.19.65.74,1,1.07.74.65,1.13.94.81.57,1.23.84c.42.28.84.53,1.26.81s.83.55,1.23.84c.39.3.77.62,1.13.95.36.34.68.71,1,1.08s.59.78.84,1.2.48.84.68,1.3c.19.44.37.9.5,1.37.13.46.23.94.27,1.42s.05.95-.02,1.41c-.06.46-.18.92-.36,1.35-.18.43-.4.84-.66,1.21s-.6.72-.94.97-.74.47-1.13.58c-.37.11-.79.13-1.15.05s-.72-.28-1-.53c-.29-.26-.53-.62-.74-1-.21-.39-.33-.84-.46-1.31s-.19-.95-.28-1.44-.14-.99-.23-1.47c-.08-.49-.18-.97-.29-1.46-.12-.48-.26-.97-.42-1.42-.16-.47-.34-.94-.55-1.39s-.43-.89-.68-1.33c-.24-.43-.52-.86-.79-1.26-.28-.41-.59-.81-.9-1.18-.32-.37-.65-.75-1-1.1s-.72-.68-1.1-1-.78-.61-1.2-.88c-.42-.28-.84-.53-1.28-.76-.44-.24-.89-.44-1.34-.63-.46-.18-.92-.36-1.41-.49-.47-.14-.95-.26-1.45-.36s-.97-.16-1.47-.19-.99-.05-1.48-.02c-.49.02-.99.06-1.48.14-.48.08-.97.18-1.46.29s-.95.27-1.42.43c-.46.18-.92.36-1.37.57s-.89.45-1.31.7c-.43.26-.84.53-1.23.83-.4.3-.78.61-1.13.95s-.71.68-1.04,1.07c-.33.37-.65.76-.94,1.16-.29.4-.57.81-.81,1.24s-.48.87-.68,1.32-.39.91-.55,1.39c-.16.47-.3.94-.42,1.42s-.21.97-.27,1.46-.11.99-.12,1.48c0,.49,0,.99.03,1.48.03.49.11.99.19,1.47s.21.97.34,1.45.3.94.48,1.41.39.91.61,1.35.48.87.75,1.28.57.81.88,1.2.65.75,1,1.1.72.68,1.1,1,.78.61,1.19.88.84.53,1.28.75.89.44,1.35.62.94.36,1.41.49c.47.14.95.26,1.45.36.48.1.97.18,1.47.24s1,.1,1.49.14,1,.06,1.5.1,1,.06,1.49.12,1,.11,1.48.19c.49.08.97.18,1.46.3.48.13.95.27,1.42.44s.92.37,1.37.58.88.46,1.31.71c.43.26.84.53,1.26.81s.81.57,1.23.86c.41.28.81.58,1.23.84s.84.55,1.26.79.87.48,1.31.7c.45.21.9.4,1.36.56s.94.3,1.42.41.97.19,1.46.24c.48.05.99.08,1.46.06s.95-.06,1.39-.18c.43-.12.86-.29,1.19-.52.33-.24.65-.53.83-.87.19-.33.31-.74.32-1.1,0-.37-.08-.78-.26-1.13s-.46-.66-.78-.92-.74-.46-1.16-.63c-.42-.18-.9-.29-1.36-.42-.46-.14-.94-.24-1.42-.39s-.94-.3-1.39-.49-.89-.41-1.33-.65c-.43-.24-.86-.5-1.26-.77-.42-.27-.83-.56-1.23-.84-.41-.28-.81-.58-1.23-.86s-.83-.56-1.26-.81-.86-.5-1.3-.73-.89-.43-1.35-.62-.92-.37-1.39-.52-.95-.29-1.42-.42c-.48-.13-.97-.24-1.46-.34-.48-.1-.97-.19-1.47-.27s-.99-.14-1.48-.19-1-.08-1.49-.12-1-.05-1.49-.1-.99-.08-1.47-.16-.97-.18-1.42-.31-.91-.31-1.35-.53c-.43-.21-.84-.46-1.23-.75-.39-.28-.76-.6-1.1-.94s-.65-.72-.92-1.12-.52-.81-.72-1.26-.37-.89-.48-1.36c-.12-.46-.21-.94-.24-1.42s-.05-.97,0-1.45c.03-.48.11-.97.21-1.44s.27-.94.45-1.37c.19-.44.42-.87.68-1.28.26-.4.57-.78.89-1.13.33-.36.7-.68,1.07-.97.39-.29.79-.56,1.23-.78s.87-.42,1.33-.57c.45-.15.94-.26,1.41-.33.47-.06.97-.1,1.45-.08s.97.08,1.44.18c.47.11.94.26,1.37.44s.88.42,1.29.68.81.56,1.17.88.71.68,1.02,1.05.6.77.86,1.18c.26.42.47.84.66,1.3.18.45.33.91.45,1.39.12.47.19.97.28,1.45.08.48.13.97.21,1.47s.14.97.24,1.47c.11.48.21.97.37,1.44s.31.94.52,1.39c.19.45.42.89.66,1.31.26.42.53.81.84,1.18s.66.71,1.03,1c.37.3.78.57,1.2.79.43.23.88.41,1.34.55s.94.24,1.42.29c.48.05.97.08,1.46.05s.97-.08,1.46-.18c.47-.1.95-.23,1.41-.4.46-.18.9-.37,1.33-.61s.84-.5,1.23-.79.77-.62,1.12-.95c.36-.34.68-.71.99-1.1s.59-.79.84-1.21c.24-.42.47-.86.66-1.31s.36-.91.47-1.39c.13-.47.23-.95.29-1.45.06-.48.11-.99.12-1.48,0-.49,0-.99-.03-1.48-.03-.49-.1-.99-.18-1.47s-.21-.97-.34-1.44-.3-.94-.48-1.41-.39-.91-.61-1.35-.47-.87-.73-1.3c-.26-.42-.53-.84-.84-1.23-.29-.4-.6-.79-.92-1.17s-.66-.74-1.02-1.08-.73-.68-1.1-1c-.39-.31-.78-.61-1.19-.9s-.83-.56-1.23-.83c-.41-.28-.83-.53-1.23-.83s-.77-.59-1.13-.92-.68-.68-.99-1.07c-.3-.37-.58-.78-.86-1.19s-.53-.84-.81-1.24c-.28-.41-.55-.83-.84-1.23s-.6-.79-.94-1.16c-.32-.37-.66-.73-1.03-1.07-.36-.34-.73-.68-1.12-.97-.39-.31-.79-.6-1.2-.87-.42-.27-.84-.53-1.28-.75-.44-.24-.88-.44-1.34-.65-.45-.19-.92-.37-1.39-.53-.47-.15-.94-.29-1.42-.41-.48-.11-.97-.19-1.46-.27-.49-.06-.99-.11-1.48-.13-.49-.02-1-.02-1.49,0s-.99.06-1.48.13c-.49.06-.97.15-1.46.27h-.03v-.02h.01Z'

export function qlBrandSymbol(jsx: JsxFn, size = 20) {
  return jsx('svg', {
    xmlns: 'http://www.w3.org/2000/svg',
    viewBox: '132.42002869 136.97506714 55.80004883 55.78498840',
    width: size,
    height: size,
    fill: '#000000',
    'aria-hidden': true,
    style: { display: 'block', flexShrink: 0 },
    children: jsx('path', { fillRule: 'evenodd', d: QIANLAI_SYMBOL_PATH }),
  })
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
.ql-brief-entry:hover:not(:disabled) {
  transform: translateY(-1px);
  border-color: rgba(92, 187, 58, 0.42) !important;
  box-shadow: inset 0 1px 0 #FFFFFF, 0 0 0 3px rgba(26, 28, 26, 0.04), 0 8px 18px -10px rgba(72, 87, 65, 0.24) !important;
}
.ql-porcelain-btn:hover:not(:disabled) {
  border-color: rgba(34, 44, 36, 0.18) !important;
  box-shadow: inset 0 1px 0 #FFFFFF, 0 0 0 3px rgba(26, 28, 26, 0.04), 0 4px 10px -6px rgba(72, 87, 65, 0.18) !important;
}
.ql-sankey-kpi-card {
  transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease;
}
.ql-sankey-kpi-card:hover {
  transform: translateY(-1px);
  box-shadow: inset 0 1px 0 #FFFFFF, 0 4px 10px rgba(72, 87, 65, 0.06), 0 12px 24px -14px rgba(72, 87, 65, 0.20) !important;
}
.ql-menu-card:hover {
  border-color: #CFE2C1 !important;
  transform: translateY(-2px);
  box-shadow: inset 0 1px 0 #FFFFFF, 0 3px 8px rgba(72, 87, 65, 0.06), 0 12px 24px -14px rgba(72, 87, 65, 0.22) !important;
}
.ql-brief-card-hover {
  transition: transform 170ms ease, box-shadow 170ms ease, border-color 170ms ease;
}
.ql-brief-card-hover:hover {
  transform: translateY(-1px);
  border-color: #CFE2C1 !important;
  box-shadow: inset 0 1px 0 #FFFFFF, 0 4px 12px rgba(72, 87, 65, 0.06), 0 12px 24px -14px rgba(72, 87, 65, 0.20) !important;
}
.ql-rhythm-cell-btn {
  transition: transform 130ms ease, box-shadow 130ms ease, filter 130ms ease;
  user-select: none;
}
.ql-rhythm-cell-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 3px 8px rgba(26, 28, 26, 0.10);
}
@keyframes ql-radar-beacon {
  0%, 100% { opacity: 0.42; transform: scale(1); }
  50% { opacity: 0.1; transform: scale(1.65); }
}
.ql-radar-beacon {
  transform-box: fill-box;
  transform-origin: center;
  animation: ql-radar-beacon 2.1s ease-in-out infinite;
}
.ql-radar-beam {
  transform-box: view-box;
  transform-origin: 0 0;
  transition: transform 380ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.ql-radar-cursor {
  transform-box: view-box;
  transform-origin: 0 0;
  transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.ql-radar-dot {
  transition: r 220ms cubic-bezier(0.22, 1, 0.36, 1), fill 220ms ease;
}
.ql-radar-label {
  transition: fill 220ms ease, opacity 220ms ease;
}
.ql-radar-axis {
  transition: stroke 260ms ease, stroke-width 260ms ease, stroke-opacity 260ms ease;
}
.ql-seg-glider {
  transition: transform 320ms cubic-bezier(0.34, 1.2, 0.64, 1);
  will-change: transform;
}
.ql-chevron {
  display: inline-flex;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.ql-chevron.is-open {
  transform: rotate(180deg);
}
.ql-sankey-tooltip {
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
  will-change: transform, opacity;
}
.ql-morph-stage {
  position: relative;
  width: 100%;
  overflow: hidden;
}
.ql-morph-layer {
  position: absolute;
  inset: 0;
  transition: opacity 320ms cubic-bezier(0.22, 1, 0.36, 1), transform 340ms cubic-bezier(0.22, 1, 0.36, 1), filter 280ms ease;
  will-change: opacity, transform;
}
.ql-morph-layer.is-active {
  opacity: 1;
  transform: translateY(0) scale(1);
  filter: blur(0px);
  pointer-events: auto;
}
.ql-morph-layer.is-hidden-up {
  opacity: 0;
  transform: translateY(-8px) scale(0.984);
  filter: blur(2px);
  pointer-events: none;
}
.ql-morph-layer.is-hidden-down {
  opacity: 0;
  transform: translateY(8px) scale(0.984);
  filter: blur(2px);
  pointer-events: none;
}
.ql-bar-grow {
  transform-origin: center bottom;
  transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1), background-color 200ms ease;
  will-change: transform;
}
.ql-gauge-arc {
  transition: stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1), stroke 260ms ease;
}
.ql-progress-fill {
  transition: width 460ms cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes ql-slide-from-right {
  0% { opacity: 0; transform: translateX(18px); }
  100% { opacity: 1; transform: translateX(0); }
}
@keyframes ql-slide-from-left {
  0% { opacity: 0; transform: translateX(-18px); }
  100% { opacity: 1; transform: translateX(0); }
}
@keyframes ql-soft-fade {
  0% { opacity: 0; transform: translateY(4px); }
  100% { opacity: 1; transform: translateY(0); }
}
@keyframes ql-drawer-up {
  0% { opacity: 0; transform: translateY(8px); }
  100% { opacity: 1; transform: translateY(0); }
}
@keyframes ql-drawer-down {
  0% { opacity: 0; transform: translateY(-6px); }
  100% { opacity: 1; transform: translateY(0); }
}
@keyframes ql-backdrop-in {
  0% { opacity: 0; }
  100% { opacity: 1; }
}
@keyframes ql-modal-spring-in {
  0% { opacity: 0; transform: translateY(10px) scale(0.96); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
.ql-brief-slide-next { animation: ql-slide-from-right 260ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.ql-brief-slide-prev { animation: ql-slide-from-left 260ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.ql-view-enter { animation: ql-slide-from-right 240ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.ql-view-back { animation: ql-slide-from-left 240ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.ql-soft-fade { animation: ql-soft-fade 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.ql-drawer-up { animation: ql-drawer-up 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.ql-drawer-down { animation: ql-drawer-down 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.ql-overlay-backdrop { animation: ql-backdrop-in 180ms ease-out both; }
.ql-overlay-card { animation: ql-modal-spring-in 280ms cubic-bezier(0.34, 1.24, 0.64, 1) both; }
.ql-dialog[open], .ql-brief-dialog[open] {
  animation: ql-modal-spring-in 260ms cubic-bezier(0.34, 1.2, 0.64, 1) both;
}
.ql-dialog[open]::backdrop, .ql-brief-dialog[open]::backdrop {
  animation: ql-backdrop-in 180ms ease-out both;
}
.ql-rhythm-stage {
  transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1), filter 260ms ease;
}
.ql-rhythm-stage.is-receded {
  transform: scale(0.986);
  filter: brightness(0.97);
}
.ql-pill-tab:hover:not(:disabled):not([aria-selected="true"]) {
  background: rgba(255, 255, 255, 0.62) !important;
}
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
    box-shadow: 0 2px 10px rgba(92, 187, 58, 0.14), 0 0 0 0 rgba(154, 227, 109, 0.42);
    border-color: #9AE36D;
  }
  50% {
    box-shadow: 0 6px 22px rgba(92, 187, 58, 0.28), 0 0 0 5px rgba(154, 227, 109, 0.24);
    border-color: #5CBB3A;
  }
}
@keyframes ql-live-shimmer {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(220%); }
}
@keyframes ql-live-card-glow {
  0% { box-shadow: 0 0 0 0 rgba(92, 187, 58, 0.42); border-color: #5CBB3A; }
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
.ql-live-changed { animation: ql-live-card-glow 1.9s ease-out 3; border-color: #5CBB3A !important; background: #EEF4E7 !important; }
@keyframes ql-live-focus-pulse {
  0%, 100% {
    border-color: #9AE36D;
    box-shadow: inset 0 1px 0 #FFFFFF, 0 0 0 2px rgba(154, 227, 109, 0.28), 0 8px 20px -12px rgba(92, 187, 58, 0.24);
  }
  50% {
    border-color: #5CBB3A;
    box-shadow: inset 0 1px 0 #FFFFFF, 0 0 0 4px rgba(154, 227, 109, 0.42), 0 12px 26px -12px rgba(92, 187, 58, 0.34);
  }
}
.ql-live-focus {
  animation: ql-live-focus-pulse 1.8s ease-in-out infinite;
  border-color: #5CBB3A !important;
}
@keyframes ql-sankey-col-in {
  0% { opacity: 0; transform: translateX(-10px); }
  100% { opacity: 1; transform: translateX(0); }
}
.ql-sankey-col-in {
  animation: ql-sankey-col-in 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
@keyframes ql-radar-bloom {
  0% { opacity: 0.25; transform: scale(0.32); }
  100% { opacity: 1; transform: scale(1); }
}
.ql-radar-bloom {
  transform-box: view-box;
  transform-origin: 195px 152px;
  animation: ql-radar-bloom 560ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
@keyframes ql-field-autofill {
  0% {
    background-color: #EEF4E7;
    border-color: #5CBB3A;
    box-shadow: 0 0 0 3px rgba(154, 227, 109, 0.32);
  }
  65% {
    background-color: #EEF4E7;
    border-color: #9AE36D;
    box-shadow: 0 0 0 2px rgba(154, 227, 109, 0.16);
  }
  100% {
    background-color: var(--dsw-alias-fill-primary, #FFFFFF);
    border-color: var(--dsw-alias-line-primary, #DCE0D9);
    box-shadow: 0 0 0 0 rgba(154, 227, 109, 0);
  }
}
.ql-field-autofill {
  animation: ql-field-autofill 1.15s cubic-bezier(0.22, 1, 0.36, 1) var(--ql-af-delay, 0ms) backwards;
}
@media (prefers-reduced-motion: reduce) {
  .ql-live-dot, .ql-live-changed, .ql-live-focus, .ql-live-strip-working, .ql-live-strip-updated, .ql-radar-beacon,
  .ql-brief-slide-next, .ql-brief-slide-prev, .ql-view-enter, .ql-view-back, .ql-soft-fade,
  .ql-drawer-up, .ql-drawer-down, .ql-overlay-backdrop, .ql-overlay-card,
  .ql-sankey-col-in, .ql-radar-bloom, .ql-field-autofill,
  .ql-dialog[open], .ql-brief-dialog[open], .ql-dialog[open]::backdrop, .ql-brief-dialog[open]::backdrop { animation: none !important; }
  .ql-live-strip-working::after { animation: none !important; display: none !important; }
  .ql-brief-entry:hover, .ql-sankey-kpi-card:hover, .ql-menu-card:hover, .ql-brief-card-hover:hover, .ql-rhythm-cell-btn:hover { transform: none !important; }
  .ql-radar-beam, .ql-radar-cursor, .ql-radar-dot, .ql-radar-label, .ql-radar-axis, .ql-seg-glider,
  .ql-chevron, .ql-sankey-tooltip, .ql-morph-layer, .ql-bar-grow, .ql-gauge-arc, .ql-progress-fill, .ql-rhythm-stage { transition: none !important; }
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
.ql-sub-btn { font-size: 13.5px !important; padding: 8px 16px !important; border-radius: 10px !important; white-space: nowrap; }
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
  .ql-sub-btn { font-size: 14px !important; padding: 8px 18px !important; }
  .ql-sub-kpi-val { font-size: 23px !important; }
  .ql-sub-kpi-label { font-size: 13.5px !important; }
}
.ql-wb-dock { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
@container (max-width: 500px) {
  .ql-wb-dock { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
/* 宽栏与全屏放大模式：顶部与底部内容随桑基图 SVG 同比例放大，避免全屏时下方字号显得过小 */
@container (min-width: 960px) {
  .ql-wb-header { padding: 11px 16px !important; gap: 12px !important; }
  .ql-wb-company { font-size: 17px !important; }
  .ql-wb-meta { font-size: 12.5px !important; }
  .ql-wb-header .ql-pill-tab, .ql-wb-header button { font-size: 13px !important; padding: 5px 12px !important; }
  .ql-sankey-title { font-size: 17px !important; }
  .ql-sankey-badge { font-size: 12.5px !important; padding: 3px 10px !important; }
  .ql-sankey-hint { font-size: 12.5px !important; }
  .ql-sankey-action { font-size: 13px !important; padding: 5px 12px !important; }
  .ql-sankey-kpi { padding: 14px 18px !important; gap: 12px !important; }
  .ql-sankey-kpi-card { padding: 13px 16px !important; }
  .ql-sankey-kpi-label { font-size: 13px !important; }
  .ql-sankey-kpi-val { font-size: 26px !important; }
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
  .ql-wb-header { padding: 12px 18px !important; gap: 14px !important; }
  .ql-wb-company { font-size: 19px !important; }
  .ql-wb-meta { font-size: 13.5px !important; }
  .ql-wb-header .ql-pill-tab, .ql-wb-header button { font-size: 14px !important; padding: 6px 14px !important; }
  .ql-sankey-title { font-size: 19px !important; }
  .ql-sankey-badge { font-size: 13.5px !important; padding: 4px 12px !important; }
  .ql-sankey-hint { font-size: 13.5px !important; }
  .ql-sankey-action { font-size: 14px !important; padding: 6px 14px !important; }
  .ql-sankey-kpi { padding: 16px 22px !important; gap: 14px !important; }
  .ql-sankey-kpi-card { padding: 15px 18px !important; }
  .ql-sankey-kpi-label { font-size: 14px !important; }
  .ql-sankey-kpi-val { font-size: 29px !important; }
  .ql-sankey-kpi-sub { font-size: 13px !important; }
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
  border-left: 3px solid #5CBB3A !important;
  background: #EEF4E7 !important;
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
  border: 1px solid #DCE0D9 !important;
  border-radius: 10px !important;
  overflow: hidden !important;
  font-size: 13.5px !important;
  font-variant-numeric: tabular-nums !important;
  background: #FFFFFF !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] thead th {
  background: #F4F5F4 !important;
  color: #2A2D28 !important;
  font-weight: 650 !important;
  font-size: 12.5px !important;
  padding: 6px 11px !important;
  border-bottom: 1px solid #DCE0D9 !important;
}
html[data-qianlai-theme="active"] [data-question-scroll] tbody td {
  padding: 6px 11px !important;
  border-bottom: 1px solid #E8ECE6 !important;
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
  background: #F4F5F4 !important;
  color: #2A2D28 !important;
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
