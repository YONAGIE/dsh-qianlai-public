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
    expect((inspectDb.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(11)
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

  it('文件型账本自动将新写入的 PDF 原件与 XLSX 报表剥离至内容寻址 blobs/，并无缝兼容老库 inline BLOB 及在线外置迁移', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qianlai-blob-store-'))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    const bookPath = join(dir, 'book.sqlite')

    const store = new BookStore(bookPath)
    cleanups.push(() => store.close())

    const mat1 = store.saveWorkMaterial('fp-pdf-1', '2026-11-测试发票.pdf', 'read', null)
    const mat2 = store.saveWorkMaterial('fp-pdf-2', '2026-11-同内容副本.pdf', 'read', null)
    const pdfPayload = Buffer.from('%PDF-1.7\n' + 'A'.repeat(4096))
    const xlsxPayload = Buffer.from('PK\x03\x04' + 'B'.repeat(4096))

    store.saveWorkMaterialOriginal(mat1.id, pdfPayload)
    // 同内容二次保存走内容寻址去重
    store.saveWorkMaterialOriginal(mat2.id, pdfPayload)
    store.saveReportArtifact({
      id: '11111111-1111-4111-8111-111111111111',
      kind: 'financial',
      periodKey: '2026-11',
      version: 1,
      fingerprint: 'fp-rep-1',
      fileName: '2026-11-月度财务报表-v1.xlsx',
      createdAt: NOW.toISOString(),
    }, xlsxPayload)

    // 读取完全无损
    expect(store.hasWorkMaterialOriginal(mat1.id)).toBe(true)
    expect(Buffer.from(store.workMaterialOriginal(mat1.id)!).equals(pdfPayload)).toBe(true)
    expect(Buffer.from(store.workMaterialOriginal(mat2.id)!).equals(pdfPayload)).toBe(true)
    const rep = store.reportArtifact('11111111-1111-4111-8111-111111111111')
    expect(rep && Buffer.from(rep.content).equals(xlsxPayload)).toBe(true)

    // SQLite 行内 content 已清空（仅 0 字节），实际去重落盘 2 个外置文件
    const rawCheck = new DatabaseSync(bookPath, { readOnly: true })
    cleanups.push(() => rawCheck.close())
    const inlineOrigBytes = (rawCheck.prepare('SELECT SUM(length(content)) AS s FROM work_material_original').get() as { s: number }).s
    const inlineRepBytes = (rawCheck.prepare('SELECT SUM(length(content)) AS s FROM report_artifact').get() as { s: number }).s
    expect(inlineOrigBytes).toBe(0)
    expect(inlineRepBytes).toBe(0)
    const summary = store.blobStorageSummary()
    expect(summary.external.referencedCount).toBe(2)
    expect(summary.external.presentCount).toBe(2)
    expect(summary.external.missingHashes).toEqual([])
    expect(summary.inlineCount).toBe(0)

    // 模拟历史老库直接插入的 inline BLOB 行：无缝兼容读取 + 支持一键外置迁移
    const matLegacy = store.saveWorkMaterial('fp-legacy', '老版本库内原件.pdf', 'read', null)
    const legacyBytes = Buffer.from('%PDF-1.4-legacy-inline-content')
    const rawWriter = new DatabaseSync(bookPath)
    rawWriter.prepare('INSERT INTO work_material_original (material_id, content) VALUES (?, ?)').run(matLegacy.id, legacyBytes)
    rawWriter.close()

    expect(store.hasWorkMaterialOriginal(matLegacy.id)).toBe(true)
    expect(Buffer.from(store.workMaterialOriginal(matLegacy.id)!).equals(legacyBytes)).toBe(true)
    expect(store.blobStorageSummary().inlineCount).toBe(1)

    const migrated = store.migrateInlineBlobsToFiles()
    expect(migrated.migrated).toBe(1)
    expect(migrated.migratedBytes).toBe(legacyBytes.byteLength)
    expect(store.blobStorageSummary().inlineCount).toBe(0)
    expect(Buffer.from(store.workMaterialOriginal(matLegacy.id)!).equals(legacyBytes)).toBe(true)
  })

  it('36 工具目录完整注册且描述与 Schema 总字符预算收敛（防回归膨胀）', () => {
    const tools: { name: string; description: string; parameters: object }[] = []
    let dispose = () => {}
    try {
      apply({
        effect: fn => { dispose = fn() },
        tools: { register: t => { tools.push(t); return () => {} } },
      }, { bookPath: ':memory:' })
    } finally {
      dispose()
    }

    expect(tools).toHaveLength(36)
    expect(new Set(tools.map(t => t.name)).size).toBe(36)
    const descChars = tools.reduce((sum, t) => sum + t.description.length, 0)
    const schemaChars = tools.reduce((sum, t) => sum + JSON.stringify(t.parameters).length, 0)
    expect(descChars).toBeLessThan(3_200)
    expect(descChars + schemaChars).toBeLessThan(22_000)

    const uploadTool = tools.find(t => t.name === 'moneycome_read_upload')
    expect(uploadTool?.description).toContain('XML')
    expect(uploadTool?.description).toContain('OFD')
  })
})
