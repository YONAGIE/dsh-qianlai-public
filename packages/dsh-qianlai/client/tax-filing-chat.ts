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
    const pillBtn = {
      borderRadius: 999,
      padding: '5px 13px',
      font: 'inherit',
      fontSize: 12,
      fontWeight: 650,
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
        maxWidth: '41rem',
        borderColor: brief.actionItems.length > 0 ? V11.coralBorder : V11.greenBorder,
        display: 'grid',
        gap: 10,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
          children: [
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
              children: [
                jsx('strong', { style: { fontSize: 14.5, fontWeight: 800, color: V11.ink }, children: `${brief.filingMonthLabel} · 报税作战卡` }),
                jsx('span', {
                  style: v11BadgeStyle(brief.actionItems.length > 0 ? 'attention' : 'done'),
                  children: brief.actionItems.length > 0 ? `本期必办 ${brief.actionItems.length} 项` : '本期暂无待办',
                }),
                receiptAttachedInTurn ? jsx('span', { style: v11BadgeStyle('done'), children: '本轮已归档新回执' }) : null,
              ],
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-tax-chat-open-workbench': 'true',
              onClick: () => openReportsSubpage(sessionId),
              style: { ...V11_GHOST_BUTTON, ...pillBtn, padding: '3px 10px', fontSize: 11.5 },
              children: '右侧看报税板 ›',
            }),
          ],
        }),

        // 本期必办项（入口纠偏 + 官方核对态 + 风险预警 + 参考底稿数字 + 可展开步骤）
        ...brief.actionItems.map(item => jsx('div', {
          'data-qianlai-tax-chat-item': item.taxKind,
          style: {
            padding: '10px 12px',
            borderRadius: 12,
            background: item.urgency === 'overdue-unconfirmed' ? V11.coralTint : '#FAFBF9',
            border: `1px solid ${item.urgency === 'overdue-unconfirmed' ? V11.coralBorder : V11.lineSoft}`,
            display: 'grid',
            gap: 7,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('strong', { style: { fontSize: 13.5, color: V11.ink }, children: `${item.title} · ${item.periodKey}` }),
                jsx('div', {
                  style: { display: 'inline-flex', gap: 5, flexWrap: 'wrap' },
                  children: [
                    jsx('span', { style: v11BadgeStyle(item.urgency === 'open' ? 'blue' : 'attention'), children: item.urgencyLabel }),
                    jsx('span', { style: v11BadgeStyle(item.filingReadiness === 'ready-draft' ? 'done' : 'neutral'), children: item.readinessLabel }),
                  ],
                }),
              ],
            }),
            jsx('div', {
              style: {
                padding: '6px 9px',
                borderRadius: 9,
                background: '#EEF5FC',
                border: `1px solid ${V11.blueBorder}`,
                fontSize: 12,
                color: '#1D4E89',
                lineHeight: 1.45,
              },
              children: [
                jsx('strong', { children: `正确入口：${item.portalName}` }),
                item.portalHint ? ` — ${item.portalHint}` : '',
              ],
            }),
            item.officialCheck ? jsx('div', {
              style: {
                padding: '5px 9px',
                borderRadius: 8,
                background: item.officialCheck.status === 'filed' ? '#EEF7E9' : '#FFF8F3',
                border: `1px solid ${item.officialCheck.status === 'filed' ? V11.greenBorder : V11.coralBorder}`,
                fontSize: 11.5,
                color: item.officialCheck.status === 'filed' ? '#2D5E1E' : V11.coralDeep,
              },
              children: item.officialCheck.label,
            }) : null,
            item.draftFigures.length > 0 ? jsx('div', {
              style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 6 },
              children: item.draftFigures.slice(0, 6).map((fig, idx) => jsx('div', {
                style: {
                  padding: '6px 9px',
                  borderRadius: 8,
                  background: V11.white,
                  border: `1px solid ${V11.lineSoft}`,
                  display: 'grid',
                  gap: 2,
                },
                children: [
                  jsx('span', { style: { fontSize: 11, color: V11.muted }, children: fig.label }),
                  jsx('strong', { className: 'ql-num', style: { fontSize: 13, color: V11.ink }, children: fig.value }),
                ],
              }, `${item.taxKind}-f-${idx}`)),
            }) : null,
            Array.isArray(item.warnings) && item.warnings.length > 0 ? jsx('div', {
              'data-qianlai-tax-chat-warnings': item.taxKind,
              style: {
                padding: '7px 9px',
                borderRadius: 9,
                background: '#FFF8F0',
                border: `1px solid #F2D3A8`,
                fontSize: 11.5,
                color: '#8C4D00',
                display: 'grid',
                gap: 3,
                lineHeight: 1.45,
              },
              children: item.warnings.slice(0, 4).map((w, idx) => jsx('span', {
                children: `• ${w}`,
              }, `w-${idx}`)),
            }) : null,
            item.steps.length > 0 ? jsx('details', {
              style: { fontSize: 12, color: V11.body },
              children: [
                jsx('summary', { style: { cursor: 'pointer', fontWeight: 650, color: '#2D5E1E' }, children: `展开手把手 ${item.steps.length} 步办理指引` }),
                jsx('ol', {
                  style: { margin: '6px 0 0', paddingLeft: 18, display: 'grid', gap: 3, lineHeight: 1.55 },
                  children: item.steps.map((st, idx) => jsx('li', { children: st }, `st-${idx}`)),
                }),
              ],
            }) : null,
          ],
        }, `${item.taxKind}-${item.periodKey}`)),

        // 本月不用管（定心丸）
        exemptItems.length > 0 ? jsx('div', {
          'data-qianlai-tax-chat-exempt': 'true',
          style: {
            padding: '8px 11px',
            borderRadius: 11,
            background: '#F5FAF3',
            border: `1px solid ${V11.greenBorder}`,
            fontSize: 12,
            color: '#2D5E1E',
            display: 'grid',
            gap: 4,
          },
          children: [
            jsx('strong', { children: '本月不用管（已按登记周期自动排除）' }),
            ...exemptItems.map(ex => jsx('span', {
              children: `• ${ex.title}：${ex.reason}${ex.nextDueDate ? `（下次截止 ${ex.nextDueDate}）` : ''}`,
            }, ex.taxKind)),
          ],
        }) : null,

        // 其他已认定税种提示（如印花税等）
        otherObligations.length > 0 ? jsx('div', {
          style: {
            padding: '7px 10px',
            borderRadius: 10,
            background: '#FAFBF9',
            border: `1px solid ${V11.lineSoft}`,
            fontSize: 11.5,
            color: V11.muted,
          },
          children: `其他已登记税种：${otherObligations.map(o => `${o.taxItem}（${o.filingCycle || '按规定申报'}）`).join('、')}`,
        }) : null,

        // 已归档回执条
        filedItems.length > 0 ? jsx('div', {
          style: { display: 'flex', flexWrap: 'wrap', gap: 6 },
          children: filedItems.map(f => jsx('span', {
            style: v11BadgeStyle('done'),
            children: `✓ 已报归档：${f.title} ${f.periodKey}`,
          }, `${f.taxKind}-${f.periodKey}`)),
        }) : null,

        ui.feedback ? jsx('div', {
          role: 'status',
          style: {
            padding: '7px 10px',
            borderRadius: 10,
            background: '#FFF8F3',
            border: `1px solid ${V11.coralBorder}`,
            fontSize: 12,
            color: V11.coralDeep,
          },
          children: ui.feedback,
        }) : null,

        // 一键操作栏：上传回执消警 + 只读电税沙箱核对
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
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
              style: { ...V11_PRIMARY_BUTTON, ...pillBtn, background: V11.green, color: V11.ink },
              children: '报完了，上传回执 / 截图消警',
            }),
            canSandbox ? jsx('button', {
              type: 'button',
              className: 'ql-btn-soft',
              'data-qianlai-tax-chat-sandbox': 'true',
              disabled: ui.sandboxBusy,
              onClick: () => { void handleSandbox() },
              style: { ...V11_SOFT_GREEN_BUTTON, ...pillBtn },
              children: ui.sandboxBusy ? '正在打开只读沙箱…' : `打开${brief.sandboxCheck.regionLabel || '电税'}只读核对`,
            }) : null,
          ],
        }),

        jsx('p', {
          style: { margin: 0, fontSize: 11, color: V11.muted, lineHeight: 1.45 },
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
