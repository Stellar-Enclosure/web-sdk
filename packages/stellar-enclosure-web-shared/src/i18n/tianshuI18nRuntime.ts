import i18next from 'i18next'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { readTianquanAccessToken } from '../auth/tianquanSession'
import { changeLanguage, initI18n } from './index'

export const TIANSHU_LOCALE_STORAGE_KEY = 'stellar.portal.tianshu.locale'
export const TIANSHU_LOCALE_CHANGE_EVENT = 'stellar:locale-change'
export const SUPPORTED_PLATFORM_LOCALES = ['zh-CN', 'en-US'] as const

export interface TianshuLocaleHost {
  readonly getPreferredLocale?: () => string | undefined
  readonly connect?: (options: {
    locale: string
    locales: readonly string[]
    changeLocale: (locale: string) => Promise<boolean>
  }) => (() => void) | void
}

export interface TianshuLocaleDescriptor {
  readonly localeCode: string
  readonly localeName: string
  readonly nativeName: string
  readonly isDefault: boolean
  readonly sortOrder: number
}

export interface TianshuRuntimePagesPayload {
  readonly locale: string
  readonly defaultLocale: string
  readonly pages: Readonly<Record<string, Readonly<Record<string, string>>>>
  readonly elements: Readonly<Record<string, string>>
}

export type TianshuFallbackCatalog = Readonly<Record<string, Readonly<Record<string, string>>>>

export type TianshuTranslateVars = Readonly<Record<string, string | number>>

export type TianshuTranslateFn = (
  elementKey: string,
  varsOrDefault?: TianshuTranslateVars | string,
  defaultText?: string,
) => string

export interface UseTianshuPageI18nOptions {
  readonly appCode?: string
  readonly fallback?: TianshuFallbackCatalog
  readonly baseUrl?: string
  readonly enabled?: boolean
  readonly getAccessToken?: () => string | null | undefined
}

export type StellarI18nCatalogs = Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>
>

export interface CreateStellarAppI18nOptions {
  readonly appCode: string
  readonly catalogs: StellarI18nCatalogs
  readonly runtimePageCodes?: readonly string[]
  readonly defaultNS?: string
  readonly baseUrl?: string
  readonly autoInit?: boolean
}

export interface StellarAppI18n {
  readonly appCode: string
  readonly runtimePageCodes: readonly string[]
  readonly ensureInitialized: () => Promise<string>
  readonly mergeRemoteBundle: (locale?: string, signal?: AbortSignal) => Promise<void>
  readonly setLocale: (nextLocale: string) => Promise<string>
  readonly getLocale: () => string
  readonly useLocale: () => ReturnType<typeof usePlatformLocale>
  readonly usePageI18n: (
    pageCodes?: string | readonly string[],
    options?: Omit<UseTianshuPageI18nOptions, 'appCode' | 'baseUrl'>,
  ) => ReturnType<typeof useTianshuPageI18n>
  readonly resetForTest: () => void
}

const LOCALE_TAG_PATTERN = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/
const CACHE_TTL_MS = 30_000

interface CachedEntry<T> {
  readonly data: T
  readonly expiresAt: number
}

const pagesCache = new Map<string, CachedEntry<TianshuRuntimePagesPayload>>()
const inflightPages = new Map<string, Promise<TianshuRuntimePagesPayload>>()
let localesCache: CachedEntry<readonly TianshuLocaleDescriptor[]> | null = null

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

export function normalizePlatformLocale(raw: unknown): string {
  const candidate =
    typeof raw === 'string'
      ? raw
      : isRecord(raw) && typeof raw.locale === 'string'
        ? raw.locale
        : null
  if (candidate === null) return 'zh-CN'
  const trimmed = candidate.trim()
  if (!trimmed || trimmed.length > 64 || !LOCALE_TAG_PATTERN.test(trimmed)) return 'zh-CN'
  if (trimmed.toLowerCase().startsWith('en')) return 'en-US'
  if (trimmed.toLowerCase().startsWith('zh')) return 'zh-CN'
  return trimmed
}

