<div align="center">

<img src="docs/assets/banner.svg" alt="钱来张姐 · dsh-qianlai" width="100%" />

# 钱来张姐 · dsh-qianlai

**面向中国内地小微企业（小规模纳税人）的 DeepSeek Harness 本机财务整理与记账助手——一台电脑一本本地 SQLite 账，打通微信、对话与工作台三通道闭环。**

![License](https://img.shields.io/badge/License-Apache--2.0-1A1C1A?style=flat-square&labelColor=9AE36D)
![Node](https://img.shields.io/badge/Node-22.19%2B%20%7C%2024%2B-1A1C1A?style=flat-square&labelColor=E7F6DC)
![Tools](https://img.shields.io/badge/DSH_Plugin-36_Finance_Tools-1A1C1A?style=flat-square&labelColor=E5F2FF)
![Storage](https://img.shields.io/badge/Local--First-SQLite_WAL-1A1C1A?style=flat-square&labelColor=F3EBFE)

[典型工作流](#workflows) · [快速开始](#quick-start) · [能力矩阵](#compatibility) · [向上汇报与工作台](#workbench) · [架构一览](#architecture) · [方案对比](#comparison) · [文档索引](#docs)

**简体中文** | [English](README_EN.md)

<br />

<img src="docs/assets/workbench-preview.png" alt="钱来张姐在 DeepSeek Harness Web 端的工作台实拍" width="100%" />

<sub>基于虚构演示企业数据在 DeepSeek Harness Web 端实拍：对话区、顶部状态胶囊、底部下一步行动条与右侧「张姐工作台」实时联动。</sub>

</div>

---

<a id="workflows"></a>
## 典型工作流

1. **向导建档，摸清企业底账**：在新数据目录打开「钱来张姐」，可拖入营业执照、税务登记表与银行开户资料（电子 PDF 从文字层零费用直出），或选择**内置只读税务沙箱**扫码预填（右侧实时画面 + AI 拖尾轨迹 + 写操作硬拦截，北京实账已跑通含开户行自动补查）；确认建档后自动关闭沙箱页、弹出居中「接账向上汇报」并进入工作台。
2. **日常批量丢票，先预演再入账**：把发票（含数电票 `.xml` / `.ofd`）、银行对账单、工资表或社保证明直接拖进对话；12 类单据零 LLM 自动分拣并折叠归档，需入账时先试算分录再按权限确认落账。
3. **月末不短路体检，一键出表留底**：核对银行尾号流水、个人垫付往来与工资社保后执行结账体检，生成带版本号与过期检测的月度财务报表 XLSX 与外部会计复核包（CSV + 说明）。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>场景 A · 微信随手拍票，桌面接力入账</strong><br /><br />
      在会话顶栏点击「连接微信」按需扫码，老板在外用微信拍票或发语音交代事项，原件与业务进度实时写入同一本机账本；正式入账需 5 分钟有效确认码批准，回到桌面工作台即可继续复核出表。
    </td>
    <td width="50%" valign="top">
      <strong>场景 B · 接手旧账与历史缺月补账</strong><br /><br />
      非新设企业可直接上传上月末科目余额表（Excel / PDF / 清晰照片）完成期初衔接；若历史月份存在漏记单据或已出表后补漏票，支持正式历史补账、跨月冲销更正，并自动标记旧版报表「已过期 · 建议重算 V2」。
    </td>
  </tr>
</table>

---

<a id="quick-start"></a>
## 快速开始

> **前置条件**：Node.js `22.19+`（22.x LTS）或 `>=24`、`pnpm 12.3.4`、DeepSeek Harness `0.2.x`（本地试账免云端数据库配置）。**当前为源码持续迭代候选版，尚未发布 npm 包、GitHub Release 或一键安装包。**

| 使用形态 | 适用人群 | 核心操作 | 升级路径 |
| :--- | :--- | :--- | :--- |
| **本地试账体验** | 初次评估的老板 / 开发者 | 构建后挂载至隔离的 `DSH_HOME` 运行 | 确认顺手后切至日常数据目录 |
| **日常记账 + 运维** | 持续记账的小微团队 | 搭配 `pnpm backup:book` 快照备份与 `pnpm doctor:book` 脱敏自检 | 后续待正式版平滑迁移（见备份方案） |
| **打包与源码贡献** | 插件贡献者 / 审计人员 | 运行 `pnpm test`、`pnpm pack:all` 与 `pnpm test:packages` | 提 Issue / PR，遵循维护与合成数据规范 |

<details>
<summary><strong>零门槛方式：直接交给你的 AI 编程助手自动构建并挂载</strong></summary>

把下面这段提示词直接发给支持终端的 AI 编程助手即可完成拉取、构建、验证与本地挂载：

```text
请帮我克隆 https://github.com/qianlai-ai/dsh-qianlai.git，执行 pnpm install --frozen-lockfile && pnpm build && pnpm test，
并在隔离的 DSH_HOME 下用 `dsh plugin --profile web add <绝对路径>/packages/dsh-qianlai` 挂载钱来张姐插件（不要写入真实密钥到仓库）。
```

</details>

**标准源码构建与挂载（Windows / macOS / Linux）：**

```sh
git clone https://github.com/qianlai-ai/dsh-qianlai.git
cd dsh-qianlai
pnpm install --frozen-lockfile
pnpm build && pnpm typecheck && pnpm lint && pnpm test

# 挂载构建后的 packages/dsh-qianlai 子目录（切勿填仓库根目录），建议使用独立 DSH_HOME
dsh plugin --profile web add /absolute/path/to/dsh-qianlai/packages/dsh-qianlai

# 日常 WAL 一致性快照备份与账本脱敏诊断自检（DSH 运行中亦可安全执行）
pnpm backup:book -- --out ./backups
pnpm doctor:book -- --dsh-home /path/to/your-dsh-home
```

---

<a id="compatibility"></a>
## 能力矩阵与兼容性

| 能力模块 | 支持程度 | 适用条件 | 边界与兜底策略 |
| :--- | :--- | :--- | :--- |
| **桌面 / Web 主通道** | 完整支持 | Windows / macOS（`arm64` & `x64`）/ Linux + DSH Web | 「完全权限」确认后入账；「工作区内修改」弹出宿主单次审批 |
| **微信 iLink 通道** | 完整支持 | 按需扫码绑定，与桌面共享同一 `DSH_HOME` 账本 | 依赖非公开协议；单条媒体上限 20 MB，入账须 5 分钟确认码；跨电脑不同步 |
| **票据与数电票解析** | 完整支持 | PDF、CSV/TSV/TXT、XLS/XLSX、图片、数电票 `.xml` / `.ofd` | 单文件解析上限 8 MB；加密或模糊原件拒绝猜测，要求重传或澄清 |
| **本地离线 OCR 级联** | 条件支持 | 可选 PaddleOCR/RapidOCR ONNX → 系统 WinRT / Apple Vision → Tesseract | Windows 缺少简体中文语言包时需缓存 ONNX 或切回视觉模型 |
| **内置只读税务沙箱（扫码建档）** | 区域支持 | 北京（已通过真实企业账号全链路实测）、浙江（不含宁波）官方电税页 | 仅走纯界面只读路径（硬拦截新增/变更/提交等写操作，不调未公开内部接口）；支持实时画质自适应、AI 指针拖尾、双向人工接管/交回、5 页临时保底截图（建档完成后自动销毁）与沙箱页自动关闭；其他地区可拖入官方导出或截图 |
| **账务引擎、结账与外置存储** | 完整支持 | 小规模纳税人、小企业会计准则，SQLite WAL + 外置大文件 BLOB | 已覆盖 7 类余额引用规则与受控手工调整；不支持反结账（仅冲销更正） |

> [!NOTE]
> **专业与安全边界**：本插件所有金额均采用 `bigint` 整数分核算并强制失败关闭，账本默认保存在本机 `$DSH_HOME/moneycome/`（对话与上传文本会经由你配置的模型/通道服务）。插件**不替代执业会计、不去税务局验发票真伪、不代报税、不执行资金付款**；随包会计规则包仍为工程候选版（尚未经执业会计正式签核），北京电税扫码建档（含开户行自动回填）已实账走通，浙江电税与微信长周期实账验收仍在持续推进中。

---

<a id="workbench"></a>
## 建档后「向上汇报」与聚焦工作台

<table>
  <tr>
    <td width="56%" valign="top">
      <strong>建档一结束，先给老板一份 3 秒看懂的「接账汇报」</strong><br /><br />
      <ul>
        <li><strong>内置只读税务沙箱闭环</strong>：扫码建档时右侧独立标签页呈现 CDP 实时画面、AI 彗星拖尾与只读锁屏呼吸边框，可随时「人工接管 / 交回 AI」或重开沙箱；支持纯界面按需前往「存款账户账号报告」补齐开户行与开户日期，建档确认后自动销毁临时保底截图并关闭沙箱标签页。</li>
        <li><strong>5 步轻读卡片 + 一页打印 PDF</strong>：从建档数据与真实账本动态汇总公司底账、月/季/年主动接管清单、本地税务贴士、记账标准与三通道分工，支持一键切换一页总览或打印留档。</li>
        <li><strong>钱来品牌 V1.1 视觉系统</strong>：高对比荧光绿与墨黑排版、<code>tabular-nums</code> 千分位金额对齐，全量替换为自定义 Top-Layer 下拉框与月份选择器，告别系统原生蓝框。</li>
        <li><strong>5 大聚焦子页即时联动</strong>：右侧「张姐工作台」涵盖本月进度与核对、资金与银行户（含个人垫付余额）、报表与报税成果、原件档案夹与企业档案，确认出表后无需刷新即时同步。</li>
      </ul>
    </td>
    <td width="44%" valign="middle" align="center">
      <img src="docs/assets/onboarding-brief-preview.png" alt="建档完成后居中弹出的张姐接账向上汇报弹层实拍" width="100%" /><br />
      <sub>虚构演示数据实拍：建档完成自动弹出的居中 5 步接账汇报弹层，支持随时在工作台回看或打印存 PDF。</sub>
    </td>
  </tr>
</table>

---

<a id="architecture"></a>
## 架构一览

```mermaid
flowchart LR
  Channels["三通道入口<br/>DSH 对话 · 张姐工作台 · 微信 iLink"] --> Agent["张姐 Agent 预设<br/>36 个 moneycome_* 工具 + 动态阶段提示词"]
  Agent --> Core["@moneycome/fintax-core<br/>bigint 整数分 · 失败关闭规则包"]
  Core --> DB[("本机 SQLite WAL 账本<br/>book.sqlite + 外置 blobs/")]
  Agent -.-> Extract["零费用本地解析 · 离线 OCR & 只读税务沙箱<br/>XML / OFD · PDF 坐标 · 本地级联 OCR · CDP 电税沙箱"]
  DB -.-> Ops["本地安全运维 CLI<br/>VACUUM INTO 备份 · 脱敏自检 doctor"]
```

> 实线为核心账务主链路（所有入账均经过确定性规则引擎校验与权限审批），虚线为按需触发的本地文档解析与脱敏运维工具链。

---

<a id="comparison"></a>
## 为什么选择钱来张姐？

| 对比维度 | 钱来张姐 (`dsh-qianlai`) | 传统代账公司 | 通用聊天 AI | 传统桌面 / SaaS 财务软件 |
| :--- | :--- | :--- | :--- | :--- |
| **账本数据归属** | 本机 SQLite + 原件归档，支持 WAL 快照导出 | 存于代账机构系统，换机构交接成本高 | 对话零散，无结构化持久账本 | 云端多租户或专有格式，导出受限 |
| **记账计算确定性** | `fintax-core` 规则引擎 + `bigint` 整数分校验 | 依赖人工会计经验与抽检 | 大模型直接心算易出现借贷不平与幻觉 | 确定性高，但需具备会计专业知识 |
| **票据与流水整理** | 12 类单据自动分拣 + 原生数电票 XML/OFD + 离线 OCR | 人工按月收集整理，反馈滞后 | 逐张贴图易遗漏，难以跨月跟踪 | 需手工录入或按固定模板导入 |
| **三通道协同体验** | 微信随手拍、对话先预演、工作台一键出表 | 微信沟通为主，进度不透明 | 仅单一聊天框，缺账期/资金全景视图 | 偏向专业会计桌面操作，老板难直看 |
| **权限与纠错留痕** | 宿主审批 / 微信确认码，禁反结账仅冲销留痕 | 线下口头确认，追溯困难 | 无内置账务事务与防重机制 | 具备审计日志，但操作门槛较高 |
| **合规边界与定位** | 定位「企业自用财务整理助手」，可导出会计复核包 | 具备执业代账与代理报税资质 | 仅适合通用问答与草稿参考 | 适合专职会计日常核算与报税对接 |

---

<a id="docs"></a>
## 文档索引、仓库结构与许可

| 文档 | 说明 |
| :--- | :--- |
| [插件 36 工具与实现说明](packages/dsh-qianlai/README.zh.md) | `moneycome_*` 工具清单、人设安全边界、扫码建档与离线 OCR 细节 |
| [分发、发布与账本备份方案](docs/deployment-and-backup.zh.md) | 本机数据目录布局、WAL 一致性备份/恢复与后续分发路线 |
| [发布检查清单](docs/releasing.md) · [路线图](ROADMAP.md) | 正式发布前置门禁、发布顺序与阶段里程碑 |
| [变更日志](CHANGELOG.md) · [业务回归记录](docs/validation/business-regression.zh.md) | 历次功能演进与 L1–L6 实测验证结果 |
| [贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [行为规范](CODE_OF_CONDUCT.md) | 提 PR 流程、私密漏洞报告渠道与社区准则 |

<details>
<summary><strong>展开查看仓库目录结构</strong></summary>

```text
dsh-qianlai/
├── packages/
│   ├── dsh-qianlai/          # DSH 插件主体：36 个工具 (src/)、V1.1 客户端 (client/)、微信通道、品牌与立绘资产
│   └── fintax-core/          # 零 DSH 依赖财税领域核（记账引擎、结账检查、发票自洽、消息双端渲染）
├── scripts/                  # 本地打包消费者自检、WAL 安全备份/恢复、脱敏自检 doctor、开源卫生守门 verify-release
├── docs/                     # 备份与发布规划、验证记录、历史迁移清单与 README 脱敏视觉资产 (docs/assets/)
├── .github/                  # Issue 表单、PR 模板、标签与 CODEOWNERS
├── README.md / README_EN.md  # 中英同构项目首页
└── LICENSE / NOTICE / THIRD_PARTY_NOTICES.md
```

</details>

本项目由 **qianlai-ai** 社区维护，与 DeepSeek 官方无隶属或背书关系。源码与文档采用 [Apache-2.0](LICENSE) 协议开源；角色「张姐」形象素材保留独立版权（仅限随本插件展示），详见 [NOTICE](NOTICE)、[第三方许可与素材声明](THIRD_PARTY_NOTICES.md) 及 [张姐形象版权声明](packages/dsh-qianlai/assets/zhangjie/NOTICE.md)。
