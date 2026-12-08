const batchTriageKind = 'moneycome-batch-triage'
const triageReadTools = new Set(['moneycome_read_referenced_pdf', 'moneycome_read_upload'])
const triageDecisionTools = new Set(['ask_user_question', 'moneycome_onboarding', 'moneycome_record_entry'])

function parseTriageJson(value) {
  if (typeof value !== 'string' || value.length > 512_000) return null
  try { return JSON.parse(value) } catch { return null }
}

/**
 * 兼容 DSH `renderUpload` 返回的多段 `tool/result`（`[text, image, ...]`）：
 * 公共 `toolResultText` 仅接受单段纯文本，PDF/图片读取结果含附图会被误过滤，这里直接取首个文本块。
 */
function extractUploadToolText(event, fallback) {
  const fromFallback = typeof fallback === 'function' ? fallback(event) : null
  if (typeof fromFallback === 'string' && fromFallback.length > 0) return fromFallback
  const message = event?.data?.message
  const content = message?.content
  if (event?.surfaceOp !== 'append' || message?.isError || message?.source?.kind !== 'tool' || !Array.isArray(content)) {
    return null
  }
  const part = content.find(item => item?.type === 'text' && typeof item.text === 'string')
  return part ? part.text : null
}

export function batchTriageDefinition(toolResultText) {
  const turn = (event, role = 'update') => Number.isSafeInteger(event.data?.turn)
    ? { id: String(event.data.turn), role } : null
  return {
    kind: batchTriageKind,
    target: 'chat',
    match: {
      'turn/start': event => turn(event, 'start'),
      'turn/end': event => turn(event),
      'tool/call': event => (triageReadTools.has(event.data?.name) || triageDecisionTools.has(event.data?.name)) ? turn(event) : null,
      'tool/result': event => event.data?.message?.source?.kind === 'tool' ? turn(event) : null,
    },
    start: () => ({ calls: {}, items: [], hasDecisionCard: false }),
    update: ({ state }, { event }) => {
      if (event.type === 'turn/end') {
        return event.data.reason?.kind === 'completed' && state.items.length > 0
          ? { ...state, anchorSeq: event.seq }
          : state
      }
      if (event.type === 'tool/call') {
        const { name, callId } = event.data
        if (triageDecisionTools.has(name)) {
          const isDecision = name !== 'moneycome_record_entry' || parseTriageJson(event.data.arguments)?.preview !== true
          return isDecision ? { ...state, hasDecisionCard: true } : state
        }
        if (typeof callId === 'string' && triageReadTools.has(name)) {
          return { ...state, calls: { ...state.calls, [callId]: name } }
        }
        return state
      }
      const callId = event.data?.message?.source?.callId ?? event.data?.message?.toolCallId
      if (typeof callId !== 'string' || !Object.hasOwn(state.calls, callId)) return state
      const rawText = extractUploadToolText(event, toolResultText)
      const parsed = parseTriageJson(rawText)
      const triage = parsed?.triage
      if (!parsed?.accepted || !triage || typeof triage.fileName !== 'string' || typeof triage.categoryLabel !== 'string') {
        return state
      }
      const key = Number.isSafeInteger(parsed.material?.id) ? String(parsed.material.id) : triage.fileName
      const nextItem = {
        key,
        fileName: triage.fileName,
        category: typeof triage.category === 'string' ? triage.category : 'unknown',
        categoryLabel: triage.categoryLabel,
        period: typeof triage.period === 'string' ? triage.period : null,
        accountTail: typeof triage.accountTail === 'string' ? triage.accountTail : undefined,
        amount: typeof triage.amount === 'string' ? triage.amount : undefined,
        alreadyFiled: triage.alreadyFiled === true,
        needsAttention: triage.needsAttention === true,
        attentionReason: typeof triage.attentionReason === 'string' ? triage.attentionReason : undefined,
        suggestedMissing: typeof triage.suggestedMissing === 'string' ? triage.suggestedMissing : undefined,
        summary: typeof triage.summary === 'string' ? triage.summary : triage.categoryLabel,
      }
      const items = [...state.items.filter(item => item.key !== key), nextItem]
      return { ...state, items }
    },
    publication: ({ event }) => event.type === 'turn/end' ? 'immediate' : 'none',
    buildViewNode: ({ key, id, state, start }) => {
      if (state?.anchorSeq === undefined || !state.items?.length) return null
      const autoFiled = state.items.filter(item => !item.needsAttention)
      const needsAttention = state.items.filter(item => item.needsAttention)
      // 仅当有批量材料（>=2 份）或有待处理例外时展示批量受理回执卡，避免单份普通材料多余噪音
      if (state.items.length < 2 && needsAttention.length === 0) return null
      return {
        key,
        id,
        kind: batchTriageKind,
        target: 'chat',
        anchorSeq: state.anchorSeq,
        location: start.location,
        groupTree: 'turn',
        visibility: 'visible',
        data: { autoFiled, needsAttention, hasDecisionCard: state.hasDecisionCard === true },
      }
    },
  }
}

