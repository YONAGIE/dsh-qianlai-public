/**
 * 钱来张姐 · 零依赖实时数字滚动与渐进生长工具（完全兼容 Node/Vitest 无 DOM 环境与 prefers-reduced-motion）。
 */

export interface ParsedAmountToken {
  readonly prefix: string
  readonly suffix: string
  readonly value: number
  readonly decimals: number
  readonly useCommas: boolean
}

const AMOUNT_TOKEN_RE = /^(.*?)(-?)([¥￥]?)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(.*)$/

/**
 * 从金额或分值文案中提取首个可平滑插值的数值段（如 `¥150,000`、`-¥12,500.00`、`91 分`、`已用 ¥150,000.00 / ¥300,000.00`）。
 * 保持负号始终位于 `¥` 之前，确保千分位与小数位严格一致。
 */
export function parseAnimatedAmount(raw: string): ParsedAmountToken | null {
  const str = String(raw ?? '')
  const match = AMOUNT_TOKEN_RE.exec(str)
  if (!match) return null
  const [, lead = '', sign = '', currency = '', intPart = '', decPart = '', tail = ''] = match
  const numeric = Number(`${sign}${intPart.replace(/,/g, '')}${decPart ? `.${decPart}` : ''}`)
  if (!Number.isFinite(numeric)) return null
  return {
    prefix: `${lead}${currency}`,
    suffix: tail,
    value: numeric,
    decimals: decPart.length,
    useCommas: intPart.includes(',') || Math.abs(numeric) >= 1000,
  }
}

export function formatAnimatedAmount(token: ParsedAmountToken, current: number): string {
  const safe = Math.abs(current) < 0.0005 ? 0 : current
  const isNeg = safe < 0
  const abs = Math.abs(safe)
  const fixed = token.decimals > 0 ? abs.toFixed(token.decimals) : String(Math.round(abs))
  const [intStr = '0', decStr] = fixed.split('.')
  const shouldGroup = token.useCommas || (/[¥￥]$/.test(token.prefix) && abs >= 1000)
  const grouped = shouldGroup ? intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : intStr
  const body = decStr !== undefined ? `${grouped}.${decStr}` : grouped
  // 若前缀末尾包含货币符号（如 `已用 ¥` 或 `¥`），负号必须置于货币符号之前
  const currencyMatch = /^(.*?)([¥￥])$/.exec(token.prefix)
  if (isNeg && currencyMatch) {
    return `${currencyMatch[1]}-${currencyMatch[2]}${body}${token.suffix}`
  }
  return `${token.prefix}${isNeg ? '-' : ''}${body}${token.suffix}`
}

export function useAnimatedText(
  targetText: string,
  hooks: {
    readonly useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
    readonly useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
    readonly useRef: <T>(initial: T) => { current: T }
  },
  options: { readonly durationMs?: number; readonly startFromZero?: boolean } = {},
): string {
  const { useState, useEffect, useRef } = hooks
  const durationMs = options.durationMs ?? 520
  const startFromZero = Boolean(options.startFromZero)

  const canAnimate = typeof window !== 'undefined'
    && typeof window.requestAnimationFrame === 'function'
    && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const targetParsed = parseAnimatedAmount(targetText)
  const [display, setDisplay] = useState<string>(() => {
    if (startFromZero && canAnimate && targetParsed && targetParsed.value !== 0) {
      return formatAnimatedAmount(targetParsed, 0)
    }
    return targetText
  })
  const currentNumRef = useRef<number>(
    startFromZero && canAnimate && targetParsed && targetParsed.value !== 0
      ? 0
      : (targetParsed?.value ?? 0),
  )
  const lastTargetRef = useRef<string>(display)

  useEffect(() => {
    const parsed = parseAnimatedAmount(targetText)
    if (!canAnimate || !parsed) {
      currentNumRef.current = parsed?.value ?? 0
      lastTargetRef.current = targetText
      setDisplay(targetText)
      return undefined
    }
    const from = currentNumRef.current
    const to = parsed.value
    if (Math.abs(to - from) < 0.001 && lastTargetRef.current === targetText) {
      setDisplay(targetText)
      return undefined
    }
    if (Math.abs(to - from) < 0.001) {
      currentNumRef.current = to
      lastTargetRef.current = targetText
      setDisplay(targetText)
      return undefined
    }

    let rafId = 0
    const startTs = window.performance.now()
    const step = (now: number) => {
      const elapsed = now - startTs
      const t = Math.min(1, Math.max(0, elapsed / durationMs))
      // easeOutCubic：起步干脆、收尾轻盈落位
      const eased = 1 - Math.pow(1 - t, 3)
      const val = from + (to - from) * eased
      currentNumRef.current = val
      if (t >= 1) {
        currentNumRef.current = to
        lastTargetRef.current = targetText
        setDisplay(targetText)
        return
      }
      setDisplay(formatAnimatedAmount(parsed, val))
      rafId = window.requestAnimationFrame(step)
    }
    rafId = window.requestAnimationFrame(step)
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [targetText, canAnimate, durationMs])

  return canAnimate ? display : targetText
}
