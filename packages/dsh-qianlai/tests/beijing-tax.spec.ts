import type { Page } from 'playwright-core'
import { describe, expect, it, vi } from 'vitest'

import {
  isBlockedTaxRequest,
  isOfficialTaxDataOrigin,
  isSafeReadOnlyLabel,
  parseBankAccountsFromReport,
  parseTaxProfile,
  readTaxProfile,
  validateAiTaxProfile,
  verifyLocatorReadOnly,
  waitForTaxPortalLogin,
  type TaxPageData,
} from '../src/tax-portal.js'
import { taxPortalFor } from '../src/tax-portals.js'

const beijing = taxPortalFor('北京市', '北京市')!
const now = new Date('2026-11-15T08:00:00.000Z')
const company = { companyName: '合成北京服务企业', taxId: '91110000MA00000000' }
const source = 'https://etax.beijing.chinatax.gov.cn:8443/query'
const basic: TaxPageData = {
  url: source,
  headings: ['纳税人信息查询'],
  facts: [
    ['纳税人名称', company.companyName],
    ['纳税人识别号', company.taxId],
    ['主管税务机关', '国家税务总局北京市某区税务局'],
    ['增值税纳税人资格', '小规模纳税人'],
  ],
  tables: [],
}
const recognition: TaxPageData = {
  url: source + '?fixture=1#tax',
  headings: ['税费种认定信息'],
  facts: [],
  tables: [[
    ['征收项目', '纳税期限', '认定有效期起', '认定有效期止'],
    ['增值税', '季', '2026-11-01', '9999-12-31'],
  ]],
}

