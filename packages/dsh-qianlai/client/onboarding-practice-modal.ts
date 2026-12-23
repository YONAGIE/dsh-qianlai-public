/**
 * 钱来张姐 · 新手演练弹窗（5 项日常财税小任务 + 资金流向图快捷联动 = 总进度 X/6）。
 *
 * 1221 V2 规范硬边界：
 * 1. 双通道：每项同时支持「一键示例体验（纯内存零污染，绝不写正式账本）」与「上传我的真实材料 / 发给张姐真办（直连本机 39 个真实工具）」；
 * 2. 张姐思考过渡态 → 完成后自动折叠为一行可展开摘要（✓ 已完成 xxx ▾）+ 结构化结果卡；
 * 3. 确认按钮点击后即刻置灰锁态（✓ 已体验，#EDF0EC 底 / #90978D 字），第 5 项用途选择整组锁灰；
 * 4. 全圆胶囊按钮统一（border-radius: 999px，同排等高 36px），品牌绿 #9AE36D 严禁白字；
 * 5. 全局严禁「玩 / 试玩 / 重玩 / 闯关 / 通关」游戏化措辞；当场关闭衔接弹窗，不在主页浮黑条。
 */
import {
  V11,
  V11_GHOST_BUTTON,
  V11_PRIMARY_BUTTON,
  v11BadgeStyle,
} from './brand-v11.js'
import type {
  DailyPracticeTaskId,
  JsxFn,
  OnboardingPracticeState,
  PracticeTaskId,
} from './rpc-contracts.js'

const noopEffect = (): void => {}

interface PracticeTaskMeta {
  readonly id: DailyPracticeTaskId
  readonly title: string
  readonly sub: string
  readonly intro: string
  readonly realActionLabel: string
  readonly realActionKind: 'pick-files' | 'send-prompt'
  readonly realPrompt?: string
}

export const DAILY_PRACTICE_TASKS: readonly PracticeTaskMeta[] = [
  {
    id: 'invoice',
    title: '上传发票 · 自动识别',
    sub: '发票与票据归类',
    intro: '老板，平时拿到发票不用手动录表格，直接丢给我就行。您可以先发一张示范发票体验，也可以直接上传自己的真实发票，看看我怎么自动识别金额、税额并归类。',
    realActionLabel: '上传我的真实发票',
    realActionKind: 'pick-files',
  },
  {
    id: 'vat',
    title: '增值税测算 · 免税红线',
    sub: '小规模纳税人季度 30 万核算',
    intro: '小规模纳税人法定季度销售额 ≤ 30 万（含本数）普票免征增值税（专票不免，基数含普票+专票+未开票收入），接近或达到 30 万触发高风险预警。您可以用示范数字测算，也可以直接输入金额（如「35万」或「30万」）——放心，未经您确认我绝不会自动申报扣款。',
    realActionLabel: '用本机真实账本核对',
    realActionKind: 'send-prompt',
    realPrompt: '请调用 moneycome_tax_work(action="filing-brief") 帮我核对本机账本当前季度的增值税销售额与 30 万免征红线。',
  },
  {
    id: 'report',
    title: '上传报表 · 看懂收支',
    sub: '经营摘要与三大报表',
    intro: '您平时不用对着密密麻麻的会计科目表头疼。先点一份示范账期流水看看效果，或者直接上传您的真实银行流水/财务报表，我直接翻成一眼看懂的经营收支摘要。',
    realActionLabel: '上传我的真实流水或报表',
    realActionKind: 'pick-files',
  },
  {
    id: 'payroll',
    title: '工资表核对 · 自动算个税',
    sub: '工资与社保扣款',
    intro: '发薪前把工资表发给我，我帮您逐人核对社保扣款与个税预扣，把每位员工的应发、扣款与实发算清楚。先拿 4 人示范工资表体验一下，也可以直接上传您的真实工资表。',
    realActionLabel: '上传我的真实工资表',
    realActionKind: 'pick-files',
  },
  {
    id: 'missing',
    title: '缺票账目 · 请您确认入账',
    sub: '缺票账目与无票限额判断',
    intro: '平时记账最容易卡壳的就是「对公账户转出了钱，但缺发票或用途不明」。遇到这类账我会直接来问您一句，您选定用途后我就匹配好合规入账与补票方案。',
    realActionLabel: '上传我的一笔真实回单',
    realActionKind: 'pick-files',
  },
]

const NON_INVOICE_RULE_TEXT =
  '1,000 元以下无需发票仅适用于依法无需办理税务登记的按次纳税个人（单次/日 < ¥1,000），对方为企业时无论金额大小均须取得合规发票。'

interface DemoRunResult {
  readonly userText: string
  readonly doneSummary: string
  readonly steps: readonly string[]
  readonly cardTitle: string
  readonly rows: readonly { readonly label: string; readonly value: string; readonly highlight?: boolean }[]
  readonly note: string
  readonly needsChoice?: boolean
}

