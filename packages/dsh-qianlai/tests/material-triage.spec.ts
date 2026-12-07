import { describe, expect, it } from 'vitest'

import { triageBatch, triageDocumentText } from '../src/material-triage.js'

const COMPANY = '合成青禾咨询有限公司'

describe('C-5 真实中国财税原件确定性分诊与快抽', () => {
  it('数电票竖排购销栏且备注栏含收款账号，精准归为 invoice 且绝不误判为银行对账单', () => {
    const text = `
数电电子发票
发票联（电子归档）
发票号码：
26332000002611010881
开票日期： 2026年11月05日
购
买
方
信
息
名   称：   合成星澜科技有限公司
销
售
方
信
息
名   称：   ${COMPANY}
价税合计（大写） 贰万伍仟贰佰伍拾元整 （小写） ¥25,250.00
备注
收款开户行：中国工商银行合成支行，账号：1202024409900006789。
`
    const result = triageDocumentText('咨询费发票.pdf', text, COMPANY)
    expect(result).toMatchObject({
      category: 'invoice',
      period: '2026-11',
      invoiceNumber: '26332000002611010881',
      amount: '25250.00',
      needsAttention: false,
    })
    expect(result.accountTail).toBeUndefined()
  })

  it('银行对账单打印日在 12 月、对账期在 10 月，准确归为 2026-10 且抽对尾号', () => {
    const text = `
中国工商银行 ICBC
企业网上银行对公账户电子对账单
打印日期：2026-12-02
户名 ${COMPANY} 账号 1202024409900006789 （尾号 6789）
对账起止日期 2026-10-01 至 2026-10-31（2026-10）
期初余额（元） 42,000.00 期末余额（元） 50,000.00
`
    const result = triageDocumentText('对账单.pdf', text, COMPANY)
    expect(result).toMatchObject({
      category: 'bank_statement',
      period: '2026-10',
      bankName: '中国工商银行',
      accountTail: '6789',
      needsAttention: false,
    })
  })

  it('兼容缴费人（单位）名称、参保单位名称、跨行费款所属期与增员生效月', () => {
    const proof = `
国家税务总局浙江省税务局
社会保险费缴费证明（电子完税凭证）
缴费人（单位）名称 ${COMPANY} 统一社会信用代码 91330100MA2ABC0018
费款所属期 2026-11-01 至 2026-11-30（2026-
11） 实际入库（扣款）日期 2026年11月18日
实缴社保费总额 （小写）¥3,600.00 元
`
    expect(triageDocumentText('社保证明.pdf', proof, COMPANY)).toMatchObject({
      category: 'social_insurance',
      period: '2026-11',
      companyName: COMPANY,
      amount: '3600.00',
      needsAttention: false,
    })

    const addStaff = `
浙江省社会保险信息系统
用人单位参保人员增加申报表
参保单位名称 ${COMPANY}
增员生效月份 2026年12月（2026-12）
入职日期 2026-11-20
`
    expect(triageDocumentText('新员工增员.pdf', addStaff, COMPANY)).toMatchObject({
      category: 'social_insurance',
      period: '2026-12',
      needsAttention: false,
    })
  })

  it('正确区分已报回执（季报/月报）、工资补发（12月补发11月工资）和缺合同收款回单', () => {
    const q3Receipt = `
2026年第3季度增值税及附加税费季报回执
纳税人名称 ${COMPANY}
税款所属期 2026-07-01 至 2026-09-30（2026年第3季度）
申报提交日期 2026年10月14日 申报状态 已申报成功
本期应补（退）税额 0.00 元
`
    const r1 = triageDocumentText('季报回执.pdf', q3Receipt, COMPANY)
    expect(r1).toMatchObject({ category: 'tax_receipt', period: '2026-Q3', alreadyFiled: true, needsAttention: false })

    const payrollAdj = `
2026年11月员工工资更正及绩效差额补发凭证 日期：2026年12月02日
企业名称 ${COMPANY}
工资所属月份 2026年11月（2026-11）
`
    const r2 = triageDocumentText('工资更正.pdf', payrollAdj, COMPANY)
    expect(r2).toMatchObject({ category: 'payroll', period: '2026-11', needsAttention: false })

    const missingContract = `
招商银行 网上企业银行 · 客户入账电子回单
入账日期：2026年11月19日
付款人户名 合成客户软件有限公司 收款人户名 ${COMPANY}
收款人账号 5719082341100008890 （尾号 8890）
收款金额（小写） ¥8,000.00 元
附注说明：正式盖章版服务合同及项目交付确认单尚在客户用印流程中，暂未随本回单附送。
`
    const r3 = triageDocumentText('收款回单.pdf', missingContract, COMPANY)
    expect(r3).toMatchObject({
      category: 'bank_receipt',
      period: '2026-11',
      accountTail: '8890',
      amount: '8000.00',
      needsAttention: true,
      suggestedMissing: '正式合同及交付确认单',
    })

    const batch = triageBatch([r1, r2, r3])
    expect(batch.total).toBe(3)
    expect(batch.autoFiled).toHaveLength(2)
    expect(batch.needsAttention).toHaveLength(1)
    expect(batch.headline).toContain('2 份')
    expect(batch.headline).toContain('1 项')
  })

  it('个人垫付确认单与带税费种认定的税务登记表均可准确归类快抽', () => {
    const advance = `
2026年11月股东个人垫付费用确认单及发票附件
承担主体 ${COMPANY}
业务发生日期 2026年11月16日
供应商与票号 合成办公设备（数电普票 26332000002611061988）
垫付含税金额 （小写）¥1,500.00 元
`
    expect(triageDocumentText('垫付说明.pdf', advance, COMPANY)).toMatchObject({
      category: 'personal_advance',
      period: '2026-11',
      amount: '1500.00',
      needsAttention: false,
    })

    const reg = `
纳税人税务登记及税（费）种认定信息表
纳税人名称 ${COMPANY}
增值税（10101） 现代服务 按月 2025-01-08 长期有效
`
    const r = triageDocumentText('税务登记.pdf', reg, COMPANY)
    expect(r.category).toBe('tax_registration')
    expect(r.obligations).toEqual(expect.arrayContaining([
      expect.objectContaining({ taxItem: '增值税', filingCycle: '按月' }),
    ]))
  })
})
