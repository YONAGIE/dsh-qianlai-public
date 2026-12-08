import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const MAX_LOG_BYTES = 2 * 1024 * 1024
const SAFE_CODE = /^[A-Za-z0-9_.:-]{1,64}$/
const SAFE_ENUM = /^[A-Za-z0-9_.:/-]{1,48}$/

export interface DiagnosticMeta {
  readonly format?: string
  readonly pages?: number
  readonly structuredKind?: string
  readonly structuredVerified?: boolean
  readonly ocrEngine?: string
  readonly hasImages?: boolean
  readonly truncated?: boolean
  readonly rowCount?: number
  readonly version?: number
}

export interface DiagnosticEvent {
  readonly ts: string
  readonly kind: 'tool' | 'upload' | 'ocr' | 'db'
  readonly name: string
  readonly ok: boolean
  readonly code?: string
  readonly durationMs: number
  readonly txMode?: 'read' | 'write' | 'async'
  readonly channel?: 'desktop' | 'wechat'
  readonly meta?: DiagnosticMeta
}

export interface DiagnosticLogger {
  readonly logPath: string | null
  record(event: Omit<DiagnosticEvent, 'ts'> & { readonly ts?: string }): void
}

function safeEnum(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return SAFE_ENUM.test(trimmed) ? trimmed : undefined
}

function safeCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return SAFE_CODE.test(trimmed) ? trimmed : undefined
}

function safeNonNegInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined
}

/**
 * 仅从工具结果中提取严格白名单内的运行期技术元数据，
 * 绝不提取任何文件名、路径、企业名、税号、金额、对方户名、摘要或原始异常文本。
 */
export function extractSafeToolMeta(result: unknown): DiagnosticMeta | undefined {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return undefined
  const obj = result as Record<string, unknown>
  const meta: Record<string, unknown> = {}

  const format = safeEnum(obj.format)
  if (format) meta.format = format

  const pages = safeNonNegInt(obj.totalPages)
  if (pages !== undefined) meta.pages = pages

  if (obj.structured && typeof obj.structured === 'object' && !Array.isArray(obj.structured)) {
    const structured = obj.structured as Record<string, unknown>
    const structuredKind = safeEnum(structured.kind)
    if (structuredKind) meta.structuredKind = structuredKind
    if (typeof structured.verified === 'boolean') meta.structuredVerified = structured.verified
  }

  const ocrEngine = safeEnum(obj.ocrEngine)
  if (ocrEngine) meta.ocrEngine = ocrEngine

  if (Array.isArray(obj.imageAttachments)) {
    meta.hasImages = obj.imageAttachments.length > 0
  } else if (Array.isArray(obj.images)) {
    meta.hasImages = obj.images.length > 0
  }

  if (typeof obj.truncated === 'boolean') meta.truncated = obj.truncated
  if (Array.isArray(obj.rows)) meta.rowCount = obj.rows.length
  const version = safeNonNegInt(obj.version)
  if (version !== undefined) meta.version = version

  return Object.keys(meta).length > 0 ? (meta as DiagnosticMeta) : undefined
}

function sanitizeEvent(input: Omit<DiagnosticEvent, 'ts'> & { readonly ts?: string }): DiagnosticEvent {
  const name = safeEnum(input.name) ?? 'unknown'
  const code = safeCode(input.code)
  const durationMs = safeNonNegInt(input.durationMs) ?? 0
  const meta = input.meta ? sanitizeMeta(input.meta) : undefined
  return {
    ts: typeof input.ts === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(input.ts) ? input.ts : new Date().toISOString(),
    kind: input.kind,
    name,
    ok: Boolean(input.ok),
    ...(code ? { code } : {}),
    durationMs,
    ...(input.txMode ? { txMode: input.txMode } : {}),
    ...(input.channel ? { channel: input.channel } : {}),
    ...(meta ? { meta } : {}),
  }
}

function sanitizeMeta(raw: DiagnosticMeta): DiagnosticMeta | undefined {
  const out: Record<string, unknown> = {}
  const format = safeEnum(raw.format)
  if (format) out.format = format
  const pages = safeNonNegInt(raw.pages)
  if (pages !== undefined) out.pages = pages
  const structuredKind = safeEnum(raw.structuredKind)
  if (structuredKind) out.structuredKind = structuredKind
  if (typeof raw.structuredVerified === 'boolean') out.structuredVerified = raw.structuredVerified
  const ocrEngine = safeEnum(raw.ocrEngine)
  if (ocrEngine) out.ocrEngine = ocrEngine
  if (typeof raw.hasImages === 'boolean') out.hasImages = raw.hasImages
  if (typeof raw.truncated === 'boolean') out.truncated = raw.truncated
  const rowCount = safeNonNegInt(raw.rowCount)
  if (rowCount !== undefined) out.rowCount = rowCount
  const version = safeNonNegInt(raw.version)
  if (version !== undefined) out.version = version
  return Object.keys(out).length > 0 ? (out as DiagnosticMeta) : undefined
}