export function isEnglishLocale(locale: string): boolean {
  return locale.toLowerCase().startsWith('en')
}

export function getPortalLocaleHost(): TianshuLocaleHost | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    const win = window as unknown as {
      $wujie?: { props?: { tianshuLocaleHost?: TianshuLocaleHost } }
      __WUJIE?: { props?: { tianshuLocaleHost?: TianshuLocaleHost } }
    }
    return win.$wujie?.props?.tianshuLocaleHost ?? win.__WUJIE?.props?.tianshuLocaleHost
  } catch {
    return undefined
  }
}

export function readPlatformLocale(): string {
  try {
    const hostLocale = getPortalLocaleHost()?.getPreferredLocale?.()
    if (hostLocale && hostLocale.trim()) {
      return normalizePlatformLocale(hostLocale)
    }
  } catch {
    // Ignore Wujie host probe errors
  }
  try {
    const own = window.localStorage.getItem(TIANSHU_LOCALE_STORAGE_KEY)
    if (own) return normalizePlatformLocale(own)
  } catch {
    // Ignore storage access restrictions
  }
  try {
    if (window.parent && window.parent !== window) {
      const parentVal = window.parent.localStorage.getItem(TIANSHU_LOCALE_STORAGE_KEY)
      if (parentVal) return normalizePlatformLocale(parentVal)
    }
  } catch {
    // Ignore cross-origin parent access
  }
  return 'zh-CN'
}

// ============================================================================
// Singleton External Store & Reference-Counted Wujie / Storage / Event Bridge
// ============================================================================

let activeLocale: string = typeof window !== 'undefined' ? readPlatformLocale() : 'zh-CN'
let runtimeOverlayRevision = 0
let bridgeRefCount = 0
let bridgeCleanup: (() => void) | undefined

const localeListeners = new Set<() => void>()
const appLocaleSyncCallbacks = new Set<(locale: string) => Promise<void>>()

function notifyLocaleListeners(): void {
  for (const listener of localeListeners) {
    listener()
  }
}

function subscribePlatformLocaleStore(listener: () => void): () => void {
  localeListeners.add(listener)
  return () => {
    localeListeners.delete(listener)
  }
}

function getPlatformLocaleSnapshot(): string {
  if (bridgeRefCount === 0 && typeof window !== 'undefined') {
    activeLocale = readPlatformLocale()
  }
  return `${activeLocale}:${runtimeOverlayRevision}`
}

async function applyPlatformLocaleEverywhere(
  nextLocale: unknown,
  persistAndBroadcast: boolean,
): Promise<string> {
  const normalized = normalizePlatformLocale(nextLocale)
  const changed = activeLocale !== normalized
  activeLocale = normalized

  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, normalized)
    }
  } catch {
    // Ignore storage access restrictions
  }

  try {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = normalized
    }
  } catch {
    // Ignore non-DOM environments
  }

  if (persistAndBroadcast) {
    try {
      window.dispatchEvent(new CustomEvent(TIANSHU_LOCALE_CHANGE_EVENT, { detail: normalized }))
    } catch {
      // Ignore non-DOM environments
    }
    try {
      if (window.parent && window.parent !== window) {
        window.parent.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, normalized)
        window.parent.dispatchEvent(
          new CustomEvent(TIANSHU_LOCALE_CHANGE_EVENT, { detail: normalized }),
        )
      }
    } catch {
      // Ignore cross-origin parent access
    }
  }

  if (changed) {
    notifyLocaleListeners()
  }

  if (appLocaleSyncCallbacks.size > 0) {
    await Promise.all(
      Array.from(appLocaleSyncCallbacks, (syncFn) => syncFn(normalized)),
    )
  } else if (i18next.isInitialized && i18next.language !== normalized) {
    await changeLanguage(normalized)
  }

  notifyLocaleListeners()
  return normalized
}

export function writePlatformLocale(nextLocale: string): string {
  const normalized = normalizePlatformLocale(nextLocale)
  void applyPlatformLocaleEverywhere(normalized, true)
  return normalized
}

