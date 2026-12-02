import { createInstance } from 'i18next'
import type { AuthRequestContext } from '../auth/authRequestContext'
import { catalogScopeKey, copyPermissionBinding, isCatalogScope, isPermissionSnapshotContext, permissionContextKey, snapshotExpiry, type CatalogScope, type PermissionSnapshotContext } from '../permissions/permissionSnapshot'
import { canonicalJdk25Locale, isCanonicalJdk25Locale } from './jdk25Locale'
import { clearPageI18nSessionCache, maxSessionBundleAgeMs, readSessionBundle, removeSessionBundle, sessionBundleAddress, trackPageI18nSessionCacheScope, writeSessionBundle } from './pageI18nSessionCache'

const maxBundleAgeMs = 5 * 60_000

export interface PageI18nQuery {
  readonly bizCode: string
  readonly namespaceCode: string
  readonly env: string
  readonly appCode: string
  readonly catalogScopeId: string
  readonly catalogActivationVersion: string
  readonly pageCode: string
  readonly locale: string
}

export interface PageI18nBundle {
  readonly pageCode: string
  readonly locale: string
  readonly defaultLocale: string
  readonly version: string
  readonly messages: Readonly<Record<string, string>>
  readonly catalogScope: CatalogScope
  readonly catalogActivationVersion: string
  readonly sourceVersions: Readonly<Record<string, string>>
  readonly publishedOverrideRevisions: Readonly<Record<string, string>>
  readonly diagnostics: readonly { readonly pageCode: string; readonly key: string; readonly reason: string }[]
}

export type PageI18nValues = Readonly<Record<string, string | number>>

export interface PageI18nResult extends Omit<PageI18nBundle, 'version'> {
  readonly version: string | null
  readonly source: 'remote' | 'cache' | 'stale' | 'fallback'
  readonly error?: unknown
  readonly t: (key: string, values?: PageI18nValues) => string
}

export interface PageI18nIdentity extends PermissionSnapshotContext { readonly snapshotExpiresAt: string }

export interface PageI18nLoaderOptions {
  readonly requestContext: AuthRequestContext
  readonly fetchBundle: (query: PageI18nQuery, options: { readonly signal: AbortSignal }) => Promise<PageI18nBundle>
  readonly cacheTtlMs?: number
}

export interface PageI18nLoadOptions {
  readonly refresh?: boolean
  readonly fallbackMessages?: Readonly<Record<string, string>>
  /** Cancels this caller's wait without aborting a shared bundle request. */
  readonly signal?: AbortSignal
}

export interface PageI18nLoader {
  /** Use verified issuer/tenant/subject facts and the local request epoch, never a token or page-supplied tenant. */
  readonly setIdentity: (identity: PageI18nIdentity | null) => void
  readonly load: (query: PageI18nQuery, options?: PageI18nLoadOptions) => Promise<PageI18nResult>
  readonly clear: () => void
  readonly dispose: () => void
}

interface CachedBundle {
  readonly bundle: PageI18nBundle
  readonly loadedAt: number
  readonly verifiedResponse: boolean
}

interface LoadedBundle {
  readonly bundle: PageI18nBundle
  readonly source: 'cache' | 'remote'
}

interface PendingBundle {
  readonly controller: AbortController
  readonly promise: Promise<LoadedBundle>
}

