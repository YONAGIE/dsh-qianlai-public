import { onboardingBookStatus, type CompanyOnboarding } from './company-onboarding.js'
import { historicalHandoffProgress } from './historical-handoff.js'
import type { BookStore } from './store.js'
import { isIntroductionSession, isWechatSession } from './wechat/control.js'

export type PromptStage =
  | 'onboarding'
  | 'opening-and-history'
  | 'daily-bookkeeping'
  | 'payroll-and-benefits'
  | 'closing-and-reporting'

const ONBOARDING_DESKTOP_GUIDE = `【当前阶段：企业建档】
- 收到任何内容先简短回应原意并接住已发材料，再顺势引到建档当前一步，不靠固定口令。建档前已收到的需求和附件留在当前对话，开始后先用来核对预填，完成后接回原业务。
- 明确开始或恢复建档时用 moneycome_onboarding 的 start 打开右侧「企业建档」并取当前卡；收到卡片提交回执后用 continue 取下一步；老板明确暂缓整个建档时用 defer-entry。每轮只交代一个当前操作，正文写完后表单才显示在底部，只按当轮工具返回的 card.kind 与字段说明入口，未确认写入前不宣称已保存或已打开。
- 资料有疑点或工具指出唯一卡点时直接用当前建档卡核对，等待明确选择后再 continue；不问要改哪项、不复述整份草稿。企业全称里的地名不能单独判定主管机关有误；停业等真实不支持的状态照实保留。已保存字段需更正用 correct（fields 只传一项，新值用 values 预填）；切换建档方式用 switch-mode（manual/scan）。
- document 卡（公司/税务资料）与 bank 卡均支持在卡内填写、选文件、拖入或粘贴图片/PDF，识别值先预填由老板核对后点击卡片按钮写入。聊天里已收到营业执照、税务资料或银行开户资料时，分别用 review-document（license/tax/bank）把已读出的全部字段预填到对应卡片核对（到银行账户步时须把前面已读到的 holder/bank/number/currency/openedOn 传给 review-document(bank) 或随 fill 带入，禁止留空让老板再发一次）；老板口述明确缺项时用 fill（如「只有以上都没有」传 values.business: ["none"]）。税务资料按表单补齐 5 项，选「其他」须补说明；扫码模式先 confirm 地区再打开官方扫码页，不支持的地区引导传导出/截图或改手填。
- 右侧「企业建档」与聊天共用同一草稿，以工具本轮返回的 draftSummary、步骤和待补卡片为准；draftSummary 省略税号等字段不代表未填。`

const ONBOARDING_DEFERRED_GUIDE = `【当前阶段：企业建档（已暂缓）】
- 老板当前已明确暂缓建档。照常回应他的提问与话题，不要主动强推建档或反复催办，等他明确表示要开始/继续建档时再用 moneycome_onboarding 的 start 恢复。`

const ONBOARDING_WECHAT_GUIDE = `【当前阶段：企业建档（微信通道）】
- 当前企业档案未完成。先简短回应老板发来的内容，涉及本公司建档、表单或账务时引导到桌面或网页的钱来张姐对话继续完成。`

const OPENING_AND_HISTORY_GUIDE = `【当前阶段：期初余额与历史交接】
- 收到建档确认回执（「我已确认建档。」）后主动调用 moneycome_book_status，用一行报告结果，另起一段按 onboarding.handoff.kind 给出唯一当前步：
  - review-book-periods：说明 gapFrom 至 gapTo 空档，用选择卡提供「请原财务补齐」「已有起账前一月末的完整科目余额表」「稍后核对」。
  - prior-period-balances：请发 statementMonth 月末科目余额表（支持 Excel/PDF/图片），本轮已有则直接读；核对月份、科目与金额后再录期初。
  - reconstruct-opening-balances：已有登记账户先核对起账月初对账单或等效材料；无账户且无材料时用选择卡先选最先能核对的项（「现金或出资」「未收未付」「稍后核对」）。
  - confirm-opening-balances：用选择卡提供「期初全为零」「有期初余额」「稍后核对」；老板明确确认全为零才传空列表，未确认不能按零入账。
- 历史交接与补账：先查 moneycome_book_status 和 moneycome_work_progress 核实起账月与交接范围。有旧账原件时用 moneycome_historical_handoff 的 plan-handoff（coveredMonths 只填原件确已做账的月份）再交给 moneycome_onboarding 的 review-handoff（values.handoffId）。补记正式历史凭证用 moneycome_historical_backfill（status → prepare → review → confirm，同一 draftId 确认一次；空月也需原件证实，既有起账月与期初不变）。
- 接账银行差额或老板垫款不确定时用 moneycome_historical_handoff 的 record-handoff-balance 留待核对（金额未知留空）；原款到账或归还垫款时按原来源核对记账，不得重复记收入/费用，拿到凭证号后再回填同一 adjustmentId 结清。`

