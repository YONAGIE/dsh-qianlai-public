import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { Worker } from 'node:worker_threads'

import { extractInvoiceFromXml, extractSocialProofFromText, parseOfdDocument } from './document-extractors.js'
import { localOcrDiagnosticHint, recognizeImageLocally, type LocalOcrOptions } from './local-ocr.js'
import { refuse } from './period.js'

export interface UploadOptions { page?: number; sheet?: number; startRow?: number; offset?: number }
export interface UploadImage { type: 'image'; mediaType: string; data: string }
export interface UploadResult {
  accepted: boolean
  [key: string]: unknown
  images?: UploadImage[]
}

export const MAX_MATERIAL_BYTES = 8 * 1024 * 1024
export const MAX_UPLOAD_TEXT_CHARS = 18_000
export const MAX_UPLOAD_SHEET_ROWS = 60
export const MAX_UPLOAD_SHEET_CHARS = 14_000
export const UNTRUSTED_CONTENT_TRUST = 'untrusted-external-document'
export interface MaterialSource { fingerprint: string; name: string; bytes: Uint8Array }

function sliceTextWithOffset(fullText: string, offset: number, limit = MAX_UPLOAD_TEXT_CHARS) {
  if (offset > fullText.length) return undefined
  const end = Math.min(offset + limit, fullText.length)
  return {
    text: fullText.slice(offset, end),
    truncated: end < fullText.length,
    nextOffset: end < fullText.length ? end : null,
  }
}

export function materialSource(bytes: Uint8Array, ext: string, name: string): MaterialSource {
  return {
    fingerprint: createHash('sha256').update(ext).update('\0').update(bytes).digest('hex'),
    name: name.replace(/[\p{C}]/gu, '').trim().slice(0, 200) || '未命名材料',
    bytes,
  }
}

export function isPathWithinRoot(
  targetPath: string,
  rootPath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const pathSep = platform === 'win32' ? '\\' : '/'
  const normalize = (p: string) => {
    const unified = platform === 'win32' ? p.replaceAll('/', '\\').toLowerCase() : p
    return unified.endsWith(pathSep) ? unified : unified + pathSep
  }
  const normalizedTarget = platform === 'win32' ? targetPath.replaceAll('/', '\\').toLowerCase() : targetPath
  return normalizedTarget.startsWith(normalize(rootPath))
}

const PDF_OCR_BOILERPLATE_PATTERNS = [
  /第\s*\d+\s*页(?:\s*[/／共]\s*\d+\s*页)?/gi,
  /Page\s*\d+(?:\s*(?:of|\/)\s*\d+)?/gi,
  /(?:打印|导出|生成)(?:日期|时间)\s*[:：]?\s*20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?/gi,
  /https?:\/\/\S+/gi,
  /(?:电子签章(?:已验真)?|仅供核对|电子归档|扫描全能王|CamScanner|内部资料|水印)/gi,
]

/**
 * 判断 PDF 页面是否需要补跑本地离线 OCR：
 * - 已通过确定性结构化校验（verified）则无需再跑 OCR；
 * - 纯扫描页（< 12 字）必跑；
 * - 剔除页眉/页脚/页码/打印时间/电子签章水印后有效正文不足 24 字，或仅有少量抬头行（<= 3 行、< 120 字）
 *   且不含金额/长编号时，判定为「带页眉签章的混合扫描 PDF」，自动触发 OCR 防止静默漏读。
 */
export function shouldTriggerPdfOcr(rawText: string, structured?: unknown): boolean {
  if (structured && typeof structured === 'object' && (structured as { verified?: unknown }).verified === true) {
    return false
  }
  const trimmed = rawText.trim()
  if (trimmed.length < 12) return true
  let meaningful = trimmed
  for (const pattern of PDF_OCR_BOILERPLATE_PATTERNS) {
    meaningful = meaningful.replace(pattern, ' ')
  }
  const compact = meaningful.replace(/[\s\-_.:：/\\|()（）[\]【】]+/g, '')
  if (compact.length < 24) return true
  const nonEmptyLines = meaningful.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const hasFinancialSignal = /\d+\.\d{2}/.test(meaningful) || /\d{8,}/.test(meaningful)
  return trimmed.length < 120 && nonEmptyLines.length <= 3 && !hasFinancialSignal
}

