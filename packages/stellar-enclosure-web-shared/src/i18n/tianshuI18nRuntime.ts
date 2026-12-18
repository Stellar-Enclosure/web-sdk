import { useCallback, useEffect, useMemo, useState } from 'react'

export const TIANSHU_LOCALE_STORAGE_KEY = 'stellar.portal.tianshu.locale'
export const TIANSHU_LOCALE_CHANGE_EVENT = 'stellar:locale-change'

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

const LOCALE_TAG_PATTERN = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/
const CACHE_TTL_MS = 30_000

interface CachedEntry<T> {
  readonly data: T
  readonly expiresAt: number
}

const pagesCache = new Map<string, CachedEntry<TianshuRuntimePagesPayload>>()
const inflightPages = new Map<string, Promise<TianshuRuntimePagesPayload>>()
let localesCache: CachedEntry<readonly TianshuLocaleDescriptor[]> | null = null

export function normalizePlatformLocale(raw: unknown): string {
  if (typeof raw !== 'string') return 'zh-CN'
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 64 || !LOCALE_TAG_PATTERN.test(trimmed)) return 'zh-CN'
  if (trimmed.toLowerCase().startsWith('en')) return 'en-US'
  if (trimmed.toLowerCase().startsWith('zh')) return 'zh-CN'
  return trimmed
}

export function isEnglishLocale(locale: string): boolean {
  return locale.toLowerCase().startsWith('en')
}

export function readPlatformLocale(): string {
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
  try {
    const host = (window as unknown as {
      $wujie?: { props?: { tianshuLocaleHost?: { getPreferredLocale?: () => string | undefined } } }
    }).$wujie?.props?.tianshuLocaleHost
    const hostLocale = host?.getPreferredLocale?.()
    if (hostLocale) return normalizePlatformLocale(hostLocale)
  } catch {
    // Ignore Wujie host probe errors
  }
  return 'zh-CN'
}

export function writePlatformLocale(nextLocale: string): string {
  const normalized = normalizePlatformLocale(nextLocale)
  try {
    window.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, normalized)
  } catch {
    // Ignore storage access restrictions
  }
  try {
    document.documentElement.lang = normalized
    window.dispatchEvent(new CustomEvent(TIANSHU_LOCALE_CHANGE_EVENT, { detail: normalized }))
  } catch {
    // Ignore non-DOM environments
  }
  try {
    if (window.parent && window.parent !== window) {
      window.parent.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, normalized)
      window.parent.dispatchEvent(new CustomEvent(TIANSHU_LOCALE_CHANGE_EVENT, { detail: normalized }))
    }
  } catch {
    // Ignore cross-origin parent access
  }
  return normalized
}

export function clearTianshuRuntimeI18nCache(): void {
  pagesCache.clear()
  inflightPages.clear()
  localesCache = null
}

function resolveDefaultAccessToken(): string | null {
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
  if (cleanedCodes.length === 0) {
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

  const headers: Record<string, string> = { Accept: 'application/json' }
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
      const envelope = (await resp.json()) as { success?: boolean; data?: TianshuRuntimePagesPayload }
      if (!envelope?.success || !envelope.data) {
        throw new Error('Invalid Tianshu runtime pages envelope')
      }
      const result: TianshuRuntimePagesPayload = {
        locale: envelope.data.locale ?? locale,
        defaultLocale: envelope.data.defaultLocale ?? 'zh-CN',
        pages: envelope.data.pages ?? {},
        elements: envelope.data.elements ?? {},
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
  const [locale, setLocaleState] = useState<string>(() => readPlatformLocale())

  useEffect(() => {
    const syncFromStorage = () => {
      setLocaleState(readPlatformLocale())
    }
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<unknown>).detail
      setLocaleState(detail ? normalizePlatformLocale(detail) : readPlatformLocale())
    }

    window.addEventListener('storage', syncFromStorage)
    window.addEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)

    let removeParentListener: (() => void) | undefined
    try {
      if (window.parent && window.parent !== window) {
        const parentWin = window.parent
        parentWin.addEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)
        removeParentListener = () => parentWin.removeEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)
      }
    } catch {
      // Ignore cross-origin parent
    }

    return () => {
      window.removeEventListener('storage', syncFromStorage)
      window.removeEventListener(TIANSHU_LOCALE_CHANGE_EVENT, handleCustom)
      removeParentListener?.()
    }
  }, [])

  const setLocale = useCallback((next: string) => {
    const applied = writePlatformLocale(next)
    setLocaleState(applied)
  }, [])

  const toggleLocale = useCallback(() => {
    setLocale(isEnglishLocale(locale) ? 'zh-CN' : 'en-US')
  }, [locale, setLocale])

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
    const fallbackActive = fallback?.[locale] ?? (isEn ? fallback?.['en-US'] : fallback?.['zh-CN']) ?? {}
    const remoteElements = remoteState.requestKey === requestKey ? remoteState.elements : {}
    return {
      ...fallbackDefault,
      ...fallbackActive,
      ...remoteElements,
    }
  }, [fallback, locale, isEn, remoteState, requestKey])

  const t = useCallback<TianshuTranslateFn>(
    (elementKey, varsOrDefault, defaultText) => {
      const vars = typeof varsOrDefault === 'object' && varsOrDefault !== null ? varsOrDefault : undefined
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