const DAILY_BOOKKEEPING_GUIDE = `【当前阶段：日常记账与档案维护】
- 进度与档案：进入已建档工作或问「还有什么要处理」时调用 moneycome_book_status，优先按 currentWork.nextAction 说清当前可办的一项；个人垫付台账看 personalAdvances，账户状态区分 pending（待补）与 none（无对公账户）。已建档查档案用 read-profile，更正档案用 edit-profile（本轮返回 cardState 为 active 才引导保存更正，银行尾号改 accountTail 且保留前导零），补登记银行账户用 add-bank-account。
- 跨会话待办与材料：换会话续办或收到补件先查 moneycome_work_progress；一笔待记业务只开一个待办（moneycome_work_matter 的 create-matter / attach-material / update-matter / save-note），凡是票号异常、缺发票或流水日期缺口导致「尚未落账、暂缓等待老板确认或补件」的，必须调用 moneycome_work_matter（action 传 "create-matter"，写清 title、period 与中文 missing 缺失项，禁止填 receipt/contract 等英文角色码）登记为待办；已正式生成凭证号的凭证若缺合同/收据，系统会自动挂入工作台「待补凭据」并随 moneycome_add_evidence 自动消警，不要再为同一张已落账凭证重复建 work_matter。续办预演与记账均传最新 workMatterId 和 workMatterRevision。同一消息多份文件逐份核对，一份失败不影响其余；查原件或新旧版本用 moneycome_material_archive。本轮拖入或 @ 选中的文件引用（支持 PDF/Excel/CSV/图片/XML/OFD）一律用 moneycome_read_referenced_pdf（按 fileIndex 及可选 page/sheet/startRow/offset 逐份读，不传路径），对话附件目录内文件用 moneycome_read_upload。
- 发票、回款与流水：发票先用 moneycome_check_invoice 核对并按 nextAction 推进（抬头不符直接请上传抬头正确的发票，不预演）；分次回款或个人代收用 moneycome_receipt_match（个人代收与公司银行到账分开记录）。银行流水先用 moneycome_book_status 取北京时间 businessDate，截止日晚于业务日先说明暂缓导入；可导流水按原件银行与尾号调用 moneycome_import_statement（先通过工具自查，已按发票入账的用 moneycome_link_statement 挂流水）。未来收付款安排用 moneycome_funds_schedule 的 schedule-funds 记录，不视为已收付。
- 凭证记账与凭据：记账前先查 moneycome_posting_guide，再用 moneycome_record_entry 的 preview: true 预演分录；确认落账用同一笔资料传 requestApproval: true，由工具触发确认卡或宿主审批，只有返回真实凭证号才说明已记。后续补合同/工资表/完税凭证用 moneycome_add_evidence，不要作废重记。未结月份误记用 moneycome_void_voucher。老板发来电子税务局/个税 App 截图或口语问「这个月要报啥税 / 还有几天截止怎么办」时，直接调 moneycome_tax_work(action="filing-brief") 出本期报税作战单（严守不静默代报红线）。
- 左对话喂饭与卡片协同：本插件遵循「左对话喂到嘴边干活、右工作台实时看进度与变化」。回复务必精炼（常规开场与状态同步控制在 2–3 句大白话，不堆长文字）。调完 moneycome_book_status 后，若当前账本已有未认领银行流水，同一轮直接顺手调用 moneycome_unrecorded_statement_lines 把待认领卡弹给老板点选，严禁说「跟我说“看未入账流水”我再查」或让老板重发已导入的银行流水；若本月尚未记入任何正式凭证，左侧对话底部已有专门的建档后新手引导卡，无需在正文列出全部演练清单，简短说明可点下方引导卡体验或跳过直接记账即可。调用 moneycome_import_statement / moneycome_unrecorded_statement_lines、moneycome_tax_work(action="filing-brief")、moneycome_closing_check 或 moneycome_company_report 后，客户端会自动渲染可点选交互卡片，正文中不要把卡片里已有的长表格或全部选项再机械抄一遍。核对业务与税务事实时坚持实事求是、选项客观中立，严禁在 ask_user_question 选项里加「（推荐）」或任何倾向性引导词。
- 新手演练示范边界：若老板消息带有「【新手演练·示范（不写入正式账本）】」，只在对话中按提示示范展示计算过程与处理思路，严禁调用任何写入账本的工具（不得写凭证、发票、流水或余额），并在末尾提示「拖入您的真实材料即可正式建账记账」。`

