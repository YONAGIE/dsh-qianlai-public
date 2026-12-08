import { afterEach, describe, expect, it } from 'vitest'

import { openBook } from '../src/book.js'
import { buildOnboardingBrief, dismissOnboardingBrief } from '../src/onboarding-brief.js'
import { loadPack } from '../src/pack.js'
import { BookStore } from '../src/store.js'
import type { RpcConnection } from '../src/wechat/control.js'
import { registerWorkbench } from '../src/workbench-rpc.js'
import { readWorkbench } from '../src/workbench.js'

const pack = loadPack()
const stores: BookStore[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.close()
})

function makeStore() {
  const store = new BookStore(':memory:')
  stores.push(store)
  return store
}

describe('建档后《张姐接账汇报》后端构建与 RPC', () => {
  it('按杭州有发薪企业动态构建真实接账汇报，并支持 dismiss 持久化与 workbench-rpc 调用', async () => {
    const store = makeStore()
    const now = new Date('2026-12-08T10:00:00+08:00')
    openBook(store, {
      companyName: '杭州钱来满满科技有限公司',
      taxId: '91330110MA2K888821',
      accountingStartMonth: '2026-11',
    })
    store.saveCompanyOnboarding({
      draftId: '00000000-0000-4000-8000-000000000001',
      revision: 4,
      step: 4,
      mode: 'scan',
      completedAt: '2026-12-08T09:50:00+08:00',
      enterprise: {
        companyName: '杭州钱来满满科技有限公司',
        taxId: '91330110MA2K888821',
        establishedOn: '2024-06-18',
        province: '浙江省',
        city: '杭州市',
        taxpayerIdentity: 'small-scale',
        taxStatus: '正常',
        taxAuthority: '国家税务总局杭州市余杭区税务局',
        incomeMethod: '查账征收',
        accountingSystem: '小企业会计准则',
        business: ['none'],
        bankStatus: 'provided',
        accounts: [{ id: 'a1', holder: '杭州钱来满满科技有限公司', bank: '招商银行杭州文三路支行', number: '5719000012346038', currency: 'CNY', openedOn: '' }],
      },
      accounting: { history: 'previous', lastMonth: '2026-10', startMonth: '2026-11' },
      payroll: { payroll: 'scheduled', payday: 15, social: 'all' },
    })

    const brief = buildOnboardingBrief(store, pack, now)
    expect(brief).toBeDefined()
    expect(brief?.autoShow).toBe(true)
    expect(brief?.regionLabel).toBe('浙江 · 杭州')
    expect(brief?.payrollTitle).toBe('每月 15 日发薪')
    expect(brief?.cadence.monthlyDate).toBe('15 日')
    expect(brief?.cadence.monthlyItems).toContain('申报个人所得税')
    expect(brief?.localTax.hotline).toBe('12366')
    expect(brief?.localTax.tips.some(t => t.title.includes('浙江'))).toBe(true)

    const snap = readWorkbench(store, pack, now, '2026-11')
    expect(snap.ready).toBe(true)
    expect(snap.onboardingBrief?.autoShow).toBe(true)

    // 通过 qianlai/workbench RPC 触发 dismiss-brief
    let handler: ((req: Request) => Promise<Response>) | undefined
    const conn = {
      fetch: {
        register(def: { fetch: (req: Request) => Promise<Response> }) {
          handler = def.fetch
          return () => {}
        },
      },
    } as unknown as RpcConnection
    registerWorkbench(
      conn,
      store,
      pack,
      { inspect: async () => ({ meta: { agentPreset: 'moneycome-zhangjie' }, events: [] }) },
      () => now,
    )
    expect(handler).toBeDefined()
    const res = await handler!(new Request('http://localhost/api/qianlai/workbench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'rpc-dismiss-1',
        method: 'qianlai/workbench',
        payload: { sessionId: 'sess-brief-1', action: 'dismiss-brief' },
      }),
    }))
    const body = await res.json() as { result?: { ok?: boolean; value?: { accepted?: boolean } } }
    expect(body.result?.ok).toBe(true)
    expect(body.result?.value?.accepted).toBe(true)
    expect(buildOnboardingBrief(store, pack, now)?.autoShow).toBe(false)
  })

  it('新成立且暂不发薪企业自动静默月度工资个税并匹配北京本地贴士', () => {
    const store = makeStore()
    const now = new Date('2026-12-08T10:00:00+08:00')
    openBook(store, {
      companyName: '北京星辰创意设计有限公司',
      taxId: '91110105MA01233409',
      accountingStartMonth: '2026-11',
    })
    store.saveCompanyOnboarding({
      draftId: '00000000-0000-4000-8000-000000000002',
      revision: 4,
      step: 4,
      mode: 'manual',
      completedAt: '2026-12-08T09:50:00+08:00',
      enterprise: {
        companyName: '北京星辰创意设计有限公司',
        taxId: '91110105MA01233409',
        establishedOn: '2026-10-12',
        province: '北京市',
        city: '北京市',
        taxpayerIdentity: 'small-scale',
        taxStatus: '正常',
        taxAuthority: '国家税务总局北京市朝阳区税务局',
        incomeMethod: '查账征收',
        accountingSystem: '小企业会计准则',
        business: ['none'],
        bankStatus: 'pending',
        accounts: [],
      },
      accounting: { history: 'new', lastMonth: '', startMonth: '2026-11' },
      payroll: { payroll: 'none', social: 'none' },
    })

    const brief = buildOnboardingBrief(store, pack, now)
    expect(brief?.regionLabel).toBe('北京')
    expect(brief?.payrollTitle).toBe('暂不发薪')
    expect(brief?.cadence.monthlyItems).toContain('工资个税自动静默')
    expect(brief?.localTax.tips.some(t => t.title.includes('零收入'))).toBe(true)

    const dismissed = dismissOnboardingBrief(store, now)
    expect(dismissed.accepted).toBe(true)
    expect(buildOnboardingBrief(store, pack, now)?.autoShow).toBe(false)
  })
})
