/**
 * 建档完成 → 进入工作台之间的居中宽幅《张姐接账汇报》预览弹层。
 * 遵循向上汇报「结论先行、3 秒扫读、一屏只讲一件事」原则 + 《钱来品牌视觉规范 V1.1》：
 * - 默认 5 步分步轻汇报（01 摸清底账 → 02 节奏我盯 → 03 本地贴士 → 04 记账标准 → 05 马上开干），零滚动、零作文；
 * - 支持一键切换「一页总览」并调用原生打印 / 存为 PDF；
 * - 使用原生 Top-Layer <dialog>.showModal()，确保在 DSH 多栏布局中始终居中浮于全窗口之上。
 */
import {
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_INK_BUTTON,
  V11_PORCELAIN_TAB_SHADOW,
  V11_PRIMARY_BUTTON,
  v11IconBadge,
} from './brand-v11.js'
import type { OnboardingBrief } from './rpc-contracts.js'

const STEP_LABELS = ['01 摸清底账', '02 节奏我盯', '03 本地贴士', '04 记账标准', '05 马上开干'] as const

export interface OnboardingBriefAssets {
  readonly avatar: string
  readonly welcome: string
  readonly explain: string
  readonly reassure: string
  readonly logoHorizontal: string
  readonly logoSymbol: string
}

