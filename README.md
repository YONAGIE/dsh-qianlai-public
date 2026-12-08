# Zhangjie · dsh-qianlai

[中文](README.zh.md)

A third-party small-business bookkeeping and financial-organization plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), built for Chinese mainland small-scale VAT taxpayers under the Small Business Accounting Standard.

**Current status: active source-only candidate; no npm package, GitHub Release, or one-click installer is published yet.** See the [distribution, release, and ledger backup plan (Chinese)](docs/deployment-and-backup.zh.md), [release checklist](docs/releasing.md), [migration ledger](docs/history/migration.md), and [import review](docs/history/import-review.json).

## Scope & Capabilities

- **One local SQLite book per company & guided onboarding**: Start in an empty data directory and complete company setup with Zhangjie. Electronic license, tax registration, and bank PDFs extract deterministically from the PDF text layer at zero LLM cost; official QR tax-portal lookup currently supports Beijing and Zhejiang (excluding Ningbo). Supports opening balances, formal historical-period backfill, and profile maintenance.
- **Zhangjie Workbench & focused UI**: After onboarding, the right-hand pane switches smoothly to the minimal **Zhangjie Workbench** (status hero card + 5 drill-down sub-pages: progress, funds & bank accounts, reports & tax outcomes, material archive, and company profile), paired with a header period pill, a composer-aligned next-step action bar in `conversation.input.dock`, and collapsed batch-triage receipt cards. Confirming monthly XLSX report generation refreshes the workbench immediately without reloading.
- **Multi-format parsing, 12-type triage & local offline OCR**: Reads CSV/TSV/TXT, XLS/XLSX, PDF (text, scanned, and mixed pages), PNG/JPEG/WebP, plus **zero-dependency native `.xml` / `.ofd` Chinese e-invoice parsing** and coordinate-level PDF structured extraction (invoices, bank statements, trial balances, social-insurance proofs). Includes deterministic 12-type batch triage and a zero-bloat local offline OCR cascade (optional isolated PaddleOCR/RapidOCR ONNX → OS-native Windows WinRT / macOS Apple Vision cached compiled helper → optional Tesseract) so text-only models can read scanned documents.
- **Deterministic accounting, reconciliation & ledgers**: Powered by `@moneycome/fintax-core` (`bigint` integer cents, fail-closed rule matching) and a bundled small-scale accounting pack. Supports entry previews and confirmed posting, bank statement reconciliation isolated by bank & tail, split/personal receipts, a **personal advance outstanding balance ledger** (with anti-overpayment checks), monthly payroll with batch bank-outflow splitting and out-of-order statement rematching, social insurance / housing fund checks (supporting explicit zero housing fund), and tax reminders with filing-receipt acknowledgement.
- **Month-end checks, closing & exports**: Non-short-circuiting closing checks, period locking, voids/reversals, versioned **monthly financial report & ledger detail XLSX** downloads with staleness detection, and standalone **accountant review packs** (CSV + guide).
- **WeChat (iLink) channel & safe local backups**: On-demand QR binding, retry outbox, 5-minute owner confirmation codes, shared local-book continuation across sessions, and a built-in WAL-safe SQLite backup/restore CLI (`pnpm backup:book` / `pnpm restore:book`).

The Zhangjie preset registers **36** `moneycome_*` tools; see [package documentation](packages/dsh-qianlai/README.md) for the full tool inventory and limitations. This plugin **does not replace a licensed accountant, verify invoice authenticity with tax authorities, file taxes, or execute payments**. Conversations and uploads pass through the configured model/channel services while the ledger stays local.

## Build and validate

Tested on **Windows, macOS (Apple Silicon `arm64` and Intel `x64`), and Linux**. Requires Node `22.19+` (22.x) or Node `>=24`, and the declared `pnpm 12.3.4`.

```sh
git clone https://github.com/qianlai-ai/dsh-qianlai.git
cd dsh-qianlai
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm test
node packages/dsh-qianlai/e2e/q008/run.mjs --validate
```

After building, install the absolute path of `packages/dsh-qianlai` (not the repository root) through the DSH desktop plugin page or:

```sh
dsh plugin --profile web add /absolute/path/to/dsh-qianlai/packages/dsh-qianlai
```

Use an isolated `DSH_HOME` when testing. No npm package is published yet, so unverified `npm install` commands are intentionally omitted; see [deployment-and-backup.zh.md](docs/deployment-and-backup.zh.md) and [releasing.md](docs/releasing.md) for the release and installer roadmap.

