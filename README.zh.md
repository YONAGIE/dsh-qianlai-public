# 钱来张姐 · dsh-qianlai

[English](README.md)

面向中国内地小微企业（小规模纳税人、小企业会计准则）的 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 财务整理与记账助手插件。

**当前状态：源码持续迭代候选版，尚未发布 npm 包、GitHub Release 或一键安装包。** 当前已覆盖从向导式建档、多格式原件零费用解析与本地离线 OCR、凭证记账对账、薪酬社保与个人垫付往来，到右侧「张姐工作台」与版本化月度报表 XLSX 导出的完整主链路；发布与低门槛分发路线见 [分发、发布与账本备份方案](docs/deployment-and-backup.zh.md) 与 [发布检查清单](docs/releasing.md)，历史迁移记录见 [迁移记录](docs/history/migration.md)。

## 核心能力与范围

- **本机单企业 SQLite 账本与向导建档**：新数据目录从空账开始，由张姐在聊天卡与右侧面板引导建档；支持营业执照、税务登记表、银行开户资料电子 PDF 零费用文字层直出，及北京/浙江（不含宁波）电子税务局扫码预填；支持接手旧账录期初、历史缺月正式补账与档案更正。
- **张姐工作台与聚焦交互**：建档完成后右侧自动切换为「张姐工作台」（极简首页 + 进度与核对 / 资金与银行户 / 报表与报税成果 / 原件档案夹 / 企业档案 5 个下钻子页），搭配顶栏账期进度丸、与对话输入框等宽居中的下一步行动条、聊天区折叠式批量分诊回执卡，确认生成月度报表 XLSX 后无需刷新即时联动更新。
- **多格式材料解析、12 类分拣与本地离线 OCR**：支持 CSV/TSV/TXT、XLS/XLSX、PDF（文字/扫描/混合页）、PNG/JPEG/WebP，以及**零依赖原生解析数电票 `.xml` / `.ofd`** 与 PDF 坐标级结构化提取（发票、银行对账单、期初科目余额表、社保缴费证明）；支持 12 类中国本土财税单据零 LLM 批量自动分拣；针对纯文本模型提供零包体积膨胀的本地离线 OCR 级联（可选隔离安装的 PaddleOCR/RapidOCR ONNX → Windows WinRT / macOS Apple Vision 原生缓存编译二进制 → 可选本地 Tesseract）。
- **规则驱动记账、对账与特色往来**：内嵌 `@moneycome/fintax-core` 确定性财税引擎（整数分 `bigint`、失败关闭）与小规模会计规则包，覆盖常见业务凭证试算与确认记账、银行流水按账户与尾号隔离核对、分次回款与个人代收归集、**个人垫付往来余额账本**（防超付核销）、月度工资与银行批量代发拆单/先导流水重匹、社保公积金核对（支持确认“不交公积金”不阻断月结）、办税截止日提醒与已报回执消警。
- **月末体检、锁月与双格式交付**：不短路月结体检、锁月、作废与跨月冲销更正；支持在对话和工作台导出带版本号与过期检测的**月度财务报表 / 账务明细 XLSX**，以及面向外部会计的**复核包（CSV + 说明）**。
- **微信 iLink 通道联动**：提供按需扫码绑定、状态刷新、断线待发队列重试与 5 分钟有效确认码批准入账，与桌面/网页共享同一本机账本的业务进度、原件引用和待核实笔记。
- **本机账本安全备份与恢复**：支持 WAL 模式一致的 SQLite `VACUUM INTO` 快照备份、完整性校验与 SHA-256 清单留底（见下方「账本安全备份」与 [分发、发布与账本备份方案](docs/deployment-and-backup.zh.md)）。

共注册 **36 个** `moneycome_*` 业务工具；完整工具清单、模型体验与已知限制见 [插件说明](packages/dsh-qianlai/README.zh.md)。AI 回复须经工具与账本事实核实，**不替代执业会计，不验发票真伪，不代办税务申报或资金付款**。发送模型的对话与上传材料会经过对应模型/微信服务，账本本体存放在本机。

## 从源码构建与验证

