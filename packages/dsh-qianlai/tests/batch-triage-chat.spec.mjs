import { describe, expect, it, vi } from 'vitest'

import { batchTriageDefinition, registerBatchTriageChat } from '../client/batch-triage-chat.ts'

const readCall = (callId, name = 'moneycome_read_referenced_pdf') => ({ type: 'tool/call', data: { callId, name } })
const readResult = (callId, id, triage) => ({
  type: 'tool/result',
  data: {
    message: {
      source: { kind: 'tool', callId },
      text: JSON.stringify({ accepted: true, material: { id, name: triage.fileName }, triage }),
    },
  },
})
const end = (kind = 'completed') => ({ type: 'turn/end', data: { reason: { kind } } })

function project(events) {
  const def = batchTriageDefinition(e => e.data.message.text)
  const start = { location: { kind: 'turn', turn: 1 } }
  let state = def.start()
  for (const [i, ev] of events.entries()) {
    const bound = { ...ev, data: { ...ev.data, turn: 1 }, seq: i + 1 }
    if (def.match[ev.type]?.(bound)) state = def.update({ state }, { event: bound })
  }
  return def.buildViewNode({ key: 'turn-1', id: '1', state, start })
}

function collectButtons(node, list = []) {
  if (Array.isArray(node)) for (const c of node) collectButtons(c, list)
  else if (node && typeof node === 'object') {
    if (node.type === 'button') list.push(node)
    collectButtons(node.children, list)
  }
  return list
}

function collectText(node) {
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  if (node && typeof node === 'object') return collectText(node.children)
  return String(node ?? '')
}

