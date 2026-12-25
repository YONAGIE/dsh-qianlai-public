/**
 * 钱来张姐 · 老板工作汇报双 Tab 瓷感弹窗（1221 V2 极简只读 · 翻页大字版）。
 *
 * 硬边界：
 * 1. 极简顶栏：左 2 个中性分段 Tab（本期财税诊断报告 / 全年法定节奏），右仅留 ✕ 关闭按钮（不含打印 PDF 与复制微信摘要）；
 * 2. Tab 1「本期财税诊断报告」采用 4 页翻页式大字简报（01 结论与收支 / 02 红线与减免 / 03 税务预警 / 04 工作清单），一屏看清不下拉；
 * 3. Tab 2「全年法定节奏」采用直白中文状态胶囊 + 顶部「本月重点 / 下个窗口」预告 + 当前月高亮宽列，杜绝难懂抽象符号；
 * 4. 严禁原型调试模拟条；空态与部分取数诚实降级，提供纯前端静态脱敏演示样例（顶部常驻退出条、绝不写库）；
 * 5. 纯汇报零重复操作：弹窗内不放扫码窗、工资编辑表、传回单表单或跳转按钮；
 * 6. 对比度死线：品牌绿 #9AE36D 一律配深炭黑 #1A1C1A；白底状态绿字用 WCAG 达标深绿 #2D5E1E。
 */
import {
  formatCurrency,
  formatMoney,
  V11,
  V11_GHOST_BUTTON,
  V11_PRIMARY_BUTTON,
  v11BadgeStyle,
  v11DotColor,
} from './brand-v11.js'
import type {
  BriefingRadarDimension,
  JsxFn,
  RhythmCell,
  WorkBriefingResult,
  WorkBriefingScope,
} from './rpc-contracts.js'
import { buildDemoWorkBriefing } from './work-briefing-demo.js'

const noopEffect = (): void => {}

type BriefingTab = 'diagnostics' | 'rhythm'

function polarPoint(cx: number, cy: number, radius: number, index: number, total: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total
  return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]
}

function renderRadarSvg(jsx: JsxFn, dimensions: readonly BriefingRadarDimension[], centerMain: string, centerSub: string) {
  const cx = 155
  const cy = 112
  const maxR = 66
  const rings = [0.35, 0.68, 1]
  const total = dimensions.length || 5

  const polygonPoints = (scale: number) =>
    Array.from({ length: total }, (_, i) => {
      const [x, y] = polarPoint(cx, cy, maxR * scale, i, total)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    }).join(' ')

  const dataCoords = dimensions.map((d, i) => {
    const ratio = d.pending || d.score === null ? 0.55 : Math.max(0.18, Math.min(1, d.score / 100))
    return polarPoint(cx, cy, maxR * ratio, i, total)
  })
  const dataPolygon = dataCoords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

  return jsx('svg', {
    viewBox: '0 0 310 226',
    width: 310,
    height: 226,
    role: 'img',
    'aria-label': `五维财税健康参考分雷达图：${centerMain}`,
    style: { display: 'block', width: '100%', maxWidth: 310, height: 'auto', margin: '0 auto' },
    children: [
      ...rings.map((r, idx) => jsx('polygon', {
        points: polygonPoints(r),
        fill: idx === rings.length - 1 ? '#F7FAF5' : 'none',
        stroke: '#DCE4D8',
        strokeWidth: 1.1,
      }, `ring-${idx}`)),
      ...dimensions.map((d, i) => {
        const [ax, ay] = polarPoint(cx, cy, maxR, i, total)
        return jsx('line', {
          x1: cx,
          y1: cy,
          x2: ax.toFixed(1),
          y2: ay.toFixed(1),
          stroke: '#E4EAE0',
          strokeWidth: 1,
        }, `axis-${d.id}`)
      }),
      jsx('polygon', {
        points: dataPolygon,
        fill: 'rgba(154, 227, 109, 0.28)',
        stroke: '#5CBB3A',
        strokeWidth: 2,
        strokeDasharray: dimensions.some(d => d.pending) ? '4 3' : undefined,
      }, 'data-poly'),
      ...dimensions.map((d, i) => {
        const [px, py] = dataCoords[i]!
        const [lx, ly] = polarPoint(cx, cy, maxR + 21, i, total)
        const anchor = Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end'
        return jsx('g', {
          children: [
            jsx('circle', {
              cx: px.toFixed(1),
              cy: py.toFixed(1),
              r: 4.5,
              fill: d.pending ? '#FFFFFF' : (d.deduct > 0 ? '#E5603F' : '#3E8F24'),
              stroke: d.pending ? '#9AA096' : '#FFFFFF',
              strokeWidth: 1.8,
              strokeDasharray: d.pending ? '2 1.5' : undefined,
            }, `dot-${d.id}`),
            jsx('text', {
              x: lx.toFixed(1),
              y: (ly + 4).toFixed(1),
              textAnchor: anchor,
              fontSize: 12,
              fontWeight: 700,
              fill: d.pending ? '#7F867D' : '#1A1C1A',
              children: d.pending ? `${d.label}·待核` : d.label,
            }, `lbl-${d.id}`),
          ],
        }, `pt-${d.id}`)
      }),
      jsx('text', {
        x: cx,
        y: cy - 2,
        textAnchor: 'middle',
        fontSize: 18,
        fontWeight: 800,
        fill: '#1A1C1A',
        children: centerMain,
      }, 'center-main'),
      jsx('text', {
        x: cx,
        y: cy + 16,
        textAnchor: 'middle',
        fontSize: 11,
        fill: '#5F665D',
        children: centerSub,
      }, 'center-sub'),
    ],
  })
}