支持 **Windows、macOS（Apple Silicon `arm64` 与 Intel `x64`）、Linux**，需要 Node.js `22.19+`（22.x LTS）或 `24+`，以及项目声明的 `pnpm 12.3.4`（不是所有 22.19 之后的非 LTS 主版本都在支持范围内）。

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

在已有 DSH 中挂载时，指定**构建后的子目录** `packages/dsh-qianlai` 的绝对路径，不要填仓库根目录。桌面端插件页可直接填写该路径；CLI 示例：

```sh
dsh plugin --profile web add /absolute/path/to/dsh-qianlai/packages/dsh-qianlai
```

Windows 示例路径：`D:\work\dsh-qianlai\packages\dsh-qianlai`。建议使用独立 `DSH_HOME`，避免测试影响日常数据与登录配置。当前源码使用 workspace 财税核心依赖，尚未发布至 npm 注册表，**不提供未经验证的 `npm install` 安装命令**；低门槛一键安装包与 npm Release 规划见 [分发、发布与账本备份方案](docs/deployment-and-backup.zh.md)。

在 DSH 桌面版的「钱来张姐」会话里，可用输入框的「文件」按钮或直接将多份 PDF/图片/表格/XML/OFD 拖入聊天框（每份上限 8 MB）。「完全权限」下可直接读取本轮引用的工作区外 PDF；「工作区内修改」下，DSH 会在读取每份工作区外 PDF 前请求批准。

### 本地归档打包与消费者安装验证

```sh
pnpm pack:all
pnpm test:packages
```

- `pnpm pack:all` 先构建两包，再使用 pnpm 原生递归打包，在仓库根 `dist/` 生成 `moneycome-fintax-core-0.1.0.tgz` 和 `dsh-qianlai-0.1.0.tgz`。本地使用归档时须通过包管理器 override 将插件依赖的 `@moneycome/fintax-core` 解析到配套核心归档。此命令不发布 npm。
- `pnpm test:packages` 会在全新临时消费者目录中安装两份归档（保留 pnpm 默认供应链保护并禁用安装生命周期脚本），核对 **36 个工具加载**、中文 XLS/XLSX 与 CSV 读取、微信导出入口，以及随包附带的 SheetJS CE 0.20.3 与许可证字节一致性，完成后自动清理临时目录。

## 账本安全备份与恢复

本机账本默认位于 `$DSH_HOME/moneycome/`（未设 `DSH_HOME` 时为 `~/.dsh/moneycome/`）：
- `book.sqlite`（含运行时的 `-wal` / `-shm`）：企业账本本体，**已内嵌全部凭证、流水、按事项归档的原始票据（`work_material_original`）与历次生成的报表 XLSX 版本（`report_artifact`）**；
- `exports/`（按需生成）：导出的会计复核包与工资准备稿 CSV；
- `wechat.json`：微信登录凭据与待发队列（**严禁公开分享或提交到仓库**）。

除停掉 DSH 后手动复制 `book.sqlite` 外，现在也可直接用仓库内置的 WAL 一致性备份工具（基于 SQLite `VACUUM INTO` 生成自包含单文件快照，做 `PRAGMA integrity_check` 与 SHA-256 校验，默认排除敏感凭据 `wechat.json`；加 `--include-exports` 可一并归档 `exports/`）：

```sh
# 备份本机账本（含内嵌归档原件与历史报表，DSH 运行中亦可安全执行）
pnpm backup:book -- --out ./backups

# 查看备份参数说明
pnpm backup:book -- --help

# 从快照恢复（恢复前自动先给现有账本留一份安全快照；请先关闭 DSH）
pnpm restore:book -- --from ./backups/book-backup-YYYYMMDD-HHMMSS --force
```

完整备份策略、换机迁移与未来 UI 一键备份规划见 [分发、发布与账本备份方案](docs/deployment-and-backup.zh.md)。

## 微信与真模型测试

选择「钱来张姐」后点「连接微信」，会按需获取二维码并用本人微信确认；已连接时保留当前登录。页面显示扫码、过期、已连接等真实状态，可直接刷新。`MONEYCOME_WECHAT=1` 保留终端启动时自动出码。不要提交登录文件。首次绑定或旧版升级后尚未完成欢迎时，会尝试发送使用介绍、机器人备注/头像说明和三张素材；若服务端需要入站消息的 context token，先发一句“你好”后续发。已完成的欢迎不会因重启重发。

