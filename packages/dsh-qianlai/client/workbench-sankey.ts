/**
 * 钱来张姐 · 浅白汇报 60fps 动态流光桑基图（纯 SVG 多缕丝绸 + Canvas 流体尾迹，零外部图表库依赖）。
 * 100% 由本机真实账本驱动（绝无写死模拟假数据）：
 * - 空账期展示干净克制的无假数字引导态；
 * - 有真实凭证后按利润表层级自然展开 3 / 4 / 5 列动态流光，支持悬停亮路径与点击节点直接向张姐追问测算。
 */
import { V11, V11_PRIMARY_BUTTON, v11BadgeStyle } from './brand-v11.js'
import type {
  JsxFn,
  SankeyLinkData,
  SankeyNodeData,
  SankeyTone,
  WorkbenchSankeyModel,
} from './rpc-contracts.js'

interface TonePalette {
  readonly bar: string
  readonly c0: string
  readonly c1: string
  readonly stream: string
  readonly text: string
}

const LIGHT_TONES: Readonly<Record<SankeyTone, TonePalette>> = {
  income: { bar: '#2563EB', c0: '#3B82F6', c1: '#60A5FA', stream: '#1D4ED8', text: '#1D4ED8' },
  income2: { bar: '#3B82F6', c0: '#60A5FA', c1: '#6366F1', stream: '#2563EB', text: '#2563EB' },
  income3: { bar: '#6366F1', c0: '#818CF8', c1: '#8B5CF6', stream: '#4F46E5', text: '#4F46E5' },
  hub: { bar: '#232B24', c0: '#232B24', c1: '#232B24', stream: '#36A820', text: '#181B18' },
  profit: { bar: '#1FA637', c0: '#34C759', c1: '#6ED440', stream: '#15803D', text: '#1D7E2D' },
  net: { bar: '#36A820', c0: '#4ADE80', c1: '#7CE048', stream: '#15803D', text: '#1E7311' },
  cost: { bar: '#E54D4D', c0: '#F0605B', c1: '#F7817B', stream: '#DC2626', text: '#C53030' },
  costWarm: { bar: '#EA6B2C', c0: '#F48244', c1: '#FB9B54', stream: '#EA580C', text: '#C2410C' },
  costSoft: { bar: '#DB5478', c0: '#EB7090', c1: '#F488A5', stream: '#BE185D', text: '#B8325B' },
  amber: { bar: '#D9890A', c0: '#F59E0B', c1: '#FBBF24', stream: '#B45309', text: '#A86405' },
  muted: { bar: '#808F81', c0: '#98A699', c1: '#B0BCB1', stream: '#647467', text: '#606D61' },
}

const SVG_W = 1080
const SVG_H = 480
const BAR_W = 10

interface LayoutNode extends SankeyNodeData {
  readonly x: number
  readonly y: number
  readonly h: number
  readonly style: TonePalette
  outOffset: number
  inOffset: number
}

interface LayoutLink extends SankeyLinkData {
  readonly idx: number
  readonly x0: number
  readonly x1: number
  readonly cx0: number
  readonly cx1: number
  readonly y0t: number
  readonly y0b: number
  readonly y1t: number
  readonly y1b: number
  readonly avgH: number
  readonly style: TonePalette
  readonly stageCol: number
}

interface ComputedLayout {
  readonly colXs: readonly number[]
  readonly nodes: readonly LayoutNode[]
  readonly nodeMap: ReadonlyMap<string, LayoutNode>
  readonly links: readonly LayoutLink[]
}

function getColumnXs(colCount: number): number[] {
  if (colCount <= 3) return [168, 520, 862]
  if (colCount === 4) return [146, 392, 646, 898]
  return [146, 336, 530, 722, 898]
}

function layoutColumnYs(
  colNodes: readonly SankeyNodeData[],
  colIdx: number,
  colCount: number,
  pxPerVal: number,
  col2BottomY?: number,
): number[] {
  const heights = colNodes.map(n => Math.max(12, Math.round(n.valueCents * pxPerVal)))
  const count = colNodes.length
  if (count === 0) return []

  // 单节点枢纽列（总营收 / 总支出池）：居中收拢，形成大 S 弯
  if (count === 1) {
    const h = heights[0]!
    return [Math.max(66, Math.round((SVG_H - h) / 2 - 4))]
  }

  // 中间分叉列（2 个节点，如 毛利润/直接业务成本 或 营业利润/期间费用）：大幅拉开上下 Y 型分叉留白
  if (colIdx > 0 && colIdx < colCount - 1 && count === 2) {
    const h0 = heights[0]!
    const h1 = heights[1]!
    const topY = 66
    // 五列模式的第 4 列（营业利润 / 期间费用）：根据第 3 列底部「直接业务成本」的实际位置动态稳托在中腰，任意真实数据比例都零交叉
    if (colCount === 5 && colIdx === 3) {
      const floorY = (col2BottomY ?? 380) - 52
      const minY = topY + h0 + 42
      const maxY = Math.max(minY, floorY - h1)
      const centered = Math.round((minY + maxY) / 2)
      return [topY, Math.max(minY, Math.min(maxY, centered))]
    }
    const bottomLimit = 434
    const y1 = Math.max(topY + h0 + 50, bottomLimit - h1)
    return [topY, Math.min(SVG_H - 46 - h1, y1)]
  }

  // 左侧来源列：拉宽间距，形成向中枢收拢的流动感
  if (colIdx === 0) {
    const topBound = 66
    const bottomBound = 434
    const totalBarH = heights.reduce((a, b) => a + b, 0)
    const availSpan = bottomBound - topBound
    const gap = Math.max(24, Math.min(72, Math.floor((availSpan - totalBarH) / Math.max(1, count - 1))))
    const usedH = totalBarH + gap * (count - 1)
    let curY = topBound + Math.max(0, Math.round((availSpan - usedH) / 2))
    return heights.map(h => {
      const y = curY
      curY += h + gap
      return y
    })
  }

  // 最右侧终局明细列：保证相邻节点标签中心间距 >= 44px，零重叠
  const topBound = 54
  const bottomBound = 456
  const minCenterPitch = 44
  const ys: number[] = []
  const totalBarH = heights.reduce((a, b) => a + b, 0)
  const naturalGap = Math.max(18, Math.min(46, Math.floor((bottomBound - topBound - totalBarH) / Math.max(1, count - 1))))
  let curY = topBound
  for (let i = 0; i < count; i++) {
    const h = heights[i]!
    if (i > 0) {
      const prevH = heights[i - 1]!
      const prevCenter = ys[i - 1]! + prevH / 2
      const minYForPitch = Math.ceil(prevCenter + minCenterPitch - h / 2)
      curY = Math.max(curY, minYForPitch)
    }
    ys.push(curY)
    curY += h + naturalGap
  }
  const lastEnd = ys[count - 1]! + heights[count - 1]!
  if (lastEnd > bottomBound) {
    const shift = lastEnd - bottomBound
    for (let i = 0; i < count; i++) ys[i] = Math.max(46, ys[i]! - shift)
  } else {
    const spare = bottomBound - lastEnd
    if (spare > 20) {
      const offset = Math.round(spare * 0.35)
      for (let i = 0; i < count; i++) ys[i] = ys[i]! + offset
    }
  }
  return ys
}

