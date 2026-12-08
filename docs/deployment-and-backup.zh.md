# 分发、发布与账本备份方案

> **当前状态说明**：仓库目前仍处于**源码迭代候选阶段**，**尚未发布** npm 包、GitHub Release 或独立一键安装包。本文严格区分「当前可直接运行的能力」与「后续规划里程碑」，绝不提前给出未经验证的 `npm install` 命令。

## 为什么需要这份方案

「钱来张姐」的目标用户是中小微企业老板与兼职财务人员，而非专业开发者。从当前真实反馈来看，非技术用户落地使用主要有两道门槛：

1. **环境与安装门槛高**：当前从源码运行需要配置 `Node >= 22.19`（或 `>= 24`）、`pnpm`、拉取仓库、执行构建并手动向 DSH 注册本地插件路径，对非技术老板极不友好。
2. **本机账本安全感不足**：账本数据全部保存在单机 SQLite WAL 数据库（`$DSH_HOME/moneycome/book.sqlite`）中。如果电脑硬盘损坏、重装系统、换机，或在 DSH 运行中直接复制 `.sqlite` 文件导致 WAL 未落盘，都可能带来账本损坏或丢失风险。

本文给出**三阶段分发与一键安装演进路径**和**三阶段本机账本备份与迁移方案**，其中「阶段 1」的工具已随本仓库直接可用。

---

## 一、三阶段分发与一键安装路线

| 阶段 | 目标受众 | 核心交付 | 当前状态 |
| --- | --- | --- | --- |
| 阶段 1：源码构建与本地归档 | 开发者、内测伙伴、技术支持 | `pnpm build`、`pnpm pack:all` 离线 `.tgz` 归档、`pnpm test:packages` 消费者安装自检 | **已落地可用** |
| 阶段 2：npm Release 与 GitHub Release | 具备基础命令行能力的用户、DSH 进阶用户 | 正式发布 `@moneycome/fintax-core` 与 `dsh-qianlai` 至 npm，并附带 GitHub Release 与 SHA-256 校验和 | **规划中（未发布）** |
| 阶段 3：非技术老板一键安装 | 零命令行基础的企业老板 | **轨道 A**（长期主力）：DSH 桌面端插件市场一键启用；**轨道 B**（过渡方案）：Windows / macOS 签名一键引导安装包 | **规划中（未发布）** |

### 阶段 1：当前可用分发方式（源码与本地 `.tgz` 归档）

在正式 npm Release 之前，仓库已提供两类可验证的交付形态：

1. **源码目录直挂 DSH**（推荐给开发者与尝鲜用户）：
   - 克隆仓库后执行 `pnpm install --frozen-lockfile && pnpm build`，通过 `dsh plugin add <本地 packages/dsh-qianlai 路径>` 挂载。
   - Windows 与 macOS（Apple Silicon `arm64` / Intel `x64`）均已完成本地构建、单元测试与真实 DSH 启动挂载验证。
2. **离线双包归档**（适合无构建环境或受控内网测试）：
   - 运行 `pnpm pack:all` 在 `dist/` 生成 `moneycome-fintax-core-<version>.tgz` 与 `dsh-qianlai-<version>.tgz`。
   - 运行 `pnpm test:packages` 在全新临时目录中自动校验两份归档的消费者安装、36 个工具注册、中文 XLS/XLSX/CSV 读取、微信导出入口以及随包附带的 SheetJS CE 0.20.3 / `LICENSE` / `NOTICE` 字节一致性。

### 阶段 2：npm Release 标准化方案（规划）

当会计包正式口径签核、文档同步与多端验收达标后，按以下顺序和门禁执行首个正式版本发布（配合 [发布检查清单](releasing.md) 逐项打钩）：

1. **固定发布顺序与依赖锁版本**：
   - 先发布领域核心包 `@moneycome/fintax-core`（含完整 `LICENSE` 与 `NOTICE`）；
   - 再发布插件包 `dsh-qianlai`，确保打包后的 `package.json` 已由 pnpm 将 `workspace:*` 解析为真实语义化版本号（如 `0.1.0`），绝不遗留 `workspace:*` 或未声明的第三方运行时依赖（`xlsx` 继续以已验证的随包静态产物 `lib/vendor/xlsx.cjs` 形式交付，不引入已被移除/过时的公共 registry 包）。
2. **包名权限与供应链 provenance**：
   - 核实 npm 组织/作用域 `@moneycome` 与 `dsh-qianlai` 的发布所有权及维护者 2FA；
   - 通过受保护的发布工作流启用 npm Provenance（OIDC Trusted Publishing），避免长期静态 npm token 泄露；
   - 同步创建匹配源码提交的 Git tag（如 `v0.1.0`）与 GitHub Release，并在 Release 正文附带归档校验和与变更说明。
