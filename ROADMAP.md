# 路线图 / Roadmap

| 阶段 / Stage | 范围 / Scope | 状态 / Status |
| --- | --- | --- |
| 仓库基础 / Repository foundation | 旗舰双语 README、第三方许可与素材声明、Issue / PR 流程、支持与安全渠道、自动化开源发布卫生检查（`pnpm verify:release`） | 已完成 / Complete |
| 核心账务与工作台能力 / Core ledger & Zhangjie Workbench | 36 个账税工具、品牌 V1.1 视觉与建档后居中「向上汇报」弹层、张姐工作台（5 个子页 + 顶栏/底栏联动）、数电票 XML/OFD 与本地离线 OCR、个人垫付台账、7 类余额引用规则、工资社保与月度报表 XLSX | 已入主干源码 / In `main` (source) |
| 多平台运行、存储与数据安全 / Multi-platform, storage & ops | Windows 与 macOS（Apple Silicon + Intel）实测验证、外置大文件 BLOB 存储、WAL 一致性 CLI 备份/恢复（`pnpm backup:book`）与脱敏自检（`pnpm doctor:book`） | 已入主干源码 / In `main` (source) |
| 体验打磨与专业口径签核 / Polish & domain sign-off | 凭证编辑/纠错体验、更多票据模板与容错、会计实务口径正式签核、真实微信与税务扫码账号验收 | 持续推进中 / In progress |
| 首个正式 npm / GitHub Release / First validated release | `@moneycome/fintax-core` → `dsh-qianlai` 正式发布、干净环境回读校验、版本说明与兼容矩阵 | 未发布 / Not released |
| 非技术用户零门槛分发与 UI 备份 / Zero-barrier install & UI backup | DSH 插件市场一键启用 / Windows & macOS 签名安装引导器、工作台内置一键备份与月结前自动快照（见 [分发、发布与账本备份方案](docs/deployment-and-backup.zh.md)） | 规划中 / Planned |

候选功能由真实反馈与源码状态决定，不承诺具体发布日期。
`good first issue` 必须有明确目标、修改位置、验收方式和可联系维护者。
源码落地、运行验证、专业口径签核与 npm / Release / 一键安装包分发分别独立验收。

---

Future directions depend on real user feedback and the current source baseline, without promised dates. Starter tasks need a clear goal, code location, acceptance criteria, and maintainer. Source integration, runtime verification, professional accounting sign-off, and package/installer releases are tracked as separate milestones. See [docs/deployment-and-backup.zh.md](docs/deployment-and-backup.zh.md) for the release and backup plan.
