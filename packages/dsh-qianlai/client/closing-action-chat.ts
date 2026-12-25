/**
 * 钱来张姐 · 对话内「月末结账体检与一键清卡点 / 出表锁月卡」（conversation.chat.node）。
 *
 * 触发时机：本轮调用 `moneycome_closing_check` 返回月结检查结果时，直接把检查通过/卡点列表
 * 与下一步一键操作按钮喂到老板嘴边：
 * - canClose === true（且非样本账）：一键「生成月度报表 XLSX」+ 一键「确认结账并锁月」；
 * - canClose === false：按真实卡点类型自动生成 1 键清理动作（补传流水 / 逐笔认领流水 / 补挂凭据 / 自动计提 / 确认期初 / 核对银企差额 / 结清上月等）。
 */
import { V11, V11_GHOST_BUTTON, V11_PRIMARY_BUTTON, V11_SOFT_GREEN_BUTTON, v11BadgeStyle } from './brand-v11.js'
import type { ClientContext, ClientSessionEvent, JsxFn } from './rpc-contracts.js'
import { extractToolCallId, extractToolText, safeParseJsonObject } from './shared/utils.js'

export const closingActionChatKind = 'moneycome-closing-action'
const yieldAfterTools = new Set(['moneycome_close_period', 'ask_user_question', 'moneycome_onboarding'])

interface ClosingBlockerView {
  readonly kind?: string
  readonly itemId?: string
  readonly itemName?: string
  readonly voucherNo?: string
  readonly summary?: string
  readonly factKey?: string
  readonly requiresManualReview?: boolean
  readonly previousPeriod?: string
  readonly detail?: string
  readonly message?: string
}

interface ClosingCheckRow {
  readonly check: string
  readonly passed: boolean
  readonly blockers: readonly ClosingBlockerView[]
}

interface ClosingCheckData {
  readonly periodKey: string
  readonly locked: boolean
  readonly canClose: boolean
  readonly isSampleBook?: boolean
  readonly checks: readonly ClosingCheckRow[]
}

interface ClosingCardState {
  readonly callId?: string
  readonly data?: ClosingCheckData
  readonly yielded?: boolean
  readonly anchorSeq?: number
}

export function closingActionDefinition(toolResultText: (event: ClientSessionEvent) => string | undefined) {
  const turn = (event: ClientSessionEvent, role = 'update') =>
    Number.isSafeInteger(event.data?.turn) ? { id: String(event.data?.turn), role } : null
  return {
    kind: closingActionChatKind,
    target: 'chat',
    match: {
      'turn/start': (event: ClientSessionEvent) => turn(event, 'start'),
      'turn/end': (event: ClientSessionEvent) => turn(event),
      'tool/call': (event: ClientSessionEvent) => {
        const name = event.data?.name ?? ''
        return name === 'moneycome_closing_check' || yieldAfterTools.has(name) || name === 'moneycome_record_entry'
          ? turn(event)
          : null
      },
      'tool/result': (event: ClientSessionEvent) =>
        event.data?.message?.source?.kind === 'tool' ? turn(event) : null,
    },
    start: (): ClosingCardState => ({}),
    update: ({ state }: { state: ClosingCardState }, { event }: { event: ClientSessionEvent }): ClosingCardState => {
      if (event.type === 'turn/end') {
        return event.data?.reason?.kind === 'completed' && !state.yielded && state.data && event.seq !== undefined
          ? { ...state, anchorSeq: event.seq }
          : state
      }
      if (event.type === 'tool/call') {
        const name = event.data?.name ?? ''
        if (name === 'moneycome_close_period') return {}
        if (yieldAfterTools.has(name)) return { ...state, yielded: true }
        if (name === 'moneycome_record_entry') {
          const args = safeParseJsonObject(event.data?.arguments)
          if (args?.preview !== true) return { ...state, yielded: true }
          return state
        }
        if (name === 'moneycome_closing_check' && typeof event.data?.callId === 'string') {
          return { ...state, callId: event.data.callId, yielded: false }
        }
        return state
      }
      const callId = extractToolCallId(event)
      if (!state.callId || callId !== state.callId) return state
      const parsed = safeParseJsonObject(extractToolText(event) ?? toolResultText(event))
      if (
        !parsed ||
        parsed.accepted !== true ||
        typeof parsed.periodKey !== 'string' ||
        parsed.locked === true ||
        !Array.isArray(parsed.checks)
      ) {
        return state
      }
      return {
        ...state,
        data: {
          periodKey: parsed.periodKey,
          locked: false,
          canClose: parsed.canClose === true,
          ...(parsed.isSampleBook === true ? { isSampleBook: true } : {}),
          checks: parsed.checks as readonly ClosingCheckRow[],
        },
      }
    },
    publication: ({ event }: { event: ClientSessionEvent }) => event.type === 'turn/end' ? 'immediate' : 'none',
    buildViewNode: ({ key, id, state, start }: { key: string; id: string; state: ClosingCardState; start: { location: unknown } }) =>
      state?.anchorSeq === undefined || !state.data ? null : {
        key,
        id,
        kind: closingActionChatKind,
        target: 'chat',
        anchorSeq: state.anchorSeq,
        location: start.location,
        groupTree: 'turn',
        visibility: 'visible',
        data: state.data,
      },
  }
}