/** Loads published page bundles without changing the application's global i18next instance. */
export const createPageI18nLoader = (options: PageI18nLoaderOptions): PageI18nLoader => {
  const cacheTtlMs = options.cacheTtlMs ?? 60_000
  if (!Number.isFinite(cacheTtlMs) || cacheTtlMs < 0) {
    throw new Error('Page i18n cacheTtlMs must be a finite non-negative number')
  }
  const i18n = createInstance()
  const ready = i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    load: 'currentOnly',
    ns: [],
    resources: {},
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false, skipOnVariables: true },
    returnNull: false,
    returnEmptyString: false,
  })
  const cache = new Map<string, CachedBundle>()
  const pending = new Map<string, PendingBundle>()
  const latestRequests = new Map<string, AbortController>()
  const namespaces = new Map<string, string>()
  const resources = new Map<string, Set<string>>()
  let identity: PageI18nIdentity | null = null
  let identityKey: string | null = null
  let identityTimer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let namespaceSequence = 0
  let disposed = false

  const assertActive = (expectedGeneration: number): void => {
    if (disposed || identity === null || generation !== expectedGeneration || identity.requestEpoch !== options.requestContext.epoch
      || snapshotExpiry(identity.snapshotExpiresAt) <= Date.now()) {
      throw new DOMException('Page i18n identity is no longer active', 'AbortError')
    }
  }

  const assertRequestActive = (expectedGeneration: number, key: string, controller: AbortController): void => {
    assertActive(expectedGeneration)
    if (controller.signal.aborted || latestRequests.get(key) !== controller) {
      throw new DOMException('Page i18n request has been superseded', 'AbortError')
    }
  }

  const clear = (): void => {
    generation += 1
    pending.forEach(({ controller }) => controller.abort())
    pending.clear()
    latestRequests.clear()
    cache.clear()
    resources.forEach((locales, namespace) => {
      locales.forEach((locale) => i18n.removeResourceBundle(locale, namespace))
    })
    resources.clear()
    namespaces.clear()
  }

  const forget = (): void => {
    clear()
    if (identity) clearPageI18nSessionCache(identity)
  }

  const install = (namespace: string, locale: string, messages: Readonly<Record<string, string>>): void => {
    // Replacement is intentional: merging would retain keys removed by a later publication.
    i18n.removeResourceBundle(locale, namespace)
    i18n.addResourceBundle(locale, namespace, { ...messages })
    const locales = resources.get(namespace) ?? new Set<string>()
    locales.add(locale)
    resources.set(namespace, locales)
  }

  const result = (
    bundle: Omit<PageI18nBundle, 'version'> & { readonly version: string | null },
    namespace: string,
    source: PageI18nResult['source'],
    expectedGeneration: number,
    error?: unknown,
  ): PageI18nResult => ({
    ...bundle,
    source,
    ...(error === undefined ? {} : { error }),
    t: (key, values) => {
      // A component may retain an old result after logout or a tenant switch.
      if (disposed || generation !== expectedGeneration || identity === null || identity.requestEpoch !== options.requestContext.epoch
        || snapshotExpiry(identity.snapshotExpiresAt) <= Date.now()) return key
      return i18n.t(key, { lng: bundle.locale, ns: namespace, replace: values, nest: false })
    },
  })

  const load: PageI18nLoader['load'] = async (query, loadOptions = {}) => {
    const { signal, refresh } = loadOptions
    signal?.throwIfAborted()
    const expectedGeneration = generation
    assertActive(expectedGeneration)
    const owner = identity
    if (owner === null) throw new DOMException('Page i18n identity is no longer active', 'AbortError')
    if ([query.bizCode, query.namespaceCode, query.env, query.appCode, query.pageCode]
      .some((value) => typeof value !== 'string' || !value.trim())) {
      throw new Error('Page i18n scope and pageCode are required')
    }
    const locale = canonicalJdk25Locale(query.locale)
    if (!isCanonicalJdk25Locale(locale)) throw new Error('Page i18n locale is invalid')
    if (query.catalogScopeId !== owner.catalogScope.catalogScopeId || query.catalogActivationVersion !== owner.catalogVersion
      || query.bizCode !== owner.catalogScope.businessCode || query.namespaceCode !== owner.catalogScope.namespaceCode
      || query.env !== owner.catalogScope.environment || query.appCode !== owner.catalogScope.applicationCode) {
      throw new Error('Page i18n query does not match the current catalog scope and version')
    }
    const normalizedQuery = { ...query, locale }
    const scopeKey = JSON.stringify([identityKey, query.catalogScopeId, query.catalogActivationVersion, query.bizCode, query.namespaceCode, query.env, query.appCode, query.pageCode])
    const cacheKey = JSON.stringify([scopeKey, locale])
    const namespace = namespaces.get(scopeKey) ?? `page-${++namespaceSequence}`
    namespaces.set(scopeKey, namespace)
    const cached = cache.get(cacheKey)
    let request = pending.get(cacheKey)
    if (!refresh && !request && cached && isFresh(cached, Math.min(cacheTtlMs, maxBundleAgeMs))) {
      return result(cached.bundle, namespace, 'cache', expectedGeneration)
    }

    if (refresh && request) {
      request.controller.abort()
      request = undefined
    }
    if (!request) {
      const controller = new AbortController()
      latestRequests.set(cacheKey, controller)
      if (cacheTtlMs > 0) trackPageI18nSessionCacheScope(options.requestContext, owner)
      const cacheAddress = cacheTtlMs > 0 ? sessionBundleAddress(owner, query.pageCode, locale, controller.signal) : undefined
      const promise = (async (): Promise<LoadedBundle> => {
        await ready
        assertRequestActive(expectedGeneration, cacheKey, controller)
        const address = await cacheAddress
        assertRequestActive(expectedGeneration, cacheKey, controller)
        if (!refresh && address) {
          const saved = readSessionBundle(address, cacheTtlMs)
          if (saved) {
            try {
              const bundle = checkedBundle(saved.bundle, normalizedQuery, owner)
              install(namespace, locale, bundle.messages)
              cache.set(cacheKey, { bundle, loadedAt: saved.loadedAt, verifiedResponse: false })
              return { bundle, source: 'cache' }
            } catch { removeSessionBundle(address) }
          }
        }
        const response = await options.fetchBundle(normalizedQuery, { signal: controller.signal })
        assertRequestActive(expectedGeneration, cacheKey, controller)
        const bundle = checkedBundle(response, normalizedQuery, owner)
        const previous = cache.get(cacheKey)
        const unchanged = previous?.verifiedResponse && previous.bundle.version === bundle.version
        if (unchanged && (mapKey(previous.bundle.sourceVersions) !== mapKey(bundle.sourceVersions)
          || mapKey(previous.bundle.publishedOverrideRevisions) !== mapKey(bundle.publishedOverrideRevisions))) throw new Error('Page i18n version metadata is inconsistent')
        const entry = {
          bundle: unchanged ? previous.bundle : bundle,
          loadedAt: Date.now(),
          verifiedResponse: true,
        }
        if (!unchanged) install(namespace, locale, entry.bundle.messages)
        cache.set(cacheKey, entry)
        if (address && identity) writeSessionBundle(address, entry.bundle, entry.loadedAt,
          Math.min(entry.loadedAt + cacheTtlMs, entry.loadedAt + maxSessionBundleAgeMs, snapshotExpiry(identity.snapshotExpiresAt)))
        return { bundle: entry.bundle, source: 'remote' }
      })().catch(error => {
        assertRequestActive(expectedGeneration, cacheKey, controller)
        if (invalidatesCache(error)) {
          forget()
          if (error.status !== 403) {
            clearTimeout(identityTimer)
            identity = null
            identityKey = null
          }
        }
        throw error
      }).finally(() => {
        if (pending.get(cacheKey)?.controller === controller) pending.delete(cacheKey)
      })
      request = { controller, promise }
      pending.set(cacheKey, request)
    }

    try {
      const entry = await waitForBundle(request.promise, signal)
      signal?.throwIfAborted()
      assertRequestActive(expectedGeneration, cacheKey, request.controller)
      return result(entry.bundle, namespace, entry.source, expectedGeneration)
    } catch (error) {
      signal?.throwIfAborted()
      if (invalidatesCache(error)) throw error
      assertRequestActive(expectedGeneration, cacheKey, request.controller)
      const previous = cache.get(cacheKey)
      if (previous && isFresh(previous, maxBundleAgeMs)) return result(previous.bundle, namespace, 'stale', expectedGeneration, error)
      if (loadOptions.fallbackMessages === undefined) throw error
      await ready
      signal?.throwIfAborted()
      assertRequestActive(expectedGeneration, cacheKey, request.controller)
      const messages = copyMessages(loadOptions.fallbackMessages)
      install(namespace, locale, messages)
      return result({ pageCode: query.pageCode, locale, defaultLocale: locale, version: null, messages, catalogScope: owner.catalogScope,
        catalogActivationVersion: owner.catalogVersion, sourceVersions: {}, publishedOverrideRevisions: {}, diagnostics: [] },
        namespace, 'fallback', expectedGeneration, error)
    }
  }

  const unsubscribe = options.requestContext.subscribe(() => { clear(); clearTimeout(identityTimer); identity = null; identityKey = null })

  return {
    setIdentity: (nextIdentity) => {
      if (disposed) throw new Error('Page i18n loader has been disposed')
      const now = Date.now()
      if (nextIdentity !== null && (!isPermissionSnapshotContext(nextIdentity) || nextIdentity.requestEpoch !== options.requestContext.epoch
        || !(snapshotExpiry(nextIdentity.snapshotExpiresAt) > now))) throw new Error('Page i18n identity context is invalid or expired')
      const nextKey = nextIdentity === null ? null : permissionContextKey(nextIdentity)
      if (identityKey === nextKey && identity?.snapshotExpiresAt === nextIdentity?.snapshotExpiresAt) return
      // An expired context must discard its resources even if its timer has not fired yet.
      if (identity !== null && (identityKey !== nextKey || snapshotExpiry(identity.snapshotExpiresAt) <= now)) forget()
      else if (identity && nextIdentity && snapshotExpiry(nextIdentity.snapshotExpiresAt) < snapshotExpiry(identity.snapshotExpiresAt)) {
        clearPageI18nSessionCache(identity)
      }
      clearTimeout(identityTimer)
      identityKey = nextKey
      identity = nextIdentity === null ? null : Object.freeze({ ...copyPermissionBinding(nextIdentity),
        requestEpoch: nextIdentity.requestEpoch, snapshotExpiresAt: nextIdentity.snapshotExpiresAt })
      if (identity !== null) identityTimer = setTimeout(() => {
        forget(); identity = null; identityKey = null
      }, Math.max(1, Math.min(snapshotExpiry(identity.snapshotExpiresAt) - Date.now(), 2_147_483_647)))
    },
    load,
    clear: forget,
    dispose: () => {
      clear(); clearTimeout(identityTimer); unsubscribe()
      identity = null; identityKey = null
      disposed = true
    },
  }
}

