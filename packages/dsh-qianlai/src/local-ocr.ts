import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type LocalOcrEngine = 'rapidocr-onnx' | 'windows-winrt-ocr' | 'macos-vision-ocr' | 'tesseract-cli'

export interface LocalOcrLine {
  readonly text: string
  readonly x?: number
  readonly y?: number
}

export interface LocalOcrResult {
  readonly engine: LocalOcrEngine
  readonly text: string
  readonly lines: readonly LocalOcrLine[]
  readonly warning?: string
}

export interface LocalOcrOptions {
  readonly signal?: AbortSignal
  readonly cacheDir?: string
  readonly timeoutMs?: number
  /** 仅用于测试或自定义注入；未传时按 RapidOCR ONNX -> 系统原生 OCR -> Tesseract 顺序探测。 */
  readonly customRunner?: (bytes: Uint8Array, mediaType: string, signal?: AbortSignal) => Promise<LocalOcrResult | null>
}

interface PaddleOcrServiceInstance {
  initialize?: () => Promise<void>
  recognize: (buf: Buffer) => Promise<{ text?: string; lines?: { text?: string }[] } | string>
}

const MIN_IMAGE_BYTES = 512
const DEFAULT_TIMEOUT_MS = 10_000
const WINDOWS_COLD_TIMEOUT_MS = 16_000
const MACOS_COLD_TOTAL_TIMEOUT_MS = 22_000
const MACOS_MIN_RUN_BUDGET_MS = 4_000
let rapidCliMissing = false
let tesseractCliMissing = false
let macOsSwiftcMissing = false
let macOsBinaryWarmed = false
let windowsWinRtWarmed = false
let windowsMissingZhLangPack = false
const macOsCompileInflight = new Map<string, Promise<string | null>>()
const paddleInstances = new Map<string, Promise<PaddleOcrServiceInstance | null>>()

export const WINDOWS_MISSING_ZH_OCR_HINT =
  '检测到当前 Windows 未安装简体中文系统 OCR 语言包，中文离线识别精度受限；可在「设置 → 时间和语言 → 语言」添加中文（简体）语言包，或使用支持看图的对话模型直接识别。'

/** 返回当前运行环境已观测到的本地 OCR 诊断提示（例如 Windows 缺少简体中文语言包）。 */
export function localOcrDiagnosticHint(): string | undefined {
  return windowsMissingZhLangPack ? WINDOWS_MISSING_ZH_OCR_HINT : undefined
}

function isEnoent(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'ENOENT')
}
const EXT_BY_MEDIA: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
}

/**
 * 规整本地 OCR（尤其是 Windows WinRT 按字切分中文）输出的文本：
 * - 去除汉字与汉字、汉字与中文标点之间的多余空格；
 * - 拼接被拆开的中文日期数字（如 `2026 年 1 1 月 05 日` -> `2026年11月05日`）；
 * - 去除控制字符并压缩多余空行。
 */
export function normalizeOcrText(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => {
      let s = line.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/[ \t]+/g, ' ').trim()
      // 反复消除汉字间及汉字与中文标点间的孤立空格
      s = s.replace(/(?<=[\p{Script=Han}（）《》【】：“”，。；、￥¥])\s+(?=[\p{Script=Han}（）《》【】：“”，。；、￥¥])/gu, '')
      s = s.replace(/(?<=[：￥¥])\s+(?=[0-9])/gu, '')
      s = s.replace(/(?<=[\p{Script=Han}])\s+(?=[0-9])/gu, ' ')
      s = s.replace(/(?<=[0-9])\s+(?=[\p{Script=Han}])/gu, '')
      // 合并中文日期中被拆开的年/月/日数字（如 2026 年 1 1 月 0 5 日 -> 2026年11月05日）
      s = s.replace(/(20\d{2}|19\d{2})年\s*(\d)\s+(\d)月/g, '$1年$2$3月')
      s = s.replace(/月\s*(\d)\s+(\d)日/g, '月$1$2日')
      s = s.replace(/(20\d{2}|19\d{2})年\s+(\d{1,2})月/g, '$1年$2月')
      s = s.replace(/月\s+(\d{1,2})日/g, '月$1日')
      return s
    })
    .filter(Boolean)
  return lines.join('\n')
}

