import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { backupBook, inspectBackup, restoreBook } from '../../../scripts/backup-book.mjs'
import { BookStore } from '../src/store.js'

const SCRIPT_PATH = fileURLToPath(new URL('../../../scripts/backup-book.mjs', import.meta.url))
const tempDirs = []

function makeTempDir(prefix = 'qianlai-backup-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function createSampleWalLedger(homeDir, companyName = '青禾咨询（杭州）有限公司') {
  const moneycomeDir = join(homeDir, 'moneycome')
  mkdirSync(moneycomeDir, { recursive: true })
  const dbPath = join(moneycomeDir, 'book.sqlite')
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA user_version = 9;
    CREATE TABLE company (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      tax_id TEXT,
      accounting_start_month TEXT NOT NULL,
      is_sample INTEGER NOT NULL
    );
    CREATE TABLE voucher (
      id INTEGER PRIMARY KEY,
      summary TEXT NOT NULL,
      voided_at TEXT
    );
    CREATE TABLE work_material_original (
      material_id INTEGER PRIMARY KEY,
      content BLOB NOT NULL
    );
    CREATE TABLE report_artifact (
      id TEXT PRIMARY KEY,
      content BLOB NOT NULL
    );
    INSERT INTO company (id, name, tax_id, accounting_start_month, is_sample)
    VALUES (1, '${companyName}', '91330106MA2ABC0018', '2026-11', 0);
    INSERT INTO voucher (id, summary, voided_at) VALUES (1, '收到管理咨询费', NULL);
    INSERT INTO voucher (id, summary, voided_at) VALUES (2, '作废测试凭证', '2026-11-20T00:00:00Z');
    INSERT INTO work_material_original (material_id, content) VALUES (101, X'255044462D312E37');
    INSERT INTO report_artifact (id, content) VALUES ('rep-1', X'504B0304');
  `)
  // Leave a sensitive wechat.json and ephemeral cache to verify exclusion.
  writeFileSync(join(moneycomeDir, 'wechat.json'), JSON.stringify({ token: 'secret-do-not-backup' }), 'utf8')
  mkdirSync(join(moneycomeDir, 'tax-browser-cache'), { recursive: true })
  writeFileSync(join(moneycomeDir, 'tax-browser-cache', 'cache.bin'), 'cache', 'utf8')
  return { db, dbPath, moneycomeDir }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('scripts/backup-book.mjs', () => {
  it('captures live WAL-mode writes via VACUUM INTO while excluding wechat.json and caches', async () => {
    const root = makeTempDir()
    const homeDir = join(root, 'home')
    const outDir = join(root, 'backups')
    const { db, moneycomeDir } = createSampleWalLedger(homeDir)

    // Keep DB open with an additional committed write in WAL (not explicitly checkpointed)
    db.exec(`INSERT INTO voucher (id, summary, voided_at) VALUES (3, 'WAL实时记账凭证', NULL);`)

    // Create optional exports directory
    const exportPackDir = join(moneycomeDir, 'exports', '2026-11-pack')
    mkdirSync(exportPackDir, { recursive: true })
    writeFileSync(join(exportPackDir, '1-资产负债表.csv'), '项目,金额\n货币资金,56380.00\n', 'utf8')

    try {
      const result = await backupBook({
        homeDir,
        outDir,
        includeExports: true,
        now: new Date('2026-12-07T14:30:00.000Z'),
      })

      expect(result.manifest.formatVersion).toBe(1)
      expect(result.manifest.integrityCheck).toBe('ok')
      expect(result.manifest.schemaVersion).toBe(9)
      expect(result.manifest.company).toEqual({
        name: '青禾咨询（杭州）有限公司',
        taxId: '91330106MA2ABC0018',
        accountingStartMonth: '2026-11',
        isSample: false,
      })
      expect(result.manifest.counts).toEqual({
        vouchers: 3,
        activeVouchers: 2,
        materialOriginals: 1,
        reportArtifacts: 1,
      })
      expect(result.manifest.exportsIncluded).toBe(true)
      expect(result.manifest.exportedFileCount).toBe(1)
      expect(result.manifest.sha256).toMatch(/^[0-9a-f]{64}$/)

      // Verify sensitive files and caches are NOT copied
      expect(existsSync(join(result.backupDir, 'wechat.json'))).toBe(false)
      expect(existsSync(join(result.backupDir, 'tax-browser-cache'))).toBe(false)
      expect(existsSync(join(result.backupDir, 'book.sqlite-wal'))).toBe(false)
      expect(existsSync(join(result.backupDir, 'exports', '2026-11-pack', '1-资产负债表.csv'))).toBe(true)

      // Verify the live WAL write made it into the standalone snapshot
      const verified = await inspectBackup(result.backupDir)
      expect(verified.inspection.counts.vouchers).toBe(3)
    } finally {
      db.close()
    }
  })

  it('rejects corrupted or tampered backup snapshots via SHA-256 verification', async () => {
    const root = makeTempDir()
    const homeDir = join(root, 'home')
    const outDir = join(root, 'backups')
    const { db } = createSampleWalLedger(homeDir)
    db.close()

    const { backupDir } = await backupBook({ homeDir, outDir })
    const snapshotDbPath = join(backupDir, 'book.sqlite')
    const bytes = readFileSync(snapshotDbPath)
    bytes[bytes.length - 1] ^= 0xff
    writeFileSync(snapshotDbPath, bytes)

    await expect(restoreBook({ homeDir: join(root, 'target-home'), fromDir: backupDir })).rejects.toThrow(
      /BACKUP_CHECKSUM_MISMATCH/,
    )
  })

  it('requires --force to overwrite an existing ledger, creates a pre-restore safety snapshot, and keeps wechat.json intact', async () => {
    const root = makeTempDir()
    const sourceHome = join(root, 'source-home')
    const targetHome = join(root, 'target-home')
    const outDir = join(root, 'backups')

    const src = createSampleWalLedger(sourceHome, '源企业有限公司')
    src.db.close()
    const { backupDir } = await backupBook({
      homeDir: sourceHome,
      outDir,
      now: new Date('2026-12-07T10:00:00.000Z'),
    })

    const dst = createSampleWalLedger(targetHome, '旧目标企业有限公司')
    dst.db.close()
    writeFileSync(join(targetHome, 'moneycome', 'wechat.json'), JSON.stringify({ token: 'keep-me' }), 'utf8')

    // Refuses overwrite without --force
    await expect(restoreBook({ homeDir: targetHome, fromDir: backupDir, force: false })).rejects.toThrow(/--force/)

    // Overwrites cleanly with --force and leaves a pre-restore safety snapshot
    const restored = await restoreBook({
      homeDir: targetHome,
      fromDir: backupDir,
      force: true,
      now: new Date('2026-12-07T11:00:00.000Z'),
    })

    expect(restored.integrityCheck).toBe('ok')
    expect(restored.company?.name).toBe('源企业有限公司')
    expect(restored.safetyBackup?.mode).toBe('vacuum')
    expect(existsSync(restored.safetyBackup.backupDir)).toBe(true)

    // Pre-restore safety backup preserves the overwritten company data
    const safetyVerified = await inspectBackup(restored.safetyBackup.backupDir)
    expect(safetyVerified.inspection.company?.name).toBe('旧目标企业有限公司')

    // Target wechat.json was not touched or overwritten
    expect(JSON.parse(readFileSync(join(targetHome, 'moneycome', 'wechat.json'), 'utf8'))).toEqual({
      token: 'keep-me',
    })
  })

  it('prints CLI help cleanly and exits 0', () => {
    const stdout = execFileSync(process.execPath, [SCRIPT_PATH, 'backup', '--', '--help'], {
      encoding: 'utf8',
      windowsHide: true,
    })
    expect(stdout).toContain('pnpm backup:book')
    expect(stdout).toContain('VACUUM INTO')
  })

  it('backs up, checksum-verifies, and restores external blobs alongside book.sqlite', async () => {
    const root = makeTempDir('qianlai-backup-blobs-')
    const sourceHome = join(root, 'source-home')
    const targetHome = join(root, 'target-home')
    const outDir = join(root, 'backups')
    const dbPath = join(sourceHome, 'moneycome', 'book.sqlite')

    const store = new BookStore(dbPath)
    const mat = store.saveWorkMaterial('fp-ext-1', '外置原件发票.pdf', 'read', null)
    const origBytes = Buffer.from('%PDF-1.7-external-blob-test-' + 'X'.repeat(2048))
    const repBytes = Buffer.from('PK\x03\x04-external-report-test-' + 'Y'.repeat(2048))
    store.saveWorkMaterialOriginal(mat.id, origBytes)
    store.saveReportArtifact({
      id: '22222222-2222-4222-8222-222222222222',
      kind: 'financial',
      periodKey: '2026-11',
      version: 1,
      fingerprint: 'fp-ext-rep',
      fileName: '2026-11-月度财务报表-v1.xlsx',
      createdAt: '2026-12-08T00:00:00.000Z',
    }, repBytes)
    store.close()

    const { backupDir, manifest } = await backupBook({ homeDir: sourceHome, outDir })
    expect(manifest.externalBlobs.count).toBe(2)
    expect(manifest.externalBlobs.totalBytes).toBe(origBytes.byteLength + repBytes.byteLength)

    const restored = await restoreBook({ homeDir: targetHome, fromDir: backupDir })
    expect(restored.integrityCheck).toBe('ok')
    expect(restored.restoredBlobs).toBe(2)

    const restoredStore = new BookStore(join(targetHome, 'moneycome', 'book.sqlite'))
    try {
      expect(Buffer.from(restoredStore.workMaterialOriginal(mat.id)).equals(origBytes)).toBe(true)
      expect(Buffer.from(restoredStore.reportArtifact('22222222-2222-4222-8222-222222222222').content).equals(repBytes)).toBe(true)
    } finally {
      restoredStore.close()
    }

    // Tampering a backed-up blob must be rejected on inspect/restore
    const firstHash = [...(await inspectBackup(backupDir)).inspection.referencedBlobHashes][0]
    const blobFile = join(backupDir, 'blobs', firstHash.slice(0, 2), firstHash)
    const tampered = readFileSync(blobFile)
    tampered[0] ^= 0xff
    writeFileSync(blobFile, tampered)
    await expect(restoreBook({ homeDir: join(root, 'tampered-home'), fromDir: backupDir })).rejects.toThrow(
      /BACKUP_BLOB_CHECKSUM_MISMATCH/,
    )
  })
})