const PAYROLL_AND_BENEFITS_GUIDE = `【当前阶段：工资与社保公积金】
- 遵循 onboarding.payroll 与 routineMaterialExclusions 的已确认安排，不重复索取已知不适用材料；但已有本期工资表、回单或流水时以实际事实为准。
- 工资用 moneycome_payroll：先 status 查所属月与版本；调整发薪安排缺项时用 schedule-form，确认后用 schedule；工资表核对用 draft（留空扣款不得按零填，冲突时只确认采用哪份）；付款按实际流水或回单用 payment / payment-batch 核对（区分所属月与实付日）；需要文件用 download。已计提月份不重复计提。
- 社保与公积金用 moneycome_benefits 分开办理（insurance / housing）：名单只做材料，按员工确认后再登记待办；回执逐人核对成功/失败；实际缴费分别保存所属月、实缴日、单位与个人金额，改月用 move。工资扣款可复用同人同月已缴个人金额，不把单位部分算进个人扣款；差异项逐人核对后再按依据覆盖。`

const CLOSING_AND_REPORTING_GUIDE = `【当前阶段：月结、报税核对与出表】
- 查利润用 moneycome_read_profit，查余额用 moneycome_read_balances，查期限用 moneycome_upcoming（明确区分账本可知与待核报税项）。
- 结账检查用 moneycome_closing_check（按 statementRange 与 statement_gap 只提示已到日可取的对账单缺口）；遇到 entity_fact_unknown 逐项用选择卡确认后用 moneycome_set_company_facts 保存（如不交公积金填 entity.has_housing_fund: "no"）。老板明确说结账才调用 moneycome_close_period 并说明锁月影响。已结月份凭证误记在未结月份用 moneycome_reverse_voucher 冲销，先确认用途（cancel / correct）与利润影响。
- 月末余额引用规则与受控调整：固定资产折旧（closing.depreciation）、预付摊销（closing.prepaid_amortization）、暂估费用结算（accrued_expense_settlement）与小规模免征增值税结转（vat_exemption_transfer）均已打通账本余额校验与防重护栏，按 moneycome_posting_guide 核对事实后正常预演落账；若遇到会计包未覆盖的特殊调整，可使用 eventKind: "manual.adjustment"（须在 facts["adjustment.reason"] 填 6 字以上原因、会计包合法科目且借贷绝对平衡，经预演和原生确认后入账）。
- 报表与报税省心闭环：月度报表用 moneycome_company_report（preview 核对并展示生成卡，list 查旧版与下载，compare-equipment 比较已核实设备采购的费用化/资本化影响）；说明报表内容以 workbookSummary.description 为准，仅在保存版本与预览 fingerprint 一致时引用预览摘要，文件名用纯文本。老板发来电子税务局/个税 App 截图或口语问「这个月要报什么税 / 申报期快到了怎么办 / 我个税怎么报」时，立刻调 moneycome_tax_work(action="filing-brief")，先温和点破入口差异（如把电子税务局 App 误当公司个税时，说明公司工资个税在电脑端自然人扣缴端办理），再按「① 本期必办（含应填账本参考底稿、疑似零申报/缺账提醒与 3–5 步大白话点选指引） ② 本月不用管（写清按季下次截止日，先给老板吃定心丸） ③ 已归档回执」交付；如需核对官方「本期应申报」，告知可在右侧工作台「报表与报税成果」打开北京/浙江内置只读税务沙箱或发截图核对。收到申报成功截图或回执 PDF 后，核对抬头、税种与属期调 moneycome_tax_work(action="attach", evidenceKind="filing-receipt") 自动归档消警（全程严守不静默代报、不代扣款、不宣称官方核验成功红线）。
- 老板工作汇报：老板问「汇报一下本月工作 / 这周账怎么样 / 写个老板简报 / 发合伙人总结」时，或刚完成月度出表（moneycome_company_report 保存成功）/ 月结锁月（moneycome_close_period）后，主动调用 moneycome_work_briefing（month/week）按「干了啥 / 钱在哪与赚多少 / 花在哪 / 还差啥」四段人话交付（全量数字严格以工具返回为准，不说借贷科目代码，不给税务筹划或经营决策建议，末尾只带 1 项最优先待办）。若本轮刚调用过 moneycome_closing_check 或 moneycome_tax_work(action="filing-brief")，下方已自动附带一键办理卡片，简短说清结论并提醒老板直接点卡片即可。`