export function calculatePracticeVatDemo(rawInput: string | number): {
  readonly salesYuan: number
  readonly exempt: boolean
  readonly atEdge: boolean
  readonly vatYuan: number
  readonly surchargeYuan: number
  readonly totalTaxYuan: number
  readonly statusLabel: string
  readonly detailNote: string
} {
  let yuan = 0
  if (typeof rawInput === 'number') {
    yuan = rawInput
  } else {
    const cleaned = rawInput.replace(/[,，\s¥￥元]/g, '')
    const m = /(\d+(?:\.\d+)?)\s*(万|w|W|千|k|K)?/.exec(cleaned)
    if (m) {
      const base = Number(m[1])
      const unit = (m[2] || '').toLowerCase()
      yuan = unit === '万' || unit === 'w' ? base * 10_000 : unit === '千' || unit === 'k' ? base * 1_000 : base
    }
  }
  if (!Number.isFinite(yuan) || yuan <= 0) yuan = 268_000
  const salesYuan = Math.round(yuan * 100) / 100
  const exempt = salesYuan <= 300_000
  const atEdge = salesYuan >= 240_000 && salesYuan <= 300_000
  const vatYuan = exempt ? 0 : Math.round(salesYuan * 0.01 * 100) / 100
  const surchargeYuan = exempt ? 0 : Math.round(vatYuan * 0.06 * 100) / 100
  const totalTaxYuan = Math.round((vatYuan + surchargeYuan) * 100) / 100
  const statusLabel = salesYuan > 300_000
    ? '已超 30 万免征线 · 全额计税'
    : salesYuan === 300_000
      ? '正好 30 万临界点 · 高风险预警'
      : atEdge
        ? '临近 30 万免征线 · 高风险预警'
        : '免税安全区间（普票免征）'
  const detailNote = salesYuan > 300_000
    ? `本季不含税销售额 ¥${salesYuan.toLocaleString('zh-CN')} 已超过 30 万（口径含普票+专票+未开票收入），按小规模 1% 减按征收率估算增值税 ¥${vatYuan.toLocaleString('zh-CN')}、附加税费约 ¥${surchargeYuan.toLocaleString('zh-CN')}（最终以电子税务局为准）。`
    : salesYuan === 300_000
      ? '法定季度销售额 ≤ 30 万（含本数）普票免征（专票不免），当前正好卡在 30 万临界点，只要再增任意 1 元即全额计税，请务必严控后续开票并核对未开票收入。'
      : `法定季度销售额 ≤ 30 万（含本数）普票免征增值税（专票不免），距 30 万尚余 ¥${(300_000 - salesYuan).toLocaleString('zh-CN')} 安全空间${atEdge ? '（已达 80% 以上高风险预警线）' : ''}。`
  return { salesYuan, exempt, atEdge, vatYuan, surchargeYuan, totalTaxYuan, statusLabel, detailNote }
}

