/**
 * 钱来 V1.1 自定义 Popover 下拉选择框：
 * - 在真实浏览器（支持 Popover API）中彻底替代 Windows 原生蓝底 <select> 弹窗，
 *   使用圆角白卡 + 钱来绿 #9AE36D 选中态 + 深墨字 #1A1C1A，同时保留隐藏原生 <select> 代理
 *   以兼容 FormData / required 校验 / form.elements.namedItem。
 * - 在不支持 Popover 的环境（如 Vitest 无 DOM 单测）自动退回标准 <select>，确保现有单测零破坏。
 */
import { qlIcon, V11 } from './brand-v11.js'
import type { JsxFn } from './rpc-contracts.js'

const clamp = (value: number, min: number, max: number) => value < min ? min : value > max ? max : value

const selectProxyStyle = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: 0,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  pointerEvents: 'none',
  opacity: 0,
}

const selectPopoverCss = [
  '.qianlai-select-popover {',
  '  position: fixed; inset: auto; margin: 0; box-sizing: border-box;',
  '  min-width: 148px; max-width: calc(100vw - 16px); max-height: min(268px, calc(100dvh - 24px));',
  '  overflow-y: auto; padding: 5px;',
  `  border: 1px solid ${V11.line}; border-radius: 12px;`,
  `  background: var(--dsw-alias-background-primary, ${V11.white});`,
  `  color: var(--dsw-alias-label-primary, ${V11.ink});`,
  '  box-shadow: 0 12px 32px rgba(26, 28, 26, 0.14);',
  '  font: inherit; font-size: 13.5px;',
  '}',
  '@keyframes ql-select-pop-in {',
  '  0% { opacity: 0; transform: translateY(-4px) scale(0.98); }',
  '  100% { opacity: 1; transform: translateY(0) scale(1); }',
  '}',
  '.qianlai-select-popover:popover-open {',
  '  animation: ql-select-pop-in 160ms cubic-bezier(0.22, 1, 0.36, 1) both;',
  '}',
  '@media (prefers-reduced-motion: reduce) {',
  '  .qianlai-select-popover:popover-open { animation: none !important; }',
  '}',
  '.qianlai-select-popover.ql-select-day-grid {',
  '  width: min(296px, calc(100vw - 16px)); max-height: none; overflow: visible; padding: 10px;',
  '}',
  '.qianlai-select-popover .ql-day-grid-head {',
  `  display: flex; align-items: center; justify-content: space-between; margin: 0 2px 8px; font-size: 11.5px; color: ${V11.muted};`,
  '}',
  '.qianlai-select-popover .ql-day-grid-body {',
  '  display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px;',
  '}',
  '.qianlai-select-popover .ql-select-option {',
  '  width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px;',
  '  padding: 7px 10px; border: 0; border-radius: 8px; background: transparent; color: inherit;',
  '  font: inherit; text-align: left; cursor: pointer; min-height: 34px; box-sizing: border-box;',
  '  transition: background 120ms ease;',
  '}',
  '.qianlai-select-popover.ql-select-day-grid .ql-select-option.ql-day-cell {',
  '  justify-content: center; padding: 0; min-height: 34px; font-size: 13px; font-weight: 550; font-variant-numeric: tabular-nums;',
  '}',
  '.qianlai-select-popover .ql-select-option:disabled { opacity: 0.42; cursor: default; }',
].join('\n')

function isDayOfMonthOptions(options: readonly SelectOptionItem[]): boolean {
  if (options.length < 28 || options.length > 31) return false
  return options.every((opt, i) => String(opt.value) === String(i + 1) && /^\d{1,2}\s*日?$/.test(opt.label.trim()))
}

function positionSelectPopover(popover: HTMLElement, trigger: HTMLElement): boolean {
  const anchor = trigger.getBoundingClientRect()
  const { clientWidth: width, clientHeight: height } = trigger.ownerDocument.documentElement
  if (anchor.bottom <= 0 || anchor.top >= height) return false
  const minW = Math.max(148, Math.round(anchor.width))
  popover.style.minWidth = minW + 'px'
  const popW = Math.max(popover.offsetWidth, minW)
  const x = clamp(anchor.left, 8, Math.max(8, width - popW - 8))
  const below = anchor.bottom + 5
  const above = anchor.top - popover.offsetHeight - 5
  const y = clamp(below + popover.offsetHeight + 8 <= height ? below : above,
    8, Math.max(8, height - popover.offsetHeight - 8))
  Object.assign(popover.style, { left: x + 'px', top: y + 'px' })
  return true
}

export interface SelectOptionItem {
  readonly value: string
  readonly label: string
  readonly disabled?: boolean
}

