/**
 * 钱来张姐 · 建档后左对话分步新手引导卡（严格遵循「左做右看 + 每步可跳过 + V1.1 规范」）。
 *
 * 流程：
 * - 步骤 1 / 2：先 3 秒体验公司资金流向图（示例 3 秒体验 / 左对话内口述+Tab 填示例+传截图试试 → 右侧实时出图 / 跳过这一步）
 * - 步骤 2 / 2：体验 5 项日常财税业务（左对话一键点选示范 / 完成或跳过直接进入正式记账）
 *
 * 退场机制：
 * - 任意时刻点击「跳过新手引导」或「跳过，直接正式记账」持久化落盘，不再弹出打扰；
 * - 正式账本一旦入账第一笔真实凭证，或 6 项全部完成，自动退场（右侧顶栏「新手演练」始终保底可找回）。
 */
import { parseQuickProseTrial } from '../src/sankey-trial.js'
import {
  V11,
  V11_GHOST_BUTTON,
  V11_INSET_PANEL,
  V11_PRIMARY_BUTTON,
  V11_SOFT_GREEN_BUTTON,
  V11_SURFACE_CARD,
  v11BadgeStyle,
} from './brand-v11.js'
import { DAILY_PRACTICE_LAUNCH_TASKS } from './onboarding-practice-launcher.js'
import type {
  DailyPracticeTaskId,
  JsxFn,
  OnboardingPracticeState,
  SankeyTrialDraft,
  SankeyTrialParseResult,
} from './rpc-contracts.js'

const noopEffect = (): void => {}
const fallbackRef = <T>(initial: T): { current: T } => ({ current: initial })

export const GUIDE_PROSE_PRESETS: readonly string[] = [
  '收入 18 万，房租 1.2 万，工资 6 万',
  '技术开发收入 26 万，外包成本 5 万，工资 8.5 万，房租 1.5 万，差旅 3200',
  '产品销售收入 32 万，货品采购成本 14 万，工资 7 万，推广费 2.5 万，房租 1.8 万',
]

const DAILY_SHORT_LABELS: Readonly<Record<DailyPracticeTaskId, string>> = {
  invoice: '发票识别',
  vat: '30万免税线',
  report: '月度报表',
  payroll: '工资个税',
  missing: '缺票入账',
}

function readBrowserFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      const comma = text.indexOf(',')
      resolve(comma >= 0 ? text.slice(comma + 1) : text)
    }
    reader.onerror = () => reject(reader.error ?? new Error('文件读取失败'))
    reader.readAsDataURL(file)
  })
}

