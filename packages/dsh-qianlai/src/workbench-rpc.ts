import { dismissOnboardingBrief } from './onboarding-brief.js'
import {
  completeOnboardingPracticeTask,
  dismissOnboardingPracticeGuide,
  isPracticeTaskId,
  skipOnboardingSankeyStep,
} from './onboarding-practice.js'
import { inspectZhangjie, type OnboardingHostServices, type OnboardingSessions } from './onboarding-rpc.js'
import type { LoadedPack } from './pack.js'
import { PERIOD_KEY, refuse } from './period.js'
import { isReportKind, MAX_REPORT_BYTES } from './report-export.js'
import type { SankeyTrialItem } from './sankey-trial.js'
import { extractSankeyTrial } from './sankey-trial-extract.js'
import type { BookStore } from './store.js'
import { isIntroductionSession, isWechatSession, type RpcConnection } from './wechat/control.js'
import { readWorkBriefing, type WorkBriefingScope } from './work-briefing.js'
import { readWorkbench } from './workbench.js'

const METHOD = 'qianlai/workbench'
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function registerWorkbench(
  connection: RpcConnection,
  store: BookStore,
  pack: LoadedPack,
  sessions?: OnboardingSessions,
  now: () => Date = () => new Date(),
  services: () => OnboardingHostServices = () => ({}),
) {
  return connection.fetch.register({
    path: '/api/qianlai/workbench',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      let envelope: Record<string, unknown>
      try { envelope = record(await request.json()) } catch { return new Response('Invalid request', { status: 400 }) }
      if (envelope.type !== 'client-request' || envelope.method !== METHOD ||
        typeof envelope.rpcId !== 'string' || envelope.rpcId.length > 128) {
        return new Response('Invalid request', { status: 400 })
      }
      const reply = (value: unknown) => Response.json(
        { type: 'server-response', rpcId: envelope.rpcId, result: { ok: true, value } },
        { headers: { 'Cache-Control': 'no-store' } },
      )
      const payload = record(envelope.payload)
      const sessionId = payload.sessionId
      if (typeof sessionId !== 'string' || isWechatSession(sessionId) || isIntroductionSession(sessionId)) {
        return reply(refuse('WORKBENCH_SESSION_INVALID', '请在桌面或网页的钱来张姐对话中使用工作台。'))
      }
      const session = await inspectZhangjie(sessions, sessionId, request.signal)
      if (!session || request.signal.aborted) {
        return reply(refuse('WORKBENCH_SESSION_INVALID', '请在钱来张姐对话中使用工作台。'))
      }
      const action = typeof payload.action === 'string' ? payload.action : 'snapshot'
      if (action === 'download-report') {
        const { id, kind, periodKey } = payload
        if (typeof id !== 'string' || !UUID.test(id) || !isReportKind(kind) ||
          typeof periodKey !== 'string' || !PERIOD_KEY.test(periodKey)) {
          return reply(refuse('REPORT_REQUEST_INVALID', '请选择有效的报表版本下载。'))
        }
        const artifact = store.readTransaction(() => store.reportArtifact(id))
        if (!artifact || artifact.kind !== kind || artifact.periodKey !== periodKey || artifact.content.byteLength > MAX_REPORT_BYTES) {
          return reply(refuse('REPORT_FILE_UNAVAILABLE', '这份报表文件暂时无法打开，请刷新后重试。'))
        }
        return reply({ accepted: true, fileName: artifact.fileName, base64: Buffer.from(artifact.content).toString('base64') })
      }
      if (action === 'dismiss-brief') {
        return reply(dismissOnboardingBrief(store, now()))
      }
      if (action === 'practice-complete') {
        if (!isPracticeTaskId(payload.taskId)) {
          return reply(refuse('PRACTICE_TASK_INVALID', '无效的新手演练项目。'))
        }
        const reqPeriod = typeof payload.periodKey === 'string' && PERIOD_KEY.test(payload.periodKey) ? payload.periodKey : undefined
        return reply(completeOnboardingPracticeTask(store, payload.taskId, now(), {
          ...(reqPeriod ? { activePeriod: reqPeriod } : {}),
          pack,
        }))
      }
      if (action === 'practice-skip-sankey') {
        const reqPeriod = typeof payload.periodKey === 'string' && PERIOD_KEY.test(payload.periodKey) ? payload.periodKey : undefined
        return reply(skipOnboardingSankeyStep(store, now(), {
          ...(reqPeriod ? { activePeriod: reqPeriod } : {}),
          pack,
        }))
      }
      if (action === 'practice-dismiss-guide') {
        const reqPeriod = typeof payload.periodKey === 'string' && PERIOD_KEY.test(payload.periodKey) ? payload.periodKey : undefined
        return reply(dismissOnboardingPracticeGuide(store, now(), {
          ...(reqPeriod ? { activePeriod: reqPeriod } : {}),
          pack,
        }))
      }
      if (action === 'briefing') {
        const scope: WorkBriefingScope = payload.scope === 'week' ? 'week' : 'month'
        const reqPeriod = typeof payload.periodKey === 'string' && PERIOD_KEY.test(payload.periodKey) ? payload.periodKey : undefined
        return reply(readWorkBriefing(store, pack, { scope, ...(reqPeriod ? { periodKey: reqPeriod } : {}) }, now()))
      }
      if (action === 'sankey-trial') {
        const rawFile = payload.file && typeof payload.file === 'object' && !Array.isArray(payload.file)
          ? record(payload.file)
          : undefined
        const file = rawFile && typeof rawFile.base64 === 'string'
          ? {
              name: typeof rawFile.name === 'string' ? rawFile.name : '上传材料',
              ...(typeof rawFile.mimeType === 'string' ? { mimeType: rawFile.mimeType } : {}),
              base64: rawFile.base64,
            }
          : undefined
        const existingItems = Array.isArray(payload.existingItems)
          ? (payload.existingItems as SankeyTrialItem[])
          : undefined
        const hostServices = services()
        let route
        try { route = hostServices.agentDefaultModel?.currentSelection() } catch { route = undefined }
        return reply(await extractSankeyTrial(
          {
            sessionId,
            ...(typeof payload.prose === 'string' ? { prose: payload.prose } : {}),
            ...(existingItems ? { existingItems } : {}),
            ...(file ? { file } : {}),
          },
          route,
          hostServices,
          request.signal,
        ))
      }
      if (action !== 'snapshot') {
        return reply(refuse('WORKBENCH_ACTION_INVALID', '不支持的工作台请求。'))
      }
      const periodKey = typeof payload.periodKey === 'string' && PERIOD_KEY.test(payload.periodKey) ? payload.periodKey : undefined
      return reply(readWorkbench(store, pack, now(), periodKey))
    },
  })
}
