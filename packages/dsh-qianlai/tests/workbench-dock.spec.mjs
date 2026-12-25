import { describe, expect, it, vi } from 'vitest'

import { createWorkbenchClient, registerWorkbenchDock } from '../client/workbench-dock.ts'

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

  it('有待确认项时，点击左对话「待确认 (N)」在对话上方弹出清单，不踢去右侧工作台', async () => {
    const openSidebar = vi.fn()
    const sendReply = vi.fn(async () => {})
    const pickFiles = vi.fn(() => true)
    const snapWithPending = {
      ...sampleReadySnapshot,
      subpages: {
        progress: {
          exceptions: [
            {
              id: 'ex-1',
              title: '11月办公场地房租缺发票与合同',
              detail: '请上传房租发票和房屋租赁合同原件。',
              actionLabel: '补传材料',
              intent: 'pick-files',
            },
            {
              id: 'ex-2',
              title: '尚有 2 笔银行流水待核对用途',
              detail: '例如 2026-11-12 -3,500.00 元。',
              actionLabel: '逐笔核对流水',
              intent: 'send-prompt',
              prompt: '帮我逐笔核对 2026-11 未关联银行流水',
            },
          ],
          items: [],
        },
      },
    }
    const workbenchClient = createWorkbenchClient({
      getConnection: () => ({ rpc: { call: async () => ({ ok: true, value: snapWithPending }) } }),
      openSidebar,
      toggleSidebar: vi.fn(),
      sendReply,
      pickFiles,
    })
    await workbenchClient.refresh('sess-3')

    const slots = []
    let cursor = 0
    const useState = (init) => {
      const idx = cursor++
      if (!(idx in slots)) slots[idx] = typeof init === 'function' ? init() : init
      return [slots[idx], (next) => { slots[idx] = typeof next === 'function' ? next(slots[idx]) : next }]
    }
    let DockComponent
    registerWorkbenchDock({
      slots: {
        inject(_name, mount) { mount() },
        register(desc, component) {
          if (desc.name === 'conversation.input.dock') DockComponent = component
        },
      },
    }, {
      jsx: (type, props) => ({ type, ...props }),
      useEffect: () => {},
      useState,
      usePreset: () => 'moneycome-zhangjie',
      workbenchClient,
    })

    const render = () => {
      cursor = 0
      return DockComponent({ sessionId: 'sess-3', useSessions: () => {} })
    }

    const closedTree = render()
    const toggleBtn = collectButtons(closedTree).find(b => b['data-qianlai-dock-pending-toggle'] === 'true')
    expect(toggleBtn).toBeDefined()
    expect(toggleBtn.children).toBe('待确认 (2) ▾')

    // 点击「待确认 (2) ▾」在左对话弹出待确认抽屉，不拉起右侧边栏
    toggleBtn.onClick()
    expect(openSidebar).not.toHaveBeenCalled()

    const openTree = render()
    const openText = collectText(openTree)
    expect(openText).toContain('当前有 2 项待确认')
    expect(openText).toContain('11月办公场地房租缺发票与合同')
    expect(openText).toContain('尚有 2 笔银行流水待核对用途')
    // 展开态内层行动条必须占满外层容器 width: 100%（不重复扣边距缩窄），且外层锁 minWidth: 0 防窄栏溢出
    expect(openTree.style.minWidth).toBe(0)
    const innerDockBar = openTree.children[1]
    expect(innerDockBar.style.width).toBe('100%')
    expect(innerDockBar.style.margin).toBe(0)

    // 点击「让张姐逐项递给我办」直接向左侧对话发送指令并自动收起清单
    const walkBtn = collectButtons(openTree).find(b => b['data-qianlai-dock-walkthrough'] === 'true')
    expect(walkBtn).toBeDefined()
    walkBtn.onClick()
    expect(sendReply).toHaveBeenCalledWith('sess-3', expect.stringContaining('逐一弹选择卡'))
    expect(openSidebar).not.toHaveBeenCalled()

    const afterClickTree = render()
    expect(collectText(afterClickTree)).not.toContain('当前有 2 项待确认')
  })

  it('右侧停在二级子页时，左对话发起新动作自动切回主工作台首页，且同回合内手动切子页不被抢回', async () => {
    const workbenchClient = createWorkbenchClient({
      getConnection: () => ({ rpc: { call: async () => ({ ok: true, value: sampleReadySnapshot }) } }),
      openSidebar: vi.fn(),
      toggleSidebar: vi.fn(),
      sendReply: vi.fn(async () => {}),
      pickFiles: vi.fn(() => true),
    })
    await workbenchClient.refresh('sess-auto-home')

    // 1. 停在 progress 子页时，左对话触发 send-prompt 立即切回 home
    workbenchClient.setSubpage('sess-auto-home', 'progress')
    expect(workbenchClient.getState('sess-auto-home').subpage).toBe('progress')
    workbenchClient.runAction('sess-auto-home', { label: '核对流水', intent: 'send-prompt', prompt: '核对流水用途' })
    expect(workbenchClient.getState('sess-auto-home').subpage).toBe('home')

    // 2. 停在 funds 子页时，左对话进入新回合 workingStatus(active: true) 自动切回 home
    workbenchClient.setSubpage('sess-auto-home', 'funds')
    workbenchClient.setWorkingStatus('sess-auto-home', { active: true, label: '正在匹配规则并生成会计凭证…' })
    expect(workbenchClient.getState('sess-auto-home').subpage).toBe('home')

    // 3. 同一回合中（prevActive 已为 true），若用户主动切去 reports 子页查看，后续工具文案更新不得强行拉回 home
    workbenchClient.setSubpage('sess-auto-home', 'reports')
    workbenchClient.setWorkingStatus('sess-auto-home', { active: true, label: '正在汇总科目余额明细…' })
    expect(workbenchClient.getState('sess-auto-home').subpage).toBe('reports')

    // 4. 回合结束后再发起下一轮对话，再次自动切回 home
    workbenchClient.setWorkingStatus('sess-auto-home', null)
    workbenchClient.setWorkingStatus('sess-auto-home', { active: true, label: '张姐正在处理您的对话安排…' })
    expect(workbenchClient.getState('sess-auto-home').subpage).toBe('home')
  })

  it('顶部待办为核对流水（secondarySubpage=funds）时仍展示左对话「待确认 (N)」，空账期同步展示左对话「新手任务」抽屉', async () => {
    const openSidebar = vi.fn()
    const sendReply = vi.fn(async () => {})
    const pickFiles = vi.fn(() => true)
    const snapFundsAndEmpty = {
      accepted: true,
      ready: true,
      activePeriod: '2026-11',
      pill: { text: '11月账 · 待处理 1 项', tone: 'attention' },
      dock: {
        kind: 'unexplained_transaction',
        label: '核对流水',
        summary: '2026-11 还有 3 笔银行流水待核对用途。',
        primaryAction: { label: '开始核对', intent: 'send-prompt', prompt: '核对 2026-11 未关联银行流水' },
        secondarySubpage: 'funds',
        secondaryLabel: '看资金对账',
      },
      sankey: { mode: 'empty' },
      practice: {
        completedIds: ['sankey'],
        completedCount: 1,
        totalCount: 6,
        dailyCompletedCount: 0,
        dailyTotalCount: 5,
        allDone: false,
      },
      subpages: {
        progress: {
          exceptions: [
            {
              id: 'unexplained',
              title: '尚有 3 笔银行流水待核对用途',
              detail: '例如 2026-11-05 92,920.00 元。',
              actionLabel: '逐笔核对流水',
              intent: 'send-prompt',
              prompt: '核对 2026-11 未关联银行流水',
            },
          ],
          items: [],
        },
      },
    }
    const workbenchClient = createWorkbenchClient({
      getConnection: () => ({ rpc: { call: async () => ({ ok: true, value: snapFundsAndEmpty }) } }),
      openSidebar,
      toggleSidebar: vi.fn(),
      sendReply,
      pickFiles,
    })
    await workbenchClient.refresh('sess-funds-dock')

    const slots = []
    let cursor = 0
    const useState = (init) => {
      const idx = cursor++
      if (!(idx in slots)) slots[idx] = typeof init === 'function' ? init() : init
      return [slots[idx], (next) => { slots[idx] = typeof next === 'function' ? next(slots[idx]) : next }]
    }
    let DockComponent
    registerWorkbenchDock({
      slots: {
        inject(_name, mount) { mount() },
        register(desc, component) {
          if (desc.name === 'conversation.input.dock') DockComponent = component
        },
      },
    }, {
      jsx: (type, props) => ({ type, ...props }),
      useEffect: () => {},
      useState,
      usePreset: () => 'moneycome-zhangjie',
      workbenchClient,
    })

    const render = () => {
      cursor = 0
      return DockComponent({ sessionId: 'sess-funds-dock', useSessions: () => {} })
    }

    const closedTree = render()
    const pendingBtn = collectButtons(closedTree).find(b => b['data-qianlai-dock-pending-toggle'] === 'true')
    expect(pendingBtn).toBeDefined()
    expect(pendingBtn.children).toBe('待确认 (1) ▾')
    expect(collectText(closedTree)).not.toContain('看资金对账')

    // 点「待确认 (1) ▾」在左对话弹出清单，不踢去右侧工作台
    pendingBtn.onClick()
    expect(openSidebar).not.toHaveBeenCalled()
    expect(collectText(render())).toContain('尚有 3 笔银行流水待核对用途')

    // 空账期左对话直接提供「新手任务 (1/6) ▾」抽屉入口，点选任一项直接喂进左对话
    const practiceBtn = collectButtons(render()).find(b => b['data-qianlai-dock-practice-toggle'] === 'true')
    expect(practiceBtn).toBeDefined()
    expect(practiceBtn.children).toBe('新手任务 (1/6) ▾')
    practiceBtn.onClick()
    const practiceOpenTree = render()
    expect(collectText(practiceOpenTree)).toContain('点一下直接体验')
    const invoiceItem = collectButtons(practiceOpenTree).find(b => b['data-qianlai-dock-practice-item'] === 'invoice')
    expect(invoiceItem).toBeDefined()
    invoiceItem.onClick()
    expect(sendReply).toHaveBeenCalledWith('sess-funds-dock', expect.stringContaining('新手演练'))
  })
})
