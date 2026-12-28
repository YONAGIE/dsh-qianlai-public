/**
 * 钱来张姐 · 老板工作汇报双 Tab 白瓷交互弹窗（1221 白瓷柔光 + DSH 主动引导版）。
 *
 * 设计原则：
 * 1. 极简顶栏：左官方纯黑 Logo + 2 个中性分段 Tab（本期财税诊断报告 / 全年法定节奏），右仅留 ✕ 关闭按钮；
 * 2. 全高撑满、大视觉交互：Tab 1 四页均 100% 撑满弹窗高度，消灭下方大片白边；五维雷达放大并支持点选/悬停维度看明细，30 万免税线支持点击翻转月度柱状并点选看单月详情；
 * 3. DSH 插件端主动引导联动（不塞表单/扫码/重造子页）：02 扣分项、03 待核防线、04 待处理清单与 Tab 2 全年节奏中的「待上传 / 待补 / 本月核 / 本月办」，点击即可关闭弹窗并直接送进左侧张姐对话开办；
 * 4. Tab 2 全年法定节奏点击单元格弹出居中白瓷浮层详情卡，绝不在表底追加撑破或截断界面；
 * 5. 严禁原型调试模拟条；空态与部分取数诚实降级，提供纯前端静态脱敏演示样例（演示态屏蔽写账触发、顶部常驻退出条）。
 */
import {
  formatCurrency,
  formatMoney,
  qlBrandSymbol,
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_INK_BUTTON,
  V11_INSET_PANEL,
  V11_PORCELAIN_BTN_SHADOW,
  V11_PORCELAIN_SHADOW,
  V11_PORCELAIN_TAB_SHADOW,
  V11_PORCELAIN_TILE_SHADOW,
  V11_PRIMARY_BUTTON,
  V11_SURFACE_CARD,
  v11BadgeStyle,
  v11DotColor,
} from './brand-v11.js'
import type {
  BriefingChecklistItem,
  BriefingRadarDimension,
  BriefingRiskDefenseItem,
  JsxFn,
  RhythmCell,
  WorkBriefingResult,
  WorkBriefingScope,
} from './rpc-contracts.js'
import { useAnimatedText } from './shared/live-motion.js'
import { buildDemoWorkBriefing } from './work-briefing-demo.js'

const noopEffect = (): void => {}
const fallbackRef = <T>(initial: T): { current: T } => ({ current: initial })

type BriefingTab = 'diagnostics' | 'rhythm'

function polarPoint(cx: number, cy: number, radius: number, index: number, total: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total
  return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]
}

function renderRadarSvg(
  jsx: JsxFn,
  dimensions: readonly BriefingRadarDimension[],
  centerMain: string,
  centerSub: string,
  activeDimId: BriefingRadarDimension['id'] | null,
  beamAngleDeg: number,
  onSelectDim: (id: BriefingRadarDimension['id'], index: number) => void,
) {
  const cx = 195
  const cy = 152
  const maxR = 104
  const rings = [0.34, 0.67, 1]
  const total = dimensions.length || 5

  const polygonPoints = (scale: number) =>
    Array.from({ length: total }, (_, i) => {
      const [x, y] = polarPoint(cx, cy, maxR * scale, i, total)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    }).join(' ')

  const dataCoords = dimensions.map((d, i) => {
    const ratio = d.pending || d.score === null ? 0.55 : Math.max(0.2, Math.min(1, d.score / 100))
    return polarPoint(cx, cy, maxR * ratio, i, total)
  })
  const dataPolygon = dataCoords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

  const activeIdx = Math.max(0, dimensions.findIndex(d => d.id === activeDimId))
  const activeDim = dimensions[activeIdx]
  const [activeX, activeY] = dataCoords[activeIdx] ?? [cx, cy - maxR]
  const activeIsDeduct = Boolean(activeDim && !activeDim.pending && activeDim.deduct > 0)
  const activeColor = activeDim?.pending ? V11.tagGray : (activeIsDeduct ? V11.coralDeep : V11.greenDeep)
  const activeGlow = activeIsDeduct ? 'rgba(229, 96, 63, 0.18)' : 'rgba(92, 187, 58, 0.22)'

  // 扇形光束路径（指向正上方 0°，再通过 GPU 旋转平滑扫向目标顶点，绝不硬跳）
  const beamHalfRad = (24 * Math.PI) / 180
  const bx1 = Math.sin(-beamHalfRad) * maxR
  const by1 = -Math.cos(-beamHalfRad) * maxR
  const bx2 = Math.sin(beamHalfRad) * maxR
  const by2 = -Math.cos(beamHalfRad) * maxR
  const beamWedgePath = `M 0 0 L ${bx1.toFixed(1)} ${by1.toFixed(1)} A ${maxR} ${maxR} 0 0 1 ${bx2.toFixed(1)} ${by2.toFixed(1)} Z`

  return jsx('svg', {
    viewBox: '0 0 390 306',
    role: 'img',
    'aria-label': `五维财税健康参考分雷达图：${centerMain}`,
    style: { display: 'block', width: '100%', maxWidth: 344, height: 'auto', margin: '0 auto', userSelect: 'none' },
    children: [
      jsx('defs', {
        children: [
          jsx('radialGradient', {
            id: 'ql-radar-fill-grad',
            cx: '50%',
            cy: '45%',
            r: '60%',
            children: [
              jsx('stop', { offset: '0%', stopColor: V11.green, stopOpacity: 0.4 }, 's0'),
              jsx('stop', { offset: '100%', stopColor: V11.greenDeep, stopOpacity: 0.16 }, 's1'),
            ],
          }, 'fill-grad'),
          jsx('linearGradient', {
            id: 'ql-radar-beam-grad',
            x1: '0%',
            y1: '100%',
            x2: '0%',
            y2: '0%',
            children: [
              jsx('stop', { offset: '0%', stopOpacity: 0.04, style: { stopColor: activeColor, transition: 'stop-color 280ms ease' } }, 'b0'),
              jsx('stop', { offset: '100%', stopOpacity: 0.24, style: { stopColor: activeColor, transition: 'stop-color 280ms ease' } }, 'b1'),
            ],
          }, 'beam-grad'),
        ],
      }, 'defs'),
      ...rings.map((r, idx) => jsx('polygon', {
        points: polygonPoints(r),
        fill: idx === rings.length - 1 ? V11.paper : 'none',
        stroke: idx === rings.length - 1 ? V11.line : V11.lineSoft,
        strokeWidth: idx === rings.length - 1 ? 1.3 : 1,
      }, `ring-${idx}`)),
      // 连续旋转雷达扫光扇区 + 中心指针射线（沿最短弧平滑旋转）
      jsx('g', {
        transform: `translate(${cx}, ${cy})`,
        style: { pointerEvents: 'none' },
        children: jsx('g', {
          className: 'ql-radar-beam',
          style: { transform: `rotate(${beamAngleDeg}deg)` },
          children: [
            jsx('path', { d: beamWedgePath, fill: 'url(#ql-radar-beam-grad)' }, 'wedge'),
            jsx('line', {
              x1: 0,
              y1: 0,
              x2: 0,
              y2: -maxR,
              stroke: activeColor,
              strokeWidth: 2,
              strokeOpacity: 0.62,
              strokeLinecap: 'round',
              style: { transition: 'stroke 260ms ease' },
            }, 'spoke'),
          ],
        }),
      }, 'sweep-beam'),
      ...dimensions.map((d, i) => {
        const [ax, ay] = polarPoint(cx, cy, maxR, i, total)
        return jsx('line', {
          className: 'ql-radar-axis',
          x1: cx,
          y1: cy,
          x2: ax.toFixed(1),
          y2: ay.toFixed(1),
          stroke: V11.lineSoft,
          strokeWidth: 1.1,
        }, `axis-${d.id}`)
      }),
      jsx('polygon', {
        className: 'ql-radar-bloom',
        points: dataPolygon,
        fill: 'url(#ql-radar-fill-grad)',
        stroke: V11.greenDeep,
        strokeWidth: 2.3,
        strokeLinejoin: 'round',
        strokeDasharray: dimensions.some(d => d.pending) ? '5 3' : undefined,
      }, 'data-poly'),
      // 单个持久游标光环：通过 CSS transform 平滑滑行到当前激活顶点，彻底消灭硬跳闪烁
      jsx('g', {
        className: 'ql-radar-cursor',
        'data-qianlai-radar-cursor': activeDim?.id ?? '',
        style: {
          transform: `translate(${activeX.toFixed(1)}px, ${activeY.toFixed(1)}px)`,
          pointerEvents: 'none',
        },
        children: [
          jsx('circle', {
            cx: 0,
            cy: 0,
            r: 13.5,
            fill: activeGlow,
            stroke: activeColor,
            strokeWidth: 1.5,
            strokeOpacity: 0.85,
            style: { transition: 'fill 260ms ease, stroke 260ms ease' },
          }, 'halo-outer'),
          jsx('circle', {
            cx: 0,
            cy: 0,
            r: 7.5,
            fill: 'none',
            stroke: V11.white,
            strokeWidth: 1.8,
          }, 'halo-inner'),
        ],
      }, 'active-cursor'),
      ...dimensions.map((d, i) => {
        const [px, py] = dataCoords[i]!
        const [lx, ly] = polarPoint(cx, cy, maxR + 28, i, total)
        const anchor = Math.abs(lx - cx) < 16 ? 'middle' : lx > cx ? 'start' : 'end'
        const isActive = d.id === activeDimId
        const isDeduct = !d.pending && d.deduct > 0
        const dotColor = d.pending ? V11.tagGray : (isDeduct ? V11.coralDeep : V11.greenDeep)
        // 无死区 72° 连续扇形感应热区（鼠标绕雷达滑行无缝连续追踪，绝不断档）
        const sectorHalf = Math.PI / total
        const baseAngle = -Math.PI / 2 + (i * 2 * Math.PI) / total
        const a0 = baseAngle - sectorHalf
        const a1 = baseAngle + sectorHalf
        const rIn = 34
        const rOut = 148
        const sx0 = cx + Math.cos(a0) * rIn
        const sy0 = cy + Math.sin(a0) * rIn
        const sx1 = cx + Math.cos(a0) * rOut
        const sy1 = cy + Math.sin(a0) * rOut
        const sx2 = cx + Math.cos(a1) * rOut
        const sy2 = cy + Math.sin(a1) * rOut
        const sx3 = cx + Math.cos(a1) * rIn
        const sy3 = cy + Math.sin(a1) * rIn
        const sectorHitPath = `M ${sx0.toFixed(1)} ${sy0.toFixed(1)} L ${sx1.toFixed(1)} ${sy1.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${sx2.toFixed(1)} ${sy2.toFixed(1)} L ${sx3.toFixed(1)} ${sy3.toFixed(1)} A ${rIn} ${rIn} 0 0 0 ${sx0.toFixed(1)} ${sy0.toFixed(1)} Z`
        return jsx('g', {
          'data-qianlai-radar-vertex': d.id,
          role: 'button',
          tabIndex: 0,
          'aria-label': `查看${d.label}维度详情`,
          onClick: () => onSelectDim(d.id, i),
          onMouseEnter: () => onSelectDim(d.id, i),
          onKeyDown: (ev: KeyboardEvent) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault()
              onSelectDim(d.id, i)
            }
          },
          style: { cursor: 'pointer', outline: 'none' },
          children: [
            jsx('path', { d: sectorHitPath, fill: 'transparent' }, `sector-${d.id}`),
            jsx('circle', { cx: px.toFixed(1), cy: py.toFixed(1), r: 22, fill: 'transparent' }, `hit-${d.id}`),
            isDeduct ? jsx('circle', {
              className: 'ql-radar-beacon',
              cx: px.toFixed(1),
              cy: py.toFixed(1),
              r: 10,
              fill: V11.coral,
            }, `beacon-${d.id}`) : null,
            jsx('circle', {
              className: 'ql-radar-dot',
              cx: px.toFixed(1),
              cy: py.toFixed(1),
              r: isActive ? 6 : 5,
              fill: d.pending ? V11.white : dotColor,
              stroke: d.pending ? V11.tagGray : V11.white,
              strokeWidth: 2,
              strokeDasharray: d.pending ? '2 1.5' : undefined,
            }, `dot-${d.id}`),
            // 锁定固定字号 13.5px 避免悬停切换时文字尺寸抖动，只用颜色与透明度平滑过渡
            jsx('text', {
              className: 'ql-radar-label',
              x: lx.toFixed(1),
              y: (ly + 4).toFixed(1),
              textAnchor: anchor,
              fontSize: 13.5,
              fontWeight: 800,
              fill: d.pending ? V11.muted : (isActive && isDeduct ? V11.danger : V11.ink),
              opacity: isActive ? 1 : 0.78,
              children: d.pending ? `${d.label}·待核` : d.label,
            }, `lbl-${d.id}`),
            !d.pending && d.score !== null ? jsx('text', {
              className: 'ql-radar-label',
              x: lx.toFixed(1),
              y: (ly + 20).toFixed(1),
              textAnchor: anchor,
              fontSize: 12,
              fontWeight: 700,
              fill: isDeduct ? V11.danger : V11.muted,
              opacity: isActive ? 1 : 0.72,
              style: { fontVariantNumeric: 'tabular-nums' },
              children: isDeduct ? `${d.score}分 (-${d.deduct})` : `${d.score}分`,
            }, `sc-${d.id}`) : null,
          ],
        }, `pt-${d.id}`)
      }),
      jsx('text', {
        x: cx,
        y: cy - 3,
        textAnchor: 'middle',
        fontSize: 25,
        fontWeight: 800,
        fill: V11.ink,
        style: { fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' },
        children: centerMain,
      }, 'center-main'),
      jsx('text', {
        x: cx,
        y: cy + 18,
        textAnchor: 'middle',
        fontSize: 12.5,
        fontWeight: 600,
        fill: V11.muted,
        style: { pointerEvents: 'none' },
        children: centerSub,
      }, 'center-sub'),
    ],
  })
}

