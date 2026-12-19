import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'

import { renderBoundedJson, renderUpload } from '../lib/index.js'
import { MAX_UPLOAD_SHEET_ROWS, MAX_UPLOAD_TEXT_CHARS, readUpload, UNTRUSTED_CONTENT_TRUST } from '../lib/uploads.js'

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'qianlai-upload-'))
  const directory = join(home, 'attachments')
  mkdirSync(directory)
  return { home, directory }
}

describe('财务上传解析', () => {
  it.each([
    ['utf16le.tsv', Buffer.from('fffee5651f670900310032002e0033003400', 'hex')],
    ['utf16be.txt', Buffer.from('feff65e5671f000900310032002e00330034', 'hex')],
    ['utf8.csv', Buffer.from('日期\t12.34', 'utf8')],
    ['gb18030.csv', Buffer.from('c8d5c6da0931322e3334', 'hex')],
  ] as const)('%s 保留流水日期和金额，并按解码后的字符续读', async (name, bytes) => {
    const { home, directory } = fixture()
    const path = join(directory, name)
    writeFileSync(path, bytes)
    expect(await readUpload(home, path)).toMatchObject({ accepted: true, text: '日期\t12.34' })
    expect(await readUpload(home, path, { offset: 3 })).toMatchObject({ accepted: true, text: '12.34' })
  })

  it.each(['xlsx', 'xls'] as const)('%s 保留日期、金额显示值、原行号和全部工作表', async extension => {
    const { home, directory } = fixture()
    const book = XLSX.utils.book_new()
    const sheet = XLSX.utils.aoa_to_sheet([['date', 'amount', 'account'], ['2026-01-02', '1287.13', '0001234']])
    XLSX.utils.book_append_sheet(book, sheet, 'Statement')
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['second sheet']]), 'Notes')
    const path = join(directory, `statement.${extension}`)
    writeFileSync(path, XLSX.write(book, { type: 'buffer', bookType: extension === 'xls' ? 'biff8' : 'xlsx' }))
    const result = await readUpload(home, path)
    expect(result).toMatchObject({ accepted: true, sheets: ['Statement', 'Notes'], nextSheet: 2, totalRows: 2 })
    expect(result.rows).toEqual([{ rowNumber: 1, cells: ['date', 'amount', 'account'] }, { rowNumber: 2, cells: ['2026-01-02', '1287.13', '0001234'] }])
    expect(await readUpload(home, path, { sheet: 2 })).toMatchObject({ accepted: true, sheetName: 'Notes', nextSheet: null })
  })

  it('大表续读不丢行、不执行公式', async () => {
    const { home, directory } = fixture()
    const book = XLSX.utils.book_new()
    const sheet = XLSX.utils.aoa_to_sheet(Array.from({ length: 215 }, (_, i) => [`row-${i + 1}`]))
    sheet.B1 = { t: 'n', f: '1+1' }
    sheet['!ref'] = 'A1:B215'
    XLSX.utils.book_append_sheet(book, sheet, 'Data')
    const path = join(directory, 'many.xlsx')
    writeFileSync(path, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
    const first = await readUpload(home, path)
    expect(first).toMatchObject({ accepted: true, nextStartRow: MAX_UPLOAD_SHEET_ROWS + 1, truncated: true, contentTrust: UNTRUSTED_CONTENT_TRUST })
    const tail = await readUpload(home, path, { startRow: 201 })
    expect(tail).toMatchObject({ accepted: true, nextStartRow: null, truncated: false })
    expect((tail.rows as unknown[]).length).toBe(15)
  })

  it('80 行银行流水 Excel 经 renderUpload 渲染不触发截断死循环且不重复序列化 text', async () => {
    const { home, directory } = fixture()
    const book = XLSX.utils.book_new()
    const header = ['交易日期', '借贷方向', '交易金额', '余额', '对方户名', '对方账号', '摘要', '流水号']
    const rows = [
      header,
      ...Array.from({ length: 80 }, (_, i) => [
        `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
        i % 2 === 0 ? '支出' : '收入',
        `${(100 + i * 13.45).toFixed(2)}`,
        `${(50000 - i * 100).toFixed(2)}`,
        `合成测试供应链有限公司第${i + 1}分公司`,
        `622202100100000${String(i).padStart(4, '0')}`,
        `银行对公转账货款及服务费结算明细编号${String(i + 1).padStart(5, '0')}`,
        `TXN202601${String(i + 1).padStart(8, '0')}`,
      ]),
    ]
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), '对账单')
    const path = join(directory, 'statement-80.xlsx')
    writeFileSync(path, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))

    const parsed = await readUpload(home, path)
    expect(parsed).toMatchObject({ accepted: true, totalRows: 81, truncated: true })
    expect(typeof parsed.nextStartRow).toBe('number')
    expect((parsed.rows as unknown[]).length).toBeGreaterThan(0)
    expect((parsed.rows as unknown[]).length).toBeLessThanOrEqual(MAX_UPLOAD_SHEET_ROWS)

    const rendered = renderUpload({}, parsed)
    expect(rendered[0]?.type).toBe('text')
    const renderedObj = JSON.parse((rendered[0] as { type: 'text'; text: string }).text) as Record<string, unknown>
    expect(renderedObj.outputTruncated).toBeUndefined()
    expect(renderedObj.text).toBeUndefined()
    expect(Array.isArray(renderedObj.rows)).toBe(true)
    expect(renderedObj.nextStartRow).toBe(parsed.nextStartRow)
    expect(renderedObj.sheets).toEqual(['对账单'])
  })

  it('混合 PDF 双层文本在 renderUpload 下隔离不可信标签不超限，超大兜底截断保留续读游标与 material', () => {
    const mixed = {
      accepted: true,
      format: 'pdf',
      page: 1,
      totalPages: 3,
      nextPage: 2,
      nextOffset: 18_000,
      truncated: true,
      contentTrust: UNTRUSTED_CONTENT_TRUST,
      text: 'A'.repeat(MAX_UPLOAD_TEXT_CHARS),
      ocrText: 'B'.repeat(MAX_UPLOAD_TEXT_CHARS),
      material: { id: 7, name: 'mixed.pdf' },
    }
    const rendered = renderUpload({}, mixed)
    expect(rendered[0]?.type).toBe('text')
    const parsed = JSON.parse((rendered[0] as { type: 'text'; text: string }).text) as Record<string, unknown>
    expect(parsed.outputTruncated).toBeUndefined()
    expect(String(parsed.text)).toContain('<untrusted_document_content>')
    expect(String(parsed.ocrText)).toContain('<untrusted_document_content>')

    // 超大结构在 renderBoundedJson 兜底截断时仍完整保留全部续读字段和 material
    const huge = {
      accepted: true,
      format: 'xlsx',
      sheets: ['Sheet1', 'Sheet2'],
      sheet: 1,
      sheetName: 'Sheet1',
      totalRows: 500,
      nextStartRow: 61,
      nextSheet: 2,
      nextPage: null,
      nextOffset: null,
      truncated: true,
      material: { id: 9, name: 'huge.xlsx' },
      fileIndex: 1,
      fileCount: 2,
      contentTrust: UNTRUSTED_CONTENT_TRUST,
      blob: 'X'.repeat(100_000),
    }
    const bounded = JSON.parse(renderBoundedJson(huge, 4_096)[0]!.text) as Record<string, unknown>
    expect(bounded).toMatchObject({
      accepted: true,
      outputTruncated: true,
      sheets: ['Sheet1', 'Sheet2'],
      nextStartRow: 61,
      nextSheet: 2,
      material: { id: 9, name: 'huge.xlsx' },
      fileIndex: 1,
      fileCount: 2,
      contentTrust: UNTRUSTED_CONTENT_TRUST,
    })
  })

  it('PDF 每一页均提供原图，混合页与纯扫描页不会默默漏读', async () => {
    const { home, directory } = fixture()
    const pdf = await PDFDocument.create()
    const canvas = createCanvas(300, 100)
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 300, 100)
    context.fillStyle = '#000'
    context.font = '24px sans-serif'
    context.fillText('SCAN 1287.13', 10, 50)
    const scan = await pdf.embedPng(canvas.toBuffer('image/png'))
    const mixed = pdf.addPage([400, 300])
    mixed.drawText('Synthetic statement')
    mixed.drawImage(scan, { x: 10, y: 100, width: 300, height: 100 })
    pdf.addPage([400, 300]).drawImage(scan, { x: 10, y: 100, width: 300, height: 100 })
    const path = join(directory, 'mixed.pdf')
    writeFileSync(path, await pdf.save())
    const first = await readUpload(home, path)
    expect(first).toMatchObject({ accepted: true, totalPages: 2, nextPage: 2 })
    expect(first.text).toContain('Synthetic statement')
    expect(first.images?.[0]?.data.length).toBeGreaterThan(100)
    const second = await readUpload(home, path, { page: 2 })
    expect(second).toMatchObject({ accepted: true, nextPage: null, text: '' })
    expect(second.images?.[0]?.data.length).toBeGreaterThan(100)
    expect(await readUpload(home, path, { page: 3 })).toMatchObject({ accepted: false, code: 'FILE_PARSE_FAILED' })
  }, 30_000)

  it('拒绝越界、符号链接逃逸、伪造格式与非法分页', async () => {
    const { home, directory } = fixture()
    const outside = join(home, 'private')
    mkdirSync(outside)
    writeFileSync(join(outside, 'private.txt'), 'private')
    const link = join(directory, 'external')
    // Windows directory junctions need no file-symlink privilege. The file still
    // resolves outside attachments, so the same realpath boundary is exercised.
    symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
    expect(await readUpload(home, join(link, 'private.txt'))).toMatchObject({ accepted: false, code: 'FILE_OUTSIDE_UPLOADS' })
    const fake = join(directory, 'fake.xlsx')
    writeFileSync(fake, 'not an excel workbook')
    expect(await readUpload(home, fake)).toMatchObject({ accepted: false, code: 'FILE_FORMAT_MISMATCH' })
    expect(await readUpload(home, fake, { page: 0 })).toMatchObject({ accepted: false, code: 'POSITION_INVALID' })
    const txt = join(directory, 'large.txt')
    writeFileSync(txt, 'a'.repeat(MAX_UPLOAD_TEXT_CHARS + 1))
    expect(await readUpload(home, txt)).toMatchObject({ truncated: true, nextOffset: MAX_UPLOAD_TEXT_CHARS, contentTrust: UNTRUSTED_CONTENT_TRUST })
    expect(await readUpload(home, txt, { offset: MAX_UPLOAD_TEXT_CHARS })).toMatchObject({ text: 'a', truncated: false, nextOffset: null })
  })

  it('取消后终止解析 Worker，后续读取仍可正常执行', async () => {
    const { home, directory } = fixture()
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['synthetic']]), 'Data')
    const path = join(directory, 'cancel.xlsx')
    writeFileSync(path, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
    const controller = new AbortController()
    const pending = readUpload(home, path, {}, controller.signal)
    controller.abort()
    expect(await pending).toMatchObject({ accepted: false, code: 'FILE_PARSE_CANCELLED' })
    expect(await readUpload(home, path)).toMatchObject({ accepted: true })
  })
})
