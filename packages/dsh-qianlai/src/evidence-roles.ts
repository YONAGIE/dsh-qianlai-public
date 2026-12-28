/**
 * 凭据角色中文标准名称与按钮短标签（零依赖纯映射模块）。
 * 独立拆出以消除 `entries.ts <-> closing.ts` 运行时循环依赖。
 */
export const EVIDENCE_ROLE_NAMES: Readonly<Record<string, string>> = {
  invoice: '发票',
  contract: '合同',
  settlement: '银行回单或流水',
  payroll_sheet: '工资表',
  tax_certificate: '完税凭证',
  receipt: '付款凭证或报销说明',
  bank_statement: '银行对账单',
  bank_receipt: '银行回单',
  social_receipt: '社保缴费证明',
  housing_fund_receipt: '公积金缴费证明',
  reimbursement: '报销单',
  expense_note: '报销说明',
  payment_voucher: '付款凭证',
  voucher: '凭据',
}

const EVIDENCE_ROLE_SHORT_LABELS: Readonly<Record<string, string>> = {
  invoice: '发票',
  contract: '合同',
  settlement: '银行回单',
  payroll_sheet: '工资表',
  tax_certificate: '完税凭证',
  receipt: '收据或凭据',
  bank_statement: '银行流水',
  bank_receipt: '银行回单',
  social_receipt: '社保证明',
  housing_fund_receipt: '公积金证明',
  reimbursement: '报销单',
  expense_note: '报销说明',
  payment_voucher: '付款凭证',
  voucher: '凭据',
  付款凭证或报销说明: '收据或凭据',
  银行回单或流水: '银行回单',
}

export function evidenceRoleName(role: string): string {
  const trimmed = role.trim()
  const lower = trimmed.toLowerCase()
  return EVIDENCE_ROLE_NAMES[trimmed] ?? EVIDENCE_ROLE_NAMES[lower] ?? trimmed
}

/** 面向按钮的简短中文补传标签，避免把长句或英文角色码直接拼进 CTA 按钮。 */
export function shortEvidenceLabel(role: string): string {
  const trimmed = role.trim()
  const lower = trimmed.toLowerCase()
  const hit = EVIDENCE_ROLE_SHORT_LABELS[trimmed] ?? EVIDENCE_ROLE_SHORT_LABELS[lower]
  if (hit) return hit
  const normalized = evidenceRoleName(trimmed)
  const hitAfter = EVIDENCE_ROLE_SHORT_LABELS[normalized]
  if (hitAfter) return hitAfter
  return normalized.length <= 6 ? normalized : '材料'
}
