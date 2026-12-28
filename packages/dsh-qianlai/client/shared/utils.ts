/**
 * 客户端共享基础工具（零外部依赖，供所有聊天卡片、工作台面板与沙箱复用）。
 * 收敛重复的 JSON 解析、多段工具输出提取、callId 归一、金额千分位与 Base64 文件下载。
 */
import type { ClientSessionEvent } from '../rpc-contracts.js'

/** 安全解析 JSON 对象（拒绝超长文本、数组与原始值，绝不抛异常）。 */
export function safeParseJsonObject(raw: unknown, maxLen = 262_144): Record<string, unknown> | null {
  if (typeof raw !== 'string' || !raw || raw.length > maxLen) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** 统一提取工具返回关联的 callId（同时兼容 callId 与 toolCallId）。 */
export function extractToolCallId(event: ClientSessionEvent | null | undefined): string | undefined {
  const source = event?.data?.message?.source
  return source?.callId ?? source?.toolCallId
}

/**
 * 统一从 `tool/result` 事件的 `content` 数组中提取文本载荷：
 * 既支持单段 `[{ type: 'text', text }]`，也兼容带图片的 `[text, image, ...]` 多段结构。
 */
export function extractToolText(event: ClientSessionEvent | null | undefined): string | undefined {
  const parts = event?.data?.message?.content
  if (!Array.isArray(parts) || parts.length === 0) return undefined
  for (const part of parts) {
    if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
      return part.text
    }
  }
  return undefined
}

/**
 * 统一金额格式化（正负号严格置于币符之前，如 `-¥12,500.00`，杜绝 `¥-12,500.00` 或 NaN 崩溃）。
 */
export function formatCurrency(
  raw: string | number | null | undefined,
  options: { readonly prefix?: string; readonly showPlus?: boolean } = {},
): string {
  const prefix = options.prefix ?? '¥'
  if (raw === null || raw === undefined) return `${prefix}0.00`
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '—'
    const neg = raw < 0
    const abs = Math.abs(raw).toFixed(2)
    const [intPart = '0', decPart = '00'] = abs.split('.')
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    const sign = neg ? '-' : options.showPlus && raw > 0 ? '+' : ''
    return `${sign}${prefix}${grouped}.${decPart}`
  }
  const str = String(raw).trim()
  if (!str) return `${prefix}0.00`
  // 同时兼容 "-12500.00"、"¥-12500.00"、"-¥12,500.00"、"+92920.00"
  const m = str.match(/^([+-]?)\s*(?:[¥￥]\s*)?([+-]?)\s*(\d[\d,]*)(\.\d+)?$/)
  if (!m) return str
  const [, s1 = '', s2 = '', intRaw = '', decPart = ''] = m
  const rawSign = s1 || s2
  const cleanInt = intRaw.replace(/,/g, '')
  if (!/^\d+$/.test(cleanInt)) return str
  const grouped = cleanInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const isZero = /^0+$/.test(cleanInt) && (!decPart || /^\.0+$/.test(decPart))
  const sign = rawSign === '-' && !isZero
    ? '-'
    : (rawSign === '+' || options.showPlus) && !isZero
      ? '+'
      : ''
  return `${sign}${prefix}${grouped}${decPart}`
}

/** 安全触发 Base64 文件下载（带 atob 保护与 Blob URL 延迟释放，失败返回 false 而不崩溃）。 */
export function downloadBase64File(base64: string, fileName: string, mimeType = 'application/octet-stream'): boolean {
  if (typeof window === 'undefined' || typeof window.document === 'undefined' || typeof window.atob !== 'function') {
    return false
  }
  try {
    const binary = window.atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const url = window.URL.createObjectURL(new window.Blob([bytes], { type: mimeType }))
    const link = window.document.createElement('a')
    link.href = url
    link.download = fileName
    if (typeof window.document.body.append === 'function') window.document.body.append(link)
    else window.document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000)
    return true
  } catch {
    return false
  }
}
