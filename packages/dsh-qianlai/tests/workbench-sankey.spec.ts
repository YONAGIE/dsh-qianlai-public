import { afterEach, describe, expect, it, vi } from 'vitest'

import { computeSankeyGeometry, createWorkbenchSankeyComponent } from '../client/workbench-sankey.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
import { loadPack } from '../src/pack.js'
import { BookStore } from '../src/store.js'
import { buildWorkbenchSankey } from '../src/workbench-sankey.js'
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

function post(store: BookStore, input: Parameters<typeof recordEntry>[2]) {
  const res = recordEntry(store, pack, input, NOW)
  expect(res).toMatchObject({ accepted: true })
}

function alloc(key: 'delivery' | 'admin', amount: string) {
  return {
    allocation_delivery: key === 'delivery' ? amount : '0.00',
    allocation_admin: key === 'admin' ? amount : '0.00',
    allocation_selling: '0.00',
    allocation_production: '0.00',
    allocation_research: '0.00',
    allocation_development: '0.00',
    allocation_construction: '0.00',
  }
}

function populateFullFiveColBook(store: BookStore) {
  // 多条真实收入（6001 主营业务收入按真实业务凭证展开 + 6051 硬件配套销售）
  post(store, {
    date: '2026-11-05',
    summary: '技术开发服务',
    eventKind: 'sale_service',
    facts: { 'settlement.method': 'bank' },
    amounts: { invoice_total: '92920.00', invoice_net: '92000.00', invoice_tax: '920.00' },
  })
  post(store, {
    date: '2026-11-11',
    summary: '企业咨询顾问服务',
    eventKind: 'sale_service',
    facts: { 'settlement.method': 'bank' },
    amounts: { invoice_total: '42420.00', invoice_net: '42000.00', invoice_tax: '420.00' },
  })
  post(store, {
    date: '2026-11-16',
    summary: '智能终端配套销售',
    eventKind: 'sale_hardware',
    facts: { 'settlement.method': 'bank' },
    amounts: { invoice_total: '16160.00', invoice_net: '16000.00', invoice_tax: '160.00' },
  })
  // 直接业务成本（6401 交付分摊：研发外包 + 云算力采购）
  post(store, {
    date: '2026-11-12',
    summary: '研发外包服务',
    eventKind: 'purchase_service',
    facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
    amounts: { ...alloc('delivery', '24000.00'), invoice_total: '24000.00' },
  })
  post(store, {
    date: '2026-11-14',
    summary: '云算力集群采购',
    eventKind: 'purchase_service',
    facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
    amounts: { ...alloc('delivery', '12000.00'), invoice_total: '12000.00' },
  })
  // 期间费用（工资、社保、房租、水电、差旅、招待）
  post(store, {
    date: '2026-11-15',
    summary: '11月管理岗工资计提',
    eventKind: 'closing.payroll_accrual',
    facts: { 'recognition.period': '2026-11' },
    amounts: { payroll_gross_delivery: '0.00', payroll_gross_admin: '36000.00', payroll_gross_selling: '0.00', payroll_gross: '36000.00' },
  })
  post(store, {
    date: '2026-11-15',
    summary: '11月单位社保计提',
    eventKind: 'closing.social_accrual',
    facts: { 'recognition.period': '2026-11' },
    amounts: { ...alloc('admin', '9000.00'), payroll_company_social: '9000.00' },
  })
  post(store, {
    date: '2026-11-08',
    summary: '11月办公场地房租',
    eventKind: 'rent',
    facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
    amounts: { ...alloc('admin', '12000.00'), invoice_total: '12000.00' },
  })
  post(store, {
    date: '2026-11-10',
    summary: '11月办公水电物业费',
    eventKind: 'utility',
    facts: { 'settlement.method': 'bank' },
    amounts: { invoice_total: '2200.00' },
  })
  post(store, {
    date: '2026-11-19',
    summary: '华东客户拜访差旅',
    eventKind: 'travel',
    facts: { 'settlement.method': 'bank' },
    amounts: { invoice_total: '3200.00' },
  })
  post(store, {
    date: '2026-11-22',
    summary: '商务客户招待餐费',
    eventKind: 'meal',
    facts: { 'settlement.method': 'bank', 'meal.purpose': 'client_entertainment' },
    amounts: { invoice_total: '1800.00' },
  })
  // 税金及附加 + 企业所得税
  post(store, {
    date: '2026-11-30',
    summary: '11月城建税计提',
    eventKind: 'closing.tax_accrual.urban_maintenance',
    facts: { 'recognition.period': '2026-11' },
    amounts: { current_period_accrual: '600.00' },
  })
  post(store, {
    date: '2026-11-30',
    summary: '11月企业所得税预提',
    eventKind: 'closing.tax_accrual.cit',
    facts: { 'recognition.period': '2026-11' },
    amounts: { current_period_accrual: '2400.00' },
  })
}

