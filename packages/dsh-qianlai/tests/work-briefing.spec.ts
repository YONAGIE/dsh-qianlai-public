import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createWorkBriefingModal } from '../client/work-briefing-modal.js'
import { setOpeningBalances } from '../src/book.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { recordEntry } from '../src/entries.js'
import { apply } from '../src/index.js'
import { loadPack } from '../src/pack.js'
import { importStatement } from '../src/statements.js'
import { BookStore } from '../src/store.js'
import type { RpcConnection } from '../src/wechat/control.js'
import { compactWechatWorkResult } from '../src/wechat/work-privacy.js'
import { readWorkBriefing, type WorkBriefingResult } from '../src/work-briefing.js'
import { registerWorkbench } from '../src/workbench-rpc.js'

const pack = loadPack()
const NOW_DEC = new Date('2026-12-04T02:00:00Z') // 2026-12-04 10:00 Asia/Shanghai (2026-W49)
const stores: BookStore[] = []
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.close()
  while (cleanups.length > 0) cleanups.pop()!()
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

function onboarded(startMonth = '2026-11', now = NOW_DEC, path = ':memory:') {
  const store = new BookStore(path)
  stores.push(store)
  const wizard = new CompanyOnboarding(store, () => now)
  const s1 = wizard.save(1, 0, baseEnterprise)
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, { history: 'new', lastMonth: '', startMonth })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, { payroll: 'scheduled', payday: 15, social: 'all' })
  if (!s3.accepted) throw Error(s3.message)
  const done = wizard.confirm(s3.revision, false)
  if (!done.accepted) throw Error(done.message)
  return store
}

function post(store: BookStore, input: Parameters<typeof recordEntry>[2], now = NOW_DEC) {
  const res = recordEntry(store, pack, input, now)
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

function populateNovBook(store: BookStore) {
  setOpeningBalances(store, pack, [
    { subjectCode: '1002', side: 'debit', amount: '120000.00' },
    { subjectCode: '4001', side: 'credit', amount: '120000.00' },
  ], NOW_DEC)

  importStatement(store, {
    accountRef: '招商银行基本户（尾号 5678）',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    printedOpeningBalance: '120000.00',
    printedClosingBalance: '216300.00',
    rows: [
      { rowNumber: 1, occurredAt: '2026-11-05', direction: '收入', amount: '92920.00', balanceAfter: '212920.00', counterpartyName: '星澜互动' },
      { rowNumber: 2, occurredAt: '2026-11-11', direction: '收入', amount: '42420.00', balanceAfter: '255340.00', counterpartyName: '明川咨询' },
      { rowNumber: 3, occurredAt: '2026-11-12', direction: '支出', amount: '24000.00', balanceAfter: '231340.00', counterpartyName: '极客匠心' },
      { rowNumber: 4, occurredAt: '2026-11-14', direction: '支出', amount: '15040.00', balanceAfter: '216300.00', counterpartyName: '阿里云与运营' },
    ],
  }, NOW_DEC)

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
    summary: '11月水电物业费',
    eventKind: 'utility',
    facts: { 'settlement.method': 'bank' },
    amounts: { invoice_total: '2200.00' },
  })
  post(store, {
    date: '2026-11-19',
    summary: '华东客户差旅报销',
    eventKind: 'travel',
    facts: { 'settlement.method': 'personal_card' },
    amounts: { invoice_total: '3200.00' },
  })
  post(store, {
    date: '2026-11-22',
    summary: '商务客户招待餐费',
    eventKind: 'meal',
    facts: { 'settlement.method': 'bank', 'meal.purpose': 'client_entertainment' },
    amounts: { invoice_total: '1800.00' },
  })
  post(store, {
    date: '2026-11-30',
    summary: '11月城建税及附加计提',
    eventKind: 'closing.tax_accrual.urban_maintenance',
    facts: { 'recognition.period': '2026-11' },
    amounts: { current_period_accrual: '600.00' },
  })
  post(store, {
    date: '2026-11-30',
    summary: '11月企业所得税计提',
    eventKind: 'closing.tax_accrual.cit',
    facts: { 'recognition.period': '2026-11' },
    amounts: { current_period_accrual: '2400.00' },
  })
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