export function computeSankeyGeometry(model: WorkbenchSankeyModel): ComputedLayout {
  if (model.mode === 'empty' || model.nodes.length === 0) {
    return { colXs: [], nodes: [], nodeMap: new Map(), links: [] }
  }
  const colCount = Math.max(2, model.colTitles.length)
  const colXs = getColumnXs(colCount)

  const cols: SankeyNodeData[][] = Array.from({ length: colCount }, () => [])
  for (const n of model.nodes) {
    const idx = Math.max(0, Math.min(colCount - 1, n.col))
    cols[idx]!.push(n)
  }

  let pxPerVal = Number.POSITIVE_INFINITY
  for (const col of cols) {
    if (col.length === 0) continue
    const sum = col.reduce((acc, n) => acc + Math.max(0, n.valueCents), 0)
    if (sum <= 0) continue
    const reserveGaps = Math.max(0, col.length - 1) * (col.length >= 6 ? 26 : 36)
    const usableH = Math.max(120, 356 - reserveGaps)
    pxPerVal = Math.min(pxPerVal, usableH / sum)
  }
  if (!Number.isFinite(pxPerVal) || pxPerVal <= 0) pxPerVal = 0.0013
  if (model.baseTotalCents > 0) {
    pxPerVal = Math.min(pxPerVal, 200 / model.baseTotalCents)
  }

  const nodeMap = new Map<string, LayoutNode>()
  const nodes: LayoutNode[] = []
  let col2BottomY: number | undefined
  for (let ci = 0; ci < colCount; ci++) {
    const col = cols[ci]!
    const ys = layoutColumnYs(col, ci, colCount, pxPerVal, col2BottomY)
    if (ci === 2 && ys.length >= 2) col2BottomY = ys[ys.length - 1]
    for (let i = 0; i < col.length; i++) {
      const n = col[i]!
      const h = Math.max(12, Math.round(n.valueCents * pxPerVal))
      const entry: LayoutNode = {
        ...n,
        x: colXs[ci]!,
        y: ys[i]!,
        h,
        style: LIGHT_TONES[n.tone] || LIGHT_TONES.income,
        outOffset: 0,
        inOffset: 0,
      }
      nodes.push(entry)
      nodeMap.set(entry.id, entry)
    }
  }

  const links: LayoutLink[] = []
  for (const [idx, lk] of model.links.entries()) {
    const s = nodeMap.get(lk.source)
    const t = nodeMap.get(lk.target)
    if (!s || !t || s.valueCents <= 0 || t.valueCents <= 0 || lk.valueCents <= 0) continue
    const sh = (lk.valueCents / s.valueCents) * s.h
    const th = (lk.valueCents / t.valueCents) * t.h
    const y0t = s.y + s.outOffset
    const y0b = y0t + sh
    s.outOffset += sh
    const y1t = t.y + t.inOffset
    const y1b = y1t + th
    t.inOffset += th

    const x0 = s.x + BAR_W
    const x1 = t.x
    const dx = x1 - x0
    links.push({
      ...lk,
      idx,
      x0,
      x1,
      cx0: x0 + dx * 0.46,
      cx1: x1 - dx * 0.46,
      y0t,
      y0b,
      y1t,
      y1b,
      avgH: (sh + th) / 2,
      style: LIGHT_TONES[lk.tone] || t.style,
      stageCol: s.col,
    })
  }

  return { colXs, nodes, nodeMap, links }
}

function evalCubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const mt = 1 - t
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3
}

function getConnectedGraph(links: readonly LayoutLink[], startNodeId: string) {
  const visitedNodes = new Set<string>([startNodeId])
  const visitedLinks = new Set<number>()
  const qF = [startNodeId]
  while (qF.length) {
    const cur = qF.shift()!
    for (const lk of links) {
      if (lk.source === cur) {
        visitedLinks.add(lk.idx)
        if (!visitedNodes.has(lk.target)) {
          visitedNodes.add(lk.target)
          qF.push(lk.target)
        }
      }
    }
  }
  const qB = [startNodeId]
  while (qB.length) {
    const cur = qB.shift()!
    for (const lk of links) {
      if (lk.target === cur) {
        visitedLinks.add(lk.idx)
        if (!visitedNodes.has(lk.source)) {
          visitedNodes.add(lk.source)
          qB.push(lk.source)
        }
      }
    }
  }
  return { visitedNodes, visitedLinks }
}

