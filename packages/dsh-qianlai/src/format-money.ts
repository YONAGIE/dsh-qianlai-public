/**
 * 全插件服务端唯一的确定性金额与百分比格式化工具（底层复用 `@moneycome/fintax-core`）。
 * 严禁在业务模块各自手写 BigInt 字符串拆分或正则千分位，防止出现 `¥-12,500.00` 或非法输入抛 SyntaxError。
 */
import { formatCents, parseAmountToCents } from '@moneycome/fintax-core'

/** 将可能带逗号、空白或 ¥ 的金额文本安全解析为整分 bigint（非法输入降级返回 0n，绝不抛 SyntaxError）。 */
export function parseDecimalToCentsSafe(raw: string | null | undefined): bigint {
  if (!raw) return 0n
  const cleaned = raw.trim().replace(/[¥￥,\s]/g, '')
  if (!cleaned) return 0n
  return parseAmountToCents(cleaned) ?? 0n
}

/** 将整分 bigint 格式化为带千分位逗号的元字符串（如 -123456n -> "-1,234.56"）。 */
export function formatGroupedYuanFromCents(cents: bigint): string {
  const negative = cents < 0n
  const absText = formatCents(negative ? -cents : cents)
  const [intPart = '0', decPart = '00'] = absText.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}.${decPart}`
}

/** 将十进制元字符串格式化为带千分位逗号的元字符串（非法文本原样返回）。 */
export function formatGroupedYuanFromDecimal(raw: string): string {
  const cleaned = raw.trim().replace(/[¥￥,\s]/g, '')
  if (!cleaned) return '0.00'
  const parsed = parseAmountToCents(cleaned)
  return parsed === undefined ? raw : formatGroupedYuanFromCents(parsed)
}

/** 格式化为带人民币符号且正负号严格位于 ¥ 之前的字符串（如 -¥12,500.00）。 */
export function formatCnySigned(cents: bigint, decimals: 0 | 2 = 2): string {
  const negative = cents < 0n
  const abs = negative ? -cents : cents
  if (decimals === 0) {
    const roundedYuan = (abs + 50n) / 100n
    const grouped = roundedYuan.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    return `${negative ? '-' : ''}¥${grouped}`
  }
  return `${negative ? '-' : ''}¥${formatGroupedYuanFromCents(abs)}`
}

/** 纯 bigint 比例百分比格式化（保留 1 位小数，total <= 0 时返回 "0.0%"）。 */
export function formatPctFromCents(part: bigint, total: bigint): string {
  if (total <= 0n) return '0.0%'
  const negative = part < 0n
  const absPart = negative ? -part : part
  const tenths = (absPart * 1000n + total / 2n) / total
  return `${negative ? '-' : ''}${tenths / 10n}.${tenths % 10n}%`
}
