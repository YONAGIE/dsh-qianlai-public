import { describe, expect, it, vi } from 'vitest'

import { formatMoney } from '../client/brand-v11.ts'
import { createOnboardingBriefModal } from '../client/onboarding-brief-modal.ts'
import { createQianlaiSelect } from '../client/qianlai-select.ts'
import { createWorkbenchClient } from '../client/workbench-dock.ts'

function collectNodes(node, predicate, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, predicate, out)
  } else if (node && typeof node === 'object') {
    if (predicate(node)) out.push(node)
    collectNodes(node.props?.children, predicate, out)
  }
  return out
}

function collectText(node) {
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  if (node && typeof node === 'object') return collectText(node.props?.children)
  return String(node ?? '')
}

const sampleBrief = {
  generatedDate: '2026-12-08',
  autoShow: true,
  companyName: '杭州钱来满满科技有限公司',
  shortName: '杭州钱来满满科技',
  taxIdTail: '8821',
  taxSourceLabel: '浙江省电子税务局',
  establishedOn: '2024.06.18',
  startMonth: '2026-11',
  taxpayerIdentity: '小规模纳税人',
  taxSub: '正常 · 杭州市余杭区税务局',
  payrollTitle: '每月 15 日发薪',
  payrollSub: '全员参保 · 工资社保同核',
  bankTitle: '招商银行 · 6038',
  bankSub: '对公户已登记 · 支持流水对账',
  regionLabel: '浙江 · 杭州',
  taxAuthority: '国家税务总局杭州市余杭区税务局',
  accountingSystem: '小企业会计准则',
  cadence: {
    monthlyDate: '15 日',
    monthlyItems: ['申报个人所得税', '核对工资与社保', '月结并出利润表'],
    quarterlyDate: '次月 15 日',
    quarterlyItems: ['申报增值税及附加', '申报企业所得税预缴', '盯紧 30 万免征线'],
    yearlyDate: '5–6 月',
    yearlyItems: ['企业所得税汇算清缴', '市场监管工商年报', '全年账簿凭证归档'],
  },
  localTax: {
    tips: [
      { title: '浙江电税实名授权', summary: '法人或财务负责人变更后，记得同步办税员授权。' },
      { title: '季度 30 万免征红线', summary: '数电票临近季度 30 万免征额时，我会提前预警。' },
      { title: '报完回执发我就停催', summary: '申报截图微信发我，系统自动标已报、不再打扰。' },
    ],
    hotline: '12366',
    hotlineNote: '浙江省纳税服务热线（按语音转当地人工）',
  },
  bookkeepingHighlights: [
    { title: '这笔到账的钱，对应哪单生意？', summary: '银行回单、发票和合同合在一起看，笔笔有据可查。', badge: '回单 ↔ 发票合同', tone: 'green' },
    { title: '发工资前，每个人的数都能核', summary: '工资表与社保扣款一表对齐，计提与实发不重不漏。', badge: '工资 ⇄ 社保同步', tone: 'blue' },
    { title: '老板垫付单独立账，先预演再落账', summary: '公私往来清清楚楚，每笔正式入账前先让您看清再确认。', badge: '预演确认 → 落账', tone: 'purple' },
  ],
  quickPrompts: ['帮我一起核对一下期初余额', '这个月工资和个税怎么核？', '老板垫付的钱怎么记？'],
}

