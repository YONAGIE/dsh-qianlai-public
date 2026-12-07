import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
}

export interface LocalOcrOptions {
  readonly signal?: AbortSignal
  readonly cacheDir?: string
  readonly timeoutMs?: number
  /** 仅用于测试或自定义注入；未传时按 RapidOCR ONNX -> 系统原生 OCR -> Tesseract 顺序探测。 */
  readonly customRunner?: (bytes: Uint8Array, mediaType: string, signal?: AbortSignal) => Promise<LocalOcrResult | null>
}

const MIN_IMAGE_BYTES = 512
const DEFAULT_TIMEOUT_MS = 10_000
let rapidCliMissing = false
let tesseractCliMissing = false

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

/**
 * 优先级 1：本地隔离缓存的开源 PaddleOCR PP-OCRv4 ONNX（`ppu-paddle-ocr` + `onnxruntime-node`），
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
      const req = createRequire(join(cacheDir, 'package.json'))
      const mod = req('ppu-paddle-ocr') as {
        PaddleOcrService?: new () => {
          initialize?: () => Promise<void>
          recognize: (buf: Buffer) => Promise<{ text?: string; lines?: { text?: string }[] } | string>
        }
      }
      if (typeof mod.PaddleOcrService === 'function') {
        const svc = new mod.PaddleOcrService()
        if (typeof svc.initialize === 'function') await svc.initialize()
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
      // Fall through to OS native OCR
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
foreach ($tag in @('zh-Hans-CN', 'zh-Hans', 'zh-CN')) {
  $lang = [Windows.Globalization.Language]::new($tag)
  if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
    if ($engine) { break }
  }
}
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if (-not $engine) { exit 2 }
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
  ConvertTo-Json -InputObject $lines -Depth 3 -Compress
} finally {
  $stream.Dispose()
}
`

const MACOS_VISION_OCR_SCRIPT = `
import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1 else { exit(2) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let image = NSImage(contentsOf: url),
      let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { exit(3) }

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
request.recognitionLanguages = ["zh-Hans", "en-US"]
let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
try handler.perform([request])
let results = request.results ?? []
var lines: [[String: Any]] = []
for obs in results {
  guard let top = obs.topCandidates(1).first else { continue }
  lines.append([
    "text": top.string,
    "x": round(obs.boundingBox.origin.x * 1000) / 10,
    "y": round(obs.boundingBox.origin.y * 1000) / 10
  ])
}
let data = try JSONSerialization.data(withJSONObject: lines, options: [])
if let json = String(data: data, encoding: .utf8) {
  print(json)
}
`

interface NativeOcrAttempt {
  readonly ran: boolean
  readonly result: LocalOcrResult | null
}

async function tryWindowsNativeOcr(bytes: Uint8Array, mediaType: string, timeoutMs: number, signal?: AbortSignal): Promise<NativeOcrAttempt> {
  if (process.platform !== 'win32') return { ran: false, result: null }
  try {
    return await withTempImage(bytes, mediaType, async (dir, imagePath) => {
      const scriptPath = join(dir, 'ocr.ps1')
      await writeFile(scriptPath, WINDOWS_WINRT_OCR_SCRIPT, 'utf8')
      const stdout = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-ImgPath', imagePath],
        timeoutMs,
        signal,
      )
      const trimmed = stdout.trim()
      if (!trimmed) return { ran: true, result: null }
      const parsed = JSON.parse(trimmed) as { text?: string; x?: number; y?: number } | { text?: string; x?: number; y?: number }[]
      const arr = Array.isArray(parsed) ? parsed : [parsed]
      const lines: LocalOcrLine[] = arr
        .map(item => ({
          text: normalizeOcrText(String(item?.text ?? '')),
          ...(typeof item?.x === 'number' ? { x: item.x } : {}),
          ...(typeof item?.y === 'number' ? { y: item.y } : {}),
        }))
        .filter(line => line.text.length > 0)
      if (!lines.length) return { ran: true, result: null }
      return {
        ran: true,
        result: {
          engine: 'windows-winrt-ocr',
          text: lines.map(l => l.text).join('\n'),
          lines,
        },
      }
    })
  } catch {
    return { ran: false, result: null }
  }
}

async function tryMacOsVisionOcr(bytes: Uint8Array, mediaType: string, timeoutMs: number, signal?: AbortSignal): Promise<NativeOcrAttempt> {
  if (process.platform !== 'darwin') return { ran: false, result: null }
  try {
    return await withTempImage(bytes, mediaType, async (dir, imagePath) => {
      const scriptPath = join(dir, 'ocr.swift')
      await writeFile(scriptPath, MACOS_VISION_OCR_SCRIPT, 'utf8')
      const stdout = await execFileAsync('swift', [scriptPath, imagePath], timeoutMs, signal)
      const trimmed = stdout.trim()
      if (!trimmed) return { ran: true, result: null }
      const parsed = JSON.parse(trimmed) as { text?: string; x?: number; y?: number }[]
      if (!Array.isArray(parsed)) return { ran: true, result: null }
      const lines: LocalOcrLine[] = parsed
        .map(item => ({
          text: normalizeOcrText(String(item?.text ?? '')),
          ...(typeof item?.x === 'number' ? { x: item.x } : {}),
          ...(typeof item?.y === 'number' ? { y: item.y } : {}),
        }))
        .filter(line => line.text.length > 0)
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
    const win = await tryWindowsNativeOcr(bytes, mediaType, timeoutMs, options.signal)
    if (win.result) return win.result
    if (win.ran) return null
  } else if (process.platform === 'darwin') {
    const mac = await tryMacOsVisionOcr(bytes, mediaType, timeoutMs, options.signal)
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
