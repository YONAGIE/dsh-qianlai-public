/**
 * 前后端共享 RPC 与客户端宿主类型契约。
 * 直接复用服务端导出的 `WorkbenchSnapshot`、`OnboardingView`、`FormField`、`ReportKind`、`MaterialTriage`，
 * 在编译期锁定字段名与状态枚举，消除手工拼接脚本造成的契约漂移。
 */
import type { OnboardingView } from '../src/company-onboarding.js'
import type { MaterialTriage } from '../src/material-triage.js'
import type { OnboardingBrief } from '../src/onboarding-brief.js'
import type {
  DailyPracticeTaskId,
  OnboardingPracticeState,
  PracticeTaskId,
} from '../src/onboarding-practice.js'
import type { FormField } from '../src/onboarding-fields.js'
import type { ReportKind } from '../src/report-export.js'
import type {
  OfficialFilingCheckItem,
  OfficialFilingCheckSnapshot,
  TaxFilingActionItem,
  TaxFilingBrief,
  TaxFilingDraftFigure,
  TaxFilingExemptItem,
  TaxFilingFiledItem,
  TaxFilingKind,
} from '../src/tax-filing-guide.js'
import type {
  BriefingBreakdownItem,
  BriefingCashCard,
  BriefingChecklistItem,
  BriefingRadarDimension,
  BriefingRiskDefenseItem,
  BriefingTaxSavingItem,
  RhythmCell,
  RhythmRow,
  RhythmTier,
  WorkBriefingAnnualRhythm,
  WorkBriefingAttentionItem,
  WorkBriefingDiagnostics,
  WorkBriefingExpenseItem,
  WorkBriefingResult,
  WorkBriefingScope,
} from '../src/work-briefing.js'
import type {
  WorkbenchAction,
  WorkbenchMenuKey,
  WorkbenchSnapshot,
  WorkbenchSubpage,
} from '../src/workbench.js'
import type {
  SankeyDrillItem,
  SankeyLinkData,
  SankeyNodeData,
  SankeyTone,
  WorkbenchSankeyModel,
} from '../src/workbench-sankey.js'
import type {
  SankeyTrialCategory,
  SankeyTrialDocumentClass,
  SankeyTrialDraft,
  SankeyTrialItem,
  SankeyTrialLevers,
  SankeyTrialParseResult,
} from '../src/sankey-trial.js'

export type {
  FormField,
  MaterialTriage,
  OfficialFilingCheckItem,
  OfficialFilingCheckSnapshot,
  OnboardingBrief,
  OnboardingPracticeState,
  OnboardingView,
  PracticeTaskId,
  DailyPracticeTaskId,
  ReportKind,
  SankeyDrillItem,
  SankeyLinkData,
  SankeyNodeData,
  SankeyTone,
  SankeyTrialCategory,
  SankeyTrialDocumentClass,
  SankeyTrialDraft,
  SankeyTrialItem,
  SankeyTrialLevers,
  SankeyTrialParseResult,
  TaxFilingActionItem,
  TaxFilingBrief,
  TaxFilingDraftFigure,
  TaxFilingExemptItem,
  TaxFilingFiledItem,
  TaxFilingKind,
  BriefingBreakdownItem,
  BriefingCashCard,
  BriefingChecklistItem,
  BriefingRadarDimension,
  BriefingRiskDefenseItem,
  BriefingTaxSavingItem,
  RhythmCell,
  RhythmRow,
  RhythmTier,
  WorkBriefingAnnualRhythm,
  WorkBriefingAttentionItem,
  WorkBriefingDiagnostics,
  WorkBriefingExpenseItem,
  WorkBriefingResult,
  WorkBriefingScope,
  WorkbenchAction,
  WorkbenchMenuKey,
  WorkbenchSankeyModel,
  WorkbenchSnapshot,
  WorkbenchSubpage,
}

export interface RpcRefusal {
  readonly accepted: false
  readonly code: string
  readonly message: string
  readonly details?: Record<string, unknown>
}

export type RpcResponse<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly message: string; readonly code?: string } }

export interface WorkbenchRpcSnapshotRequest {
  readonly sessionId: string
  readonly action?: 'snapshot'
  readonly periodKey?: string
}

export interface WorkbenchRpcDownloadRequest {
  readonly sessionId: string
  readonly action: 'download-report'
  readonly id: string
  readonly kind: ReportKind
  readonly periodKey: string
}

export interface WorkbenchRpcDismissBriefRequest {
  readonly sessionId: string
  readonly action: 'dismiss-brief'
}

