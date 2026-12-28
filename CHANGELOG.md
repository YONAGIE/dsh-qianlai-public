# Changelog

## Unreleased

- Adopt 1221 V2 workbench, Brand V1.1 porcelain UI, paginated dual-tab boss briefing, chat-first onboarding/pending drawer, and real-event live choreography (`src/work-briefing-diagnostics.ts`, `src/work-briefing.ts`, `src/onboarding-practice.ts`, `src/tax-filing-guide.ts`, `src/workbench-sankey.ts`, `src/sankey-trial.ts`, `src/prompt-context.ts`, `client/work-briefing-modal.ts`, `client/work-briefing-demo.ts`, `client/onboarding-guide-card.ts`, `client/onboarding-practice-launcher.ts`, `client/statement-claim-chat.ts`, `client/tax-filing-chat.ts`, `client/closing-action-chat.ts`, `client/shared/live-motion.ts`, `client/workbench-delta.ts`, `client/workbench-dock.ts`, `client/workbench-panel.ts`, `client/workbench-sankey.ts`, `client/brand-v11.ts`, `client/index.ts`):
  - **De-gamification, Brand V1.1 Porcelain System & V2 Tax/Sankey Accuracy**: align all workbench, dock, briefing, and modal surfaces strictly to the Qianlai Brand V1.1 palette and WCAG 2.2 contrast rules; remove all gamified wording (`玩一玩 / 试玩 / 重玩 / 闯关 / 通关`); clarify Sankey tax branch as `税费（不含增值税）` with honest invoice-only / zero-expense hints, 2D-responsive viewport scaling, and smooth tabular KPI number tweening; align quarterly 300k / monthly 100k VAT threshold warnings (`≤ 30 万含本数免征` + high-risk alerts) and export the strict ¥1,000 personal occasional taxpayer non-invoice caveat.
  - **Paginated Dual-Tab Boss Work Briefing (`client/work-briefing-modal.ts`)**: upgrade to a minimal-header 4-page porcelain modal (`本期财税诊断报告` / `全年法定节奏`, close `×` only) fitting cleanly in one viewport down to 768p: 300k/5M red-line gauges with segmented `进度环 | 月度柱状` cross-morph & staggered bar-growth animation, compact statutory tax-saving estimates, continuous shortest-arc sweep-beam 5-dimension radar (honest `已核 X/5 维` when incomplete, 0px layout jump on vertex hover or `看全部 5 维`), 3 tax defenses, 3-state checklist, dynamic 12-month annual tax rhythm with centered frosted detail overlay, and 1-click handoff back to left chat for all actionable items.
  - **Chat-First Onboarding Guide, In-Chat Pending Drawer & Auto-Retirement (`src/onboarding-practice.ts`, `client/onboarding-guide-card.ts`, `client/workbench-dock.ts`)**: move post-onboarding Sankey trial and 5-item daily practice into a skippable 2-step left-chat card with a direct prose experience box (`填入体验示例 · Tab` clickable button & `Tab` preset cycling) and keep all pending confirmations in an expandable left-chat drawer (`待确认 (N)`); automatically retire the guide card and topbar practice button into the bottom of `企业档案` as soon as the user uploads any real business file or posts a voucher, and auto-return the right workbench home when a left-chat action fires.
  - **3 High-Frequency Native Left-Chat Feed Cards (`client/statement-claim-chat.ts`, `client/tax-filing-chat.ts`, `client/closing-action-chat.ts`) + Feed-First Prompt Rhythm (`src/prompt-context.ts`)**: surface unrecorded bank statement 1-click purpose-claim cards (neutral factual choices, exact `#lineId` routing, ¥1,000 personal occasional taxpayer reminder), in-chat tax filing brief cards, and month-end closing check cards.
  - **Real-Event Live Choreography (`client/shared/live-motion.ts`, `client/workbench-delta.ts`, `client/workbench-panel.ts`, `client/onboarding-chat.ts`)**: render real-time `tool/call` / `tool/result` step capsules in the workbench banner with active target module focus glow (`● 同步中`), same-period snapshot diff pulses (`✓ 刚刚已自动同步`), smooth KPI count-up / radar bloom / gauge sweep, and staggered soft-green autofill glow (`✓ 已识别`) on OCR-populated onboarding fields (all respecting `prefers-reduced-motion: reduce`).

