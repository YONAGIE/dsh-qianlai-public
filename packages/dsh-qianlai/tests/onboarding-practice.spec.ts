import { afterEach, describe, expect, it, vi } from 'vitest'

import { createOnboardingGuideCard, GUIDE_PROSE_PRESETS } from '../client/onboarding-guide-card.js'
import {
  createOnboardingPracticeLauncher,
  DAILY_PRACTICE_LAUNCH_TASKS,
} from '../client/onboarding-practice-launcher.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
import { checkInvoice } from '../src/invoices.js'
import { completeOnboardingPracticeTask, readOnboardingPractice } from '../src/onboarding-practice.js'
import { loadPack } from '../src/pack.js'
import { BookStore } from '../src/store.js'
import type { RpcConnection } from '../src/wechat/control.js'
import { registerWorkbench } from '../src/workbench-rpc.js'
import { readWorkbench } from '../src/workbench.js'

const pack = loadPack()
const NOW = new Date('2026-12-04T02:00:00Z')
const stores: BookStore[] = []

afterEach(() => {
  for (const store of stores.splice(0)) store.close()
})

const baseEnterprise = {
  companyName: '杭州云岫数字科技有限公司',
  taxId: '91330106MA2K880099',
  establishedOn: '2025-01-08',
  province: '浙江省',
  city: '杭州市',
  taxpayerIdentity: 'small-scale',
  taxStatus: '正常',
  taxAuthority: '国家税务总局杭州市西湖区税务局',
  incomeMethod: '查账征收',
  accountingSystem: '小企业会计准则',
  business: ['none'],
  bankStatus: 'none',
  accounts: [],
}

function onboarded(payroll: 'scheduled' | 'none' = 'scheduled') {
  const store = new BookStore(':memory:')
  stores.push(store)
  const wizard = new CompanyOnboarding(store, () => NOW)
  const s1 = wizard.save(1, 0, baseEnterprise)
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, { history: 'new', lastMonth: '', startMonth: '2026-11' })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, payroll === 'none'
    ? { payroll: 'none', social: 'none' }
    : { payroll: 'scheduled', payday: 15, social: 'all' })
  if (!s3.accepted) throw Error(s3.message)
  const done = wizard.confirm(s3.revision, false)
  if (!done.accepted) throw Error(done.message)
  return store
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

