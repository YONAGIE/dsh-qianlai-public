# 后续发布检查清单 / Release Checklist

本仓库目前处于源码迭代候选状态，**尚未发布** npm 包、GitHub Release 或一键安装包，不提供未经验证的 `npm install` 命令。完整的三阶段分发、一键安装演进与本机账本备份方案见 [分发、发布与账本备份方案](deployment-and-backup.zh.md)。

实际安排正式发布时，须逐项完成以下检查：

1. **源码与公开清单**：确定准确源码提交和公开清单，不导入无关内部历史、临时文件或交接附件。
2. **许可与隐私核查**：核实 `LICENSE`、`NOTICE`、素材声明（`packages/dsh-qianlai/assets/zhangjie/NOTICE.md`）、SheetJS CE 0.20.3 随包许可证、截图、合成测试数据，确保不含真实客户票据或 `wechat.json` 等凭据。
3. **工具链与发布顺序**：按真实 `package.json` 和 `pnpm-lock.yaml` 记录工具版本（`Node ^22.19.0 || >=24.0.0`、`pnpm`），并严格遵循发布顺序：**先发布 `@moneycome/fintax-core`，再发布 `dsh-qianlai`**（确保已将 `workspace:*` 替换为真实版本号）。
4. **本地归档与干净环境消费者自检**：运行 `pnpm pack:all` 和 `pnpm test:packages`，并在干净环境（Windows 与 macOS）验证真实安装方式，记录系统、架构、Node、DSH、包管理器版本和结果。
5. **全量质量门禁**：完成 `pnpm build`、`pnpm typecheck`、`pnpm lint`（`--max-warnings 0`）与 `pnpm test`；收费真模型 E2E 另有明确范围与记录。
6. **包名权限与供应链安全**：发布前核实 npm 包名/作用域权限、依赖解析、OIDC Provenance 与包内 `LICENSE` / `NOTICE`。
7. **匹配标签与回读验证**：仅为真实发布创建匹配的 Git tag、GitHub Release 和 `CHANGELOG.md` 变更记录，并在发布后从公共源回读下载内容做干净安装复测。
8. **如实标注边界**：尚未完成的渠道（如一键安装包、DSH 插件市场）、平台（如 Linux）以及待实名验收的能力（真实微信账号、北京/浙江真实企业税务扫码、会计包正式签核）均须明确标注为未发布或未验证。

---

Source is included in this repository; no npm package, GitHub Release, or one-click installer is published yet. See [deployment-and-backup.zh.md](deployment-and-backup.zh.md) for the full 3-stage distribution, installer, and WAL-safe ledger backup plan.

A future release requires:
1. An identified commit and publication manifest without unrelated internal history or handoff artifacts.
2. Licensing and privacy review (`LICENSE`, `NOTICE`, bundled portrait & SheetJS CE 0.20.3 notices, synthetic data only, no credentials).
3. Exact toolchain versions (`Node ^22.19.0 || >=24.0.0`, `pnpm`) and strict publish order (`@moneycome/fintax-core` first, then `dsh-qianlai` with resolved version pinning).
4. Clean-install verification (`pnpm pack:all`, `pnpm test:packages`, and real Windows/macOS DSH install evidence).
5. Full `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm test` passes (paid live-model E2E tracked separately).
6. Verified npm package ownership, dependency resolution, OIDC provenance, and packaged `LICENSE` / `NOTICE` files.
7. Matching Git tag, GitHub Release, `CHANGELOG.md` entry, and post-publish read-back verification.
8. Honest labeling of unverified or unreleased channels and platforms.
