import { describe, expect, it, vi } from 'vitest'

import { formatAnimatedAmount, parseAnimatedAmount } from '../client/shared/live-motion.ts'
import { createWorkbenchPanelComponents, workbenchTabLabel } from '../client/workbench-panel.ts'

const sampleSnapshot = {
  accepted: true,
  ready: true,
  activePeriod: '2026-11',
  company: {
    name: '合成科技有限公司',
    taxpayerType: '小规模纳税人',
    onboardingSummary: [
      { label: '企业名称', value: '合成科技有限公司' },
      { label: '银行账户', value: '合成银行（尾号 4321）' },
      { label: '工资安排', value: '暂时不发工资' },
    ],
  },
  periods: [
    { periodKey: '2026-11', label: '2026年11月', closed: false },
    { periodKey: '2026-10', label: '2026年10月', closed: true },
  ],
  pill: { text: '11月账 · 待处理 1 项', tone: 'attention' },
  hero: {
    badge: '待补件 1 项',
    headline: '11 月还差 1 份合同即可出齐报表',
    detail: '对公流水和进销项发票已自动归档，补齐合同原件后可直接重算新版报表。',
    percent: 75,
    completedSteps: 3,
    totalSteps: 4,
    ctaLabel: '去上传合同原件',
    ctaIntent: 'pick-files',
  },
  menu: [
    { key: 'progress', title: '本月进度与核对', subtitle: '3/4 项完成 · 1 项待补件', badge: '1 项待办', tone: 'attention' },
    { key: 'funds', title: '资金与银行户', subtitle: '2 个银行户合计 ¥85,000.00', badge: '已核齐', tone: 'done' },
    { key: 'reports', title: '报表与报税成果', subtitle: 'V1 已过期，可重算新版', badge: '待重算', tone: 'attention' },
    { key: 'archive', title: '原件档案夹', subtitle: '已归档 4 份原件', badge: '4 份', tone: 'neutral' },
  ],
  subpages: {
    progress: {
      exceptions: [
        {
          id: 'mat-1',
          title: '合成客户 8000 元咨询款缺合同',
          detail: '需补充正式合同或交付确认单原件。',
          actionLabel: '补传合同',
          intent: 'pick-files',
        },
      ],
      items: [
        { id: 'bank', title: '银行对账单', status: 'done', statusText: '已核齐', detail: '2 个对公户均已核对完成。' },
        { id: 'docs', title: '发票与合同原件', status: 'attention', statusText: '缺 1 份', detail: '还缺 1 份咨询合同原件。', prompt: '查看 2026-11 待补材料明细' },
      ],
      hiddenNotes: ['当前企业暂不发工资、不交社保，已自动隐藏工资表与个税/社保代办项。'],
    },
    funds: {
      totalBalance: '85,000.00',
      personalAdvanceNote: '个人垫付待还余额 ¥1,500.00，已独立计入其他应付款，不扣减对公银行账户余额。',
      personalAdvances: {
        totalRemaining: '1,500.00',
        items: [
          {
            sourceEvent: 'PZ-202611-004',
            summary: '老板个人垫付办公采购',
            creditor: '合成股东',
            originalAmount: '1,500.00',
            repaidAmount: '0.00',
            remainingAmount: '1,500.00',
          },
        ],
      },
      accounts: [
        { accountRef: '合成基本户（尾号 4321）', balance: '60,000.00', openingBalance: '50,000.00', coveredFrom: '2026-11-01', coveredTo: '2026-11-30', unexplainedCount: 0 },
        { accountRef: '合成一般户（尾号 8765）', balance: '25,000.00', openingBalance: '25,000.00', coveredFrom: '2026-11-01', coveredTo: '2026-11-30', unexplainedCount: 0 },
      ],
      recentLines: [
        { id: 11, date: '2026-11-18', accountRef: '合成基本户（尾号 4321）', counterparty: '合成客户甲', description: '服务费', amount: '+10,000.00', voucherNo: '记-001' },
      ],
    },
    reports: {
      periodKey: '2026-11',
      stale: true,
      staleReason: '补录了一张 11 月漏票，建议重算生成新版报表。',
      profitSummary: { revenue: '10,000.00', expense: '2,000.00', profit: '8,000.00' },
      financialVersions: [
        { id: 'rep-2', version: 2, fileName: '2026-11-财务报表-V2.xlsx', latest: true, stale: false },
        { id: 'rep-1', version: 1, fileName: '2026-11-财务报表-V1.xlsx', latest: false, stale: true },
      ],
      ledgerVersions: [
        { id: 'led-1', version: 1, fileName: '2026-11-记账明细-V1.xlsx', latest: true },
      ],
      taxItems: [
        { title: '增值税及附加', period: '2026-Q3', status: 'filed', statusText: '已记录申报回执', dueDate: '2026-10-15', note: '已留存回执，不再重复催报。' },
      ],
    },
    archive: {
      count: 4,
      files: [
        { id: 101, name: '2026-11-合成银行流水.pdf', category: '银行对账单', period: '2026-11', status: '已读取归档' },
      ],
    },
  },
}

