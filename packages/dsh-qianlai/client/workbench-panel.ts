import {
  formatCurrency,
  formatMoney,
  qlBrandSymbol,
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_PORCELAIN_BTN_SHADOW,
  V11_PORCELAIN_TAB_SHADOW,
  V11_PORCELAIN_TILE_SHADOW,
  V11_PRIMARY_BUTTON,
  V11_SOFT_GREEN_BUTTON,
  v11BadgeStyle,
  v11DotColor,
  v11IconBadge,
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
  const WorkBriefingModal = createWorkBriefingModal({ jsx, useState, useEffect, useRef })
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

  const renderLiveWatchBanner = (workingStatus, liveDelta, onClearLiveDelta, extraMarginBottom = 0) => {
    if (workingStatus?.active) {
      const steps = Array.isArray(workingStatus.steps) ? workingStatus.steps : []
      return jsx('div', {
        role: 'status',
        'aria-live': 'polite',
        className: 'ql-live-strip-working',
        'data-qianlai-live-watch': 'working',
        style: {
          padding: '11px 16px',
          marginBottom: extraMarginBottom,
          borderRadius: 13,
          background: V11.greenTint,
          border: `1.5px solid ${V11.greenDeep}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          fontSize: 14,
          color: V11.ink,
          fontWeight: 700,
          flexShrink: 0,
        },
        children: [
          jsx('div', {
            style: { display: 'flex', alignItems: 'center', gap: 10 },
            children: [
              jsx('span', {
                className: 'ql-live-dot',
                'aria-hidden': true,
                style: { width: 10, height: 10, borderRadius: '50%', background: V11.greenDeep, flexShrink: 0 },
              }),
              jsx('span', { children: `左对话处理中 · ${workingStatus.label}` }),
            ],
          }),
          steps.length > 0 ? jsx('div', {
            'data-qianlai-live-steps': 'true',
            style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingLeft: 20 },
            children: steps.map((st, idx) => {
              const isRunning = st.status === 'running'
              const countSuffix = st.count && st.count > 1 ? ` ×${st.count}` : ''
              return jsx('span', {
                'data-qianlai-live-step': st.status,
                className: 'ql-num ql-soft-fade',
                style: {
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '2px 9px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: isRunning ? 700 : 600,
                  background: isRunning ? V11.white : 'rgba(255, 255, 255, 0.72)',
                  border: `1px solid ${isRunning ? V11.greenDeep : V11.greenBorder}`,
                  color: V11.ink,
                  transition: 'background-color 200ms ease, border-color 200ms ease',
                },
                children: [
                  isRunning
                    ? jsx('span', { className: 'ql-live-dot', 'aria-hidden': true, style: { width: 6, height: 6, borderRadius: '50%', background: V11.greenDeep } })
                    : jsx('span', { 'aria-hidden': true, style: { color: V11.greenDeep, fontWeight: 800, fontSize: 11.5 }, children: '✓' }),
                  `${st.label}${countSuffix}`,
                ],
              }, st.id || `st-${idx}`)
            }),
          }) : null,
        ],
      })
    }
    if (!liveDelta) return null
    return jsx('div', {
      role: 'status',
      'aria-live': 'polite',
      className: 'ql-live-strip-updated',
      'data-qianlai-live-watch': 'updated',
      style: {
        padding: '12px 16px',
        marginBottom: extraMarginBottom,
        borderRadius: 12,
        background: V11.greenTint,
        border: `1.5px solid ${V11.greenDeep}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        flexWrap: 'wrap',
        fontSize: 14.5,
        color: V11.ink,
        flexShrink: 0,
      },
      children: [
        jsx('div', {
          style: { display: 'inline-flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
          children: [
            jsx('span', {
              className: 'ql-live-dot',
              'aria-hidden': true,
              style: { width: 9, height: 9, borderRadius: '50%', background: V11.greenDeep, flexShrink: 0 },
            }),
            jsx('strong', { style: { fontSize: 14.5, fontWeight: 700, color: V11.ink }, children: '✓ 刚刚已自动同步' }),
            ...liveDelta.chips.map((chip, idx) => jsx('span', {
              className: 'ql-num',
              style: { ...v11BadgeStyle('neutral'), fontSize: 13, fontWeight: 650, padding: '4px 10px', background: V11.white, border: `1px solid ${V11.line}` },
              children: chip,
            }, `delta-${idx}`)),
          ],
        }),
        typeof onClearLiveDelta === 'function' ? jsx('button', {
          type: 'button',
          'aria-label': '关闭同步提示',
          onClick: onClearLiveDelta,
          style: { border: 'none', background: 'transparent', color: V11.ink, cursor: 'pointer', fontSize: 17, fontWeight: 700, lineHeight: 1, padding: '2px 6px' },
          children: '×',
        }) : null,
      ],
    })
  }

  function SubpageHeader({ sessionId, title, periodLabel, extraRight = null as unknown }) {
    return jsx('header', {
      className: 'ql-sub-head',
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flexWrap: 'wrap' },
          children: [
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost ql-sub-btn',
              'data-qianlai-back-home': true,
              onClick: () => workbenchClient.setSubpage(sessionId, 'home'),
              style: { ...V11_GHOST_BUTTON, padding: '6px 13px', display: 'inline-flex', alignItems: 'center', gap: 5 },
              children: [qlIcon(jsx, 'back', 15), '返回工作台'],
            }),
            jsx('h2', {
              className: 'ql-sub-title',
              style: { margin: 0, fontSize: 17, fontWeight: 700, color: primary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              children: title,
            }),
          ],
        }),
        jsx('div', {
          style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap' },
          children: [
            extraRight,
            periodLabel ? jsx('span', { className: 'ql-num', style: { ...v11BadgeStyle('neutral'), fontSize: 13, padding: '4px 11px', flexShrink: 0 }, children: periodLabel }) : null,
          ],
        }),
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
    const periods = snapshot.periods || []
    const menu = snapshot.menu || []
    const practice = snapshot.practice
    const showHeaderPractice = Boolean(
      practice &&
      !practice.allDone &&
      !practice.guideDismissed &&
      !practice.hasRealVouchers &&
      !practice.hasRealBusinessData &&
      !(snapshot.subpages?.archive?.materials?.length) &&
      snapshot.sankey?.mode === 'empty',
    )
    const changedSet = new Set(liveDelta?.changedKeys ?? [])
    const [showAllPeriods, setShowAllPeriods] = useState(false)
    const visiblePeriods = showAllPeriods ? periods : periods.slice(0, 4)
    const activePeriodIdx = visiblePeriods.findIndex(p => p.periodKey === snapshot.activePeriod)
    const usePeriodGlider = visiblePeriods.length > 0 && visiblePeriods.length <= 4 && !showAllPeriods && activePeriodIdx >= 0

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
        // 第 1 层：1221 白瓷柔光企业顶栏（纯黑官方 Logo 徽章 + 立体中性账期分段槽 + 品牌微绿老板简报焦点入口）
        jsx('header', {
          className: 'ql-wb-header',
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px 12px',
            padding: '10px 14px',
            borderRadius: 15,
            border: `1px solid ${V11.hairline}`,
            background: 'radial-gradient(ellipse 42% 150% at 3% 0%, rgba(154, 227, 109, 0.16) 0%, rgba(255, 255, 255, 0) 64%), #FFFFFF',
            boxShadow: V11_PORCELAIN_TILE_SHADOW,
            flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 210px' },
              children: [
                jsx('span', {
                  'aria-hidden': true,
                  style: {
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: 'linear-gradient(145deg, #EEF4E7 0%, #FFFFFF 100%)',
                    border: `1px solid ${V11.greenBorder}`,
                    boxShadow: 'inset 0 1px 0 #FFFFFF',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  },
                  children: qlBrandSymbol(jsx, 18),
                }),
                jsx('div', {
                  style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
                  children: [
                    jsx('strong', {
                      className: 'ql-wb-company',
                      style: { fontSize: 15, fontWeight: 800, color: primary, lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                      children: snapshot.company?.name || '张姐工作台',
                    }),
                    snapshot.company?.taxpayerIdentity ? jsx('span', {
                      className: 'ql-wb-meta',
                      style: { fontSize: 11.5, color: muted, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                      children: [snapshot.company.taxpayerIdentity, snapshot.company.accountingSystem].filter(Boolean).join(' · '),
                    }) : null,
                  ],
                }),
              ],
            }),
            jsx('div', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 7, flex: '0 1 auto', minWidth: 0, maxWidth: '100%', flexWrap: 'wrap' },
              children: [
                periods.length > 0 ? jsx('div', {
                  style: { display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
                  children: [
                    jsx('div', {
                      role: 'tablist',
                      'aria-label': '切换账期',
                      style: usePeriodGlider
                        ? {
                            position: 'relative',
                            display: 'inline-grid',
                            gridAutoFlow: 'column',
                            gridAutoColumns: '1fr',
                            gap: 0,
                            alignItems: 'center',
                            background: V11.segTrough,
                            border: `1px solid ${V11.hairline}`,
                            boxShadow: 'inset 0 1px 2px rgba(17, 24, 19, 0.05)',
                            padding: 3,
                            borderRadius: 11,
                          }
                        : {
                            display: 'inline-flex',
                            flexWrap: 'wrap',
                            gap: 2,
                            alignItems: 'center',
                            background: V11.segTrough,
                            border: `1px solid ${V11.hairline}`,
                            boxShadow: 'inset 0 1px 2px rgba(17, 24, 19, 0.05)',
                            padding: 3,
                            borderRadius: 11,
                          },
                      children: [
                        usePeriodGlider ? jsx('span', {
                          'aria-hidden': true,
                          className: 'ql-seg-glider',
                          style: {
                            position: 'absolute',
                            top: 3,
                            bottom: 3,
                            left: 3,
                            width: `calc((100% - 6px) / ${visiblePeriods.length})`,
                            borderRadius: 8,
                            background: surface,
                            boxShadow: V11_PORCELAIN_TAB_SHADOW,
                            transform: `translateX(${activePeriodIdx * 100}%)`,
                            pointerEvents: 'none',
                          },
                        }, 'period-glider') : null,
                        ...visiblePeriods.map(p => {
                          const active = p.periodKey === snapshot.activePeriod
                          return jsx('button', {
                            type: 'button',
                            role: 'tab',
                            className: 'ql-pill-tab',
                            'aria-selected': active,
                            'data-qianlai-period': p.periodKey,
                            disabled: loading,
                            onClick: () => void workbenchClient.refresh(sessionId, p.periodKey),
                            style: {
                              ...pillButton(active),
                              border: 'none',
                              borderRadius: 8,
                              padding: '4px 11px',
                              fontSize: 12,
                              fontWeight: 650,
                              whiteSpace: 'nowrap',
                              position: 'relative',
                              zIndex: 1,
                              background: usePeriodGlider ? 'transparent' : (active ? surface : 'transparent'),
                              color: active ? V11.ink : muted,
                              boxShadow: usePeriodGlider ? 'none' : (active ? V11_PORCELAIN_TAB_SHADOW : 'none'),
                              transition: 'color 200ms ease, background-color 200ms ease, box-shadow 200ms ease',
                            },
                            children: p.label + (p.closed ? ' · 已结' : ''),
                          }, p.periodKey)
                        }),
                      ],
                    }),
                    periods.length > 4 ? jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost',
                      onClick: () => setShowAllPeriods(prev => !prev),
                      style: { ...V11_GHOST_BUTTON, padding: '4px 9px', borderRadius: 8, fontSize: 11.5 },
                      children: showAllPeriods ? '收起' : `更多 (${periods.length - 4})`,
                    }, 'more-periods') : null,
                  ],
                }) : null,
                typeof onOpenBriefing === 'function' ? jsx('button', {
                  type: 'button',
                  className: 'ql-brief-entry',
                  'data-qianlai-open-briefing': 'home',
                  onClick: () => onOpenBriefing('month'),
                  style: {
                    font: 'inherit',
                    fontSize: 12.5,
                    fontWeight: 700,
                    padding: '5px 12px',
                    borderRadius: 10,
                    border: `1px solid ${V11.greenBorder}`,
                    background: 'radial-gradient(ellipse 92px 44px at 100% 0%, rgba(182, 239, 143, 0.52) 0%, rgba(182, 239, 143, 0.14) 54%, transparent 100%), linear-gradient(180deg, #FFFFFF 0%, #EEF4E7 100%)',
                    color: V11.ink,
                    boxShadow: V11_PORCELAIN_BTN_SHADOW,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    whiteSpace: 'nowrap',
                    transition: 'transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease',
                  },
                  children: [
                    jsx('span', { 'aria-hidden': true, style: { width: 6, height: 6, borderRadius: '50%', background: V11.greenDeep, flexShrink: 0 } }),
                    qlIcon(jsx, 'brief', 14),
                    '老板简报',
                  ],
                }) : null,
                showHeaderPractice && typeof onTogglePractice === 'function' ? jsx('button', {
                  type: 'button',
                  className: practiceOpen
                    ? 'ql-btn-primary'
                    : changedSet.has('practice') ? 'ql-porcelain-btn ql-live-changed' : 'ql-porcelain-btn',
                  'data-qianlai-open-practice': 'header',
                  'aria-expanded': Boolean(practiceOpen),
                  onClick: onTogglePractice,
                  style: practiceOpen
                    ? { ...V11_PRIMARY_BUTTON, padding: '5px 12px', fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }
                    : {
                        font: 'inherit',
                        fontSize: 12.5,
                        fontWeight: 600,
                        padding: '4px 10px',
                        borderRadius: 10,
                        border: `1px solid ${V11.hairline}`,
                        background: surface,
                        color: V11.ink,
                        boxShadow: V11_PORCELAIN_BTN_SHADOW,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        whiteSpace: 'nowrap',
                        transition: 'border-color 150ms ease, box-shadow 150ms ease',
                      },
                  children: practiceOpen
                    ? [
                        `收起演练${practice ? ` ${practice.completedCount}/${practice.totalCount}` : ''}`,
                        jsx('span', { 'aria-hidden': true, className: 'ql-chevron is-open', children: qlIcon(jsx, 'down', 13) }),
                      ]
                    : practice
                      ? (practice.allDone
                        ? [
                            jsx('span', { 'aria-hidden': true, style: { width: 6, height: 6, borderRadius: '50%', background: V11.greenDeep, flexShrink: 0 } }),
                            '演练 6/6',
                            jsx('span', { 'aria-hidden': true, className: 'ql-chevron', children: qlIcon(jsx, 'down', 12) }),
                          ]
                        : [
                            '新手演练',
                            jsx('span', {
                              className: 'ql-num',
                              style: {
                                padding: '1px 7px',
                                borderRadius: 999,
                                background: V11.greenTint,
                                color: V11.ink,
                                fontSize: 11,
                                fontWeight: 700,
                                lineHeight: 1.4,
                              },
                              children: `${practice.completedCount}/${practice.totalCount}`,
                            }),
                            jsx('span', { 'aria-hidden': true, className: 'ql-chevron', children: qlIcon(jsx, 'down', 12) }),
                          ])
                      : [
                          '新手演练',
                          jsx('span', { 'aria-hidden': true, className: 'ql-chevron', children: qlIcon(jsx, 'down', 12) }),
                        ],
                }) : null,
                jsx('button', {
                  type: 'button',
                  className: 'ql-porcelain-btn',
                  'data-qianlai-nav': 'profile',
                  onClick: () => workbenchClient.setSubpage(sessionId, 'profile'),
                  style: {
                    ...V11_GHOST_BUTTON,
                    padding: '5px 11px',
                    fontSize: 12.5,
                    border: `1px solid ${V11.hairline}`,
                    boxShadow: V11_PORCELAIN_BTN_SHADOW,
                  },
                  children: '企业档案 ›',
                }),
              ],
            }),
          ],
        }),

        // 实时变化与 AI 工作进度感知条
        renderLiveWatchBanner(workingStatus, liveDelta, onClearLiveDelta),

        // 新手演练轻量左对话投喂面板（仅在未正式入账、未跳过且未完成时从顶栏展开；正式用上后退场到企业档案页尾）
        showHeaderPractice ? jsx(OnboardingPracticeLauncher, {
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
        }) : null,

        // 第 2 层（绝对 C 位）：真账驱动浅白汇报 60fps 动态流光桑基图（自动拉伸铺满剩余视口高度，支持独立演示沙盘与下钻）
        snapshot.sankey ? jsx('div', {
          className: workingStatus?.active && workingStatus.activeTarget === 'sankey'
            ? 'ql-live-focus'
            : changedSet.has('sankey') ? 'ql-live-changed' : undefined,
          'data-qianlai-live-focus': workingStatus?.active && workingStatus.activeTarget === 'sankey' ? 'sankey' : undefined,
          style: {
            display: 'flex',
            flexDirection: 'column',
            flex: '1 1 auto',
            minHeight: 0,
            borderRadius: 18,
            border: changedSet.has('sankey') ? `1px solid ${V11.greenBorder}` : '1px solid transparent',
            transition: 'border-color 240ms ease, box-shadow 240ms ease',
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

        // 第 3 层：横排 4 格 1221 白瓷柔光底座（配 V1.1 分类浅底圆角徽标；操作引导统一收口在左侧对话区）
        jsx('nav', {
          'aria-label': '工作台明细入口',
          className: 'ql-wb-dock',
          style: { flexShrink: 0 },
          children: menu.map(row => {
            const vis = menuVisual(row.key, row.tone)
            const isFocusing = Boolean(workingStatus?.active && workingStatus.activeTarget === row.key)
            return jsx('button', {
              type: 'button',
              className: isFocusing
                ? 'ql-menu-card ql-live-focus'
                : changedSet.has(row.key) ? 'ql-menu-card ql-live-changed' : 'ql-menu-card',
              'data-qianlai-nav': row.key,
              'data-qianlai-live-focus': isFocusing ? row.key : undefined,
              onClick: () => workbenchClient.setSubpage(sessionId, row.key),
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                width: '100%',
                textAlign: 'left',
                padding: '11px 13px',
                borderRadius: 14,
                border: `1px solid ${isFocusing ? V11.greenDeep : V11.hairline}`,
                background: isFocusing ? V11.greenTint : surface,
                boxShadow: V11_PORCELAIN_TILE_SHADOW,
                color: primary,
                font: 'inherit',
                cursor: 'pointer',
                transition: 'border-color 200ms ease, background-color 240ms ease, transform 160ms ease, box-shadow 200ms ease',
              },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
                  children: [
                    jsx('span', {
                      className: 'ql-menu-title',
                      style: { display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 650, color: primary },
                      children: [
                        jsx('span', {
                          'aria-hidden': true,
                          style: { ...v11IconBadge(vis.iconTone, 22), borderRadius: 7 },
                          children: qlIcon(jsx, vis.icon, 12.5),
                        }),
                        row.title,
                      ],
                    }),
                    isFocusing
                      ? jsx('span', {
                          style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: V11.ink },
                          children: [
                            jsx('span', { className: 'ql-live-dot', 'aria-hidden': true, style: { width: 6, height: 6, borderRadius: '50%', background: V11.greenDeep } }),
                            '同步中',
                          ],
                        })
                      : jsx('span', { style: { color: V11.muted, display: 'inline-flex' }, children: qlIcon(jsx, 'chevron', 13) }),
                  ],
                }),
                jsx('div', {
                  className: 'ql-num ql-menu-value',
                  style: { fontSize: 14.5, fontWeight: 750, color: vis.badgeTone === 'attention' ? V11.coralDeep : primary, letterSpacing: '-0.02em' },
                  children: formatMoney(row.badge),
                }),
                jsx('div', {
                  className: 'ql-num ql-menu-sub',
                  style: { fontSize: 11.5, color: muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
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
      className: 'ql-subpage',
      'data-qianlai-workbench-view': 'progress',
      style: { display: 'grid', gap: 16 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.progress, periodLabel: activePeriodLabel }),
        data.exceptions?.length ? jsx('section', {
          'aria-label': '待您处理的例外事项',
          style: { display: 'grid', gap: 10 },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 7 },
              children: [
                jsx('span', { style: { color: V11.coralDeep, display: 'inline-flex' }, children: qlIcon(jsx, 'alert', 17) }),
                jsx('h3', { className: 'ql-sub-section-title', style: { margin: 0, fontSize: 15, fontWeight: 750, color: primary }, children: '待您处理（' + data.exceptions.length + '）' }),
              ],
            }),
            ...data.exceptions.map(ex => jsx('div', {
              className: 'ql-sub-card',
              style: { border, borderLeft: `3px solid ${V11.coralDeep}`, borderRadius: 12, padding: '15px 17px', background: surface, display: 'grid', gap: 9 },
              children: [
                jsx('strong', { className: 'ql-sub-body', style: { fontSize: 15, fontWeight: 750, color: V11.ink, overflowWrap: 'anywhere' }, children: ex.title }),
                jsx('p', { className: 'ql-sub-meta', style: { margin: 0, fontSize: 13.5, color: V11.body, lineHeight: 1.55, overflowWrap: 'anywhere' }, children: ex.detail }),
                jsx('div', {
                  style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 2 },
                  children: [
                    ex.secondaryActionLabel && ex.secondaryPrompt ? jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost ql-sub-btn',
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
                      className: 'ql-btn-primary ql-sub-btn',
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
          style: { display: 'grid', gap: 10 },
          children: data.items.map(item => jsx('div', {
            className: 'ql-sub-card',
            style: { border, borderRadius: 14, padding: '14px 16px', background: surface, display: 'grid', gap: 8 },
            children: [
              jsx('div', {
                className: 'ql-sub-row',
                children: [
                  jsx('strong', { className: 'ql-sub-body', style: { fontSize: 14.5, fontWeight: 750, color: primary }, children: item.title }),
                  badge(item.status === 'done' ? 'done' : item.status === 'attention' ? 'attention' : 'neutral', item.statusText),
                ],
              }),
              jsx('p', { className: 'ql-sub-meta', style: { margin: 0, fontSize: 13.5, color: muted, lineHeight: 1.55 }, children: item.detail }),
              item.prompt && item.status !== 'done' ? jsx('div', {
                style: { display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 2 },
                children: jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost ql-sub-btn',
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
          className: 'ql-sub-card ql-sub-meta',
          style: { border: `1px solid ${V11.greenBorder}`, borderRadius: 14, padding: '13px 16px', background: V11.greenTint, fontSize: 13.5, color: V11.body, display: 'grid', gap: 5 },
          children: data.hiddenNotes.map((note, idx) => jsx('p', { style: { margin: 0, lineHeight: 1.55 }, children: '• ' + note }, String(idx))),
        }) : null,
      ],
    })
  }

  function FundsSubpage({ sessionId, snapshot }) {
    const data = snapshot.subpages.funds
    const activePeriodLabel = snapshot.periods?.find(p => p.periodKey === snapshot.activePeriod)?.label || snapshot.activePeriod
    return jsx('div', {
      className: 'ql-subpage',
      'data-qianlai-workbench-view': 'funds',
      style: { display: 'grid', gap: 16 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.funds, periodLabel: activePeriodLabel }),
        jsx('div', {
          className: 'ql-sub-card',
          style: { border: `1px solid ${V11.blueBorder}`, borderRadius: 16, padding: '18px 20px', background: V11.blueTint, display: 'grid', gap: 6 },
          children: [
            jsx('span', { className: 'ql-sub-kpi-label', style: { fontSize: 13.5, color: V11.body, fontWeight: 600 }, children: '对公银行账户合计余额' }),
            jsx('strong', { className: 'ql-num', style: { fontSize: 28, fontWeight: 800, color: V11.ink, letterSpacing: '-0.02em' }, children: '¥' + formatMoney(data.totalBalance) }),
          ],
        }),
        data.personalAdvanceNote ? jsx('p', {
          role: 'note',
          className: 'ql-sub-meta',
          style: { margin: 0, border: `1px solid ${V11.greenBorder}`, borderRadius: 12, padding: '11px 15px', background: V11.greenTint, fontSize: 13.5, color: V11.ink, lineHeight: 1.55 },
          children: '✓ ' + data.personalAdvanceNote,
        }) : null,
        data.accounts.length ? jsx('section', {
          'aria-label': '各银行账户独立余额',
          style: { display: 'grid', gap: 10 },
          children: data.accounts.map(acct => jsx('div', {
            className: 'ql-sub-card',
            style: { border, borderRadius: 14, padding: '15px 17px', background: surface, display: 'grid', gap: 6 },
            children: [
              jsx('div', {
                className: 'ql-sub-row',
                children: [
                  jsx('strong', { className: 'ql-sub-body', style: { fontSize: 15, fontWeight: 750, color: primary }, children: acct.accountRef }),
                  jsx('strong', { className: 'ql-num ql-sub-kpi-val', style: { fontSize: 20, fontWeight: 800, color: primary }, children: '¥' + formatMoney(acct.balance) }),
                ],
              }),
              jsx('p', {
                className: 'ql-num ql-sub-meta',
                style: { margin: 0, fontSize: 13, color: muted },
                children: (acct.coveredFrom && acct.coveredTo ? `流水覆盖 ${acct.coveredFrom} 至 ${acct.coveredTo}` : '暂未导入本期流水') +
                  (acct.openingBalance !== null ? ` · 期初 ¥${formatMoney(acct.openingBalance)}` : '') +
                  (acct.unexplainedCount > 0 ? ` · 待核 ${acct.unexplainedCount} 笔` : ' · 已核齐'),
              }),
            ],
          }, acct.accountRef)),
        }) : jsx('p', { className: 'ql-sub-body', style: { margin: 0, fontSize: 14, color: muted }, children: '暂未导入对公银行对账单。' }),
        data.personalAdvances?.items?.length ? jsx('section', {
          'aria-label': '个人垫付往来余额',
          style: { display: 'grid', gap: 10 },
          children: [
            jsx('div', {
              className: 'ql-sub-row',
              style: { marginTop: 4 },
              children: [
                jsx('h3', { className: 'ql-sub-section-title', style: { margin: 0, fontSize: 15, fontWeight: 750, color: primary }, children: '个人垫付往来（不扣减银行户）' }),
                badge(data.personalAdvances.totalRemaining === '0.00' ? 'done' : 'attention',
                  data.personalAdvances.totalRemaining === '0.00' ? '已结清' : '待还 ¥' + formatMoney(data.personalAdvances.totalRemaining)),
              ],
            }),
            ...data.personalAdvances.items.map(item => jsx('div', {
              className: 'ql-sub-card',
              style: { border, borderRadius: 13, padding: '13px 15px', background: surface, display: 'grid', gap: 5 },
              children: [
                jsx('div', {
                  className: 'ql-sub-row',
                  children: [
                    jsx('span', { className: 'ql-sub-body', style: { fontWeight: 650, color: primary }, children: item.summary }),
                    jsx('strong', { className: 'ql-num ql-sub-body', style: { fontWeight: 750, color: item.remainingAmount === '0.00' ? V11.ink : V11.coralDeep }, children: item.remainingAmount === '0.00' ? '已还清' : '待还 ¥' + formatMoney(item.remainingAmount) }),
                  ],
                }),
                jsx('span', {
                  className: 'ql-num ql-sub-meta',
                  style: { fontSize: 12.5, color: muted },
                  children: item.sourceEvent + (item.creditor ? ' · ' + item.creditor : '') + ` · 原垫 ¥${formatMoney(item.originalAmount)} · 已还 ¥${formatMoney(item.repaidAmount)}`,
                }),
              ],
            }, item.sourceEvent)),
          ],
        }) : null,
        data.recentLines.length ? jsx('section', {
          'aria-label': '本期关键银行流水',
          style: { display: 'grid', gap: 9 },
          children: [
            jsx('h3', { className: 'ql-sub-section-title', style: { margin: '4px 0 0', fontSize: 15, fontWeight: 750, color: primary }, children: '本期流水明细' }),
            ...data.recentLines.map(line => jsx('div', {
              className: 'ql-sub-card',
              style: { border, borderRadius: 13, padding: '12px 15px', background: surface, display: 'grid', gap: 5 },
              children: [
                jsx('div', {
                  className: 'ql-sub-row',
                  children: [
                    jsx('span', { className: 'ql-sub-body', style: { fontWeight: 650, color: primary }, children: line.counterparty || line.description || line.accountRef }),
                    jsx('strong', { className: 'ql-num ql-sub-body', style: { fontWeight: 700, color: line.amount.startsWith('-') ? V11.danger : V11.ink }, children: formatMoney(line.amount) }),
                  ],
                }),
                jsx('div', {
                  className: 'ql-sub-row ql-sub-meta',
                  style: { color: muted, fontSize: 12.5 },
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
      className: 'ql-subpage',
      'data-qianlai-workbench-view': 'reports',
      style: { display: 'grid', gap: 16 },
      children: [
        jsx(SubpageHeader, {
          sessionId,
          title: WORKBENCH_SUBPAGE_TITLES.reports,
          periodLabel: activePeriodLabel,
          extraRight: typeof onOpenBriefing === 'function' ? jsx('button', {
            type: 'button',
            className: 'ql-btn-soft ql-sub-btn',
            'data-qianlai-open-briefing': 'reports',
            onClick: () => onOpenBriefing('month'),
            style: { ...V11_SOFT_GREEN_BUTTON, display: 'inline-flex', alignItems: 'center', gap: 5 },
            children: [qlIcon(jsx, 'brief', 14), '老板工作汇报'],
          }) : null,
        }),
        data.stale ? jsx('div', {
          className: 'ql-sub-card',
          style: { border: `1px solid ${V11.coralBorder}`, borderRadius: 14, padding: '14px 16px', background: V11.coralTint, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
          children: [
            jsx('p', { className: 'ql-sub-body', style: { margin: 0, fontSize: 14, color: V11.ink, lineHeight: 1.5, flex: '1 1 240px' }, children: data.staleReason || '账务已变动，建议重算新版财务报表。' }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary ql-sub-btn',
              onClick: () => workbenchClient.runAction(sessionId, {
                label: '重算新版报表',
                intent: 'send-prompt',
                prompt: `重算并生成 ${data.periodKey} 最新版月度财务报表`,
              }),
              style: V11_PRIMARY_BUTTON,
              children: '重算生成新版',
            }),
          ],
        }) : null,
        data.profitSummary ? jsx('div', {
          className: 'ql-sub-kpi-grid',
          children: [
            ['本月收入', data.profitSummary.revenue],
            ['本月费用', data.profitSummary.expense],
            ['本月利润', data.profitSummary.profit],
          ].map(([label, val]) => jsx('div', {
            className: 'ql-sub-card',
            style: { border, borderRadius: 14, padding: '14px 16px', background: surface, display: 'grid', gap: 5 },
            children: [
              jsx('span', { className: 'ql-sub-kpi-label', style: { fontSize: 13, color: muted }, children: label }),
              jsx('strong', { className: 'ql-num ql-sub-kpi-val', style: { fontSize: 20, fontWeight: 800, color: primary }, children: '¥' + formatMoney(val) }),
            ],
          }, label)),
        }) : null,
        jsx('section', {
          'aria-label': '已生成报表版本',
          style: { display: 'grid', gap: 10 },
          children: [
            jsx('h3', { className: 'ql-sub-section-title', style: { margin: 0, fontSize: 15, fontWeight: 750, color: primary }, children: '月度财务报表' }),
            ...(data.financialVersions.length === 0 && data.ledgerVersions.length === 0
              ? [jsx('div', {
                className: 'ql-sub-card ql-sub-row',
                style: { border, borderRadius: 14, padding: '14px 17px', background: surface },
                children: [
                  jsx('p', { className: 'ql-sub-body', style: { margin: 0, fontSize: 14, color: muted }, children: '本期尚未生成月度报表 XLSX。' }),
                  jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary ql-sub-btn',
                    onClick: () => workbenchClient.runAction(sessionId, {
                      label: '预览并生成报表',
                      intent: 'send-prompt',
                      prompt: `预览并生成 ${data.periodKey} 月度财务报表`,
                    }),
                    style: V11_PRIMARY_BUTTON,
                    children: '预览并生成报表',
                  }),
                ],
              }, 'empty-report')]
              : [
                ...data.financialVersions.map(ver => jsx('div', {
                  className: 'ql-sub-card ql-sub-row',
                  style: { border, borderRadius: 13, padding: '13px 16px', background: surface },
                  children: [
                    jsx('div', {
                      style: { display: 'grid', gap: 3, minWidth: 0, flex: '1 1 200px' },
                      children: [
                        jsx('span', { className: 'ql-sub-body', style: { fontSize: 14, fontWeight: 650, color: primary, overflowWrap: 'anywhere' }, children: ver.fileName }),
                        jsx('span', { className: 'ql-sub-meta', style: { fontSize: 12.5, color: ver.stale ? V11.coralDeep : muted }, children: ver.stale ? '已过期 · 建议重算新版' : ver.latest ? '最新版本' : '历史留存版本' }),
                      ],
                    }),
                    jsx('button', {
                      type: 'button',
                      className: ver.latest && !ver.stale ? 'ql-btn-primary ql-sub-btn' : 'ql-btn-ghost ql-sub-btn',
                      disabled: busyId === ver.id,
                      onClick: () => void handleDownload('financial', ver),
                      style: ver.latest && !ver.stale ? V11_PRIMARY_BUTTON : V11_GHOST_BUTTON,
                      children: busyId === ver.id ? '下载中…' : '下载 V' + ver.version,
                    }),
                  ],
                }, ver.id)),
                ...data.ledgerVersions.map(ver => jsx('div', {
                  className: 'ql-sub-card ql-sub-row',
                  style: { border, borderRadius: 13, padding: '13px 16px', background: surface },
                  children: [
                    jsx('span', { className: 'ql-sub-body', style: { fontSize: 14, color: primary, overflowWrap: 'anywhere', flex: '1 1 200px' }, children: ver.fileName }),
                    jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost ql-sub-btn',
                      disabled: busyId === ver.id,
                      onClick: () => void handleDownload('ledger-review', ver),
                      style: V11_GHOST_BUTTON,
                      children: busyId === ver.id ? '下载中…' : '下载明细 V' + ver.version,
                    }),
                  ],
                }, ver.id)),
              ]),
            dlMsg ? jsx('p', { role: 'status', className: 'ql-sub-meta', style: { margin: 0, fontSize: 13, color: V11.ink, background: V11.greenTint, padding: '8px 12px', borderRadius: 10 }, children: dlMsg }) : null,
          ],
        }),
        filingBrief ? jsx('section', {
          'aria-label': '本期报税作战单',
          'data-qianlai-tax-filing-board': 'true',
          style: { display: 'grid', gap: 12 },
          children: [
            // 顶部摘要条（V1.1 净白卡 + 左侧 3px 品牌绿细条）
            jsx('div', {
              className: 'ql-sub-card',
              style: {
                border,
                borderLeft: filingBrief.actionItems.length > 0 ? `3px solid ${V11.greenDeep}` : border,
                borderRadius: 14,
                padding: '15px 17px',
                background: surface,
                display: 'grid',
                gap: 8,
              },
              children: [
                jsx('div', {
                  className: 'ql-sub-row',
                  children: [
                    jsx('h3', { className: 'ql-sub-section-title', style: { margin: 0, fontSize: 15.5, fontWeight: 800, color: primary }, children: `本期报税清单 · ${filingBrief.filingMonthLabel}` }),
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
                jsx('p', { className: 'ql-sub-body', style: { margin: 0, fontSize: 14, fontWeight: 650, color: primary, lineHeight: 1.55 }, children: filingBrief.headline }),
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
                className: 'ql-sub-card',
                'data-qianlai-tax-action-card': item.taxKind,
                style: {
                  border,
                  borderLeft: item.urgency === 'overdue-unconfirmed' ? `3px solid ${V11.coralDeep}` : border,
                  borderRadius: 14,
                  padding: '16px 18px',
                  background: surface,
                  display: 'grid',
                  gap: 11,
                },
                children: [
                  jsx('div', {
                    className: 'ql-sub-row',
                    children: [
                      jsx('div', {
                        style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                        children: [
                          jsx('strong', { style: { fontSize: 16, fontWeight: 800, color: primary }, children: `${item.title} · ${item.periodKey}` }),
                          badge(readinessTone, item.readinessLabel),
                        ],
                      }),
                      badge(urgencyTone, item.urgencyLabel),
                    ],
                  }),
                  jsx('div', {
                    className: 'ql-num ql-sub-meta',
                    style: { fontSize: 13.5, color: muted, lineHeight: 1.5 },
                    children: `截止：${item.dueDate} · 入口：${item.portalName}`,
                  }),
                  item.officialCheck ? jsx('div', {
                    style: { display: 'flex', alignItems: 'center', gap: 6 },
                    children: badge(item.officialCheck.status === 'filed' ? 'done' : 'attention', item.officialCheck.label),
                  }) : null,
                  previewFigures.length > 0 ? jsx('div', {
                    className: 'ql-sub-kpi-grid',
                    children: previewFigures.map((fig, idx) => jsx('div', {
                      style: {
                        border,
                        borderRadius: 11,
                        padding: '10px 12px',
                        background: V11.paper,
                        display: 'grid',
                        gap: 3,
                      },
                      children: [
                        jsx('span', { className: 'ql-sub-meta', style: { fontSize: 12.5, color: muted }, children: fig.label }),
                        jsx('strong', { className: 'ql-num', style: { fontSize: 17, fontWeight: 800, color: primary }, children: fig.value }),
                      ],
                    }, `${fig.label}-${idx}`)),
                  }) : null,
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap', paddingTop: 2 },
                    children: [
                      jsx('button', {
                        type: 'button',
                        className: 'ql-btn-soft ql-sub-btn',
                        'data-qianlai-tax-open-guide': item.taxKind,
                        onClick: () => onOpenTaxGuide?.(item),
                        style: V11_SOFT_GREEN_BUTTON,
                        children: '看应填底稿与步骤',
                      }),
                      jsx('button', {
                        type: 'button',
                        className: 'ql-btn-primary ql-sub-btn',
                        'data-qianlai-tax-upload-receipt': item.taxKind,
                        onClick: () => workbenchClient.runAction(sessionId, { label: '上传回执消警', intent: 'pick-files' }),
                        style: V11_PRIMARY_BUTTON,
                        children: '上传回执消警',
                      }),
                    ],
                  }),
                ],
              }, `${item.taxKind}-${item.periodKey}`)
            }),

            // 2. 本月不用管 + 其他已认定税种合并为紧凑安心卡（默认收起）
            (filingBrief.exemptItems.length > 0 || filingBrief.otherObligations.length > 0) ? jsx('div', {
              className: 'ql-sub-card',
              'data-qianlai-tax-exempt-box': 'true',
              style: { border, borderRadius: 14, padding: '13px 16px', background: surface, display: 'grid', gap: 8 },
              children: [
                jsx('div', {
                  className: 'ql-sub-row',
                  children: [
                    jsx('strong', { className: 'ql-sub-body', style: { fontSize: 14, fontWeight: 750, color: primary }, children: `本月不用管（${filingBrief.exemptItems.length} 项）` }),
                    jsx('button', {
                      type: 'button',
                      className: 'ql-btn-ghost ql-sub-btn',
                      'data-qianlai-tax-toggle-exempt': true,
                      'aria-expanded': exemptExpanded,
                      onClick: () => setExemptExpanded((prev: boolean) => !prev),
                      style: { ...V11_GHOST_BUTTON, padding: '4px 12px', display: 'inline-flex', alignItems: 'center', gap: 5 },
                      children: [
                        exemptExpanded ? '收起说明' : '展开详情',
                        jsx('span', { 'aria-hidden': true, className: exemptExpanded ? 'ql-chevron is-open' : 'ql-chevron', children: qlIcon(jsx, 'down', 13) }),
                      ],
                    }),
                  ],
                }),
                !exemptExpanded
                  ? jsx('p', {
                    className: 'ql-num ql-sub-meta ql-soft-fade',
                    style: { margin: 0, fontSize: 13, color: muted, lineHeight: 1.55 },
                    children: [
                      ...filingBrief.exemptItems.map(e => `${e.title}${e.nextDueDate ? `（下次 ${e.nextDueDate}）` : ''}`),
                      ...filingBrief.otherObligations.map(ob => `${ob.taxItem}${ob.filingCycle ? `（${ob.filingCycle}）` : ''}`),
                    ].join(' · '),
                  }, 'exempt-summary')
                  : jsx('div', {
                    className: 'ql-drawer-down',
                    style: { display: 'grid', gap: 9, paddingTop: 2 },
                    children: [
                      ...filingBrief.exemptItems.map((e, idx) => jsx('div', {
                        style: { borderTop: border, paddingTop: 9, display: 'grid', gap: 4 },
                        children: [
                          jsx('div', {
                            className: 'ql-sub-row',
                            children: [
                              jsx('strong', { className: 'ql-sub-body', style: { fontSize: 13.5, color: primary }, children: e.title }),
                              e.nextDueDate ? badge('neutral', `下次 ${e.nextPeriodKey ?? ''} · ${e.nextDueDate}`) : badge('neutral', '本月免管'),
                            ],
                          }),
                          jsx('p', { className: 'ql-sub-meta', style: { margin: 0, fontSize: 13, color: muted, lineHeight: 1.5 }, children: e.reason }),
                          e.previewSummary ? jsx('p', { className: 'ql-num ql-sub-meta', style: { margin: 0, fontSize: 12.5, color: V11.body }, children: e.previewSummary }) : null,
                        ],
                      }, `${e.taxKind}-${idx}`)),
                      ...filingBrief.otherObligations.map((ob, idx) => jsx('p', {
                        className: 'ql-sub-meta',
                        style: { margin: 0, borderTop: border, paddingTop: 8, fontSize: 13, color: ob.dueThisMonth ? primary : muted, lineHeight: 1.5 },
                        children: `• ${ob.taxItem}${ob.filingCycle ? `（${ob.filingCycle}）` : ''}：${ob.note}`,
                      }, `${ob.taxItem}-${idx}`)),
                    ],
                  }),
              ],
            }) : null,

            // 3. 已归档回执（绿标不重催）
            filingBrief.filedItems.length > 0 ? jsx('div', {
              'data-qianlai-tax-filed-box': 'true',
              style: { display: 'grid', gap: 8 },
              children: filingBrief.filedItems.map((f, idx) => jsx('div', {
                className: 'ql-sub-card',
                style: { border: `1px solid ${V11.greenBorder}`, borderRadius: 13, padding: '12px 15px', background: V11.greenTint, display: 'grid', gap: 4 },
                children: [
                  jsx('div', {
                    className: 'ql-sub-row',
                    children: [
                      jsx('strong', { className: 'ql-sub-body', style: { fontSize: 14, color: primary }, children: `${f.title} · ${f.periodKey}` }),
                      badge('done', '已报归档（不重催）'),
                    ],
                  }),
                  jsx('p', {
                    className: 'ql-num ql-sub-meta',
                    style: { margin: 0, fontSize: 13, color: V11.body },
                    children: `回执：${f.receiptName}${f.filedDate ? ` · ${f.filedDate}` : ''}${f.amount ? ` · ¥${f.amount}` : ''}`,
                  }),
                ],
              }, `${f.taxKind}-${f.periodKey}-${idx}`)),
            }) : null,

            // 4. 官方只读核对入口（简洁一行）
            jsx('div', {
              className: 'ql-sub-card ql-sub-row',
              'data-qianlai-tax-sandbox-check': 'true',
              style: { border, borderRadius: 13, padding: '13px 16px', background: surface },
              children: [
                jsx('div', {
                  style: { display: 'grid', gap: 3, flex: '1 1 240px', minWidth: 0 },
                  children: [
                    jsx('strong', {
                      className: 'ql-sub-body',
                      style: { fontSize: 14, fontWeight: 700, color: primary },
                      children: filingBrief.sandboxCheck.supported
                        ? `${filingBrief.sandboxCheck.regionLabel}只读核对`
                        : '核实税局「本期应申报」清单',
                    }),
                    jsx('p', {
                      className: 'ql-sub-meta',
                      style: { margin: 0, fontSize: 13, color: muted, lineHeight: 1.5 },
                      children: filingBrief.sandboxCheck.latest
                        ? `最近核对（${filingBrief.sandboxCheck.latest.checkedAt.slice(0, 16).replace('T', ' ')}）：${filingBrief.sandboxCheck.latest.summary}`
                        : filingBrief.sandboxCheck.reason,
                    }),
                    sandboxErr ? jsx('p', { role: 'alert', style: { margin: 0, fontSize: 13, color: V11.coralDeep }, children: sandboxErr }) : null,
                  ],
                }),
                filingBrief.sandboxCheck.supported && typeof onStartTaxFilingCheck === 'function'
                  ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-ghost ql-sub-btn',
                    'data-qianlai-tax-start-sandbox-check': 'true',
                    disabled: sandboxBusy,
                    onClick: () => void handleStartSandboxCheck(),
                    style: { ...V11_GHOST_BUTTON, flexShrink: 0 },
                    children: sandboxBusy ? '正在打开沙箱…' : '只读核对「本期应申报」',
                  })
                  : jsx('button', {
                    type: 'button',
                    className: 'ql-btn-ghost ql-sub-btn',
                    'data-qianlai-tax-upload-screenshot': 'true',
                    onClick: () => workbenchClient.runAction(sessionId, { label: '发税务截图核对', intent: 'pick-files' }),
                    style: { ...V11_GHOST_BUTTON, flexShrink: 0 },
                    children: '发税务截图核对',
                  }),
              ],
            }),

            jsx('p', {
              style: { margin: 0, fontSize: 12, color: V11.weak, lineHeight: 1.5 },
              children: filingBrief.complianceNotice,
            }),
          ],
        }) : data.taxItems.length ? jsx('section', {
          'aria-label': '报税进度与已报回执',
          style: { display: 'grid', gap: 10 },
          children: [
            jsx('h3', { className: 'ql-sub-section-title', style: { margin: '4px 0 0', fontSize: 15, fontWeight: 750, color: primary }, children: '报税与回执状态' }),
            ...data.taxItems.map((tax, i) => jsx('div', {
              className: 'ql-sub-card',
              style: { border, borderRadius: 13, padding: '13px 16px', background: surface, display: 'grid', gap: 5 },
              children: [
                jsx('div', {
                  className: 'ql-sub-row',
                  children: [
                    jsx('strong', { className: 'ql-sub-body', style: { fontSize: 14.5, color: primary }, children: tax.title + ' · ' + tax.period }),
                    badge(tax.status === 'filed' ? 'done' : tax.status === 'upcoming' ? 'blue' : 'attention', tax.statusText),
                  ],
                }),
                jsx('p', { className: 'ql-num ql-sub-meta', style: { margin: 0, fontSize: 13, color: muted, lineHeight: 1.5 }, children: (tax.dueDate ? '日期：' + tax.dueDate + ' · ' : '') + tax.note }),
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
      className: 'ql-subpage',
      'data-qianlai-workbench-view': 'archive',
      style: { display: 'grid', gap: 16 },
      children: [
        jsx(SubpageHeader, {
          sessionId,
          title: WORKBENCH_SUBPAGE_TITLES.archive,
          periodLabel: data.count + ' 份原件',
          extraRight: jsx('button', {
            type: 'button',
            className: 'ql-btn-primary ql-sub-btn',
            onClick: () => workbenchClient.runAction(sessionId, { label: '上传新材料', intent: 'pick-files' }),
            style: V11_PRIMARY_BUTTON,
            children: '上传新材料',
          }),
        }),
        data.files.length ? jsx('section', {
          'aria-label': '已归档原件清单',
          style: { display: 'grid', gap: 9 },
          children: data.files.map(file => jsx('div', {
            className: 'ql-sub-card',
            style: { border, borderRadius: 13, padding: '13px 16px', background: surface, display: 'grid', gap: 5 },
            children: [
              jsx('div', {
                className: 'ql-sub-row',
                children: [
                  jsx('strong', { className: 'ql-sub-body', style: { fontSize: 14.5, color: primary, overflowWrap: 'anywhere' }, children: file.name }),
                  badge(file.status === '已读取归档' ? 'done' : 'attention', file.category),
                ],
              }),
              jsx('span', { className: 'ql-num ql-sub-meta', style: { fontSize: 13, color: muted }, children: (file.period ? '属期 ' + file.period + ' · ' : '') + file.status }),
            ],
          }, String(file.id))),
        }) : jsx('p', { className: 'ql-sub-body', style: { margin: 0, fontSize: 14, color: muted }, children: '上传发票、银行流水或合同时会自动按类别归档留存。' }),
      ],
    })
  }

  function ProfileSubpage({ sessionId, snapshot, onCompletePractice }) {
    const summary = snapshot.company?.onboardingSummary || []
    const [practiceOpen, setPracticeOpen] = useState(false)
    return jsx('div', {
      className: 'ql-subpage',
      'data-qianlai-workbench-view': 'profile',
      style: { display: 'grid', gap: 16 },
      children: [
        jsx(SubpageHeader, { sessionId, title: WORKBENCH_SUBPAGE_TITLES.profile }),
        jsx('dl', {
          className: 'ql-sub-card',
          style: { display: 'grid', gap: '16px 20px', margin: 0, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', border, borderRadius: 14, padding: 18, background: surface },
          children: summary.map(item => jsx('div', {
            children: [
              jsx('dt', { className: 'ql-sub-meta', style: { fontSize: 13, color: muted }, children: item.label }),
              jsx('dd', { className: 'ql-num ql-sub-body', style: { margin: '4px 0 0', fontSize: 15, fontWeight: 700, color: primary, overflowWrap: 'anywhere' }, children: item.value }),
            ],
          }, item.label)),
        }),
        snapshot.onboardingBrief && typeof workbenchClient.openBrief === 'function' ? jsx('div', {
          style: { display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' },
          children: [
            jsx('button', {
              type: 'button',
              className: 'ql-btn-ghost ql-sub-btn',
              onClick: () => workbenchClient.openBrief(sessionId, 'onepage'),
              style: V11_GHOST_BUTTON,
              children: '打开一页总览 / 存 PDF',
            }),
            jsx('button', {
              type: 'button',
              className: 'ql-btn-primary ql-sub-btn',
              onClick: () => workbenchClient.openBrief(sessionId, 'steps'),
              style: V11_PRIMARY_BUTTON,
              children: '重看张姐接账汇报',
            }),
          ],
        }) : null,
        jsx('p', {
          className: 'ql-sub-meta',
          style: { margin: 0, fontSize: 13.5, color: muted, lineHeight: 1.6 },
          children: '如需修改企业档案中的某一项（如发薪日、银行尾号或新增银行账户），直接在聊天里告诉张姐即可单项更正，无需重新建档。',
        }),
        snapshot.practice ? jsx('section', {
          'aria-label': '新手功能示范回顾',
          style: {
            borderTop: `1px solid ${V11.lineSoft}`,
            paddingTop: 14,
            display: 'grid',
            gap: 10,
          },
          children: [
            jsx('div', {
              className: 'ql-sub-row',
              children: [
                jsx('span', {
                  className: 'ql-sub-meta',
                  style: { fontSize: 13, color: muted },
                  children: '新同事接手或想重温功能示范时，可在此随时调出（绝不写入正式账本）：',
                }),
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  'data-qianlai-profile-practice-toggle': 'true',
                  'aria-expanded': Boolean(practiceOpen),
                  onClick: () => setPracticeOpen((prev: boolean) => !prev),
                  style: {
                    ...V11_GHOST_BUTTON,
                    padding: '5px 11px',
                    fontSize: 12.5,
                    color: muted,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  },
                  children: [
                    practiceOpen ? '收起新手演练' : '重看新手演练',
                    jsx('span', { 'aria-hidden': true, className: practiceOpen ? 'ql-chevron is-open' : 'ql-chevron', children: qlIcon(jsx, 'down', 12) }),
                  ],
                }),
              ],
            }),
            jsx(OnboardingPracticeLauncher, {
              open: Boolean(practiceOpen),
              practice: snapshot.practice,
              onClose: () => setPracticeOpen(false),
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
          ],
        }) : null,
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

    const practiceStillActive = Boolean(
      snapshot?.practice &&
      !snapshot.practice.allDone &&
      !snapshot.practice.guideDismissed &&
      !snapshot.practice.hasRealVouchers &&
      !snapshot.practice.hasRealBusinessData &&
      !(snapshot.subpages?.archive?.materials?.length) &&
      snapshot.sankey?.mode === 'empty',
    )
    useEffect(() => {
      if (!practiceStillActive && practiceOpen) {
        setPracticeOpen(false)
      }
    }, [practiceStillActive, practiceOpen])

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
      : subpage === 'profile' ? jsx(ProfileSubpage, { sessionId, snapshot, onCompletePractice })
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
        background: 'radial-gradient(ellipse 68% 30% at 8% 0%, rgba(154, 227, 109, 0.11) 0%, rgba(244, 245, 244, 0) 65%), #F4F5F4',
        color: primary,
        fontSize: 14,
        display: 'flex',
        flexDirection: 'column',
      },
      children: [
        subpage !== 'home' ? renderLiveWatchBanner(state.workingStatus, state.liveDelta, () => workbenchClient.clearLiveDelta?.(sessionId), 12) : null,
        jsx('div', {
          className: subpage === 'home' ? 'ql-view-back' : 'ql-view-enter',
          style: { display: 'flex', flexDirection: 'column', flex: '1 0 auto', minHeight: 0 },
          children: activeView,
        }, `wb-view-${subpage}`),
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
          onActionPrompt: (prompt: string, label: string) => {
            briefingSeq.current += 1
            setBriefingLoading(false)
            setBriefingOpen(false)
            workbenchClient.runAction(sessionId, { label, intent: 'send-prompt', prompt })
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