function buildDemoOutput(taskId: DailyPracticeTaskId, variant: string): DemoRunResult {
  if (taskId === 'invoice') {
    if (variant === 'travel') {
      return {
        userText: '发送了一张示范差旅餐饮电子发票',
        doneSummary: '已完成发票要素识别与费用归类（1.2s）',
        steps: ['识别票面销方、金额、税额与开票日期', '校验不含税金额 + 税额 = 价税合计勾稽一致', '匹配小企业准则费用类别与税前扣除口径'],
        cardTitle: '示范发票识别结果 · 差旅与商务餐费',
        rows: [
          { label: '发票类型', value: '数电普通发票（示范）' },
          { label: '价税合计', value: '¥1,280.00', highlight: true },
          { label: '归类建议', value: '差旅费 / 业务招待费（按用途区分扣除比例）' },
          { label: '入账影响', value: '独立示范演练，未写入正式账本' },
        ],
        note: '实际收到真票时，我会直接帮您核对票面真伪勾稽、自动归档原件并生成凭证草稿。',
      }
    }
    return {
      userText: '发送了一张示范办公采购数电发票',
      doneSummary: '已完成发票要素识别与费用归类（1.1s）',
      steps: ['提取发票号码、开票日期与购买方税号', '核验金额 ¥8,900.00 与税额勾稽无误', '识别为办公设备采购并匹配一次性税前扣除提醒'],
      cardTitle: '示范发票识别结果 · 办公电脑采购',
      rows: [
        { label: '发票类型', value: '数电普通发票（示范）' },
        { label: '价税合计', value: '¥8,900.00', highlight: true },
        { label: '归类建议', value: '管理费用 / 固定资产（单价 ≤ 500 万符合一次性扣除条件）' },
        { label: '入账影响', value: '独立示范演练，未写入正式账本' },
      ],
      note: '平时随手把发票 PDF 或截图拖进聊天框，我会自动归档到「原件档案夹」并记账。',
    }
  }

  if (taskId === 'vat') {
    const calc = calculatePracticeVatDemo(variant)
    return {
      userText: `测算本季销售额 ¥${calc.salesYuan.toLocaleString('zh-CN')}`,
      doneSummary: '已完成季度 30 万免税红线测算（0.9s）',
      steps: ['按普票 + 专票 + 未开票收入全口径汇总销售额', '比对小规模纳税人季度 30 万法定免征线', '核算预计增值税与地方附加税费（减半口径）'],
      cardTitle: `季度增值税测算 · ${calc.statusLabel}`,
      rows: [
        { label: '测算季度销售额', value: `¥${calc.salesYuan.toLocaleString('zh-CN')}` },
        { label: '预计增值税（1% 参考）', value: `¥${calc.vatYuan.toLocaleString('zh-CN')}`, highlight: !calc.exempt },
        { label: '预计附加税费（估算）', value: `¥${calc.surchargeYuan.toLocaleString('zh-CN')}` },
        { label: '合计预计税负', value: `¥${calc.totalTaxYuan.toLocaleString('zh-CN')}`, highlight: true },
      ],
      note: calc.detailNote,
    }
  }

  if (taskId === 'report') {
    return {
      userText: '使用示范账期流水生成老板经营摘要',
      doneSummary: '已完成收支归集与利润结构拆解（1.3s）',
      steps: ['按业务归集银行进账与成本费用流水', '剥离价外增值税，单独列示税金及附加与企税', '生成老板 30 秒可读摘要（不堆会计科目代码）'],
      cardTitle: '示范月度经营摘要（不含科目代码）',
      rows: [
        { label: '本月营业收入', value: '¥150,000.00' },
        { label: '业务成本与运营人力', value: '¥100,200.00（占营收 66.8%）' },
        { label: '税费（不含增值税）', value: '¥3,000.00（占营收 2.0%）' },
        { label: '本月税后净利润', value: '¥46,800.00（净利率 31.2%）', highlight: true },
      ],
      note: '平时您不需要自己看科目余额表，工作台首页的动态桑基图和「老板简报」会随真账实时更新。',
    }
  }

  if (taskId === 'payroll') {
    return {
      userText: '发送了 4 人示范工资表（含社保与个税测算）',
      doneSummary: '已完成 4 人薪酬社保与个税核对（1.2s）',
      steps: ['校验 4 名员工应发工资合计 ¥44,000.00', '核对个人社保公积金代扣 ¥6,160.00', '按累计预扣法测算本期代扣个税 ¥408.00 与实发总额'],
      cardTitle: '4 人示范工资表核对结果',
      rows: [
        { label: '应发工资总额（4 人）', value: '¥44,000.00' },
        { label: '个人社保与公积金代扣', value: '¥6,160.00' },
        { label: '本期预计代扣个税', value: '¥408.00' },
        { label: '网银实际应发合计', value: '¥37,432.00', highlight: true },
      ],
      note: '发薪后次月 15 日前需在「自然人电子税务局（扣缴端）」申报个税；报完把截图发我就自动消警。',
    }
  }

  // taskId === 'missing'
  return {
    userText: '查看这笔 ¥3,500 示范待核对公户支出',
    doneSummary: '已完成流水与发票池交叉核对（1.1s）',
    steps: ['扫描对公银行回单：向个人账户转出 ¥3,500.00', '交叉检索受票池：暂未匹配到对应发票', '比对 ¥1,000 个人按次免票口径，标记为待老板确认用途'],
    cardTitle: '待确认支出 · 向个人账户转账 ¥3,500.00（缺票）',
    rows: [
      { label: '付款金额', value: '¥3,500.00（对公转个人）', highlight: true },
      { label: '当前状态', value: '未匹配到合规发票，暂挂待确认' },
      { label: '无票限额口径', value: '超 ¥1,000 须取得合规发票方可在企税前扣除' },
    ],
    note: `请您点击下方用途，看我如何匹配合规入账与补票方案。提示：${NON_INVOICE_RULE_TEXT}`,
    needsChoice: true,
  }
}

const MISSING_CHOICES = [
  {
    id: 'outsource',
    label: '外包设计服务费（通知对方代开普票）',
    guidance: '已匹配方案：先按外包劳务暂记并标记「待补自然人代开普票」；对方在电子税务局 App 代开普票后上传即可合规税前扣除（若无票则汇算清缴时可能调增应纳税所得额，按小微 5% 测算多交企税约 ¥175）。',
  },
  {
    id: 'reimburse',
    label: '员工垫付差旅/办公报销',
    guidance: '已匹配方案：需补齐对应行程单/电子发票并附报销审批说明，入账冲销员工报销款；注意对方为企业时无论金额大小均须取得发票。',
  },
  {
    id: 'loan',
    label: '股东临时借款（非经营支出）',
    guidance: '已匹配方案：挂入「其他应收款—股东往来」，不计入当期成本费用；提醒：股东借款跨年度未归还且未用于公司经营，可能触发 20% 分红个税风险，请留意归还时限。',
  },
] as const

