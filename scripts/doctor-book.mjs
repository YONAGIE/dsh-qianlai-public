/**
 * 钱来张姐 · 本地环境与账本脱敏诊断自检工具（pnpm doctor:book）
 *
 * 严格脱敏原则：绝不输出企业名称、税号、金额、凭证摘要、银行账号、员工姓名或文件路径中的业务信息；
 * 仅检查运行环境、SQLite 完整性、外置原件仓 blobs/ 一致性与 diagnostics.log 脱敏聚合统计，
 * 并支持 --migrate-blobs 安全外置老库内残留的 inline BLOB，以及 --out 导出可安全发送给研发的排错报告。
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { arch, homedir, platform, release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const SHA256_HEX = /^[0-9a-f]{64}$/
const SQLITE_BUSY_TIMEOUT_MS = 5000
const EMPTY_BLOB = new Uint8Array(0)

export function resolveDshHome(homeDir) {
  return resolve(homeDir ?? process.env.DSH_HOME ?? join(homedir(), '.dsh'))
}

function checkPackage(pkgName) {
  try {
    const req = createRequire(new URL('../packages/dsh-qianlai/package.json', import.meta.url))
    const pkgFile = req.resolve(`${pkgName}/package.json`)
    const manifest = JSON.parse(readFileSync(pkgFile, 'utf8'))
    return { installed: true, version: String(manifest.version ?? 'unknown') }
  } catch {
    return { installed: false, version: null }
  }
}

function summarizeDiagnosticLog(logPath) {
  if (!existsSync(logPath)) {
    return { present: false, sizeBytes: 0, eventCount: 0, errorCount: 0, errorCodes: {}, ocrEngines: {}, p50DurationMs: 0, p95DurationMs: 0 }
  }
  const sizeBytes = statSync(logPath).size
  const lines = readFileSync(logPath, 'utf8').split(/\r?\n/).filter(Boolean).slice(-500)
  const errorCodes = {}
  const ocrEngines = {}
  const durations = []
  let eventCount = 0
  let errorCount = 0
  for (const line of lines) {
    try {
      const ev = JSON.parse(line)
      if (typeof ev?.name !== 'string' || typeof ev?.ok !== 'boolean') continue
      eventCount += 1
      if (typeof ev.durationMs === 'number' && Number.isFinite(ev.durationMs)) durations.push(Math.round(ev.durationMs))
      if (!ev.ok) {
        errorCount += 1
        const code = typeof ev.code === 'string' ? ev.code : 'UNKNOWN_ERROR'
        errorCodes[code] = (errorCodes[code] ?? 0) + 1
      }
      if (typeof ev.meta?.ocrEngine === 'string') {
        ocrEngines[ev.meta.ocrEngine] = (ocrEngines[ev.meta.ocrEngine] ?? 0) + 1
      }
    } catch {
      // 跳过损坏行
    }
  }
  durations.sort((a, b) => a - b)
  const pct = (p) => (durations.length === 0 ? 0 : durations[Math.min(durations.length - 1, Math.floor((durations.length - 1) * p))])
  return {
    present: true,
    sizeBytes,
    eventCount,
    errorCount,
    errorCodes,
    ocrEngines,
    p50DurationMs: pct(0.5),
    p95DurationMs: pct(0.95),
  }
}

function writeBlobAtomic(blobsDir, content) {
  const sha256 = createHash('sha256').update(content).digest('hex')
  const shardDir = join(blobsDir, sha256.slice(0, 2))
  const target = join(shardDir, sha256)
  if (existsSync(target) && statSync(target).size === content.byteLength) {
    return { sha256, size: content.byteLength }
  }
  mkdirSync(shardDir, { recursive: true })
  const tempPath = join(shardDir, `.${sha256}.tmp-${randomUUID()}`)
  try {
    writeFileSync(tempPath, content)
    renameSync(tempPath, target)
  } catch (error) {
    rmSync(tempPath, { force: true })
    if (existsSync(target) && statSync(target).size === content.byteLength) {
      return { sha256, size: content.byteLength }
    }
    throw error
  }
  return { sha256, size: content.byteLength }
}

function migrateLegacyInlineBlobs(dbPath, blobsDir) {
  const db = new DatabaseSync(dbPath, { timeout: SQLITE_BUSY_TIMEOUT_MS })
  let migrated = 0
  let migratedBytes = 0
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)))
    const hasColumn = (table, col) =>
      tables.has(table) && db.prepare(`PRAGMA table_info(${table})`).all().some((c) => String(c.name) === col)
    db.exec('BEGIN IMMEDIATE')
    try {
      if (hasColumn('work_material_original', 'blob_sha256')) {
        const rows = db.prepare('SELECT material_id AS id, content FROM work_material_original WHERE blob_sha256 IS NULL AND length(content) > 0').all()
        for (const row of rows) {
          const stored = writeBlobAtomic(blobsDir, row.content)
          db.prepare('UPDATE work_material_original SET content = ?, blob_sha256 = ?, blob_size = ? WHERE material_id = ?')
            .run(EMPTY_BLOB, stored.sha256, stored.size, row.id)
          migrated += 1
          migratedBytes += stored.size
        }
      }
      if (hasColumn('report_artifact', 'blob_sha256')) {
        const rows = db.prepare('SELECT id, content FROM report_artifact WHERE blob_sha256 IS NULL AND length(content) > 0').all()
        for (const row of rows) {
          const stored = writeBlobAtomic(blobsDir, row.content)
          db.prepare('UPDATE report_artifact SET content = ?, blob_sha256 = ?, blob_size = ? WHERE id = ?')
            .run(EMPTY_BLOB, stored.sha256, stored.size, row.id)
          migrated += 1
          migratedBytes += stored.size
        }
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return { migrated, migratedBytes }
  } finally {
    db.close()
  }
}

function countOrphanBlobs(blobsDir, referencedSet, prune = false) {
  if (!existsSync(blobsDir)) return { totalFiles: 0, orphanCount: 0, prunedCount: 0 }
  let totalFiles = 0
  let orphanCount = 0
  let prunedCount = 0
  for (const shard of readdirSync(blobsDir, { withFileTypes: true })) {
    if (!shard.isDirectory() || !/^[0-9a-f]{2}$/.test(shard.name)) continue
    const shardDir = join(blobsDir, shard.name)
    for (const entry of readdirSync(shardDir, { withFileTypes: true })) {
      if (!entry.isFile() || !SHA256_HEX.test(entry.name)) continue
      totalFiles += 1
      if (!referencedSet.has(entry.name)) {
        orphanCount += 1
        if (prune) {
          rmSync(join(shardDir, entry.name), { force: true })
          prunedCount += 1
        }
      }
    }
  }
  return { totalFiles, orphanCount, prunedCount }
}

export function runDoctor(options = {}) {
  const homeDir = resolveDshHome(options.homeDir)
  const moneycomeDir = join(homeDir, 'moneycome')
  const dbPath = join(moneycomeDir, 'book.sqlite')
  const blobsDir = join(moneycomeDir, 'blobs')
  const logPath = join(moneycomeDir, 'diagnostics.log')

  const environment = {
    nodeVersion: process.version,
    platform: platform(),
    arch: arch(),
    osRelease: release(),
    dependencies: {
      'playwright-core': checkPackage('playwright-core'),
      '@napi-rs/canvas': checkPackage('@napi-rs/canvas'),
      'pdfjs-dist': checkPackage('pdfjs-dist'),
    },
  }

  let migrationResult = null
  if (options.migrateBlobs && existsSync(dbPath)) {
    migrationResult = migrateLegacyInlineBlobs(dbPath, blobsDir)
  }

  let ledger = { present: false }
  let blobs = { referencedCount: 0, presentCount: 0, missingCount: 0, totalBytes: 0, inlineCount: 0, inlineBytes: 0, orphanCount: 0, prunedCount: 0 }
  const recommendations = []

  if (existsSync(dbPath) && statSync(dbPath).isFile()) {
    const db = new DatabaseSync(dbPath, { readOnly: true, timeout: SQLITE_BUSY_TIMEOUT_MS })
    try {
      const checkRows = db.prepare('PRAGMA integrity_check').all()
      const checkVals = checkRows.map((r) => String(Object.values(r)[0] ?? ''))
      const integrityOk = checkVals.length === 1 && checkVals[0] === 'ok'
      const journalMode = String(db.prepare('PRAGMA journal_mode').get()?.journal_mode ?? 'unknown')
      const schemaVersion = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0)
      const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)))
      const scalar = (sql) => Number(db.prepare(sql).get()?.total ?? 0)
      const hasColumn = (table, col) =>
        tables.has(table) && db.prepare(`PRAGMA table_info(${table})`).all().some((c) => String(c.name) === col)

      ledger = {
        present: true,
        sizeBytes: statSync(dbPath).size,
        integrityCheck: integrityOk ? 'ok' : 'failed',
        journalMode,
        schemaVersion,
        hasCompany: tables.has('company') ? scalar('SELECT COUNT(*) AS total FROM company') > 0 : false,
        counts: {
          vouchers: tables.has('voucher') ? scalar('SELECT COUNT(*) AS total FROM voucher') : 0,
          activeVouchers: tables.has('voucher') ? scalar('SELECT COUNT(*) AS total FROM voucher WHERE voided_at IS NULL') : 0,
          statementLines: tables.has('statement_line') ? scalar('SELECT COUNT(*) AS total FROM statement_line') : 0,
          workEvents: tables.has('work_event') ? scalar('SELECT COUNT(*) AS total FROM work_event') : 0,
          materialOriginals: tables.has('work_material_original') ? scalar('SELECT COUNT(*) AS total FROM work_material_original') : 0,
          reportArtifacts: tables.has('report_artifact') ? scalar('SELECT COUNT(*) AS total FROM report_artifact') : 0,
        },
      }
      if (!integrityOk) recommendations.push('SQLite 完整性校验未通过，建议立即使用最近健康备份恢复账本。')

      const referenced = new Set()
      let inlineCount = 0
      let inlineBytes = 0
      for (const table of ['work_material_original', 'report_artifact']) {
        if (!tables.has(table)) continue
        if (hasColumn(table, 'blob_sha256')) {
          for (const row of db.prepare(`SELECT blob_sha256 AS hash FROM ${table} WHERE blob_sha256 IS NOT NULL`).all()) {
            const hash = String(row.hash ?? '').toLowerCase()
            if (SHA256_HEX.test(hash)) referenced.add(hash)
          }
          const inlineRow = db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(length(content)), 0) AS bytes FROM ${table} WHERE blob_sha256 IS NULL AND length(content) > 0`).get()
          inlineCount += Number(inlineRow?.c ?? 0)
          inlineBytes += Number(inlineRow?.bytes ?? 0)
        } else {
          const inlineRow = db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(length(content)), 0) AS bytes FROM ${table} WHERE length(content) > 0`).get()
          inlineCount += Number(inlineRow?.c ?? 0)
          inlineBytes += Number(inlineRow?.bytes ?? 0)
        }
      }

      let presentCount = 0
      let missingCount = 0
      let totalBytes = 0
      for (const hash of referenced) {
        const file = join(blobsDir, hash.slice(0, 2), hash)
        if (existsSync(file) && statSync(file).isFile()) {
          presentCount += 1
          totalBytes += statSync(file).size
        } else {
          missingCount += 1
        }
      }
      const orphanInfo = countOrphanBlobs(blobsDir, referenced, Boolean(options.pruneBlobs))
      blobs = {
        referencedCount: referenced.size,
        presentCount,
        missingCount,
        totalBytes,
        inlineCount,
        inlineBytes,
        orphanCount: orphanInfo.orphanCount,
        prunedCount: orphanInfo.prunedCount,
      }
      if (missingCount > 0) recommendations.push(`检测到 ${missingCount} 个缺失的外置原件文件，请核查备份恢复或补传对应材料。`)
      if (inlineCount > 0) recommendations.push(`当前账本内仍有 ${inlineCount} 份历史库内原件/报表（${inlineBytes} 字节），可运行 pnpm doctor:book -- --migrate-blobs 安全外置瘦身。`)
    } finally {
      db.close()
    }
  }

  const diagnostics = summarizeDiagnosticLog(logPath)
  if (!environment.dependencies['@napi-rs/canvas'].installed) {
    recommendations.push('未检测到 @napi-rs/canvas 原生渲染组件，PDF 图像读取可能受影响，请重新安装依赖。')
  }
  if (!environment.dependencies['playwright-core'].installed) {
    recommendations.push('未检测到 playwright-core，电子税务局扫码建档功能将不可用。')
  }

  const report = {
    schemaVersion: 1,
    generatedAt: (options.now instanceof Date ? options.now : new Date()).toISOString(),
    sanitized: true,
    environment,
    ledger,
    blobs,
    ...(migrationResult ? { migration: migrationResult } : {}),
    diagnostics,
    recommendations,
  }

  if (options.outFile) {
    const outPath = resolve(options.outFile)
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  }

  return report
}

function usage() {
  return [
    '钱来张姐 · 本地环境与账本脱敏诊断自检工具',
    '',
    '用法:',
    '  pnpm doctor:book -- [--home <DSH_HOME>] [--out <诊断报告.json>] [--migrate-blobs] [--prune-blobs]',
    '',
    '参数:',
    '  --home <dir>      指定 DSH_HOME 目录（默认读取 DSH_HOME 或 ~/.dsh）',
    '  --out <file>      将严格脱敏的诊断 JSON 报告导出至指定文件',
    '  --migrate-blobs   将旧版 book.sqlite 中的库内二进制原件/报表安全外置至 blobs/',
    '  --prune-blobs     清理 blobs/ 中不再被账本引用的孤立文件',
    '  -h, --help        显示帮助',
    '',
  ].join('\n')
}

export function parseDoctorArgs(argv) {
  const args = argv.filter((t) => t !== '--')
  if (args.includes('-h') || args.includes('--help')) return { help: true }
  const parsed = { help: false, migrateBlobs: false, pruneBlobs: false }
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i]
    if (flag === '--home') {
      const value = args[++i]
      if (!value) throw new Error('--home 缺少目录路径。')
      parsed.homeDir = value
    } else if (flag === '--out') {
      const value = args[++i]
      if (!value) throw new Error('--out 缺少输出文件路径。')
      parsed.outFile = value
    } else if (flag === '--migrate-blobs') {
      parsed.migrateBlobs = true
    } else if (flag === '--prune-blobs') {
      parsed.pruneBlobs = true
    } else {
      throw new Error(`不支持的参数：${flag}（使用 --help 查看用法）`)
    }
  }
  return parsed
}

const isDirectEntry = (() => {
  const entry = process.argv[1]
  if (!entry) return false
  const current = fileURLToPath(import.meta.url)
  const resolvedEntry = resolve(entry)
  return process.platform === 'win32'
    ? resolvedEntry.toLowerCase() === current.toLowerCase()
    : resolvedEntry === current
})()

if (isDirectEntry) {
  try {
    const parsed = parseDoctorArgs(process.argv.slice(2))
    if (parsed.help) {
      process.stdout.write(usage())
    } else {
      const report = runDoctor(parsed)
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    }
  } catch (error) {
    process.stderr.write(`[doctor-book] 错误: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
