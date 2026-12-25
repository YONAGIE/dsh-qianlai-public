/**
 * 钱来张姐 · 对话内「不明银行流水 / 缺票一键认领卡」（conversation.chat.node）。
 *
 * 触发时机：本轮调用 `moneycome_import_statement` 或 `moneycome_unrecorded_statement_lines` 返回待认领流水
 * （voucherNo 为空）时，自动在张姐回复下方呈上可点选认领卡片：老板无需自己打字描述，
 * 点一下用途按钮即把明确指令（含精确 lineId/日期/金额/对手方）送进对话让张姐直接入账或标记补票，右侧工作台同步刷新。
 */
import { V11, V11_GHOST_BUTTON, V11_PRIMARY_BUTTON, v11BadgeStyle } from './brand-v11.js'
import type { ClientContext, ClientSessionEvent, JsxFn } from './rpc-contracts.js'
import { extractToolCallId, extractToolText, formatCurrency, safeParseJsonObject } from './shared/utils.js'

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
  readonly pendingCallIds?: readonly string[]
  readonly accountRef?: string
  readonly totalCount?: number
  readonly lines?: readonly StatementClaimLine[]
  readonly yielded?: boolean
  readonly anchorSeq?: number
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
          const args = safeParseJsonObject(event.data?.arguments)
          if (args?.preview !== true) return { ...state, yielded: true }
          return state
        }
        if (watchTools.has(name) && typeof event.data?.callId === 'string') {
          // 顺序语义：后续出现待认领流水工具时解除先前 ask_user_question 的让位，且保留全部同轮 callId 支持多份对账单合并
          const prevIds = state.pendingCallIds ?? []
          const nextIds = prevIds.includes(event.data.callId) ? prevIds : [...prevIds, event.data.callId]
          return { ...state, yielded: false, pendingCallIds: nextIds }
        }
        return state
      }
      const callId = extractToolCallId(event)
      if (!callId || !state.pendingCallIds?.includes(callId)) return state
      const parsed = safeParseJsonObject(extractToolText(event) ?? toolResultText(event))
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

      // 多份对账单同轮导入时按 lineId 合并保留（第二份 0 笔未认领不抹掉第一份待认领流水）
      const mergedMap = new Map<number, StatementClaimLine>()
      for (const existing of state.lines ?? []) mergedMap.set(existing.lineId, existing)
      for (const item of unrecorded) mergedMap.set(item.lineId, item)
      const merged = [...mergedMap.values()]
      if (merged.length === 0) return { ...state, lines: [], totalCount: 0 }

      const nextAccountRef = typeof parsed.accountRef === 'string' && parsed.accountRef
        ? (state.accountRef && state.accountRef !== parsed.accountRef ? `${state.accountRef} 等多账户` : parsed.accountRef)
        : state.accountRef
      const incomingTotal = typeof parsed.totalCount === 'number' ? parsed.totalCount : unrecorded.length
      const nextTotal = Math.max(merged.length, (state.totalCount ?? 0) + (unrecorded.length > 0 ? incomingTotal - unrecorded.length : 0))
      return {
        ...state,
        ...(nextAccountRef ? { accountRef: nextAccountRef } : {}),
        totalCount: nextTotal,
        lines: merged.slice(0, 5),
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
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.trim().replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）属于公司正常业务采购或费用且有合规发票，请帮我预演记账并关联这条流水。`,
  },
  {
    id: 'expense_missing_invoice',
    label: '缺票支出（待补票）',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.trim().replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是公司经营支出但目前缺发票，请按缺票合规口径帮我预演记账或登记待补发票事项（并说明 1,000 元个人按次免票边界）。`,
  },
  {
    id: 'payroll_or_reimburse',
    label: '发薪 / 员工报销',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.trim().replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是发放员工工资或报销费用，请核对工资表/垫付台账并帮我关联入账。`,
  },
  {
    id: 'advance_or_shareholder',
    label: '还老板垫付 / 往来',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.trim().replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）属于归还老板个人垫付或股东往来款，请核对个人垫付台账后预演记账并关联这条流水。`,
  },
  {
    id: 'already_posted',
    label: '已记过账 · 关联',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 支出 ¥${line.amount.trim().replace(/^-/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）对应的发票/凭证之前已经入账了，请直接帮我查找匹配凭证并调用 moneycome_link_statement 关联这条流水。`,
  },
]

const INFLOW_CHOICES: readonly ClaimChoice[] = [
  {
    id: 'customer_receipt',
    label: '客户销售回款',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 收入 ¥${line.amount.trim().replace(/^\+/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是客户销售服务或货款回款，请核对已开销项发票并帮我预演入账或关联流水。`,
  },
  {
    id: 'owner_inject',
    label: '股东注资 / 借款',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 收入 ¥${line.amount.trim().replace(/^\+/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）是老板/股东投入资金或临时借款，请帮我预演入账并关联这条流水。`,
  },
  {
    id: 'already_posted_in',
    label: '已开票入账 · 关联',
    buildPrompt: line => `流水 #${line.lineId}（${line.date} 收入 ¥${line.amount.trim().replace(/^\+/, '')}${line.counterparty ? `，对手方 ${line.counterparty}` : ''}）之前已经按销项发票记过账了，请直接匹配凭证并调用 moneycome_link_statement 关联这条流水。`,
  },
]

interface ClaimUiState {
  readonly pickedByLine: Readonly<Record<number, string>>
  readonly expandedMoreByLine: Readonly<Record<number, boolean>>
  readonly feedback: string
}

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

  function StatementClaimCardBody({
    sessionId,
    accountRef,
    totalCount,
    lines,
  }: {
    sessionId: string
    accountRef?: string
    totalCount: number
    lines: readonly StatementClaimLine[]
  }) {
    const [ui, setUi] = useState<ClaimUiState>({ pickedByLine: {}, expandedMoreByLine: {}, feedback: '' })
    const choiceBtnStyle = {
      borderRadius: 999,
      padding: '7px 14px',
      font: 'inherit',
      fontSize: 13.5,
      fontWeight: 650,
      cursor: 'pointer',
    } as const
    const headerBtnStyle = {
      borderRadius: 999,
      padding: '6px 14px',
      font: 'inherit',
      fontSize: 13,
      fontWeight: 650,
      cursor: 'pointer',
    } as const

    const handleChoice = async (line: StatementClaimLine, choice: ClaimChoice) => {
      if (ui.pickedByLine[line.lineId]) return
      setUi(prev => ({
        ...prev,
        pickedByLine: { ...prev.pickedByLine, [line.lineId]: choice.id },
        feedback: '',
      }))
      try {
        await sendReply(sessionId, choice.buildPrompt(line))
      } catch (err) {
        setUi(prev => {
          const nextPicked = { ...prev.pickedByLine }
          delete nextPicked[line.lineId]
          return {
            ...prev,
            pickedByLine: nextPicked,
            feedback: (err as Error)?.message || '发送失败，请等当前对话就绪后重试。',
          }
        })
      }
    }

    return jsx('section', {
      'aria-label': '银行流水一键认领',
      'data-qianlai-statement-claim-card': 'true',
      style: {
        ...panelSectionStyle,
        boxSizing: 'border-box',
        width: '100%',
        maxWidth: 'min(100%, 42rem)',
        minWidth: 0,
        padding: '16px 18px',
        borderRadius: 16,
        borderColor: V11.blueBorder,
        background: 'linear-gradient(180deg, #F7FBFF 0%, #FFFFFF 34%)',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 13,
        overflowWrap: 'anywhere',
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
          children: [
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('strong', { style: { fontSize: 16, fontWeight: 800, color: V11.ink }, children: `银行流水待认领（${totalCount} 笔）` }),
                accountRef ? jsx('span', { style: { ...v11BadgeStyle('blue'), fontSize: 12.5 }, children: accountRef }) : null,
              ],
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-claim-upload': 'true',
              onClick: () => {
                if (!pickFiles(sessionId)) {
                  setUi(prev => ({ ...prev, feedback: '可直接把发票或回单拖入左侧输入框，或点输入框旁的 + 号上传。' }))
                }
              },
              style: { ...V11_GHOST_BUTTON, ...headerBtnStyle },
              children: '上传发票 / 回单',
            }),
          ],
        }),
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
        ...lines.map(line => {
          const isOutflow = line.amount.trim().startsWith('-')
          const absNum = Math.abs(Number(line.amount.replace(/,/g, '').trim()) || 0)
          const choices = isOutflow ? OUTFLOW_CHOICES : INFLOW_CHOICES
          const picked = ui.pickedByLine[line.lineId]
          const showMore = Boolean(ui.expandedMoreByLine[line.lineId])
          const primaryChoices = choices.slice(0, 3)
          const extraChoices = choices.slice(3)
          const pickedChoice = picked ? choices.find(c => c.id === picked) : undefined
          const visibleChoices = picked
            ? (pickedChoice ? [pickedChoice] : primaryChoices)
            : (showMore ? choices : primaryChoices)

          return jsx('div', {
            'data-qianlai-claim-line': String(line.lineId),
            style: {
              padding: '13px 15px',
              borderRadius: 14,
              background: picked ? '#F5FAF3' : V11.white,
              border: `1px solid ${picked ? V11.greenBorder : V11.lineSoft}`,
              display: 'grid',
              gap: 10,
            },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
                children: [
                  jsx('div', {
                    style: { display: 'inline-flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
                    children: [
                      jsx('strong', { style: { fontSize: 15.5, fontWeight: 750, color: V11.ink }, children: line.counterparty || line.description || `流水 #${line.lineId}` }),
                      line.counterparty && line.description ? jsx('span', { style: { color: V11.muted, fontSize: 13 }, children: line.description }) : null,
                      jsx('span', { className: 'ql-num', style: { color: V11.weak, fontSize: 12.5 }, children: line.date }),
                    ],
                  }),
                  jsx('strong', {
                    className: 'ql-num',
                    style: { fontSize: 17.5, fontWeight: 800, color: isOutflow ? V11.coralDeep : '#2D5E1E', letterSpacing: '-0.02em' },
                    children: formatCurrency(line.amount, { showPlus: !isOutflow }),
                  }),
                ],
              }),
              isOutflow && absNum >= 1000 && !picked ? jsx('span', {
                style: { fontSize: 12.5, color: V11.muted, lineHeight: 1.45 },
                children: '≥¥1,000 须合规发票税前扣除（¥1,000 以下免票仅限依法无需税务登记的按次纳税个人）',
              }) : null,
              jsx('div', {
                style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
                children: [
                  ...visibleChoices.map(choice => {
                    const isPicked = picked === choice.id
                    const locked = Boolean(picked)
                    return jsx('button', {
                      type: 'button',
                      className: locked ? undefined : 'ql-btn-ghost',
                      'data-qianlai-claim-choice': `${line.lineId}:${choice.id}`,
                      disabled: locked,
                      onClick: () => { void handleChoice(line, choice) },
                      style: locked
                        ? { ...V11_PRIMARY_BUTTON, ...choiceBtnStyle, background: '#EEF7E9', borderColor: V11.greenBorder, color: '#2D5E1E', cursor: 'default' }
                        : { ...V11_GHOST_BUTTON, ...choiceBtnStyle, background: V11.white },
                      children: isPicked ? `✓ 已交张姐：${choice.label}` : choice.label,
                    }, choice.id)
                  }),
                  !picked && extraChoices.length > 0 ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-ghost',
                    'data-qianlai-claim-more': String(line.lineId),
                    onClick: () => setUi(prev => ({
                      ...prev,
                      expandedMoreByLine: { ...prev.expandedMoreByLine, [line.lineId]: !prev.expandedMoreByLine[line.lineId] },
                    })),
                    style: { ...V11_GHOST_BUTTON, ...choiceBtnStyle, color: V11.muted, background: '#FAFBF9' },
                    children: showMore ? '收起' : '其他用途 ▾',
                  }, 'more') : null,
                ],
              }),
            ],
          }, String(line.lineId))
        }),
        totalCount > lines.length ? jsx('span', {
          style: { fontSize: 12.5, color: V11.muted },
          children: `当前展示前 ${lines.length} 笔，共 ${totalCount} 笔待认领。`,
        }) : null,
      ],
    })
  }

  function StatementClaimCard({
    node,
    sessionId,
    useSessions,
  }: {
    node: { readonly id?: string; readonly data?: { readonly accountRef?: string; readonly totalCount?: number; readonly lines?: readonly StatementClaimLine[] } }
    sessionId: string
    useSessions: unknown
  }) {
    const active = usePreset(sessionId, useSessions) === 'moneycome-zhangjie'
    const data = node?.data
    const lines = data?.lines ?? []
    if (!active || lines.length === 0) return null
    return jsx(StatementClaimCardBody, {
      sessionId,
      ...(data?.accountRef ? { accountRef: data.accountRef } : {}),
      totalCount: data?.totalCount ?? lines.length,
      lines,
    }, `${sessionId}:${node.id ?? '0'}`)
  }
}
