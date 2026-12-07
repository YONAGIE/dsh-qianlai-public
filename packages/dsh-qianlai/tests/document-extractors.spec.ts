import { deflateRawSync } from 'node:zlib'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  extractBankStatementFromPdfLayout,
  extractInvoiceFromPdfLayout,
  extractInvoiceFromXml,
  extractSocialProofFromText,
  extractTrialBalanceFromPdfLayout,
  parseOfdDocument,
} from '../src/document-extractors.js'
import { readUpload } from '../src/uploads.js'

/** 构造合法的最小标准 ZIP（用于合成 OFD 测试归档，零外部依赖）。 */
function buildSyntheticZip(files: readonly { name: string; content: Buffer; deflate?: boolean }[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8')
    const data = file.deflate ? deflateRawSync(file.content) : file.content
    const method = file.deflate ? 8 : 0

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(file.content.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    localParts.push(local, nameBuf, data)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(file.content.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt32LE(offset, 42)
    centralParts.push(cd, nameBuf)

    offset += local.length + nameBuf.length + data.length
  }
  const cdBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...localParts, cdBuf, eocd])
}

const SAMPLE_INVOICE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<EInvoice>
  <Header>
    <InvoiceNumber>26332000002611999001</InvoiceNumber>
    <IssueTime>2026-11-08</IssueTime>
  </Header>
  <EInvoiceData>
    <BuyerInformation>
      <BuyerName>合成买方科技有限公司</BuyerName>
      <BuyerIdNum>91330106MA2SYN0001</BuyerIdNum>
    </BuyerInformation>
    <SellerInformation>
      <SellerName>合成咨询服务有限公司</SellerName>
      <SellerIdNum>91330100MA2SYN0002</SellerIdNum>
    </SellerInformation>
    <BasicInformation>
      <TotalAmount>10000.00</TotalAmount>
      <TotalTaxAmount>100.00</TotalTaxAmount>
      <TotalTax-includedAmount>10100.00</TotalTax-includedAmount>
      <TotalTax-includedAmountInChinese>壹万零壹佰元整</TotalTax-includedAmountInChinese>
      <TaxRate>0.01</TaxRate>
    </BasicInformation>
  </EInvoiceData>