function attachGlobalLocaleBridge(): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  bridgeRefCount += 1
  if (bridgeRefCount === 1) {
    const initial = readPlatformLocale()
    if (initial !== activeLocale) {
      void applyPlatformLocaleEverywhere(initial, false)
    } else if (appLocaleSyncCallbacks.size > 0) {
      for (const syncFn of appLocaleSyncCallbacks) {
        void syncFn(activeLocale)
      }
    }

    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === TIANSHU_LOCALE_STORAGE_KEY) {
        const next = readPlatformLocale()
        if (next !== activeLocale) {
          void applyPlatformLocaleEverywhere(next, false)
        }
      }
    }

    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<unknown>).detail
      const next = detail ? normalizePlatformLocale(detail) : readPlatformLocale()
      if (next !== activeLocale) {
        void applyPlatformLocaleEverywhere(next, false)
      }
    }

    window.addEventListener('storage', handleStorage)
    window.addEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)

    let removeParentListener: (() => void) | undefined
    try {
      if (window.parent && window.parent !== window) {
        const parentWin = window.parent
        parentWin.addEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)
        removeParentListener = () =>
          parentWin.removeEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)
      }
    } catch {
      // Ignore cross-origin parent
    }

    const host = getPortalLocaleHost()
    const disconnectHost = host?.connect?.({
      locale: activeLocale,
      locales: SUPPORTED_PLATFORM_LOCALES,
      changeLocale: async (incoming: string) => {
        await applyPlatformLocaleEverywhere(incoming, false)
        return true
      },
    })

    bridgeCleanup = () => {
      if (typeof disconnectHost === 'function') {
        disconnectHost()
      }
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)
      removeParentListener?.()
    }
  }

  return () => {
    bridgeRefCount = Math.max(0, bridgeRefCount - 1)
    if (bridgeRefCount === 0) {
      bridgeCleanup?.()
      bridgeCleanup = undefined
    }
  }
}

export function clearTianshuRuntimeI18nCache(): void {
  pagesCache.clear()
  inflightPages.clear()
  localesCache = null
  runtimeOverlayRevision = 0
  if (typeof window !== 'undefined') {
    activeLocale = readPlatformLocale()
  }
}

function resolveDefaultAccessToken(): string | null {
  const hostOrSessionToken = readTianquanAccessToken()
  if (hostOrSessionToken && hostOrSessionToken.trim()) {
    return hostOrSessionToken.trim()
  }
  const keys = ['stellar.tianquan.access_token', 'tianquan_access_token', 'access_token']
  for (const key of keys) {
    try {
      const val = window.sessionStorage.getItem(key) || window.localStorage.getItem(key)
      if (val && val.trim()) return val.trim()
    } catch {
      // ignore
    }
  }
  return null
}

function normalizeBaseUrl(baseUrl?: string): string {
  const raw = (baseUrl ?? '/tianshu').trim()
  if (!raw || raw === '/') return ''
  return raw.replace(/\/+$/, '')
}

function extractCleanStringMap(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v
    }
  }
  return out
}

export async function fetchTianshuRuntimeLocales(
  options: { readonly baseUrl?: string; readonly signal?: AbortSignal; readonly force?: boolean } = {},
): Promise<readonly TianshuLocaleDescriptor[]> {
  const now = Date.now()
  if (!options.force && localesCache && localesCache.expiresAt > now) {
    return localesCache.data
  }
  const url = `${normalizeBaseUrl(options.baseUrl)}/api/v1/tianshu/i18n/runtime/locales`
  const resp = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    signal: options.signal,
  })
  if (!resp.ok) {
    throw new Error(`Tianshu runtime locales failed (${resp.status})`)
  }
  const envelope = (await resp.json()) as { success?: boolean; data?: TianshuLocaleDescriptor[] }
  const data = Array.isArray(envelope?.data) ? envelope.data : []
  localesCache = { data, expiresAt: now + CACHE_TTL_MS }
  return data
}