function execFileAsync(
  command: string,
  args: readonly string[],
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('OCR aborted'))
      return
    }
    execFile(
      command,
      [...args],
      {
        encoding: 'utf8',
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        ...(signal ? { signal } : {}),
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    )
  })
}

async function withTempImage<T>(
  bytes: Uint8Array,
  mediaType: string,
  run: (dir: string, imagePath: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'qianlai-ocr-'))
  const ext = EXT_BY_MEDIA[mediaType] ?? '.png'
  const imagePath = join(dir, 'page' + ext)
  try {
    await writeFile(imagePath, bytes)
    return await run(dir, imagePath)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function getOrCreatePaddleOcr(cacheDir: string): Promise<PaddleOcrServiceInstance | null> {
  const existing = paddleInstances.get(cacheDir)
  if (existing) return existing
  const task = (async (): Promise<PaddleOcrServiceInstance | null> => {
    try {
      const req = createRequire(join(cacheDir, 'package.json'))
      const mod = req('ppu-paddle-ocr') as {
        PaddleOcrService?: new () => PaddleOcrServiceInstance
      }
      if (typeof mod.PaddleOcrService !== 'function') return null
      const svc = new mod.PaddleOcrService()
      if (typeof svc.initialize === 'function') await svc.initialize()
      return svc
    } catch {
      paddleInstances.delete(cacheDir)
      return null
    }
  })()
  paddleInstances.set(cacheDir, task)
  return task
}

/**
 * 优先级 1：本地隔离缓存的开源 PaddleOCR PP-OCRv4 ONNX（`ppu-paddle-ocr` + `onnxruntime-node`，按 cacheDir 复用已初始化实例），
 * 或宿主已安装的 `rapidocr_onnxruntime` CLI。未安装时零报错快速跳过。
 */
async function tryRapidOcr(
  bytes: Uint8Array,
  mediaType: string,
  cacheDir: string | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<LocalOcrResult | null> {
  if (cacheDir && existsSync(join(cacheDir, 'node_modules', 'ppu-paddle-ocr', 'package.json'))) {
    try {
      const svc = await getOrCreatePaddleOcr(cacheDir)
      if (svc) {
        const out = await svc.recognize(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
        const rawText = typeof out === 'string'
          ? out
          : typeof out?.text === 'string'
            ? out.text
            : Array.isArray(out?.lines)
              ? out.lines.map(l => l.text ?? '').join('\n')
              : ''
        const text = normalizeOcrText(rawText)
        if (text) {
          return {
            engine: 'rapidocr-onnx',
            text,
            lines: text.split('\n').map(line => ({ text: line })),
          }
        }
      }
    } catch {
      // 实例异常时清除缓存以便后续自愈，并回退至系统原生 OCR
      paddleInstances.delete(cacheDir)
    }
  }

  // 若宿主环境已安装 rapidocr_onnxruntime CLI，直接无 shell 调用（缺失后缓存 ENOENT 零开销跳过）
  if (!rapidCliMissing) {
    try {
      const stdout = await withTempImage(bytes, mediaType, (_dir, imagePath) =>
        execFileAsync('rapidocr_onnxruntime', ['-img', imagePath], timeoutMs, signal),
      )
      const text = normalizeOcrText(stdout)
      if (text) {
        return { engine: 'rapidocr-onnx', text, lines: text.split('\n').map(line => ({ text: line })) }
      }
    } catch (error) {
      if (isEnoent(error)) rapidCliMissing = true
      // Not installed; fall through
    }
  }
  return null
}

const WINDOWS_WINRT_OCR_SCRIPT = `
param([Parameter(Mandatory=$true)][string]$ImgPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function AwaitOp($op, $type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $t.Wait() | Out-Null
  return $t.Result
}
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$engine = $null
$hasZh = $false
foreach ($tag in @('zh-Hans-CN', 'zh-Hans', 'zh-CN')) {
  $lang = [Windows.Globalization.Language]::new($tag)
  if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
    if ($engine) { $hasZh = $true; break }
  }
}
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if (-not $engine) { Write-Output '{"missingZh":true,"lines":[]}'; exit 0 }
$file = AwaitOp ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImgPath)) ([Windows.Storage.StorageFile])
$stream = AwaitOp ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $decoder = AwaitOp ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = AwaitOp ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $res = AwaitOp ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines = @()
  foreach ($line in $res.Lines) {
    $first = $line.Words | Select-Object -First 1
    $lines += [PSCustomObject]@{
      text = $line.Text
      x = if ($first) { [Math]::Round($first.BoundingRect.X, 1) } else { 0 }
      y = if ($first) { [Math]::Round($first.BoundingRect.Y, 1) } else { 0 }
    }
  }
  ConvertTo-Json -InputObject ([PSCustomObject]@{ missingZh = (-not $hasZh); lines = $lines }) -Depth 4 -Compress
} finally {
  $stream.Dispose()
}
`

const WINDOWS_WINRT_SCRIPT_HASH = createHash('sha256')
  .update(WINDOWS_WINRT_OCR_SCRIPT)
  .digest('hex')
  .slice(0, 16)

const MACOS_VISION_OCR_SCRIPT = `
import Foundation
import ImageIO
import Vision

guard CommandLine.arguments.count > 1 else { exit(2) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil) else { exit(3) }

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
request.recognitionLanguages = ["zh-Hans", "en-US"]
let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
do {
  try handler.perform([request])
} catch {
  exit(4)
}

struct OcrItem {
  let text: String
  let x: Double
  let y: Double
}

var items: [OcrItem] = []
for obs in request.results ?? [] {
  guard let top = obs.topCandidates(1).first else { continue }
  let topY = max(0.0, min(1.0, 1.0 - Double(obs.boundingBox.origin.y + obs.boundingBox.size.height)))
  let leftX = max(0.0, min(1.0, Double(obs.boundingBox.origin.x)))
  items.append(OcrItem(
    text: top.string,
    x: (leftX * 1000.0).rounded() / 10.0,
    y: (topY * 1000.0).rounded() / 10.0
  ))
}
items.sort { a, b in
  if abs(a.y - b.y) <= 1.2 {
    return a.x < b.x
  }
  return a.y < b.y
}
let lines: [[String: Any]] = items.map { ["text": $0.text, "x": $0.x, "y": $0.y] }
do {
  let data = try JSONSerialization.data(withJSONObject: lines, options: [])
  if let json = String(data: data, encoding: .utf8) {
    print(json)
  }
} catch {
  exit(5)
}
`

const MACOS_VISION_SCRIPT_HASH = createHash('sha256')
  .update(MACOS_VISION_OCR_SCRIPT)
  .update('\0')
  .update(process.arch)
  .digest('hex')
  .slice(0, 16)

async function isTrustedUserBinary(binPath: string): Promise<boolean> {
  try {
    const info = await stat(binPath)
    if (!info.isFile()) return false
    if (typeof process.getuid === 'function' && info.uid !== process.getuid()) return false
    if ((info.mode & 0o022) !== 0) return false
    return true
  } catch {
    return false
  }
}

const MACOS_COMPILE_LOCK_STALE_MS = 45_000

async function waitForBinaryOrStaleLock(
  binPath: string,
  lockDir: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<'ready' | 'retry-lock' | 'timeout'> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (signal?.aborted) return 'timeout'
    if (existsSync(binPath) && await isTrustedUserBinary(binPath)) return 'ready'
    try {
      const lockStat = await stat(lockDir)
      if (Date.now() - lockStat.mtimeMs > MACOS_COMPILE_LOCK_STALE_MS) {
        await rm(lockDir, { recursive: true, force: true }).catch(() => {})
        return 'retry-lock'
      }
    } catch {
      return 'retry-lock'
    }
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  return (existsSync(binPath) && await isTrustedUserBinary(binPath)) ? 'ready' : 'timeout'
}

async function ensureMacOsVisionBinary(
  cacheDir: string | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string | null> {
  if (macOsSwiftcMissing) return null
  const uidTag = typeof process.getuid === 'function' ? String(process.getuid()) : 'u'
  // 辅助工具是与脚本内容和架构强绑定的无状态二进制，优先放当前用户私有临时目录共享复用，
  // 避免多工作区或多进程并行触发重复 swiftc 编译争抢 CPU。
  const candidateDirs = [
    join(tmpdir(), `qianlai-macos-vision-ocr-${uidTag}`),
    ...(cacheDir ? [join(cacheDir, 'macos-vision-ocr')] : []),
  ]
  let binDir: string | undefined
  for (const dir of candidateDirs) {
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const dirInfo = await stat(dir)
      if (!dirInfo.isDirectory()) continue
      if (typeof process.getuid === 'function' && dirInfo.uid !== process.getuid()) continue
      if ((dirInfo.mode & 0o022) !== 0) continue
      binDir = dir
      break
    } catch {
      // Try next candidate directory
    }
  }
  if (!binDir) return null

  const binPath = join(binDir, `vision-ocr-${MACOS_VISION_SCRIPT_HASH}`)
  if (existsSync(binPath) && await isTrustedUserBinary(binPath)) return binPath

  const existing = macOsCompileInflight.get(binPath)
  if (existing) return existing

  const task = (async (): Promise<string | null> => {
    const lockDir = join(binDir, `.compile-${MACOS_VISION_SCRIPT_HASH}.lock`)
    const compileBudget = Math.max(1_000, timeoutMs)
    let acquired = false
    let buildDir: string | undefined
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (signal?.aborted) return null
        if (existsSync(binPath) && await isTrustedUserBinary(binPath)) return binPath
        try {
          await mkdir(lockDir, { mode: 0o700 })
          acquired = true
          break
        } catch (lockErr) {
          const code = lockErr && typeof lockErr === 'object' && 'code' in lockErr ? (lockErr as { code?: unknown }).code : undefined
          if (code !== 'EEXIST') return null
          const waited = await waitForBinaryOrStaleLock(binPath, lockDir, compileBudget, signal)
          if (waited === 'ready') return binPath
          if (waited === 'timeout') return null
        }
      }
      if (!acquired) return (existsSync(binPath) && await isTrustedUserBinary(binPath)) ? binPath : null
      if (existsSync(binPath) && await isTrustedUserBinary(binPath)) return binPath

      buildDir = await mkdtemp(join(binDir, '.build-'))
      const srcPath = join(buildDir, 'main.swift')
      const tmpBin = join(buildDir, 'vision-ocr')
      await writeFile(srcPath, MACOS_VISION_OCR_SCRIPT, { encoding: 'utf8', mode: 0o600 })
      // Vision.framework 本身已是系统预编译原生代码；用 -Onone 跳过 LLVM 优化可大幅降低编译耗时与 CPU 争抢。
      await execFileAsync(
        'swiftc',
        ['-Onone', srcPath, '-o', tmpBin],
        compileBudget,
        signal,
      )
      await chmod(tmpBin, 0o700)
      await rename(tmpBin, binPath)
      return (await isTrustedUserBinary(binPath)) ? binPath : null
    } catch (error) {
      if (isEnoent(error)) macOsSwiftcMissing = true
      return null
    } finally {
      if (buildDir) await rm(buildDir, { recursive: true, force: true }).catch(() => {})
      if (acquired) await rm(lockDir, { recursive: true, force: true }).catch(() => {})
      macOsCompileInflight.delete(binPath)
    }
  })()

  macOsCompileInflight.set(binPath, task)
  return task
}

export function parseNativeOcrJson(rawStdout: string): LocalOcrLine[] {
  const trimmed = rawStdout.trim()
  if (!trimmed) return []
  const parsed = JSON.parse(trimmed) as
    | { text?: unknown; x?: unknown; y?: unknown }
    | { text?: unknown; x?: unknown; y?: unknown }[]
    | { missingZh?: unknown; lines?: unknown }
  const rawItems = parsed && !Array.isArray(parsed) && typeof parsed === 'object' && 'lines' in parsed
    ? (Array.isArray(parsed.lines) ? parsed.lines : [])
    : Array.isArray(parsed)
      ? parsed
      : [parsed]
  return rawItems
    .map(item => {
      const rec = item as { text?: unknown; x?: unknown; y?: unknown }
      return {
        text: normalizeOcrText(String(rec?.text ?? '')),
        ...(typeof rec?.x === 'number' && Number.isFinite(rec.x) ? { x: rec.x } : {}),
        ...(typeof rec?.y === 'number' && Number.isFinite(rec.y) ? { y: rec.y } : {}),
      }
    })
    .filter(line => line.text.length > 0)
}

interface NativeOcrAttempt {
  readonly ran: boolean
  readonly result: LocalOcrResult | null
}

let cachedWindowsScriptPath: string | null = null

async function ensureWindowsWinRtScript(): Promise<string> {
  if (cachedWindowsScriptPath && existsSync(cachedWindowsScriptPath)) return cachedWindowsScriptPath
  const target = join(tmpdir(), `qianlai-winrt-ocr-${WINDOWS_WINRT_SCRIPT_HASH}.ps1`)
  if (!existsSync(target)) {
    await writeFile(target, WINDOWS_WINRT_OCR_SCRIPT, 'utf8')
  }
  cachedWindowsScriptPath = target
  return target
}

async function tryWindowsNativeOcr(
  bytes: Uint8Array,
  mediaType: string,
  explicitTimeoutMs: number | undefined,
  signal?: AbortSignal,
): Promise<NativeOcrAttempt> {
  if (process.platform !== 'win32') return { ran: false, result: null }
  const budgetMs = explicitTimeoutMs ?? (windowsWinRtWarmed ? DEFAULT_TIMEOUT_MS : WINDOWS_COLD_TIMEOUT_MS)
  try {
    const scriptPath = await ensureWindowsWinRtScript()
    return await withTempImage(bytes, mediaType, async (_dir, imagePath) => {
      const stdout = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-ImgPath', imagePath],
        budgetMs,
        signal,
      )
      windowsWinRtWarmed = true
      let missingZh = false
      try {
        const envelope = JSON.parse(stdout.trim()) as { missingZh?: unknown }
        if (envelope && typeof envelope === 'object' && !Array.isArray(envelope) && envelope.missingZh === true) {
          missingZh = true
          windowsMissingZhLangPack = true
        }
      } catch {
        // Fallback to raw line array parsing
      }
      const lines = parseNativeOcrJson(stdout)
      if (!lines.length) return { ran: true, result: null }
      return {
        ran: true,
        result: {
          engine: 'windows-winrt-ocr',
          text: lines.map(l => l.text).join('\n'),
          lines,
          ...(missingZh ? { warning: WINDOWS_MISSING_ZH_OCR_HINT } : {}),
        },
      }
    })
  } catch {
    return { ran: false, result: null }
  }
}