3. **发布前 8 项强制门禁**：
   - `pnpm build`、`pnpm typecheck`、`pnpm lint`（`--max-warnings 0`）、`pnpm test` 全部在 Windows + macOS 干净环境通过；
   - `pnpm pack:all` + `pnpm test:packages` 消费者自检通过；
   - 隐私与许可审查通过（无私密凭据、无真实客户票据、`LICENSE` / `NOTICE` / `assets/zhangjie/NOTICE.md` 完整）；
   - 真实 DSH 客户端在干净 `DSH_HOME` 中加载通过、完成建档至月结主链路冒烟。
4. **发布后回读校验**：
   - 从公共 npm registry 拉取刚发布的包，在独立干净机器/容器内实测真实安装命令与 DSH 加载结果；**只有实测通过后**，才把对应的安装命令写入 README。

### 阶段 3：面向非技术老板的一键安装方案（规划）

即便发了 npm 包，要求老板自己装 Node 22 与跑命令行依然门槛过高。规划采用**双轨并进**：

- **轨道 A（长期首选）：接入 DSH 插件市场 / 一键启用**
  - 目标体验：老板只需安装 DSH 桌面端，在插件管理页搜索「钱来张姐」→ 点击「安装并启用」→ 即可在模式选择器里开启对话，升级也随 DSH 自动提示完成。
  - 前置条件：完成阶段 2 npm Release，并与 DSH 宿主对齐插件元信息清单、版本兼容区间及内置 Node 运行时约束。
- **轨道 B（独立一键引导安装包，覆盖无市场入口或离线部署场景）**
  - **Windows 安装引导器（签名 `.exe` / 图形化向导）**：
    - 自动检测 DSH 桌面端与本机 Node 版本（缺失或低于 `22.19` 时内置/引导安装独立便携版 Node，不污染系统环境变量）；
    - 将已校验 SHA-256 的 `dsh-qianlai` 离线包解压至受控应用目录并写入 DSH 插件配置；
    - 安装完成后自动执行健康自检（验证 36 个工具可注册、本地 WinRT OCR 可用）并给出「立即打开 DSH 开始建档」按钮；
    - 需使用代码签名证书签名，避免 Windows SmartScreen 拦截吓退老板。
  - **macOS 安装引导器（公证 `.pkg` / `.app`）**：
    - 同时支持 Apple Silicon（`arm64`）与 Intel（`x64`）双架构；
    - 自动检查并安装插件到 DSH 配置目录，首次安装时按需预热用户私有缓存下的 Apple Vision OCR 助手（`$DSH_HOME/qianlai-ocr`），免除首次识别冷启动等待；
    - 需通过 Apple Developer ID 签名与 Notarization 公证，避免 Gatekeeper 报「无法验证开发者」。

---

## 二、本机账本存储结构与备份原理

了解账本放在哪里，才能正确备份、不丢账也不泄密。

### `$DSH_HOME/moneycome/` 目录清单

未显式设置 `DSH_HOME` 时，默认位于 `~/.dsh/moneycome/`（Windows 为 `%USERPROFILE%\.dsh\moneycome\`）：

| 路径 | 内容说明 | 是否需要备份 |
| --- | --- | --- |
| `book.sqlite`（运行时伴生 `-wal` / `-shm`） | **核心企业账本**。已采用单库自包含设计：包含企业建档、会计期间、凭证与分录、期初余额、银行流水、发票记录、工资社保记录、工作进度，以及**全部按事项归档的原始票据原件（`work_material_original` BLOB）**与**历次确认生成的月度报表/账务明细 XLSX（`report_artifact` BLOB）**。 | **必须备份** |
| `exports/` | 通过「导出复核包」或「下载工资准备稿」按需落盘的 CSV 文件夹。内容均可由 `book.sqlite` 重新生成，但若已交付会计可一并留档。 | **按需备份**（`--include-exports`） |
| `wechat.json` | 微信 iLink 登录凭据、设备标识与未确认待发队列（`0600` 权限）。 | **严禁纳入共享备份**（默认排除；换机请重新扫码） |
| `tax-browser-cache/` | 扫码读取税务资料时按需下载/复用的浏览器缓存。 | 不需备份（可重建） |
| `$DSH_HOME/qianlai-ocr/` | 可选本地离线 OCR 独立环境与 macOS Apple Vision 编译缓存。 | 不需备份（可重建） |

### 为什么不能在 DSH 运行时直接拷贝 `book.sqlite`？

`BookStore` 默认以 SQLite **WAL（Write-Ahead Logging）模式**运行（`PRAGMA journal_mode = WAL`）。DSH 运行期间，最新记账、流水导入和归档原件可能还停留在 `book.sqlite-wal` 中尚未 checkpoint 回主库：

- 如果只复制了 `book.sqlite` 而漏掉 `-wal`，或复制瞬间正有写入发生，得到的副本会**丢失近期数据甚至损坏无法打开**。
- 正确做法有两种：**① 使用仓库内置的 `VACUUM INTO` 热备份脚本（推荐，DSH 运行中也能生成完整单文件快照）**；或 **② 完全退出 DSH 所有窗口后再手动复制整个 `book.sqlite`**。

---

## 三、三阶段账本备份与迁移方案

### 阶段 1：WAL 一致性 CLI 备份与恢复工具（当前已落地）

仓库已内置零第三方依赖的 [scripts/backup-book.mjs](../scripts/backup-book.mjs)，基于 Node 原生 `node:sqlite` 与 `node:crypto` 实现：

- **热备份一致性**：执行 SQLite 原生 `VACUUM INTO`，自动合并活跃 WAL 事务，输出干净、紧凑、独立的单文件 `book.sqlite`；
- **强制完整性校验**：备份完成后立即对快照执行 `PRAGMA integrity_check`，确保结果严格为 `ok`；
- **可审计清单**：同目录生成 `backup-manifest.json`，记录备份时间、数据库 `user_version`、企业名称（来自 `company` 表）、凭证/原件/报表计数及 `book.sqlite` 的 **SHA-256 校验和**；
- **默认凭据隔离**：明确**不复制** `wechat.json`、`tax-browser-cache/` 与 `qianlai-ocr/`；
- **安全恢复护栏**：恢复前强制核验 `backup-manifest.json` 中的 SHA-256 与 `PRAGMA integrity_check`；目标已有账本时必须显式传 `--force`，且会在覆盖前**自动给现有账本创建一份安全快照**（位于 `$DSH_HOME/moneycome/pre-restore-backups/`），并清理残留的 `-wal` / `-shm` 文件防止旧 WAL 污染新库。

#### 常用命令

```sh
# 1. 执行一次账本快照备份（默认输出到当前目录的 backups/ 下，DSH 运行中亦可安全执行）
pnpm backup:book -- --out ./backups