const isFresh = (entry: CachedBundle, ttlMs: number): boolean => {
  const age = Date.now() - entry.loadedAt
  return age >= 0 && age < ttlMs
}

const invalidatesCache = (error: unknown): error is { readonly status: 401 | 403 | 409 } =>
  record(error) && (error.status === 401 || error.status === 403 || error.status === 409)

const waitForBundle = <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    void promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    if (signal.aborted) abort()
  })
}

const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const copyMessages = (messages: unknown): Readonly<Record<string, string>> => {
  if (!record(messages) || Object.entries(messages).some(([key, value]) => typeof value !== 'string'
    || !/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(key) || key.split('.').some(part => ['__proto__', 'constructor', 'prototype'].includes(part)))) {
    throw new Error('Page i18n messages must be a flat string map')
  }
  return Object.freeze({ ...messages }) as Readonly<Record<string, string>>
}

const checkedBundle = (value: unknown, query: PageI18nQuery, owner: PageI18nIdentity): PageI18nBundle => {
  if (!record(value) || value.pageCode !== query.pageCode || value.locale !== query.locale
    || typeof value.version !== 'string' || !value.version
    || typeof value.defaultLocale !== 'string' || !isCanonicalJdk25Locale(value.defaultLocale) || !isCatalogScope(value.catalogScope)
    || catalogScopeKey(value.catalogScope) !== catalogScopeKey(owner.catalogScope) || value.catalogActivationVersion !== owner.catalogVersion
    || !versionMap(value.sourceVersions, /^[a-f0-9]{64}$/) || !versionMap(value.publishedOverrideRevisions, /^(?:0|[1-9][0-9]{0,18})$/)
    || (value.diagnostics !== undefined && !Array.isArray(value.diagnostics))) {
    throw new Error('Page i18n bundle does not match the requested page and locale')
  }
  const { catalogScopeId, tenantId, businessCode, namespaceCode, environment, applicationCode } = value.catalogScope
  const diagnostics = (value.diagnostics ?? []).map((item: unknown) => {
    if (!record(item) || typeof item.pageCode !== 'string' || typeof item.key !== 'string' || typeof item.reason !== 'string') {
      throw new Error('Page i18n bundle diagnostics are invalid')
    }
    return Object.freeze({ pageCode: item.pageCode, key: item.key, reason: item.reason })
  })
  return Object.freeze({ pageCode: query.pageCode, locale: query.locale, defaultLocale: value.defaultLocale, version: value.version,
    catalogScope: Object.freeze({ catalogScopeId, tenantId, businessCode, namespaceCode, environment, applicationCode }),
    catalogActivationVersion: owner.catalogVersion, sourceVersions: Object.freeze({ ...value.sourceVersions }),
    publishedOverrideRevisions: Object.freeze({ ...value.publishedOverrideRevisions }),
    diagnostics: Object.freeze(diagnostics), messages: copyMessages(value.messages) })
}

const versionMap = (value: unknown, pattern: RegExp): value is Readonly<Record<string, string>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
  && Object.entries(value).every(([key, version]) => key.length > 0 && key.length <= 128 && !['__proto__', 'constructor', 'prototype'].includes(key)
    && typeof version === 'string' && pattern.test(version))
const mapKey = (value: Readonly<Record<string, string>>): string => JSON.stringify(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
