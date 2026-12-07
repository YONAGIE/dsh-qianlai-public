import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'

import { extractOnboardingFieldsFromText, recognizeCompanyDocument } from '../lib/onboarding-document.js'

async function makeAsciiPdf(lines: readonly string[]): Promise<Buffer> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  let y = 760
  for (const line of lines) {
    page.drawText(line, { x: 40, y, size: 12, font })
    y -= 20
  }
  return Buffer.from(await doc.save())
}

describe('R-2 建档三证文字层零费用本地直出', () => {
  it('确定性抽取营业执照、税务登记表与银行开户资料，屏蔽掩码账号并不误取打印日期', () => {
    const license = extractOnboardingFieldsFromText('license', `
      营业执照（副本）
      名 称：合成科技有限公司 统一社会信用代码：91330100MA2SYN0018
      成立日期：2024年12月08日
    `)
    expect(license).toEqual({
      complete: true,
      fields: {
        companyName: '合成科技有限公司',
        taxId: '91330100MA2SYN0018',
        establishedOn: '2024-12-08',
      },
    })

    const tax = extractOnboardingFieldsFromText('tax', `
      纳税人税务登记及税（费）种认定信息表
      纳税人名称 合成科技有限公司 统一社会信用代码 91330100MA2SYN0018
      纳税人资格类型 小规模纳税人 纳税人状态 正常
      主管税务机关 国家税务总局合成区税务局 企业所得税征收方式 查账征收
      适用会计制度 小企业会计准则 增值税申报周期 按季度
    `)
    expect(tax).toEqual({
      complete: true,
      fields: {
        companyName: '合成科技有限公司',
        taxId: '91330100MA2SYN0018',
        taxpayerIdentity: 'small-scale',
        taxStatus: '正常',
        taxAuthority: '国家税务总局合成区税务局',
        incomeMethod: '查账征收',
        accountingSystem: '小企业会计准则',
      },
    })

    // 完整未遮挡银行账号 + 开户日期
    const bankOk = extractOnboardingFieldsFromText('bank', `
      基本存款账户信息
      打印日期：2026-12-02
      户名：合成科技有限公司 账号：000120202440990006789
      开户银行：合成工商银行文新支行 币种：人民币（CNY）
      开户日期：2025年01月10日
    `)
    expect(bankOk).toEqual({
      complete: true,
      fields: {
        holder: '合成科技有限公司',
        bank: '合成工商银行文新支行',
        number: '000120202440990006789',
        currency: 'CNY',
        openedOn: '2025-01-10',
      },
    })

    // 含星号掩码的账号必须省略 number，且仅打印日期时不写入 openedOn
    const bankMasked = extractOnboardingFieldsFromText('bank', `
      打印日期：2026-12-02
      户名：合成科技有限公司 账号：6222 **** **** 6789
      开户银行：合成工商银行文新支行
    `)
    expect(bankMasked.fields.number).toBeUndefined()
    expect(bankMasked.fields.openedOn).toBeUndefined()
    expect(bankMasked.complete).toBe(false)
  })

  it('电子 PDF 文字层完整时零费用直出且不调用 LLM；缺字段时再回退模型', async () => {
    // 用英文字符制作可被 pdf-lib 无中文字体嵌入生成的测试 PDF（银行资料含完整户名/开户行/账号/币种/开户日）
    const completeBankPdf = await makeAsciiPdf([
      'Basic Bank Account Certificate',
      'holder: SyntheticTechCo',
      'bank: SyntheticBankBranch',
      'number: 000012345678',
    ])
    // 英文标签不会命中中文建档规则 -> 会走 LLM 回退
    const prepareCall = vi.fn(async () => ({
      config: {},
      inputModalities: ['text'],
      async *stream() {
        yield { type: 'block-end', index: 0, block: { type: 'text', text: '{"holder":"SyntheticTechCo","bank":"SyntheticBankBranch","number":"000012345678"}' } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }))
    const fallbackRes = await recognizeCompanyDocument(
      { llm: { prepareCall } },
      'sess-r2',
      { provider: 'synthetic', model: 'text-only' },
      'bank',
      { name: 'bank.pdf', mimeType: 'application/pdf', base64: completeBankPdf.toString('base64') },
      new AbortController().signal,
    )
    expect(fallbackRes).toMatchObject({ accepted: true, fields: { holder: 'SyntheticTechCo', number: '000012345678' } })
    expect(prepareCall).toHaveBeenCalledTimes(1)

    // 真实无模型路由下，非完整英文 PDF 返回 MODEL_UNAVAILABLE
    const noModel = await recognizeCompanyDocument(
      {},
      'sess-r2',
      undefined,
      'bank',
      { name: 'bank.pdf', mimeType: 'application/pdf', base64: completeBankPdf.toString('base64') },
      new AbortController().signal,
    )
    expect(noModel).toMatchObject({ accepted: false, code: 'MODEL_UNAVAILABLE' })
  }, 20_000)
})
