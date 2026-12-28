declare module 'react' {
  export interface MutableRefObject<T> {
    current: T
  }
  export function useState<S>(initialState: S | (() => S)): [S, (value: S | ((prev: S) => S)) => void]
  export function useState<S = undefined>(): [S | undefined, (value: S | undefined | ((prev: S | undefined) => S | undefined)) => void]
  export function useRef<T>(initialValue: T): MutableRefObject<T>
  export function useRef<T = unknown>(initialValue?: T | null): MutableRefObject<T | null>
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void
  export function useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: readonly unknown[]): T
  export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T
  export function useId(): string
  export function useSyncExternalStore<T>(
    subscribe: (onStoreChange: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ): T
}

declare module 'react/jsx-runtime' {
  export function jsx(type: unknown, props: Record<string, unknown>, key?: string | number): unknown
  export function jsxs(type: unknown, props: Record<string, unknown>, key?: string | number): unknown
  export const Fragment: symbol
}

declare const __QIANLAI_AVATAR_DATA_URL__: string
declare const __QIANLAI_WELCOME_DATA_URL__: string
declare const __QIANLAI_EXPLAIN_DATA_URL__: string
declare const __QIANLAI_REASSURE_DATA_URL__: string
declare const __QIANLAI_LOGO_HORIZONTAL_URL__: string
declare const __QIANLAI_LOGO_SYMBOL_URL__: string
declare const __QIANLAI_TAX_REGION_CITIES__: Record<string, readonly string[]>
declare const __QIANLAI_TAX_FIELDS__: readonly {
  readonly key: string
  readonly label: string
  readonly type?: string
  readonly options?: readonly { readonly value: string; readonly label: string }[]
  readonly requiredWhen?: string
  readonly maxLength?: number
}[]
declare const __QIANLAI_TAX_SCAN_CITIES__: Record<string, readonly string[]>

interface Window {
  __ModuleLoader__?: {
    load(def: { id: string; factory: (require: (name: string) => unknown) => unknown }): void
  }
  __QIANLAI_TEST_HOOK__?: {
    onOnboardingClient?: (client: Record<string, unknown>) => void
  }
}