function renderTree(node) {
  if (Array.isArray(node)) return node.map(renderTree)
  if (!node || typeof node !== 'object') return node
  if (typeof node.type === 'function') return renderTree(node.type(node.props || {}))
  return { ...node, props: node.props ? { ...node.props, children: renderTree(node.props.children) } : {} }
}

function collectButtons(node, list = []) {
  if (Array.isArray(node)) for (const item of node) collectButtons(item, list)
  else if (node && typeof node === 'object') {
    if (node.type === 'button') list.push(node)
    collectButtons(node.props?.children, list)
  }
  return list
}

function collectText(node) {
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  if (node && typeof node === 'object') return collectText(node.props?.children)
  return String(node ?? '')
}

describe('C-8 右侧栏「张姐工作台」极简首页与二级子页轻跳转', () => {
  it('workbenchTabLabel 在建档前显示企业建档，建档后随首页/子页动态切换标题', () => {
    expect(workbenchTabLabel(null)).toBe('企业建档')
    expect(workbenchTabLabel({ snapshot: { ready: false }, subpage: 'home' })).toBe('企业建档')
    expect(workbenchTabLabel({ snapshot: sampleSnapshot, subpage: 'home' })).toBe('张姐工作台')
    expect(workbenchTabLabel({ snapshot: sampleSnapshot, subpage: 'progress' })).toBe('张姐工作台 · 本月进度与核对')
    expect(workbenchTabLabel({ snapshot: sampleSnapshot, subpage: 'funds' })).toBe('张姐工作台 · 资金与银行户')
    expect(workbenchTabLabel({ snapshot: sampleSnapshot, subpage: 'reports' })).toBe('张姐工作台 · 报表与报税成果')
    expect(workbenchTabLabel({ snapshot: sampleSnapshot, subpage: 'archive' })).toBe('张姐工作台 · 原件档案夹')
    expect(workbenchTabLabel({ snapshot: sampleSnapshot, subpage: 'profile' })).toBe('张姐工作台 · 企业档案')
  })

  it('首页仅保留企业顶栏、账期切换、主舞台与 4 张状态概览入口（不含右侧行动引导条），且 5 个子页均支持无刷新返回首页', async () => {
    const refresh = vi.fn(async () => sampleSnapshot)
    const setSubpage = vi.fn()
    const runAction = vi.fn()
    const downloadReport = vi.fn(async () => ({
      accepted: true,
      fileName: '2026-11-财务报表-V2.xlsx',
      base64: Buffer.from('fake-xlsx').toString('base64'),
    }))
    const workbenchClient = { refresh, setSubpage, runAction, downloadReport }
    const jsx = (type, props, key) => ({ type, props, key })
    const useState = initial => [initial, vi.fn()]
    const { ZhangjieWorkbenchPanel } = createWorkbenchPanelComponents({ jsx, useState, workbenchClient })

    // 1. 首页：企业顶栏 + 账期切换 + 企业档案入口 + 4 张轻跳转目录（右侧不渲染重复行动引导条）
    const homeTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-1',
      state: { snapshot: sampleSnapshot, subpage: 'home', loading: false },
    }))
    const homeText = collectText(homeTree)
    expect(homeText).toContain('合成科技有限公司')
    expect(homeText).not.toContain('去上传合同原件')
    const homeButtons = collectButtons(homeTree)
    const navKeys = homeButtons.map(b => b.props['data-qianlai-nav']).filter(Boolean)
    expect(navKeys).toEqual(['profile', 'progress', 'funds', 'reports', 'archive'])

    // 切换账期触发 refresh
    const octBtn = homeButtons.find(b => b.props['data-qianlai-period'] === '2026-10')
    octBtn.props.onClick()
    expect(refresh).toHaveBeenCalledWith('sess-1', '2026-10')

    // 点击目录行跳至对应子页
    homeButtons.find(b => b.props['data-qianlai-nav'] === 'funds').props.onClick()
    expect(setSubpage).toHaveBeenCalledWith('sess-1', 'funds')

    // 2. 进度子页：例外卡 + L2 自动免办说明 + 返回工作台
    const progressTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-1',
      state: { snapshot: sampleSnapshot, subpage: 'progress', loading: false },
    }))
    const progressText = collectText(progressTree)
    expect(progressText).toContain('合成客户 8000 元咨询款缺合同')
    expect(progressText).toContain('已自动隐藏工资表与个税/社保代办项')
    collectButtons(progressTree).find(b => b.props['data-qianlai-back-home']).props.onClick()
    expect(setSubpage).toHaveBeenCalledWith('sess-1', 'home')

    // 3. 资金子页：多账户独立余额 + 个人垫付不扣银行户说明
    const fundsTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-1',
      state: { snapshot: sampleSnapshot, subpage: 'funds', loading: false },
    }))
    const fundsText = collectText(fundsTree)
    expect(fundsText).toContain('¥85,000.00')
    expect(fundsText).toContain('合成基本户（尾号 4321）')
    expect(fundsText).toContain('合成一般户（尾号 8765）')
    expect(fundsText).toContain('不扣减对公银行账户余额')
    expect(fundsText).toContain('个人垫付往来')
    expect(fundsText).toContain('待还 ¥1,500.00')
    expect(fundsText).toContain('老板个人垫付办公采购')

    // 4. 报表与报税子页：过期重算提示 + 版本下载调用 downloadReport + 已报回执状态
    const click = vi.fn()
    const remove = vi.fn()
    const revokeObjectURL = vi.fn()
    const origWindow = globalThis.window
    globalThis.window = {
      atob: str => Buffer.from(str, 'base64').toString('binary'),
      Blob: class { constructor(parts) { this.parts = parts } },
      URL: { createObjectURL: () => 'blob:mock', revokeObjectURL },
      document: {
        createElement: () => ({ click, remove }),
        body: { append: vi.fn() },
      },
      setTimeout: fn => { fn(); return 1 },
    }
    try {
      const reportsTree = renderTree(ZhangjieWorkbenchPanel({
        sessionId: 'sess-1',
        state: { snapshot: sampleSnapshot, subpage: 'reports', loading: false },
      }))
      const reportsText = collectText(reportsTree)
      expect(reportsText).toContain('补录了一张 11 月漏票')
      expect(reportsText).toContain('2026-11-财务报表-V2.xlsx')
      expect(reportsText).toContain('已记录申报回执')
      const dlBtn = collectButtons(reportsTree).find(b => b.props.children === '下载 V2')
      await dlBtn.props.onClick()
      expect(downloadReport).toHaveBeenCalledWith('sess-1', { id: 'rep-2', kind: 'financial', periodKey: '2026-11' })
      expect(click).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.window = origWindow
    }

    // 5. 原件档案夹与企业档案只读子页
    const archiveTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-1',
      state: { snapshot: sampleSnapshot, subpage: 'archive', loading: false },
    }))
    expect(collectText(archiveTree)).toContain('2026-11-合成银行流水.pdf')
    collectButtons(archiveTree).find(b => b.props.children === '上传新材料').props.onClick()
    expect(runAction).toHaveBeenCalledWith('sess-1', { label: '上传新材料', intent: 'pick-files' })

    const profileTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-1',
      state: { snapshot: sampleSnapshot, subpage: 'profile', loading: false },
    }))
    expect(collectText(profileTree)).toContain('合成银行（尾号 4321）')
    expect(collectText(profileTree)).toContain('无需重新建档')
  })

  it('首页顶栏与报表子页双入口可拉起老板工作汇报（月度/周度）', () => {
    const fetchBriefing = vi.fn(async () => ({ accepted: true }))
    const workbenchClient = {
      refresh: vi.fn(async () => sampleSnapshot),
      setSubpage: vi.fn(),
      runAction: vi.fn(),
      downloadReport: vi.fn(),
      fetchBriefing,
    }
    const jsx = (type, props, key) => ({ type, props, key })
    const useState = initial => [typeof initial === 'function' ? initial() : initial, vi.fn()]
    const { ZhangjieWorkbenchPanel } = createWorkbenchPanelComponents({ jsx, useState, workbenchClient })

    const homeTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-brief',
      state: { snapshot: sampleSnapshot, subpage: 'home', loading: false },
    }))
    const homeBtn = collectButtons(homeTree).find(b => b.props['data-qianlai-open-briefing'] === 'home')
    expect(homeBtn).toBeDefined()
    homeBtn.props.onClick()
    expect(fetchBriefing).toHaveBeenCalledWith('sess-brief', { scope: 'month', periodKey: '2026-11' })

    const reportsTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-brief',
      state: { snapshot: sampleSnapshot, subpage: 'reports', loading: false },
    }))
    const reportsBtn = collectButtons(reportsTree).find(b => b.props['data-qianlai-open-briefing'] === 'reports')
    expect(reportsBtn).toBeDefined()
    reportsBtn.props.onClick()
    expect(fetchBriefing).toHaveBeenCalledTimes(2)
  })

  it('报表子页升级为「本期报税作战单」，支持拉起底稿步骤弹窗、上传回执消警与北京/浙江只读沙箱核对', async () => {
    const runAction = vi.fn()
    const onStartTaxFilingCheck = vi.fn(async () => {})
    const workbenchClient = {
      refresh: vi.fn(async () => sampleSnapshot),
      setSubpage: vi.fn(),
      runAction,
      downloadReport: vi.fn(),
    }
    const jsx = (type, props, key) => ({ type, props, key })
    let openGuideItem = null
    const useState = (initial) => {
      if (initial === null) {
        return [openGuideItem, (next) => { openGuideItem = typeof next === 'function' ? next(openGuideItem) : next }]
      }
      return [typeof initial === 'function' ? initial() : initial, vi.fn()]
    }
    const { ZhangjieWorkbenchPanel } = createWorkbenchPanelComponents({
      jsx,
      useState,
      workbenchClient,
      onStartTaxFilingCheck,
    })

    const filingBrief = {
      accepted: true,
      asOfDate: '2026-12-10',
      filingMonth: '2026-12',
      filingMonthLabel: '2026年12月征期',
      company: '北京初趣科技有限公司',
      isSampleBook: false,
      vatCadence: 'quarterly',
      hasPayroll: true,
      headline: '2026年12月征期只需关注 1 项（2026-11 工资个人所得税）；增值税及附加、企业所得税季度预缴本月不用管。',
      reassurance: '看到电子税务局 App 提示申报期快到不用慌。',
      actionItems: [{
        taxKind: 'payroll-withholding',
        title: '工资个人所得税',
        periodKey: '2026-11',
        cadence: 'monthly',
        dueDate: '2026-12-15',
        daysLeft: 5,
        urgency: 'due-soon',
        urgencyLabel: '距截止还有 5 天',
        filingReadiness: 'ready-draft',
        readinessLabel: '底稿已就绪',
        readinessDetail: '已汇总 2026-11 共 2 人、应发 ¥36000.00。',
        portalName: '自然人电子税务局（扣缴端 · 电脑软件）',
        portalHint: '公司发薪代扣个税需在电脑端自然人扣缴端办理，不是手机电子税务局 App。',
        draftFigures: [
          { label: '税款所属期（实发工资月）', value: '2026-11' },
          { label: '应发工资总额', value: '¥36000.00' },
        ],
        warnings: ['请确认工资确在 2026-11 实际发放。'],
        steps: ['打开自然人电子税务局（扣缴端）', '报完把成功截图发回对话消警'],
        officialCheck: { status: 'unfiled', checkedAt: '2026-12-10T11:00:00Z', label: '官方沙箱核对：尚未申报（请按下方底稿办理）' },
      }],
      exemptItems: [{
        taxKind: 'vat',
        title: '增值税及附加（按季）',
        reason: '按季申报，12 月无需申报。',
        nextPeriodKey: '2026-Q4',
        nextDueDate: '2027-01-15',
        daysUntilNext: 36,
      }],
      filedItems: [],
      otherObligations: [],
      sandboxCheck: {
        supported: true,
        province: '北京市',
        city: '北京市',
        regionLabel: '北京电子税务局',
        reason: '当前企业支持打开内置只读北京电子税务局沙箱。',
      },
      complianceNotice: '以上数字仅作参考底稿，钱来张姐绝不静默代报或自动扣款。',
    }

    const snapWithBrief = {
      ...sampleSnapshot,
      company: { ...sampleSnapshot.company, name: '北京初趣科技有限公司' },
      subpages: {
        ...sampleSnapshot.subpages,
        reports: { ...sampleSnapshot.subpages.reports, filingBrief },
      },
    }

    const reportsTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-t20',
      state: { snapshot: snapWithBrief, subpage: 'reports', loading: false },
    }))
    const text = collectText(reportsTree)
    expect(text).toContain('2026年12月征期')
    expect(text).toContain('工资个人所得税 · 2026-11')
    expect(text).toContain('¥36000.00')
    expect(text).toContain('本月不用管')
    expect(text).toContain('官方沙箱核对：尚未申报')
    expect(text).toContain('绝不静默代报')

    const btns = collectButtons(reportsTree)
    const uploadBtn = btns.find(b => b.props['data-qianlai-tax-upload-receipt'] === 'payroll-withholding')
    expect(uploadBtn).toBeDefined()
    uploadBtn.props.onClick()
    expect(runAction).toHaveBeenCalledWith('sess-t20', { label: '上传回执消警', intent: 'pick-files' })

    const sandboxBtn = btns.find(b => b.props['data-qianlai-tax-start-sandbox-check'] === 'true')
    expect(sandboxBtn).toBeDefined()
    await sandboxBtn.props.onClick()
    expect(onStartTaxFilingCheck).toHaveBeenCalledWith('sess-t20', {
      province: '北京市',
      city: '北京市',
      companyName: '北京初趣科技有限公司',
    })

    // 点击「看应填底稿与步骤」触发弹窗状态，再次渲染可看到完整底稿与步骤弹窗
    const openGuideBtn = btns.find(b => b.props['data-qianlai-tax-open-guide'] === 'payroll-withholding')
    expect(openGuideBtn).toBeDefined()
    openGuideBtn.props.onClick()
    expect(openGuideItem?.taxKind).toBe('payroll-withholding')

    const withModalTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-t20',
      state: { snapshot: snapWithBrief, subpage: 'reports', loading: false },
    }))
    const modalText = collectText(withModalTree)
    expect(modalText).toContain('一、本机账本应填参考底稿')
    expect(modalText).toContain('手把手办理步骤')
    expect(modalText).toContain('报完了，上传回执 / 截图消警')
  })

  it('在二级子页停留期间仍全局展示左侧处理中呼吸条，在首页不重复渲染', () => {
    const workbenchClient = {
      refresh: vi.fn(async () => sampleSnapshot),
      setSubpage: vi.fn(),
      runAction: vi.fn(),
      downloadReport: vi.fn(),
    }
    const jsx = (type, props, key) => ({ type, props, key })
    const useState = initial => [typeof initial === 'function' ? initial() : initial, vi.fn()]
    const { ZhangjieWorkbenchPanel } = createWorkbenchPanelComponents({ jsx, useState, workbenchClient })

    const countLiveWatch = (node) => {
      if (Array.isArray(node)) return node.reduce((n, item) => n + countLiveWatch(item), 0)
      if (!node || typeof node !== 'object') return 0
      const self = node.props?.['data-qianlai-live-watch'] ? 1 : 0
      return self + countLiveWatch(node.props?.children)
    }

    const workingStatus = { active: true, label: '正在匹配规则并生成会计凭证…' }

    const progressTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-watch',
      state: { snapshot: sampleSnapshot, subpage: 'progress', loading: false, workingStatus },
    }))
    expect(countLiveWatch(progressTree)).toBe(1)
    expect(collectText(progressTree)).toContain('左对话处理中 · 正在匹配规则并生成会计凭证…')

    const homeTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-watch',
      state: { snapshot: sampleSnapshot, subpage: 'home', loading: false, workingStatus },
    }))
    expect(countLiveWatch(homeTree)).toBe(1)
  })

  it('新手演练在正式入账 / 跳过引导 / 全部完成后从首页顶栏退场，仅在企业档案页尾保留低调找回入口', () => {
    const workbenchClient = {
      refresh: vi.fn(async () => sampleSnapshot),
      setSubpage: vi.fn(),
      runAction: vi.fn(),
      downloadReport: vi.fn(),
    }
    const jsx = (type, props, key) => ({ type, props, key })
    const useState = initial => [typeof initial === 'function' ? initial() : initial, vi.fn()]
    const { ZhangjieWorkbenchPanel } = createWorkbenchPanelComponents({ jsx, useState, workbenchClient })

    const activePractice = {
      completedIds: [],
      completedCount: 0,
      totalCount: 6,
      dailyCompletedCount: 0,
      dailyTotalCount: 5,
      allDone: false,
      sankeySkipped: false,
      guideDismissed: false,
      hasRealVouchers: false,
    }

    // 1. 刚建档 0 凭证且未跳过：首页顶栏展示「新手演练」
    const freshSnap = { ...sampleSnapshot, sankey: { mode: 'empty', title: '流向', badge: '空', badgeTone: 'neutral', kpis: [], colTitles: [], nodes: [], links: [], baseTotalCents: 0 }, practice: activePractice }
    const freshHome = renderTree(ZhangjieWorkbenchPanel({ sessionId: 's-p', state: { snapshot: freshSnap, subpage: 'home', loading: false } }))
    expect(collectButtons(freshHome).some(b => b.props['data-qianlai-open-practice'] === 'header')).toBe(true)

    // 2. 任一退场条件（已正式入账 / 跳过引导 / 全部完成）满足后：首页顶栏立即隐藏「新手演练」按钮
    for (const retiredSnap of [
      { ...freshSnap, practice: { ...activePractice, hasRealVouchers: true } },
      { ...freshSnap, sankey: { ...freshSnap.sankey, mode: 'profit' } },
      { ...freshSnap, practice: { ...activePractice, guideDismissed: true } },
      { ...freshSnap, practice: { ...activePractice, allDone: true } },
    ]) {
      const home = renderTree(ZhangjieWorkbenchPanel({ sessionId: 's-p', state: { snapshot: retiredSnap, subpage: 'home', loading: false } }))
      expect(collectButtons(home).some(b => b.props['data-qianlai-open-practice'] === 'header')).toBe(false)
    }

    // 3. 企业档案页尾保留低调「重看新手演练」找回入口
    const postedSnap = { ...freshSnap, practice: { ...activePractice, hasRealVouchers: true } }
    const profileTree = renderTree(ZhangjieWorkbenchPanel({ sessionId: 's-p', state: { snapshot: postedSnap, subpage: 'profile', loading: false } }))
    expect(collectButtons(profileTree).some(b => b.props['data-qianlai-profile-practice-toggle'] === 'true')).toBe(true)
  })

  it('实时工具步骤轨迹驱动顶栏胶囊与对应卡片聚焦态，且金额滚动解析严格保持负号位于 ¥ 之前', () => {
    const parsedNeg = parseAnimatedAmount('-¥12,500.50')
    expect(parsedNeg).not.toBeNull()
    expect(formatAnimatedAmount(parsedNeg, -6250.25)).toBe('-¥6,250.25')

    const parsedPrefixed = parseAnimatedAmount('已用 ¥150,000.00 / ¥300,000.00')
    expect(parsedPrefixed).not.toBeNull()
    expect(formatAnimatedAmount(parsedPrefixed, 75000)).toBe('已用 ¥75,000.00 / ¥300,000.00')

    const workbenchClient = {
      refresh: vi.fn(async () => sampleSnapshot),
      setSubpage: vi.fn(),
      runAction: vi.fn(),
      downloadReport: vi.fn(),
    }
    const jsx = (type, props, key) => ({ type, props, key })
    const useState = initial => [typeof initial === 'function' ? initial() : initial, vi.fn()]
    const { ZhangjieWorkbenchPanel } = createWorkbenchPanelComponents({ jsx, useState, workbenchClient })

    const liveStatus = {
      active: true,
      label: '正在自查并导入银行对账单流水…',
      activeTarget: 'funds',
      steps: [
        { id: 's1', label: '读取原件', target: 'archive', status: 'done', count: 4 },
        { id: 's2', label: '导入流水', target: 'funds', status: 'running', count: 1 },
      ],
    }
    const homeTree = renderTree(ZhangjieWorkbenchPanel({
      sessionId: 'sess-live',
      state: { snapshot: sampleSnapshot, subpage: 'home', loading: false, workingStatus: liveStatus },
    }))
    const text = collectText(homeTree)
    expect(text).toContain('读取原件 ×4')
    expect(text).toContain('导入流水')
    expect(text).toContain('同步中')

    const fundsBtn = collectButtons(homeTree).find(b => b.props['data-qianlai-nav'] === 'funds')
    expect(fundsBtn?.props['data-qianlai-live-focus']).toBe('funds')
    expect(String(fundsBtn?.props.className)).toContain('ql-live-focus')
  })
})