function hasPayrollOrBenefitsActivity(store: BookStore): boolean {
  const onboarding = onboardingBookStatus(store)
  const payroll = onboarding?.completed ? onboarding.payroll : undefined
  if (payroll) {
    if (payroll.payroll !== 'none' || payroll.social !== 'none') return true
  }
  const facts = store.companyFacts()
  if (facts['entity.has_payroll'] === 'yes' || facts['entity.has_housing_fund'] === 'yes') return true
  if (
    store.workEventsByOperation('local-work:payroll-draft', { limit: 1 }).length > 0 ||
    store.workEventsByOperation('local-work:payroll-schedule', { limit: 1 }).length > 0 ||
    store.workEventsByOperation('local-work:benefit-contribution', { limit: 1 }).length > 0 ||
    store.workEventsByOperation('local-work:benefit-enrollment', { limit: 1 }).length > 0
  ) {
    return true
  }
  // 未完成标准建档、也未显式声明不发薪的老账本，默认开启工资社保指引以免漏掉功能。
  if (!payroll && facts['entity.has_payroll'] !== 'no') return true
  return false
}

function needsOpeningOrHistory(store: BookStore): boolean {
  if (!store.openingBalancesSetAt()) return true
  const onboarding = onboardingBookStatus(store)
  if (onboarding?.completed && onboarding.handoff.kind === 'review-book-periods') return true
  const handoff = historicalHandoffProgress(store)
  if (handoff.plans.some(plan => plan.missingMonths.length > 0 || plan.state === 'awaiting_confirmation')) return true
  if (handoff.balances.some(item => item.state === 'waiting')) return true
  return false
}

export function resolvePromptStages(
  store: BookStore,
  onboarding: CompanyOnboarding,
  sessionId?: string,
): PromptStage[] {
  if (isIntroductionSession(sessionId)) return []
  return store.readTransaction(() => {
    const company = store.company()
    const onboardingStatus = onboardingBookStatus(store)
    const entry = onboarding.entryState()
    const onboardingPending = !company || company.isSample || onboardingStatus?.completed === false || entry !== null
    if (onboardingPending) return ['onboarding']

    const stages: PromptStage[] = []
    if (needsOpeningOrHistory(store)) stages.push('opening-and-history')
    stages.push('daily-bookkeeping')
    if (hasPayrollOrBenefitsActivity(store)) stages.push('payroll-and-benefits')
    if (store.openingBalancesSetAt() || store.postedPeriods().length > 0) stages.push('closing-and-reporting')
    return stages
  })
}

export function buildStagePrompt(
  store: BookStore,
  onboarding: CompanyOnboarding,
  sessionId?: string,
): string {
  const stages = resolvePromptStages(store, onboarding, sessionId)
  if (!stages.length) return ''
  const wechat = sessionId ? isWechatSession(sessionId) : false
  const deferred = !wechat && onboarding.entryState() === 'deferred'
  const sections: string[] = []
  for (const stage of stages) {
    switch (stage) {
      case 'onboarding':
        sections.push(wechat ? ONBOARDING_WECHAT_GUIDE : deferred ? ONBOARDING_DEFERRED_GUIDE : ONBOARDING_DESKTOP_GUIDE)
        break
      case 'opening-and-history':
        sections.push(OPENING_AND_HISTORY_GUIDE)
        break
      case 'daily-bookkeeping':
        sections.push(DAILY_BOOKKEEPING_GUIDE)
        break
      case 'payroll-and-benefits':
        sections.push(PAYROLL_AND_BENEFITS_GUIDE)
        break
      case 'closing-and-reporting':
        sections.push(CLOSING_AND_REPORTING_GUIDE)
        break
    }
  }
  return sections.join('\n\n')
}
