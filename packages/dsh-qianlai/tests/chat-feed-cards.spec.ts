import { describe, expect, it, vi } from 'vitest'

import { closingActionDefinition, registerClosingActionChat } from '../client/closing-action-chat.js'
import { formatMoney } from '../client/brand-v11.js'
import { formatCurrency } from '../client/shared/utils.js'
import { registerStatementClaimChat, statementClaimDefinition } from '../client/statement-claim-chat.js'
import { registerTaxFilingChat, taxFilingChatDefinition } from '../client/tax-filing-chat.js'
import { computeWorkbenchDelta } from '../client/workbench-delta.js'
import type { ClientContext, ClientSessionEvent, WorkbenchSnapshot } from '../client/rpc-contracts.js'

const toolText = (event: ClientSessionEvent) => {
  const parts = event.data?.message?.content
  return Array.isArray(parts) ? parts[0]?.text : undefined
}

function runProjection(
  def: {
    match: Record<string, (e: ClientSessionEvent) => { id: string; role: string } | null>
    start: () => unknown
    update: (ctx: { state: unknown }, arg: { event: ClientSessionEvent }) => unknown
    buildViewNode: (arg: { key: string; id: string; state: unknown; start: { location: unknown } }) => unknown
  },
  events: readonly ClientSessionEvent[],
) {
  let state = def.start()
  for (const ev of events) {
    const matcher = def.match[ev.type]
    if (!matcher || !matcher(ev)) continue
    state = def.update({ state }, { event: ev })
  }
  return def.buildViewNode({ key: 'k', id: '1', state, start: { location: 'turn-1' } }) as { data: unknown } | null
}

function renderTree(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(renderTree)
  if (!node || typeof node !== 'object') return node
  const el = node as { type?: unknown; props?: Record<string, unknown> }
  if (typeof el.type === 'function') return renderTree((el.type as (p: Record<string, unknown>) => unknown)(el.props || {}))
  return { ...el, props: el.props ? { ...el.props, children: renderTree(el.props.children) } : {} }
}

function collectButtons(node: unknown, list: { type: string; props: Record<string, unknown> }[] = []) {
  if (Array.isArray(node)) for (const item of node) collectButtons(item, list)
  else if (node && typeof node === 'object') {
    const el = node as { type?: unknown; props?: Record<string, unknown> }
    if (el.type === 'button') list.push(el as { type: string; props: Record<string, unknown> })
    collectButtons(el.props?.children, list)
  }
  return list
}

function collectText(node: unknown): string {
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  if (node && typeof node === 'object') {
    const el = node as { props?: Record<string, unknown> }
    return collectText(el.props?.children)
  }
  return String(node ?? '')
}

function makeSlotHost() {
  let capturedComponent: ((props: Record<string, unknown>) => unknown) | null = null
  const ctx: ClientContext = {
    inject(_deps, cb) {
      cb({
        effect() {},
        uiConversation: { events: { register() {}, entries: () => [] } },
      })
    },
    slots: {
      inject(_name, cb) { cb() },
      register(_desc, comp) {
        capturedComponent = comp as (props: Record<string, unknown>) => unknown
      },
    },
  }
  return { ctx, getComponent: () => capturedComponent! }
}