function collectText(node: unknown): string {
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  if (node && typeof node === 'object') {
    const props = (node as { props?: { children?: unknown } }).props
    return collectText(props?.children)
  }
  return String(node ?? '')
}

function collectNodes(node: unknown, predicate: (n: Record<string, unknown>) => boolean, out: Record<string, unknown>[] = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, predicate, out)
  } else if (node && typeof node === 'object') {
    const rec = node as Record<string, unknown>
    if (predicate(rec)) out.push(rec)
    collectNodes((rec.props as { children?: unknown } | undefined)?.children, predicate, out)
  }
  return out
}

describe('一体工作台 · 100% 真账驱动浅白流光桑基图（零模拟假数据）', () => {
  it('当期无任何损益凭证时返回诚实空态，绝不塞入任何假示例数字', () => {
    const store = onboarded()
    const snap = readWorkbench(store, pack, NOW, '2026-11')
    expect(snap.ready).toBe(true)
    expect(snap.sankey?.mode).toBe('empty')
    expect(snap.sankey?.nodes).toHaveLength(0)
    expect(snap.sankey?.links).toHaveLength(0)
    expect(snap.sankey?.baseTotalCents).toBe(0)
  })

  it('仅有收入、尚未录支出时自动进入半边容错态，不报错', () => {
    const store = onboarded()
    post(store, {
      date: '2026-11-12',
      summary: '技术服务费',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '50500.00', invoice_net: '50000.00', invoice_tax: '500.00' },
    })
    const model = buildWorkbenchSankey(store, pack, '2026-11')
    expect(model.mode).toBe('partial')
    expect(model.nodes.some(n => n.dashed && n.id === 'wait_cost')).toBe(true)
  })

  it('真实账本具备收入+直接成本+期间费用+税费时，自动按真实利润表展开完整 5 列流光桑基图且零交叉、全列守恒', () => {
    const store = onboarded()
    populateFullFiveColBook(store)
    const model = buildWorkbenchSankey(store, pack, '2026-11')

    expect(model.mode).toBe('profit')
    expect(model.colTitles).toEqual(['收入来源', '总营收', '毛利与成本', '利润与费用', '最终去向'])
    expect(model.baseTotalCents).toBe(15_000_000)

    // 校验每一列守恒：Col 0 收入合计 === 总营收 === 毛利+直接成本 === Col 4 终局合计
    const sumCol = (c: number) => model.nodes.filter(n => n.col === c).reduce((s, n) => s + n.valueCents, 0)
    expect(sumCol(0)).toBe(15_000_000)
    expect(sumCol(1)).toBe(15_000_000)
    expect(sumCol(2)).toBe(15_000_000)
    expect(sumCol(3)).toBe(11_400_000) // 营业利润 49,800 + 期间费用 64,200 = 毛利润 114,000
    expect(sumCol(4)).toBe(15_000_000)

    const netNode = model.nodes.find(n => n.id === 'net_profit')!
    expect(netNode.accent).toBe(true)
    expect(netNode.valueCents).toBe(4_680_000)

    // 几何零交叉断言：期间费用（含下方标签）整体位于直接业务成本上方
    const geom = computeSankeyGeometry(model)
    const periodNode = geom.nodeMap.get('period_expense')!
    const directNode = geom.nodeMap.get('direct_cost')!
    expect(periodNode.y + periodNode.h + 40).toBeLessThan(directNode.y)
  })

  it('无直接成本但有多项期间费用的轻资产服务企业，自动展开为 4 列「利润与费用」分叉结构', () => {
    const store = onboarded()
    post(store, {
      date: '2026-11-12',
      summary: '咨询服务回款',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '101000.00', invoice_net: '100000.00', invoice_tax: '1000.00' },
    })
    post(store, {
      date: '2026-11-15',
      summary: '管理岗工资计提',
      eventKind: 'closing.payroll_accrual',
      facts: { 'recognition.period': '2026-11' },
      amounts: { payroll_gross_delivery: '0.00', payroll_gross_admin: '30000.00', payroll_gross_selling: '0.00', payroll_gross: '30000.00' },
    })
    post(store, {
      date: '2026-11-18',
      summary: '办公用品采购',
      eventKind: 'office_supply',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '5000.00' },
    })
    const model = buildWorkbenchSankey(store, pack, '2026-11')
    expect(model.mode).toBe('profit')
    expect(model.colTitles).toEqual(['收入来源', '总营收', '利润与费用', '最终去向'])
    expect(model.nodes.find(n => n.id === 'net_profit')?.valueCents).toBe(6_500_000)
  })

  it('支出大于收入时进入亏损态，左侧自动补齐虚线经营亏损缺口并保持左右守恒', () => {
    const store = onboarded()
    post(store, {
      date: '2026-11-10',
      summary: '零散咨询收入',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '3030.00', invoice_net: '3000.00', invoice_tax: '30.00' },
    })
    post(store, {
      date: '2026-11-18',
      summary: '办公采购支出',
      eventKind: 'office_supply',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '15000.00' },
    })
    const model = buildWorkbenchSankey(store, pack, '2026-11')
    expect(model.mode).toBe('loss')
    const gapNode = model.nodes.find(n => n.id === 'loss_gap')
    expect(gapNode?.dashed).toBe(true)
    expect(gapNode?.valueCents).toBe(1_200_000)
    const col0Sum = model.nodes.filter(n => n.col === 0).reduce((s, n) => s + n.valueCents, 0)
    const pool = model.nodes.find(n => n.id === 'expense_pool')!
    expect(col0Sum).toBe(pool.valueCents)
  })

  it('WorkbenchSankeyCard 空态呈现纯净无假数字上传引导，真账态点击节点直连张姐测算', () => {
    const jsx = (type: unknown, props: Record<string, unknown>, key?: string | number) => ({ type, props, key })
    const useState = <S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void] => [
      typeof initial === 'function' ? (initial as () => S)() : initial,
      vi.fn(),
    ]
    const Card = createWorkbenchSankeyComponent({ jsx, useState })

    // 1. 空账态：无任何示例假数据、无冗余工具栏按钮，提供上传材料 CTA
    const emptyStore = onboarded()
    const emptyModel = buildWorkbenchSankey(emptyStore, pack, '2026-11')
    const onPickFiles = vi.fn()
    const onAskEmpty = vi.fn()
    const emptyTree = Card({ model: emptyModel, onAskNode: onAskEmpty, onPickFiles })
    const emptyTxt = collectText(emptyTree)
    expect(emptyTxt).toContain('还没有已入账的收入与支出')
    expect(emptyTxt).not.toContain('示例')
    expect(emptyTxt).not.toContain('150,000')
    expect(emptyTxt).not.toContain('导出 PNG')
    const uploadBtns = collectNodes(emptyTree, n => n.type === 'button' && (n.props as { children?: unknown })?.children === '上传本月材料')
    expect(uploadBtns).toHaveLength(1)
    ;(uploadBtns[0]!.props as { onClick?: () => void }).onClick?.()
    expect(onPickFiles).toHaveBeenCalledTimes(1)

    // 2. 真实 5 列盈利态：点击「净利润」节点直连张姐测算真实账务
    const realStore = onboarded()
    populateFullFiveColBook(realStore)
    const realModel = buildWorkbenchSankey(realStore, pack, '2026-11')
    const onAskReal = vi.fn()
    const realTree = Card({ model: realModel, onAskNode: onAskReal })
    const realNetNodes = collectNodes(realTree, n => (n.props as Record<string, unknown> | undefined)?.['data-qianlai-sankey-node'] === 'net_profit')
    expect(realNetNodes).toHaveLength(1)
    ;(realNetNodes[0]!.props as { onClick?: () => void }).onClick?.()
    expect(onAskReal).toHaveBeenCalledWith(expect.stringContaining('¥46,800'), '净利润')
  })
})