从张姐会话点「连接微信」，或让张姐通过工具连接微信时，会绑定该来源会话，结合有限的最近可见对话和当前账本记录，由现有张姐 Agent 主动整理正在处理的财务事项并邀请继续。摘要轮只读，不开账、记账、导入或修改企业事实，后续实际操作仍需老板明确提出并按原生批准流程确认。跨端接续仅限同一本机账本、同一 `DSH_HOME`，独立电脑不会自动同步。

通道失败时保留未确认的收取游标，并使用消息 ID 和 DSH 请求身份去重；未确认发送的回复片段保存在私有 `moneycome/wechat.json` 中，联网后自动重试、重启可续发。微信单条媒体收取上限为 20 MB，文档解析上限仍为 8 MB；收到文件不等于已完成解析或记账。

桌面和网页的开账、录期初、正式记账、作废、冲销、历史补账和结账遵循当前会话权限。「完全权限」下确认业务后直接执行，「工作区内修改」下由 DSH 弹出单次审批；查询和分录预演可直接执行。微信继续使用明细与 5 分钟有效确认码由绑定者批准；等待批准期间账本变化会要求重新核对，同次宿主调用重试返回原回执。

### 自动化与真模型回归命令

- 真模型场景列表：`node packages/dsh-qianlai/e2e/run.mjs --list`（密钥只通过 `DEEPSEEK_API_KEY` 环境变量提供；Windows 可设 `DSH_ENTRY`、`DSH_BIN`、`ZSTD_BIN`）。
- 微信二维码回归（合成 iLink）：`node packages/dsh-qianlai/e2e/run.mjs wechat-qr-`。
- 无人值守原生批准测试：显式设 `E2E_APPROVAL_MODE=allow` 运行 `native-approval-flow`，或 `reject` 运行 `native-approval-rejection`（必须使用全新 `E2E_OUT`）。
- 微信原生确认 / 欢迎续接真模型检查：`node packages/dsh-qianlai/e2e/check-wechat-approval.mjs` 与 `node packages/dsh-qianlai/e2e/check-wechat-onboarding.mjs`（均隔离真实微信账号，不替代真人微信验收）。
- [Q-008 人设对抗复现材料](packages/dsh-qianlai/e2e/q008/README.md)：离线校验无需 Key；真模型测试另行显式启动。

## 协作、许可与验证边界

- [分发、发布与账本备份方案](docs/deployment-and-backup.zh.md)、[发布检查清单](docs/releasing.md)、[路线图](ROADMAP.md)。
- [主体业务回归计划与结果](docs/validation/business-regression.zh.md)、[待验收边界记录](docs/validation/open-issues-2026-11-01.md)。
- 当前已通过本地与跨平台云端实测（覆盖 Windows 与 macOS Apple Silicon / Intel × Node 22.19 & 24、830+ 单测集成、macOS Apple Vision 离线中文 OCR、打包 36 工具加载与真实 DSH 安装重启）；**会计规则包尚未经执业会计正式复核签名、真人微信/税务局账号实账与大批量真模型长链路回归仍在待验收范围内**。
- [问题反馈](https://github.com/qianlai-ai/dsh-qianlai/issues/new/choose)、[讨论](https://github.com/qianlai-ai/dsh-qianlai/discussions)、[贡献指南](CONTRIBUTING.md)、[九字段规范](docs/issue-reporting.md)。
- [原五个 PR 的修复和验证记录](docs/history/legacy-prs.md)、[来源与隐私审查](docs/history/import-review.json)。按当前维护规则，主仓不保留常驻远端 CI（见 [维护流程](docs/maintaining.md)）。
- 项目由 qianlai-ai 社区维护，初期维护者见 [MAINTAINERS.md](MAINTAINERS.md)；不代表 DeepSeek 官方。
- 代码按 [Apache-2.0](LICENSE) 提供；张姐图片只限随插件展示，见 [NOTICE](NOTICE) 和 [素材声明](packages/dsh-qianlai/assets/zhangjie/NOTICE.md)。
- 仅提交合成数据和最小脱敏证据，安全问题按 [SECURITY.md](SECURITY.md) 私密报告。