async function parseVerifiedBytes(
  bytes: Buffer,
  ext: string,
  options: UploadOptions,
  signal?: AbortSignal,
  ocrOptions?: LocalOcrOptions,
): Promise<UploadResult> {
  if (signal?.aborted) return refuse('FILE_PARSE_CANCELLED', '文件读取已取消，没有导入或记账。')
  for (const [key, value] of Object.entries(options)) {
    if (!Number.isSafeInteger(value) || value < (key === 'offset' ? 0 : 1))
      return refuse('POSITION_INVALID', '页码、工作表和起始行必须是正整数；offset 必须是非负整数。')
  }
  const normalizedExt = ext.toLowerCase()
  const picture = ['.png', '.jpg', '.jpeg', '.webp'].includes(normalizedExt)
  if (!picture && !['.csv', '.tsv', '.txt', '.xls', '.xlsx', '.pdf', '.xml', '.ofd'].includes(normalizedExt))
    return refuse('FILE_TYPE_UNSUPPORTED', '支持 CSV、TSV、TXT、XLS、XLSX、PDF、XML、OFD、PNG、JPEG 和 WebP。')
  if (bytes.length > MAX_MATERIAL_BYTES) return refuse('FILE_TOO_LARGE', '文件超过 8 MB，请按月份或页码拆分后上传。')
  if (picture) {
    const png = normalizedExt === '.png'
    const webp = normalizedExt === '.webp'
    const valid = png ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      : webp ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        : bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
    if (!valid) return refuse('FILE_FORMAT_MISMATCH', '图片内容与扩展名不符，请重新发送原图。')
    const mediaType = png ? 'image/png' : webp ? 'image/webp' : 'image/jpeg'
    const ocr = await recognizeImageLocally(bytes, mediaType, {
      ...(ocrOptions ?? {}),
      ...(signal ? { signal } : {}),
    })
    const offset = options.offset ?? 0
    const ocrFullText = ocr && ocr.text.length >= 8 ? ocr.text : undefined
    const ocrSlice = ocrFullText ? sliceTextWithOffset(ocrFullText, offset) : undefined
    if (offset > 0 && !ocrSlice) return refuse('POSITION_INVALID', 'offset 超出图片识别文本长度。')
    const structured = ocr && ocr.text.length >= 16 ? extractSocialProofFromText(ocr.text) : undefined
    const ocrWarning = ocr?.warning ?? localOcrDiagnosticHint()
    return {
      accepted: true,
      format: normalizedExt.slice(1),
      contentTrust: UNTRUSTED_CONTENT_TRUST,
      ...(ocrSlice ? { text: ocrSlice.text, truncated: ocrSlice.truncated, nextOffset: ocrSlice.nextOffset, ocrEngine: ocr!.engine } : {}),
      ...(ocrWarning ? { ocrWarning } : {}),
      ...(structured ? { structured } : {}),
      images: [{ type: 'image', mediaType, data: bytes.toString('base64') }],
      ...(ocrSlice
        ? { guidance: `${ocrWarning ? `${ocrWarning} ` : ''}已通过免费本地离线 OCR 提取图片文字（纯文本模型也可直接读取）；如支持看图请同步对照原图核对关键金额与日期，nextOffset 非空请继续续读。读取不会记账。` }
        : ocrWarning
          ? { guidance: ocrWarning }
          : {}),
    }
  }
  return parseUpload(bytes, normalizedExt, options, signal, ocrOptions)
}