- Add the end-to-end **Tax Filing Guide & Screenshot Triage** workflow (`src/tax-filing-guide.ts`, `src/tax-work.ts`, `src/material-triage.ts`, `src/tax-portal.ts`, `src/tax-onboarding.ts`, `src/onboarding-rpc.ts`, `client/tax-filing-modal.ts`, `client/workbench-panel.ts`):
  - Extend `moneycome_tax_work` with deterministic `action: 'filing-brief'` (zero new tool count) synthesizing registered tax obligations, payroll drafts/vouchers, monthly & quarterly VAT output invoices/revenue, YTD CIT profit, and archived filing receipts into 4 clear sections: **Action Items** (with exact integer-cent draft figures, zero-filing vs missing-books readiness, portal-confusion correction, and 3–5 step instructions), **Exempt This Month** (calming next due dates), **Archived Receipts**, and **Other Registered Obligations**.
  - Add 13th deterministic triage category `tax_portal_screenshot` (recognizing e-tax App / IIT client screenshots and gently correcting portal confusion such as e-tax App vs desktop IIT withholding client) plus enhanced filing-success receipt auto-classification (`suggestedTaxKind` + auto-clear via `filing-receipt`).
  - Upgrade the Workbench `报表与报税成果` subpage with live **Filing Brief** cards, a Top-Layer **Draft & Steps Modal** (`client/tax-filing-modal.ts`), one-click receipt upload to auto-clear alerts, and on-demand **Read-Only Official Filing Checklist** verification (`purpose: 'filing-check'`) via the embedded Beijing/Zhejiang tax sandbox (strict read-only nav whitelist + network write blocking; never silently files or pays).

