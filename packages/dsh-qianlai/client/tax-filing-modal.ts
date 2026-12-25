/**
 * 钱来张姐 · 报税应填参考底稿与保姆级步骤弹窗（t20）。
 * 展示单税种确定性账本底稿、防走错入口提示、核对注意项与 3–5 步大白话办理指引；
 * 严守不静默代报红线，提供一键唤起文件上传申报回执消警或让张姐在对话里一步步带领。
 */
import {
  qlIcon,
  V11,
  V11_GHOST_BUTTON,
  V11_PRIMARY_BUTTON,
  V11_SOFT_GREEN_BUTTON,
  v11BadgeStyle,
  v11DotColor,
  type V11BadgeTone,
} from './brand-v11.js'
import type { JsxFn, TaxFilingActionItem } from './rpc-contracts.js'

const noopEffect = (): void => {}

export function createTaxFilingModal({
  jsx,
  useEffect = noopEffect,
}: {
  jsx: JsxFn
  useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
}) {
  return function TaxFilingModal({
    item,
    company,
    complianceNotice,
    onClose,
    onUploadReceipt,
    onAskInChat,
  }: {
    item: TaxFilingActionItem | null
    company: string
    complianceNotice: string
    onClose: () => void
    onUploadReceipt: (item: TaxFilingActionItem) => void
    onAskInChat: (item: TaxFilingActionItem) => void
  }) {
    useEffect(() => {
      if (!item || typeof window === 'undefined') return undefined
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') onClose()
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [item, onClose])

    if (!item) return null

    const urgencyTone: V11BadgeTone = item.urgency === 'overdue-unconfirmed'
      ? 'attention'
      : item.urgency === 'due-soon'
        ? 'attention'
        : 'blue'
    const readinessTone: V11BadgeTone = item.filingReadiness === 'ready-draft'
      ? 'done'
      : item.filingReadiness === 'zero-filing-candidate'
        ? 'blue'
        : 'attention'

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

    const cardStyle = {
      border: `1px solid ${V11.line}`,
      borderRadius: 12,
      padding: '12px 14px',
      background: V11.white,
      display: 'grid',
      gap: 8,
    }

    return jsx('div', {
      role: 'dialog',
      'aria-modal': true,
      'aria-label': `${item.title} 应填底稿与办理步骤`,
      'data-qianlai-tax-filing-modal': 'true',
      className: 'ql-overlay-backdrop',
      onClick: (ev: { target: unknown; currentTarget: unknown }) => {
        if (ev.target === ev.currentTarget) onClose()
      },
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 1210,
        background: 'rgba(20, 26, 20, 0.44)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '18px 16px',
        boxSizing: 'border-box',
      },
      children: jsx('div', {
        className: 'ql-overlay-card',
        style: {
          width: 'min(720px, 100%)',
          maxHeight: 'min(88vh, 800px)',
          background: V11.paper,
          border: `1px solid ${V11.line}`,
          borderRadius: 18,
          boxShadow: '0 24px 64px rgba(18, 26, 18, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: V11.ink,
        },
        children: [
          // 顶栏
          jsx('header', {
            style: {
              padding: '14px 18px',
              background: V11.white,
              borderBottom: `1px solid ${V11.line}`,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
            },
            children: [
              jsx('div', {
                style: { display: 'grid', gap: 5, minWidth: 0 },
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                    children: [
                      jsx('strong', { style: { fontSize: 16, fontWeight: 800, color: V11.ink }, children: `${item.title} · ${item.periodKey}` }),
                      badge(urgencyTone, item.urgencyLabel),
                      badge(readinessTone, item.readinessLabel),
                    ],
                  }),
                  jsx('span', {
                    className: 'ql-num',
                    style: { fontSize: 12, color: V11.muted },
                    children: `${company} · 常规截止 ${item.dueDate}`,
                  }),
                ],
              }),
              jsx('button', {
                type: 'button',
                className: 'ql-btn-ghost',
                'data-qianlai-tax-modal-close': true,
                'aria-label': '关闭底稿弹窗',
                onClick: onClose,
                style: { ...V11_GHOST_BUTTON, padding: '4px 10px', fontSize: 13 },
                children: '✕',
              }),
            ],
          }),
          // 主体滚动区
          jsx('div', {
            style: {
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: '14px 18px',
              display: 'grid',
              gap: 12,
            },
            children: [
              // 办理入口防走错提示
              jsx('section', {
                'aria-label': '办理入口',
                style: {
                  border: `1px solid ${V11.greenBorder}`,
                  borderRadius: 12,
                  padding: '11px 14px',
                  background: V11.greenTint,
                  display: 'grid',
                  gap: 4,
                },
                children: [
                  jsx('strong', { style: { fontSize: 13, fontWeight: 750, color: V11.ink }, children: `去哪里报：${item.portalName}` }),
                  jsx('p', { style: { margin: 0, fontSize: 12.5, color: V11.body, lineHeight: 1.55 }, children: item.portalHint }),
                  item.officialCheck ? jsx('div', {
                    style: { marginTop: 4 },
                    children: badge(item.officialCheck.status === 'filed' ? 'done' : 'attention', item.officialCheck.label),
                  }) : null,
                ],
              }),
              // 一、本机账本参考底稿
              jsx('section', {
                'aria-label': '应填参考底稿',
                style: cardStyle,
                children: [
                  jsx('div', {
                    style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
                    children: [
                      jsx('h4', { style: { margin: 0, fontSize: 13.5, fontWeight: 800, color: V11.ink }, children: '一、本机账本应填参考底稿' }),
                      jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: '按本机凭证/发票/工资表确定性汇总' }),
                    ],
                  }),
                  jsx('p', { style: { margin: 0, fontSize: 12.5, color: V11.body, lineHeight: 1.55 }, children: item.readinessDetail }),
                  jsx('div', {
                    style: {
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 8,
                    },
                    children: item.draftFigures.map((fig, idx) => jsx('div', {
                      style: {
                        border: `1px solid ${V11.line}`,
                        borderRadius: 10,
                        padding: '9px 11px',
                        background: V11.paper,
                        display: 'grid',
                        gap: 3,
                      },
                      children: [
                        jsx('span', { style: { fontSize: 11.5, color: V11.muted }, children: fig.label }),
                        jsx('strong', { className: 'ql-num', style: { fontSize: 14, fontWeight: 750, color: V11.ink }, children: fig.value }),
                        fig.note ? jsx('span', { style: { fontSize: 11, color: V11.muted, lineHeight: 1.4 }, children: fig.note }) : null,
                      ],
                    }, `${fig.label}-${idx}`)),
                  }),
                ],
              }),
              // 二、核对注意项
              item.warnings.length > 0 ? jsx('section', {
                'aria-label': '核对注意项',
                style: {
                  border: `1px solid ${V11.coralBorder}`,
                  borderRadius: 12,
                  padding: '11px 14px',
                  background: V11.coralTint,
                  display: 'grid',
                  gap: 6,
                },
                children: [
                  jsx('h4', { style: { margin: 0, fontSize: 13, fontWeight: 800, color: V11.ink }, children: '二、填表前请重点核对' }),
                  jsx('ul', {
                    style: { margin: 0, paddingLeft: 18, display: 'grid', gap: 5, fontSize: 12.5, color: V11.body, lineHeight: 1.55 },
                    children: item.warnings.map((w, idx) => jsx('li', { children: w }, idx)),
                  }),
                ],
              }) : null,
              // 三、大白话办理步骤
              jsx('section', {
                'aria-label': '保姆级办理步骤',
                style: cardStyle,
                children: [
                  jsx('h4', { style: { margin: 0, fontSize: 13.5, fontWeight: 800, color: V11.ink }, children: item.warnings.length > 0 ? '三、手把手办理步骤' : '二、手把手办理步骤' }),
                  jsx('ol', {
                    style: { margin: 0, paddingLeft: 20, display: 'grid', gap: 8, fontSize: 13, color: V11.ink, lineHeight: 1.6 },
                    children: item.steps.map((step, idx) => jsx('li', { children: step }, idx)),
                  }),
                ],
              }),
              jsx('p', {
                style: { margin: 0, fontSize: 11.5, color: V11.muted, lineHeight: 1.5 },
                children: complianceNotice,
              }),
            ],
          }),
          // 底部操作栏
          jsx('footer', {
            style: {
              padding: '12px 18px',
              background: V11.white,
              borderTop: `1px solid ${V11.line}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            },
            children: [
              jsx('button', {
                type: 'button',
                className: 'ql-btn-soft',
                'data-qianlai-tax-modal-ask': true,
                onClick: () => {
                  onClose()
                  onAskInChat(item)
                },
                style: { ...V11_SOFT_GREEN_BUTTON, padding: '7px 13px', fontSize: 12.5 },
                children: '让张姐在对话里一步步带我办',
              }),
              jsx('button', {
                type: 'button',
                className: 'ql-btn-primary',
                'data-qianlai-tax-modal-upload': true,
                onClick: () => {
                  onClose()
                  onUploadReceipt(item)
                },
                style: { ...V11_PRIMARY_BUTTON, padding: '7px 14px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 },
                children: [qlIcon(jsx, 'check', 13), '报完了，上传回执 / 截图消警'],
              }),
            ],
          }),
        ],
      }),
    })
  }
}
