/**
 * WAL-safe SQLite ledger backup & restore utility for dsh-qianlai (钱来张姐).
 *
 * Uses SQLite `VACUUM INTO` so live WAL-mode ledgers (`book.sqlite` + `-wal`/`-shm`)
 * can be snapshotted cleanly into a single self-contained file even while DSH is open,
 * verifies `PRAGMA integrity_check`, writes a SHA-256 `backup-manifest.json`, and
 * excludes private credentials (`wechat.json`) and regeneratable caches by default.
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const MANIFEST_FILE = 'backup-manifest.json'
const BOOK_FILE = 'book.sqlite'
const BLOBS_DIR = 'blobs'
const SHA256_HEX = /^[0-9a-f]{64}$/
const EXCLUDED_FILES = ['wechat.json', 'tax-browser-cache/', 'qianlai-ocr/', 'diagnostics.log', 'diagnostics.log.1']
const SQLITE_BUSY_TIMEOUT_MS = 5000

export function resolveDshHome(homeDir) {
  return resolve(homeDir ?? process.env.DSH_HOME ?? join(homedir(), '.dsh'))
}

export function formatBackupStamp(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    '-',
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds()),
  ].join('')
}

function sha256File(filePath) {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', rejectHash)
    stream.on('end', () => resolveHash(hash.digest('hex')))
  })
}

function countFilesRecursive(dirPath) {
  let count = 0
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.isDirectory()) count += countFilesRecursive(join(dirPath, entry.name))
    else if (entry.isFile()) count += 1
  }
  return count
}

function uniqueDirectoryPath(parentDir, baseName) {
  let candidate = join(parentDir, baseName)
  let suffix = 2
  while (existsSync(candidate)) {
    candidate = join(parentDir, `${baseName}-${suffix}`)
    suffix += 1
  }
  return candidate
}

function inspectSqliteBook(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true, timeout: SQLITE_BUSY_TIMEOUT_MS })
  try {
    const checkRows = db.prepare('PRAGMA integrity_check').all()
    const checkValues = checkRows.map((row) => String(Object.values(row)[0] ?? ''))
    const integrityOk = checkValues.length === 1 && checkValues[0] === 'ok'
    if (!integrityOk) {
      throw new Error(`SQLite 完整性校验未通过 (${dbPath}): ${checkValues.join('; ') || 'unknown error'}`)
    }

    const versionRow = db.prepare('PRAGMA user_version').get()
    const schemaVersion = Number(versionRow?.user_version ?? 0)
    const tableRows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
    const tables = new Set(tableRows.map((row) => String(row.name)))

    let company = null
    if (tables.has('company')) {
      const row = db
        .prepare('SELECT name, tax_id, accounting_start_month, is_sample FROM company WHERE id = 1')
        .get()
      if (row) {
        company = {
          name: String(row.name),
          taxId: row.tax_id ? String(row.tax_id) : null,
          accountingStartMonth: String(row.accounting_start_month),
          isSample: Boolean(row.is_sample),
        }
      }
    }

    const scalarCount = (sql) => Number(db.prepare(sql).get()?.total ?? 0)
    const counts = {
      vouchers: tables.has('voucher') ? scalarCount('SELECT COUNT(*) AS total FROM voucher') : 0,
      activeVouchers: tables.has('voucher')
        ? scalarCount('SELECT COUNT(*) AS total FROM voucher WHERE voided_at IS NULL')
        : 0,
      materialOriginals: tables.has('work_material_original')
        ? scalarCount('SELECT COUNT(*) AS total FROM work_material_original')
        : 0,
      reportArtifacts: tables.has('report_artifact')
        ? scalarCount('SELECT COUNT(*) AS total FROM report_artifact')
        : 0,
    }

    const hasColumn = (table, col) =>
      tables.has(table) &&
      db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .some((info) => String(info.name) === col)
    const blobSet = new Set()
    for (const table of ['work_material_original', 'report_artifact']) {
      if (!hasColumn(table, 'blob_sha256')) continue
      for (const row of db.prepare(`SELECT blob_sha256 AS hash FROM ${table} WHERE blob_sha256 IS NOT NULL`).all()) {
        const hash = String(row.hash ?? '').toLowerCase()
        if (SHA256_HEX.test(hash)) blobSet.add(hash)
      }
    }

    return { integrityCheck: 'ok', schemaVersion, company, counts, referencedBlobHashes: [...blobSet].sort() }
  } finally {
    db.close()
  }
}

function vacuumIntoSnapshot(sourceDbPath, targetDbPath) {
  if (targetDbPath.includes('\0')) {
    throw new Error('目标路径包含非法空字节。')
  }
  const sourceDb = new DatabaseSync(sourceDbPath, { timeout: SQLITE_BUSY_TIMEOUT_MS })
  try {
    const escapedTarget = targetDbPath.replaceAll("'", "''")
    sourceDb.exec(`VACUUM INTO '${escapedTarget}'`)
  } finally {
    sourceDb.close()
  }
}

export async function backupBook(options = {}) {
  const homeDir = resolveDshHome(options.homeDir)
  const moneycomeDir = join(homeDir, 'moneycome')
  const sourceDbPath = join(moneycomeDir, BOOK_FILE)

  if (!existsSync(sourceDbPath) || !statSync(sourceDbPath).isFile()) {
    throw new Error(`未找到可备份的账本文件：${sourceDbPath}`)
  }

  const outRoot = resolve(options.outDir ?? join(process.cwd(), 'backups'))
  mkdirSync(outRoot, { recursive: true })

  const now = options.now instanceof Date ? options.now : new Date()
  const stamp = formatBackupStamp(now)
  const stagingDir = join(outRoot, `.book-backup-pending-${randomUUID()}`)
  mkdirSync(stagingDir, { recursive: true })

  try {
    const snapshotDbPath = join(stagingDir, BOOK_FILE)
    vacuumIntoSnapshot(sourceDbPath, snapshotDbPath)

    const inspection = inspectSqliteBook(snapshotDbPath)
    const sha256 = await sha256File(snapshotDbPath)
    const sizeBytes = statSync(snapshotDbPath).size

    // 同步拷贝账本引用的全部外置内容寻址原件与报表（blobs/），逐个核验 SHA-256
    let externalBlobBytes = 0
    for (const hash of inspection.referencedBlobHashes) {
      const srcBlob = join(moneycomeDir, BLOBS_DIR, hash.slice(0, 2), hash)
      if (!existsSync(srcBlob) || !statSync(srcBlob).isFile()) {
        throw new Error(`BACKUP_BLOB_MISSING: 账本引用的外置原件缺失（${hash}），请检查 ${join(moneycomeDir, BLOBS_DIR)} 目录。`)
      }
      const actualBlobHash = await sha256File(srcBlob)
      if (actualBlobHash.toLowerCase() !== hash) {
        throw new Error(`BACKUP_BLOB_CORRUPT: 外置原件校验损坏（期望 ${hash}，实际 ${actualBlobHash}）。`)
      }
      const dstShard = join(stagingDir, BLOBS_DIR, hash.slice(0, 2))
      mkdirSync(dstShard, { recursive: true })
      copyFileSync(srcBlob, join(dstShard, hash))
      externalBlobBytes += statSync(srcBlob).size
    }

    let exportsIncluded = false
    let exportedFileCount = 0
    const exportsSrc = join(moneycomeDir, 'exports')
    if (options.includeExports && existsSync(exportsSrc) && statSync(exportsSrc).isDirectory()) {
      const exportsDst = join(stagingDir, 'exports')
      cpSync(exportsSrc, exportsDst, { recursive: true, dereference: false })
      exportsIncluded = true
      exportedFileCount = countFilesRecursive(exportsDst)
    }

    const manifest = {
      formatVersion: 1,
      createdAt: now.toISOString(),
      bookFile: BOOK_FILE,
      sizeBytes,
      sha256,
      integrityCheck: inspection.integrityCheck,
      schemaVersion: inspection.schemaVersion,
      company: inspection.company,
      counts: inspection.counts,
      externalBlobs: {
        count: inspection.referencedBlobHashes.length,
        totalBytes: externalBlobBytes,
      },
      exportsIncluded,
      exportedFileCount,
      excludedFiles: EXCLUDED_FILES,
    }

    writeFileSync(join(stagingDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

    const finalDir = uniqueDirectoryPath(outRoot, `book-backup-${stamp}`)
    renameSync(stagingDir, finalDir)
    return { backupDir: finalDir, manifest }
  } catch (error) {
    rmSync(stagingDir, { recursive: true, force: true })
    throw error
  }
}

export async function inspectBackup(backupDir) {
  const resolvedDir = resolve(backupDir)
  const manifestPath = join(resolvedDir, MANIFEST_FILE)
  if (!existsSync(manifestPath)) {
    throw new Error(`备份目录缺少清单文件 ${MANIFEST_FILE}：${resolvedDir}`)
  }

  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    throw new Error(`无法解析 ${MANIFEST_FILE}：${error instanceof Error ? error.message : String(error)}`)
  }

  if (manifest?.bookFile !== BOOK_FILE || typeof manifest?.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(manifest.sha256)) {
    throw new Error(`备份清单格式无效或被篡改：${manifestPath}`)
  }

  const snapshotDbPath = join(resolvedDir, BOOK_FILE)
  if (!existsSync(snapshotDbPath) || !statSync(snapshotDbPath).isFile()) {
    throw new Error(`备份目录缺少账本快照文件：${snapshotDbPath}`)
  }

  const actualSha256 = await sha256File(snapshotDbPath)
  if (actualSha256.toLowerCase() !== manifest.sha256.toLowerCase()) {
    throw new Error(
      `BACKUP_CHECKSUM_MISMATCH: 备份文件 SHA-256 校验失败（清单期望 ${manifest.sha256}，实际为 ${actualSha256}）。`,
    )
  }

  const inspection = inspectSqliteBook(snapshotDbPath)
  for (const hash of inspection.referencedBlobHashes) {
    const blobPath = join(resolvedDir, BLOBS_DIR, hash.slice(0, 2), hash)
    if (!existsSync(blobPath) || !statSync(blobPath).isFile()) {
      throw new Error(`BACKUP_BLOB_MISSING: 备份目录缺少账本引用的外置原件：${hash}`)
    }
    const actualBlobHash = await sha256File(blobPath)
    if (actualBlobHash.toLowerCase() !== hash) {
      throw new Error(`BACKUP_BLOB_CHECKSUM_MISMATCH: 备份原件校验失败（期望 ${hash}，实际为 ${actualBlobHash}）。`)
    }
  }
  return { backupDir: resolvedDir, snapshotDbPath, manifest, inspection }
}

async function createPreRestoreSafetyBackup(homeDir, now) {
  const moneycomeDir = join(homeDir, 'moneycome')
  const safetyRoot = join(moneycomeDir, 'pre-restore-backups')
  try {
    const result = await backupBook({ homeDir, outDir: safetyRoot, includeExports: false, now })
    return { mode: 'vacuum', backupDir: result.backupDir }
  } catch {
    // Fallback when the existing book.sqlite is already corrupted and cannot be VACUUMed.
    mkdirSync(safetyRoot, { recursive: true })
    const rawDir = uniqueDirectoryPath(safetyRoot, `raw-pre-restore-${formatBackupStamp(now)}`)
    mkdirSync(rawDir, { recursive: true })
    for (const suffix of ['', '-wal', '-shm']) {
      const candidate = join(moneycomeDir, `${BOOK_FILE}${suffix}`)
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        copyFileSync(candidate, join(rawDir, `${BOOK_FILE}${suffix}`))
      }
    }
    return { mode: 'raw-copy', backupDir: rawDir }
  }
}

export async function restoreBook(options = {}) {
  if (!options.fromDir) {
    throw new Error('缺少 --from <备份目录> 参数。')
  }

  const verified = await inspectBackup(options.fromDir)
  const homeDir = resolveDshHome(options.homeDir)
  const moneycomeDir = join(homeDir, 'moneycome')
  const targetDbPath = join(moneycomeDir, BOOK_FILE)
  const now = options.now instanceof Date ? options.now : new Date()

  let safetyBackup = null
  if (existsSync(targetDbPath)) {
    if (!options.force) {
      throw new Error(
        `目标账本已存在：${targetDbPath}。请先完全退出 DSH，再传入 --force 确认覆盖（覆盖前会自动创建安全快照）。`,
      )
    }
    safetyBackup = await createPreRestoreSafetyBackup(homeDir, now)
  } else {
    mkdirSync(moneycomeDir, { recursive: true })
  }

  // 先原子还原外置原件仓 blobs/，再切换 book.sqlite，保证账本始终可读取全部引用原件
  let restoredBlobs = 0
  for (const hash of verified.inspection.referencedBlobHashes) {
    const srcBlob = join(verified.backupDir, BLOBS_DIR, hash.slice(0, 2), hash)
    const dstShard = join(moneycomeDir, BLOBS_DIR, hash.slice(0, 2))
    const dstBlob = join(dstShard, hash)
    mkdirSync(dstShard, { recursive: true })
    if (!existsSync(dstBlob) || statSync(dstBlob).size !== statSync(srcBlob).size) {
      const tempBlob = join(dstShard, `.${hash}.restoring-${randomUUID()}`)
      copyFileSync(srcBlob, tempBlob)
      renameSync(tempBlob, dstBlob)
    }
    restoredBlobs += 1
  }

  const tempTarget = join(moneycomeDir, `.${BOOK_FILE}.restoring-${randomUUID()}`)
  copyFileSync(verified.snapshotDbPath, tempTarget)

  try {
    for (const sidecar of [`${targetDbPath}-wal`, `${targetDbPath}-shm`]) {
      if (existsSync(sidecar)) rmSync(sidecar, { force: true })
    }
    renameSync(tempTarget, targetDbPath)
  } catch (error) {
    rmSync(tempTarget, { force: true })
    const code = error && typeof error === 'object' ? error.code : undefined
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      throw new Error(`目标账本正在被其他进程占用（${code}），请先完全退出 DSH 后再重试恢复。`)
    }
    throw error
  }

  let restoredExports = false
  const backupExportsDir = join(verified.backupDir, 'exports')
  if (verified.manifest.exportsIncluded && existsSync(backupExportsDir) && statSync(backupExportsDir).isDirectory()) {
    const targetExportsDir = join(moneycomeDir, 'exports')
    mkdirSync(targetExportsDir, { recursive: true })
    cpSync(backupExportsDir, targetExportsDir, { recursive: true, force: false, dereference: false })
    restoredExports = true
  }

  const postCheck = inspectSqliteBook(targetDbPath)
  return {
    targetDbPath,
    restoredFrom: verified.backupDir,
    safetyBackup,
    restoredBlobs,
    restoredExports,
    company: postCheck.company,
    counts: postCheck.counts,
    integrityCheck: postCheck.integrityCheck,
  }
}

function usage() {
  return [
    '钱来张姐 · 本机账本 WAL 安全备份与恢复工具',
    '',
    '用法:',
    '  pnpm backup:book -- [--home <DSH_HOME>] [--out <输出目录>] [--include-exports]',
    '  pnpm restore:book -- --from <备份目录> [--home <DSH_HOME>] [--force]',
    '',
    '命令:',
    '  backup   基于 SQLite VACUUM INTO 生成自包含单文件快照、integrity_check 与 SHA-256 清单',
    '           默认排除敏感凭据 wechat.json 与可重建缓存（tax-browser-cache / qianlai-ocr）',
    '  restore  校验 SHA-256 与 SQLite 完整性后恢复账本；若目标已存在须传 --force，',
    '           且覆盖前自动在 $DSH_HOME/moneycome/pre-restore-backups/ 创建安全快照',
    '',
    '参数:',
    '  --home <dir>       指定 DSH_HOME 目录（默认读取环境变量 DSH_HOME 或 ~/.dsh）',
    '  --out <dir>        backup 输出根目录（默认 ./backups）',
    '  --include-exports  backup 时一并归档 $DSH_HOME/moneycome/exports/ 下的复核包 CSV',
    '  --from <dir>       restore 指定的备份目录（需含 book.sqlite 与 backup-manifest.json）',
    '  --force            允许覆盖已有账本（请先完全退出 DSH）',
    '  -h, --help         显示帮助',
    '',
  ].join('\n')
}

export function parseCliArgs(argv) {
  const args = argv.filter((token) => token !== '--')
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    return { help: true }
  }
  const command = args[0]
  if (command !== 'backup' && command !== 'restore') {
    throw new Error(`未知命令：${command}（仅支持 backup 或 restore，使用 --help 查看用法）`)
  }
  const parsed = { help: false, command, includeExports: false, force: false }
  for (let i = 1; i < args.length; i += 1) {
    const flag = args[i]
    if (flag === '--home') {
      const value = args[++i]
      if (!value) throw new Error('--home 缺少目录路径。')
      parsed.homeDir = value
    } else if (flag === '--out') {
      const value = args[++i]
      if (!value) throw new Error('--out 缺少目录路径。')
      parsed.outDir = value
    } else if (flag === '--from') {
      const value = args[++i]
      if (!value) throw new Error('--from 缺少备份目录路径。')
      parsed.fromDir = value
    } else if (flag === '--include-exports') {
      parsed.includeExports = true
    } else if (flag === '--force') {
      parsed.force = true
    } else {
      throw new Error(`不支持的参数：${flag}（使用 --help 查看用法）`)
    }
  }
  return parsed
}

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2))
  if (parsed.help) {
    process.stdout.write(usage())
    return
  }
  if (parsed.command === 'backup') {
    const result = await backupBook({
      homeDir: parsed.homeDir,
      outDir: parsed.outDir,
      includeExports: parsed.includeExports,
    })
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return
  }
  const result = await restoreBook({
    homeDir: parsed.homeDir,
    fromDir: parsed.fromDir,
    force: parsed.force,
  })
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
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
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`[backup-book] 错误: ${message}\n`)
    process.exitCode = 1
  })
}