# 2. 同时归档已导出的复核包/工资表 CSV（exports/）
pnpm backup:book -- --out ./backups --include-exports

# 3. 备份指定 DSH_HOME 下的账本
pnpm backup:book -- --home /path/to/custom-dsh-home --out ./backups

# 4. 恢复账本（请先完全退出 DSH；若目标目录已有账本需加 --force，恢复前会自动留安全快照）
pnpm restore:book -- --from ./backups/book-backup-20261207-143000 --force

# 5. 查看完整帮助
pnpm backup:book -- --help
```

#### 换电脑 / 重装系统迁移四步法

1. **旧电脑执行备份**：运行 `pnpm backup:book -- --out ./backups`（如需保留历史导出 CSV 可加 `--include-exports`），核对终端输出的 `integrityCheck: ok` 与 SHA-256；
2. **安全拷贝快照文件夹**：通过 U 盘、移动硬盘或加密压缩包将生成的 `book-backup-YYYYMMDD-HHMMSS/` 文件夹带到新电脑；
3. **新电脑执行恢复**：在新电脑安装好 DSH 与插件后（先不要打开 DSH），运行 `pnpm restore:book -- --from <快照目录> --force`；
4. **打开 DSH 核对与重绑微信**：启动 DSH 进入「钱来张姐」，在右侧「张姐工作台」核对企业名称、最新月份凭证、银行余额与历史报表版本；若此前绑过微信，在新电脑重新点击「连接微信」扫码绑定即可。

> **重要提醒**：请**切勿**将活跃的 `$DSH_HOME/moneycome/` 目录直接放到 OneDrive、iCloud Drive、坚果云或百度网盘的实时双向同步目录中——多端文件同步会与 SQLite WAL 锁冲突，极易造成数据库损坏。如需用网盘异地保存，请把 `pnpm backup:book` 生成的**静态快照文件夹**复制进网盘。

### 阶段 2：张姐工作台内置「一键备份 / 恢复」与自动快照（规划）

为了彻底消除非技术老板对命令行的依赖，后续将把 `scripts/backup-book.mjs` 的核心逻辑抽为插件内服务并接入「张姐工作台 → 企业档案 / 数据安全」：

1. **一键导出备份包**：点击按钮即可通过 `VACUUM INTO` 生成带日期与 SHA-256 清单的备份文件（可选口令加密），弹出系统保存对话框供老板存到桌面、U 盘或网盘目录；
2. **关键节点自动快照**：在执行「月度结账」「批量导入流水」「大额期初余额修改」前自动生成本地滚动快照（默认保留最近 10 份或 3 个月结账前快照，自动清理过期备份控制磁盘占用）；
3. **可视化一键恢复与版本对比**：选择备份文件后先只读预览该备份的企业名、起账月、最新凭证日期和报表版本，二次确认后再安全切换并保留当前库回滚点。

### 阶段 3：可选的用户自有加密云备份（规划）

坚持**本地优先、数据主权归企业老板**的原则，不强制将企业账本托管到第三方中心服务器：

- 仅在用户主动开启时，将阶段 2 生成的**只读加密快照**（绝非运行中的 `book.sqlite`）按月/按周单向推送至用户自选存储目标（如本地网盘归档目录、自有 S3/OSS/WebDAV）；
- 密钥完全由用户本地口令派生，备份包在离机前完成端到端加密，并明确标注不参与多机实时协同写入。

---

## 四、相关文档

- [发布检查清单（双语）](releasing.md)
- [路线图](../ROADMAP.md)
- [安全政策与报告渠道](../SECURITY.md)
- [维护者与验证边界说明](maintaining.md)
