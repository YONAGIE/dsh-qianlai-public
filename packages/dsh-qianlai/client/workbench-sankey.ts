/**
 * 钱来张姐 · 浅白汇报 60fps 动态流光桑基图（纯 SVG 多缕丝绸 + Canvas 流体尾迹，零外部图表库依赖）。
 * 严格隔离双态设计：
 * - 正式账本态：100% 由本机 SQLite 真实账本驱动，支持 3/4/5 列自然展开、仅收入/仅支出半边虚线容错、整图经营点评与图内凭证下钻；
 * - 建档后「桑基图玩一玩」沙盘态：纯内存隔离，绝不写 book.sqlite、绝不污染对话记忆；支持 3 秒示例体验、口述/截图/手写拍照试算、
 *   经营假设推演（+多招2人 / +新签1单 / -降本15%）、存疑标黄原地改数、无关图人话接住及正规原件一键转正桥。
 */
import {
  buildTrialSankeyModel,
  buildTrialSeedFromFormalModel,
  DEFAULT_TRIAL_LEVERS,
  parseQuickProseTrial,
  SAMPLE_SANKEY_TRIAL,
  type SankeyTrialDraft,
  type SankeyTrialItem,
  type SankeyTrialLevers,
} from '../src/sankey-trial.js'
import {
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_PORCELAIN_SHADOW,
  V11_PORCELAIN_TILE_SHADOW,
  V11_PRIMARY_BUTTON,
  V11_SOFT_GREEN_BUTTON,
  v11BadgeStyle,
} from './brand-v11.js'
import { useAnimatedText } from './shared/live-motion.js'
import type {
  JsxFn,
  SankeyLinkData,
  SankeyNodeData,
  SankeyTone,
  SankeyTrialLaunchRequest,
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

const DEFAULT_SVG_W = 1120
const DEFAULT_SVG_H = 500
const BAR_W = 11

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
  readonly svgW: number
  readonly svgH: number
  readonly colXs: readonly number[]
  readonly nodes: readonly LayoutNode[]
  readonly nodeMap: ReadonlyMap<string, LayoutNode>
  readonly links: readonly LayoutLink[]
}

function getColumnXs(colCount: number, svgW = DEFAULT_SVG_W): number[] {
  const count = Math.max(2, colCount)
  const leftMargin = count <= 3 ? 168 : 150
  const rightMargin = count <= 3 ? 210 : 196
  const usable = Math.max(460, svgW - leftMargin - rightMargin)
  const step = usable / (count - 1)
  const xs: number[] = []
  for (let i = 0; i < count; i++) {
    xs.push(Math.round(leftMargin + step * i))
  }
  return xs
}

function layoutColumnYs(
  colNodes: readonly SankeyNodeData[],
  colIdx: number,
  colCount: number,
  pxPerVal: number,
  svgH = DEFAULT_SVG_H,
  col2BottomY?: number,
): number[] {
  const heights = colNodes.map(n => Math.max(13, Math.round(n.valueCents * pxPerVal)))
  const count = colNodes.length
  if (count === 0) return []

  // 单节点枢纽列（总营收 / 总支出池）：居中收拢，形成大 S 弯
  if (count === 1) {
    const h = heights[0]!
    return [Math.max(76, Math.round((svgH - h) / 2 + 8))]
  }

  // 中间分叉列（2 个节点，如 毛利润/直接业务成本 或 营业利润/期间费用）：大幅拉开上下 Y 型分叉留白
  if (colIdx > 0 && colIdx < colCount - 1 && count === 2) {
    const h0 = heights[0]!
    const h1 = heights[1]!
    const topY = 76
    // 五列模式的第 4 列（营业利润 / 期间费用）：根据第 3 列底部「直接业务成本」的实际位置动态稳托在中腰，任意真实数据比例都零交叉
    if (colCount === 5 && colIdx === 3) {
      const floorY = (col2BottomY ?? (svgH - 96)) - Math.max(50, Math.round(svgH * 0.1))
      const minY = topY + h0 + 44
      const maxY = Math.max(minY, floorY - h1)
      const centered = Math.round((minY + maxY) / 2)
      return [topY, Math.max(minY, Math.min(maxY, centered))]
    }
    const bottomLimit = svgH - 46
    const y1 = Math.max(topY + h0 + 52, bottomLimit - h1)
    return [topY, Math.min(svgH - 46 - h1, y1)]
  }

  // 左侧来源列：随高度动态拉开间距，填满整个舞台上下空间
  if (colIdx === 0) {
    const topBound = 76
    const bottomBound = svgH - 40
    const totalBarH = heights.reduce((a, b) => a + b, 0)
    const availSpan = bottomBound - topBound
    const maxGap = Math.max(76, Math.round(svgH * 0.22))
    const gap = Math.max(24, Math.min(maxGap, Math.floor((availSpan - totalBarH) / Math.max(1, count - 1))))
    const usedH = totalBarH + gap * (count - 1)
    let curY = topBound + Math.max(0, Math.round((availSpan - usedH) / 2))
    return heights.map(h => {
      const y = curY
      curY += h + gap
      return y
    })
  }

  // 最右侧终局明细列：保证相邻节点标签中心间距 >= 46px 零重叠，并随画布高度舒展铺满上下
  const topBound = 66
  const bottomBound = svgH - 26
  const minCenterPitch = 46
  const ys: number[] = []
  const totalBarH = heights.reduce((a, b) => a + b, 0)
  const maxGap = Math.max(48, Math.round(svgH * 0.12))
  const naturalGap = Math.max(18, Math.min(maxGap, Math.floor((bottomBound - topBound - totalBarH) / Math.max(1, count - 1))))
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
    for (let i = 0; i < count; i++) ys[i] = Math.max(54, ys[i]! - shift)
  } else {
    const spare = bottomBound - lastEnd
    if (spare > 20) {
      const offset = Math.round(spare * 0.35)
      for (let i = 0; i < count; i++) ys[i] = ys[i]! + offset
    }
  }
  return ys
}