export interface WorkbenchRpcPracticeCompleteRequest {
  readonly sessionId: string
  readonly action: 'practice-complete'
  readonly taskId: PracticeTaskId
  readonly periodKey?: string
}

export interface WorkbenchRpcPracticeSkipSankeyRequest {
  readonly sessionId: string
  readonly action: 'practice-skip-sankey'
  readonly periodKey?: string
}

export interface WorkbenchRpcPracticeDismissGuideRequest {
  readonly sessionId: string
  readonly action: 'practice-dismiss-guide'
  readonly periodKey?: string
}

export interface WorkbenchRpcBriefingRequest {
  readonly sessionId: string
  readonly action: 'briefing'
  readonly scope?: WorkBriefingScope
  readonly periodKey?: string
}

export interface WorkbenchRpcSankeyTrialRequest {
  readonly sessionId: string
  readonly action: 'sankey-trial'
  readonly prose?: string
  readonly existingItems?: readonly SankeyTrialItem[]
  readonly file?: {
    readonly name: string
    readonly mimeType?: string
    readonly base64: string
  }
}

export interface BinaryDownloadPayload {
  readonly accepted: true
  readonly fileName: string
  readonly base64: string
}

export interface RpcMethodMap {
  'qianlai/workbench': {
    request:
      | WorkbenchRpcSnapshotRequest
      | WorkbenchRpcDownloadRequest
      | WorkbenchRpcDismissBriefRequest
      | WorkbenchRpcPracticeCompleteRequest
      | WorkbenchRpcPracticeSkipSankeyRequest
      | WorkbenchRpcPracticeDismissGuideRequest
      | WorkbenchRpcBriefingRequest
      | WorkbenchRpcSankeyTrialRequest
    response:
      | WorkbenchSnapshot
      | BinaryDownloadPayload
      | WorkBriefingResult
      | ({ readonly accepted: true } & SankeyTrialParseResult)
      | { readonly accepted: true; readonly dismissedAt: string }
      | { readonly accepted: true; readonly taskId: PracticeTaskId; readonly practice: OnboardingPracticeState }
      | { readonly accepted: true; readonly practice: OnboardingPracticeState }
      | RpcRefusal
  }
  'qianlai/company-onboarding': {
    request: Record<string, unknown>
    response: OnboardingView | RpcRefusal | Record<string, unknown>
  }
  'qianlai/company-report': {
    request: Record<string, unknown>
    response: BinaryDownloadPayload | RpcRefusal | Record<string, unknown>
  }
  'qianlai/material-archive': {
    request: { readonly callId: string; readonly sessionId: string; readonly matterId: number; readonly materialId: number }
    response: BinaryDownloadPayload | RpcRefusal
  }
  'qianlai/wechat': {
    request: { readonly action: string; readonly sessionId?: string }
    response: Record<string, unknown>
  }
  'qianlai/tax-onboarding': {
    request: Record<string, unknown>
    response: Record<string, unknown>
  }
}