export function createOnboardingPracticeModal({
  jsx,
  useState,
  useEffect = noopEffect,
}: {
  jsx: JsxFn
  useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
  useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
}) {
  return function OnboardingPracticeModal({
    open,
    practice,
    onClose,
    onCompleteTask,
    onOpenSankeySample,
    onTriggerRealAction,
  }: {
    open: boolean
    practice: OnboardingPracticeState | undefined
    onClose: () => void
    onCompleteTask: (taskId: PracticeTaskId) => void
    onOpenSankeySample: () => void
    onTriggerRealAction: (action: { readonly intent: 'pick-files' | 'send-prompt'; readonly label: string; readonly prompt?: string }) => void
  }) {
    const [activeTaskId, setActiveTaskId] = useState('invoice' as DailyPracticeTaskId)
    const [runByTask, setRunByTask] = useState({} as Partial<Record<DailyPracticeTaskId, DemoRunResult>>)
    const [thinkingTask, setThinkingTask] = useState(null as DailyPracticeTaskId | null)
    const [vatInput, setVatInput] = useState('')
    const [missingChoice, setMissingChoice] = useState(null as string | null)
    const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)

    useEffect(() => {
      if (!open) {
        setCloseConfirmOpen(false)
        setThinkingTask(null)
      }
    }, [open])

    useEffect(() => {
      if (!open || typeof window === 'undefined') return undefined
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          if (closeConfirmOpen) setCloseConfirmOpen(false)
          else onClose()
        }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [open, closeConfirmOpen, onClose])

    if (!open) return null

    const completedSet = new Set<PracticeTaskId>(practice?.completedIds ?? [])
    const dailyDoneCount = DAILY_PRACTICE_TASKS.filter(t => completedSet.has(t.id)).length
    const totalDoneCount = completedSet.size
    const sankeyDone = completedSet.has('sankey')
    const allDailyDone = dailyDoneCount === DAILY_PRACTICE_TASKS.length

    const activeTask = DAILY_PRACTICE_TASKS.find(t => t.id === activeTaskId) ?? DAILY_PRACTICE_TASKS[0]!
    const activeRun = runByTask[activeTask.id]
    const isTaskCompleted = completedSet.has(activeTask.id)
    const nextIncomplete = DAILY_PRACTICE_TASKS.find(t => !completedSet.has(t.id) && t.id !== activeTask.id)
      ?? DAILY_PRACTICE_TASKS.find(t => !completedSet.has(t.id))

    const runDemo = (taskId: DailyPracticeTaskId, variant: string) => {
      const output = buildDemoOutput(taskId, variant)
      if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        setThinkingTask(taskId)
        window.setTimeout(() => {
          setThinkingTask(prev => (prev === taskId ? null : prev))
          setRunByTask(prev => ({ ...prev, [taskId]: output }))
        }, 320)
      } else {
        setThinkingTask(null)
        setRunByTask(prev => ({ ...prev, [taskId]: output }))
      }
    }

    const requestClose = () => {
      if (allDailyDone) {
        onClose()
      } else {
        setCloseConfirmOpen(true)
      }
    }

    const pillBtnBase = {
      borderRadius: 999,
      minHeight: 36,
      padding: '0 15px',
      font: 'inherit',
      fontSize: 12.5,
      fontWeight: 650,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      cursor: 'pointer',
    } as const

    const lockedPillStyle = {
      ...pillBtnBase,
      border: '1px solid #DCE0D9',
      background: '#EDF0EC',
      color: '#90978D',
      cursor: 'default',
    } as const

    const quickPills = () => {
      const items: unknown[] = []
      if (activeTask.id === 'invoice') {
        items.push(
          jsx('button', {
            type: 'button',
            'data-qianlai-practice-demo': 'invoice-office',
            onClick: () => runDemo('invoice', 'office'),
            style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
            children: '发一张示范办公采购发票',
          }, 'q-office'),
          jsx('button', {
            type: 'button',
            'data-qianlai-practice-demo': 'invoice-travel',
            onClick: () => runDemo('invoice', 'travel'),
            style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
            children: '发一张示范差旅餐饮发票',
          }, 'q-travel'),
        )
      } else if (activeTask.id === 'vat') {
        items.push(
          jsx('button', {
            type: 'button',
            'data-qianlai-practice-demo': 'vat-268k',
            onClick: () => runDemo('vat', '268000'),
            style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
            children: '用示范数据测算（¥26.8万）',
          }, 'q-268k'),
          jsx('button', {
            type: 'button',
            'data-qianlai-practice-demo': 'vat-345k',
            onClick: () => runDemo('vat', '345000'),
            style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
            children: '试试超过 30 万要交多少（¥34.5万）',
          }, 'q-345k'),
        )
      } else if (activeTask.id === 'report') {
        items.push(
          jsx('button', {
            type: 'button',
            'data-qianlai-practice-demo': 'report-sample',
            onClick: () => runDemo('report', 'sample'),
            style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
            children: '用示范账期流水生成收支摘要',
          }, 'q-report'),
        )
      } else if (activeTask.id === 'payroll') {
        items.push(
          jsx('button', {
            type: 'button',
            'data-qianlai-practice-demo': 'payroll-4',
            onClick: () => runDemo('payroll', '4-staff'),
            style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
            children: '发送 4 人示范工资表',
          }, 'q-payroll'),
        )
      } else if (activeTask.id === 'missing') {
        items.push(
          jsx('button', {
            type: 'button',
            'data-qianlai-practice-demo': 'missing-3500',
            onClick: () => runDemo('missing', '3500'),
            style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
            children: '查看 ¥3,500 示范待核对账',
          }, 'q-missing'),
        )
      }

      // 真实通道：直连本机 39 个真实工具（绝非纯静态假页面）
      items.push(
        jsx('button', {
          type: 'button',
          'data-qianlai-practice-real': activeTask.id,
          onClick: () => {
            onClose()
            onTriggerRealAction({
              intent: activeTask.realActionKind,
              label: activeTask.realActionLabel,
              ...(activeTask.realPrompt ? { prompt: activeTask.realPrompt } : {}),
            })
          },
          style: {
            ...pillBtnBase,
            border: `1px solid ${V11.greenBorder}`,
            background: '#EEF7E9',
            color: '#2D5E1E',
          },
          children: `${activeTask.realActionLabel} ›`,
        }, 'q-real'),
      )

      return items
    }

    return jsx('div', {
      role: 'dialog',
      'aria-modal': true,
      'aria-label': '新手演练 · 5 个日常财税小任务',
      'data-qianlai-practice-modal': 'true',
      onClick: (ev: { target: unknown; currentTarget: unknown }) => {
        if (ev.target === ev.currentTarget) requestClose()
      },
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 1210,
        background: 'rgba(20, 26, 20, 0.44)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '18px 16px',
        boxSizing: 'border-box',
      },
      children: jsx('div', {
        style: {
          position: 'relative',
          width: 'min(960px, calc(100vw - 32px))',
          height: 'min(660px, calc(100vh - 32px))',
          background: '#F3F5F7',
          border: `1px solid ${V11.line}`,
          borderRadius: 24,
          boxShadow: '0 24px 64px rgba(18, 26, 18, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: V11.ink,
          fontSize: 13.5,
        },
        children: [
          // 极简顶栏（单退出入口；全部 5 项完成后显示完成主按钮）
          jsx('header', {
            style: {
              padding: '12px 18px',
              background: V11.white,
              borderBottom: `1px solid ${V11.line}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexShrink: 0,
            },
            children: [
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
                children: [
                  jsx('strong', { style: { fontSize: 15, fontWeight: 800, color: V11.ink }, children: `张姐 · ${activeTask.title}` }),
                  jsx('span', { className: 'ql-num', style: v11BadgeStyle('done'), children: `新手演练 ${totalDoneCount}/6` }),
                ],
              }),
              jsx('div', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 8 },
                children: [
                  allDailyDone ? jsx('button', {
                    type: 'button',
                    'data-qianlai-practice-finish': 'true',
                    onClick: onClose,
                    style: { ...V11_PRIMARY_BUTTON, ...pillBtnBase, background: V11.green, color: V11.ink },
                    children: '完成体验，回工作台',
                  }) : null,
                  jsx('button', {
                    type: 'button',
                    'aria-label': '关闭新手演练',
                    'data-qianlai-practice-close': 'true',
                    onClick: requestClose,
                    style: {
                      ...V11_GHOST_BUTTON,
                      borderRadius: 999,
                      width: 32,
                      height: 32,
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 16,
                      lineHeight: 1,
                    },
                    children: '×',
                  }),
                ],
              }),
            ],
          }),

          // 左右双栏主体
          jsx('div', {
            style: {
              flex: '1 1 auto',
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: 'minmax(220px, 260px) 1fr',
              overflow: 'hidden',
            },
            children: [
              // 左侧 5 项目录 + 资金流向图快捷项
              jsx('aside', {
                style: {
                  background: V11.white,
                  borderRight: `1px solid ${V11.line}`,
                  padding: '14px 12px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                },
                children: [
                  jsx('div', {
                    style: { padding: '8px 10px', borderRadius: 12, background: '#F7FAF5', border: `1px solid ${V11.greenBorder}`, display: 'grid', gap: 6 },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, color: V11.ink },
                        children: [
                          jsx('span', { children: '5 项日常财税小任务' }),
                          jsx('span', { className: 'ql-num', style: { color: '#2D5E1E' }, children: `${dailyDoneCount} / 5` }),
                        ],
                      }),
                      jsx('div', {
                        style: { height: 6, borderRadius: 999, background: '#E5EDE0', overflow: 'hidden' },
                        children: jsx('div', {
                          style: { width: `${Math.round((dailyDoneCount / 5) * 100)}%`, height: '100%', background: V11.greenDeep, borderRadius: 999 },
                        }),
                      }),
                    ],
                  }),
                  ...DAILY_PRACTICE_TASKS.map((t, idx) => {
                    const done = completedSet.has(t.id)
                    const active = activeTask.id === t.id
                    return jsx('button', {
                      type: 'button',
                      'data-qianlai-practice-nav': t.id,
                      onClick: () => setActiveTaskId(t.id),
                      style: {
                        textAlign: 'left',
                        width: '100%',
                        padding: '9px 10px',
                        borderRadius: 12,
                        border: active ? `1.5px solid ${V11.greenDeep}` : `1px solid ${V11.lineSoft}`,
                        background: active ? '#F4FBE9' : V11.white,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        font: 'inherit',
                      },
                      children: [
                        jsx('span', {
                          style: {
                            width: 20,
                            height: 20,
                            borderRadius: 999,
                            flexShrink: 0,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 11,
                            fontWeight: 750,
                            background: done ? '#E7F6DF' : '#F1F3F0',
                            color: done ? '#1D6B36' : V11.muted,
                          },
                          children: done ? '✓' : String(idx + 1),
                        }),
                        jsx('span', {
                          style: { display: 'grid', gap: 2, minWidth: 0 },
                          children: [
                            jsx('strong', { style: { fontSize: 12.5, color: V11.ink, lineHeight: 1.3 }, children: t.title }),
                            jsx('span', { style: { fontSize: 11, color: done ? '#2D5E1E' : V11.muted }, children: done ? '已体验 · 随时可再看' : t.sub }),
                          ],
                        }),
                      ],
                    }, t.id)
                  }),
                  // 第 6 项：资金流向图入口联动
                  jsx('div', {
                    style: { marginTop: 'auto', paddingTop: 8, borderTop: `1px solid ${V11.lineSoft}` },
                    children: jsx('button', {
                      type: 'button',
                      'data-qianlai-practice-open-sankey': 'true',
                      onClick: () => {
                        onClose()
                        onOpenSankeySample()
                      },
                      style: {
                        textAlign: 'left',
                        width: '100%',
                        padding: '9px 10px',
                        borderRadius: 12,
                        border: `1px solid ${V11.greenBorder}`,
                        background: '#F7FAF5',
                        cursor: 'pointer',
                        display: 'grid',
                        gap: 2,
                        font: 'inherit',
                      },
                      children: [
                        jsx('strong', { style: { fontSize: 12.5, color: V11.ink }, children: sankeyDone ? '✓ 公司资金流向图（已体验）' : '公司资金流向图（桑基图）›' }),
                        jsx('span', { style: { fontSize: 11, color: V11.muted }, children: '独立演示沙盘 · 3 秒看清钱怎么流' }),
                      ],
                    }),
                  }),
                ],
              }),

              // 右侧交互演练区
              jsx('div', {
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                  overflow: 'hidden',
                },
                children: [
                  jsx('div', {
                    style: {
                      flex: '1 1 auto',
                      minHeight: 0,
                      overflowY: 'auto',
                      padding: '16px 18px',
                      display: 'grid',
                      gap: 12,
                      alignContent: 'start',
                    },
                    children: [
                      // 张姐开场气泡
                      jsx('div', {
                        style: {
                          padding: '13px 16px',
                          borderRadius: 16,
                          background: V11.white,
                          border: `1px solid ${V11.line}`,
                          fontSize: 14,
                          lineHeight: 1.65,
                          color: '#29332C',
                        },
                        children: activeTask.intro,
                      }),

                      // 示范触发后的对话流
                      activeRun ? jsx('div', {
                        style: { display: 'flex', justifyContent: 'flex-end' },
                        children: jsx('div', {
                          style: {
                            padding: '9px 14px',
                            borderRadius: 14,
                            background: '#0F172A',
                            color: '#FFFFFF',
                            fontSize: 13,
                            fontWeight: 550,
                          },
                          children: activeRun.userText,
                        }),
                      }) : null,

                      // 张姐思考过渡态（柔绿浅底卡 + 进行步骤）
                      thinkingTask === activeTask.id ? jsx('div', {
                        'data-qianlai-practice-thinking': 'true',
                        style: {
                          padding: '12px 15px',
                          borderRadius: 14,
                          background: '#F6FAF4',
                          border: '1px solid rgba(92, 187, 58, 0.24)',
                          display: 'grid',
                          gap: 6,
                          fontSize: 12.5,
                          color: '#2D5E1E',
                        },
                        children: [
                          jsx('strong', { children: '张姐正在按财税规则核验中…' }),
                          jsx('span', { style: { color: V11.muted }, children: '• 正在提取核心字段并校验勾稽关系' }),
                        ],
                      }) : null,

                      // 完成后：折叠思考摘要条 + 结果卡 + 一次性置灰锁态按钮
                      activeRun && thinkingTask !== activeTask.id ? jsx('div', {
                        'data-qianlai-practice-result': activeTask.id,
                        style: {
                          padding: '14px 16px',
                          borderRadius: 16,
                          background: V11.white,
                          border: `1px solid ${V11.line}`,
                          display: 'grid',
                          gap: 10,
                        },
                        children: [
                          jsx('details', {
                            style: {
                              padding: '7px 10px',
                              borderRadius: 10,
                              background: '#F6FAF4',
                              border: '1px solid rgba(92, 187, 58, 0.22)',
                              fontSize: 12,
                              color: '#2D5E1E',
                            },
                            children: [
                              jsx('summary', {
                                style: { cursor: 'pointer', fontWeight: 650 },
                                children: `✓ ${activeRun.doneSummary}`,
                              }),
                              jsx('ul', {
                                style: { margin: '6px 0 0', paddingLeft: 18, color: V11.muted, display: 'grid', gap: 3 },
                                children: activeRun.steps.map((st, idx) => jsx('li', { children: st }, `st-${idx}`)),
                              }),
                            ],
                          }),
                          jsx('strong', { style: { fontSize: 14, color: V11.ink }, children: activeRun.cardTitle }),
                          jsx('div', {
                            style: { display: 'grid', gap: 6 },
                            children: activeRun.rows.map((r, i) => jsx('div', {
                              style: {
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 10,
                                padding: '7px 10px',
                                borderRadius: 9,
                                background: r.highlight ? '#F5FCEB' : '#FAFBF9',
                                border: `1px solid ${r.highlight ? V11.greenBorder : V11.lineSoft}`,
                                fontSize: 12.5,
                              },
                              children: [
                                jsx('span', { style: { color: V11.muted }, children: r.label }),
                                jsx('strong', { className: 'ql-num', style: { color: r.highlight ? '#2D5E1E' : V11.ink }, children: r.value }),
                              ],
                            }, `row-${i}`)),
                          }),
                          jsx('p', { style: { margin: 0, fontSize: 12.5, color: V11.body, lineHeight: 1.6 }, children: activeRun.note }),

                          // 第 5 项专用：用途选择按钮组（点选后整组锁灰并标出已选项 + 自动标记体验完成）
                          activeRun.needsChoice ? jsx('div', {
                            style: { display: 'grid', gap: 8 },
                            children: [
                              jsx('div', {
                                style: { display: 'flex', flexWrap: 'wrap', gap: 8 },
                                children: MISSING_CHOICES.map(ch => {
                                  const picked = missingChoice === ch.id
                                  const locked = missingChoice !== null
                                  return jsx('button', {
                                    type: 'button',
                                    'data-qianlai-missing-choice': ch.id,
                                    disabled: locked,
                                    onClick: () => {
                                      setMissingChoice(ch.id)
                                      onCompleteTask('missing')
                                    },
                                    style: locked
                                      ? (picked
                                          ? { ...pillBtnBase, border: `1px solid ${V11.greenBorder}`, background: '#EEF7E9', color: '#2D5E1E', cursor: 'default' }
                                          : lockedPillStyle)
                                      : { ...V11_GHOST_BUTTON, ...pillBtnBase },
                                    children: picked ? `✓ ${ch.label}` : ch.label,
                                  }, ch.id)
                                }),
                              }),
                              missingChoice ? jsx('div', {
                                style: { padding: '9px 12px', borderRadius: 11, background: '#F6FAF4', border: `1px solid ${V11.greenBorder}`, fontSize: 12.5, color: V11.body, lineHeight: 1.55 },
                                children: MISSING_CHOICES.find(c => c.id === missingChoice)?.guidance,
                              }) : null,
                            ],
                          }) : jsx('div', {
                            style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                            children: [
                              jsx('button', {
                                type: 'button',
                                'data-qianlai-practice-confirm': activeTask.id,
                                disabled: isTaskCompleted,
                                onClick: () => onCompleteTask(activeTask.id),
                                style: isTaskCompleted
                                  ? lockedPillStyle
                                  : { ...V11_PRIMARY_BUTTON, ...pillBtnBase, background: V11.green, color: V11.ink },
                                children: isTaskCompleted ? '✓ 已体验' : '确认明白，标记已体验',
                              }),
                              isTaskCompleted && nextIncomplete ? jsx('button', {
                                type: 'button',
                                'data-qianlai-practice-next': nextIncomplete.id,
                                onClick: () => setActiveTaskId(nextIncomplete.id),
                                style: { ...pillBtnBase, border: `1px solid ${V11.ink}`, background: V11.ink, color: V11.white },
                                children: `继续体验下一项（${nextIncomplete.title}）`,
                              }) : null,
                            ],
                          }),
                        ],
                      }) : null,
                    ],
                  }),

                  // 底部快捷示例胶囊 + 第 2 项自定义金额输入框
                  jsx('div', {
                    style: {
                      padding: '12px 18px 14px',
                      background: V11.white,
                      borderTop: `1px solid ${V11.line}`,
                      display: 'grid',
                      gap: 9,
                      flexShrink: 0,
                    },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', flexWrap: 'wrap', gap: 7 },
                        children: quickPills(),
                      }),
                      activeTask.id === 'vat' ? jsx('div', {
                        style: { display: 'flex', alignItems: 'center', gap: 8 },
                        children: [
                          jsx('input', {
                            type: 'text',
                            'data-qianlai-practice-vat-input': 'true',
                            value: vatInput,
                            placeholder: '也可直接输入季度销售额测算，如：30万 或 38.5万',
                            onChange: (ev: { target: { value: string } }) => setVatInput(ev.target.value),
                            onKeyDown: (ev: { key: string }) => {
                              if (ev.key === 'Enter' && vatInput.trim()) {
                                runDemo('vat', vatInput.trim())
                                setVatInput('')
                              }
                            },
                            style: {
                              flex: '1 1 auto',
                              minWidth: 0,
                              height: 36,
                              borderRadius: 999,
                              border: `1px solid ${V11.line}`,
                              padding: '0 14px',
                              font: 'inherit',
                              fontSize: 12.5,
                              color: V11.ink,
                              background: '#FAFBF9',
                            },
                          }),
                          jsx('button', {
                            type: 'button',
                            'data-qianlai-practice-vat-submit': 'true',
                            onClick: () => {
                              if (!vatInput.trim()) return
                              runDemo('vat', vatInput.trim())
                              setVatInput('')
                            },
                            style: { ...pillBtnBase, border: 'none', background: '#0F172A', color: '#FFFFFF', padding: '0 16px' },
                            children: '测算',
                          }),
                        ],
                      }) : null,
                    ],
                  }),
                ],
              }),
            ],
          }),

          // 当场关闭衔接轻弹窗（居中白卡，不在工作台主页漂黑条）
          closeConfirmOpen ? jsx('div', {
            'data-qianlai-practice-close-confirm': 'true',
            style: {
              position: 'absolute',
              inset: 0,
              background: 'rgba(20, 26, 20, 0.34)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 18,
              zIndex: 10,
            },
            children: jsx('div', {
              style: {
                width: 'min(420px, 100%)',
                background: V11.white,
                borderRadius: 20,
                padding: '22px 22px 18px',
                border: `1px solid ${V11.line}`,
                boxShadow: '0 18px 46px rgba(18, 26, 18, 0.22)',
                display: 'grid',
                gap: 12,
              },
              children: [
                jsx('strong', { style: { fontSize: 15.5, color: V11.ink }, children: '先收进工作台顶栏，随时继续体验？' }),
                jsx('p', {
                  style: { margin: 0, fontSize: 13, color: V11.muted, lineHeight: 1.6 },
                  children: `当前已完成 ${dailyDoneCount} / 5 项日常演练（总进度 ${totalDoneCount} / 6）。进度已保存，您随时可以从工作台右上角「新手演练」回来继续，完全不影响正常记账。`,
                }),
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
                  children: [
                    jsx('button', {
                      type: 'button',
                      onClick: () => setCloseConfirmOpen(false),
                      style: { ...V11_PRIMARY_BUTTON, ...pillBtnBase, background: V11.green, color: V11.ink },
                      children: '继续体验',
                    }),
                    jsx('button', {
                      type: 'button',
                      'data-qianlai-practice-confirm-tuck': 'true',
                      onClick: () => {
                        setCloseConfirmOpen(false)
                        onClose()
                      },
                      style: { ...V11_GHOST_BUTTON, ...pillBtnBase },
                      children: '先收进工作台',
                    }),
                  ],
                }),
              ],
            }),
          }) : null,
        ],
      }),
    })
  }
}