export function computeSankeyGeometry(
  model: WorkbenchSankeyModel,
  svgW = DEFAULT_SVG_W,
  svgH = DEFAULT_SVG_H,
): ComputedLayout {
  if (model.mode === 'empty' || model.nodes.length === 0) {
    return { svgW, svgH, colXs: [], nodes: [], nodeMap: new Map(), links: [] }
  }
  const colCount = Math.max(2, model.colTitles.length)
  const colXs = getColumnXs(colCount, svgW)

  const cols: SankeyNodeData[][] = Array.from({ length: colCount }, () => [])
  for (const n of model.nodes) {
    const idx = Math.max(0, Math.min(colCount - 1, n.col))
    cols[idx]!.push(n)
  }

  const innerH = Math.max(240, svgH - 120)
  let pxPerVal = Number.POSITIVE_INFINITY
  for (const col of cols) {
    if (col.length === 0) continue
    const sum = col.reduce((acc, n) => acc + Math.max(0, n.valueCents), 0)
    if (sum <= 0) continue
    const gapHint = col.length >= 6 ? Math.round(svgH * 0.056) : Math.round(svgH * 0.075)
    const reserveGaps = Math.max(0, col.length - 1) * gapHint
    const usableH = Math.max(128, innerH - reserveGaps)
    pxPerVal = Math.min(pxPerVal, usableH / sum)
  }
  if (!Number.isFinite(pxPerVal) || pxPerVal <= 0) pxPerVal = 0.0013
  if (model.baseTotalCents > 0) {
    pxPerVal = Math.min(pxPerVal, Math.round(svgH * 0.45) / model.baseTotalCents)
  }

  const nodeMap = new Map<string, LayoutNode>()
  const nodes: LayoutNode[] = []
  let col2BottomY: number | undefined
  for (let ci = 0; ci < colCount; ci++) {
    const col = cols[ci]!
    const ys = layoutColumnYs(col, ci, colCount, pxPerVal, svgH, col2BottomY)
    if (ci === 2 && ys.length >= 2) col2BottomY = ys[ys.length - 1]
    for (let i = 0; i < col.length; i++) {
      const n = col[i]!
      const h = Math.max(13, Math.round(n.valueCents * pxPerVal))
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

  return { svgW, svgH, colXs, nodes, nodeMap, links }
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

export interface SankeyTrialRpcFn {
  (payload: {
    readonly prose?: string
    readonly existingItems?: readonly SankeyTrialItem[]
    readonly file?: {
      readonly name: string
      readonly mimeType?: string
      readonly base64: string
    }
  }): Promise<{
    readonly accepted: boolean
    readonly status?: 'ok' | 'irrelevant'
    readonly documentClass?: 'formal_compliant' | 'informal_draft'
    readonly items?: readonly SankeyTrialItem[]
    readonly gentleMessage?: string
    readonly sourceLabel?: string
    readonly message?: string
  }>
}

function readBrowserFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsDataURL(file)
  })
}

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
  function AnimatedKpiValue({ text, className, style }: { text: string; className: string; style: Record<string, unknown> }) {
    const shown = useAnimatedText(text, { useState, useEffect, useRef }, { durationMs: 480 })
    return jsx('strong', { className, style, children: shown })
  }

  return function WorkbenchSankeyCard({
    model,
    onAskNode,
    onPickFiles,
    onRunTrial,
    trialLaunch,
    onConsumeTrialLaunch,
    onSampleStarted,
  }: {
    model: WorkbenchSankeyModel
    onAskNode: (prompt: string, label: string) => void
    onPickFiles?: () => void
    onRunTrial?: SankeyTrialRpcFn
    trialLaunch?: SankeyTrialLaunchRequest | null
    onConsumeTrialLaunch?: () => void
    onSampleStarted?: () => void
  }) {
    const [hover, setHover] = useState<HoverState | null>(null)
    const [trialDraft, setTrialDraft] = useState<SankeyTrialDraft | null>(null)
    const [levers, setLevers] = useState<SankeyTrialLevers>(DEFAULT_TRIAL_LEVERS)
    const [inputOpen, setInputOpen] = useState(false)
    const [proseInput, setProseInput] = useState('')
    const [parsing, setParsing] = useState(false)
    const [gentleNotice, setGentleNotice] = useState('')
    const [showRawPreview, setShowRawPreview] = useState(false)
    const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
    const [editItemId, setEditItemId] = useState<string | null>(null)
    const [editAmountText, setEditAmountText] = useState('')
    const [stageDim, setStageDim] = useState<{ readonly w: number; readonly h: number }>({
      w: DEFAULT_SVG_W,
      h: DEFAULT_SVG_H,
    })
    const stageSvgW = stageDim.w
    const stageSvgH = stageDim.h

    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const stageRef = useRef<HTMLDivElement | null>(null)
    const fileInputRef = useRef<HTMLInputElement | null>(null)
    const proseInputRef = useRef<HTMLInputElement | null>(null)
    const highlightRef = useRef<ReadonlySet<number> | null>(null)
    const lastHoverRef = useRef<HoverState | null>(null)
    if (hover) lastHoverRef.current = hover
    const trialDraftRef = useRef<SankeyTrialDraft | null>(null)
    trialDraftRef.current = trialDraft
    const prevFormalEmptyRef = useRef<boolean>(model.mode === 'empty')

    // 打开口述输入框时自动聚焦，按 Tab + Enter 零点击直接出图
    useEffect(() => {
      if (inputOpen) {
        proseInputRef.current?.focus?.()
      }
    }, [inputOpen])

    // 一旦正式账本从「空」变成「有真实凭证」，自动退场冷启动试玩并切回真实账本图
    useEffect(() => {
      const wasEmpty = prevFormalEmptyRef.current
      const nowEmpty = model.mode === 'empty'
      prevFormalEmptyRef.current = nowEmpty
      if (wasEmpty && !nowEmpty && trialDraft) {
        setTrialDraft(null)
        setLevers(DEFAULT_TRIAL_LEVERS)
        setInputOpen(false)
        setShowRawPreview(false)
        setGentleNotice('')
        setSelectedNodeId(null)
        setEditItemId(null)
      }
    }, [model.mode, trialDraft])

    // 响应从左对话新手引导卡或外部入口发起的一键沙盘体验（示例 / 草稿直出 / 口述输入 / 退出沙盘）
    useEffect(() => {
      if (!trialLaunch) return
      if (trialLaunch.mode === 'exit') {
        setTrialDraft(null)
        setLevers(DEFAULT_TRIAL_LEVERS)
        setInputOpen(false)
        setShowRawPreview(false)
        setGentleNotice('')
        setSelectedNodeId(null)
        setEditItemId(null)
      } else if (trialLaunch.mode === 'exit-sample') {
        if (trialDraftRef.current?.documentClass === 'sample') {
          setTrialDraft(null)
          setLevers(DEFAULT_TRIAL_LEVERS)
          setInputOpen(false)
          setShowRawPreview(false)
          setGentleNotice('')
          setSelectedNodeId(null)
          setEditItemId(null)
        }
      } else if (trialLaunch.mode === 'sample') {
        setTrialDraft(SAMPLE_SANKEY_TRIAL)
        setLevers(DEFAULT_TRIAL_LEVERS)
        setInputOpen(false)
        setShowRawPreview(false)
        setGentleNotice('')
        setSelectedNodeId(null)
        setEditItemId(null)
        onSampleStarted?.()
      } else if (trialLaunch.mode === 'draft') {
        setTrialDraft(trialLaunch.draft)
        setLevers(DEFAULT_TRIAL_LEVERS)
        setInputOpen(false)
        setShowRawPreview(false)
        setGentleNotice('')
        setSelectedNodeId(null)
        setEditItemId(null)
        onSampleStarted?.()
      } else {
        setInputOpen(true)
      }
      onConsumeTrialLaunch?.()
    }, [trialLaunch, onConsumeTrialLaunch, onSampleStarted])

    const isTrial = Boolean(trialDraft)
    // 手动 ref 级缓存 displayModel 与 layout：沙盘态鼠标每移动 1px 触发 hover 重渲染时保持对象引用稳定，
    // 绝不销毁重建 60fps Canvas 粒子动画或重复跑 computeSankeyGeometry。
    const modelCacheRef = useRef<{
      trialDraft: SankeyTrialDraft | null
      levers: SankeyTrialLevers
      model: WorkbenchSankeyModel
      svgW: number
      svgH: number
      displayModel: WorkbenchSankeyModel
      layout: ReturnType<typeof computeSankeyGeometry>
    } | null>(null)
    let displayModel: WorkbenchSankeyModel
    let layout: ReturnType<typeof computeSankeyGeometry>
    if (
      modelCacheRef.current &&
      modelCacheRef.current.trialDraft === trialDraft &&
      modelCacheRef.current.levers === levers &&
      modelCacheRef.current.model === model &&
      modelCacheRef.current.svgW === stageSvgW &&
      modelCacheRef.current.svgH === stageSvgH
    ) {
      displayModel = modelCacheRef.current.displayModel
      layout = modelCacheRef.current.layout
    } else {
      displayModel = trialDraft ? buildTrialSankeyModel(trialDraft, levers) : model
      layout = computeSankeyGeometry(displayModel, stageSvgW, stageSvgH)
      modelCacheRef.current = { trialDraft, levers, model, svgW: stageSvgW, svgH: stageSvgH, displayModel, layout }
    }
    const isEmpty = displayModel.mode === 'empty' || displayModel.nodes.length === 0

    // 随右侧工作台真实容器宽高双向自适应舒展 SVG 画布（宽屏撑满左右、高屏撑满上下，零大片留白）
    useEffect(() => {
      if (isEmpty) return undefined
      const stage = stageRef.current
      if (!stage || typeof window === 'undefined') return undefined
      const syncStageDim = () => {
        const rect = stage.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const aspect = rect.width / rect.height
        let nextW = DEFAULT_SVG_W
        let nextH = DEFAULT_SVG_H
        if (aspect >= 2.0) {
          nextH = DEFAULT_SVG_H
          nextW = Math.round(Math.max(1000, Math.min(1640, DEFAULT_SVG_H * aspect)) / 40) * 40
        } else {
          nextW = 1000
          nextH = Math.round(Math.max(DEFAULT_SVG_H, Math.min(960, nextW / aspect)) / 40) * 40
        }
        setStageDim(prev => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }))
      }
      syncStageDim()
      if (typeof window.ResizeObserver !== 'function') return undefined
      const ro = new window.ResizeObserver(syncStageDim)
      ro.observe(stage)
      return () => ro.disconnect()
    }, [isEmpty])
    const selectedNode = selectedNodeId ? displayModel.nodes.find(n => n.id === selectedNodeId) ?? null : null

    let activeNodes: ReadonlySet<string> | null = null
    let activeLinks: ReadonlySet<number> | null = null
    const focusNodeId = hover?.nodeId ?? selectedNode?.id ?? null
    if (!isEmpty && focusNodeId) {
      const conn = getConnectedGraph(layout.links, focusNodeId)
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

    // 60fps 持续彩色流光彗星引擎
    useEffect(() => {
      if (isEmpty) return undefined
      const canvas = canvasRef.current
      if (!canvas || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        return undefined
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return undefined

      const animLayout = computeSankeyGeometry(displayModel, stageSvgW, stageSvgH)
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
      let visible = true
      let disposed = false

      const scheduleNext = () => {
        if (disposed || reducedMotion || !visible || (typeof document !== 'undefined' && document.hidden)) return
        if (!rafId) rafId = window.requestAnimationFrame(drawFrame)
      }

      const stopLoop = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
      }

      const drawFrame = (now: number) => {
        rafId = 0
        if (disposed || !visible || (typeof document !== 'undefined' && document.hidden)) return
        const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000))
        lastTs = now
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const rect = canvas.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) {
          // 侧边栏折叠或切去其他 keepMounted Tab 时立即停帧，等 ResizeObserver / IntersectionObserver 恢复可见再启
          return
        }
        const cw = Math.max(1, Math.round(rect.width * dpr))
        const ch = Math.max(1, Math.round(rect.height * dpr))
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw
          canvas.height = ch
        }

        const scale = Math.min(rect.width / stageSvgW, rect.height / stageSvgH)
        const ox = (rect.width - stageSvgW * scale) / 2
        const oy = (rect.height - stageSvgH * scale) / 2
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
        scheduleNext()
      }

      const onVisibility = () => {
        if (typeof document !== 'undefined' && document.hidden) {
          stopLoop()
        } else {
          lastTs = window.performance.now()
          scheduleNext()
        }
      }
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', onVisibility)
      }
      let io: IntersectionObserver | null = null
      if (typeof window.IntersectionObserver === 'function') {
        io = new window.IntersectionObserver(entries => {
          visible = entries.some(e => e.isIntersecting)
          if (visible) {
            lastTs = window.performance.now()
            scheduleNext()
          } else {
            stopLoop()
          }
        })
        io.observe(canvas)
      }
      let ro: ResizeObserver | null = null
      if (typeof window.ResizeObserver === 'function') {
        ro = new window.ResizeObserver(entries => {
          const hasBox = entries.some(e => e.contentRect.width > 0 && e.contentRect.height > 0)
          if (hasBox && visible) {
            lastTs = window.performance.now()
            scheduleNext()
          }
        })
        ro.observe(canvas)
      }

      rafId = window.requestAnimationFrame(drawFrame)
      return () => {
        disposed = true
        stopLoop()
        io?.disconnect()
        ro?.disconnect()
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }
    }, [isEmpty, displayModel, stageSvgW, stageSvgH])

    const startSampleTrial = () => {
      setTrialDraft(SAMPLE_SANKEY_TRIAL)
      setLevers(DEFAULT_TRIAL_LEVERS)
      setInputOpen(false)
      setShowRawPreview(false)
      setGentleNotice('')
      setSelectedNodeId(null)
      setEditItemId(null)
      onSampleStarted?.()
    }

    const startCloneFormalTrial = () => {
      const seed = buildTrialSeedFromFormalModel(model)
      if (!seed) {
        startSampleTrial()
        return
      }
      setTrialDraft(seed)
      setLevers(DEFAULT_TRIAL_LEVERS)
      setInputOpen(false)
      setShowRawPreview(false)
      setGentleNotice('')
      setSelectedNodeId(null)
      setEditItemId(null)
    }

    const exitTrial = () => {
      setTrialDraft(null)
      setLevers(DEFAULT_TRIAL_LEVERS)
      setInputOpen(false)
      setShowRawPreview(false)
      setGentleNotice('')
      setSelectedNodeId(null)
      setEditItemId(null)
    }

    const handleSubmitProse = async () => {
      const trimmed = proseInput.trim()
      if (!trimmed || parsing) return
      setGentleNotice('')
      const baseExisting = trialDraft && trialDraft.documentClass !== 'sample' ? trialDraft.items : undefined
      // 零延迟优先走本地确定性解析；无命中且服务端 RPC 可用时再走无状态语义解析
      const quick = parseQuickProseTrial(trimmed, baseExisting)
      if (quick.status === 'ok' && quick.items.length > 0) {
        setTrialDraft({
          title: '口述 / 草稿 · 经营试算流向',
          sourceLabel: quick.sourceLabel || '口述收支即时试算（未入正式账本）',
          documentClass: quick.documentClass,
          items: quick.items,
        })
        setLevers(DEFAULT_TRIAL_LEVERS)
        setProseInput('')
        setInputOpen(false)
        setShowRawPreview(false)
        setSelectedNodeId(null)
        setGentleNotice(quick.gentleMessage || '')
        return
      }
      if (onRunTrial) {
        setParsing(true)
        try {
          const res = await onRunTrial({ prose: trimmed, ...(baseExisting ? { existingItems: baseExisting } : {}) })
          if (res?.accepted && res.status === 'ok' && res.items?.length) {
            setTrialDraft({
              title: '口述 / 草稿 · 经营试算流向',
              sourceLabel: res.sourceLabel || '口述收支即时试算（未入正式账本）',
              documentClass: res.documentClass === 'formal_compliant' ? 'formal_compliant' : 'informal_draft',
              items: res.items,
            })
            setLevers(DEFAULT_TRIAL_LEVERS)
            setProseInput('')
            setInputOpen(false)
            setShowRawPreview(false)
            setSelectedNodeId(null)
            setGentleNotice(res.gentleMessage || '')
            return
          }
          setGentleNotice(res?.gentleMessage || res?.message || quick.gentleMessage || '这段内容里还没读到明确的收支数字，试试写「收入 15 万，房租 1.2 万，工资 6 万」。')
        } finally {
          setParsing(false)
        }
        return
      }
      setGentleNotice(quick.gentleMessage || '这段内容里还没读到明确的收支数字，试试写「收入 15 万，房租 1.2 万，工资 6 万」。')
    }

    const handleTrialFile = async (file: File | undefined) => {
      if (!file || parsing) return
      if (file.size > 8 * 1024 * 1024) {
        setGentleNotice('文件超过 8 MB，可以换一张更轻量的截图或表格试试。')
        return
      }
      if (!onRunTrial) {
        setGentleNotice('当前环境暂未连接文件试算服务，可以直接打字口述收支试试。')
        return
      }
      setParsing(true)
      setGentleNotice('')
      try {
        const base64 = await readBrowserFileBase64(file)
        const baseExisting = trialDraft && trialDraft.documentClass !== 'sample' ? trialDraft.items : undefined
        const res = await onRunTrial({
          file: { name: file.name, mimeType: file.type || '', base64 },
          ...(baseExisting ? { existingItems: baseExisting } : {}),
        })
        if (res?.accepted && res.status === 'ok' && res.items?.length) {
          const docClass = res.documentClass === 'formal_compliant' ? 'formal_compliant' : 'informal_draft'
          setTrialDraft({
            title: `${file.name.replace(/\.[^.]+$/, '').slice(0, 18)} · 沙盘试算`,
            sourceLabel: res.sourceLabel || `${file.name} · 沙盘试算（未写入正式账本）`,
            documentClass: docClass,
            fileName: file.name,
            items: res.items,
          })
          setLevers(DEFAULT_TRIAL_LEVERS)
          setInputOpen(false)
          setShowRawPreview(false)
          setSelectedNodeId(null)
          setGentleNotice(res.gentleMessage || '')
        } else {
          setGentleNotice(res?.gentleMessage || res?.message || `「${file.name}」里没有看到收支数字呢，要不换张账单截图，或者先点「用示例 3 秒体验」看效果？`)
        }
      } catch {
        setGentleNotice('这张文件暂时没读明白，可以换张更清晰的截图，或者随手打一句收支试试。')
      } finally {
        setParsing(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
      }
    }

    const handleSaveEditedTrialItem = (itemId: string) => {
      if (!trialDraft) return
      const yuan = Number(editAmountText.replace(/[,¥￥\s]/g, ''))
      if (!Number.isFinite(yuan) || yuan <= 0) return
      const nextCents = Math.round(yuan * 100)
      setTrialDraft({
        ...trialDraft,
        items: trialDraft.items.map(it => (it.id === itemId
          ? { id: it.id, label: it.label, amountCents: nextCents, category: it.category }
          : it)),
      })
      setEditItemId(null)
      setEditAmountText('')
      setGentleNotice('')
    }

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

    const badgeTone = displayModel.badgeTone === 'coral' || displayModel.badgeTone === 'amber'
      ? 'attention'
      : displayModel.badgeTone === 'neutral'
        ? 'neutral'
        : 'done'
    const colCount = displayModel.colTitles.length
    const hasActiveLevers = levers.extraHeadcount > 0 || levers.extraDeals > 0 || levers.opexCutPct > 0

    const hasCustomDraft = Boolean(trialDraft && trialDraft.documentClass !== 'sample' && trialDraft.items.length > 0)
    const prosePresets = hasCustomDraft
      ? [
          '加一笔差旅大概 3200？',
          '加一笔技术服务收入 5 万',
          '加一笔服务器成本 4500',
        ]
      : [
          '收入 18 万，房租 1.2 万，工资 6 万',
          '技术开发收入 26 万，外包成本 5 万，工资 8.5 万，房租 1.5 万，差旅 3200',
          '产品销售收入 32 万，货品采购成本 14 万，工资 7 万，推广费 2.5 万，房租 1.8 万',
        ]
    const trimmedProse = proseInput.trim()
    const matchedPresetIdx = prosePresets.indexOf(trimmedProse)
    const canCyclePreset = trimmedProse.length === 0 || matchedPresetIdx !== -1
    const fillNextProsePreset = () => {
      if (parsing) return
      const nextIdx = matchedPresetIdx === -1 ? 0 : (matchedPresetIdx + 1) % prosePresets.length
      setProseInput(prosePresets[nextIdx]!)
      proseInputRef.current?.focus?.()
    }

    const trialInputBox = inputOpen ? jsx('div', {
      'data-qianlai-sankey-trial-input': true,
      className: 'ql-drawer-down',
      style: {
        padding: '9px 14px',
        background: V11.paper,
        borderBottom: `1px solid ${V11.lineSoft}`,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        flexWrap: 'wrap',
        flexShrink: 0,
      },
      children: [
        jsx('div', {
          style: {
            position: 'relative',
            flex: '1 1 240px',
            minWidth: 180,
            display: 'flex',
            alignItems: 'center',
          },
          children: [
            jsx('input', {
              ref: proseInputRef,
              type: 'text',
              'data-qianlai-sankey-prose-input': true,
              value: proseInput,
              disabled: parsing,
              placeholder: hasCustomDraft
                ? '追加一笔，如：加一笔差旅大概 3200？'
                : '随手口述，如：收入 18 万，房租 1.2 万，工资 6 万',
              onChange: (ev: { target: { value: string } }) => setProseInput(ev.target.value),
              onKeyDown: (ev: KeyboardEvent) => {
                if (ev.key === 'Tab' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !parsing && canCyclePreset) {
                  ev.preventDefault()
                  fillNextProsePreset()
                  return
                }
                if (ev.key === 'Enter') {
                  ev.preventDefault()
                  void handleSubmitProse()
                }
              },
              style: {
                width: '100%',
                height: 34,
                padding: canCyclePreset ? '0 84px 0 11px' : '0 11px',
                borderRadius: 10,
                border: `1px solid ${V11.line}`,
                background: V11.white,
                color: V11.ink,
                fontSize: 12.5,
                outline: 'none',
                boxSizing: 'border-box',
              },
            }),
            canCyclePreset ? jsx('button', {
              type: 'button',
              tabIndex: -1,
              disabled: parsing,
              'data-qianlai-sankey-tab-fill': true,
              title: matchedPresetIdx === -1 ? '按 Tab 或点击自动填入示例' : '再按 Tab 或点击切换下一条示例',
              onClick: fillNextProsePreset,
              style: {
                position: 'absolute',
                right: 6,
                border: `1px solid ${V11.line}`,
                borderRadius: 6,
                background: V11.paper,
                color: V11.muted,
                padding: '2px 7px',
                font: 'inherit',
                fontSize: 11,
                fontWeight: 600,
                lineHeight: 1.4,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              },
              children: matchedPresetIdx === -1 ? 'Tab 填入' : 'Tab 换一条',
            }) : null,
          ],
        }),
        jsx('button', {
          type: 'button',
          className: 'ql-btn-primary',
          disabled: parsing || !proseInput.trim(),
          onClick: () => void handleSubmitProse(),
          style: { ...V11_PRIMARY_BUTTON, padding: '6px 13px', fontSize: 12.5, minHeight: 34 },
          children: parsing ? '解析中…' : '3 秒出图',
        }),
        onRunTrial ? jsx('button', {
          type: 'button',
          className: 'ql-btn-soft',
          disabled: parsing,
          onClick: () => fileInputRef.current?.click(),
          style: { ...V11_SOFT_GREEN_BUTTON, padding: '6px 12px', fontSize: 12.5, minHeight: 34 },
          children: '传截图 / 手写照 / 表格',
        }) : null,
        jsx('button', {
          type: 'button',
          className: 'ql-btn-ghost',
          onClick: () => setInputOpen(false),
          style: { ...V11_GHOST_BUTTON, padding: '5px 10px', fontSize: 12, minHeight: 34 },
          children: '收起',
        }),
      ],
    }) : null

    const gentleBanner = gentleNotice ? jsx('div', {
      role: 'status',
      'data-qianlai-sankey-gentle-notice': true,
      style: {
        padding: '8px 14px',
        background: '#FFFBF2',
        borderBottom: '1px solid #F2DFAF',
        color: '#804D05',
        fontSize: 12,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        flexWrap: 'wrap',
        flexShrink: 0,
      },
      children: [
        jsx('span', { children: gentleNotice }),
        jsx('div', {
          style: { display: 'inline-flex', alignItems: 'center', gap: 6 },
          children: [
            !isTrial ? jsx('button', {
              type: 'button',
              className: 'ql-btn-soft',
              onClick: startSampleTrial,
              style: { ...V11_SOFT_GREEN_BUTTON, padding: '3px 9px', fontSize: 11.5 },
              children: '先用示例体验',
            }) : null,
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              onClick: () => setGentleNotice(''),
              style: { ...V11_GHOST_BUTTON, padding: '2px 7px', fontSize: 11 },
              children: '知道了',
            }),
          ],
        }),
      ],
    }) : null

    return jsx('section', {
      'aria-label': '收支资金流向桑基图',
      'data-qianlai-sankey': displayModel.mode,
      'data-qianlai-sankey-trial': isTrial ? 'true' : 'false',
      style: {
        background: V11.white,
        border: isTrial ? `1px solid ${V11.greenBorder}` : `1px solid ${V11.hairline}`,
        borderRadius: 18,
        boxShadow: V11_PORCELAIN_SHADOW,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        flex: '1 1 auto',
        minHeight: 350,
      },
      children: [
        // 隐藏的沙盘文件选择器（仅走无状态试算 RPC，绝不直接入正式账本）
        jsx('input', {
          ref: fileInputRef,
          type: 'file',
          accept: '.pdf,.xlsx,.xls,.csv,.xml,.ofd,.png,.jpg,.jpeg,.webp,.txt',
          style: { display: 'none' },
          onChange: (ev: { target: { files?: FileList | null } }) => { void handleTrialFile(ev.target.files?.[0]) },
        }),

        // 顶部标题行（1221 白瓷微绿晨光头 + 深墨钱来绿徽标 + 精致状态胶囊）
        jsx('div', {
          style: {
            padding: '12px 18px 11px',
            background: 'radial-gradient(ellipse 46% 160% at 6% 0%, rgba(154, 227, 109, 0.16) 0%, rgba(255, 255, 255, 0) 68%), #FFFFFF',
            borderBottom: `1px solid ${V11.hairline}`,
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
                jsx('span', {
                  'aria-hidden': true,
                  style: {
                    width: 26,
                    height: 26,
                    borderRadius: 8,
                    background: V11.ink,
                    color: V11.green,
                    boxShadow: '0 3px 8px rgba(26, 28, 26, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  },
                  children: qlIcon(jsx, 'spark', 13.5),
                }),
                jsx('h3', {
                  className: 'ql-sankey-title',
                  style: { margin: 0, fontSize: 16, fontWeight: 800, letterSpacing: '-0.02em', color: V11.ink },
                  children: displayModel.title,
                }),
                jsx('span', {
                  className: 'ql-sankey-badge',
                  style: badgeTone === 'attention'
                    ? {
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '3px 10px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 650,
                        background: V11.coralTint,
                        color: V11.ink,
                        border: `1px solid ${V11.coralBorder}`,
                        whiteSpace: 'nowrap',
                      }
                    : badgeTone === 'neutral'
                      ? {
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '3px 10px',
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 600,
                          background: V11.white,
                          color: V11.body,
                          border: `1px solid ${V11.hairline}`,
                          boxShadow: 'inset 0 1px 0 #FFFFFF, 0 1px 2px rgba(72, 87, 65, 0.04)',
                          whiteSpace: 'nowrap',
                        }
                      : {
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '3px 10px',
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 650,
                          background: V11.greenTint,
                          color: V11.ink,
                          border: `1px solid ${V11.greenBorder}`,
                          whiteSpace: 'nowrap',
                        },
                  children: [
                    jsx('span', {
                      'aria-hidden': true,
                      style: {
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: badgeTone === 'attention' ? V11.coralDeep : V11.greenDeep,
                        flexShrink: 0,
                      },
                    }),
                    displayModel.badge,
                  ],
                }),
              ],
            }),
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('span', {
                  className: 'ql-sankey-hint',
                  style: { fontSize: 11.5, color: V11.muted },
                  children: isEmpty
                    ? '记账落账后自动切换真账图'
                    : isTrial
                      ? '悬停亮路径 · 点击节点下钻或改数'
                      : '悬停亮路径 · 点击节点下钻明细与测算',
                }),
                !isTrial && !isEmpty ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost ql-sankey-action',
                  'data-qianlai-sankey-clone-trial': true,
                  onClick: startCloneFormalTrial,
                  style: { ...V11_GHOST_BUTTON, padding: '3px 9px', fontSize: 11.5 },
                  children: '沙盘推演',
                }) : null,
              ],
            }),
          ],
        }),

        // 严格隔离标识条（仅在试玩/沙盘态出现）
        isTrial && trialDraft ? jsx('div', {
          'data-qianlai-sankey-trial-bar': true,
          style: {
            padding: '7px 16px',
            background: 'linear-gradient(90deg, #EEF4E7 0%, #FFFFFF 100%)',
            borderBottom: `1px solid ${V11.greenBorder}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            fontSize: 12,
            flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', color: V11.ink },
              children: [
                jsx('span', { 'aria-hidden': true, style: { width: 6, height: 6, borderRadius: '50%', background: V11.greenDeep, flexShrink: 0 } }),
                jsx('strong', { style: { fontWeight: 750 }, children: '独立演示沙盘' }),
                jsx('span', { style: { color: V11.body }, children: `${trialDraft.sourceLabel}（不写入正式账本、不影响张姐记忆）` }),
                trialDraft.rawPreviewLines?.length ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  'data-qianlai-sankey-raw-toggle': true,
                  onClick: () => setShowRawPreview(prev => !prev),
                  style: { ...V11_GHOST_BUTTON, padding: '2px 8px', fontSize: 11, background: V11.white },
                  children: showRawPreview ? '收起示例原稿' : '查看模拟原稿',
                }) : null,
              ],
            }),
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 6 },
              children: [
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-soft',
                  'data-qianlai-sankey-switch-mine': true,
                  onClick: () => setInputOpen(true),
                  style: { ...V11_SOFT_GREEN_BUTTON, padding: '3px 10px', fontSize: 11.5 },
                  children: '换成我公司的资料试试 ›',
                }),
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  'data-qianlai-sankey-exit-trial': true,
                  onClick: exitTrial,
                  style: { ...V11_GHOST_BUTTON, padding: '3px 9px', fontSize: 11.5, background: V11.white },
                  children: model.mode === 'empty' ? '退出体验' : '返回正式账本',
                }),
              ],
            }),
          ],
        }) : null,

        // 模拟原始手记对照区（点「查看模拟原稿」时展开，强化 3 秒看懂的反差感）
        isTrial && showRawPreview && trialDraft?.rawPreviewLines?.length ? jsx('div', {
          'data-qianlai-sankey-raw-preview': true,
          className: 'ql-drawer-down',
          style: {
            padding: '10px 16px',
            background: '#FFFEF8',
            borderBottom: '1px solid #EFE4BE',
            fontSize: 12,
            lineHeight: 1.65,
            color: '#4B4636',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            flexShrink: 0,
          },
          children: trialDraft.rawPreviewLines.map((line, i) => jsx('div', {
            style: i === 0 ? { fontWeight: 700, color: '#8A5B08', marginBottom: 3 } : undefined,
            children: line,
          }, `raw-${i}`)),
        }) : null,

        // 口述 / 上传截图试算输入条
        trialInputBox,

        // 温和容错/存疑提示条
        gentleBanner,

        // 1221 三张独立白瓷柔光 KPI 卡片（对标 .biz-kpi-grid + .biz-kpi-card.is-accent，净白白瓷 + 品牌绿利润焦点）
        jsx('div', {
          className: 'ql-sankey-kpi',
          style: {
            padding: '12px 16px',
            background: V11.paper,
            borderBottom: `1px solid ${V11.hairline}`,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 10,
            flexShrink: 0,
          },
          children: displayModel.kpis.map((k, idx) => {
            const isNet = idx === 2 || k.tone === 'profit' || k.tone === 'loss'
            const isLoss = k.tone === 'loss'
            const isRevenue = idx === 0
            const dotBg = isNet
              ? V11.white
              : isRevenue
                ? V11.blueTint
                : V11.coralTint
            const dotColor = isNet
              ? (isLoss ? V11.coralDeep : V11.greenDeep)
              : isRevenue
                ? V11.blueDeep
                : V11.coralDeep
            const dotBorder = isNet
              ? `1px solid ${isLoss ? V11.coralBorder : V11.greenBorder}`
              : '1px solid transparent'
            const cardBg = isNet
              ? (isLoss
                ? 'linear-gradient(135deg, #FDECE7 0%, #FFFFFF 78%)'
                : 'linear-gradient(135deg, #EEF4E7 0%, #FFFFFF 78%)')
              : V11.white
            const cardBorder = isNet
              ? (isLoss ? `1px solid ${V11.coralBorder}` : `1px solid ${V11.greenBorder}`)
              : `1px solid ${V11.hairline}`
            return jsx('div', {
              className: 'ql-sankey-kpi-card',
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                minWidth: 0,
                padding: '11px 14px',
                borderRadius: 13,
                background: cardBg,
                border: cardBorder,
                boxShadow: V11_PORCELAIN_TILE_SHADOW,
              },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
                  children: [
                    jsx('span', { className: 'ql-sankey-kpi-label', style: { fontSize: 12.5, color: V11.muted, fontWeight: 650 }, children: k.label }),
                    jsx('span', {
                      'aria-hidden': true,
                      style: {
                        width: 20,
                        height: 20,
                        borderRadius: 999,
                        background: dotBg,
                        border: dotBorder,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      },
                      children: jsx('span', {
                        style: { width: 7, height: 7, borderRadius: '50%', background: dotColor },
                      }),
                    }),
                  ],
                }),
                jsx('div', {
                  style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx(AnimatedKpiValue, {
                      text: k.value,
                      className: 'ql-num ql-sankey-kpi-val',
                      style: {
                        fontSize: 23,
                        fontWeight: 800,
                        lineHeight: 1.15,
                        letterSpacing: '-0.025em',
                        color: isLoss ? V11.danger : V11.ink,
                      },
                    }),
                    k.sub ? jsx('span', {
                      className: 'ql-sankey-kpi-sub',
                      style: k.tone === 'profit'
                        ? {
                            fontSize: 11.5,
                            fontWeight: 650,
                            color: V11.ink,
                            background: V11.white,
                            border: `1px solid ${V11.greenBorder}`,
                            padding: '1px 8px',
                            borderRadius: 999,
                            whiteSpace: 'nowrap',
                          }
                        : isLoss
                          ? {
                              fontSize: 11.5,
                              fontWeight: 650,
                              color: V11.danger,
                              background: V11.white,
                              border: `1px solid ${V11.coralBorder}`,
                              padding: '1px 8px',
                              borderRadius: 999,
                              whiteSpace: 'nowrap',
                            }
                          : {
                              fontSize: 11.5,
                              fontWeight: 550,
                              color: V11.muted,
                              background: isNet ? V11.white : V11.paper,
                              border: `1px solid ${V11.hairline}`,
                              padding: '1px 8px',
                              borderRadius: 999,
                              whiteSpace: 'nowrap',
                            },
                      children: k.sub,
                    }) : null,
                  ],
                }),
              ],
            }, k.label)
          }),
        }),

        // 互动经营推演筹码条（仅在试玩/沙盘态且有图时展示，0 Token 1ms 实时拉动流光）
        isTrial && !isEmpty ? jsx('div', {
          'data-qianlai-sankey-levers': true,
          style: {
            padding: '7px 16px',
            background: '#FFFFFF',
            borderBottom: `1px solid ${V11.lineSoft}`,
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            flexWrap: 'wrap',
            flexShrink: 0,
          },
          children: [
            jsx('span', { style: { fontSize: 11.5, fontWeight: 700, color: V11.muted }, children: '动一动试试：' }),
            jsx('button', {
              type: 'button',
              className: levers.extraHeadcount > 0 ? 'ql-btn-primary' : 'ql-btn-ghost',
              'data-qianlai-lever': 'hire',
              onClick: () => setLevers(prev => ({ ...prev, extraHeadcount: prev.extraHeadcount === 2 ? 0 : 2 })),
              style: {
                ...(levers.extraHeadcount > 0 ? V11_PRIMARY_BUTTON : V11_GHOST_BUTTON),
                padding: '3px 10px',
                fontSize: 11.5,
                borderRadius: 999,
              },
              children: levers.extraHeadcount > 0 ? '✓ 多招 2 人 (+¥3万)' : '+ 多招 2 人 (+¥3万)',
            }),
            jsx('button', {
              type: 'button',
              className: levers.extraDeals > 0 ? 'ql-btn-primary' : 'ql-btn-ghost',
              'data-qianlai-lever': 'deal',
              onClick: () => setLevers(prev => ({ ...prev, extraDeals: prev.extraDeals === 1 ? 0 : 1 })),
              style: {
                ...(levers.extraDeals > 0 ? V11_PRIMARY_BUTTON : V11_GHOST_BUTTON),
                padding: '3px 10px',
                fontSize: 11.5,
                borderRadius: 999,
              },
              children: levers.extraDeals > 0 ? '✓ 新签 1 大单 (+¥8万)' : '+ 新签 1 大单 (+¥8万)',
            }),
            jsx('button', {
              type: 'button',
              className: levers.opexCutPct > 0 ? 'ql-btn-primary' : 'ql-btn-ghost',
              'data-qianlai-lever': 'cut',
              onClick: () => setLevers(prev => ({ ...prev, opexCutPct: prev.opexCutPct === 15 ? 0 : 15 })),
              style: {
                ...(levers.opexCutPct > 0 ? V11_PRIMARY_BUTTON : V11_GHOST_BUTTON),
                padding: '3px 10px',
                fontSize: 11.5,
                borderRadius: 999,
              },
              children: levers.opexCutPct > 0 ? '✓ 费用降本 15%' : '- 费用降本 15%',
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-lever': 'add',
              onClick: () => setInputOpen(prev => !prev),
              style: { ...V11_GHOST_BUTTON, padding: '3px 10px', fontSize: 11.5, borderRadius: 999 },
              children: '+ 补录口述 / 截图',
            }),
            hasActiveLevers ? jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-lever': 'reset',
              onClick: () => setLevers(DEFAULT_TRIAL_LEVERS),
              style: { ...V11_GHOST_BUTTON, padding: '3px 8px', fontSize: 11, borderRadius: 999, color: V11.muted },
              children: '重置',
            }) : null,
          ],
        }) : null,

        // 主舞台：空账期呈现「建档后甜枣：桑基图玩一玩」双轨入口，有数据（正式或沙盘）呈现纯 SVG + 60fps Canvas 流光桑基图
        isEmpty
          ? jsx('div', {
            'data-qianlai-sankey-empty': true,
            style: {
              position: 'relative',
              background: 'radial-gradient(ellipse 66% 52% at 50% 0%, rgba(154, 227, 109, 0.08) 0%, #FFFFFF 70%)',
              flex: '1 1 auto',
              minHeight: 248,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '14px 18px',
              overflow: 'hidden',
            },
            children: [
              jsx('svg', {
                viewBox: '0 0 1080 440',
                preserveAspectRatio: 'none',
                'aria-hidden': true,
                style: {
                  position: 'absolute',
                  inset: '8px 12px',
                  width: 'calc(100% - 24px)',
                  height: 'calc(100% - 16px)',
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
                  ...[146, 336, 530, 722, 898].map((cx, idx) => jsx('line', {
                    x1: cx + 4,
                    y1: 20,
                    x2: cx + 4,
                    y2: 420,
                    stroke: '#E5EBE2',
                    strokeWidth: 1,
                    strokeDasharray: '2 6',
                  }, `col-${idx}`)),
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
              // 居中干净只读白瓷磨砂卡（严格遵守「左对话操作、右侧工作台纯展示」原则，不在右侧抢占主操作按钮）
              jsx('div', {
                'data-qianlai-sankey-empty-status': 'true',
                style: {
                  position: 'relative',
                  zIndex: 2,
                  maxWidth: 440,
                  width: 'min(440px, 92%)',
                  background: 'rgba(255, 255, 255, 0.94)',
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                  border: `1px solid ${V11.hairline}`,
                  borderRadius: 16,
                  padding: '20px 24px',
                  boxShadow: V11_PORCELAIN_SHADOW,
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                },
                children: [
                  jsx('span', {
                    style: { ...v11BadgeStyle('done'), fontSize: 12 },
                    children: [
                      jsx('span', { 'aria-hidden': true, style: { width: 6, height: 6, borderRadius: '50%', background: V11.greenDeep } }),
                      '建档完成 · 实时看板就绪',
                    ],
                  }),
                  jsx('strong', {
                    style: { fontSize: 16.5, fontWeight: 700, color: V11.ink, letterSpacing: '-0.02em', marginTop: 2 },
                    children: displayModel.emptyHeadline || '本月还没有已入账的收入与支出',
                  }),
                  jsx('p', {
                    style: { margin: 0, fontSize: 13, color: V11.muted, lineHeight: 1.6 },
                    children: '在左侧对话点新手引导体验，或直接把发票与银行流水拖进左侧对话，这里将实时亮起公司资金流向图。',
                  }),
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
              minHeight: 340,
              width: '100%',
              overflow: 'hidden',
            },
            children: [
              jsx('div', {
                style: { position: 'absolute', inset: '4px 6px' },
                children: [
                  jsx('svg', {
                    viewBox: `0 0 ${stageSvgW} ${stageSvgH}`,
                    preserveAspectRatio: 'xMidYMid meet',
                    role: 'img',
                    'aria-label': displayModel.title,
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
                        y1: 38,
                        x2: cx + BAR_W / 2,
                        y2: stageSvgH - 12,
                        stroke: '#DCE4DA',
                        strokeWidth: 1,
                        strokeDasharray: '2 6',
                        opacity: 0.72,
                      }, `guide-${i}`)),

                      ...displayModel.colTitles.map((title, ci) => {
                        const cx = layout.colXs[ci]! + BAR_W / 2
                        let estW = 0
                        for (const ch of title) estW += ch.charCodeAt(0) > 255 ? 12.8 : 7.0
                        const half = Math.ceil(estW / 2) + 8
                        return jsx('g', {
                          children: [
                            jsx('line', { x1: cx - half - 18, y1: 21, x2: cx - half, y2: 21, stroke: '#DCE4DA', strokeWidth: 1 }, 'l1'),
                            jsx('text', {
                              x: cx,
                              y: 25,
                              textAnchor: 'middle',
                              fontSize: 12,
                              fontWeight: 700,
                              fill: '#6F7A6E',
                              letterSpacing: '0.06em',
                              children: title,
                            }, 't'),
                            jsx('line', { x1: cx + half, y1: 21, x2: cx + half + 18, y2: 21, stroke: '#DCE4DA', strokeWidth: 1 }, 'l2'),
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
                          className: 'ql-sankey-col-in',
                          style: { animationDelay: `${lk.stageCol * 75}ms` },
                          children: jsx('g', {
                            style: { opacity: hit ? 1 : 0.13, transition: 'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer' },
                            onMouseEnter: (ev: MouseEvent) => {
                              const pos = calcTipCoords(ev)
                              setHover({
                                nodeId: null,
                                linkIdx: lk.idx,
                                ...pos,
                                tipTitle: `${srcNode?.label ?? lk.source} → ${tgtNode?.label ?? lk.target}`,
                                tipAmount: `${lk.formattedAmount} (${lk.pctText})`,
                                tipBody: lk.dashed ? '虚线为待补占位，补齐收支后立即生成真实流向。' : `本段资金流向占总额 ${lk.pctText}。`,
                                tipHint: isTrial ? '点击两端节点可下钻明细或直接改数' : '点击两端节点可展开凭证下钻或向张姐测算',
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
                                style: { transition: 'fill-opacity 240ms ease' },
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
                          }),
                        }, `lk-${isTrial ? 't' : 'r'}-${displayModel.mode}-${lk.idx}`)
                      }),

                      ...layout.nodes.map(n => {
                        const hit = !activeNodes || activeNodes.has(n.id)
                        const isSelected = selectedNode?.id === n.id
                        const midY = n.y + n.h / 2
                        const isFirst = n.col === 0
                        const isLast = n.col === colCount - 1
                        const displayLabel = n.uncertain ? `⚠ ${n.label}` : n.label
                        const labelEls: unknown[] = []

                        if (isFirst) {
                          labelEls.push(
                            jsx('text', { x: n.x - 13, y: midY - 3, textAnchor: 'end', fontSize: 13.5, fontWeight: 750, fill: n.uncertain ? '#9A5B06' : '#181B18', children: displayLabel }, 'l1'),
                            jsx('text', {
                              x: n.x - 13,
                              y: midY + 15,
                              textAnchor: 'end',
                              fontSize: 12.5,
                              fontWeight: 750,
                              fill: n.uncertain ? '#B45309' : n.style.text,
                              style: { fontVariantNumeric: 'tabular-nums' },
                              children: [n.formattedAmount, ' ', jsx('tspan', { fill: '#727D71', fontWeight: 600, children: `(${n.pctText})` }, 'p')],
                            }, 'l2'),
                          )
                        } else if (isLast) {
                          const hasBox = Boolean(n.accent || n.accentLoss || n.uncertain)
                          if (n.uncertain) {
                            labelEls.push(jsx('rect', { x: n.x + BAR_W + 9, y: midY - 21, width: 170, height: 42, rx: 10, fill: '#FFF9E6', stroke: '#F59E0B', strokeWidth: 1.3, strokeDasharray: '4 2' }, 'bg'))
                          } else if (n.accent) {
                            labelEls.push(jsx('rect', { x: n.x + BAR_W + 9, y: midY - 21, width: 168, height: 42, rx: 10, fill: '#EFFBE6', stroke: '#7ED44A', strokeWidth: 1.2 }, 'bg'))
                          } else if (n.accentLoss) {
                            labelEls.push(jsx('rect', { x: n.x + BAR_W + 9, y: midY - 21, width: 168, height: 42, rx: 10, fill: '#FFF2F1', stroke: '#F4B2AD', strokeWidth: 1.1 }, 'bg'))
                          }
                          const tx = n.x + BAR_W + (hasBox ? 18 : 13)
                          labelEls.push(
                            jsx('text', { x: tx, y: midY - 3, textAnchor: 'start', fontSize: 13, fontWeight: 800, fill: n.uncertain ? '#9A5B06' : '#181B18', children: displayLabel }, 'l1'),
                            jsx('text', {
                              x: tx,
                              y: midY + 15,
                              textAnchor: 'start',
                              fontSize: 12,
                              fontWeight: 750,
                              fill: n.uncertain ? '#B45309' : n.style.text,
                              style: { fontVariantNumeric: 'tabular-nums' },
                              children: [n.formattedAmount, ' ', jsx('tspan', { fill: '#727D71', fontWeight: 600, children: `(${n.pctText})` }, 'p')],
                            }, 'l2'),
                          )
                        } else {
                          const isTop = n.labelPos !== 'bottom'
                          const ly = isTop ? n.y - 24 : n.y + n.h + 18
                          labelEls.push(
                            jsx('text', { x: n.x + BAR_W / 2, y: ly, textAnchor: 'middle', fontSize: 13, fontWeight: 800, fill: n.uncertain ? '#9A5B06' : '#181B18', children: displayLabel }, 'l1'),
                            jsx('text', {
                              x: n.x + BAR_W / 2,
                              y: ly + 15.5,
                              textAnchor: 'middle',
                              fontSize: 12,
                              fontWeight: 750,
                              fill: n.uncertain ? '#B45309' : n.style.text,
                              style: { fontVariantNumeric: 'tabular-nums' },
                              children: [n.formattedAmount, ' ', jsx('tspan', { fill: '#727D71', fontWeight: 600, children: `(${n.pctText})` }, 'p')],
                            }, 'l2'),
                          )
                        }

                        return jsx('g', {
                          className: 'ql-sankey-col-in',
                          style: { animationDelay: `${n.col * 75}ms` },
                          children: jsx('g', {
                            'data-qianlai-sankey-node': n.id,
                            'data-qianlai-sankey-uncertain': n.uncertain ? 'true' : undefined,
                            style: { opacity: hit ? 1 : 0.24, transition: 'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer' },
                            onMouseEnter: (ev: MouseEvent) => {
                              const pos = calcTipCoords(ev)
                              setHover({
                                nodeId: n.id,
                                linkIdx: null,
                                ...pos,
                                tipTitle: n.uncertain ? `${n.label}（存疑待核对）` : n.label,
                                tipAmount: `${n.formattedAmount} (${n.pctText})`,
                                tipBody: n.uncertainReason || n.insight,
                                tipHint: n.uncertain
                                  ? '⚠ 点击原地核对金额，改完马上重算'
                                  : isTrial
                                    ? '↗ 点击展开明细或改数推演（不污染真账）'
                                    : '↗ 点击下钻构成明细，或一键让张姐深度测算',
                              })
                            },
                            onMouseMove: (ev: MouseEvent) => {
                              const pos = calcTipCoords(ev)
                              setHover(prev => (prev ? { ...prev, ...pos } : prev))
                            },
                            onMouseLeave: () => setHover(null),
                            onClick: () => {
                              if (n.dashed && isTrial) {
                                setInputOpen(true)
                                return
                              }
                              setSelectedNodeId(prev => (prev === n.id ? null : n.id))
                              setEditItemId(null)
                            },
                            children: [
                              jsx('rect', {
                                x: n.x,
                                y: n.y,
                                width: BAR_W,
                                height: n.h,
                                rx: 5,
                                fill: n.uncertain ? '#F59E0B' : n.style.bar,
                                ...(n.uncertain
                                  ? { stroke: '#B45309', strokeWidth: 2, strokeDasharray: '3 2' }
                                  : n.dashed
                                    ? { fillOpacity: 0.28, stroke: n.style.bar, strokeWidth: 1.6, strokeDasharray: '4 3' }
                                    : isSelected
                                      ? { stroke: '#1A1C1A', strokeWidth: 2 }
                                      : n.tone === 'hub'
                                        ? { stroke: '#9AE36D', strokeWidth: 1.2 }
                                        : {}),
                                style: { transition: 'stroke 200ms ease, stroke-width 200ms ease, fill-opacity 200ms ease' },
                              }, 'bar'),
                              ...labelEls,
                            ],
                          }),
                        }, `nd-${isTrial ? 't' : 'r'}-${displayModel.mode}-${n.id}`)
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

              lastHoverRef.current ? (() => {
                const tip = hover ?? lastHoverRef.current!
                return jsx('div', {
                  role: hover ? 'tooltip' : undefined,
                  'aria-hidden': !hover,
                  className: 'ql-sankey-tooltip',
                  style: {
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    transform: `translate3d(${Math.round(tip.tipX)}px, ${Math.round(tip.tipY)}px, 0) scale(${hover ? 1 : 0.96})`,
                    opacity: hover ? 1 : 0,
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
                        jsx('strong', { style: { fontSize: 13, color: '#FFFFFF' }, children: tip.tipTitle }),
                        jsx('span', { className: 'ql-num', style: { color: V11.green, fontWeight: 800 }, children: tip.tipAmount }),
                      ],
                    }),
                    jsx('div', { style: { color: '#CFD9CC' }, children: tip.tipBody }),
                    jsx('div', { style: { marginTop: 5, fontSize: 11, color: V11.green }, children: tip.tipHint }),
                  ],
                })
              })() : null,
            ],
          }),

        // 图内点击下钻抽屉（正式态看凭证构成 + 一键向张姐深度测算；沙盘态看组成 + 原地核对标黄金额）
        selectedNode ? jsx('div', {
          'data-qianlai-sankey-drill': selectedNode.id,
          className: 'ql-sankey-drill ql-drawer-up',
          style: {
            padding: '10px 16px',
            background: selectedNode.uncertain ? '#FFFBF0' : '#F8FAF7',
            borderTop: selectedNode.uncertain ? '1px solid #F2D7A5' : `1px solid ${V11.lineSoft}`,
            display: 'grid',
            gap: 8,
            flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('div', {
                  style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx('strong', { className: 'ql-drill-title', style: { fontSize: 13, fontWeight: 800, color: V11.ink }, children: `下钻明细 · ${selectedNode.label}` }),
                    jsx('span', { className: 'ql-num ql-drill-amt', style: { fontSize: 12.5, fontWeight: 750, color: '#1E7311' }, children: `${selectedNode.formattedAmount} (${selectedNode.pctText})` }),
                    selectedNode.uncertain ? jsx('span', {
                      style: { fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: '#FEF3C7', color: '#9A5B06', border: '1px solid #F59E0B' },
                      children: '⚠ 识别存疑 · 点下方改数',
                    }) : null,
                  ],
                }),
                jsx('div', {
                  style: { display: 'inline-flex', alignItems: 'center', gap: 6 },
                  children: [
                    !isTrial && selectedNode.askPrompt ? jsx('button', {
                      type: 'button',
                      className: 'ql-btn-primary ql-drill-btn',
                      'data-qianlai-sankey-drill-ask': selectedNode.id,
                      onClick: () => onAskNode(selectedNode.askPrompt, selectedNode.label),
                      style: { ...V11_PRIMARY_BUTTON, padding: '4px 11px', fontSize: 11.5 },
                      children: '让张姐深度测算 →',
                    }) : null,
                    jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost ql-drill-btn',
                      onClick: () => { setSelectedNodeId(null); setEditItemId(null) },
                      style: { ...V11_GHOST_BUTTON, padding: '3px 8px', fontSize: 11.5 },
                      children: '收起',
                    }),
                  ],
                }),
              ],
            }),
            jsx('p', {
              className: 'ql-drill-insight',
              style: { margin: 0, fontSize: 12, color: selectedNode.uncertain ? '#8A5205' : V11.body, lineHeight: 1.5 },
              children: selectedNode.uncertainReason || selectedNode.insight,
            }),
            selectedNode.drillItems?.length ? jsx('div', {
              style: { display: 'grid', gap: 5 },
              children: selectedNode.drillItems.map(item => {
                const isEditing = isTrial && editItemId === item.id
                const isEditableTrial = isTrial && Boolean(trialDraft?.items.some(ti => ti.id === item.id))
                return jsx('div', {
                  className: 'ql-drill-row',
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 9,
                    background: item.uncertain ? '#FFF8E1' : V11.white,
                    border: item.uncertain ? '1px solid #F59E0B' : `1px solid ${V11.lineSoft}`,
                    fontSize: 12,
                    flexWrap: 'wrap',
                  },
                  children: [
                    jsx('div', {
                      style: { display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0, flex: '1 1 180px', flexWrap: 'wrap' },
                      children: [
                        item.voucherNo ? jsx('span', { className: 'ql-num ql-drill-meta', style: { fontSize: 11, color: V11.muted, fontWeight: 600 }, children: item.voucherNo }) : null,
                        item.date ? jsx('span', { className: 'ql-num ql-drill-meta', style: { fontSize: 11, color: V11.muted }, children: item.date }) : null,
                        jsx('span', { style: { fontWeight: 600, color: V11.ink }, children: item.title }),
                        item.uncertain ? jsx('span', { className: 'ql-drill-meta', style: { fontSize: 11, color: '#B45309' }, children: '（待核对）' }) : null,
                      ],
                    }),
                    isEditing ? jsx('div', {
                      style: { display: 'inline-flex', alignItems: 'center', gap: 5 },
                      children: [
                        jsx('input', {
                          type: 'text',
                          'data-qianlai-sankey-edit-input': item.id,
                          value: editAmountText,
                          onChange: (ev: { target: { value: string } }) => setEditAmountText(ev.target.value),
                          onKeyDown: (ev: KeyboardEvent) => {
                            if (ev.key === 'Enter') {
                              ev.preventDefault()
                              handleSaveEditedTrialItem(item.id)
                            }
                          },
                          style: { width: 92, height: 26, padding: '0 7px', borderRadius: 7, border: `1px solid ${V11.ink}`, fontSize: 12, fontVariantNumeric: 'tabular-nums' },
                        }),
                        jsx('button', {
                          type: 'button',
                          className: 'ql-btn-primary',
                          'data-qianlai-sankey-edit-save': item.id,
                          onClick: () => handleSaveEditedTrialItem(item.id),
                          style: { ...V11_PRIMARY_BUTTON, padding: '3px 9px', fontSize: 11 },
                          children: '确认重算',
                        }),
                        jsx('button', {
                          type: 'button',
                          className: 'ql-btn-ghost',
                          onClick: () => setEditItemId(null),
                          style: { ...V11_GHOST_BUTTON, padding: '2px 6px', fontSize: 11 },
                          children: '取消',
                        }),
                      ],
                    }) : jsx('div', {
                      style: { display: 'inline-flex', alignItems: 'center', gap: 8 },
                      children: [
                        jsx('strong', { className: 'ql-num', style: { color: V11.ink, fontWeight: 750 }, children: item.formattedAmount }),
                        isEditableTrial ? jsx('button', {
                          type: 'button',
                          className: item.uncertain ? 'ql-btn-primary' : 'ql-btn-ghost',
                          'data-qianlai-sankey-edit-btn': item.id,
                          onClick: () => {
                            setEditItemId(item.id)
                            setEditAmountText(String(Math.round(item.amountCents / 100)))
                          },
                          style: item.uncertain
                            ? { ...V11_PRIMARY_BUTTON, padding: '2px 8px', fontSize: 11 }
                            : { ...V11_GHOST_BUTTON, padding: '2px 7px', fontSize: 11 },
                          children: item.uncertain ? '核对改数' : '改数',
                        }) : null,
                      ],
                    }),
                  ],
                }, item.id)
              }),
            }) : null,
          ],
        }) : null,

        // 整图「张姐经营点评」条（正式态与试玩态均实时联动）
        !isEmpty && displayModel.commentary ? jsx('div', {
          'data-qianlai-sankey-commentary': true,
          className: 'ql-sankey-commentary',
          style: {
            padding: '8px 16px',
            background: '#FAFBF9',
            borderTop: `1px solid ${V11.lineSoft}`,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
            lineHeight: 1.55,
            color: V11.body,
            flexShrink: 0,
          },
          children: [
            jsx('span', {
              'aria-hidden': true,
              style: { width: 7, height: 7, borderRadius: '50%', background: displayModel.mode === 'loss' ? V11.coralDeep : '#36A820', flexShrink: 0 },
            }),
            jsx('span', { children: displayModel.commentary }),
          ],
        }) : null,

        // 合规原件「一键存入公司正式账本」转正桥（仅当识别为正规电子发票/规范银行流水时出现，手写草稿与示例绝不出现）
        isTrial && trialDraft?.documentClass === 'formal_compliant' ? jsx('div', {
          'data-qianlai-sankey-formal-bridge': true,
          style: {
            padding: '9px 16px',
            background: V11.greenTint,
            borderTop: `1px solid ${V11.greenBorder}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            fontSize: 12.5,
            flexShrink: 0,
          },
          children: [
            jsx('span', {
              style: { color: V11.ink, fontWeight: 600 },
              children: `✓ 识别到正规业务原件${trialDraft.fileName ? `「${trialDraft.fileName}」` : ''}，可转入公司正式账本入账`,
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary',
              onClick: () => {
                const fname = trialDraft.fileName
                exitTrial()
                if (onPickFiles) {
                  onPickFiles()
                } else {
                  onAskNode(`我刚在沙盘预览了正规原件${fname ? `「${fname}」` : ''}，请帮我核对并正式入账。`, '存入正式账本')
                }
              },
              style: { ...V11_PRIMARY_BUTTON, padding: '5px 13px', fontSize: 12 },
              children: '存入公司正式账本',
            }),
          ],
        }) : null,
      ],
    })
  }
}
