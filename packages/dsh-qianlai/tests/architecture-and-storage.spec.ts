import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { openBook, setOpeningBalances } from '../src/book.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { apply } from '../src/index.js'
import { bankSubjectCode, housingFundMetadata, optionalCompanyFactLabels, payrollAndSocialEventKinds } from '../src/pack-meta.js'
import { loadPack } from '../src/pack.js'
import { BookStore } from '../src/store.js'
import { readWorkbench } from '../src/workbench.js'

const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url))
const pack = loadPack()
const NOW = new Date('2026-12-04T02:00:00Z')
const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

describe('M3 架构重构：会计包元数据回流、WAL 非阻塞只读事务与 work_event 索引迁移', () => {
  it('从会计包动态推导银行/公积金/工资社保元数据，且 closing/book/workbench 零硬编码科目号', () => {
    expect(bankSubjectCode(pack.payload)).toBe('1002')
    expect(housingFundMetadata(pack.payload)).toEqual({
      closingItemId: 'closing.housing_fund_accrual',
      closingItemName: '住房公积金计提',
      optOutFactKey: 'entity.has_housing_fund',
      paymentEventKinds: ['housing_fund'],
      withholdingSubjectCodes: ['224104'],
    })
    expect(optionalCompanyFactLabels(pack.payload).get('entity.has_housing_fund')).toEqual(['住房公积金计提'])

    const kinds = payrollAndSocialEventKinds(pack.payload)
    expect([...kinds.payrollPaid]).toEqual(['payroll'])
    expect([...kinds.payrollAccrual]).toEqual(['closing.payroll_accrual'])
    expect([...kinds.socialPaid]).toEqual(expect.arrayContaining(['social_insurance', 'housing_fund']))
    expect([...kinds.socialAccrual]).toEqual(expect.arrayContaining(['closing.social_accrual', 'closing.housing_fund_accrual']))

    const closingSrc = readFileSync(join(SRC_DIR, 'closing.ts'), 'utf8')
    const bookSrc = readFileSync(join(SRC_DIR, 'book.ts'), 'utf8')
    const workbenchSrc = readFileSync(join(SRC_DIR, 'workbench.ts'), 'utf8')
    expect(closingSrc).not.toMatch(/['"]224104['"]|['"]closing\.housing_fund_accrual['"]/)
    expect(bookSrc).not.toMatch(/['"]entity\.has_housing_fund['"]/)
    expect(workbenchSrc).not.toMatch(/['"]1002['"]|['"]2241['"]|['"]closing\.housing_fund_accrual['"]/)
  })

  it('纯读工具与工作台走 WAL 非阻塞 BEGIN DEFERRED 只读事务，不被另一连接的 BEGIN IMMEDIATE 写锁阻塞', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qianlai-m3-wal-'))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    const bookPath = join(dir, 'book.sqlite')

    const initStore = new BookStore(bookPath)
    openBook(initStore, { companyName: '合成并发测试企业', accountingStartMonth: '2026-11' })
    setOpeningBalances(initStore, pack, [
      { subjectCode: '1002', side: 'debit', amount: '50000.00' },
      { subjectCode: '4001', side: 'credit', amount: '50000.00' },
    ], NOW)
    new CompanyOnboarding(initStore, () => NOW).status()
    initStore.close()

    // 连接 A 持有写锁（模拟另一个 DSH 窗口/工具正在执行写事务）
    const writer = new DatabaseSync(bookPath, { timeout: 200 })
    cleanups.push(() => {
      try { writer.exec('ROLLBACK') } catch { /* ignore */ }
      writer.close()
    })
    writer.exec('BEGIN IMMEDIATE')

    // 连接 B 通过插件注册的纯读工具、工作台与建档状态查询，必须全部立刻成功而不等写锁超时
    const tools = new Map<string, { execute(args: Record<string, unknown>): Promise<unknown> }>()
    let dispose = () => {}
    apply(
      { effect: fn => { dispose = fn() }, tools: { register: t => { tools.set(t.name, t); return () => {} } } },
      { bookPath },
    )
    cleanups.push(() => dispose())

    const startMs = Date.now()
    const status = await tools.get('moneycome_book_status')!.execute({})
    const balances = await tools.get('moneycome_read_balances')!.execute({ periodKey: '2026-11' })
    const readerStore = new BookStore(bookPath)
    cleanups.push(() => readerStore.close())
    const wb = readWorkbench(readerStore, pack, NOW, '2026-11')
    const onboardingView = new CompanyOnboarding(readerStore, () => NOW).status()
    const elapsedMs = Date.now() - startMs

    expect(status).toMatchObject({ accepted: true, company: '合成并发测试企业' })
    expect(balances).toMatchObject({ accepted: true })
    expect(wb.accepted).toBe(true)
    expect(onboardingView.step).toBeGreaterThanOrEqual(1)
    // 如果落入了 BEGIN IMMEDIATE 写锁争抢，会卡满 5000ms busy_timeout 后失败；只读事务应毫秒级返回
    expect(elapsedMs).toBeLessThan(2000)
  })

  it('旧版无索引账本打开时自动幂等补建 work_event 表达式索引，按 operation/periodKey/subKey 走索引检索且兼容 user_version=10', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qianlai-m3-mig-'))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    const bookPath = join(dir, 'book.sqlite')

    const seed = new BookStore(bookPath)
    seed.close()

    // 模拟旧版无索引账本（删掉 3 个索引并写入存量 work_event 记录）
    const raw = new DatabaseSync(bookPath)
    raw.exec(`
      DROP INDEX IF EXISTS work_event_op_id;
      DROP INDEX IF EXISTS work_event_op_period_id;
      DROP INDEX IF EXISTS work_event_op_sub_period_id;
      INSERT INTO work_event (operation, request_json, result_json, created_at)
      VALUES
        ('local-work:benefit-contribution', '{"benefit":"housing","periodKey":"2026-11"}', '{"revision":1}', '2026-11-28T00:00:00Z'),
        ('local-work:benefit-contribution', '{"benefit":"insurance","periodKey":"2026-11"}', '{"revision":1}', '2026-11-28T00:00:00Z'),
        ('local-work:tax', '{"action":"attach","kind":"vat","periodKey":"2026-10"}', '{"ok":true}', '2026-11-10T00:00:00Z');
    `)
    raw.close()

    const upgraded = new BookStore(bookPath)
    cleanups.push(() => upgraded.close())

    const housing = upgraded.workEventsByOperation('local-work:benefit-contribution', { periodKey: '2026-11', subKey: 'housing' })
    expect(housing).toHaveLength(1)
    expect(housing[0]!.request).toEqual({ benefit: 'housing', periodKey: '2026-11' })

    const octTax = upgraded.workEventsByOperation('local-work:tax', { periodKey: '2026-10', subKey: 'vat' })
    expect(octTax).toHaveLength(1)

    upgraded.recordWork('local-work:payroll-draft', { periodKey: '2026-12' }, { rows: [] }, NOW)
    expect(upgraded.workEventsByOperation('local-work:payroll-draft', { periodKey: '2026-12' })).toHaveLength(1)

    const inspectDb = new DatabaseSync(bookPath, { readOnly: true })
    cleanups.push(() => inspectDb.close())
    expect((inspectDb.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(10)
    const plan = inspectDb.prepare(`
      EXPLAIN QUERY PLAN
      SELECT id FROM work_event
      WHERE operation = 'local-work:benefit-contribution'
        AND COALESCE(json_extract(request_json, '$.benefit'), json_extract(request_json, '$.kind'), json_extract(request_json, '$.action')) = 'housing'
        AND json_extract(request_json, '$.periodKey') = '2026-11'
      ORDER BY id DESC
    `).all() as { detail: string }[]
    expect(plan.map(p => p.detail).join(' ')).toMatch(/USING (?:COVERING )?INDEX work_event_op_sub_period_id/)
  })
})
