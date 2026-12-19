import type { CompanyOnboarding } from './company-onboarding.js'
import { historicalHandoffProgress } from './historical-handoff.js'
import type { BookStore } from './store.js'

/**
 * 未开正式账（空账本或样本账）时默认暴露的基础工具。
 * 建档工具 `moneycome_onboarding` 在正式账本中亦始终保留（用于查看/编辑档案与补登记对公账户）。
 */
const BASE_TOOLS = [
  'moneycome_book_status',
  'moneycome_onboarding',
  'moneycome_open_book',
  'moneycome_wechat',
  'moneycome_read_upload',
  'moneycome_read_referenced_pdf',
  'moneycome_work_progress',
  'moneycome_material_archive',
  'moneycome_work_matter',
] as const

/**
 * 样本账模式下额外开放的全部只读演示工具，保证老板可完整体验查余额、查利润、资产负债表、
 * 凭证列表、结账检查、工作汇报、报表预览与临期提醒，同时隐藏正式账本的写入/变更工具。
 */
const SAMPLE_BOOK_READ_TOOLS = [
  'moneycome_read_balances',
  'moneycome_read_profit',
  'moneycome_financial_statements',
  'moneycome_list_vouchers',
  'moneycome_upcoming',
  'moneycome_closing_check',
  'moneycome_posting_guide',
  'moneycome_work_briefing',
  'moneycome_company_report',
  'moneycome_quarter_filing_prep',
  'moneycome_unrecorded_statement_lines',
] as const

/**
 * 正式账本核心工具集：
 * - 不以期初是否录入为前提锁定税务准备（新开账企业也可立即响应 moneycome_upcoming 办理税务准备）；
 * - 不因建档曾选 payroll: 'none' 而永久锁定工资与社保工具（企业后续开始招人时仍可直接办理，
 *   静默降噪由 prompt-context.ts 承担，不通过剥夺工具阻断业务）；
 * - 包含老板工作汇报 `moneycome_work_briefing`。
 */
const FORMAL_BOOK_CORE_TOOLS = [
  'moneycome_read_balances',
  'moneycome_read_profit',
  'moneycome_financial_statements',
  'moneycome_list_vouchers',
  'moneycome_company_report',
  'moneycome_export_review_pack',
  'moneycome_upcoming',
  'moneycome_closing_check',
  'moneycome_posting_guide',
  'moneycome_work_briefing',
  'moneycome_check_invoice',
  'moneycome_record_entry',
  'moneycome_import_statement',
  'moneycome_receipt_match',
  'moneycome_set_company_facts',
  'moneycome_close_period',
  'moneycome_tax_work',
  'moneycome_quarter_filing_prep',
  'moneycome_payroll',
  'moneycome_benefits',
  'moneycome_funds_schedule',
  'moneycome_historical_handoff',
] as const

/** 仅限桌面或网页端使用的交互式工具（微信会话由 guard 与执行层双重拒绝）。 */
export const DESKTOP_ONLY_TOOLS = new Set([
  'moneycome_onboarding',
  'moneycome_historical_backfill',
  'moneycome_payroll',
  'moneycome_benefits',
])

/**
 * 根据当前账本真实状态动态计算本轮应对大模型注册的工具集合：
 * 1. 未建账（!company）：只暴露基础建档/材料/状态工具（9 个）；
 * 2. 样本账（company.isSample）：基础工具 + 全套只读演示工具（20 个），隐藏正式账写工具；
 * 3. 正式账本（company && !company.isSample）：无论是否存在未完成/已暂缓的建档草稿，
 *    一律解锁正式账本核心工具，并按账本事实（起账月未锁、有未结月凭证、有流水、有已锁月、
 *    有历史交接）按需暴露生命周期工具，同时隐藏已不再适用的 `moneycome_open_book`。
 */
export function resolveVisibleToolNames(store: BookStore, _onboarding?: CompanyOnboarding): Set<string> {
  return store.readTransaction(() => {
    const company = store.company()
    const visible = new Set<string>(BASE_TOOLS)

    if (!company) {
      return visible
    }

    if (company.isSample) {
      for (const name of SAMPLE_BOOK_READ_TOOLS) visible.add(name)
      return visible
    }

    // 正式账本已存在：体验版一台电脑只记一家账，隐藏开账工具避免误触
    visible.delete('moneycome_open_book')
    for (const name of FORMAL_BOOK_CORE_TOOLS) visible.add(name)

    const locked = new Set(store.lockedPeriods())
    if (!locked.has(company.accountingStartMonth)) {
      visible.add('moneycome_set_opening_balances')
    }

    const postedPeriods = store.postedPeriods()
    const hasOpenVouchers = postedPeriods.some(period => !locked.has(period))
    if (hasOpenVouchers) {
      visible.add('moneycome_void_voucher')
      visible.add('moneycome_add_evidence')
    }

    if (store.hasStatementLines()) {
      visible.add('moneycome_unrecorded_statement_lines')
      visible.add('moneycome_link_statement')
      visible.add('moneycome_rename_bank_account')
    }

    if (locked.size > 0) {
      visible.add('moneycome_reverse_voucher')
    }

    const handoff = historicalHandoffProgress(store)
    const hasActiveHandoff = handoff.plans.length > 0 || handoff.balances.length > 0
    if (hasActiveHandoff || store.historicalPeriods().length > 0) {
      visible.add('moneycome_historical_backfill')
    }

    return visible
  })
}
