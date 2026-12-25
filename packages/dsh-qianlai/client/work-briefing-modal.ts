/**
 * 钱来张姐 · 老板工作汇报双 Tab 瓷感弹窗（1221 V2 极简只读版）。
 *
 * 硬边界：
 * 1. 极简顶栏：左 2 个中性分段 Tab（本期财税诊断报告 / 全年法定节奏），右仅留 ✕ 关闭按钮（不含打印 PDF 与复制微信摘要）；
 * 2. 严禁原型调试模拟条；空态与部分取数诚实降级，提供纯前端静态脱敏演示样例（顶部常驻退出条、绝不写库）；
 * 3. 纯汇报零重复操作：弹窗内不放扫码窗、工资编辑表、传回单表单或跳转按钮；
 * 4. 对比度死线：品牌绿 #9AE36D 一律配深炭黑 #1A1C1A；白底状态绿字用 WCAG 达标深绿 #2D5E1E。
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
  const cx = 140
  const cy = 102
  const maxR = 58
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
    viewBox: '0 0 280 206',
    width: 280,
    height: 206,
    role: 'img',
    'aria-label': `五维财税健康参考分雷达图：${centerMain}`,
    style: { display: 'block', width: '100%', maxWidth: 280, height: 'auto', margin: '0 auto' },
    children: [
      ...rings.map((r, idx) => jsx('polygon', {
        points: polygonPoints(r),
        fill: idx === rings.length - 1 ? '#F7FAF5' : 'none',
        stroke: '#DCE4D8',
        strokeWidth: 1,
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
        fill: 'rgba(154, 227, 109, 0.24)',
        stroke: '#5CBB3A',
        strokeWidth: 1.8,
        strokeDasharray: dimensions.some(d => d.pending) ? '4 3' : undefined,
      }, 'data-poly'),
      ...dimensions.map((d, i) => {
        const [px, py] = dataCoords[i]!
        const [lx, ly] = polarPoint(cx, cy, maxR + 18, i, total)
        const anchor = Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end'
        return jsx('g', {
          children: [
            jsx('circle', {
              cx: px.toFixed(1),
              cy: py.toFixed(1),
              r: 4,
              fill: d.pending ? '#FFFFFF' : (d.deduct > 0 ? '#E5603F' : '#3E8F24'),
              stroke: d.pending ? '#9AA096' : '#FFFFFF',
              strokeWidth: 1.6,
              strokeDasharray: d.pending ? '2 1.5' : undefined,
            }, `dot-${d.id}`),
            jsx('text', {
              x: lx.toFixed(1),
              y: (ly + 3).toFixed(1),
              textAnchor: anchor,
              fontSize: 10.5,
              fontWeight: 650,
              fill: d.pending ? '#7F867D' : '#29332C',
              children: d.pending ? `${d.label}·待核` : d.label,
            }, `lbl-${d.id}`),
          ],
        }, `pt-${d.id}`)
      }),
      jsx('text', {
        x: cx,
        y: cy - 2,
        textAnchor: 'middle',
        fontSize: 15,
        fontWeight: 800,
        fill: '#1A1C1A',
        children: centerMain,
      }, 'center-main'),
      jsx('text', {
        x: cx,
        y: cy + 13,
        textAnchor: 'middle',
        fontSize: 9.5,
        fill: '#5F665D',
        children: centerSub,
      }, 'center-sub'),
    ],
  })
}

function renderGaugeRingSvg(jsx: JsxFn, pct: number, status: 'safe' | 'warn' | 'danger', centerText: string) {
  const clamped = Math.max(0, Math.min(100, pct))
  const r = 30
  const circ = 2 * Math.PI * r
  const offset = circ * (1 - clamped / 100)
  const stroke = status === 'danger' ? '#E5603F' : status === 'warn' ? '#D9890A' : '#5CBB3A'
  return jsx('svg', {
    viewBox: '0 0 76 76',
    width: 72,
    height: 72,
    'aria-hidden': true,
    style: { flexShrink: 0, display: 'block' },
    children: [
      jsx('circle', { cx: 38, cy: 38, r, fill: 'none', stroke: '#EAEFE7', strokeWidth: 7 }, 'bg'),
      jsx('circle', {
        cx: 38,
        cy: 38,
        r,
        fill: 'none',
        stroke,
        strokeWidth: 7,
        strokeLinecap: 'round',
        strokeDasharray: circ.toFixed(2),
        strokeDashoffset: offset.toFixed(2),
        transform: 'rotate(-90 38 38)',
      }, 'fg'),
      jsx('text', {
        x: 38,
        y: 42,
        textAnchor: 'middle',
        fontSize: 13,
        fontWeight: 800,
        fill: '#1A1C1A',
        children: centerText,
      }, 'txt'),
    ],
  })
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
    const [demoPreview, setDemoPreview] = useState(false)
    const [quarterView, setQuarterView] = useState('ring' as 'ring' | 'bars')
    const [radarDetailOpen, setRadarDetailOpen] = useState(false)
    const [onlyNeedMe, setOnlyNeedMe] = useState(false)
    const [selectedCell, setSelectedCell] = useState(null as { rowName: string; cell: RhythmCell } | null)

    useEffect(() => {
      if (!open) {
        setActiveTab('diagnostics')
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
        if (ev.key === 'Escape') onClose()
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [open, onClose])

    if (!open) return null

    const effectiveBriefing: WorkBriefingResult | null = demoPreview
      ? buildDemoWorkBriefing(briefing?.businessDate)
      : briefing
    const diag = effectiveBriefing?.diagnostics
    const rhythm = effectiveBriefing?.annualRhythm
    const isRealEmpty = !demoPreview && diag?.dataCompleteness === 'empty'
    const isRealPartial = !demoPreview && diag?.dataCompleteness === 'partial'

    const sectionCardStyle = {
      border: `1px solid ${V11.line}`,
      borderRadius: 16,
      padding: '15px 17px',
      background: V11.white,
      display: 'grid',
      gap: 11,
      boxShadow: '0 2px 8px rgba(34, 44, 36, 0.03)',
    }

    const neutralSegWrap = {
      display: 'inline-flex',
      gap: 3,
      padding: 3,
      borderRadius: 999,
      background: '#F0F0F0',
    }

    const neutralSegBtn = (active: boolean) => ({
      border: 'none',
      borderRadius: 999,
      padding: '5px 14px',
      fontSize: 12.5,
      fontWeight: active ? 700 : 500,
      background: active ? V11.white : 'transparent',
      color: active ? V11.ink : '#667068',
      boxShadow: active ? '0 1px 3px rgba(20, 26, 20, 0.09)' : 'none',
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

    // 动态顺排模块号（01 → 02 → 03 → 04），避免空块断号
    let secNo = 0
    const nextSec = () => String(++secNo).padStart(2, '0')

    const renderEmptyState = () => jsx('div', {
      'data-qianlai-briefing-empty': 'true',
      style: {
        margin: '16px auto',
        maxWidth: 520,
        padding: '28px 26px',
        borderRadius: 20,
        background: V11.white,
        border: `1px solid ${V11.line}`,
        boxShadow: '0 8px 24px rgba(34, 44, 36, 0.06)',
        display: 'grid',
        gap: 16,
      },
      children: [
        jsx('div', {
          style: { display: 'grid', gap: 6 },
          children: [
            jsx('span', { style: { ...v11BadgeStyle('neutral'), width: 'fit-content' }, children: '等待首次入账' }),
            jsx('h3', {
              style: { margin: 0, fontSize: 17, fontWeight: 800, color: V11.ink },
              children: '暂时信息不足，暂未读取到可用的财税数据',
            }),
            jsx('p', {
              style: { margin: 0, fontSize: 13, color: '#667068', lineHeight: 1.65, textIndent: '2em' },
              children: '本机账本目前尚未录入业务凭证、发票或对公银行流水，为避免生成失真结论，张姐不会为您编造虚构分数。把发票或银行流水发进对话后，这里将自动呈现您的专属财税诊断；也可以先看看脱敏演示效果。',
            }),
          ],
        }),
        jsx('div', {
          style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 },
          children: [
            { label: '业务凭证', status: '暂未入账' },
            { label: '银行流水', status: '待导入核对' },
            { label: '健康参考分', status: '待数据就绪' },
          ].map(slot => jsx('div', {
            style: {
              padding: '10px 12px',
              borderRadius: 12,
              background: '#F7F8F6',
              border: `1px solid ${V11.lineSoft}`,
              display: 'grid',
              gap: 3,
            },
            children: [
              jsx('span', { style: { fontSize: 11.5, color: '#667068' }, children: slot.label }),
              jsx('strong', { style: { fontSize: 12.5, color: V11.ink }, children: slot.status }),
            ],
          }, slot.label)),
        }),
        jsx('div', {
          style: { display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: 10 },
          children: jsx('button', {
            type: 'button',
            className: 'ql-btn-primary',
            'data-qianlai-briefing-enter-demo': 'empty',
            onClick: () => setDemoPreview(true),
            style: {
              ...V11_PRIMARY_BUTTON,
              borderRadius: 999,
              padding: '9px 20px',
              fontSize: 13,
              background: V11.green,
              color: V11.ink,
            },
            children: '查看演示效果 ›',
          }),
        }),
      ],
    })

    const renderDiagnosticsTab = () => {
      if (!effectiveBriefing) return null
      if (isRealEmpty) return renderEmptyState()

      const secOverview = nextSec()
      const secTax = diag ? nextSec() : null
      const secDefense = diag ? nextSec() : null
      const secChecklist = nextSec()
      const overview = diag?.overview

      return [
        // 顶部企业汇报横幅（左信息 + partial 轻量入口；右仅静默当期标签）
        jsx('div', {
          'data-qianlai-briefing-banner': 'true',
          style: {
            padding: '13px 16px',
            borderRadius: 16,
            background: 'linear-gradient(95deg, #F5FCEB 0%, #FFFFFF 68%)',
            border: `1px solid ${V11.greenBorder}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          },
          children: [
            jsx('div', {
              style: { display: 'grid', gap: 4, minWidth: 0 },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: effectiveBriefing.company }),
                    diag ? jsx('span', {
                      style: v11BadgeStyle(diag.dataCompleteness === 'full' ? 'done' : 'blue'),
                      children: diag.completenessLabel,
                    }) : null,
                    isRealPartial ? jsx('button', {
                      type: 'button',
                      'data-qianlai-briefing-enter-demo': 'partial',
                      onClick: () => setDemoPreview(true),
                      style: {
                        border: 'none',
                        background: 'transparent',
                        padding: '0 2px',
                        font: 'inherit',
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#2D5E1E',
                        cursor: 'pointer',
                      },
                      children: '查看完整样例 ›',
                    }) : null,
                  ],
                }),
                jsx('span', {
                  style: { fontSize: 12, color: '#5F665D', lineHeight: 1.5 },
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
              style: { ...v11BadgeStyle('neutral'), fontWeight: 700, flexShrink: 0 },
              children: effectiveBriefing.scope === 'week' ? (effectiveBriefing.weekKey || effectiveBriefing.periodKey) : effectiveBriefing.periodKey,
            }),
          ],
        }, 'banner'),

        // 一句话结论条
        jsx('div', {
          'data-qianlai-briefing-headline': 'true',
          style: {
            padding: '11px 15px',
            borderRadius: 14,
            background: effectiveBriefing.hasActivity ? '#FFFFFF' : '#FAFBF9',
            border: `1px solid ${V11.line}`,
            borderLeft: `4px solid ${effectiveBriefing.hasActivity ? V11.greenDeep : V11.muted}`,
            display: 'grid',
            gap: 3,
          },
          children: [
            jsx('span', {
              style: { fontSize: 11.5, fontWeight: 700, color: effectiveBriefing.hasActivity ? '#2D5E1E' : V11.muted },
              children: effectiveBriefing.hasActivity ? '张姐本期结论' : '本周期无变动提示（免打扰）',
            }),
            jsx('strong', { style: { fontSize: 14, fontWeight: 750, color: V11.ink, lineHeight: 1.5 }, children: effectiveBriefing.headline }),
          ],
        }, 'headline'),

        // 模块 01：经营与资金流向（兼容盈利拆解 / 亏损与仅支出收支数字卡 / 仅票据收支简卡）
        jsx('section', {
          'aria-label': '经营与资金流向',
          style: sectionCardStyle,
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('h4', {
                  style: { margin: 0, fontSize: 14, fontWeight: 800, color: V11.ink },
                  children: `${secOverview} 经营与资金流向`,
                }),
                overview?.mode === 'loss' || overview?.mode === 'expense-only'
                  ? jsx('span', { style: v11BadgeStyle('attention'), children: '收支数字卡（退化态）' })
                  : overview?.mode === 'invoice-only'
                    ? jsx('span', {
                        style: v11BadgeStyle('blue'),
                        children: diag?.dataSources.hasStatements ? '收入已录（待补费用凭证）' : '票据收支简卡（待补费用与流水）',
                      })
                    : jsx('span', { style: v11BadgeStyle('done'), children: '利润口径不含增值税' }),
              ],
            }),
            jsx('div', {
              style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 },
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
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: kpi.accent ? '#F5FCEB' : '#FAFBF9',
                  border: kpi.accent ? `1px solid ${V11.greenBorder}` : `1px solid ${V11.lineSoft}`,
                  display: 'grid',
                  gap: 3,
                },
                children: [
                  jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: kpi.label }),
                  jsx('strong', {
                    className: 'ql-num',
                    style: {
                      fontSize: 16,
                      fontWeight: 800,
                      color: kpi.value.includes('-') ? V11.coralDeep : kpi.accent ? '#2D5E1E' : V11.ink,
                    },
                    children: kpi.value,
                  }),
                  kpi.sub ? jsx('span', { style: { fontSize: 11, color: V11.muted, lineHeight: 1.35 }, children: kpi.sub }) : null,
                ],
              }, kpi.label)),
            }),
            // 盈利/结构拆解条（正常盈利态展示完整占比条；退化态简洁呈现说明）
            overview && overview.breakdown.length > 0 && overview.mode === 'profit' ? jsx('div', {
              style: { display: 'grid', gap: 7 },
              children: [
                jsx('div', {
                  style: {
                    display: 'flex',
                    height: 10,
                    borderRadius: 999,
                    overflow: 'hidden',
                    background: '#EFF2EC',
                    gap: 2,
                  },
                  children: overview.breakdown.map(b => jsx('div', {
                    style: {
                      width: b.sharePct,
                      minWidth: 6,
                      background: toneBarColor(b.tone),
                    },
                  }, `seg-${b.id}`)),
                }),
                jsx('div', {
                  style: { display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: 12, color: V11.body },
                  children: overview.breakdown.map(b => jsx('span', {
                    className: 'ql-num',
                    style: { display: 'inline-flex', alignItems: 'center', gap: 5 },
                    children: [
                      jsx('span', { style: { width: 8, height: 8, borderRadius: 999, background: toneBarColor(b.tone) } }),
                      `${b.label} ¥${b.amountYuan}（${b.sharePct}）`,
                    ],
                  }, `chip-${b.id}`)),
                }),
              ],
            }) : null,
            // Top 费用条（有支出时呈现）
            effectiveBriefing.topExpenses.length > 0 ? jsx('div', {
              style: { display: 'grid', gap: 6, paddingTop: 2 },
              children: [
                jsx('span', { style: { fontSize: 12, fontWeight: 700, color: V11.ink }, children: '主要支出 Top 明细' }),
                ...effectiveBriefing.topExpenses.map((exp, idx) => {
                  const num = Number(exp.amount.replace(/,/g, '')) || 0
                  const pctW = Math.max(8, Math.round((num / maxExpenseNum) * 100))
                  return jsx('div', {
                    style: { display: 'grid', gap: 3 },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 },
                        children: [
                          jsx('span', { style: { fontWeight: 600, color: V11.ink }, children: `${idx + 1}. ${exp.label}` }),
                          jsx('span', {
                            className: 'ql-num',
                            style: { color: V11.body, fontWeight: 650 },
                            children: `¥${formatMoney(exp.amount)} · 占支出 ${exp.shareOfExpense}`,
                          }),
                        ],
                      }),
                      jsx('div', {
                        style: { height: 5, borderRadius: 999, background: '#EFF2EC', overflow: 'hidden' },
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
              ],
            }) : null,
            // 只读资金快报卡（未导流水绝不展示「公私往来 ¥0 安全」）
            overview && overview.cashCards.length > 0 ? jsx('div', {
              style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, paddingTop: 2 },
              children: overview.cashCards.map(card => jsx('div', {
                'data-qianlai-cash-card': card.id,
                style: {
                  padding: '9px 11px',
                  borderRadius: 11,
                  background: '#FAFBF9',
                  border: `1px solid ${V11.lineSoft}`,
                  display: 'grid',
                  gap: 2,
                },
                children: [
                  jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: card.label }),
                  jsx('strong', { className: 'ql-num', style: { fontSize: 13.5, fontWeight: 750, color: card.tone === 'warn' ? V11.coralDeep : V11.ink }, children: card.value }),
                  jsx('span', { style: { fontSize: 11, color: V11.muted, lineHeight: 1.35 }, children: card.note }),
                ],
              }, card.id)),
            }) : null,
            overview?.note ? jsx('p', { style: { margin: 0, fontSize: 11.5, color: V11.muted, lineHeight: 1.5 }, children: overview.note }) : null,
          ],
        }, 'sec-overview'),

        // 模块 02：全局税务红线体检（五维健康参考分雷达 + 30万/500万双环 + 法定减免测算）
        diag && secTax ? jsx('section', {
          'aria-label': '全局税务红线体检',
          'data-qianlai-briefing-tax-health': 'true',
          style: sectionCardStyle,
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('h4', { style: { margin: 0, fontSize: 14, fontWeight: 800, color: V11.ink }, children: `${secTax} 全局税务红线体检` }),
                jsx('span', { style: v11BadgeStyle(diag.taxThresholds.quarterVat.status === 'safe' ? 'done' : 'attention'), children: diag.taxThresholds.quarterVat.statusLabel }),
              ],
            }),
            jsx('div', {
              style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, alignItems: 'start' },
              children: [
                // 左卡：五维财税健康参考分雷达
                jsx('div', {
                  'data-qianlai-health-radar': 'true',
                  style: {
                    padding: '13px 14px',
                    borderRadius: 14,
                    background: '#FAFBF9',
                    border: `1px solid ${V11.lineSoft}`,
                    display: 'grid',
                    gap: 8,
                  },
                  children: [
                    jsx('div', {
                      style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
                      children: [
                        jsx('strong', { style: { fontSize: 13, fontWeight: 750, color: V11.ink }, children: '五维财税健康参考分' }),
                        jsx('button', {
                          type: 'button',
                          'data-qianlai-radar-detail-toggle': 'true',
                          onClick: () => setRadarDetailOpen(prev => !prev),
                          style: {
                            border: `1px solid ${V11.line}`,
                            background: V11.white,
                            borderRadius: 999,
                            padding: '2px 10px',
                            font: 'inherit',
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: V11.ink,
                            cursor: 'pointer',
                          },
                          children: radarDetailOpen ? '收起明细' : '核验明细',
                        }),
                      ],
                    }),
                    renderRadarSvg(
                      jsx,
                      diag.healthRadar.dimensions,
                      diag.healthRadar.overallScore !== null ? `${diag.healthRadar.overallScore} 分` : `已核 ${diag.healthRadar.evaluatedCount}/5 维`,
                      diag.healthRadar.overallScore !== null ? '5 维综合参考' : '缺项不造假分',
                    ),
                    diag.healthRadar.pendingHint ? jsx('p', {
                      style: { margin: 0, fontSize: 11.5, color: '#2D5E1E', textAlign: 'center', fontWeight: 600 },
                      children: diag.healthRadar.pendingHint,
                    }) : null,
                    radarDetailOpen ? jsx('div', {
                      'data-qianlai-radar-detail-panel': 'true',
                      style: {
                        borderTop: `1px solid ${V11.lineSoft}`,
                        paddingTop: 8,
                        display: 'grid',
                        gap: 6,
                      },
                      children: diag.healthRadar.dimensions.map(dim => jsx('div', {
                        style: {
                          padding: '7px 9px',
                          borderRadius: 9,
                          background: V11.white,
                          border: `1px solid ${V11.lineSoft}`,
                          display: 'grid',
                          gap: 2,
                          fontSize: 11.5,
                        },
                        children: [
                          jsx('div', {
                            style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
                            children: [
                              jsx('strong', { style: { color: V11.ink }, children: dim.label }),
                              jsx('span', {
                                className: 'ql-num',
                                style: { fontWeight: 700, color: dim.pending ? V11.muted : dim.deduct > 0 ? V11.coralDeep : '#2D5E1E' },
                                children: dim.pending ? '待核' : (dim.deduct > 0 ? `${dim.score} 分（-${dim.deduct}）` : `${dim.score} 分`),
                              }),
                            ],
                          }),
                          jsx('span', { style: { color: V11.muted, lineHeight: 1.45 }, children: dim.summary }),
                        ],
                      }, `dim-${dim.id}`)),
                    }) : null,
                    jsx('p', {
                      'data-qianlai-radar-disclaimer': 'true',
                      style: { margin: 0, fontSize: 11, color: '#667068', lineHeight: 1.45, borderTop: `1px solid ${V11.lineSoft}`, paddingTop: 7 },
                      children: diag.healthRadar.disclaimer,
                    }),
                  ],
                }),

                // 右列：30 万 / 500 万双红线环 + 法定减免测算卡
                jsx('div', {
                  style: { display: 'grid', gap: 10 },
                  children: [
                    // 30 万免税线（支持切换月度柱状图）
                    jsx('div', {
                      'data-qianlai-quarter-vat-card': 'true',
                      style: {
                        padding: '12px 13px',
                        borderRadius: 14,
                        background: '#FAFBF9',
                        border: `1px solid ${V11.lineSoft}`,
                        display: 'grid',
                        gap: 8,
                      },
                      children: [
                        jsx('div', {
                          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                          children: [
                            jsx('strong', { style: { fontSize: 12.5, fontWeight: 750, color: V11.ink }, children: `${diag.taxThresholds.quarterVat.quarterKey} · 30万免税线` }),
                            jsx('button', {
                              type: 'button',
                              'data-qianlai-quarter-view-toggle': 'true',
                              onClick: () => setQuarterView(prev => prev === 'ring' ? 'bars' : 'ring'),
                              style: {
                                border: `1px solid ${V11.line}`,
                                background: V11.white,
                                borderRadius: 999,
                                padding: '2px 9px',
                                font: 'inherit',
                                fontSize: 11,
                                fontWeight: 600,
                                color: V11.ink,
                                cursor: 'pointer',
                              },
                              children: quarterView === 'ring' ? '看月度柱状' : '看进度环',
                            }),
                          ],
                        }),
                        quarterView === 'ring'
                          ? jsx('div', {
                              style: { display: 'flex', alignItems: 'center', gap: 12 },
                              children: [
                                renderGaugeRingSvg(jsx, diag.taxThresholds.quarterVat.usedPct, diag.taxThresholds.quarterVat.status, `${diag.taxThresholds.quarterVat.usedPct}%`),
                                jsx('div', {
                                  style: { display: 'grid', gap: 3, fontSize: 12, minWidth: 0 },
                                  children: [
                                    jsx('strong', { className: 'ql-num', style: { color: V11.ink }, children: `已用 ¥${diag.taxThresholds.quarterVat.usedYuan} / ¥300,000.00` }),
                                    jsx('span', { className: 'ql-num', style: { color: '#2D5E1E', fontWeight: 600 }, children: `剩余免征空间 ¥${diag.taxThresholds.quarterVat.remainingYuan}` }),
                                    jsx('span', { style: { fontSize: 11, color: V11.muted }, children: `普票/未开票 ¥${diag.taxThresholds.quarterVat.ordinarySalesYuan} · 专票 ¥${diag.taxThresholds.quarterVat.specialSalesYuan}` }),
                                  ],
                                }),
                              ],
                            })
                          : jsx('div', {
                              'data-qianlai-quarter-bars': 'true',
                              style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, alignItems: 'end', height: 84, paddingTop: 6 },
                              children: diag.taxThresholds.quarterVat.months.map(pt => jsx('div', {
                                style: { display: 'grid', justifyItems: 'center', gap: 4 },
                                children: [
                                  jsx('span', { className: 'ql-num', style: { fontSize: 10.5, color: V11.body, fontWeight: 650 }, children: `¥${pt.amountYuan.replace(/\.00$/, '')}` }),
                                  jsx('div', {
                                    style: { width: 28, height: 42, borderRadius: 6, background: '#EAEFE7', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' },
                                    children: jsx('div', {
                                      style: { width: '100%', height: `${pt.pctOfMax}%`, background: V11.greenDeep, borderRadius: 6 },
                                    }),
                                  }),
                                  jsx('span', { style: { fontSize: 11, color: V11.muted }, children: pt.label }),
                                ],
                              }, pt.month)),
                            }),
                        jsx('p', { style: { margin: 0, fontSize: 11, color: V11.muted, lineHeight: 1.45 }, children: diag.taxThresholds.quarterVat.ruleNote }),
                      ],
                    }),

                    // 近 12 个月 500 万红线
                    jsx('div', {
                      'data-qianlai-500w-card': 'true',
                      style: {
                        padding: '11px 13px',
                        borderRadius: 14,
                        background: '#FAFBF9',
                        border: `1px solid ${V11.lineSoft}`,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                      },
                      children: [
                        renderGaugeRingSvg(jsx, diag.taxThresholds.rolling12m500w.usedPct, diag.taxThresholds.rolling12m500w.status, `${diag.taxThresholds.rolling12m500w.usedPct}%`),
                        jsx('div', {
                          style: { display: 'grid', gap: 3, fontSize: 12, minWidth: 0 },
                          children: [
                            jsx('strong', { style: { color: V11.ink }, children: `近 12 个月 500 万一般纳税人红线` }),
                            jsx('span', { className: 'ql-num', style: { color: V11.body }, children: `累计 ¥${diag.taxThresholds.rolling12m500w.usedYuan} / ¥5,000,000.00` }),
                            jsx('span', { style: { fontSize: 11, color: V11.muted }, children: `${diag.taxThresholds.rolling12m500w.statusLabel}（窗口 ${diag.taxThresholds.rolling12m500w.windowLabel}）` }),
                          ],
                        }),
                      ],
                    }),

                    // 法定减免测算卡（缺项自动隐藏并实时重算）
                    diag.taxSavings.hasAnyItem ? jsx('div', {
                      'data-qianlai-tax-savings': 'true',
                      style: {
                        padding: '11px 13px',
                        borderRadius: 14,
                        background: 'linear-gradient(90deg, #F5FCEB 0%, #FAFDF7 100%)',
                        border: `1px solid ${V11.greenBorder}`,
                        display: 'grid',
                        gap: 7,
                      },
                      children: [
                        jsx('div', {
                          style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                          children: [
                            jsx('strong', { style: { fontSize: 12.5, fontWeight: 750, color: V11.ink }, children: '法定减免参考测算' }),
                            jsx('strong', { className: 'ql-num', style: { fontSize: 15, fontWeight: 800, color: '#2D5E1E' }, children: `预计省税 ¥${diag.taxSavings.totalEstimatedYuan}` }),
                          ],
                        }),
                        ...diag.taxSavings.items.map(item => jsx('div', {
                          style: {
                            padding: '7px 9px',
                            borderRadius: 9,
                            background: item.muted ? '#F2F4F1' : V11.white,
                            border: `1px solid ${item.muted ? V11.lineSoft : '#DDECD2'}`,
                            display: 'grid',
                            gap: 2,
                            fontSize: 11.5,
                          },
                          children: [
                            jsx('div', {
                              style: { display: 'flex', justifyContent: 'space-between', gap: 8 },
                              children: [
                                jsx('span', { style: { fontWeight: 650, color: item.muted ? V11.muted : V11.ink }, children: item.title }),
                                jsx('strong', {
                                  className: 'ql-num',
                                  style: { color: item.muted ? V11.muted : '#2D5E1E' },
                                  children: item.savedYuan === '免征资格' ? item.savedYuan : `¥${item.savedYuan}`,
                                }),
                              ],
                            }),
                            jsx('span', { style: { color: V11.muted, lineHeight: 1.4 }, children: item.basis }),
                          ],
                        }, item.id)),
                      ],
                    }) : null,
                  ],
                }),
              ],
            }),
          ],
        }, 'sec-tax-health') : null,

        // 模块 03：税务情况预警（左黑卡 + 右 3 条纯只读防线）
        diag && secDefense ? jsx('section', {
          'aria-label': '税务情况预警',
          style: sectionCardStyle,
          children: [
            jsx('h4', { style: { margin: 0, fontSize: 14, fontWeight: 800, color: V11.ink }, children: `${secDefense} 税务情况预警` }),
            jsx('div', {
              style: { display: 'grid', gridTemplateColumns: 'minmax(170px, 210px) 1fr', gap: 10, alignItems: 'stretch' },
              children: [
                jsx('div', {
                  style: {
                    padding: '13px 14px',
                    borderRadius: 14,
                    background: 'linear-gradient(155deg, #171F19 0%, #243328 100%)',
                    color: '#F3F7F2',
                    display: 'grid',
                    gap: 8,
                    alignContent: 'space-between',
                  },
                  children: [
                    jsx('div', {
                      style: { display: 'grid', gap: 4 },
                      children: [
                        jsx('span', { style: { fontSize: 11, color: '#9AE36D', fontWeight: 700 }, children: '主管税务信息（只读）' }),
                        jsx('strong', { style: { fontSize: 13, lineHeight: 1.45, color: '#FFFFFF' }, children: diag.riskDefenses.taxAuthority }),
                      ],
                    }),
                    jsx('div', {
                      style: { display: 'grid', gap: 3, fontSize: 11.5, color: '#C9D5C8' },
                      children: [
                        jsx('span', { children: `纳税人身份：${diag.riskDefenses.taxpayerIdentity}` }),
                        jsx('span', { children: `咨询热线：${diag.riskDefenses.hotline}` }),
                        jsx('span', { className: 'ql-num', children: `核验日期：${diag.riskDefenses.snapshotDate}` }),
                      ],
                    }),
                  ],
                }),
                jsx('div', {
                  style: { display: 'grid', gap: 7 },
                  children: diag.riskDefenses.items.map(def => jsx('div', {
                    style: {
                      padding: '9px 11px',
                      borderRadius: 11,
                      background: '#FAFBF9',
                      border: `1px solid ${V11.lineSoft}`,
                      display: 'grid',
                      gap: 3,
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                        children: [
                          jsx('strong', { style: { fontSize: 12.5, color: V11.ink }, children: def.title }),
                          jsx('span', { style: v11BadgeStyle(defenseBadgeTone(def.tone)), children: def.statusLabel }),
                        ],
                      }),
                      jsx('span', { style: { fontSize: 11.5, color: V11.muted, lineHeight: 1.45 }, children: def.detail }),
                    ],
                  }, def.id)),
                }),
              ],
            }),
          ],
        }, 'sec-defense') : null,

        // 模块 04：张姐日常工作清单（守住 3 态底线：待处理 / 处理中 · 等税局结果 / 已办结（有回执））
        jsx('section', {
          'aria-label': '张姐日常工作清单',
          style: sectionCardStyle,
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('h4', { style: { margin: 0, fontSize: 14, fontWeight: 800, color: V11.ink }, children: `${secChecklist} 张姐日常工作清单` }),
                jsx('div', {
                  style: { display: 'inline-flex', gap: 6, flexWrap: 'wrap' },
                  children: [
                    jsx('span', { className: 'ql-num', style: v11BadgeStyle('done'), children: `已记 ${effectiveBriefing.workDone.voucherCount} 张凭证` }),
                    jsx('span', { className: 'ql-num', style: v11BadgeStyle('neutral'), children: `归档 ${effectiveBriefing.workDone.materialCount} 份材料` }),
                    jsx('span', { className: 'ql-num', style: v11BadgeStyle(effectiveBriefing.workDone.periodClosed ? 'done' : 'blue'), children: effectiveBriefing.workDone.periodClosed ? '已结账锁月' : `月度进度 ${effectiveBriefing.workDone.completedSteps}/${effectiveBriefing.workDone.totalSteps}` }),
                  ],
                }),
              ],
            }),
            jsx('ul', {
              style: { margin: 0, paddingLeft: 18, display: 'grid', gap: 4, fontSize: 12.5, color: V11.body, lineHeight: 1.55 },
              children: effectiveBriefing.workDone.bullets.map((b, i) => jsx('li', { children: b }, `wd-${i}`)),
            }),
            diag && diag.checklist.items.length > 0
              ? jsx('div', {
                  style: { display: 'grid', gap: 6, paddingTop: 2 },
                  children: diag.checklist.items.map(item => jsx('div', {
                    'data-qianlai-checklist-status': item.status,
                    style: {
                      padding: '8px 11px',
                      borderRadius: 10,
                      background: item.status === 'completed' ? '#F5FAF3' : item.urgent ? V11.coralTint : '#FAFBF9',
                      border: `1px solid ${item.status === 'completed' ? V11.greenBorder : item.urgent ? V11.coralBorder : V11.lineSoft}`,
                      display: 'grid',
                      gap: 3,
                      fontSize: 12,
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                        children: [
                          jsx('div', {
                            style: { display: 'inline-flex', alignItems: 'center', gap: 6 },
                            children: [
                              jsx('span', { style: { width: 6, height: 6, borderRadius: '50%', background: v11DotColor(checklistBadgeTone(item.status)), flexShrink: 0 } }),
                              jsx('strong', { style: { color: V11.ink }, children: item.title }),
                            ],
                          }),
                          jsx('span', { style: v11BadgeStyle(checklistBadgeTone(item.status)), children: item.statusLabel }),
                        ],
                      }),
                      jsx('span', { style: { color: V11.muted, paddingLeft: 12, lineHeight: 1.45 }, children: item.detail }),
                    ],
                  }, item.id)),
                })
              : jsx('p', { style: { margin: 0, fontSize: 12.5, color: '#2D5E1E', fontWeight: 600 }, children: '✓ 当前暂无阻塞待办，账务与报税进度正常。' }),
          ],
        }, 'sec-checklist'),

        jsx('p', {
          style: { margin: '2px 2px 0', fontSize: 11.5, color: V11.muted, lineHeight: 1.5 },
          children: effectiveBriefing.boundaryNote,
        }, 'boundary'),
      ]
    }

    const renderRhythmTab = () => {
      if (!rhythm) {
        return jsx('div', {
          style: { padding: '28px 16px', textAlign: 'center', color: V11.muted },
          children: '当前暂无全年法定节奏数据。',
        })
      }

      const visibleTiers = onlyNeedMe
        ? rhythm.tiers.filter(t => t.key !== 'auto')
        : rhythm.tiers

      const cellStyle = (cell: RhythmCell, isCurr: boolean) => {
        const base = {
          width: '100%',
          minHeight: 30,
          borderRadius: 7,
          border: isCurr ? `1.5px solid ${V11.greenDeep}` : '1px solid transparent',
          font: 'inherit',
          fontSize: 12,
          fontWeight: 700,
          cursor: cell.state === 'before-start' ? 'default' : 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
        }
        if (cell.state === 'done-receipt') return { ...base, background: '#E7F6DF', color: '#1D6B36' }
        if (cell.state === 'done-auto') return { ...base, background: '#EEF7E9', color: '#2D5E1E' }
        if (cell.state === 'overdue') return { ...base, background: V11.coralTint, color: '#C94429', borderColor: V11.coralBorder }
        if (cell.state === 'due-now') return { ...base, background: '#EBF4FE', color: '#1D5E9E', borderColor: '#B5D6F6' }
        if (cell.state === 'planned') return { ...base, background: isCurr ? '#F4F9EF' : '#FAFBF9', color: '#667068' }
        if (cell.state === 'before-start') return { ...base, background: 'transparent', color: '#D0D5CE' }
        return { ...base, background: 'transparent', color: '#C5CBC2', fontWeight: 500 }
      }

      const tierBg = (key: 'redline' | 'coop' | 'auto') =>
        key === 'redline' ? '#FFF6F4' : key === 'coop' ? '#F7F8F6' : '#F2FAF0'

      return jsx('div', {
        'data-qianlai-rhythm-tab': 'true',
        style: { display: 'grid', gap: 11 },
        children: [
          // 顶部轻图例栏 + 只看需我出面筛选 + 静态年份标
          jsx('div', {
            style: {
              padding: '10px 14px',
              borderRadius: 14,
              background: V11.white,
              border: `1px solid ${V11.line}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              fontSize: 12,
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', color: V11.body },
                children: [
                  jsx('span', { children: '✓ 已办结（有回执）' }),
                  jsx('span', { children: '● 张姐托管完成 / 当月待办' }),
                  jsx('span', { children: '! 未见回执' }),
                  jsx('span', { children: '○ 计划窗口' }),
                ],
              }),
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                children: [
                  jsx('button', {
                    type: 'button',
                    'data-qianlai-rhythm-need-me': 'true',
                    'aria-pressed': onlyNeedMe,
                    onClick: () => setOnlyNeedMe(prev => !prev),
                    style: {
                      borderRadius: 999,
                      border: `1px solid ${onlyNeedMe ? V11.ink : V11.line}`,
                      background: onlyNeedMe ? V11.ink : V11.white,
                      color: onlyNeedMe ? V11.white : V11.ink,
                      padding: '4px 12px',
                      font: 'inherit',
                      fontSize: 11.5,
                      fontWeight: 650,
                      cursor: 'pointer',
                    },
                    children: onlyNeedMe ? '✓ 只看需我出面' : '只看需我出面',
                  }),
                  jsx('span', {
                    className: 'ql-num',
                    style: v11BadgeStyle('neutral'),
                    children: `${rhythm.year} 年 · 动态办税日历`,
                  }),
                ],
              }),
            ],
          }),

          jsx('p', {
            style: { margin: '0 2px', fontSize: 12, color: V11.muted },
            children: rhythm.headline,
          }),

          // 三梯队 12 月矩阵
          jsx('div', {
            style: {
              borderRadius: 16,
              border: `1px solid ${V11.line}`,
              background: V11.white,
              overflowX: 'auto',
            },
            children: jsx('table', {
              style: { width: '100%', minWidth: 680, borderCollapse: 'collapse', fontSize: 12 },
              children: [
                jsx('thead', {
                  children: jsx('tr', {
                    style: { borderBottom: `1px solid ${V11.line}`, background: '#FAFBF9' },
                    children: [
                      jsx('th', { style: { textAlign: 'left', padding: '9px 12px', fontWeight: 700, color: V11.ink, minWidth: 185 }, children: '财税事项' }),
                      ...Array.from({ length: 12 }, (_, idx) => {
                        const m = idx + 1
                        const isCurr = m === rhythm.currentMonth
                        return jsx('th', {
                          className: 'ql-num',
                          style: {
                            padding: '8px 4px',
                            textAlign: 'center',
                            fontWeight: isCurr ? 800 : 600,
                            color: isCurr ? '#1D6B36' : V11.muted,
                            background: isCurr ? '#EEF7E9' : 'transparent',
                            minWidth: 38,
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
                        style: { padding: '7px 12px', fontWeight: 750, color: V11.ink, fontSize: 12 },
                        children: `${String(tierIdx + 1).padStart(2, '0')} ${tier.title} · ${tier.subtitle}`,
                      }),
                    }, `tier-${tier.key}`),
                    ...tier.rows.map(row => jsx('tr', {
                      style: { borderTop: `1px solid ${V11.lineSoft}` },
                      children: [
                        jsx('td', {
                          style: { padding: '7px 12px', color: V11.ink },
                          children: jsx('div', {
                            style: { display: 'flex', alignItems: 'center', gap: 6 },
                            children: [
                              jsx('span', { style: { ...v11BadgeStyle('neutral'), fontSize: 10.5, padding: '1px 6px' }, children: row.freq }),
                              jsx('span', { style: { fontWeight: 600 }, children: row.name }),
                            ],
                          }),
                        }),
                        ...row.cells.map(cell => jsx('td', {
                          style: {
                            padding: '4px 3px',
                            textAlign: 'center',
                            background: cell.month === rhythm.currentMonth ? 'rgba(238, 247, 233, 0.45)' : 'transparent',
                          },
                          children: jsx('button', {
                            type: 'button',
                            'data-qianlai-rhythm-cell': `${row.id}-${cell.month}`,
                            disabled: cell.state === 'before-start',
                            onClick: () => setSelectedCell({ rowName: row.name, cell }),
                            style: cellStyle(cell, cell.month === rhythm.currentMonth),
                            children: cell.symbol,
                          }),
                        }, `${row.id}-${cell.month}`)),
                      ],
                    }, row.id)),
                  ]),
                }),
              ],
            }),
          }),

          // 只读单元格说明卡（点击任意月份格展开，无表单/跳转按钮）
          selectedCell ? jsx('div', {
            'data-qianlai-rhythm-detail': 'true',
            style: {
              padding: '11px 14px',
              borderRadius: 13,
              background: V11.white,
              border: `1px solid ${V11.greenBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              fontSize: 12.5,
            },
            children: [
              jsx('div', {
                style: { display: 'grid', gap: 2 },
                children: [
                  jsx('strong', { style: { color: V11.ink }, children: `${selectedCell.rowName} · ${rhythm.year}年${selectedCell.cell.month}月（${selectedCell.cell.label}）` }),
                  jsx('span', { style: { color: V11.muted }, children: selectedCell.cell.detail }),
                ],
              }),
              jsx('button', {
                type: 'button',
                onClick: () => setSelectedCell(null),
                style: { ...V11_GHOST_BUTTON, borderRadius: 999, padding: '3px 10px', fontSize: 11.5 },
                children: '收起',
              }),
            ],
          }) : null,
        ],
      })
    }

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
        padding: '20px 18px',
        boxSizing: 'border-box',
      },
      children: jsx('div', {
        style: {
          width: 'min(972px, calc(100vw - 36px))',
          height: 'min(680px, calc(100vh - 36px))',
          background: '#F3F5F7',
          border: `1px solid ${V11.line}`,
          borderRadius: 24,
          boxShadow: '0 24px 64px rgba(18, 26, 18, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: V11.ink,
          fontSize: 13.5,
        },
        children: [
          // 极简吸顶顶栏：左 Logo 标 + 2 个平级 Tab（本期财税诊断报告 / 全年法定节奏）；右仅留 ✕（不含打印/复制）
          jsx('header', {
            'data-qianlai-briefing-header': 'true',
            style: {
              padding: '12px 18px',
              background: 'rgba(255, 255, 255, 0.94)',
              borderBottom: `1px solid ${V11.line}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              flexShrink: 0,
            },
            children: [
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
                children: [
                  jsx('div', {
                    style: { display: 'inline-flex', alignItems: 'center', gap: 7 },
                    children: [
                      jsx('span', { 'aria-hidden': true, style: { width: 10, height: 10, borderRadius: 999, background: V11.green, border: `1px solid ${V11.greenDeep}` } }),
                      jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: '#000000' }, children: '张姐工作汇报' }),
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
                        onClick: () => onChangeScope('month'),
                        style: { ...neutralSegBtn(scope === 'month'), padding: '4px 10px', fontSize: 11.5 },
                        children: '月度',
                      }),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': scope === 'week',
                        'data-qianlai-briefing-scope': 'week',
                        disabled: loading,
                        onClick: () => onChangeScope('week'),
                        style: { ...neutralSegBtn(scope === 'week'), padding: '4px 10px', fontSize: 11.5 },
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
                  width: 32,
                  height: 32,
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 16,
                  lineHeight: 1,
                },
                children: '×',
              }),
            ],
          }),

          // 演示样例顶部常驻退出条（仅前端脱敏演示态出现）
          demoPreview ? jsx('div', {
            'data-qianlai-briefing-demo-bar': 'true',
            style: {
              padding: '8px 18px',
              background: '#EEF7E9',
              borderBottom: `1px solid ${V11.greenBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              fontSize: 12,
              flexShrink: 0,
            },
            children: [
              jsx('span', {
                style: { color: '#2D5E1E', fontWeight: 650 },
                children: '● 当前为纯前端静态脱敏演示样例 · 绝不读取或写入您的正式账本',
              }),
              jsx('button', {
                type: 'button',
                'data-qianlai-briefing-exit-demo': 'true',
                onClick: () => {
                  setDemoPreview(false)
                  setSelectedCell(null)
                },
                style: {
                  ...V11_GHOST_BUTTON,
                  borderRadius: 999,
                  padding: '4px 12px',
                  fontSize: 11.5,
                  background: V11.white,
                  color: V11.ink,
                },
                children: '退出演示 · 返回真实状态',
              }),
            ],
          }) : null,

          // 可滚动主体区（无二级吸顶锚点栏，自然滚动）
          jsx('div', {
            style: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '15px 18px 20px', display: 'grid', gap: 12, alignContent: 'start' },
            children: loading && !effectiveBriefing
              ? jsx('div', { style: { padding: '44px 12px', textAlign: 'center', color: V11.muted }, children: '正在从本机账本核算确定性数据…' })
              : error && !demoPreview
                ? jsx('div', { style: { padding: '18px 14px', borderRadius: 14, background: V11.coralTint, border: `1px solid ${V11.coralBorder}`, color: V11.ink }, children: error })
                : activeTab === 'rhythm'
                  ? renderRhythmTab()
                  : renderDiagnosticsTab(),
          }),
        ],
      }),
    })
  }
}