function renderGaugeRingSvg(jsx: JsxFn, pct: number, status: 'safe' | 'warn' | 'danger', centerText: string) {
  const clamped = Math.max(0, Math.min(100, pct))
  const r = 34
  const circ = 2 * Math.PI * r
  const offset = circ * (1 - clamped / 100)
  const stroke = status === 'danger' ? '#E5603F' : status === 'warn' ? '#D9890A' : '#5CBB3A'
  return jsx('svg', {
    viewBox: '0 0 84 84',
    width: 82,
    height: 82,
    'aria-hidden': true,
    style: { flexShrink: 0, display: 'block' },
    children: [
      jsx('circle', { cx: 42, cy: 42, r, fill: 'none', stroke: '#EAEFE7', strokeWidth: 8 }, 'bg'),
      jsx('circle', {
        cx: 42,
        cy: 42,
        r,
        fill: 'none',
        stroke,
        strokeWidth: 8,
        strokeLinecap: 'round',
        strokeDasharray: circ.toFixed(2),
        strokeDashoffset: offset.toFixed(2),
        transform: 'rotate(-90 42 42)',
      }, 'fg'),
      jsx('text', {
        x: 42,
        y: 47,
        textAnchor: 'middle',
        fontSize: 15,
        fontWeight: 800,
        fill: '#1A1C1A',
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

export function createWorkBriefingModal({
  jsx,
  useState,
  useEffect = noopEffect,
}: {
  jsx: JsxFn
  useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
  useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
}) {
  return function WorkBriefingModal({
    open,
    scope,
    loading,
    error,
    briefing,
    onChangeScope,
    onClose,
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
    const [demoPreview, setDemoPreview] = useState(false)
    const [quarterView, setQuarterView] = useState('ring' as 'ring' | 'bars')
    const [radarDetailOpen, setRadarDetailOpen] = useState(false)
    const [onlyNeedMe, setOnlyNeedMe] = useState(false)
    const [selectedCell, setSelectedCell] = useState(null as { rowName: string; cell: RhythmCell } | null)

    const effectiveBriefing: WorkBriefingResult | null = demoPreview
      ? buildDemoWorkBriefing(briefing?.businessDate)
      : briefing
    const diag = effectiveBriefing?.diagnostics
    const rhythm = effectiveBriefing?.annualRhythm
    const isRealEmpty = !demoPreview && diag?.dataCompleteness === 'empty'
    const isRealPartial = !demoPreview && diag?.dataCompleteness === 'partial'

    const pageCount = diag ? 4 : 2

    useEffect(() => {
      if (!open) {
        setActiveTab('diagnostics')
        setDiagPage(0)
        setDemoPreview(false)
        setQuarterView('ring')
        setRadarDetailOpen(false)
        setOnlyNeedMe(false)
        setSelectedCell(null)
      }
    }, [open])

    useEffect(() => {
      if (!open || typeof window === 'undefined') return undefined
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          onClose()
          return
        }
        if (activeTab !== 'diagnostics' || isRealEmpty) return
        if (ev.key === 'ArrowRight') {
          setDiagPage(prev => Math.min(pageCount - 1, prev + 1))
        } else if (ev.key === 'ArrowLeft') {
          setDiagPage(prev => Math.max(0, prev - 1))
        }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [open, activeTab, isRealEmpty, pageCount, onClose])

    if (!open) return null

    const safePage = Math.max(0, Math.min(pageCount - 1, diagPage))

    const sectionCardStyle = {
      border: `1px solid ${V11.line}`,
      borderRadius: 18,
      padding: '15px 20px',
      background: V11.white,
      display: 'grid',
      gap: 11,
      boxShadow: '0 2px 10px rgba(34, 44, 36, 0.04)',
    }

    const neutralSegWrap = {
      display: 'inline-flex',
      gap: 3,
      padding: 3,
      borderRadius: 999,
      background: '#EFEFEF',
    }

    const neutralSegBtn = (active: boolean) => ({
      border: 'none',
      borderRadius: 999,
      padding: '6px 16px',
      fontSize: 13.5,
      fontWeight: active ? 750 : 550,
      background: active ? V11.white : 'transparent',
      color: active ? V11.ink : '#5F665D',
      boxShadow: active ? '0 1px 4px rgba(20, 26, 20, 0.1)' : 'none',
      cursor: 'pointer',
      font: 'inherit',
    })

    const maxExpenseNum = effectiveBriefing?.topExpenses.reduce((m, e) => {
      const val = Number(e.amount.replace(/,/g, '')) || 0
      return val > m ? val : m
    }, 0) || 1

    const toneBarColor = (tone: 'green' | 'blue' | 'amber' | 'coral' | 'neutral') =>
      tone === 'green' ? '#5CBB3A'
        : tone === 'blue' ? '#5EB4F0'
          : tone === 'amber' ? '#EB9652'
            : tone === 'coral' ? '#E5603F'
              : '#9AA096'

    const checklistBadgeTone = (status: 'pending' | 'in-progress' | 'completed') =>
      status === 'completed' ? 'done' as const
        : status === 'in-progress' ? 'blue' as const
          : 'attention' as const

    const defenseBadgeTone = (tone: 'ok' | 'warn' | 'danger' | 'neutral') =>
      tone === 'ok' ? 'done' as const
        : tone === 'danger' || tone === 'warn' ? 'attention' as const
          : 'neutral' as const

    const renderEmptyState = () => jsx('div', {
      'data-qianlai-briefing-empty': 'true',
      style: {
        margin: '24px auto',
        maxWidth: 560,
        padding: '32px 30px',
        borderRadius: 22,
        background: V11.white,
        border: `1px solid ${V11.line}`,
        boxShadow: '0 8px 24px rgba(34, 44, 36, 0.06)',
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
              style: { margin: 0, fontSize: 14, color: '#5F665D', lineHeight: 1.7, textIndent: '2em' },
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
              padding: '12px 14px',
              borderRadius: 12,
              background: '#F7F8F6',
              border: `1px solid ${V11.lineSoft}`,
              display: 'grid',
              gap: 4,
            },
            children: [
              jsx('span', { style: { fontSize: 12.5, color: '#667068' }, children: slot.label }),
              jsx('strong', { style: { fontSize: 14, color: V11.ink }, children: slot.status }),
            ],
          }, slot.label)),
        }),
        jsx('div', {
          style: { display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: 10 },
          children: jsx('button', {
            type: 'button',
            className: 'ql-btn-primary',
            'data-qianlai-briefing-enter-demo': 'empty',
            onClick: () => {
              setDemoPreview(true)
              setDiagPage(0)
            },
            style: {
              ...V11_PRIMARY_BUTTON,
              borderRadius: 999,
              padding: '10px 24px',
              fontSize: 14.5,
              background: V11.green,
              color: V11.ink,
            },
            children: '查看演示效果 ›',
          }),
        }),
      ],
    })

    const renderDiagnosticsPages = (): {
      readonly slides: readonly { readonly id: string; readonly label: string; readonly render: () => unknown }[]
      readonly currentSlide: { readonly id: string; readonly label: string; readonly render: () => unknown }
    } | null => {
      if (!effectiveBriefing || isRealEmpty) return null

      const overview = diag?.overview

      // 构造 4 个独立翻页定义（不丢任何 1221 数据，按页散开放大，一屏看全）
      const slides: { readonly id: string; readonly label: string; readonly render: () => unknown }[] = [
        {
          id: 'overview',
          label: '01 结论与收支',
          render: () => jsx('div', {
            'data-qianlai-briefing-slide': 'overview',
            style: { display: 'grid', gap: 11 },
            children: [
              // 简洁企业横幅
              jsx('div', {
                'data-qianlai-briefing-banner': 'true',
                style: {
                  padding: '11px 16px',
                  borderRadius: 15,
                  background: 'linear-gradient(95deg, #F4FCE9 0%, #FFFFFF 68%)',
                  border: `1px solid ${V11.greenBorder}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                },
                children: [
                  jsx('div', {
                    style: { display: 'grid', gap: 4, minWidth: 0 },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
                        children: [
                          jsx('strong', { style: { fontSize: 17, fontWeight: 800, color: V11.ink }, children: effectiveBriefing.company }),
                          diag ? jsx('span', {
                            style: { ...v11BadgeStyle(diag.dataCompleteness === 'full' ? 'done' : 'blue'), fontSize: 12.5, padding: '3px 11px' },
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
                              color: '#2D5E1E',
                              cursor: 'pointer',
                            },
                            children: '查看完整样例 ›',
                          }) : null,
                        ],
                      }),
                      jsx('span', {
                        style: { fontSize: 13, color: '#5F665D', lineHeight: 1.5 },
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
                    style: { ...v11BadgeStyle('neutral'), fontSize: 13, fontWeight: 750, padding: '4px 12px', flexShrink: 0 },
                    children: effectiveBriefing.scope === 'week' ? (effectiveBriefing.weekKey || effectiveBriefing.periodKey) : effectiveBriefing.periodKey,
                  }),
                ],
              }),

              // 一句话大字结论
              jsx('div', {
                'data-qianlai-briefing-headline': 'true',
                style: {
                  padding: '12px 18px',
                  borderRadius: 15,
                  background: V11.white,
                  border: `1px solid ${V11.line}`,
                  borderLeft: `5px solid ${effectiveBriefing.hasActivity ? V11.greenDeep : V11.muted}`,
                  display: 'grid',
                  gap: 3,
                },
                children: [
                  jsx('span', {
                    style: { fontSize: 13, fontWeight: 750, color: effectiveBriefing.hasActivity ? '#2D5E1E' : V11.muted },
                    children: effectiveBriefing.hasActivity ? '张姐本期结论' : '本周期无变动提示（免打扰）',
                  }),
                  jsx('strong', { style: { fontSize: 16.5, fontWeight: 800, color: V11.ink, lineHeight: 1.55 }, children: effectiveBriefing.headline }),
                ],
              }),

              // 核心收支 KPI + 结构 + 资金快报
              jsx('section', {
                'aria-label': '经营与资金流向',
                style: sectionCardStyle,
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                    children: [
                      jsx('h4', { style: { margin: 0, fontSize: 16, fontWeight: 800, color: V11.ink }, children: '01 经营与资金流向' }),
                      overview?.mode === 'loss' || overview?.mode === 'expense-only'
                        ? jsx('span', { style: { ...v11BadgeStyle('attention'), fontSize: 12.5 }, children: '收支数字卡（退化态）' })
                        : overview?.mode === 'invoice-only'
                          ? jsx('span', {
                              style: { ...v11BadgeStyle('blue'), fontSize: 12.5 },
                              children: diag?.dataSources.hasStatements ? '收入已录（待补费用凭证）' : '票据收支简卡（待补费用与流水）',
                            })
                          : jsx('span', { style: { ...v11BadgeStyle('done'), fontSize: 12.5 }, children: '利润口径不含增值税' }),
                    ],
                  }),
                  jsx('div', {
                    style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 },
                    children: [
                      {
                        label: '本期营业收入',
                        value: formatCurrency(effectiveBriefing.cashAndProfit.revenue),
                        sub: effectiveBriefing.cashAndProfit.momComparison?.revenueDiffText || '不含税营收口径',
                        accent: false,
                      },
                      {
                        label: '本期成本与费用',
                        value: formatCurrency(effectiveBriefing.cashAndProfit.expense),
                        sub: effectiveBriefing.cashAndProfit.grossMarginText ? `毛利率 ${effectiveBriefing.cashAndProfit.grossMarginText}` : '含业务成本、运营与税费',
                        accent: false,
                      },
                      {
                        label: effectiveBriefing.cashAndProfit.profit.startsWith('-') ? '本期净亏损' : (overview?.mode === 'invoice-only' ? '暂估结余（待核费用）' : '本期净利润'),
                        value: formatCurrency(effectiveBriefing.cashAndProfit.profit),
                        sub: overview?.mode === 'invoice-only'
                          ? '未扣成本、工资与税费'
                          : (effectiveBriefing.cashAndProfit.netMarginText ? `净利率 ${effectiveBriefing.cashAndProfit.netMarginText}` : ''),
                        accent: true,
                      },
                    ].map(kpi => jsx('div', {
                      style: {
                        padding: '12px 15px',
                        borderRadius: 13,
                        background: kpi.accent ? '#F4FCE9' : '#FAFBF9',
                        border: kpi.accent ? `1.5px solid ${V11.greenBorder}` : `1px solid ${V11.lineSoft}`,
                        display: 'grid',
                        gap: 4,
                      },
                      children: [
                        jsx('span', { style: { fontSize: 13, color: V11.muted, fontWeight: 600 }, children: kpi.label }),
                        jsx('strong', {
                          className: 'ql-num',
                          style: {
                            fontSize: 23,
                            fontWeight: 800,
                            letterSpacing: '-0.02em',
                            color: kpi.value.includes('-') ? V11.coralDeep : kpi.accent ? '#2D5E1E' : V11.ink,
                          },
                          children: kpi.value,
                        }),
                        kpi.sub ? jsx('span', { style: { fontSize: 12.5, color: V11.muted, lineHeight: 1.4 }, children: kpi.sub }) : null,
                      ],
                    }, kpi.label)),
                  }),
                  overview && overview.breakdown.length > 0 && overview.mode === 'profit' ? jsx('div', {
                    style: { display: 'grid', gap: 9 },
                    children: [
                      jsx('div', {
                        style: {
                          display: 'flex',
                          height: 12,
                          borderRadius: 999,
                          overflow: 'hidden',
                          background: '#EFF2EC',
                          gap: 2,
                        },
                        children: overview.breakdown.map(b => jsx('div', {
                          style: { width: b.sharePct, minWidth: 8, background: toneBarColor(b.tone) },
                        }, `seg-${b.id}`)),
                      }),
                      jsx('div', {
                        style: { display: 'flex', flexWrap: 'wrap', gap: '8px 18px', fontSize: 13.5, color: V11.body },
                        children: overview.breakdown.map(b => jsx('span', {
                          className: 'ql-num',
                          style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 },
                          children: [
                            jsx('span', { style: { width: 9, height: 9, borderRadius: 999, background: toneBarColor(b.tone) } }),
                            `${b.label} ¥${b.amountYuan}（${b.sharePct}）`,
                          ],
                        }, `chip-${b.id}`)),
                      }),
                    ],
                  }) : null,
                  overview && overview.cashCards.length > 0 ? jsx('div', {
                    style: { display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, overview.cashCards.length)}, minmax(0, 1fr))`, gap: 10 },
                    children: overview.cashCards.map(card => jsx('div', {
                      'data-qianlai-cash-card': card.id,
                      style: {
                        padding: '12px 14px',
                        borderRadius: 12,
                        background: '#FAFBF9',
                        border: `1px solid ${V11.lineSoft}`,
                        display: 'grid',
                        gap: 4,
                      },
                      children: [
                        jsx('span', { style: { fontSize: 12.5, color: V11.muted }, children: card.label }),
                        jsx('strong', { className: 'ql-num', style: { fontSize: 16.5, fontWeight: 800, color: card.tone === 'warn' ? V11.coralDeep : V11.ink }, children: card.value }),
                        jsx('span', { style: { fontSize: 12, color: V11.muted, lineHeight: 1.4 }, children: card.note }),
                      ],
                    }, card.id)),
                  }) : null,
                  effectiveBriefing.topExpenses.length > 0 ? jsx('div', {
                    style: { display: 'grid', gap: 7, paddingTop: 4, borderTop: `1px solid ${V11.lineSoft}` },
                    children: [
                      jsx('span', { style: { fontSize: 13.5, fontWeight: 750, color: V11.ink }, children: '主要支出 Top 3' }),
                      jsx('div', {
                        style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 },
                        children: effectiveBriefing.topExpenses.slice(0, 3).map((exp, idx) => {
                          const num = Number(exp.amount.replace(/,/g, '')) || 0
                          const pctW = Math.max(10, Math.round((num / maxExpenseNum) * 100))
                          return jsx('div', {
                            style: { display: 'grid', gap: 5 },
                            children: [
                              jsx('div', {
                                style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 13 },
                                children: [
                                  jsx('span', { style: { fontWeight: 650, color: V11.ink }, children: `${idx + 1}. ${exp.label}` }),
                                  jsx('span', { className: 'ql-num', style: { color: V11.body, fontWeight: 700 }, children: `¥${formatMoney(exp.amount)} (${exp.shareOfExpense})` }),
                                ],
                              }),
                              jsx('div', {
                                style: { height: 6, borderRadius: 999, background: '#EFF2EC', overflow: 'hidden' },
                                children: jsx('div', {
                                  style: {
                                    width: `${pctW}%`,
                                    height: '100%',
                                    borderRadius: 999,
                                    background: idx === 0 ? '#E5694B' : idx === 1 ? '#EB9652' : '#8EB57E',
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
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                children: [
                  jsx('h4', { style: { margin: 0, fontSize: 17, fontWeight: 800, color: V11.ink }, children: '02 全局税务红线体检' }),
                  jsx('span', {
                    style: { ...v11BadgeStyle(diag.taxThresholds.quarterVat.status === 'safe' ? 'done' : 'attention'), fontSize: 13, padding: '4px 12px' },
                    children: diag.taxThresholds.quarterVat.statusLabel,
                  }),
                ],
              }),
              jsx('div', {
                style: { display: 'grid', gridTemplateColumns: 'minmax(290px, 0.92fr) 1.28fr', gap: 16, alignItems: 'start' },
                children: [
                  // 左卡：五维健康参考分雷达
                  jsx('div', {
                    'data-qianlai-health-radar': 'true',
                    style: {
                      padding: '16px 18px',
                      borderRadius: 16,
                      background: '#FAFBF9',
                      border: `1px solid ${V11.lineSoft}`,
                      display: 'grid',
                      gap: 10,
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                        children: [
                          jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: '五维财税健康参考分' }),
                          jsx('button', {
                            type: 'button',
                            className: 'ql-btn-ghost',
                            'data-qianlai-radar-detail-toggle': 'true',
                            onClick: () => setRadarDetailOpen(prev => !prev),
                            style: {
                              border: `1px solid ${V11.line}`,
                              background: V11.white,
                              borderRadius: 999,
                              padding: '5px 13px',
                              font: 'inherit',
                              fontSize: 12.5,
                              fontWeight: 650,
                              color: V11.ink,
                              cursor: 'pointer',
                            },
                            children: radarDetailOpen ? '收起明细' : '看核验明细',
                          }),
                        ],
                      }),
                      radarDetailOpen
                        ? jsx('div', {
                            'data-qianlai-radar-detail-panel': 'true',
                            style: { display: 'grid', gap: 8 },
                            children: diag.healthRadar.dimensions.map(dim => jsx('div', {
                              style: {
                                padding: '9px 12px',
                                borderRadius: 10,
                                background: V11.white,
                                border: `1px solid ${V11.lineSoft}`,
                                display: 'grid',
                                gap: 3,
                                fontSize: 13,
                              },
                              children: [
                                jsx('div', {
                                  style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
                                  children: [
                                    jsx('strong', { style: { color: V11.ink }, children: dim.label }),
                                    jsx('span', {
                                      className: 'ql-num',
                                      style: { fontWeight: 750, color: dim.pending ? V11.muted : dim.deduct > 0 ? V11.coralDeep : '#2D5E1E' },
                                      children: dim.pending ? '待核' : (dim.deduct > 0 ? `${dim.score} 分（-${dim.deduct}）` : `${dim.score} 分`),
                                    }),
                                  ],
                                }),
                                jsx('span', { style: { color: V11.muted, fontSize: 12.5, lineHeight: 1.45 }, children: dim.summary }),
                              ],
                            }, `dim-${dim.id}`)),
                          })
                        : renderRadarSvg(
                            jsx,
                            diag.healthRadar.dimensions,
                            diag.healthRadar.overallScore !== null ? `${diag.healthRadar.overallScore} 分` : `已核 ${diag.healthRadar.evaluatedCount}/5 维`,
                            diag.healthRadar.overallScore !== null ? '5 维综合参考' : '缺项不造假分',
                          ),
                      diag.healthRadar.pendingHint ? jsx('p', {
                        style: { margin: 0, fontSize: 13, color: '#2D5E1E', textAlign: 'center', fontWeight: 650 },
                        children: diag.healthRadar.pendingHint,
                      }) : null,
                      jsx('p', {
                        'data-qianlai-radar-disclaimer': 'true',
                        style: { margin: 0, fontSize: 12, color: '#667068', lineHeight: 1.5, borderTop: `1px solid ${V11.lineSoft}`, paddingTop: 9 },
                        children: diag.healthRadar.disclaimer,
                      }),
                    ],
                  }),

                  // 右列：30 万 / 500 万双红线环 + 法定减免测算
                  jsx('div', {
                    style: { display: 'grid', gap: 9 },
                    children: [
                      // 30 万免税线
                      jsx('div', {
                        'data-qianlai-quarter-vat-card': 'true',
                        style: {
                          padding: '12px 15px',
                          borderRadius: 14,
                          background: '#FAFBF9',
                          border: `1px solid ${V11.lineSoft}`,
                          display: 'grid',
                          gap: 8,
                        },
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
                            children: [
                              jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: `${diag.taxThresholds.quarterVat.quarterKey} · 30 万免税线` }),
                              jsx('button', {
                                type: 'button',
                                className: 'ql-btn-ghost',
                                'data-qianlai-quarter-view-toggle': 'true',
                                onClick: () => setQuarterView(prev => prev === 'ring' ? 'bars' : 'ring'),
                                style: {
                                  border: `1px solid ${V11.line}`,
                                  background: V11.white,
                                  borderRadius: 999,
                                  padding: '4px 13px',
                                  font: 'inherit',
                                  fontSize: 12.5,
                                  fontWeight: 650,
                                  color: V11.ink,
                                  cursor: 'pointer',
                                },
                                children: quarterView === 'ring' ? '看月度柱状' : '看进度环',
                              }),
                            ],
                          }),
                          quarterView === 'ring'
                            ? jsx('div', {
                                style: { display: 'flex', alignItems: 'center', gap: 16 },
                                children: [
                                  renderGaugeRingSvg(jsx, diag.taxThresholds.quarterVat.usedPct, diag.taxThresholds.quarterVat.status, `${diag.taxThresholds.quarterVat.usedPct}%`),
                                  jsx('div', {
                                    style: { display: 'grid', gap: 4, minWidth: 0 },
                                    children: [
                                      jsx('strong', { className: 'ql-num', style: { fontSize: 16, fontWeight: 800, color: V11.ink }, children: `已用 ¥${diag.taxThresholds.quarterVat.usedYuan} / ¥300,000.00` }),
                                      jsx('span', { className: 'ql-num', style: { fontSize: 14, color: '#2D5E1E', fontWeight: 700 }, children: `剩余免征空间 ¥${diag.taxThresholds.quarterVat.remainingYuan}` }),
                                      jsx('span', { style: { fontSize: 12.5, color: V11.muted }, children: `普票/未开票 ¥${diag.taxThresholds.quarterVat.ordinarySalesYuan} · 专票 ¥${diag.taxThresholds.quarterVat.specialSalesYuan}` }),
                                    ],
                                  }),
                                ],
                              })
                            : jsx('div', {
                                'data-qianlai-quarter-bars': 'true',
                                style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, alignItems: 'end', height: 96, paddingTop: 6 },
                                children: diag.taxThresholds.quarterVat.months.map(pt => jsx('div', {
                                  style: { display: 'grid', justifyItems: 'center', gap: 5 },
                                  children: [
                                    jsx('span', { className: 'ql-num', style: { fontSize: 12.5, color: V11.body, fontWeight: 700 }, children: `¥${pt.amountYuan.replace(/\.00$/, '')}` }),
                                    jsx('div', {
                                      style: { width: 34, height: 48, borderRadius: 7, background: '#EAEFE7', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' },
                                      children: jsx('div', {
                                        style: { width: '100%', height: `${pt.pctOfMax}%`, background: V11.greenDeep, borderRadius: 7 },
                                      }),
                                    }),
                                    jsx('span', { style: { fontSize: 13, fontWeight: 600, color: V11.muted }, children: pt.label }),
                                  ],
                                }, pt.month)),
                              }),
                          jsx('p', { style: { margin: 0, fontSize: 12, color: V11.muted, lineHeight: 1.5 }, children: diag.taxThresholds.quarterVat.ruleNote }),
                        ],
                      }),

                      // 500 万红线
                      jsx('div', {
                        'data-qianlai-500w-card': 'true',
                        style: {
                          padding: '11px 15px',
                          borderRadius: 14,
                          background: '#FAFBF9',
                          border: `1px solid ${V11.lineSoft}`,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 14,
                        },
                        children: [
                          renderGaugeRingSvg(jsx, diag.taxThresholds.rolling12m500w.usedPct, diag.taxThresholds.rolling12m500w.status, `${diag.taxThresholds.rolling12m500w.usedPct}%`),
                          jsx('div', {
                            style: { display: 'grid', gap: 4, minWidth: 0 },
                            children: [
                              jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: '近 12 个月 500 万一般纳税人红线' }),
                              jsx('span', { className: 'ql-num', style: { fontSize: 14.5, fontWeight: 700, color: V11.body }, children: `累计 ¥${diag.taxThresholds.rolling12m500w.usedYuan} / ¥5,000,000.00` }),
                              jsx('span', { style: { fontSize: 12.5, color: V11.muted }, children: `${diag.taxThresholds.rolling12m500w.statusLabel}（窗口 ${diag.taxThresholds.rolling12m500w.windowLabel}）` }),
                            ],
                          }),
                        ],
                      }),

                      // 法定减免测算
                      diag.taxSavings.hasAnyItem ? jsx('div', {
                        'data-qianlai-tax-savings': 'true',
                        style: {
                          padding: '11px 15px',
                          borderRadius: 14,
                          background: 'linear-gradient(90deg, #F4FCE9 0%, #FAFDF7 100%)',
                          border: `1.5px solid ${V11.greenBorder}`,
                          display: 'grid',
                          gap: 6,
                        },
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                            children: [
                              jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: '法定减免参考测算' }),
                              jsx('strong', { className: 'ql-num', style: { fontSize: 20, fontWeight: 800, color: '#2D5E1E' }, children: `预计省税 ¥${diag.taxSavings.totalEstimatedYuan}` }),
                            ],
                          }),
                          ...diag.taxSavings.items.map(item => jsx('div', {
                            style: {
                              padding: '9px 12px',
                              borderRadius: 10,
                              background: item.muted ? '#F2F4F1' : V11.white,
                              border: `1px solid ${item.muted ? V11.lineSoft : '#DDECD2'}`,
                              display: 'grid',
                              gap: 3,
                            },
                            children: [
                              jsx('div', {
                                style: { display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13.5 },
                                children: [
                                  jsx('span', { style: { fontWeight: 700, color: item.muted ? V11.muted : V11.ink }, children: item.title }),
                                  jsx('strong', {
                                    className: 'ql-num',
                                    style: { fontSize: 14.5, color: item.muted ? V11.muted : '#2D5E1E' },
                                    children: item.savedYuan === '免征资格' ? item.savedYuan : `¥${item.savedYuan}`,
                                  }),
                                ],
                              }),
                              jsx('span', { style: { fontSize: 12.5, color: V11.muted, lineHeight: 1.45 }, children: item.basis }),
                            ],
                          }, item.id)),
                        ],
                      }) : null,
                    ],
                  }),
                ],
              }),
            ],
          }),
        })

        slides.push({
          id: 'defense',
          label: '03 税务预警',
          render: () => jsx('section', {
            'aria-label': '税务情况预警',
            'data-qianlai-briefing-slide': 'defense',
            style: sectionCardStyle,
            children: [
              jsx('h4', { style: { margin: 0, fontSize: 17, fontWeight: 800, color: V11.ink }, children: '03 税务情况预警' }),
              jsx('div', {
                style: { display: 'grid', gridTemplateColumns: 'minmax(240px, 285px) 1fr', gap: 16, alignItems: 'stretch' },
                children: [
                  jsx('div', {
                    style: {
                      padding: '20px 20px',
                      borderRadius: 16,
                      background: 'linear-gradient(155deg, #171F19 0%, #243328 100%)',
                      color: '#F3F7F2',
                      display: 'grid',
                      gap: 16,
                      alignContent: 'space-between',
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'grid', gap: 8 },
                        children: [
                          jsx('span', { style: { fontSize: 12.5, color: '#9AE36D', fontWeight: 750 }, children: '主管税务信息（只读）' }),
                          jsx('strong', { style: { fontSize: 16.5, lineHeight: 1.5, color: '#FFFFFF', wordBreak: 'keep-all', overflowWrap: 'break-word' }, children: diag.riskDefenses.taxAuthority }),
                        ],
                      }),
                      jsx('div', {
                        style: { display: 'grid', gap: 7, fontSize: 13.5, color: '#D3DDD2' },
                        children: [
                          jsx('span', { children: `纳税人身份：${diag.riskDefenses.taxpayerIdentity}` }),
                          jsx('span', { children: `咨询热线：${diag.riskDefenses.hotline}` }),
                          jsx('span', { className: 'ql-num', children: `核验日期：${diag.riskDefenses.snapshotDate}` }),
                        ],
                      }),
                    ],
                  }),
                  jsx('div', {
                    style: { display: 'grid', gap: 12 },
                    children: diag.riskDefenses.items.map(def => jsx('div', {
                      style: {
                        padding: '16px 18px',
                        borderRadius: 14,
                        background: '#FAFBF9',
                        border: `1px solid ${V11.lineSoft}`,
                        display: 'grid',
                        gap: 7,
                      },
                      children: [
                        jsx('div', {
                          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                          children: [
                            jsx('strong', { style: { fontSize: 15.5, fontWeight: 800, color: V11.ink }, children: def.title }),
                            jsx('span', { style: { ...v11BadgeStyle(defenseBadgeTone(def.tone)), fontSize: 13, padding: '4px 12px' }, children: def.statusLabel }),
                          ],
                        }),
                        jsx('span', { style: { fontSize: 14, color: V11.body, lineHeight: 1.6 }, children: def.detail }),
                      ],
                    }, def.id)),
                  }),
                ],
              }),
            ],
          }),
        })
      }

      slides.push({
        id: 'checklist',
        label: diag ? '04 工作清单' : '02 工作清单',
        render: () => jsx('section', {
          'aria-label': '张姐日常工作清单',
          'data-qianlai-briefing-slide': 'checklist',
          style: sectionCardStyle,
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
              children: [
                jsx('h4', { style: { margin: 0, fontSize: 17, fontWeight: 800, color: V11.ink }, children: `${diag ? '04' : '02'} 张姐日常工作清单` }),
                jsx('div', {
                  style: { display: 'inline-flex', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle('done'), fontSize: 13, padding: '4px 12px' }, children: `已记 ${effectiveBriefing.workDone.voucherCount} 张凭证` }),
                    jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle('neutral'), fontSize: 13, padding: '4px 12px' }, children: `归档 ${effectiveBriefing.workDone.materialCount} 份材料` }),
                    jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle(effectiveBriefing.workDone.periodClosed ? 'done' : 'blue'), fontSize: 13, padding: '4px 12px' }, children: effectiveBriefing.workDone.periodClosed ? '已结账锁月' : `月度进度 ${effectiveBriefing.workDone.completedSteps}/${effectiveBriefing.workDone.totalSteps}` }),
                  ],
                }),
              ],
            }),
            jsx('ul', {
              style: { margin: 0, paddingLeft: 20, display: 'grid', gap: 6, fontSize: 14.5, color: V11.body, lineHeight: 1.6 },
              children: effectiveBriefing.workDone.bullets.map((b, i) => jsx('li', { children: b }, `wd-${i}`)),
            }),
            diag && diag.checklist.items.length > 0
              ? jsx('div', {
                  style: { display: 'grid', gap: 9, paddingTop: 4 },
                  children: diag.checklist.items.map(item => jsx('div', {
                    'data-qianlai-checklist-status': item.status,
                    style: {
                      padding: '13px 16px',
                      borderRadius: 13,
                      background: item.status === 'completed' ? '#F5FAF3' : item.urgent ? V11.coralTint : '#FAFBF9',
                      border: `1px solid ${item.status === 'completed' ? V11.greenBorder : item.urgent ? V11.coralBorder : V11.lineSoft}`,
                      display: 'grid',
                      gap: 4,
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                        children: [
                          jsx('div', {
                            style: { display: 'inline-flex', alignItems: 'center', gap: 8 },
                            children: [
                              jsx('span', { style: { width: 8, height: 8, borderRadius: '50%', background: v11DotColor(checklistBadgeTone(item.status)), flexShrink: 0 } }),
                              jsx('strong', { style: { fontSize: 14.5, color: V11.ink }, children: item.title }),
                            ],
                          }),
                          jsx('span', { style: { ...v11BadgeStyle(checklistBadgeTone(item.status)), fontSize: 12.5, padding: '3px 11px' }, children: item.statusLabel }),
                        ],
                      }),
                      jsx('span', { style: { fontSize: 13.5, color: V11.muted, paddingLeft: 16, lineHeight: 1.5 }, children: item.detail }),
                    ],
                  }, item.id)),
                })
              : jsx('p', { style: { margin: 0, fontSize: 15, color: '#2D5E1E', fontWeight: 700 }, children: '✓ 当前暂无阻塞待办，账务与报税进度正常。' }),
            jsx('p', {
              style: { margin: '4px 0 0', fontSize: 12.5, color: V11.weak, lineHeight: 1.5 },
              children: effectiveBriefing.boundaryNote,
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

      // 提炼顶部大字「本月重点」与「下个大征期预告」，让老板进来看第一眼就明白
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
          minHeight: 28,
          borderRadius: 7,
          border: '1px solid transparent',
          font: 'inherit',
          fontSize: isCurr ? 12.5 : 11.5,
          fontWeight: 700,
          cursor: cell.state === 'before-start' ? 'default' : 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '2px 4px',
          whiteSpace: 'nowrap' as const,
        }
        if (cell.state === 'done-receipt') return { ...base, background: '#E5F6DC', color: '#1D6B36', borderColor: '#C5E6B4' }
        if (cell.state === 'done-auto') return { ...base, background: '#EEF7E9', color: '#2D5E1E' }
        if (cell.state === 'overdue') return { ...base, background: V11.coralTint, color: '#C94429', borderColor: V11.coralBorder, fontWeight: 800 }
        if (cell.state === 'due-now') return { ...base, background: '#E7F3FE', color: '#1A5699', borderColor: '#B5D6F6', fontWeight: 800 }
        if (cell.state === 'planned') return { ...base, background: isCurr ? '#F1F7EC' : '#F6F7F5', color: '#555E54', fontWeight: 600 }
        if (cell.state === 'before-start') return { ...base, background: '#F6F7F6', color: '#C4C9C2', fontWeight: 500 }
        return { ...base, background: 'transparent', color: '#B4BBB2', fontWeight: 500 }
      }

      const tierBg = (key: 'redline' | 'coop' | 'auto') =>
        key === 'redline' ? '#FFF5F2' : key === 'coop' ? '#F5F7F4' : '#EFF9EC'

      return jsx('div', {
        'data-qianlai-rhythm-tab': 'true',
        style: { display: 'grid', gap: 10 },
        children: [
          // 顶部直白大字摘要：本月重点 + 下月预告
          jsx('div', {
            style: {
              padding: '11px 16px',
              borderRadius: 15,
              background: 'linear-gradient(95deg, #F4FCE9 0%, #FFFFFF 70%)',
              border: `1.5px solid ${V11.greenBorder}`,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 12,
            },
            children: [
              jsx('div', {
                style: { display: 'grid', gap: 4 },
                children: [
                  jsx('span', { style: { fontSize: 12.5, fontWeight: 750, color: '#2D5E1E' }, children: `本月（${rhythm.currentMonth} 月）重点关注` }),
                  jsx('strong', {
                    style: { fontSize: 15, fontWeight: 800, color: V11.ink, lineHeight: 1.45 },
                    children: dueThisMonth.length > 0
                      ? dueThisMonth.map(r => r.name).join('、')
                      : '本月暂无待办红线事项，其余由张姐托管。',
                  }),
                ],
              }),
              jsx('div', {
                style: { display: 'grid', gap: 4 },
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
              padding: '11px 16px',
              borderRadius: 14,
              background: V11.white,
              border: `1px solid ${V11.line}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13 },
                children: [
                  jsx('span', { style: { padding: '3px 10px', borderRadius: 999, background: '#E5F6DC', color: '#1D6B36', fontWeight: 700 }, children: '已办 / 托管✓' }),
                  jsx('span', { style: { padding: '3px 10px', borderRadius: 999, background: V11.coralTint, color: '#C94429', fontWeight: 700 }, children: '待补（超期未见回执）' }),
                  jsx('span', { style: { padding: '3px 10px', borderRadius: 999, background: '#E7F3FE', color: '#1A5699', fontWeight: 700 }, children: '本月办 / 记账中' }),
                  jsx('span', { style: { padding: '3px 10px', borderRadius: 999, background: '#F6F7F6', color: '#7F867D', fontWeight: 600 }, children: '— 起账前 · 不报 无需申报' }),
                ],
              }),
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
                children: [
                  jsx('button', {
                    type: 'button',
                    'data-qianlai-rhythm-need-me': 'true',
                    'aria-pressed': onlyNeedMe,
                    onClick: () => setOnlyNeedMe(prev => !prev),
                    style: {
                      borderRadius: 999,
                      border: `1.5px solid ${onlyNeedMe ? V11.ink : V11.line}`,
                      background: onlyNeedMe ? V11.ink : V11.white,
                      color: onlyNeedMe ? V11.white : V11.ink,
                      padding: '7px 16px',
                      font: 'inherit',
                      fontSize: 13.5,
                      fontWeight: 750,
                      cursor: 'pointer',
                    },
                    children: onlyNeedMe ? '✓ 只看需我出面' : '只看需我出面',
                  }),
                  jsx('span', {
                    className: 'ql-num',
                    style: { ...v11BadgeStyle('neutral'), fontSize: 13, padding: '5px 12px', fontWeight: 700 },
                    children: `${rhythm.year} 年 · 动态办税日历`,
                  }),
                ],
              }),
            ],
          }),

          // 三梯队 12 月直白中文矩阵
          jsx('div', {
            style: {
              borderRadius: 16,
              border: `1px solid ${V11.line}`,
              background: V11.white,
              overflowX: 'auto',
            },
            children: jsx('table', {
              style: { width: '100%', minWidth: 820, borderCollapse: 'collapse', fontSize: 13 },
              children: [
                jsx('thead', {
                  children: jsx('tr', {
                    style: { borderBottom: `1px solid ${V11.line}`, background: '#FAFBF9' },
                    children: [
                      jsx('th', { style: { textAlign: 'left', padding: '11px 14px', fontSize: 13.5, fontWeight: 800, color: V11.ink, minWidth: 215 }, children: '财税事项（点任意格看详情）' }),
                      ...Array.from({ length: 12 }, (_, idx) => {
                        const m = idx + 1
                        const isCurr = m === rhythm.currentMonth
                        return jsx('th', {
                          className: 'ql-num',
                          style: {
                            padding: '10px 4px',
                            textAlign: 'center',
                            fontSize: isCurr ? 13.5 : 12.5,
                            fontWeight: isCurr ? 800 : 650,
                            color: isCurr ? '#1D6B36' : V11.muted,
                            background: isCurr ? '#E9F6E2' : 'transparent',
                            minWidth: isCurr ? 70 : 48,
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
                    ...tier.rows.map(row => jsx('tr', {
                      style: { borderTop: `1px solid ${V11.lineSoft}` },
                      children: [
                        jsx('td', {
                          style: { padding: '6px 14px', color: V11.ink },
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
                          return jsx('td', {
                            style: {
                              padding: '5px 3px',
                              textAlign: 'center',
                              background: isCurr ? 'rgba(233, 246, 226, 0.55)' : 'transparent',
                            },
                            children: jsx('button', {
                              type: 'button',
                              'data-qianlai-rhythm-cell': `${row.id}-${cell.month}`,
                              disabled: cell.state === 'before-start',
                              title: `${row.name} · ${rhythm.year}年${cell.month}月：${cell.label}`,
                              onClick: () => setSelectedCell({ rowName: row.name, cell }),
                              style: cellStyle(cell, isCurr),
                              children: rhythmCellShortTag(cell),
                            }),
                          }, `${row.id}-${cell.month}`)
                        }),
                      ],
                    }, row.id)),
                  ]),
                }),
              ],
            }),
          }),

          // 只读单元格说明卡
          selectedCell ? jsx('div', {
            'data-qianlai-rhythm-detail': 'true',
            style: {
              padding: '14px 18px',
              borderRadius: 14,
              background: V11.white,
              border: `1.5px solid ${V11.greenBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 14,
            },
            children: [
              jsx('div', {
                style: { display: 'grid', gap: 4 },
                children: [
                  jsx('strong', { style: { fontSize: 15, color: V11.ink }, children: `${selectedCell.rowName} · ${rhythm.year}年${selectedCell.cell.month}月（${selectedCell.cell.label}）` }),
                  jsx('span', { style: { fontSize: 13.5, color: V11.body, lineHeight: 1.5 }, children: selectedCell.cell.detail }),
                ],
              }),
              jsx('button', {
                type: 'button',
                className: 'ql-btn-ghost',
                onClick: () => setSelectedCell(null),
                style: { ...V11_GHOST_BUTTON, borderRadius: 999, padding: '6px 15px', fontSize: 13 },
                children: '收起',
              }),
            ],
          }) : null,
        ],
      })
    }

    const diagDeck = activeTab === 'diagnostics' && !loading && !error && !isRealEmpty && effectiveBriefing
      ? renderDiagnosticsPages()
      : null

    return jsx('div', {
      role: 'dialog',
      'aria-modal': true,
      'aria-label': '张姐工作汇报',
      'data-qianlai-briefing-modal': 'true',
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
        padding: '18px 16px',
        boxSizing: 'border-box',
      },
      children: jsx('div', {
        style: {
          width: 'min(1060px, calc(100vw - 28px))',
          height: 'min(780px, calc(100vh - 28px))',
          background: '#F3F5F7',
          border: `1px solid ${V11.line}`,
          borderRadius: 24,
          boxShadow: '0 24px 64px rgba(18, 26, 18, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: V11.ink,
          fontSize: 14,
        },
        children: [
          // 极简顶栏：左 Logo 标 + 2 个平级 Tab；右仅留 ✕（不含打印/复制）
          jsx('header', {
            'data-qianlai-briefing-header': 'true',
            style: {
              padding: '13px 20px',
              background: 'rgba(255, 255, 255, 0.96)',
              borderBottom: `1px solid ${V11.line}`,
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
                    style: { display: 'inline-flex', alignItems: 'center', gap: 8 },
                    children: [
                      jsx('span', { 'aria-hidden': true, style: { width: 11, height: 11, borderRadius: 999, background: V11.green, border: `1px solid ${V11.greenDeep}` } }),
                      jsx('strong', { style: { fontSize: 16.5, fontWeight: 800, color: '#000000' }, children: '张姐工作汇报' }),
                    ],
                  }),
                  jsx('div', {
                    role: 'tablist',
                    'aria-label': '汇报视图切换',
                    style: neutralSegWrap,
                    children: [
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': activeTab === 'diagnostics',
                        'data-qianlai-briefing-tab': 'diagnostics',
                        onClick: () => setActiveTab('diagnostics'),
                        style: neutralSegBtn(activeTab === 'diagnostics'),
                        children: '本期财税诊断报告',
                      }),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': activeTab === 'rhythm',
                        'data-qianlai-briefing-tab': 'rhythm',
                        onClick: () => setActiveTab('rhythm'),
                        style: neutralSegBtn(activeTab === 'rhythm'),
                        children: '全年法定节奏',
                      }),
                    ],
                  }),
                  activeTab === 'diagnostics' && !demoPreview && !isRealEmpty ? jsx('div', {
                    role: 'tablist',
                    'aria-label': '汇报周期切换',
                    style: neutralSegWrap,
                    children: [
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': scope === 'month',
                        'data-qianlai-briefing-scope': 'month',
                        disabled: loading,
                        onClick: () => {
                          setDiagPage(0)
                          onChangeScope('month')
                        },
                        style: { ...neutralSegBtn(scope === 'month'), padding: '5px 12px', fontSize: 12.5 },
                        children: '月度',
                      }),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': scope === 'week',
                        'data-qianlai-briefing-scope': 'week',
                        disabled: loading,
                        onClick: () => {
                          setDiagPage(0)
                          onChangeScope('week')
                        },
                        style: { ...neutralSegBtn(scope === 'week'), padding: '5px 12px', fontSize: 12.5 },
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
                  borderRadius: 999,
                  width: 36,
                  height: 36,
                  padding: 0,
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
              padding: '9px 20px',
              background: '#EEF7E9',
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
                style: { color: '#2D5E1E', fontWeight: 700 },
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
                  borderRadius: 999,
                  padding: '5px 14px',
                  fontSize: 12.5,
                  background: V11.white,
                  color: V11.ink,
                },
                children: '退出演示 · 返回真实状态',
              }),
            ],
          }) : null,

          // 主体内容区（Tab 1 一页一主题散开呈现；Tab 2 清晰矩阵一屏全览）
          jsx('div', {
            style: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '14px 20px 16px', display: 'grid', gap: 11, alignContent: 'start' },
            children: loading && !effectiveBriefing
              ? jsx('div', { style: { padding: '54px 12px', textAlign: 'center', fontSize: 15, color: V11.muted }, children: '正在从本机账本核算确定性数据…' })
              : error && !demoPreview
                ? jsx('div', { style: { padding: '20px 16px', borderRadius: 14, background: V11.coralTint, border: `1px solid ${V11.coralBorder}`, color: V11.ink, fontSize: 14.5 }, children: error })
                : activeTab === 'rhythm'
                  ? renderRhythmTab()
                  : isRealEmpty
                    ? renderEmptyState()
                    : diagDeck?.currentSlide.render() ?? null,
          }),

          // Tab 1 底部翻页控制条（支持点击页签、上一页/下一页与键盘 ←/→ 翻页，零长条下拉）
          diagDeck ? jsx('footer', {
            'data-qianlai-briefing-pager': 'true',
            style: {
              padding: '12px 22px',
              background: 'rgba(255, 255, 255, 0.96)',
              borderTop: `1px solid ${V11.line}`,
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
                className: 'ql-btn-ghost',
                'data-qianlai-briefing-prev': 'true',
                disabled: safePage === 0,
                onClick: () => setDiagPage(prev => Math.max(0, prev - 1)),
                style: {
                  ...V11_GHOST_BUTTON,
                  borderRadius: 999,
                  padding: '8px 18px',
                  fontSize: 13.5,
                  fontWeight: 700,
                  opacity: safePage === 0 ? 0.45 : 1,
                  cursor: safePage === 0 ? 'default' : 'pointer',
                },
                children: '← 上一页',
              }),
              jsx('div', {
                role: 'tablist',
                'aria-label': '简报翻页导航',
                style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
                children: diagDeck.slides.map((slide, idx) => {
                  const isCurr = idx === safePage
                  return jsx('button', {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': isCurr,
                    'data-qianlai-briefing-page': String(idx),
                    onClick: () => setDiagPage(idx),
                    style: {
                      borderRadius: 999,
                      border: isCurr ? `1px solid ${V11.ink}` : `1px solid ${V11.line}`,
                      background: isCurr ? V11.ink : V11.white,
                      color: isCurr ? V11.white : V11.body,
                      padding: '6px 14px',
                      font: 'inherit',
                      fontSize: 13,
                      fontWeight: isCurr ? 750 : 600,
                      cursor: 'pointer',
                    },
                    children: slide.label,
                  }, slide.id)
                }),
              }),
              safePage < diagDeck.slides.length - 1
                ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    'data-qianlai-briefing-next': 'true',
                    onClick: () => setDiagPage(prev => Math.min(diagDeck.slides.length - 1, prev + 1)),
                    style: {
                      ...V11_PRIMARY_BUTTON,
                      borderRadius: 999,
                      padding: '8px 20px',
                      fontSize: 13.5,
                      fontWeight: 750,
                      background: V11.green,
                      color: V11.ink,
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
                      borderRadius: 999,
                      padding: '8px 20px',
                      fontSize: 13.5,
                      fontWeight: 750,
                      background: V11.green,
                      color: V11.ink,
                    },
                    children: '看全年法定节奏 →',
                  }),
            ],
          }) : null,
        ],
      }),
    })
  }
}