describe('北京电子税务局', () => {
  it('通过北京主管机关核对，返回可回填的税务字段和公开来源', () => {
    expect(parseTaxProfile(beijing, basic, recognition, company, now)).toEqual({
      ...company, authority: '国家税务总局北京市某区税务局', taxpayerQualification: '小规模纳税人',
      observedAt: now.toISOString(), sourceUrl: source, obligationCoverage: 'visible_page',
      obligations: [{ taxItem: '增值税', filingCycle: '季', effectiveFrom: '2026-11-01', effectiveTo: '9999-12-31' }],
    })
  })

  it('用所选企业的官方信息建立待核对结果，成立日期必须来自对应字段', () => {
    const blank = { companyName: '', taxId: '' }
    const registered = { ...basic, facts: [...basic.facts, ['税务登记日期', '2025-02-10']] }
    expect(parseTaxProfile(beijing, registered, recognition, blank, now)).toMatchObject({
      ...company, registrationDate: '2025-02-10',
    })
    expect(parseTaxProfile(beijing, registered, recognition, blank, now)).not.toHaveProperty('establishedOn')
    expect(parseTaxProfile(beijing, {
      ...registered, facts: [...registered.facts, ['成立日期', '2025 年 2 月 3 日']],
    }, recognition, blank, now)).toMatchObject({ establishedOn: '2025-02-03' })
    expect(parseTaxProfile(beijing, {
      ...registered, facts: [...registered.facts, ['成立日期', '2025-02-31']],
    }, recognition, blank, now)).not.toHaveProperty('establishedOn')
    expect(() => parseTaxProfile(beijing, registered, recognition, { ...blank, companyName: '另一企业' }, now))
      .toThrow(expect.objectContaining({ code: 'TAX_IDENTITY_MISMATCH' }))
  })

  it('二维码、公共首页和非官方页面不触发读取，出现企业查询后自动继续', async () => {
    let selected = false
    const browserContext = { pages: () => [login, home, thirdParty] }
    function page(url: () => string, display: () => string[]) {
      const inspect = vi.fn(async () => undefined)
      const frame = {
        evaluate: inspect, url,
        getByText: (text: RegExp) => ({ filter: () => ({ count: async () => display().filter(value => text.test(value)).length }) }),
      }
      const item = { url, frames: () => [frame], isClosed: () => false, context: () => browserContext }
      return { page: item as unknown as Page, inspect }
    }
    const { page: login, inspect: inspectLogin } = page(
      () => selected ? beijing.homeOrigin + '/enterprise' : beijing.loginOrigin + '/login',
      () => selected ? ['退出登录', '我要查询'] : ['企业业务', '请选择企业'],
    )
    const { page: home, inspect: inspectHome } = page(() => beijing.homeOrigin, () => ['切换身份', '我要查询', '登录'])
    const { page: thirdParty, inspect: inspectThirdParty } = page(() => 'https://example.test/', () => ['退出登录', '我要查询'])
    const stop = new AbortController()
    const result = waitForTaxPortalLogin(beijing, login, stop.signal)
    try {
      await vi.waitFor(() => expect(inspectHome).toHaveBeenCalledTimes(1))
      expect(inspectLogin).not.toHaveBeenCalled()
      expect(inspectThirdParty).not.toHaveBeenCalled()
      selected = true
      await expect(result).resolves.toBe(login)
    } finally {
      stop.abort()
      await result.catch(() => {})
    }
  })

  it('新版 /loginb/ 登录后未直接显示退出登录按钮时，凭企业业务首页菜单也能识别登录成功', async () => {
    let loggedIn = false
    const browserContext = { pages: () => [portal] }
    const frame = {
      evaluate: vi.fn(async () => undefined),
      url: () => loggedIn ? beijing.homeOrigin + '/loginb/' : beijing.homeOrigin + '/',
      getByText: (text: RegExp) => ({
        filter: () => ({
          count: async () => (loggedIn ? ['首页', '我要办税', '我要查询', '我的待办', '我的提醒'] : ['首页', '我要查询', '登录'])
            .filter(value => text.test(value)).length,
        }),
      }),
    }
    const portal = {
      url: () => frame.url(),
      frames: () => [frame],
      isClosed: () => false,
      context: () => browserContext,
    } as unknown as Page
    const stop = new AbortController()
    const result = waitForTaxPortalLogin(beijing, portal, stop.signal)
    try {
      await vi.waitFor(() => expect(frame.evaluate).toHaveBeenCalledTimes(1))
      loggedIn = true
      await expect(result).resolves.toBe(portal)
    } finally {
      stop.abort()
      await result.catch(() => {})
    }
  })

  it('菜单依次加载或查询另开标签页时仍只打开已知的只读查询', async () => {
    const selections: string[] = []
    const route = ['我要查询', '一户式查询', '纳税人信息查询']
    const browserContext = { pages: () => selections.length === route.length ? [home, query] : [home] }
    function page(url: string, snapshot?: TaxPageData) {
      const frame = {
        evaluate: async () => snapshot, url: () => url,
        getByText: (label: string) => ({ filter: () => ({
          count: async () => Number(label === route[selections.length]),
          click: async () => { selections.push(label) },
        }) }),
      }
      return { url: () => url, frames: () => [frame], isClosed: () => false, context: () => browserContext } as unknown as Page
    }
    const home = page(beijing.homeOrigin + '/enterprise')
    const query = page(source, { ...basic, tables: recognition.tables })
    await expect(readTaxProfile(beijing, home, { companyName: '', taxId: '' }, new AbortController().signal))
      .resolves.toMatchObject({ ...company, sourceUrl: source })
    expect(selections).toEqual(route)
  })

  it('接受北京经开区和真实新版电税的北京区局名称，兼容括号税号与开业（设立）日期', () => {
    const authority = '国家税务总局北京经济技术开发区税务局'
    const facts = basic.facts.map(([key, value]) => [key!, key === '主管税务机关' ? authority : value!])
    expect(parseTaxProfile(beijing, { ...basic, facts }, recognition, company, now)).toMatchObject({ authority })

    const realBeijingBasic: TaxPageData = {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/szdz/query',
      headings: ['纳税人基本信息'],
      facts: [
        ['纳税人名称', company.companyName],
        ['统一社会信用代码(纳税人识别号)', company.taxId],
        ['纳税人状态', '正常'],
        ['税务登记日期', '2015-03-06'],
        ['开业（设立）日期', '2015-02-28'],
        ['适用会计制度', '企业会计准则'],
        ['存款账户', '620000000001234'],
        ['主管税务机关', '北京朝阳税务局'],
        ['主管税务机关科所分局', '北京朝阳税务局酒仙桥税务所'],
      ],
      tables: [],
    }
    expect(parseTaxProfile(beijing, realBeijingBasic, recognition, { companyName: '', taxId: '' }, now)).toMatchObject({
      ...company,
      authority: '北京朝阳税务局',
      establishedOn: '2015-02-28',
      registrationDate: '2015-03-06',
      taxpayerStatus: '正常',
      accountingSystem: '企业会计准则',
      bankAccounts: [{ number: '620000000001234' }],
    })

    expect(validateAiTaxProfile(beijing, {
      companyName: company.companyName,
      taxId: company.taxId,
      authority: '北京朝阳税务局',
      establishedOn: '2015-02-28',
      accountingSystem: '企业会计准则',
      depositAccount: '620000000001234',
      obligations: [{ taxItem: '增值税', filingCycle: '按季' }],
    }, 'https://etax.beijing.chinatax.gov.cn:8443/szdz/query', { companyName: '', taxId: '' }, now)).toMatchObject({
      ...company,
      authority: '北京朝阳税务局',
      establishedOn: '2015-02-28',
      bankAccounts: [{ number: '620000000001234' }],
      obligations: [{ taxItem: '增值税', filingCycle: '按季' }],
    })
  })

  it('拒绝北京查询中出现的其他辖区主管机关', () => {
    const facts = basic.facts.map(([key, value]) =>
      [key!, key === '主管税务机关' ? '国家税务总局杭州市某区税务局' : value!])
    expect(() => parseTaxProfile(beijing, { ...basic, facts }, recognition, company, now))
      .toThrow(expect.objectContaining({ code: 'TAX_AUTHORITY_UNVERIFIED' }))
  })

  it.each([
    'https://etax.zhejiang.chinatax.gov.cn:8443/query',
    'https://tpass.beijing.chinatax.gov.cn:8443/query',
    'https://etax.beijing.chinatax.gov.cn.example.test:8443/query',
  ])('拒绝把 %s 作为北京税务资料来源', url => {
    expect(() => parseTaxProfile(beijing, basic, { ...recognition, url }, company, now))
      .toThrow(expect.objectContaining({ code: 'TAX_QUERY_UNRECOGNIZED' }))
  })

  it('严格执行只读红线，拦截任何新增/修改/变更/提交/注销类控件文案', () => {
    for (const allowed of ['我要查询', '纳税人信息查询', '我要办税', '综合信息报告', '存款账户账号报告', '资格信息查询', '查询']) {
      expect(isSafeReadOnlyLabel(allowed)).toBe(true)
    }
    for (const forbidden of ['新增账户', '修改', '变更账户', '删除', '注销', '保存', '确认提交', '签订三方协议', '立即申报']) {
      expect(isSafeReadOnlyLabel(forbidden)).toBe(false)
    }
  })

  it('只读网络沙箱允许同省与总局官方子域及登录域 POST，阻断跨省/外部数据请求、PUT/DELETE/PATCH 与业务写 POST', () => {
    // 1. 允许同省 *.beijing.chinatax.gov.cn 子域与总局共享域名
    expect(isOfficialTaxDataOrigin(beijing, 'https://dppt.beijing.chinatax.gov.cn/api/query')).toBe(true)
    expect(isOfficialTaxDataOrigin(beijing, 'https://sso.beijing.chinatax.gov.cn/auth')).toBe(true)
    expect(isOfficialTaxDataOrigin(beijing, 'https://tpass.beijing.chinatax.gov.cn/login/createQr')).toBe(true)
    expect(isOfficialTaxDataOrigin(beijing, 'https://etax.chinatax.gov.cn/api/ping')).toBe(true)

    // 拒绝跨省、外部域名、非 https
    expect(isOfficialTaxDataOrigin(beijing, 'https://etax.zhejiang.chinatax.gov.cn/api/query')).toBe(false)
    expect(isOfficialTaxDataOrigin(beijing, 'https://evil.example.com/collect')).toBe(false)
    expect(isOfficialTaxDataOrigin(beijing, 'http://etax.beijing.chinatax.gov.cn/api/query')).toBe(false)

    // 2. 登录域（tpass）扫码/SSO 所需的 POST 不误拦
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://tpass.beijing.chinatax.gov.cn:8443/api/qr/create',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBeUndefined()
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://tpass.beijing.chinatax.gov.cn/auth/applyToken',
      method: 'POST', resourceType: 'fetch', isNavigation: false,
    })).toBeUndefined()

    // 3. 业务门户只读查询 POST 放行，写语义 POST（含金税四期 PascalCase 与表单导航 POST）及 PUT/DELETE/PATCH 一律拦截
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/szzh/zhcx/nsrxxcx/queryNsrxx',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBeUndefined()
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/szc/szzh/sjswszzh/sy/v1/DescribeNsrjbxx',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBeUndefined()
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/xxbg/api/ztxxbg/ckzhzhbg/v1/initPage',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBeUndefined()
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/api/address/list',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBeUndefined()
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/xxbg/saveAccount',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBe('forbidden-post-path')
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/xxbg/api/ztxxbg/ckzhzhbg/v1/SaveCkzh',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBe('forbidden-post-path')
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/sb/v1/SubmitSb',
      method: 'POST', resourceType: 'fetch', isNavigation: false,
    })).toBe('forbidden-post-path')
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/xxbg/v1/DeleteCkzh',
      method: 'POST', resourceType: 'xhr', isNavigation: false,
    })).toBe('forbidden-post-path')
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/sb/SubmitSb',
      method: 'POST', resourceType: 'document', isNavigation: true,
    })).toBe('forbidden-post-path')
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://tpass.beijing.chinatax.gov.cn:8443/auth/createSession',
      method: 'POST', resourceType: 'document', isNavigation: true,
    })).toBeUndefined()
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://etax.beijing.chinatax.gov.cn:8443/sb/submit',
      method: 'POST', resourceType: 'fetch', isNavigation: false,
    })).toBe('forbidden-post-path')
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://tpass.beijing.chinatax.gov.cn:8443/session',
      method: 'DELETE', resourceType: 'xhr', isNavigation: false,
    })).toBe('forbidden-http-method')
    expect(isBlockedTaxRequest(beijing, {
      url: 'https://evil.example.com/exfil',
      method: 'GET', resourceType: 'fetch', isNavigation: false,
    })).toBe('non-official-data-request')
  })

  it('verifyLocatorReadOnly 优先读 innerText，为空时回退 textContent/title/aria-label，全空或异常时 fail-closed', async () => {
    expect(await verifyLocatorReadOnly({ innerText: async () => '查询' })).toBe(true)
    expect(await verifyLocatorReadOnly({ innerText: async () => '新增账户' })).toBe(false)
    expect(await verifyLocatorReadOnly({
      innerText: async () => '',
      textContent: async () => '税费种认定信息',
    })).toBe(true)
    expect(await verifyLocatorReadOnly({
      innerText: async () => '',
      textContent: async () => '',
      getAttribute: async (attr: string) => attr === 'title' ? '删除记录' : null,
    })).toBe(false)
    expect(await verifyLocatorReadOnly({
      innerText: async () => '',
      textContent: async () => '',
      getAttribute: async () => null,
    }, '查询')).toBe(false)
    expect(await verifyLocatorReadOnly({
      innerText: async () => { throw new Error('detached') },
    }, '查询')).toBe(false)
    // 无 DOM 读取方法的测试桩仅在 exactSafeLabel 安全时放行
    expect(await verifyLocatorReadOnly({}, '查询')).toBe(true)
    expect(await verifyLocatorReadOnly({}, '新增')).toBe(false)
    expect(await verifyLocatorReadOnly({})).toBe(false)
  })

  it('从「存款账户账号报告」表格和卡片只读补齐开户行与开户日期，且不把泛银行类别当作开户行', () => {
    const existing = [{ number: '620000000001234', holder: company.companyName }]
    const fromTable = parseBankAccountsFromReport({
      tables: [[
        ['账户名称', '银行营业网点名称', '银行账号', '币种', '开户日期'],
        [company.companyName, '中国招商银行北京朝阳支行', '620000000001234', '人民币', '2020-06-15'],
      ]],
    }, existing, company.companyName)
    expect(fromTable).toEqual([{
      number: '620000000001234',
      holder: company.companyName,
      bank: '中国招商银行北京朝阳支行',
      currency: 'CNY',
      openedOn: '2020-06-15',
    }])

    // 脱敏卡片仅露尾号与开户日期，且若只给银行类别“国有商业银行”则绝不臆断为具体开户行
    const fromCard = parseBankAccountsFromReport({
      bodyText: '国有商业银行\n********1234\n开户日期：2021-03-08',
    }, existing, company.companyName)
    expect(fromCard).toEqual([{
      number: '620000000001234',
      holder: company.companyName,
      openedOn: '2021-03-08',
    }])
    expect(fromCard[0]).not.toHaveProperty('bank')
  })

  it('兼容金税四期按 4 位空格分组的脱敏卡号（**** **** ***1 234），自动拼接总行+支行并提取开户日期', () => {
    const existing = [{ number: '620000000001234', holder: company.companyName }]
    const cardText = [
      '招商银行',
      '基本存款账户',
      '首选账户',
      '**** **** ***1 234',
      '开户日期',
      '2019-05-12',
      '北京海淀支行',
      '变更 注销',
    ].join('\n')

    // 1. DOM 独立卡片列表提取
    const fromCards = parseBankAccountsFromReport({ cards: [cardText] }, existing, company.companyName)
    expect(fromCards).toEqual([{
      number: '620000000001234',
      holder: company.companyName,
      bank: '招商银行北京海淀支行',
      openedOn: '2019-05-12',
    }])

    // 2. 整页正文兜底（含“+ 新增账户”“+ 新增境外收款银行账户”干扰项）
    const fullBody = [
      '存款账户账号报告',
      '温馨提示：此处仅展示名下全部账号',
      cardText,
      '+ 新增账户',
      '+ 新增境外收款银行账户',
    ].join('\n\n')
    const fromBody = parseBankAccountsFromReport({ bodyText: fullBody }, existing, company.companyName)
    expect(fromBody).toEqual([{
      number: '620000000001234',
      holder: company.companyName,
      bank: '招商银行北京海淀支行',
      openedOn: '2019-05-12',
    }])

    // 3. 4 字短支行与无支行极简卡片（不臆断）
    const shortBranch = parseBankAccountsFromReport({
      cards: ['**** **** **** ***1 234\n开户日期 2022-04-01\n余杭支行'],
    }, existing, company.companyName)
    expect(shortBranch[0]?.bank).toBe('余杭支行')
    expect(shortBranch[0]?.openedOn).toBe('2022-04-01')

    const minimal = parseBankAccountsFromReport({
      bodyText: '存款账户账号报告\n**** **** **** ***1 234\n开户日期 2026-06-02',
    }, existing, company.companyName)
    expect(minimal[0]?.openedOn).toBe('2026-06-02')
    expect(minimal[0]).not.toHaveProperty('bank')
  })

  it('AI 读屏返回脱敏银行尾号（**** **** ***1 234）时，也能按后 4 位合并到已有完整存款账号上', () => {
    const existing = [{ number: '620000000001234', holder: company.companyName }]
    const profile = validateAiTaxProfile(
      beijing,
      {
        companyName: company.companyName,
        taxId: company.taxId,
        authority: '国家税务总局北京市某区税务局',
        bankAccounts: [
          { number: '**** **** ***1 234', bank: '招商银行北京海淀支行', openedOn: '2019-05-12' },
        ],
        obligations: [],
      },
      source,
      company,
      now,
      existing,
    )
    expect(profile.bankAccounts).toEqual([{
      number: '620000000001234',
      holder: company.companyName,
      bank: '招商银行北京海淀支行',
      openedOn: '2019-05-12',
    }])
  })
})