function renderGaugeRingSvg(jsx: JsxFn, pct: number, status: 'safe' | 'warn' | 'danger', centerText: string, size = 102) {
  const clamped = Math.max(0, Math.min(100, pct))
  const r = 40
  const circ = 2 * Math.PI * r
  const offset = circ * (1 - clamped / 100)
  const stroke = status === 'danger' ? V11.coralDeep : status === 'warn' ? V11.coral : V11.greenDeep
  const track = status === 'danger' ? V11.coralTint : V11.lineSoft
  return jsx('svg', {
    viewBox: '0 0 100 100',
    width: size,
    height: size,
    'aria-hidden': true,
    style: { flexShrink: 0, display: 'block' },
    children: [
      jsx('circle', { cx: 50, cy: 50, r, fill: 'none', stroke: track, strokeWidth: 9 }, 'bg'),
      jsx('circle', {
        className: 'ql-gauge-arc',
        cx: 50,
        cy: 50,
        r,
        fill: 'none',
        stroke,
        strokeWidth: 9,
        strokeLinecap: 'round',
        strokeDasharray: circ.toFixed(2),
        strokeDashoffset: offset.toFixed(2),
        transform: 'rotate(-90 50 50)',
      }, 'fg'),
      jsx('text', {
        x: 50,
        y: 55,
        textAnchor: 'middle',
        fontSize: 18,
        fontWeight: 800,
        fill: V11.ink,
        style: { fontVariantNumeric: 'tabular-nums' },
        children: centerText,
      }, 'txt'),
    ],
  })
}

function rhythmCellShortTag(cell: RhythmCell): string {
  if (cell.state === 'before-start') return '—'
  if (cell.state === 'na') return '不报'
  if (cell.state === 'done-receipt') return '已办'
  if (cell.state === 'done-auto') return '托管✓'
  if (cell.state === 'overdue') return '待补'
  if (cell.state === 'due-now') {
    if (cell.label.includes('记账')) return '记账中'
    if (cell.label.includes('核')) return '本月核'
    if (cell.label.includes('上传')) return '待上传'
    return '本月办'
  }
  if (cell.symbol === '★' || cell.label.includes('截止')) return '截止月'
  if (cell.label.includes('窗口')) return '可办'
  return '计划'
}

function resolveChecklistAction(item: BriefingChecklistItem, periodKey: string): { label: string; prompt: string } | null {
  if (item.status === 'completed') return null
  const text = `${item.title} ${item.detail}`
  if (/流水/.test(text)) {
    return {
      label: '去对话核对 ›',
      prompt: `帮我逐笔核对 ${item.period || periodKey} 还没记账的银行流水，直接把待认领流水卡片发我确认用途。`,
    }
  }
  if (/缺发票|缺合同|待补|缺票|补传/.test(text)) {
    return {
      label: '去对话补传 ›',
      prompt: `帮我处理「${item.title}」（${item.detail}），请直接告诉我具体要补传什么原件以及怎么处理，我马上发你。`,
    }
  }
  if (/个税|增值税|所得税|印花税|申报|征期/.test(text)) {
    return {
      label: '去对话办理 ›',
      prompt: `请调用 moneycome_tax_work(action="filing-brief") 帮我对照底稿一步步办理「${item.title}」（不要代报，给我要填的数字和步骤，办完我发回执消警）。`,
    }
  }
  return {
    label: '去对话处理 ›',
    prompt: `帮我处理待办「${item.title}」（${item.detail}），直接给出最省心的下一步操作。`,
  }
}

function resolveDefenseAction(def: BriefingRiskDefenseItem, periodKey: string): { label: string; prompt: string } | null {
  if (def.tone !== 'warn' && def.tone !== 'danger') return null
  const text = `${def.title} ${def.statusLabel} ${def.detail}`
  if (/待核用途|流水/.test(text)) {
    return {
      label: '去对话核对 ›',
      prompt: `帮我逐笔核对 ${periodKey} 的未关联银行流水（${def.statusLabel}），弹选择卡让我直接确认用途。`,
    }
  }
  return {
    label: '去对话排查 ›',
    prompt: `帮我排查并处理税务预警「${def.title}」（${def.statusLabel}：${def.detail}），直接给我可执行的处理步骤。`,
  }
}

function resolveRadarAction(dim: BriefingRadarDimension, periodKey: string): { label: string; prompt: string } | null {
  if (!dim.pending && dim.deduct <= 0) return null
  if (dim.id === 'privacy') {
    return {
      label: '去对话核对公私流水 ›',
      prompt: `帮我处理健康分里「${dim.label}」扣分项（${dim.summary}），请把 ${periodKey} 待核对的流水或往来直接列出来给我确认。`,
    }
  }
  return {
    label: '让张姐带我修复 ›',
    prompt: `帮我处理财税健康分里「${dim.label}」这项（${dim.summary}），直接告诉我最快怎么补齐或核销。`,
  }
}

function resolveRhythmCellAction(rowName: string, year: number, cell: RhythmCell): { label: string; prompt: string } | null {
  if (cell.state !== 'overdue' && cell.state !== 'due-now') return null
  const ym = `${year}-${String(cell.month).padStart(2, '0')}`
  if (cell.label.includes('上传') || /流水/.test(rowName)) {
    return {
      label: '去对话上传处理 ›',
      prompt: `我要处理 ${ym} 的「${rowName}」（${cell.label}：${cell.detail}），请引导我上传对公银行流水或直接核对现有流水。`,
    }
  }
  if (/工资|社保/.test(rowName)) {
    return {
      label: '去对话核对工资 ›',
      prompt: `帮我核对 ${ym} 的「${rowName}」（${cell.label}），把当前工资草稿或需要确认的地方直接发给我。`,
    }
  }
  if (cell.state === 'overdue') {
    return {
      label: '去对话补办 / 传回执 ›',
      prompt: `请调用 moneycome_tax_work(action="filing-brief") 帮我核对 ${ym}「${rowName}」的应填底稿与补报步骤（如果我已报过，我也可以直接发回执给你消警）。`,
    }
  }
  return {
    label: '去对话处理 ›',
    prompt: `帮我处理 ${ym} 的「${rowName}」（${cell.label}：${cell.detail}），请直接给我下一步操作。`,
  }
}