In DSH Desktop Zhangjie sessions, pick or drag multiple PDFs, images, spreadsheets, XML, or OFD files directly into the composer (up to 8 MB each). With Full access, referenced PDFs outside the workspace are read directly; with workspace-write permissions, DSH prompts before each external PDF.

### Local archive pack & consumer install verification

```sh
pnpm pack:all
pnpm test:packages
```

`pnpm pack:all` builds both packages and packs `moneycome-fintax-core-0.1.0.tgz` and `dsh-qianlai-0.1.0.tgz` into `dist/`. `pnpm test:packages` installs both archives into a clean temporary consumer with a core override (keeping pnpm supply-chain protections and `--ignore-scripts`), verifying all **36 tools**, Chinese XLS/XLSX/CSV reads, the WeChat export, and bundled SheetJS CE 0.20.3 / license byte identity.

### Safe local ledger backup and restore

Ledger data lives under `$DSH_HOME/moneycome/` (`~/.dsh/moneycome/` by default): `book.sqlite` (WAL mode, self-contained with vouchers, archived original materials, and versioned XLSX reports), optional `exports/` CSV packs, and private `wechat.json` (credentials — never share publicly). Use the built-in WAL-safe backup script (`VACUUM INTO` + `PRAGMA integrity_check` + SHA-256 manifest, excluding `wechat.json` by default; pass `--include-exports` to copy `exports/` too):

```sh
pnpm backup:book -- --out ./backups
pnpm restore:book -- --from ./backups/book-backup-YYYYMMDD-HHMMSS --force
```

## WeChat & live-model verification

Opening **连接微信** requests a QR on demand while preserving an existing login. First binding attempts a resumable welcome with three bundled portraits, and explicit connection from a Zhangjie session can generate one read-only continuation summary. Unacknowledged fragments are persisted privately in `moneycome/wechat.json` for reconnect/restart retries. WeChat media reception caps at 20 MB per item (document parsing stays at 8 MB).

Book mutations follow DSH session permissions on desktop/web (Full access posts after chat confirmation; workspace-write requests one-time approval) and 5-minute owner confirmation codes on WeChat, with ledger-change guards and idempotent receipts.

- List paid live scenarios: `node packages/dsh-qianlai/e2e/run.mjs --list` (set only `DEEPSEEK_API_KEY`; on Windows also optional `DSH_ENTRY`, `DSH_BIN`, `ZSTD_BIN`).
- Synthetic iLink QR regression: `node packages/dsh-qianlai/e2e/run.mjs wechat-qr-`.
- Unattended approval tests: `E2E_APPROVAL_MODE=allow` (`native-approval-flow`) or `reject` (`native-approval-rejection`) with a fresh `E2E_OUT`.
- Native WeChat approval & onboarding checks: `node packages/dsh-qianlai/e2e/check-wechat-approval.mjs` and `node packages/dsh-qianlai/e2e/check-wechat-onboarding.mjs` (synthetic iLink only; does not replace real-account verification).
- [Q-008 reproduction kit](packages/dsh-qianlai/e2e/q008/README.md): offline validation needs no key.

## Validation boundaries, collaboration & license

- See [business regression plan & results (Chinese)](docs/validation/business-regression.zh.md), [validation notes](docs/validation/open-issues-2026-11-01.md), [roadmap](ROADMAP.md), and [releasing](docs/releasing.md).
- Cross-platform checks cover Windows and macOS (Apple Silicon & Intel, Node 22.19 & 24, 830+ tests, macOS Apple Vision offline Chinese OCR, 36-tool package install, and real DSH host install/restart). Remaining unverified boundaries are stated honestly: licensed accountant sign-off on the accounting pack, real WeChat/tax-portal account acceptance, and high-volume paid live-model regression.
- Follow [CONTRIBUTING](CONTRIBUTING.md), the [issue guide](docs/issue-reporting.md), and [maintaining](docs/maintaining.md). Hosted CI is intentionally not retained on `main`.
- Code uses [Apache-2.0](LICENSE). Zhangjie artwork remains restricted to display inside this plugin; retain [NOTICE](NOTICE) and [asset notices](packages/dsh-qianlai/assets/zhangjie/NOTICE.md). Community-maintained, not an official DeepSeek product. See [maintainers](MAINTAINERS.md), [support](SUPPORT.md), and [security reporting](SECURITY.md).
