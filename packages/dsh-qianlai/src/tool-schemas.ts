/**
 * 36 个工具共用的精简 JSON Schema 定义。
 *
 * 严格保留全部 type / enum / required / minimum / items / additionalProperties 校验约束，
 * 同时压缩重复长文描述以降低每轮发往大模型的 Schema Token 开销。
 */
export const str = (description: string) => ({ type: 'string', description })
export const periodKey = { periodKey: str('会计期间 YYYY-MM') }
export const stringMap = (description: string) => ({ type: 'object', additionalProperties: { type: 'string' }, description })
export const materialId = { type: 'integer', description: '已读材料 material.id' }

export const openingBalances = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      subjectCode: str('科目号如 1002'),
      side: { type: 'string', enum: ['debit', 'credit'], description: '借方 debit 或贷方 credit' },
      amount: str('元，无符号如 85000.00'),
    },
    required: ['subjectCode', 'side', 'amount'],
  },
  description: '非零科目余额列表',
}

export const statementProperties = {
  accountRef: str('开户行+尾号（沿用已登记/已导入写法）'),
  bankAccountId: str('已登记银行账户 ID'),
  sourceAccountTail: str('原件账号后4-6位，留前导零'),
  sourceBank: str('原件银行名'),
  materialId,
  periodStart: str('原件覆盖起日 YYYY-MM-DD'),
  periodEnd: str('原件覆盖止日 YYYY-MM-DD'),
  rows: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        rowNumber: { type: 'integer' },
        occurredAt: str('日期原文'),
        amount: str('金额原文'),
        direction: str('方向原文（金额带符号可省）'),
        counterpartyName: str('对方户名'),
        rawDescription: str('摘要'),
        balanceAfter: str('交易后余额'),
      },
      required: ['rowNumber', 'occurredAt', 'amount'],
    },
  },
  printedOpeningBalance: str('印刷期初余额'),
  printedClosingBalance: str('印刷期末余额'),
  printedInflowTotal: str('印刷收入合计'),
  printedOutflowTotal: str('印刷支出合计'),
  printedRowCount: { type: 'integer', description: '印刷笔数' },
  printedPeriodStart: str('印刷起日 YYYY-MM-DD'),
  printedPeriodEnd: str('印刷止日 YYYY-MM-DD'),
}

export const statementRequired = ['accountRef', 'periodStart', 'periodEnd', 'rows']

// 历史补账专用的紧凑子 Schema，避免把完整流水与期初说明重复拷贝进外层大 Schema
const compactOpeningBalances = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      subjectCode: { type: 'string' },
      side: { type: 'string', enum: ['debit', 'credit'] },
      amount: { type: 'string' },
    },
    required: ['subjectCode', 'side', 'amount'],
  },
}

const compactHistoryBalanceSource = {
  type: 'object',
  properties: { materialId: { type: 'integer' }, balances: compactOpeningBalances },
  required: ['materialId', 'balances'],
}

const compactStatementRow = {
  type: 'object',
  properties: {
    rowNumber: { type: 'integer' },
    occurredAt: { type: 'string' },
    amount: { type: 'string' },
    direction: { type: 'string' },
    counterpartyName: { type: 'string' },
    rawDescription: { type: 'string' },
    balanceAfter: { type: 'string' },
  },
  required: ['rowNumber', 'occurredAt', 'amount'],
}

const compactStatement = {
  type: 'object',
  properties: {
    accountRef: { type: 'string' },
    bankAccountId: { type: 'string' },
    sourceAccountTail: { type: 'string' },
    sourceBank: { type: 'string' },
    materialId: { type: 'integer' },
    periodStart: { type: 'string' },
    periodEnd: { type: 'string' },
    rows: { type: 'array', items: compactStatementRow },
    printedOpeningBalance: { type: 'string' },
    printedClosingBalance: { type: 'string' },
    printedInflowTotal: { type: 'string' },
    printedOutflowTotal: { type: 'string' },
    printedRowCount: { type: 'integer' },
    printedPeriodStart: { type: 'string' },
    printedPeriodEnd: { type: 'string' },
  },
  required: [...statementRequired, 'materialId', 'sourceBank', 'sourceAccountTail'],
}

export function buildHistoricalPeriodsSchema(manualEvidenceEnum?: readonly string[]) {
  return {
    type: 'array',
    description: '各缺月补账明细（字段格式同 import_statement 与 record_entry）',
    items: {
      type: 'object',
      properties: {
        ...periodKey,
        opening: { ...compactHistoryBalanceSource, description: '原件期初余额' },
        closing: { ...compactHistoryBalanceSource, description: '原件期末余额' },
        noActivityMaterialId: { type: 'integer', minimum: 1, description: '无业务原件 ID' },
        statements: { type: 'array', items: compactStatement },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              materialId: { type: 'integer', minimum: 1 },
              sourceRef: str('单据号/行号'),
              date: str('YYYY-MM-DD'),
              summary: { type: 'string' },
              eventKind: { type: 'string' },
              facts: { type: 'object', additionalProperties: { type: 'string' } },
              amounts: { type: 'object', additionalProperties: { type: 'string' } },
              evidenceRoles: {
                type: 'array',
                items: manualEvidenceEnum?.length
                  ? { type: 'string', enum: [...manualEvidenceEnum] }
                  : { type: 'string' },
              },
              invoiceNumber: { type: 'string' },
              statementRows: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { materialId: { type: 'integer', minimum: 1 }, rowNumber: { type: 'integer', minimum: 1 } },
                  required: ['materialId', 'rowNumber'],
                },
              },
            },
            required: ['materialId', 'sourceRef', 'date', 'summary', 'eventKind', 'facts', 'amounts'],
          },
        },
      },
      required: ['periodKey', 'entries'],
    },
  }
}

export const historicalPeriods = buildHistoricalPeriodsSchema()
