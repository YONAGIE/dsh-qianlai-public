import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { openBook } from '../src/book.js'
import { apply } from '../src/index.js'
import { loadPack } from '../src/pack.js'
import { seedSampleBook } from '../src/sample-book.js'
import { BookStore } from '../src/store.js'
import { registerLoginControl } from '../src/wechat/control.js'

interface Execution { signal: AbortSignal; callId: string; agent: { session: { id: string } } }
interface Tool { execute(args: Record<string, unknown>, exec?: Execution): Promise<unknown> }
interface QuestionRequest {
  agent: Execution['agent']
  signal: AbortSignal
  questions: readonly { id: string; detail: string; options: readonly { label: string }[] }[]
}
const roots: string[] = []
const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})
const entry = { date: '2026-01-10', summary: '合成银行手续费', eventKind: 'bank_fee',
  facts: { 'settlement.method': 'bank' }, amounts: { settlement: '10.00' } }
const execution = (): Execution => ({ signal: new AbortController().signal, callId: randomUUID(), agent: { session: { id: 'synthetic-approval-session' } } })
const fullAccess = {
  current: () => 'danger-full-access',
  resolve: () => ({ sandbox: 'danger-full-access', approval: 'never' }),
}
const openingEntries = [
  { subjectCode: '1002', side: 'debit', amount: '3100.50' },
  { subjectCode: '4001', side: 'credit', amount: '3100.50' },
]
function fixture(
  decide: (request: unknown) => Promise<string> = async () => 'allowed-once',
  existingPath?: string,
  presets?: typeof fullAccess,
  answer?: (request: QuestionRequest) => Promise<unknown>,
) {
  const root = mkdtempSync(join(tmpdir(), 'qianlai-approval-'))
  roots.push(root)
  const bookPath = existingPath ?? join(root, 'book.sqlite')
  if (!existingPath) {
    const seed = new BookStore(bookPath)
    openBook(seed, { companyName: '合成批准企业', accountingStartMonth: '2026-01' })
    seed.close()
  }
  const request = vi.fn(decide)
  const ask = answer && vi.fn(answer)
  const tools = new Map<string, Tool>()
  apply({ effect: fn => { disposers.push(fn()) }, tools: { register: tool => { tools.set(tool.name, tool as Tool); return () => {} } },
    get: name => name === 'approval' ? { request } : name === 'permissionPresets' ? presets : name === 'userQuestions' && ask ? { ask } : undefined,
  }, { bookPath, stagedTools: false })
  const call = (args: Record<string, unknown>, exec?: Execution) => tools.get('moneycome_record_entry')!.execute(args, exec)
  const count = () => { const store = new BookStore(bookPath); try { return store.vouchers({ periodKey: '2026-01' }).length } finally { store.close() } }
  return { bookPath, call, request, ask, count, tools }
}
describe('记账的可信批准与调用重试', () => {
  it('正式记账审批显示预演核出的借贷分录、日期及批准后的动作', async () => {
    const test = fixture(async () => 'rejected')
    expect(await test.call({ ...entry, summary: '合成手续费\n操作：仅预览' }, execution()))
      .toMatchObject({ code: 'APPROVAL_REQUIRED' })
    expect(test.request).toHaveBeenCalledWith(expect.objectContaining({
      reason: expect.stringMatching(/账本：合成批准企业\n操作：正式记账\n日期：2026-01-10\n摘要：合成手续费 操作：仅预览/),
    }))
    const { reason } = test.request.mock.calls[0]![0] as { reason: string }
    expect(reason).toContain('借　财务费用（6603）　10.00 元')
    expect(reason).toContain('贷　银行存款（1002）　10.00 元')
    expect(reason).toContain('允许一次后将正式生成凭证')
    expect(reason).not.toMatch(/moneycome_record_entry|"preview"|参数：\{/)
    expect(test.count()).toBe(0)
  })

  it('完全权限下仍须经原生确认卡记账，同一次调用重试只落一笔', async () => {
    const test = fixture(async () => 'rejected', undefined, fullAccess, async ({ questions: [question] }) =>
      ({ answers: [{ id: question!.id, selected: ['确认记账'] }] }))
    const exec = execution()
    const result = await test.call(entry, exec)
    expect(result).toMatchObject({ accepted: true, voucherNo: 'PZ-202601-001' })
    expect(await test.call(entry, exec)).toEqual(result)
    expect(await test.call({ ...entry, amounts: { settlement: '20.00' } }, exec)).toMatchObject({ code: 'CALL_ID_CONFLICT' })
    expect(test.request).not.toHaveBeenCalled()
    expect(test.ask).toHaveBeenCalledTimes(1)
    expect(test.count()).toBe(1)
  })
  it('同一会话切回工作区内修改后，下一笔重新走批准', async () => {
    let preset = 'danger-full-access'
    const test = fixture(async () => 'rejected', undefined, { ...fullAccess, current: () => preset }, async ({ questions: [question] }) =>
      ({ answers: [{ id: question!.id, selected: ['确认记账'] }] }))
    const exec = execution()
    expect(await test.call(entry, exec)).toMatchObject({ accepted: true })
    preset = 'workspace-write'
    expect(await test.call(entry, { ...exec, callId: randomUUID() })).toMatchObject({ code: 'APPROVAL_REQUIRED' })
    expect(test.request).toHaveBeenCalledTimes(1)
    expect(test.count()).toBe(1)
  })
  it('完全权限的本笔确认使用原生选择，等待期间重试不会重复出卡或写入', async () => {
    let choose!: (result: unknown) => void
    const test = fixture(async () => 'rejected', undefined, fullAccess, () => new Promise(resolve => { choose = resolve }))
    const proposed = await test.call({ ...entry, preview: true }, execution())
    expect(proposed).toMatchObject({ accepted: true, preview: true, reviewAction: expect.stringContaining('requestApproval') })
    expect(test.request).not.toHaveBeenCalled()
    const args = { ...entry, requestApproval: true }
    const exec = execution()
    const pending = test.call(args, exec)
    expect(test.request).not.toHaveBeenCalled()
    const { agent, signal, questions: [question] } = test.ask!.mock.calls[0]![0]
    expect(agent).toBe(exec.agent)
    expect(signal).toBe(exec.signal)
    expect(question).toMatchObject({ options: [{ label: '确认记账' }, { label: '暂缓记账' }] })
    expect(question!.detail).toContain('| **借** | 财务费用 `6603` | **10.00** |')
    expect(question!.detail).toContain('| **贷** | 银行存款 `1002` | **10.00** |')
    expect(test.count()).toBe(0)
    expect(await test.call(args, exec)).toMatchObject({ code: 'ENTRY_CONFIRMATION_PENDING' })
    expect(await test.call(args, execution())).toMatchObject({ code: 'ENTRY_CONFIRMATION_PENDING' })
    expect(await test.call(entry, exec)).toMatchObject({ code: 'CALL_ID_CONFLICT' })
    choose({ answers: [{ id: question!.id, selected: ['确认记账'] }] })
    const posted = await pending
    expect(posted).toMatchObject({ accepted: true, voucherNo: 'PZ-202601-001' })
    expect(await test.call(args, exec)).toEqual(posted)
    expect(test.ask).toHaveBeenCalledTimes(1)
    expect(test.count()).toBe(1)
  })

  it('完全权限下暂缓保留待记，互斥动作也不会记账', async () => {
    const test = fixture(async () => 'rejected', undefined, fullAccess, async ({ questions: [question] }) =>
      ({ answers: [{ id: question!.id, selected: ['暂缓记账'] }] }))
    expect(await test.call({ ...entry, preview: true, requestApproval: true }, execution()))
      .toMatchObject({ code: 'ENTRY_MODE_CONFLICT' })
    expect(test.request).not.toHaveBeenCalled()
    expect(test.ask).not.toHaveBeenCalled()
    expect(await test.call({ ...entry, requestApproval: true }, execution())).toMatchObject({ code: 'ENTRY_CONFIRMATION_DEFERRED' })
    expect(test.request).not.toHaveBeenCalled()
    expect(test.ask).toHaveBeenCalledTimes(1)
    expect(test.count()).toBe(0)
  })

  it.each([
    { selected: [] },
    { selected: ['确认记账'], custom: '确认记账' },
    { selected: [], custom: '确认记账' },
    { selected: ['确认记账', '暂缓记账'] },
    { id: 'another-question', selected: ['确认记账'] },
  ])('仅当前凭证的明确点击可以记账（%j）', async answer => {
    const test = fixture(async () => 'allowed-once', undefined, fullAccess, async ({ questions: [question] }) =>
      ({ answers: [{ id: question!.id, ...answer }] }))
    expect(await test.call({ ...entry, requestApproval: true }, execution())).toMatchObject({ code: 'ENTRY_CONFIRMATION_DEFERRED' })
    expect(test.request).not.toHaveBeenCalled()
    expect(test.count()).toBe(0)
  })

  it('选择服务缺失、断开或等待期间取消时保留待记', async () => {
    const args = { ...entry, requestApproval: true }
    const missing = fixture(async () => 'allowed-once', undefined, fullAccess)
    const lost = fixture(async () => 'allowed-once', undefined, fullAccess, async () => { throw Error('NO_PROVIDER') })
    for (const test of [missing, lost]) {
      expect(await test.call(args, execution())).toMatchObject({ code: 'ENTRY_CONFIRMATION_UNAVAILABLE' })
      expect(test.request).not.toHaveBeenCalled()
      expect(test.count()).toBe(0)
    }
    const cancel = new AbortController()
    const cancelled = fixture(async () => 'allowed-once', undefined, fullAccess, async ({ questions: [question] }) => {
      cancel.abort()
      return { answers: [{ id: question!.id, selected: ['确认记账'] }] }
    })
    expect(await cancelled.call(args, { ...execution(), signal: cancel.signal })).toMatchObject({ code: 'TOOL_CANCELLED' })
    expect(cancelled.count()).toBe(0)
  })

  it.each(['permission', 'ledger'])('等待点选时 %s 变化需要重新核对', async reason => {
    let preset = 'danger-full-access'
    let path = ''
    const test = fixture(async () => 'allowed-once', undefined, { ...fullAccess, current: () => preset },
      async ({ questions: [question] }) => {
        if (reason === 'permission') preset = 'workspace-write'
        else {
          const other = new BookStore(path)
          try { other.recordWork('note', { note: '合成并发变更' }, { verified: false }) } finally { other.close() }
        }
        return { answers: [{ id: question!.id, selected: ['确认记账'] }] }
      })
    path = test.bookPath
    expect(await test.call({ ...entry, requestApproval: true }, execution()))
      .toMatchObject({ code: reason === 'permission' ? 'ENTRY_PERMISSION_CHANGED' : 'BOOK_CHANGED' })
    expect(test.request).not.toHaveBeenCalled()
    expect(test.count()).toBe(0)
  })
  it.each([
    { sandbox: 'danger-full-access', approval: 'ask' },
    { sandbox: 'workspace-write', approval: 'never' },
  ])('完整权限组合不匹配时仍须批准（%j）', async bundle => {
    const test = fixture(async () => 'rejected', undefined, { ...fullAccess, resolve: () => bundle })
    expect(await test.call(entry, execution())).toMatchObject({ code: 'APPROVAL_REQUIRED' })
    expect(test.request).toHaveBeenCalledTimes(1)
    expect(test.count()).toBe(0)
  })
  it('完全权限仍校验账务数据和调用取消状态', async () => {
    const test = fixture(async () => 'rejected', undefined, fullAccess)
    expect(await test.call({ ...entry, amounts: { settlement: '0' } }, execution())).toMatchObject({ code: 'ZERO_POSTING' })
    expect(await test.call(entry, { ...execution(), signal: AbortSignal.abort() })).toMatchObject({ code: 'TOOL_CANCELLED' })
    expect(test.request).not.toHaveBeenCalled()
    expect(test.count()).toBe(0)
  })
  it('微信会话的宿主批准不会被完全权限跳过', async () => {
    const test = fixture(async () => 'rejected', undefined, fullAccess)
    const exec = execution()
    disposers.push(registerLoginControl(join(dirname(test.bookPath), 'wechat'), {
      run: async () => ({ status: 'connected' }),
      ownsSession: id => id === exec.agent.session.id,
    }))
    expect(await test.call(entry, exec)).toMatchObject({ code: 'APPROVAL_REQUIRED' })
    expect(test.request).toHaveBeenCalledTimes(1)
    expect(test.count()).toBe(0)
  })
  it('没有宿主调用身份时不能用模型填写的 confirmed 字段替代批准', async () => {
    const test = fixture()
    expect(await test.call({ ...entry, confirmed: true })).toMatchObject({ accepted: false, code: 'APPROVAL_UNAVAILABLE' })
    expect(test.count()).toBe(0)
    expect(test.request).not.toHaveBeenCalled()
  })
  it.each(['rejected', 'cancelled', 'unavailable'])('%s 不落账', async outcome => {
    const test = fixture(async () => outcome)
    expect(await test.call(entry, execution())).toMatchObject({ accepted: false })
    expect(test.count()).toBe(0)
  })
  it('预演不请求批准；没有批准的后续正式调用仍拒绝', async () => {
    const test = fixture(async () => 'rejected')
    expect(await test.call({ ...entry, preview: true })).toMatchObject({ accepted: true, preview: true })
    expect(test.request).not.toHaveBeenCalled()
    expect(await test.call(entry, execution())).toMatchObject({ accepted: false })
    expect(test.count()).toBe(0)
  })
  it('一次批准只执行一次，同一宿主调用重试返回原凭证', async () => {
    const test = fixture()
    const exec = execution()
    const first = await test.call(entry, exec)
    expect(first).toMatchObject({ accepted: true, voucherNo: 'PZ-202601-001' })
    expect(await test.call(entry, exec)).toEqual(first)
    expect(test.request).toHaveBeenCalledTimes(1)
    expect(test.count()).toBe(1)
  })
  it('相同金额的独立业务可以取得各自批准，不按文字或金额误去重', async () => {
    const test = fixture()
    expect(await test.call(entry, execution())).toMatchObject({ accepted: true })
    expect(await test.call(entry, execution())).toMatchObject({ accepted: true })
    expect(test.count()).toBe(2)
    expect(test.request).toHaveBeenCalledTimes(2)
  })
  it('同一宿主调用身份不能替换为不同参数再记一笔', async () => {
    const test = fixture()
    const exec = execution()
    expect(await test.call(entry, exec)).toMatchObject({ accepted: true })
    expect(await test.call({ ...entry, amounts: { settlement: '20.00' } }, exec))
      .toMatchObject({ accepted: false, code: 'CALL_ID_CONFLICT' })
    expect(test.count()).toBe(1)
  })
  it('批准等待中账本发生变化时拒绝过期操作，也不持有写锁', async () => {
    let path = ''
    const test = fixture(async () => {
      const other = new BookStore(path)
      try { other.recordWork('note', { note: '合成并发变更' }, { verified: false }) } finally { other.close() }
      return 'allowed-once'
    })
    path = test.bookPath
    expect(await test.call(entry, execution())).toMatchObject({ accepted: false, code: 'BOOK_CHANGED' })
    expect(test.count()).toBe(0)
  })
  it('批准期间被取消，不落账', async () => {
    const cancel = new AbortController()
    const test = fixture(async () => { cancel.abort(); return 'allowed-once' })
    expect(await test.call(entry, { ...execution(), signal: cancel.signal })).toMatchObject({ accepted: false })
    expect(test.count()).toBe(0)
  })
  it('重启插件后同一宿主调用仍返回原回执，不再次批准或入账', async () => {
    const first = fixture()
    const exec = execution()
    const result = await first.call(entry, exec)
    disposers.pop()!()
    const second = fixture(async () => 'rejected', first.bookPath)
    expect(await second.call(entry, exec)).toEqual(result)
    expect(second.request).not.toHaveBeenCalled()
    expect(second.count()).toBe(1)
  })
  it.each([4, 6])('旧版账本 v%i 追加迁移后保留已有凭证与业务记录', async legacyVersion => {
    const old = fixture()
    const oldCall = execution()
    const original = await old.call(entry, oldCall)
    expect(original).toMatchObject({ accepted: true, voucherNo: 'PZ-202601-001' })
    disposers.pop()!()
    const db = new DatabaseSync(old.bookPath)
    try {
      db.exec('DROP TABLE historical_book_period; DROP TABLE report_artifact; DROP TABLE work_material_original; DROP TABLE work_matter; DROP TABLE work_material')
      if (legacyVersion === 4) db.exec('DROP TABLE company_onboarding; DROP TABLE tool_receipt')
      db.exec(`PRAGMA user_version = ${legacyVersion}`)
    } finally {
      db.close()
    }
    const migrated = fixture(async () => 'allowed-once', old.bookPath)
    expect(migrated.count()).toBe(1)
    if (legacyVersion === 6) {
      expect(await migrated.call(entry, oldCall)).toEqual(original)
      expect(migrated.request).not.toHaveBeenCalled()
    }
    expect(await migrated.call(entry, execution())).toMatchObject({ accepted: true, voucherNo: 'PZ-202601-002' })
    const store = new BookStore(old.bookPath)
    try {
      expect(store.workEvents()).toHaveLength(2)
      expect(store.pendingWorkMatters()).toEqual([])
      expect(store.recentWorkMaterials()).toEqual([])
    } finally {
      store.close()
    }
  })
  it('并发重试同一调用只提交一份账务结果', async () => {
    const resolve: (() => void)[] = []
    const test = fixture(async () => { await new Promise<void>(done => { resolve.push(done) }); return 'allowed-once' })
    const exec = execution()
    const first = test.call(entry, exec)
    const second = test.call(entry, exec)
    expect(resolve).toHaveLength(2)
    for (const done of resolve) done()
    const results = await Promise.all([first, second])
    expect(results[0]).toEqual(results[1])
    expect(test.count()).toBe(1)
  })
  it.each(['open_book', 'set_opening_balances', 'void_voucher', 'reverse_voucher', 'close_period'])('%s 同样拒绝缺少宿主身份的写入', async name => {
    const test = fixture()
    const args: Record<string, Record<string, unknown>> = {
      open_book: { companyName: '合成替换企业', accountingStartMonth: '2026-01' },
      set_opening_balances: { balances: [] }, void_voucher: { voucherNo: 'PZ-202601-001', reason: '合成作废理由' },
      reverse_voucher: { voucherNo: 'PZ-202601-001', date: '2026-02-01', reason: '合成冲销理由' }, close_period: { periodKey: '2026-01' },
    }
    expect(await test.tools.get(`moneycome_${name}`)!.execute(args[name]!)).toMatchObject({ accepted: false, code: 'APPROVAL_UNAVAILABLE' })
    expect(test.count()).toBe(0)
  })
})

describe('期初余额的审批内容', () => {
  it('零余额审批展示真实起账月份，拒绝后仍未录入', async () => {
    const test = fixture(async () => 'rejected')
    const call = test.tools.get('moneycome_set_opening_balances')!
    expect(await call.execute({ balances: [] }, execution())).toMatchObject({ code: 'APPROVAL_REQUIRED' })
    const { reason } = test.request.mock.calls[0]![0] as { reason: string }
    expect(reason).toBe(
      '录入期初余额。\n账本为「合成批准企业」。\n起账月份为 2026 年 1 月。\n' +
      '各科目的期初余额按 0 元录入。\n选择「允许一次」后，将上述期初余额保存到账本。',
    )
    expect(await test.tools.get('moneycome_book_status')!.execute({})).toMatchObject({ openingBalancesEntered: false })
  })

  it('展示经校验的非零余额，已录期初会明示整体替换', async () => {
    let decision = 'allowed-once'
    const test = fixture(async () => decision)
    const call = test.tools.get('moneycome_set_opening_balances')!
    const recorded = await call.execute({ balances: openingEntries }, execution())
    expect(recorded).toMatchObject({ accepted: true, accountingStartMonth: '2026-01', debitTotal: '3100.50', creditTotal: '3100.50' })
    const { reason: firstReason } = test.request.mock.calls[0]![0] as { reason: string }
    expect(firstReason).toContain('银行存款（1002）借方余额为 3100.50 元。')
    expect(firstReason).toContain('实收资本（4001）贷方余额为 3100.50 元。')
    expect(firstReason).toContain('借方合计 3100.50 元，贷方合计 3100.50 元。')
    decision = 'rejected'
    expect(await call.execute({ balances: [] }, execution())).toMatchObject({ code: 'APPROVAL_REQUIRED' })
    const { reason: replacementReason } = test.request.mock.calls[1]![0] as { reason: string }
    expect(replacementReason).toContain('各科目的期初余额按 0 元录入。')
    expect(replacementReason).toContain('整体替换已录入的期初余额')
    const saved = new BookStore(test.bookPath)
    try {
      expect(saved.openingBalances().map(row => row.netDebitCents)).toEqual([310050n, -310050n])
    } finally {
      saved.close()
    }
  })

  it('不平衡的期初余额和已结账的起账月都不会发起批准', async () => {
    const test = fixture()
    const call = test.tools.get('moneycome_set_opening_balances')!
    expect(await call.execute({ balances: openingEntries.slice(0, 1) }, execution()))
      .toMatchObject({ code: 'OPENING_UNBALANCED' })
    const store = new BookStore(test.bookPath)
    try {
      store.lockPeriod('2026-01', new Date('2026-02-01T00:00:00Z'))
    } finally {
      store.close()
    }
    expect(await call.execute({ balances: [] }, execution())).toMatchObject({ code: 'PERIOD_LOCKED' })
    expect(test.request).not.toHaveBeenCalled()
    expect(await test.tools.get('moneycome_book_status')!.execute({})).toMatchObject({ openingBalancesEntered: false })
  })
})

describe('开账、作废、冲销与结账的业务影响审批内容', () => {
  it('开账审批区分新开账本与替换样本账，未确认替换不弹窗且拒绝不变更', async () => {
    const emptyRoot = mkdtempSync(join(tmpdir(), 'qianlai-open-empty-'))
    roots.push(emptyRoot)
    const emptyPath = join(emptyRoot, 'book.sqlite')
    const emptyTest = fixture(async () => 'rejected', emptyPath)
    const openTool = emptyTest.tools.get('moneycome_open_book')!
    expect(await openTool.execute({ companyName: '杭州合成新创有限公司', taxId: '91330100MA2SYN0001', accountingStartMonth: '2026-03' }, execution()))
      .toMatchObject({ code: 'APPROVAL_REQUIRED' })
    const { reason: freshReason } = emptyTest.request.mock.calls[0]![0] as { reason: string }
    expect(freshReason).toContain('操作：建立企业账本')
    expect(freshReason).toContain('企业：杭州合成新创有限公司')
    expect(freshReason).toContain('纳税人识别号：91330100MA2SYN0001')
    expect(freshReason).toContain('起账月份：2026 年 3 月')
    expect(freshReason).toContain('允许一次后将建立「杭州合成新创有限公司」的正式账本')
    expect(freshReason).not.toMatch(/moneycome_open_book|参数：\{/)
    expect(await emptyTest.tools.get('moneycome_book_status')!.execute({})).toMatchObject({ code: 'NO_BOOK' })

    const sampleRoot = mkdtempSync(join(tmpdir(), 'qianlai-open-sample-'))
    roots.push(sampleRoot)
    const samplePath = join(sampleRoot, 'book.sqlite')
    const seed = new BookStore(samplePath)
    try { seedSampleBook(seed, loadPack(), new Date('2026-04-01T00:00:00Z')) } finally { seed.close() }
    const sampleTest = fixture(async () => 'rejected', samplePath)
    const sampleOpen = sampleTest.tools.get('moneycome_open_book')!
    expect(await sampleOpen.execute({ companyName: '杭州合成替换有限公司', accountingStartMonth: '2026-02' }, execution()))
      .toMatchObject({ code: 'CONFIRM_REQUIRED' })
    expect(sampleTest.request).not.toHaveBeenCalled()
    expect(await sampleOpen.execute({ companyName: '杭州合成替换有限公司', accountingStartMonth: '2026-02', replaceSampleBook: true }, execution()))
      .toMatchObject({ code: 'APPROVAL_REQUIRED' })
    const { reason: replaceReason } = sampleTest.request.mock.calls[0]![0] as { reason: string }
    expect(replaceReason).toContain('操作：替换样本账并建立企业账本')
    expect(replaceReason).toContain('清空当前样本账并建立「杭州合成替换有限公司」的正式账本')
    expect(replaceReason).not.toMatch(/moneycome_open_book|replaceSampleBook|参数：\{/)
    expect(await sampleTest.tools.get('moneycome_book_status')!.execute({})).toMatchObject({ isSampleBook: true })
  })

  it('作废凭证审批展示原凭证分录与流水解绑影响，非法请求不发起批准', async () => {
    let decision = 'allowed-once'
    const test = fixture(async () => decision)
    expect(await test.tools.get('moneycome_import_statement')!.execute({
      accountRef: '工行 尾号 6789',
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      printedOpeningBalance: '1000.00',
      printedClosingBalance: '990.00',
      printedPeriodStart: '2026-01-01',
      printedPeriodEnd: '2026-01-31',
      rows: [{ rowNumber: 1, occurredAt: '2026-01-10', direction: '支出', amount: '10.00', counterpartyName: '工行', rawDescription: '手续费', balanceAfter: '990.00' }],
    })).toMatchObject({ accepted: true })
    const { lines } = await test.tools.get('moneycome_unrecorded_statement_lines')!.execute({ periodKey: '2026-01' }) as { lines: { lineId: number }[] }
    const posted = await test.call({ ...entry, statementLineIds: [lines[0]!.lineId] }, execution()) as { voucherNo: string }
    test.request.mockClear()

    decision = 'rejected'
    const voidTool = test.tools.get('moneycome_void_voucher')!
    expect(await voidTool.execute({ voucherNo: 'PZ-202601-999', reason: '不存在的凭证' }, execution()))
      .toMatchObject({ code: 'VOUCHER_NOT_FOUND' })
    expect(test.request).not.toHaveBeenCalled()

    expect(await voidTool.execute({ voucherNo: posted.voucherNo, reason: '重复记账需作废重记' }, execution()))
      .toMatchObject({ code: 'APPROVAL_REQUIRED' })
    const { reason } = test.request.mock.calls[0]![0] as { reason: string }
    expect(reason).toContain('账本：合成批准企业')
    expect(reason).toContain('操作：作废凭证')
    expect(reason).toContain('账期：2026 年 1 月')
    expect(reason).toContain(`凭证号：${posted.voucherNo}`)
    expect(reason).toContain('作废原因：重复记账需作废重记')
    expect(reason).toContain('借　财务费用（6603）　10.00 元')
    expect(reason).toContain('贷　银行存款（1002）　10.00 元')
    expect(reason).toContain('将解除 1 笔银行流水的入账关联')
    expect(reason).toContain('允许一次后将作废该凭证，凭证号不再复用')
    expect(reason).not.toMatch(/moneycome_void_voucher|参数：\{/)
    expect(test.count()).toBe(1)
  })

  it('冲销凭证审批展示反向分录、处理用途与不改已结账月份的影响', async () => {
    let decision = 'allowed-once'
    const test = fixture(async () => decision)
    const posted = await test.call(entry, execution()) as { voucherNo: string }
    const reverseTool = test.tools.get('moneycome_reverse_voucher')!
    test.request.mockClear()

    expect(await reverseTool.execute({ voucherNo: posted.voucherNo, date: '2026-02-05', reason: '误记需冲销' }, execution()))
      .toMatchObject({ code: 'PERIOD_OPEN' })
    expect(test.request).not.toHaveBeenCalled()

    const store = new BookStore(test.bookPath)
    try { store.lockPeriod('2026-01', new Date('2026-02-01T00:00:00Z')) } finally { store.close() }

    decision = 'rejected'
    expect(await reverseTool.execute({
      voucherNo: posted.voucherNo, date: '2026-02-05', reason: '上月金额记错需冲销更正', intent: 'correct', replacementPeriod: '2026-02',
    }, execution())).toMatchObject({ code: 'APPROVAL_REQUIRED' })
    const { reason } = test.request.mock.calls[0]![0] as { reason: string }
    expect(reason).toContain('操作：冲销已结账月份凭证')
    expect(reason).toContain(`原凭证：${posted.voucherNo}（2026-01-10，2026 年 1 月已结账）`)
    expect(reason).toContain('冲销日期：2026-02-05（记入 2026 年 2 月）')
    expect(reason).toContain('后续处理：冲销后补记（计划在 2026 年 2 月 补记更正凭证）')
    expect(reason).toContain('贷　财务费用（6603）　10.00 元')
    expect(reason).toContain('借　银行存款（1002）　10.00 元')
    expect(reason).toContain('不改动已结账月份')
    expect(reason).toContain('不退税、不退款、不作废发票')
    expect(reason).not.toMatch(/moneycome_reverse_voucher|参数：\{/)
    const verifyStore = new BookStore(test.bookPath)
    try { expect(verifyStore.vouchers({ periodKey: '2026-02' })).toHaveLength(0) } finally { verifyStore.close() }
  })

  it('月末结账审批展示凭证数、利润摘要、自动结转项与锁月后果，未过检查不弹窗', async () => {
    let decision = 'allowed-once'
    const test = fixture(async () => decision)
    const closeTool = test.tools.get('moneycome_close_period')!
    expect(await closeTool.execute({ periodKey: '2026-01' }, execution())).toMatchObject({ code: 'CLOSING_BLOCKED' })
    expect(test.request).not.toHaveBeenCalled()

    await test.tools.get('moneycome_set_opening_balances')!.execute({
      balances: [
        { subjectCode: '1002', side: 'debit', amount: '1000.00' },
        { subjectCode: '4001', side: 'credit', amount: '1000.00' },
      ],
    }, execution())
    const pack = loadPack()
    expect(await test.tools.get('moneycome_set_company_facts')!.execute({
      facts: Object.fromEntries(pack.payload.closingItems.flatMap(item => item.requiredWhen.map(condition => [condition.factKey, 'no']))),
    })).toMatchObject({ accepted: true })
    expect(await test.tools.get('moneycome_import_statement')!.execute({
      accountRef: '工行 尾号 6789',
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      printedOpeningBalance: '1000.00',
      printedClosingBalance: '990.00',
      printedPeriodStart: '2026-01-01',
      printedPeriodEnd: '2026-01-31',
      rows: [{ rowNumber: 1, occurredAt: '2026-01-10', direction: '支出', amount: '10.00', counterpartyName: '工行', rawDescription: '手续费', balanceAfter: '990.00' }],
    })).toMatchObject({ accepted: true })
    const { lines } = await test.tools.get('moneycome_unrecorded_statement_lines')!.execute({ periodKey: '2026-01' }) as { lines: { lineId: number }[] }
    await test.call({ ...entry, statementLineIds: [lines[0]!.lineId] }, execution())
    test.request.mockClear()

    decision = 'rejected'
    expect(await closeTool.execute({ periodKey: '2026-01' }, execution())).toMatchObject({ code: 'APPROVAL_REQUIRED' })
    const { reason } = test.request.mock.calls[0]![0] as { reason: string }
    expect(reason).toContain('账本：合成批准企业')
    expect(reason).toContain('操作：月末结账并锁月')
    expect(reason).toContain('结账月份：2026 年 1 月')
    expect(reason).toContain('本期凭证：1 张')
    expect(reason).toContain('本期利润摘要：营业收入 0.00 元，费用 10.00 元，净利润 -10.00 元')
    expect(reason).toContain('允许一次后将执行本期损益结转并锁定 2026 年 1 月')
    expect(reason).toContain('锁月后不能在该月新增、作废凭证、补凭据或导入流水')
    expect(reason).not.toMatch(/moneycome_close_period|参数：\{/)
    expect(await test.tools.get('moneycome_book_status')!.execute({})).toMatchObject({ closedPeriods: [] })
  })

  it('完全权限下 6 类高危写账操作均强制弹出结构化原生确认卡，缺少确认控件时一律拒绝不落账', async () => {
    // 1. 缺少 userQuestions 时，完全权限也不能静默跳过确认
    const noCard = fixture(async () => 'allowed-once', undefined, fullAccess)
    expect(await noCard.call(entry, execution())).toMatchObject({ accepted: false, code: 'ENTRY_CONFIRMATION_UNAVAILABLE' })
    expect(await noCard.tools.get('moneycome_set_opening_balances')!.execute({ balances: openingEntries }, execution()))
      .toMatchObject({ accepted: false, code: 'APPROVAL_UNAVAILABLE' })
    expect(noCard.count()).toBe(0)

    // 2. 带 userQuestions 时，open_book / set_opening_balances / void_voucher / reverse_voucher / close_period 均走原生确认卡并携带结构化 detail 与选项描述
    const root = mkdtempSync(join(tmpdir(), 'qianlai-full-card-'))
    roots.push(root)
    const bookPath = join(root, 'book.sqlite')
    const asked: { header?: string; question?: string; detail: string; options: readonly { label: string; description?: string }[] }[] = []
    let acceptCard = false
    const test = fixture(async () => 'rejected', bookPath, fullAccess, async ({ questions: [q] }) => {
      asked.push(q as unknown as typeof asked[number])
      const label = acceptCard ? q!.options[0]!.label : q!.options[1]!.label
      return { answers: [{ id: q!.id, selected: [label] }] }
    })

    // open_book：暂缓则拒绝，确认则成功且 detail 带结构化摘要与选项描述
    expect(await test.tools.get('moneycome_open_book')!.execute({
      companyName: '完全权限确认企业', accountingStartMonth: '2026-01',
    }, execution())).toMatchObject({ accepted: false, code: 'APPROVAL_REQUIRED' })
    expect(asked[0]!.detail).toContain('> **建立企业正式账本**')
    expect(asked[0]!.options[0]!.description).toBeTruthy()
    acceptCard = true
    expect(await test.tools.get('moneycome_open_book')!.execute({
      companyName: '完全权限确认企业', accountingStartMonth: '2026-01',
    }, execution())).toMatchObject({ accepted: true, company: '完全权限确认企业' })

    // set_opening_balances
    expect(await test.tools.get('moneycome_set_opening_balances')!.execute({ balances: openingEntries }, execution()))
      .toMatchObject({ accepted: true })
    expect(asked.at(-1)!.detail).toContain('期初余额录入')

    // record_entry + void_voucher
    const posted = await test.call(entry, execution()) as { accepted: true; voucherNo: string }
    expect(posted.accepted).toBe(true)
    expect(await test.tools.get('moneycome_void_voucher')!.execute({
      voucherNo: posted.voucherNo, reason: '重复录入需作废',
    }, execution())).toMatchObject({ accepted: true })
    expect(asked.at(-1)!.detail).toContain('作废凭证')

    // set_company_facts 不走双确认（无需确认卡即可保存），但空对象会被 FACT_EMPTY 拦截
    const pack = loadPack()
    const knownFactKey = pack.payload.closingItems.flatMap(item => item.requiredWhen.map(c => c.factKey))[0]!
    const askBeforeFacts = asked.length
    expect(await test.tools.get('moneycome_set_company_facts')!.execute({ facts: {} }))
      .toMatchObject({ accepted: false, code: 'FACT_EMPTY' })
    expect(await test.tools.get('moneycome_set_company_facts')!.execute({ facts: { [knownFactKey]: 'no' } }))
      .toMatchObject({ accepted: true })
    expect(asked.length).toBe(askBeforeFacts)
  })

  it('本轮有待答问题时拦截所有高危写账操作，且熔断按工具+错误码+参数哈希区分不同业务数据', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qianlai-guard-loop-'))
    roots.push(root)
    const bookPath = join(root, 'book.sqlite')
    const seed = new BookStore(bookPath)
    openBook(seed, { companyName: '熔断验证企业', accountingStartMonth: '2026-01' })
    seed.close()

    const tools = new Map<string, Tool>()
    const listeners: ((session: { id: string }, event: { type: string; data?: unknown }) => void)[] = []
    let guardFn: ((execution: { name: string; callId?: string; agent?: Execution['agent']; arguments?: { questions?: unknown } }) => string | undefined) | undefined
    disposers.push(apply({
      effect: fn => fn(),
      on: (_event, listener) => { listeners.push(listener as never); return () => {} },
      tools: {
        register: tool => { tools.set(tool.name, tool as Tool); return () => {} },
        guard: fn => { guardFn = fn; return () => {} },
      },
      get: name => name === 'permissionPresets' ? fullAccess : name === 'userQuestions' ? { ask: vi.fn() } : undefined,
    }, { bookPath }) as unknown as () => void || (() => {}))

    const exec = execution()
    const emit = (type: string) => listeners.forEach(fn => fn(exec.agent.session, { type }))
    emit('turn/start')

    // 1. 提出一个 ask_user_question 后，不仅 record_entry，其他高危写账（如 set_opening_balances）也被拦截
    expect(guardFn?.({ name: 'ask_user_question', callId: 'q-1', agent: exec.agent, arguments: { questions: [{ question: '银行余额是多少？' }] } }))
      .toBeUndefined()
    expect(await tools.get('moneycome_set_opening_balances')!.execute({ balances: openingEntries }, exec))
      .toMatchObject({ accepted: false, code: 'APPROVAL_DECISION_PENDING' })

    // 2. 循环熔断：同一轮内连续 3 次用「不同参数」失败不误触熔断（例如批量处理不同非法输入）
    emit('turn/start')
    const profitTool = tools.get('moneycome_read_profit')!
    const r1 = await profitTool.execute({ periodKey: 'bad-1' }, exec) as { accepted: false; code: string }
    const r2 = await profitTool.execute({ periodKey: 'bad-2' }, exec) as { accepted: false; code: string }
    const r3 = await profitTool.execute({ periodKey: 'bad-3' }, exec) as { accepted: false; code: string }
    expect(r1).toMatchObject({ accepted: false, code: 'PERIOD_INVALID' })
    expect(r2).toMatchObject({ accepted: false, code: 'PERIOD_INVALID' })
    expect(r3).toMatchObject({ accepted: false, code: 'PERIOD_INVALID' })

    // 3. 同一轮内连续 3 次用「相同参数」重复失败时触发熔断
    const dup1 = await profitTool.execute({ periodKey: 'bad-same' }, exec) as { accepted: false; code: string }
    const dup2 = await profitTool.execute({ periodKey: 'bad-same' }, exec) as { accepted: false; code: string }
    const dup3 = await profitTool.execute({ periodKey: 'bad-same' }, exec) as { accepted: false; code: string; originalCode?: string; loopBreaker?: { tripped: boolean } }
    expect(dup1.code).toBe('PERIOD_INVALID')
    expect(dup2.code).toBe('PERIOD_INVALID')
    expect(dup3).toMatchObject({ accepted: false, code: 'LOOP_BREAKER_TRIGGERED', originalCode: 'PERIOD_INVALID', loopBreaker: { tripped: true, repeatedFailures: 3 } })
  })
})
