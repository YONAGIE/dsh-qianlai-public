import {
  formatCurrency,
  formatMoney,
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_PRIMARY_BUTTON,
  V11_SOFT_GREEN_BUTTON,
  v11BadgeStyle,
  v11DotColor,
  type QlIconName,
  type V11BadgeTone,
} from './brand-v11.js'
import type {
  PracticeTaskId,
  TaxFilingActionItem,
  TaxFilingBrief,
  WorkBriefingResult,
  WorkBriefingScope,
} from './rpc-contracts.js'
import { createOnboardingPracticeLauncher } from './onboarding-practice-launcher.js'
import { downloadBase64File } from './shared/utils.js'
import { createTaxFilingModal } from './tax-filing-modal.js'
import { createWorkBriefingModal } from './work-briefing-modal.js'
import { createWorkbenchSankeyComponent } from './workbench-sankey.js'

const noopEffect = (_effect: () => void | (() => void), _deps?: readonly unknown[]): void => {}
const fallbackRef = <T>(initial: T): { current: T } => ({ current: initial })

const WORKBENCH_SUBPAGE_TITLES = {
  home: '张姐工作台',
  progress: '本月进度与核对',
  funds: '资金与银行户',
  reports: '报表与报税成果',
  archive: '原件档案夹',
  profile: '企业档案',
}