export async function fetchTianshuRuntimePages(options: {
  readonly pageCodes: readonly string[]
  readonly locale: string
  readonly appCode?: string
  readonly baseUrl?: string
  readonly accessToken?: string | null
  readonly signal?: AbortSignal
  readonly force?: boolean
}): Promise<TianshuRuntimePagesPayload> {
  const cleanedCodes = [...new Set(options.pageCodes.map((c) => c.trim()).filter(Boolean))]
  const locale = normalizePlatformLocale(options.locale)
  if (cleanedCodes.length === 0 || typeof globalThis.fetch !== 'function') {
    return { locale, defaultLocale: 'zh-CN', pages: {}, elements: {} }
  }
  const appCode = options.appCode?.trim() ?? ''
  const base = normalizeBaseUrl(options.baseUrl)
  const cacheKey = `${base}|${appCode}|${locale}|${cleanedCodes.join(',')}`
  const now = Date.now()

  if (!options.force) {
    const cached = pagesCache.get(cacheKey)
    if (cached && cached.expiresAt > now) {
      return cached.data
    }
    const inflight = inflightPages.get(cacheKey)
    if (inflight) {
      return inflight
    }
  }

  const params = new URLSearchParams()
  params.set('pageCodes', cleanedCodes.join(','))
  params.set('locale', locale)
  if (appCode) params.set('appCode', appCode)

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Language': locale,
  }
  const token = options.accessToken !== undefined ? options.accessToken : resolveDefaultAccessToken()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const requestPromise = fetch(`${base}/api/v1/tianshu/i18n/runtime/pages?${params.toString()}`, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
    signal: options.signal,
  })
    .then(async (resp) => {
      if (!resp.ok) {
        throw new Error(`Tianshu runtime pages failed (${resp.status})`)
      }
      const envelope = (await resp.json()) as {
        success?: boolean
        data?: {
          locale?: string
          defaultLocale?: string
          pages?: unknown
          elements?: unknown
        }
      }
      if (!envelope || envelope.success === false || !isRecord(envelope.data)) {
        throw new Error('Invalid Tianshu runtime pages envelope')
      }
      const pages: Record<string, Record<string, string>> = {}
      if (isRecord(envelope.data.pages)) {
        for (const [pageCode, entries] of Object.entries(envelope.data.pages)) {
          const clean = extractCleanStringMap(entries)
          if (Object.keys(clean).length > 0) {
            pages[pageCode] = clean
          }
        }
      }
      const elements = extractCleanStringMap(envelope.data.elements)
      const result: TianshuRuntimePagesPayload = {
        locale: typeof envelope.data.locale === 'string' ? envelope.data.locale : locale,
        defaultLocale:
          typeof envelope.data.defaultLocale === 'string' ? envelope.data.defaultLocale : 'zh-CN',
        pages,
        elements,
      }
      pagesCache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS })
      return result
    })
    .finally(() => {
      inflightPages.delete(cacheKey)
    })

  inflightPages.set(cacheKey, requestPromise)
  return requestPromise
}

export function interpolateTianshuText(template: string, vars?: TianshuTranslateVars): string {
  if (!vars) return template
  return template.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (match, key: string) => {
    const val = vars[key]
    return val === undefined ? match : String(val)
  })
}

export function usePlatformLocale() {
  const snapshotKey = useSyncExternalStore(
    subscribePlatformLocaleStore,
    getPlatformLocaleSnapshot,
    getPlatformLocaleSnapshot,
  )
  const locale = snapshotKey.split(':')[0] || activeLocale

  useEffect(() => attachGlobalLocaleBridge(), [])

  const setLocale = useCallback((next: string) => {
    writePlatformLocale(next)
  }, [])

  const toggleLocale = useCallback(() => {
    writePlatformLocale(isEnglishLocale(activeLocale) ? 'zh-CN' : 'en-US')
  }, [])

  return {
    locale,
    isEn: isEnglishLocale(locale),
    setLocale,
    toggleLocale,
  }
}

