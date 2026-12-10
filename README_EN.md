<div align="center">

<img src="docs/assets/banner.svg" alt="Zhangjie · dsh-qianlai" width="100%" />

# Zhangjie · dsh-qianlai

**A local-first bookkeeping and financial-organization plugin for DeepSeek Harness — built for Chinese mainland small-scale VAT taxpayers with one local SQLite ledger across WeChat, Chat, and Workbench.**

![License](https://img.shields.io/badge/License-Apache--2.0-1A1C1A?style=flat-square&labelColor=9AE36D)
![Node](https://img.shields.io/badge/Node-22.19%2B%20%7C%2024%2B-1A1C1A?style=flat-square&labelColor=E7F6DC)
![Tools](https://img.shields.io/badge/DSH_Plugin-36_Finance_Tools-1A1C1A?style=flat-square&labelColor=E5F2FF)
![Storage](https://img.shields.io/badge/Local--First-SQLite_WAL-1A1C1A?style=flat-square&labelColor=F3EBFE)

[Workflows](#workflows) · [Quick Start](#quick-start) · [Compatibility](#compatibility) · [Onboarding Brief & Workbench](#workbench) · [Architecture](#architecture) · [Why dsh-qianlai](#comparison) · [Docs](#docs)

[简体中文](README.md) | **English**

<br />

<img src="docs/assets/workbench-preview.png" alt="Zhangjie Workbench live screenshot in DeepSeek Harness Web" width="100%" />

<sub>Captured in DeepSeek Harness Web using synthetic demo company data: synchronized chat flow, top status pills, composer-aligned action bar, and the Brand V1.1 Zhangjie Workbench.</sub>

</div>

---

<a id="workflows"></a>
## Typical Workflows

1. **Guided Onboarding & Baseline Brief**: Open Zhangjie in a fresh data directory and drop your business license, tax registration, and bank PDFs (zero-LLM text-layer extraction), or launch the **Embedded Read-Only Tax Sandbox** for QR prefill (live CDP stream + AI pointer trail + hard-coded write-action guard; Beijing live flow verified end-to-end including bank branch lookup). Confirming setup auto-closes the sandbox tab, opens the centered **Onboarding Brief**, and enters the workbench.
2. **Batch Drop, Preview, Then Post**: Drag invoices (including native Chinese e-invoice `.xml` / `.ofd`), bank statements, payroll sheets, or social-insurance proofs into chat. Deterministic 12-type triage archives them quietly; entries always preview before permission-checked posting.
3. **Month-End Checks & Versioned Exports**: Reconcile bank tails, personal advances, payroll, and social insurance, run non-short-circuiting closing checks, and export versioned **monthly XLSX reports** (with staleness detection) plus an external **accountant review pack** (CSV + guide).

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Scenario A · Snap in WeChat, Finish on Desktop</strong><br /><br />
      Click <em>Connect WeChat</em> in the header for on-demand QR binding. Snap receipts or send notes on the go while writing to the exact same local ledger; ledger writes require a 5-minute owner confirmation code, and desktop workbench views stay in sync.
    </td>
    <td width="50%" valign="top">
      <strong>Scenario B · Takeover Books & Historical Backfill</strong><br /><br />
      Existing companies can upload a prior month-end trial balance (Excel, PDF, or clear photo) to link opening balances. Missed historical vouchers or late invoices support formal backfill and cross-period reversals, flagging prior XLSX reports as stale for V2 re-export.
    </td>
  </tr>
</table>

---

<a id="quick-start"></a>
## Quick Start

> **Prerequisites**: Node.js `22.19+` (22.x LTS) or `>=24`, `pnpm 12.3.4`, and DeepSeek Harness `0.2.x` (no cloud database required). **Current status: active source-only candidate; no npm package, GitHub Release, or one-click installer is published yet.**

| Mode | Best For | Core Action | Upgrade Path |
| :--- | :--- | :--- | :--- |
| **Local Evaluation** | First-time founders & developers | Build from source and mount into an isolated `DSH_HOME` | Switch to your dedicated daily ledger directory |
| **Daily Books + Ops** | Small teams keeping monthly books | Pair with `pnpm backup:book` snapshots & `pnpm doctor:book` diagnostics | Smooth migration path when official releases ship |
| **Packaging & Dev** | Contributors & security auditors | Run `pnpm test`, `pnpm pack:all`, and `pnpm test:packages` | Submit synthetic-data Issues & PRs per repo guidelines |

<details>
<summary><strong>Lowest-Friction Path: Let Your AI Coding Assistant Build & Mount It</strong></summary>

Paste this prompt into any terminal-capable AI coding assistant to clone, build, verify, and mount the plugin locally:

```text
Clone https://github.com/qianlai-ai/dsh-qianlai.git, run `pnpm install --frozen-lockfile && pnpm build && pnpm test`,
and register the built plugin subdirectory via `dsh plugin --profile web add <abs-path>/packages/dsh-qianlai`
inside an isolated DSH_HOME (never commit API keys or personal data to the repository).
```

</details>

**Standard Source Build & Mount (Windows / macOS / Linux):**

```sh
git clone https://github.com/qianlai-ai/dsh-qianlai.git
cd dsh-qianlai
pnpm install --frozen-lockfile
pnpm build && pnpm typecheck && pnpm lint && pnpm test

# Mount the built packages/dsh-qianlai subdirectory (not the repo root) in an isolated DSH_HOME
dsh plugin --profile web add /absolute/path/to/dsh-qianlai/packages/dsh-qianlai

# WAL-safe SQLite snapshot backup & redacted ledger diagnostics (safe while DSH is running)
pnpm backup:book -- --out ./backups
pnpm doctor:book -- --dsh-home /path/to/your-dsh-home
```

---

<a id="compatibility"></a>
## Capabilities & Compatibility

| Capability | Support Level | Requirements | Boundaries & Fallbacks |
| :--- | :--- | :--- | :--- |
| **Desktop / Web Channel** | Full | Windows / macOS (`arm64` & `x64`) / Linux + DSH Web | Full access posts after confirmation; workspace-write triggers one-time host approval |
| **WeChat (iLink) Channel** | Full | On-demand QR binding sharing one local `DSH_HOME` book | Relies on unofficial protocol; 20 MB media cap, 5-min confirm code; no cross-PC sync |
| **Document & E-Invoice Parsing** | Full | PDF, CSV/TSV/TXT, XLS/XLSX, images, native `.xml` / `.ofd` | 8 MB parsing limit per file; encrypted or blurry files prompt re-upload instead of guessing |
| **Local Offline OCR Cascade** | Conditional | Optional PaddleOCR/RapidOCR ONNX → WinRT / Apple Vision → Tesseract | Windows without Simplified Chinese pack falls back to cached ONNX or a vision model |
| **Embedded Read-Only Tax Sandbox** | Regional | Beijing (live enterprise QR flow verified) & Zhejiang (excl. Ningbo) portals | Pure-UI read-only path only (hard-blocks add/edit/submit buttons; no internal API calls); adaptive live CDP stream, AI cursor trail, bidirectional takeover/handback, 5 ephemeral backup screenshots auto-purged on completion, and auto-closing sandbox tab; other regions upload exports/screenshots |
| **Ledger Engine & Blob Storage** | Full | Small-scale VAT taxpayers (China Small Business Standard), SQLite WAL | Supports all 7 referenced-balance rules & controlled adjustments; no un-closing (reverse instead) |

> [!NOTE]
> **Professional & Security Boundaries**: All monetary math runs in integer cents (`bigint`) with fail-closed accounting rules, and the ledger stays on disk under `$DSH_HOME/moneycome/` (chat prompts and uploaded text traverse your configured model/channel services). This plugin **does not replace a licensed accountant, verify invoice authenticity with tax authorities, file taxes, or execute payments**. The bundled accounting pack remains an engineering candidate pending licensed accountant sign-off; live Beijing QR tax onboarding (including bank branch lookup) is verified, while Zhejiang tax-portal and long-cycle WeChat acceptance remain ongoing.

---

<a id="workbench"></a>
## Onboarding Brief & Focused Workbench

<table>
  <tr>
    <td width="56%" valign="top">
      <strong>A 3-Second Executive Handover Right After Setup</strong><br /><br />
      <ul>
        <li><strong>Embedded Read-Only Tax Sandbox</strong>: A dedicated right-sidebar tab streams the live official tax portal via CDP with an AI comet cursor trail, locked read-only glow border, and bidirectional <em>Human Takeover / Hand Back to AI</em>; navigates purely via UI to <em>Deposit Account Reports</em> for bank branch & opening date lookup, then auto-purges ephemeral screenshots and closes the tab once setup finishes.</li>
        <li><strong>5-Step Visual Cards + 1-Page Printable PDF</strong>: Built from live onboarding and ledger facts — summarizing company baseline, monthly/quarterly/annual schedules, local tax notes, accounting basis, and 3-channel roles, with one-click print/PDF export.</li>
        <li><strong>Qianlai Brand V1.1 Interface</strong>: High-contrast lime-green and deep-ink hierarchy, <code>tabular-nums</code> currency formatting, and custom Top-Layer popover selectors and date pickers replacing native OS controls.</li>
        <li><strong>5 Live Drill-Down Sub-Pages</strong>: Progress & checks, Funds & bank accounts (including personal advances), Reports & tax outcomes, Material archive, and Company profile — refreshing immediately upon report export.</li>
      </ul>
    </td>
    <td width="44%" valign="middle" align="center">
      <img src="docs/assets/onboarding-brief-preview.png" alt="Centered Onboarding Brief modal captured in DeepSeek Harness Web" width="100%" /><br />
      <sub>Captured with synthetic demo data: centered 5-step Onboarding Brief modal with one-page overview and PDF print mode.</sub>
    </td>
  </tr>
</table>

---

<a id="architecture"></a>
## Architecture

```mermaid
flowchart LR
  Channels["3-Channel Entry<br/>DSH Chat · Workbench · WeChat iLink"] --> Agent["Zhangjie Agent Preset<br/>36 moneycome_* Tools + Stage Prompts"]
  Agent --> Core["@moneycome/fintax-core<br/>bigint Cents · Fail-Closed Pack"]
  Core --> DB[("Local SQLite WAL Book<br/>book.sqlite + External blobs/")]
  Agent -.-> Extract["Zero-Cost Parsers, Offline OCR & Tax Sandbox<br/>XML / OFD · PDF Layout · Local OCR · Read-Only CDP Sandbox"]
  DB -.-> Ops["Local Ops & Diagnostics CLI<br/>VACUUM INTO Backup · Redacted Doctor"]
```

> Solid arrows show the primary deterministic accounting path (validated and permission-gated before every write); dashed arrows show on-demand local document parsing and local backup/diagnostics tooling.

---

<a id="comparison"></a>
## Why dsh-qianlai?

| Dimension | Zhangjie (`dsh-qianlai`) | External Bookkeeping Firm | General Chat AI | Traditional Accounting Software |
| :--- | :--- | :--- | :--- | :--- |
| **Data Ownership** | Local SQLite + archived originals with WAL snapshots | Hosted by agency; handover friction when switching | Fragmented chat logs with no persistent ledger | Vendor cloud or proprietary file formats |
| **Calculation Integrity** | Deterministic `fintax-core` rules & `bigint` integer cents | Relies on human accountants and manual checks | LLM arithmetic prone to imbalances & hallucinations | Deterministic, but requires accounting fluency |
| **Document Triage** | 12-type auto triage + native XML/OFD + offline OCR | Monthly manual handover with delayed visibility | Ad-hoc image uploads; hard to track across months | Manual entry or rigid import templates |
| **Multi-Channel UX** | WeChat intake, chat previews, and live workbench | Mostly WeChat messages; limited real-time view | Chat-only; no period/cash/report dashboard | Built for accountants rather than founders |
| **Approvals & Audit Trail** | Host approvals / WeChat codes; reverse-only immutability | Informal confirmations; weak traceability | No ledger transactions or idempotency guards | Strong audit trails, higher operational overhead |
| **Scope & Positioning** | Self-serve financial organizer + accountant review packs | Licensed agency bookkeeping & tax filing service | General Q&A and drafting aid only | Full professional accounting & tax filing suite |

---

<a id="docs"></a>
## Documentation, Repository Layout & License

| Document | Purpose |
| :--- | :--- |
| [36-Tool Inventory & Package Guide](packages/dsh-qianlai/README.md) | Full `moneycome_*` tool catalog, security boundaries, QR tax scan & local OCR details |
| [Distribution & Ledger Backup Plan (Chinese)](docs/deployment-and-backup.zh.md) | Local storage layout, WAL-safe backup/restore procedures, and future distribution plan |
| [Release Checklist](docs/releasing.md) · [Roadmap](ROADMAP.md) | Pre-release verification gates, publish order, and milestone tracking |
| [Changelog](CHANGELOG.md) · [Business Regression Notes (Chinese)](docs/validation/business-regression.zh.md) | Feature history and L1–L6 end-to-end validation records |
| [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) | PR workflow, private vulnerability reporting, and community standards |

<details>
<summary><strong>Expand Repository Directory Tree</strong></summary>

```text
dsh-qianlai/
├── packages/
│   ├── dsh-qianlai/          # DSH plugin: 36 tools (src/), Brand V1.1 UI (client/), WeChat channel, brand & portrait assets
│   └── fintax-core/          # Zero-DSH domain core (posting engine, closing checks, invoice validation, dual-render channel)
├── scripts/                  # Package install check, WAL backup/restore, redacted doctor, release hygiene verify-release
├── docs/                     # Distribution/backup plan, validation notes, migration history & synthetic README visuals (docs/assets/)
├── .github/                  # Issue forms, PR template, labels & CODEOWNERS
├── README.md / README_EN.md  # Strictly isomorphic bilingual root READMEs
└── LICENSE / NOTICE / THIRD_PARTY_NOTICES.md
```

</details>

Maintained by the **qianlai-ai** community; not an official DeepSeek product or endorsement. Source code and documentation are licensed under [Apache-2.0](LICENSE). The Zhangjie character artwork remains proprietary and restricted to display inside this plugin — see [NOTICE](NOTICE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and [Zhangjie Artwork Notice](packages/dsh-qianlai/assets/zhangjie/NOTICE.md).
