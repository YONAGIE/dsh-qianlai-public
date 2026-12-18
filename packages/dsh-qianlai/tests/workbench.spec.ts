import { afterEach, describe, expect, it } from 'vitest'

import { setOpeningBalances } from '../src/book.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { currentWork } from '../src/current-work.js'
import { addEvidence, recordEntry } from '../src/entries.js'
import { checkInvoice } from '../src/invoices.js'
import { loadPack } from '../src/pack.js'
import { generateReport, previewReport } from '../src/report-export.js'
import { importStatement } from '../src/statements.js'
import { BookStore } from '../src/store.js'
import type { RpcConnection } from '../src/wechat/control.js'
import { registerWorkbench } from '../src/workbench-rpc.js'
import { readWorkbench } from '../src/workbench.js'

const pack = loadPack()
const NOW = new Date('2026-12-04T02:00:00Z')
const stores: BookStore[] = []
afterEach(() => { for (const store of stores.splice(0)) store.close() })

const baseEnterprise = {
  companyName: '合成工作台咨询有限公司',
  taxId: '91330106MA2K880004',
  establishedOn: '2025-01-08',
  province: '浙江省',
  city: '杭州市',
  taxpayerIdentity: 'small-scale',
  taxStatus: '正常',
  taxAuthority: '国家税务总局合成区税务局',
  incomeMethod: '查账征收',
  accountingSystem: '小企业会计准则',
  business: ['none'],
  bankStatus: 'none',
  accounts: [],
}

function onboarded(opts: {
  startMonth?: string
  history?: 'previous' | 'new'
  lastMonth?: string
  payroll?: 'scheduled' | 'none'
  payday?: number
  social?: 'all' | 'none'
} = {}) {
  const store = new BookStore(':memory:')
  stores.push(store)
  const wizard = new CompanyOnboarding(store, () => NOW)
  const s1 = wizard.save(1, 0, baseEnterprise)
  if (!s1.accepted) throw Error(s1.message)
  const s2 = wizard.save(2, s1.revision, {
    history: opts.history ?? 'new',
    lastMonth: opts.lastMonth ?? '',
    startMonth: opts.startMonth ?? '2026-11',
  })
  if (!s2.accepted) throw Error(s2.message)
  const s3 = wizard.save(3, s2.revision, {
    payroll: opts.payroll ?? 'scheduled',
    ...(opts.payroll === 'none' ? {} : { payday: opts.payday ?? 10 }),
    social: opts.social ?? 'all',
  })
  if (!s3.accepted) throw Error(s3.message)
  const done = wizard.confirm(s3.revision, false)
  if (!done.accepted) throw Error(done.message)
  return store
}