export function useTianshuPageI18n(
  pageCodes: string | readonly string[],
  options: UseTianshuPageI18nOptions = {},
) {
  const { locale, isEn, setLocale, toggleLocale } = usePlatformLocale()
  const codesKey = Array.isArray(pageCodes) ? pageCodes.join(',') : pageCodes
  const normalizedCodes = useMemo(
    () => (Array.isArray(pageCodes) ? pageCodes : [pageCodes]).map((c) => c.trim()).filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [codesKey],
  )
  const { appCode, baseUrl, enabled: enabledOpt, fallback, getAccessToken } = options
  const [remoteState, setRemoteState] = useState<{
    readonly requestKey: string
    readonly elements: Readonly<Record<string, string>>
  }>({ requestKey: '', elements: {} })
  const [refreshNonce, setRefreshNonce] = useState(0)

  const enabled = enabledOpt !== false && normalizedCodes.length > 0
  const requestKey = `${appCode ?? ''}|${baseUrl ?? ''}|${locale}|${codesKey}|${refreshNonce}`

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let active = true
    const token = getAccessToken ? getAccessToken() : undefined
    void fetchTianshuRuntimePages({
      pageCodes: normalizedCodes,
      locale,
      appCode,
      baseUrl,
      accessToken: token,
      signal: controller.signal,
      force: refreshNonce > 0,
    })
      .then((payload) => {
        if (active) setRemoteState({ requestKey, elements: payload.elements })
      })
      .catch(() => {
        // Gracefully keep fallback dictionary when Tianshu runtime is unreachable
        if (active) setRemoteState({ requestKey, elements: {} })
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [enabled, normalizedCodes, locale, appCode, baseUrl, getAccessToken, refreshNonce, requestKey])

  const loading = enabled && remoteState.requestKey !== requestKey

  const mergedElements = useMemo<Readonly<Record<string, string>>>(() => {
    const fallbackDefault = fallback?.['zh-CN'] ?? {}
    const fallbackActive =
      fallback?.[locale] ?? (isEn ? fallback?.['en-US'] : fallback?.['zh-CN']) ?? {}
    const remoteElements = remoteState.requestKey === requestKey ? remoteState.elements : {}
    return {
      ...fallbackDefault,
      ...fallbackActive,
      ...remoteElements,
    }
  }, [fallback, locale, isEn, remoteState, requestKey])

  const t = useCallback<TianshuTranslateFn>(
    (elementKey, varsOrDefault, defaultText) => {
      const vars =
        typeof varsOrDefault === 'object' && varsOrDefault !== null ? varsOrDefault : undefined
      const inlineFallback = typeof varsOrDefault === 'string' ? varsOrDefault : defaultText
      const raw = mergedElements[elementKey] ?? inlineFallback ?? elementKey
      return interpolateTianshuText(raw, vars)
    },
    [mergedElements],
  )

  const refresh = useCallback(() => {
    clearTianshuRuntimeI18nCache()
    setRefreshNonce((n) => n + 1)
  }, [])

  return {
    locale,
    isEn,
    setLocale,
    toggleLocale,
    t,
    elements: mergedElements,
    loading,
    refresh,
  }
}

function toMutableResources(
  catalogs: StellarI18nCatalogs,
): Record<string, Record<string, Record<string, string>>> {
  const out: Record<string, Record<string, Record<string, string>>> = {}
  for (const [lng, nsMap] of Object.entries(catalogs)) {
    const copiedNs: Record<string, Record<string, string>> = {}
    for (const [ns, bundle] of Object.entries(nsMap)) {
      copiedNs[ns] = { ...bundle }
    }
    out[lng] = copiedNs
  }
  return out
}

export function createStellarAppI18n(options: CreateStellarAppI18nOptions): StellarAppI18n {
  const appCode = options.appCode.trim()
  const defaultNS = options.defaultNS ?? 'common'
  const baseUrl = options.baseUrl
  const runtimePageCodes =
    options.runtimePageCodes ?? (appCode ? ['common', `${appCode}.common`] : ['common'])

  const registerCatalogBundles = () => {
    if (!i18next.isInitialized) return
    for (const [lng, nsMap] of Object.entries(options.catalogs)) {
      for (const [ns, entries] of Object.entries(nsMap)) {
        i18next.addResourceBundle(lng, ns, entries, true, true)
      }
    }
  }

  const mergeRemoteBundle = async (locale?: string, signal?: AbortSignal): Promise<void> => {
    const targetLocale = normalizePlatformLocale(locale ?? activeLocale)
    try {
      const payload = await fetchTianshuRuntimePages({
        pageCodes: runtimePageCodes,
        locale: targetLocale,
        appCode,
        baseUrl,
        signal,
      })
      if (!i18next.isInitialized) return
      let mergedAny = false
      for (const [pageCode, entries] of Object.entries(payload.pages)) {
        if (Object.keys(entries).length === 0) continue
        i18next.addResourceBundle(targetLocale, pageCode, entries, true, true)
        if (pageCode === `${appCode}.common` || pageCode === 'common') {
          i18next.addResourceBundle(targetLocale, defaultNS, entries, true, true)
        }
        mergedAny = true
      }
      if (!mergedAny && Object.keys(payload.elements).length > 0) {
        i18next.addResourceBundle(targetLocale, defaultNS, payload.elements, true, true)
        mergedAny = true
      }
      if (mergedAny) {
        runtimeOverlayRevision += 1
        i18next.emit('loaded', { [targetLocale]: true })
        notifyLocaleListeners()
      }
    } catch {
      // Non-blocking remote Tianshu bundle merge: silently retain local catalogs
    }
  }

  const syncAppLocale = async (targetLocale: string): Promise<void> => {
    const normalized = normalizePlatformLocale(targetLocale)
    if (i18next.isInitialized) {
      if (i18next.language !== normalized) {
        await changeLanguage(normalized)
      }
      void mergeRemoteBundle(normalized)
    }
  }

  appLocaleSyncCallbacks.add(syncAppLocale)

  const ensureInitialized = async (): Promise<string> => {
    const initialLocale = typeof window !== 'undefined' ? readPlatformLocale() : 'zh-CN'
    activeLocale = initialLocale
    await initI18n({
      defaultNS,
      lng: initialLocale,
      resources: toMutableResources(options.catalogs),
    })
    registerCatalogBundles()
    if (i18next.isInitialized && i18next.language !== initialLocale) {
      await changeLanguage(initialLocale)
    }
    notifyLocaleListeners()
    void mergeRemoteBundle(initialLocale)
    return initialLocale
  }

  const setLocale = async (nextLocale: string): Promise<string> => {
    return applyPlatformLocaleEverywhere(nextLocale, true)
  }

  const getLocale = (): string => {
    if (bridgeRefCount === 0 && typeof window !== 'undefined') {
      activeLocale = readPlatformLocale()
    }
    return activeLocale
  }

  const usePageI18n: StellarAppI18n['usePageI18n'] = (
    pageCodes = runtimePageCodes,
    hookOptions = {},
  ) => {
    return useTianshuPageI18n(pageCodes, {
      ...hookOptions,
      appCode,
      baseUrl,
    })
  }

  const resetForTest = (): void => {
    clearTianshuRuntimeI18nCache()
    registerCatalogBundles()
  }

  if (options.autoInit !== false && typeof window !== 'undefined') {
    void ensureInitialized()
  }

  return {
    appCode,
    runtimePageCodes,
    ensureInitialized,
    mergeRemoteBundle,
    setLocale,
    getLocale,
    useLocale: usePlatformLocale,
    usePageI18n,
    resetForTest,
  }
}

export async function ensureStellarAppI18n(
  appOrOptions: StellarAppI18n | CreateStellarAppI18nOptions,
): Promise<string> {
  if ('ensureInitialized' in appOrOptions) {
    return appOrOptions.ensureInitialized()
  }
  return createStellarAppI18n({ ...appOrOptions, autoInit: false }).ensureInitialized()
}
