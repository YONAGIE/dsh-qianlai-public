import { describe, expect, it, vi } from 'vitest'

import { createWorkbenchClient, registerWorkbenchDock } from '../client/workbench-dock.src.js'

const sampleReadySnapshot = {
  accepted: true,
  ready: true,
  activePeriod: '2026-11',
  pill: { text: '11月账 · 待处理 1 项', tone: 'attention' },
  dock: {
    kind: 'material',
    label: '待补件',
    summary: '「合成客户 8000 元咨询款」还缺正式合同及交付确认单，补交后自动合并消警。',
    primaryAction: { label: '补传正式合同及交付确认单', intent: 'pick-files' },
    secondarySubpage: 'progress',
    secondaryLabel: '看进度明细',
  },
}

function collectButtons(node, list = []) {
  if (Array.isArray(node)) for (const item of node) collectButtons(item, list)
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

describe('C-6 conversation.input.dock 行动条与顶栏进度丸', () => {
  it('建档未完成前静默不渲染；建档完成后展示顶栏进度丸与输入框单行行动条，并联动文件选择与子页跳转', async () => {
    let snapshot = { accepted: true, ready: false }
    const openSidebar = vi.fn()
    const toggleSidebar = vi.fn()
    const sendReply = vi.fn(async () => {})
    const pickFiles = vi.fn(() => true)
    const rpcCall = vi.fn(async () => ({ ok: true, value: snapshot }))
    const workbenchClient = createWorkbenchClient({
      getConnection: () => ({ rpc: { call: rpcCall } }),
      openSidebar,
      toggleSidebar,
      sendReply,
      pickFiles,
    })

    let DockComponent
    const effects = []
    const { WorkbenchHeaderPill } = registerWorkbenchDock({
      slots: {
        inject(_name, mount) { mount() },
        register(desc, component) {
          if (desc.name === 'conversation.input.dock') DockComponent = component
        },
      },
    }, {
      jsx: (type, props) => ({ type, ...props }),
      useEffect: cb => { effects.push(cb) },
      useState: initial => [initial, vi.fn()],
      usePreset: () => 'moneycome-zhangjie',
      workbenchClient,
    })

    expect(DockComponent).toBeTypeOf('function')
    // 未建档时不渲染
    await workbenchClient.refresh('sess-1')
    expect(WorkbenchHeaderPill({ sessionId: 'sess-1', active: true })).toBeNull()
    expect(DockComponent({ sessionId: 'sess-1', useSessions: () => {} })).toBeNull()

    // 建档完成后展示进度丸与行动条
    snapshot = sampleReadySnapshot
    await workbenchClient.refresh('sess-1')

    const pillTree = WorkbenchHeaderPill({ sessionId: 'sess-1', active: true })
    expect(collectText(pillTree)).toContain('11月账 · 待处理 1 项')
    pillTree.onClick()
    expect(toggleSidebar).toHaveBeenCalledWith('sess-1')

    const dockTree = DockComponent({ sessionId: 'sess-1', useSessions: () => {} })
    expect(dockTree.style).toMatchObject({
      boxSizing: 'border-box',
      width: 'calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px))',
      maxWidth: 'var(--dsh-composer-card-max-width, 712px)',
      margin: '0 auto',
    })
    expect(collectText(dockTree)).toContain('待补件')
    expect(collectText(dockTree)).toContain('正式合同及交付确认单')
    const buttons = collectButtons(dockTree)
    expect(buttons.map(b => b.children)).toEqual(['看进度明细 ›', '补传正式合同及交付确认单'])

    // 点击次级按钮跳至右侧进度子页
    buttons[0].onClick()
    expect(workbenchClient.getState('sess-1').subpage).toBe('progress')
    expect(openSidebar).toHaveBeenCalledWith('sess-1')

    // 点击主按钮拉起原生文件选择器
    buttons[1].onClick()
    expect(pickFiles).toHaveBeenCalledWith('sess-1')

    // 验证 send-prompt 意图
    workbenchClient.runAction('sess-1', { label: '重算 V2 报表', intent: 'send-prompt', prompt: '重算并生成 2026-11 月度财务报表' })
    expect(sendReply).toHaveBeenCalledWith('sess-1', '重算并生成 2026-11 月度财务报表')
  })

  it('非张姐预设会话下不渲染行动条与进度丸', async () => {
    const workbenchClient = createWorkbenchClient({
      getConnection: () => ({ rpc: { call: async () => ({ ok: true, value: sampleReadySnapshot }) } }),
      openSidebar: vi.fn(),
      toggleSidebar: vi.fn(),
      sendReply: vi.fn(),
      pickFiles: vi.fn(),
    })
    await workbenchClient.refresh('sess-2')
    let DockComponent
    const { WorkbenchHeaderPill } = registerWorkbenchDock({
      slots: {
        inject(_name, mount) { mount() },
        register(_desc, component) { DockComponent = component },
      },
    }, {
      jsx: (type, props) => ({ type, ...props }),
      useEffect: vi.fn(),
      useState: initial => [initial, vi.fn()],
      usePreset: () => 'default',
      workbenchClient,
    })
    expect(WorkbenchHeaderPill({ sessionId: 'sess-2', active: false })).toBeNull()
    expect(DockComponent({ sessionId: 'sess-2', useSessions: () => {} })).toBeNull()
  })
})