interface HoverState {
  readonly nodeId: string | null
  readonly linkIdx: number | null
  readonly tipX: number
  readonly tipY: number
  readonly tipTitle: string
  readonly tipAmount: string
  readonly tipBody: string
  readonly tipHint: string
}

const noopEffect = (): void => {}
const noopRef = <T>(initial: T): { current: T } => ({ current: initial })

export function createWorkbenchSankeyComponent({
  jsx,
  useState,
  useEffect = noopEffect,
  useRef = noopRef,
}: {
  jsx: JsxFn
  useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
  useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  useRef?: <T>(initial: T) => { current: T }
}) {
  return function WorkbenchSankeyCard({
    model,
    onAskNode,
    onPickFiles,
  }: {
    model: WorkbenchSankeyModel
    onAskNode: (prompt: string, label: string) => void
    onPickFiles?: () => void
  }) {
    const [hover, setHover] = useState<HoverState | null>(null)
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const stageRef = useRef<HTMLDivElement | null>(null)
    const highlightRef = useRef<ReadonlySet<number> | null>(null)

    const isEmpty = model.mode === 'empty' || model.nodes.length === 0
    const layout = computeSankeyGeometry(model)

    let activeNodes: ReadonlySet<string> | null = null
    let activeLinks: ReadonlySet<number> | null = null
    if (!isEmpty && hover?.nodeId) {
      const conn = getConnectedGraph(layout.links, hover.nodeId)
      activeNodes = conn.visitedNodes
      activeLinks = conn.visitedLinks
    } else if (!isEmpty && hover && hover.linkIdx !== null) {
      const lk = layout.links.find(l => l.idx === hover.linkIdx)
      if (lk) {
        activeNodes = new Set([lk.source, lk.target])
        activeLinks = new Set([lk.idx])
      }
    }

    useEffect(() => {
      highlightRef.current = activeLinks
    }, [activeLinks])

    // 60fps 持续彩色流光彗星引擎（仅在有真实账务数据时运行）
    useEffect(() => {
      if (isEmpty) return undefined
      const canvas = canvasRef.current
      if (!canvas || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        return undefined
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return undefined

      const animLayout = computeSankeyGeometry(model)
      const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      const streams: Array<{
        lk: LayoutLink
        frac: number
        t: number
        baseSpeed: number
        tailLen: number
        width: number
      }> = []
      for (const lk of animLayout.links) {
        const count = Math.max(4, Math.min(18, Math.round(lk.avgH / 7)))
        for (let i = 0; i < count; i++) {
          const lane = (i + 0.5) / count
          const jitter = (((i * 37) % 11) - 5) * 0.012
          const frac = Math.min(0.9, Math.max(0.1, lane + jitter))
          streams.push({
            lk,
            frac,
            t: (i / count + lk.idx * 0.19) % 1,
            baseSpeed: (lk.dashed ? 0.15 : 0.21) + ((i * 17 + lk.idx * 7) % 10) * 0.013,
            tailLen: lk.dashed ? 0.12 : 0.16 + (lk.avgH > 45 ? 0.05 : 0),
            width: lk.avgH > 55 ? 2.4 : lk.avgH > 24 ? 2.0 : 1.55,
          })
        }
      }

      const revealStart = window.performance.now()
      let lastTs = revealStart
      let rafId = 0

      const drawFrame = (now: number) => {
        const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000))
        lastTs = now
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const rect = canvas.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) {
          if (!reducedMotion) rafId = window.requestAnimationFrame(drawFrame)
          return
        }
        const cw = Math.max(1, Math.round(rect.width * dpr))
        const ch = Math.max(1, Math.round(rect.height * dpr))
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw
          canvas.height = ch
        }

        const scale = Math.min(rect.width / SVG_W, rect.height / SVG_H)
        const ox = (rect.width - SVG_W * scale) / 2
        const oy = (rect.height - SVG_H * scale) / 2
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.save()
        ctx.translate(ox * dpr, oy * dpr)
        ctx.scale(scale * dpr, scale * dpr)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        const elapsed = reducedMotion ? 10 : (now - revealStart) / 1000
        const hlLinks = highlightRef.current

        for (const st of streams) {
          const lk = st.lk
          const stageDelay = lk.stageCol * 0.15
          const stageProg = Math.min(1, Math.max(0, (elapsed - stageDelay) / 0.42))
          if (stageProg <= 0.01) continue

          const isFocused = !hlLinks || hlLinks.has(lk.idx)
          const boost = hlLinks ? (isFocused ? 1.75 : 0.35) : 1
          if (!reducedMotion) {
            st.t = (st.t + dt * st.baseSpeed * boost) % 1
          }

          const headT = st.t * stageProg
          const tailT = Math.max(0, headT - st.tailLen * stageProg)
          if (headT - tailT < 0.015) continue

          const y0 = lk.y0t + (lk.y0b - lk.y0t) * st.frac
          const y1 = lk.y1t + (lk.y1b - lk.y1t) * st.frac
          const edgeFade = Math.min(1, headT / 0.11) * Math.min(1, (1 - headT) / 0.1)
          const baseAlpha = (isFocused ? (hlLinks ? 0.96 : 0.84) : 0.08) * edgeFade
          if (baseAlpha <= 0.02) continue

          const segs = 10
          const pts: Array<[number, number]> = []
          for (let k = 0; k <= segs; k++) {
            const u = tailT + ((headT - tailT) * k) / segs
            pts.push([evalCubic(lk.x0, lk.cx0, lk.cx1, lk.x1, u), evalCubic(y0, y0, y1, y1, u)])
          }
          const pTail = pts[0]!
          const pHead = pts[pts.length - 1]!
          const grad = ctx.createLinearGradient(pTail[0], pTail[1], pHead[0], pHead[1])
          grad.addColorStop(0, 'rgba(255,255,255,0)')
          grad.addColorStop(0.55, lk.style.c0)
          grad.addColorStop(1, lk.style.stream)

          ctx.beginPath()
          ctx.moveTo(pTail[0], pTail[1])
          for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]![0], pts[k]![1])
          ctx.globalAlpha = baseAlpha
          ctx.strokeStyle = grad
          ctx.lineWidth = isFocused && hlLinks ? st.width * 1.35 : st.width
          if (isFocused) {
            ctx.shadowColor = lk.style.c0
            ctx.shadowBlur = hlLinks ? 8 : 4
          } else {
            ctx.shadowBlur = 0
          }
          ctx.stroke()

          ctx.beginPath()
          ctx.arc(pHead[0], pHead[1], isFocused && hlLinks ? st.width * 1.15 : st.width * 0.95, 0, Math.PI * 2)
          ctx.fillStyle = lk.style.stream
          ctx.globalAlpha = Math.min(1, baseAlpha * 1.12)
          ctx.fill()
        }

        ctx.restore()
        if (!reducedMotion) rafId = window.requestAnimationFrame(drawFrame)
      }

      rafId = window.requestAnimationFrame(drawFrame)
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId)
      }
    }, [isEmpty, model])

    const calcTipCoords = (ev: MouseEvent) => {
      const rect = stageRef.current?.getBoundingClientRect()
      if (!rect) return { tipX: 20, tipY: 20 }
      const relX = ev.clientX - rect.left
      const tipW = 264
      let x = relX > rect.width * 0.52 ? relX - tipW - 20 : relX + 16
      if (x < 10) x = 10
      if (x + tipW > rect.width - 10) x = Math.max(10, rect.width - tipW - 10)
      let y = ev.clientY - rect.top - 16
      if (y + 112 > rect.height) y = Math.max(8, rect.height - 116)
      if (y < 8) y = 8
      return { tipX: x, tipY: y }
    }

    const badgeTone = model.badgeTone === 'coral' || model.badgeTone === 'amber'
      ? 'attention'
      : model.badgeTone === 'neutral'
        ? 'neutral'
        : 'done'
    const colCount = model.colTitles.length

    return jsx('section', {
      'aria-label': '收支资金流向桑基图',
      'data-qianlai-sankey': model.mode,
      style: {
        background: V11.white,
        border: `1px solid ${V11.line}`,
        borderRadius: 16,
        boxShadow: '0 6px 24px rgba(22, 30, 22, 0.04)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        flex: '1 1 auto',
        minHeight: 360,
      },
      children: [
        // 极简顶部标题行
        jsx('div', {
          style: {
            padding: '12px 16px 9px',
            borderBottom: `1px solid ${V11.lineSoft}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
              children: [
                jsx('h3', {
                  style: { margin: 0, fontSize: 15.5, fontWeight: 800, letterSpacing: '-0.02em', color: V11.ink },
                  children: model.title,
                }),
                jsx('span', {
                  style: model.badgeTone === 'amber'
                    ? {
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '2px 8px',
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 700,
                        background: '#FFF9EE',
                        color: '#9A5B06',
                        border: '1px solid #F2D7A5',
                      }
                    : v11BadgeStyle(badgeTone),
                  children: model.badge,
                }),
              ],
            }),
            jsx('span', {
              style: { fontSize: 11, color: V11.muted },
              children: isEmpty ? '记账落账后实时更新' : '悬停亮路径 · 点击节点向张姐测算',
            }),
          ],
        }),

        // 紧凑单行 KPI 条
        jsx('div', {
          style: {
            padding: '7px 16px',
            background: '#FAFBF9',
            borderBottom: `1px solid ${V11.lineSoft}`,
            display: 'flex',
            alignItems: 'center',
            gap: 18,
            flexWrap: 'wrap',
            flexShrink: 0,
          },
          children: model.kpis.map(k => jsx('div', {
            style: { display: 'inline-flex', alignItems: 'baseline', gap: 6 },
            children: [
              jsx('span', { style: { fontSize: 11.5, color: V11.muted, fontWeight: 600 }, children: k.label }),
              jsx('strong', {
                className: 'ql-num',
                style: {
                  fontSize: 15.5,
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  color: k.tone === 'profit' ? '#1E7311' : k.tone === 'loss' ? '#C53030' : V11.ink,
                },
                children: k.value,
              }),
              k.sub ? jsx('span', { style: { fontSize: 11, color: V11.muted }, children: k.sub }) : null,
            ],
          }, k.label)),
        }),

        // 主舞台：空账期为纯净无假数字的五列建筑蓝图待机态，有真账后渲染纯 SVG + 60fps Canvas 流光桑基图
        isEmpty
          ? jsx('div', {
            'data-qianlai-sankey-empty': true,
            style: {
              position: 'relative',
              background: 'linear-gradient(180deg, #FCFDFB 0%, #FFFFFF 100%)',
              flex: '1 1 auto',
              minHeight: 280,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px 20px',
              overflow: 'hidden',
            },
            children: [
              // 铺满背景的极淡五列流向结构蓝图（100% 零假数字，提前给出真实落账后的空间秩序感）
              jsx('svg', {
                viewBox: '0 0 1080 440',
                preserveAspectRatio: 'xMidYMid meet',
                'aria-hidden': true,
                style: {
                  position: 'absolute',
                  inset: '10px 14px',
                  width: 'calc(100% - 28px)',
                  height: 'calc(100% - 20px)',
                  pointerEvents: 'none',
                  userSelect: 'none',
                },
                children: [
                  jsx('defs', {
                    children: [
                      jsx('linearGradient', {
                        id: 'ql-empty-in', x1: '0%', y1: '0%', x2: '100%', y2: '0%',
                        children: [
                          jsx('stop', { offset: '0%', stopColor: '#93C5FD', stopOpacity: 0.28 }, 'a'),
                          jsx('stop', { offset: '100%', stopColor: '#94A3B8', stopOpacity: 0.14 }, 'b'),
                        ],
                      }, 'g-in'),
                      jsx('linearGradient', {
                        id: 'ql-empty-profit', x1: '0%', y1: '0%', x2: '100%', y2: '0%',
                        children: [
                          jsx('stop', { offset: '0%', stopColor: '#86EFAC', stopOpacity: 0.24 }, 'a'),
                          jsx('stop', { offset: '100%', stopColor: '#9AE36D', stopOpacity: 0.34 }, 'b'),
                        ],
                      }, 'g-pr'),
                      jsx('linearGradient', {
                        id: 'ql-empty-cost', x1: '0%', y1: '0%', x2: '100%', y2: '0%',
                        children: [
                          jsx('stop', { offset: '0%', stopColor: '#CBD5E1', stopOpacity: 0.22 }, 'a'),
                          jsx('stop', { offset: '100%', stopColor: '#FCA5A5', stopOpacity: 0.18 }, 'b'),
                        ],
                      }, 'g-co'),
                      jsx('linearGradient', {
                        id: 'ql-empty-direct', x1: '0%', y1: '0%', x2: '100%', y2: '0%',
                        children: [
                          jsx('stop', { offset: '0%', stopColor: '#FDBA74', stopOpacity: 0.22 }, 'a'),
                          jsx('stop', { offset: '100%', stopColor: '#FED7AA', stopOpacity: 0.18 }, 'b'),
                        ],
                      }, 'g-di'),
                    ],
                  }, 'defs'),
                  // 五列轻向导虚线与极淡结构列标（不含任何假金额）
                  ...[
                    [146, '收入来源'],
                    [336, '总营收'],
                    [530, '毛利与成本'],
                    [722, '利润与费用'],
                    [898, '最终去向'],
                  ].map(([cx, label], idx) => jsx('g', {
                    children: [
                      jsx('line', { x1: Number(cx) + 4, y1: 36, x2: Number(cx) + 4, y2: 418, stroke: '#E5EBE2', strokeWidth: 1, strokeDasharray: '2 6' }, 'l'),
                      jsx('text', { x: Number(cx) + 4, y: 24, textAnchor: 'middle', fontSize: 11, fontWeight: 650, fill: '#B0BAB0', letterSpacing: '0.08em', children: label }, 't'),
                    ],
                  }, `col-${idx}`)),
                  // 柔和五列无数字流向带轮廓
                  jsx('path', { d: 'M 154 88 C 238 88, 252 150, 336 150 L 336 226 C 252 226, 238 176, 154 176 Z', fill: 'url(#ql-empty-in)' }, 'r1'),
                  jsx('path', { d: 'M 154 224 C 238 224, 252 226, 336 226 L 336 286 C 252 286, 238 286, 154 286 Z', fill: 'url(#ql-empty-in)', opacity: 0.72 }, 'r2'),
                  jsx('path', { d: 'M 154 334 C 238 334, 252 286, 336 286 L 336 312 C 252 312, 238 360, 154 360 Z', fill: 'url(#ql-empty-in)', opacity: 0.55 }, 'r3'),
                  jsx('path', { d: 'M 344 150 C 430 150, 444 74, 530 74 L 530 202 C 444 202, 430 274, 344 274 Z', fill: 'url(#ql-empty-profit)' }, 'r4'),
                  jsx('path', { d: 'M 344 274 C 430 274, 444 358, 530 358 L 530 398 C 444 398, 430 312, 344 312 Z', fill: 'url(#ql-empty-direct)' }, 'r5'),
                  jsx('path', { d: 'M 538 74 C 624 74, 638 74, 722 74 L 722 132 C 638 132, 624 132, 538 132 Z', fill: 'url(#ql-empty-profit)' }, 'r6'),
                  jsx('path', { d: 'M 538 132 C 624 132, 638 198, 722 198 L 722 272 C 638 272, 624 202, 538 202 Z', fill: 'url(#ql-empty-cost)' }, 'r7'),
                  jsx('path', { d: 'M 730 74 C 810 74, 820 66, 898 66 L 898 118 C 820 118, 810 124, 730 124 Z', fill: 'url(#ql-empty-profit)' }, 'r8'),
                  jsx('path', { d: 'M 730 198 C 810 198, 820 184, 898 184 L 898 232 C 820 232, 810 242, 730 242 Z', fill: 'url(#ql-empty-cost)' }, 'r9'),
                  jsx('path', { d: 'M 730 242 C 810 242, 820 270, 898 270 L 898 302 C 820 302, 810 272, 730 272 Z', fill: 'url(#ql-empty-cost)', opacity: 0.72 }, 'r10'),
                  jsx('path', { d: 'M 538 358 C 700 358, 740 356, 898 356 L 898 396 C 740 396, 700 398, 538 398 Z', fill: 'url(#ql-empty-direct)' }, 'r11'),
                  // 纤细节点骨架柱（半透明柔和色）
                  jsx('rect', { x: 146, y: 88, width: 8, height: 88, rx: 4, fill: '#93C5FD', opacity: 0.55 }, 'n1'),
                  jsx('rect', { x: 146, y: 224, width: 8, height: 62, rx: 4, fill: '#A5B4FC', opacity: 0.5 }, 'n2'),
                  jsx('rect', { x: 146, y: 334, width: 8, height: 26, rx: 4, fill: '#C4B5FD', opacity: 0.45 }, 'n3'),
                  jsx('rect', { x: 336, y: 150, width: 8, height: 162, rx: 4, fill: '#94A3B8', opacity: 0.42 }, 'n4'),
                  jsx('rect', { x: 530, y: 74, width: 8, height: 128, rx: 4, fill: '#86EFAC', opacity: 0.65 }, 'n5'),
                  jsx('rect', { x: 530, y: 358, width: 8, height: 40, rx: 4, fill: '#FDBA74', opacity: 0.55 }, 'n6'),
                  jsx('rect', { x: 722, y: 74, width: 8, height: 58, rx: 4, fill: '#86EFAC', opacity: 0.65 }, 'n7'),
                  jsx('rect', { x: 722, y: 198, width: 8, height: 74, rx: 4, fill: '#FCA5A5', opacity: 0.5 }, 'n8'),
                  jsx('rect', { x: 898, y: 66, width: 8, height: 52, rx: 4, fill: '#9AE36D', opacity: 0.85 }, 'n9'),
                  jsx('rect', { x: 898, y: 184, width: 8, height: 48, rx: 4, fill: '#FCA5A5', opacity: 0.5 }, 'n10'),
                  jsx('rect', { x: 898, y: 270, width: 8, height: 32, rx: 4, fill: '#F9A8D4', opacity: 0.45 }, 'n11'),
                  jsx('rect', { x: 898, y: 356, width: 8, height: 40, rx: 4, fill: '#FDBA74', opacity: 0.55 }, 'n12'),
                ],
              }, 'blueprint'),
              // 居中磨砂白浮卡：克制、高级、清晰给出唯一动作
              jsx('div', {
                style: {
                  position: 'relative',
                  zIndex: 2,
                  maxWidth: 420,
                  width: 'min(420px, 92%)',
                  background: 'rgba(255, 255, 255, 0.9)',
                  backdropFilter: 'blur(10px)',
                  WebkitBackdropFilter: 'blur(10px)',
                  border: `1px solid ${V11.line}`,
                  borderRadius: 16,
                  padding: '22px 24px',
                  boxShadow: '0 14px 40px rgba(24, 34, 24, 0.08)',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                },
                children: [
                  jsx('span', {
                    style: {
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: V11.greenTint,
                      border: `1px solid ${V11.greenBorder}`,
                      color: '#1E7311',
                      fontSize: 11.5,
                      fontWeight: 700,
                    },
                    children: [
                      jsx('span', { 'aria-hidden': true, style: { width: 6, height: 6, borderRadius: '50%', background: '#36A820' } }),
                      '真实账本待点亮',
                    ],
                  }),
                  jsx('strong', {
                    style: { fontSize: 16, fontWeight: 800, color: V11.ink, letterSpacing: '-0.02em', marginTop: 2 },
                    children: model.emptyHeadline || '本月还没有已入账的收入与支出',
                  }),
                  jsx('p', {
                    style: { margin: '0 0 8px', fontSize: 12.5, color: V11.body, lineHeight: 1.65 },
                    children: model.emptyDetail || '上传或拖入本月的销项/进项发票、银行对账单或工资表，记账落账后这里自动生成您公司的实时资金流向图。',
                  }),
                  onPickFiles ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    onClick: onPickFiles,
                    style: { ...V11_PRIMARY_BUTTON, padding: '8px 20px', fontSize: 13 },
                    children: '上传本月材料',
                  }) : null,
                ],
              }, 'empty-card'),
            ],
          })
          : jsx('div', {
            ref: stageRef,
            style: {
              position: 'relative',
              background: V11.white,
              flex: '1 1 auto',
              minHeight: 260,
              width: '100%',
              overflow: 'hidden',
            },
            children: [
              jsx('div', {
                style: { position: 'absolute', inset: '6px 8px' },
                children: [
                  jsx('svg', {
                    viewBox: `0 0 ${SVG_W} ${SVG_H}`,
                    preserveAspectRatio: 'xMidYMid meet',
                    role: 'img',
                    'aria-label': model.title,
                    style: { width: '100%', height: '100%', display: 'block', userSelect: 'none' },
                    children: [
                      jsx('defs', {
                        children: layout.links.map(lk => jsx('linearGradient', {
                          id: `ql-skg-${lk.idx}`,
                          x1: '0%',
                          y1: '0%',
                          x2: '100%',
                          y2: '0%',
                          children: [
                            jsx('stop', { offset: '0%', stopColor: lk.style.c0, stopOpacity: lk.dashed ? 0.55 : 0.88 }, 's0'),
                            jsx('stop', { offset: '50%', stopColor: lk.style.c1, stopOpacity: lk.dashed ? 0.45 : 0.96 }, 's1'),
                            jsx('stop', { offset: '100%', stopColor: lk.style.c1, stopOpacity: lk.dashed ? 0.55 : 0.9 }, 's2'),
                          ],
                        }, lk.idx)),
                      }),

                      ...layout.colXs.map((cx, i) => jsx('line', {
                        x1: cx + BAR_W / 2,
                        y1: 34,
                        x2: cx + BAR_W / 2,
                        y2: SVG_H - 12,
                        stroke: '#DCE4DA',
                        strokeWidth: 1,
                        strokeDasharray: '2 6',
                        opacity: 0.72,
                      }, `guide-${i}`)),

                      ...model.colTitles.map((title, ci) => {
                        const cx = layout.colXs[ci]! + BAR_W / 2
                        let estW = 0
                        for (const ch of title) estW += ch.charCodeAt(0) > 255 ? 12.2 : 6.8
                        const half = Math.ceil(estW / 2) + 8
                        return jsx('g', {
                          children: [
                            jsx('line', { x1: cx - half - 16, y1: 19, x2: cx - half, y2: 19, stroke: '#DCE4DA', strokeWidth: 1 }, 'l1'),
                            jsx('text', {
                              x: cx,
                              y: 23,
                              textAnchor: 'middle',
                              fontSize: 11.5,
                              fontWeight: 700,
                              fill: '#6F7A6E',
                              letterSpacing: '0.06em',
                              children: title,
                            }, 't'),
                            jsx('line', { x1: cx + half, y1: 19, x2: cx + half + 16, y2: 19, stroke: '#DCE4DA', strokeWidth: 1 }, 'l2'),
                          ],
                        }, `hdr-${ci}`)
                      }),

                      ...layout.links.map(lk => {
                        const hit = !activeLinks || activeLinks.has(lk.idx)
                        const polyD = `M ${lk.x0} ${lk.y0t.toFixed(1)} C ${lk.cx0.toFixed(1)} ${lk.y0t.toFixed(1)}, ${lk.cx1.toFixed(1)} ${lk.y1t.toFixed(1)}, ${lk.x1} ${lk.y1t.toFixed(1)} L ${lk.x1} ${lk.y1b.toFixed(1)} C ${lk.cx1.toFixed(1)} ${lk.y1b.toFixed(1)}, ${lk.cx0.toFixed(1)} ${lk.y0b.toFixed(1)}, ${lk.x0} ${lk.y0b.toFixed(1)} Z`
                        const topEdge = `M ${lk.x0} ${lk.y0t.toFixed(1)} C ${lk.cx0.toFixed(1)} ${lk.y0t.toFixed(1)}, ${lk.cx1.toFixed(1)} ${lk.y1t.toFixed(1)}, ${lk.x1} ${lk.y1t.toFixed(1)}`
                        const botEdge = `M ${lk.x0} ${lk.y0b.toFixed(1)} C ${lk.cx0.toFixed(1)} ${lk.y0b.toFixed(1)}, ${lk.cx1.toFixed(1)} ${lk.y1b.toFixed(1)}, ${lk.x1} ${lk.y1b.toFixed(1)}`
                        const fiberCount = Math.max(2, Math.min(7, Math.round(lk.avgH / 15)))
                        const fibers: unknown[] = []
                        for (let f = 1; f <= fiberCount; f++) {
                          const frac = f / (fiberCount + 1)
                          const fy0 = lk.y0t + (lk.y0b - lk.y0t) * frac
                          const fy1 = lk.y1t + (lk.y1b - lk.y1t) * frac
                          fibers.push(jsx('path', {
                            d: `M ${lk.x0} ${fy0.toFixed(1)} C ${lk.cx0.toFixed(1)} ${fy0.toFixed(1)}, ${lk.cx1.toFixed(1)} ${fy1.toFixed(1)}, ${lk.x1} ${fy1.toFixed(1)}`,
                            fill: 'none',
                            stroke: lk.style.stream,
                            strokeWidth: 0.85,
                            strokeOpacity: 0.16,
                            ...(lk.dashed ? { strokeDasharray: '4 6' } : {}),
                          }, `f-${f}`))
                        }
                        const srcNode = layout.nodeMap.get(lk.source)
                        const tgtNode = layout.nodeMap.get(lk.target)
                        return jsx('g', {
                          style: { opacity: hit ? 1 : 0.13, transition: 'opacity 180ms ease', cursor: 'pointer' },
                          onMouseEnter: (ev: MouseEvent) => {
                            const pos = calcTipCoords(ev)
                            setHover({
                              nodeId: null,
                              linkIdx: lk.idx,
                              ...pos,
                              tipTitle: `${srcNode?.label ?? lk.source} → ${tgtNode?.label ?? lk.target}`,
                              tipAmount: `${lk.formattedAmount} (${lk.pctText})`,
                              tipBody: `本段资金流向占总额 ${lk.pctText}。`,
                              tipHint: '点击两端任意节点，直接向左侧张姐深度测算',
                            })
                          },
                          onMouseMove: (ev: MouseEvent) => {
                            const pos = calcTipCoords(ev)
                            setHover(prev => (prev ? { ...prev, ...pos } : prev))
                          },
                          onMouseLeave: () => setHover(null),
                          children: [
                            jsx('path', {
                              d: polyD,
                              fill: `url(#ql-skg-${lk.idx})`,
                              fillOpacity: activeLinks ? (hit ? 0.45 : 0.09) : lk.dashed ? 0.15 : 0.23,
                            }, 'body'),
                            ...fibers,
                            jsx('path', {
                              d: topEdge,
                              fill: 'none',
                              stroke: lk.style.c0,
                              strokeWidth: 1,
                              strokeOpacity: lk.dashed ? 0.55 : 0.34,
                              ...(lk.dashed ? { strokeDasharray: '5 5' } : {}),
                            }, 'top'),
                            jsx('path', {
                              d: botEdge,
                              fill: 'none',
                              stroke: lk.style.c1,
                              strokeWidth: 0.8,
                              strokeOpacity: lk.dashed ? 0.45 : 0.22,
                              ...(lk.dashed ? { strokeDasharray: '5 5' } : {}),
                            }, 'bot'),
                          ],
                        }, `lk-${lk.idx}`)
                      }),

                      ...layout.nodes.map(n => {
                        const hit = !activeNodes || activeNodes.has(n.id)
                        const midY = n.y + n.h / 2
                        const isFirst = n.col === 0
                        const isLast = n.col === colCount - 1
                        const labelEls: unknown[] = []

                        if (isFirst) {
                          labelEls.push(
                            jsx('text', { x: n.x - 13, y: midY - 3, textAnchor: 'end', fontSize: 13, fontWeight: 750, fill: '#181B18', children: n.label }, 'l1'),
                            jsx('text', {
                              x: n.x - 13,
                              y: midY + 14,
                              textAnchor: 'end',
                              fontSize: 12,
                              fontWeight: 750,
                              fill: n.style.text,
                              style: { fontVariantNumeric: 'tabular-nums' },
                              children: [n.formattedAmount, ' ', jsx('tspan', { fill: '#727D71', fontWeight: 600, children: `(${n.pctText})` }, 'p')],
                            }, 'l2'),
                          )
                        } else if (isLast) {
                          const hasBox = Boolean(n.accent || n.accentLoss)
                          if (n.accent) {
                            labelEls.push(jsx('rect', { x: n.x + BAR_W + 9, y: midY - 20, width: 158, height: 40, rx: 10, fill: '#EFFBE6', stroke: '#7ED44A', strokeWidth: 1.2 }, 'bg'))
                          } else if (n.accentLoss) {
                            labelEls.push(jsx('rect', { x: n.x + BAR_W + 9, y: midY - 20, width: 158, height: 40, rx: 10, fill: '#FFF2F1', stroke: '#F4B2AD', strokeWidth: 1.1 }, 'bg'))
                          }
                          const tx = n.x + BAR_W + (hasBox ? 18 : 13)
                          labelEls.push(
                            jsx('text', { x: tx, y: midY - 3, textAnchor: 'start', fontSize: 12.5, fontWeight: 800, fill: '#181B18', children: n.label }, 'l1'),
                            jsx('text', {
                              x: tx,
                              y: midY + 14,
                              textAnchor: 'start',
                              fontSize: 11.5,
                              fontWeight: 750,
                              fill: n.style.text,
                              style: { fontVariantNumeric: 'tabular-nums' },
                              children: [n.formattedAmount, ' ', jsx('tspan', { fill: '#727D71', fontWeight: 600, children: `(${n.pctText})` }, 'p')],
                            }, 'l2'),
                          )
                        } else {
                          const isTop = n.labelPos !== 'bottom'
                          const ly = isTop ? n.y - 23 : n.y + n.h + 17
                          labelEls.push(
                            jsx('text', { x: n.x + BAR_W / 2, y: ly, textAnchor: 'middle', fontSize: 12.5, fontWeight: 800, fill: '#181B18', children: n.label }, 'l1'),
                            jsx('text', {
                              x: n.x + BAR_W / 2,
                              y: ly + 14.5,
                              textAnchor: 'middle',
                              fontSize: 11.5,
                              fontWeight: 750,
                              fill: n.style.text,
                              style: { fontVariantNumeric: 'tabular-nums' },
                              children: [n.formattedAmount, ' ', jsx('tspan', { fill: '#727D71', fontWeight: 600, children: `(${n.pctText})` }, 'p')],
                            }, 'l2'),
                          )
                        }

                        return jsx('g', {
                          'data-qianlai-sankey-node': n.id,
                          style: { opacity: hit ? 1 : 0.24, transition: 'opacity 180ms ease', cursor: 'pointer' },
                          onMouseEnter: (ev: MouseEvent) => {
                            const pos = calcTipCoords(ev)
                            setHover({
                              nodeId: n.id,
                              linkIdx: null,
                              ...pos,
                              tipTitle: n.label,
                              tipAmount: `${n.formattedAmount} (${n.pctText})`,
                              tipBody: n.insight,
                              tipHint: '↗ 点击节点，直接让左侧张姐深度测算',
                            })
                          },
                          onMouseMove: (ev: MouseEvent) => {
                            const pos = calcTipCoords(ev)
                            setHover(prev => (prev ? { ...prev, ...pos } : prev))
                          },
                          onMouseLeave: () => setHover(null),
                          onClick: () => onAskNode(n.askPrompt, n.label),
                          children: [
                            jsx('rect', {
                              x: n.x,
                              y: n.y,
                              width: BAR_W,
                              height: n.h,
                              rx: 5,
                              fill: n.style.bar,
                              ...(n.dashed
                                ? { fillOpacity: 0.28, stroke: n.style.bar, strokeWidth: 1.6, strokeDasharray: '4 3' }
                                : n.tone === 'hub'
                                  ? { stroke: '#9AE36D', strokeWidth: 1.2 }
                                  : {}),
                            }, 'bar'),
                            ...labelEls,
                          ],
                        }, `nd-${n.id}`)
                      }),
                    ],
                  }),
                  jsx('canvas', {
                    ref: canvasRef,
                    'aria-hidden': true,
                    style: {
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      pointerEvents: 'none',
                      zIndex: 4,
                    },
                  }),
                ],
              }),

              hover ? jsx('div', {
                role: 'tooltip',
                style: {
                  position: 'absolute',
                  left: hover.tipX,
                  top: hover.tipY,
                  zIndex: 20,
                  pointerEvents: 'none',
                  background: 'rgba(18, 22, 18, 0.95)',
                  color: '#F4F8F2',
                  border: '1px solid rgba(154,227,109,0.55)',
                  borderRadius: 12,
                  padding: '9px 12px',
                  minWidth: 210,
                  maxWidth: 270,
                  boxShadow: '0 14px 36px rgba(0,0,0,0.28)',
                  fontSize: 12,
                  lineHeight: 1.55,
                },
                children: [
                  jsx('div', {
                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 4 },
                    children: [
                      jsx('strong', { style: { fontSize: 13, color: '#FFFFFF' }, children: hover.tipTitle }),
                      jsx('span', { className: 'ql-num', style: { color: V11.green, fontWeight: 800 }, children: hover.tipAmount }),
                    ],
                  }),
                  jsx('div', { style: { color: '#CFD9CC' }, children: hover.tipBody }),
                  jsx('div', { style: { marginTop: 5, fontSize: 11, color: V11.green }, children: hover.tipHint }),
                ],
              }) : null,
            ],
          }),
      ],
    })
  }
}
