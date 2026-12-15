import { prepareOpenBook, prepareOpeningBalances, type OpeningBalanceInput } from './book.js'
import { prepareClosePeriod } from './closing.js'
import { prepareReverseVoucher, prepareVoidVoucher, recordEntry, type RecordEntryInput } from './entries.js'
import type { LoadedPack } from './pack.js'
import type { Refusal } from './period.js'
import { balanceTransferItems } from './reports.js'
import type { BookStore } from './store.js'

/** 宿主通过 Markdown 组件渲染原生确认详情，需对标点转义保留原样。 */
export const questionDetail = (text: string): string =>
  text.split('\n').map(line => line.replace(/[!-/:-@\x5b-\x60{-~]/g, '\\$&')).join('  \n')

/** 仅转义用户自由文本里的 Markdown 语法字符，用于嵌入结构化确认卡表格或引用块。 */
export const escapeMarkdownInline = (text: string): string =>
  cleanLine(text).replace(/[\\`*_[\]<>|]/g, '\\$&')

/** 为确认卡金额补千分位逗号（如 36000.00 -> 36,000.00）。 */
export function formatApprovalAmount(raw: unknown): string {
  const str = cleanLine(raw)
  const m = str.match(/^([+-]?)(\d[\d,]*)(\.\d+)?$/)
  if (!m) return str
  const [, sign = '', intPart = '', decPart = ''] = m
  return `${sign}${intPart.replace(/,/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${decPart}`
}

/** 构造带标题引用和要点列表的结构化 Markdown 确认详情（防注入转义所有用户字段）。 */
export function buildStructuredCardDetail(
  headline: string,
  items: readonly string[],
  footer?: string,
): string {
  const safeHeadline = escapeMarkdownInline(headline)
  const safeItems = items
    .map(item => escapeMarkdownInline(item))
    .filter(Boolean)
    .map(item => `- ${item}`)
  const parts = [`> **${safeHeadline}**`]
  if (safeItems.length) parts.push(safeItems.join('\n'))
  if (footer) parts.push(`*${escapeMarkdownInline(footer)}*`)
  return parts.join('\n\n')
}

/** 稳定键序序列化，用于将宿主审批回执精确绑定到当次规范化参数。 */
export const canonical = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item)

/**
 * DSH 运行时会校验工具返回值必须为 lossless JSON（对象不能含值为 undefined 的键、bigint 或 NaN/Infinity）。
 * 统一清理所有工具返回结构，保留 `imageAttachments` 原宿主附件句柄不动。
 */
export function toLosslessJson(value: unknown, preserveKey = ''): unknown {
  if (preserveKey === 'imageAttachments' && Array.isArray(value)) return value
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number' && !Number.isFinite(value)) return null
  if (Array.isArray(value)) return value.map(item => (item === undefined ? null : toLosslessJson(item)))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined) continue
    out[key] = toLosslessJson(item, key)
  }
  return out
}

export const onboardingCardQuestion = new RegExp([
  '建档|重新核对(?:企业)?(?:情况|资料)|企业(?:全称|名称|实际开展)|统一社会信用代码|成立日期',
  '纳税人(?:身份|类型|资格|状态)|税务(?:登记的?)?状态|主管税务机关|企业所得税征收方式|会计制度',
  '实际经营|以上都没有|银行账户情况|银行账号|开户(?:行|日期)',
  '(?:旧账|代账公司).{0,25}(?:做到|记到|哪[个一]?月)|起账月份?|开始记账的月份|发薪(?:安排|日)|社保情况',
].join('|'), 'u')

export function asksSeveralFacts(question: string): boolean {
  const marks = question.match(/[?？]/gu)?.length ?? 0
  const items = question.match(/(?:^|\n)\s*(?:[-*]|[1-9]\d*[、.)）])\s*\S/gu)?.length ?? 0
  return marks > 1 || items > 1
}

export function questionResult(data: unknown, callId: string): 'answered' | 'unanswered' | undefined {
  const message = (data as { message?: {
    source?: { kind?: string; callId?: string }; toolCallId?: string; isError?: boolean
    content?: { type?: string; text?: string }[]
  } } | undefined)?.message
  if (message?.source?.kind !== 'tool' || (message.source.callId ?? message.toolCallId) !== callId) return undefined
  const part = message.content?.[0]
  if (message.isError || part?.type !== 'text' || typeof part.text !== 'string') return 'unanswered'
  try {
    const result = JSON.parse(part.text) as { answers?: { selected?: unknown; custom?: unknown }[] }
    if (!Array.isArray(result?.answers) || result.answers.length !== 1) return 'unanswered'
    const answer = result.answers[0]
    if ((Array.isArray(answer?.selected) && answer.selected.some(value => typeof value === 'string' && value.trim())) ||
      (typeof answer?.custom === 'string' && answer.custom.trim())) return 'answered'
  } catch { /* Only an actual native answer releases the pending question. */ }
  return 'unanswered'
}

const cleanLine = (value: unknown) => String(value ?? '').replace(/[\s\u202a-\u202e\u2066-\u2069]+/g, ' ').trim()
const formatMonth = (monthKey: string) => {
  const [year, month] = monthKey.split('-')
  return `${year} 年 ${Number(month)} 月`
}

/**
 * 为 6 类高危写账操作预演并生成面向老板的中文业务影响审批摘要；
 * 前置校验不通过时直接返回对应 Refusal，避免无效弹出审批卡。
 */
export function buildCriticalApprovalReason(
  store: BookStore,
  pack: LoadedPack,
  name: string,
  args: Record<string, unknown>,
  entryQuestion: boolean,
  now: Date,
): { readonly accepted: true; readonly reason: string; readonly detail?: string } | Refusal {
  const transferKinds = balanceTransferItems(pack.payload).map((item) => item.itemId)
  const book = store.company()?.name ?? '未开账'

  if (name === 'moneycome_record_entry') {
    const preview = recordEntry(store, pack, { ...args, preview: true } as unknown as RecordEntryInput, now)
    if (!preview.accepted) return preview
    const reason = [
      `账本：${cleanLine(book)}`,
      '操作：正式记账',
      `日期：${cleanLine(args.date)}`,
      `摘要：${cleanLine(args.summary)}`,
      '',
      '本次分录',
      ...preview.legs.map(leg => `${leg.side}\u3000${cleanLine(leg.subjectName)}（${leg.subjectCode}）\u3000${leg.amount} 元`),
      ...(args.invoiceNumber ? [`发票号码：${cleanLine(args.invoiceNumber)}`] : []),
      ...(Array.isArray(args.statementLineIds) && args.statementLineIds.length ? [`关联流水：${args.statementLineIds.length} 笔`] : []),
      '',
      entryQuestion ? '确认后将生成本笔凭证。' : '允许一次后将正式生成凭证。拒绝或取消时，本次操作不入账。',
    ].join('\n')
    const extras: string[] = []
    if (args.invoiceNumber) extras.push(`发票号码 \`${escapeMarkdownInline(String(args.invoiceNumber))}\``)
    if (Array.isArray(args.statementLineIds) && args.statementLineIds.length) extras.push(`关联银行流水 **${args.statementLineIds.length} 笔**`)
    const detail = entryQuestion
      ? [
          `> **${escapeMarkdownInline(String(args.date ?? ''))} · 正式记账** · ${escapeMarkdownInline(book)}`,
          `> 摘要：**${escapeMarkdownInline(String(args.summary ?? ''))}**`,
          '',
          '| 方向 | 会计科目 | 金额（元） |',
          '| :---: | :--- | ---: |',
          ...preview.legs.map(leg =>
            `| **${leg.side}** | ${escapeMarkdownInline(leg.subjectName)} \`${escapeMarkdownInline(leg.subjectCode)}\` | **${formatApprovalAmount(leg.amount)}** |`),
          ...(extras.length ? ['', extras.join(' · ')] : []),
          '',
          '*确认后将生成本笔凭证。*',
        ].join('\n')
      : undefined
    return { accepted: true, reason, ...(detail ? { detail } : {}) }
  }

  if (name === 'moneycome_set_opening_balances') {
    const preview = prepareOpeningBalances(store, pack, args.balances as OpeningBalanceInput[])
    if (!preview.accepted) return preview
    const { accountingStartMonth, balances, debitTotal, creditTotal } = preview.summary
    return {
      accepted: true,
      reason: [
        '录入期初余额。',
        `账本为「${cleanLine(preview.companyName)}」。`,
        `起账月份为 ${formatMonth(accountingStartMonth)}。`,
        ...(balances.length ? [
          ...balances.map(item => `${cleanLine(item.subjectName)}（${item.subjectCode}）${item.side}方余额为 ${item.balance} 元。`),
          `借方合计 ${debitTotal} 元，贷方合计 ${creditTotal} 元。其余科目按 0 元录入。`,
        ] : ['各科目的期初余额按 0 元录入。']),
        preview.replacesExisting
          ? '选择「允许一次」后，本次结果将整体替换已录入的期初余额。'
          : '选择「允许一次」后，将上述期初余额保存到账本。',
      ].join('\n'),
    }
  }

  if (name === 'moneycome_open_book') {
    const preview = prepareOpenBook(store, {
      companyName: String(args.companyName ?? ''),
      ...(typeof args.taxId === 'string' ? { taxId: args.taxId } : {}),
      accountingStartMonth: String(args.accountingStartMonth ?? ''),
      ...(args.replaceSampleBook === true ? { replaceSampleBook: true } : {}),
    })
    if (!preview.accepted) return preview
    return {
      accepted: true,
      reason: [
        preview.replacesSampleBook ? '操作：替换样本账并建立企业账本' : '操作：建立企业账本',
        `企业：${cleanLine(preview.companyName)}`,
        ...(preview.taxId ? [`纳税人识别号：${cleanLine(preview.taxId)}`] : []),
        `起账月份：${formatMonth(preview.accountingStartMonth)}`,
        ...(preview.previousSampleName ? [`原样本账：${cleanLine(preview.previousSampleName)}`] : []),
        '',
        preview.replacesSampleBook
          ? `允许一次后将清空当前样本账并建立「${cleanLine(preview.companyName)}」的正式账本，样本账数据不会保留。拒绝或取消时，账本保持不变。`
          : `允许一次后将建立「${cleanLine(preview.companyName)}」的正式账本。拒绝或取消时，不创建账本。`,
      ].join('\n'),
    }
  }

  if (name === 'moneycome_void_voucher') {
    const preview = prepareVoidVoucher(store, transferKinds, {
      voucherNo: String(args.voucherNo ?? ''),
      reason: String(args.reason ?? ''),
    })
    if (!preview.accepted) return preview
    return {
      accepted: true,
      reason: [
        `账本：${cleanLine(preview.companyName)}`,
        '操作：作废凭证',
        `账期：${formatMonth(preview.periodKey)}`,
        `凭证号：${cleanLine(preview.voucher.voucherNo)}`,
        `原日期：${cleanLine(preview.voucher.voucherDate)}`,
        `原摘要：${cleanLine(preview.voucher.summary)}`,
        `作废原因：${cleanLine(preview.reason)}`,
        '',
        '原凭证分录',
        ...preview.legs.map(leg => `${leg.side}\u3000${cleanLine(leg.subjectName)}（${leg.subjectCode}）\u3000${leg.amount} 元`),
        ...(preview.linkedInvoiceNumber ? [`关联释放：将解除发票 ${cleanLine(preview.linkedInvoiceNumber)} 的入账关联，可重新记账。`] : []),
        ...(preview.linkedStatementLineCount > 0 ? [`关联释放：将解除 ${preview.linkedStatementLineCount} 笔银行流水的入账关联，需重新核对记账。`] : []),
        '',
        '允许一次后将作废该凭证，凭证号不再复用。拒绝或取消时，凭证保持有效。',
      ].join('\n'),
    }
  }

  if (name === 'moneycome_reverse_voucher') {
    const preview = prepareReverseVoucher(store, pack, transferKinds, {
      voucherNo: String(args.voucherNo ?? ''),
      date: String(args.date ?? ''),
      reason: String(args.reason ?? ''),
      ...(typeof args.intent === 'string' ? { intent: args.intent } : {}),
      ...(typeof args.replacementPeriod === 'string' ? { replacementPeriod: args.replacementPeriod } : {}),
    }, now)
    if (!preview.accepted) return preview
    const intentLine = preview.intent === 'cancel'
      ? '整笔撤销（无需补记）'
      : preview.intent === 'correct' && preview.replacementPeriod
        ? `冲销后补记（计划在 ${formatMonth(preview.replacementPeriod)} 补记更正凭证）`
        : '待后续确认是否补记'
    return {
      accepted: true,
      reason: [
        `账本：${cleanLine(preview.companyName)}`,
        '操作：冲销已结账月份凭证',
        `原凭证：${cleanLine(preview.original.voucherNo)}（${cleanLine(preview.original.voucherDate)}，${formatMonth(preview.originalPeriod)}已结账）`,
        `原摘要：${cleanLine(preview.original.summary)}`,
        `冲销日期：${cleanLine(preview.date)}（记入 ${formatMonth(preview.periodKey)}）`,
        `冲销原因：${cleanLine(preview.reason)}`,
        `后续处理：${intentLine}`,
        '',
        '本次冲销分录',
        ...preview.legs.map(leg => `${leg.side}\u3000${cleanLine(leg.subjectName)}（${leg.subjectCode}）\u3000${leg.amount} 元`),
        '',
        `允许一次后将在 ${formatMonth(preview.periodKey)} 生成反向冲销凭证，不改动已结账月份，但会影响冲销当月的损益或科目余额；仅冲销账面记录，不退税、不退款、不作废发票。拒绝或取消时，账本保持不变。`,
      ].join('\n'),
    }
  }

  if (name === 'moneycome_close_period') {
    const preview = prepareClosePeriod(store, pack, String(args.periodKey ?? ''), now)
    if (!preview.accepted) return preview
    return {
      accepted: true,
      reason: [
        `账本：${cleanLine(preview.companyName)}`,
        '操作：月末结账并锁月',
        `结账月份：${formatMonth(preview.periodKey)}`,
        `本期凭证：${preview.voucherCount} 张`,
        ...(preview.profit ? [
          `本期利润摘要：营业收入 ${preview.profit.revenue} 元，费用 ${preview.profit.expense} 元，净利润 ${preview.profit.profit} 元`,
        ] : []),
        ...(preview.transferItems.length ? [`自动结转：${preview.transferItems.map(cleanLine).join('、')}`] : []),
        '',
        `允许一次后将执行本期损益结转并锁定 ${formatMonth(preview.periodKey)}；锁月后不能在该月新增、作废凭证、补凭据或导入流水，后续差错须在未结月份冲销处理。拒绝或取消时，本月保持未结账。`,
      ].join('\n'),
    }
  }

  return {
    accepted: true,
    reason: `账本：${book}\n操作：${name}\n参数：${canonical(args)}\n只批准本次操作；拒绝或取消不会执行。`,
  }
}