function downloadBase64Workbook(file) {
  downloadBase64File(file.base64, file.fileName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}

export function workbenchTabLabel(state) {
  if (!state?.snapshot?.ready) return '企业建档'
  const subpage = state.subpage || 'home'
  if (subpage === 'home' || !Object.hasOwn(WORKBENCH_SUBPAGE_TITLES, subpage)) return '张姐工作台'
  return '张姐工作台 · ' + WORKBENCH_SUBPAGE_TITLES[subpage]
}

export function createWorkbenchPanelComponents({
  jsx,
  useState,
  useEffect = noopEffect,
  useRef = fallbackRef,
  workbenchClient,
  onStartTaxFilingCheck = undefined as ((sessionId: string, target: { province: string; city: string; companyName: string }) => Promise<void> | void) | undefined,
}) {
  const muted = 'var(--dsw-alias-label-secondary, #5F665D)'
  const primary = 'var(--dsw-alias-label-primary, #1A1C1A)'
  const border = `1px solid ${V11.line}`
  const surface = 'var(--dsw-alias-fill-primary, #FFFFFF)'
  const WorkbenchSankeyCard = createWorkbenchSankeyComponent({ jsx, useState, useEffect, useRef })
  const WorkBriefingModal = createWorkBriefingModal({ jsx, useState, useEffect })
  const OnboardingPracticeLauncher = createOnboardingPracticeLauncher({ jsx, useEffect, useState })
  const TaxFilingModal = createTaxFilingModal({ jsx, useEffect })

  const pillButton = (active = false) => ({
    font: 'inherit',
    fontSize: 12,
    fontWeight: active ? 650 : 500,
    padding: '4px 11px',
    borderRadius: 999,
    border: active ? `1px solid ${V11.green}` : border,
    background: active ? V11.green : surface,
    color: active ? V11.ink : primary,
    cursor: 'pointer',
    fontVariantNumeric: 'tabular-nums',
    transition: 'background 140ms ease, border-color 140ms ease',
  })

  const badge = (tone: V11BadgeTone, text: string) => jsx('span', {
    style: v11BadgeStyle(tone),
    children: [
      tone !== 'neutral' ? jsx('span', {
        'aria-hidden': true,
        style: { width: 6, height: 6, borderRadius: '50%', background: v11DotColor(tone), flexShrink: 0 },
      }) : null,
      text,
    ],
  })

  const menuVisual = (key: string, tone: string): { icon: QlIconName; iconTone: 'green' | 'blue' | 'coral' | 'purple' | 'neutral'; badgeTone: V11BadgeTone } => {
    if (key === 'progress') return { icon: 'progress', iconTone: tone === 'attention' ? 'coral' : 'green', badgeTone: tone === 'attention' ? 'attention' : tone === 'done' ? 'done' : 'neutral' }
    if (key === 'funds') return { icon: 'wallet', iconTone: tone === 'attention' ? 'coral' : 'blue', badgeTone: tone === 'attention' ? 'attention' : 'blue' }
    if (key === 'reports') return { icon: 'report', iconTone: tone === 'attention' ? 'coral' : 'purple', badgeTone: tone === 'attention' ? 'attention' : tone === 'done' ? 'purple' : 'neutral' }
    return { icon: 'folder', iconTone: 'neutral', badgeTone: 'neutral' }
  }

  function SubpageHeader({ sessionId, title, periodLabel }) {
    return jsx('header', {
      style: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        paddingBottom: 12,
        marginBottom: 4,
        borderBottom: border,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
          children: [
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              'data-qianlai-back-home': true,
              onClick: () => workbenchClient.setSubpage(sessionId, 'home'),
              style: { ...V11_GHOST_BUTTON, padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 },
              children: [qlIcon(jsx, 'back', 14), '返回工作台'],
            }),
            jsx('h2', {
              style: { margin: 0, fontSize: 15, fontWeight: 700, color: primary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              children: title,
            }),
          ],
        }),
        periodLabel ? jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle('neutral'), flexShrink: 0 }, children: periodLabel }) : null,
      ],
    })
  }

  function HomeView({
    sessionId,
    snapshot,
    loading,
    trialLaunch,
    workingStatus,
    liveDelta,
    practiceOpen,
    onOpenBriefing,
    onTogglePractice,
    onClosePractice,
    onCompletePractice,
    onClearLiveDelta,
  }) {
    const hero = snapshot.hero
    const periods = snapshot.periods || []
    const menu = snapshot.menu || []
    const practice = snapshot.practice
    const heroAttention = snapshot.pill?.tone === 'attention'
    const changedSet = new Set(liveDelta?.changedKeys ?? [])
    const progressData = snapshot.subpages?.progress
    const attentionCount = (progressData?.exceptions?.length || 0)
      || (progressData?.items || []).filter(item => item.status === 'attention').length
    const [showAllPeriods, setShowAllPeriods] = useState(false)
    const visiblePeriods = showAllPeriods ? periods : periods.slice(0, 4)

    return jsx('div', {
      'data-qianlai-workbench-view': 'home',
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        flex: '1 0 auto',
        minHeight: '100%',
        boxSizing: 'border-box',
        containerType: 'inline-size',
      },
      children: [
        // 第 1 层：极简单行企业头 + 账期切换胶囊 + 老板简报 + 企业档案入口
        jsx('header', {
          className: 'ql-wb-header',
          style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingBottom: 4, flexShrink: 0 },
          children: [
            jsx('div', {
              style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 200px' },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', minWidth: 0 },
                  children: [
                    jsx('strong', { className: 'ql-wb-company', style: { fontSize: 15, fontWeight: 800, color: primary, lineHeight: 1.3 }, children: snapshot.company?.name || '张姐工作台' }),
                    snapshot.company?.taxpayerIdentity ? jsx('span', {
                      className: 'ql-wb-meta',
                      style: { fontSize: 11.5, color: muted },
                      children: [snapshot.company.taxpayerIdentity, snapshot.company.accountingSystem].filter(Boolean).join(' · '),
                    }) : null,
                  ],
                }),
                periods.length > 0 ? jsx('div', {
                  role: 'tablist',
                  'aria-label': '切换账期',
                  style: { display: 'inline-flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', background: '#ECEFE9', padding: 3, borderRadius: 999 },
                  children: [
                    ...visiblePeriods.map(p => jsx('button', {
                      type: 'button',
                      role: 'tab',
                      className: 'ql-pill-tab',
                      'aria-selected': p.periodKey === snapshot.activePeriod,
                      'data-qianlai-period': p.periodKey,
                      disabled: loading,
                      onClick: () => void workbenchClient.refresh(sessionId, p.periodKey),
                      style: {
                        ...pillButton(p.periodKey === snapshot.activePeriod),
                        border: 'none',
                        padding: '3px 10px',
                        fontSize: 11.5,
                        background: p.periodKey === snapshot.activePeriod ? surface : 'transparent',
                        color: p.periodKey === snapshot.activePeriod ? primary : muted,
                        boxShadow: p.periodKey === snapshot.activePeriod ? '0 1px 3px rgba(20,26,20,0.08)' : 'none',
                      },
                      children: p.label + (p.closed ? ' · 已结' : ''),
                    }, p.periodKey)),
                    periods.length > 4 ? jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost',
                      onClick: () => setShowAllPeriods(prev => !prev),
                      style: { ...V11_GHOST_BUTTON, padding: '2px 8px', borderRadius: 999, fontSize: 11 },
                      children: showAllPeriods ? '收起' : `更多 (${periods.length - 4})`,
                    }, 'more-periods') : null,
                  ],
                }) : null,
              ],
            }),
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, flexWrap: 'wrap' },
              children: [
                typeof onOpenBriefing === 'function' ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-soft',
                  'data-qianlai-open-briefing': 'home',
                  onClick: () => onOpenBriefing('month'),
                  style: { ...V11_SOFT_GREEN_BUTTON, borderRadius: 999, padding: '4px 11px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 },
                  children: [qlIcon(jsx, 'brief', 13), '老板简报'],
                }) : null,
                typeof onTogglePractice === 'function' ? jsx('button', {
                  type: 'button',
                  className: changedSet.has('practice') ? 'ql-btn-ghost ql-live-changed' : 'ql-btn-ghost',
                  'data-qianlai-open-practice': 'header',
                  'aria-expanded': Boolean(practiceOpen),
                  onClick: onTogglePractice,
                  style: practice?.allDone
                    ? { ...V11_GHOST_BUTTON, borderRadius: 999, padding: '4px 10px', fontSize: 11.5 }
                    : { ...V11_GHOST_BUTTON, borderRadius: 999, padding: '4px 10px', fontSize: 11.5, borderColor: V11.greenBorder, background: '#F6FAF3', color: '#2D5E1E', fontWeight: 650 },
                  children: practice
                    ? (practice.allDone ? '✓ 演练 6/6' : `新手演练 ${practice.completedCount}/${practice.totalCount}`)
                    : '新手演练',
                }) : null,
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  'data-qianlai-nav': 'profile',
                  onClick: () => workbenchClient.setSubpage(sessionId, 'profile'),
                  style: { ...V11_GHOST_BUTTON, borderRadius: 999, padding: '4px 10px', fontSize: 11.5 },
                  children: '企业档案 ›',
                }),
              ],
            }),
          ],
        }),

        // 实时变化与 AI 工作进度感知条（左对话干活时实时亮起进度，干完立刻标出刚改了哪几项）
        workingStatus?.active ? jsx('div', {
          role: 'status',
          'aria-live': 'polite',
          'data-qianlai-live-watch': 'working',
          style: {
            padding: '7px 12px',
            borderRadius: 11,
            background: 'linear-gradient(90deg, #EEF7E9 0%, #F8FCF5 100%)',
            border: `1px solid ${V11.greenBorder}`,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
            color: '#2D5E1E',
            fontWeight: 650,
            flexShrink: 0,
          },
          children: [
            jsx('span', {
              className: 'ql-live-dot',
              'aria-hidden': true,
              style: { width: 7, height: 7, borderRadius: '50%', background: V11.greenDeep, flexShrink: 0 },
            }),
            jsx('span', { children: `左对话处理中 · ${workingStatus.label}` }),
          ],
        }) : liveDelta ? jsx('div', {
          role: 'status',
          'aria-live': 'polite',
          'data-qianlai-live-watch': 'updated',
          style: {
            padding: '7px 12px',
            borderRadius: 11,
            background: 'linear-gradient(90deg, #F3FBE9 0%, #FFFFFF 100%)',
            border: `1px solid ${V11.greenDeep}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            fontSize: 12,
            color: '#1D6B36',
            flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
              children: [
                jsx('strong', { children: '✓ 刚刚已自动同步' }),
                ...liveDelta.chips.map((chip, idx) => jsx('span', {
                  className: 'ql-num',
                  style: { ...v11BadgeStyle('done'), fontSize: 11, padding: '2px 8px' },
                  children: chip,
                }, `delta-${idx}`)),
              ],
            }),
            typeof onClearLiveDelta === 'function' ? jsx('button', {
              type: 'button',
              'aria-label': '关闭同步提示',
              onClick: onClearLiveDelta,
              style: { border: 'none', background: 'transparent', color: V11.muted, cursor: 'pointer', fontSize: 13, lineHeight: 1, padding: '0 4px' },
              children: '×',
            }) : null,
          ],
        }) : null,

        // 新手演练轻量左对话投喂面板（点击顶栏「新手演练」或下方蓝卡展开，直接向左侧原生对话派发任务，不套娃假聊天窗）
        jsx(OnboardingPracticeLauncher, {
          open: Boolean(practiceOpen),
          practice,
          onClose: onClosePractice,
          onCompleteTask: onCompletePractice,
          onOpenSankeySample: () => {
            if (typeof workbenchClient.openSankeyTrial === 'function') {
              workbenchClient.openSankeyTrial(sessionId, 'sample')
            } else {
              workbenchClient.setSubpage(sessionId, 'home')
            }
          },
          onFeedChatAction: action => workbenchClient.runAction(sessionId, action),
        }),

        // 第 2 层（绝对 C 位）：真账驱动浅白汇报 60fps 动态流光桑基图（自动拉伸铺满剩余视口高度，支持独立演示沙盘与下钻）
        snapshot.sankey ? jsx('div', {
          className: changedSet.has('sankey') ? 'ql-live-changed' : undefined,
          style: {
            display: 'flex',
            flexDirection: 'column',
            flex: '1 1 auto',
            minHeight: 0,
            borderRadius: 18,
            border: changedSet.has('sankey') ? `1px solid ${V11.greenBorder}` : '1px solid transparent',
          },
          children: jsx(WorkbenchSankeyCard, {
            model: snapshot.sankey,
            onAskNode: (prompt, label) => workbenchClient.runAction(sessionId, { label, intent: 'send-prompt', prompt }),
            onPickFiles: () => workbenchClient.runAction(sessionId, { label: '上传材料', intent: 'pick-files' }),
            ...(typeof workbenchClient.runSankeyTrial === 'function'
              ? { onRunTrial: payload => workbenchClient.runSankeyTrial(sessionId, payload) }
              : {}),
            trialLaunch,
            ...(typeof workbenchClient.clearTrialLaunch === 'function'
              ? { onConsumeTrialLaunch: () => workbenchClient.clearTrialLaunch(sessionId) }
              : {}),
            ...(typeof onCompletePractice === 'function'
              ? { onSampleStarted: () => onCompletePractice('sankey') }
              : {}),
          }),
        }) : null,

        // 空账期新手演练轻引导条（仅在空账且未全完成且面板未展开时展露；有真账时绝不隐藏或抢占正常业务待办）
        snapshot.sankey?.mode === 'empty' && typeof onTogglePractice === 'function' && !practice?.allDone && !practiceOpen ? jsx('section', {
          'aria-label': '新手日常财税小任务',
          'data-qianlai-practice-card': 'home',
          style: {
            border: `1px solid ${V11.blueBorder}`,
            borderRadius: 14,
            padding: '10px 14px',
            background: 'linear-gradient(90deg, #F3F8FE 0%, #FFFFFF 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: '1 1 260px', minWidth: 0 },
              children: [
                badge('blue', '新手任务'),
                jsx('strong', { style: { fontSize: 13, fontWeight: 750, color: primary, whiteSpace: 'nowrap' }, children: '在左对话体验 5 项日常财税业务' }),
                jsx('span', { style: { fontSize: 12, color: muted }, children: '发票 · 30万免税 · 报表 · 工资个税 · 缺票核账' }),
              ],
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-soft',
              'data-qianlai-open-practice': 'card',
              onClick: onTogglePractice,
              style: {
                borderRadius: 999,
                border: `1px solid ${V11.blueBorder}`,
                background: V11.blueTint,
                color: '#1D5E9E',
                padding: '5px 14px',
                font: 'inherit',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
                whiteSpace: 'nowrap',
              },
              children: `挑一项在对话里试（${practice?.dailyCompletedCount ?? 0}/5）›`,
            }),
          ],
        }) : null,

        // 第 3 层：纤细一行「本月下一步行动条」（取代原大块文字进度卡）
        jsx('section', {
          'aria-label': '本月状态结论',
          'data-qianlai-workbench-hero': true,
          className: changedSet.has('hero') ? 'ql-wb-hero ql-live-changed' : 'ql-wb-hero',
          style: {
            border: heroAttention ? `1px solid ${V11.coralBorder}` : `1px solid ${V11.greenBorder}`,
            borderLeft: `4px solid ${heroAttention ? V11.coral : V11.green}`,
            borderRadius: 12,
            padding: '9px 13px',
            background: heroAttention ? '#FFFCFB' : surface,
            boxShadow: '0 2px 8px rgba(26, 28, 26, 0.03)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: '1 1 220px', flexWrap: 'wrap' },
              children: [
                badge(heroAttention ? 'attention' : 'done', hero.badge),
                jsx('strong', {
                  className: 'ql-wb-hero-title',
                  style: { fontSize: 13, fontWeight: 700, color: primary, lineHeight: 1.35 },
                  children: hero.headline,
                }),
                jsx('span', {
                  className: 'ql-num ql-wb-hero-meta',
                  style: { fontSize: 11.5, color: muted },
                  children: `${hero.completedSteps}/${hero.totalSteps} 项完成`,
                }),
              ],
            }),
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 },
              children: [
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-primary ql-wb-hero-btn',
                  onClick: () => workbenchClient.runAction(sessionId, {
                    label: hero.ctaLabel,
                    intent: hero.ctaIntent,
                    prompt: hero.ctaPrompt,
                    subpage: hero.ctaSubpage,
                  }),
                  style: { ...V11_PRIMARY_BUTTON, padding: '5px 11px', fontSize: 12 },
                  children: hero.ctaLabel,
                }),
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost ql-wb-hero-btn',
                  onClick: () => workbenchClient.setSubpage(sessionId, 'progress'),
                  style: attentionCount > 0
                    ? { ...V11_GHOST_BUTTON, padding: '5px 10px', fontSize: 11.5, borderColor: V11.coralBorder, background: V11.coralTint, color: '#B42318', fontWeight: 700 }
                    : { ...V11_GHOST_BUTTON, padding: '5px 9px', fontSize: 11.5 },
                  children: attentionCount > 0 ? `待确认 (${attentionCount}) ›` : '核对明细 ›',
                }),
              ],
            }),
          ],
        }),

        // 第 4 层：横排 4 格极简轻量底座（保留原工作台全部 4 大真实明细下钻，窄栏自动整排 2×2 绝不落单）
        jsx('nav', {
          'aria-label': '工作台明细入口',
          className: 'ql-wb-dock',
          style: { flexShrink: 0 },
          children: menu.map(row => {
            const vis = menuVisual(row.key, row.tone)
            const dotColor = row.tone === 'attention'
              ? '#E54D4D'
              : row.key === 'funds'
                ? '#2563EB'
                : row.key === 'reports'
                  ? '#D9890A'
                  : '#36A820'
            return jsx('button', {
              type: 'button',
              className: changedSet.has(row.key) ? 'ql-menu-card ql-live-changed' : 'ql-menu-card',
              'data-qianlai-nav': row.key,
              onClick: () => workbenchClient.setSubpage(sessionId, row.key),
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                width: '100%',
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: 12,
                border,
                background: surface,
                color: primary,
                font: 'inherit',
                cursor: 'pointer',
                transition: 'border-color 150ms ease, transform 150ms ease, box-shadow 150ms ease',
              },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
                  children: [
                    jsx('span', {
                      className: 'ql-menu-title',
                      style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: primary },
                      children: [
                        jsx('span', { 'aria-hidden': true, style: { width: 7, height: 7, borderRadius: '50%', background: dotColor, flexShrink: 0 } }),
                        row.title,
                      ],
                    }),
                    jsx('span', { style: { color: V11.weak, display: 'inline-flex' }, children: qlIcon(jsx, 'chevron', 13) }),
                  ],
                }),
                jsx('div', {
                  className: 'ql-num ql-menu-value',
                  style: { fontSize: 14, fontWeight: 800, color: vis.badgeTone === 'attention' ? '#C53030' : primary, letterSpacing: '-0.02em' },
                  children: formatMoney(row.badge),
                }),
                jsx('div', {
                  className: 'ql-num ql-menu-sub',
                  style: { fontSize: 11, color: muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                  children: row.subtitle.replace(/([+-]?¥[+-]?\d[\d,.]*)/g, m => formatCurrency(m)),
                }),
              ],
            }, row.key)
          }),
        }),
      ],
    })
  }

  function ProgressSubpage({ sessionId, snapshot }) {
    const data = snapshot.subpages.progress
    const activePeriodLabel = snapshot.periods?.find(p => p.periodKey === snapshot.activePeriod)?.label || snapshot.activePeriod
    return jsx('div', {
      'data-qianlai-workbench-view': 'progress',
      style: { display: 'grid', gap: 12 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.progress, periodLabel: activePeriodLabel }),
        data.exceptions?.length ? jsx('section', {
          'aria-label': '待您处理的例外事项',
          style: { display: 'grid', gap: 8 },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 6 },
              children: [
                jsx('span', { style: { color: V11.coralDeep, display: 'inline-flex' }, children: qlIcon(jsx, 'alert', 15) }),
                jsx('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 700, color: primary }, children: '待您处理（' + data.exceptions.length + '）' }),
              ],
            }),
            ...data.exceptions.map(ex => jsx('div', {
              style: { border: `1px solid ${V11.coralBorder}`, borderRadius: 12, padding: '12px 14px', background: V11.coralTint, display: 'grid', gap: 7 },
              children: [
                jsx('strong', { style: { fontSize: 13.5, color: V11.ink }, children: ex.title }),
                jsx('p', { style: { margin: 0, fontSize: 12.5, color: V11.body, lineHeight: 1.55 }, children: ex.detail }),
                jsx('div', {
                  style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 2 },
                  children: [
                    ex.secondaryActionLabel && ex.secondaryPrompt ? jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost',
                      onClick: () => workbenchClient.runAction(sessionId, {
                        label: ex.secondaryActionLabel,
                        intent: 'send-prompt',
                        prompt: ex.secondaryPrompt,
                      }),
                      style: { ...V11_GHOST_BUTTON, background: V11.white },
                      children: ex.secondaryActionLabel,
                    }) : null,
                    jsx('button', {
                      type: 'button',
                      className: 'ql-btn-primary',
                      onClick: () => workbenchClient.runAction(sessionId, { label: ex.actionLabel, intent: ex.intent, prompt: ex.prompt }),
                      style: V11_PRIMARY_BUTTON,
                      children: ex.actionLabel,
                    }),
                  ],
                }),
              ],
            }, ex.id)),
          ],
        }) : null,
        jsx('section', {
          'aria-label': '本月核对清单',
          style: { display: 'grid', gap: 8 },
          children: data.items.map(item => jsx('div', {
            style: { border, borderRadius: 12, padding: '11px 13px', background: surface, display: 'grid', gap: 5 },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                children: [
                  jsx('strong', { style: { fontSize: 13.5, color: primary }, children: item.title }),
                  badge(item.status === 'done' ? 'done' : item.status === 'attention' ? 'attention' : 'neutral', item.statusText),
                ],
              }),
              jsx('p', { style: { margin: 0, fontSize: 12.5, color: muted, lineHeight: 1.55 }, children: item.detail }),
              item.prompt && item.status !== 'done' ? jsx('div', {
                style: { display: 'flex', justifyContent: 'flex-end', marginTop: 2 },
                children: jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  onClick: () => workbenchClient.runAction(sessionId, { label: '去处理', intent: 'send-prompt', prompt: item.prompt }),
                  style: V11_GHOST_BUTTON,
                  children: '在对话里处理',
                }),
              }) : null,
            ],
          }, item.id)),
        }),
        data.hiddenNotes?.length ? jsx('aside', {
          'aria-label': '已按企业画像自动免办说明',
          style: { border: `1px solid ${V11.greenBorder}`, borderRadius: 12, padding: '10px 13px', background: V11.greenTint, fontSize: 12.5, color: V11.body, display: 'grid', gap: 4 },
          children: data.hiddenNotes.map((note, idx) => jsx('p', { style: { margin: 0, lineHeight: 1.5 }, children: '• ' + note }, String(idx))),
        }) : null,
      ],
    })
  }

  function FundsSubpage({ sessionId, snapshot }) {
    const data = snapshot.subpages.funds
    const activePeriodLabel = snapshot.periods?.find(p => p.periodKey === snapshot.activePeriod)?.label || snapshot.activePeriod
    return jsx('div', {
      'data-qianlai-workbench-view': 'funds',
      style: { display: 'grid', gap: 12 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.funds, periodLabel: activePeriodLabel }),
        jsx('div', {
          style: { border: `1px solid ${V11.blueBorder}`, borderRadius: 13, padding: '14px 16px', background: V11.blueTint, display: 'grid', gap: 4 },
          children: [
            jsx('span', { style: { fontSize: 12, color: V11.body, fontWeight: 550 }, children: '对公银行账户合计余额' }),
            jsx('strong', { className: 'ql-num', style: { fontSize: 24, fontWeight: 750, color: V11.ink, letterSpacing: '-0.02em' }, children: '¥' + formatMoney(data.totalBalance) }),
          ],
        }),
        data.personalAdvanceNote ? jsx('p', {
          role: 'note',
          style: { margin: 0, border: `1px solid ${V11.greenBorder}`, borderRadius: 11, padding: '9px 12px', background: V11.greenTint, fontSize: 12.5, color: V11.ink, lineHeight: 1.55 },
          children: '✓ ' + data.personalAdvanceNote,
        }) : null,
        data.accounts.length ? jsx('section', {
          'aria-label': '各银行账户独立余额',
          style: { display: 'grid', gap: 8 },
          children: data.accounts.map(acct => jsx('div', {
            style: { border, borderRadius: 12, padding: '12px 14px', background: surface, display: 'grid', gap: 5 },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                children: [
                  jsx('strong', { style: { fontSize: 13.5, color: primary }, children: acct.accountRef }),
                  jsx('strong', { className: 'ql-num', style: { fontSize: 15.5, fontWeight: 700, color: primary }, children: '¥' + formatMoney(acct.balance) }),
                ],
              }),
              jsx('p', {
                className: 'ql-num',
                style: { margin: 0, fontSize: 12, color: muted },
                children: (acct.coveredFrom && acct.coveredTo ? `流水覆盖 ${acct.coveredFrom} 至 ${acct.coveredTo}` : '暂未导入本期流水') +
                  (acct.openingBalance !== null ? ` · 期初 ¥${formatMoney(acct.openingBalance)}` : '') +
                  (acct.unexplainedCount > 0 ? ` · 待核 ${acct.unexplainedCount} 笔` : ' · 已核齐'),
              }),
            ],
          }, acct.accountRef)),
        }) : jsx('p', { style: { margin: 0, fontSize: 13, color: muted }, children: '暂未导入对公银行对账单。' }),
        data.personalAdvances?.items?.length ? jsx('section', {
          'aria-label': '个人垫付往来余额',
          style: { display: 'grid', gap: 8 },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 },
              children: [
                jsx('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 700, color: primary }, children: '个人垫付往来（不扣减银行户）' }),
                badge(data.personalAdvances.totalRemaining === '0.00' ? 'done' : 'attention',
                  data.personalAdvances.totalRemaining === '0.00' ? '已结清' : '待还 ¥' + formatMoney(data.personalAdvances.totalRemaining)),
              ],
            }),
            ...data.personalAdvances.items.map(item => jsx('div', {
              style: { border, borderRadius: 11, padding: '10px 12px', background: surface, display: 'grid', gap: 4, fontSize: 12.5 },
              children: [
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('span', { style: { fontWeight: 600, color: primary }, children: item.summary }),
                    jsx('strong', { className: 'ql-num', style: { color: item.remainingAmount === '0.00' ? V11.ink : V11.coralDeep }, children: item.remainingAmount === '0.00' ? '已还清' : '待还 ¥' + formatMoney(item.remainingAmount) }),
                  ],
                }),
                jsx('span', {
                  className: 'ql-num',
                  style: { fontSize: 11.5, color: muted },
                  children: item.sourceEvent + (item.creditor ? ' · ' + item.creditor : '') + ` · 原垫 ¥${formatMoney(item.originalAmount)} · 已还 ¥${formatMoney(item.repaidAmount)}`,
                }),
              ],
            }, item.sourceEvent)),
          ],
        }) : null,
        data.recentLines.length ? jsx('section', {
          'aria-label': '本期关键银行流水',
          style: { display: 'grid', gap: 7 },
          children: [
            jsx('h3', { style: { margin: '4px 0 0', fontSize: 13.5, fontWeight: 700, color: primary }, children: '本期流水明细' }),
            ...data.recentLines.map(line => jsx('div', {
              style: { border, borderRadius: 11, padding: '9px 12px', background: surface, display: 'grid', gap: 4, fontSize: 12.5 },
              children: [
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('span', { style: { fontWeight: 600, color: primary }, children: line.counterparty || line.description || line.accountRef }),
                    jsx('strong', { className: 'ql-num', style: { color: line.amount.startsWith('-') ? V11.coralDeep : V11.ink }, children: formatMoney(line.amount) }),
                  ],
                }),
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'space-between', gap: 8, color: muted, fontSize: 11.5 },
                  children: [
                    jsx('span', { className: 'ql-num', children: line.date + ' · ' + line.accountRef }),
                    jsx('span', { children: line.voucherNo ? '已记 ' + line.voucherNo : '待核对用途' }),
                  ],
                }),
              ],
            }, String(line.id))),
          ],
        }) : null,
      ],
    })
  }

  function ReportsSubpage({ sessionId, snapshot, onOpenBriefing, onOpenTaxGuide }) {
    const data = snapshot.subpages.reports
    const [dlMsg, setDlMsg] = useState('')
    const [busyId, setBusyId] = useState('')
    const [exemptExpanded, setExemptExpanded] = useState(false)
    const [sandboxBusy, setSandboxBusy] = useState(false)
    const [sandboxErr, setSandboxErr] = useState('')
    const activePeriodLabel = snapshot.periods?.find(p => p.periodKey === snapshot.activePeriod)?.label || snapshot.activePeriod
    const filingBrief: TaxFilingBrief | undefined = data.filingBrief

    const handleStartSandboxCheck = async () => {
      if (sandboxBusy || !onStartTaxFilingCheck || !filingBrief?.sandboxCheck.supported) return
      const { province, city } = filingBrief.sandboxCheck
      if (!province || !city) return
      setSandboxBusy(true)
      setSandboxErr('')
      try {
        await onStartTaxFilingCheck(sessionId, {
          province,
          city,
          companyName: snapshot.company?.name || filingBrief.company,
        })
      } catch (err) {
        setSandboxErr((err as Error)?.message || '暂时无法打开电税只读核对沙箱，请稍后重试。')
      } finally {
        setSandboxBusy(false)
      }
    }

    const handleDownload = async (kind, artifact) => {
      if (busyId) return
      setBusyId(artifact.id)
      setDlMsg('')
      try {
        const res = await workbenchClient.downloadReport(sessionId, { id: artifact.id, kind, periodKey: data.periodKey })
        if (res?.accepted) {
          downloadBase64Workbook(res)
          setDlMsg('已开始下载 ' + res.fileName)
        } else {
          setDlMsg(res?.message || '报表暂时无法下载，请重试。')
        }
      } catch {
        setDlMsg('报表暂时无法下载，请重试。')
      } finally {
        setBusyId('')
      }
    }

    return jsx('div', {
      'data-qianlai-workbench-view': 'reports',
      style: { display: 'grid', gap: 12 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.reports, periodLabel: activePeriodLabel }),
        snapshot.sankey ? jsx('section', {
          'aria-label': '老板经营视图（动态桑基图）',
          'data-qianlai-reports-sankey-layer': snapshot.sankey.mode,
          style: {
            border: `1px solid ${V11.greenBorder}`,
            borderRadius: 12,
            padding: '12px 14px',
            background: 'linear-gradient(90deg, #F5FCEB 0%, #FFFFFF 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          },
          children: [
            jsx('div', {
              style: { display: 'grid', gap: 4, flex: '1 1 240px', minWidth: 0 },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
                  children: [
                    jsx('strong', { style: { fontSize: 13.5, fontWeight: 750, color: primary }, children: '老板经营视图 · 动态收支桑基图' }),
                    badge(snapshot.sankey.mode === 'empty' ? 'neutral' : 'done', snapshot.sankey.mode === 'empty' ? '待入账点亮' : '实时同步'),
                  ],
                }),
                jsx('p', {
                  style: { margin: 0, fontSize: 12.5, color: muted, lineHeight: 1.55 },
                  children: snapshot.sankey.mode === 'empty'
                    ? '正式记账后每月自动更新经营桑基图，下方资产负债表/利润表作为专业明细层；手边还没票，可以先用示例 3 秒体验效果。'
                    : (snapshot.sankey.commentary || '正式账本实时驱动的资金流向视图，下方保留资产负债表与利润表 XLSX 专业明细。'),
                }),
              ],
            }),
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0, flexWrap: 'wrap' },
              children: [
                typeof onOpenBriefing === 'function' ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-soft',
                  'data-qianlai-open-briefing': 'reports',
                  onClick: () => onOpenBriefing('month'),
                  style: { ...V11_SOFT_GREEN_BUTTON, padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 },
                  children: [qlIcon(jsx, 'brief', 13), '生成老板工作汇报'],
                }) : null,
                snapshot.sankey.mode === 'empty' && typeof workbenchClient.openSankeyTrial === 'function'
                  ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    'data-qianlai-reports-try-sankey': true,
                    onClick: () => workbenchClient.openSankeyTrial(sessionId, 'sample'),
                    style: { ...V11_PRIMARY_BUTTON, padding: '6px 13px', fontSize: 12 },
                    children: '用示例 3 秒体验 ›',
                  })
                  : jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    onClick: () => workbenchClient.setSubpage(sessionId, 'home'),
                    style: { ...V11_PRIMARY_BUTTON, padding: '6px 13px', fontSize: 12 },
                    children: '查看动态资金流向图 ›',
                  }),
              ],
            }),
          ],
        }) : typeof onOpenBriefing === 'function' ? jsx('section', {
          'aria-label': '老板工作汇报',
          style: {
            border: `1px solid ${V11.greenBorder}`,
            borderRadius: 12,
            padding: '12px 14px',
            background: 'linear-gradient(90deg, #F5FCEB 0%, #FFFFFF 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          },
          children: [
            jsx('div', {
              style: { display: 'grid', gap: 4, flex: '1 1 220px', minWidth: 0 },
              children: [
                jsx('strong', { style: { fontSize: 13.5, fontWeight: 750, color: primary }, children: '老板工作汇报 · 30 秒看完本月经营' }),
                jsx('p', {
                  style: { margin: 0, fontSize: 12.5, color: muted, lineHeight: 1.55 },
                  children: '除下方会计 XLSX 报表外，可一键打开双 Tab 老板工作汇报，查看本期财税诊断与全年法定办税节奏。',
                }),
              ],
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-soft',
              'data-qianlai-open-briefing': 'reports',
              onClick: () => onOpenBriefing('month'),
              style: { ...V11_SOFT_GREEN_BUTTON, padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 },
              children: [qlIcon(jsx, 'brief', 13), '生成老板工作汇报'],
            }),
          ],
        }) : null,
        data.stale ? jsx('div', {
          style: { border: `1px solid ${V11.coralBorder}`, borderRadius: 12, padding: '12px 14px', background: V11.coralTint, display: 'grid', gap: 8 },
          children: [
            jsx('p', { style: { margin: 0, fontSize: 13, color: V11.ink, lineHeight: 1.5 }, children: data.staleReason || '账务已变动，建议重算新版财务报表。' }),
            jsx('div', {
              style: { display: 'flex', justifyContent: 'flex-end' },
              children: jsx('button', {
                type: 'button',
                className: 'ql-btn-primary',
                onClick: () => workbenchClient.runAction(sessionId, {
                  label: '重算新版报表',
                  intent: 'send-prompt',
                  prompt: `重算并生成 ${data.periodKey} 最新版月度财务报表`,
                }),
                style: V11_PRIMARY_BUTTON,
                children: '重算生成新版',
              }),
            }),
          ],
        }) : null,
        data.profitSummary ? jsx('div', {
          style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 },
          children: [
            ['本月收入', data.profitSummary.revenue],
            ['本月费用', data.profitSummary.expense],
            ['本月利润', data.profitSummary.profit],
          ].map(([label, val]) => jsx('div', {
            style: { border, borderRadius: 11, padding: '10px 11px', background: surface, display: 'grid', gap: 3 },
            children: [
              jsx('span', { style: { fontSize: 11.5, color: muted }, children: label }),
              jsx('strong', { className: 'ql-num', style: { fontSize: 14, fontWeight: 750, color: primary }, children: '¥' + formatMoney(val) }),
            ],
          }, label)),
        }) : null,
        jsx('section', {
          'aria-label': '已生成报表版本',
          style: { display: 'grid', gap: 8 },
          children: [
            jsx('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 700, color: primary }, children: '月度财务报表与明细' }),
            ...(data.financialVersions.length === 0 && data.ledgerVersions.length === 0
              ? [jsx('div', {
                style: { border, borderRadius: 12, padding: '13px 14px', background: surface, display: 'grid', gap: 9 },
                children: [
                  jsx('p', { style: { margin: 0, fontSize: 12.5, color: muted }, children: '本期尚未生成报表 XLSX。' }),
                  jsx('div', {
                    style: { display: 'flex', justifyContent: 'flex-end' },
                    children: jsx('button', {
                      type: 'button',
                      className: 'ql-btn-primary',
                      onClick: () => workbenchClient.runAction(sessionId, {
                        label: '预览并生成报表',
                        intent: 'send-prompt',
                        prompt: `预览并生成 ${data.periodKey} 月度财务报表`,
                      }),
                      style: V11_PRIMARY_BUTTON,
                      children: '预览并生成报表',
                    }),
                  }),
                ],
              }, 'empty-report')]
              : [
                ...data.financialVersions.map(ver => jsx('div', {
                  style: { border, borderRadius: 11, padding: '10px 12px', background: surface, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('div', {
                      style: { display: 'grid', gap: 3, minWidth: 0 },
                      children: [
                        jsx('span', { style: { fontSize: 13, fontWeight: 600, color: primary, overflowWrap: 'anywhere' }, children: ver.fileName }),
                        jsx('span', { style: { fontSize: 11.5, color: ver.stale ? V11.coralDeep : muted }, children: ver.stale ? '已过期 · 建议重算新版' : ver.latest ? '最新版本' : '历史留存版本' }),
                      ],
                    }),
                    jsx('button', {
                      type: 'button',
                      className: ver.latest && !ver.stale ? 'ql-btn-primary' : 'ql-btn-ghost',
                      disabled: busyId === ver.id,
                      onClick: () => void handleDownload('financial', ver),
                      style: ver.latest && !ver.stale ? { ...V11_PRIMARY_BUTTON, padding: '5px 11px', fontSize: 12 } : V11_GHOST_BUTTON,
                      children: busyId === ver.id ? '下载中…' : '下载 V' + ver.version,
                    }),
                  ],
                }, ver.id)),
                ...data.ledgerVersions.map(ver => jsx('div', {
                  style: { border, borderRadius: 11, padding: '10px 12px', background: surface, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('span', { style: { fontSize: 13, color: primary, overflowWrap: 'anywhere' }, children: ver.fileName }),
                    jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost',
                      disabled: busyId === ver.id,
                      onClick: () => void handleDownload('ledger-review', ver),
                      style: V11_GHOST_BUTTON,
                      children: busyId === ver.id ? '下载中…' : '下载明细 V' + ver.version,
                    }),
                  ],
                }, ver.id)),
              ]),
            dlMsg ? jsx('p', { role: 'status', style: { margin: 0, fontSize: 12.5, color: V11.ink, background: V11.greenTint, padding: '6px 10px', borderRadius: 8 }, children: dlMsg }) : null,
          ],
        }),
        filingBrief ? jsx('section', {
          'aria-label': '本期报税作战单',
          'data-qianlai-tax-filing-board': 'true',
          style: { display: 'grid', gap: 10 },
          children: [
            // 顶部摘要条：一眼区分本期需关注 vs 本月不用管 vs 已归档
            jsx('div', {
              style: {
                border: filingBrief.actionItems.length > 0 ? `1px solid ${V11.greenBorder}` : border,
                borderRadius: 12,
                padding: '12px 14px',
                background: filingBrief.actionItems.length > 0
                  ? 'linear-gradient(90deg, #F5FCEB 0%, #FFFFFF 100%)'
                  : surface,
                display: 'grid',
                gap: 6,
              },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                  children: [
                    jsx('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 750, color: primary }, children: `本期报税清单 · ${filingBrief.filingMonthLabel}` }),
                    jsx('div', {
                      style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
                      children: [
                        badge(filingBrief.actionItems.length > 0 ? 'attention' : 'done', `本期关注 ${filingBrief.actionItems.length} 项`),
                        filingBrief.exemptItems.length > 0 ? badge('neutral', `本月不用管 ${filingBrief.exemptItems.length} 项`) : null,
                        filingBrief.filedItems.length > 0 ? badge('done', `已归档 ${filingBrief.filedItems.length} 项`) : null,
                      ],
                    }),
                  ],
                }),
                jsx('p', { style: { margin: 0, fontSize: 12.5, fontWeight: 620, color: primary, lineHeight: 1.5 }, children: filingBrief.headline }),
                jsx('p', { style: { margin: 0, fontSize: 12, color: muted, lineHeight: 1.5 }, children: filingBrief.reassurance }),
              ],
            }),

            // 1. 本期必办 / 待确认卡片
            ...filingBrief.actionItems.map((item) => {
              const urgencyTone: V11BadgeTone = item.urgency === 'open' ? 'blue' : 'attention'
              const readinessTone: V11BadgeTone = item.filingReadiness === 'ready-draft'
                ? 'done'
                : item.filingReadiness === 'zero-filing-candidate'
                  ? 'blue'
                  : 'attention'
              const previewFigures = item.draftFigures.filter(f => f.label !== '税款所属期' && f.label !== '汇算年度').slice(0, 3)
              return jsx('div', {
                'data-qianlai-tax-action-card': item.taxKind,
                style: {
                  border: item.urgency === 'overdue-unconfirmed' ? `1px solid ${V11.coralBorder}` : border,
                  borderRadius: 12,
                  padding: '12px 14px',
                  background: surface,
                  display: 'grid',
                  gap: 8,
                },
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
                        children: [
                          jsx('strong', { style: { fontSize: 13.5, fontWeight: 750, color: primary }, children: `${item.title} · ${item.periodKey}` }),
                          badge(readinessTone, item.readinessLabel),
                        ],
                      }),
                      badge(urgencyTone, item.urgencyLabel),
                    ],
                  }),
                  jsx('div', {
                    className: 'ql-num',
                    style: { fontSize: 12, color: muted, lineHeight: 1.5 },
                    children: `常规截止：${item.dueDate} · 办理入口：${item.portalName}`,
                  }),
                  item.officialCheck ? jsx('div', {
                    style: { display: 'flex', alignItems: 'center', gap: 6 },
                    children: badge(item.officialCheck.status === 'filed' ? 'done' : 'attention', item.officialCheck.label),
                  }) : null,
                  previewFigures.length > 0 ? jsx('div', {
                    style: {
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                      gap: 6,
                    },
                    children: previewFigures.map((fig, idx) => jsx('div', {
                      style: {
                        border,
                        borderRadius: 9,
                        padding: '7px 9px',
                        background: V11.paper,
                        display: 'grid',
                        gap: 2,
                      },
                      children: [
                        jsx('span', { style: { fontSize: 11, color: muted }, children: fig.label }),
                        jsx('strong', { className: 'ql-num', style: { fontSize: 12.5, fontWeight: 720, color: primary }, children: fig.value }),
                      ],
                    }, `${fig.label}-${idx}`)),
                  }) : null,
                  jsx('p', { style: { margin: 0, fontSize: 12, color: V11.body, lineHeight: 1.5 }, children: item.readinessDetail }),
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', paddingTop: 2 },
                    children: [
                      jsx('button', {
                        type: 'button',
                        className: 'ql-btn-soft',
                        'data-qianlai-tax-open-guide': item.taxKind,
                        onClick: () => onOpenTaxGuide?.(item),
                        style: { ...V11_SOFT_GREEN_BUTTON, padding: '6px 11px', fontSize: 12 },
                        children: '看应填底稿与步骤',
                      }),
                      jsx('button', {
                        type: 'button',
                        className: 'ql-btn-primary',
                        'data-qianlai-tax-upload-receipt': item.taxKind,
                        onClick: () => workbenchClient.runAction(sessionId, { label: '上传回执消警', intent: 'pick-files' }),
                        style: { ...V11_PRIMARY_BUTTON, padding: '6px 12px', fontSize: 12 },
                        children: '上传回执消警',
                      }),
                    ],
                  }),
                ],
              }, `${item.taxKind}-${item.periodKey}`)
            }),

            // 2. 本月不用管（先吃定心丸）
            filingBrief.exemptItems.length > 0 ? jsx('div', {
              'data-qianlai-tax-exempt-box': 'true',
              style: { border, borderRadius: 11, padding: '10px 12px', background: surface, display: 'grid', gap: 6 },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('strong', { style: { fontSize: 12.5, fontWeight: 700, color: primary }, children: `本月不用管（${filingBrief.exemptItems.length} 项 · 安心清单）` }),
                    jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost',
                      'data-qianlai-tax-toggle-exempt': true,
                      onClick: () => setExemptExpanded((prev: boolean) => !prev),
                      style: { ...V11_GHOST_BUTTON, padding: '3px 9px', fontSize: 11.5 },
                      children: exemptExpanded ? '收起说明' : '展开详情',
                    }),
                  ],
                }),
                !exemptExpanded
                  ? jsx('p', {
                    className: 'ql-num',
                    style: { margin: 0, fontSize: 12, color: muted, lineHeight: 1.55 },
                    children: filingBrief.exemptItems.map(e =>
                      `${e.title}${e.nextDueDate ? `（下次截止 ${e.nextDueDate}）` : ''}`,
                    ).join(' · '),
                  })
                  : jsx('div', {
                    style: { display: 'grid', gap: 7, paddingTop: 2 },
                    children: filingBrief.exemptItems.map((e, idx) => jsx('div', {
                      style: { borderTop: border, paddingTop: 7, display: 'grid', gap: 3 },
                      children: [
                        jsx('div', {
                          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                          children: [
                            jsx('strong', { style: { fontSize: 12.5, color: primary }, children: e.title }),
                            e.nextDueDate ? badge('neutral', `下次 ${e.nextPeriodKey ?? ''} · ${e.nextDueDate}`) : badge('neutral', '本月免管'),
                          ],
                        }),
                        jsx('p', { style: { margin: 0, fontSize: 12, color: muted, lineHeight: 1.5 }, children: e.reason }),
                        e.previewSummary ? jsx('p', { className: 'ql-num', style: { margin: 0, fontSize: 11.5, color: V11.body }, children: e.previewSummary }) : null,
                      ],
                    }, `${e.taxKind}-${idx}`)),
                  }),
              ],
            }) : null,

            // 3. 已归档回执（绿标不重催）
            filingBrief.filedItems.length > 0 ? jsx('div', {
              'data-qianlai-tax-filed-box': 'true',
              style: { display: 'grid', gap: 6 },
              children: filingBrief.filedItems.map((f, idx) => jsx('div', {
                style: { border: `1px solid ${V11.greenBorder}`, borderRadius: 11, padding: '9px 12px', background: V11.greenTint, display: 'grid', gap: 3 },
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                    children: [
                      jsx('strong', { style: { fontSize: 12.5, color: primary }, children: `${f.title} · ${f.periodKey}` }),
                      badge('done', '已报归档（不重催）'),
                    ],
                  }),
                  jsx('p', {
                    className: 'ql-num',
                    style: { margin: 0, fontSize: 11.5, color: V11.body },
                    children: `回执：${f.receiptName}${f.filedDate ? ` · ${f.filedDate}` : ''}${f.amount ? ` · ¥${f.amount}` : ''}`,
                  }),
                ],
              }, `${f.taxKind}-${f.periodKey}-${idx}`)),
            }) : null,

            // 4. 其他已认定税种（如印花税等，透明提醒不漏报）
            filingBrief.otherObligations.length > 0 ? jsx('div', {
              style: { border, borderRadius: 11, padding: '9px 12px', background: surface, display: 'grid', gap: 4 },
              children: [
                jsx('strong', { style: { fontSize: 12, color: primary }, children: '税种认定表中的其他税费项' }),
                ...filingBrief.otherObligations.map((ob, idx) => jsx('p', {
                  style: { margin: 0, fontSize: 11.5, color: ob.dueThisMonth ? primary : muted, lineHeight: 1.5 },
                  children: `• ${ob.taxItem}${ob.filingCycle ? `（${ob.filingCycle}）` : ''}：${ob.note}`,
                }, `${ob.taxItem}-${idx}`)),
              ],
            }) : null,

            // 5. 按需官方只读核对入口（北京/浙江拉起内置只读沙箱，其余引导发截图）
            jsx('div', {
              'data-qianlai-tax-sandbox-check': 'true',
              style: {
                border,
                borderRadius: 11,
                padding: '10px 12px',
                background: surface,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              },
              children: [
                jsx('div', {
                  style: { display: 'grid', gap: 3, flex: '1 1 220px', minWidth: 0 },
                  children: [
                    jsx('strong', {
                      style: { fontSize: 12.5, fontWeight: 700, color: primary },
                      children: filingBrief.sandboxCheck.supported
                        ? `想核实税局有没有挂漏报？支持${filingBrief.sandboxCheck.regionLabel}只读核对`
                        : '想核实税局「本期应申报」清单？甩图即可核对',
                    }),
                    jsx('p', {
                      style: { margin: 0, fontSize: 11.5, color: muted, lineHeight: 1.5 },
                      children: filingBrief.sandboxCheck.latest
                        ? `最近核对（${filingBrief.sandboxCheck.latest.checkedAt.slice(0, 16).replace('T', ' ')}）：${filingBrief.sandboxCheck.latest.summary}`
                        : filingBrief.sandboxCheck.reason,
                    }),
                    sandboxErr ? jsx('p', { role: 'alert', style: { margin: 0, fontSize: 11.5, color: V11.coralDeep }, children: sandboxErr }) : null,
                  ],
                }),
                filingBrief.sandboxCheck.supported && typeof onStartTaxFilingCheck === 'function'
                  ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-ghost',
                    'data-qianlai-tax-start-sandbox-check': 'true',
                    disabled: sandboxBusy,
                    onClick: () => void handleStartSandboxCheck(),
                    style: { ...V11_GHOST_BUTTON, padding: '6px 11px', fontSize: 12, flexShrink: 0 },
                    children: sandboxBusy ? '正在打开沙箱…' : '只读核对「本期应申报」',
                  })
                  : jsx('button', {
                    type: 'button',
                    className: 'ql-btn-ghost',
                    'data-qianlai-tax-upload-screenshot': 'true',
                    onClick: () => workbenchClient.runAction(sessionId, { label: '发税务截图核对', intent: 'pick-files' }),
                    style: { ...V11_GHOST_BUTTON, padding: '6px 11px', fontSize: 12, flexShrink: 0 },
                    children: '发税务截图给张姐核对',
                  }),
              ],
            }),

            jsx('p', {
              style: { margin: 0, fontSize: 11, color: muted, lineHeight: 1.45 },
              children: filingBrief.complianceNotice,
            }),
          ],
        }) : data.taxItems.length ? jsx('section', {
          'aria-label': '报税进度与已报回执',
          style: { display: 'grid', gap: 8 },
          children: [
            jsx('h3', { style: { margin: '4px 0 0', fontSize: 13.5, fontWeight: 700, color: primary }, children: '报税与回执状态' }),
            ...data.taxItems.map((tax, i) => jsx('div', {
              style: { border, borderRadius: 11, padding: '10px 12px', background: surface, display: 'grid', gap: 4 },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('strong', { style: { fontSize: 13, color: primary }, children: tax.title + ' · ' + tax.period }),
                    badge(tax.status === 'filed' ? 'done' : tax.status === 'upcoming' ? 'blue' : 'attention', tax.statusText),
                  ],
                }),
                jsx('p', { className: 'ql-num', style: { margin: 0, fontSize: 12, color: muted, lineHeight: 1.45 }, children: (tax.dueDate ? '日期：' + tax.dueDate + ' · ' : '') + tax.note }),
              ],
            }, tax.title + '-' + tax.period + '-' + i)),
          ],
        }) : null,
      ],
    })
  }

  function ArchiveSubpage({ sessionId, snapshot }) {
    const data = snapshot.subpages.archive
    return jsx('div', {
      'data-qianlai-workbench-view': 'archive',
      style: { display: 'grid', gap: 12 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.archive, periodLabel: data.count + ' 份原件' }),
        data.files.length ? jsx('section', {
          'aria-label': '已归档原件清单',
          style: { display: 'grid', gap: 7 },
          children: data.files.map(file => jsx('div', {
            style: { border, borderRadius: 11, padding: '10px 12px', background: surface, display: 'grid', gap: 4 },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                children: [
                  jsx('strong', { style: { fontSize: 13, color: primary, overflowWrap: 'anywhere' }, children: file.name }),
                  badge(file.status === '已读取归档' ? 'done' : 'attention', file.category),
                ],
              }),
              jsx('span', { className: 'ql-num', style: { fontSize: 12, color: muted }, children: (file.period ? '属期 ' + file.period + ' · ' : '') + file.status }),
            ],
          }, String(file.id))),
        }) : jsx('p', { style: { margin: 0, fontSize: 13, color: muted }, children: '上传发票、银行流水或合同时会自动按类别归档留存。' }),
        jsx('div', {
          style: { display: 'flex', justifyContent: 'flex-end' },
          children: jsx('button', {
            type: 'button',
            className: 'ql-btn-primary',
            onClick: () => workbenchClient.runAction(sessionId, { label: '上传新材料', intent: 'pick-files' }),
            style: V11_PRIMARY_BUTTON,
            children: '上传新材料',
          }),
        }),
      ],
    })
  }

  function ProfileSubpage({ sessionId, snapshot }) {
    const summary = snapshot.company?.onboardingSummary || []
    return jsx('div', {
      'data-qianlai-workbench-view': 'profile',
      style: { display: 'grid', gap: 12 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.profile }),
        jsx('dl', {
          style: { display: 'grid', gap: '12px 14px', margin: 0, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 10rem), 1fr))', border, borderRadius: 12, padding: 15, background: surface },
          children: summary.map(item => jsx('div', {
            children: [
              jsx('dt', { style: { fontSize: 11.5, color: muted }, children: item.label }),
              jsx('dd', { className: 'ql-num', style: { margin: '3px 0 0', fontSize: 13.5, fontWeight: 600, color: primary, overflowWrap: 'anywhere' }, children: item.value }),
            ],
          }, item.label)),
        }),
        snapshot.onboardingBrief && typeof workbenchClient.openBrief === 'function' ? jsx('div', {
          style: { display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
          children: [
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost',
              onClick: () => workbenchClient.openBrief(sessionId, 'onepage'),
              style: V11_GHOST_BUTTON,
              children: '打开一页总览 / 存 PDF',
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary',
              onClick: () => workbenchClient.openBrief(sessionId, 'steps'),
              style: V11_PRIMARY_BUTTON,
              children: '重看张姐接账汇报',
            }),
          ],
        }) : null,
        jsx('p', {
          style: { margin: 0, fontSize: 12.5, color: muted, lineHeight: 1.55 },
          children: '如需修改企业档案中的某一项（如发薪日、银行尾号或新增银行账户），直接在聊天里告诉张姐即可单项更正，无需重新建档。',
        }),
      ],
    })
  }

  function ZhangjieWorkbenchPanel({ sessionId, state }) {
    const snapshot = state.snapshot
    const subpage = state.subpage || 'home'
    const canOpenBriefing = typeof workbenchClient.fetchBriefing === 'function'
    const [briefingOpen, setBriefingOpen] = useState(false)
    const [briefingScope, setBriefingScope] = useState('month' as WorkBriefingScope)
    const [briefingLoading, setBriefingLoading] = useState(false)
    const [briefingError, setBriefingError] = useState('')
    const [briefingData, setBriefingData] = useState(null as WorkBriefingResult | null)
    const [practiceOpen, setPracticeOpen] = useState(false)
    const [taxGuideItem, setTaxGuideItem] = useState(null as TaxFilingActionItem | null)
    const briefingSeq = useRef(0)

    const onCompletePractice = (taskId: PracticeTaskId) => {
      if (typeof workbenchClient.completePracticeTask === 'function') {
        void workbenchClient.completePracticeTask(sessionId, taskId)
      }
    }

    const loadBriefing = async (nextScope: WorkBriefingScope) => {
      if (!canOpenBriefing) return
      const reqSeq = ++briefingSeq.current
      setBriefingOpen(true)
      setBriefingScope(nextScope)
      setBriefingData(null)
      setBriefingLoading(true)
      setBriefingError('')
      try {
        const res = await workbenchClient.fetchBriefing(sessionId, {
          scope: nextScope,
          ...(snapshot?.activePeriod ? { periodKey: snapshot.activePeriod } : {}),
        })
        if (reqSeq !== briefingSeq.current) return
        if (res && res.accepted) {
          setBriefingData(res)
        } else {
          setBriefingData(null)
          setBriefingError(res?.message || '暂时无法生成老板工作汇报，请稍后重试。')
        }
      } catch {
        if (reqSeq !== briefingSeq.current) return
        setBriefingData(null)
        setBriefingError('老板工作汇报读取异常，请稍后重试。')
      } finally {
        if (reqSeq === briefingSeq.current) setBriefingLoading(false)
      }
    }

    const onOpenBriefing = canOpenBriefing
      ? (targetScope: WorkBriefingScope = 'month') => void loadBriefing(targetScope)
      : undefined

    const activeView = subpage === 'progress' ? jsx(ProgressSubpage, { sessionId, snapshot })
      : subpage === 'funds' ? jsx(FundsSubpage, { sessionId, snapshot })
      : subpage === 'reports' ? jsx(ReportsSubpage, { sessionId, snapshot, onOpenBriefing, onOpenTaxGuide: (item: TaxFilingActionItem) => setTaxGuideItem(item) })
      : subpage === 'archive' ? jsx(ArchiveSubpage, { sessionId, snapshot })
      : subpage === 'profile' ? jsx(ProfileSubpage, { sessionId, snapshot })
      : jsx(HomeView, {
          sessionId,
          snapshot,
          loading: state.loading,
          trialLaunch: state.trialLaunch,
          workingStatus: state.workingStatus,
          liveDelta: state.liveDelta,
          practiceOpen,
          onOpenBriefing,
          onTogglePractice: () => setPracticeOpen(prev => !prev),
          onClosePractice: () => setPracticeOpen(false),
          onCompletePractice,
          onClearLiveDelta: () => workbenchClient.clearLiveDelta?.(sessionId),
        })

    const filingBrief: TaxFilingBrief | undefined = snapshot?.subpages?.reports?.filingBrief

    return jsx('section', {
      'aria-label': '张姐工作台',
      'data-qianlai-workbench': true,
      style: {
        height: '100%',
        minHeight: 0,
        overflowY: 'auto',
        padding: '12px clamp(12px, 2.5%, 20px)',
        boxSizing: 'border-box',
        background: V11.paper,
        color: primary,
        fontSize: 14,
        display: 'flex',
        flexDirection: 'column',
      },
      children: [
        activeView,
        canOpenBriefing ? jsx(WorkBriefingModal, {
          open: briefingOpen,
          scope: briefingScope,
          loading: briefingLoading,
          error: briefingError,
          briefing: briefingData,
          onChangeScope: next => void loadBriefing(next),
          onClose: () => {
            briefingSeq.current += 1
            setBriefingLoading(false)
            setBriefingOpen(false)
          },
        }) : null,
        jsx(TaxFilingModal, {
          item: taxGuideItem,
          company: snapshot?.company?.name || filingBrief?.company || '',
          complianceNotice: filingBrief?.complianceNotice || '仅作本机账本参考底稿，最终应纳税额以官方电子税务局为准，张姐绝不静默代报。',
          onClose: () => setTaxGuideItem(null),
          onUploadReceipt: () => workbenchClient.runAction(sessionId, { label: '上传回执消警', intent: 'pick-files' }),
          onAskInChat: (item) => workbenchClient.runAction(sessionId, {
            label: `咨询 ${item.title} 申报步骤`,
            intent: 'send-prompt',
            prompt: `请调用 moneycome_tax_work(action="filing-brief") 帮我对照底稿一步步办理 ${item.periodKey} 的${item.title}（不要代报，给我清晰步骤和要填的数字）。`,
          }),
        }),
      ],
    })
  }

  return { ZhangjieWorkbenchPanel }
}
