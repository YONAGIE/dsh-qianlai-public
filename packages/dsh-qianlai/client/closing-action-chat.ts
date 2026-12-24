/**
 * 钱来张姐 · 对话内「月末结账体检与一键清卡点 / 出表锁月卡」（conversation.chat.node）。
 *
 * 触发时机：本轮调用 `moneycome_closing_check` 返回月结检查结果时，直接把检查通过/卡点列表
 * 与下一步一键操作按钮喂到老板嘴边：
 * - canClose === true：一键「生成月度报表 XLSX」+ 一键「确认结账并锁月」；
 * - canClose === false：按真实卡点类型自动生成 1 键清理动作（补传流水 / 逐笔认领流水 / 补挂凭据 / 自动计提 / 确认期初）。
 */
import { V11, V11_GHOST_BUTTON, V11_PRIMARY_BUTTON, V11_SOFT_GREEN_BUTTON, v11BadgeStyle } from './brand-v11.js'
import type { ClientContext, ClientSessionEvent, JsxFn } from './rpc-contracts.js'

export const closingActionChatKind = 'moneycome-closing-action'

interface ClosingBlockerView {
  readonly kind?: string
  readonly itemId?: string
  readonly itemName?: string
  readonly voucherNo?: string
  readonly summary?: string
  readonly factKey?: string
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
  readonly checks: readonly ClosingCheckRow[]
}

interface ClosingCardState {
  readonly callId?: string
  readonly data?: ClosingCheckData
  readonly anchorSeq?: number
}