async function tryMacOsVisionOcr(
  bytes: Uint8Array,
  mediaType: string,
  cacheDir: string | undefined,
  explicitTimeoutMs: number | undefined,
  signal?: AbortSignal,
): Promise<NativeOcrAttempt> {
  if (process.platform !== 'darwin') return { ran: false, result: null }
  const totalBudget = explicitTimeoutMs ?? (macOsBinaryWarmed ? DEFAULT_TIMEOUT_MS : MACOS_COLD_TOTAL_TIMEOUT_MS)
  const deadline = Date.now() + totalBudget
  try {
    const compileBudget = Math.max(1_000, totalBudget - MACOS_MIN_RUN_BUDGET_MS)
    const compiledBin = await ensureMacOsVisionBinary(cacheDir, compileBudget, signal)
    const remaining = deadline - Date.now()
    if (remaining < 1_000 || signal?.aborted) return { ran: false, result: null }
    return await withTempImage(bytes, mediaType, async (dir, imagePath) => {
      let stdout: string
      if (compiledBin) {
        stdout = await execFileAsync(compiledBin, [imagePath], remaining, signal)
        macOsBinaryWarmed = true
      } else if (macOsSwiftcMissing) {
        const scriptPath = join(dir, 'main.swift')
        await writeFile(scriptPath, MACOS_VISION_OCR_SCRIPT, 'utf8')
        stdout = await execFileAsync('swift', [scriptPath, imagePath], remaining, signal)
        macOsBinaryWarmed = true
      } else {
        // swiftc 存在但已因高负载超时或失败时，不再叠加启动第二轮 swift 解释器拖慢调用方超时。
        return { ran: false, result: null }
      }
      const lines = parseNativeOcrJson(stdout)
      if (!lines.length) return { ran: true, result: null }
      return {
        ran: true,
        result: {
          engine: 'macos-vision-ocr',
          text: lines.map(l => l.text).join('\n'),
          lines,
        },
      }
    })
  } catch {
    return { ran: false, result: null }
  }
}