describe('C-7 批量受理折叠回执卡与单点轻确认卡', () => {
  it('6 份混合料中 5 份静默折叠归档、1 份缺合同聚焦展示，展开/跳转原件夹/补传文件全链路打通', () => {
    const events = [
      readCall('c1'), readResult('c1', 1, { fileName: '工行对账单.pdf', category: 'bank_statement', categoryLabel: '银行对账单', period: '2026-11', accountTail: '6789', needsAttention: false, summary: '银行对账单 · 2026-11 · 尾号 6789' }),
      readCall('c2'), readResult('c2', 2, { fileName: '咨询发票.pdf', category: 'invoice', categoryLabel: '发票', period: '2026-11', amount: '25250.00', needsAttention: false, summary: '发票 · 2026-11 · 25250.00 元' }),
      readCall('c3'), readResult('c3', 3, { fileName: '费用发票.pdf', category: 'invoice', categoryLabel: '发票', period: '2026-11', needsAttention: false, summary: '发票 · 2026-11' }),
      readCall('c4'), readResult('c4', 4, { fileName: '工资表.pdf', category: 'payroll', categoryLabel: '工资资料', period: '2026-11', needsAttention: false, summary: '工资资料 · 2026-11' }),
      readCall('c5'), readResult('c5', 5, { fileName: '招行对账单.pdf', category: 'bank_statement', categoryLabel: '银行对账单', period: '2026-11', accountTail: '8890', needsAttention: false, summary: '银行对账单 · 2026-11 · 尾号 8890' }),
      readCall('c6'), readResult('c6', 6, {
        fileName: '招行8000收款回单.pdf', category: 'bank_receipt', categoryLabel: '银行电子回单', period: '2026-11',
        accountTail: '8890', amount: '8000.00', needsAttention: true,
        suggestedMissing: '正式合同及交付确认单',
        attentionReason: '该笔银行收款回单备注合同尚未附送，建议先挂账暂存待办，补齐合同后再确认收入。',
        summary: '银行电子回单 · 2026-11 · 尾号 8890 · 8000.00 元',
      }),
      end(),
    ]
    const node = project(events)
    expect(node).not.toBeNull()
    expect(node.data.autoFiled).toHaveLength(5)
    expect(node.data.needsAttention).toHaveLength(1)

    let Card
    let expanded = false
    const openSubpage = vi.fn()
    const pickFiles = vi.fn(() => true)
    registerBatchTriageChat({
      inject(_deps, mount) { mount({ uiConversation: { events: { register: vi.fn() } }, effect: fn => fn() }) },
      slots: { inject(_name, mount) { mount() }, register(_desc, component) { Card = component } },
    }, {
      jsx: (type, props) => ({ type, ...props }),
      useState: initial => initial === false ? [expanded, fn => { expanded = typeof fn === 'function' ? fn(expanded) : fn }] : [initial, vi.fn()],
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: e => e.data.message.text,
      panelSectionStyle: {},
      workbenchClient: { openSubpage },
      pickOnboardingAttachment: pickFiles,
    })

    // 默认折叠，不刷屏列出 5 个文件名
    const collapsedTree = Card({ node, sessionId: 's1', useSessions: () => {} })
    const collapsedText = collectText(collapsedTree)
    expect(collapsedText).toContain('✓ 已静默归档 5 份材料')
    expect(collapsedText).not.toContain('工行对账单.pdf')
    expect(collapsedText).toContain('招行8000收款回单.pdf')

    const btns = collectButtons(collapsedTree)
    expect(btns.map(b => collectText(b).trim())).toEqual(['展开 5 份', '去原件夹 ›', '看资金对账 ›', '补传正式合同及交付确认单'])

    // 点击「展开 5 份」展开明细
    btns[0].onClick()
    const expandedTree = Card({ node, sessionId: 's1', useSessions: () => {} })
    expect(collectText(expandedTree)).toContain('工行对账单.pdf')
    expect(collectText(expandedTree)).toContain('招行对账单.pdf')

    // 点击「去原件夹 ›」跳至右侧原件档案夹
    btns[1].onClick()
    expect(openSubpage).toHaveBeenCalledWith('s1', 'archive')

    // 点击「看资金对账 ›」跳至右侧资金子页
    btns[2].onClick()
    expect(openSubpage).toHaveBeenCalledWith('s1', 'funds')

    // 点击右对齐主按钮拉起原生文件选择器
    btns[3].onClick()
    expect(pickFiles).toHaveBeenCalledWith('s1')
  })

  it('单份无异常材料不产生多余回执卡；若本轮已有原生决策卡则不叠第二个补件卡', () => {
    const singleClean = project([
      readCall('c1'), readResult('c1', 1, { fileName: '单张票.pdf', category: 'invoice', categoryLabel: '发票', period: '2026-11', needsAttention: false, summary: '发票 · 2026-11' }),
      end(),
    ])
    expect(singleClean).toBeNull()

    const withDecision = project([
      readCall('c1'), readResult('c1', 1, { fileName: '回单.pdf', category: 'bank_receipt', categoryLabel: '银行电子回单', period: '2026-11', needsAttention: true, attentionReason: '缺合同', summary: '回单' }),
      { type: 'tool/call', data: { callId: 'q1', name: 'ask_user_question' } },
      end(),
    ])
    expect(withDecision?.data.hasDecisionCard).toBe(true)
  })

  it('真实 DSH 上传返回 [text, image] 多段 content 时，即使公共 toolResultText 拒收多段也能准确渲染批量回执卡', () => {
    // 复现 client.src.js 公共 toolResultText：严格要求 content.length === 1
    const strictSingleText = event => {
      const message = event.data?.message
      const content = message?.content
      if (event.surfaceOp !== 'append' || message?.isError || message?.source?.kind !== 'tool'
        || content?.length !== 1 || content[0]?.type !== 'text') return null
      return typeof content[0].text === 'string' ? content[0].text : null
    }
    const def = batchTriageDefinition(strictSingleText)
    const start = { location: { kind: 'turn', turn: 2 } }
    let state = def.start()
    const multipartResult = (callId, id, triage) => ({
      type: 'tool/result',
      surfaceOp: 'append',
      data: {
        turn: 2,
        message: {
          source: { kind: 'tool', callId },
          content: [
            { type: 'text', text: JSON.stringify({ accepted: true, material: { id, name: triage.fileName }, triage }) },
            { type: 'image', attachment: { id: 'img-' + id } },
          ],
        },
      },
    })
    const events = [
      { type: 'tool/call', data: { turn: 2, callId: 'u1', name: 'moneycome_read_upload' } },
      multipartResult('u1', 10, { fileName: '工资表.pdf', category: 'payroll', categoryLabel: '工资资料', period: '2026-11', needsAttention: false, summary: '工资资料 · 2026-11' }),
      { type: 'tool/call', data: { turn: 2, callId: 'u2', name: 'moneycome_read_upload' } },
      multipartResult('u2', 11, { fileName: '社保缴费证明.pdf', category: 'social_insurance', categoryLabel: '社保资料', period: '2026-11', needsAttention: false, summary: '社保资料 · 2026-11' }),
      { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
    ]
    for (const [i, ev] of events.entries()) {
      const bound = { ...ev, seq: i + 1 }
      if (def.match[ev.type]?.(bound)) state = def.update({ state }, { event: bound })
    }
    const node = def.buildViewNode({ key: 'turn-2', id: '2', state, start })
    expect(node).not.toBeNull()
    expect(node.data.autoFiled).toHaveLength(2)
    expect(node.data.autoFiled.map(i => i.fileName)).toEqual(['工资表.pdf', '社保缴费证明.pdf'])
  })
})