export function createQianlaiSelect(
  {
    jsx,
    useState,
    useRef,
    useEffect,
  }: {
    jsx: JsxFn
    useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
    useRef: <T>(initial: T) => { current: T }
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  },
  supportsPopover: boolean,
) {
  if (!supportsPopover) {
    return function NativeSelect({
      id, name, value = '', options = [], placeholder = '请选择', required = false, disabled = false,
      onChange, onBlur, style, className, 'aria-invalid': invalid, 'aria-describedby': describedBy, 'aria-required': ariaRequired,
    }: {
      id?: string
      name?: string
      value?: string
      options: readonly SelectOptionItem[]
      placeholder?: string
      required?: boolean
      disabled?: boolean
      onChange?: (event: { target: { value: string } }) => void
      onBlur?: () => void
      style?: Record<string, unknown>
      className?: string
      'aria-invalid'?: boolean
      'aria-describedby'?: string
      'aria-required'?: boolean
    }) {
      return jsx('select', {
        id, name, value, required: required || undefined, disabled, onChange, onBlur, style, ...(className ? { className } : {}),
        'aria-invalid': invalid, 'aria-describedby': describedBy, 'aria-required': ariaRequired,
        children: [
          jsx('option', { value: '', disabled: required, children: placeholder }, '__placeholder__'),
          ...options.map(opt => jsx('option', { value: opt.value, disabled: opt.disabled, children: opt.label }, opt.value)),
        ],
      })
    }
  }

  return function QianlaiSelect({
    id, name, value = '', options = [], placeholder = '请选择', required = false, disabled = false,
    onChange, onBlur, style, className, 'aria-invalid': invalid, 'aria-describedby': describedBy, 'aria-required': ariaRequired,
  }: {
    id?: string
    name?: string
    value?: string
    options: readonly SelectOptionItem[]
    placeholder?: string
    required?: boolean
    disabled?: boolean
    onChange?: (event: { target: { value: string } }) => void
    onBlur?: () => void
    style?: Record<string, unknown>
    className?: string
    'aria-invalid'?: boolean
    'aria-describedby'?: string
    'aria-required'?: boolean
  }) {
    const triggerRef = useRef(null) as { current: HTMLButtonElement | null }
    const popoverRef = useRef(null) as { current: HTMLDivElement | null }
    const onBlurRef = useRef(onBlur) as { current: (() => void) | undefined }
    useEffect(() => {
      onBlurRef.current = onBlur
    })
    const [open, setOpen] = useState(false)
    const isDisabled = disabled || options.length === 0
    const isDayGrid = isDayOfMonthOptions(options)
    const selectedOption = options.find(opt => opt.value === String(value ?? ''))
    const displayLabel = selectedOption ? selectedOption.label : placeholder
    const listId = (id || name || 'ql-select') + '-listbox'

    function close(restoreFocus: boolean) {
      setOpen(false)
      if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
    }

    useEffect(() => {
      if (isDisabled && open) setOpen(false)
    }, [isDisabled, open])

    useEffect(() => {
      if (!open) return
      const panel = popoverRef.current
      const button = triggerRef.current
      const doc = button?.ownerDocument
      if (!doc || !panel || !button) return
      const reposition = () => {
        if (!positionSelectPopover(panel, button)) setOpen(false)
      }
      const dismiss = (event: Event) => {
        const target = event.target as Node | null
        if (target && !panel.contains(target) && !button.contains(target)) {
          setOpen(false)
          onBlurRef.current?.()
        }
      }
      panel.showPopover()
      reposition()
      const selectedBtn = panel.querySelector('[aria-selected="true"]') as HTMLElement | null
      const firstBtn = panel.querySelector('button:not(:disabled)') as HTMLElement | null
      ;(selectedBtn ?? firstBtn)?.focus({ preventScroll: true })
      const view = doc.defaultView
      const Resize = view?.ResizeObserver
      const resize = Resize ? new Resize(reposition) : undefined
      resize?.observe(panel)
      resize?.observe(button)
      view?.addEventListener('resize', reposition)
      doc.addEventListener('scroll', reposition, true)
      doc.addEventListener('pointerdown', dismiss, true)
      return () => {
        resize?.disconnect()
        view?.removeEventListener('resize', reposition)
        doc.removeEventListener('scroll', reposition, true)
        doc.removeEventListener('pointerdown', dismiss, true)
        if (panel.matches(':popover-open')) panel.hidePopover()
      }
    }, [open])

    function pick(nextValue: string) {
      onChange?.({ target: { value: nextValue } })
      close(true)
      onBlur?.()
    }

    function onListKeyDown(event: KeyboardEvent) {
      const panel = popoverRef.current
      if (!panel) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close(true)
        return
      }
      const buttons = Array.from(panel.querySelectorAll('button:not(:disabled)')) as HTMLElement[]
      if (!buttons.length) return
      const idx = buttons.indexOf(panel.ownerDocument.activeElement as HTMLElement)
      const step = isDayGrid ? 7 : 1
      if (event.key === 'ArrowRight' && isDayGrid) {
        event.preventDefault()
        buttons[(idx + 1) % buttons.length]?.focus()
      } else if (event.key === 'ArrowLeft' && isDayGrid) {
        event.preventDefault()
        buttons[(idx - 1 + buttons.length) % buttons.length]?.focus()
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        buttons[(idx + step) % buttons.length]?.focus()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        buttons[(idx - step + buttons.length) % buttons.length]?.focus()
      } else if (event.key === 'Home') {
        event.preventDefault()
        buttons[0]?.focus()
      } else if (event.key === 'End') {
        event.preventDefault()
        buttons[buttons.length - 1]?.focus()
      }
    }

    return jsx('div', {
      style: { position: 'relative', minWidth: 0, width: '100%' },
      children: [
        jsx('select', {
          name,
          value: value ?? '',
          required: required || undefined,
          disabled: isDisabled,
          onChange,
          style: selectProxyStyle,
          'aria-hidden': true,
          tabIndex: -1,
          onFocus: () => triggerRef.current?.focus({ preventScroll: true }),
          children: [
            jsx('option', { value: '', disabled: required, children: placeholder }, '__placeholder__'),
            ...options.map(opt => jsx('option', { value: opt.value, disabled: opt.disabled, children: opt.label }, opt.value)),
          ],
        }),
        jsx('button', {
          ref: triggerRef,
          id,
          type: 'button',
          role: 'combobox',
          className: className ? `ql-select-trigger ${className}` : 'ql-select-trigger',
          disabled: isDisabled,
          'aria-haspopup': 'listbox',
          'aria-expanded': open,
          'aria-controls': open ? listId : undefined,
          'aria-invalid': invalid,
          'aria-describedby': describedBy,
          'aria-required': ariaRequired,
          onClick: () => setOpen((prev: boolean) => !prev),
          onKeyDown: (event: KeyboardEvent) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (!open) setOpen(true)
            } else if (event.key === 'Escape' && open) {
              event.preventDefault()
              close(true)
            }
          },
          style: {
            ...(style ?? {}),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            width: '100%',
            textAlign: 'left',
            cursor: isDisabled ? 'default' : 'pointer',
            color: selectedOption ? 'var(--dsw-alias-label-primary, #1A1C1A)' : V11.muted,
            ...(open ? { borderColor: V11.ink } : {}),
          },
          children: [
            jsx('span', {
              style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: 1 },
              children: displayLabel,
            }),
            jsx('span', {
              'aria-hidden': true,
              style: {
                display: 'inline-flex',
                color: V11.muted,
                transform: open ? 'rotate(180deg)' : 'none',
                transition: 'transform 150ms ease',
              },
              children: qlIcon(jsx, 'down', 14),
            }),
          ],
        }),
        open ? jsx('div', {
          ref: popoverRef,
          id: listId,
          popover: 'manual',
          role: 'listbox',
          className: isDayGrid ? 'qianlai-select-popover ql-select-day-grid' : 'qianlai-select-popover',
          onKeyDown: onListKeyDown,
          children: isDayGrid
            ? [
                jsx('style', { children: selectPopoverCss }),
                jsx('div', {
                  className: 'ql-day-grid-head',
                  children: [
                    jsx('span', { children: '选择每月日期（日）' }),
                    !required && selectedOption ? jsx('button', {
                      type: 'button',
                      onClick: () => pick(''),
                      style: { border: 0, background: 'transparent', color: V11.muted, fontSize: 11.5, cursor: 'pointer', padding: '2px 4px' },
                      children: '清除',
                    }) : null,
                  ],
                }),
                jsx('div', {
                  className: 'ql-day-grid-body',
                  children: options.map(opt => {
                    const active = opt.value === String(value ?? '')
                    return jsx('button', {
                      type: 'button',
                      role: 'option',
                      className: 'ql-select-option ql-day-cell',
                      disabled: opt.disabled,
                      'aria-selected': active,
                      'aria-label': `每月 ${opt.value} 日`,
                      title: `每月 ${opt.value} 日`,
                      onClick: () => pick(opt.value),
                      children: opt.value,
                    }, opt.value)
                  }),
                }),
              ]
            : [
                jsx('style', { children: selectPopoverCss }),
                ...(!required ? [jsx('button', {
                  type: 'button',
                  role: 'option',
                  className: 'ql-select-option',
                  'aria-selected': !selectedOption,
                  onClick: () => pick(''),
                  children: [
                    jsx('span', { style: { color: V11.muted }, children: placeholder }),
                    !selectedOption ? qlIcon(jsx, 'check', 14) : null,
                  ],
                }, '__empty__')] : []),
                ...options.map(opt => {
                  const active = opt.value === String(value ?? '')
                  return jsx('button', {
                    type: 'button',
                    role: 'option',
                    className: 'ql-select-option',
                    disabled: opt.disabled,
                    'aria-selected': active,
                    onClick: () => pick(opt.value),
                    children: [
                      jsx('span', { style: { overflowWrap: 'anywhere' }, children: opt.label }),
                      active ? qlIcon(jsx, 'check', 14) : null,
                    ],
                  }, opt.value)
                }),
              ],
        }) : null,
      ],
    })
  }
}