interface QuickFixButton {
  readonly id: string
  readonly label: string
  readonly intent: 'pick-files' | 'send-prompt'
  readonly prompt?: string
  readonly primary?: boolean
}

function buildBlockerActions(periodKey: string, checks: readonly ClosingCheckRow[]): QuickFixButton[] {
  const buttons: QuickFixButton[] = []
  const seen = new Set<string>()
  const pushOnce = (btn: QuickFixButton) => {
    if (seen.has(btn.id)) return
    seen.add(btn.id)
    buttons.push(btn)
  }

  for (const row of checks) {
    if (row.passed) continue
    for (const b of row.blockers) {
      if (b.kind === 'opening_balances_unconfirmed') {
        pushOnce({
          id: 'fix-opening',
          label: '确认期初余额（或全为零）',
          intent: 'send-prompt',
          prompt: `请帮我确认 ${periodKey} 的期初余额：如果没有历史余额请帮我按全零确认，如果有科目余额表我马上发给你。`,
          primary: true,
        })
      } else if (b.kind === 'previous_period_open') {
        const prevLabel = b.previousPeriod ? `${b.previousPeriod} ` : '上个月'
        pushOnce({
          id: 'fix-prev-period',
          label: `先体检并结清${prevLabel}`,
          intent: 'send-prompt',
          prompt: b.previousPeriod
            ? `请先调用 moneycome_closing_check(periodKey="${b.previousPeriod}") 帮我检查并收口上个月 ${b.previousPeriod} 的结账卡点。`
            : `请帮我先检查上个月的未结账卡点，收口后再结 ${periodKey}。`,
          primary: true,
        })
      } else if (b.kind === 'statement_gap' || b.kind === 'statement_balance_unknown') {
        pushOnce({
          id: 'fix-statement-gap',
          label: '补传缺失银行流水',
          intent: 'pick-files',
          primary: true,
        })
      } else if (b.kind === 'unexplained_transaction') {
        pushOnce({
          id: 'fix-unexplained',
          label: '逐笔认领未关联流水',
          intent: 'send-prompt',
          prompt: `请调用 moneycome_unrecorded_statement_lines(periodKey="${periodKey}") 列出本月待认领流水，我直接在卡片里点用途。`,
          primary: true,
        })
      } else if (b.kind === 'bank_balance_mismatch') {
        pushOnce({
          id: 'fix-bank-mismatch',
          label: '逐笔核对银企余额差额',
          intent: 'send-prompt',
          prompt: `请帮我排查 ${periodKey} 账上银行存款与银行对账单余额对不上的具体差额原因（列出未关联流水或漏记收付款）。`,
        })
      } else if (b.kind === 'evidence_missing') {
        const evId = b.voucherNo ? `fix-evidence-${b.voucherNo}` : 'fix-evidence'
        pushOnce({
          id: evId,
          label: b.voucherNo ? `补齐 ${b.voucherNo} 凭据` : '补齐待补凭据',
          intent: 'send-prompt',
          prompt: b.voucherNo
            ? `请帮我核对凭证 ${b.voucherNo} 缺少的凭据；如果只需口头确认合同或报销说明请直接给我确认，需要原件我马上上传。`
            : `请列出 ${periodKey} 缺少凭据的凭证，告诉我哪些点确认就能补挂、哪些需要上传原件。`,
        })
      } else if (b.kind === 'correction_pending' || b.kind === 'voucher_unbalanced') {
        pushOnce({
          id: `fix-${b.kind}`,
          label: b.kind === 'correction_pending' ? '处理待补更正凭证' : '排查借贷不平凭证',
          intent: 'send-prompt',
          prompt: `请帮我核查 ${periodKey} 结账体检中的「${row.check}」异常凭证，并告诉我具体修复步骤。`,
        })
      } else if (b.kind === 'closing_item_pending' && b.itemId) {
        if (b.requiresManualReview) {
          pushOnce({
            id: `fix-manual-${b.itemId}`,
            label: `核对「${b.itemName || b.itemId}」人工项`,
            intent: 'send-prompt',
            prompt: `请说明 ${periodKey} 月末事项「${b.itemName || b.itemId}」（${b.itemId}）需要我提供哪些依据，核对后再处理。`,
          })
        } else {
          pushOnce({
            id: `fix-close-${b.itemId}`,
            label: `让张姐计提「${b.itemName || b.itemId}」`,
            intent: 'send-prompt',
            prompt: `请帮我处理 ${periodKey} 的月末事项「${b.itemName || b.itemId}」（${b.itemId}），先查规则并预演分录给我确认。`,
          })
        }
      } else if (b.kind === 'entity_fact_unknown' && b.factKey) {
        pushOnce({
          id: `fix-fact-${b.factKey}`,
          label: `确认是否涉及「${b.itemName || b.factKey}」`,
          intent: 'send-prompt',
          prompt: `请用选择卡向我确认公司是否涉及「${b.itemName || b.factKey}」（${b.factKey}），确认后直接写入企业档案。`,
        })
      }
    }
  }
  return buttons.slice(0, 5)
}

