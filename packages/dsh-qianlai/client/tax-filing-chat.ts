/**
 * 钱来张姐 · 对话内「报税期作战与一键传回执消警卡」（conversation.chat.node）。
 *
 * 触发时机：本轮调用 `moneycome_tax_work(action="filing-brief")` 成功返回报税作战单时，
 * 直接在左侧对话流里呈上结构化卡片：
 * - 一眼看清本期必办税种、正确办理入口（纠偏手机 App vs 电脑端扣缴端）、应填参考底稿数字、风险预警与可展开 3–5 步指引；
 * - 「本月不用管」安抚定心丸；
 * - 底部一键「报完了，上传回执 / 截图消警」（直连 pickFiles，失败给出兜底指引）+ 北京/浙江「打开只读电税沙箱核对状态」。
 */
import { V11, V11_GHOST_BUTTON, V11_PRIMARY_BUTTON, V11_SOFT_GREEN_BUTTON, v11BadgeStyle } from './brand-v11.js'
import type { ClientContext, ClientSessionEvent, JsxFn, TaxFilingBrief } from './rpc-contracts.js'
import { extractToolCallId, extractToolText, safeParseJsonObject } from './shared/utils.js'

export const taxFilingChatKind = 'moneycome-tax-filing-card'
const yieldAfterTools = new Set(['ask_user_question', 'moneycome_onboarding'])

interface TaxChatState {
  readonly callId?: string
  readonly attachCallId?: string
  readonly brief?: TaxFilingBrief
  readonly receiptAttachedInTurn?: boolean
  readonly yielded?: boolean
  readonly anchorSeq?: number
}

export function taxFilingChatDefinition(toolResultText: (event: ClientSessionEvent) => string | undefined) {
  const turn = (event: ClientSessionEvent, role = 'update') =>
    Number.isSafeInteger(event.data?.turn) ? { id: String(event.data?.turn), role } : null
  return {
    kind: taxFilingChatKind,
    target: 'chat',
    match: {
      'turn/start': (event: ClientSessionEvent) => turn(event, 'start'),
      'turn/end': (event: ClientSessionEvent) => turn(event),
      'tool/call': (event: ClientSessionEvent) => {
        const name = event.data?.name ?? ''
        return name === 'moneycome_tax_work' || yieldAfterTools.has(name) ? turn(event) : null
      },
      'tool/result': (event: ClientSessionEvent) =>
        event.data?.message?.source?.kind === 'tool' ? turn(event) : null,
    },
    start: (): TaxChatState => ({}),
    update: ({ state }: { state: TaxChatState }, { event }: { event: ClientSessionEvent }): TaxChatState => {
      if (event.type === 'turn/end') {
        return event.data?.reason?.kind === 'completed' && !state.yielded && state.brief && event.seq !== undefined
          ? { ...state, anchorSeq: event.seq }
          : state
      }
      if (event.type === 'tool/call') {
        const name = event.data?.name ?? ''
        if (yieldAfterTools.has(name)) return { ...state, yielded: true }
        const args = safeParseJsonObject(event.data?.arguments)
        if (name === 'moneycome_tax_work' && args?.action === 'filing-brief' && typeof event.data?.callId === 'string') {
          // 保留已有 brief，避免同轮第二次调用失败把前一次合法 brief 抹空
          return { ...state, callId: event.data.callId, yielded: false }
        }
        if (name === 'moneycome_tax_work' && args?.action === 'attach' && typeof event.data?.callId === 'string') {
          return { ...state, attachCallId: event.data.callId }
        }
        return state
      }
      const callId = extractToolCallId(event)
      if (!callId) return state
      if (state.attachCallId && callId === state.attachCallId) {
        const parsedAttach = safeParseJsonObject(extractToolText(event) ?? toolResultText(event))
        if (parsedAttach?.accepted === true) {
          return { ...state, receiptAttachedInTurn: true }
        }
        return state
      }
      if (!state.callId || callId !== state.callId) return state
      const parsed = safeParseJsonObject(extractToolText(event) ?? toolResultText(event))
      if (
        !parsed ||
        parsed.accepted !== true ||
        typeof parsed.filingMonthLabel !== 'string' ||
        !Array.isArray(parsed.actionItems)
      ) {
        return state
      }
      const normalized = {
        ...parsed,
        exemptItems: Array.isArray(parsed.exemptItems) ? parsed.exemptItems : [],
        filedItems: Array.isArray(parsed.filedItems) ? parsed.filedItems : [],
        otherObligations: Array.isArray(parsed.otherObligations) ? parsed.otherObligations : [],
      } as unknown as TaxFilingBrief
      return { ...state, brief: normalized }
    },
    publication: ({ event }: { event: ClientSessionEvent }) => event.type === 'turn/end' ? 'immediate' : 'none',
    buildViewNode: ({ key, id, state, start }: { key: string; id: string; state: TaxChatState; start: { location: unknown } }) =>
      state?.anchorSeq === undefined || !state.brief ? null : {
        key,
        id,
        kind: taxFilingChatKind,
        target: 'chat',
        anchorSeq: state.anchorSeq,
        location: start.location,
        groupTree: 'turn',
        visibility: 'visible',
        data: {
          brief: state.brief,
          ...(state.receiptAttachedInTurn ? { receiptAttachedInTurn: true } : {}),
        },
      },
  }
}

