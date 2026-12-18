/**
 * 钱来张姐 · 老板工作汇报弹窗（月度财务工作汇报 / 周度经营简报）。
 * 30 秒看完 4 件事：干了啥 / 钱在哪与赚多少 / 花在哪 Top 费用 / 还差啥待拍板；
 * 全量数字来自后端确定性只读引擎，支持月/周实时切换、一键复制纯文本转发微信群或合伙人、打印存 PDF。
 */
import {
  formatMoney,
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_PRIMARY_BUTTON,
  V11_SOFT_GREEN_BUTTON,
  v11BadgeStyle,
  v11DotColor,
} from './brand-v11.js'
import type { JsxFn, WorkBriefingResult, WorkBriefingScope } from './rpc-contracts.js'

async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (typeof window !== 'undefined' && window.navigator?.clipboard?.writeText) {
      await window.navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 兜底使用 execCommand 复制
  }
  try {
    if (typeof window !== 'undefined' && window.document?.body) {
      const ta = window.document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', 'true')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      ta.style.left = '-9999px'
      window.document.body.appendChild(ta)
      ta.select()
      const ok = window.document.execCommand('copy')
      ta.remove()
      return ok
    }
  } catch {
    return false
  }
  return false
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function printBriefing(briefing: WorkBriefingResult): void {
  if (typeof window === 'undefined') return
  const popup = window.open('', '_blank', 'width=820,height=920')
  if (!popup) {
    window.print?.()
    return
  }
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(briefing.company)} · ${escapeHtml(briefing.scopeLabel)}</title>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#1A1C1A;margin:32px auto;max-width:720px;line-height:1.7;font-size:14px;}
    h1{font-size:20px;margin:0 0 6px;}
    .meta{color:#5F665D;font-size:12.5px;margin-bottom:18px;}
    pre{white-space:pre-wrap;font-family:inherit;background:#FAFBF9;border:1px solid #E3E7E0;border-radius:12px;padding:18px 20px;margin:0;}
    @media print{body{margin:12mm;}}
  </style></head><body>
  <h1>${escapeHtml(briefing.company)} · ${escapeHtml(briefing.scopeLabel)}</h1>
  <div class="meta">统计范围：${escapeHtml(briefing.dateRange)} · 生成日期：${escapeHtml(briefing.businessDate)}</div>
  <pre>${escapeHtml(briefing.copyText)}</pre>
  <script>window.onload=function(){window.print();};</script>
  </body></html>`
  popup.document.open()
  popup.document.write(html)
  popup.document.close()
}

const noopEffect = (): void => {}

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
    onActionPrompt,
  }: {
    open: boolean
    scope: WorkBriefingScope
    loading: boolean
    error: string
    briefing: WorkBriefingResult | null
    onChangeScope: (next: WorkBriefingScope) => void
    onClose: () => void
    onActionPrompt: (prompt: string, label: string) => void
  }) {
    const [copied, setCopied] = useState(false)

    useEffect(() => {
      if (!open) setCopied(false)
    }, [open, scope])

    useEffect(() => {
      if (!open || typeof window === 'undefined') return undefined
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') onClose()
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [open, onClose])

    if (!open) return null

    const handleCopy = async () => {
      if (!briefing?.copyText) return
      const ok = await copyPlainText(briefing.copyText)
      if (ok) {
        setCopied(true)
        globalThis.setTimeout(() => setCopied(false), 2500)
      }
    }

    const sectionCardStyle = {
      border: `1px solid ${V11.line}`,
      borderRadius: 12,
      padding: '13px 15px',
      background: V11.white,
      display: 'grid',
      gap: 9,
    }

    const maxExpenseNum = briefing?.topExpenses.reduce((m, e) => {
      const val = Number(e.amount.replace(/,/g, '')) || 0
      return val > m ? val : m
    }, 0) || 1

    return jsx('div', {
      role: 'dialog',
      'aria-modal': true,
      'aria-label': '老板财务工作汇报',
      'data-qianlai-briefing-modal': 'true',
      onClick: (ev: { target: unknown; currentTarget: unknown }) => {
        if (ev.target === ev.currentTarget) onClose()
      },
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(20, 26, 20, 0.42)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '18px 16px',
        boxSizing: 'border-box',
      },
      children: jsx('div', {
        style: {
          width: 'min(760px, 100%)',
          maxHeight: 'min(88vh, 820px)',
          background: V11.paper,
          border: `1px solid ${V11.line}`,
          borderRadius: 18,
          boxShadow: '0 24px 64px rgba(18, 26, 18, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: V11.ink,
          fontSize: 13.5,
        },
        children: [
          // 顶部标题栏 + 月报/周报切换
          jsx('header', {
            style: {
              padding: '14px 18px 12px',
              background: V11.white,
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
                style: { display: 'grid', gap: 3, minWidth: 0 },
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                    children: [
                      jsx('strong', { style: { fontSize: 16, fontWeight: 800, color: V11.ink }, children: briefing?.scopeLabel || '老板财务工作汇报' }),
                      briefing ? jsx('span', { className: 'ql-num', style: v11BadgeStyle('neutral'), children: briefing.dateRange }) : null,
                    ],
                  }),
                  jsx('span', { style: { fontSize: 12, color: V11.muted }, children: briefing ? `${briefing.company} · 30 秒看完 4 件事（不含科目代码）` : '正在从本机账本汇总真实数据…' }),
                ],
              }),
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 8 },
                children: [
                  jsx('div', {
                    role: 'tablist',
                    'aria-label': '汇报周期切换',
                    style: { display: 'inline-flex', gap: 3, padding: 3, borderRadius: 999, background: '#ECEFE9' },
                    children: [
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': scope === 'month',
                        'data-qianlai-briefing-scope': 'month',
                        disabled: loading,
                        onClick: () => onChangeScope('month'),
                        style: {
                          border: 'none',
                          borderRadius: 999,
                          padding: '4px 12px',
                          fontSize: 12,
                          fontWeight: scope === 'month' ? 700 : 500,
                          background: scope === 'month' ? V11.white : 'transparent',
                          color: scope === 'month' ? V11.ink : V11.muted,
                          boxShadow: scope === 'month' ? '0 1px 3px rgba(20,26,20,0.08)' : 'none',
                          cursor: 'pointer',
                        },
                        children: '月度汇报',
                      }),
                      jsx('button', {
                        type: 'button',
                        role: 'tab',
                        'aria-selected': scope === 'week',
                        'data-qianlai-briefing-scope': 'week',
                        disabled: loading,
                        onClick: () => onChangeScope('week'),
                        style: {
                          border: 'none',
                          borderRadius: 999,
                          padding: '4px 12px',
                          fontSize: 12,
                          fontWeight: scope === 'week' ? 700 : 500,
                          background: scope === 'week' ? V11.white : 'transparent',
                          color: scope === 'week' ? V11.ink : V11.muted,
                          boxShadow: scope === 'week' ? '0 1px 3px rgba(20,26,20,0.08)' : 'none',
                          cursor: 'pointer',
                        },
                        children: '本周简报',
                      }),
                    ],
                  }),
                  jsx('button', {
                    type: 'button',
                    'aria-label': '关闭汇报',
                    'data-qianlai-briefing-close': true,
                    onClick: onClose,
                    style: { ...V11_GHOST_BUTTON, padding: '4px 9px', fontSize: 14, lineHeight: 1 },
                    children: '×',
                  }),
                ],
              }),
            ],
          }),

          // 可滚动主体区
          jsx('div', {
            style: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '14px 18px', display: 'grid', gap: 11 },
            children: loading && !briefing
              ? jsx('div', { style: { padding: '32px 12px', textAlign: 'center', color: V11.muted }, children: '正在从本机账本核算确定性数据…' })
              : error
                ? jsx('div', { style: { padding: '20px 14px', borderRadius: 12, background: V11.coralTint, border: `1px solid ${V11.coralBorder}`, color: V11.ink }, children: error })
                : briefing
                  ? [
                      // 一句话结论卡
                      jsx('div', {
                        'data-qianlai-briefing-headline': true,
                        style: {
                          padding: '12px 15px',
                          borderRadius: 12,
                          background: briefing.hasActivity ? 'linear-gradient(90deg, #F3FBE9 0%, #FFFFFF 100%)' : '#FAFBF9',
                          border: briefing.hasActivity ? `1px solid ${V11.greenBorder}` : `1px solid ${V11.line}`,
                          borderLeft: `4px solid ${briefing.hasActivity ? V11.green : V11.muted}`,
                          display: 'grid',
                          gap: 4,
                        },
                        children: [
                          jsx('span', { style: { fontSize: 11.5, fontWeight: 700, color: briefing.hasActivity ? '#1E7311' : V11.muted }, children: briefing.hasActivity ? '张姐一句话总结' : '本周期无变动提示（免打扰）' }),
                          jsx('strong', { style: { fontSize: 14.5, fontWeight: 750, color: V11.ink, lineHeight: 1.5 }, children: briefing.headline }),
                        ],
                      }, 'headline'),

                      // 一、干了啥
                      jsx('section', {
                        'aria-label': '干了啥',
                        style: sectionCardStyle,
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                            children: [
                              jsx('h4', { style: { margin: 0, fontSize: 13.5, fontWeight: 800, color: V11.ink }, children: '一、干了啥（账务与材料进度）' }),
                              jsx('div', {
                                style: { display: 'inline-flex', gap: 6, flexWrap: 'wrap' },
                                children: [
                                  jsx('span', { className: 'ql-num', style: v11BadgeStyle('done'), children: `已记 ${briefing.workDone.voucherCount} 张凭证` }),
                                  jsx('span', { className: 'ql-num', style: v11BadgeStyle('neutral'), children: `归档 ${briefing.workDone.materialCount} 份材料` }),
                                  jsx('span', { className: 'ql-num', style: v11BadgeStyle(briefing.workDone.periodClosed ? 'done' : 'blue'), children: briefing.workDone.periodClosed ? '已结账锁月' : `月度进度 ${briefing.workDone.completedSteps}/${briefing.workDone.totalSteps}` }),
                                ],
                              }),
                            ],
                          }),
                          jsx('ul', {
                            style: { margin: 0, paddingLeft: 18, display: 'grid', gap: 5, fontSize: 13, color: V11.body, lineHeight: 1.55 },
                            children: briefing.workDone.bullets.map((b, i) => jsx('li', { children: b }, `wd-${i}`)),
                          }),
                        ],
                      }, 'sec-work'),

                      // 二、钱在哪与赚多少
                      jsx('section', {
                        'aria-label': '钱在哪与赚多少',
                        style: sectionCardStyle,
                        children: [
                          jsx('h4', { style: { margin: 0, fontSize: 13.5, fontWeight: 800, color: V11.ink }, children: '二、钱在哪与赚多少（资金与经营底数）' }),
                          jsx('div', {
                            style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 },
                            children: [
                              { label: '对公银行余额', value: '¥' + formatMoney(briefing.cashAndProfit.bankBalanceTotal), sub: `${briefing.cashAndProfit.bankAccounts.length || 1} 个账户核算`, accent: false },
                              { label: '本期营收', value: '¥' + formatMoney(briefing.cashAndProfit.revenue), sub: briefing.cashAndProfit.momComparison?.revenueDiffText || '本机真实入账', accent: false },
                              { label: '本期成本费用', value: '¥' + formatMoney(briefing.cashAndProfit.expense), sub: briefing.cashAndProfit.grossMarginText ? `毛利率 ${briefing.cashAndProfit.grossMarginText}` : '全口径成本费用', accent: false },
                              {
                                label: briefing.cashAndProfit.profit.startsWith('-') ? '本期净亏损' : '本期净利润',
                                value: '¥' + formatMoney(briefing.cashAndProfit.profit),
                                sub: briefing.cashAndProfit.netMarginText ? `净利率 ${briefing.cashAndProfit.netMarginText}` : (briefing.cashAndProfit.momComparison?.profitDiffText || ''),
                                accent: true,
                              },
                            ].map(kpi => jsx('div', {
                              style: {
                                padding: '9px 11px',
                                borderRadius: 10,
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
                                    fontSize: 15,
                                    fontWeight: 800,
                                    color: kpi.value.includes('-') ? V11.coralDeep : kpi.accent ? '#1E7311' : V11.ink,
                                  },
                                  children: kpi.value,
                                }),
                                kpi.sub ? jsx('span', { style: { fontSize: 11, color: V11.muted, lineHeight: 1.35 }, children: kpi.sub }) : null,
                              ],
                            }, kpi.label)),
                          }),
                          briefing.cashAndProfit.weeklyCash ? jsx('div', {
                            className: 'ql-num',
                            style: { padding: '7px 10px', borderRadius: 9, background: '#F4F8FD', border: '1px solid #D5E4F7', fontSize: 12, color: '#244A73' },
                            children: `本周银行流水变动：流入 ¥${formatMoney(briefing.cashAndProfit.weeklyCash.inflow)} · 流出 ¥${formatMoney(briefing.cashAndProfit.weeklyCash.outflow)} · 净变动 ¥${formatMoney(briefing.cashAndProfit.weeklyCash.netFlow)}`,
                          }) : null,
                          jsx('div', {
                            className: 'ql-num',
                            style: { display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: 12, color: V11.muted, paddingTop: 2 },
                            children: [
                              jsx('span', { children: `待收客户尾款：¥${formatMoney(briefing.cashAndProfit.receivableBalance)}` }),
                              jsx('span', { children: `待付供应商款：¥${formatMoney(briefing.cashAndProfit.payableBalance)}` }),
                              jsx('span', { children: `个人垫付待还：¥${formatMoney(briefing.cashAndProfit.personalAdvanceRemaining)}` }),
                            ],
                          }),
                        ],
                      }, 'sec-cash'),

                      // 三、花在哪 Top 费用
                      jsx('section', {
                        'aria-label': '主要支出 Top 明细',
                        style: sectionCardStyle,
                        children: [
                          jsx('h4', { style: { margin: 0, fontSize: 13.5, fontWeight: 800, color: V11.ink }, children: '三、花在哪（主要支出 Top 明细）' }),
                          briefing.topExpenses.length === 0
                            ? jsx('p', { style: { margin: 0, fontSize: 12.5, color: V11.muted }, children: '本统计期内暂无已入账的成本或费用支出。' })
                            : jsx('div', {
                              style: { display: 'grid', gap: 7 },
                              children: briefing.topExpenses.map((exp, idx) => {
                                const num = Number(exp.amount.replace(/,/g, '')) || 0
                                const pctW = Math.max(8, Math.round((num / maxExpenseNum) * 100))
                                return jsx('div', {
                                  style: { display: 'grid', gap: 3 },
                                  children: [
                                    jsx('div', {
                                      style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12.5 },
                                      children: [
                                        jsx('span', { style: { fontWeight: 600, color: V11.ink }, children: `${idx + 1}. ${exp.label}` }),
                                        jsx('span', {
                                          className: 'ql-num',
                                          style: { color: V11.body, fontWeight: 700 },
                                          children: `¥${formatMoney(exp.amount)} · 占支出 ${exp.shareOfExpense}${exp.shareOfRevenue ? ` / 营收 ${exp.shareOfRevenue}` : ''}`,
                                        }),
                                      ],
                                    }),
                                    jsx('div', {
                                      style: { height: 6, borderRadius: 999, background: '#EFF2EC', overflow: 'hidden' },
                                      children: jsx('div', {
                                        style: {
                                          width: `${pctW}%`,
                                          height: '100%',
                                          borderRadius: 999,
                                          background: idx === 0 ? '#E5694B' : idx === 1 ? '#EB9652' : '#96B58B',
                                        },
                                      }),
                                    }),
                                  ],
                                }, `${exp.label}-${idx}`)
                              }),
                            }),
                        ],
                      }, 'sec-exp'),

                      // 四、还差啥
                      jsx('section', {
                        'aria-label': '还差啥',
                        style: sectionCardStyle,
                        children: [
                          jsx('div', {
                            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                            children: [
                              jsx('h4', { style: { margin: 0, fontSize: 13.5, fontWeight: 800, color: V11.ink }, children: '四、还差啥（待您确认或关注）' }),
                              jsx('span', {
                                style: v11BadgeStyle(briefing.attention.totalCount > 0 ? 'attention' : 'done'),
                                children: briefing.attention.totalCount > 0 ? `${briefing.attention.totalCount} 项待处理` : '全部齐备',
                              }),
                            ],
                          }),
                          briefing.attention.items.length === 0
                            ? jsx('p', { style: { margin: 0, fontSize: 12.5, color: '#1E7311', fontWeight: 600 }, children: '✓ 当前暂无阻塞待办，账务与报税进度正常。' })
                            : jsx('div', {
                              style: { display: 'grid', gap: 6 },
                              children: briefing.attention.items.map((item, idx) => jsx('div', {
                                style: {
                                  padding: '8px 11px',
                                  borderRadius: 9,
                                  background: item.urgent ? V11.coralTint : '#FAFBF9',
                                  border: item.urgent ? `1px solid ${V11.coralBorder}` : `1px solid ${V11.lineSoft}`,
                                  display: 'grid',
                                  gap: 2,
                                  fontSize: 12.5,
                                },
                                children: [
                                  jsx('div', {
                                    style: { display: 'flex', alignItems: 'center', gap: 6 },
                                    children: [
                                      jsx('span', { style: { width: 6, height: 6, borderRadius: '50%', background: v11DotColor(item.urgent ? 'attention' : 'neutral'), flexShrink: 0 } }),
                                      jsx('strong', { style: { color: V11.ink }, children: item.title }),
                                    ],
                                  }),
                                  jsx('span', { style: { color: V11.muted, paddingLeft: 12 }, children: item.detail }),
                                ],
                              }, `${item.kind}-${idx}`)),
                            }),
                          jsx('div', {
                            style: {
                              padding: '8px 11px',
                              borderRadius: 9,
                              background: '#F6FAF3',
                              border: `1px solid ${V11.greenBorder}`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              flexWrap: 'wrap',
                              fontSize: 12.5,
                            },
                            children: [
                              jsx('span', { style: { color: V11.ink }, children: `建议下一步：${briefing.attention.nextAction.summary}` }),
                              jsx('button', {
                                type: 'button',
                                className: 'ql-btn-soft',
                                onClick: () => {
                                  onClose()
                                  onActionPrompt(briefing.attention.nextAction.prompt, briefing.attention.nextAction.label)
                                },
                                style: { ...V11_SOFT_GREEN_BUTTON, padding: '4px 10px', fontSize: 11.5 },
                                children: `${briefing.attention.nextAction.label} ›`,
                              }),
                            ],
                          }),
                        ],
                      }, 'sec-att'),

                      jsx('p', {
                        style: { margin: '2px 2px 0', fontSize: 11.5, color: V11.muted, lineHeight: 1.5 },
                        children: briefing.boundaryNote,
                      }, 'boundary'),
                    ]
                  : null,
          }),

          // 吸底操作条：一键复制转发 / 打印存 PDF / 发给张姐展开讲
          jsx('footer', {
            style: {
              padding: '11px 18px',
              background: V11.white,
              borderTop: `1px solid ${V11.line}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
              flexShrink: 0,
            },
            children: [
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
                children: [
                  jsx('button', {
                    type: 'button',
                    className: 'ql-btn-ghost',
                    disabled: !briefing,
                    onClick: () => { if (briefing) printBriefing(briefing) },
                    style: { ...V11_GHOST_BUTTON, padding: '6px 11px', fontSize: 12 },
                    children: '打印 / 存 PDF',
                  }),
                  jsx('button', {
                    type: 'button',
                    className: 'ql-btn-soft',
                    disabled: !briefing,
                    onClick: () => {
                      if (!briefing) return
                      const label = briefing.scope === 'week' ? '本周简报' : `${briefing.periodKey} 月度汇报`
                      const prompt = briefing.scope === 'week'
                        ? '请调用 moneycome_work_briefing(scope="week") 给我做一份本周财务工作简报，并指出最需要我拍板的一件事。'
                        : `请调用 moneycome_work_briefing(scope="month", periodKey="${briefing.periodKey}") 给我做一份 ${briefing.periodKey} 月度财务工作汇报，并指出最需要我拍板的一件事。`
                      onClose()
                      onActionPrompt(prompt, label)
                    },
                    style: { ...V11_SOFT_GREEN_BUTTON, padding: '6px 11px', fontSize: 12 },
                    children: '让张姐在对话里展开讲',
                  }),
                ],
              }),
              jsx('button', {
                type: 'button',
                className: 'ql-btn-primary',
                'data-qianlai-briefing-copy': true,
                disabled: !briefing,
                onClick: () => handleCopy(),
                style: { ...V11_PRIMARY_BUTTON, padding: '7px 16px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 },
                children: [qlIcon(jsx, 'brief', 13), copied ? '✓ 已复制转发纯文本' : '一键复制转发（微信 / 合伙人）'],
              }),
            ],
          }),
        ],
      }),
    })
  }
}
