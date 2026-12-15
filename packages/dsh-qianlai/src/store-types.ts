export interface Company {
  readonly name: string
  readonly taxId?: string
  readonly accountingStartMonth: string
  readonly isSample: boolean
}

export interface ReportArtifact {
  readonly id: string
  readonly kind: string
  readonly periodKey: string
  readonly version: number
  readonly fingerprint: string
  readonly fileName: string
  readonly createdAt: string
}

export interface WorkEvent {
  readonly id: number
  readonly operation: string
  readonly request: Record<string, unknown>
  readonly result: Record<string, unknown>
  readonly createdAt: string
}

export interface WorkMaterial {
  readonly id: number
  readonly name: string
  readonly status: 'read' | 'failed'
  readonly code: string | null
  readonly updatedAt: string
}

export interface WorkMaterialLink {
  readonly materialId: number
  readonly replacesMaterialId?: number
}

export interface WorkMatter {
  readonly id: number
  readonly title: string
  readonly period: string | null
  readonly missing: readonly string[]
  readonly materialLinks: readonly WorkMaterialLink[]
  readonly revision: number
  readonly voucherNo: string | null
  readonly postingHash: string | null
  readonly updatedAt: string
}

export interface SubjectMovement {
  readonly subjectCode: string
  readonly subjectName: string
  /** 借方合计减贷方合计，单位分。 */
  readonly netDebitCents: bigint
}

export interface VoucherRecord {
  readonly id: number
  readonly voucherNo: string
  readonly voucherDate: string
  readonly summary: string
  readonly eventKind: string
  readonly ruleId: string
  readonly facts: Readonly<Record<string, string>>
  readonly requiredRoles: readonly string[]
  readonly evidenceRoles: readonly string[]
  readonly voided: boolean
  readonly legs: readonly {
    readonly direction: 'debit' | 'credit'
    readonly subjectCode: string
    readonly subjectName: string
    readonly amountCents: bigint
  }[]
}

export interface ActiveVoucherWithFacts extends VoucherRecord {
  readonly periodKey: string
  readonly facts: Readonly<Record<string, string>>
}

export interface StatementImport {
  readonly id: number
  readonly accountRef: string
  readonly from: string
  readonly to: string
  /** 这段流水开始前账户里的钱，单位分。旧版本导入的流水没记，为 null。 */
  readonly openingBalanceCents: bigint | null
}

export interface StatementLine {
  readonly id: number
  readonly accountRef: string
  readonly rowNumber: number
  readonly occurredOn: string
  readonly signedCents: bigint
  readonly counterparty: string | null
  readonly description: string | null
  readonly voucherNo: string | null
}

export interface InvoiceRecord {
  readonly invoiceNumber: string
  readonly issueDate: string | null
  readonly direction: string
  readonly counterparty: string | null
  readonly totalCents: bigint | null
  /** 核票时读到的票面要素原样，见 `InvoiceReading`。 */
  readonly facts: Readonly<Record<string, unknown>>
  readonly voucherNo: string | null
}
