/* global window */

const WORKBENCH_SUBPAGE_TITLES = {
  home: '张姐工作台',
  progress: '本月进度与核对',
  funds: '资金与银行户',
  reports: '报表与报税成果',
  archive: '原件档案夹',
  profile: '企业档案',
}

function downloadBase64Workbook(file) {
  const bytes = Uint8Array.from(window.atob(file.base64), char => char.charCodeAt(0))
  const blob = new window.Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = window.URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = url
  link.download = file.fileName
  window.document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000)
}

export function workbenchTabLabel(state) {
  if (!state?.snapshot?.ready) return '企业建档'
  const subpage = state.subpage || 'home'
  if (subpage === 'home' || !Object.hasOwn(WORKBENCH_SUBPAGE_TITLES, subpage)) return '张姐工作台'
  return '张姐工作台 · ' + WORKBENCH_SUBPAGE_TITLES[subpage]
}

export function createWorkbenchPanelComponents({ jsx, useState, workbenchClient }) {
  const muted = 'var(--dsw-alias-label-secondary, #5a6d64)'
  const primary = 'var(--dsw-alias-label-primary, #22382f)'
  const border = '1px solid color-mix(in srgb, currentColor 13%, transparent)'
  const green = '#1b6f4a'
  const greenSoft = 'color-mix(in srgb, #1f8a5b 6%, var(--dsw-alias-fill-primary, #fff))'
  const surface = 'var(--dsw-alias-fill-primary, #fff)'

  const pillButton = (active = false) => ({
    font: 'inherit',
    fontSize: 12.5,
    fontWeight: active ? 620 : 500,
    padding: '4px 10px',
    borderRadius: 999,
    border: active ? '1px solid #1b6f4a' : border,
    background: active ? '#1b6f4a' : surface,
    color: active ? '#fff' : primary,
    cursor: 'pointer',
  })

  const primaryButton = {
    font: 'inherit',
    fontSize: 13,
    fontWeight: 600,
    padding: '7px 14px',
    borderRadius: 9,
    border: '1px solid #1b6f4a',
    background: '#1b6f4a',
    color: '#fff',
    cursor: 'pointer',
  }

  const ghostButton = {
    font: 'inherit',
    fontSize: 12.5,
    fontWeight: 520,
    padding: '5px 10px',
    borderRadius: 8,
    border,
    background: surface,
    color: primary,
    cursor: 'pointer',
  }

  const badgeStyle = tone => ({
    display: 'inline-flex',
    alignItems: 'center',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11.5,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    background: tone === 'attention' ? '#fef3c7' : tone === 'done' ? '#dcf2e4' : 'color-mix(in srgb, currentColor 7%, transparent)',
    color: tone === 'attention' ? '#9e5310' : tone === 'done' ? '#1b6f4a' : muted,
  })

  function SubpageHeader({ sessionId, title, periodLabel }) {
    return jsx('header', {
      style: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        paddingBottom: 12,
        marginBottom: 14,
        borderBottom: border,
      },
      children: [
        jsx('div', {
          style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
          children: [
            jsx('button', {
              type: 'button',
              'data-qianlai-back-home': true,
              onClick: () => workbenchClient.setSubpage(sessionId, 'home'),
              style: { ...ghostButton, padding: '4px 9px' },
              children: '← 返回工作台',
            }),
            jsx('h2', {
              style: { margin: 0, fontSize: 15.5, fontWeight: 680, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              children: title,
            }),
          ],
        }),
        periodLabel ? jsx('span', { style: { fontSize: 12, color: muted, flexShrink: 0 }, children: periodLabel }) : null,
      ],
    })
  }

  function HomeView({ sessionId, snapshot, loading }) {
    const hero = snapshot.hero
    const periods = snapshot.periods || []
    const menu = snapshot.menu || []
    const heroAttention = snapshot.pill?.tone === 'attention'
    return jsx('div', {
      'data-qianlai-workbench-view': 'home',
      style: { display: 'grid', gap: 14 },
      children: [
        // 顶部极简账期切换 + 企业档案入口
        jsx('header', {
          style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingBottom: 10, borderBottom: border },
          children: [
            jsx('div', {
              style: { display: 'grid', gap: 6, minWidth: 0 },
              children: [
                jsx('strong', { style: { fontSize: 15, fontWeight: 680, color: primary }, children: snapshot.company?.name || '张姐工作台' }),
                periods.length > 0 ? jsx('div', {
                  role: 'tablist',
                  'aria-label': '切换账期',
                  style: { display: 'flex', flexWrap: 'wrap', gap: 6 },
                  children: periods.slice(0, 4).map(p => jsx('button', {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': p.periodKey === snapshot.activePeriod,
                    'data-qianlai-period': p.periodKey,
                    disabled: loading,
                    onClick: () => void workbenchClient.refresh(sessionId, p.periodKey),
                    style: pillButton(p.periodKey === snapshot.activePeriod),
                    children: p.label + (p.closed ? ' · 已结' : ''),
                  }, p.periodKey)),
                }) : null,
              ],
            }),
            jsx('button', {
              type: 'button',
              'data-qianlai-nav': 'profile',
              onClick: () => workbenchClient.setSubpage(sessionId, 'profile'),
              style: { ...ghostButton, alignSelf: 'flex-start' },
              children: '企业档案 ›',
            }),
          ],
        }),

        // 仅 1 张本月焦点结论卡（极简呼吸感）
        jsx('section', {
          'aria-label': '本月状态结论',
          'data-qianlai-workbench-hero': true,
          style: {
            border: heroAttention ? '1px solid #ebd2b4' : '1px solid #c4eacf',
            borderRadius: 14,
            padding: '16px 16px 14px',
            background: heroAttention
              ? 'color-mix(in srgb, #f59e0b 6%, var(--dsw-alias-fill-primary, #fff))'
              : greenSoft,
            display: 'grid',
            gap: 10,
          },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
              children: [
                jsx('span', { style: badgeStyle(heroAttention ? 'attention' : 'done'), children: hero.badge }),
                jsx('span', { style: { fontSize: 12, color: muted }, children: hero.completedSteps + '/' + hero.totalSteps + ' 项完成' }),
              ],
            }),
            jsx('h3', { style: { margin: 0, fontSize: 16, fontWeight: 680, lineHeight: 1.4 }, children: hero.headline }),
            jsx('div', {
              'aria-hidden': true,
              style: { height: 6, borderRadius: 999, background: 'color-mix(in srgb, currentColor 10%, transparent)', overflow: 'hidden' },
              children: jsx('div', {
                style: { width: Math.max(4, Math.min(100, hero.percent || 0)) + '%', height: '100%', background: green, borderRadius: 999 },
              }),
            }),
            jsx('p', { style: { margin: 0, fontSize: 13, lineHeight: 1.55, color: muted }, children: hero.detail }),
            jsx('div', {
              style: { display: 'flex', justifyContent: 'flex-end', marginTop: 2 },
              children: jsx('button', {
                type: 'button',
                onClick: () => workbenchClient.runAction(sessionId, {
                  label: hero.ctaLabel,
                  intent: hero.ctaIntent,
                  prompt: hero.ctaPrompt,
                  subpage: hero.ctaSubpage,
                }),
                style: primaryButton,
                children: hero.ctaLabel,
              }),
            }),
          ],
        }),

        // 严格 4 个轻跳转目录行（按需下钻，绝不堆叠平铺）
        jsx('nav', {
          'aria-label': '工作台明细入口',
          style: { display: 'grid', gap: 8 },
          children: menu.map(row => jsx('button', {
            type: 'button',
            'data-qianlai-nav': row.key,
            onClick: () => workbenchClient.setSubpage(sessionId, row.key),
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              width: '100%',
              textAlign: 'left',
              padding: '12px 14px',
              borderRadius: 12,
              border,
              background: surface,
              color: primary,
              font: 'inherit',
              cursor: 'pointer',
            },
            children: [
              jsx('div', {
                style: { display: 'grid', gap: 3, minWidth: 0 },
                children: [
                  jsx('span', { style: { fontSize: 14, fontWeight: 620 }, children: row.title }),
                  jsx('span', {
                    style: { fontSize: 12.5, color: muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    children: row.subtitle,
                  }),
                ],
              }),
              jsx('span', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 },
                children: [
                  jsx('span', { style: badgeStyle(row.tone), children: row.badge }),
                  jsx('span', { 'aria-hidden': true, style: { color: muted, fontSize: 15 }, children: '›' }),
                ],
              }),
            ],
          }, row.key)),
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
            jsx('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 660, color: '#9e5310' }, children: '待您处理（' + data.exceptions.length + '）' }),
            ...data.exceptions.map(ex => jsx('div', {
              style: { border: '1px solid #ebd2b4', borderRadius: 11, padding: '11px 13px', background: '#fffaf3', display: 'grid', gap: 6 },
              children: [
                jsx('strong', { style: { fontSize: 13.5 }, children: ex.title }),
                jsx('p', { style: { margin: 0, fontSize: 12.5, color: muted, lineHeight: 1.5 }, children: ex.detail }),
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'flex-end' },
                  children: jsx('button', {
                    type: 'button',
                    onClick: () => workbenchClient.runAction(sessionId, { label: ex.actionLabel, intent: ex.intent, prompt: ex.prompt }),
                    style: primaryButton,
                    children: ex.actionLabel,
                  }),
                }),
              ],
            }, ex.id)),
          ],
        }) : null,
        jsx('section', {
          'aria-label': '本月核对清单',
          style: { display: 'grid', gap: 8 },
          children: data.items.map(item => jsx('div', {
            style: { border, borderRadius: 11, padding: '11px 13px', background: surface, display: 'grid', gap: 5 },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                children: [
                  jsx('strong', { style: { fontSize: 13.5 }, children: item.title }),
                  jsx('span', { style: badgeStyle(item.status === 'done' ? 'done' : item.status === 'attention' ? 'attention' : 'neutral'), children: item.statusText }),
                ],
              }),
              jsx('p', { style: { margin: 0, fontSize: 12.5, color: muted, lineHeight: 1.5 }, children: item.detail }),
              item.prompt && item.status !== 'done' ? jsx('div', {
                style: { display: 'flex', justifyContent: 'flex-end', marginTop: 2 },
                children: jsx('button', {
                  type: 'button',
                  onClick: () => workbenchClient.runAction(sessionId, { label: '去处理', intent: 'send-prompt', prompt: item.prompt }),
                  style: ghostButton,
                  children: '在对话里处理',
                }),
              }) : null,
            ],
          }, item.id)),
        }),
        data.hiddenNotes?.length ? jsx('aside', {
          'aria-label': '已按企业画像自动免办说明',
          style: { border: '1px solid #c4eacf', borderRadius: 11, padding: '10px 12px', background: greenSoft, fontSize: 12.5, color: muted, display: 'grid', gap: 4 },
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
          style: { border: '1px solid #c4eacf', borderRadius: 12, padding: '12px 14px', background: greenSoft, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
          children: [
            jsx('span', { style: { fontSize: 13, color: muted }, children: '对公银行账户合计余额' }),
            jsx('strong', { style: { fontSize: 20, fontWeight: 700, color: green }, children: '¥' + data.totalBalance }),
          ],
        }),
        data.personalAdvanceNote ? jsx('p', {
          role: 'note',
          style: { margin: 0, border: '1px solid #c4eacf', borderRadius: 10, padding: '9px 12px', background: surface, fontSize: 12.5, color: muted, lineHeight: 1.5 },
          children: '✓ ' + data.personalAdvanceNote,
        }) : null,
        data.accounts.length ? jsx('section', {
          'aria-label': '各银行账户独立余额',
          style: { display: 'grid', gap: 8 },
          children: data.accounts.map(acct => jsx('div', {
            style: { border, borderRadius: 11, padding: '11px 13px', background: surface, display: 'grid', gap: 4 },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                children: [
                  jsx('strong', { style: { fontSize: 13.5 }, children: acct.accountRef }),
                  jsx('strong', { style: { fontSize: 15, color: green }, children: '¥' + acct.balance }),
                ],
              }),
              jsx('p', {
                style: { margin: 0, fontSize: 12, color: muted },
                children: (acct.coveredFrom && acct.coveredTo ? `流水覆盖 ${acct.coveredFrom} 至 ${acct.coveredTo}` : '暂未导入本期流水') +
                  (acct.openingBalance !== null ? ` · 期初 ¥${acct.openingBalance}` : '') +
                  (acct.unexplainedCount > 0 ? ` · 待核 ${acct.unexplainedCount} 笔` : ' · 已核齐'),
              }),
            ],
          }, acct.accountRef)),
        }) : jsx('p', { style: { margin: 0, fontSize: 13, color: muted }, children: '暂未导入对公银行对账单。' }),
        data.personalAdvances?.items?.length ? jsx('section', {
          'aria-label': '个人垫付往来余额',
          style: { display: 'grid', gap: 7 },
          children: [
            jsx('div', {
              style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 },
              children: [
                jsx('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 650 }, children: '个人垫付往来（不扣减银行户）' }),
                jsx('span', {
                  style: badgeStyle(data.personalAdvances.totalRemaining === '0.00' ? 'done' : 'attention'),
                  children: data.personalAdvances.totalRemaining === '0.00' ? '已结清' : '待还 ¥' + data.personalAdvances.totalRemaining,
                }),
              ],
            }),
            ...data.personalAdvances.items.map(item => jsx('div', {
              style: { border, borderRadius: 10, padding: '9px 11px', background: surface, display: 'grid', gap: 3, fontSize: 12.5 },
              children: [
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('span', { style: { fontWeight: 560 }, children: item.summary }),
                    jsx('strong', { style: { color: item.remainingAmount === '0.00' ? green : '#9e5310' }, children: item.remainingAmount === '0.00' ? '已还清' : '待还 ¥' + item.remainingAmount }),
                  ],
                }),
                jsx('span', {
                  style: { fontSize: 11.5, color: muted },
                  children: item.sourceEvent + (item.creditor ? ' · ' + item.creditor : '') + ` · 原垫 ¥${item.originalAmount} · 已还 ¥${item.repaidAmount}`,
                }),
              ],
            }, item.sourceEvent)),
          ],
        }) : null,
        data.recentLines.length ? jsx('section', {
          'aria-label': '本期关键银行流水',
          style: { display: 'grid', gap: 6 },
          children: [
            jsx('h3', { style: { margin: '4px 0 0', fontSize: 13.5, fontWeight: 650 }, children: '本期流水明细' }),
            ...data.recentLines.map(line => jsx('div', {
              style: { border, borderRadius: 10, padding: '8px 11px', background: surface, display: 'grid', gap: 3, fontSize: 12.5 },
              children: [
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('span', { style: { fontWeight: 560 }, children: line.counterparty || line.description || line.accountRef }),
                    jsx('strong', { style: { color: line.amount.startsWith('-') ? '#9e5310' : green }, children: line.amount }),
                  ],
                }),
                jsx('div', {
                  style: { display: 'flex', justifyContent: 'space-between', gap: 8, color: muted, fontSize: 11.5 },
                  children: [
                    jsx('span', { children: line.date + ' · ' + line.accountRef }),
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

  function ReportsSubpage({ sessionId, snapshot }) {
    const data = snapshot.subpages.reports
    const [dlMsg, setDlMsg] = useState('')
    const [busyId, setBusyId] = useState('')
    const activePeriodLabel = snapshot.periods?.find(p => p.periodKey === snapshot.activePeriod)?.label || snapshot.activePeriod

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
        data.stale ? jsx('div', {
          style: { border: '1px solid #ebd2b4', borderRadius: 11, padding: '11px 13px', background: '#fffaf3', display: 'grid', gap: 8 },
          children: [
            jsx('p', { style: { margin: 0, fontSize: 13, color: '#9e5310', lineHeight: 1.5 }, children: data.staleReason || '账务已变动，建议重算新版财务报表。' }),
            jsx('div', {
              style: { display: 'flex', justifyContent: 'flex-end' },
              children: jsx('button', {
                type: 'button',
                onClick: () => workbenchClient.runAction(sessionId, {
                  label: '重算新版报表',
                  intent: 'send-prompt',
                  prompt: `重算并生成 ${data.periodKey} 最新版月度财务报表`,
                }),
                style: primaryButton,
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
            style: { border, borderRadius: 10, padding: '9px 10px', background: surface, display: 'grid', gap: 3 },
            children: [
              jsx('span', { style: { fontSize: 11.5, color: muted }, children: label }),
              jsx('strong', { style: { fontSize: 14 }, children: '¥' + val }),
            ],
          }, label)),
        }) : null,
        jsx('section', {
          'aria-label': '已生成报表版本',
          style: { display: 'grid', gap: 8 },
          children: [
            jsx('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 650 }, children: '月度财务报表与明细' }),
            ...(data.financialVersions.length === 0 && data.ledgerVersions.length === 0
              ? [jsx('div', {
                style: { border, borderRadius: 11, padding: '12px 13px', background: surface, display: 'grid', gap: 8 },
                children: [
                  jsx('p', { style: { margin: 0, fontSize: 12.5, color: muted }, children: '本期尚未生成报表 XLSX。' }),
                  jsx('div', {
                    style: { display: 'flex', justifyContent: 'flex-end' },
                    children: jsx('button', {
                      type: 'button',
                      onClick: () => workbenchClient.runAction(sessionId, {
                        label: '预览并生成报表',
                        intent: 'send-prompt',
                        prompt: `预览并生成 ${data.periodKey} 月度财务报表`,
                      }),
                      style: primaryButton,
                      children: '预览并生成报表',
                    }),
                  }),
                ],
              }, 'empty-report')]
              : [
                ...data.financialVersions.map(ver => jsx('div', {
                  style: { border, borderRadius: 10, padding: '9px 12px', background: surface, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('div', {
                      style: { display: 'grid', gap: 2, minWidth: 0 },
                      children: [
                        jsx('span', { style: { fontSize: 13, fontWeight: 560, overflowWrap: 'anywhere' }, children: ver.fileName }),
                        jsx('span', { style: { fontSize: 11.5, color: muted }, children: ver.stale ? '已过期 · 建议重算新版' : ver.latest ? '最新版本' : '历史留存版本' }),
                      ],
                    }),
                    jsx('button', {
                      type: 'button',
                      disabled: busyId === ver.id,
                      onClick: () => void handleDownload('financial', ver),
                      style: ghostButton,
                      children: busyId === ver.id ? '下载中…' : '下载 V' + ver.version,
                    }),
                  ],
                }, ver.id)),
                ...data.ledgerVersions.map(ver => jsx('div', {
                  style: { border, borderRadius: 10, padding: '9px 12px', background: surface, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('span', { style: { fontSize: 13, overflowWrap: 'anywhere' }, children: ver.fileName }),
                    jsx('button', {
                      type: 'button',
                      disabled: busyId === ver.id,
                      onClick: () => void handleDownload('ledger-review', ver),
                      style: ghostButton,
                      children: busyId === ver.id ? '下载中…' : '下载明细 V' + ver.version,
                    }),
                  ],
                }, ver.id)),
              ]),
            dlMsg ? jsx('p', { role: 'status', style: { margin: 0, fontSize: 12.5, color: green }, children: dlMsg }) : null,
          ],
        }),
        data.taxItems.length ? jsx('section', {
          'aria-label': '报税进度与已报回执',
          style: { display: 'grid', gap: 8 },
          children: [
            jsx('h3', { style: { margin: '4px 0 0', fontSize: 13.5, fontWeight: 650 }, children: '报税与回执状态' }),
            ...data.taxItems.map((tax, i) => jsx('div', {
              style: { border, borderRadius: 10, padding: '9px 12px', background: surface, display: 'grid', gap: 4 },
              children: [
                jsx('div', {
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                  children: [
                    jsx('strong', { style: { fontSize: 13 }, children: tax.title + ' · ' + tax.period }),
                    jsx('span', { style: badgeStyle(tax.status === 'filed' ? 'done' : tax.status === 'upcoming' ? 'neutral' : 'attention'), children: tax.statusText }),
                  ],
                }),
                jsx('p', { style: { margin: 0, fontSize: 12, color: muted, lineHeight: 1.45 }, children: (tax.dueDate ? '日期：' + tax.dueDate + ' · ' : '') + tax.note }),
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
            style: { border, borderRadius: 10, padding: '9px 12px', background: surface, display: 'grid', gap: 3 },
            children: [
              jsx('div', {
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                children: [
                  jsx('strong', { style: { fontSize: 13, overflowWrap: 'anywhere' }, children: file.name }),
                  jsx('span', { style: badgeStyle(file.status === '已读取归档' ? 'done' : 'attention'), children: file.category }),
                ],
              }),
              jsx('span', { style: { fontSize: 12, color: muted }, children: (file.period ? '属期 ' + file.period + ' · ' : '') + file.status }),
            ],
          }, String(file.id))),
        }) : jsx('p', { style: { margin: 0, fontSize: 13, color: muted }, children: '上传发票、银行流水或合同时会自动按类别归档留存。' }),
        jsx('div', {
          style: { display: 'flex', justifyContent: 'flex-end' },
          children: jsx('button', {
            type: 'button',
            onClick: () => workbenchClient.runAction(sessionId, { label: '上传新材料', intent: 'pick-files' }),
            style: primaryButton,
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
          style: { display: 'grid', gap: '10px 14px', margin: 0, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 10rem), 1fr))', border, borderRadius: 12, padding: 14, background: surface },
          children: summary.map(item => jsx('div', {
            children: [
              jsx('dt', { style: { fontSize: 12, color: muted }, children: item.label }),
              jsx('dd', { style: { margin: '2px 0 0', fontSize: 13.5, fontWeight: 540, overflowWrap: 'anywhere' }, children: item.value }),
            ],
          }, item.label)),
        }),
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
    return jsx('section', {
      'aria-label': '张姐工作台',
      'data-qianlai-workbench': true,
      style: {
        height: '100%',
        minHeight: 0,
        overflowY: 'auto',
        padding: '16px clamp(12px, 3.5%, 20px)',
        boxSizing: 'border-box',
        color: primary,
        fontSize: 14,
      },
      children: subpage === 'progress' ? jsx(ProgressSubpage, { sessionId, snapshot })
        : subpage === 'funds' ? jsx(FundsSubpage, { sessionId, snapshot })
        : subpage === 'reports' ? jsx(ReportsSubpage, { sessionId, snapshot })
        : subpage === 'archive' ? jsx(ArchiveSubpage, { sessionId, snapshot })
        : subpage === 'profile' ? jsx(ProfileSubpage, { sessionId, snapshot })
        : jsx(HomeView, { sessionId, snapshot, loading: state.loading }),
    })
  }

  return { ZhangjieWorkbenchPanel }
}