interface TaxCardUiState {
  readonly sandboxBusy: boolean
  readonly feedback: string
}

export function registerTaxFilingChat(
  ctx: ClientContext,
  {
    jsx,
    useState,
    usePreset,
    toolResultText,
    panelSectionStyle,
    pickFiles,
    openReportsSubpage,
    onStartTaxFilingCheck,
  }: {
    jsx: JsxFn
    useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
    usePreset: (sessionId: string, useSessions: unknown) => unknown
    toolResultText: (event: ClientSessionEvent) => string | undefined
    panelSectionStyle: Record<string, unknown>
    pickFiles: (sessionId: string) => boolean
    openReportsSubpage: (sessionId: string) => void
    onStartTaxFilingCheck?: (sessionId: string, target: { province: string; city: string; companyName: string }) => Promise<void> | void
  },
) {
  ctx.inject(['uiConversation'], scope => {
    scope.effect(
      () => scope.uiConversation?.events.register(taxFilingChatDefinition(toolResultText)),
      'dsh-qianlai: tax filing brief card',
    )
  })
  ctx.slots.inject('conversation.chat.node', () =>
    ctx.slots.register({ name: 'conversation.chat.node', key: taxFilingChatKind }, TaxFilingChatCard),
  )

  function TaxFilingChatCardBody({
    sessionId,
    brief,
    receiptAttachedInTurn,
  }: {
    sessionId: string
    brief: TaxFilingBrief
    receiptAttachedInTurn?: boolean
  }) {
    const [ui, setUi] = useState<TaxCardUiState>({ sandboxBusy: false, feedback: '' })
    const primaryBtn = {
      borderRadius: 999,
      padding: '9px 20px',
      font: 'inherit',
      fontSize: 14,
      fontWeight: 700,
      cursor: 'pointer',
    } as const
    const subtleBtn = {
      borderRadius: 999,
      padding: '5px 12px',
      font: 'inherit',
      fontSize: 12.5,
      fontWeight: 600,
      cursor: 'pointer',
    } as const

    const canSandbox = Boolean(
      brief.sandboxCheck?.supported &&
      brief.sandboxCheck.province &&
      brief.sandboxCheck.city &&
      typeof onStartTaxFilingCheck === 'function',
    )
    const exemptItems = Array.isArray(brief.exemptItems) ? brief.exemptItems : []
    const filedItems = Array.isArray(brief.filedItems) ? brief.filedItems : []
    const otherObligations = Array.isArray(brief.otherObligations) ? brief.otherObligations : []

    const formatExemptLine = (ex: TaxFilingBrief['exemptItems'][number]) => {
      const hasDateInReason = Boolean(ex.nextDueDate && ex.reason.includes(ex.nextDueDate))
      const suffix = ex.nextDueDate && !hasDateInReason ? `（下次截止 ${ex.nextDueDate}）` : ''
      return `${ex.title}：${ex.reason}${suffix}`
    }

    const pickHeroFigures = (figs: readonly { readonly label: string; readonly value: string }[]) => {
      if (figs.length <= 3) return { hero: figs, extra: [] as typeof figs }
      const prioritized = figs.filter(f => !/所属期|汇算年度/.test(f.label))
      const hero = (prioritized.length >= 2 ? prioritized : figs).slice(0, 3)
      const heroSet = new Set(hero)
      const extra = figs.filter(f => !heroSet.has(f))
      return { hero, extra }
    }

    const handleSandbox = async () => {
      if (ui.sandboxBusy) return
      setUi({ sandboxBusy: true, feedback: '' })
      try {
        await onStartTaxFilingCheck?.(sessionId, {
          province: brief.sandboxCheck.province!,
          city: brief.sandboxCheck.city!,
          companyName: brief.company,
        })
        setUi({ sandboxBusy: false, feedback: '' })
      } catch (err) {
        setUi({
          sandboxBusy: false,
          feedback: (err as Error)?.message || '打开只读税务沙箱失败，请稍后重试或直接上传官方页面截图核对。',
        })
      }
    }

    return jsx('section', {
      'aria-label': `${brief.filingMonthLabel} 报税作战卡`,
      'data-qianlai-tax-filing-chat-card': 'true',
      style: {
        ...panelSectionStyle,
        boxSizing: 'border-box',
        width: '100%',
        maxWidth: 'min(100%, 42rem)',
        minWidth: 0,
        padding: '16px 18px',
        borderRadius: 16,
        borderColor: brief.actionItems.length > 0 ? V11.coralBorder : V11.greenBorder,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 14,
        overflowWrap: 'anywhere',
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
          children: [
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
              children: [
                jsx('strong', { style: { fontSize: 16, fontWeight: 800, color: V11.ink }, children: `${brief.filingMonthLabel} · 报税作战卡` }),
                jsx('span', {
                  style: { ...v11BadgeStyle(brief.actionItems.length > 0 ? 'attention' : 'done'), fontSize: 12.5, padding: '4px 11px' },
                  children: brief.actionItems.length > 0 ? `本期必办 ${brief.actionItems.length} 项` : '本期暂无待办',
                }),
                receiptAttachedInTurn ? jsx('span', { style: { ...v11BadgeStyle('done'), fontSize: 12.5 }, children: '本轮已归档新回执' }) : null,
              ],
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-tax-chat-open-workbench': 'true',
              onClick: () => openReportsSubpage(sessionId),
              style: { ...V11_GHOST_BUTTON, ...subtleBtn },
              children: '右侧看报税板 ›',
            }),
          ],
        }),

        // 本期必办项：首屏仅放「税种 + 截止态 + 办理入口 + 最多 3 个大号关键数字」，其余细项/提醒/步骤收进折叠区
        ...brief.actionItems.map(item => {
          const { hero, extra } = pickHeroFigures(item.draftFigures)
          const warnList = Array.isArray(item.warnings) ? item.warnings : []
          const hasDetails = extra.length > 0 || Boolean(item.portalHint) || warnList.length > 0 || item.steps.length > 0
          return jsx('div', {
            'data-qianlai-tax-chat-item': item.taxKind,
            style: {
              padding: '15px 16px',
              borderRadius: 14,
              background: item.urgency === 'overdue-unconfirmed' ? '#FFF8F6' : '#FAFBF9',
              border: `1px solid ${item.urgency === 'overdue-unconfirmed' ? V11.coralBorder : V11.lineSoft}`,
              display: 'grid',
              gap: 11,
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                children: [
                  jsx('strong', { style: { fontSize: 15.5, fontWeight: 800, color: V11.ink }, children: `${item.title} · ${item.periodKey}` }),
                  jsx('div', {
                    style: { display: 'inline-flex', gap: 6, flexWrap: 'wrap' },
                    children: [
                      jsx('span', { style: { ...v11BadgeStyle(item.urgency === 'open' ? 'blue' : 'attention'), fontSize: 12.5 }, children: item.urgencyLabel }),
                      jsx('span', { style: { ...v11BadgeStyle(item.filingReadiness === 'ready-draft' ? 'done' : 'neutral'), fontSize: 12.5 }, children: item.readinessLabel }),
                    ],
                  }),
                ],
              }),
              jsx('div', {
                style: {
                  padding: '8px 12px',
                  borderRadius: 10,
                  background: '#EFF6FD',
                  border: `1px solid ${V11.blueBorder}`,
                  fontSize: 13.5,
                  color: '#1A4B84',
                  lineHeight: 1.45,
                },
                children: [
                  jsx('strong', { children: `办理入口：${item.portalName}` }),
                ],
              }),
              item.officialCheck ? jsx('div', {
                style: {
                  padding: '7px 11px',
                  borderRadius: 9,
                  background: item.officialCheck.status === 'filed' ? '#EEF7E9' : '#FFF8F3',
                  border: `1px solid ${item.officialCheck.status === 'filed' ? V11.greenBorder : V11.coralBorder}`,
                  fontSize: 13,
                  fontWeight: 600,
                  color: item.officialCheck.status === 'filed' ? '#2D5E1E' : V11.coralDeep,
                },
                children: item.officialCheck.label,
              }) : null,
              hero.length > 0 ? jsx('div', {
                style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(118px, 1fr))', gap: 8 },
                children: hero.map((fig, idx) => jsx('div', {
                  style: {
                    padding: '10px 11px',
                    borderRadius: 11,
                    background: V11.white,
                    border: `1px solid ${V11.lineSoft}`,
                    display: 'grid',
                    gap: 3,
                  },
                  children: [
                    jsx('span', { style: { fontSize: 12, color: V11.muted }, children: fig.label }),
                    jsx('strong', { className: 'ql-num', style: { fontSize: 16.5, fontWeight: 800, color: V11.ink, letterSpacing: '-0.02em' }, children: fig.value }),
                  ],
                }, `${item.taxKind}-f-${idx}`)),
              }) : null,
              hasDetails ? jsx('details', {
                style: { fontSize: 13, color: V11.body },
                children: [
                  jsx('summary', {
                    style: { cursor: 'pointer', fontWeight: 650, color: '#2D5E1E', padding: '2px 0' },
                    children: `展开核对明细与 ${item.steps.length} 步指引${warnList.length > 0 ? `（含 ${warnList.length} 条提醒）` : ''}`,
                  }),
                  jsx('div', {
                    style: { marginTop: 9, display: 'grid', gap: 8 },
                    children: [
                      item.portalHint ? jsx('div', {
                        style: { fontSize: 12.5, color: '#1D4E89', lineHeight: 1.5 },
                        children: `入口提示：${item.portalHint}`,
                      }) : null,
                      extra.length > 0 ? jsx('div', {
                        style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 6 },
                        children: extra.map((fig, idx) => jsx('div', {
                          style: { padding: '7px 10px', borderRadius: 9, background: V11.white, border: `1px solid ${V11.lineSoft}`, display: 'grid', gap: 2 },
                          children: [
                            jsx('span', { style: { fontSize: 12, color: V11.muted }, children: fig.label }),
                            jsx('strong', { className: 'ql-num', style: { fontSize: 14, color: V11.ink }, children: fig.value }),
                          ],
                        }, `${item.taxKind}-ef-${idx}`)),
                      }) : null,
                      warnList.length > 0 ? jsx('div', {
                        'data-qianlai-tax-chat-warnings': item.taxKind,
                        style: {
                          padding: '8px 11px',
                          borderRadius: 9,
                          background: '#FFF8F0',
                          border: '1px solid #F2D3A8',
                          fontSize: 12.5,
                          color: '#8C4D00',
                          display: 'grid',
                          gap: 4,
                          lineHeight: 1.5,
                        },
                        children: warnList.slice(0, 4).map((w, idx) => jsx('span', { children: `• ${w}` }, `w-${idx}`)),
                      }) : null,
                      item.steps.length > 0 ? jsx('ol', {
                        style: { margin: 0, paddingLeft: 20, display: 'grid', gap: 4, lineHeight: 1.6, fontSize: 13 },
                        children: item.steps.map((st, idx) => jsx('li', { children: st }, `st-${idx}`)),
                      }) : null,
                    ],
                  }),
                ],
              }) : null,
            ],
          }, `${item.taxKind}-${item.periodKey}`)
        }),

        // 本月不用管（精简折叠成一行定心丸，不再铺成大段说明墙）
        (exemptItems.length > 0 || otherObligations.length > 0) ? jsx('details', {
          'data-qianlai-tax-chat-exempt': 'true',
          style: {
            padding: '10px 14px',
            borderRadius: 12,
            background: '#F5FAF3',
            border: `1px solid ${V11.greenBorder}`,
            fontSize: 13,
            color: '#2D5E1E',
          },
          children: [
            jsx('summary', {
              style: { cursor: 'pointer', fontWeight: 700, lineHeight: 1.45 },
              children: exemptItems.length > 0
                ? `本月不用管（${exemptItems.length} 项）：${exemptItems.map(e => e.title).join('、')}`
                : `其他已登记税种（${otherObligations.length} 项）`,
            }),
            jsx('div', {
              style: { marginTop: 8, display: 'grid', gap: 5, fontSize: 12.5, lineHeight: 1.5 },
              children: [
                ...exemptItems.map(ex => jsx('span', {
                  children: `• ${formatExemptLine(ex)}`,
                }, ex.taxKind)),
                otherObligations.length > 0 ? jsx('span', {
                  style: { color: V11.muted, paddingTop: 2 },
                  children: `• 其他已登记税种：${otherObligations.map(o => `${o.taxItem}（${o.filingCycle || '按规定申报'}）`).join('、')}`,
                }, 'other-ob') : null,
              ],
            }),
          ],
        }) : null,

        // 已归档回执条
        filedItems.length > 0 ? jsx('div', {
          style: { display: 'flex', flexWrap: 'wrap', gap: 6 },
          children: filedItems.map(f => jsx('span', {
            style: { ...v11BadgeStyle('done'), fontSize: 12.5 },
            children: `✓ 已报归档：${f.title} ${f.periodKey}`,
          }, `${f.taxKind}-${f.periodKey}`)),
        }) : null,

        ui.feedback ? jsx('div', {
          role: 'status',
          style: {
            padding: '8px 12px',
            borderRadius: 10,
            background: '#FFF8F3',
            border: `1px solid ${V11.coralBorder}`,
            fontSize: 13,
            color: V11.coralDeep,
          },
          children: ui.feedback,
        }) : null,

        // 大号主操作栏：一眼就能点
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
          children: [
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary',
              'data-qianlai-tax-chat-upload-receipt': 'true',
              onClick: () => {
                if (!pickFiles(sessionId)) {
                  setUi(prev => ({ ...prev, feedback: '可直接把申报回执 PDF 或成功截图拖入左侧输入框，或点输入框旁的 + 号上传。' }))
                }
              },
              style: { ...V11_PRIMARY_BUTTON, ...primaryBtn, background: V11.green, color: V11.ink },
              children: '报完了，上传回执 / 截图消警',
            }),
            canSandbox ? jsx('button', {
              type: 'button',
              className: 'ql-btn-soft',
              'data-qianlai-tax-chat-sandbox': 'true',
              disabled: ui.sandboxBusy,
              onClick: () => { void handleSandbox() },
              style: { ...V11_SOFT_GREEN_BUTTON, ...primaryBtn },
              children: ui.sandboxBusy ? '正在打开只读沙箱…' : `打开${brief.sandboxCheck.regionLabel || '电税'}只读核对`,
            }) : null,
          ],
        }),

        jsx('p', {
          style: { margin: 0, fontSize: 12, color: V11.weak, lineHeight: 1.45 },
          children: brief.complianceNotice,
        }),
      ],
    })
  }

  function TaxFilingChatCard({
    node,
    sessionId,
    useSessions,
  }: {
    node: { readonly id?: string; readonly data?: { readonly brief?: TaxFilingBrief; readonly receiptAttachedInTurn?: boolean } }
    sessionId: string
    useSessions: unknown
  }) {
    const active = usePreset(sessionId, useSessions) === 'moneycome-zhangjie'
    const brief = node?.data?.brief
    if (!active || !brief) return null
    return jsx(TaxFilingChatCardBody, {
      sessionId,
      brief,
      ...(node.data?.receiptAttachedInTurn ? { receiptAttachedInTurn: true } : {}),
    }, `${sessionId}:${node.id ?? '0'}`)
  }
}
