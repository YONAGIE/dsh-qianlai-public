
import { V11 } from './brand-v11.js'
import type { TaxSandboxHostState } from './tax-sandbox.js'

export function onboardingFieldError(
  key: string,
  value: unknown,
  { savedNumber = false, lastMonth }: { savedNumber?: boolean; lastMonth?: string } = {},
) {
  const input = String(value ?? '').trim()
  if (key === 'accountTail' && !/^\d{4}$/.test(input)) return '请输入四位数字，开头的 0 也要保留。'
  if (key === 'number' && (!savedNumber || input) && !/^\d{4,34}$/.test(input.replace(/[ -]/g, '')))
    return '请输入 4 至 34 位数字。账号中的空格和短横线会自动忽略。'
  if (key === 'holder' && !input) return '请填写账户户名。'
  if (key === 'bank' && !input) return '请填写开户行。'
  if (key === 'currency' && !/^[A-Z]{3}$/i.test(input)) return '请输入三位币种代码，如 CNY。'
  if (key === 'taxId' && input && !/^[A-Z0-9]{18}$/i.test(input)) return '请输入 18 位统一社会信用代码。'
  if ((key === 'establishedOn' || key === 'openedOn') && input) {
    const date = new Date(input + 'T00:00:00Z')
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date())
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== input || input > today)
      return (key === 'openedOn' ? '开户日期' : '成立日期') + '须为有效日期，且不能晚于今天。'
  }
  if (key === 'startMonth' && input && lastMonth && input <= lastMonth)
    return '起账月份须在旧账截止月 ' + lastMonth + ' 之后。'
  return ''
}

