import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  calculatePracticeVatDemo,
  createOnboardingPracticeModal,
  DAILY_PRACTICE_TASKS,
} from '../client/onboarding-practice-modal.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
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

function onboarded() {
  const store = new BookStore(':memory:')
  stores.push(store)
  const wizard = new CompanyOnboarding(store, () => NOW)
  const s1 = wizard.save(1, 0, baseEnterprise)
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, { history: 'new', lastMonth: '', startMonth: '2026-11' })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, { payroll: 'scheduled', payday: 15, social: 'all' })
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

describe('t17 合并升级 1221 V2：新手演练 X/6 持久化、零污染双通道弹窗与 30 万测算', () => {
  it('SQLite 持久化记录 6 项演练进度（不写入任何凭证/发票/流水），真账入账后自动点亮 sankey', async () => {
    const store = onboarded()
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
        payload: { action: 'practice-complete', sessionId: 'zhangjie-desktop', taskId: 'invoice' },
      }),
    }))
    const okBody = await okResp.json() as { result: { value: { accepted: boolean; practice: { completedCount: number; dailyCompletedCount: number } } } }
    expect(okBody.result.value.accepted).toBe(true)
    expect(okBody.result.value.practice.completedCount).toBe(1)
    expect(okBody.result.value.practice.dailyCompletedCount).toBe(1)

    // 幂等重复记录不重复计数，且不污染正式凭证与流水
    completeOnboardingPracticeTask(store, 'invoice', NOW)
    expect(readOnboardingPractice(store).completedCount).toBe(1)
    expect(store.vouchers({ periodKey: '2026-11' })).toHaveLength(0)
    expect(store.hasStatementLines()).toBe(false)

    // 一旦正式账本有了真凭证，WorkbenchSnapshot.practice 自动计入 sankey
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
    expect(snap.practice?.completedCount).toBe(2)
  })

  it('增值税 30 万免征线演练计算器严格区分安全区间、临近高风险、正好 30 万临界与超线全额计税', () => {
    const safe = calculatePracticeVatDemo('18.6万')
    expect(safe.salesYuan).toBe(186_000)
    expect(safe.exempt).toBe(true)
    expect(safe.atEdge).toBe(false)
    expect(safe.totalTaxYuan).toBe(0)

    const approaching = calculatePracticeVatDemo('26.8万')
    expect(approaching.exempt).toBe(true)
    expect(approaching.atEdge).toBe(true)
    expect(approaching.statusLabel).toContain('高风险预警')

    const exact = calculatePracticeVatDemo('30万')
    expect(exact.exempt).toBe(true)
    expect(exact.statusLabel).toContain('正好 30 万临界点')
    expect(exact.detailNote).toContain('≤ 30 万（含本数）')

    const over = calculatePracticeVatDemo('34.5万')
    expect(over.exempt).toBe(false)
    expect(over.vatYuan).toBe(3450)
    expect(over.surchargeYuan).toBe(207)
    expect(over.totalTaxYuan).toBe(3657)
  })

  it('OnboardingPracticeModal 覆盖 5 项双通道演练、折叠摘要、一次性锁灰、1000 元个人按次限定且无游戏化词', () => {
    expect(DAILY_PRACTICE_TASKS).toHaveLength(5)
    const jsx = (type: unknown, props: Record<string, unknown>, key?: unknown) => ({ type, props, key })
    const slots: unknown[] = []
    let cursor = 0
    const useState = <S,>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void] => {
      const idx = cursor++
      if (!(idx in slots)) slots[idx] = typeof initial === 'function' ? (initial as () => S)() : initial
      const setState = (next: S | ((prev: S) => S)) => {
        slots[idx] = typeof next === 'function' ? (next as (prev: S) => S)(slots[idx] as S) : next
      }
      return [slots[idx] as S, setState]
    }

    const Modal = createOnboardingPracticeModal({ jsx, useState })
    const onClose = vi.fn()
    const onCompleteTask = vi.fn()
    const onOpenSankeySample = vi.fn()
    const onTriggerRealAction = vi.fn()

    let completed: ('sankey' | 'invoice' | 'vat' | 'report' | 'payroll' | 'missing')[] = []
    const render = () => {
      cursor = 0
      return renderTree(Modal({
        open: true,
        practice: {
          completedIds: completed,
          completedCount: completed.length,
          totalCount: 6,
          dailyCompletedCount: completed.filter(x => x !== 'sankey').length,
          dailyTotalCount: 5,
          allDone: completed.length === 6,
        },
        onClose,
        onCompleteTask: id => {
          onCompleteTask(id)
          if (!completed.includes(id)) completed = [...completed, id]
        },
        onOpenSankeySample,
        onTriggerRealAction,
      }))
    }

    // 1. 初始页：无游戏化词汇，点击「发一张示范办公采购发票」弹出折叠思考摘要 + 确认按钮
    const t1 = render()
    const txt1 = collectText(t1)
    expect(txt1).toContain('上传发票 · 自动识别')
    expect(txt1).not.toMatch(/玩一玩|试玩|重玩|闯关|通关/)
    const officeBtn = collectButtons(t1).find(b => b.props['data-qianlai-practice-demo'] === 'invoice-office')!
    ;(officeBtn.props.onClick as () => void)()

    const t2 = render()
    const txt2 = collectText(t2)
    expect(txt2).toContain('已完成发票要素识别与费用归类')
    expect(txt2).toContain('¥8,900.00')

    // 点击确认按钮后即刻落 completed 并锁定为「✓ 已体验」禁用态
    const confirmBtn = collectButtons(t2).find(b => b.props['data-qianlai-practice-confirm'] === 'invoice')!
    ;(confirmBtn.props.onClick as () => void)()
    expect(onCompleteTask).toHaveBeenCalledWith('invoice')

    const t3 = render()
    const lockedBtn = collectButtons(t3).find(b => b.props['data-qianlai-practice-confirm'] === 'invoice')!
    expect(lockedBtn.props.disabled).toBe(true)
    expect(collectText(lockedBtn)).toContain('✓ 已体验')

    // 2. 切到第 5 项「缺票账目」：含 1,000 元个人按次限定 + 点击用途后整组锁灰
    const missingNav = collectButtons(t3).find(b => b.props['data-qianlai-practice-nav'] === 'missing')!
    ;(missingNav.props.onClick as () => void)()
    const t4 = render()
    const missingDemoBtn = collectButtons(t4).find(b => b.props['data-qianlai-practice-demo'] === 'missing-3500')!
    ;(missingDemoBtn.props.onClick as () => void)()
    const t5 = render()
    expect(collectText(t5)).toContain('按次纳税个人')
    expect(collectText(t5)).toContain('对方为企业时无论金额大小均须取得合规发票')

    const choiceBtn = collectButtons(t5).find(b => b.props['data-qianlai-missing-choice'] === 'outsource')!
    ;(choiceBtn.props.onClick as () => void)()
    expect(onCompleteTask).toHaveBeenCalledWith('missing')

    const t6 = render()
    const allChoices = collectButtons(t6).filter(b => b.props['data-qianlai-missing-choice'])
    expect(allChoices.every(b => b.props.disabled === true)).toBe(true)

    // 3. 点击真实通道按钮直连本机真实工具（pick-files）
    const realBtn = collectButtons(t6).find(b => b.props['data-qianlai-practice-real'] === 'missing')!
    ;(realBtn.props.onClick as () => void)()
    expect(onClose).toHaveBeenCalled()
    expect(onTriggerRealAction).toHaveBeenCalledWith(expect.objectContaining({ intent: 'pick-files' }))
  })
})