describe('t11 确定性老板工作汇报（月报 / 周报 / 工具与 RPC / 弹窗一键转发）', () => {
  it('月度汇报精确算出收支利润毛利率净利率、Top 费用无科目代码泄漏且生成 4 段纯文本 copyText', () => {
    const store = onboarded('2026-11')
    populateNovBook(store)

    const res = readWorkBriefing(store, pack, { scope: 'month', periodKey: '2026-11' }, NOW_DEC)
    expect(res.accepted).toBe(true)
    if (!res.accepted) return

    expect(res.scope).toBe('month')
    expect(res.periodKey).toBe('2026-11')
    expect(res.hasActivity).toBe(true)
    expect(res.workDone.voucherCount).toBe(13)
    expect(res.cashAndProfit.revenue).toBe('150000.00')
    expect(res.cashAndProfit.expense).toBe('103200.00')
    expect(res.cashAndProfit.profit).toBe('46800.00')
    expect(res.cashAndProfit.grossMarginText).toBe('76.0%')
    expect(res.cashAndProfit.netMarginText).toBe('31.2%')
    expect(res.cashAndProfit.bankBalanceTotal).toBe('216300.00')
    expect(res.cashAndProfit.personalAdvanceRemaining).toBe('3200.00')

    // Top 费用按金额降序且绝不裸露 4~6 位会计科目编码
    expect(res.topExpenses.length).toBeGreaterThanOrEqual(4)
    expect(res.topExpenses[0]!.amount).toBe('36000.00')
    for (const item of res.topExpenses) {
      expect(item.label).not.toMatch(/\b[1-6]\d{3,5}\b/)
    }

    // 纯文本 4 段结构 + 合规免责边界 + 无科目代码
    expect(res.copyText).toContain('一、干了啥')
    expect(res.copyText).toContain('二、钱在哪与赚多少')
    expect(res.copyText).toContain('三、主要支出 Top 明细')
    expect(res.copyText).toContain('四、还差啥')
    expect(res.copyText).toContain('¥150,000.00')
    expect(res.copyText).toContain('¥46,800.00')
    expect(res.copyText).toContain('不构成税务筹划或经营决策建议')
    expect(res.copyText).not.toMatch(/\b(6001|6401|6602|660206|1002)\b/)
  })

  it('跨月账本自动给出营收与净利环比（momComparison）', () => {
    const store = onboarded('2026-10')
    setOpeningBalances(store, pack, [], NOW_DEC)
    post(store, {
      date: '2026-10-12',
      summary: '10月咨询服务',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '101000.00', invoice_net: '100000.00', invoice_tax: '1000.00' },
    })
    post(store, {
      date: '2026-10-15',
      summary: '10月房租',
      eventKind: 'rent',
      facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
      amounts: { ...alloc('admin', '10000.00'), invoice_total: '10000.00' },
    })
    post(store, {
      date: '2026-11-12',
      summary: '11月咨询服务',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '151500.00', invoice_net: '150000.00', invoice_tax: '1500.00' },
    })
    post(store, {
      date: '2026-11-15',
      summary: '11月房租',
      eventKind: 'rent',
      facts: { 'settlement.method': 'bank', 'cost.timing': 'current' },
      amounts: { ...alloc('admin', '10000.00'), invoice_total: '10000.00' },
    })

    const res = readWorkBriefing(store, pack, { scope: 'month', periodKey: '2026-11' }, NOW_DEC)
    expect(res.accepted).toBe(true)
    if (!res.accepted) return

    expect(res.cashAndProfit.momComparison).toBeDefined()
    expect(res.cashAndProfit.momComparison?.prevPeriod).toBe('2026-10')
    expect(res.cashAndProfit.momComparison?.revenueDiffText).toContain('+¥50,000.00')
    expect(res.cashAndProfit.momComparison?.revenueDiffText).toContain('+50.0%')
    expect(res.cashAndProfit.momComparison?.profitDiffText).toContain('+¥50,000.00')
  })

  it('周度简报区分有变动自然周（算流入流出）与静默无变动周（防打扰标记 hasActivity=false）', () => {
    const store = onboarded('2026-11')
    setOpeningBalances(store, pack, [], NOW_DEC)

    // 2026-12-04 所在自然周（2026-11-30 ~ 2026-12-06）暂无任何凭证或流水 → 静默防打扰
    const quiet = readWorkBriefing(store, pack, { scope: 'week' }, NOW_DEC)
    expect(quiet.accepted).toBe(true)
    if (!quiet.accepted) return
    expect(quiet.scope).toBe('week')
    expect(quiet.weekKey).toBe('2026-W49')
    expect(quiet.hasActivity).toBe(false)
    expect(quiet.quietNote).toContain('暂无新增入账')

    // 写入本周一笔流水和一笔业务凭证 → hasActivity=true 且 weeklyCash 精确统计
    const imported = importStatement(store, {
      accountRef: '招商银行基本户（尾号 5678）',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-04',
      printedOpeningBalance: '100000.00',
      printedClosingBalance: '115000.00',
      rows: [
        { rowNumber: 1, occurredAt: '2026-12-02', direction: '收入', amount: '20000.00', balanceAfter: '120000.00', counterpartyName: '本周客户' },
        { rowNumber: 2, occurredAt: '2026-12-03', direction: '支出', amount: '5000.00', balanceAfter: '115000.00', counterpartyName: '云服务商' },
      ],
    }, NOW_DEC)
    expect(imported).toMatchObject({ accepted: true })
    post(store, {
      date: '2026-12-02',
      summary: '12月首周服务回款',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '20200.00', invoice_net: '20000.00', invoice_tax: '200.00' },
    })

    const active = readWorkBriefing(store, pack, { scope: 'week' }, NOW_DEC)
    expect(active.accepted).toBe(true)
    if (!active.accepted) return
    expect(active.hasActivity).toBe(true)
    expect(active.quietNote).toBeUndefined()
    expect(active.cashAndProfit.weeklyCash).toEqual({
      inflow: '20000.00',
      outflow: '5000.00',
      netFlow: '15000.00',
    })
  })

  it('moneycome_work_briefing 工具注册、qianlai/workbench RPC briefing 与微信隐私压缩全链路贯通', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qianlai-briefing-'))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    const bookPath = join(dir, 'book.sqlite')

    const store = onboarded('2026-11', NOW_DEC, bookPath)
    populateNovBook(store)

    // 1. 插件 apply 注册工具并执行 moneycome_work_briefing
    const registered: { name: string; execute: (args: Record<string, unknown>, ctx: { signal: AbortSignal }) => Promise<WorkBriefingResult> }[] = []
    let dispose = () => {}
    try {
      apply({
        effect: fn => { dispose = fn() },
        tools: {
          register: t => {
            registered.push(t as unknown as { name: string; execute: (args: Record<string, unknown>, ctx: { signal: AbortSignal }) => Promise<WorkBriefingResult> })
            return () => {}
          },
        },
      }, { bookPath })
      const briefingTool = registered.find(t => t.name === 'moneycome_work_briefing')
      expect(briefingTool).toBeDefined()
      const toolRes = await briefingTool!.execute({ scope: 'month', periodKey: '2026-11' }, { signal: new AbortController().signal })
      expect(toolRes.accepted).toBe(true)
      expect(toolRes.cashAndProfit.profit).toBe('46800.00')

      // 2. 微信通道隐私压缩保留核心 4 段与 copyText
      const compacted = compactWechatWorkResult('moneycome_work_briefing', toolRes) as Record<string, unknown>
      expect(compacted.accepted).toBe(true)
      expect(compacted.copyText).toBe(toolRes.copyText)
      expect(compacted.boundaryNote).toContain('不构成税务筹划')
    } finally {
      dispose()
    }

    // 3. qianlai/workbench RPC action='briefing'
    let handler!: Parameters<RpcConnection['fetch']['register']>[0]['fetch']
    const connection: RpcConnection = { fetch: { register(route) { handler = route.fetch; return async () => {} } } }
    const sessions = {
      async inspect(id: string) {
        return { meta: { agentPreset: id === 'zhangjie-desktop' ? 'moneycome-zhangjie' : 'default' }, events: [] }
      },
    }
    registerWorkbench(connection, store, pack, sessions, () => NOW_DEC)

    const rpcReq = new Request('http://local/api/qianlai/workbench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'rpc-brief-1',
        method: 'qianlai/workbench',
        payload: { action: 'briefing', sessionId: 'zhangjie-desktop', scope: 'month', periodKey: '2026-11' },
      }),
    })
    const rpcResp = await handler(rpcReq)
    expect(rpcResp.status).toBe(200)
    const body = await rpcResp.json() as { result: { ok: boolean; value: WorkBriefingResult } }
    expect(body.result.ok).toBe(true)
    expect(body.result.value.accepted).toBe(true)
    expect(body.result.value.cashAndProfit.revenue).toBe('150000.00')
  })

  it('1221 V2 双 Tab 老板工作汇报：极简顶栏（砍掉打印/复制）、30万/500万红线、五维参考分与非官方声明、全年法定节奏与空态演示样例', () => {
    const store = onboarded('2026-11')
    populateNovBook(store)
    const briefing = readWorkBriefing(store, pack, { scope: 'month', periodKey: '2026-11' }, NOW_DEC)
    expect(briefing.accepted).toBe(true)
    if (!briefing.accepted) return

    // 后端双 Tab 诊断与全年法定节奏确定性字段
    expect(briefing.diagnostics).toBeDefined()
    expect(briefing.annualRhythm).toBeDefined()
    const diag = briefing.diagnostics!
    expect(diag.dataCompleteness).toBe('full')
    expect(diag.overview.mode).toBe('profit')
    expect(diag.overview.taxExclVatYuan).toBe('3,000.00')
    expect(diag.taxThresholds.quarterVat.quarterKey).toBe('2026-Q4')
    expect(diag.taxThresholds.quarterVat.usedYuan).toBe('150,000.00')
    expect(diag.taxThresholds.quarterVat.usedPct).toBe(50)
    expect(diag.taxThresholds.quarterVat.ruleNote).toContain('≤ 30 万（含本数）')
    expect(diag.taxThresholds.quarterVat.ruleNote).toContain('高风险预警')
    expect(diag.taxThresholds.rolling12m500w.usedYuan).toBe('150,000.00')
    expect(diag.taxSavings.hasAnyItem).toBe(true)
    expect(diag.healthRadar.evaluatedCount).toBe(5)
    expect(diag.healthRadar.overallScore).not.toBeNull()
    expect(diag.healthRadar.disclaimer).toContain('非税务机关官方纳税信用评级')
    expect(diag.riskDefenses.items).toHaveLength(3)
    expect(diag.riskDefenses.items[2]!.detail).toContain('按次纳税个人')

    // 全年法定节奏动态年份与三梯队
    expect(briefing.annualRhythm!.year).toBe(2026)
    expect(briefing.annualRhythm!.tiers.map(t => t.key)).toEqual(['redline', 'coop', 'auto'])

    // Stateful 渲染弹窗：验证极简顶栏、砍掉打印与复制、Tab 切换与只看需我出面
    const jsx = (type: unknown, props: Record<string, unknown>, key?: unknown) => ({ type, props, key })
    const makeStatefulModal = () => {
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
      const Modal = createWorkBriefingModal({ jsx, useState })
      return (props: Parameters<typeof Modal>[0]) => {
        cursor = 0
        return renderTree(Modal(props))
      }
    }

    const onChangeScope = vi.fn()
    const onClose = vi.fn()
    const onActionPrompt = vi.fn()
    const renderModal = makeStatefulModal()
    const tree1 = renderModal({
      open: true,
      scope: 'month',
      loading: false,
      error: '',
      briefing,
      onChangeScope,
      onClose,
      onActionPrompt,
    })
    const text1 = collectText(tree1)
    expect(text1).toContain('本期财税诊断报告')
    expect(text1).toContain('全年法定节奏')
    expect(text1).toContain('税费（不含增值税）')
    expect(text1).toContain('01 结论与收支')
    expect(text1).toContain('02 红线与减免')
    expect(text1).toContain('03 税务预警')
    expect(text1).toContain('04 工作清单')
    // 明确已按要求砍掉打印 PDF 与一键复制微信转发按钮
    expect(text1).not.toContain('打印 / 存 PDF')
    expect(text1).not.toContain('一键复制转发')

    const btns1 = collectButtons(tree1)
    expect(btns1.find(b => b.props['data-qianlai-briefing-copy'])).toBeUndefined()
    const weekTab = btns1.find(b => b.props['data-qianlai-briefing-scope'] === 'week')
    expect(weekTab).toBeDefined()
    ;(weekTab!.props.onClick as () => void)()
    expect(onChangeScope).toHaveBeenCalledWith('week')

    // 翻至第 2 页（02 红线与减免），验证大号五维互动雷达、非官方声明、法定减免与 30 万免税线月度柱状图
    const nextBtn1 = btns1.find(b => b.props['data-qianlai-briefing-next'])!
    ;(nextBtn1.props.onClick as () => void)()
    const tree2 = renderModal({ open: true, scope: 'month', loading: false, error: '', briefing, onChangeScope, onClose, onActionPrompt })
    const text2 = collectText(tree2)
    expect(text2).toContain('五维财税健康参考分')
    expect(text2).toContain('非税务机关官方纳税信用评级')
    expect(text2).toContain('法定减免参考测算')

    const qToggle = collectButtons(tree2).find(b => b.props['data-qianlai-quarter-view-toggle'])!
    ;(qToggle.props.onClick as () => void)()
    const treeBars = renderModal({ open: true, scope: 'month', loading: false, error: '', briefing, onChangeScope, onClose, onActionPrompt })
    expect(collectText(treeBars)).toContain('11月')

    // 翻至第 3 页（03 税务预警）与第 4 页（04 工作清单），验证待处理项一键回左对话办理
    ;(collectButtons(treeBars).find(b => b.props['data-qianlai-briefing-next'])!.props.onClick as () => void)()
    const tree3 = renderModal({ open: true, scope: 'month', loading: false, error: '', briefing, onChangeScope, onClose, onActionPrompt })
    expect(collectText(tree3)).toContain('03 税务情况预警')

    ;(collectButtons(tree3).find(b => b.props['data-qianlai-briefing-next'])!.props.onClick as () => void)()
    const tree4 = renderModal({ open: true, scope: 'month', loading: false, error: '', briefing, onChangeScope, onClose, onActionPrompt })
    expect(collectText(tree4)).toContain('04 张姐日常工作清单')
    const checklistActionBtn = collectButtons(tree4).find(b => b.props['data-qianlai-checklist-action'])
    if (checklistActionBtn) {
      ;(checklistActionBtn.props.onClick as () => void)()
      expect(onActionPrompt).toHaveBeenCalled()
    }

    // 切换到 Tab 2 全年法定节奏（直白中文标签 + 本月重点预告），点击待办格弹出居中浮层并可直接去对话处理
    const rhythmTabBtn = collectButtons(tree4).find(b => b.props['data-qianlai-briefing-goto-rhythm'])!
    ;(rhythmTabBtn.props.onClick as () => void)()
    const treeRhythm = renderModal({ open: true, scope: 'month', loading: false, error: '', briefing, onChangeScope, onClose, onActionPrompt })
    const rhythmTxt = collectText(treeRhythm)
    expect(rhythmTxt).toContain('本月（12 月）重点关注')
    expect(rhythmTxt).toContain('法定报税红线')
    expect(rhythmTxt).toContain('张姐全托管')
    expect(rhythmTxt).toContain('2026 年 · 动态办税日历')
    expect(rhythmTxt).toContain('不报')

    // 点 12 月「对公银行流水核对（待上传）」格弹出防截断浮层，并验证存在「去对话上传处理 ›」按钮
    const bankCellBtn = collectButtons(treeRhythm).find(b => b.props['data-qianlai-rhythm-cell'] === 'bank_recon-12')
    expect(bankCellBtn).toBeDefined()
    ;(bankCellBtn!.props.onClick as () => void)()
    const treeOverlay = renderModal({ open: true, scope: 'month', loading: false, error: '', briefing, onChangeScope, onClose, onActionPrompt })
    const rhythmActBtn = collectButtons(treeOverlay).find(b => b.props['data-qianlai-rhythm-action'] === 'true')
    expect(rhythmActBtn).toBeDefined()
    const beforeCalls = onActionPrompt.mock.calls.length
    ;(rhythmActBtn!.props.onClick as () => void)()
    expect(onActionPrompt.mock.calls.length).toBe(beforeCalls + 1)

    const needMeBtn = collectButtons(treeRhythm).find(b => b.props['data-qianlai-rhythm-need-me'])!
    ;(needMeBtn.props.onClick as () => void)()
    const treeNeedMe = renderModal({ open: true, scope: 'month', loading: false, error: '', briefing, onChangeScope, onClose, onActionPrompt })
    expect(collectText(treeNeedMe)).not.toContain('03 张姐全托管')

    // 仅录收入、尚未录成本费用时：顶部结论不得误写「本月净利润（净利率 100.0%）」，应如实写「暂估结余」
    const incomeOnlyStore = onboarded('2026-11')
    post(incomeOnlyStore, {
      date: '2026-11-05',
      summary: '技术开发服务',
      eventKind: 'sale_service',
      facts: { 'settlement.method': 'bank' },
      amounts: { invoice_total: '92920.00', invoice_net: '92000.00', invoice_tax: '920.00' },
    })
    const incomeOnlyBrief = readWorkBriefing(incomeOnlyStore, pack, { scope: 'month', periodKey: '2026-11' }, NOW_DEC)
    expect(incomeOnlyBrief.accepted).toBe(true)
    if (incomeOnlyBrief.accepted) {
      expect(incomeOnlyBrief.headline).toContain('暂估结余')
      expect(incomeOnlyBrief.headline).not.toContain('净利率 100')
    }

    // 空账诚实降级：缺流水绝不造假分、不显示公私安全 ¥0 安全，且提供前端脱敏演示样例与常驻退出条
    const emptyStore = onboarded('2026-11')
    const emptyBriefing = readWorkBriefing(emptyStore, pack, { scope: 'month', periodKey: '2026-11' }, NOW_DEC)
    expect(emptyBriefing.accepted).toBe(true)
    if (!emptyBriefing.accepted) return
    expect(emptyBriefing.diagnostics!.dataCompleteness).toBe('empty')
    expect(emptyBriefing.diagnostics!.healthRadar.overallScore).toBeNull()
    expect(emptyBriefing.diagnostics!.healthRadar.headline).toContain('已核')
    expect(emptyBriefing.diagnostics!.overview.cashCards.some(c => c.id === 'shareholder_loan')).toBe(false)

    const renderEmptyModal = makeStatefulModal()
    const emptyTree = renderEmptyModal({
      open: true,
      scope: 'month',
      loading: false,
      error: '',
      briefing: emptyBriefing,
      onChangeScope,
      onClose,
    })
    expect(collectText(emptyTree)).toContain('暂时信息不足，暂未读取到可用的财税数据')
    const enterDemoBtn = collectButtons(emptyTree).find(b => b.props['data-qianlai-briefing-enter-demo'] === 'empty')!
    ;(enterDemoBtn.props.onClick as () => void)()
    const demoTree = renderEmptyModal({
      open: true,
      scope: 'month',
      loading: false,
      error: '',
      briefing: emptyBriefing,
      onChangeScope,
      onClose,
    })
    expect(collectText(demoTree)).toContain('当前为纯前端静态脱敏演示样例')
    expect(collectText(demoTree)).toContain('退出演示 · 返回真实状态')
    expect(emptyStore.vouchers({ periodKey: '2026-11' })).toHaveLength(0)
  })
})