describe('C-4 currentWork 优先级与 qianlai/workbench 统一聚合', () => {
  it('L2 一人初创：隐藏工资/社保项、标注个人垫付不扣银行户且无英文枚举', () => {
    const store = onboarded({ payroll: 'none', social: 'none' })
    setOpeningBalances(store, pack, [], NOW)
    checkInvoice(store, {
      invoiceNumber: '26332000002611880001',
      issueDate: '2026-11-18',
      buyerName: baseEnterprise.companyName,
      buyerTaxId: baseEnterprise.taxId,
      sellerName: '合成办公商贸有限公司',
      amountExclTax: '1485.15',
      taxRate: '1%',
      taxAmount: '14.85',
      totalInclTax: '1500.00',
    }, NOW)
    recordEntry(store, pack, {
      date: '2026-11-18',
      summary: '老板个人垫付办公采购',
      eventKind: 'office_supply',
      facts: { 'settlement.method': 'personal_card' },
      amounts: { invoice_total: '1500.00' },
      invoiceNumber: '26332000002611880001',
    }, NOW)

    const wb = readWorkbench(store, pack, NOW)
    expect(wb.ready).toBe(true)
    expect(wb.activePeriod).toBe('2026-11')
    expect(wb.company?.hasPayroll).toBe(false)
    expect(wb.company?.hasSocial).toBe(false)
    expect(wb.subpages.progress.items.some(i => i.id === 'payroll' || i.id === 'social')).toBe(false)
    expect(wb.subpages.progress.hiddenNotes.length).toBeGreaterThanOrEqual(2)
    expect(wb.subpages.funds.personalAdvanceNote).toContain('个人垫付')
    expect(wb.menu).toHaveLength(4)
    expect(JSON.stringify(wb)).not.toContain('receipt')
  })

  it('L3 断档多月：列出 2026-10 / 2026-11 账期并支持按 periodKey 切换', () => {
    const store = onboarded({ history: 'previous', lastMonth: '2026-09', startMonth: '2026-10' })
    setOpeningBalances(store, pack, [], NOW)
    const oct = readWorkbench(store, pack, NOW, '2026-10')
    expect(oct.periods.map(p => p.periodKey)).toEqual(expect.arrayContaining(['2026-10', '2026-11', '2026-12']))
    expect(oct.activePeriod).toBe('2026-10')
    expect(oct.pill.text).toContain('10月账')
  })

  it('L5 出表后补漏票：currentWork 与工作台均识别 V1 过期需重算 V2（不被未逾期月结提醒吞掉）', () => {
    const store = onboarded({ payroll: 'none', social: 'none' })
    setOpeningBalances(store, pack, [], NOW)
    for (const item of pack.payload.closingItems) {
      for (const cond of item.requiredWhen) store.setCompanyFact(cond.factKey, 'no')
    }
    expect(checkInvoice(store, {
      invoiceNumber: '26332000002611880002',
      issueDate: '2026-11-05',
      buyerName: baseEnterprise.companyName,
      buyerTaxId: baseEnterprise.taxId,
      sellerName: '合成办公商贸有限公司',
      amountExclTax: '1188.12',
      taxRate: '1%',
      taxAmount: '11.88',
      totalInclTax: '1200.00',
    }, NOW)).toMatchObject({ accepted: true })
    expect(recordEntry(store, pack, {
      date: '2026-11-05',
      summary: '办公耗材采购',
      eventKind: 'office_supply',
      facts: { 'settlement.method': 'personal_card' },
      amounts: { invoice_total: '1200.00' },
      invoiceNumber: '26332000002611880002',
      evidenceRoles: ['receipt'],
    }, NOW)).toMatchObject({ accepted: true })
    const p1 = previewReport(store, pack, '2026-11', 'financial', NOW)
    if (!p1.accepted) throw Error(p1.message)
    const g1 = generateReport(store, pack, '2026-11', 'financial', p1.fingerprint, NOW)
    if (!g1.accepted) throw Error(g1.message)

    // 补录漏票
    expect(checkInvoice(store, {
      invoiceNumber: '26332000002611880003',
      issueDate: '2026-11-26',
      buyerName: baseEnterprise.companyName,
      buyerTaxId: baseEnterprise.taxId,
      sellerName: '合成差旅有限公司',
      amountExclTax: '1782.18',
      taxRate: '1%',
      taxAmount: '17.82',
      totalInclTax: '1800.00',
    }, NOW)).toMatchObject({ accepted: true })
    expect(recordEntry(store, pack, {
      date: '2026-11-26',
      summary: '补录差旅费用',
      eventKind: 'travel',
      facts: { 'settlement.method': 'personal_card' },
      amounts: { invoice_total: '1800.00' },
      invoiceNumber: '26332000002611880003',
      evidenceRoles: ['receipt'],
    }, NOW)).toMatchObject({ accepted: true })

    // 2026-12-04 距离 11 月结账截止（12-05）剩 1 天未逾期，应优先暴露 V1 报表过期！
    const cw = currentWork(store, pack, NOW)
    expect(cw.nextAction).toMatchObject({ kind: 'report-stale', period: '2026-11', version: 1, nextVersion: 2 })

    const wb = readWorkbench(store, pack, NOW, '2026-11')
    expect(wb.subpages.reports.stale).toBe(true)
    expect(wb.subpages.reports.financialVersions[0]).toMatchObject({ version: 1, stale: true })
    expect(wb.dock.kind).toBe('report-stale')
    expect(wb.menu.find(m => m.key === 'reports')?.tone).toBe('attention')
  })

  it('L6 多银行卡隔离 + 缺合同待办不被未逾期截止吞掉 + qianlai/workbench RPC 鉴权与下载', async () => {
    const store = onboarded()
    setOpeningBalances(store, pack, [
      { subjectCode: '1002', side: 'debit', amount: '60000.00' },
      { subjectCode: '4001', side: 'credit', amount: '60000.00' },
    ], NOW)
    importStatement(store, {
      accountRef: '合成工行 尾号 6789',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      printedOpeningBalance: '50000.00',
      printedClosingBalance: '56380.00',
      rows: [{ rowNumber: 1, occurredAt: '2026-11-06', direction: '收入', amount: '6380.00', balanceAfter: '56380.00', counterpartyName: '合成客户甲' }],
    }, NOW)
    importStatement(store, {
      accountRef: '合成招行 尾号 8890',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      printedOpeningBalance: '10000.00',
      printedClosingBalance: '18000.00',
      rows: [{ rowNumber: 1, occurredAt: '2026-11-19', direction: '收入', amount: '8000.00', balanceAfter: '18000.00', counterpartyName: '合成客户乙' }],
    }, NOW)
    store.createWorkMatter('合成客户乙 8000 元咨询款', '2026-11', ['正式合同及交付确认单'])

    // currentWork 在未逾期窗口优先浮出缺合同待办
    const cw = currentWork(store, pack, NOW)
    expect(cw.nextAction).toMatchObject({ kind: 'material', message: expect.stringContaining('正式合同及交付确认单') })

    // 通过 RPC 请求验证鉴权与聚合结果
    let handler!: Parameters<RpcConnection['fetch']['register']>[0]['fetch']
    const connection: RpcConnection = { fetch: { register(route) { handler = route.fetch; return async () => {} } } }
    const sessions = {
      async inspect(id: string) {
        return { meta: { agentPreset: id === 'zhangjie-desktop' ? 'moneycome-zhangjie' : 'default' }, events: [] }
      },
    }
    registerWorkbench(connection, store, pack, sessions, () => NOW)
    const call = async (payload: Record<string, unknown>) => {
      const res = await handler(new Request('http://localhost/api/qianlai/workbench', {
        method: 'POST',
        body: JSON.stringify({ type: 'client-request', method: 'qianlai/workbench', rpcId: 'wb-1', payload }),
      }))
      return (await res.json()).result.value
    }

    // 非张姐会话或微信会话被拒绝
    expect(await call({ sessionId: 'other-session' })).toMatchObject({ accepted: false, code: 'WORKBENCH_SESSION_INVALID' })
    expect(await call({ sessionId: 'wechat:wx-1' })).toMatchObject({ accepted: false, code: 'WORKBENCH_SESSION_INVALID' })

    const snap = await call({ sessionId: 'zhangjie-desktop', periodKey: '2026-11' })
    expect(snap).toMatchObject({ accepted: true, ready: true, activePeriod: '2026-11' })
    expect(snap.subpages.funds.totalBalance).toBe('74380.00')
    expect(snap.subpages.funds.accounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ accountRef: '合成工行 尾号 6789', balance: '56380.00' }),
      expect.objectContaining({ accountRef: '合成招行 尾号 8890', balance: '18000.00' }),
    ]))
    expect(snap.subpages.progress.exceptions[0]).toMatchObject({ kind: 'material', title: '合成客户乙 8000 元咨询款' })
  })

  it('跨月扫描未结工资草稿（2026-12-04 查出 2026-11 待核对工资且不泄露员工隐私）', () => {
    const store = onboarded()
    setOpeningBalances(store, pack, [], NOW)
    store.recordWork('local-work:payroll-draft', { periodKey: '2026-11' }, {
      rows: [{ employeeId: 'secret-emp', name: '合成保密员工', net: '5970.00' }],
    }, NOW)
    const cw = currentWork(store, pack, NOW)
    expect(cw.nextAction).toMatchObject({ kind: 'payroll', period: '2026-11' })
    expect(JSON.stringify(cw)).not.toMatch(/合成保密员工|5970|secret-emp/)

    // 切到 2026-12 时，底部工资核对按钮仍指向实际待核对的 2026-11 而非串月到 2026-12
    const decWb = readWorkbench(store, pack, NOW, '2026-12')
    expect(decWb.activePeriod).toBe('2026-12')
    expect(decWb.dock.kind).toBe('payroll')
    expect(decWb.dock.primaryAction.prompt).toBe('核对 2026-11 工资发放')
    expect(decWb.dock.summary).toContain('2026-11')
  })

  it('P0 回归：224101/224103/224104 不误判个人垫付，且同月多税种历史报税回执按税种+所属期去重', () => {
    const store = onboarded({ startMonth: '2026-10', history: 'previous', lastMonth: '2026-09' })
    setOpeningBalances(store, pack, [], NOW)
    // 记一笔贷方 224103（暂估未到票费用，且无 1002 银行存款分录），不含 224102 个人垫付
    expect(recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '暂估物业水电费',
      eventKind: 'utility',
      facts: { 'settlement.method': 'unsettled' },
      amounts: { contract: '1200.00' },
      evidenceRoles: ['contract'],
    }, NOW)).toMatchObject({ accepted: true })
    // 再记一笔贷方含 224101（代扣社保）和 224104（代扣公积金）的工资发放凭证
    expect(recordEntry(store, pack, {
      date: '2026-11-28',
      summary: '发放本月工资含代扣社保公积金',
      eventKind: 'payroll',
      facts: { 'settlement.method': 'bank' },
      amounts: {
        payroll_gross: '10000.00',
        payroll_net: '8000.00',
        payroll_personal_social: '1000.00',
        payroll_personal_tax: '500.00',
        housing_fund_personal: '500.00',
      },
    }, NOW)).toMatchObject({ accepted: true })

    // 2026-10 同月归档增值税与个税两份不同税种的历史报税回执
    store.recordWork('local-work:tax', { action: 'attach', kind: 'vat', periodKey: '2026-10', evidenceKind: 'filing-receipt' }, {
      evidence: { name: '10月增值税申报回执.pdf', date: '2026-11-10', amount: '0.00' },
    }, NOW)
    store.recordWork('local-work:tax', { action: 'attach', kind: 'payroll-withholding', periodKey: '2026-10', evidenceKind: 'filing-receipt' }, {
      evidence: { name: '10月个税扣缴回执.pdf', date: '2026-11-11', amount: '150.00' },
    }, NOW)

    const wb = readWorkbench(store, pack, NOW, '2026-11')
    expect(wb.subpages.funds.personalAdvanceNote).toBeUndefined()
    expect(wb.subpages.funds.personalAdvances).toBeUndefined()

    const octTaxes = wb.subpages.reports.taxItems.filter(item => item.period === '2026-10')
    expect(octTaxes).toHaveLength(2)
    expect(octTaxes.map(t => t.title)).toEqual(expect.arrayContaining(['增值税及附加', '工资个人所得税']))
  })

  it('回归：英文角色名统一转中文按钮，同一凭证不重复计数且 addEvidence 立即清掉关联待办', () => {
    const store = onboarded()
    setOpeningBalances(store, pack, [], NOW)
    const posted = recordEntry(store, pack, {
      date: '2026-11-22',
      summary: '商务客户招待餐费',
      eventKind: 'meal',
      facts: { 'settlement.method': 'bank', 'meal.purpose': 'client_entertainment' },
      amounts: { invoice_total: '1800.00' },
    }, NOW)
    expect(posted).toMatchObject({ accepted: true })
    const vNo = 'voucherNo' in posted ? posted.voucherNo! : ''

    // 1. 写入包含英文角色码 "receipt" 的独立待办，验证展示与按钮无英文泄漏
    store.createWorkMatter('待补招待报销说明', '2026-11', ['receipt'])
    // 2. 同时写入一条指向同一已记账凭证的重复待办，验证工作台按凭证号去重不重复计数
    store.createWorkMatter(`补餐费收据（凭证 ${vNo}）`, '2026-11', ['receipt'])

    const before = readWorkbench(store, pack, NOW, '2026-11')
    expect(before.dock.primaryAction.label).toBe('补传收据或凭据')
    expect(before.dock.summary).not.toContain('receipt')
    expect(JSON.stringify(before.subpages.progress.exceptions)).not.toContain('receipt')
    // 去重后应只有 1 条独立待办 + 1 条凭证缺凭据，不含重复指向同一凭证的第二条
    expect(before.subpages.progress.exceptions.filter(e => e.title.includes(vNo))).toHaveLength(1)

    // 3. 补挂凭据后，凭证缺件与关联 work_matter 同步清零，不留僵尸待办
    const added = addEvidence(store, { voucherNo: vNo, roles: ['receipt'] })
    expect(added).toMatchObject({ accepted: true, missingEvidence: [] })
    const remainingForVoucher = store.pendingWorkMatters().filter(m => m.title.includes(vNo) && m.missing.length > 0)
    expect(remainingForVoucher).toHaveLength(0)

    const after = readWorkbench(store, pack, NOW, '2026-11')
    expect(after.subpages.progress.exceptions.filter(e => e.title.includes(vNo))).toHaveLength(0)
  })
})
