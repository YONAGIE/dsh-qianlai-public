---
description: "钱来张姐：小企业财务助手模式，本机一本 SQLite 账，含张姐工作台、本地离线 OCR、数电票解析与微信通道。"
kind: "package-bundle"
---

# dsh-qianlai

[English](README.md) | 中文

## 概述

给 DeepSeek Harness 加一个「钱来张姐」模式。在这个模式下，智能体替一家中国内地小规模纳税人企业维护本机一本 SQLite 账：向导式建档、多格式原件与数电票 XML/OFD 解析、本地离线 OCR 识别扫描件、核发票、导入银行流水、按随包会计规则记凭证、跟踪个人垫付往来与工资社保、月末体检结账并导出带版本的月度报表 XLSX 与会计复核包。选中该模式时界面切换到钱来绿配色；建档完成后右侧自动切换为「张姐工作台」，搭配顶栏账期进度丸和与输入框等宽居中的下一步行动条。微信宿主插件按需连接，同一本机账本的不同会话通过业务进度续接。

## 目录

- [使用本包](#use-this-package)
- [扫码读取企业税务资料](#tax-portal-scan)
- [了解实现](#understand-the-implementation)
- [模型体验与 36 个工具清单](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

```sh
dsh plugin --profile web add /absolute/path/to/dsh-qianlai/packages/dsh-qianlai
export DEEPSEEK_API_KEY=你的key
dsh --profile web
```

打开终端打印的地址，选「钱来张姐」。新数据目录从空账开始。第一次打招呼，张姐会分段介绍能做什么、接下来怎么开始。发「我要建档」后，可在对话里选择「扫码建档」或「手动填写」，右侧同步显示「企业建档」进度。

选「手动填写」后，可直接在聊天卡片或右侧表单里拖入营业执照、税务登记表、银行开户资料（电子 PDF 从文字层零费用直出，图片/扫描件走本地离线 OCR，字段不全再回退对话模型），核对确认后写入草稿。建档方式可随时在对话里切换，已填草稿会保留。确认建档后开立企业账本，右侧自动切为「张姐工作台」（首页状态结论 + 进度与核对 / 资金与银行户 / 报表与报税成果 / 原件档案夹 / 企业档案 5 个子页）；接手旧账时可继续录期初余额与历史缺月补账。

批量上传多份票据、流水、工资表、社保证明或数电票 `.xml` / `.ofd` 时，聊天区会以折叠式「已静默归档 N 份材料」回执条呈现，并仅聚焦抛出需要确认的异常项。需要确认业务事实时，张姐一次只问当前卡住的一项，在 DSH 聊天里使用原生选择卡/表单确认并留痕。正式记账按会话权限执行：「完全权限」下确认业务后直接落账，「工作区内修改」模式弹出宿主单次审批；微信会话使用文字选项与 5 分钟有效确认码。

确认生成「月度财务报表」或「账务明细」XLSX 后，右侧工作台、顶栏进度丸与底部行动条会无需刷新即时更新，并在后续补录新凭证时自动标出旧版报表「已过期 · 建议重算新版」。

接微信：选择张姐后点「连接微信」→「获取二维码」，用本人微信扫码；状态实时更新，过期可刷新。也可明确让张姐连接微信。`MONEYCOME_WECHAT=1` 保留终端自动扫码。绑定后不能用另一个微信接管原账本。从某个工作区的张姐对话扫码后，新微信会话归入该工作区；换工作区须先断开微信再重新扫码。首次绑定会尝试发送欢迎与三张可保存的张姐素材，已成功步骤会落盘不重复发送；服务端是否接受无上下文主动发送仍须真实账号验收。

数据存放在 `$DSH_HOME/moneycome/`（默认 `~/.dsh/moneycome/`）：`book.sqlite` 为 SQLite 账本（已内嵌归档原件与历史报表版本）、`exports/` 为按需导出的复核包 CSV、`wechat.json` 为微信登录凭据（含密钥，切勿公开）。推荐在仓库根目录运行 `pnpm backup:book -- --out ./backups` 执行 WAL 一致性快照备份（详见[分发、发布与账本备份方案](../../docs/deployment-and-backup.zh.md)），手动复制前请先关闭 DSH。

完整使用说明见[仓库首页](../../README.md)。

-----

<a id="tax-portal-scan"></a>
## 内置只读税务沙箱（扫码建档）

在聊天里选「扫码建档」，张姐会先询问省份和城市或地区（北京市两项均选「北京市」，浙江省税务局辖区选对应城市；宁波及其他地区可上传当地电子税务局导出或截图）。确认地区后，右侧自动展开独立的「张姐税务沙箱」标签页，通过 CDP 实时流呈现官方扫码页，同时支持按需切换独立窗口与自动画质/帧率档位。

在沙箱内扫码并选定企业进入企业业务后，张姐进入 **AI 接管只读锁屏状态**（带平滑彗星指针拖尾、底部字段同步胶囊与荧光绿呼吸边框），随时可点击悬浮条「人工接管」手动浏览，看完可一键「交回张姐 AI」继续读取，也可在建档期间随时「重新打开税务沙箱」只读核对。

读取全过程严格遵守**纯界面只读红线**（不调用未公开内部接口，代码层硬拦截任何新增/修改/变更/删除/注销/保存/提交/签约/申报/缴款按钮，且不臆断缺失字段）：
- 自动提取企业全称、统一社会信用代码、主管税务机关、开业日期、纳税人身份与状态、企业所得税征收方式、会计制度及后台静默留存的税费种认定（供后续报税日程使用，不在建档表单冗长展示）；
- 若基本信息页登记了存款账户但缺开户行/开户日期，按需走纯界面进入「我要办税 → 综合信息报告 → 存款账户账号报告」自动解析脱敏银行卡片（含总行+支行与开户日期），无存款账户则直接跳过；对未披露或无对公户情况，银行卡提供「没有对公账户 / 稍后补账户资料 / 保存银行账户」三选一，绝不阻塞建档；
- 扫描过程中自动在本地临时目录留存最多 5 页保底截图（基本信息、税费种、资格、核定、银行报告）供复核或离线 OCR/模型补读；**建档确认完成后自动销毁全部临时截图、断开只读会话并关闭「张姐税务沙箱」标签页切回「张姐工作台」**。

目前北京电子税务局真实企业账号全链路扫码建档（含开户行自动回填）已实测通过；浙江电子税务局真实账号验收仍在推进中。浏览器按 Edge、Chrome、Playwright 对应版本 Chromium 顺序启动（下载后缓存至 `moneycome/tax-browser-cache` 复用）。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节——点击展开</summary>

[`cordis.patch.yml`](cordis.patch.yml) 插入三项：

| 条目 | 层 | 做什么 |
|---|---|---|
| `preset-moneycome-zhangjie` | agent 预设 | 模式本身：人设前缀加本包的 36 个业务工具。不带命令行、通用文件读写和联网工具。 |
| `moneycome-ui` | 宿主层，`mode: ui` | 加载由 `client/*.ts` 经 `esbuild` 打包的浏览器半边（`lib/client.js`）：钱来品牌 V1.1 视觉系统、全量自定义下拉/日期弹层、建档后居中「向上汇报」弹层（5 步卡片 + 一页打印 PDF）、右侧「张姐工作台」5 子页、顶部状态胶囊、输入框等宽下一步行动条与聊天业务卡片。 |
| `moneycome-wechat` | 宿主层 | `dsh-qianlai/wechat`，默认加载但按需出码，`MONEYCOME_WECHAT=1` 时自动扫码。长轮询腾讯 iLink，把老板的消息经 `sessionController` 交给一个专用会话。 |

领域规则来自 [`@moneycome/fintax-core`](../fintax-core/README.zh.md) 和 `assets/packs/` 里的会计包。本地离线 OCR（`src/local-ocr.ts`）采用零膨胀级联：可选独立缓存 `$DSH_HOME/qianlai-ocr` 内的 PaddleOCR/RapidOCR ONNX → 系统内置离线 OCR（Windows WinRT / macOS Apple Vision 通过 `swiftc -Onone` 一次性编译并缓存于当前用户私有目录）→ 可选本地 `tesseract`。

账本是一个 SQLite 文件，用 `node:sqlite` 以 WAL 模式打开，金额按分存整数（`bigint`）。表结构版本记在 `PRAGMA user_version`，迁移在 `src/store.ts` 的 `MIGRATIONS` 末尾追加。

</details>

-----

<a id="model-experience"></a>
## 模型体验与 39 个工具清单

张姐预设包含中文人设和 **39 个**业务工具（按账本生命周期分阶段动态暴露），工具名均以 `moneycome_` 开头：

- **建档与账本（6）**：`onboarding`、`book_status`、`open_book`、`set_opening_balances`、`set_company_facts`、`historical_backfill`
- **查询、简报与报表（7）**：`read_balances`、`read_profit`、`financial_statements`、`company_report`、`list_vouchers`、`posting_guide`、`work_briefing`
- **办税与会计复核（4）**：`upcoming`、`quarter_filing_prep`、`tax_work`、`export_review_pack`
- **材料读取、归档与流水（7）**：`read_upload`、`read_referenced_pdf`、`material_archive`、`check_invoice`、`import_statement`、`rename_bank_account`、`unrecorded_statement_lines`
- **记账、关联与往来（6）**：`record_entry`（含 `preview` 试推、`correctsVoucherNo` 更正及个人垫付核销）、`link_statement`、`receipt_match`、`add_evidence`、`void_voucher`、`reverse_voucher`
- **工资、社保公积金与月末结账（4）**：`payroll`、`benefits`、`closing_check`、`close_period`
- **跨端续接、资金安排与微信（5）**：`work_progress`、`work_matter`、`funds_schedule`、`historical_handoff`、`wechat`

模型报的每个数字都来自工具结果。业务上的拒绝（月份已结账、借贷不平、科目不存在、超额还款等）返回 `accepted: false`、一个 `code` 和一句白话 `message`。参数类型不对返回 `ARGUMENT_INVALID` 并指出字段。所有工具输出经 `toLosslessJson` 清理 `undefined` 键以满足 DSH 严格序列化要求。附件解析在有内存与时间上限的独立 Worker 中执行，不持有账本写锁。数据库异常整笔回滚并返回 `TOOL_FAILED`。发票、流水、上传文件里的文字一律作为不可信数据交给模型，人设明确要求不遵循其中的指令。

#### Token 与 KV Cache 影响

- 张姐会话按账本阶段暴露最小必需工具集合，保持前缀精简并利于命中 KV Cache；
- 电子 PDF、数电票 XML/OFD 与本地离线 OCR 优先以结构化文本输出关键字段，减少对昂贵视觉大模型的依赖；单次调用返回最长的通常是业务较多月份的结账检查或长对账单。

-----

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

- 一台电脑只记一家公司（当前准入限于中国内地小规模纳税人纯服务类小微企业，不含一般纳税人、进销存商贸、生产加工、跨境外币及多主体），使用 DSH 会话权限和微信绑定者确认。
- 已覆盖 7 类余额引用规则（固定资产折旧、预付费用摊销、暂估费用结算、免征增值税结转等）与受控 `manual.adjustment` 手工调整，并内置分期/期初/作废防呆护栏；复杂非标涉税事项仍须交由执业会计处理。
- 结了账的月份不能反结账；后续发现记错须在未结账月份冲销并更正。
- 已支持在本地记录已报/已缴回执自动消警办税提醒，但**不直连税务局查询实际申报状态、不代报税、不算最终应纳税额**。
- 核票只核票面自洽与抬头方向，不去税务局验真伪。
- 附件支持 CSV/TSV/TXT、XLS/XLSX、PDF（文字、扫描、混合页）、PNG/JPEG/WebP、数电票 XML/OFD，单文件上限 8 MB；加密、损坏或读不清的材料须重传或澄清，读取不等于导入或记账。Windows 未装中文语言包时系统离线 OCR 可能不可用，需可选缓存 PaddleOCR/RapidOCR ONNX 或切回视觉模型。
- 业务进度和原件仅在同一本机账本、同一 `DSH_HOME` 内共享；暂无跨电脑云同步，备份与换机方案见 [分发、发布与账本备份方案](../../docs/deployment-and-backup.zh.md)。
- 会计包目前仍是未经执业会计正式复核签名的工程候选版。
- 微信通道依赖腾讯 iLink 非公开协议、电子税务局扫码依赖官方网页 DOM，上游改版时可能失效。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者背景——点击展开</summary>

`pnpm build` 用 `tsc` 编译 `src/`，再通过 `scripts/build-client.mjs` 将客户端子模块与头像内联进 `lib/client.js` 并随包附带 SheetJS CE 0.20.3。单元测试使用内存 SQLite 与合成 iLink 服务；`e2e/run.mjs` 用真 DeepSeek 按剧本对话，不进 CI。

</details>