/**
 * 创建面向单本账的严格脱敏滚动诊断日志器（`<bookDir>/diagnostics.log`）。
 * - 内存库 `:memory:` 默认空操作，零磁盘副作用；
 * - 单文件超过 `maxBytes`（默认 2 MB）自动滚动至 `.1`，总占用严格封顶 ≤ 4 MB；
 * - 写盘异常静默降级，绝不中断任何正常记账或查询流程。
 */
export function createDiagnosticLogger(
  bookPath: string,
  options?: { readonly maxBytes?: number; readonly disabled?: boolean },
): DiagnosticLogger {
  if (options?.disabled || bookPath === ':memory:') {
    return { logPath: null, record() {} }
  }
  const logPath = join(dirname(bookPath), 'diagnostics.log')
  const rotatedPath = `${logPath}.1`
  const maxBytes = options?.maxBytes && options.maxBytes > 1024 ? options.maxBytes : MAX_LOG_BYTES

  return {
    logPath,
    record(event) {
      try {
        mkdirSync(dirname(logPath), { recursive: true })
        if (existsSync(logPath) && statSync(logPath).size >= maxBytes) {
          rmSync(rotatedPath, { force: true })
          renameSync(logPath, rotatedPath)
        }
        const safe = sanitizeEvent(event)
        appendFileSync(logPath, `${JSON.stringify(safe)}\n`, 'utf8')
      } catch {
        // 诊断日志写入失败绝不影响主账务流程
      }
    },
  }
}

export function readRecentDiagnostics(logPath: string, limit = 200): DiagnosticEvent[] {
  if (!existsSync(logPath)) return []
  try {
    const raw = readFileSync(logPath, 'utf8')
    const lines = raw.split(/\r?\n/).filter(Boolean)
    const slice = lines.slice(-Math.max(1, limit))
    const events: DiagnosticEvent[] = []
    for (const line of slice) {
      try {
        const parsed = JSON.parse(line) as Partial<DiagnosticEvent>
        if (typeof parsed.ts === 'string' && typeof parsed.name === 'string' && typeof parsed.ok === 'boolean') {
          events.push(sanitizeEvent({
            ts: parsed.ts,
            kind: parsed.kind === 'upload' || parsed.kind === 'ocr' || parsed.kind === 'db' ? parsed.kind : 'tool',
            name: parsed.name,
            ok: parsed.ok,
            ...(parsed.code ? { code: parsed.code } : {}),
            durationMs: typeof parsed.durationMs === 'number' ? parsed.durationMs : 0,
            ...(parsed.txMode ? { txMode: parsed.txMode } : {}),
            ...(parsed.channel ? { channel: parsed.channel } : {}),
            ...(parsed.meta ? { meta: parsed.meta } : {}),
          }))
        }
      } catch {
        // 忽略损坏单行
      }
    }
    return events
  } catch {
    return []
  }
}

export interface DiagnosticSummary {
  readonly eventCount: number
  readonly errorCount: number
  readonly errorCodes: Readonly<Record<string, number>>
  readonly ocrEngines: Readonly<Record<string, number>>
  readonly p50DurationMs: number
  readonly p95DurationMs: number
  readonly slowestTools: readonly { readonly name: string; readonly maxDurationMs: number }[]
}

export function summarizeDiagnostics(events: readonly DiagnosticEvent[]): DiagnosticSummary {
  const errorCodes: Record<string, number> = {}
  const ocrEngines: Record<string, number> = {}
  const durations: number[] = []
  const maxByTool = new Map<string, number>()
  let errorCount = 0

  for (const ev of events) {
    durations.push(ev.durationMs)
    const prev = maxByTool.get(ev.name) ?? 0
    if (ev.durationMs > prev) maxByTool.set(ev.name, ev.durationMs)
    if (!ev.ok) {
      errorCount += 1
      const key = ev.code ?? 'UNKNOWN_ERROR'
      errorCodes[key] = (errorCodes[key] ?? 0) + 1
    }
    if (ev.meta?.ocrEngine) {
      ocrEngines[ev.meta.ocrEngine] = (ocrEngines[ev.meta.ocrEngine] ?? 0) + 1
    }
  }

  durations.sort((a, b) => a - b)
  const percentile = (p: number) =>
    durations.length === 0 ? 0 : durations[Math.min(durations.length - 1, Math.floor((durations.length - 1) * p))]!

  const slowestTools = [...maxByTool.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, maxDurationMs]) => ({ name, maxDurationMs }))

  return {
    eventCount: events.length,
    errorCount,
    errorCodes,
    ocrEngines,
    p50DurationMs: percentile(0.5),
    p95DurationMs: percentile(0.95),
    slowestTools,
  }
}