export interface ClientConnection {
  readonly rpc: {
    call<M extends keyof RpcMethodMap>(
      path: string,
      method: M,
      payload: RpcMethodMap[M]['request'],
      signal?: AbortSignal,
    ): Promise<RpcResponse<RpcMethodMap[M]['response']>>
    call(path: string, method: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<RpcResponse<unknown>>
  }
}

export interface ClientSessionEvent {
  readonly type: string
  readonly seq?: number
  readonly surfaceOp?: string
  readonly data?: {
    readonly name?: string
    readonly callId?: string
    readonly arguments?: string
    readonly turn?: number
    readonly reason?: { readonly kind?: string }
    readonly message?: {
      readonly isError?: boolean
      readonly source?: { readonly kind?: string; readonly callId?: string; readonly toolCallId?: string }
      readonly content?: readonly { readonly type?: string; readonly text?: string }[]
    }
  }
}

export interface ClientInjectScope {
  effect(fn: () => unknown, label?: string): void
  connection?: ClientConnection
  sessions?: {
    binding(sessionId: string): {
      eventSource?: {
        getSnapshot(): {
          revision: number
          change: { kind: string; entries: Array<{ event: ClientSessionEvent }> }
          entries: Array<{ event: ClientSessionEvent }>
        }
        subscribe(fn: () => void): () => void
      }
    } | undefined
    scope(sessionId: string): { get(name: string): { send(text: string): Promise<unknown>; input?: { pickFiles?: (sessionId: string) => void; canPickFiles?: (sessionId: string) => boolean } } | undefined } | undefined
  }
  theme?: { overrideTokens(id: string, tokens: Record<string, unknown>): () => void }
  sidebarRight?: {
    commandTarget(arg: null): { sessionId: string } | null
    isExpanded(): boolean
    active(): { id?: string; kind?: string } | null
    openTabs?: {
      getSnapshot(): ReadonlyArray<{ sessionId?: string; tabId?: string; id?: string; kind?: string }>
    }
    openTabFromTarget(tab: string, target: unknown): void
    close?: (tabId?: string) => void
    collapse?: () => void
  }
  sidebarRightTabs?: { register(tab: Record<string, unknown>): unknown }
  layout?: {
    panels?: {
      setRightbar?: (px: number) => void
    }
  }
  uiConversation?: {
    events: {
      register(def: Record<string, unknown>): unknown
      entries(): Array<{ kind?: string }>
    }
  }
  [key: string]: unknown
}

export interface ClientContext {
  inject(dependencies: readonly string[], callback: (scope: ClientInjectScope) => void): void
  readonly slots: {
    inject(name: string, callback: () => unknown): unknown
    register(descriptor: Record<string, unknown>, component: unknown): unknown
  }
}

export type JsxFn = (type: unknown, props: Record<string, unknown>, key?: string | number) => unknown

export type SankeyTrialLaunchRequest =
  | { readonly mode: 'sample' | 'input' | 'exit' | 'exit-sample'; readonly seq: number }
  | { readonly mode: 'draft'; readonly draft: SankeyTrialDraft; readonly seq: number }

export interface WorkbenchClientState {
  readonly loading: boolean
  readonly error: string
  readonly snapshot: WorkbenchSnapshot | null
  readonly periodKey?: string
  readonly subpage: WorkbenchSubpage
  readonly initialized: boolean
  readonly briefOpen: boolean
  readonly briefMode: 'steps' | 'onepage'
  readonly trialLaunch: SankeyTrialLaunchRequest | null
  readonly workingStatus: { readonly active: boolean; readonly label: string } | null
  readonly liveDelta: {
    readonly seq: number
    readonly summary: string
    readonly chips: readonly string[]
    readonly changedKeys: readonly string[]
    readonly updatedAt: number
  } | null
}

export interface WorkbenchClientApi {
  getState(sessionId: string): WorkbenchClientState
  subscribe(listener: (sessionId: string, entry: WorkbenchClientState) => void): () => void
  refresh(sessionId: string, periodKey?: string): Promise<WorkbenchSnapshot | null>
  setSubpage(sessionId: string, subpage: WorkbenchSubpage): void
  openSubpage(sessionId: string, subpage?: WorkbenchSubpage): void
  togglePanel(sessionId: string): boolean
  openBrief(sessionId: string, mode?: 'steps' | 'onepage'): void
  dismissBrief(sessionId: string): Promise<void>
  downloadReport(
    sessionId: string,
    item: { readonly id: string; readonly kind: ReportKind; readonly periodKey: string },
  ): Promise<BinaryDownloadPayload | RpcRefusal>
  fetchBriefing(
    sessionId: string,
    options?: { readonly scope?: 'month' | 'week'; readonly periodKey?: string },
  ): Promise<WorkBriefingResult | RpcRefusal>
  runSankeyTrial(sessionId: string, payload: Record<string, unknown>): Promise<unknown>
  openSankeyTrial(sessionId: string, mode?: 'sample' | 'input'): void
  launchSankeyTrialDraft(sessionId: string, draft: SankeyTrialDraft): void
  completePracticeTask(sessionId: string, taskId: PracticeTaskId): Promise<unknown>
  skipSankeyPracticeStep(sessionId: string): Promise<unknown>
  dismissPracticeGuide(sessionId: string): Promise<unknown>
  setWorkingStatus(sessionId: string, status: { readonly active: boolean; readonly label: string } | null): void
  clearLiveDelta(sessionId: string): void
  clearTrialLaunch(sessionId: string): void
  runAction(sessionId: string, action: WorkbenchAction): boolean
  dispose(): void
}

export interface ClientDepsBase {
  readonly jsx: JsxFn
  readonly useState: <S>(initial: S | (() => S)) => [S, (next: S | ((prev: S) => S)) => void]
  readonly useEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  readonly useRef?: <T>(initial: T) => { current: T }
  readonly useId?: () => string
  readonly usePreset?: (useSessions: unknown, sessionId: string) => unknown
  readonly toolResultText?: (event: unknown) => string | undefined
  readonly buttonStyle?: Record<string, unknown>
  readonly panelSectionStyle?: Record<string, unknown>
  readonly workbenchClient?: WorkbenchClientApi
}