describe('左对话喂饭三张核心卡片 + 右工作台实时变化 Diff 脉冲', () => {
  it('1. 不明银行流水一键认领卡：点击用途立即锁态并带精确 lineId 发进对话', () => {
    const def = statementClaimDefinition(toolText)
    const node = runProjection(def as never, [
      { type: 'turn/start', seq: 1, data: { turn: 1 } },
      { type: 'tool/call', seq: 2, data: { turn: 1, name: 'moneycome_import_statement', callId: 'c1', arguments: '{}' } },
      {
        type: 'tool/result',
        seq: 3,
        data: {
          turn: 1,
          message: {
            source: { kind: 'tool', callId: 'c1' },
            content: [{
              type: 'text',
              text: JSON.stringify({
                accepted: true,
                accountRef: '招商银行 尾号 5678',
                lines: [
                  { lineId: 101, date: '2026-11-12', amount: '-3500.00', counterparty: '设计师小周', description: '劳务费', voucherNo: null },
                  { lineId: 102, date: '2026-11-15', amount: '92920.00', counterparty: '星澜互动', voucherNo: null },
                  { lineId: 103, date: '2026-11-16', amount: '-1200.00', counterparty: '已记账项', voucherNo: 'PZ-202611-001' },
                ],
              }),
            }],
          },
        },
      },
      { type: 'turn/end', seq: 4, data: { turn: 1, reason: { kind: 'completed' } } },
    ])
    expect(node).not.toBeNull()
    expect((node!.data as { lines: unknown[] }).lines).toHaveLength(2)

    const { ctx, getComponent } = makeSlotHost()
    const sendReply = vi.fn()
    const pickFiles = vi.fn(() => true)
    const jsx = (type: unknown, props: Record<string, unknown>, key?: unknown) => ({ type, props, key })
    let stateVal: unknown = undefined
    const useState = <S,>(init: S | (() => S)): [S, (next: S | ((p: S) => S)) => void] => {
      if (stateVal === undefined) {
        stateVal = typeof init === 'function' ? (init as () => S)() : init
      }
      return [
        stateVal as S,
        next => { stateVal = typeof next === 'function' ? (next as (p: S) => S)(stateVal as S) : next },
      ]
    }
    registerStatementClaimChat(ctx, {
      jsx,
      useState,
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: toolText,
      panelSectionStyle: {},
      sendReply,
      pickFiles,
    })

    const Comp = getComponent()
    const tree1 = renderTree(Comp({ node, sessionId: 's1', useSessions: () => {} }))
    const txt1 = collectText(tree1)
    expect(txt1).toContain('银行流水待认领（2 笔）')
    expect(txt1).toContain('设计师小周')
    expect(txt1).toContain('按次纳税个人')

    // 点击「缺票支出（待补票）」发送含精确 lineId #101 的指令并锁态
    const btn = collectButtons(tree1).find(b => b.props['data-qianlai-claim-choice'] === '101:expense_missing_invoice')!
    ;(btn.props.onClick as () => void)()
    expect(sendReply).toHaveBeenCalledWith('s1', expect.stringContaining('#101'))
    expect(sendReply).toHaveBeenCalledWith('s1', expect.stringContaining('设计师小周'))

    const tree2 = renderTree(Comp({ node, sessionId: 's1', useSessions: () => {} }))
    const lockedBtn = collectButtons(tree2).find(b => b.props['data-qianlai-claim-choice'] === '101:expense_missing_invoice')!
    expect(lockedBtn.props.disabled).toBe(true)
    expect(collectText(lockedBtn)).toContain('✓ 已交张姐')
  })

  it('2. 报税期作战卡：在对话内展示入口纠偏、参考底稿、本月不用管与一键上传回执/只读沙箱', async () => {
    const def = taxFilingChatDefinition(toolText)
    const node = runProjection(def as never, [
      { type: 'turn/start', seq: 1, data: { turn: 2 } },
      { type: 'tool/call', seq: 2, data: { turn: 2, name: 'moneycome_tax_work', callId: 't1', arguments: '{"action":"filing-brief"}' } },
      {
        type: 'tool/result',
        seq: 3,
        data: {
          turn: 2,
          message: {
            source: { kind: 'tool', callId: 't1' },
            content: [{
              type: 'text',
              text: JSON.stringify({
                accepted: true,
                filingMonthLabel: '2026年12月征期',
                company: '北京初趣科技有限公司',
                actionItems: [{
                  taxKind: 'payroll-withholding',
                  title: '工资个人所得税',
                  periodKey: '2026-11',
                  cadence: 'monthly',
                  dueDate: '2026-12-15',
                  daysLeft: 5,
                  urgency: 'due-soon',
                  urgencyLabel: '距截止还有 5 天',
                  filingReadiness: 'ready-draft',
                  readinessLabel: '底稿已就绪',
                  readinessDetail: '2 人共 ¥36,000.00',
                  portalName: '自然人电子税务局（扣缴端 · 电脑软件）',
                  portalHint: '非手机电子税务局 App',
                  draftFigures: [{ label: '应发工资总额', value: '¥36,000.00' }],
                  warnings: [],
                  steps: ['打开电脑端扣缴端', '核对并报送', '上传成功截图消警'],
                }],
                exemptItems: [{ taxKind: 'vat', title: '增值税及附加（按季）', reason: '12 月非季报窗口', nextDueDate: '2027-01-15' }],
                filedItems: [],
                sandboxCheck: { supported: true, province: '北京市', city: '北京市', regionLabel: '北京电子税务局', reason: '支持' },
                complianceNotice: '钱来张姐绝不静默代报或自动扣款。',
              }),
            }],
          },
        },
      },
      { type: 'turn/end', seq: 4, data: { turn: 2, reason: { kind: 'completed' } } },
    ])
    expect(node).not.toBeNull()

    const { ctx, getComponent } = makeSlotHost()
    const pickFiles = vi.fn(() => true)
    const openReportsSubpage = vi.fn()
    const onStartTaxFilingCheck = vi.fn()
    const jsx = (type: unknown, props: Record<string, unknown>, key?: unknown) => ({ type, props, key })
    const useState = <S,>(init: S | (() => S)): [S, (next: S | ((p: S) => S)) => void] => [
      typeof init === 'function' ? (init as () => S)() : init,
      vi.fn(),
    ]
    registerTaxFilingChat(ctx, {
      jsx,
      useState,
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: toolText,
      panelSectionStyle: {},
      pickFiles,
      openReportsSubpage,
      onStartTaxFilingCheck,
    })

    const tree = renderTree(getComponent()({ node, sessionId: 's2', useSessions: () => {} }))
    const txt = collectText(tree)
    expect(txt).toContain('2026年12月征期 · 报税作战卡')
    expect(txt).toContain('自然人电子税务局（扣缴端 · 电脑软件）')
    expect(txt).toContain('¥36,000.00')
    expect(txt).toContain('本月不用管')
    expect(txt).toContain('绝不静默代报')

    const btns = collectButtons(tree)
    ;(btns.find(b => b.props['data-qianlai-tax-chat-upload-receipt'])!.props.onClick as () => void)()
    expect(pickFiles).toHaveBeenCalledWith('s2')

    await (btns.find(b => b.props['data-qianlai-tax-chat-sandbox'])!.props.onClick as () => Promise<void>)()
    expect(onStartTaxFilingCheck).toHaveBeenCalledWith('s2', {
      province: '北京市',
      city: '北京市',
      companyName: '北京初趣科技有限公司',
    })
  })

  it('3. 月末结账体检卡：可结账态一键生成报表/锁月；卡点态自动喂出对应一键清理按钮', () => {
    const def = closingActionDefinition(toolText)
    const readyNode = runProjection(def as never, [
      { type: 'turn/start', seq: 1, data: { turn: 3 } },
      { type: 'tool/call', seq: 2, data: { turn: 3, name: 'moneycome_closing_check', callId: 'cl1', arguments: '{"periodKey":"2026-11"}' } },
      {
        type: 'tool/result',
        seq: 3,
        data: {
          turn: 3,
          message: {
            source: { kind: 'tool', callId: 'cl1' },
            content: [{
              type: 'text',
              text: JSON.stringify({
                accepted: true,
                periodKey: '2026-11',
                locked: false,
                canClose: true,
                checks: [
                  { check: '银行流水这个月每一天都交齐了', passed: true, blockers: [] },
                  { check: '每张凭证借贷平衡', passed: true, blockers: [] },
                ],
              }),
            }],
          },
        },
      },
      { type: 'turn/end', seq: 4, data: { turn: 3, reason: { kind: 'completed' } } },
    ])
    expect(readyNode).not.toBeNull()

    const blockedNode = runProjection(def as never, [
      { type: 'turn/start', seq: 1, data: { turn: 4 } },
      { type: 'tool/call', seq: 2, data: { turn: 4, name: 'moneycome_closing_check', callId: 'cl2', arguments: '{"periodKey":"2026-11"}' } },
      {
        type: 'tool/result',
        seq: 3,
        data: {
          turn: 4,
          message: {
            source: { kind: 'tool', callId: 'cl2' },
            content: [{
              type: 'text',
              text: JSON.stringify({
                accepted: true,
                periodKey: '2026-11',
                locked: false,
                canClose: false,
                checks: [
                  { check: '每笔流水都说清了是什么钱、记了账', passed: false, blockers: [{ kind: 'unexplained_transaction', lineId: 101 }] },
                  { check: '月末该做的计提、结转都做了', passed: false, blockers: [{ kind: 'closing_item_pending', itemId: 'closing.payroll_accrual', itemName: '工资计提' }] },
                ],
              }),
            }],
          },
        },
      },
      { type: 'turn/end', seq: 4, data: { turn: 4, reason: { kind: 'completed' } } },
    ])
    expect(blockedNode).not.toBeNull()

    const { ctx, getComponent } = makeSlotHost()
    const sendReply = vi.fn()
    const pickFiles = vi.fn(() => true)
    const jsx = (type: unknown, props: Record<string, unknown>, key?: unknown) => ({ type, props, key })
    const useState = <S,>(init: S | (() => S)): [S, (next: S | ((p: S) => S)) => void] => [
      typeof init === 'function' ? (init as () => S)() : init,
      vi.fn(),
    ]
    registerClosingActionChat(ctx, {
      jsx,
      useState,
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: toolText,
      panelSectionStyle: {},
      sendReply,
      pickFiles,
    })

    const readyTree = renderTree(getComponent()({ node: readyNode, sessionId: 's3', useSessions: () => {} }))
    const lockBtn = collectButtons(readyTree).find(b => b.props['data-qianlai-closing-lock'])!
    ;(lockBtn.props.onClick as () => void)()
    expect(sendReply).toHaveBeenCalledWith('s3', expect.stringContaining('moneycome_close_period'))

    const blockedTree = renderTree(getComponent()({ node: blockedNode, sessionId: 's3', useSessions: () => {} }))
    const unexpBtn = collectButtons(blockedTree).find(b => b.props['data-qianlai-closing-fix'] === 'fix-unexplained')!
    ;(unexpBtn.props.onClick as () => void)()
    expect(sendReply).toHaveBeenCalledWith('s3', expect.stringContaining('moneycome_unrecorded_statement_lines'))
  })

  it('4. 右侧工作台实时变化 Diff 计算：同账期真变动生成精准增量 chips，切期或首次加载不误报', () => {
    const base = {
      accepted: true,
      ready: true,
      businessDate: '2026-12-10',
      company: { name: '杭州云岫数字科技有限公司' },
      activePeriod: '2026-11',
      hero: { completedSteps: 2, totalSteps: 6 },
      sankey: { mode: 'empty' },
      practice: { completedCount: 1 },
      subpages: {
        progress: { exceptions: [{ id: 'e1' }, { id: 'e2' }], items: [], hiddenNotes: [] },
        funds: { totalBalance: '120000.00', accounts: [], recentLines: [] },
        reports: { periodKey: '2026-11', stale: false, profitSummary: null, financialVersions: [], ledgerVersions: [], taxItems: [] },
        archive: { count: 2, files: [] },
      },
    } as unknown as WorkbenchSnapshot

    // 首次加载不触发误报
    expect(computeWorkbenchDelta(null, base)).toBeNull()
    // 切账期不触发误报
    expect(computeWorkbenchDelta(base, { ...base, activePeriod: '2026-12' })).toBeNull()

    // 同一账期完成入账、消警、出表、归档 -> 精准产出所有变动 chips 与高亮 keys
    const after = {
      ...base,
      hero: { completedSteps: 5, totalSteps: 6 },
      sankey: { mode: 'profit' },
      practice: { completedCount: 3 },
      subpages: {
        progress: { exceptions: [], items: [], hiddenNotes: [] },
        funds: { totalBalance: '216300.00', accounts: [], recentLines: [] },
        reports: {
          periodKey: '2026-11',
          stale: false,
          profitSummary: { revenue: '150000.00', expense: '103200.00', profit: '46800.00' },
          financialVersions: [{ id: 'r1', version: 1, fileName: '2026-11.xlsx', createdAt: '2026-12-10', latest: true, stale: false }],
          ledgerVersions: [],
          taxItems: [{ title: '工资个税', period: '2026-11', dueDate: '2026-12-15', status: 'filed', statusText: '已报', note: '' }],
        },
        archive: { count: 4, files: [] },
      },
    } as unknown as WorkbenchSnapshot

    const delta = computeWorkbenchDelta(base, after, 7)
    expect(delta).not.toBeNull()
    expect(delta!.summary).toContain('本月进度 2/6 → 5/6')
    expect(delta!.chips.some(c => c.includes('待确认项已清空'))).toBe(true)
    expect(delta!.chips.some(c => c.includes('¥216,300.00'))).toBe(true)
    expect(delta!.chips.some(c => c.includes('¥46,800.00'))).toBe(true)
    expect(delta!.changedKeys).toEqual(expect.arrayContaining(['progress', 'funds', 'sankey', 'reports', 'archive', 'practice']))

    // 仅有收入凭证（partial）时不误称「净利」，如实提示已录收入与待补支出
    const incomeOnlyAfter = {
      ...base,
      sankey: { mode: 'partial' },
      subpages: {
        ...base.subpages,
        reports: {
          ...base.subpages.reports,
          profitSummary: { revenue: '92000.00', expense: '0.00', profit: '92000.00' },
        },
      },
    } as unknown as WorkbenchSnapshot
    const incDelta = computeWorkbenchDelta(base, incomeOnlyAfter, 8)
    expect(incDelta).not.toBeNull()
    expect(incDelta!.chips.some(c => c.includes('已录收入 ¥92,000.00') && !c.includes('净利'))).toBe(true)
  })

  it('5. 审计回归：金额格式化绝不出 ¥-xxx；流水卡同轮前置提问不误吞、多账户合并、发送失败回滚；结账卡多按钮互不解锁且样本账不出锁月', async () => {
    // 5a. 负金额规范化（正负号永远在 ¥ 前）
    expect(formatCurrency('-12500.00')).toBe('-¥12,500.00')
    expect(formatCurrency('¥-12500.00')).toBe('-¥12,500.00')
    expect(formatCurrency(Number.NaN)).toBe('—')
    expect(formatMoney('¥-12500.00')).toBe('-¥12,500.00')

    // 5b. 银行流水认领卡：同轮先 ask_user_question 后导两份对账单（第二份 0 笔待认领）不吞卡、不清空第一份
    const claimDef = statementClaimDefinition(toolText)
    const mergedNode = runProjection(claimDef as never, [
      { type: 'turn/start', seq: 1, data: { turn: 9 } },
      { type: 'tool/call', seq: 2, data: { turn: 9, name: 'ask_user_question', callId: 'q1', arguments: '{}' } },
      { type: 'tool/call', seq: 3, data: { turn: 9, name: 'moneycome_import_statement', callId: 'imp1', arguments: '{}' } },
      {
        type: 'tool/result',
        seq: 4,
        data: {
          turn: 9,
          message: {
            source: { kind: 'tool', toolCallId: 'imp1' },
            content: [{
              type: 'text',
              text: JSON.stringify({
                accepted: true,
                accountRef: '招行 5678',
                lines: [{ lineId: 201, date: '2026-11-12', amount: '-3500.00', counterparty: '设计师小周', voucherNo: null }],
              }),
            }],
          },
        },
      },
      { type: 'tool/call', seq: 5, data: { turn: 9, name: 'moneycome_import_statement', callId: 'imp2', arguments: '{}' } },
      {
        type: 'tool/result',
        seq: 6,
        data: {
          turn: 9,
          message: {
            source: { kind: 'tool', callId: 'imp2' },
            content: [{
              type: 'text',
              text: JSON.stringify({
                accepted: true,
                accountRef: '建行 1234',
                lines: [{ lineId: 202, date: '2026-11-15', amount: '-500.00', counterparty: '物业费', voucherNo: 'PZ-202611-009' }],
              }),
            }],
          },
        },
      },
      { type: 'turn/end', seq: 7, data: { turn: 9, reason: { kind: 'completed' } } },
    ])
    expect(mergedNode).not.toBeNull()
    expect((mergedNode!.data as { lines: { lineId: number }[] }).lines.map(l => l.lineId)).toEqual([201])

    // 5c. 流水认领卡 sendReply 拒绝时回滚锁态且展示错误，pickFiles=false 给出兜底提示
    const { ctx: cCtx, getComponent: getClaimComp } = makeSlotHost()
    const failingSend = vi.fn(async () => { throw new Error('对话正忙') })
    const deniedPick = vi.fn(() => false)
    const jsx = (type: unknown, props: Record<string, unknown>, key?: unknown) => ({ type, props, key })
    let claimState: unknown = undefined
    const claimUseState = <S,>(init: S | (() => S)): [S, (next: S | ((p: S) => S)) => void] => {
      if (claimState === undefined) claimState = typeof init === 'function' ? (init as () => S)() : init
      return [claimState as S, next => { claimState = typeof next === 'function' ? (next as (p: S) => S)(claimState as S) : next }]
    }
    registerStatementClaimChat(cCtx, {
      jsx,
      useState: claimUseState,
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: toolText,
      panelSectionStyle: {},
      sendReply: failingSend,
      pickFiles: deniedPick,
    })
    const treeClaim1 = renderTree(getClaimComp()({ node: mergedNode, sessionId: 's9', useSessions: () => {} }))
    const choiceBtn = collectButtons(treeClaim1).find(b => b.props['data-qianlai-claim-choice'] === '201:expense_missing_invoice')!
    await (choiceBtn.props.onClick as () => Promise<void>)()
    const treeClaimAfterFail = renderTree(getClaimComp()({ node: mergedNode, sessionId: 's9', useSessions: () => {} }))
    const retryBtn = collectButtons(treeClaimAfterFail).find(b => b.props['data-qianlai-claim-choice'] === '201:expense_missing_invoice')!
    expect(retryBtn.props.disabled).toBe(false)
    expect(collectText(treeClaimAfterFail)).toContain('对话正忙')

    const uploadBtn = collectButtons(treeClaimAfterFail).find(b => b.props['data-qianlai-claim-upload'])!
    ;(uploadBtn.props.onClick as () => void)()
    const treeClaimPickFallback = renderTree(getClaimComp()({ node: mergedNode, sessionId: 's9', useSessions: () => {} }))
    expect(collectText(treeClaimPickFallback)).toContain('拖入左侧输入框')

    // 5d. 结账体检卡：点击「生成报表」不会解锁已点的「确认结账锁月」；样本账隐藏锁月按钮
    const closeDef = closingActionDefinition(toolText)
    const makeReadyCloseNode = (isSampleBook: boolean) => runProjection(closeDef as never, [
      { type: 'turn/start', seq: 1, data: { turn: 10 } },
      { type: 'tool/call', seq: 2, data: { turn: 10, name: 'moneycome_closing_check', callId: 'c10', arguments: '{}' } },
      {
        type: 'tool/result',
        seq: 3,
        data: {
          turn: 10,
          message: {
            source: { kind: 'tool', callId: 'c10' },
            content: [{
              type: 'text',
              text: JSON.stringify({
                accepted: true,
                periodKey: '2026-11',
                locked: false,
                canClose: true,
                isSampleBook,
                checks: [{ check: '每张凭证借贷平衡', passed: true, blockers: [] }],
              }),
            }],
          },
        },
      },
      { type: 'turn/end', seq: 4, data: { turn: 10, reason: { kind: 'completed' } } },
    ])
    const { ctx: clCtx, getComponent: getCloseComp } = makeSlotHost()
    let closeState: unknown = undefined
    const closeUseState = <S,>(init: S | (() => S)): [S, (next: S | ((p: S) => S)) => void] => {
      if (closeState === undefined) closeState = typeof init === 'function' ? (init as () => S)() : init
      return [closeState as S, next => { closeState = typeof next === 'function' ? (next as (p: S) => S)(closeState as S) : next }]
    }
    registerClosingActionChat(clCtx, {
      jsx,
      useState: closeUseState,
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: toolText,
      panelSectionStyle: {},
      sendReply: vi.fn(),
      pickFiles: vi.fn(() => true),
    })
    const formalCloseNode = makeReadyCloseNode(false)
    const ct1 = renderTree(getCloseComp()({ node: formalCloseNode, sessionId: 's10', useSessions: () => {} }))
    await (collectButtons(ct1).find(b => b.props['data-qianlai-closing-lock'])!.props.onClick as () => Promise<void>)()
    const ct2 = renderTree(getCloseComp()({ node: formalCloseNode, sessionId: 's10', useSessions: () => {} }))
    await (collectButtons(ct2).find(b => b.props['data-qianlai-closing-report'])!.props.onClick as () => Promise<void>)()
    const ct3 = renderTree(getCloseComp()({ node: formalCloseNode, sessionId: 's10', useSessions: () => {} }))
    expect(collectButtons(ct3).find(b => b.props['data-qianlai-closing-lock'])!.props.disabled).toBe(true)
    expect(collectButtons(ct3).find(b => b.props['data-qianlai-closing-report'])!.props.disabled).toBe(true)

    const sampleTree = renderTree(getCloseComp()({ node: makeReadyCloseNode(true), sessionId: 's11', useSessions: () => {} }))
    expect(collectButtons(sampleTree).find(b => b.props['data-qianlai-closing-lock'])).toBeUndefined()

    // 5e. 报税作战卡：reason 已包含截止日期时不重复拼接「（下次截止 xxx）」；流水卡支持「其他用途 ▾」展开次要按钮
    const { ctx: taxCtx, getComponent: getTaxComp } = makeSlotHost()
    registerTaxFilingChat(taxCtx, {
      jsx,
      useState: <S,>(init: S | (() => S)): [S, (next: S | ((p: S) => S)) => void] => [
        typeof init === 'function' ? (init as () => S)() : init,
        vi.fn(),
      ],
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: toolText,
      panelSectionStyle: {},
      pickFiles: vi.fn(() => true),
      openReportsSubpage: vi.fn(),
    })
    const taxTreeDupCheck = renderTree(getTaxComp()({
      node: {
        id: 'dup-1',
        data: {
          brief: {
            accepted: true,
            filingMonthLabel: '2026年12月征期',
            company: '杭州云岫数字科技有限公司',
            actionItems: [],
            exemptItems: [{
              taxKind: 'vat',
              title: '增值税及附加（按季）',
              reason: '12 月无需申报，下次报 2026-Q4（截止 2027-01-15）。',
              nextDueDate: '2027-01-15',
            }],
            filedItems: [],
            otherObligations: [],
            sandboxCheck: { supported: false, reason: '' },
            complianceNotice: '钱来张姐绝不静默代报。',
          },
        },
      },
      sessionId: 's12',
      useSessions: () => {},
    }))
    const taxDupTxt = collectText(taxTreeDupCheck)
    expect(taxDupTxt.match(/2027-01-15/g)?.length).toBe(1)

    // 流水卡默认展示前 3 个高频按钮 + 「其他用途 ▾」，点击后展开剩余按钮
    let expandState: unknown = undefined
    const expandUseState = <S,>(init: S | (() => S)): [S, (next: S | ((p: S) => S)) => void] => {
      if (expandState === undefined) expandState = typeof init === 'function' ? (init as () => S)() : init
      return [expandState as S, next => { expandState = typeof next === 'function' ? (next as (p: S) => S)(expandState as S) : next }]
    }
    const { ctx: expCtx, getComponent: getExpComp } = makeSlotHost()
    registerStatementClaimChat(expCtx, {
      jsx,
      useState: expandUseState,
      usePreset: () => 'moneycome-zhangjie',
      toolResultText: toolText,
      panelSectionStyle: {},
      sendReply: vi.fn(),
      pickFiles: vi.fn(() => true),
    })
    const claimFolded = renderTree(getExpComp()({ node: mergedNode, sessionId: 's13', useSessions: () => {} }))
    const moreBtn = collectButtons(claimFolded).find(b => b.props['data-qianlai-claim-more'] === '201')
    expect(moreBtn).toBeDefined()
    expect(collectButtons(claimFolded).find(b => b.props['data-qianlai-claim-choice'] === '201:already_posted')).toBeUndefined()
    ;(moreBtn!.props.onClick as () => void)()
    const claimExpanded = renderTree(getExpComp()({ node: mergedNode, sessionId: 's13', useSessions: () => {} }))
    expect(collectButtons(claimExpanded).find(b => b.props['data-qianlai-claim-choice'] === '201:already_posted')).toBeDefined()
  })
})