async function tryTesseractOcr(bytes: Uint8Array, mediaType: string, timeoutMs: number, signal?: AbortSignal): Promise<LocalOcrResult | null> {
  if (tesseractCliMissing) return null
  try {
    const stdout = await withTempImage(bytes, mediaType, (_dir, imagePath) =>
      execFileAsync('tesseract', [imagePath, 'stdout', '-l', 'chi_sim+eng', '--oem', '1'], timeoutMs, signal),
    )
    const text = normalizeOcrText(stdout)
    if (!text) return null
    return { engine: 'tesseract-cli', text, lines: text.split('\n').map(line => ({ text: line })) }
  } catch (error) {
    if (isEnoent(error)) tesseractCliMissing = true
    return null
  }
}

/**
 * 免费开源本地 OCR 级联入口（零包体积膨胀、零外部云端调用）：
 * 1. 本地 RapidOCR / PP-OCRv4 ONNX（若用户已按需缓存于 `cacheDir` 或本机装有 `rapidocr_onnxruntime`）；
 * 2. 零下载系统内置离线 OCR（Windows `Windows.Media.Ocr` / macOS Apple Vision）；
 * 3. 可选本地 `tesseract`（`chi_sim+eng`）。
 * 均不可用或极小占位图时静默返回 `null`，由上层无缝回退视觉模型。
 */