export function createWorkBriefingModal({
  jsx,
  useState,
  useEffect = noopEffect,
  useRef = fallbackRef,
}: {
  jsx: JsxFn
  useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
  useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  useRef?: <T>(initial: T) => { current: T }
}) {
  function AnimatedBriefText({
    tag = 'strong',
    text,
    className,
    style,
  }: {
    tag?: 'strong' | 'span'
    text: string
    className?: string
    style?: Record<string, unknown>
  }) {
    const shown = useAnimatedText(text, { useState, useEffect, useRef }, { durationMs: 540, startFromZero: true })
    return jsx(tag, { ...(className ? { className } : {}), ...(style ? { style } : {}), children: shown })
  }

  return function WorkBriefingModal({
    open,
    scope,
    loading,
    error,
    briefing,
    onChangeScope,
    onClose,
    onActionPrompt,
  }: {
    open: boolean
    scope: WorkBriefingScope
    loading: boolean
    error: string
    briefing: WorkBriefingResult | null
    onChangeScope: (next: WorkBriefingScope) => void
    onClose: () => void
    onActionPrompt?: (prompt: string, label: string) => void
  }) {
    const [activeTab, setActiveTab] = useState('diagnostics' as BriefingTab)
    const [diagPage, setDiagPage] = useState(0)
    const [slideDir, setSlideDir] = useState('next' as 'next' | 'prev')
    const [demoPreview, setDemoPreview] = useState(false)
    const [quarterView, setQuarterView] = useState('ring' as 'ring' | 'bars')
    const [radarDetailOpen, setRadarDetailOpen] = useState(false)
    const [selectedRadarDimId, setSelectedRadarDimId] = useState(null as BriefingRadarDimension['id'] | null)
    const [radarBeamAngle, setRadarBeamAngle] = useState(null as number | null)
    const [selectedBreakdownId, setSelectedBreakdownId] = useState(null as string | null)
    const [selectedBarMonth, setSelectedBarMonth] = useState(null as string | null)
    const [onlyNeedMe, setOnlyNeedMe] = useState(false)
    const [hoveredRhythm, setHoveredRhythm] = useState(null as { rowId: string; month: number } | null)
    const [selectedCell, setSelectedCell] = useState(null as { rowName: string; rowId: string; cell: RhythmCell } | null)
    const [chartSettled, setChartSettled] = useState(false)

    const canBrowserAnimate = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
    const gaugeReady = !canBrowserAnimate || chartSettled
    const renderAnimatedStrong = (text: string, className: string, style: Record<string, unknown>, key?: string) =>
      canBrowserAnimate
        ? jsx(AnimatedBriefText, { tag: 'strong', text, className, style }, key)
        : jsx('strong', { className, style, children: text }, key)

    const effectiveBriefing: WorkBriefingResult | null = demoPreview
      ? buildDemoWorkBriefing(briefing?.businessDate)
      : briefing
    const diag = effectiveBriefing?.diagnostics
    const rhythm = effectiveBriefing?.annualRhythm
    const isRealEmpty = !demoPreview && diag?.dataCompleteness === 'empty'
    const isRealPartial = !demoPreview && diag?.dataCompleteness === 'partial'
    const canActInChat = !demoPreview && typeof onActionPrompt === 'function'

    const pageCount = diag ? 4 : 2

    const goToDiagPage = (nextPage: number) => {
      const clamped = Math.max(0, Math.min(pageCount - 1, nextPage))
      setSlideDir(clamped >= diagPage ? 'next' : 'prev')
      setDiagPage(clamped)
    }

    useEffect(() => {
      if (!open || !canBrowserAnimate) return undefined
      setChartSettled(false)
      let raf2 = 0
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => setChartSettled(true))
      })
      return () => {
        window.cancelAnimationFrame(raf1)
        if (raf2) window.cancelAnimationFrame(raf2)
      }
    }, [open, activeTab, diagPage, scope, demoPreview, canBrowserAnimate])

    useEffect(() => {
      if (!open) {
        setActiveTab('diagnostics')
        setDiagPage(0)
        setSlideDir('next')
        setDemoPreview(false)
        setQuarterView('ring')
        setRadarDetailOpen(false)
        setSelectedRadarDimId(null)
        setRadarBeamAngle(null)
        setSelectedBreakdownId(null)
        setSelectedBarMonth(null)
        setOnlyNeedMe(false)
        setHoveredRhythm(null)
        setSelectedCell(null)
      }
    }, [open])

    useEffect(() => {
      if (!open || typeof window === 'undefined') return undefined
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          if (selectedCell) {
            setSelectedCell(null)
            return
          }
          onClose()
          return
        }
        if (activeTab !== 'diagnostics' || isRealEmpty || selectedCell) return
        if (ev.key === 'ArrowRight') {
          setSlideDir('next')
          setDiagPage(prev => Math.min(pageCount - 1, prev + 1))
        } else if (ev.key === 'ArrowLeft') {
          setSlideDir('prev')
          setDiagPage(prev => Math.max(0, prev - 1))
        }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [open, activeTab, isRealEmpty, pageCount, selectedCell, onClose])

    if (!open) return null

    const safePage = Math.max(0, Math.min(pageCount - 1, diagPage))

    const sectionCardStyle = {
      ...V11_SURFACE_CARD,
      border: `1px solid ${V11.hairline}`,
      borderRadius: 16,
      padding: '14px 18px',
      boxShadow: V11_PORCELAIN_SHADOW,
      display: 'flex',
      flexDirection: 'column' as const,
      gap: 11,
      flex: '1 1 auto',
      minHeight: 0,
    }

    const neutralSegWrap = {
      display: 'inline-flex',
      gap: 2,
      padding: 3,
      borderRadius: 11,
      background: V11.segTrough,
      border: `1px solid ${V11.hairline}`,
      boxShadow: 'inset 0 1px 2px rgba(17, 24, 19, 0.05)',
    }

    const neutralSegBtn = (active: boolean) => ({
      border: 'none',
      borderRadius: 8,
      padding: '6px 15px',
      fontSize: 13.5,
      fontWeight: active ? 700 : 550,
      background: active ? V11.white : 'transparent',
      color: active ? V11.ink : V11.muted,
      boxShadow: active ? V11_PORCELAIN_TAB_SHADOW : 'none',
      cursor: 'pointer',
      font: 'inherit',
    })

    const maxExpenseNum = effectiveBriefing?.topExpenses.reduce((m, e) => {
      const val = Number(e.amount.replace(/,/g, '')) || 0
      return val > m ? val : m
    }, 0) || 1

    const toneBarColor = (tone: 'green' | 'blue' | 'amber' | 'coral' | 'neutral') =>
      tone === 'green' ? V11.greenDeep
        : tone === 'blue' ? V11.blueDeep
          : tone === 'amber' ? V11.purpleDeep
            : tone === 'coral' ? V11.coralDeep
              : V11.tagGray

    const checklistBadgeTone = (status: 'pending' | 'in-progress' | 'completed') =>
      status === 'completed' ? 'done' as const
        : status === 'in-progress' ? 'blue' as const
          : 'attention' as const

    const defenseBadgeTone = (tone: 'ok' | 'warn' | 'danger' | 'neutral') =>
      tone === 'ok' ? 'done' as const
        : tone === 'danger' || tone === 'warn' ? 'attention' as const
          : 'neutral' as const

    const triggerChatAction = (prompt: string, label: string) => {
      if (!canActInChat || !onActionPrompt) return
      onActionPrompt(prompt, label)
    }

    const renderEmptyState = () => jsx('div', {
      'data-qianlai-briefing-empty': 'true',
      style: {
        margin: 'auto',
        maxWidth: 580,
        padding: '32px 30px',
        borderRadius: 20,
        background: V11.white,
        border: `1px solid ${V11.hairline}`,
        boxShadow: V11_PORCELAIN_SHADOW,
        display: 'grid',
        gap: 18,
      },
      children: [
        jsx('div', {
          style: { display: 'grid', gap: 8 },
          children: [
            jsx('span', { style: { ...v11BadgeStyle('neutral'), fontSize: 13, padding: '4px 12px', width: 'fit-content' }, children: '等待首次入账' }),
            jsx('h3', {
              style: { margin: 0, fontSize: 19, fontWeight: 800, color: V11.ink },
              children: '暂时信息不足，暂未读取到可用的财税数据',
            }),
            jsx('p', {
              style: { margin: 0, fontSize: 14, color: V11.body, lineHeight: 1.7, textIndent: '2em' },
              children: '本机账本目前尚未录入业务凭证、发票或对公银行流水，为避免生成失真结论，张姐不会为您编造虚构分数。把发票或银行流水发进对话后，这里将自动呈现您的专属财税诊断；也可以先看看脱敏演示效果。',
            }),
          ],
        }),
        jsx('div', {
          style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 },
          children: [
            { label: '业务凭证', status: '暂未入账' },
            { label: '银行流水', status: '待导入核对' },
            { label: '健康参考分', status: '待数据就绪' },
          ].map(slot => jsx('div', {
            style: {
              ...V11_INSET_PANEL,
              display: 'grid',
              gap: 4,
            },
            children: [
              jsx('span', { style: { fontSize: 12.5, color: V11.muted }, children: slot.label }),
              jsx('strong', { style: { fontSize: 14, color: V11.ink }, children: slot.status }),
            ],
          }, slot.label)),
        }),
        jsx('div', {
          style: { display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
          children: [
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary',
              'data-qianlai-briefing-enter-demo': 'empty',
              onClick: () => {
                setDemoPreview(true)
                setDiagPage(0)
              },
              style: {
                ...V11_PRIMARY_BUTTON,
                padding: '10px 22px',
                fontSize: 14.5,
              },
              children: '查看演示效果 ›',
            }),
            canActInChat ? jsx('button', {
              type: 'button',
              className: 'ql-porcelain-btn',
              onClick: () => triggerChatAction('我要开始录入本月发票或银行流水，请引导我把第一份材料发给你。', '开始传材料记账'),
              style: {
                ...V11_GHOST_BUTTON,
                padding: '10px 18px',
                fontSize: 14,
                border: `1px solid ${V11.hairline}`,
                boxShadow: V11_PORCELAIN_BTN_SHADOW,
              },
              children: '去对话发第一份材料 ›',
            }) : null,
          ],
        }),
      ],
    })

    const renderDiagnosticsPages = (): {
      readonly slides: readonly { readonly id: string; readonly label: string; readonly render: () => unknown }[]
      readonly currentSlide: { readonly id: string; readonly label: string; readonly render: () => unknown }
    } | null => {
      if (!effectiveBriefing || isRealEmpty) return null

      const overview = diag?.overview

      const slides: { readonly id: string; readonly label: string; readonly render: () => unknown }[] = [
        // ==================== 第 1 页：01 结论与收支（全高撑满 + 白瓷 KPI + 交互收支占比条） ====================
        {
          id: 'overview',
          label: '01 结论与收支',
          render: () => jsx('div', {
            'data-qianlai-briefing-slide': 'overview',
            style: { display: 'flex', flexDirection: 'column', gap: 10, flex: '1 1 auto', minHeight: 0 },
            children: [
              // 顶部白瓷微绿横幅
              jsx('div', {
                'data-qianlai-briefing-banner': 'true',
                style: {
                  border: `1px solid ${V11.greenBorder}`,
                  borderRadius: 14,
                  padding: '11px 16px',
                  background: 'radial-gradient(ellipse 46% 160% at 5% 0%, rgba(154, 227, 109, 0.18) 0%, rgba(255, 255, 255, 0) 68%), #FFFFFF',
                  boxShadow: V11_PORCELAIN_TILE_SHADOW,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  flexShrink: 0,
                },
                children: [
                  jsx('div', {
                    style: { display: 'grid', gap: 4, minWidth: 0 },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
                        children: [
                          jsx('strong', { style: { fontSize: 17.5, fontWeight: 800, color: V11.ink }, children: effectiveBriefing.company }),
                          diag ? jsx('span', {
                            style: { ...v11BadgeStyle(diag.dataCompleteness === 'full' ? 'done' : 'blue'), fontSize: 12.5, padding: '3px 11px', borderRadius: 999 },
                            children: diag.completenessLabel,
                          }) : null,
                          isRealPartial ? jsx('button', {
                            type: 'button',
                            'data-qianlai-briefing-enter-demo': 'partial',
                            onClick: () => {
                              setDemoPreview(true)
                              setDiagPage(0)
                            },
                            style: {
                              border: 'none',
                              background: 'transparent',
                              padding: '0 4px',
                              font: 'inherit',
                              fontSize: 13,
                              fontWeight: 700,
                              color: V11.ink,
                              textDecoration: 'underline',
                              textUnderlineOffset: '3px',
                              cursor: 'pointer',
                            },
                            children: '查看完整样例 ›',
                          }) : null,
                        ],
                      }),
                      jsx('span', {
                        style: { fontSize: 13, color: V11.muted, lineHeight: 1.5 },
                        children: [
                          diag?.riskDefenses.taxAuthority,
                          `统计期：${effectiveBriefing.dateRange}`,
                          diag?.dataSources.statementCoverageText,
                        ].filter(Boolean).join(' · '),
                      }),
                    ],
                  }),
                  jsx('span', {
                    className: 'ql-num',
                    style: { ...v11BadgeStyle('neutral'), fontSize: 13, fontWeight: 700, padding: '5px 13px', borderRadius: 999, background: V11.white, border: `1px solid ${V11.hairline}`, flexShrink: 0 },
                    children: effectiveBriefing.scope === 'week' ? (effectiveBriefing.weekKey || effectiveBriefing.periodKey) : effectiveBriefing.periodKey,
                  }),
                ],
              }),

              // 一句话大字结论 + 一键办最优先项
              jsx('div', {
                'data-qianlai-briefing-headline': 'true',
                style: {
                  ...V11_SURFACE_CARD,
                  border: `1px solid ${V11.hairline}`,
                  borderLeft: `3.5px solid ${effectiveBriefing.hasActivity ? V11.greenDeep : V11.muted}`,
                  boxShadow: V11_PORCELAIN_TILE_SHADOW,
                  padding: '10px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  flexShrink: 0,
                },
                children: [
                  jsx('div', {
                    style: { display: 'grid', gap: 2, flex: '1 1 320px', minWidth: 0 },
                    children: [
                      jsx('span', {
                        style: { fontSize: 12, fontWeight: 700, color: V11.muted },
                        children: effectiveBriefing.hasActivity ? '张姐本期结论' : '本周期无变动提示（免打扰）',
                      }),
                      jsx('strong', { style: { fontSize: 15.5, fontWeight: 750, color: V11.ink, lineHeight: 1.45 }, children: effectiveBriefing.headline }),
                    ],
                  }),
                  canActInChat && effectiveBriefing.attention.totalCount > 0 ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    onClick: () => triggerChatAction(effectiveBriefing.attention.nextAction.prompt, effectiveBriefing.attention.nextAction.label),
                    style: { ...V11_PRIMARY_BUTTON, padding: '7px 15px', fontSize: 13, flexShrink: 0 },
                    children: `${effectiveBriefing.attention.nextAction.label} ›`,
                  }) : null,
                ],
              }),

              // 核心收支 KPI + 交互结构条 + 资金快报 + Top3（flex: 1 撑满弹窗剩余全高）
              jsx('section', {
                'aria-label': '经营与资金流向',
                style: { ...sectionCardStyle, gap: 12, justifyContent: 'space-between' },
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                    children: [
                      jsx('div', {
                        style: { display: 'inline-flex', alignItems: 'center', gap: 9 },
                        children: [
                          jsx('span', {
                            'aria-hidden': true,
                            style: { width: 26, height: 26, borderRadius: 8, background: V11.ink, color: V11.green, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800 },
                            children: '01',
                          }),
                          jsx('h4', { style: { margin: 0, fontSize: 16.5, fontWeight: 800, color: V11.ink }, children: '经营与资金流向' }),
                        ],
                      }),
                      overview?.mode === 'loss' || overview?.mode === 'expense-only'
                        ? jsx('span', { style: { ...v11BadgeStyle('attention'), fontSize: 12.5, borderRadius: 999 }, children: '收支数字卡（退化态）' })
                        : overview?.mode === 'invoice-only'
                          ? jsx('span', {
                              style: { ...v11BadgeStyle('blue'), fontSize: 12.5, borderRadius: 999 },
                              children: diag?.dataSources.hasStatements ? '收入已录（待补费用凭证）' : '票据收支简卡（待补费用与流水）',
                            })
                          : jsx('span', { style: { ...v11BadgeStyle('done'), fontSize: 12.5, borderRadius: 999 }, children: '利润口径不含增值税' }),
                    ],
                  }),
                  // 3 张白瓷 KPI 大卡
                  jsx('div', {
                    style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 11, alignItems: 'stretch' },
                    children: [
                      {
                        label: '本期营业收入',
                        value: formatCurrency(effectiveBriefing.cashAndProfit.revenue),
                        sub: effectiveBriefing.cashAndProfit.momComparison?.revenueDiffText || '不含税营收口径',
                        dotBg: V11.blueTint,
                        dotColor: V11.blueDeep,
                        accent: false,
                      },
                      {
                        label: '本期成本与费用',
                        value: formatCurrency(effectiveBriefing.cashAndProfit.expense),
                        sub: effectiveBriefing.cashAndProfit.grossMarginText ? `毛利率 ${effectiveBriefing.cashAndProfit.grossMarginText}` : '含业务成本、运营与税费',
                        dotBg: V11.coralTint,
                        dotColor: V11.coralDeep,
                        accent: false,
                      },
                      {
                        label: effectiveBriefing.cashAndProfit.profit.startsWith('-') ? '本期净亏损' : (overview?.mode === 'invoice-only' ? '暂估结余（待核费用）' : '本期净利润'),
                        value: formatCurrency(effectiveBriefing.cashAndProfit.profit),
                        sub: overview?.mode === 'invoice-only'
                          ? '未扣成本、工资与税费'
                          : (effectiveBriefing.cashAndProfit.netMarginText ? `净利率 ${effectiveBriefing.cashAndProfit.netMarginText}` : ''),
                        dotBg: V11.white,
                        dotColor: effectiveBriefing.cashAndProfit.profit.startsWith('-') ? V11.coralDeep : V11.greenDeep,
                        accent: true,
                      },
                    ].map(kpi => {
                      const isLoss = kpi.value.includes('-')
                      return jsx('div', {
                        className: 'ql-brief-card-hover',
                        style: {
                          padding: '12px 15px',
                          borderRadius: 13,
                          background: kpi.accent
                            ? (isLoss ? 'linear-gradient(135deg, #FDECE7 0%, #FFFFFF 78%)' : 'linear-gradient(135deg, #EEF4E7 0%, #FFFFFF 78%)')
                            : V11.white,
                          border: kpi.accent
                            ? `1px solid ${isLoss ? V11.coralBorder : V11.greenBorder}`
                            : `1px solid ${V11.hairline}`,
                          boxShadow: V11_PORCELAIN_TILE_SHADOW,
                          display: 'grid',
                          gap: 4,
                        },
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
                            children: [
                              jsx('span', { style: { fontSize: 12.5, color: V11.muted, fontWeight: 650 }, children: kpi.label }),
                              jsx('span', {
                                'aria-hidden': true,
                                style: { width: 19, height: 19, borderRadius: 999, background: kpi.dotBg, border: kpi.accent ? `1px solid ${isLoss ? V11.coralBorder : V11.greenBorder}` : 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
                                children: jsx('span', { style: { width: 7, height: 7, borderRadius: '50%', background: kpi.dotColor } }),
                              }),
                            ],
                          }),
                          renderAnimatedStrong(
                            kpi.value,
                            'ql-num',
                            {
                              fontSize: 24,
                              fontWeight: 800,
                              letterSpacing: '-0.025em',
                              lineHeight: 1.15,
                              color: isLoss ? V11.danger : V11.ink,
                            },
                            `kpi-${kpi.label}`,
                          ),
                          kpi.sub ? jsx('span', { style: { fontSize: 12, color: V11.muted, lineHeight: 1.35 }, children: kpi.sub }) : null,
                        ],
                      }, kpi.label)
                    }),
                  }),
                  // 交互式收支结构条（悬停或点击高亮分项）
                  overview && overview.breakdown.length > 0 && overview.mode === 'profit' ? jsx('div', {
                    style: { display: 'grid', gap: 10 },
                    children: [
                      jsx('div', {
                        style: {
                          display: 'flex',
                          height: 15,
                          borderRadius: 999,
                          overflow: 'hidden',
                          background: V11.lineSoft,
                          gap: 2,
                          padding: 2,
                        },
                        children: overview.breakdown.map(b => {
                          const focused = !selectedBreakdownId || selectedBreakdownId === b.id
                          return jsx('button', {
                            type: 'button',
                            title: `${b.label} ¥${b.amountYuan}（${b.sharePct}）`,
                            onMouseEnter: () => setSelectedBreakdownId(b.id),
                            onMouseLeave: () => setSelectedBreakdownId(null),
                            onClick: () => setSelectedBreakdownId(prev => prev === b.id ? null : b.id),
                            style: {
                              width: b.sharePct,
                              minWidth: 10,
                              height: '100%',
                              border: 'none',
                              padding: 0,
                              borderRadius: 999,
                              background: toneBarColor(b.tone),
                              opacity: focused ? 1 : 0.35,
                              transform: selectedBreakdownId === b.id ? 'scaleY(1.18)' : 'scaleY(1)',
                              cursor: 'pointer',
                              transition: 'opacity 200ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
                            },
                          }, `seg-${b.id}`)
                        }),
                      }),
                      jsx('div', {
                        style: { display: 'flex', flexWrap: 'wrap', gap: '8px 12px', fontSize: 13.5, color: V11.body },
                        children: overview.breakdown.map(b => {
                          const isSelected = selectedBreakdownId === b.id
                          const isDimmed = Boolean(selectedBreakdownId && !isSelected)
                          return jsx('button', {
                            type: 'button',
                            className: 'ql-num',
                            onMouseEnter: () => setSelectedBreakdownId(b.id),
                            onMouseLeave: () => setSelectedBreakdownId(null),
                            onClick: () => setSelectedBreakdownId(prev => prev === b.id ? null : b.id),
                            style: {
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              fontWeight: 650,
                              padding: '4px 10px',
                              borderRadius: 999,
                              border: `1px solid ${isSelected ? V11.greenBorder : V11.hairline}`,
                              background: isSelected ? V11.greenTint : V11.paper,
                              color: V11.ink,
                              opacity: isDimmed ? 0.55 : 1,
                              font: 'inherit',
                              fontSize: 13,
                              cursor: 'pointer',
                              transition: 'background-color 200ms ease, border-color 200ms ease, opacity 200ms ease',
                            },
                            children: [
                              jsx('span', { style: { width: 9, height: 9, borderRadius: 999, background: toneBarColor(b.tone) } }),
                              `${b.label} ¥${b.amountYuan}（${b.sharePct}）`,
                            ],
                          }, `chip-${b.id}`)
                        }),
                      }),
                    ],
                  }) : null,
                  // 资金快报 4 格白瓷卡
                  overview && overview.cashCards.length > 0 ? jsx('div', {
                    style: { display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, overview.cashCards.length)}, minmax(0, 1fr))`, gap: 10 },
                    children: overview.cashCards.map(card => jsx('div', {
                      'data-qianlai-cash-card': card.id,
                      className: 'ql-brief-card-hover',
                      style: {
                        padding: '10px 13px',
                        borderRadius: 12,
                        background: V11.paper,
                        border: `1px solid ${V11.hairline}`,
                        display: 'grid',
                        gap: 3,
                      },
                      children: [
                        jsx('span', { style: { fontSize: 12, color: V11.muted, fontWeight: 600 }, children: card.label }),
                        jsx('strong', { className: 'ql-num', style: { fontSize: 16.5, fontWeight: 800, color: card.tone === 'warn' ? V11.danger : V11.ink }, children: card.value }),
                        jsx('span', { style: { fontSize: 12, color: V11.muted, lineHeight: 1.35 }, children: card.note }),
                      ],
                    }, card.id)),
                  }) : null,
                  // 主要支出 Top 3
                  effectiveBriefing.topExpenses.length > 0 ? jsx('div', {
                    style: { display: 'grid', gap: 7, paddingTop: 8, borderTop: `1px solid ${V11.hairline}` },
                    children: [
                      jsx('span', { style: { fontSize: 13, fontWeight: 750, color: V11.ink }, children: '主要支出 Top 3' }),
                      jsx('div', {
                        style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 },
                        children: effectiveBriefing.topExpenses.slice(0, 3).map((exp, idx) => {
                          const num = Number(exp.amount.replace(/,/g, '')) || 0
                          const pctW = Math.max(10, Math.round((num / maxExpenseNum) * 100))
                          return jsx('div', {
                            style: { display: 'grid', gap: 5, padding: '8px 11px', borderRadius: 10, background: V11.paper, border: `1px solid ${V11.hairline}` },
                            children: [
                              jsx('div', {
                                style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 13 },
                                children: [
                                  jsx('span', { style: { fontWeight: 650, color: V11.ink }, children: `${idx + 1}. ${exp.label}` }),
                                  jsx('span', { className: 'ql-num', style: { color: V11.body, fontWeight: 750 }, children: `¥${formatMoney(exp.amount)} (${exp.shareOfExpense})` }),
                                ],
                              }),
                              jsx('div', {
                                style: { height: 7, borderRadius: 999, background: V11.lineSoft, overflow: 'hidden' },
                                children: jsx('div', {
                                  className: 'ql-progress-fill',
                                  style: {
                                    width: gaugeReady ? `${pctW}%` : '0%',
                                    height: '100%',
                                    borderRadius: 999,
                                    background: idx === 0 ? V11.coralDeep : idx === 1 ? V11.blueDeep : V11.purpleDeep,
                                  },
                                }),
                              }),
                            ],
                          }, `${exp.label}-${idx}`)
                        }),
                      }),
                    ],
                  }) : null,
                ],
              }),
            ],
          }),
        },
      ]

      if (diag) {
        // ==================== 第 2 页：02 红线与减免（全高撑满 + 连续扫光五维雷达 + 3D 翻转刻度环/柱状图） ====================
        const dims = diag.healthRadar.dimensions
        const defaultDim = dims.find(d => !d.pending && d.deduct > 0) ?? dims.find(d => d.pending) ?? dims[0] ?? null
        const activeDim = (selectedRadarDimId ? dims.find(d => d.id === selectedRadarDimId) : null) ?? defaultDim
        const activeDimIndex = Math.max(0, dims.findIndex(d => d.id === activeDim?.id))
        const defaultBeamDeg = activeDimIndex * (360 / Math.max(1, dims.length))
        const currentBeamDeg = radarBeamAngle ?? defaultBeamDeg
        const handleSelectRadarDim = (id: BriefingRadarDimension['id'], idx: number) => {
          setSelectedRadarDimId(id)
          const targetDeg = idx * (360 / Math.max(1, dims.length))
          setRadarBeamAngle(prev => {
            const base = prev ?? defaultBeamDeg
            const currMod = ((base % 360) + 360) % 360
            let delta = targetDeg - currMod
            if (delta > 180) delta -= 360
            if (delta < -180) delta += 360
            return base + delta
          })
        }
        const activeDimAction = activeDim ? resolveRadarAction(activeDim, effectiveBriefing.periodKey) : null
        const vatMonths = diag.taxThresholds.quarterVat.months
        const defaultBar = vatMonths.find(m => m.month === effectiveBriefing.periodKey)
          ?? vatMonths.find(m => m.pctOfMax > 0)
          ?? vatMonths[vatMonths.length - 1]
          ?? null
        const activeBar = (selectedBarMonth ? vatMonths.find(m => m.month === selectedBarMonth) : null) ?? defaultBar

        slides.push({
          id: 'tax-health',
          label: '02 红线与减免',
          render: () => jsx('section', {
            'aria-label': '全局税务红线体检',
            'data-qianlai-briefing-slide': 'tax-health',
            'data-qianlai-briefing-tax-health': 'true',
            style: sectionCardStyle,
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', flexShrink: 0 },
                children: [
                  jsx('div', {
                    style: { display: 'inline-flex', alignItems: 'center', gap: 9 },
                    children: [
                      jsx('span', {
                        'aria-hidden': true,
                        style: { width: 26, height: 26, borderRadius: 8, background: V11.ink, color: V11.green, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800 },
                        children: '02',
                      }),
                      jsx('h4', { style: { margin: 0, fontSize: 17.5, fontWeight: 800, color: V11.ink }, children: '全局税务红线体检' }),
                    ],
                  }),
                  jsx('span', {
                    style: { ...v11BadgeStyle(diag.taxThresholds.quarterVat.status === 'safe' ? 'done' : 'attention'), fontSize: 13, padding: '4px 12px', borderRadius: 999 },
                    children: diag.taxThresholds.quarterVat.statusLabel,
                  }),
                ],
              }),
              // 左右双栏全高对称撑满（零纵向溢出与底边留白失衡）
              jsx('div', {
                style: {
                  display: 'grid',
                  gridTemplateColumns: 'minmax(340px, 1.02fr) 1.18fr',
                  gap: 14,
                  flex: '1 1 auto',
                  minHeight: 0,
                  alignItems: 'stretch',
                },
                children: [
                  // 左栏：大号互动五维财税健康雷达 + 实时维度诊断卡
                  jsx('div', {
                    'data-qianlai-health-radar': 'true',
                    style: {
                      padding: '14px 16px',
                      borderRadius: 15,
                      background: 'radial-gradient(ellipse 80% 42% at 50% 0%, rgba(154, 227, 109, 0.14) 0%, #FFFFFF 65%)',
                      border: `1px solid ${V11.greenBorder}`,
                      boxShadow: V11_PORCELAIN_TILE_SHADOW,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 10,
                      minHeight: 0,
                      overflow: 'hidden',
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexShrink: 0 },
                        children: [
                          jsx('div', {
                            style: { display: 'grid', gap: 2 },
                            children: [
                              jsx('strong', { style: { fontSize: 15.5, fontWeight: 800, color: V11.ink }, children: '五维财税健康参考分' }),
                              jsx('span', { style: { fontSize: 12, color: V11.muted }, children: radarDetailOpen ? '共 5 项维度核验明细' : '悬停或点击任意顶点查看扣分与处理方式' }),
                            ],
                          }),
                          jsx('button', {
                            type: 'button',
                            className: 'ql-porcelain-btn',
                            'data-qianlai-radar-detail-toggle': 'true',
                            onClick: () => setRadarDetailOpen(prev => !prev),
                            style: {
                              ...V11_GHOST_BUTTON,
                              padding: '5px 11px',
                              fontSize: 12.5,
                              fontWeight: 650,
                              border: `1px solid ${V11.hairline}`,
                              boxShadow: V11_PORCELAIN_BTN_SHADOW,
                              flexShrink: 0,
                            },
                            children: radarDetailOpen ? '返回雷达图' : '看全部 5 维',
                          }),
                        ],
                      }),
                      radarDetailOpen
                        ? jsx('div', {
                            className: 'ql-soft-fade',
                            'data-qianlai-radar-detail-panel': 'true',
                            style: { display: 'flex', flexDirection: 'column', gap: 7, flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingRight: 2 },
                            children: dims.map(dim => {
                              const act = resolveRadarAction(dim, effectiveBriefing.periodKey)
                              return jsx('div', {
                                style: {
                                  padding: '8px 11px',
                                  borderRadius: 11,
                                  background: dim.deduct > 0 ? V11.coralTint : V11.white,
                                  border: `1px solid ${dim.deduct > 0 ? V11.coralBorder : V11.hairline}`,
                                  display: 'grid',
                                  gap: 3,
                                  fontSize: 12.5,
                                  flexShrink: 0,
                                },
                                children: [
                                  jsx('div', {
                                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
                                    children: [
                                      jsx('div', {
                                        style: { display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 },
                                        children: [
                                          jsx('strong', { style: { color: V11.ink, fontSize: 13.5, whiteSpace: 'nowrap' }, children: dim.label }),
                                          jsx('span', {
                                            className: 'ql-num',
                                            style: { fontWeight: 750, fontSize: 12.5, color: dim.pending ? V11.muted : dim.deduct > 0 ? V11.danger : V11.body, whiteSpace: 'nowrap' },
                                            children: dim.pending ? '待核' : (dim.deduct > 0 ? `${dim.score} 分 (-${dim.deduct})` : `${dim.score} 分`),
                                          }),
                                        ],
                                      }),
                                      canActInChat && act ? jsx('button', {
                                        type: 'button',
                                        className: 'ql-btn-primary',
                                        onClick: () => triggerChatAction(act.prompt, act.label),
                                        style: { ...V11_PRIMARY_BUTTON, padding: '3px 9px', fontSize: 11.5, whiteSpace: 'nowrap', flexShrink: 0 },
                                        children: act.label,
                                      }) : null,
                                    ],
                                  }),
                                  jsx('span', {
                                    title: dim.summary,
                                    style: {
                                      color: V11.muted,
                                      fontSize: 12,
                                      lineHeight: 1.4,
                                      display: '-webkit-box',
                                      WebkitLineClamp: 2,
                                      WebkitBoxOrient: 'vertical',
                                      overflow: 'hidden',
                                    },
                                    children: dim.summary,
                                  }),
                                ],
                              }, `dim-${dim.id}`)
                            }),
                          })
                        : jsx('div', {
                            className: 'ql-soft-fade',
                            style: { display: 'flex', flexDirection: 'column', gap: 10, flex: '1 1 auto', minHeight: 0, justifyContent: 'space-between' },
                            children: [
                              jsx('div', {
                                style: { flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 220 },
                                children: renderRadarSvg(
                                  jsx,
                                  dims,
                                  diag.healthRadar.overallScore !== null ? `${diag.healthRadar.overallScore} 分` : `已核 ${diag.healthRadar.evaluatedCount}/5 维`,
                                  diag.healthRadar.overallScore !== null ? '5 维综合参考' : '缺项不造假分',
                                  activeDim?.id ?? null,
                                  currentBeamDeg,
                                  handleSelectRadarDim,
                                ),
                              }),
                              // 选中维度实时诊断卡：严格锁定固定高度 86px，切换任意顶点雷达图 0.0px 位移、零跳动！
                              activeDim ? jsx('div', {
                                'data-qianlai-radar-active-card': activeDim.id,
                                style: {
                                  height: 86,
                                  boxSizing: 'border-box',
                                  padding: '10px 13px',
                                  borderRadius: 12,
                                  background: activeDim.deduct > 0 ? V11.coralTint : V11.paper,
                                  border: `1px solid ${activeDim.deduct > 0 ? V11.coralBorder : V11.hairline}`,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  justifyContent: 'center',
                                  gap: 5,
                                  flexShrink: 0,
                                  overflow: 'hidden',
                                  transition: 'background-color 260ms cubic-bezier(0.22, 1, 0.36, 1), border-color 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                                },
                                children: jsx('div', {
                                  className: 'ql-soft-fade',
                                  style: { display: 'grid', gap: 5 },
                                  children: [
                                    jsx('div', {
                                      style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 26 },
                                      children: [
                                        jsx('div', {
                                          style: { display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 },
                                          children: [
                                            jsx('span', {
                                              'aria-hidden': true,
                                              style: {
                                                width: 8,
                                                height: 8,
                                                borderRadius: '50%',
                                                background: activeDim.pending ? V11.tagGray : (activeDim.deduct > 0 ? V11.coralDeep : V11.greenDeep),
                                                flexShrink: 0,
                                              },
                                            }),
                                            jsx('strong', { style: { fontSize: 14, color: V11.ink, whiteSpace: 'nowrap' }, children: activeDim.label }),
                                            jsx('span', {
                                              className: 'ql-num',
                                              style: { fontSize: 12.5, fontWeight: 750, color: activeDim.deduct > 0 ? V11.danger : V11.body, whiteSpace: 'nowrap' },
                                              children: activeDim.pending ? '待核验' : (activeDim.deduct > 0 ? `${activeDim.score} 分（扣 ${activeDim.deduct} 分）` : `${activeDim.score} 分 · 良好`),
                                            }),
                                          ],
                                        }),
                                        canActInChat && activeDimAction ? jsx('button', {
                                          type: 'button',
                                          className: 'ql-btn-primary',
                                          'data-qianlai-radar-fix-btn': activeDim.id,
                                          onClick: () => triggerChatAction(activeDimAction.prompt, activeDimAction.label),
                                          style: { ...V11_PRIMARY_BUTTON, padding: '4px 11px', fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 },
                                          children: activeDimAction.label,
                                        }) : jsx('span', {
                                          style: { fontSize: 11.5, color: V11.muted, whiteSpace: 'nowrap', flexShrink: 0 },
                                          children: '状态正常',
                                        }),
                                      ],
                                    }),
                                    jsx('span', {
                                      style: {
                                        fontSize: 13,
                                        color: V11.body,
                                        lineHeight: 1.45,
                                        display: '-webkit-box',
                                        WebkitLineClamp: 2,
                                        WebkitBoxOrient: 'vertical',
                                        overflow: 'hidden',
                                      },
                                      children: activeDim.summary,
                                    }),
                                  ],
                                }, `active-body-${activeDim.id}`),
                              }) : null,
                            ],
                          }),
                      diag.healthRadar.pendingHint ? jsx('p', {
                        style: { margin: 0, fontSize: 12, color: V11.body, textAlign: 'center', fontWeight: 600, flexShrink: 0 },
                        children: diag.healthRadar.pendingHint,
                      }) : null,
                      jsx('p', {
                        'data-qianlai-radar-disclaimer': 'true',
                        style: { margin: 0, fontSize: 11.5, color: V11.muted, lineHeight: 1.45, borderTop: `1px solid ${V11.hairline}`, paddingTop: 8, flexShrink: 0 },
                        children: diag.healthRadar.disclaimer,
                      }),
                    ],
                  }),

                  // 右栏：3 张紧凑对称白瓷卡（30万免税线 + 500万红线 + 法定减免）—— 一屏全显零裁切
                  jsx('div', {
                    style: { display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 },
                    children: [
                      // 1) 30 万免税线（白瓷分段滑轨切换 + 柔焦微缩放切景 + 柱状错峰生长）
                      jsx('div', {
                        'data-qianlai-quarter-vat-card': 'true',
                        className: 'ql-brief-card-hover',
                        style: {
                          padding: '11px 15px',
                          borderRadius: 15,
                          background: V11.white,
                          border: `1px solid ${V11.hairline}`,
                          boxShadow: V11_PORCELAIN_TILE_SHADOW,
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: 6,
                          flexShrink: 0,
                        },
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
                            children: [
                              jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: `${diag.taxThresholds.quarterVat.quarterKey} · 30 万免税线` }),
                              jsx('div', {
                                role: 'tablist',
                                'aria-label': '30万免税线视图切换',
                                style: {
                                  ...neutralSegWrap,
                                  position: 'relative',
                                  display: 'grid',
                                  gridTemplateColumns: '1fr 1fr',
                                  gap: 0,
                                  padding: 2,
                                  borderRadius: 9,
                                  flexShrink: 0,
                                },
                                children: [
                                  jsx('span', {
                                    'aria-hidden': true,
                                    className: 'ql-seg-glider',
                                    style: {
                                      position: 'absolute',
                                      top: 2,
                                      bottom: 2,
                                      left: 2,
                                      width: 'calc(50% - 2px)',
                                      borderRadius: 7,
                                      background: V11.white,
                                      boxShadow: V11_PORCELAIN_TAB_SHADOW,
                                      transform: quarterView === 'bars' ? 'translateX(100%)' : 'translateX(0%)',
                                      pointerEvents: 'none',
                                    },
                                  }, 'qv-glider'),
                                  jsx('button', {
                                    type: 'button',
                                    role: 'tab',
                                    'aria-selected': quarterView === 'ring',
                                    'data-qianlai-quarter-view': 'ring',
                                    onClick: () => setQuarterView('ring'),
                                    style: {
                                      ...neutralSegBtn(quarterView === 'ring'),
                                      background: 'transparent',
                                      boxShadow: 'none',
                                      position: 'relative',
                                      zIndex: 1,
                                      padding: '3px 10px',
                                      fontSize: 12,
                                      whiteSpace: 'nowrap',
                                      transition: 'color 200ms ease',
                                    },
                                    children: '进度环',
                                  }),
                                  jsx('button', {
                                    type: 'button',
                                    role: 'tab',
                                    'aria-selected': quarterView === 'bars',
                                    'data-qianlai-quarter-view': 'bars',
                                    'data-qianlai-quarter-view-toggle': 'true',
                                    onClick: () => setQuarterView(prev => prev === 'ring' ? 'bars' : 'ring'),
                                    style: {
                                      ...neutralSegBtn(quarterView === 'bars'),
                                      background: 'transparent',
                                      boxShadow: 'none',
                                      position: 'relative',
                                      zIndex: 1,
                                      padding: '3px 10px',
                                      fontSize: 12,
                                      whiteSpace: 'nowrap',
                                      transition: 'color 200ms ease',
                                    },
                                    children: '月度柱状',
                                  }),
                                ],
                              }),
                            ],
                          }),
                          // 金融级柔焦微缩放切景舞台（卡片本体稳固不动，零 3D 翻牌、零高度跳动）
                          jsx('div', {
                            className: 'ql-morph-stage',
                            'data-qianlai-quarter-stage': quarterView,
                            style: { height: 96 },
                            children: [
                              // 视图 A：刻度进度环 + 水平进度滑轨
                              jsx('div', {
                                className: quarterView === 'ring' ? 'ql-morph-layer is-active' : 'ql-morph-layer is-hidden-up',
                                onClick: () => setQuarterView('bars'),
                                title: '点击切换月度柱状拆解',
                                style: {
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 14,
                                  cursor: 'pointer',
                                },
                                children: [
                                  renderGaugeRingSvg(
                                    jsx,
                                    gaugeReady && quarterView === 'ring' ? diag.taxThresholds.quarterVat.usedPct : 0,
                                    diag.taxThresholds.quarterVat.status,
                                    `${diag.taxThresholds.quarterVat.usedPct}%`,
                                    80,
                                  ),
                                  jsx('div', {
                                    style: { display: 'grid', gap: 4, flex: 1, minWidth: 0 },
                                    children: [
                                      renderAnimatedStrong(
                                        `已用 ¥${diag.taxThresholds.quarterVat.usedYuan} / ¥300,000.00`,
                                        'ql-num',
                                        { fontSize: 16, fontWeight: 800, color: V11.ink },
                                        'vat-used',
                                      ),
                                      jsx('div', {
                                        style: { height: 6, borderRadius: 999, background: V11.paper, border: `1px solid ${V11.hairline}`, overflow: 'hidden', position: 'relative' },
                                        children: jsx('div', {
                                          className: 'ql-progress-fill',
                                          style: {
                                            width: gaugeReady && quarterView === 'ring'
                                              ? `${Math.max(diag.taxThresholds.quarterVat.usedPct > 0 ? 4 : 0, Math.min(100, diag.taxThresholds.quarterVat.usedPct))}%`
                                              : '0%',
                                            height: '100%',
                                            borderRadius: 999,
                                            background: diag.taxThresholds.quarterVat.status === 'danger' ? V11.coralDeep : V11.greenGrad,
                                          },
                                        }),
                                      }),
                                      jsx('span', { className: 'ql-num', style: { fontSize: 12.5, color: V11.body, fontWeight: 650 }, children: `剩余免征空间 ¥${diag.taxThresholds.quarterVat.remainingYuan}` }),
                                      jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: `普票/未开票 ¥${diag.taxThresholds.quarterVat.ordinarySalesYuan} · 专票 ¥${diag.taxThresholds.quarterVat.specialSalesYuan}` }),
                                    ],
                                  }),
                                ],
                              }, 'stage-ring'),
                              // 视图 B：月度柱状拆解（三列柱体自底线错峰生长 + 柔光选中态）
                              jsx('div', {
                                className: quarterView === 'bars' ? 'ql-morph-layer is-active' : 'ql-morph-layer is-hidden-down',
                                'data-qianlai-quarter-bars': 'true',
                                style: {
                                  display: 'flex',
                                  flexDirection: 'column',
                                  justifyContent: 'space-between',
                                  gap: 3,
                                },
                                children: [
                                  jsx('div', {
                                    style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, alignItems: 'end', height: 76 },
                                    children: vatMonths.map((pt, idx) => {
                                      const isSel = activeBar?.month === pt.month
                                      const barHeightPct = Math.max(pt.pctOfMax > 0 ? 16 : 0, pt.pctOfMax)
                                      return jsx('button', {
                                        type: 'button',
                                        onMouseEnter: () => setSelectedBarMonth(pt.month),
                                        onClick: () => setSelectedBarMonth(pt.month),
                                        style: {
                                          border: `1px solid ${isSel ? V11.greenBorder : 'transparent'}`,
                                          borderRadius: 9,
                                          background: isSel ? V11.greenTint : 'transparent',
                                          padding: '3px 4px',
                                          display: 'grid',
                                          justifyItems: 'center',
                                          gap: 2,
                                          cursor: 'pointer',
                                          font: 'inherit',
                                          transition: 'background-color 200ms ease, border-color 200ms ease',
                                        },
                                        children: [
                                          jsx('span', { className: 'ql-num', style: { fontSize: 11.5, color: V11.ink, fontWeight: 750 }, children: `¥${pt.amountYuan.replace(/\.00$/, '')}` }),
                                          jsx('div', {
                                            style: { width: 34, height: 34, borderRadius: 6, background: V11.lineSoft, display: 'flex', alignItems: 'flex-end', overflow: 'hidden' },
                                            children: jsx('div', {
                                              className: 'ql-bar-grow',
                                              style: {
                                                width: '100%',
                                                height: `${barHeightPct}%`,
                                                transform: quarterView === 'bars' ? 'scaleY(1)' : 'scaleY(0)',
                                                transitionDelay: quarterView === 'bars' ? `${60 + idx * 65}ms` : '0ms',
                                                background: isSel ? V11.greenDeep : V11.green,
                                                borderRadius: 6,
                                              },
                                            }),
                                          }),
                                          jsx('span', { style: { fontSize: 11.5, fontWeight: 700, color: isSel ? V11.ink : V11.muted }, children: pt.label }),
                                        ],
                                      }, pt.month)
                                    }),
                                  }),
                                  activeBar ? jsx('span', {
                                    className: 'ql-num',
                                    style: { fontSize: 11.5, color: V11.body, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                                    children: `${activeBar.label}计税销售额 ¥${activeBar.amountYuan}（悬停或点击柱子切换月份）`,
                                  }) : null,
                                ],
                              }, 'stage-bars'),
                            ],
                          }),
                          jsx('p', { style: { margin: 0, fontSize: 11.5, color: V11.muted, lineHeight: 1.35 }, children: diag.taxThresholds.quarterVat.ruleNote }),
                        ],
                      }),

                      // 2) 500 万红线（紧凑进度环 + 水平进度轨）
                      jsx('div', {
                        'data-qianlai-500w-card': 'true',
                        className: 'ql-brief-card-hover',
                        style: {
                          padding: '10px 15px',
                          borderRadius: 15,
                          background: V11.white,
                          border: `1px solid ${V11.hairline}`,
                          boxShadow: V11_PORCELAIN_TILE_SHADOW,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 14,
                          flexShrink: 0,
                        },
                        children: [
                          renderGaugeRingSvg(
                            jsx,
                            gaugeReady ? diag.taxThresholds.rolling12m500w.usedPct : 0,
                            diag.taxThresholds.rolling12m500w.status,
                            `${diag.taxThresholds.rolling12m500w.usedPct}%`,
                            70,
                          ),
                          jsx('div', {
                            style: { display: 'grid', gap: 3, flex: 1, minWidth: 0 },
                            children: [
                              jsx('strong', { style: { fontSize: 14, fontWeight: 800, color: V11.ink }, children: '近 12 个月 500 万一般纳税人红线' }),
                              renderAnimatedStrong(
                                `累计 ¥${diag.taxThresholds.rolling12m500w.usedYuan} / ¥5,000,000.00`,
                                'ql-num',
                                { fontSize: 15, fontWeight: 750, color: V11.body },
                                'rolling-500w',
                              ),
                              jsx('div', {
                                style: { height: 6, borderRadius: 999, background: V11.paper, border: `1px solid ${V11.hairline}`, overflow: 'hidden' },
                                children: jsx('div', {
                                  className: 'ql-progress-fill',
                                  style: {
                                    width: gaugeReady
                                      ? `${Math.max(diag.taxThresholds.rolling12m500w.usedPct > 0 ? 4 : 0, Math.min(100, diag.taxThresholds.rolling12m500w.usedPct))}%`
                                      : '0%',
                                    height: '100%',
                                    borderRadius: 999,
                                    background: diag.taxThresholds.rolling12m500w.status === 'danger' ? V11.coralDeep : V11.blueGrad,
                                  },
                                }),
                              }),
                              jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: `${diag.taxThresholds.rolling12m500w.statusLabel}（窗口 ${diag.taxThresholds.rolling12m500w.windowLabel}）` }),
                            ],
                          }),
                        ],
                      }),

                      // 3) 法定减免测算（钱来绿白瓷焦点卡 · 紧凑高密度行项，小屏下严格自顶排布绝不挤压重叠标题）
                      diag.taxSavings.hasAnyItem ? jsx('div', {
                        'data-qianlai-tax-savings': 'true',
                        style: {
                          padding: '10px 15px',
                          borderRadius: 15,
                          background: 'linear-gradient(135deg, #EEF4E7 0%, #FFFFFF 82%)',
                          border: `1px solid ${V11.greenBorder}`,
                          borderLeft: `3.5px solid ${V11.greenDeep}`,
                          boxShadow: V11_PORCELAIN_TILE_SHADOW,
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'flex-start',
                          gap: 6,
                          flex: '1 1 auto',
                          minHeight: 0,
                          overflow: 'hidden',
                        },
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', flexShrink: 0 },
                            children: [
                              jsx('strong', { style: { fontSize: 14.5, fontWeight: 800, color: V11.ink }, children: '法定减免参考测算' }),
                              renderAnimatedStrong(
                                `预计省税 ¥${diag.taxSavings.totalEstimatedYuan}`,
                                'ql-num',
                                { fontSize: 18.5, fontWeight: 800, color: V11.ink },
                                'tax-savings-total',
                              ),
                            ],
                          }),
                          jsx('div', {
                            style: { display: 'flex', flexDirection: 'column', gap: 5, flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingRight: 1 },
                            children: diag.taxSavings.items.map(item => jsx('div', {
                              style: {
                                padding: '6px 10px',
                                borderRadius: 10,
                                background: item.muted ? V11.paper : V11.white,
                                border: `1px solid ${V11.hairline}`,
                                display: 'grid',
                                gap: 1,
                                flexShrink: 0,
                              },
                              children: [
                                jsx('div', {
                                  style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 13 },
                                  children: [
                                    jsx('span', { style: { fontWeight: 700, color: item.muted ? V11.muted : V11.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }, children: item.title }),
                                    jsx('strong', {
                                      className: 'ql-num',
                                      style: { fontSize: 13.5, color: item.muted ? V11.muted : V11.ink, whiteSpace: 'nowrap', flexShrink: 0 },
                                      children: item.savedYuan === '免征资格' ? item.savedYuan : `¥${item.savedYuan}`,
                                    }),
                                  ],
                                }),
                                jsx('span', {
                                  title: item.basis,
                                  style: { fontSize: 11.5, color: V11.muted, lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                                  children: item.basis,
                                }),
                              ],
                            }, item.id)),
                          }),
                        ],
                      }) : null,
                    ],
                  }),
                ],
              }),
            ],
          }),
        })

        // ==================== 第 3 页：03 税务预警（全高撑满 + 3 条等高防线卡 + 风险项一键回对话核对） ====================
        const warnDefenseCount = diag.riskDefenses.items.filter(d => d.tone === 'warn' || d.tone === 'danger').length
        slides.push({
          id: 'defense',
          label: '03 税务预警',
          render: () => jsx('section', {
            'aria-label': '税务情况预警',
            'data-qianlai-briefing-slide': 'defense',
            style: sectionCardStyle,
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', flexShrink: 0 },
                children: [
                  jsx('div', {
                    style: { display: 'inline-flex', alignItems: 'center', gap: 9 },
                    children: [
                      jsx('span', {
                        'aria-hidden': true,
                        style: { width: 26, height: 26, borderRadius: 8, background: V11.ink, color: V11.green, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800 },
                        children: '03',
                      }),
                      jsx('h4', { style: { margin: 0, fontSize: 17.5, fontWeight: 800, color: V11.ink }, children: '税务情况预警' }),
                    ],
                  }),
                  jsx('span', {
                    style: { ...v11BadgeStyle(warnDefenseCount > 0 ? 'attention' : 'done'), fontSize: 13, padding: '4px 12px', borderRadius: 999 },
                    children: warnDefenseCount > 0 ? `${warnDefenseCount} 条防线需重点关注` : '3 条核心防线均正常',
                  }),
                ],
              }),
              jsx('div', {
                style: {
                  display: 'grid',
                  gridTemplateColumns: 'minmax(265px, 310px) 1fr',
                  gap: 16,
                  flex: '1 1 auto',
                  minHeight: 0,
                  alignItems: 'stretch',
                },
                children: [
                  // 左侧深墨高定属地税务卡（全高铺满）
                  jsx('div', {
                    style: {
                      padding: '24px 22px',
                      borderRadius: 16,
                      background: V11.ink,
                      color: V11.white,
                      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 14px 30px -16px rgba(26, 28, 26, 0.35)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 18,
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'grid', gap: 10 },
                        children: [
                          jsx('span', { style: { fontSize: 13, color: V11.green, fontWeight: 750, letterSpacing: '0.02em' }, children: '主管税务信息（属地）' }),
                          jsx('strong', { style: { fontSize: 17, lineHeight: 1.55, color: V11.white, overflowWrap: 'break-word' }, children: diag.riskDefenses.taxAuthority }),
                          jsx('div', {
                            style: {
                              marginTop: 6,
                              padding: '10px 13px',
                              borderRadius: 12,
                              background: 'rgba(255, 255, 255, 0.08)',
                              border: '1px solid rgba(154, 227, 109, 0.25)',
                              display: 'grid',
                              gap: 4,
                            },
                            children: [
                              jsx('span', { style: { fontSize: 12, color: V11.disabled }, children: '本期防线核验总览' }),
                              jsx('strong', {
                                style: { fontSize: 15.5, color: warnDefenseCount > 0 ? V11.coral : V11.green },
                                children: warnDefenseCount > 0
                                  ? `${warnDefenseCount} 项待核 · ${diag.riskDefenses.items.length - warnDefenseCount} 项正常`
                                  : `全部 ${diag.riskDefenses.items.length} 项防线状态正常`,
                              }),
                            ],
                          }),
                        ],
                      }),
                      jsx('div', {
                        style: { display: 'grid', gap: 8, fontSize: 14, color: V11.disabled, paddingTop: 14, borderTop: '1px solid rgba(255, 255, 255, 0.12)' },
                        children: [
                          jsx('span', { children: `纳税人身份：${diag.riskDefenses.taxpayerIdentity}` }),
                          jsx('span', { children: `咨询热线：${diag.riskDefenses.hotline}` }),
                          jsx('span', { className: 'ql-num', children: `核验日期：${diag.riskDefenses.snapshotDate}` }),
                        ],
                      }),
                    ],
                  }),
                  // 右侧 3 条等高舒展白瓷防线卡（风险项支持一键回左对话核对）
                  jsx('div', {
                    style: { display: 'grid', gridTemplateRows: `repeat(${Math.max(1, diag.riskDefenses.items.length)}, minmax(0, 1fr))`, gap: 12, minHeight: 0 },
                    children: diag.riskDefenses.items.map(def => {
                      const defAction = resolveDefenseAction(def, effectiveBriefing.periodKey)
                      const isWarn = def.tone === 'warn' || def.tone === 'danger'
                      return jsx('div', {
                        className: 'ql-brief-card-hover',
                        style: {
                          padding: '18px 20px',
                          borderRadius: 15,
                          background: isWarn ? 'linear-gradient(135deg, #FDECE7 0%, #FFFFFF 64%)' : V11.white,
                          border: `1px solid ${isWarn ? V11.coralBorder : V11.hairline}`,
                          borderLeft: `3.5px solid ${isWarn ? V11.coralDeep : V11.greenDeep}`,
                          boxShadow: V11_PORCELAIN_TILE_SHADOW,
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'center',
                          gap: 9,
                        },
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                            children: [
                              jsx('strong', { style: { fontSize: 16, fontWeight: 800, color: V11.ink }, children: def.title }),
                              jsx('div', {
                                style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                                children: [
                                  jsx('span', { style: { ...v11BadgeStyle(defenseBadgeTone(def.tone)), fontSize: 13, padding: '4px 12px', borderRadius: 999 }, children: def.statusLabel }),
                                  canActInChat && defAction ? jsx('button', {
                                    type: 'button',
                                    className: 'ql-btn-primary',
                                    'data-qianlai-defense-action': def.id,
                                    onClick: () => triggerChatAction(defAction.prompt, defAction.label),
                                    style: { ...V11_PRIMARY_BUTTON, padding: '5px 13px', fontSize: 12.5 },
                                    children: defAction.label,
                                  }) : null,
                                ],
                              }),
                            ],
                          }),
                          jsx('span', { style: { fontSize: 14.5, color: V11.body, lineHeight: 1.65 }, children: def.detail }),
                        ],
                      }, def.id)
                    }),
                  }),
                ],
              }),
            ],
          }),
        })
      }

      // ==================== 第 4 页：04 张姐日常工作清单（1221 双栏铺满 + 每条待处理一键去对话办理） ====================
      const checklistItems = diag?.checklist.items ?? []
      const pendingChecklist = checklistItems.filter(it => it.status !== 'completed')
      const progressPct = effectiveBriefing.workDone.totalSteps > 0
        ? Math.round((effectiveBriefing.workDone.completedSteps / effectiveBriefing.workDone.totalSteps) * 100)
        : 0

      slides.push({
        id: 'checklist',
        label: diag ? '04 工作清单' : '02 工作清单',
        render: () => jsx('section', {
          'aria-label': '张姐日常工作清单',
          'data-qianlai-briefing-slide': 'checklist',
          style: sectionCardStyle,
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', flexShrink: 0 },
              children: [
                jsx('div', {
                  style: { display: 'inline-flex', alignItems: 'center', gap: 9 },
                  children: [
                    jsx('span', {
                      'aria-hidden': true,
                      style: { width: 26, height: 26, borderRadius: 8, background: V11.ink, color: V11.green, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800 },
                      children: diag ? '04' : '02',
                    }),
                    jsx('h4', { style: { margin: 0, fontSize: 17.5, fontWeight: 800, color: V11.ink }, children: '张姐日常工作清单' }),
                  ],
                }),
                jsx('div', {
                  style: { display: 'inline-flex', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle('done'), fontSize: 13, padding: '4px 12px', borderRadius: 999 }, children: `已记 ${effectiveBriefing.workDone.voucherCount} 张凭证` }),
                    jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle('neutral'), fontSize: 13, padding: '4px 12px', borderRadius: 999 }, children: `归档 ${effectiveBriefing.workDone.materialCount} 份材料` }),
                    jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle(effectiveBriefing.workDone.periodClosed ? 'done' : 'blue'), fontSize: 13, padding: '4px 12px', borderRadius: 999 }, children: effectiveBriefing.workDone.periodClosed ? '已结账锁月' : `月度进度 ${effectiveBriefing.workDone.completedSteps}/${effectiveBriefing.workDone.totalSteps}` }),
                  ],
                }),
              ],
            }),
            // 左右双栏全高铺满：左「本期巡航进度与已完结摘要」+ 右「当前待处理清单（点一下回左对话办理）」
            jsx('div', {
              style: {
                display: 'grid',
                gridTemplateColumns: 'minmax(280px, 0.86fr) 1.34fr',
                gap: 16,
                flex: '1 1 auto',
                minHeight: 0,
                alignItems: 'stretch',
              },
              children: [
                // 左栏：张姐自动巡航状态与本期进度
                jsx('div', {
                  style: {
                    padding: '20px 20px',
                    borderRadius: 16,
                    background: 'linear-gradient(155deg, #EEF4E7 0%, #FFFFFF 60%)',
                    border: `1px solid ${V11.greenBorder}`,
                    boxShadow: V11_PORCELAIN_TILE_SHADOW,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 16,
                  },
                  children: [
                    jsx('div', {
                      style: { display: 'grid', gap: 14 },
                      children: [
                        jsx('div', {
                          style: { display: 'inline-flex', alignItems: 'center', gap: 8 },
                          children: [
                            jsx('span', { className: 'ql-live-dot', 'aria-hidden': true, style: { width: 9, height: 9, borderRadius: '50%', background: V11.greenDeep, flexShrink: 0 } }),
                            jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: '张姐本机巡航与进度' }),
                          ],
                        }),
                        jsx('div', {
                          style: {
                            padding: '14px 16px',
                            borderRadius: 13,
                            background: V11.white,
                            border: `1px solid ${V11.hairline}`,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 14,
                          },
                          children: [
                            renderGaugeRingSvg(jsx, gaugeReady ? progressPct : 0, effectiveBriefing.workDone.periodClosed ? 'safe' : 'safe', `${effectiveBriefing.workDone.completedSteps}/${effectiveBriefing.workDone.totalSteps}`, 82),
                            jsx('div', {
                              style: { display: 'grid', gap: 4 },
                              children: [
                                jsx('strong', { style: { fontSize: 15, color: V11.ink }, children: effectiveBriefing.workDone.periodClosed ? '本期已结账归档' : `还有 ${pendingChecklist.length} 项待您配合` }),
                                jsx('span', { style: { fontSize: 12.5, color: V11.muted, lineHeight: 1.5 }, children: '点右侧任意待处理项，张姐会自动关窗并在左对话直接递给您办完。' }),
                              ],
                            }),
                          ],
                        }),
                        jsx('ul', {
                          style: { margin: 0, paddingLeft: 18, display: 'grid', gap: 8, fontSize: 14, color: V11.body, lineHeight: 1.6 },
                          children: effectiveBriefing.workDone.bullets.map((b, i) => jsx('li', { children: b }, `wd-${i}`)),
                        }),
                      ],
                    }),
                    jsx('p', {
                      style: { margin: 0, fontSize: 12, color: V11.muted, lineHeight: 1.55, paddingTop: 10, borderTop: `1px solid ${V11.hairline}` },
                      children: effectiveBriefing.boundaryNote,
                    }),
                  ],
                }),

                // 右栏：待处理与已办清单（每条待处理配清晰「去对话处理 ›」按钮）
                jsx('div', {
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 11,
                    minHeight: 0,
                  },
                  children: [
                    jsx('div', {
                      style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                      children: [
                        jsx('strong', {
                          style: { fontSize: 15, fontWeight: 800, color: V11.ink },
                          children: pendingChecklist.length > 0
                            ? `当前需您处理（${pendingChecklist.length} 项）· 点一下直接去对话办`
                            : '当前待办与已办记录',
                        }),
                        canActInChat && pendingChecklist.length > 1 ? jsx('button', {
                          type: 'button',
                          className: 'ql-btn-primary',
                          'data-qianlai-checklist-walkthrough': 'true',
                          onClick: () => triggerChatAction(
                            `请按优先级把 ${effectiveBriefing.periodKey} 汇报清单里的 ${pendingChecklist.length} 项待处理事项逐一递给我处理（先从最紧急的一项开始）。`,
                            '让张姐逐项带办',
                          ),
                          style: { ...V11_PRIMARY_BUTTON, padding: '6px 14px', fontSize: 13 },
                          children: '让张姐逐项带办 ›',
                        }) : null,
                      ],
                    }),
                    checklistItems.length > 0
                      ? jsx('div', {
                          style: { display: 'flex', flexDirection: 'column', gap: 10, flex: '1 1 auto', minHeight: 0, overflowY: 'auto', paddingRight: 2 },
                          children: checklistItems.map(item => {
                            const act = resolveChecklistAction(item, effectiveBriefing.periodKey)
                            const isPending = item.status !== 'completed'
                            return jsx('div', {
                              'data-qianlai-checklist-status': item.status,
                              className: isPending ? 'ql-brief-card-hover' : undefined,
                              style: {
                                padding: '13px 16px',
                                borderRadius: 14,
                                background: V11.white,
                                border: `1px solid ${isPending && item.urgent ? V11.coralBorder : V11.hairline}`,
                                borderLeft: `3.5px solid ${item.status === 'completed' ? V11.greenDeep : item.urgent ? V11.coralDeep : V11.blueDeep}`,
                                boxShadow: V11_PORCELAIN_TILE_SHADOW,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 12,
                                flexWrap: 'wrap',
                                flexShrink: 0,
                              },
                              children: [
                                jsx('div', {
                                  style: { display: 'grid', gap: 5, flex: '1 1 260px', minWidth: 0 },
                                  children: [
                                    jsx('div', {
                                      style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                                      children: [
                                        jsx('span', { style: { width: 8, height: 8, borderRadius: '50%', background: v11DotColor(checklistBadgeTone(item.status)), flexShrink: 0 } }),
                                        jsx('strong', { style: { fontSize: 15, color: V11.ink }, children: item.title }),
                                        jsx('span', { style: { ...v11BadgeStyle(checklistBadgeTone(item.status)), fontSize: 12, padding: '2px 9px', borderRadius: 999 }, children: item.statusLabel }),
                                      ],
                                    }),
                                    jsx('span', { style: { fontSize: 13.5, color: V11.muted, paddingLeft: 16, lineHeight: 1.55 }, children: item.detail }),
                                  ],
                                }),
                                canActInChat && act ? jsx('button', {
                                  type: 'button',
                                  className: 'ql-btn-primary',
                                  'data-qianlai-checklist-action': item.id,
                                  onClick: () => triggerChatAction(act.prompt, act.label),
                                  style: { ...V11_PRIMARY_BUTTON, padding: '8px 15px', fontSize: 13, flexShrink: 0 },
                                  children: act.label,
                                }) : null,
                              ],
                            }, item.id)
                          }),
                        })
                      : jsx('div', {
                          style: {
                            padding: '28px 20px',
                            borderRadius: 14,
                            background: V11.paper,
                            border: `1px solid ${V11.hairline}`,
                            textAlign: 'center',
                            display: 'grid',
                            gap: 6,
                          },
                          children: [
                            jsx('strong', { style: { fontSize: 16, color: V11.ink }, children: '✓ 当前暂无阻塞待办，账务与报税进度正常。' }),
                            jsx('span', { style: { fontSize: 13, color: V11.muted }, children: '有新发票、流水或工资表时直接发进左侧对话即可。' }),
                          ],
                        }),
                  ],
                }),
              ],
            }),
          ],
        }),
      })

      const currentSlide = slides[safePage] ?? slides[0]!
      return { slides, currentSlide }
    }

    const renderRhythmTab = () => {
      if (!rhythm) {
        return jsx('div', {
          style: { padding: '36px 16px', textAlign: 'center', fontSize: 15, color: V11.muted },
          children: '当前暂无全年法定节奏数据。',
        })
      }

      const visibleTiers = onlyNeedMe
        ? rhythm.tiers.filter(t => t.key !== 'auto')
        : rhythm.tiers

      const allRows = rhythm.tiers.flatMap(t => t.rows)
      const dueThisMonth = allRows.filter(row => {
        const cell = row.cells[rhythm.currentMonth - 1]
        return row.needMe && cell && (cell.state === 'overdue' || cell.state === 'due-now')
      })
      const nextMonth = rhythm.currentMonth === 12 ? 1 : rhythm.currentMonth + 1
      const nextQuarterWindowText = [1, 4, 7, 10].includes(nextMonth)
        ? `${nextMonth} 月为季度大征期（增值税季报 + 企业所得税预缴 + 工资个税）`
        : `${nextMonth} 月为例行月报窗口（主要关注工资个税与银行流水同步）`

      const cellStyle = (cell: RhythmCell, isCurr: boolean) => {
        const base = {
          width: '100%',
          minHeight: 30,
          borderRadius: 8,
          border: '1px solid transparent',
          font: 'inherit',
          fontSize: isCurr ? 12.5 : 11.5,
          fontWeight: 700,
          cursor: cell.state === 'before-start' ? 'default' : 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '2px 5px',
          whiteSpace: 'nowrap' as const,
        }
        if (cell.state === 'done-receipt') return { ...base, background: V11.greenTint, color: V11.ink }
        if (cell.state === 'done-auto') return { ...base, background: V11.greenTint, color: V11.body }
        if (cell.state === 'overdue') return { ...base, background: V11.coralTint, color: V11.ink, borderColor: V11.coral, fontWeight: 750 }
        if (cell.state === 'due-now') return { ...base, background: V11.blueTint, color: V11.ink, borderColor: V11.blue, fontWeight: 750 }
        if (cell.state === 'planned') return { ...base, background: isCurr ? V11.greenTint : V11.paper, color: V11.body, fontWeight: 600 }
        if (cell.state === 'before-start') return { ...base, background: V11.paper, color: V11.disabled, fontWeight: 500 }
        return { ...base, background: 'transparent', color: V11.tagGray, fontWeight: 500 }
      }

      const tierBg = (key: 'redline' | 'coop' | 'auto') =>
        key === 'redline' ? V11.coralTint : key === 'coop' ? V11.paper : V11.greenTint

      return jsx('div', {
        'data-qianlai-rhythm-tab': 'true',
        className: selectedCell ? 'ql-rhythm-stage is-receded' : 'ql-rhythm-stage',
        style: { display: 'flex', flexDirection: 'column', gap: 11, flex: '1 1 auto', minHeight: 0 },
        children: [
          // 顶部直白大字摘要：本月重点（可点芯片直达处理）+ 下月预告
          jsx('div', {
            style: {
              ...V11_SURFACE_CARD,
              border: `1px solid ${V11.hairline}`,
              borderLeft: `3.5px solid ${V11.greenDeep}`,
              boxShadow: V11_PORCELAIN_TILE_SHADOW,
              padding: '13px 18px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 14,
              flexShrink: 0,
            },
            children: [
              jsx('div', {
                style: { display: 'grid', gap: 6 },
                children: [
                  jsx('span', { style: { fontSize: 12.5, fontWeight: 700, color: V11.muted }, children: `本月（${rhythm.currentMonth} 月）重点关注 · 点任意项去对话办` }),
                  dueThisMonth.length > 0
                    ? jsx('div', {
                        style: { display: 'flex', flexWrap: 'wrap', gap: 6 },
                        children: dueThisMonth.map(row => {
                          const c = row.cells[rhythm.currentMonth - 1]!
                          const isOverdue = c.state === 'overdue'
                          return jsx('button', {
                            type: 'button',
                            className: 'ql-rhythm-cell-btn',
                            onClick: () => setSelectedCell({ rowName: row.name, rowId: row.id, cell: c }),
                            style: {
                              padding: '4px 11px',
                              borderRadius: 999,
                              border: `1px solid ${isOverdue ? V11.coralBorder : V11.blueBorder}`,
                              background: isOverdue ? V11.coralTint : V11.blueTint,
                              color: V11.ink,
                              font: 'inherit',
                              fontSize: 13,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                            },
                            children: [
                              jsx('span', { style: { width: 6, height: 6, borderRadius: '50%', background: isOverdue ? V11.coralDeep : V11.blueDeep } }),
                              `${row.name}（${rhythmCellShortTag(c)}）`,
                            ],
                          }, `focus-${row.id}`)
                        }),
                      })
                    : jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: '本月暂无待办红线事项，其余由张姐托管。' }),
                ],
              }),
              jsx('div', {
                style: { display: 'grid', gap: 4, alignContent: 'center' },
                children: [
                  jsx('span', { style: { fontSize: 12.5, fontWeight: 750, color: V11.muted }, children: '下月节奏预告' }),
                  jsx('strong', { style: { fontSize: 14.5, fontWeight: 700, color: V11.body, lineHeight: 1.45 }, children: nextQuarterWindowText }),
                ],
              }),
            ],
          }),

          // 清晰中文状态图例 + 大号「只看需我出面」按钮 + 年份标
          jsx('div', {
            style: {
              padding: '10px 16px',
              borderRadius: 14,
              background: V11.white,
              border: `1px solid ${V11.hairline}`,
              boxShadow: V11_PORCELAIN_TILE_SHADOW,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              flexShrink: 0,
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5 },
                children: [
                  jsx('span', { style: v11BadgeStyle('done'), children: '已办 / 托管✓' }),
                  jsx('span', { style: v11BadgeStyle('attention'), children: '待补（超期未见回执）' }),
                  jsx('span', { style: v11BadgeStyle('blue'), children: '待上传 / 本月核（点格去对话办）' }),
                  jsx('span', { style: v11BadgeStyle('neutral'), children: '— 起账前 · 不报 无需申报' }),
                ],
              }),
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
                children: [
                  jsx('button', {
                    type: 'button',
                    className: onlyNeedMe ? 'ql-btn-ink' : 'ql-porcelain-btn',
                    'data-qianlai-rhythm-need-me': 'true',
                    'aria-pressed': onlyNeedMe,
                    onClick: () => setOnlyNeedMe(prev => !prev),
                    style: onlyNeedMe
                      ? { ...V11_INK_BUTTON, padding: '6px 15px', fontSize: 13 }
                      : { ...V11_GHOST_BUTTON, padding: '6px 15px', fontSize: 13, border: `1px solid ${V11.hairline}`, boxShadow: V11_PORCELAIN_BTN_SHADOW },
                    children: onlyNeedMe ? '✓ 只看需我出面' : '只看需我出面',
                  }),
                  jsx('span', {
                    className: 'ql-num',
                    style: { ...v11BadgeStyle('neutral'), fontSize: 13, padding: '5px 12px', fontWeight: 650, borderRadius: 999 },
                    children: `${rhythm.year} 年 · 动态办税日历`,
                  }),
                ],
              }),
            ],
          }),

          // 三梯队 12 月直白中文矩阵（独立撑满容器，详情弹居中浮层绝不撑破或截断底边）
          jsx('div', {
            style: {
              borderRadius: 16,
              border: `1px solid ${V11.hairline}`,
              background: V11.white,
              boxShadow: V11_PORCELAIN_SHADOW,
              overflow: 'auto',
              flex: '1 1 auto',
              minHeight: 0,
            },
            children: jsx('table', {
              style: { width: '100%', minWidth: 820, borderCollapse: 'collapse', fontSize: 13, userSelect: 'none' },
              children: [
                jsx('thead', {
                  children: jsx('tr', {
                    style: { borderBottom: `1px solid ${V11.line}`, background: V11.paper, position: 'sticky', top: 0, zIndex: 2 },
                    children: [
                      jsx('th', { style: { textAlign: 'left', padding: '11px 14px', fontSize: 13.5, fontWeight: 750, color: V11.ink, minWidth: 220 }, children: '财税事项（点任意格查看或办理）' }),
                      ...Array.from({ length: 12 }, (_, idx) => {
                        const m = idx + 1
                        const isCurr = m === rhythm.currentMonth
                        const isColHot = hoveredRhythm?.month === m
                        return jsx('th', {
                          className: 'ql-num',
                          style: {
                            padding: '10px 4px',
                            textAlign: 'center',
                            fontSize: isCurr ? 13.5 : 12.5,
                            fontWeight: isCurr ? 800 : 650,
                            color: isCurr || isColHot ? V11.ink : V11.muted,
                            background: isCurr ? V11.greenTint : (isColHot ? V11.greenTint : V11.paper),
                            minWidth: isCurr ? 76 : 48,
                            transition: 'background-color 160ms ease, color 160ms ease',
                          },
                          children: isCurr ? `${m}月·今` : `${m}月`,
                        }, `mh-${m}`)
                      }),
                    ],
                  }),
                }),
                jsx('tbody', {
                  children: visibleTiers.flatMap((tier, tierIdx) => [
                    jsx('tr', {
                      style: { background: tierBg(tier.key), borderTop: `1px solid ${V11.lineSoft}` },
                      children: jsx('td', {
                        colSpan: 13,
                        style: { padding: '7px 14px', fontWeight: 800, color: V11.ink, fontSize: 13 },
                        children: `${String(tierIdx + 1).padStart(2, '0')} ${tier.title} · ${tier.subtitle}`,
                      }),
                    }, `tier-${tier.key}`),
                    ...tier.rows.map(row => {
                      const isRowHot = hoveredRhythm?.rowId === row.id
                      return jsx('tr', {
                        onMouseLeave: () => setHoveredRhythm(prev => (prev?.rowId === row.id ? null : prev)),
                        style: {
                          borderTop: `1px solid ${V11.lineSoft}`,
                          background: isRowHot ? 'rgba(238, 244, 231, 0.45)' : 'transparent',
                          transition: 'background-color 160ms ease',
                        },
                        children: [
                          jsx('td', {
                            style: { padding: '7px 14px', color: V11.ink },
                            children: jsx('div', {
                              style: { display: 'flex', alignItems: 'center', gap: 8 },
                              children: [
                                jsx('span', { style: { ...v11BadgeStyle('neutral'), fontSize: 11.5, padding: '2px 8px' }, children: row.freq }),
                                jsx('span', { style: { fontSize: 13.5, fontWeight: 700 }, children: row.name }),
                              ],
                            }),
                          }),
                          ...row.cells.map(cell => {
                            const isCurr = cell.month === rhythm.currentMonth
                            const isColHot = hoveredRhythm?.month === cell.month
                            const isSelected = selectedCell?.rowId === row.id && selectedCell.cell.month === cell.month
                            return jsx('td', {
                              style: {
                                padding: '5px 3px',
                                textAlign: 'center',
                                background: isCurr
                                  ? 'rgba(238, 244, 231, 0.72)'
                                  : isColHot
                                    ? 'rgba(238, 244, 231, 0.48)'
                                    : 'transparent',
                                transition: 'background-color 160ms ease',
                              },
                              children: jsx('button', {
                                type: 'button',
                                className: 'ql-rhythm-cell-btn',
                                'data-qianlai-rhythm-cell': `${row.id}-${cell.month}`,
                                disabled: cell.state === 'before-start',
                                title: `${row.name} · ${rhythm.year}年${cell.month}月：${cell.label}`,
                                onMouseEnter: () => setHoveredRhythm({ rowId: row.id, month: cell.month }),
                                onClick: () => setSelectedCell({ rowName: row.name, rowId: row.id, cell }),
                                style: {
                                  ...cellStyle(cell, isCurr),
                                  ...(isSelected ? { outline: `2px solid ${V11.ink}`, outlineOffset: 1 } : {}),
                                },
                                children: rhythmCellShortTag(cell),
                              }),
                            }, `${row.id}-${cell.month}`)
                          }),
                        ],
                      }, row.id)
                    }),
                  ]),
                }),
              ],
            }),
          }),
        ],
      })
    }

    const diagDeck = activeTab === 'diagnostics' && !loading && !error && !isRealEmpty && effectiveBriefing
      ? renderDiagnosticsPages()
      : null

    const selectedCellAction = selectedCell && rhythm
      ? resolveRhythmCellAction(selectedCell.rowName, rhythm.year, selectedCell.cell)
      : null

    return jsx('div', {
      role: 'dialog',
      'aria-modal': true,
      'aria-label': '张姐工作汇报',
      'data-qianlai-briefing-modal': 'true',
      className: 'ql-overlay-backdrop',
      onClick: (ev: { target: unknown; currentTarget: unknown }) => {
        if (ev.target === ev.currentTarget) onClose()
      },
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(20, 26, 20, 0.44)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px 16px',
        boxSizing: 'border-box',
      },
      children: jsx('div', {
        className: 'ql-overlay-card',
        style: {
          position: 'relative',
          width: 'min(1100px, calc(100vw - 28px))',
          height: 'min(800px, calc(100vh - 28px))',
          background: 'radial-gradient(ellipse 68% 32% at 10% 0%, rgba(154, 227, 109, 0.10) 0%, rgba(244, 245, 244, 0) 65%), #F4F5F4',
          border: `1px solid ${V11.hairline}`,
          borderRadius: 22,
          boxShadow: 'inset 0 1px 0 #FFFFFF, 0 28px 72px rgba(26, 28, 26, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: V11.ink,
          fontSize: 14,
        },
        children: [
          // 极简白瓷顶栏：官方纯黑 Logo + 2 个平级 Tab；右仅留 ✕
          jsx('header', {
            'data-qianlai-briefing-header': 'true',
            style: {
              padding: '13px 22px',
              background: V11.white,
              borderBottom: `1px solid ${V11.hairline}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              flexShrink: 0,
            },
            children: [
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
                children: [
                  jsx('div', {
                    style: { display: 'inline-flex', alignItems: 'center', gap: 10 },
                    children: [
                      qlBrandSymbol(jsx, 22),
                      jsx('strong', { style: { fontSize: 16.5, fontWeight: 800, color: '#000000', letterSpacing: '-0.02em' }, children: '张姐工作汇报' }),
                    ],
                  }),
                  // 物理弹簧滑动胶囊双 Tab（平滑滑动而非硬切背景）
                  jsx('div', {
                    role: 'tablist',
                    'aria-label': '汇报视图切换',
                    style: {
                      ...neutralSegWrap,
                      position: 'relative',
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 0,
                    },
                    children: [
                      jsx('span', {
                        'aria-hidden': true,
                        className: 'ql-seg-glider',
                        style: {
                          position: 'absolute',
                          top: 3,
                          bottom: 3,
                          left: 3,
                          width: 'calc(50% - 3px)',
                          borderRadius: 8,
                          background: V11.white,
                          boxShadow: V11_PORCELAIN_TAB_SHADOW,
                          transform: activeTab === 'rhythm' ? 'translateX(100%)' : 'translateX(0%)',
                          pointerEvents: 'none',
                        },
                      }, 'tab-glider'),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': activeTab === 'diagnostics',
                        'data-qianlai-briefing-tab': 'diagnostics',
                        onClick: () => {
                          setSelectedCell(null)
                          setActiveTab('diagnostics')
                        },
                        style: { ...neutralSegBtn(activeTab === 'diagnostics'), background: 'transparent', boxShadow: 'none', position: 'relative', zIndex: 1, transition: 'color 200ms ease' },
                        children: '本期财税诊断报告',
                      }),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': activeTab === 'rhythm',
                        'data-qianlai-briefing-tab': 'rhythm',
                        onClick: () => setActiveTab('rhythm'),
                        style: { ...neutralSegBtn(activeTab === 'rhythm'), background: 'transparent', boxShadow: 'none', position: 'relative', zIndex: 1, transition: 'color 200ms ease' },
                        children: '全年法定节奏',
                      }),
                    ],
                  }),
                  activeTab === 'diagnostics' && !demoPreview && !isRealEmpty ? jsx('div', {
                    role: 'tablist',
                    'aria-label': '汇报周期切换',
                    style: {
                      ...neutralSegWrap,
                      position: 'relative',
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 0,
                    },
                    children: [
                      jsx('span', {
                        'aria-hidden': true,
                        className: 'ql-seg-glider',
                        style: {
                          position: 'absolute',
                          top: 3,
                          bottom: 3,
                          left: 3,
                          width: 'calc(50% - 3px)',
                          borderRadius: 8,
                          background: V11.white,
                          boxShadow: V11_PORCELAIN_TAB_SHADOW,
                          transform: scope === 'week' ? 'translateX(100%)' : 'translateX(0%)',
                          pointerEvents: 'none',
                        },
                      }, 'scope-glider'),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': scope === 'month',
                        'data-qianlai-briefing-scope': 'month',
                        disabled: loading,
                        onClick: () => {
                          goToDiagPage(0)
                          onChangeScope('month')
                        },
                        style: { ...neutralSegBtn(scope === 'month'), background: 'transparent', boxShadow: 'none', position: 'relative', zIndex: 1, padding: '5px 13px', fontSize: 12.5, transition: 'color 200ms ease' },
                        children: '月度',
                      }),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': scope === 'week',
                        'data-qianlai-briefing-scope': 'week',
                        disabled: loading,
                        onClick: () => {
                          goToDiagPage(0)
                          onChangeScope('week')
                        },
                        style: { ...neutralSegBtn(scope === 'week'), background: 'transparent', boxShadow: 'none', position: 'relative', zIndex: 1, padding: '5px 13px', fontSize: 12.5, transition: 'color 200ms ease' },
                        children: '本周',
                      }),
                    ],
                  }) : null,
                ],
              }),
              jsx('button', {
                type: 'button',
                'aria-label': '关闭汇报',
                'data-qianlai-briefing-close': 'true',
                onClick: onClose,
                style: {
                  ...V11_GHOST_BUTTON,
                  width: 34,
                  height: 34,
                  padding: 0,
                  border: `1px solid ${V11.hairline}`,
                  boxShadow: V11_PORCELAIN_BTN_SHADOW,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 18,
                  lineHeight: 1,
                },
                children: '×',
              }),
            ],
          }),

          // 演示样例顶部常驻退出条
          demoPreview ? jsx('div', {
            'data-qianlai-briefing-demo-bar': 'true',
            style: {
              padding: '9px 22px',
              background: V11.greenTint,
              borderBottom: `1px solid ${V11.greenBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              fontSize: 13,
              flexShrink: 0,
            },
            children: [
              jsx('span', {
                style: { color: V11.ink, fontWeight: 700 },
                children: '● 当前为纯前端静态脱敏演示样例 · 绝不读取或写入您的正式账本',
              }),
              jsx('button', {
                type: 'button',
                'data-qianlai-briefing-exit-demo': 'true',
                onClick: () => {
                  setDemoPreview(false)
                  setDiagPage(0)
                  setSelectedCell(null)
                },
                style: {
                  ...V11_GHOST_BUTTON,
                  padding: '5px 14px',
                  fontSize: 12.5,
                  background: V11.white,
                  color: V11.ink,
                },
                children: '退出演示 · 返回真实状态',
              }),
            ],
          }) : null,

          // 顶部丝滑进度细光条（对齐 1221 .lr-scroll-bar）
          diagDeck ? jsx('div', {
            'aria-hidden': true,
            style: { height: 2.5, background: V11.lineSoft, flexShrink: 0, overflow: 'hidden' },
            children: jsx('div', {
              className: 'ql-progress-fill',
              style: {
                height: '100%',
                width: `${Math.round(((safePage + 1) / diagDeck.slides.length) * 100)}%`,
                background: V11.greenGrad,
              },
            }),
          }) : null,

          // 主体内容区（flex 全高撑满 + 方向感知平滑翻页过渡）
          jsx('div', {
            style: {
              flex: '1 1 auto',
              minHeight: 0,
              overflowY: 'auto',
              overflowX: 'hidden',
              padding: '12px 20px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            },
            children: loading && !effectiveBriefing
              ? jsx('div', { style: { margin: 'auto', padding: '54px 12px', textAlign: 'center', fontSize: 15, color: V11.muted }, children: '正在从本机账本核算确定性数据…' })
              : error && !demoPreview
                ? jsx('div', { style: { padding: '20px 16px', borderRadius: 14, background: V11.coralTint, border: `1px solid ${V11.coralBorder}`, color: V11.ink, fontSize: 14.5 }, children: error })
                : activeTab === 'rhythm'
                  ? jsx('div', {
                      className: 'ql-soft-fade',
                      style: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 },
                      children: renderRhythmTab(),
                    }, 'tab-rhythm-wrap')
                  : isRealEmpty
                    ? renderEmptyState()
                    : diagDeck
                      ? jsx('div', {
                          className: slideDir === 'prev' ? 'ql-brief-slide-prev' : 'ql-brief-slide-next',
                          style: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 },
                          children: diagDeck.currentSlide.render(),
                        }, `slide-${diagDeck.currentSlide.id}-${safePage}`)
                      : null,
          }),

          // Tab 1 底部翻页控制条（支持键盘 ←/→ 方向平滑翻页）
          diagDeck ? jsx('footer', {
            'data-qianlai-briefing-pager': 'true',
            style: {
              padding: '12px 22px',
              background: V11.white,
              borderTop: `1px solid ${V11.hairline}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              flexShrink: 0,
            },
            children: [
              jsx('button', {
                type: 'button',
                className: 'ql-porcelain-btn',
                'data-qianlai-briefing-prev': 'true',
                disabled: safePage === 0,
                onClick: () => goToDiagPage(safePage - 1),
                style: {
                  ...V11_GHOST_BUTTON,
                  padding: '8px 16px',
                  fontSize: 13.5,
                  fontWeight: 650,
                  border: `1px solid ${V11.hairline}`,
                  boxShadow: safePage === 0 ? 'none' : V11_PORCELAIN_BTN_SHADOW,
                  opacity: safePage === 0 ? 0.45 : 1,
                  cursor: safePage === 0 ? 'default' : 'pointer',
                },
                children: '← 上一页',
              }),
              jsx('div', {
                role: 'tablist',
                'aria-label': '简报翻页导航',
                style: {
                  ...neutralSegWrap,
                  position: 'relative',
                  display: 'inline-grid',
                  gridAutoFlow: 'column',
                  gridAutoColumns: '1fr',
                  gap: 0,
                },
                children: [
                  jsx('span', {
                    'aria-hidden': true,
                    className: 'ql-seg-glider',
                    style: {
                      position: 'absolute',
                      top: 3,
                      bottom: 3,
                      left: 3,
                      width: `calc((100% - 6px) / ${diagDeck.slides.length})`,
                      borderRadius: 8,
                      background: V11.white,
                      boxShadow: V11_PORCELAIN_TAB_SHADOW,
                      transform: `translateX(${safePage * 100}%)`,
                      pointerEvents: 'none',
                    },
                  }, 'pager-glider'),
                  ...diagDeck.slides.map((slide, idx) => {
                    const isCurr = idx === safePage
                    return jsx('button', {
                      type: 'button',
                      role: 'tab',
                      className: 'ql-pill-tab',
                      'aria-selected': isCurr,
                      'data-qianlai-briefing-page': String(idx),
                      onClick: () => goToDiagPage(idx),
                      style: {
                        ...neutralSegBtn(isCurr),
                        background: 'transparent',
                        boxShadow: 'none',
                        position: 'relative',
                        zIndex: 1,
                        padding: '6px 14px',
                        fontSize: 13,
                        fontWeight: 650,
                        whiteSpace: 'nowrap',
                        transition: 'color 200ms ease',
                      },
                      children: slide.label,
                    }, slide.id)
                  }),
                ],
              }),
              safePage < diagDeck.slides.length - 1
                ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    'data-qianlai-briefing-next': 'true',
                    onClick: () => goToDiagPage(safePage + 1),
                    style: {
                      ...V11_PRIMARY_BUTTON,
                      padding: '8px 18px',
                      fontSize: 13.5,
                      fontWeight: 700,
                    },
                    children: '下一页 →',
                  })
                : jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    'data-qianlai-briefing-goto-rhythm': 'true',
                    onClick: () => setActiveTab('rhythm'),
                    style: {
                      ...V11_PRIMARY_BUTTON,
                      padding: '8px 18px',
                      fontSize: 13.5,
                      fontWeight: 700,
                    },
                    children: '看全年法定节奏 →',
                  }),
            ],
          }) : null,

          // Tab 2 居中白瓷浮层详情卡（弹性景深弹出，绝不在表底撑破或截断）
          activeTab === 'rhythm' && selectedCell && rhythm ? jsx('div', {
            className: 'ql-overlay-backdrop',
            'data-qianlai-rhythm-overlay': 'true',
            onClick: (ev: { target: unknown; currentTarget: unknown }) => {
              if (ev.target === ev.currentTarget) setSelectedCell(null)
            },
            style: {
              position: 'absolute',
              inset: 0,
              zIndex: 30,
              background: 'rgba(26, 28, 26, 0.24)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 24,
            },
            children: jsx('div', {
              className: 'ql-overlay-card',
              'data-qianlai-rhythm-detail': 'true',
              style: {
                width: 'min(520px, 94%)',
                background: V11.white,
                border: `1px solid ${V11.hairline}`,
                borderLeft: `4px solid ${selectedCell.cell.state === 'overdue' ? V11.coralDeep : selectedCell.cell.state === 'due-now' ? V11.blueDeep : V11.greenDeep}`,
                borderRadius: 18,
                padding: '22px 24px',
                boxShadow: 'inset 0 1px 0 #FFFFFF, 0 24px 60px rgba(26, 28, 26, 0.24)',
                display: 'grid',
                gap: 14,
              },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
                  children: [
                    jsx('div', {
                      style: { display: 'grid', gap: 6 },
                      children: [
                        jsx('div', {
                          style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                          children: [
                            jsx('span', {
                              style: {
                                ...v11BadgeStyle(
                                  selectedCell.cell.state === 'overdue' ? 'attention'
                                    : selectedCell.cell.state === 'due-now' ? 'blue'
                                      : (selectedCell.cell.state === 'done-receipt' || selectedCell.cell.state === 'done-auto') ? 'done'
                                        : 'neutral',
                                ),
                                borderRadius: 999,
                                fontSize: 12.5,
                              },
                              children: selectedCell.cell.label,
                            }),
                            jsx('span', { className: 'ql-num', style: { fontSize: 13, color: V11.muted, fontWeight: 650 }, children: `${rhythm.year}年${selectedCell.cell.month}月` }),
                          ],
                        }),
                        jsx('strong', { style: { fontSize: 17.5, fontWeight: 800, color: V11.ink }, children: selectedCell.rowName }),
                      ],
                    }),
                    jsx('button', {
                      type: 'button',
                      'aria-label': '关闭详情',
                      onClick: () => setSelectedCell(null),
                      style: {
                        ...V11_GHOST_BUTTON,
                        width: 30,
                        height: 30,
                        padding: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 17,
                      },
                      children: '×',
                    }),
                  ],
                }),
                jsx('p', {
                  style: { margin: 0, fontSize: 14.5, color: V11.body, lineHeight: 1.65, padding: '12px 14px', borderRadius: 12, background: V11.paper, border: `1px solid ${V11.hairline}` },
                  children: selectedCell.cell.detail,
                }),
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' },
                  children: [
                    jsx('button', {
                      type: 'button',
                      className: 'ql-porcelain-btn',
                      onClick: () => setSelectedCell(null),
                      style: { ...V11_GHOST_BUTTON, padding: '8px 16px', fontSize: 13.5, border: `1px solid ${V11.hairline}` },
                      children: selectedCellAction && canActInChat ? '先看日历' : '知道了',
                    }),
                    canActInChat && selectedCellAction ? jsx('button', {
                      type: 'button',
                      className: 'ql-btn-primary',
                      'data-qianlai-rhythm-action': 'true',
                      onClick: () => triggerChatAction(selectedCellAction.prompt, selectedCellAction.label),
                      style: { ...V11_PRIMARY_BUTTON, padding: '8px 18px', fontSize: 13.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 },
                      children: [qlIcon(jsx, 'chat', 14), selectedCellAction.label],
                    }) : null,
                  ],
                }),
              ],
            }),
          }) : null,
        ],
      }),
    })
  }
}
