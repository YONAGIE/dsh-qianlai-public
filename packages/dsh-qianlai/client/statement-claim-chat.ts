/**
 * 钱来张姐 · 对话内「不明银行流水 / 缺票一键认领卡」（conversation.chat.node）。
 *
 * 触发时机：本轮调用 `moneycome_import_statement` 或 `moneycome_unrecorded_statement_lines` 返回待认领流水
 * （voucherNo 为空）时，自动在张姐回复下方呈上可点选认领卡片：老板无需自己打字描述，
 * 点一下用途按钮即把明确指令（含精确 lineId/日期/金额/对手方）送进对话让张姐直接入账或标记补票，右侧工作台同步刷新。
 */
import { V11, V11_GHOST_BUTTON, V11_PRIMARY_BUTTON, v11BadgeStyle } from './brand-v11.js'
import type { ClientContext, ClientSessionEvent, JsxFn } from './rpc-contracts.js'

export const statementClaimKind = 'moneycome-statement-claim'
const watchTools = new Set(['moneycome_import_statement', 'moneycome_unrecorded_statement_lines'])
const yieldTools = new Set(['ask_user_question', 'moneycome_onboarding'])

export interface StatementClaimLine {
  readonly lineId: number
  readonly date: string
  readonly amount: string
  readonly counterparty?: string
  readonly description?: string
  readonly voucherNo: string | null
}