export function createOnboardingGuideCard({
  jsx,
  useState,
  useEffect = noopEffect,
  useRef = fallbackRef,
}: {
  jsx: JsxFn
  useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
  useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  useRef?: <T>(initial: T) => { current: T }
}) {
  return function OnboardingGuideCard({
    practice,
    onTrySankeySample,
    onLaunchSankeyDraft,
    onRunSankeyTrial,
    onSkipSankey,
    onPickDailyTask,
    onDismissGuide,
  }: {
    practice: OnboardingPracticeState
    onTrySankeySample: () => void
    onLaunchSankeyDraft: (draft: SankeyTrialDraft) => void
    onRunSankeyTrial?: (payload: Record<string, unknown>) => Promise<({ readonly accepted: true } & SankeyTrialParseResult) | { readonly accepted: false; readonly message?: string }>
    onSkipSankey: () => void
    onPickDailyTask: (task: { readonly id: DailyPracticeTaskId; readonly title: string; readonly demoPrompt: string }) => void
    onDismissGuide: () => void
  }) {
    const [proseOpen, setProseOpen] = useState(false)
    const [proseInput, setProseInput] = useState('')
    const [parsing, setParsing] = useState(false)
    const [notice, setNotice] = useState('')
    const inputRef = useRef<HTMLInputElement | null>(null)
    const fileInputRef = useRef<HTMLInputElement | null>(null)

    useEffect(() => {
      if (proseOpen) {
        inputRef.current?.focus?.()
      }
    }, [proseOpen])

    const completedSet = new Set(practice.completedIds)
    const sankeyDone = completedSet.has('sankey')
    const inStep1 = !sankeyDone && !practice.sankeySkipped

    const trimmed = proseInput.trim()
    const matchedPresetIdx = GUIDE_PROSE_PRESETS.indexOf(trimmed)
    const canCyclePreset = trimmed.length === 0 || matchedPresetIdx !== -1
    const fillNextPreset = () => {
      if (parsing) return
      const nextIdx = matchedPresetIdx === -1 ? 0 : (matchedPresetIdx + 1) % GUIDE_PROSE_PRESETS.length
      setProseInput(GUIDE_PROSE_PRESETS[nextIdx]!)
      inputRef.current?.focus?.()
    }

    const handleSubmitProse = async () => {
      if (!trimmed || parsing) return
      setNotice('')
      const quick = parseQuickProseTrial(trimmed)
      if (quick.status === 'ok' && quick.items.length > 0) {
        const draft: SankeyTrialDraft = {
          title: '口述 / 草稿 · 经营试算流向',
          sourceLabel: quick.sourceLabel || '口述收支即时试算（未入正式账本）',
          documentClass: quick.documentClass,
          items: quick.items,
        }
        setProseInput('')
        setProseOpen(false)
        onLaunchSankeyDraft(draft)
        return
      }
      if (onRunSankeyTrial) {
        setParsing(true)
        try {
          const res = await onRunSankeyTrial({ prose: trimmed })
          if (res?.accepted && res.status === 'ok' && res.items?.length) {
            const draft: SankeyTrialDraft = {
              title: '口述 / 草稿 · 经营试算流向',
              sourceLabel: res.sourceLabel || '口述收支即时试算（未入正式账本）',
              documentClass: res.documentClass === 'formal_compliant' ? 'formal_compliant' : 'informal_draft',
              items: res.items,
            }
            setProseInput('')
            setProseOpen(false)
            onLaunchSankeyDraft(draft)
            return
          }
          setNotice((res && 'gentleMessage' in res && res.gentleMessage) || (res && 'message' in res && res.message) || quick.gentleMessage || '没读到明确的收支数字，按 Tab 填一条示例试试？')
        } finally {
          setParsing(false)
        }
        return
      }
      setNotice(quick.gentleMessage || '没读到明确的收支数字，按 Tab 填一条示例试试？')
    }

    const handleFileChange = async (file: File | undefined) => {
      if (!file || parsing) return
      if (file.size > 8 * 1024 * 1024) {
        setNotice('文件超过 8 MB，换一张更轻量的截图或表格试试。')
        return
      }
      if (!onRunSankeyTrial) {
        setNotice('当前暂不支持文件试算，可以直接口述或按 Tab 填入示例试试。')
        return
      }
      setParsing(true)
      setNotice('')
      try {
        const base64 = await readBrowserFileBase64(file)
        const res = await onRunSankeyTrial({
          file: { name: file.name, mimeType: file.type || '', base64 },
        })
        if (res?.accepted && res.status === 'ok' && res.items?.length) {
          const draft: SankeyTrialDraft = {
            title: `${file.name.replace(/\.[^.]+$/, '').slice(0, 18)} · 沙盘试算`,
            sourceLabel: res.sourceLabel || `${file.name} · 沙盘试算（未写入正式账本）`,
            documentClass: res.documentClass === 'formal_compliant' ? 'formal_compliant' : 'informal_draft',
            fileName: file.name,
            items: res.items,
          }
          setProseOpen(false)
          onLaunchSankeyDraft(draft)
        } else {
          setNotice((res && 'gentleMessage' in res && res.gentleMessage) || (res && 'message' in res && res.message) || `「${file.name}」里没看到收支数字，换张账单截图或直接点示例试试。`)
        }
      } catch {
        setNotice('这张文件暂时没读明白，可以直接按 Tab 填入示例试试。')
      } finally {
        setParsing(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
      }
    }

    return jsx('section', {
      role: 'region',
      'aria-label': '建档后新手引导步骤',
      'data-qianlai-onboarding-guide-card': inStep1 ? 'step-1' : 'step-2',
      className: 'ql-drawer-up',
      style: {
        ...V11_SURFACE_CARD,
        width: '100%',
        maxWidth: '100%',
        padding: '14px 16px',
        borderLeft: `3px solid ${V11.greenDeep}`,
        boxShadow: '0 4px 16px rgba(26, 28, 26, 0.05)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        overflow: 'hidden',
      },
      children: [
        // 顶部步骤栏 + 右上角跳过引导（紧凑单行，窄分栏不折行）
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 },
          children: [
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0, overflow: 'hidden' },
              children: [
                jsx('span', {
                  className: 'ql-num',
                  style: { ...v11BadgeStyle('done'), padding: '2px 7px', fontSize: 11.5, flexShrink: 0 },
                  children: inStep1 ? '1 / 2' : '2 / 2',
                }),
                jsx('strong', {
                  style: { fontSize: 14, fontWeight: 700, color: V11.ink, lineHeight: 1.35, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                  children: inStep1 ? '先看公司资金流向图' : '体验 5 项日常财税',
                }),
              ],
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-guide-dismiss': 'true',
              onClick: onDismissGuide,
              style: { ...V11_GHOST_BUTTON, padding: '4px 9px', fontSize: 12, color: V11.muted, flexShrink: 0, whiteSpace: 'nowrap' },
              children: !inStep1 && practice.dailyCompletedCount >= practice.dailyTotalCount ? '完成并开始记账' : '跳过引导',
            }),
          ],
        }),

        // 步骤 1：资金流向图（左对话操作 → 右侧实时出图）
        inStep1 ? jsx('div', {
          className: 'ql-soft-fade',
          style: { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 },
          children: [
            jsx('p', {
              style: { margin: 0, fontSize: 13, color: V11.muted, lineHeight: 1.5 },
              children: '全程在独立沙盘运行、绝不入正式账，点完右侧工作台实时亮起流向图。',
            }),
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
              children: [
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-primary',
                  'data-qianlai-guide-sankey-sample': 'true',
                  onClick: onTrySankeySample,
                  style: { ...V11_PRIMARY_BUTTON, padding: '7px 14px', fontSize: 13 },
                  children: '用示例 3 秒体验',
                }),
                jsx('button', {
                  type: 'button',
                  className: proseOpen ? 'ql-btn-ghost' : 'ql-btn-soft',
                  'data-qianlai-guide-sankey-prose-toggle': 'true',
                  'aria-expanded': proseOpen,
                  onClick: () => {
                    setNotice('')
                    setProseOpen(prev => !prev)
                  },
                  style: proseOpen
                    ? { ...V11_GHOST_BUTTON, padding: '7px 12px', fontSize: 13 }
                    : { ...V11_SOFT_GREEN_BUTTON, padding: '7px 12px', fontSize: 13 },
                  children: proseOpen ? '收起口述' : '口述 / 传截图',
                }),
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  'data-qianlai-guide-skip-sankey': 'true',
                  onClick: onSkipSankey,
                  style: { ...V11_GHOST_BUTTON, padding: '7px 11px', fontSize: 13, marginLeft: 'auto' },
                  children: '下一步 ›',
                }),
              ],
            }),
            proseOpen ? jsx('div', {
              'data-qianlai-guide-prose-box': 'true',
              className: 'ql-drawer-down',
              style: {
                ...V11_INSET_PANEL,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              },
              children: [
                jsx('div', {
                  style: { position: 'relative', display: 'flex', alignItems: 'center', width: '100%', minWidth: 0 },
                  children: [
                    jsx('input', {
                      ref: inputRef,
                      type: 'text',
                      'data-qianlai-guide-prose-input': 'true',
                      value: proseInput,
                      disabled: parsing,
                      placeholder: '随手口述，如：收入 18 万，房租 1.2 万，工资 6 万',
                      onChange: (ev: { target: { value: string } }) => setProseInput(ev.target.value),
                      onKeyDown: (ev: KeyboardEvent) => {
                        if (ev.key === 'Tab' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !parsing && canCyclePreset) {
                          ev.preventDefault()
                          fillNextPreset()
                          return
                        }
                        if (ev.key === 'Enter') {
                          ev.preventDefault()
                          void handleSubmitProse()
                        }
                      },
                      style: {
                        width: '100%',
                        height: 36,
                        padding: canCyclePreset ? '0 84px 0 11px' : '0 11px',
                        borderRadius: 10,
                        border: `1px solid ${V11.line}`,
                        background: V11.white,
                        color: V11.ink,
                        fontSize: 13,
                        outline: 'none',
                        boxSizing: 'border-box',
                      },
                    }),
                    canCyclePreset ? jsx('button', {
                      type: 'button',
                      tabIndex: -1,
                      disabled: parsing,
                      'data-qianlai-guide-tab-fill': 'true',
                      title: matchedPresetIdx === -1 ? '按 Tab 或点击自动填入示例' : '再按 Tab 或点击切换下一条示例',
                      onClick: fillNextPreset,
                      style: {
                        position: 'absolute',
                        right: 6,
                        border: `1px solid ${V11.line}`,
                        borderRadius: 6,
                        background: V11.paper,
                        color: V11.muted,
                        padding: '2px 7px',
                        font: 'inherit',
                        fontSize: 11,
                        fontWeight: 600,
                        lineHeight: 1.4,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      },
                      children: matchedPresetIdx === -1 ? 'Tab 填入' : 'Tab 换一条',
                    }) : null,
                  ],
                }),
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx('div', {
                      style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                      children: [
                        jsx('button', {
                          type: 'button',
                          className: 'ql-btn-primary',
                          'data-qianlai-guide-prose-submit': 'true',
                          disabled: parsing || !trimmed,
                          onClick: () => void handleSubmitProse(),
                          style: { ...V11_PRIMARY_BUTTON, padding: '6px 14px', fontSize: 12.5 },
                          children: parsing ? '解析中…' : '3 秒右侧出图',
                        }),
                        onRunSankeyTrial ? jsx('button', {
                          type: 'button',
                          className: 'ql-btn-ghost',
                          'data-qianlai-guide-file-btn': 'true',
                          disabled: parsing,
                          onClick: () => fileInputRef.current?.click(),
                          style: { ...V11_GHOST_BUTTON, padding: '6px 12px', fontSize: 12.5 },
                          children: '传截图 / 表格',
                        }) : null,
                      ],
                    }),
                    jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: '按 Tab 填示例，Enter 出图' }),
                  ],
                }),
                notice ? jsx('span', { role: 'status', style: { fontSize: 12.5, color: V11.danger }, children: notice }) : null,
                jsx('input', {
                  ref: fileInputRef,
                  type: 'file',
                  accept: 'image/*,.pdf,.xlsx,.xls,.csv,.txt',
                  style: { display: 'none' },
                  onChange: (ev: { target: { files?: FileList | null } }) => {
                    void handleFileChange(ev.target.files?.[0])
                  },
                }),
              ],
            }) : null,
          ],
        }, 'guide-step-1') : jsx('div', {
          // 步骤 2：5 项日常财税业务（短词点选，随时可跳过或回看流向图）
          className: 'ql-brief-slide-next',
          style: { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 },
          children: [
            jsx('p', {
              style: { margin: 0, fontSize: 13, color: V11.muted, lineHeight: 1.5 },
              children: `挑任意一项看张姐示范（已体验 ${practice.dailyCompletedCount}/${practice.dailyTotalCount}），也可以直接跳过开始记账。`,
            }),
            jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', gap: 8 },
              children: DAILY_PRACTICE_LAUNCH_TASKS.map((task, idx) => {
                const done = completedSet.has(task.id)
                const shortName = DAILY_SHORT_LABELS[task.id]
                return jsx('button', {
                  type: 'button',
                  className: done ? 'ql-btn-ghost' : 'ql-btn-soft',
                  'data-qianlai-guide-daily-item': task.id,
                  onClick: () => onPickDailyTask(task),
                  style: done
                    ? { ...V11_GHOST_BUTTON, padding: '7px 12px', fontSize: 13 }
                    : { ...V11_SOFT_GREEN_BUTTON, padding: '7px 12px', fontSize: 13 },
                  children: done ? `✓ ${shortName}` : `${idx + 1}. ${shortName}`,
                }, task.id)
              }),
            }),
            !sankeyDone ? jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-start' },
              children: jsx('button', {
                type: 'button',
                className: 'ql-btn-ghost',
                'data-qianlai-guide-retry-sankey': 'true',
                onClick: onTrySankeySample,
                style: { ...V11_GHOST_BUTTON, padding: '4px 10px', fontSize: 12, color: V11.muted },
                children: '‹ 回看资金流向图示例',
              }),
            }) : null,
          ],
        }, 'guide-step-2'),
      ],
    })
  }
}
