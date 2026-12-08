# Third-Party Notices & Asset Licensing / 第三方许可与素材声明

This repository's source code and documentation are licensed under the [Apache License 2.0](LICENSE) unless explicitly stated otherwise below.

本仓库源码与文档除下列特别声明外，均按 [Apache-2.0](LICENSE) 许可提供。

---

## 1. Proprietary Brand & Character Artwork（独立版权素材，不在 Apache-2.0 范围内）

| Asset Path | Copyright & License | Scope & Restrictions |
| :--- | :--- | :--- |
| `packages/dsh-qianlai/assets/zhangjie/*.png` (`avatar.png`, `welcome.png`, `explain.png`, `reassure.png`) | © Qianlai (钱来). All rights reserved. | Shipped **solely for display inside the `dsh-qianlai` plugin**. Not licensed under Apache-2.0; may not be separately extracted, modified, or redistributed. See [packages/dsh-qianlai/assets/zhangjie/NOTICE.md](packages/dsh-qianlai/assets/zhangjie/NOTICE.md). |
| `packages/dsh-qianlai/assets/brand/*.svg` & `docs/assets/banner.svg` | © Qianlai (钱来). All rights reserved. | Qianlai brand marks and logos are not granted by the Apache-2.0 code license. |
| `docs/assets/workbench-preview.png`, `docs/assets/onboarding-brief-preview.png` | © Qianlai (钱来). Synthetic demo screenshots. | Real DeepSeek Harness Web captures showcasing the running plugin with 100% synthetic demo company data; embedded Zhangjie artwork remains subject to the artwork restriction above. |

---

## 2. Vendored Third-Party Software（随包内嵌第三方组件）

| Component | Version | License | Location |
| :--- | :--- | :--- | :--- |
| **SheetJS Community Edition (`xlsx`)** | `0.20.3` | Apache-2.0 | Bundled unchanged at `packages/dsh-qianlai/lib/vendor/xlsx.cjs` with full license text retained at `packages/dsh-qianlai/lib/vendor/xlsx.LICENSE` (verified byte-for-byte by `pnpm test:packages`). |

---

## 3. Direct Runtime Dependencies（运行期依赖）

Installed from npm during `pnpm install` (all under permissive MIT / Apache-2.0 licenses, no GPL/AGPL):

| Package | Workspace Consumer | License | Purpose |
| :--- | :--- | :--- | :--- |
| `decimal.js` | `@moneycome/fintax-core` | MIT | Exact arbitrary-precision decimal arithmetic |
| `zod` | `@moneycome/fintax-core` | MIT | Runtime schema validation |
| `@napi-rs/canvas` | `dsh-qianlai` | MIT | PDF page rasterization for mixed/scanned documents |
| `pdfjs-dist` | `dsh-qianlai` | Apache-2.0 | Coordinate-level PDF text extraction & rendering |
| `playwright-core` | `dsh-qianlai` | Apache-2.0 | Official Beijing/Zhejiang tax-portal QR browser session |
| `qrcode` | `dsh-qianlai` | MIT | On-demand WeChat iLink QR generation |

---

## 4. Independent Community Project Notice（独立社区声明）

This is an independent third-party plugin built for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It is **not** an official DeepSeek product, endorsement, or partnership. See [NOTICE](NOTICE) for provenance details.