function parseJson(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || raw.length > 262_144) return null
  try {
    const val = JSON.parse(raw)
    return val && typeof val === 'object' && !Array.isArray(val) ? val as Record<string, unknown> : null
  } catch {
    return null
  }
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
      'tool/call': (event: ClientSessionEvent) =>
        ['moneycome_closing_check', 'moneycome_close_period'].includes(event.data?.name ?? '') ? turn(event) : null,
      'tool/result': (event: ClientSessionEvent) =>
        event.data?.message?.source?.kind === 'tool' ? turn(event) : null,
    },
    start: (): ClosingCardState => ({}),
    update: ({ state }: { state: ClosingCardState }, { event }: { event: ClientSessionEvent }): ClosingCardState => {
      if (event.type === 'turn/end') {
        return event.data?.reason?.kind === 'completed' && state.data && event.seq !== undefined
          ? { ...state, anchorSeq: event.seq }
          : state
      }
      if (event.type === 'tool/call') {
        if (event.data?.name === 'moneycome_close_period') return {}
        if (event.data?.name === 'moneycome_closing_check' && typeof event.data?.callId === 'string') {
          return { callId: event.data.callId }
        }
        return state
      }
      const source = event.data?.message?.source as { callId?: string; toolCallId?: string } | undefined
      const callId = source?.callId ?? source?.toolCallId
      if (!state.callId || callId !== state.callId) return state
      const parsed = parseJson(toolResultText(event))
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
      } else if (b.kind === 'statement_gap') {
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
      } else if (b.kind === 'evidence_missing') {
        pushOnce({
          id: 'fix-evidence',
          label: b.voucherNo ? `补齐 ${b.voucherNo} 凭据` : '补齐待补凭据',
          intent: 'send-prompt',
          prompt: b.voucherNo
            ? `请帮我核对凭证 ${b.voucherNo} 缺少的凭据；如果只需口头确认合同或报销说明请直接给我确认，需要原件我马上上传。`
            : `请列出 ${periodKey} 缺少凭据的凭证，告诉我哪些点确认就能补挂、哪些需要上传原件。`,
        })
      } else if (b.kind === 'closing_item_pending' && b.itemId) {
        pushOnce({
          id: `fix-close-${b.itemId}`,
          label: `让张姐计提「${b.itemName || b.itemId}」`,
          intent: 'send-prompt',
          prompt: `请帮我处理 ${periodKey} 的月末事项「${b.itemName || b.itemId}」（${b.itemId}），先查规则并预演分录给我确认。`,
        })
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
  return buttons.slice(0, 4)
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

  function ClosingActionCard({
    node,
    sessionId,
    useSessions,
  }: {
    node: { readonly data?: ClosingCheckData }
    sessionId: string
    useSessions: unknown
  }) {
    const active = usePreset(sessionId, useSessions) === 'moneycome-zhangjie'
    const [triggeredId, setTriggeredId] = useState(null as string | null)
    const data = node.data
    if (!active || !data) return null

    const passedCount = data.checks.filter(c => c.passed).length
    const totalChecks = data.checks.length
    const failedChecks = data.checks.filter(c => !c.passed)
    const blockerActions = data.canClose ? [] : buildBlockerActions(data.periodKey, data.checks)

    const pillBtn = {
      borderRadius: 999,
      padding: '5px 13px',
      font: 'inherit',
      fontSize: 12,
      fontWeight: 650,
      cursor: 'pointer',
    } as const

    const runBtn = (btn: QuickFixButton) => {
      if (btn.intent === 'pick-files') {
        pickFiles(sessionId)
        return
      }
      setTriggeredId(btn.id)
      if (btn.prompt) void sendReply(sessionId, btn.prompt)
    }

    return jsx('section', {
      'aria-label': `${data.periodKey} 月末结账体检卡`,
      'data-qianlai-closing-action-card': data.canClose ? 'ready' : 'blocked',
      style: {
        ...panelSectionStyle,
        maxWidth: '40rem',
        borderColor: data.canClose ? V11.greenBorder : V11.coralBorder,
        display: 'grid',
        gap: 10,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
          children: [
            jsx('strong', { style: { fontSize: 14, fontWeight: 800, color: V11.ink }, children: `${data.periodKey} · 月末结账体检` }),
            jsx('span', {
              className: 'ql-num',
              style: v11BadgeStyle(data.canClose ? 'done' : 'attention'),
              children: data.canClose
                ? `✓ ${passedCount}/${totalChecks} 项全部通过`
                : `通过 ${passedCount}/${totalChecks} · 剩 ${failedChecks.length} 项待清`,
            }),
          ],
        }),

        jsx('div', {
          style: { display: 'flex', flexWrap: 'wrap', gap: 6 },
          children: data.checks.map((row, idx) => jsx('span', {
            style: v11BadgeStyle(row.passed ? 'done' : 'attention'),
            children: `${row.passed ? '✓' : '!'} ${row.check}`,
          }, `chk-${idx}`)),
        }),

        data.canClose
          ? jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-primary',
                  'data-qianlai-closing-lock': 'true',
                  disabled: triggeredId === 'close-period',
                  onClick: () => {
                    setTriggeredId('close-period')
                    void sendReply(
                      sessionId,
                      `我已核对完毕，请调用 moneycome_close_period(periodKey="${data.periodKey}") 完成 ${data.periodKey} 结账锁月，并顺手给我一份老板工作汇报。`,
                    )
                  },
                  style: triggeredId === 'close-period'
                    ? { ...V11_GHOST_BUTTON, ...pillBtn, background: '#EEF7E9', borderColor: V11.greenBorder, color: '#2D5E1E', cursor: 'default' }
                    : { ...V11_PRIMARY_BUTTON, ...pillBtn, background: V11.green, color: V11.ink },
                  children: triggeredId === 'close-period' ? '✓ 已通知张姐结账锁月' : `确认 ${data.periodKey} 结账锁月`,
                }),
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-soft',
                  'data-qianlai-closing-report': 'true',
                  disabled: triggeredId === 'gen-report',
                  onClick: () => {
                    setTriggeredId('gen-report')
                    void sendReply(
                      sessionId,
                      `请调用 moneycome_company_report(action="preview", kind="financial", periodKey="${data.periodKey}") 为我预览并生成 ${data.periodKey} 月度财务报表 XLSX。`,
                    )
                  },
                  style: { ...V11_SOFT_GREEN_BUTTON, ...pillBtn },
                  children: triggeredId === 'gen-report' ? '✓ 正在生成报表预览' : '一键生成月度报表 XLSX',
                }),
              ],
            })
          : blockerActions.length > 0
            ? jsx('div', {
                style: { display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
                children: blockerActions.map(btn => {
                  const done = triggeredId === btn.id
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
            : null,
      ],
    })
  }
}