interface ClaimCardState {
  readonly callId?: string
  readonly accountRef?: string
  readonly totalCount?: number
  readonly lines?: readonly StatementClaimLine[]
  readonly yielded?: boolean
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

export function statementClaimDefinition(toolResultText: (event: ClientSessionEvent) => string | undefined) {
  const turn = (event: ClientSessionEvent, role = 'update') =>
    Number.isSafeInteger(event.data?.turn) ? { id: String(event.data?.turn), role } : null
  return {
    kind: statementClaimKind,
    target: 'chat',
    match: {
      'turn/start': (event: ClientSessionEvent) => turn(event, 'start'),
      'turn/end': (event: ClientSessionEvent) => turn(event),
      'tool/call': (event: ClientSessionEvent) => {
        const name = event.data?.name ?? ''
        return watchTools.has(name) || yieldTools.has(name) || name === 'moneycome_record_entry'
          ? turn(event)
          : null
      },
      'tool/result': (event: ClientSessionEvent) =>
        event.data?.message?.source?.kind === 'tool' ? turn(event) : null,
    },
    start: (): ClaimCardState => ({}),
    update: ({ state }: { state: ClaimCardState }, { event }: { event: ClientSessionEvent }): ClaimCardState => {
      if (event.type === 'turn/end') {
        return event.data?.reason?.kind === 'completed' && !state.yielded && state.lines && state.lines.length > 0 && event.seq !== undefined
          ? { ...state, anchorSeq: event.seq }
          : state
      }
      if (event.type === 'tool/call') {
        const name = event.data?.name ?? ''
        if (yieldTools.has(name)) return { ...state, yielded: true }
        if (name === 'moneycome_record_entry') {
          const args = parseJson(event.data?.arguments)
          if (args?.preview !== true) return { ...state, yielded: true }
          return state
        }
        if (watchTools.has(name) && typeof event.data?.callId === 'string') {
          return { ...state, callId: event.data.callId }
        }
        return state
      }
      const source = event.data?.message?.source as { callId?: string; toolCallId?: string } | undefined
      const callId = source?.callId ?? source?.toolCallId
      if (!state.callId || callId !== state.callId) return state
      const parsed = parseJson(toolResultText(event))
      if (!parsed || parsed.accepted !== true || !Array.isArray(parsed.lines)) return state
      const unrecorded: StatementClaimLine[] = []
      for (const raw of parsed.lines) {
        if (!raw || typeof raw !== 'object') continue
        const row = raw as Record<string, unknown>
        if (row.voucherNo !== null && row.voucherNo !== undefined) continue
        if (typeof row.lineId !== 'number' || typeof row.date !== 'string' || typeof row.amount !== 'string') continue
        unrecorded.push({
          lineId: row.lineId,
          date: row.date,
          amount: row.amount,
          ...(typeof row.counterparty === 'string' && row.counterparty ? { counterparty: row.counterparty } : {}),
          ...(typeof row.description === 'string' && row.description ? { description: row.description } : {}),
          voucherNo: null,
        })
      }
      if (unrecorded.length === 0) return { ...state, lines: [] }
      return {
        ...state,
        ...(typeof parsed.accountRef === 'string' ? { accountRef: parsed.accountRef } : {}),
        totalCount: typeof parsed.totalCount === 'number' ? parsed.totalCount : unrecorded.length,
        lines: unrecorded.slice(0, 5),
      }
    },
    publication: ({ event }: { event: ClientSessionEvent }) => event.type === 'turn/end' ? 'immediate' : 'none',
    buildViewNode: ({ key, id, state, start }: { key: string; id: string; state: ClaimCardState; start: { location: unknown } }) =>
      state?.anchorSeq === undefined || !state.lines?.length ? null : {
        key,
        id,
        kind: statementClaimKind,
        target: 'chat',
        anchorSeq: state.anchorSeq,
        location: start.location,
        groupTree: 'turn',
        visibility: 'visible',
        data: {
          accountRef: state.accountRef,
          totalCount: state.totalCount ?? state.lines.length,
          lines: state.lines,
        },
      },
  }
}

interface ClaimChoice {
  readonly id: string
  readonly label: string
  readonly buildPrompt: (line: StatementClaimLine) => string
}

const OUTFLOW_CHOICES: readonly ClaimChoice[] = [
  {
    id: 'expense_invoiced',
    label: '采购 / 费用（有票）',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）属于公司正常业务采购或费用且有合规发票，请帮我预演记账并关联这条流水。`,
  },
  {
    id: 'expense_missing_invoice',
    label: '缺票支出（待补票）',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是公司经营支出但目前缺发票，请按缺票合规口径帮我预演记账或登记待补发票事项（并说明 1,000 元个人按次免票边界）。`,
  },
  {
    id: 'payroll_or_reimburse',
    label: '发薪 / 员工报销',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是发放员工工资或报销费用，请核对工资表/垫付台账并帮我关联入账。`,
  },
  {
    id: 'advance_or_shareholder',
    label: '还老板垫付 / 往来',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）属于归还老板个人垫付或股东往来款，请核对个人垫付台账后预演记账并关联这条流水。`,
  },
  {
    id: 'already_posted',
    label: '已记过账 · 关联',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）对应的发票/凭证之前已经入账了，请直接帮我查找匹配凭证并调用 moneycome_link_statement 关联这条流水。`,
  },
]

const INFLOW_CHOICES: readonly ClaimChoice[] = [
  {
    id: 'customer_receipt',
    label: '客户销售回款',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 收入 ¥${line.amount.replace(/^\+/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是客户销售服务或货款回款，请核对已开销项发票并帮我预演入账或关联流水。`,
  },
  {
    id: 'owner_inject',
    label: '股东注资 / 借款',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 收入 ¥${line.amount.replace(/^\+/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是老板/股东投入资金或临时借款，请帮我预演入账并关联这条流水。`,
  },
  {
    id: 'already_posted_in',
    label: '已开票入账 · 关联',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 收入 ¥${line.amount.replace(/^\+/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）之前已经按销项发票记过账了，请直接匹配凭证并调用 moneycome_link_statement 关联这条流水。`,
  },
]

export function registerStatementClaimChat(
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
      () => scope.uiConversation?.events.register(statementClaimDefinition(toolResultText)),
      'dsh-qianlai: statement claim card',
    )
  })
  ctx.slots.inject('conversation.chat.node', () =>
    ctx.slots.register({ name: 'conversation.chat.node', key: statementClaimKind }, StatementClaimCard),
  )

