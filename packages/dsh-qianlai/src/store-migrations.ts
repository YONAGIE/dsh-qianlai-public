/**
 * 本机 SQLite 账本表结构迁移脚本（`PRAGMA user_version` 按数组下标顺序递增，只在末尾追加）。
 * 金额一律存整数分（INTEGER），读出时用 bigint，避免浮点误差。
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE company (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    tax_id TEXT,
    accounting_start_month TEXT NOT NULL,
    is_sample INTEGER NOT NULL
  );
  CREATE TABLE company_fact (
    fact_key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE voucher (
    id INTEGER PRIMARY KEY,
    period_key TEXT NOT NULL,
    voucher_no TEXT NOT NULL UNIQUE,
    voucher_date TEXT NOT NULL,
    summary TEXT NOT NULL,
    event_id TEXT NOT NULL UNIQUE,
    event_kind TEXT NOT NULL,
    facts_json TEXT NOT NULL,
    rule_id TEXT NOT NULL,
    pack_ref TEXT NOT NULL,
    required_roles_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE voucher_leg (
    voucher_id INTEGER NOT NULL REFERENCES voucher(id),
    seq INTEGER NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    PRIMARY KEY (voucher_id, seq)
  );
  CREATE TABLE voucher_evidence (
    voucher_id INTEGER NOT NULL REFERENCES voucher(id),
    role TEXT NOT NULL,
    PRIMARY KEY (voucher_id, role)
  );
  CREATE TABLE invoice (
    invoice_number TEXT PRIMARY KEY,
    issue_date TEXT,
    direction TEXT NOT NULL,
    counterparty TEXT,
    total_cents INTEGER,
    facts_json TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    voucher_id INTEGER REFERENCES voucher(id)
  );
  CREATE TABLE statement_import (
    id INTEGER PRIMARY KEY,
    account_ref TEXT NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    imported_at TEXT NOT NULL
  );
  CREATE TABLE statement_line (
    id INTEGER PRIMARY KEY,
    import_id INTEGER NOT NULL REFERENCES statement_import(id),
    row_number INTEGER NOT NULL,
    occurred_on TEXT NOT NULL,
    signed_cents INTEGER NOT NULL,
    counterparty TEXT,
    description TEXT,
    voucher_id INTEGER REFERENCES voucher(id)
  );
  CREATE TABLE period_lock (
    period_key TEXT PRIMARY KEY,
    locked_at TEXT NOT NULL
  );
  CREATE INDEX voucher_period ON voucher(period_key);
  CREATE INDEX statement_line_date ON statement_line(occurred_on);
  `,
  // 作废凭证：不删行，只打标记；作废的凭证不进余额、利润和结账检查，凭证号不复用。
  `
  ALTER TABLE voucher ADD COLUMN voided_at TEXT;
  ALTER TABLE voucher ADD COLUMN void_reason TEXT;
  `,
  // 期初余额：建账那个月月初各科目已有的余额，不是凭证，不占凭证号。
  // 流水导入时记下这段开始前的账户余额，结账时按它推出月末余额，和账上银行存款核对。
  `
  CREATE TABLE opening_balance (
    subject_code TEXT PRIMARY KEY,
    subject_name TEXT NOT NULL,
    net_debit_cents INTEGER NOT NULL
  );
  ALTER TABLE company ADD COLUMN opening_balances_set_at TEXT;
  ALTER TABLE statement_import ADD COLUMN opening_balance_cents INTEGER;
  `,
  // 业务进度与工具事实共享于同一本本地账本；换掉样本账时一同清理。
  `
  CREATE TABLE work_event (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    operation TEXT NOT NULL,
    request_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
  // Native host call receipts commit atomically with the corresponding ledger operation.
  `
  CREATE TABLE tool_receipt (
    request_key TEXT PRIMARY KEY,
    operation TEXT NOT NULL,
    args_hash TEXT NOT NULL,
    result_json TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE company_onboarding (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload_json TEXT NOT NULL
  );
  `,
  // Keep the reporting schema compatible with existing fork databases.
  `
  CREATE TABLE work_material (
    id INTEGER PRIMARY KEY,
    fingerprint TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('read', 'failed')),
    failure_code TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE work_matter (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    period TEXT,
    missing_json TEXT NOT NULL,
    material_links_json TEXT NOT NULL DEFAULT '[]',
    revision INTEGER NOT NULL DEFAULT 1,
    voucher_no TEXT UNIQUE REFERENCES voucher(voucher_no),
    posting_hash TEXT,
    updated_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE report_artifact (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    period_key TEXT NOT NULL,
    version INTEGER NOT NULL,
    fingerprint TEXT NOT NULL,
    file_name TEXT NOT NULL,
    content BLOB NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (kind, period_key, version)
  );
  `,
  `
  CREATE TABLE work_material_original (
    material_id INTEGER PRIMARY KEY REFERENCES work_material(id) ON DELETE CASCADE,
    content BLOB NOT NULL
  );
  `,
  `
  CREATE TABLE historical_book_period (
    period_key TEXT PRIMARY KEY,
    opening_json TEXT NOT NULL
  );
  `,
  // 外置内容寻址原件仓：将新写入的 PDF/图片原件与 XLSX 报表剥离出 book.sqlite，老库 inline BLOB 继续无缝兼容读取。
  `
  ALTER TABLE report_artifact ADD COLUMN blob_sha256 TEXT;
  ALTER TABLE report_artifact ADD COLUMN blob_size INTEGER;
  ALTER TABLE work_material_original ADD COLUMN blob_sha256 TEXT;
  ALTER TABLE work_material_original ADD COLUMN blob_size INTEGER;
  `,
]

export const WORK_EVENT_INDEX_NAMES = [
  'work_event_op_id',
  'work_event_op_period_id',
  'work_event_op_sub_period_id',
] as const

export const WORK_EVENT_INDEXES_SQL = `
  CREATE INDEX IF NOT EXISTS work_event_op_id
    ON work_event(operation, id DESC);
  CREATE INDEX IF NOT EXISTS work_event_op_period_id
    ON work_event(operation, json_extract(request_json, '$.periodKey'), id DESC);
  CREATE INDEX IF NOT EXISTS work_event_op_sub_period_id
    ON work_event(
      operation,
      COALESCE(
        json_extract(request_json, '$.benefit'),
        json_extract(request_json, '$.kind'),
        json_extract(request_json, '$.action')
      ),
      json_extract(request_json, '$.periodKey'),
      id DESC
    );
`
