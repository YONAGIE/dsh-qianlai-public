import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { createDiagnosticLogger, extractSafeToolMeta, readRecentDiagnostics, summarizeDiagnostics } from '../src/diagnostics.js'
import { apply } from '../src/index.js'
import { BookStore } from '../src/store.js'

const DOCTOR_SCRIPT = fileURLToPath(new URL('../../../scripts/doctor-book.mjs', import.meta.url))
const tempDirs: string[] = []

function makeTempDir(prefix = 'qianlai-diag-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('脱敏本地诊断日志与 pnpm doctor 自检工具', () => {
  it('严格白名单脱敏：绝不写入企业名、税号、金额、文件名或异常详情，并支持按上限自动滚动', () => {
    const dir = makeTempDir()
    const bookPath = join(dir, 'book.sqlite')
    const logger = createDiagnosticLogger(bookPath, { maxBytes: 1200 })
    expect(logger.logPath).toBe(join(dir, 'diagnostics.log'))

    const meta = extractSafeToolMeta({
      accepted: true,
      format: 'pdf',
      totalPages: 3,
      ocrEngine: 'winrt-ocr',
      structured: { kind: 'invoice', verified: true, sellerName: '绝对不能落盘的供应商有限公司', amount: '99999.99' },
      fileName: '绝密工资单_王芳.pdf',
      taxId: '91330106MA2SECRET1',
      text: '王芳 实发 5970.00',
      imageAttachments: [{}],
      truncated: false,
    })
    expect(meta).toEqual({
      format: 'pdf',
      pages: 3,
      structuredKind: 'invoice',
      structuredVerified: true,
      ocrEngine: 'winrt-ocr',
      hasImages: true,
      truncated: false,
    })

    for (let i = 0; i < 15; i += 1) {
      logger.record({
        kind: 'upload',
        name: 'moneycome_read_upload',
        ok: i % 3 !== 0,
        ...(i % 3 === 0 ? { code: 'FILE_PARSE_FAILED' } : {}),
        durationMs: 120 + i * 10,
        txMode: 'async',
        channel: 'desktop',
        ...(meta ? { meta } : {}),
      })
    }

    // 触发了日志滚动（.1 备份存在），且主日志与滚动日志均不含任何敏感信息
    expect(existsSync(join(dir, 'diagnostics.log'))).toBe(true)
    expect(existsSync(join(dir, 'diagnostics.log.1'))).toBe(true)
    const raw = readFileSync(join(dir, 'diagnostics.log'), 'utf8') + readFileSync(join(dir, 'diagnostics.log.1'), 'utf8')
    expect(raw).not.toMatch(/绝对不能落盘|绝密工资单|王芳|99999|5970|91330106MA2SECRET1/)

    const recent = readRecentDiagnostics(join(dir, 'diagnostics.log'))
    expect(recent.length).toBeGreaterThan(0)
    const summary = summarizeDiagnostics(recent)
    expect(summary.eventCount).toBe(recent.length)
    expect(summary.ocrEngines['winrt-ocr']).toBe(recent.length)
  })

  it('内存库不落盘诊断日志；文件账本通过工具调用自动写入脱敏诊断并可由 doctor-book 导出与外置迁移', async () => {
    const memLogger = createDiagnosticLogger(':memory:')
    expect(memLogger.logPath).toBeNull()

    const root = makeTempDir('qianlai-doctor-')
    const homeDir = join(root, 'dsh-home')
    const moneycomeDir = join(homeDir, 'moneycome')
    mkdirSync(moneycomeDir, { recursive: true })
    const bookPath = join(moneycomeDir, 'book.sqlite')

    // 通过真实插件 apply 注册工具并调用一次，自动产生脱敏 diagnostics.log
    const tools = new Map<string, { execute(args: Record<string, unknown>): Promise<unknown> }>()
    let dispose = () => {}
    try {
      apply({
        effect: fn => { dispose = fn() },
        tools: { register: t => { tools.set(t.name, t); return () => {} } },
      }, { bookPath })
      const res = await tools.get('moneycome_book_status')!.execute({})
      expect(res).toMatchObject({ accepted: false, code: 'NO_BOOK' })
    } finally {
      dispose()
    }

    // 写入一条历史 inline BLOB 原件 + 一个孤立 blob 文件，验证 doctor --migrate-blobs --prune-blobs --out
    const store = new BookStore(bookPath)
    store.createCompany({ name: '绝密脱敏测试公司', taxId: '91330106MA2HIDE001', accountingStartMonth: '2026-11', isSample: false })
    const mat = store.saveWorkMaterial('fp-doc-1', '绝密原件.pdf', 'read', null)
    store.close()

    const rawDb = new DatabaseSync(bookPath)
    rawDb.prepare('INSERT INTO work_material_original (material_id, content) VALUES (?, ?)').run(mat.id, Buffer.from('%PDF-1.7-inline-legacy'))
    rawDb.close()

    const orphanShard = join(moneycomeDir, 'blobs', 'aa')
    mkdirSync(orphanShard, { recursive: true })
    const orphanHash = 'a'.repeat(64)
    writeFileSync(join(orphanShard, orphanHash), Buffer.from('orphan-data'))

    const outReport = join(root, 'doctor-export.json')
    const stdout = execFileSync(
      process.execPath,
      [DOCTOR_SCRIPT, '--home', homeDir, '--migrate-blobs', '--prune-blobs', '--out', outReport],
      { encoding: 'utf8', windowsHide: true },
    )
    const report = JSON.parse(stdout) as {
      sanitized: boolean
      ledger: { integrityCheck: string; schemaVersion: number; hasCompany: boolean }
      migration: { migrated: number }
      blobs: { referencedCount: number; presentCount: number; missingCount: number; inlineCount: number; prunedCount: number }
      diagnostics: { present: boolean; eventCount: number; errorCodes: Record<string, number> }
    }

    expect(report.sanitized).toBe(true)
    expect(report.ledger.integrityCheck).toBe('ok')
    expect(report.ledger.schemaVersion).toBe(11)
    expect(report.ledger.hasCompany).toBe(true)
    expect(report.migration.migrated).toBe(1)
    expect(report.blobs.referencedCount).toBe(1)
    expect(report.blobs.presentCount).toBe(1)
    expect(report.blobs.missingCount).toBe(0)
    expect(report.blobs.inlineCount).toBe(0)
    expect(report.blobs.prunedCount).toBe(1)
    expect(report.diagnostics.present).toBe(true)
    expect(report.diagnostics.eventCount).toBeGreaterThanOrEqual(1)
    expect(report.diagnostics.errorCodes.NO_BOOK).toBeGreaterThanOrEqual(1)

    // 确认导出的排错报告严守脱敏，不泄露任何企业名、税号或文件名
    const exportedText = readFileSync(outReport, 'utf8')
    expect(exportedText).not.toMatch(/绝密脱敏测试公司|91330106MA2HIDE001|绝密原件/)
  })
})