interface ClosingUiState {
  readonly triggeredIds: Readonly<Record<string, boolean>>
  readonly feedback: string
}

export function registerClosingActionChat(
  ctx: ClientContext,
  {
    jsx,
    useState,
    usePreset,
    toolResultText,
    panelSectionStyle,
    sendReply,
    pickFiles,
  }: {
    jsx: JsxFn
    useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
    usePreset: (sessionId: string, useSessions: unknown) => unknown
    toolResultText: (event: ClientSessionEvent) => string | undefined
    panelSectionStyle: Record<string, unknown>
    sendReply: (sessionId: string, text: string) => Promise<unknown> | void
    pickFiles: (sessionId: string) => boolean
  },
) {
  ctx.inject(['uiConversation'], scope => {
    scope.effect(
      () => scope.uiConversation?.events.register(closingActionDefinition(toolResultText)),
      'dsh-qianlai: closing action card',
    )
  })
  ctx.slots.inject('conversation.chat.node', () =>
    ctx.slots.register({ name: 'conversation.chat.node', key: closingActionChatKind }, ClosingActionCard),
  )

  function ClosingActionCardBody({
    sessionId,
    data,
  }: {
    sessionId: string
    data: ClosingCheckData
  }) {
    const [ui, setUi] = useState<ClosingUiState>({ triggeredIds: {}, feedback: '' })
    const passedCount = data.checks.filter(c => c.passed).length
    const totalChecks = data.checks.length
    const failedChecks = data.checks.filter(c => !c.passed)
    const blockerActions = data.canClose ? [] : buildBlockerActions(data.periodKey, data.checks)
    const hasNotEndedOnly = !data.canClose && failedChecks.length > 0 && failedChecks.every(
      c => c.blockers.every(b => b.kind === 'period_not_ended'),
    )

    const pillBtn = {
      borderRadius: 999,
      padding: '9px 18px',
      font: 'inherit',
      fontSize: 14,
      fontWeight: 700,
      cursor: 'pointer',
    } as const

    const triggerPrompt = async (id: string, prompt: string) => {
      if (ui.triggeredIds[id]) return
      setUi(prev => ({
        triggeredIds: { ...prev.triggeredIds, [id]: true },
        feedback: '',
      }))
      try {
        await sendReply(sessionId, prompt)
      } catch (err) {
        setUi(prev => {
          const next = { ...prev.triggeredIds }
          delete next[id]
          return {
            triggeredIds: next,
            feedback: (err as Error)?.message || '发送失败，请等当前对话就绪后重试。',
          }
        })
      }
    }

    const runBtn = (btn: QuickFixButton) => {
      if (btn.intent === 'pick-files') {
        if (!pickFiles(sessionId)) {
          setUi(prev => ({ ...prev, feedback: '可直接把银行对账单拖入左侧输入框，或点输入框旁的 + 号上传。' }))
        }
        return
      }
      if (btn.prompt) void triggerPrompt(btn.id, btn.prompt)
    }

    const passedChecks = data.checks.filter(c => c.passed)

    return jsx('section', {
      'aria-label': `${data.periodKey} 月末结账体检卡`,
      'data-qianlai-closing-action-card': data.canClose ? 'ready' : 'blocked',
      style: {
        ...panelSectionStyle,
        boxSizing: 'border-box',
        width: '100%',
        maxWidth: 'min(100%, 42rem)',
        minWidth: 0,
        padding: '16px 18px',
        borderRadius: 16,
        borderColor: data.canClose ? V11.greenBorder : V11.coralBorder,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 13,
        overflowWrap: 'anywhere',
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
          children: [
            jsx('strong', { style: { fontSize: 16, fontWeight: 800, color: V11.ink }, children: `${data.periodKey} · 月末结账体检` }),
            jsx('span', {
              className: 'ql-num',
              style: { ...v11BadgeStyle(data.canClose ? 'done' : 'attention'), fontSize: 12.5, padding: '4px 11px' },
              children: data.canClose
                ? `✓ ${passedCount}/${totalChecks} 项全部通过`
                : `剩 ${failedChecks.length} 项待处理`,
            }),
          ],
        }),

        // 首屏聚焦未通过项（大字直给），已通过项折进轻量折叠条
        failedChecks.length > 0 ? jsx('div', {
          style: { display: 'grid', gap: 7 },
          children: failedChecks.map((row, idx) => jsx('div', {
            style: {
              padding: '10px 13px',
              borderRadius: 11,
              background: '#FFF8F6',
              border: `1px solid ${V11.coralBorder}`,
              fontSize: 14,
              fontWeight: 650,
              color: V11.ink,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            },
            children: [
              jsx('span', { style: { color: V11.coralDeep, fontWeight: 800 }, children: '!' }),
              row.check,
            ],
          }, `fail-${idx}`)),
        }) : jsx('div', {
          style: {
            padding: '11px 14px',
            borderRadius: 12,
            background: '#F5FAF3',
            border: `1px solid ${V11.greenBorder}`,
            fontSize: 14.5,
            fontWeight: 700,
            color: '#2D5E1E',
          },
          children: `✓ ${data.periodKey} 全部 ${totalChecks} 项结账体检通过，可直接出表并结账锁月。`,
        }),

        passedChecks.length > 0 && failedChecks.length > 0 ? jsx('details', {
          style: { fontSize: 13, color: V11.muted },
          children: [
            jsx('summary', { style: { cursor: 'pointer', fontWeight: 600, color: '#2D5E1E' }, children: `已通过 ${passedChecks.length} 项体检` }),
            jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7 },
              children: passedChecks.map((row, idx) => jsx('span', {
                style: { ...v11BadgeStyle('done'), fontSize: 12.5 },
                children: `✓ ${row.check}`,
              }, `pass-${idx}`)),
            }),
          ],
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

        data.canClose
          ? jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
              children: [
                !data.isSampleBook ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-primary',
                  'data-qianlai-closing-lock': 'true',
                  disabled: Boolean(ui.triggeredIds['close-period']),
                  onClick: () => {
                    void triggerPrompt(
                      'close-period',
                      `我已核对完毕，请调用 moneycome_close_period(periodKey="${data.periodKey}") 完成 ${data.periodKey} 结账锁月，并顺手给我一份老板工作汇报。`,
                    )
                  },
                  style: ui.triggeredIds['close-period']
                    ? { ...V11_GHOST_BUTTON, ...pillBtn, background: '#EEF7E9', borderColor: V11.greenBorder, color: '#2D5E1E', cursor: 'default' }
                    : { ...V11_PRIMARY_BUTTON, ...pillBtn, background: V11.green, color: V11.ink },
                  children: ui.triggeredIds['close-period'] ? '✓ 已通知张姐结账锁月' : `确认 ${data.periodKey} 结账锁月`,
                }) : null,
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-soft',
                  'data-qianlai-closing-report': 'true',
                  disabled: Boolean(ui.triggeredIds['gen-report']),
                  onClick: () => {
                    void triggerPrompt(
                      'gen-report',
                      `请调用 moneycome_company_report(action="preview", kind="financial", periodKey="${data.periodKey}") 为我预览并生成 ${data.periodKey} 月度财务报表 XLSX。`,
                    )
                  },
                  style: ui.triggeredIds['gen-report']
                    ? { ...V11_GHOST_BUTTON, ...pillBtn, background: '#EEF7E9', borderColor: V11.greenBorder, color: '#2D5E1E', cursor: 'default' }
                    : { ...V11_SOFT_GREEN_BUTTON, ...pillBtn },
                  children: ui.triggeredIds['gen-report'] ? '✓ 正在生成报表预览' : '一键生成月度报表 XLSX',
                }),
              ],
            })
          : blockerActions.length > 0
            ? jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
                children: blockerActions.map(btn => {
                  const done = Boolean(ui.triggeredIds[btn.id])
                  return jsx('button', {
                    type: 'button',
                    'data-qianlai-closing-fix': btn.id,
                    disabled: done,
                    onClick: () => runBtn(btn),
                    style: done
                      ? { ...V11_GHOST_BUTTON, ...pillBtn, background: '#EEF7E9', borderColor: V11.greenBorder, color: '#2D5E1E', cursor: 'default' }
                      : btn.primary
                        ? { ...V11_PRIMARY_BUTTON, ...pillBtn, background: V11.green, color: V11.ink }
                        : { ...V11_GHOST_BUTTON, ...pillBtn },
                    children: done ? `✓ 已交张姐：${btn.label}` : `${btn.label} ›`,
                  }, btn.id)
                }),
              })
            : hasNotEndedOnly
              ? jsx('span', {
                  style: { fontSize: 13.5, color: V11.muted },
                  children: `${data.periodKey} 尚未到月末结束，月底后即可一键结账锁月。`,
                })
              : null,
      ],
    })
  }

  function ClosingActionCard({
    node,
    sessionId,
    useSessions,
  }: {
    node: { readonly id?: string; readonly data?: ClosingCheckData }
    sessionId: string
    useSessions: unknown
  }) {
    const active = usePreset(sessionId, useSessions) === 'moneycome-zhangjie'
    const data = node?.data
    if (!active || !data) return null
    return jsx(ClosingActionCardBody, { sessionId, data }, `${sessionId}:${node.id ?? '0'}`)
  }
}
