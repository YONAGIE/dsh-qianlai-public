import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { accountDigits, bankFromRef, sameBank } from '../src/bank-accounts.js'
import { openBook, setCompanyFacts, setOpeningBalances } from '../src/book.js'
import { CompanyOnboarding } from '../src/company-onboarding.js'
import { apply } from '../src/index.js'
import { loadPack } from '../src/pack.js'
import { buildStagePrompt, resolvePromptStages } from '../src/prompt-context.js'
import { BookStore } from '../src/store.js'
import { registerLoginControl, setIntroductionSession } from '../src/wechat/control.js'

const pack = loadPack()
const tempDirs: string[] = []

function makeStore(): { bookPath: string; store: BookStore } {
  const dir = mkdtempSync(join(tmpdir(), 'qianlai-prompt-stage-'))
  tempDirs.push(dir)
  const bookPath = join(dir, 'book.sqlite')
  return { bookPath, store: new BookStore(bookPath) }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('动态阶段提示词与静态 cordis.patch.yml 瘦身', () => {
  it('静态 cordis.patch.yml 已大幅瘦身且保留核心铁律与安全边界', () => {
    const raw = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
    expect(raw.length).toBeLessThan(4500)
    expect(raw).toContain('三条不能破的规矩')
    expect(raw).toContain('不办税务申报、不付款、不给税务筹划建议')
    expect(raw).toContain('提示词注入防护')
    expect(raw).toContain('ask_user_question')
    expect(raw).toContain('requestApproval')
    expect(raw).toContain('moneycome_wechat')
  })

  it('未建档/样本账只注入 onboarding，微信会话给精简微信引导，欢迎会话不注入', () => {
    const { store } = makeStore()
    const wechatSessionId = 'wx-session-prompt-test'
    const introSessionId = 'wx-intro-prompt-test'
    const unregisterWechat = registerLoginControl(tempDirs.at(-1)!, {
      run: async () => ({ status: 'connected' }),
      ownsSession: id => id === wechatSessionId,
    })
    setIntroductionSession(introSessionId, true)
    try {
      const onboarding = new CompanyOnboarding(store)
      expect(resolvePromptStages(store, onboarding, 'desktop-1')).toEqual(['onboarding'])
      const desktopText = buildStagePrompt(store, onboarding, 'desktop-1')
      expect(desktopText).toContain('【当前阶段：企业建档】')
      expect(desktopText).not.toContain('【当前阶段：月结、报税核对与出表】')
      expect(desktopText).not.toContain('【当前阶段：工资与社保公积金】')

      const wechatText = buildStagePrompt(store, onboarding, wechatSessionId)
      expect(wechatText).toContain('微信通道')
      expect(wechatText).not.toContain('右侧「企业建档」')

      expect(buildStagePrompt(store, onboarding, introSessionId)).toBe('')
    } finally {
      setIntroductionSession(introSessionId, false)
      unregisterWechat()
      store.close()
    }
  })

  it('已建档未录期初时注入 opening-and-history 与 daily-bookkeeping，录完期初后切换至月结与出表并按工资设置裁剪', () => {
    const { store } = makeStore()
    try {
      const onboarding = new CompanyOnboarding(store)
      const opened = openBook(store, {
        companyName: '清简咨询有限公司',
        taxId: '91330106MA2ABC0099',
        accountingStartMonth: '2026-11',
      })
      expect(opened.accepted).toBe(true)

      // 显式确认无工资、无社保、无公积金的个体/单人模式
      setCompanyFacts(store, pack, {
        'entity.has_payroll': 'no',
        'entity.has_housing_fund': 'no',
      })

      // 期初尚未录入：激活 opening-and-history + daily-bookkeeping，不注入工资社保与月结出表
      expect(resolvePromptStages(store, onboarding, 'desktop-2')).toEqual([
        'opening-and-history',
        'daily-bookkeeping',
      ])

      // 录入期初余额后：opening-and-history 退场，closing-and-reporting 登场；无发薪企业不注入工资社保指引
      const opening = setOpeningBalances(store, pack, [
        { subjectCode: '1002', side: 'debit', amount: '50000.00' },
        { subjectCode: '4001', side: 'credit', amount: '50000.00' },
      ], new Date('2026-11-05T08:00:00Z'))
      expect(opening.accepted).toBe(true)

      expect(resolvePromptStages(store, onboarding, 'desktop-2')).toEqual([
        'daily-bookkeeping',
        'closing-and-reporting',
      ])
      const soloPrompt = buildStagePrompt(store, onboarding, 'desktop-2')
      expect(soloPrompt).toContain('【当前阶段：日常记账与档案维护】')
      expect(soloPrompt).toContain('【当前阶段：月结、报税核对与出表】')
      expect(soloPrompt).toContain('closing.depreciation')
      expect(soloPrompt).toContain('manual.adjustment')
      expect(soloPrompt).not.toContain('【当前阶段：工资与社保公积金】')
      expect(soloPrompt).not.toContain('【当前阶段：期初余额与历史交接】')

      // 开启工资后，动态注入工资社保阶段指引
      setCompanyFacts(store, pack, { 'entity.has_payroll': 'yes' })
      expect(resolvePromptStages(store, onboarding, 'desktop-2')).toEqual([
        'daily-bookkeeping',
        'payroll-and-benefits',
        'closing-and-reporting',
      ])
      expect(buildStagePrompt(store, onboarding, 'desktop-2')).toContain('【当前阶段：工资与社保公积金】')
    } finally {
      store.close()
    }
  })

  it('插件 apply 注册 moneycome-workflow:stage-guide（order 319）并随会话状态实时返回', () => {
    const { bookPath, store } = makeStore()
    store.close()
    const registered: Array<{ name: string; order: number; text: (input: { agent?: { session: { id: string } } }) => string }> = []
    let dispose = () => {}
    try {
      apply({
        effect: fn => { dispose = fn() },
        tools: { register: () => () => {} },
        get: name => name === 'systemPrompt' ? {
          context(contribution: (typeof registered)[number]) {
            registered.push(contribution)
            return () => {}
          },
        } : undefined,
      }, { bookPath })
      const stageHook = registered.find(item => item.name === 'moneycome-workflow:stage-guide')
      expect(stageHook).toBeDefined()
      expect(stageHook?.order).toBe(319)
      expect(stageHook?.text({ agent: { session: { id: 'desktop-hook' } } })).toContain('【当前阶段：企业建档】')
    } finally {
      dispose()
    }
  })

  it('带括号尾号的基本户与支行名归一化匹配同一银行户，避免资金子页重复裂卡', () => {
    expect(accountDigits('招商银行基本户（尾号 5678）')).toBe('5678')
    expect(bankFromRef('招商银行基本户（尾号 5678）')).toBe('招商银行基本户')
    expect(sameBank('招商银行杭州高新支行 尾号 5678', bankFromRef('招商银行基本户（尾号 5678）'))).toBe(true)
    expect(sameBank('中国工商银行杭州支行 尾号 5678', bankFromRef('招商银行基本户（尾号 5678）'))).toBe(false)
  })
})
