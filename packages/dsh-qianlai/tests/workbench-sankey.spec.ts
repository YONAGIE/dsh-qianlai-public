import { afterEach, describe, expect, it, vi } from 'vitest'

import { computeSankeyGeometry, createWorkbenchSankeyComponent } from '../client/workbench-sankey.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
import { loadPack } from '../src/pack.js'
import {
  buildTrialSankeyModel,
  buildTrialSeedFromFormalModel,
  DEFAULT_TRIAL_LEVERS,
  parseQuickProseTrial,
  SAMPLE_SANKEY_TRIAL,
} from '../src/sankey-trial.js'
import { extractSankeyTrial } from '../src/sankey-trial-extract.js'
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

  it('仅有收入、尚未录支出时自动进入半边容错态，虚线占位不显示假预估金额', () => {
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
    expect(model.commentary).toContain('张姐点评')
    const waitCost = model.nodes.find(n => n.id === 'wait_cost')
    expect(waitCost?.dashed).toBe(true)
    expect(waitCost?.formattedAmount).toBe('待补录')
  })

  it('仅有支出、尚未录收入时进入 partial_expense 半边容错态（左侧虚线占位收入待补，不误判为亏损）', () => {
    const store = onboarded()
    post(store, {
      date: '2026-11-08',
      summary: '11月办公场地房租',
      eventKind: 'rent',
      facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
      amounts: { ...alloc('admin', '12000.00'), invoice_total: '12000.00' },
    })
    const model = buildWorkbenchSankey(store, pack, '2026-11')
    expect(model.mode).toBe('partial_expense')
    expect(model.nodes.find(n => n.id === 'wait_rev')?.dashed).toBe(true)
    expect(model.nodes.some(n => n.id === 'loss_gap')).toBe(false)
    expect(model.commentary).toContain('租赁费')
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
    expect(model.commentary).toContain('张姐点评')
    expect(model.commentary).toContain('31.2%')
    // 凭证下钻：收入总枢与直接业务成本节点均携带真实凭证号明细
    const revHub = model.nodes.find(n => n.id === 'rev_total')!
    expect(revHub.drillItems?.length).toBeGreaterThanOrEqual(3)
    expect(revHub.drillItems?.[0]?.voucherNo).toMatch(/^PZ-202611-/)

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

  it('WorkbenchSankeyCard 空态保持只读展示、通过左对话 trialLaunch 启动独立沙盘（示例与草稿直出），真账态支持节点下钻', () => {
    const jsx = (type: unknown, props: Record<string, unknown>, key?: string | number) => ({ type, props, key })
    const makeStatefulCard = () => {
      const states: unknown[] = []
      let idx = 0
      const useState = <S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void] => {
        const slot = idx++
        if (!(slot in states)) states[slot] = typeof initial === 'function' ? (initial as () => S)() : initial
        const setState = (next: S | ((prev: S) => S)) => {
          states[slot] = typeof next === 'function' ? (next as (prev: S) => S)(states[slot] as S) : next
        }
        return [states[slot] as S, setState]
      }
      const useEffect = (effect: () => void | (() => void)) => { effect() }
      const Card = createWorkbenchSankeyComponent({ jsx, useState, useEffect })
      return (props: Parameters<typeof Card>[0]) => {
        idx = 0
        return Card(props)
      }
    }

    // 1. 空账态：右侧只做干净只读展示，不在右侧抢占试用主按钮
    const renderEmpty = makeStatefulCard()
    const emptyStore = onboarded()
    const emptyModel = buildWorkbenchSankey(emptyStore, pack, '2026-11')
    const onPickFiles = vi.fn()
    const onAskEmpty = vi.fn()
    const emptyTree = renderEmpty({ model: emptyModel, onAskNode: onAskEmpty, onPickFiles })
    const emptyTxt = collectText(emptyTree)
    expect(emptyTxt).toContain('建档完成 · 实时看板就绪')
    expect(emptyTxt).not.toMatch(/玩一玩|试玩|闯关|通关/)
    expect(collectNodes(emptyTree, n => Boolean((n.props as Record<string, unknown> | undefined)?.['data-qianlai-sankey-try-sample']))).toHaveLength(0)

    // 左对话发起 trialLaunch(mode='sample')：右侧立即进入严格隔离的独立演示沙盘
    const onConsume = vi.fn()
    const onSampleStarted = vi.fn()
    renderEmpty({ model: emptyModel, onAskNode: onAskEmpty, onPickFiles, trialLaunch: { mode: 'sample', seq: 1 }, onConsumeTrialLaunch: onConsume, onSampleStarted })
    expect(onConsume).toHaveBeenCalledTimes(1)
    expect(onSampleStarted).toHaveBeenCalledTimes(1)
    const trialTree = renderEmpty({ model: emptyModel, onAskNode: onAskEmpty, onPickFiles })
    const trialTxt = collectText(trialTree)
    expect(trialTxt).toContain('独立演示沙盘')
    expect(trialTxt).not.toMatch(/玩一玩|试玩|闯关|通关/)
    expect(trialTxt).toContain('不写入正式账本')
    expect(trialTxt).toContain('+ 多招 2 人')
    // 绝不把示例误标成正规原件出现「存入公司正式账本」按钮
    expect(collectNodes(trialTree, n => Boolean((n.props as Record<string, unknown> | undefined)?.['data-qianlai-sankey-formal-bridge']))).toHaveLength(0)

    // 左对话口述生成草稿后通过 trialLaunch(mode='draft') 直推右侧实时渲染
    const quick = parseQuickProseTrial('收入 18 万，房租 1.2 万，工资 6 万')
    expect(quick.status).toBe('ok')
    renderEmpty({
      model: emptyModel,
      onAskNode: onAskEmpty,
      trialLaunch: {
        mode: 'draft',
        seq: 2,
        draft: { title: '口述 / 草稿 · 经营试算流向', sourceLabel: '口述试算', documentClass: 'informal_draft', items: quick.items },
      },
      onConsumeTrialLaunch: onConsume,
    })
    const draftTree = renderEmpty({ model: emptyModel, onAskNode: onAskEmpty })
    expect(collectText(draftTree)).toContain('¥180,000')
    expect(collectText(draftTree)).toContain('¥108,000')

    // 2. 真实 5 列盈利态：点击「净利润」节点先展开下钻抽屉，再点「让张姐深度测算 →」直连张姐测算
    const renderReal = makeStatefulCard()
    const realStore = onboarded()
    populateFullFiveColBook(realStore)
    const realModel = buildWorkbenchSankey(realStore, pack, '2026-11')
    const onAskReal = vi.fn()
    const realTree1 = renderReal({ model: realModel, onAskNode: onAskReal })
    expect(collectText(realTree1)).toContain('张姐点评')
    const realNetNodes = collectNodes(realTree1, n => (n.props as Record<string, unknown> | undefined)?.['data-qianlai-sankey-node'] === 'net_profit')
    expect(realNetNodes).toHaveLength(1)
    ;(realNetNodes[0]!.props as { onClick?: () => void }).onClick?.()
    expect(onAskReal).not.toHaveBeenCalled()

    const realTree2 = renderReal({ model: realModel, onAskNode: onAskReal })
    const askBtn = collectNodes(realTree2, n => (n.props as Record<string, unknown> | undefined)?.['data-qianlai-sankey-drill-ask'] === 'net_profit')
    expect(askBtn).toHaveLength(1)
    ;(askBtn[0]!.props as { onClick?: () => void }).onClick?.()
    expect(onAskReal).toHaveBeenCalledWith(expect.stringContaining('¥46,800'), '净利润')
  })

  it('沙盘推演、口述容错与无状态文件分类：零写入账本、存疑标黄、无关图人话接住、正规原件识别转正', async () => {
    // 1. 试玩示例 + 推演筹码（+2人成本+3万，净利润精确减少 3 万）
    const baseTrial = buildTrialSankeyModel(SAMPLE_SANKEY_TRIAL, DEFAULT_TRIAL_LEVERS)
    expect(baseTrial.mode).toBe('profit')
    expect(baseTrial.nodes.some(n => n.uncertain && n.label.includes('差旅'))).toBe(true)
    const baseNet = baseTrial.nodes.find(n => n.id === 'net_profit')!.valueCents

    const hiredTrial = buildTrialSankeyModel(SAMPLE_SANKEY_TRIAL, { ...DEFAULT_TRIAL_LEVERS, extraHeadcount: 2 })
    const hiredNet = hiredTrial.nodes.find(n => n.id === 'net_profit')!.valueCents
    expect(baseNet - hiredNet).toBe(3_000_000)

    // 2. 克隆真实正式账本进入沙盘推演
    const realStore = onboarded()
    populateFullFiveColBook(realStore)
    const realSeed = buildTrialSeedFromFormalModel(buildWorkbenchSankey(realStore, pack, '2026-11'))
    expect(realSeed?.items.length).toBeGreaterThan(4)
    expect(realSeed?.documentClass).toBe('informal_draft')

    // 3. 口述解析：先只说收入（partial），再补一句支出（自动合成完整 profit）+ 标黄存疑数字
    const revOnly = parseQuickProseTrial('本月收入 18 万，其中技术开发 12 万、咨询 6 万')
    expect(revOnly.status).toBe('ok')
    expect(revOnly.documentClass).toBe('informal_draft')
    const revOnlyModel = buildTrialSankeyModel({
      title: '试算', sourceLabel: '口述', documentClass: 'informal_draft', items: revOnly.items,
    })
    expect(revOnlyModel.mode).toBe('partial')

    const merged = parseQuickProseTrial('加一笔房租 1.2 万，工资 6 万，餐费大概 2000？', revOnly.items)
    expect(merged.status).toBe('ok')
    expect(merged.items.some(i => i.uncertain && i.amountCents === 200_000)).toBe(true)
    const fullTrialModel = buildTrialSankeyModel({
      title: '试算', sourceLabel: '口述', documentClass: 'informal_draft', items: merged.items,
    })
    expect(fullTrialModel.mode).toBe('profit')

    // 4. 无状态提取器：营业执照等无关文件人话接住；正规数电发票文本识别为 formal_compliant
    const licenseRes = await extractSankeyTrial(
      {
        sessionId: 'test-session',
        file: {
          name: '营业执照.txt',
          base64: Buffer.from('营业执照 统一社会信用代码 91330106MA2K880099 法定代表人 张三 注册资本 100万元', 'utf8').toString('base64'),
        },
      },
      undefined,
      {},
      new AbortController().signal,
    )
    expect(licenseRes).toMatchObject({ accepted: true, status: 'irrelevant' })

    const formalRes = await extractSankeyTrial(
      {
        sessionId: 'test-session',
        file: {
          name: '2026-11_销项发票汇总.txt',
          base64: Buffer.from('电子发票（数电票）发票号码 26332000002611000001 技术开发服务收入 价税合计 92000元', 'utf8').toString('base64'),
        },
      },
      undefined,
      {},
      new AbortController().signal,
    )
    expect(formalRes).toMatchObject({ accepted: true, status: 'ok', documentClass: 'formal_compliant' })
  })

  it('口述试算输入框支持按 Tab 自动填入并循环示例，已自输内容时不劫持 Tab，且所有内置示例均可本地直出图', async () => {
    const store = onboarded()
    const emptyModel = buildWorkbenchSankey(store, pack, '2026-11')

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
    const useEffect = (effect: () => void | (() => void)) => { effect() }
    const jsx = (type: unknown, props: Record<string, unknown>, key?: string | number) => ({ type, props, key })
    const WorkbenchSankeyCard = createWorkbenchSankeyComponent({ jsx, useState, useEffect })
    const render = (trialLaunch: { readonly mode: 'sample' | 'input'; readonly seq: number } | null = null) => {
      cursor = 0
      return WorkbenchSankeyCard({ model: emptyModel, onAskNode: vi.fn(), trialLaunch })
    }

    // 通过 trialLaunch(mode='input') 打开口述输入框
    render({ mode: 'input', seq: 1 })

    const findInput = (tree: unknown) =>
      collectNodes(tree, n => (n.props as Record<string, unknown> | undefined)?.['data-qianlai-sankey-prose-input'] === true)[0]!

    // 1. 空输入框按 Tab 填入第 1 条示例并阻止默认焦点跳出
    const tree1 = render()
    const input1 = findInput(tree1)
    expect((input1.props as { value: string }).value).toBe('')
    const prevent1 = vi.fn()
    ;(input1.props as { onKeyDown: (ev: Partial<KeyboardEvent>) => void }).onKeyDown({
      key: 'Tab', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault: prevent1,
    })
    expect(prevent1).toHaveBeenCalledTimes(1)

    const tree2 = render()
    const firstPreset = (findInput(tree2).props as { value: string }).value
    expect(firstPreset).toBe('收入 18 万，房租 1.2 万，工资 6 万')
    expect(parseQuickProseTrial(firstPreset).status).toBe('ok')

    // 2. 再按 Tab 循环切换到第 2 条示例，同样可直接本地出图
    const prevent2 = vi.fn()
    ;(findInput(tree2).props as { onKeyDown: (ev: Partial<KeyboardEvent>) => void }).onKeyDown({
      key: 'Tab', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault: prevent2,
    })
    expect(prevent2).toHaveBeenCalledTimes(1)
    const tree3 = render()
    const secondPreset = (findInput(tree3).props as { value: string }).value
    expect(secondPreset).not.toBe(firstPreset)
    expect(parseQuickProseTrial(secondPreset).status).toBe('ok')

    // 3. 点击右侧「Tab 换一条」按钮切到第 3 条示例，同样可本地直出图
    const tabBtn = collectNodes(tree3, n => (n.props as Record<string, unknown> | undefined)?.['data-qianlai-sankey-tab-fill'] === true)[0]!
    ;(tabBtn.props as { onClick: () => void }).onClick()
    const tree4 = render()
    const thirdPreset = (findInput(tree4).props as { value: string }).value
    expect(thirdPreset).not.toBe(secondPreset)
    expect(parseQuickProseTrial(thirdPreset).status).toBe('ok')

    // 4. 用户自己改写内容后按 Tab 不应劫持焦点
    ;(findInput(tree4).props as { onChange: (ev: { target: { value: string } }) => void }).onChange({
      target: { value: '收入 10 万，房租 8000' },
    })
    const tree5 = render()
    const preventCustom = vi.fn()
    ;(findInput(tree5).props as { onKeyDown: (ev: Partial<KeyboardEvent>) => void }).onKeyDown({
      key: 'Tab', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault: preventCustom,
    })
    expect(preventCustom).not.toHaveBeenCalled()
    expect((findInput(render()).props as { value: string }).value).toBe('收入 10 万，房租 8000')

    // 5. 按 Enter 提交生成自定义试算草稿后，再打开输入框按 Tab 自动切为增量微调示例
    const preventEnter = vi.fn()
    ;(findInput(tree5).props as { onKeyDown: (ev: Partial<KeyboardEvent>) => void }).onKeyDown({
      key: 'Enter', preventDefault: preventEnter,
    })
    expect(preventEnter).toHaveBeenCalledTimes(1)

    const treeAfterSubmit = render()
    const reopenBtn = collectNodes(treeAfterSubmit, n => (n.props as Record<string, unknown> | undefined)?.['data-qianlai-lever'] === 'add')[0]!
    ;(reopenBtn.props as { onClick: () => void }).onClick()

    const treeFollowUp = render()
    const preventFollow = vi.fn()
    ;(findInput(treeFollowUp).props as { onKeyDown: (ev: Partial<KeyboardEvent>) => void }).onKeyDown({
      key: 'Tab', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault: preventFollow,
    })
    expect(preventFollow).toHaveBeenCalledTimes(1)
    const followPreset = (findInput(render()).props as { value: string }).value
    expect(followPreset).toContain('加一笔')
  })

  it('高屏纵向分栏下桑基图按画布高度自适应舒展（消除上下留白），且收到 exit 信号立即退出演示沙盘', () => {
    const sampleModel = buildTrialSankeyModel(SAMPLE_SANKEY_TRIAL, DEFAULT_TRIAL_LEVERS)
    const compact = computeSankeyGeometry(sampleModel, 1120, 500)
    const tall = computeSankeyGeometry(sampleModel, 1000, 800)

    const compactSpan = Math.max(...compact.nodes.map(n => n.y + n.h)) - Math.min(...compact.nodes.map(n => n.y))
    const tallSpan = Math.max(...tall.nodes.map(n => n.y + n.h)) - Math.min(...tall.nodes.map(n => n.y))
    expect(tallSpan).toBeGreaterThan(compactSpan + 200)
    expect(Math.max(...tall.nodes.map(n => n.y + n.h))).toBeGreaterThan(700)

    const store = onboarded()
    const emptyModel = buildWorkbenchSankey(store, pack, '2026-11')
    const stateSlots: unknown[] = []
    const refSlots: Array<{ current: unknown }> = []
    let sIdx = 0
    let rIdx = 0
    let pendingEffects: Array<() => void> = []
    const WorkbenchSankeyCard = createWorkbenchSankeyComponent({
      jsx: (type, props, key) => ({ type, props, key }),
      useState: <S,>(initial: S | (() => S)) => {
        const idx = sIdx++
        if (!(idx in stateSlots)) stateSlots[idx] = typeof initial === 'function' ? (initial as () => S)() : initial
        return [
          stateSlots[idx] as S,
          (next: S | ((prev: S) => S)) => {
            stateSlots[idx] = typeof next === 'function' ? (next as (prev: S) => S)(stateSlots[idx] as S) : next
          },
        ]
      },
      useRef: <T,>(initial: T) => {
        const idx = rIdx++
        if (!refSlots[idx]) refSlots[idx] = { current: initial }
        return refSlots[idx] as { current: T }
      },
      useEffect: (fn) => { pendingEffects.push(fn) },
    })

    const renderWith = (trialLaunch: NonNullable<Parameters<typeof WorkbenchSankeyCard>[0]['trialLaunch']> | null) => {
      sIdx = 0
      rIdx = 0
      pendingEffects = []
      const tree = WorkbenchSankeyCard({ model: emptyModel, onAskNode: vi.fn(), trialLaunch })
      for (const eff of pendingEffects) eff()
      return tree
    }

    renderWith({ mode: 'sample', seq: 1 })
    const inSample = renderWith(null) as { props: Record<string, unknown> }
    expect(inSample.props['data-qianlai-sankey-trial']).toBe('true')

    renderWith({ mode: 'exit', seq: 2 })
    const afterExit = renderWith(null) as { props: Record<string, unknown> }
    expect(afterExit.props['data-qianlai-sankey-trial']).toBe('false')
    expect(afterExit.props['data-qianlai-sankey']).toBe('empty')
  })
})
