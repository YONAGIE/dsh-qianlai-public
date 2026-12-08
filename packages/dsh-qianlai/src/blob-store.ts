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
import { join } from 'node:path'

const SHA256_HEX = /^[0-9a-f]{64}$/

export interface StoredBlob {
  readonly sha256: string
  readonly size: number
}

export interface BlobVerificationSummary {
  readonly referencedCount: number
  readonly presentCount: number
  readonly totalBytes: number
  readonly missingHashes: readonly string[]
}

export function isValidBlobHash(hash: string): boolean {
  return SHA256_HEX.test(hash)
}

/**
 * 内容寻址二进制原件仓（`<bookDir>/blobs/<sha256前2位>/<sha256>`）。
 *
 * 将 PDF/图片原件与 XLSX 报表文件从 `book.sqlite` 中剥离，避免长期记账导致单库膨胀到 GB 级；
 * 采用临时文件原子重命名写入，天然去重且多进程并发安全。
 */
export class BlobStore {
  readonly rootDir: string

  constructor(rootDir: string) {
    this.rootDir = rootDir
  }

  pathFor(sha256: string): string {
    if (!isValidBlobHash(sha256)) {
      throw new Error(`非法原件哈希：${sha256}`)
    }
    return join(this.rootDir, sha256.slice(0, 2), sha256)
  }

  put(content: Uint8Array): StoredBlob {
    const sha256 = createHash('sha256').update(content).digest('hex')
    const target = this.pathFor(sha256)
    if (existsSync(target)) {
      try {
        if (statSync(target).size === content.byteLength) {
          return { sha256, size: content.byteLength }
        }
      } catch {
        // 目标被并发替换时继续走原子写入
      }
    }
    const shardDir = join(this.rootDir, sha256.slice(0, 2))
    mkdirSync(shardDir, { recursive: true })
    const tempPath = join(shardDir, `.${sha256}.tmp-${randomUUID()}`)
    try {
      writeFileSync(tempPath, content)
      renameSync(tempPath, target)
    } catch (error) {
      rmSync(tempPath, { force: true })
      // Windows 并发同哈希写冲突时，若目标已完整落盘则视为成功
      if (existsSync(target) && statSync(target).size === content.byteLength) {
        return { sha256, size: content.byteLength }
      }
      throw error
    }
    return { sha256, size: content.byteLength }
  }

  has(sha256: string): boolean {
    if (!isValidBlobHash(sha256)) return false
    const target = this.pathFor(sha256)
    try {
      return existsSync(target) && statSync(target).isFile()
    } catch {
      return false
    }
  }

  get(sha256: string): Uint8Array | undefined {
    if (!isValidBlobHash(sha256)) return undefined
    const target = this.pathFor(sha256)
    if (!existsSync(target)) return undefined
    try {
      return new Uint8Array(readFileSync(target))
    } catch {
      return undefined
    }
  }

  verify(referencedHashes: Iterable<string>): BlobVerificationSummary {
    const unique = new Set<string>()
    for (const hash of referencedHashes) {
      if (isValidBlobHash(hash)) unique.add(hash)
    }
    let presentCount = 0
    let totalBytes = 0
    const missingHashes: string[] = []
    for (const hash of unique) {
      const target = this.pathFor(hash)
      try {
        const stat = statSync(target)
        if (stat.isFile()) {
          presentCount += 1
          totalBytes += stat.size
        } else {
          missingHashes.push(hash)
        }
      } catch {
        missingHashes.push(hash)
      }
    }
    return {
      referencedCount: unique.size,
      presentCount,
      totalBytes,
      missingHashes,
    }
  }

  /** 清理未被账本引用的孤立二进制文件（仅在维护或显式调用时执行，不在可回滚事务内调用）。 */
  pruneUnreferenced(keepHashes: ReadonlySet<string>): number {
    if (!existsSync(this.rootDir)) return 0
    let removed = 0
    for (const shard of readdirSync(this.rootDir, { withFileTypes: true })) {
      if (!shard.isDirectory() || !/^[0-9a-f]{2}$/.test(shard.name)) continue
      const shardDir = join(this.rootDir, shard.name)
      for (const entry of readdirSync(shardDir, { withFileTypes: true })) {
        if (!entry.isFile() || !isValidBlobHash(entry.name)) continue
        if (!keepHashes.has(entry.name)) {
          rmSync(join(shardDir, entry.name), { force: true })
          removed += 1
        }
      }
    }
    return removed
  }
}