export function createOnboardingBriefModal({
  jsx,
  useState,
  useEffect,
  useRef,
  assets,
}: {
  jsx: (type: unknown, props: Record<string, unknown>, key?: string | number) => unknown
  useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  useRef: <T>(initial: T) => { current: T }
  assets: OnboardingBriefAssets
}) {
  return function OnboardingBriefModal({
    open,
    brief,
    initialMode = 'steps',
    onClose,
    onEnterWorkbench,
  }: {
    open: boolean
    brief: OnboardingBrief | null | undefined
    initialMode?: 'steps' | 'onepage'
    onClose: () => void
    onEnterWorkbench: (prompt?: string) => void
  }) {
    const dialogRef = useRef<HTMLDialogElement | null>(null)
    const [mode, setMode] = useState<'steps' | 'onepage'>(initialMode)
    const [step, setStep] = useState(0)
    const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next')

    const goToStep = (next: number) => {
      const clamped = Math.max(0, Math.min(4, next))
      setSlideDir(clamped >= step ? 'next' : 'prev')
      setStep(clamped)
    }

    useEffect(() => {
      if (open) {
        setMode(initialMode)
        setStep(0)
        setSlideDir('next')
      }
    }, [open, initialMode])

    useEffect(() => {
      const dialog = dialogRef.current
      if (!dialog) return
      if (open && brief) {
        if (!dialog.open && typeof dialog.showModal === 'function') {
          dialog.showModal()
          dialog.focus?.({ preventScroll: true })
        }
      } else if (dialog.open && typeof dialog.close === 'function') {
        dialog.close()
      }
    }, [open, brief])

    useEffect(() => {
      if (!open || !brief) return undefined
      const onKeyDown = (event: KeyboardEvent) => {
        if (mode !== 'steps') return
        if (event.key === 'ArrowRight') {
          setSlideDir('next')
          setStep(prev => Math.min(4, prev + 1))
        } else if (event.key === 'ArrowLeft') {
          setSlideDir('prev')
          setStep(prev => Math.max(0, prev - 1))
        }
      }
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }
      return undefined
    }, [open, brief, mode])

    if (!open || !brief) return null

    const triggerPrint = () => {
      setMode('onepage')
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.add('ql-printing-brief')
        const cleanup = () => document.body.classList.remove('ql-printing-brief')
        window.addEventListener?.('afterprint', cleanup, { once: true })
        window.setTimeout(() => {
          window.print?.()
          window.setTimeout(cleanup, 1200)
        }, 120)
      }
    }

    const segBtn = (active: boolean) => ({
      border: 0,
      background: active ? V11.white : 'transparent',
      color: active ? V11.ink : V11.body,
      padding: '4px 10px',
      borderRadius: 7,
      fontSize: 12,
      fontWeight: active ? 650 : 500,
      cursor: 'pointer',
      whiteSpace: 'nowrap' as const,
      boxShadow: active ? '0 1px 2px rgba(26, 28, 26, 0.08)' : 'none',
    })

    const slideHeader = (kicker: string, titleLines: [string, string], sub: string, num: string, hasCheck = false) =>
      jsx('div', {
        style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 18 },
        children: [
          jsx('div', {
            children: [
              jsx('span', {
                style: {
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontSize: 11, fontWeight: 700, color: V11.ink, background: V11.green,
                  padding: '3px 10px', borderRadius: 999, marginBottom: 10,
                },
                children: hasCheck ? [qlIcon(jsx, 'check', 13), kicker] : kicker,
              }),
              jsx('h2', {
                style: { margin: 0, fontSize: 24, lineHeight: 1.26, fontWeight: 750, letterSpacing: '-0.025em', color: V11.ink },
                children: [titleLines[0], jsx('br', {}, 'br'), titleLines[1]],
              }),
              jsx('p', { style: { margin: '8px 0 0', fontSize: 13.5, color: V11.body, lineHeight: 1.5 }, children: sub }),
            ],
          }),
          jsx('span', {
            className: 'ql-num',
            style: { fontFamily: '"SFMono-Regular", Consolas, monospace', fontSize: 12.5, fontWeight: 700, color: V11.muted, paddingTop: 2, flexShrink: 0 },
            children: num,
          }),
        ],
      })

    const renderSlide = () => {
      if (step === 0) {
        const tiles: Array<[string, string, string]> = [
          ['成立时间', brief.establishedOn, brief.startMonth + ' 起账'],
          ['纳税人身份', brief.taxpayerIdentity, brief.taxSub],
          ['发薪与社保', brief.payrollTitle, brief.payrollSub],
          ['对公银行户', brief.bankTitle, brief.bankSub],
        ]
        return [
          slideHeader(
            '建档已完成',
            ['老板，档案建好了', '公司底细我已摸清'],
            `刚才核对完${brief.taxSourceLabel}，${brief.companyName}专属账本已就绪。`,
            '01 / 05',
            true,
          ),
          jsx('div', {
            className: 'ql-brief-s1-grid',
            style: { display: 'grid', gridTemplateColumns: '1.35fr 0.85fr', gap: 18, alignItems: 'stretch' },
            children: [
              jsx('div', {
                style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
                children: tiles.map(([k, v, s]) => jsx('div', {
                  style: { background: V11.paper, border: `1px solid ${V11.lineSoft}`, borderRadius: 14, padding: '13px 15px', display: 'flex', flexDirection: 'column', justifyContent: 'center' },
                  children: [
                    jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: k }),
                    jsx('span', { className: 'ql-num', style: { fontSize: 17.5, fontWeight: 750, color: V11.ink, marginTop: 4, lineHeight: 1.25, overflowWrap: 'anywhere' }, children: v }),
                    jsx('span', { style: { fontSize: 11.5, color: V11.body, marginTop: 3, overflowWrap: 'anywhere' }, children: s }),
                  ],
                }, k)),
              }),
              jsx('div', {
                className: 'ql-brief-pose-hide',
                style: {
                  background: V11.greenGrad, borderRadius: 16, padding: '14px 12px 0',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end',
                  position: 'relative', overflow: 'hidden', minHeight: 220,
                },
                children: [
                  jsx('span', {
                    style: {
                      position: 'absolute', top: 12, left: 12, background: 'rgba(255,255,255,0.9)',
                      color: V11.ink, fontSize: 11, fontWeight: 650, padding: '3px 10px', borderRadius: 999,
                    },
                    children: '财务顾问 · 张姐',
                  }),
                  jsx('img', {
                    src: assets.welcome,
                    alt: '钱来张姐微笑致意',
                    style: { width: 196, maxWidth: '100%', height: 'auto', display: 'block', marginTop: 18 },
                  }),
                ],
              }),
            ],
          }),
          jsx('div', {
            style: {
              marginTop: 14, padding: '10px 14px', background: V11.greenTint, borderRadius: 10,
              fontSize: 13, color: V11.ink, fontWeight: 560, display: 'flex', alignItems: 'center', gap: 8,
            },
            children: [qlIcon(jsx, 'spark', 15), '平时，您管赚钱；到了月底，我帮您把钱、税、报表全捋清楚。'],
          }),
        ]
      }

      if (step === 1) {
        const cards = [
          { freq: '每月', date: brief.cadence.monthlyDate, items: brief.cadence.monthlyItems, bg: V11.greenTint, dot: V11.greenDeep },
          { freq: '每季度', date: brief.cadence.quarterlyDate, items: brief.cadence.quarterlyItems, bg: V11.blueTint, dot: V11.blueDeep },
          { freq: '每年度', date: brief.cadence.yearlyDate, items: brief.cadence.yearlyItems, bg: V11.purpleTint, dot: V11.purpleDeep },
        ]
        return [
          slideHeader(
            '全年自动节奏',
            ['月、季、年的固定工作', '您不用催我，到点我会干'],
            '已按您公司实际税种排好日程，每个关键节点提前 3 天提醒确认。',
            '02 / 05',
          ),
          jsx('div', {
            className: 'ql-brief-s2-wrap',
            style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 },
            children: cards.map(card => jsx('div', {
              style: { border: `1px solid ${V11.line}`, borderRadius: 15, overflow: 'hidden', background: V11.white, display: 'flex', flexDirection: 'column' },
              children: [
                jsx('div', {
                  style: { padding: '13px 15px 11px', background: card.bg, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('span', { style: { fontSize: 12, fontWeight: 700, color: V11.ink }, children: card.freq }),
                    jsx('span', { className: 'ql-num', style: { fontSize: 20, fontWeight: 800, color: V11.ink, letterSpacing: '-0.02em' }, children: card.date }),
                  ],
                }),
                jsx('ul', {
                  style: { listStyle: 'none', margin: 0, padding: '13px 15px 15px', display: 'flex', flexDirection: 'column', gap: 9 },
                  children: card.items.map(text => jsx('li', {
                    style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: V11.ink },
                    children: [
                      jsx('span', { 'aria-hidden': true, style: { width: 7, height: 7, borderRadius: '50%', background: card.dot, flexShrink: 0 } }),
                      text,
                    ],
                  }, text)),
                }),
              ],
            }, card.freq)),
          }),
          jsx('div', {
            style: {
              marginTop: 14, background: V11.paper, border: `1px solid ${V11.lineSoft}`, borderRadius: 14,
              padding: '10px 15px', display: 'flex', alignItems: 'center', gap: 13,
            },
            children: [
              jsx('img', {
                src: assets.reassure,
                alt: '钱来张姐',
                style: { width: 50, height: 50, borderRadius: '50%', objectFit: 'cover', background: V11.greenTint, border: `2px solid ${V11.white}`, flexShrink: 0 },
              }),
              jsx('div', {
                children: [
                  jsx('strong', { style: { display: 'block', fontSize: 13.5, color: V11.ink }, children: '“这些您都不需要催我，我会按时主动准备。”' }),
                  jsx('span', { style: { fontSize: 12, color: V11.body }, children: '正式缴税与申报提交仍由您本人最终确认，账目透明不黑盒。' }),
                ],
              }),
            ],
          }),
        ]
      }

      if (step === 2) {
        return [
          slideHeader(
            '属地办税贴士',
            [`您注册在${brief.regionLabel}`, '本地这 3 件事我帮您盯着'],
            '整理好了当地税务系统最容易忽略的注意事项与官方咨询热线。',
            '03 / 05',
          ),
          jsx('div', {
            className: 'ql-brief-s3-grid',
            style: { display: 'grid', gridTemplateColumns: '1.4fr 0.9fr', gap: 14, alignItems: 'stretch' },
            children: [
              jsx('div', {
                style: { display: 'flex', flexDirection: 'column', gap: 10 },
                children: brief.localTax.tips.map((tip, idx) => jsx('div', {
                  style: { background: V11.paper, border: `1px solid ${V11.lineSoft}`, borderRadius: 13, padding: '13px 15px', display: 'flex', alignItems: 'center', gap: 12 },
                  children: [
                    jsx('span', {
                      style: {
                        width: 26, height: 26, borderRadius: 8, background: V11.green, color: V11.ink,
                        fontFamily: '"SFMono-Regular", Consolas, monospace', fontSize: 11.5, fontWeight: 800,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                      },
                      children: '0' + (idx + 1),
                    }),
                    jsx('div', {
                      children: [
                        jsx('strong', { style: { display: 'block', fontSize: 13.5, color: V11.ink }, children: tip.title }),
                        jsx('span', { style: { display: 'block', fontSize: 12, color: V11.body, marginTop: 2 }, children: tip.summary }),
                      ],
                    }),
                  ],
                }, tip.title)),
              }),
              jsx('div', {
                style: {
                  background: V11.ink, color: V11.white, borderRadius: 16, padding: '20px 18px',
                  display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12,
                },
                children: [
                  jsx('span', {
                    style: {
                      display: 'inline-flex', alignSelf: 'flex-start', padding: '4px 10px', borderRadius: 999,
                      background: 'rgba(154, 227, 109, 0.18)', color: V11.green, fontSize: 11, fontWeight: 650,
                    },
                    children: '官方税务咨询热线',
                  }),
                  jsx('div', {
                    children: [
                      jsx('div', { className: 'ql-num', style: { fontSize: 38, fontWeight: 800, letterSpacing: '-0.03em', color: V11.green, lineHeight: 1.05 }, children: brief.localTax.hotline }),
                      jsx('div', { style: { fontSize: 12.5, color: '#E2E6DF', marginTop: 8, lineHeight: 1.5 }, children: brief.localTax.hotlineNote }),
                    ],
                  }),
                  jsx('div', {
                    style: { fontSize: 11.5, color: '#B5BCB1', paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.14)', lineHeight: 1.5 },
                    children: ['主管税务机关：', jsx('br', {}, 'br'), brief.taxAuthority],
                  }),
                ],
              }),
            ],
          }),
        ]
      }

      if (step === 3) {
        const badgeBg = (tone: 'green' | 'blue' | 'purple') =>
          tone === 'green' ? V11.greenTint : tone === 'blue' ? V11.blueTint : V11.purpleTint
        return [
          slideHeader(
            '同行规范做法',
            ['同类型公司怎么记账', '我也按这套标准给您做'],
            `统一执行《${brief.accountingSystem}》，干净规范，查账、融资、转一般户都能认。`,
            '04 / 05',
          ),
          jsx('div', {
            className: 'ql-brief-s4-grid',
            style: { display: 'grid', gridTemplateColumns: '0.78fr 1.42fr', gap: 16, alignItems: 'stretch' },
            children: [
              jsx('div', {
                className: 'ql-brief-pose-hide',
                style: {
                  background: V11.paper, border: `1px solid ${V11.lineSoft}`, borderRadius: 16, padding: '14px 12px 0',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden',
                },
                children: [
                  jsx('span', {
                    style: { background: V11.white, border: `1px solid ${V11.line}`, borderRadius: 999, padding: '3px 11px', fontSize: 11.5, fontWeight: 650, color: V11.ink, marginBottom: 8 },
                    children: brief.accountingSystem,
                  }),
                  jsx('img', { src: assets.explain, alt: '钱来张姐讲解', style: { width: 195, maxWidth: '100%', height: 'auto', display: 'block' } }),
                ],
              }),
              jsx('div', {
                style: { display: 'flex', flexDirection: 'column', gap: 10 },
                children: brief.bookkeepingHighlights.map(item => jsx('div', {
                  style: {
                    background: V11.white, border: `1px solid ${V11.line}`, borderRadius: 13, padding: '12px 15px',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                  },
                  children: [
                    jsx('div', {
                      children: [
                        jsx('strong', { style: { display: 'block', fontSize: 14, color: V11.ink }, children: item.title }),
                        jsx('span', { style: { display: 'block', fontSize: 12, color: V11.body, marginTop: 2 }, children: item.summary }),
                      ],
                    }),
                    jsx('span', {
                      style: {
                        flexShrink: 0, padding: '6px 10px', borderRadius: 9, background: badgeBg(item.tone),
                        color: V11.ink, fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap',
                      },
                      children: item.badge,
                    }),
                  ],
                }, item.title)),
              }),
            ],
          }),
        ]
      }

      const channels = [
        { icon: 'phone' as const, tone: 'green' as const, title: '微信通道', sub: '随手拍票 · 随时查账' },
        { icon: 'chat' as const, tone: 'blue' as const, title: '对话通道', sub: '说人话办业务 · 先预演' },
        { icon: 'layout' as const, tone: 'purple' as const, title: '软件工作台', sub: '看进度资金 · 一键出表' },
      ]
      return [
        slideHeader(
          '三通道实时互通',
          ['从您手头的一件事开始', '祝您发大财！'],
          '微信、对话、工作台共用同一本实时账本，发张图或问一句就能开干。',
          '05 / 05',
        ),
        jsx('div', {
          className: 'ql-brief-s5-ch',
          style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 14 },
          children: channels.map(ch => jsx('div', {
            style: { background: V11.paper, border: `1px solid ${V11.lineSoft}`, borderRadius: 13, padding: '12px 13px', display: 'flex', alignItems: 'center', gap: 10 },
            children: [
              jsx('span', { style: v11IconBadge(ch.tone, 30), children: qlIcon(jsx, ch.icon, 16) }),
              jsx('div', {
                children: [
                  jsx('strong', { style: { display: 'block', fontSize: 13, color: V11.ink }, children: ch.title }),
                  jsx('span', { style: { display: 'block', fontSize: 11.5, color: V11.muted }, children: ch.sub }),
                ],
              }),
            ],
          }, ch.title)),
        }),
        jsx('div', {
          className: 'ql-brief-s5-start',
          style: {
            background: 'linear-gradient(135deg, #EEF4E7 0%, #F7FAF3 100%)', border: `1px solid ${V11.greenBorder}`,
            borderRadius: 16, padding: '16px 18px', display: 'grid', gridTemplateColumns: '1fr auto', gap: 14, alignItems: 'center',
          },
          children: [
            jsx('div', {
              children: [
                jsx('div', { style: { fontSize: 12, fontWeight: 650, color: V11.body, marginBottom: 10 }, children: '进工作台后，点个您最关心的问题直接开始：' }),
                jsx('div', {
                  style: { display: 'flex', flexWrap: 'wrap', gap: 8 },
                  children: brief.quickPrompts.map(prompt => jsx('button', {
                    type: 'button',
                    className: 'ql-brief-prompt',
                    onClick: () => onEnterWorkbench(prompt),
                    style: {
                      border: `1px solid ${V11.greenBorder}`, background: V11.white, color: V11.ink,
                      padding: '7px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 600, cursor: 'pointer',
                      transition: 'background 150ms ease, transform 120ms ease',
                    },
                    children: `“${prompt}”`,
                  }, prompt)),
                }),
                jsx('div', { style: { marginTop: 12, fontSize: 14.5, fontWeight: 750, color: V11.ink }, children: '祝您生意兴隆，发大财！—— 钱来张姐' }),
              ],
            }),
            jsx('div', {
              className: 'ql-brief-pose-hide',
              style: { width: 106, height: 106, borderRadius: 14, overflow: 'hidden', background: V11.green, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' },
              children: jsx('img', { src: assets.welcome, alt: '钱来张姐', style: { width: 102, height: 'auto', display: 'block' } }),
            }),
          ],
        }),
      ]
    }

    const renderOnePage = () => jsx('div', {
      style: { display: 'flex', flexDirection: 'column', gap: 12 },
      children: [
        jsx('div', {
          style: { background: V11.green, color: V11.ink, borderRadius: 14, padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
          children: [
            jsx('div', {
              children: [
                jsx('h2', { style: { margin: 0, fontSize: 19, fontWeight: 750, letterSpacing: '-0.02em' }, children: `老板您好，${brief.shortName}的财税底账我已摸清` }),
                jsx('p', { style: { margin: '4px 0 0', fontSize: 12.5, color: V11.ink }, children: `刚核对完${brief.taxSourceLabel}，下面按月、季、年我主动推进，这些您都不用催我。` }),
              ],
            }),
            jsx('img', { src: assets.avatar, alt: '钱来张姐', style: { width: 48, height: 48, borderRadius: '50%', border: '2px solid #FFFFFF', background: '#FFFFFF', objectFit: 'cover', flexShrink: 0 } }),
          ],
        }),
        jsx('div', {
          className: 'ql-brief-op4',
          style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 },
          children: [
            ['成立 / 起账', brief.establishedOn],
            ['纳税人身份', brief.taxpayerIdentity],
            ['发薪与社保', brief.payrollTitle],
            ['对公账户', brief.bankTitle],
          ].map(([k, v]) => jsx('div', {
            style: { background: V11.paper, borderRadius: 10, padding: '9px 11px' },
            children: [
              jsx('span', { style: { display: 'block', fontSize: 11, color: V11.muted }, children: k }),
              jsx('strong', { className: 'ql-num', style: { display: 'block', fontSize: 13.5, fontWeight: 750, color: V11.ink, marginTop: 2, overflowWrap: 'anywhere' }, children: v }),
            ],
          }, k)),
        }),
        jsx('div', {
          className: 'ql-brief-op3',
          style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 },
          children: [
            { title: `每月 · ${brief.cadence.monthlyDate}`, body: brief.cadence.monthlyItems.join(' · '), bg: V11.greenTint, border: V11.greenBorder },
            { title: `每季 · ${brief.cadence.quarterlyDate}`, body: brief.cadence.quarterlyItems.join(' · '), bg: V11.blueTint, border: V11.blueBorder },
            { title: `每年 · ${brief.cadence.yearlyDate}`, body: brief.cadence.yearlyItems.join(' · '), bg: V11.purpleTint, border: V11.purpleBorder },
          ].map(c => jsx('div', {
            style: { background: c.bg, border: `1px solid ${c.border}`, borderRadius: 11, padding: '10px 12px' },
            children: [
              jsx('div', {
                style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 },
                children: [
                  jsx('strong', { style: { fontSize: 12.5, color: V11.ink }, children: c.title }),
                  jsx('span', { style: { fontSize: 10.5, fontWeight: 650, background: V11.white, padding: '2px 7px', borderRadius: 999, color: V11.ink }, children: '我来做' }),
                ],
              }),
              jsx('p', { style: { margin: 0, fontSize: 12, color: V11.body, lineHeight: 1.5 }, children: c.body }),
            ],
          }, c.title)),
        }),
        jsx('div', {
          className: 'ql-brief-op2',
          style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
          children: [
            jsx('div', {
              style: { background: V11.paper, borderRadius: 11, padding: '11px 13px', fontSize: 12, color: V11.body, lineHeight: 1.55 },
              children: [
                jsx('strong', { style: { display: 'block', fontSize: 12.5, color: V11.ink, marginBottom: 5 }, children: `${brief.regionLabel}本地税务提示 · 咨询热线 ${brief.localTax.hotline}` }),
                ...brief.localTax.tips.map(t => jsx('div', { children: ['• ', jsx('strong', { style: { color: V11.ink }, children: t.title }), '：', t.summary] }, t.title)),
              ],
            }),
            jsx('div', {
              style: { background: V11.paper, borderRadius: 11, padding: '11px 13px', fontSize: 12, color: V11.body, lineHeight: 1.55 },
              children: [
                jsx('strong', { style: { display: 'block', fontSize: 12.5, color: V11.ink, marginBottom: 5 }, children: '同行标准记账 & 三通道配合' }),
                jsx('div', { children: `• 执行《${brief.accountingSystem}》，票、流、合同三流合一` }),
                jsx('div', { children: '• 老板垫付单独立账，每笔落账前先给您预演确认' }),
                jsx('div', { children: '• 微信拍票 / 对话吩咐 / 工作台查账出表实时同步' }),
              ],
            }),
          ],
        }),
        jsx('div', {
          style: {
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
            padding: '10px 14px', borderRadius: 10, background: V11.greenTint, fontSize: 13, fontWeight: 700, color: V11.ink,
          },
          children: [
            jsx('span', { children: '平时您管赚钱，财税交给我兜底。祝您发大财！' }),
            jsx('span', { className: 'ql-num', style: { fontSize: 12, fontWeight: 600 }, children: `—— 钱来张姐 · ${brief.generatedDate}` }),
          ],
        }),
      ],
    })

    return jsx('dialog', {
      ref: dialogRef,
      tabIndex: -1,
      className: 'ql-brief-dialog',
      'data-qianlai-brief-modal': true,
      'aria-label': '张姐接账向上汇报',
      onCancel: (event: Event) => {
        event.preventDefault()
        onClose()
      },
      onClick: (event: MouseEvent) => {
        if (event.target === dialogRef.current) onClose()
      },
      style: {
        padding: 0,
        border: `1px solid ${V11.line}`,
        borderRadius: 20,
        width: 'min(840px, calc(100vw - 32px))',
        maxHeight: 'min(700px, calc(100dvh - 36px))',
        background: V11.white,
        color: V11.ink,
        boxShadow: '0 28px 72px rgba(26, 28, 26, 0.22)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        margin: 'auto',
      },
      children: [
        // 顶栏
        jsx('div', {
          style: {
            padding: '12px 22px', background: V11.white, borderBottom: `1px solid ${V11.lineSoft}`,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', flexShrink: 0,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 18 },
              children: [
                jsx('img', { src: assets.logoHorizontal, alt: '钱来 AI', style: { width: 136, height: 'auto', display: 'block' } }),
                jsx('div', {
                  className: 'ql-brief-no-print',
                  style: {
                    position: 'relative',
                    display: 'inline-grid',
                    gridTemplateColumns: '1fr 1fr',
                    background: V11.segTrough,
                    border: `1px solid ${V11.hairline}`,
                    borderRadius: 9,
                    padding: 3,
                    gap: 0,
                  },
                  children: [
                    jsx('span', {
                      'aria-hidden': true,
                      className: 'ql-seg-glider',
                      style: {
                        position: 'absolute',
                        top: 3,
                        bottom: 3,
                        left: 3,
                        width: 'calc(50% - 3px)',
                        borderRadius: 7,
                        background: V11.white,
                        boxShadow: V11_PORCELAIN_TAB_SHADOW,
                        transform: mode === 'onepage' ? 'translateX(100%)' : 'translateX(0%)',
                        pointerEvents: 'none',
                      },
                    }, 'brief-mode-glider'),
                    jsx('button', { type: 'button', 'data-qianlai-brief-mode': 'steps', style: { ...segBtn(mode === 'steps'), background: 'transparent', boxShadow: 'none', position: 'relative', zIndex: 1, fontWeight: 650, transition: 'color 200ms ease' }, onClick: () => { setMode('steps'); goToStep(0) }, children: '分步汇报' }),
                    jsx('button', { type: 'button', 'data-qianlai-brief-mode': 'onepage', style: { ...segBtn(mode === 'onepage'), background: 'transparent', boxShadow: 'none', position: 'relative', zIndex: 1, fontWeight: 650, transition: 'color 200ms ease' }, onClick: () => { setMode('onepage'); setStep(0) }, children: '一页总览' }),
                  ],
                }),
              ],
            }),
            jsx('div', {
              className: 'ql-brief-no-print',
              style: { display: 'flex', alignItems: 'center', gap: 8 },
              children: [
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  onClick: triggerPrint,
                  style: { ...V11_GHOST_BUTTON, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 11px', fontSize: 12 },
                  children: [qlIcon(jsx, 'printer', 14), '打印 / PDF'],
                }),
                jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  'aria-label': '关闭接账汇报',
                  onClick: onClose,
                  style: { ...V11_GHOST_BUTTON, width: 30, height: 30, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
                  children: qlIcon(jsx, 'close', 15),
                }),
              ],
            }),
          ],
        }),
        // 5 步轻量进度轨（仅分步模式）
        mode === 'steps' ? jsx('nav', {
          className: 'ql-brief-no-print',
          'aria-label': '汇报步骤',
          style: { display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, padding: '10px 24px 0', background: V11.white, flexShrink: 0 },
          children: STEP_LABELS.map((label, idx) => jsx('button', {
            type: 'button',
            'data-qianlai-brief-step': idx,
            onClick: () => goToStep(idx),
            style: { border: 0, background: 'transparent', padding: '4px 0 8px', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 5, cursor: 'pointer' },
            children: [
              jsx('span', {
                style: { height: 4, borderRadius: 99, background: '#E5EAE2', overflow: 'hidden', display: 'block' },
                children: jsx('span', {
                  style: {
                    display: 'block', height: '100%', borderRadius: 99,
                    width: idx <= step ? '100%' : '0%',
                    background: idx === step ? V11.ink : V11.green,
                    transition: 'width 320ms cubic-bezier(0.22, 1, 0.36, 1), background-color 240ms ease',
                  },
                }),
              }),
              jsx('span', {
                style: { fontSize: 11, color: idx === step ? V11.ink : V11.muted, fontWeight: idx === step ? 700 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', transition: 'color 200ms ease' },
                children: label,
              }),
            ],
          }, label)),
        }) : null,
        // 正文舞台（方向感知平滑切换）
        jsx('div', {
          style: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '20px 28px 22px', background: V11.white },
          children: mode === 'onepage'
            ? jsx('div', { className: 'ql-soft-fade', children: renderOnePage() }, 'brief-onepage')
            : jsx('div', { className: slideDir === 'prev' ? 'ql-brief-slide-prev' : 'ql-brief-slide-next', children: renderSlide() }, `brief-step-${step}`),
        }),
        // 底部行动栏
        jsx('div', {
          className: 'ql-brief-no-print',
          style: {
            padding: '13px 24px', background: V11.white, borderTop: `1px solid ${V11.lineSoft}`,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexShrink: 0,
          },
          children: mode === 'onepage' ? [
            jsx('button', {
              type: 'button',
              onClick: () => setMode('steps'),
              style: { border: 0, background: 'transparent', color: V11.muted, padding: '6px 8px', fontSize: 12.5, fontWeight: 500, cursor: 'pointer' },
              children: '← 返回分步汇报',
            }),
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 8 },
              children: [
                jsx('button', { type: 'button', className: 'ql-btn-ghost', style: V11_GHOST_BUTTON, onClick: triggerPrint, children: '打印 / 存为 PDF' }),
                jsx('button', { type: 'button', className: 'ql-btn-primary', 'data-qianlai-brief-enter': true, style: V11_PRIMARY_BUTTON, onClick: () => onEnterWorkbench(), children: '进入张姐工作台 →' }),
              ],
            }),
          ] : [
            jsx('button', {
              type: 'button',
              onClick: () => onEnterWorkbench(),
              style: { border: 0, background: 'transparent', color: V11.muted, padding: '6px 8px', fontSize: 12.5, fontWeight: 500, cursor: 'pointer' },
              children: '跳过，直接进工作台',
            }),
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', gap: 8 },
              children: [
                step > 0 ? jsx('button', {
                  type: 'button',
                  className: 'ql-btn-ghost',
                  style: V11_GHOST_BUTTON,
                  onClick: () => goToStep(step - 1),
                  children: '← 上一页',
                }) : null,
                step < 4
                  ? jsx('button', {
                    type: 'button',
                    className: 'ql-btn-primary',
                    'data-qianlai-brief-next': true,
                    style: V11_PRIMARY_BUTTON,
                    onClick: () => goToStep(step + 1),
                    children: `下一页（${STEP_LABELS[step + 1]}）→`,
                  })
                  : jsx('button', {
                    type: 'button',
                    className: 'ql-btn-ink',
                    'data-qianlai-brief-enter': true,
                    style: V11_INK_BUTTON,
                    onClick: () => onEnterWorkbench(),
                    children: '进入张姐工作台 →',
                  }),
              ],
            }),
          ],
        }),
      ],
    })
  }
}