  function StatementClaimCard({
    node,
    sessionId,
    useSessions,
  }: {
    node: { readonly data?: { readonly accountRef?: string; readonly totalCount?: number; readonly lines?: readonly StatementClaimLine[] } }
    sessionId: string
    useSessions: unknown
  }) {
    const active = usePreset(sessionId, useSessions) === 'moneycome-zhangjie'
    const [pickedByLine, setPickedByLine] = useState({} as Record<number, string>)
    const data = node.data
    const lines = data?.lines ?? []
    if (!active || lines.length === 0) return null

    const totalCount = data?.totalCount ?? lines.length
    const pillStyle = {
      borderRadius: 999,
      padding: '4px 11px',
      font: 'inherit',
      fontSize: 11.5,
      fontWeight: 600,
      cursor: 'pointer',
    } as const

    return jsx('section', {
      'aria-label': '银行流水一键认领',
      'data-qianlai-statement-claim-card': 'true',
      style: {
        ...panelSectionStyle,
        maxWidth: '40rem',
        borderColor: V11.blueBorder,
        background: 'linear-gradient(180deg, #F7FBFF 0%, #FFFFFF 36%)',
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
                jsx('strong', { style: { fontSize: 14, fontWeight: 750, color: V11.ink }, children: `银行流水待认领（${totalCount} 笔）` }),
                data?.accountRef ? jsx('span', { style: v11BadgeStyle('blue'), children: data.accountRef }) : null,
              ],
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-claim-upload': 'true',
              onClick: () => { pickFiles(sessionId) },
              style: { ...V11_GHOST_BUTTON, ...pillStyle },
              children: '上传对应发票 / 回单',
            }),
          ],
        }),
        jsx('p', {
          style: { margin: 0, fontSize: 12, color: V11.muted, lineHeight: 1.5 },
          children: '点一下用途按钮，张姐直接替您预演记账或关联已有凭证，右侧工作台同步消警。',
        }),
        ...lines.map(line => {
          const isOutflow = line.amount.trim().startsWith('-')
          const absNum = Math.abs(Number(line.amount.replace(/,/g, '')) || 0)
          const choices = isOutflow ? OUTFLOW_CHOICES : INFLOW_CHOICES
          const picked = pickedByLine[line.lineId]
          return jsx('div', {
            'data-qianlai-claim-line': String(line.lineId),
            style: {
              padding: '10px 12px',
              borderRadius: 12,
              background: picked ? '#F5FAF3' : V11.white,
              border: `1px solid ${picked ? V11.greenBorder : V11.lineSoft}`,
              display: 'grid',
              gap: 7,
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                children: [
                  jsx('div', {
                    style: { display: 'inline-flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', fontSize: 12.5 },
                    children: [
                      jsx('span', { className: 'ql-num', style: { color: V11.muted }, children: line.date }),
                      jsx('strong', { style: { color: V11.ink }, children: line.counterparty || line.description || `流水 #${line.lineId}` }),
                      line.counterparty && line.description ? jsx('span', { style: { color: V11.muted, fontSize: 11.5 }, children: line.description }) : null,
                    ],
                  }),
                  jsx('strong', {
                    className: 'ql-num',
                    style: { fontSize: 13.5, fontWeight: 800, color: isOutflow ? V11.coralDeep : '#2D5E1E' },
                    children: `${isOutflow ? '-' : '+'}¥${line.amount.replace(/^[-+]/, '').replace(/,/g, '').replace(/^(\d+)(\.\d+)?$/, (_, i: string, f = '') => `${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${f}`)}`,
                  }),
                ],
              }),
              isOutflow && absNum >= 1000 && !picked ? jsx('span', {
                style: { fontSize: 11, color: V11.muted },
                children: '提示：超 ¥1,000 支出须取得合规发票方可在企税前扣除（¥1,000 以下免票仅限依法无需税务登记的按次纳税个人）。',
              }) : null,
              jsx('div', {
                style: { display: 'flex', flexWrap: 'wrap', gap: 6 },
                children: choices.map(choice => {
                  const isPicked = picked === choice.id
                  const locked = Boolean(picked)
                  return jsx('button', {
                    type: 'button',
                    'data-qianlai-claim-choice': `${line.lineId}:${choice.id}`,
                    disabled: locked,
                    onClick: () => {
                      setPickedByLine(prev => ({ ...prev, [line.lineId]: choice.id }))
                      void sendReply(sessionId, choice.buildPrompt(line))
                    },
                    style: locked
                      ? (isPicked
                          ? { ...V11_PRIMARY_BUTTON, ...pillStyle, background: '#EEF7E9', borderColor: V11.greenBorder, color: '#2D5E1E', cursor: 'default' }
                          : { ...V11_GHOST_BUTTON, ...pillStyle, background: '#EDF0EC', borderColor: '#DCE0D9', color: '#90978D', cursor: 'default' })
                      : { ...V11_GHOST_BUTTON, ...pillStyle, background: V11.white },
                    children: isPicked ? `✓ 已交张姐：${choice.label}` : choice.label,
                  }, choice.id)
                }),
              }),
            ],
          }, String(line.lineId))
        }),
        totalCount > lines.length ? jsx('span', {
          style: { fontSize: 11.5, color: V11.muted },
          children: `当前展示前 ${lines.length} 笔，共 ${totalCount} 笔待认领；处理完这几笔后可继续认领其余流水。`,
        }) : null,
      ],
    })
  }
}
