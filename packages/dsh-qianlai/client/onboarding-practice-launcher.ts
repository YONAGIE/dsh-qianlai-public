/**
 * 钱来张姐 · 新手演练轻量左对话投喂面板（非套娃假聊天弹窗）。
 *
 * 设计原则（左对话干活喂嘴边 + 右工作台看进度与变化）：
 * 1. 不在右侧工作台另开第二个假聊天框；点击任意一项日常演练，直接把清晰的指令或文件选择器送进左侧原生对话，
 *    由真实张姐在原对话里带交互卡片完成演示或真账办理，右侧工作台同步亮灯更新；
 * 2. 示范指令明确带 `[新手演练·示范]` 标识，严禁污染正式 SQLite 账本；
 * 3. 全局严禁「玩 / 试玩 / 重玩 / 闯关 / 通关」游戏化词汇；全圆胶囊按钮统一，品牌绿配深炭黑字。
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
const fallbackState = <S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void] => [
  typeof initial === 'function' ? (initial as () => S)() : initial,
  () => {},
]

export interface PracticeLaunchTask {
  readonly id: DailyPracticeTaskId
  readonly title: string
  readonly sub: string
  readonly demoPrompt: string
  readonly realLabel: string
  readonly realIntent: 'pick-files' | 'send-prompt'
  readonly realPrompt?: string
}

export const DAILY_PRACTICE_LAUNCH_TASKS: readonly PracticeLaunchTask[] = [
  {
    id: 'invoice',
    title: '上传发票 · 自动识别',
    sub: '票面核验、归类与自动归档',
    demoPrompt: '【新手演练·示范（不写入正式账本）】请用一张虚构的「¥8,900 办公电脑数电普通发票」在对话里向我演示：你如何核对发票金额税额、归类费用并提示一次性税前扣除。严禁写入正式账本，最后告诉我拖入真票即可正式记账。',
    realLabel: '传真实发票',
    realIntent: 'pick-files',
  },
  {
    id: 'vat',
    title: '增值税测算 · 30 万免税红线',
    sub: '法定 ≤30 万普票免征与超线测算',
    demoPrompt: '【新手演练·示范（不写入正式账本）】请用小规模纳税人季度普票 ¥26.8 万 与 ¥34.5 万 两个示范数字对比算给我看：法定季度 ≤ 30 万（含本数）普票免征、专票不免、接近或达到 30 万高风险预警及超线后预计要交多少增值税和附加税。严禁写入正式账本。',
    realLabel: '查本机真实红线',
    realIntent: 'send-prompt',
    realPrompt: '请调用 moneycome_tax_work(action="filing-brief") 帮我核对本机账本当前征期应报税种与 30 万免征线。',
  },
  {
    id: 'report',
    title: '看懂收支与月度报表',
    sub: '30 秒老板经营摘要与 XLSX 出表',
    demoPrompt: '【新手演练·示范（不写入正式账本）】请用一份「营收 ¥15 万、成本费用 ¥10.02 万、税费（不含增值税）¥3,000、净利 ¥4.68 万」的示范账期，演示你如何用大白话给我做老板经营汇报（不说借贷科目代码）。严禁写入正式账本。',
    realLabel: '传流水/报表',
    realIntent: 'pick-files',
  },
  {
    id: 'payroll',
    title: '工资表核对 · 自动算个税',
    sub: '逐人核对社保扣款、个税与实发',
    demoPrompt: '【新手演练·示范（不写入正式账本）】请用一份「4 人应发 ¥44,000、个人社保公积金 ¥6,160、预计个税 ¥408、实发 ¥37,432」的示范工资表，向我演示你如何核对发薪并提醒次月 15 日前在自然人电子税务局（扣缴端）报个税。严禁写入正式账本。',
    realLabel: '传真实工资表',
    realIntent: 'pick-files',
  },
  {
    id: 'missing',
    title: '缺票账目 · 一键确认入账',
    sub: '对公转个人无票核对与 ¥1,000 口径',
    demoPrompt: '【新手演练·示范（不写入正式账本）】假设对公银行流水里有一笔「向设计师个人转账 ¥3,500 暂无发票」，请演示你如何用选择方案向我确认用途，并讲清「1,000 元以下无需发票仅适用于依法无需办理税务登记的按次纳税个人，对方为企业无论金额大小均须开票」的口径。严禁写入正式账本。',
    realLabel: '传真实回单',
    realIntent: 'pick-files',
  },
]

export function createOnboardingPracticeLauncher({
  jsx,
  useEffect = noopEffect,
  useState = fallbackState,
}: {
  jsx: JsxFn
  useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  useState?: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
}) {
  return function OnboardingPracticeLauncher({
    open,
    practice,
    onClose,
    onCompleteTask,
    onOpenSankeySample,
    onFeedChatAction,
  }: {
    open: boolean
    practice: OnboardingPracticeState | undefined
    onClose: () => void
    onCompleteTask: (taskId: PracticeTaskId) => void
    onOpenSankeySample: () => void
    onFeedChatAction: (action: { readonly intent: 'pick-files' | 'send-prompt'; readonly label: string; readonly prompt?: string }) => boolean | void
  }) {
    const [notice, setNotice] = useState('')
    useEffect(() => {
      if (!open || typeof window === 'undefined') return undefined
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return
        // 顶层存在老板简报 / 报税底稿 / 原生 dialog 弹层时让位，不连坐关闭底层抽屉
        if (typeof document !== 'undefined' && document.querySelector('[data-qianlai-briefing-modal="true"], [data-qianlai-tax-modal="true"], dialog[open]')) {
          return
        }
        onClose()
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [open, onClose])

    if (!open) return null

    const completedSet = new Set<PracticeTaskId>(practice?.completedIds ?? [])
    const completedCount = completedSet.size
    const sankeyDone = completedSet.has('sankey')

    const pillBtn = {
      borderRadius: 999,
      padding: '4px 11px',
      font: 'inherit',
      fontSize: 11.5,
      fontWeight: 650,
      cursor: 'pointer',
      whiteSpace: 'nowrap' as const,
    }

    return jsx('section', {
      'aria-label': '新手演练快捷清单',
      'data-qianlai-practice-launcher': 'true',
      style: {
        border: `1px solid ${V11.greenBorder}`,
        borderRadius: 16,
        padding: '13px 15px',
        background: V11.white,
        boxShadow: '0 10px 28px rgba(26, 28, 26, 0.08)',
        display: 'grid',
        gap: 10,
        flexShrink: 0,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
          children: [
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('strong', { style: { fontSize: 13.5, fontWeight: 800, color: V11.ink }, children: '新手演练 · 点一下交由左对话张姐带您走一遍' }),
                jsx('span', { className: 'ql-num', style: v11BadgeStyle(completedCount >= 6 ? 'done' : 'blue'), children: `${completedCount} / 6` }),
              ],
            }),
            jsx('button', {
              type: 'button',
              'aria-label': '收起新手演练清单',
              'data-qianlai-practice-close': 'true',
              onClick: onClose,
              style: { ...V11_GHOST_BUTTON, ...pillBtn, padding: '3px 10px' },
              children: '收起',
            }),
          ],
        }),
        jsx('p', {
          style: { margin: 0, fontSize: 12, color: V11.muted, lineHeight: 1.5 },
          children: '选任意一项直接发进左侧对话体验（示范数据绝不写入正式账本），或在对话里办完对应的真账业务自动点亮；右侧工作台实时同步变化。',
        }),
        notice ? jsx('div', {
          role: 'status',
          style: {
            padding: '7px 10px',
            borderRadius: 10,
            background: '#FFF8F3',
            border: `1px solid ${V11.coralBorder}`,
            fontSize: 12,
            color: V11.coralDeep,
          },
          children: notice,
        }) : null,
        jsx('div', {
          style: { display: 'grid', gap: 7 },
          children: [
            // 第 1 项：公司资金流向图（右侧独立演示沙盘）
            jsx('div', {
              'data-qianlai-practice-row': 'sankey',
              style: {
                padding: '9px 11px',
                borderRadius: 12,
                background: sankeyDone ? '#F6FAF3' : '#FAFBF9',
                border: `1px solid ${sankeyDone ? V11.greenBorder : V11.lineSoft}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 180px' },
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
                        background: sankeyDone ? '#E7F6DF' : '#ECEFE9',
                        color: sankeyDone ? '#1D6B36' : V11.muted,
                      },
                      children: sankeyDone ? '✓' : '1',
                    }),
                    jsx('div', {
                      style: { display: 'grid', gap: 1, minWidth: 0 },
                      children: [
                        jsx('strong', { style: { fontSize: 12.5, color: V11.ink }, children: '生成第一张公司资金流向图（桑基图）' }),
                        jsx('span', { style: { fontSize: 11.5, color: sankeyDone ? '#2D5E1E' : V11.muted }, children: sankeyDone ? '已体验 · 右侧随时可看真账或沙盘' : '3 秒看清钱从哪来、流去哪、净利剩多少' }),
                      ],
                    }),
                  ],
                }),
                jsx('button', {
                  type: 'button',
                  'data-qianlai-practice-open-sankey': 'true',
                  onClick: () => {
                    onCompleteTask('sankey')
                    onClose()
                    onOpenSankeySample()
                  },
                  style: sankeyDone
                    ? { ...V11_GHOST_BUTTON, ...pillBtn }
                    : { ...V11_PRIMARY_BUTTON, ...pillBtn, background: V11.green, color: V11.ink },
                  children: sankeyDone ? '再次体验' : '右侧看流向图 ›',
                }),
              ],
            }, 'sankey'),

            // 其余 5 项日常业务：直接喂进左侧原生对话（示范演示 / 真材料直办双通道）
            ...DAILY_PRACTICE_LAUNCH_TASKS.map((task, idx) => {
              const done = completedSet.has(task.id)
              return jsx('div', {
                'data-qianlai-practice-row': task.id,
                style: {
                  padding: '9px 11px',
                  borderRadius: 12,
                  background: done ? '#F6FAF3' : '#FAFBF9',
                  border: `1px solid ${done ? V11.greenBorder : V11.lineSoft}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                },
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 180px' },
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
                          background: done ? '#E7F6DF' : '#ECEFE9',
                          color: done ? '#1D6B36' : V11.muted,
                        },
                        children: done ? '✓' : String(idx + 2),
                      }),
                      jsx('div', {
                        style: { display: 'grid', gap: 1, minWidth: 0 },
                        children: [
                          jsx('strong', { style: { fontSize: 12.5, color: V11.ink }, children: task.title }),
                          jsx('span', { style: { fontSize: 11.5, color: done ? '#2D5E1E' : V11.muted }, children: done ? '已体验 · 随时可再看或直接丢真材料' : task.sub }),
                        ],
                      }),
                    ],
                  }),
                  jsx('div', {
                    style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 },
                    children: [
                      jsx('button', {
                        type: 'button',
                        'data-qianlai-practice-feed-demo': task.id,
                        onClick: () => {
                          setNotice('')
                          const ok = onFeedChatAction({
                            intent: 'send-prompt',
                            label: `演练：${task.title}`,
                            prompt: task.demoPrompt,
                          })
                          if (ok === false) {
                            setNotice('左侧对话当前正忙或暂不可发送，请等本轮完成后再试。')
                            return
                          }
                          onCompleteTask(task.id)
                          onClose()
                        },
                        style: done
                          ? { ...V11_GHOST_BUTTON, ...pillBtn }
                          : { ...V11_PRIMARY_BUTTON, ...pillBtn, background: V11.green, color: V11.ink },
                        children: done ? '再演练一次' : '在对话里演练 ›',
                      }),
                      jsx('button', {
                        type: 'button',
                        'data-qianlai-practice-feed-real': task.id,
                        onClick: () => {
                          setNotice('')
                          const ok = onFeedChatAction({
                            intent: task.realIntent,
                            label: task.realLabel,
                            ...(task.realPrompt ? { prompt: task.realPrompt } : {}),
                          })
                          if (ok === false) {
                            setNotice('当前无法直接打开文件选择器，您可直接把文件拖入左侧对话框或点输入框旁的 + 号上传。')
                            return
                          }
                          if (task.id === 'vat' && task.realIntent === 'send-prompt') {
                            onCompleteTask('vat')
                          }
                          onClose()
                        },
                        style: { ...V11_GHOST_BUTTON, ...pillBtn, borderColor: V11.greenBorder, color: '#2D5E1E', background: '#F6FAF3' },
                        children: task.realLabel,
                      }),
                    ],
                  }),
                ],
              }, task.id)
            }),
          ],
        }),
      ],
    })
  }
}