/** Read only received attachments. Parsing never runs inside a book write transaction. */
export async function readUpload(
  dshHome: string, path: string, options: UploadOptions = {}, signal?: AbortSignal,
  onSource?: (source: MaterialSource) => void,
): Promise<UploadResult> {
  if (signal?.aborted) return refuse('FILE_PARSE_CANCELLED', '文件读取已取消，没有导入或记账。')
  for (const [key, value] of Object.entries(options)) {
    if (!Number.isSafeInteger(value) || value < (key === 'offset' ? 0 : 1))
      return refuse('POSITION_INVALID', '页码、工作表和起始行必须是正整数；offset 必须是非负整数。')
  }
  let real: string
  try {
    real = realpathSync(path)
    const root = realpathSync(join(dshHome, 'attachments'))
    if (!isPathWithinRoot(real, root)) {
      return refuse(
        'FILE_OUTSIDE_UPLOADS',
        '只能读老板在对话里上传的附件；若为本轮通过 @ 引用或拖入的本地文件（PDF/Excel/CSV/图片/XML/OFD），请改用 moneycome_read_referenced_pdf 按 fileIndex 读取。',
      )
    }
    const stat = statSync(real)
    if (!stat.isFile()) return refuse('FILE_NOT_FOUND', '附件路径不是文件。')
    if (stat.size > MAX_MATERIAL_BYTES) return refuse('FILE_TOO_LARGE', '文件超过 8 MB，请按月份或页码拆分后上传。')
  } catch {
    return refuse(
      'FILE_NOT_FOUND',
      '在对话附件目录中找不到这个文件；若为本轮通过 @ 引用或拖入的本地文件（PDF/Excel/CSV/图片/XML/OFD），请改用 moneycome_read_referenced_pdf 按 fileIndex 读取。',
    )
  }
  const ext = extname(real).toLowerCase()
  const picture = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext)
  if (!picture && !['.csv', '.tsv', '.txt', '.xls', '.xlsx', '.pdf', '.xml', '.ofd'].includes(ext))
    return refuse('FILE_TYPE_UNSUPPORTED', '支持 CSV、TSV、TXT、XLS、XLSX、PDF、XML、OFD、PNG、JPEG 和 WebP。')
  let bytes: Buffer
  try { bytes = readFileSync(real) }
  catch { return refuse('FILE_NOT_FOUND', '找不到可读取的附件。请重新发送这份材料。') }
  if (bytes.length > MAX_MATERIAL_BYTES) return refuse('FILE_TOO_LARGE', '文件超过 8 MB，请按月份或页码拆分后上传。')
  onSource?.(materialSource(bytes, ext, basename(real)))
  return parseVerifiedBytes(bytes, ext, options, signal, { cacheDir: join(dshHome, 'qianlai-ocr') })
}

/** The caller has already authorized and bounded the referenced file bytes. */
export function parseReferencedUpload(
  bytes: Uint8Array,
  ext: string,
  options: UploadOptions = {},
  signal?: AbortSignal,
  ocr?: string | LocalOcrOptions,
): Promise<UploadResult> {
  const ocrOptions = typeof ocr === 'string' ? { cacheDir: ocr } : ocr
  return parseVerifiedBytes(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), ext, options, signal, ocrOptions)
}

/** The caller has already authorized and bounded the referenced PDF bytes. */
export function parseReferencedPdf(
  bytes: Uint8Array,
  page: number,
  signal?: AbortSignal,
  ocr?: string | LocalOcrOptions,
): Promise<UploadResult> {
  return parseReferencedUpload(bytes, '.pdf', { page }, signal, ocr)
}

function workerExecArgv(): string[] {
  const args: string[] = []
  const argv = process.execArgv
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i]!
    if (cur === '--input-type') {
      i++
      continue
    }
    if (cur.startsWith('--input-type=')) continue
    args.push(cur)
  }
  return args
}