export function registerOnboardingChat(ctx, {
  jsx, useEffect, useRef, useState, usePreset, useCurrentOnboardingReply, OnboardingDateInput = 'input' as unknown,
  QianlaiSelect = null as unknown,
  openOnboarding, openTaxSandbox = undefined as ((sessionId: string) => void) | undefined, refreshOnboarding, onboardingRequest, sendOnboardingReply, pickOnboardingAttachment, subscribeOnboarding,
  readOnboardingFile, taxRequest, previewOnboardingTax, updateOnboardingTaxSandbox = undefined as ((sessionId: string, state: TaxSandboxHostState | null) => void) | undefined,
  taxRegionCities = {},
}) {
  const kind = 'moneycome-onboarding-card'
  const toolName = 'moneycome_onboarding'
  const modes = { scan: '扫码建档', manual: '手动填写' }
  const fieldTypes = new Set(['text', 'date', 'month', 'select', 'multi'])
  const kinds = new Set(['mode', 'source', 'upload', 'document', 'fields', 'region', 'tax-scan', 'bank', 'bank-next', 'confirm', 'blocked'])
  const titles = {
    mode: '选择建档方式', source: '提供公司资料', upload: '上传建档资料', fields: '补充建档资料',
    region: '选择税务地区', 'tax-scan': '电子税务局扫码', bank: '填写银行账户',
    'bank-next': '银行账户已保存', confirm: '确认建档', blocked: '请核对企业情况',
  }
  const corrections = [
    { value: 'edit-company', label: '企业信息' },
    { value: 'edit-accounting', label: '记账准备' },
    { value: 'edit-payroll', label: '工资社保' },
  ]
  const bankFields = [
    { key: 'holder', label: '户名', type: 'text', maxLength: 200 },
    { key: 'bank', label: '开户行', type: 'text', maxLength: 200 },
    { key: 'number', label: '银行账号', type: 'text', maxLength: 48 },
    { key: 'currency', label: '币种', type: 'select', options: [
      { value: 'CNY', label: '人民币 (CNY)' }, { value: 'USD', label: '美元 (USD)' },
      { value: 'HKD', label: '港元 (HKD)' }, { value: 'EUR', label: '欧元 (EUR)' },
      { value: 'GBP', label: '英镑 (GBP)' }, { value: 'JPY', label: '日元 (JPY)' },
      { value: 'SGD', label: '新加坡元 (SGD)' }, { value: 'AUD', label: '澳元 (AUD)' },
      { value: 'CAD', label: '加拿大元 (CAD)' },
    ] },
    { key: 'openedOn', label: '开户日期（选填）', type: 'date', required: false },
  ]
  const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
  const controlBorder = `1px solid ${V11.line}`
  const accent = V11.green
  const accentStrong = V11.green
  const danger = V11.danger
  const tintedSurface = V11.greenTint
  const cardStyle = {
    border: controlBorder, borderRadius: 14, padding: '16px clamp(12px, 4%, 22px)',
    color: 'var(--dsw-alias-label-primary, #1A1C1A)',
    background: 'var(--dsw-alias-fill-primary, #FFFFFF)',
    boxShadow: '0 2px 10px rgba(26, 28, 26, 0.05)',
    boxSizing: 'border-box', width: 'min(100%, 39rem)', marginBlock: 12,
  }
  const receiptStyle = { ...cardStyle, background: V11.greenTint, border: `1px solid ${V11.greenBorder}`, boxShadow: 'none', paddingBlock: 11 }
  const controlStyle = {
    border: controlBorder, borderRadius: 9, padding: '8px 12px', minHeight: 40,
    font: 'inherit', color: 'inherit', boxSizing: 'border-box',
  }
  const secondary = { color: 'var(--dsw-alias-label-secondary, #5F665D)', fontSize: '0.875em', lineHeight: 1.55 }
  const actions = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 }
  const footerActions = { ...actions, justifyContent: 'flex-end' }
  const cardHeading = { fontSize: '1.05em', lineHeight: 1.45, fontWeight: 670, margin: 0 }
  const formColumns = 'repeat(auto-fit, minmax(min(100%, max(10rem, 45%)), 1fr))'
  const startingTaxFlows = new Map()
  const documentReadingStyle = [
    '.qianlai-document-reading::before {',
    '  content: ""; width: 12px; height: 12px; border-radius: 50%; box-sizing: border-box;',
    '  border: 2px solid color-mix(in srgb, currentColor 28%, transparent); border-top-color: currentColor;',
    '  animation: qianlai-document-spin .85s linear infinite;',
    '}',
    '@keyframes qianlai-document-spin { to { transform: rotate(1turn); } }',
    '@media (prefers-reduced-motion: reduce) { .qianlai-document-reading::before { animation: none; } }',
  ].join('\n')

  function validField(field) {
    return typeof field?.key === 'string' && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(field.key)
      && typeof field.label === 'string' && field.label.length > 0 && field.label.length <= 60
      && fieldTypes.has(field.type)
      && (!['select', 'multi'].includes(field.type) || (Array.isArray(field.options) && field.options.length > 0
        && field.options.length <= 400 && field.options.every(option =>
          typeof option?.value === 'string' && option.value.length > 0 && typeof option.label === 'string')))
  }

  function validCard(card) {
    if (typeof card?.id !== 'string' || !idPattern.test(card.id)
      || typeof card.draftId !== 'string' || !idPattern.test(card.draftId)
      || !Number.isSafeInteger(card.revision) || card.revision < 0 || !kinds.has(card.kind)) return undefined
    if (['source', 'upload', 'document'].includes(card.kind) && !['license', 'tax'].includes(card.documentKind)) return undefined
    if (card.kind === 'tax-scan' && (typeof card.province !== 'string' || typeof card.city !== 'string')) return undefined
    if (['fields', 'document'].includes(card.kind) && (!Array.isArray(card.fields) || card.fields.length > 9 || !card.fields.every(validField)
      || new Set(card.fields.map(({ key }) => key)).size !== card.fields.length)) return undefined
    return card
  }

  function toolResult(event) {
    const message = event.data?.message
    const content = message?.content
    if (event.surfaceOp !== 'append' || message?.isError || message?.source?.kind !== 'tool'
      || !Array.isArray(content) || content.length !== 1) return undefined
    const [part] = content
    if (part?.type !== 'text' || typeof part.text !== 'string' || part.text.length > 65536) return undefined
    try {
      return JSON.parse(part.text)
    } catch {
      return undefined
    }
  }

  function questionFallbackCard(event, previousProfileCard) {
    const message = event.data?.message
    const prefix = 'Error: 请用下方钱来建档表单完成当前步骤。当前建档卡：'
    if (event.surfaceOp !== 'append' || message?.source?.kind !== 'tool' || !message.isError ||
      !Array.isArray(message.content) || message.content.length !== 1) return undefined
    const [part] = message.content
    if (part?.type !== 'text' || typeof part.text !== 'string' || part.text.length > 65536) return undefined
    if (previousProfileCard && part.text.startsWith('Error: 本轮已经提供企业档案更正卡，')) return previousProfileCard
    if (!part.text.startsWith(prefix)) return undefined
    try {
      return validCard(JSON.parse(part.text.slice(prefix.length)))
    } catch {
      return undefined
    }
  }

  function turnMatch(event, role = 'update') {
    return Number.isSafeInteger(event.data?.turn) ? { id: String(event.data.turn), role } : null
  }

  function replyMatch(event) {
    const parts = event.data?.message?.content
    return Array.isArray(parts) && parts.some(part =>
      part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) ? turnMatch(event) : null
  }

  function definition() {
    return {
      kind,
      target: 'chat',
      match: {
        'turn/start': event => turnMatch(event, 'start'),
        'assistant/message': replyMatch,
        'tool/call': event => [toolName, 'ask_user_question'].includes(event.data?.name)
          && typeof event.data.callId === 'string' ? turnMatch(event) : null,
        'tool/result': event => typeof event.data?.message?.source?.callId === 'string' ? turnMatch(event) : null,
        'turn/end': event => turnMatch(event),
      },
      start: (_context, _match, reader) => {
        const previousCardId = reader?.previous(kind)?.state.lastShownCardId
        return { calls: [], previousCardId, lastShownCardId: previousCardId }
      },
      update: ({ state }, { event }) => {
        if (event.type === 'turn/end') {
          const completed = event.data.reason?.kind === 'completed'
          const show = completed && state.card && state.card.id !== state.previousCardId
          const entry = completed && state.replied && !show && !state.question ? { entryTurn: event.data.turn } : null
          return { ...state, anchorSeq: event.seq, show, entry, lastShownCardId: show ? state.card.id : state.previousCardId }
        }
        if (event.type === 'assistant/message') return { ...state, replied: true }
        if (event.type === 'tool/call') {
          if (event.data.name === 'ask_user_question') {
            // A question invalidates any proposed action from before the question.
            return {
              ...state, calls: [], card: undefined, question: event.data.callId,
              previousProfileCard: state.card?.maintenance ? state.card : undefined,
            }
          }
          return state.question ? state : { ...state, calls: [...state.calls, event.data.callId] }
        }
        const callId = event.data.message.source.callId
        if (callId === state.question) {
          const fallback = questionFallbackCard(event, state.previousProfileCard)
          if (fallback) return { ...state, card: fallback, question: undefined }
          const result = toolResult(event)
          const answered = !result?.pending && Array.isArray(result?.answers) && result.answers.some(answer =>
            (Array.isArray(answer?.selected) && answer.selected.some(label => typeof label === 'string' && label.trim())) ||
            (typeof answer?.custom === 'string' && answer.custom.trim()),
          )
          return answered ? { ...state, question: undefined } : state
        }
        if (!state.calls.includes(callId)) return state
        const result = toolResult(event)
        const card = validCard(result?.card)
        const readProfile = result?.accepted === true && result.completed === true && typeof result.field === 'string'
        if (!card && state.card?.maintenance && (readProfile || result?.code === 'PROFILE_CARD_OPEN')) return state
        return { ...state, card }
      },
      publication: ({ event }) => event.type === 'turn/end' ? 'immediate' : 'none',
      buildViewNode: ({ key, id, state, start }) => state?.anchorSeq !== undefined ? {
        key, id, kind, target: 'chat', anchorSeq: state.anchorSeq,
        location: start.location, groupTree: 'turn',
        // Replay can hide a previously shown card while keeping the same node.
        visibility: state.show || state.entry ? 'visible' : 'hidden',
        data: state.show ? state.card : state.entry,
      } : null,
    }
  }

  function button(label, onClick, disabled = false, type = 'button', primary = false) {
    return jsx('button', {
      type, disabled, onClick,
      className: primary ? 'ql-btn-primary' : 'ql-btn-ghost',
      style: {
        ...controlStyle,
        ...(primary ? {
          background: accentStrong, borderColor: accentStrong, color: V11.ink, fontWeight: 680,
        } : { background: 'var(--dsw-alias-fill-primary, #FFFFFF)', color: 'var(--dsw-alias-label-primary, #1A1C1A)', fontWeight: 540 }),
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1,
        maxWidth: '100%', overflowWrap: 'anywhere',
      },
      children: label,
    }, label)
  }

  function shownError(error, fallback) {
    return typeof error?.message === 'string' && error.message.length <= 160 ? error.message : fallback
  }

  function sourceText(documentKind) {
    if (documentKind === 'tax') return '税务资料'
    if (documentKind === 'bank') return '银行开户资料'
    return '营业执照'
  }

  function replyFor(card, input, result) {
    switch (card.kind) {
      case 'mode':
        return '我选择' + modes[input.mode] + '。'
      case 'region': {
        const { province = input.values.province, city = input.values.city } = result.view?.enterprise ?? {}
        return '我的税务地区是' + (province === city ? city : province + ' ' + city) + '，请继续。'
      }
      case 'source':
        return input.document ? '我已上传' + sourceText(card.documentKind) + '，请继续。'
          : '我想自己填写' + (card.documentKind === 'tax' ? '税务资料' : '公司资料') + '。'
      case 'upload':
        return '我已上传' + sourceText(card.documentKind) + '，请继续。'
      case 'document':
        return '我已核对并确认' + (card.documentKind === 'tax' ? '税务资料' : '公司资料') + '，请继续建档。'
      case 'tax-scan':
        return '我已核对并回填税务资料，请继续建档。'
      case 'bank':
        return input.choice === 'none'
          ? '公司暂时没有对公银行账户，请继续。'
          : input.choice === 'skip'
            ? '银行账户资料我稍后补，请继续。'
            : '我已填好这个银行账户，请继续。'
      case 'bank-next':
        return input.choice === 'add' ? '我还要添加一个银行账户。' : '银行账户已核对，请继续建档。'
      case 'confirm':
        if (input.choice === 'confirm') return '我已确认建档。'
        return '我要更正' + (corrections.find(item => item.value === input.choice)?.label ?? '建档资料') + '。'
      case 'blocked':
        return '我想重新核对企业情况。'
      default: {
        if (card.recheck) return '我已核对并保存' + card.fields[0].label + '，请继续建档。'
        if (card.correction) return '我已核对并保存更正，请继续建档。'
        const labels = card.fields.filter(field => Object.hasOwn(input.values ?? {}, field.key) &&
          input.values[field.key]?.length).map(field => field.label)
        return labels.length ? '我已填写' + labels.join('、') + '，请继续建档。' : '资料已填写，请继续建档。'
      }
    }
  }

  function form({ fields, values, change, saving, onSubmit, label = '保存到草稿', secondaryAction, submitDisabled,
    reviewed, review, serverIssue, errorPrefix, establishedOn, lastMonth, autofillKeys = [] as string[], autofillStamp = 0 }) {
    const inputStyle = {
      ...controlStyle,
      background: 'var(--dsw-alias-fill-primary, transparent)',
      width: '100%',
      minWidth: 0,
    }
    const visibleFields = fields.filter(field => !field.requiredWhen || values[field.requiredWhen] === '其他')
    const autofillOrder = new Map<string, number>()
    let afIdx = 0
    for (const f of visibleFields) {
      if (autofillKeys.includes(f.key)) autofillOrder.set(f.key, afIdx++)
    }
    return jsx('form', {
      style: { display: 'grid', gridTemplateColumns: formColumns, gap: '12px 16px', marginTop: 12 },
      onSubmit: event => {
        event.preventDefault()
        const target = event.currentTarget
        const input = target ? new FormData(target) : undefined
        const submitted = Object.fromEntries(visibleFields.map(({ key, type }) => [
          key, input ? (type === 'multi' ? input.getAll(key) : input.get(key)) : values[key],
        ]))
        const invalid = visibleFields.filter(field => onboardingFieldError(field.key, submitted[field.key], submitted))
        if (invalid.length) {
          review(invalid.map(field => field.key))
          target?.elements.namedItem(invalid[0].key)?.focus()
          return
        }
        onSubmit(submitted)
      },
      children: [...visibleFields.map(field => {
        if (field.type === 'multi') {
          const existing = values[field.key] ?? []
          return jsx('fieldset', {
            style: { gridColumn: '1 / -1', minWidth: 0, margin: 0, padding: 8, border: cardStyle.border, borderRadius: 6 },
            children: [jsx('legend', { children: field.label }), jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', gap: '4px 16px' },
              children: field.options.map(({ value, label }) => jsx('label', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 32 }, children: [
                jsx('input', {
                  name: field.key, type: 'checkbox', value, disabled: saving, checked: existing.includes(value),
                  onChange: event => {
                    const selected = event.target.checked
                      ? value === 'none' ? ['none'] : [...existing.filter(item => item !== 'none'), value]
                      : existing.filter(item => item !== value)
                    change(field.key, selected)
                  },
                }), label,
              ] }, value)),
            })],
          }, field.key)
        }
        const value = values[field.key] ?? ''
        const isDate = field.type === 'date' || field.type === 'month'
        const error = (reviewed[field.key] && onboardingFieldError(field.key, value, values)) ||
          (serverIssue?.field === field.key ? serverIssue.message : '')
        const fieldId = errorPrefix + '-' + field.key
        const errorId = fieldId + '-error'
        const afIndex = autofillOrder.get(field.key)
        const isAutofilled = afIndex !== undefined && !error
        const baseInputStyle = error
          ? { ...inputStyle, borderColor: `var(--dsw-alias-label-danger, ${V11.danger})` }
          : isAutofilled
            ? { ...inputStyle, '--ql-af-delay': `${afIndex * 75}ms` }
            : inputStyle
        const input = {
          id: fieldId, name: field.key, required: Boolean(field.requiredWhen) || field.required !== false, disabled: saving, value,
          onChange: event => change(field.key, event.target.value),
          onBlur: () => review([field.key]),
          'aria-invalid': error ? true : undefined,
          'aria-describedby': error ? errorId : undefined,
          ...(isAutofilled ? { className: 'ql-field-autofill', 'data-qianlai-autofilled': 'true' } : {}),
          style: baseInputStyle,
        }
        const isSelect = field.type === 'select'
        const useCustomWrap = isDate || (isSelect && Boolean(QianlaiSelect))
        const labelText = isAutofilled
          ? jsx('span', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minHeight: 22 },
              children: [
                field.label,
                jsx('span', {
                  className: 'ql-soft-fade',
                  style: {
                    fontSize: 10.5,
                    lineHeight: '16px',
                    fontWeight: 650,
                    padding: '0 6px',
                    borderRadius: 999,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    background: V11.greenTint,
                    color: V11.ink,
                    border: `1px solid ${V11.greenBorder}`,
                  },
                  children: '✓ 已识别',
                }),
              ],
            })
          : field.label
        return jsx(useCustomWrap ? 'div' : 'label', {
          style: { display: 'grid', alignContent: 'start', gap: 5, minWidth: 0,
            ...(['companyName', 'taxAuthority'].includes(field.key) || field.requiredWhen ? { gridColumn: '1 / -1' } : {}) }, children: [
            useCustomWrap ? jsx('label', { htmlFor: fieldId, children: labelText }) : labelText,
            isSelect
              ? (QianlaiSelect
                ? jsx(QianlaiSelect, { ...input, disabled: saving || !field.options.length, options: field.options, placeholder: '请选择' }, `${field.key}-${autofillStamp}`)
                : jsx('select', { ...input, disabled: saving || !field.options.length, children: [
                  jsx('option', { value: '', disabled: true, children: '请选择' }),
                  ...field.options.map(({ value, label }) => jsx('option', { value, children: label }, value)),
                ] }, `${field.key}-${autofillStamp}`))
              : isDate
                ? jsx(OnboardingDateInput, { ...input, type: field.type, label: field.label, establishedOn,
                  lastMonth: values.history && values.history !== 'previous' ? undefined : values.lastMonth ?? lastMonth }, `${field.key}-${autofillStamp}`)
                : jsx('input', { ...input, type: field.type, maxLength: field.maxLength,
                  inputMode: ['number', 'accountTail'].includes(field.key) ? 'numeric' : undefined,
                  ...(field.requiredWhen ? { placeholder: '请按税务登记资料填写' } : {}) }, `${field.key}-${autofillStamp}`),
            error ? jsx('span', { id: errorId, role: 'alert', style: { color: V11.danger, fontSize: '0.875em' }, children: error }) : null,
          ],
        }, field.key)
      }), jsx('div', {
        style: { ...footerActions, gridColumn: '1 / -1', marginTop: 0 },
        children: [...(Array.isArray(secondaryAction) ? secondaryAction : [secondaryAction]), button(label, undefined, saving || submitDisabled, 'submit', true)],
      })],
    })
  }

  function startTaxIfNeeded(sessionId, card, enterprise) {
    const { id, draftId, revision, province, city } = card
    const status = () => taxRequest('status', id, sessionId, draftId, {})
    if (!card.autoStart) return status()
    // Share the claim/start operation across remounts while the RPC is pending.
    const running = startingTaxFlows.get(id)
    if (running) return running
    const attempt = (async () => {
      const { start } = await onboardingRequest(sessionId, 'claim-tax-auto-start', { cardId: id, draftId, revision })
      if (!start) return status()
      const { companyName = '', taxId = '' } = enterprise ?? {}
      return taxRequest('start', id, sessionId, draftId, { province, city, companyName, taxId })
    })()
    startingTaxFlows.set(id, attempt)
    const clear = () => startingTaxFlows.delete(id)
    void attempt.then(clear, clear)
    return attempt
  }

  function TaxStep({ sessionId, card, enterprise, onConfirm }) {
    const [flow, setFlow] = useState(null)
    const [error, setError] = useState('')
    const attempt = useRef(null)
    const lastFrame = useRef({ seq: 0, dataUrl: '' })
    const lastConnected = useRef(false)
    const slowPulls = useRef(0)

    function mergeSandboxFrame(result) {
      if (!result || typeof result !== 'object') return result
      const sb = result.sandbox
      if (!sb || typeof sb !== 'object') return result
      if (sb.frameDataUrl) {
        lastFrame.current = { seq: sb.frameSeq || 0, dataUrl: sb.frameDataUrl }
        return result
      }
      if (sb.frameUnchanged && lastFrame.current.dataUrl) {
        return { ...result, sandbox: { ...sb, frameDataUrl: lastFrame.current.dataUrl } }
      }
      if (!sb.frameSeq) lastFrame.current = { seq: 0, dataUrl: '' }
      return result
    }

    function syncSandboxHost(result) {
      if (typeof updateOnboardingTaxSandbox !== 'function') return
      const phase = result?.phase
      if (!result || !['opening', 'waiting', 'reading', 'ready', 'submitting', 'submitted', 'failed'].includes(phase)) {
        lastConnected.current = false
        updateOnboardingTaxSandbox(sessionId, null)
        return
      }
      lastConnected.current = Boolean(result.sandbox?.connected || (result.sandbox?.snapshots?.length ?? 0) > 0)
      updateOnboardingTaxSandbox(sessionId, {
        flowId: card.id,
        draftId: card.draftId,
        phase,
        message: result.message,
        retryRead: result.retryRead,
        sandbox: result.sandbox,
        onRead: () => void requestRef.current('read'),
        onRereadSnapshots: () => void requestRef.current('reread-snapshots'),
        onLoadSnapshot: async (tabKey: string) => {
          try {
            const loaded = await taxRequest('snapshot', card.id, sessionId, card.draftId, { tabKey })
            return loaded && typeof loaded === 'object' && typeof loaded.dataUrl === 'string' ? loaded : null
          } catch {
            return null
          }
        },
        onTakeover: () => void sendControlAction('takeover'),
        onHandback: () => void sendControlAction('handback'),
        onConfirm: () => void requestRef.current('submit'),
        onCancel: () => void requestRef.current('cancel'),
        onRetryStart: () => void requestRef.current('start'),
        onOpenForm: () => openOnboarding?.(sessionId),
        onSwitchMode: (mode: 'embedded' | 'window') => void requestRef.current('start', attempt.current, { sandboxMode: mode }),
        onChangeQuality: (quality: 'auto' | 'ultra' | 'balanced' | 'eco') => void sendConfigure({ quality }),
        onInteract: (payload: Record<string, unknown>) => void sendInteraction(payload),
      })
    }

    async function sendControlAction(action: 'takeover' | 'handback') {
      const current = attempt.current
      if (!current || current.stopped) return
      try {
        const { id, draftId } = card
        const raw = await taxRequest(action, id, sessionId, draftId, {})
        if (current.stopped) return
        const merged = mergeSandboxFrame(raw)
        setFlow(merged)
        syncSandboxHost(merged)
      } catch {
        // 控制权切换失败不中断主轮询
      }
    }

    async function sendConfigure(payload: Record<string, unknown>) {
      const current = attempt.current
      if (!current || current.stopped) return
      slowPulls.current = 0
      try {
        const { id, draftId } = card
        const raw = await taxRequest('configure', id, sessionId, draftId, payload)
        if (current.stopped) return
        const merged = mergeSandboxFrame(raw)
        setFlow(merged)
        syncSandboxHost(merged)
      } catch {
        // 画质切换失败不中断主轮询
      }
    }

    async function sendInteraction(payload: Record<string, unknown>) {
      const current = attempt.current
      if (!current || current.stopped) return
      try {
        const { id, draftId } = card
        const raw = await taxRequest('interact', id, sessionId, draftId, payload)
        if (current.stopped) return
        const merged = mergeSandboxFrame(raw)
        setFlow(merged)
        syncSandboxHost(merged)
      } catch {
        // 交互透传失败不中断主轮询
      }
    }

    async function request(action, current = attempt.current, extraOverride?: Record<string, unknown>) {
      if (!current || current.stopped || (current.pending && action !== 'cancel' && !extraOverride?.sandboxMode)) return false
      const serial = ++current.serial
      current.pending = true
      if (action !== 'status') setError('')
      if (action === 'start') {
        lastFrame.current = { seq: 0, dataUrl: '' }
        const opening = { phase: 'opening' }
        setFlow(opening)
        syncSandboxHost(opening)
      }
      try {
        const { id, draftId, province, city } = card
        const { companyName = '', taxId = '' } = enterprise ?? {}
        const statusExtra = lastFrame.current.seq > 0 ? { lastFrameSeq: lastFrame.current.seq } : {}
        const startExtra = { province, city, companyName, taxId, ...(extraOverride ?? {}) }
        const raw = await (action === 'initial' ? startTaxIfNeeded(sessionId, card, enterprise)
          : taxRequest(action, id, sessionId, draftId, action === 'start'
            ? startExtra : action === 'status' ? statusExtra : (extraOverride ?? {})))
        if (current.stopped || current.serial !== serial) return false
        const result = mergeSandboxFrame(raw)
        setError('')
        setFlow(result)
        syncSandboxHost(result)
        if (result.phase === 'ready') previewOnboardingTax?.(sessionId, result.profile, draftId)
        else if (['idle', 'failed', 'submitted'].includes(result.phase)) previewOnboardingTax?.(sessionId)
        if (action === 'submit') current.wantsReceipt = ['submitting', 'submitted'].includes(result.phase)
        if (result.phase === 'ready') current.wantsReceipt = false
        if (result.phase === 'submitted' && current.wantsReceipt) {
          await onConfirm()
          current.wantsReceipt = false
        }
        return true
      } catch (error) {
        if (!current.stopped && current.serial === serial) {
          if (action === 'start' || action === 'initial') {
            setFlow({ phase: 'failed' })
            syncSandboxHost({ phase: 'failed', message: shownError(error, '暂时无法连接电子税务局，请重试。') })
          }
          setError(shownError(error, '暂时无法连接电子税务局，请重试。'))
        }
        return false
      } finally {
        if (current.serial === serial) current.pending = false
      }
    }

    const requestRef = useRef(request)
    useEffect(() => {
      requestRef.current = request
    })
    useEffect(() => {
      const current = { stopped: false, pending: false, serial: 0 }
      attempt.current = current
      void requestRef.current('initial', current)
      return () => {
        current.stopped = true
        // 沙箱仍保持连接（如回填后继续建档期间）时不清空右侧沙箱，交由「张姐税务沙箱」标签页继续保活
        if (typeof updateOnboardingTaxSandbox === 'function' && !lastConnected.current) {
          updateOnboardingTaxSandbox(sessionId, null)
        }
      }
    }, [sessionId, card.id])
    const configureRef = useRef(sendConfigure)
    useEffect(() => {
      configureRef.current = sendConfigure
    })
    const phase = flow?.phase
    const embeddedConnected = flow?.sandbox?.mode === 'embedded' && Boolean(flow?.sandbox?.connected)
    const showSandboxBanner = flow?.sandbox?.mode === 'embedded' && ['opening', 'waiting', 'reading'].includes(phase)
    const embeddedActive = flow?.sandbox?.mode === 'embedded' && (
      ['opening', 'waiting', 'reading'].includes(phase) || (phase === 'ready' && embeddedConnected)
    )
    const targetPollMs = embeddedActive
      ? (phase === 'ready' ? Math.max(360, flow?.sandbox?.targetPollMs ?? 360) : (flow?.sandbox?.targetPollMs ?? 150))
      : 1400
    const qualityMode = flow?.sandbox?.quality ?? 'auto'
    const effectiveTier = flow?.sandbox?.effectiveTier ?? 'balanced'
    useEffect(() => {
      if (!['opening', 'waiting', 'reading', 'submitting'].includes(phase) && !(phase === 'ready' && embeddedConnected)) return
      let cancelled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const tick = async () => {
        if (cancelled) return
        const t0 = Date.now()
        await requestRef.current('status')
        if (cancelled) return
        const rtt = Date.now() - t0
        if (embeddedActive && qualityMode === 'auto' && effectiveTier !== 'eco') {
          if (rtt > 280) {
            slowPulls.current += 1
            if (slowPulls.current >= 4) {
              slowPulls.current = 0
              const nextTier = effectiveTier === 'ultra' ? 'balanced' : 'eco'
              void configureRef.current({ quality: 'auto', tier: nextTier })
            }
          } else {
            slowPulls.current = 0
          }
        }
        const delay = embeddedActive ? Math.max(45, targetPollMs - Math.min(rtt, targetPollMs)) : targetPollMs
        timer = setTimeout(() => { void tick() }, delay)
      }
      timer = setTimeout(() => { void tick() }, targetPollMs)
      return () => {
        cancelled = true
        if (timer) clearTimeout(timer)
      }
    }, [sessionId, card.id, phase, embeddedConnected, embeddedActive, targetPollMs, qualityMode, effectiveTier])

    const status = {
      opening: '正在为您打开官方扫码沙箱…',
      waiting: '请在右侧「张姐税务沙箱」扫码并选择企业。登录后张姐会自动读取资料。',
      reading: '已登录，正在自动读取税务资料…',
      ready: '已从电子税务局读取并同步至右侧「企业建档」待核对，请确认后回填。',
      submitting: '正在保存税务资料…',
      submitted: '税务资料已保存。',
    }[phase]
    const liveActivity = flow?.sandbox?.activity
    const message = (phase === 'opening' || phase === 'reading') && liveActivity
      ? liveActivity
      : flow?.message || status || (!flow && !error ? '正在检查扫码进度…' : undefined)
    const active = ['opening', 'waiting', 'reading'].includes(phase)
    const profile = phase === 'ready' ? flow?.profile : undefined
    const profileBanks = Array.isArray(profile?.bankAccounts)
      ? profile.bankAccounts.map((item: { number?: string; bank?: string }) => {
        const digits = typeof item?.number === 'string' ? item.number.replace(/\D/g, '') : ''
        const tail = digits.length >= 4 ? `尾号 ${digits.slice(-4)}` : ''
        return [item?.bank, tail].filter(Boolean).join(' ')
      }).filter(Boolean)
      : []
    const profileSummaryRows = profile ? [
      ['企业全称', profile.companyName],
      ['统一社会信用代码', profile.taxId],
      ['纳税人身份', profile.taxpayerQualification],
      ['主管税务机关', profile.authority],
      ['成立日期', profile.establishedOn],
      ['企业所得税征收方式', profile.incomeMethod],
      ['会计制度', profile.accountingSystem],
      ...(profileBanks.length ? [['银行存款账户', profileBanks.join('、')]] : []),
    ].filter(([, val]) => Boolean(val)) : []
    return [
      showSandboxBanner ? jsx('div', {
        style: {
          margin: '8px 0 6px',
          padding: '7px 10px',
          borderRadius: 9,
          background: V11.greenTint,
          border: `1px solid ${V11.greenBorder}`,
          color: V11.ink,
          fontSize: 12.5,
          fontWeight: 620,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        },
        children: [
          jsx('span', { children: '● 右侧「张姐税务沙箱」标签页已展开，可扫码并实时查看 AI 操作轨迹' }),
          openTaxSandbox ? jsx('button', {
            type: 'button',
            onClick: () => openTaxSandbox(sessionId),
            style: {
              border: `1px solid ${V11.greenBorder}`,
              borderRadius: 7,
              padding: '3px 9px',
              fontSize: 12,
              fontWeight: 650,
              background: V11.white,
              color: V11.ink,
              cursor: 'pointer',
            },
            children: '切到沙箱 ›',
          }) : null,
        ],
      }) : null,
      profileSummaryRows.length > 0 ? jsx('div', {
        'data-qianlai-tax-summary': true,
        style: {
          margin: '10px 0 8px',
          padding: '10px 12px',
          borderRadius: 10,
          background: V11.greenTint,
          border: `1px solid ${V11.greenBorder}`,
          display: 'grid',
          gap: 6,
        },
        children: [
          jsx('div', {
            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
            children: [
              jsx('strong', { style: { fontSize: 13, fontWeight: 700, color: V11.ink }, children: `✓ 已从电子税务局读取 ${profileSummaryRows.length} 项资料` }),
              openTaxSandbox && flow?.sandbox ? jsx('button', {
                type: 'button',
                onClick: () => openTaxSandbox(sessionId),
                style: {
                  border: 'none',
                  background: 'transparent',
                  color: V11.ink,
                  fontSize: 12,
                  fontWeight: 620,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                  padding: 0,
                },
                children: '查看 AI 轨迹',
              }) : null,
            ],
          }),
          jsx('dl', {
            style: {
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))',
              gap: '6px 12px',
            },
            children: profileSummaryRows.map(([label, val], rowIdx) => jsx('div', {
              className: 'ql-soft-fade',
              style: { minWidth: 0, animationDelay: `${rowIdx * 55}ms` },
              children: [
                jsx('dt', { style: { fontSize: 11.5, color: V11.body }, children: label }),
                jsx('dd', { style: { margin: '1px 0 0', fontSize: 12.5, fontWeight: 620, color: V11.ink, overflowWrap: 'anywhere' }, children: String(val) }),
              ],
            }, String(label))),
          }),
        ],
      }) : null,
      message ? jsx('p', { role: 'status', style: secondary, children: message }) : null,
      error ? jsx('p', { role: 'alert', children: error }) : null,
      jsx('div', { style: footerActions, children: [
        active || phase === 'ready' ? button('取消扫码', () => void request('cancel')) : null,
        phase === 'idle' || phase === 'failed'
          ? button('重新打开扫码页', () => void request('start')) : null,
        phase === 'waiting' && !flow.retryRead ? button('已登录，立即读取', () => void request('read'), false, 'button', true) : null,
        phase === 'waiting' && flow.retryRead ? button('重试读取', () => void request('read')) : null,
        phase === 'ready' ? button('核对无误，回填税务资料', () => void request('submit'), false, 'button', true) : null,
        phase === 'submitted' && error ? button('继续建档', () => void request('status')) : null,
      ] }),
    ]
  }

  function Card({ sessionId, card: projectedCard }) {
    const [values, setValues] = useState({})
    const [reviewed, setReviewed] = useState({})
    const [serverIssue, setServerIssue] = useState(null)
    const [status, setStatus] = useState(null)
    const [reopenedCard, setReopenedCard] = useState(null)
    const [statusAttempt, setStatusAttempt] = useState(0)
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)
    const [recognition, setRecognition] = useState(null)
    const [documentPreview, setDocumentPreview] = useState(null)
    const [autofillStamp, setAutofillStamp] = useState(0)
    const [dropActive, setDropActive] = useState(false)
    const [obsolete, setObsolete] = useState(false)
    const [pendingReply, setPendingReply] = useState('')
    const submitting = useRef(false)
    const sending = useRef(false)
    const documentInput = useRef(null)
    const documentArea = useRef(null)
    const currentRevision = useRef(projectedCard.revision)
    const statusVersion = useRef(0)
    const card = status?.card ?? reopenedCard ?? projectedCard
    const { id: cardId, draftId, revision } = card
    const viewOnly = card.kind === 'fields' && card.fields.length === 0
    const buildForm = props => form({
      ...props, reviewed, serverIssue, errorPrefix: 'onboarding-' + cardId,
      establishedOn: status?.view?.enterprise?.establishedOn,
      lastMonth: status?.view?.accounting?.history === 'previous' ? status.view.accounting.lastMonth : undefined,
      review: keys => setReviewed(previous => ({ ...previous, ...Object.fromEntries(keys.map(key => [key, true])) })),
    })
    function applyStatus(result) {
      statusVersion.current++
      if (result.card) currentRevision.current = result.card.revision
      else if (result.receipt && result.view?.completed) currentRevision.current = result.view.revision
      setStatus(result)
      if (result.view) refreshOnboarding(sessionId, result.view)
    }
    const applyStatusRef = useRef(applyStatus)
    useEffect(() => {
      applyStatusRef.current = applyStatus
    })
    useEffect(() => {
      let active = true
      const version = statusVersion.current
      void onboardingRequest(sessionId, 'card-status', { cardId }).then(result => {
        if (!active || version !== statusVersion.current) return
        applyStatusRef.current(result)
      }, error => {
        if (active && version === statusVersion.current) setError(shownError(error, '建档卡片暂时无法加载。'))
      })
      return () => { active = false }
    }, [sessionId, cardId, statusAttempt])
    useEffect(() => {
      return subscribeOnboarding?.((source, { view }) => {
        if (source !== sessionId || view?.draftId !== draftId) return
        if (projectedCard.kind === 'confirm' && view.completed) {
          currentRevision.current = view.revision
          setStatus(previous => previous?.receipt ? { ...previous, view } : previous)
        } else if (view.revision > currentRevision.current) setObsolete(true)
      })
    }, [sessionId, draftId, projectedCard.kind])

    async function openDraft(options?: { mode?: string; view?: unknown }) {
      try {
        if (await openOnboarding(sessionId, options) === false)
          setError('暂时无法打开建档表单，请重试。')
      } catch {
        setError('暂时无法打开建档表单，请重试。')
      }
    }

    async function sendReply(message) {
      if (sending.current) return
      sending.current = true
      setSaving(true)
      setError('')
      try {
        await sendOnboardingReply(sessionId, message)
        setPendingReply('')
      } catch {
        setPendingReply(message)
        setError('资料已保存，但没有发到对话。您可重试发送。')
      } finally {
        setSaving(false)
        sending.current = false
      }
    }

    async function finishCard(result, input: Record<string, unknown> = {}) {
      applyStatus(result)
      if (result.incomplete && result.card) {
        setValues({})
        setDocumentPreview(null)
        setRecognition(null)
        return
      }
      if (!result.receipt) throw Error('未能确认资料已保存，请重试。')
      setValues({})
      if (card.maintenance) {
        if (result.receipt.choice === 'account-added') await sendReply('我已在表单登记银行账户。')
        else if (result.receipt.choice === 'history-confirmed') await sendReply('我已确认历史交接范围。')
        return
      }
      if (card.kind === 'mode') void openDraft({ mode: result.receipt.mode ?? input.mode, view: result.view })
      await sendReply(replyFor(card, input, result))
    }

    async function reopenProfileCard() {
      if (submitting.current) return
      submitting.current = true
      setError('')
      setSaving(true)
      try {
        const result = await onboardingRequest(sessionId, 'reopen-profile-card', { cardId })
        const fresh = validCard(result.card)
        if (result.cardState !== 'active' || !fresh || fresh.draftId !== draftId ||
          fresh.maintenance?.field !== card.maintenance.field || fresh.id === cardId)
          throw Error('未能打开本次更正表单，请重试。')
        setReopenedCard(fresh)
        setValues({})
        setReviewed({})
        setServerIssue(null)
        setObsolete(false)
        applyStatus(result)
      } catch (error) {
        setError(shownError(error, '更正表单暂时无法打开，请重试。'))
      } finally {
        submitting.current = false
        setSaving(false)
      }
    }

    async function submit(input) {
      if (submitting.current || !status || status.receipt || status.stale || obsolete) return
      submitting.current = true
      setError('')
      setServerIssue(null)
      setSaving(true)
      try {
        const payload = { cardId, draftId, revision, ...input }
        const result = await onboardingRequest(sessionId, 'submit-card', payload)
        await finishCard(result, payload)
      } catch (error) {
        const err = error as { code?: string; details?: { field?: string } } | undefined
        const message = shownError(error, '建档资料暂时无法保存，请重试。')
        if (err?.details?.field && Object.hasOwn(input.values ?? {}, err.details.field))
          setServerIssue({ field: err.details.field, message })
        else setError(message)
        if (['DRAFT_STALE', 'CARD_UNAVAILABLE', 'ONBOARDING_CHANGED'].includes(err?.code ?? ''))
          setStatusAttempt(attempt => attempt + 1)
      } finally {
        submitting.current = false
        setSaving(false)
      }
    }

    async function loadDocument(file) {
      if (!file || submitting.current || !status || status.receipt || status.stale || obsolete) return
      const name = file.name.slice(0, 120) || '所选文件'
      if (!file.size || file.size > 8 * 1024 * 1024) {
        setRecognition({ phase: 'error', name, message: '请选择不超过 8 MB 的 PDF 或图片。' })
        return
      }
      submitting.current = true
      setError('')
      const area = documentArea.current
      if (area?.contains(area.ownerDocument.activeElement)) area.focus({ preventScroll: true })
      const version = statusVersion.current
      setRecognition({ phase: 'reading', name })
      try {
        const result = await onboardingRequest(sessionId, 'recognize', {
          cardId, draftId, revision,
          file: { name: file.name, mimeType: file.type, base64: await readOnboardingFile(file) },
        })
        if (version !== statusVersion.current) return
        setDocumentPreview(result.fields)
        setAutofillStamp(stamp => stamp + 1)
        setRecognition({ phase: 'ready', name })
      } catch (error) {
        if (version !== statusVersion.current) return
        const errCode = (error as { code?: string } | undefined)?.code ?? ''
        const stale = ['DRAFT_STALE', 'CARD_UNAVAILABLE', 'ONBOARDING_CHANGED'].includes(errCode)
        const retryFile = stale || ['DOCUMENT_INVALID', 'DOCUMENT_TYPE'].includes(errCode) ? undefined : file
        setRecognition({ phase: 'error', name, retryFile,
          message: shownError(error, '这份资料暂时无法识别，可以重试或继续填写。') })
        if (stale) setStatusAttempt(attempt => attempt + 1)
      } finally {
        submitting.current = false
        if (version !== statusVersion.current) setRecognition(current => current?.phase === 'reading' ? null : current)
      }
    }

    function selectDocument(event) {
      const file = event.target.files?.[0]
      event.target.value = ''
      void loadDocument(file)
    }

    function loadSingleDocument(files) {
      if (submitting.current) return
      if (files.length === 1) void loadDocument(files[0])
      else if (files.length > 1) setRecognition({ phase: 'error', message: '一次只能识别一份资料。请选择其中一份。' })
    }

    function pasteDocument(event) {
      const transfer = event.clipboardData
      if (!transfer || event.target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      const files = transfer.files?.length ? transfer.files : (Array.from(transfer.items ?? []) as Array<{ kind?: string; getAsFile?: () => File | null }>)
        .filter(item => item.kind === 'file').map(item => item.getAsFile?.()).filter(Boolean)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      loadSingleDocument(files)
    }

    function handleDocumentDrag(event, phase) {
      const transfer = event.dataTransfer
      if (!transfer?.types?.includes('Files') && !transfer?.files?.length) return
      event.stopPropagation()
      if (phase === 'leave') {
        if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget)) setDropActive(false)
        return
      }
      event.preventDefault()
      if (phase !== 'over') {
        // DSH's composer resets its drag overlay on window dragend. A card
        // intercepts the document drop, and dragging a file from the OS may
        // not emit its own dragend on this page.
        const view = event.currentTarget?.ownerDocument?.defaultView
        if (view) view.dispatchEvent(new view.Event('dragend'))
      }
      if (phase === 'drop') {
        setDropActive(false)
        loadSingleDocument(transfer.files)
        return
      }
      transfer.dropEffect = submitting.current ? 'none' : 'copy'
      setDropActive(!submitting.current)
    }

    function change(key, value) {
      setValues(previous => ({ ...previous, [key]: value, ...(key === 'province' ? { city: '' } : {}) }))
      if (serverIssue?.field === key) setServerIssue(null)
    }
    function saveFields(fields, values) {
      if (fields.some(field => field.type === 'multi' && !values[field.key]?.length)) {
        setError('请先选择一项。')
        return
      }
      void submit({ values })
    }
    const prefilled = card.initialValues ?? {}
    const wantsTax = card.documentKind === 'tax'
    const sourceTitle = wantsTax ? '选择税务资料填写方式' : '选择公司资料填写方式'
    const documentTitle = wantsTax ? '核对税务资料' : '核对公司资料'
    const title = viewOnly ? '继续建档' : card.title || (card.kind === 'source' ? sourceTitle : card.kind === 'document' ? documentTitle : titles[card.kind])
    const receipt = status?.receipt
    const documentCard = card.kind === 'source' || card.kind === 'upload'
    const bankCard = card.kind === 'bank'
    const documentForm = (card.kind === 'document' || bankCard) && status && !status.stale && !receipt && !obsolete
    const choices = {
      mode: [
        button(modes.manual, () => void submit({ mode: 'manual' }), saving),
        button(modes.scan, () => void submit({ mode: 'scan' }), saving, 'button', true),
      ],
      'bank-next': [
        button('再添加一个账户', () => void submit({ choice: 'add' }), saving),
        button('继续', () => void submit({ choice: 'continue' }), saving, 'button', true),
      ],
    }
    let body
    if (viewOnly) {
      body = jsx('div', { style: actions, children: button('打开建档表单', () => void openDraft()) })
    } else if (receipt) {
      const mode = Object.hasOwn(modes, receipt.mode) ? modes[receipt.mode] : undefined
      const labels = Array.isArray(receipt.labels) ? receipt.labels.filter(label => typeof label === 'string') : []
      const choice = documentCard ? {
        license: wantsTax ? '已选择上传税务资料' : '已选择上传营业执照',
        manual: '已选择自己填写',
      }[receipt.choice] ?? (labels.length ? sourceText(card.documentKind) + '已识别，资料已保存。' : undefined) : undefined
      const handoffAttachment = card.kind === 'confirm' && (receipt.choice === 'confirm' || labels.includes('建档已完成')) &&
        !obsolete && status.view?.completed ? status.view.handoff?.attachment : undefined
      body = [
        jsx('p', { role: 'status', style: { ...secondary, margin: '7px 0 0' },
          children: receipt.notice ?? (mode ? '已选择' + mode : choice ?? (labels.length ? '已保存 ' + labels.join('、') : '资料已保存。')) }),
        handoffAttachment ? jsx('div', { style: actions, children: button(handoffAttachment, () => {
          setError('')
          try {
            if (pickOnboardingAttachment?.(sessionId)) return
          } catch {
            // Older DSH hosts use the chat composer directly.
          }
          setError('请在当前聊天的输入框里添加这份文件，选好后发送。')
        }, saving) }) : null,
        card.maintenance ? jsx('div', { style: actions, children: button('再次更正', () => void reopenProfileCard(), saving) }) : null,
        pendingReply ? jsx('div', { style: actions, children: button('重试发送到对话', () => void sendReply(pendingReply), saving) }) : null,
      ]
    } else if (status?.stale || obsolete) {
      body = [
        jsx('p', { role: 'status', style: { ...secondary, margin: '7px 0 0' }, children: card.maintenance
          ? '这张更正卡已失效，可以按最新资料重新打开。' : '建档资料已更新，可以按最新进度继续。' }),
        jsx('div', { style: actions, children: card.maintenance
          ? button('重新打开更正', () => void reopenProfileCard(), saving)
          : button('继续建档', () => void sendReply('请按最新资料继续建档。'), saving) }),
      ]
    } else if (!status) {
      body = error ? jsx('div', { style: actions, children: button('重试加载', () => {
        setError('')
        setStatusAttempt(previous => previous + 1)
      }) }) : jsx('p', { role: 'status', style: { ...secondary, margin: '7px 0 0' }, children: '正在加载建档进度…' })
    } else if (Object.hasOwn(choices, card.kind)) {
      body = jsx('div', { style: footerActions, children: choices[card.kind] })
    } else if (documentForm) {
      const documentName = sourceText(bankCard ? 'bank' : card.documentKind)
      const label = '选择' + documentName
      const uploadHintId = 'qianlai-document-upload-hint-' + cardId
      const reading = recognition?.phase === 'reading'
      const defaults = bankCard ? { currency: 'CNY', holder: status.view?.enterprise?.companyName ?? '' } : {}
      const manualValues = { ...prefilled, ...values }
      const documentValues = { ...defaults, ...documentPreview, ...manualValues }
      const fields = bankCard ? bankFields.map(field => {
        const opts = field.options ?? []
        if (field.key !== 'currency' || opts.some(option => option.value === documentValues.currency)) return field
        return { ...field, options: [...opts, { value: documentValues.currency, label: documentValues.currency }] }
      }) : card.fields
      const complete = !bankCard && fields.every(field => (field.requiredWhen && documentValues[field.requiredWhen] !== '其他') ||
        documentValues[field.key]?.trim())
      const confirm = bankCard ? '保存银行账户' : complete ? (wantsTax ? '确认税务资料' : '确认公司资料') : '保存到草稿'
      const held = documentPreview ? fields.filter(({ key }) => Object.hasOwn(manualValues, key) &&
        Object.hasOwn(documentPreview, key) && manualValues[key]?.trim() !== documentPreview[key]).map(({ label }) => label) : []
      const hint = reading ? '文件已接收，结果会先请你核对。'
        : documentPreview ? held.length
          ? '保留了原先填写的' + held.join('、') + '。请对照资料核对后确认。'
          : '已识别 ' + Object.keys(documentPreview).length + ' 项，请核对后确认。'
          : Object.keys(prefilled).length ? '请核对预填内容，补齐缺项后确认。'
            : '可选择、拖入或粘贴 PDF 或图片，单份不超过 8 MB。'
      const autofillKeys = documentPreview
        ? fields
            .filter(({ key }) => Object.hasOwn(documentPreview, key) && !Object.hasOwn(values, key) && Boolean(String(documentPreview[key] ?? '').trim()))
            .map(({ key }) => key)
        : []
      body = [
        jsx('div', {
          ref: documentArea, role: 'group', tabIndex: 0, 'aria-label': '添加' + documentName, 'aria-describedby': uploadHintId,
          'data-qianlai-document-file': recognition?.phase ?? 'empty',
          style: { ...actions, gap: '8px 12px', padding: '12px 14px', background: tintedSurface,
            border: '1px ' + (recognition?.name ? 'solid' : 'dashed') + ' color-mix(in srgb, ' + accent + ' 25%, transparent)',
            borderRadius: 12 },
          onKeyDown: event => {
            if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
            event.preventDefault()
            if (!saving && !submitting.current) documentInput.current?.click()
          },
          children: [
            jsx('span', { 'aria-hidden': true, style: { display: 'grid', placeItems: 'center', width: 34, height: 36,
              flex: 'none', borderRadius: 8, color: accentStrong, background: 'color-mix(in srgb, currentColor 10%, transparent)' },
              children: jsx('span', { style: { width: 13, height: 17, display: 'grid', alignContent: 'center', gap: 3,
                border: '1.5px solid currentColor', borderRadius: 3, paddingInline: 2, boxSizing: 'border-box' },
                children: [
                  jsx('span', { style: { borderTop: '1px solid currentColor' } }),
                  jsx('span', { style: { borderTop: '1px solid currentColor', width: '75%' } }),
                ] }) }),
            jsx('div', { style: { flex: '1 1 11rem', minWidth: 0 }, children: [
              jsx('strong', { style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                fontWeight: 620 }, title: recognition?.name, children: recognition?.name || documentName }),
              jsx('p', { id: uploadHintId, role: 'status', style: { ...secondary, margin: 0, overflowWrap: 'anywhere' },
                children: hint }),
            ] }),
            reading ? jsx('span', {
              className: 'qianlai-document-reading', style: { display: 'inline-flex', alignItems: 'center', gap: 6,
                color: accentStrong, fontSize: '0.875em', padding: '5px 9px', borderRadius: 99, fontWeight: 620,
                background: 'color-mix(in srgb, currentColor 9%, transparent)' },
              children: [jsx('style', { children: documentReadingStyle }), '读取中'],
            }) : jsx('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginInlineStart: 'auto' }, children: [
              recognition?.retryFile ? button('重试这份文件', () => void loadDocument(recognition.retryFile), saving) : null,
              button(recognition?.name ? '更换文件' : label, () => documentInput.current?.click(), saving),
            ] }),
            recognition?.phase === 'error' ? jsx('p', {
              role: 'alert', style: { ...secondary, color: danger, flexBasis: '100%', margin: 0 }, children: recognition.message,
            }) : null,
            jsx('input', {
              ref: documentInput, type: 'file', accept: '.pdf,.png,.jpg,.jpeg,.webp',
              hidden: true, disabled: saving || reading, onChange: selectDocument,
            }),
          ],
        }),
        buildForm({ fields: bankCard ? fields : fields.map(field => ({ ...field, required: false })), values: documentValues,
          change, saving, label: confirm, submitDisabled: reading, autofillKeys, autofillStamp,
          secondaryAction: bankCard ? [
            button('没有对公账户', () => void submit({ choice: 'none' }), saving || reading),
            button('稍后补账户资料', () => void submit({ choice: 'skip' }), saving || reading),
          ] : undefined,
          onSubmit: input => {
            if (bankCard) saveFields(fields, input)
            else void submit({ values: Object.fromEntries(
              fields.filter(({ key }) => typeof input[key] === 'string' && input[key].trim()).map(({ key }) => [key, input[key]]),
            ) })
          },
        }),
      ]
    } else if (documentCard) {
      body = jsx('div', { style: actions, children: button('继续建档', () => void sendReply('请按最新资料继续建档。'), saving) })
    } else if (card.kind === 'region') {
      const options = values => values.map(value => ({ value, label: value }))
      const fields = [
        { key: 'province', label: '省份', type: 'select', options: options(Object.keys(taxRegionCities)) },
        { key: 'city', label: '城市或地区', type: 'select', options: options(taxRegionCities[values.province] ?? []) },
      ]
      body = buildForm({ fields, values, change, saving, label: '确认地区并继续', onSubmit: input => saveFields(fields, input) })
    } else if (card.kind === 'tax-scan') {
      body = jsx(TaxStep, {
        sessionId, card, enterprise: status.view?.enterprise,
        onConfirm: async () => finishCard(await onboardingRequest(sessionId, 'card-status', { cardId })),
      })
    } else if (card.kind === 'blocked') {
      body = card.locked ? null : jsx('div', { style: actions, children: button('重新核对资料', () => void submit({ choice: 'edit' }), saving) })
    } else if (card.kind === 'confirm') {
      const replacesSample = card.replacesSampleBook ?? status.view?.replacesSampleBook
      body = [
        replacesSample ? jsx('label', {
          style: { display: 'block', marginTop: 8 }, children: [
            jsx('input', { type: 'checkbox', checked: Boolean(values.replaceSampleBook), disabled: saving,
              onChange: event => change('replaceSampleBook', event.target.checked) }),
            ' 同意替换演示用的样本账本',
          ],
        }) : null,
        jsx('div', { style: footerActions, children: [
          button('查看建档表单', () => void openDraft()),
          button('确认建档', () => void submit({ choice: 'confirm', replaceSampleBook: Boolean(values.replaceSampleBook) }),
            saving || Boolean(replacesSample && !values.replaceSampleBook), 'button', true),
        ] }),
        jsx('details', { style: { marginTop: 14, borderTop: controlBorder, paddingTop: 10 }, children: [
          jsx('summary', { style: { ...secondary, cursor: 'pointer', paddingBlock: 4, width: 'fit-content' }, children: '更正资料' }),
          buildForm({
            fields: [{ key: 'correction', label: '要更正的资料', type: 'select', options: corrections }],
            values, change, saving, label: '更正选中资料', onSubmit: input => void submit({ choice: input.correction }),
          }),
        ] }),
      ]
    } else {
      const fields = card.fields
      const formValues = { ...prefilled, ...values }
      body = buildForm({
        fields, values: formValues, change, saving, onSubmit: input => saveFields(fields, input),
        ...(card.maintenance || card.correction ? {
          label: card.maintenance?.field === 'addBankAccount' ? '保存账户'
            : card.maintenance?.field === 'historicalHandoff' ? '确认选择'
              : fields[0]?.key === 'accountChoice' ? '确认账户' : '保存更正',
        } : {}),
      })
    }

    return jsx('section', {
      'aria-label': title, 'data-qianlai-onboarding-card': cardId,
      style: receipt ? receiptStyle : {
        ...cardStyle,
        ...(card.kind === 'confirm' ? { borderBlockStart: '3px solid ' + accent } : {}),
        ...(documentForm && dropActive ? { outline: '2px solid ' + accent, outlineOffset: 2, background: tintedSurface } : {}),
      },
      ...(documentForm ? {
        onPaste: pasteDocument,
        onDragEnter: event => handleDocumentDrag(event, 'enter'),
        onDragOver: event => handleDocumentDrag(event, 'over'),
        onDragLeave: event => handleDocumentDrag(event, 'leave'),
        onDrop: event => handleDocumentDrag(event, 'drop'),
      } : {}),
      children: [
        jsx('h3', { style: receipt ? { ...cardHeading, ...secondary } : cardHeading, children: title }),
        card.message ? jsx('p', {
          role: card.recheck || card.locked ? 'status' : undefined,
          style: card.recheck || card.locked
            ? { ...secondary, margin: '10px 0 0', padding: '8px 10px', borderRadius: 8, background: tintedSurface }
            : secondary,
          children: card.message,
        }) : null, body,
        error ? jsx('p', { role: 'alert', style: { ...secondary, margin: '12px 0 0', padding: '8px 10px',
          borderInlineStart: '2px solid currentColor', color: 'var(--dsw-alias-label-danger, #ad3939)',
          background: 'color-mix(in srgb, var(--dsw-alias-label-danger, #ad3939) 6%, transparent)' }, children: error }) : null,
      ],
    }, cardId)
  }

  function OnboardingEntry({ sessionId, turn }) {
    const live = useCurrentOnboardingReply(sessionId, turn)
    const [entry, setEntry] = useState(null)
    const [card, setCard] = useState(null)
    const [opening, setOpening] = useState(false)
    const [error, setError] = useState('')
    const pending = useRef(false)
    const interaction = useRef(null)
    useEffect(() => {
      if (!live) return
      const controller = new AbortController()
      interaction.current = controller
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
      void onboardingRequest(sessionId, 'entry-status', { turn }, signal).then(result => {
        if (!signal.aborted) setEntry(result.entry)
      }, () => {})
      const stop = subscribeOnboarding?.((source, { view }) => {
        if (source === sessionId && view?.completed) {
          controller.abort()
          setCard(null)
          setEntry(null)
        }
      })
      return () => {
        controller.abort()
        stop?.()
        interaction.current = null
      }
    }, [sessionId, turn, live])

    async function open() {
      if (pending.current || !live || !interaction.current) return
      const signal = AbortSignal.any([interaction.current.signal, AbortSignal.timeout(10000)])
      pending.current = true
      setOpening(true)
      setError('')
      try {
        const result = await onboardingRequest(sessionId, 'open-entry', { turn }, signal)
        if (signal.aborted) return
        if (result.entry === null) {
          setEntry(null)
          return
        }
        const active = validCard(result.card)
        if (!active) throw Error('建档表单暂时无法打开，请重试。')
        setCard(active)
        openOnboarding(sessionId, { view: result.view })
      } catch (error) {
        if (interaction.current && !interaction.current.signal.aborted)
          setError(shownError(error, '建档表单暂时无法打开，请重试。'))
      } finally {
        pending.current = false
        setOpening(false)
      }
    }

    if (!live) return null
    if (card) return jsx(Card, { card, sessionId }, card.id)
    if (entry !== 'start' && entry !== 'continue') return null
    const label = entry === 'start' ? '开始建档' : '继续建档'
    return jsx('div', { style: actions, children: [
      button(opening ? '正在打开建档…' : label, () => void open(), opening, 'button', true),
      ...(error ? [jsx('span', { role: 'alert', style: secondary, children: error })] : []),
    ] })
  }

  function ZhangjieOnboardingCard({ node, sessionId, useSessions }) {
    if (usePreset(sessionId, useSessions) !== 'moneycome-zhangjie' || !node.data) return null
    if (Number.isSafeInteger(node.data.entryTurn))
      return jsx(OnboardingEntry, { sessionId, turn: node.data.entryTurn }, sessionId + ':' + node.data.entryTurn)
    return jsx(Card, { card: node.data, sessionId }, sessionId + ':' + node.data.id)
  }

  ctx.inject(['uiConversation'], scope => {
    scope.effect(() => scope.uiConversation.events.register(definition()), 'dsh-qianlai: onboarding chat card')
  })
  ctx.slots.inject('conversation.chat.node', () =>
    ctx.slots.register({ name: 'conversation.chat.node', key: kind }, ZhangjieOnboardingCard),
  )
}