</EInvoice>`

describe('R-1 零费用数电票 XML/OFD 直读与 PDF 坐标级结构化提取', () => {
  it('直接解析国税局标准数电票 XML 与 OFD（含 deflate 压缩）并完成金额与大写核验', async () => {
    const xmlRes = extractInvoiceFromXml(SAMPLE_INVOICE_XML)
    expect(xmlRes).toMatchObject({
      kind: 'invoice',
      engine: 'xml',
      verified: true,
      invoiceNumber: '26332000002611999001',
      issueDate: '2026-11-08',
      buyerName: '合成买方科技有限公司',
      sellerName: '合成咨询服务有限公司',
      amountExclTax: '10000.00',
      taxAmount: '100.00',
      totalInclTax: '10100.00',
      taxRate: '1%',
    })

    const ofdBytes = buildSyntheticZip([
      { name: 'OFD.xml', content: Buffer.from('<OFD/>') },
      { name: 'Doc_0/Attachs/original_invoice.xml', content: Buffer.from(SAMPLE_INVOICE_XML, 'utf8'), deflate: true },
    ])
    const ofdRes = parseOfdDocument(ofdBytes)
    expect(ofdRes?.structured).toMatchObject({
      kind: 'invoice',
      engine: 'ofd',
      verified: true,
      invoiceNumber: '26332000002611999001',
      totalInclTax: '10100.00',
    })

    // 端到端通过 readUpload 读取 .xml 与 .ofd
    const dir = mkdtempSync(join(tmpdir(), 'qianlai-r1-'))
    try {
      const uploads = join(dir, 'attachments')
      mkdirSync(uploads, { recursive: true })
      const xmlPath = join(uploads, 'synthetic-invoice.xml')
      const ofdPath = join(uploads, 'synthetic-invoice.ofd')
      writeFileSync(xmlPath, SAMPLE_INVOICE_XML, 'utf8')
      writeFileSync(ofdPath, ofdBytes)

      const rXml = await readUpload(dir, xmlPath)
      expect(rXml).toMatchObject({ accepted: true, format: 'xml', structured: { verified: true, invoiceNumber: '26332000002611999001' } })
      const rOfd = await readUpload(dir, ofdPath)
      expect(rOfd).toMatchObject({ accepted: true, format: 'ofd', structured: { verified: true, engine: 'ofd', totalInclTax: '10100.00' } })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('按 PDF (x, y) 坐标精确切分数电票左右购销栏，并验证价税合计与大写一致', () => {
    const tokens = [
      { x: 40, y: 780, text: '数电电子发票' },
      { x: 420, y: 785, text: '发票号码：' },
      { x: 420, y: 770, text: '26332000002611010881' },
      { x: 420, y: 753, text: '开票日期：' },
      { x: 465, y: 753, text: '2026年11月05日' },
      { x: 65, y: 715, text: '名称：合成买方企业有限公司' },
      { x: 65, y: 683, text: '91330106MA2SYN0001' },
      { x: 325, y: 715, text: '名称：合成卖方咨询有限公司' },
      { x: 325, y: 683, text: '91330100MA2SYN0002' },
      { x: 100, y: 645, text: '项目名称' },
      { x: 465, y: 617, text: '1%' },
      { x: 103, y: 524, text: '合计' },
      { x: 397, y: 524, text: '¥25,000.00' },
      { x: 520, y: 524, text: '¥250.00' },
      { x: 45, y: 498, text: '价税合计（大写）' },
      { x: 144, y: 498, text: '贰万伍仟贰佰伍拾元整' },
      { x: 306, y: 498, text: '（小写）' },
      { x: 354, y: 498, text: '¥25,250.00' },
    ]
    const res = extractInvoiceFromPdfLayout({ width: 596, height: 843, tokens }, tokens.map(t => t.text).join('\n'))
    expect(res).toMatchObject({
      kind: 'invoice',
      engine: 'pdf-layout',
      verified: true,
      invoiceNumber: '26332000002611010881',
      issueDate: '2026-11-05',
      buyerName: '合成买方企业有限公司',
      sellerName: '合成卖方咨询有限公司',
      amountExclTax: '25000.00',
      taxAmount: '250.00',
      totalInclTax: '25250.00',
      taxRate: '1%',
    })
  })

  it('按 PDF 列坐标还原银行对账单并通过 fintax-core 余额连续性验证，同时解析期初科目余额表与社保缴费证明', () => {
    const bankTokens = [
      { x: 67, y: 774, text: '企业网上银行对公账户电子对账单' },
      { x: 41, y: 738, text: '户名' },
      { x: 120, y: 738, text: '合成咨询有限公司' },
      { x: 304, y: 738, text: '账号' },
      { x: 383, y: 738, text: '1202024409900006789' },
      { x: 485, y: 738, text: '（尾号 6789）' },
      { x: 41, y: 717, text: '开户网点' },
      { x: 120, y: 717, text: '合成银行杭州支行' },
      { x: 41, y: 689, text: '对账起止日期' },
      { x: 120, y: 689, text: '2026-11-01 至 2026-11-30' },
      { x: 41, y: 660, text: '期初余额（元）' },
      { x: 120, y: 660, text: '50,000.00' },
      { x: 304, y: 660, text: '期末余额（元）' },
      { x: 383, y: 660, text: '71,750.00' },
      { x: 46, y: 622, text: '交易日期' },
      { x: 219, y: 622, text: '摘要及用途' },
      { x: 317, y: 622, text: '借方发生额' },
      { x: 375, y: 622, text: '贷方发生额' },
      { x: 441, y: 622, text: '账户余额' },
      { x: 503, y: 622, text: '对方户名' },
      { x: 40, y: 587, text: '2026-11-06' },
      { x: 180, y: 592, text: '收管理咨询费' },
      { x: 377, y: 587, text: '25,250.00' },
      { x: 435, y: 587, text: '75,250.00' },
      { x: 483, y: 592, text: '合成客户甲' },
      { x: 483, y: 580, text: '有限公司' },
      { x: 40, y: 552, text: '2026-11-12' },
      { x: 180, y: 552, text: '付办公室租金' },
      { x: 324, y: 552, text: '3,500.00' },
      { x: 435, y: 552, text: '71,750.00' },
      { x: 483, y: 552, text: '合成物业' },
    ]
    const bank = extractBankStatementFromPdfLayout({ width: 596, height: 843, tokens: bankTokens }, bankTokens.map(t => t.text).join('\n'))
    expect(bank).toMatchObject({
      kind: 'bank_statement',
      verified: true,
      accountTail: '6789',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      printedOpeningBalance: '50000.00',
      printedClosingBalance: '71750.00',
      rows: [
        { rowNumber: 1, occurredAt: '2026-11-06', direction: 'in', amount: '25250.00', balanceAfter: '75250.00', counterpartyName: '合成客户甲有限公司' },
        { rowNumber: 2, occurredAt: '2026-11-12', direction: 'out', amount: '3500.00', balanceAfter: '71750.00', counterpartyName: '合成物业' },
      ],
    })

    const tbTokens = [
      { x: 249, y: 792, text: '科 目 余 额 表' },
      { x: 242, y: 744, text: '新账衔接起账日期：2026-10-01（2026-10）' },
      { x: 46, y: 708, text: '科目编码' },
      { x: 459, y: 720, text: '期末余额（交接期初数）' },
      { x: 471, y: 697, text: '借方' },
      { x: 526, y: 697, text: '贷方' },
      { x: 53, y: 667, text: '1002' },
      { x: 98, y: 667, text: '银行存款' },
      { x: 461, y: 667, text: '42,000.00' },
      { x: 53, y: 630, text: '2241' },
      { x: 98, y: 630, text: '其他应付款' },
      { x: 521, y: 630, text: '2,000.00' },
      { x: 53, y: 600, text: '4001' },
      { x: 98, y: 600, text: '实收资本' },
      { x: 516, y: 600, text: '40,000.00' },
    ]
    const tb = extractTrialBalanceFromPdfLayout({ width: 596, height: 843, tokens: tbTokens }, tbTokens.map(t => t.text).join('\n'))
    expect(tb).toMatchObject({
      kind: 'opening_balance',
      verified: true,
      balanced: true,
      periodKey: '2026-10',
      debitTotal: '42000.00',
      creditTotal: '42000.00',
    })

    const social = extractSocialProofFromText(`
      社会保险费缴费证明（电子完税凭证）
      缴费人（单位）名称 合成咨询有限公司 统一社会信用代码 91330100MA2SYN0002
      费款所属期 2026-11-01 至 2026-11-30
      单位缴纳合计 2,700.00 元 个人代扣缴纳合计 900.00 元
      实缴社保费总额 人民币（大写）叁仟陆佰元整 （小写）¥3,600.00 元
    `)
    expect(social).toMatchObject({
      kind: 'social_insurance_proof',
      verified: true,
      companyName: '合成咨询有限公司',
      periodKey: '2026-11',
      companyTotal: '2700.00',
      personalTotal: '900.00',
      total: '3600.00',
    })
  })
})