async function parseUpload(bytes: Buffer, ext: string, options: UploadOptions, signal?: AbortSignal, ocrOptions?: LocalOcrOptions): Promise<UploadResult> {
  if ((ext === '.xlsx' && !bytes.subarray(0, 4).equals(Buffer.from('504b0304', 'hex'))) ||
      (ext === '.ofd' && !bytes.subarray(0, 4).equals(Buffer.from('504b0304', 'hex'))) ||
      (ext === '.xls' && !bytes.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'))) ||
      (ext === '.pdf' && !bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))))
    return refuse('FILE_FORMAT_MISMATCH', '文件内容与扩展名不符。请重新导出有效的 XLS/XLSX/PDF/OFD 文件，不要只修改文件名。')
  if (ext === '.ofd') {
    let parsed: ReturnType<typeof parseOfdDocument>
    try {
      parsed = parseOfdDocument(bytes)
    } catch {
      return refuse('FILE_PARSE_FAILED', '这份 OFD 文件压缩结构损坏或超出安全解压限制，请重新导出后上传。')
    }
    if (!parsed) return refuse('FILE_PARSE_FAILED', '未能从这份 OFD 文件中读取有效发票或文本内容。')
    const offset = options.offset ?? 0
    const slice = sliceTextWithOffset(parsed.text, offset)
    if (!slice) return refuse('POSITION_INVALID', 'offset 超出文件长度。')
    return {
      accepted: true,
      format: 'ofd',
      contentTrust: UNTRUSTED_CONTENT_TRUST,
      text: slice.text,
      truncated: slice.truncated,
      nextOffset: slice.nextOffset,
      ...(parsed.structured ? { structured: parsed.structured } : {}),
      guidance: parsed.structured?.verified
        ? '已直接解析数电票 OFD 原生结构化字段并通过金额核验（structured），可直接核对后调用 moneycome_check_invoice；nextOffset 非空可继续续读。读取不会记账。'
        : '已提取 OFD 文本内容，请核对后调用对应业务工具；nextOffset 非空可继续续读。读取不会记账。',
    }
  }
  if (['.csv', '.tsv', '.txt', '.xml'].includes(ext)) {
    let text: string
    const bom = bytes.subarray(0, 2).toString('hex')
    if (bom === 'fffe' || bom === 'feff') {
      text = new TextDecoder(bom === 'fffe' ? 'utf-16le' : 'utf-16be').decode(bytes)
    } else {
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      catch { text = new TextDecoder('gb18030').decode(bytes) }
    }
    text = text.replace(/^\uFEFF/, '')
    const offset = options.offset ?? 0
    const slice = sliceTextWithOffset(text, offset)
    if (!slice) return refuse('POSITION_INVALID', 'offset 超出文件长度。')
    const structured = ext === '.xml' && offset === 0 ? extractInvoiceFromXml(text, 'xml') : undefined
    return {
      accepted: true,
      format: ext.slice(1),
      contentTrust: UNTRUSTED_CONTENT_TRUST,
      text: slice.text,
      truncated: slice.truncated,
      nextOffset: slice.nextOffset,
      ...(structured ? { structured } : {}),
      ...(structured?.verified ? { guidance: '已直接解析数电票原生 XML 并通过金额核验（structured），可直接核对后调用 moneycome_check_invoice。读取不会记账。' } : {}),
    }
  }
  const offset = options.offset ?? 0
  const parsedRaw = await new Promise<UploadResult>(resolve => {
    const worker = new Worker(new URL('./upload-worker.js', import.meta.url), {
      workerData: {
        bytes,
        ext,
        page: options.page ?? 1,
        sheet: options.sheet ?? 1,
        startRow: options.startRow ?? 1,
        offset,
        maxTextChars: MAX_UPLOAD_TEXT_CHARS,
        maxSheetRows: MAX_UPLOAD_SHEET_ROWS,
        maxSheetChars: MAX_UPLOAD_SHEET_CHARS,
      },
      execArgv: workerExecArgv(),
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    })
    let finished = false
    const finish = (result: UploadResult) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancelled)
      void worker.terminate()
      resolve(result)
    }
    const cancelled = () => finish(refuse('FILE_PARSE_CANCELLED', '文件读取已取消，没有导入或记账。'))
    const timer = setTimeout(() => finish(refuse('FILE_PARSE_TIMEOUT', '文件解析超时，已停止本次解析，没有改动账本。请拆分文件后重试。')), 45_000)
    signal?.addEventListener('abort', cancelled, { once: true })
    if (signal?.aborted) cancelled()
    worker.once('message', (result: UploadResult) => finish(result))
    worker.once('error', () => finish(refuse('FILE_PARSE_FAILED', '文件无法解析或超出解析内存，请检查文件或拆分后重试。没有改动账本。')))
    worker.once('exit', () => { if (!finished) finish(refuse('FILE_PARSE_FAILED', '文件解析提前结束，没有改动账本。')) })
  })
  const { _rawTextLength, _headText, ...parsed } = parsedRaw as UploadResult & { _rawTextLength?: number; _headText?: string }
  // 纯扫描 PDF 页及带页眉/水印/电子签章的混合扫描 PDF 自动触发本地离线 OCR，独立写入 ocrText（保留原始 text 不破坏旧契约）
  if (
    ext === '.pdf' &&
    parsed.accepted &&
    typeof parsed.text === 'string' &&
    shouldTriggerPdfOcr(typeof _headText === 'string' ? _headText : parsed.text, parsed.structured) &&
    parsed.images?.[0] &&
    !signal?.aborted
  ) {
    const pageImg = Buffer.from(parsed.images[0].data, 'base64')
    const ocr = await recognizeImageLocally(pageImg, parsed.images[0].mediaType, {
      ...ocrOptions,
      ...(signal ? { signal } : {}),
    })
    const ocrWarning = ocr?.warning ?? localOcrDiagnosticHint()
    if (ocr && ocr.text.length >= 8) {
      const rawTextLen = typeof _rawTextLength === 'number' ? _rawTextLength : parsed.text.length
      if (offset > Math.max(rawTextLen, ocr.text.length)) {
        return refuse('POSITION_INVALID', 'offset 超出当前页文本长度。')
      }
      const ocrEnd = Math.min(offset + MAX_UPLOAD_TEXT_CHARS, ocr.text.length)
      const ocrText = offset < ocr.text.length ? ocr.text.slice(offset, ocrEnd) : ''
      const textNext = typeof parsed.nextOffset === 'number' ? parsed.nextOffset : null
      const ocrNext = ocrEnd < ocr.text.length ? ocrEnd : null
      const nextOffset = textNext ?? ocrNext
      const structured = parsed.structured ?? extractSocialProofFromText(ocr.text)
      return {
        ...parsed,
        contentTrust: UNTRUSTED_CONTENT_TRUST,
        ocrText,
        ocrEngine: ocr.engine,
        truncated: Boolean(nextOffset !== null),
        nextOffset,
        ...(ocrWarning ? { ocrWarning } : {}),
        ...(structured ? { structured } : {}),
        guidance: `${ocrWarning ? `${ocrWarning} ` : ''}检测到扫描件或混合扫描页面，已通过免费本地离线 OCR 提取文字（ocrText，纯文本模型也可直接读取）；请核对关键金额与日期，nextOffset/nextPage 非空需继续续读。读取不会记账。`,
      }
    }
    if (typeof _rawTextLength === 'number' && offset > _rawTextLength) {
      return refuse('POSITION_INVALID', 'offset 超出当前页文本长度。')
    }
    if (ocrWarning) {
      return { ...parsed, contentTrust: UNTRUSTED_CONTENT_TRUST, ocrWarning }
    }
  }
  if (ext === '.pdf' && parsed.accepted && typeof _rawTextLength === 'number' && offset > _rawTextLength) {
    return refuse('POSITION_INVALID', 'offset 超出当前页文本长度。')
  }
  return parsed.accepted ? { ...parsed, contentTrust: UNTRUSTED_CONTENT_TRUST } : parsed
}