describe('V1.1 客户端组件：自定义下拉框、居中接账汇报弹层与金额格式化', () => {
  it('QianlaiSelect 在 Popover 模式渲染自定义 V1.1 列表并保留隐藏原生代理，无 Popover 时退回 select', () => {
    const jsx = (type, props, key) => ({ type, props, key })
    const onChange = vi.fn()
    const options = [
      { value: 'small-scale', label: '小规模纳税人' },
      { value: 'general', label: '一般纳税人' },
    ]

    const NativeSelect = createQianlaiSelect({ jsx, useState: v => [v, vi.fn()], useRef: v => ({ current: v }), useEffect: () => {} }, false)
    expect(NativeSelect({ name: 'taxpayerIdentity', value: 'small-scale', options, onChange }).type).toBe('select')

    let openState = true
    const CustomSelect = createQianlaiSelect({
      jsx,
      useState: () => [openState, next => { openState = typeof next === 'function' ? next(openState) : Boolean(next) }],
      useRef: v => ({ current: v }),
      useEffect: () => {},
    }, true)
    const tree = CustomSelect({ id: 'tax-id', name: 'taxpayerIdentity', value: 'small-scale', options, required: true, onChange })
    const combobox = collectNodes(tree, n => n.props?.role === 'combobox')
    const optionButtons = collectNodes(tree, n => n.props?.role === 'option')
    const proxySelect = collectNodes(tree, n => n.type === 'select' && n.props?.['aria-hidden'] === true)

    expect(combobox).toHaveLength(1)
    expect(proxySelect).toHaveLength(1)
    expect(optionButtons).toHaveLength(2)
    expect(optionButtons[0].props['aria-selected']).toBe(true)

    optionButtons[1].props.onClick()
    expect(onChange).toHaveBeenCalledWith({ target: { value: 'general' } })
  })

  it('居中《张姐接账汇报》弹层支持 5 步切换、一页总览、快捷提问及自动弹出/dismiss RPC', async () => {
    const jsx = (type, props, key) => ({ type, props, key })
    let mode = 'steps'
    let step = 4
    let cursor = 0
    const Modal = createOnboardingBriefModal({
      jsx,
      useState: () => cursor++ % 2 === 0
        ? [mode, v => { mode = v }]
        : [step, v => { step = typeof v === 'function' ? v(step) : v }],
      useEffect: () => {},
      useRef: v => ({ current: v }),
      assets: { avatar: 'a', welcome: 'w', explain: 'e', reassure: 'r', logoHorizontal: 'lh', logoSymbol: 'ls' },
    })
    const onClose = vi.fn()
    const onEnterWorkbench = vi.fn()

    cursor = 0
    const tree5 = Modal({ open: true, brief: sampleBrief, onClose, onEnterWorkbench })
    expect(collectText(tree5)).toContain('祝您发大财')
    const promptBtns = collectNodes(tree5, n => n.props?.className === 'ql-brief-prompt')
    expect(promptBtns).toHaveLength(3)
    promptBtns[0].props.onClick()
    expect(onEnterWorkbench).toHaveBeenCalledWith('帮我一起核对一下期初余额')

    mode = 'onepage'
    cursor = 0
    const onePageTree = Modal({ open: true, brief: sampleBrief, onClose, onEnterWorkbench })
    const onePageText = collectText(onePageTree)
    expect(onePageText).toContain('一页总览')
    expect(onePageText).toContain('12366')
    expect(onePageText).not.toContain('破冰玩法')
    expect(onePageText).not.toContain('高频 QA')

    const rpcCall = vi.fn(async (_p, _m, payload) => ({
      ok: true,
      value: payload.action === 'dismiss-brief'
        ? { accepted: true, dismissedAt: '2026-12-08T10:01:00Z' }
        : { accepted: true, ready: true, activePeriod: '2026-11', onboardingBrief: sampleBrief },
    }))
    const client = createWorkbenchClient({
      getConnection: () => ({ rpc: { call: rpcCall } }),
      openSidebar: vi.fn(),
      toggleSidebar: vi.fn(),
      sendReply: vi.fn(),
      pickFiles: vi.fn(),
    })
    await client.refresh('s-brief')
    expect(client.getState('s-brief').briefOpen).toBe(true)
    await client.dismissBrief('s-brief')
    expect(client.getState('s-brief').briefOpen).toBe(false)
    expect(rpcCall).toHaveBeenCalledWith('/api', 'qianlai/workbench', { action: 'dismiss-brief', sessionId: 's-brief' }, expect.anything())
  })

  it('formatMoney 正确添加千分位并保留正负号与小数位', () => {
    expect(formatMoney('56380.00')).toBe('56,380.00')
    expect(formatMoney('+10000.00')).toBe('+10,000.00')
    expect(formatMoney('-1800.50')).toBe('-1,800.50')
    expect(formatMoney('85,000.00')).toBe('85,000.00')
    expect(formatMoney('0.00')).toBe('0.00')
  })
})
