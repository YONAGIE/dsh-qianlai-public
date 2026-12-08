import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'

import { normalizeOcrText, parseNativeOcrJson, recognizeImageLocally } from '../lib/local-ocr.js'
import { recognizeCompanyDocument } from '../lib/onboarding-document.js'
import { parseReferencedPdf } from '../lib/uploads.js'

function makeSamplePng(lines: readonly string[]): Buffer {
  const canvas = createCanvas(900, 260)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 900, 260)
  ctx.fillStyle = '#111111'
  ctx.font = 'bold 34px sans-serif'
  lines.forEach((line, i) => {
    ctx.fillText(line, 40, 70 + i * 56)
  })
  return canvas.toBuffer('image/png')
}

async function makeScannedOnlyPdf(png: Buffer): Promise<Buffer> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const embedded = await doc.embedPng(png)
  page.drawImage(embedded, { x: 40, y: 500, width: 500, height: 150 })
  return Buffer.from(await doc.save())
}

describe('R-3 免费开源本地 OCR 级联与纯文本模型适配', () => {
  it('规整按字切分的中文 OCR 文本并合并中文日期', () => {
    const raw = '国 家 税 务 总 局 （ 合 成 区 ）\r\n开 票 日 期 ： 2026 年 1 1 月 0 5 日\n\n  合 计 金 额 ： ￥ 12,800.00  '
    expect(normalizeOcrText(raw)).toBe('国家税务总局（合成区）\n开票日期：2026年11月05日\n合计金额：￥12,800.00')
    expect(normalizeOcrText('成 立 日 期 ： 2024 年 12 月 08 日')).toBe('成立日期：2024年12月08日')
  })

  it('跳过极小占位图、遵守禁用开关与取消信号，并支持自定义 OCR 注入', async () => {
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN8sAAAAASUVORK5CYII=',
      'base64',
    )
    const runner = vi.fn(async () => ({
      engine: 'rapidocr-onnx' as const,
      text: '不应该被调用',
      lines: [{ text: '不应该被调用' }],
    }))
    expect(await recognizeImageLocally(tinyPng, 'image/png', { customRunner: runner })).toBeNull()
    expect(runner).not.toHaveBeenCalled()

    const normalPng = makeSamplePng(['SYNTHETIC RECEIPT 2026-12-07'])
    const aborted = new AbortController()
    aborted.abort()
    expect(await recognizeImageLocally(normalPng, 'image/png', { signal: aborted.signal, customRunner: runner })).toBeNull()

    const prevDisable = process.env.QIANLAI_DISABLE_LOCAL_OCR
    process.env.QIANLAI_DISABLE_LOCAL_OCR = '1'
    try {
      expect(await recognizeImageLocally(normalPng, 'image/png', { customRunner: runner })).toBeNull()
      expect(runner).not.toHaveBeenCalled()
    } finally {
      if (prevDisable === undefined) delete process.env.QIANLAI_DISABLE_LOCAL_OCR
      else process.env.QIANLAI_DISABLE_LOCAL_OCR = prevDisable
    }

    const ok = await recognizeImageLocally(normalPng, 'image/png', {
      customRunner: async () => ({
        engine: 'rapidocr-onnx',
        text: '合成科技凭证',
        lines: [{ text: '合成科技凭证' }],
      }),
    })
    expect(ok).toEqual({
      engine: 'rapidocr-onnx',
      text: '合成科技凭证',
      lines: [{ text: '合成科技凭证' }],
    })
  })

  it('上传营业执照图片时：OCR 命中完整字段 0 费用直出；字段不全时纯文本模型不再报 VISION_UNAVAILABLE', async () => {
    const png = makeSamplePng(['SYNTHETIC LICENSE', '91330100MA2SYN0018'])
    const prepareCall = vi.fn(async () => ({
      config: {},
      inputModalities: ['text'],
      async *stream() {
        yield {
          type: 'block-end',
          index: 0,
          block: {
            type: 'text',
            text: '{"companyName":"合成科技有限公司","taxId":"91330100MA2SYN0018","establishedOn":"2024-12-08"}',
          },
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }))

    // 1. 本地 OCR 完整提取 -> 0 模型调用（不传 llm/route 也能成功）
    const zeroCost = await recognizeCompanyDocument(
      {
        ocr: {
          customRunner: async () => ({
            engine: 'windows-winrt-ocr',
            text: '营业执照（副本）\n名称：合成科技有限公司\n统一社会信用代码：91330100MA2SYN0018\n成立日期：2024年12月08日',
            lines: [{ text: '营业执照（副本）' }],
          }),
        },
      },
      'sess-r3',
      undefined,
      'license',
      { name: 'license.png', mimeType: 'image/png', base64: png.toString('base64') },
      new AbortController().signal,
    )
    expect(zeroCost).toEqual({
      accepted: true,
      fields: {
        companyName: '合成科技有限公司',
        taxId: '91330100MA2SYN0018',
        establishedOn: '2024-12-08',
      },
    })

    // 2. 本地 OCR 仅读出非标准排版文本 -> 交由纯文本模型（无 image 模态）继续解析，不再报 VISION_UNAVAILABLE
    const textOnlyFallback = await recognizeCompanyDocument(
      {
        llm: { prepareCall },
        ocr: {
          customRunner: async () => ({
            engine: 'macos-vision-ocr',
            text: '非标准执照拍照文本 合成科技有限公司 91330100MA2SYN0018 成立 2024-12-08',
            lines: [{ text: '非标准执照拍照文本' }],
          }),
        },
      },
      'sess-r3',
      { provider: 'synthetic', model: 'deepseek-chat' },
      'license',
      { name: 'license.png', mimeType: 'image/png', base64: png.toString('base64') },
      new AbortController().signal,
    )
    expect(textOnlyFallback).toMatchObject({
      accepted: true,
      fields: {
        companyName: '合成科技有限公司',
        taxId: '91330100MA2SYN0018',
        establishedOn: '2024-12-08',
      },
    })
    expect(prepareCall).toHaveBeenCalledTimes(1)
  })

  it('扫描 PDF（无文字层）自动触发本地 OCR 回填文字与结构化字段，且建档识别只调用一次 OCR', async () => {
    const png = makeSamplePng(['SCANNED SOCIAL PROOF', '2026-11'])
    const scannedPdf = await makeScannedOnlyPdf(png)

    // parseReferencedPdf 对扫描件补全 ocrText、ocrEngine 与社保缴费证明 structured（不破坏原 text 空文字层契约）
    const parsed = await parseReferencedPdf(scannedPdf, 1, new AbortController().signal, {
      customRunner: async () => ({
        engine: 'rapidocr-onnx',
        text: '社会保险费缴费证明\n缴费人名称：合成科技有限公司\n费款所属期：2026年11月\n单位缴纳合计：4800.00\n个人缴纳合计：2020.50\n共计 6820.50 元',
        lines: [{ text: '社会保险费缴费证明' }],
      }),
    })
    expect(parsed.accepted).toBe(true)
    expect(parsed.text).toBe('')
    expect(parsed.ocrEngine).toBe('rapidocr-onnx')
    expect(String(parsed.ocrText)).toContain('社会保险费缴费证明')
    expect(parsed.structured).toMatchObject({
      kind: 'social_insurance_proof',
      companyName: '合成科技有限公司',
      periodKey: '2026-11',
      companyTotal: '4800.00',
      personalTotal: '2020.50',
      total: '6820.50',
      verified: true,
    })

    // 扫描件建档识别在 OCR 返回 null 时不应重复调用第二次 OCR
    const nullRunner = vi.fn(async () => null)
    const noVision = await recognizeCompanyDocument(
      {
        llm: {
          prepareCall: async () => ({
            config: {},
            inputModalities: ['text'],
            async *stream() {
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          }),
        },
        ocr: { customRunner: nullRunner },
      },
      'sess-r3',
      { provider: 'synthetic', model: 'deepseek-chat' },
      'license',
      { name: 'scanned-license.pdf', mimeType: 'application/pdf', base64: scannedPdf.toString('base64') },
      new AbortController().signal,
    )
    expect(noVision).toMatchObject({ accepted: false, code: 'VISION_UNAVAILABLE' })
    expect(nullRunner).toHaveBeenCalledTimes(1)
  }, 15_000)

  it('解析系统原生 OCR JSON 输出并过滤空行与非法坐标', () => {
    expect(parseNativeOcrJson('')).toEqual([])
    expect(parseNativeOcrJson('{"text":"  营 业 执 照  ","x":4.5,"y":12.3}')).toEqual([
      { text: '营业执照', x: 4.5, y: 12.3 },
    ])
    expect(parseNativeOcrJson(JSON.stringify([
      { text: '  ', x: 1, y: 1 },
      { text: '成 立 日 期 ： 2024 年 12 月 08 日', x: 5, y: 20 },
      { text: '合计 100.00', x: 'bad', y: null },
    ]))).toEqual([
      { text: '成立日期：2024年12月08日', x: 5, y: 20 },
      { text: '合计 100.00' },
    ])
    expect(parseNativeOcrJson(JSON.stringify({
      missingZh: true,
      lines: [{ text: 'INVOICE 2026', x: 10, y: 20 }],
    }))).toEqual([{ text: 'INVOICE 2026', x: 10, y: 20 }])
  })

  it('M4：按 cacheDir 复用 ppu-paddle-ocr 实例，且带页眉水印（>12字）的混合扫描 PDF 不再漏跑 OCR', async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'qianlai-paddle-reuse-'))
    try {
      const pkgDir = join(cacheDir, 'node_modules', 'ppu-paddle-ocr')
      mkdirSync(pkgDir, { recursive: true })
      writeFileSync(join(cacheDir, 'package.json'), '{"name":"ocr-cache"}', 'utf8')
      writeFileSync(join(pkgDir, 'package.json'), '{"name":"ppu-paddle-ocr","main":"index.cjs"}', 'utf8')
      const counterPath = join(cacheDir, 'counter.json')
      writeFileSync(join(pkgDir, 'index.cjs'), `
        const fs = require('node:fs');
        const counterPath = ${JSON.stringify(counterPath)};
        const bump = (key) => {
          const cur = fs.existsSync(counterPath) ? JSON.parse(fs.readFileSync(counterPath, 'utf8')) : { init: 0, recognize: 0 };
          cur[key] = (cur[key] || 0) + 1;
          fs.writeFileSync(counterPath, JSON.stringify(cur));
          return cur;
        };
        exports.PaddleOcrService = class {
          async initialize() { bump('init'); }
          async recognize() {
            const c = bump('recognize');
            return { text: '复用实例识别成功 第' + c.recognize + '次' };
          }
        };
      `, 'utf8')

      const png = makeSamplePng(['REUSE TEST 2026'])
      const r1 = await recognizeImageLocally(png, 'image/png', { cacheDir })
      const r2 = await recognizeImageLocally(png, 'image/png', { cacheDir })
      expect(r1?.engine).toBe('rapidocr-onnx')
      expect(r1?.text).toContain('第1次')
      expect(r2?.text).toContain('第2次')
      const counts = JSON.parse(await import('node:fs/promises').then(m => m.readFile(counterPath, 'utf8'))) as { init: number; recognize: number }
      expect(counts.init).toBe(1)
      expect(counts.recognize).toBe(2)

      // 带页眉/打印时间/签章文字（> 12 字）的混合扫描 PDF 仍应自动触发本地 OCR
      const doc = await PDFDocument.create()
      const page = doc.addPage([595, 842])
      page.drawText('Page 1 of 1  https://etax.example.com/seal', { x: 40, y: 810, size: 10 })
      const embedded = await doc.embedPng(png)
      page.drawImage(embedded, { x: 40, y: 500, width: 500, height: 150 })
      const mixedPdf = Buffer.from(await doc.save())

      const parsed = await parseReferencedPdf(mixedPdf, 1, new AbortController().signal, {
        customRunner: async () => ({
          engine: 'rapidocr-onnx',
          text: '社会保险费缴费证明\n费款所属期：2026年11月\n单位缴纳合计：2700.00\n个人缴纳合计：900.00\n共计 3600.00 元',
          lines: [{ text: '社会保险费缴费证明' }],
        }),
      })
      expect(parsed.accepted).toBe(true)
      expect(String(parsed.text).trim().length).toBeGreaterThanOrEqual(12)
      expect(parsed.ocrEngine).toBe('rapidocr-onnx')
      expect(String(parsed.ocrText)).toContain('3600.00')
    } finally {
      rmSync(cacheDir, { recursive: true, force: true })
    }
  }, 15_000)

  it('在系统内置 OCR 可用的环境中能完成离线图片识别（不可用时安全返回 null）', async () => {
    const png = makeSamplePng(['INVOICE 2026-12-07', 'TOTAL 1234.56'])
    const res = await recognizeImageLocally(png, 'image/png', { timeoutMs: 22_000 })
    if (res !== null) {
      expect(['rapidocr-onnx', 'windows-winrt-ocr', 'macos-vision-ocr', 'tesseract-cli']).toContain(res.engine)
      expect(res.text).toMatch(/2026|1234/)
      if (res.engine === 'macos-vision-ocr' && res.lines.length >= 2) {
        const firstY = res.lines[0]?.y
        const lastY = res.lines.at(-1)?.y
        if (typeof firstY === 'number' && typeof lastY === 'number') {
          expect(firstY).toBeLessThanOrEqual(lastY)
        }
      }
    }
  }, 30_000)
})