describe('新手演练 X/6（左对话直驱投喂 + 真活自动点亮 + 零正式账本污染）', () => {
  it('SQLite 持久化记录显式演练（不写凭证/流水），且完成真实业务后自动点亮对应项', async () => {
    const store = onboarded('scheduled')
    expect(readOnboardingPractice(store)).toMatchObject({
      completedCount: 0,
      totalCount: 6,
      dailyCompletedCount: 0,
      dailyTotalCount: 5,
      allDone: false,
    })

    // 通过 qianlai/workbench RPC 标记完成单项，且拒绝非法 taskId
    let handler!: Parameters<RpcConnection['fetch']['register']>[0]['fetch']
    const connection: RpcConnection = { fetch: { register(route) { handler = route.fetch; return async () => {} } } }
    const sessions = {
      async inspect(id: string) {
        return { meta: { agentPreset: id === 'zhangjie-desktop' ? 'moneycome-zhangjie' : 'default' }, events: [] }
      },
    }
    registerWorkbench(connection, store, pack, sessions, () => NOW)

    const badResp = await handler(new Request('http://local/api/qianlai/workbench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'p-bad',
        method: 'qianlai/workbench',
        payload: { action: 'practice-complete', sessionId: 'zhangjie-desktop', taskId: 'hack' },
      }),
    }))
    const badBody = await badResp.json() as { result: { value: { accepted: boolean; code: string } } }
    expect(badBody.result.value).toMatchObject({ accepted: false, code: 'PRACTICE_TASK_INVALID' })

    const okResp = await handler(new Request('http://local/api/qianlai/workbench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'p-ok',
        method: 'qianlai/workbench',
        payload: { action: 'practice-complete', sessionId: 'zhangjie-desktop', taskId: 'vat' },
      }),
    }))
    const okBody = await okResp.json() as { result: { value: { accepted: boolean; practice: { completedCount: number } } } }
    expect(okBody.result.value.accepted).toBe(true)
    expect(okBody.result.value.practice.completedCount).toBe(1)

    // 幂等重复记录不重复计数，且零污染正式凭证/流水
    completeOnboardingPracticeTask(store, 'vat', NOW)
    expect(readOnboardingPractice(store).completedCount).toBe(1)
    expect(store.vouchers({ periodKey: '2026-11' })).toHaveLength(0)
    expect(store.hasStatementLines()).toBe(false)

    // 真活自动点亮：核对过一张真发票 + 记了一笔真凭证 -> invoice 与 sankey 自动变已完成
    checkInvoice(store, {
      invoiceNumber: '26332000002611000099',
      issueDate: '2026-11-05',
      sellerName: '杭州云岫数字科技有限公司',
      sellerTaxId: '91330106MA2K880099',
      buyerName: '星澜互动有限公司',
      amountExclTax: '10000.00',
      taxAmount: '100.00',
      totalInclTax: '10100.00',
      taxRate: '1%',
    }, NOW)
    const posted = recordEntry(store, pack, {
      date: '2026-11-05',
      summary: '技术服务收入',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '10100.00', invoice_net: '10000.00', invoice_tax: '100.00' },
    }, NOW)
    expect(posted).toMatchObject({ accepted: true })

    const snap = readWorkbench(store, pack, NOW, '2026-11')
    expect(snap.practice?.completedIds).toContain('sankey')
    expect(snap.practice?.completedIds).toContain('invoice')
    expect(snap.practice?.completedIds).toContain('vat')
    expect(snap.practice?.completedCount).toBe(3)

    // 暂不发薪的企业自动免除 payroll 演练项
    const noPayStore = onboarded('none')
    const noPaySnap = readWorkbench(noPayStore, pack, NOW, '2026-11')
    expect(noPaySnap.practice?.completedIds).toContain('payroll')

    // 只要用户上传过任意真实业务原件（哪怕尚未正式记账、0 凭证），新手引导立即自动退场
    const uploadedStore = onboarded('scheduled')
    expect(readOnboardingPractice(uploadedStore)).toMatchObject({ hasRealBusinessData: false, guideDismissed: false })
    uploadedStore.saveWorkMaterial('fp-real-bank-11', '2026年11月对公银行流水.xlsx', 'read', null)
    expect(readOnboardingPractice(uploadedStore)).toMatchObject({
      hasRealVouchers: false,
      hasRealBusinessData: true,
      guideDismissed: true,
    })
  })

  it('OnboardingPracticeLauncher 不套娃假聊天弹窗，点击直接将示范指令或文件上传送入左侧原生对话且无游戏化词', () => {
    expect(DAILY_PRACTICE_LAUNCH_TASKS).toHaveLength(5)
    const jsx = (type: unknown, props: Record<string, unknown>, key?: unknown) => ({ type, props, key })
    const Launcher = createOnboardingPracticeLauncher({ jsx })
    const onClose = vi.fn()
    const onCompleteTask = vi.fn()
    const onOpenSankeySample = vi.fn()
    const onFeedChatAction = vi.fn()

    const tree = renderTree(Launcher({
      open: true,
      practice: {
        completedIds: ['sankey'],
        completedCount: 1,
        totalCount: 6,
        dailyCompletedCount: 0,
        dailyTotalCount: 5,
        allDone: false,
        sankeySkipped: false,
        guideDismissed: false,
      },
      onClose,
      onCompleteTask,
      onOpenSankeySample,
      onFeedChatAction,
    }))
    const text = collectText(tree)
    expect(text).toContain('新手演练 · 点一下交由左对话张姐带您走一遍')
    // 面板内不再重复渲染顶栏已有的 X/6 徽标与冗余「收起」按钮
    expect(text).not.toContain('1 / 6')
    expect(text).not.toMatch(/玩一玩|试玩|重玩|闯关|通关/)

    const btns = collectButtons(tree)
    expect(btns.find(b => b.props['data-qianlai-practice-close'])).toBeUndefined()
    // 点击第 2 项「在对话里演练 ›」直接投喂到左侧原生对话，附带【新手演练·示范（不写入正式账本）】边界
    const vatDemoBtn = btns.find(b => b.props['data-qianlai-practice-feed-demo'] === 'vat')!
    ;(vatDemoBtn.props.onClick as () => void)()
    expect(onCompleteTask).toHaveBeenCalledWith('vat')
    expect(onClose).toHaveBeenCalled()
    expect(onFeedChatAction).toHaveBeenCalledWith(expect.objectContaining({
      intent: 'send-prompt',
      prompt: expect.stringContaining('【新手演练·示范（不写入正式账本）】'),
    }))

    // 点击「传真发票」直接拉起原生文件选择器
    const realInvBtn = btns.find(b => b.props['data-qianlai-practice-feed-real'] === 'invoice')!
    ;(realInvBtn.props.onClick as () => void)()
    expect(onFeedChatAction).toHaveBeenCalledWith(expect.objectContaining({ intent: 'pick-files' }))

    // 点击桑基图行打开右侧独立演示沙盘
    const sankeyBtn = btns.find(b => b.props['data-qianlai-practice-open-sankey'])!
    ;(sankeyBtn.props.onClick as () => void)()
    expect(onOpenSankeySample).toHaveBeenCalled()
  })

  it('建档后左对话分步引导卡：支持在左对话内口述 + Tab 填示例直推右侧桑基图，且单步跳过与整卡跳过均持久化落盘', async () => {
    const store = onboarded('scheduled')
    let handler!: Parameters<RpcConnection['fetch']['register']>[0]['fetch']
    const connection: RpcConnection = { fetch: { register(route) { handler = route.fetch; return async () => {} } } }
    const sessions = {
      async inspect(id: string) {
        return { meta: { agentPreset: id === 'zhangjie-desktop' ? 'moneycome-zhangjie' : 'default' }, events: [] }
      },
    }
    registerWorkbench(connection, store, pack, sessions, () => NOW)

    // 1. RPC 跳过步骤 1 与永久跳过引导均持久化落盘且零污染凭证
    const skipResp = await handler(new Request('http://local/api/qianlai/workbench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'p-skip',
        method: 'qianlai/workbench',
        payload: { action: 'practice-skip-sankey', sessionId: 'zhangjie-desktop' },
      }),
    }))
    const skipBody = await skipResp.json() as { result: { value: { accepted: boolean; practice: { sankeySkipped: boolean; guideDismissed: boolean } } } }
    expect(skipBody.result.value).toMatchObject({ accepted: true, practice: { sankeySkipped: true, guideDismissed: false } })

    const dismissResp = await handler(new Request('http://local/api/qianlai/workbench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'p-dismiss',
        method: 'qianlai/workbench',
        payload: { action: 'practice-dismiss-guide', sessionId: 'zhangjie-desktop' },
      }),
    }))
    const dismissBody = await dismissResp.json() as { result: { value: { accepted: boolean; practice: { guideDismissed: boolean } } } }
    expect(dismissBody.result.value).toMatchObject({ accepted: true, practice: { guideDismissed: true } })
    expect(readOnboardingPractice(store)).toMatchObject({ sankeySkipped: true, guideDismissed: true })
    expect(store.vouchers({ periodKey: '2026-11' })).toHaveLength(0)

    // 2. OnboardingGuideCard 步骤 1 内嵌口述输入框：按 Tab 自动填入示例，按 Enter 直推右侧草稿
    const states: unknown[] = []
    let cursor = 0
    const useState = <S,>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void] => {
      const idx = cursor++
      if (!(idx in states)) states[idx] = typeof initial === 'function' ? (initial as () => S)() : initial
      return [
        states[idx] as S,
        (next) => { states[idx] = typeof next === 'function' ? (next as (p: S) => S)(states[idx] as S) : next },
      ]
    }
    const jsx = (type: unknown, props: Record<string, unknown>, key?: string | number) => ({ type, props, key })
    const GuideCard = createOnboardingGuideCard({ jsx, useState })
    const onLaunchSankeyDraft = vi.fn()
    const basePractice = {
      completedIds: [] as const,
      completedCount: 0,
      totalCount: 6 as const,
      dailyCompletedCount: 0,
      dailyTotalCount: 5 as const,
      allDone: false,
      sankeySkipped: false,
      guideDismissed: false,
    }
    const render = () => {
      cursor = 0
      return renderTree(GuideCard({
        practice: basePractice,
        onTrySankeySample: vi.fn(),
        onLaunchSankeyDraft,
        onSkipSankey: vi.fn(),
        onPickDailyTask: vi.fn(),
        onDismissGuide: vi.fn(),
      }))
    }

    // 2. OnboardingGuideCard 步骤 1 直接露出沙盘体验口述框（无冗余折叠按钮），支持点「填入体验示例」或按 Tab 同效填入并 Enter 出图
    const tree1 = render()
    const btns1 = collectButtons(tree1)
    expect(btns1.find(b => b.props['data-qianlai-guide-sankey-sample'])).toBeUndefined()
    expect(btns1.find(b => b.props['data-qianlai-guide-sankey-prose-toggle'])).toBeUndefined()
    expect(collectText(tree1)).toContain('体验')

    const findInput = (node: unknown): { props: Record<string, unknown> } | undefined => {
      if (Array.isArray(node)) {
        for (const item of node) {
          const hit = findInput(item)
          if (hit) return hit
        }
        return undefined
      }
      if (node && typeof node === 'object') {
        const el = node as { props?: Record<string, unknown> }
        if (el.props?.['data-qianlai-guide-prose-input'] === 'true') return el as { props: Record<string, unknown> }
        return findInput(el.props?.children)
      }
      return undefined
    }

    // 点「填入体验示例 · Tab」按钮直接填入第 1 条示例
    const fillBtn = btns1.find(b => b.props['data-qianlai-guide-tab-fill'] === 'true')!
    expect(collectText(fillBtn)).toContain('填入体验示例')
    ;(fillBtn.props.onClick as () => void)()
    const inputAfterClick = findInput(render())!
    expect(inputAfterClick.props.value).toBe(GUIDE_PROSE_PRESETS[0])

    // 再按 Tab 轮换第 2 条示例，按 Enter 直推右侧草稿
    const preventTab = vi.fn()
    ;(inputAfterClick.props.onKeyDown as (ev: Partial<KeyboardEvent>) => void)({
      key: 'Tab', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault: preventTab,
    })
    expect(preventTab).toHaveBeenCalledTimes(1)
    const input2 = findInput(render())!
    expect(input2.props.value).toBe(GUIDE_PROSE_PRESETS[1])

    const preventEnter = vi.fn()
    ;(input2.props.onKeyDown as (ev: Partial<KeyboardEvent>) => void)({
      key: 'Enter', preventDefault: preventEnter,
    })
    expect(preventEnter).toHaveBeenCalledTimes(1)
    expect(onLaunchSankeyDraft).toHaveBeenCalledWith(expect.objectContaining({
      documentClass: 'informal_draft',
      items: expect.arrayContaining([
        expect.objectContaining({ category: 'revenue', amountCents: 26_000_000 }),
      ]),
    }))
  })
})