export async function recognizeImageLocally(
  bytes: Uint8Array,
  mediaType: string,
  options: LocalOcrOptions = {},
): Promise<LocalOcrResult | null> {
  if (options.signal?.aborted) return null
  if (bytes.length < MIN_IMAGE_BYTES) return null
  if (process.env.QIANLAI_DISABLE_LOCAL_OCR === '1') return null

  if (options.customRunner) {
    try {
      return await options.customRunner(bytes, mediaType, options.signal)
    } catch {
      return null
    }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const rapid = await tryRapidOcr(bytes, mediaType, options.cacheDir, timeoutMs, options.signal)
  if (rapid) return rapid

  if (process.platform === 'win32') {
    const win = await tryWindowsNativeOcr(bytes, mediaType, options.timeoutMs, options.signal)
    if (win.result) return win.result
    if (win.ran) return null
  } else if (process.platform === 'darwin') {
    const mac = await tryMacOsVisionOcr(bytes, mediaType, options.cacheDir, options.timeoutMs, options.signal)
    if (mac.result) return mac.result
    if (mac.ran) return null
  }

  return tryTesseractOcr(bytes, mediaType, timeoutMs, options.signal)
}

/** 按需在独立缓存目录安装开源 PaddleOCR PP-OCRv4 ONNX（不污染插件主依赖）。 */
export async function ensureRapidOcrCacheDir(cacheDir: string): Promise<string> {
  await mkdir(cacheDir, { recursive: true, mode: 0o700 })
  return cacheDir
}