export function registerBatchTriageChat(ctx, { jsx, useState, usePreset, toolResultText, panelSectionStyle, workbenchClient, pickOnboardingAttachment }) {
  ctx.inject(['uiConversation'], scope => {
    scope.effect(
      () => scope.uiConversation.events.register(batchTriageDefinition(toolResultText)),
      'dsh-qianlai: batch triage projection',
    )
  })
  ctx.slots.inject('conversation.chat.node', () =>
    ctx.slots.register({ name: 'conversation.chat.node', key: batchTriageKind }, BatchTriageCard),
  )

  function BatchTriageCard({ node, sessionId, useSessions }) {
    const active = usePreset(sessionId, useSessions) === 'moneycome-zhangjie'
    const [expanded, setExpanded] = useState(false)
    const [fallbackTip, setFallbackTip] = useState(false)
    const data = node.data
    if (!active || !data) return null
    const autoFiled = Array.isArray(data.autoFiled) ? data.autoFiled : []
    const needsAttention = Array.isArray(data.needsAttention) ? data.needsAttention : []
    const focus = needsAttention[0]
    const showFocusCard = Boolean(focus && !data.hasDecisionCard)

    const triggerUpload = () => {
      if (pickOnboardingAttachment(sessionId)) {
        setFallbackTip(false)
      } else {
        setFallbackTip(true)
      }
    }

    const focusTargetSubpage = focus?.category === 'bank_receipt' || focus?.category === 'bank_statement' ? 'funds' : 'progress'
    const focusTargetLabel = focusTargetSubpage === 'funds' ? '看资金对账 ›' : '看进度明细 ›'

    return jsx('div', {
      'data-qianlai-batch-triage': true,
      style: { display: 'grid', gap: 10, maxWidth: '39rem', margin: '8px 0 4px' },
      children: [
        autoFiled.length > 0 ? jsx('section', {
          'aria-label': '批量材料归档回执',
          style: {
            border: '1px solid #c4eacf',
            borderRadius: 11,
            padding: '9px 13px',
            background: 'color-mix(in srgb, #1f8a5b 5%, var(--dsw-alias-fill-primary, #fff))',
            color: 'var(--dsw-alias-label-primary, #24433a)',
            fontSize: 13.5,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px 10px' },
              children: [
                jsx('span', {
                  style: { fontWeight: 560, color: '#1b6f4a' },
                  children: '✓ 已静默归档 ' + autoFiled.length + ' 份材料',
                }),
                jsx('span', {
                  style: { display: 'inline-flex', alignItems: 'center', gap: 8 },
                  children: [
                    jsx('button', {
                      type: 'button',
                      onClick: () => setExpanded(prev => !prev),
                      style: {
                        font: 'inherit', fontSize: 12.5, padding: '3px 8px', borderRadius: 7,
                        border: '1px solid #c4eacf', background: '#fff', color: '#1b6f4a', cursor: 'pointer',
                      },
                      children: expanded ? '收起明细' : '展开 ' + autoFiled.length + ' 份',
                    }),
                    jsx('button', {
                      type: 'button',
                      onClick: () => workbenchClient.openSubpage(sessionId, 'archive'),
                      style: {
                        font: 'inherit', fontSize: 12.5, padding: '3px 8px', borderRadius: 7,
                        border: '1px solid transparent', background: 'transparent', color: '#1b6f4a', cursor: 'pointer',
                      },
                      children: '去原件夹 ›',
                    }),
                  ],
                }),
              ],
            }),
            expanded ? jsx('ul', {
              style: { listStyle: 'none', margin: '9px 0 0', padding: '8px 0 0', borderTop: '1px solid #d9efe1', display: 'grid', gap: 6 },
              children: autoFiled.map(item => jsx('li', {
                style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '2px 10px', fontSize: 12.5 },
                children: [
                  jsx('span', { style: { fontWeight: 520, overflowWrap: 'anywhere' }, children: item.fileName }),
                  jsx('span', { style: { color: 'var(--dsw-alias-label-secondary, #5b6d64)' }, children: item.summary }),
                ],
              }, item.key)),
            }) : null,
          ],
        }) : null,
        showFocusCard ? jsx('section', {
          'aria-label': '待您处理的材料提醒',
          style: { ...panelSectionStyle, margin: 0, borderColor: '#ebd2b4' },
          children: [
            jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
              children: [
                jsx('strong', { style: { fontSize: 14 }, children: focus.fileName }),
                jsx('span', {
                  style: { fontSize: 12, padding: '2px 8px', borderRadius: 999, background: '#fef3c7', color: '#9e5310', fontWeight: 580 },
                  children: focus.categoryLabel + (focus.period ? ' · ' + focus.period : ''),
                }),
              ],
            }),
            jsx('p', {
              style: { margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.55, color: 'var(--dsw-alias-label-secondary, #4d5f56)' },
              children: focus.attentionReason || '这份材料需要您进一步核对或补充相关凭据。',
            }),
            jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
              children: [
                jsx('button', {
                  type: 'button',
                  onClick: () => workbenchClient.openSubpage(sessionId, focusTargetSubpage),
                  style: {
                    font: 'inherit', fontSize: 13, padding: '6px 11px', borderRadius: 8,
                    border: '1px solid color-mix(in srgb, currentColor 16%, transparent)',
                    background: 'transparent', color: 'inherit', cursor: 'pointer',
                  },
                  children: focusTargetLabel,
                }),
                jsx('button', {
                  type: 'button',
                  onClick: triggerUpload,
                  style: {
                    font: 'inherit', fontSize: 13, fontWeight: 600, padding: '6px 13px', borderRadius: 8,
                    border: '1px solid #1b6f4a', background: '#1b6f4a', color: '#fff', cursor: 'pointer',
                  },
                  children: focus.suggestedMissing ? '补传' + focus.suggestedMissing : '重新选择原件',
                }),
              ],
            }),
            fallbackTip ? jsx('p', {
              role: 'status',
              style: { margin: '8px 0 0', fontSize: 12.5, color: 'var(--dsw-alias-label-secondary, #5b6d64)' },
              children: '也可以直接把文件拖入聊天框，或点输入框旁的「文件」发送。',
            }) : null,
          ],
        }) : null,
      ],
    })
  }
}