- Upgrade QR tax onboarding to a full **Embedded Read-Only Tax Sandbox** (`client/tax-sandbox.ts`, `src/tax-onboarding.ts`, `src/tax-portal.ts`, #141, #142):
  - Live CDP stream inside a dedicated right-sidebar `张姐税务沙箱` tab with adaptive quality/FPS tiers, comet AI cursor trail, locked read-only border, bidirectional **Human Takeover / Hand Back to AI**, and on-demand sandbox reopen (`browseOnly`) while onboarding is active.
  - Enforce a strict **pure-UI read-only redline** (`isSafeReadOnlyLabel` / `verifyLocatorReadOnly`) blocking add/edit/modify/delete/submit/save/sign/declare controls, with zero undocumented internal tax API calls and zero fabrication of missing fields.
  - Add on-demand pure-UI bank branch & opening-date lookup from **Deposit Account Reports** (`/xxbg/view/ztxxbg/ckzhzhbg`, supporting 4-char space-grouped masked account cards like `**** **** ***1 234` and AI tail-merge), on-demand tab skipping, 3-option bank confirmation (`没有对公账户` / `稍后补账户资料` / `保存银行账户`), and silent obligation retention (hidden from onboarding forms while preserved for deadline reminders).
  - Persist up to 5 ephemeral tab screenshots (`basic`, `tax`, `qualification`, `income`, `bank`) for fallback reading and **auto-purge them + close the sandbox tab** cleanly into Zhangjie Workbench upon onboarding completion (verified live on Beijing e-tax).

- Overhaul root bilingual documentation (`README.md` / `README_EN.md`) to open-source flagship standards with a Brand V1.1 vector banner (`docs/assets/banner.svg`), metadata-stripped synthetic demo screenshots (`docs/assets/workbench-preview.png`, `docs/assets/onboarding-brief-preview.png`), Mermaid architecture diagram, progressive quick start, capability/boundary matrix, and alternative comparison table; add `THIRD_PARTY_NOTICES.md`, `.env.example`, and an automated open-source release hygiene gate (`scripts/verify-release.mjs`, wired as `pnpm verify:release`).

- Align the entire plugin client UI (`packages/dsh-qianlai/client/`) to the Qianlai Brand Visual Spec V1.1 (`#9AE36D` + `#1A1C1A` ink, official V1.1 SVG logos, `tabular-nums` currency formatting, custom Top-Layer popover `QianlaiSelect` replacing all native OS `<select>` menus, V1.1 date/month picker, and `#1A1C1A` checkboxes), and add a centered Top-Layer `<dialog>` **Onboarding Brief** modal (`src/onboarding-brief.ts`, `client/onboarding-brief-modal.ts`, `dismiss-brief` RPC with zero SQLite schema migration) with 5 scannable stepped cards and a one-page printable PDF view (#137, #138).

- Fix opening `1602` accumulated depreciation double-counting deadlock, externalize large SQLite BLOBs (`blobs/` + Schema v11 migration), add redacted local ledger diagnostics CLI (`pnpm doctor:book`), and harden tool JSON schema enums, security cues, and self-healing recovery hints (#135, #136).

- Complete the M1–M6 engineering hardening, core business closure, and frontend/prompt architecture upgrade (verified via 853/853 unit/integration tests on Windows + dual-arch macOS `arm64`/`x64`, real DSH + DeepSeek 19-step golden-chain walkthrough, 50-invoice batch stress test, and live WAL backup/restore):
  - **P0/P1 Defect Fixes**: expose `personalAdvances` in `moneycome_book_status` (without leaking `dueSoon`), distinguish `224102` personal advances from `224101`/`224103`/`224104` in workbench funds, deduplicate historical filing receipts by tax kind + period, pass `pendingPayrollPeriod` to pending-payroll dock actions, fix decimal tax-rate floating-point pollution and trial-balance `headerBottomY`, guard OFD `inflateRawSync` errors & expansion limits (and list XML/OFD in `moneycome_read_upload`), fix case-insensitive Windows upload root checks, enforce `schema.minimum`/`maximum` in `args.ts`, and remove CRLF-breaking shebang from `scripts/backup-book.mjs`.
  - **Architecture & SQLite Concurrency**: move hardcoded subject/rule constants out of `closing.ts`/`book.ts`/`workbench.ts` into `pack-meta.ts`, route 14 read-only tools and workbench snapshots through non-blocking WAL `BookStore.readTransaction` (`BEGIN DEFERRED`), and add idempotent JSON expression indexes on `work_event` (preserving `user_version = 10` seamless migration).
  - **Document Extraction & Local Offline OCR**: generalize bank-statement and trial-balance extractors for real-world Chinese bank PDFs and external accounting software exports (skipping `0.00` empty-side placeholders and supporting signed/direction-column layouts), reuse `ppu-paddle-ocr` instances per cache dir, cache Windows WinRT scripts with missing Simplified Chinese language pack guidance (preserving macOS Apple Vision `swiftc` cache), and detect mixed scanned PDFs with header/watermark/e-seal text layers via `shouldTriggerPdfOcr`.
  - **Core Business Closure**: unlock all 7 `referencedBalance` rules (`closing.depreciation`, `closing.prepaid_amortization`, `vat_exemption_transfer`, and `accrued_expense_settlement` across bank/cash/alipay/wechat) with schedule, residual, anti-overconsumption, and same-month duplicate-posting guards (`referenced-balances.ts`); add controlled `manual.adjustment` vouchers (6–300 char reason, pack-catalog subjects, exact integer-cent balance, bank-subject guard, and native approval); and align `goods` business onboarding with accounting rules.
  - **Client TS + `esbuild` & Dynamic Stage Prompts**: migrate all 11 `client/*.src.js` modules to modular TypeScript (`client/*.ts` + `rpc-contracts.ts` + `tsconfig.client.json`) bundled into a zero-runtime-dep `lib/client.js` via `esbuild`; introduce `prompt-context.ts` (`order: 319`) for stage-aware dynamic system prompt injection, slimming static `cordis.patch.yml` by >85% (~15.8k → ~2.1k chars) and tightening verbose tool descriptions.

- Sync root and package bilingual READMEs (`README.zh.md`, `README.md`, `packages/dsh-qianlai/README.zh.md`, `packages/dsh-qianlai/README.md`), `ROADMAP.md`, and `docs/releasing.md` to the current 36-tool baseline (Zhangjie Workbench, composer-aligned input dock, 12-type document triage, native XML/OFD & PDF coordinate extractors, local offline OCR including macOS Apple Vision, personal advances ledger, and honest validation boundaries).

- Add a 3-stage distribution, npm Release, one-click installer, and ledger backup plan (`docs/deployment-and-backup.zh.md`) along with a zero-dependency WAL-safe SQLite ledger backup & restore CLI (`scripts/backup-book.mjs`, wired as `pnpm backup:book` / `pnpm restore:book` using `VACUUM INTO`, `PRAGMA integrity_check`, SHA-256 manifests, automatic pre-restore safety snapshots, and strict exclusion of private `wechat.json` credentials).

- Align the `conversation.input.dock` Zhangjie action bar width and horizontal centering with DSH's native chat composer card (`--dsh-composer-card-max-width` and `--dsh-composer-side-clearance`, removing redundant bottom margin on top of `--dsh-composer-stack-gap`).

- Optimize macOS Apple Vision offline OCR (`local-ocr.ts`): switch from `AppKit`/`NSImage` to lightweight `ImageIO`, compile and cache a user-owned native helper binary once via `swiftc -Onone` with a cross-process atomic compile lock (eliminating Intel Mac 10s cold-start timeouts and multi-process Swift compiler contention, with 25s cold fallback if `swiftc` is unavailable), normalize Vision coordinates to top-down `(y, x)` reading order, and filter `--input-type` from `Worker` `execArgv` in `uploads.ts`.

- Ensure all tool return payloads are lossless JSON (omit `undefined` properties in `moneycome_payroll` / `moneycome_benefits` status responses and sanitize tool outputs centrally in `index.ts` while preserving `imageAttachments`), fixing DSH runtime `ToolOutputError: INVALID_TOOL_OUTPUT (value is not lossless JSON)` on fresh months.

- Trigger an immediate Zhangjie Workbench refresh (`workbenchClient.refresh`) right after confirming XLSX report generation in chat (`report-chat.src.js`), so the right-hand workbench panel, header status pill, and bottom dock immediately reflect the latest V1/V2 report without waiting for another turn or page reload.

- Fix batch-triage chat receipt cards (`batch-triage-chat.src.js`) to extract JSON text from multi-part `[text, image]` upload tool results emitted by real PDF/image reads in DSH, and add direct document upload recognition buttons and a continue-onboarding action to the right-hand onboarding form.

- Reflect posted payroll and social-insurance vouchers directly in Zhangjie Workbench progress items (avoiding stale "待上传" labels when vouchers are already posted), allow `moneycome_set_company_facts` to persist explicit zero housing fund (`entity.has_housing_fund: "no"`), and fall back to host `approval.request` in `moneycome_payroll` and `moneycome_benefits` when `userQuestions` is unavailable.

- Add a zero-bloat open-source local offline OCR cascade (`local-ocr.ts`: optional isolated `DSH_HOME/qianlai-ocr` PaddleOCR PP-OCRv4 ONNX / `rapidocr_onnxruntime` CLI → zero-download Windows WinRT OCR / macOS Apple Vision → optional `tesseract`) to backfill text on uploaded images and scanned PDFs, enabling zero-LLM extraction on complete onboarding photos and letting text-only models process scanned documents without failing `VISION_UNAVAILABLE`.

- Extract business license, tax registration (with filing obligations), and bank account onboarding fields deterministically from electronic PDF text layers at zero LLM cost before falling back to the conversation model.

- Add zero-dependency native Chinese e-invoice `.xml`/`.ofd` parsing and `pdfjs-dist` coordinate-level structured extractors (`document-extractors.ts`) for e-invoices, bank statements (verified with `fintax-core` balance continuity), opening trial balances, and social-insurance proofs, attaching verified `structured` summaries to upload and PDF read results at zero LLM cost.

- Fix audited workbench and closing edge cases: preserve accurate taxpayer identity labels (`一般纳税人` / `小规模纳税人` / `待核实`), deduplicate registered and statement bank accounts by bank and tail with accurate historical period balances, read social-insurance status via `reviewBenefit` while respecting `social: 'none'`, avoid deadlocking month-end closing/reporting on `closing.housing_fund_accrual` when a payroll company has confirmed zero housing fund, render personal advance outstanding balances in the Funds sub-page, and add full-chain L1–L6 integration tests.

- Add a pure integer-cent personal advance outstanding balance ledger (`personal-advances.ts`) and enable verified `personal_advance_repayment` posting for both posted `personal_card` advance vouchers and confirmed opening/historical-opening `224102` credit balances, with strict read-material, creditor, date, anti-overpayment, and active-repayment void/reversal guards.

- Switch the right-hand sidebar seamlessly from company onboarding to the focused Zhangjie Workbench (`张姐工作台`) once setup is complete, with dynamic tab titles via `sidebar.right.pane.tab.title`, a minimal homepage (period switcher, one status hero card, and four drill-down rows), and five dedicated sub-pages (`progress`, `funds`, `reports` with versioned XLSX downloads, `archive`, and read-only `profile`).

- Add a collapsed batch-triage receipt strip and single focused exception follow-up card in `conversation.chat.node` for multi-file uploads, with one-click file picking and direct jumps into the matching workbench sub-pages.

- Mount a compact monthly workbench pill in the Zhangjie conversation header and a single-row next-step action bar in `conversation.input.dock` once company setup is complete, backed by `qianlai/workbench` with zero interference during onboarding.

- Add a deterministic, zero-cost document triage extractor (`material-triage.ts`) covering 12 Chinese accounting/tax document types with real-document formatting support (Chinese dates, vertical e-invoice headers, account tails, social-insurance payer labels, filing receipts, and missing-contract notes), and attach structured `triage` summaries to upload and referenced-PDF tool results.

- Add a read-only `qianlai/workbench` RPC aggregating active periods, profile-tailored progress steps, isolated bank account balances, report versions with staleness detection, tax status, and archived materials; improve `currentWork` priority so non-overdue deadlines do not hide missing-material matters, stale financial reports, pending payroll from prior open months, or tax re-reviews.

- Support splitting a single batch bank payroll outflow across employees (both per-employee allocation and `payment-batch`), and automatically suggest matching imported bank outflows when payroll or social-insurance records arrive after bank statements.

- Extract tax filing cycles from uploaded tax registration documents into the company profile, align monthly/quarterly VAT deadlines with registered cycles, and silence duplicate deadline reminders once a filing receipt is recorded for that period.

- Map all accounting evidence roles (including `receipt`) to plain Chinese labels in closing checks, report blockers, and review packs; derive effective company facts from completed onboarding profiles and suppress payroll IIT deadline reminders for zero-payroll companies unless payroll facts or records exist.

- Show clear Chinese business-impact summaries in approval cards for opening a book, voiding a voucher, reversing a closed-period voucher, and closing a period instead of raw tool names and JSON arguments. Validate preconditions before prompting for approval.

- Prepare and download monthly financial reports and ledger-detail XLSX files in Zhangjie conversations. Confirmed workbooks remain available as separate versions.
- Show which transaction or voucher needs evidence and let the user select the missing file from the report card.
- Describe actual workbook sheets and saved versions. Bank transactions without a voucher appear on the bank transactions sheet with a blank voucher reference.

- After a Zhangjie reply, show the current company setup action for any conversation that still needs an enterprise profile. Resume existing drafts and respect deferred setup.

- Preview and post vouchers for confirmed historical gaps after reconciling balances. Keep the existing takeover month and opening balances, and include the approved vouchers in historical reports.

- Prepare and review tax materials by company, tax type and reporting period. Preserve local versions and keep uploaded filing and payment receipts pending official verification.

- Show the current ledger and plugin version, one actionable next step, and evidence-based reminders within three days of their due date.

- Keep monthly payroll plans, review drafts and partial payments by employee. Review wage months separately from payment dates and download the saved draft as CSV.

- Preview eligible equipment expense and capitalization treatments side by side before posting. Show the effect on current profit, cash paid and later expenses.

- Jump directly to a year or month in both setup forms. Use the same calendar for company and bank dates, and choose bookkeeping months without selecting a day.

- Review social insurance and housing-fund records separately. Keep individual enrollment results and link payment proof while preserving corrected contribution months.

- Retain original bookkeeping attachments within the local book. Open an item's material list to compare replacement names and download both versions from the current Zhangjie conversation.

- Use one structured interaction at a time for Zhangjie's desktop and web follow-ups. Reuse known facts and receipts, use a choice for decisions or a form for missing fields, and keep unresolved items pending when a control is unavailable.

- Show the entry in a native choice card in full-access conversations or an approval card when the workspace requires permission. A ready-to-post voucher waits for one confirmation.

- Let a submitted native question free the current confirmation slot, so the next business fact can be reviewed after a valid answer. Keep deferred or unanswered items pending.
- Use a native business choice for an unconfirmed voucher in full-access conversations. Bind the choice and save to that exact voucher and current ledger.

- Select, drop or paste bank account documents on the setup chat card. Review extracted account details before saving them to the company draft.

- Register a missing business bank account after setup without reopening the company. Check statement account identifiers before import, reuse the original import receipt on a retry, and keep planned receipts or payments separate from the ledger.

- Format WeChat replies as readable paragraphs. Expand each Markdown table row into a labeled record and split long replies at paragraph or line boundaries where possible.

- Show the next step after checking an invoice and the existing receipt when it was already posted. Let users add a replacement or clearer copy with the conversation's file picker.

- Read and correct one field of a completed company profile in chat. Keep bank numbers masked and preserve leading zeros when correcting a registered tail. Show the saved value in the profile without reopening setup.

- Open a fresh form when a company profile correction is requested again. Reopen saved or expired correction cards using the latest profile values.

- Introduce Zhangjie when first-time users greet her and let them choose tax QR login or manual company setup in chat.

- Start new data directories with an empty book. Present first greetings as an introduction, a short list of capabilities, and the next action. Use the current onboarding card and its status to guide each step. Place the current setup card after the reply text and wait for a clarification answer before offering a later action.

- Continue company setup in a new reply after each chat card submission. Show the method picker at the start and accept later switches by chat while preserving the draft. Open the official QR page automatically after confirming a supported region.

- After company setup, guide the owner through the next bookkeeping action using the recorded handoff period and opening-balance status. Offer the DSH file picker for the current handoff document and reuse payroll and social insurance arrangements when gathering materials.

- Review the specific historical months that still need evidence, keep covered months and the agreed start month, and carry unresolved bank differences or owner advances forward until matching settlement evidence is available.

- Show the same onboarding card only once per reply, including when multiple tool calls return the same tax scan or a document step.

- Show editable draft fields directly in DSH’s right-hand panel. Open the panel in the current conversation when the user starts or explicitly resumes company setup. Keep unsaved input while chat updates the other fields and show conflicting changes before saving. Lay out short fields side by side when the card is wide enough. Align primary card actions to the right and keep bank account save/defer buttons in one wrapping row.

- Align both setup forms with the web tax profile fields and options. Require a specific description for “Other” tax statuses and accounting systems. Ask for province and city when selecting a tax portal.

- Improve the visual hierarchy of company setup cards and sidebar forms. Emphasize the current action and give confirmation and field errors clear treatment.

- Combine typing, file selection, dropping, and pasting a license or tax document on one chat card. Preview extracted fields on the card and update the draft after confirmation. Documents sent in chat also get a review card. Close the host drag overlay when a file reaches the card, and show recognition progress inside the card.

- Show recognition progress and errors next to the selected license, tax or bank document. Keep the form editable while reading, and offer to retry or replace a failed file from the same row.

- Keep the “none of the above” business choice mutually exclusive in company setup and reject conflicting values before saving.

- Recover the current setup card when a generic question or invalid answer would interrupt onboarding. Accept an explicit business selection in chat and use native month controls for the handoff and opening months.

- Show company setup validation beside the affected field. Catch malformed bank details before submission and keep edited values available for correction.

- Keep an eligibility blocker in the current setup card. Focus on its single editable field, apply one confirmed correction, and preserve status reported by the official tax portal.

- Keep an incomplete document on the current card after a partial save. Open a focused correction form for the requested field and resume from the updated draft after saving.

- Cancel obsolete tax scans when switching setup methods. Verify the selected enterprise, source page and current draft before applying reviewed tax details.

- Keep the selected onboarding method in the draft so switching between manual entry and scanning preserves the current stage.

- Set up Zhangjie's company in four guided stages. Enter or recognize company documents, review the tax portal result, set the bookkeeping month and payroll arrangements, and confirm handoff to the local ledger. Resume saved drafts when reopening a conversation.
- Open the official Beijing or Zhejiang tax QR page as soon as the user confirms the region in chat. Detect enterprise login and read the visible tax details automatically after the user selects the company. Preview the results before saving them. Use an isolated Playwright browser and install Chromium on demand when Edge and Chrome are unavailable. Real enterprise account validation is pending.
- Disconnect WeChat from the connection dialog and scan a new code when reconnecting. Keep the original owner and conversation available after restart.
- Create new WeChat conversations in the DSH workspace where the owner connected WeChat. Keep older conversations in history when reconnecting from a different workspace.
- Show a short notice while Zhangjie prepares the WeChat handoff. Supply the filtered desktop dialogue and business context to the model through DSH's runtime context.
- Use the current business date for missing bank statement reminders during an open month. Check complete coverage when closing that month.
- Show the ledger, date, summary and debit and credit lines in the native posting approval. The card says what approving will post. Summarize the actual opening month and balances in the confirmation for entering opening balances.
- Provide the first WeChat reply with the fixed welcome's send status and text when available so it can continue the conversation.

- Show the current WeChat connection state in the Zhangjie header, mark sustained long-poll failures as reconnecting, and restore the connected state when polling recovers.

- Record WeChat welcome send attempts, response codes and retry stages in the local channel log. The log records whether a conversation context is present and omits credentials and message contents.

- Honor DSH Full access for confirmed ledger writes. Workspace-write uses one-time DSH approval, and WeChat uses owner confirmation.

- Ask one unresolved fact at a time. Use the current setup form for structured onboarding fields. In other Zhangjie conversations, allow one native DSH question per turn. WeChat uses text choices.
- Show submitted question-card answers in the original Zhangjie conversation on older DSH clients, including answers submitted before the plugin update.

- Read multiple PDFs referenced in the same Zhangjie message through the DSH Desktop file picker or chat composer drop. Each file is read and authorized separately.
- Resume pending postings in the same local book, link earlier and replacement material records, and return the original voucher on an identical retry.
- Honor DSH Full access when reading the current turn's PDF outside the workspace. With workspace-write permissions, DSH asks before reading the file.

- Surface manual accounting review in the closing checklist and review export for required month-end items whose posting rules all require unsupported historical balances.

- Distinguish cancellation of an erroneous posting from a planned replacement. An explicitly scheduled correction blocks closing its designated month until the replacement is posted.

- Validate purchase/sales invoice direction, check original evidence on corrections and reject all-zero postings. Match bank inflows and outflows separately before attaching statement rows.
- Block personal-advance repayments when the original advance, payer, payment evidence and remaining balance cannot be verified per transaction. The posting guide exposes this limitation. Recording an employee-paid expense remains available.
- Quarterly filing preparation distinguishes unreadable amounts from zero, groups equivalent tax rates, and reports a partial quarter when the book starts mid-quarter.
- Decode BOM-marked UTF-16LE/BE statement text and clarify which spreadsheet fixtures are valid or corrupted.

- Resume unfinished WeChat onboarding for older bindings and generate read-only task-continuation messages from the explicitly originating Zhangjie conversation through the existing Agent. Deduplicate completed greetings/images, retain failed deliveries and recover completed summaries after restart. No send-result panel or display is added.

- Resolve WeChat login-QR requests through the current dedicated tool, distinguish it from general image generation, and correct obsolete capability claims from earlier conversations without rewriting history.

- Align contribution and security scope with the source packages and local build environment now present, while preserving private reporting and copied-core maintenance rules.

- Bound WeChat media reception to 20 MB across declared sizes, headers, streamed ciphertext and decrypted bytes; cancel oversized transfers and request compression/splitting instead of reporting a network failure. The existing 8 MB document parsing limit is unchanged.

- Reject unsafe numeric-to-string parameter conversion and out-of-range invoice adapter amounts before Number conversion; retain original long strings and exact supported amounts instead of returning rounded values.

- Clarify month/year intent before querying, including in clarification questions; do not treat the assistant's suggested year as user confirmation. Add live-model regression with explicit non-sample years and known-year controls.

- Add explicit synthetic approval modes to the live-model runner, direct Node/DSH CLI selection for Windows, and Unicode-safe session-log reads; test answerers are not loaded in production.

- Apply declared parameter types to every caller-owned JSON dictionary key and require actual own fields for required properties.

- Require DSH-native approval for critical ledger writes, reject stale/cancelled approvals, and return persistent per-call receipts instead of executing the same accepted call twice.

- Retain unacknowledged WeChat reply fragments in the private channel state, retry with stable client identities, and resume pending sends after restart without rerunning business operations.

- Keep failed WeChat batches unacknowledged, persist recent admitted identities, and reuse DSH request deduplication for message retries and restarts.

- Publish review exports as unique, completed snapshots; failed writes leave no partial export and repeated exports never overwrite earlier deliveries.

- Bundle the existing official SheetJS CE build and license in compiled uploads; remove its exotic URL runtime subdependency so pnpm 12 can install archives with default protection.
- Restore local build-and-pack delivery using pnpm's native recursive pack command; write both workspace archives to the root dist directory without publishing.
- Prevent voiding a reversal while its correction remains active; allow rollback in the opposite order when both periods are open.
- Reserve correction relationship facts for the dedicated reversal/correction workflow instead of accepting them from ordinary business facts.
- Validate declared tool argument enums recursively before execution, including WeChat action selection.
- Require a valid active reversal before correction and reject correction periods earlier than the reversal, including previews.
- Allow balance, profit, statement and review-pack reads for confirmed opening balances and closed zero-activity periods without inventing later periods.
- Require confirmed opening balances and an ended accounting month in China time before locking a period; expose both blockers in closing checks and review exports.
- Honor public unreadable amount fields before parsing; never persist uncertain monetary candidates as verified invoice facts or use missing invoice amounts for posting.
- Validate the cumulative statement amount attached to a voucher; make identical link retries idempotent and reject empty evidence links.
- Reject caller-supplied invoice/settlement evidence roles when previewing or posting; preserve automatic evidence from checked invoice and statement links.
- Exercise attachment path-escape protection on ordinary Windows accounts using a directory junction test fixture.
- Add an authenticated, on-demand WeChat QR panel with live status, expiration and refresh, plus a scoped login tool.
- Read XLS/XLSX worksheets and paginated PDF text/page images directly from received attachments; preserve validation and posting confirmation.
- Persist local-book business progress, material references and explicitly unverified continuation notes across sessions and restarts.
- Clarify ambiguous months/years and prevent fabricated persona life stories or false acknowledgements of earlier promises.
- Attempt a resumable first-binding WeChat welcome with three bundled portraits and recent book activity. Real account delivery without an inbound context token remains unverified; see docs/validation/open-issues-2026-11-01.md.
- Upgrade the Zod runtime dependency to the patched 4.6.7 range for GHSA-mrhx-c7xc-m3w5; copied financial-core source remains unchanged.
- Import the latest source snapshot, existing fixes, synthetic fixtures and sanitized Q-008 reproduction kit.
- Preserve five prior PR change/validation records and migrate historical issues under public rules.
- Add local validation instructions; preserve historical CI as an inactive archive.
- This source integration is not a package release; see docs/history/migration.md.

## Repository foundation (historical)

- Establish the public dsh-qianlai community repository.
- Add bilingual project status, contribution guidance, issue forms and support policies.
- Configure feedback and private reporting channels.

At the foundation milestone, plugin source had not been imported. This entry does not represent a plugin
version, release tag or installable artifact.

以上历史条目仅说明建仓阶段；当前源码接入候选也不代表插件版本发布。
