---
description: "Zhangjie by Qianlai: a bookkeeping assistant mode for small Chinese companies, with one local SQLite ledger, workbench UI, local offline OCR, e-invoice XML/OFD parsing, and an optional WeChat channel."
kind: "package-bundle"
---

# dsh-qianlai

English | [中文](README.zh.md)

## Summary

Adds a "钱来张姐" (Zhangjie) mode to DeepSeek Harness. In that mode the agent maintains one local SQLite ledger for a mainland Chinese small-scale VAT taxpayer: guided onboarding, native `.xml`/`.ofd` e-invoice & PDF coordinate extraction, local offline OCR for scanned documents, invoice checks, bank statement imports, rule-based voucher posting, personal-advance tracking, payroll & social-insurance workflows, month-end checks, and versioned XLSX reports plus accountant review packs. Selecting the mode applies the Qianlai green palette and transitions the right-hand panel to the **Zhangjie Workbench** after onboarding, paired with a header period pill and a composer-aligned next-step dock. The WeChat host plugin connects on demand; sessions sharing one local book continue work from persisted progress.

## Table of Contents

- [Use this package](#use-this-package)
- [Tax portal QR lookup](#tax-portal-scan)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience & 36-Tool Inventory](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

```sh
dsh plugin --profile web add /absolute/path/to/dsh-qianlai/packages/dsh-qianlai
export DEEPSEEK_API_KEY=your-key
dsh --profile web
```

Open the printed URL and pick **钱来张姐** in the mode picker. A fresh data directory starts with an empty book. Send **我要建档** (Set up my company), then choose tax QR login or manual entry. Electronic PDFs of the business license, tax registration, and bank account document extract deterministically at zero LLM cost; scanned images fall back to local offline OCR before asking the conversation model. After confirming onboarding, the right-hand pane switches to the **Zhangjie Workbench** (homepage summary + progress, funds, reports, material archive, and company profile sub-pages).

Batch uploads collapse into a quiet receipt strip in chat and surface only items requiring attention. Business confirmations ask one unresolved item at a time using native DSH cards. Confirming monthly XLSX report generation updates the workbench, header pill, and input dock immediately without reloading.

Connect WeChat via **连接微信** → **获取二维码** (or `MONEYCOME_WECHAT=1` in CLI). Data lives under `$DSH_HOME/moneycome/` (`~/.dsh/moneycome/` by default): `book.sqlite` (which embeds archived original materials and versioned XLSX reports), optional `exports/` CSV packs, and private `wechat.json` (credentials — never share publicly). For WAL-safe backups, run `pnpm backup:book -- --out ./backups` from the repo root (see [deployment-and-backup.zh.md](../../docs/deployment-and-backup.zh.md)); stop DSH before copying `book.sqlite` manually.

Full user documentation: [repository README (English)](../../README_EN.md) · [中文首页](../../README.md).

-----

<a id="tax-portal-scan"></a>
## Embedded Read-Only Tax Sandbox (QR Onboarding)

Selecting QR onboarding prompts for province and city/district (Beijing or Zhejiang provincial tax bureau, excluding Ningbo; other regions upload official exports/screenshots). Confirming opens a dedicated right-sidebar **Zhangjie Tax Sandbox** tab streaming the official portal live via CDP (with adaptive quality/FPS presets and optional standalone window fallback) using Edge, Chrome, or cached Playwright Chromium under `moneycome/tax-browser-cache`.

Once logged in, Zhangjie enters locked read-only AI control (comet cursor trail, live field-sync pills, and green glow border) with bidirectional **Human Takeover / Hand Back to AI** and on-demand sandbox reopen during onboarding. All navigation follows a **strict pure-UI read-only redline** (no undocumented internal API calls, hard-coded blocking of add/edit/modify/delete/submit/save/sign/declare buttons, and zero field fabrication):
- Captures company name, unified credit code, tax authority, established date, taxpayer qualification/status, CIT method, accounting system, and silently retains tax obligations for deadline reminders without cluttering onboarding forms;
- On demand, when a deposit account is present without branch/opening date, navigates purely via UI to **Deposit Account Reports** (`/xxbg/view/ztxxbg/ckzhzhbg`) to parse masked bank cards (combining bank brand + branch and opening date), while offering *No corporate account / Fill later / Save* so onboarding is never blocked;
- Saves up to 5 ephemeral tab screenshots locally for verification/fallback reading, then **auto-purges all temporary screenshots, closes the browser session, and closes the sandbox tab back into Zhangjie Workbench** as soon as onboarding completes. Live Beijing enterprise QR onboarding (including bank branch prefill) is verified end-to-end; Zhejiang live-account acceptance remains ongoing.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation details — click to expand</summary>

[`cordis.patch.yml`](cordis.patch.yml) inserts three entries:

| Entry | Layer | What it does |
|---|---|---|
| `preset-moneycome-zhangjie` | agent preset | The mode: Chinese persona prefix plus all 36 `moneycome_*` tools. No shell, arbitrary file-system, or open web tools. |
| `moneycome-ui` | host, `mode: ui` | Loads the `esbuild`-bundled browser half (`client/*.ts` → `lib/client.js`): Brand V1.1 design system, custom Top-Layer select & date pickers, centered 5-step + 1-page printable Onboarding Brief modal, Zhangjie Workbench (5 sub-pages), header pills, composer-aligned input dock, and chat cards. |
| `moneycome-wechat` | host | `dsh-qianlai/wechat`, on-demand QR login (`MONEYCOME_WECHAT=1` for auto-QR). Long-polls Tencent iLink and routes owner messages through `sessionController`. |

Domain rules come from [`@moneycome/fintax-core`](../fintax-core/README.md) and `assets/packs/`. Local offline OCR (`src/local-ocr.ts`) cascades optional isolated PaddleOCR/RapidOCR ONNX → OS-native Windows WinRT / macOS Apple Vision (compiled once via `swiftc -Onone` into a user-owned private cache) → optional local `tesseract`. The ledger is a WAL-mode `node:sqlite` database storing amounts as integer cents (`bigint`), versioned via `PRAGMA user_version`.

</details>

-----

<a id="model-experience"></a>
## Model Experience & 39-Tool Inventory

The Zhangjie preset includes a Chinese persona and **39** tools prefixed `moneycome_` (dynamically staged by ledger lifecycle):

- **Onboarding & Book (6)**: `onboarding`, `book_status`, `open_book`, `set_opening_balances`, `set_company_facts`, `historical_backfill`
- **Reading, Briefing & Reports (7)**: `read_balances`, `read_profit`, `financial_statements`, `company_report`, `list_vouchers`, `posting_guide`, `work_briefing`
- **Tax & Review (4)**: `upcoming`, `quarter_filing_prep`, `tax_work`, `export_review_pack`
- **Materials & Bank Statements (7)**: `read_upload`, `read_referenced_pdf`, `material_archive`, `check_invoice`, `import_statement`, `rename_bank_account`, `unrecorded_statement_lines`
- **Posting, Matching & Ledgers (6)**: `record_entry` (supports `preview`, `correctsVoucherNo`, and personal-advance repayments), `link_statement`, `receipt_match`, `add_evidence`, `void_voucher`, `reverse_voucher`
- **Payroll, Benefits & Closing (4)**: `payroll`, `benefits`, `closing_check`, `close_period`
- **Continuation, Scheduling & WeChat (5)**: `work_progress`, `work_matter`, `funds_schedule`, `historical_handoff`, `wechat`

Every reported figure comes from tool outputs sanitized to lossless JSON (`toLosslessJson`). Business refusals return `accepted: false`, a machine `code`, and a plain Chinese `message`. Attachment parsing runs in an isolated timed Worker thread without holding the ledger write lock. Document text is always treated as untrusted data.

#### Token & KV Cache effect

- The static persona and staged tool catalog stay compact in the prefix for KV Cache reuse.
- Deterministic XML/OFD, PDF coordinate extraction, and local offline OCR minimize dependence on paid vision models.

-----

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- One company per machine (scoped to mainland Chinese small-scale service businesses; general taxpayers, inventory trading, manufacturing, cross-border FX, and multi-entity groups are out of scope).
- All 7 referenced-balance rules (depreciation, prepaid amortization, accrued expense settlement, VAT exemption transfer) and controlled `manual.adjustment` entries are now supported with schedule/opening/void guards; complex non-standard tax matters still require a licensed accountant.
- Closed months cannot be reopened; fix mistakes with reversing and correcting vouchers in an open month.
- Filing receipts recorded locally silence reminders, but the plugin does not query tax bureaus, compute final tax payable, or file/pay taxes.
- Invoice checks verify internal consistency only, not tax-bureau authenticity.
- Supports CSV/TSV/TXT, XLS/XLSX, PDF (text/scanned/mixed), PNG/JPEG/WebP, and XML/OFD up to 8 MB per file; Windows systems without Chinese language packs may require optional PaddleOCR/RapidOCR ONNX cache or a vision-capable model.
- No cross-machine cloud sync yet; see [deployment-and-backup.zh.md](../../docs/deployment-and-backup.zh.md) for local backup and migration guidance.
- The bundled accounting pack is an unreviewed engineering candidate with placeholder signatures.
- WeChat relies on Tencent's unofficial iLink format and tax-portal QR relies on web DOM selectors; upstream changes may break them.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context — click to expand</summary>

`pnpm build` compiles `src/` with `tsc`, bundles client modules and inline avatars into `lib/client.js` via `scripts/build-client.mjs`, and vendors SheetJS CE 0.20.3. Unit tests use in-memory SQLite and a synthetic iLink server; `e2e/run.mjs` drives paid DeepSeek sessions and is not part of CI.

</details>
