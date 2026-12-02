// @vitest-environment-options {"url": "https://locale.example/"}
import { webcrypto } from 'node:crypto'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18next from 'i18next'
import { AuthRequestContext } from '../auth/authRequestContext'
import { permissionBinding } from '../test/permissionFixtures'
import { createPageI18nLoader, type PageI18nBundle, type PageI18nIdentity, type PageI18nQuery } from './pageI18n'
import { clearPageI18nSessionCache } from './pageI18nSessionCache'

const query: PageI18nQuery = { bizCode: 'trade', namespaceCode: 'main', env: 'test', appCode: 'orders', catalogScopeId: '500', catalogActivationVersion: '7', pageCode: 'order.list', locale: 'en-US' }
const identity = (overrides: Partial<PageI18nIdentity> = {}): PageI18nIdentity => ({ ...permissionBinding(), snapshotExpiresAt: new Date(Date.now() + 60_000).toISOString(), ...overrides })
const bundle = (messages: Record<string, string>, overrides: Partial<PageI18nBundle> = {}): PageI18nBundle => ({
  pageCode: query.pageCode, locale: query.locale, defaultLocale: 'zh-CN', version: 'v1', messages,
  catalogScope: permissionBinding().catalogScope, catalogActivationVersion: '7', sourceVersions: { 'order-api': 'a'.repeat(64) },
  publishedOverrideRevisions: { common: '0', 'order.list': '1' }, diagnostics: [], ...overrides,
})
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, failed) => { resolve = done; reject = failed }); return { promise, resolve, reject } }
const privateCacheKeys = () => Object.keys(sessionStorage).filter(key => key.startsWith('stellar:page-i18n:v2:')
  && key !== 'stellar:page-i18n:v2:migrated')
const storedBundles = () => privateCacheKeys().filter(key => /^stellar:page-i18n:v2:[a-f0-9]{64}:bundle:[a-f0-9]{64}$/.test(key))
beforeEach(() => { vi.stubGlobal('crypto', webcrypto) })
afterEach(() => {
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('version-bound page i18n', () => {
  it('caches only the bound view and replaces messages on a translation-only publication', async () => {
    vi.useFakeTimers()
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'Orders', removed: 'Old' }))
      .mockResolvedValueOnce(bundle({ title: 'New orders' }, { version: 'v2', publishedOverrideRevisions: { common: '0', 'order.list': '2' } }))
      .mockResolvedValueOnce(bundle({ title: 'Latest' }, { version: 'v3', publishedOverrideRevisions: { common: '0', 'order.list': '3' } }))
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext(), cacheTtlMs: 1000 })
    loader.setIdentity(identity())
    const first = await loader.load(query)
    expect((await loader.load(query)).source).toBe('cache')
    const next = await loader.load(query, { refresh: true })
    expect(next.version).toBe('v2'); expect(next.messages).toEqual({ title: 'New orders' })
    expect(first.t('removed')).toBe('removed')
    await vi.advanceTimersByTimeAsync(1001)
    expect((await loader.load(query)).t('title')).toBe('Latest')
    expect(fetchBundle).toHaveBeenCalledTimes(3)
    loader.dispose()
  })

  it('deduplicates current loads and rejects a late failed request without clearing the replacement', async () => {
    const old = deferred<PageI18nBundle>(); const current = deferred<PageI18nBundle>()
    const fetchBundle = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity())
    const first = loader.load(query).catch(error => error)
    await vi.waitFor(() => expect(fetchBundle).toHaveBeenCalledTimes(1))
    const replacement = loader.load(query, { refresh: true })
    const concurrent = loader.load(query)
    old.reject({ status: 401 })
    expect(await first).toMatchObject({ name: 'AbortError' })
    current.resolve(bundle({ title: 'Published' }, { version: 'v2' }))
    expect((await replacement).t('title')).toBe('Published')
    expect((await concurrent).t('title')).toBe('Published')
    expect(fetchBundle).toHaveBeenCalledTimes(2)
    loader.dispose()
  })

  it('cancels only the caller that leaves a shared bundle load', async () => {
    const response = deferred<PageI18nBundle>()
    const started = deferred<AbortSignal>()
    const fetchBundle = vi.fn((_query: PageI18nQuery, { signal }: { signal: AbortSignal }) => {
      started.resolve(signal)
      return response.promise
    })
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity())
    const consumer = new AbortController()
    const abandoned = loader.load(query, { signal: consumer.signal }).catch(error => error)
    const remaining = loader.load(query)
    const transportSignal = await started.promise
    consumer.abort()
    expect(await abandoned).toMatchObject({ name: 'AbortError' })
    expect(transportSignal.aborted).toBe(false)
    response.resolve(bundle({ title: 'Shared' }))
    expect((await remaining).t('title')).toBe('Shared')
    expect(fetchBundle).toHaveBeenCalledTimes(1)
    loader.dispose()
  })

  it('drops late responses and all old translations immediately when auth requests are invalidated', async () => {
    const delayed = deferred<PageI18nBundle>()
    const requestContext = new AuthRequestContext()
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'Alice' })).mockReturnValueOnce(delayed.promise)
    const loader = createPageI18nLoader({ fetchBundle, requestContext })
    loader.setIdentity(identity())
    const shown = await loader.load(query)
    loader.setIdentity(identity({ snapshotExpiresAt: new Date(Date.now() + 120_000).toISOString() }))
    expect(shown.t('title')).toBe('Alice')
    const old = loader.load(query, { refresh: true }).catch(error => error)
    await vi.waitFor(() => expect(fetchBundle).toHaveBeenCalledTimes(2))
    requestContext.invalidate()
    expect(shown.t('title')).toBe('title')
    expect(privateCacheKeys()).toEqual([])
    delayed.resolve(bundle({ title: 'Late Alice' }))
    expect(await old).toMatchObject({ name: 'AbortError' })
    expect(privateCacheKeys()).toEqual([])
    await expect(loader.load(query)).rejects.toMatchObject({ name: 'AbortError' })
    expect(() => loader.setIdentity(identity())).toThrow('invalid or expired')
    loader.dispose()
  })

  it('retains live resources and pending loads through an early renewal of the same permission context', async () => {
    vi.useFakeTimers()
    const chinese = deferred<PageI18nBundle>()
    const started = deferred<void>()
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'Orders' })).mockImplementationOnce(() => {
      started.resolve()
      return chinese.promise
    })
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity({ snapshotExpiresAt: new Date(Date.now() + 1000).toISOString() }))
    const english = await loader.load(query)
    const chineseQuery = { ...query, locale: 'zh-CN' }
    const loadingChinese = loader.load(chineseQuery)
    void loadingChinese.catch(() => undefined)
    await started.promise
    await vi.advanceTimersByTimeAsync(500)

    loader.setIdentity(identity({ snapshotExpiresAt: new Date(Date.now() + 2000).toISOString() }))
    await vi.advanceTimersByTimeAsync(501)
    expect(english.t('title')).toBe('Orders')
    expect((await loader.load(query)).source).toBe('cache')
    chinese.resolve(bundle({ title: '订单' }, { locale: 'zh-CN' }))
    const chineseResult = await loadingChinese
    expect(chineseResult.source).toBe('remote')
    expect(chineseResult.t('title')).toBe('订单')
    expect(fetchBundle).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1499)
    expect(english.t('title')).toBe('title')
    expect(chineseResult.t('title')).toBe('title')
    await expect(loader.load(query)).rejects.toMatchObject({ name: 'AbortError' })
    loader.dispose()
  })

  it('honors an earlier deadline and never revives a cached translator after expiry', async () => {
    vi.useFakeTimers()
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'Old' })).mockResolvedValueOnce(bundle({ title: 'Fresh' }))
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity())
    const expired = await loader.load(query)
    loader.setIdentity(identity({ snapshotExpiresAt: new Date(Date.now() + 500).toISOString() }))
    expect(expired.t('title')).toBe('Old')

    // Resume after the deadline without running the old timeout callback yet.
    vi.setSystemTime(Date.now() + 501)
    await expect(loader.load(query)).rejects.toMatchObject({ name: 'AbortError' })
    loader.setIdentity(identity())
    expect(expired.t('title')).toBe('title')
    const fresh = await loader.load(query)
    expect(fresh.t('title')).toBe('Fresh')
    expect(expired.t('title')).toBe('title')
    expect(fetchBundle).toHaveBeenCalledTimes(2)
    loader.dispose()
  })

  it('isolates identity, authorization facts and catalog activation while retaining same-scope locale concurrency', async () => {
    const nextTenant = { ...permissionBinding().catalogScope, tenantId: '1002' }
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'First' }))
      .mockResolvedValueOnce(bundle({ title: 'Second' }, { catalogActivationVersion: '8' }))
      .mockResolvedValueOnce(bundle({ title: '中文' }, { catalogActivationVersion: '8', locale: 'zh-CN' }))
      .mockResolvedValueOnce(bundle({ title: 'Second tenant' }, { catalogActivationVersion: '8', catalogScope: nextTenant }))
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity())
    const first = await loader.load(query)
    loader.setIdentity(identity({ subject: 'bob', authVersion: '12', catalogVersion: '8' }))
    expect(first.t('title')).toBe('title')
    await expect(loader.load(query)).rejects.toThrow('catalog scope and version')
    const nextQuery = { ...query, catalogActivationVersion: '8' }
    const current = await loader.load(nextQuery)
    expect(current.t('title')).toBe('Second')
    expect((await loader.load({ ...nextQuery, locale: 'zh-CN' })).t('title')).toBe('中文')
    await expect(loader.load({ ...nextQuery, namespaceCode: 'other' })).rejects.toThrow('catalog scope and version')
    loader.setIdentity(identity({ subject: 'bob', authVersion: '12', catalogVersion: '8', catalogScope: nextTenant }))
    expect((await loader.load(nextQuery)).t('title')).toBe('Second tenant')
    expect(current.t('title')).toBe('title')
    loader.dispose()
  })

  it.each([401, 403, 409])('never falls back to private cached translations after status %s', async status => {
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'Private' })).mockRejectedValueOnce({ status })
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity())
    const previous = await loader.load(query)
    expect(storedBundles()).toHaveLength(1)
    const refresh = loader.load(query, { refresh: true, fallbackMessages: { title: 'Code default' } })
    const shared = loader.load(query)
    await Promise.all([expect(refresh).rejects.toMatchObject({ status }), expect(shared).rejects.toMatchObject({ status })])
    expect(previous.t('title')).toBe('title')
    expect(privateCacheKeys()).toEqual([])
    loader.dispose()
  })

  it('allows only same-context display fallbacks on availability failure without changing permissions', async () => {
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'Last published' })).mockRejectedValue({ status: 503 })
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity())
    await loader.load(query)
    const stale = await loader.load(query, { refresh: true })
    expect(stale.source).toBe('stale'); expect(stale.error).toEqual({ status: 503 })
    const fallback = await loader.load({ ...query, pageCode: 'order.other' }, { fallbackMessages: { title: 'Code default' } })
    expect(fallback.source).toBe('fallback'); expect(fallback.version).toBeNull()
    expect(stale.t('title')).toBe('Last published')
    loader.dispose()
  })

  it('expires text context and rejects a late bundle after its authoritative snapshot deadline', async () => {
    vi.useFakeTimers()
    const delayed = deferred<PageI18nBundle>()
    const loader = createPageI18nLoader({ fetchBundle: () => delayed.promise, requestContext: new AuthRequestContext() })
    loader.setIdentity(identity({ snapshotExpiresAt: new Date(Date.now() + 1000).toISOString() }))
    const pending = loader.load(query).catch(error => error)
    await vi.advanceTimersByTimeAsync(1001)
    delayed.resolve(bundle({ title: 'Too late' }))
    expect(await pending).toMatchObject({ name: 'AbortError' })
    loader.dispose()
  })

  it('uses JDK locale rules and rejects mismatched remote scope, versions and default locales', async () => {
    const fetchBundle = vi.fn().mockResolvedValueOnce(bundle({ title: 'Orders' }))
      .mockResolvedValueOnce(bundle({ title: 'Soviet tag preserved' }, { locale: 'en-SU' }))
      .mockResolvedValueOnce(bundle({ title: 'Wrong' }, { catalogActivationVersion: '6' }))
      .mockResolvedValueOnce(bundle({ title: 'Wrong' }, { defaultLocale: 'iw-IL' }))
    const loader = createPageI18nLoader({ fetchBundle, requestContext: new AuthRequestContext(), cacheTtlMs: 0 })
    loader.setIdentity(identity())
    await loader.load({ ...query, locale: 'en-us' })
    expect(fetchBundle.mock.calls[0][0].locale).toBe('en-US')
    await loader.load({ ...query, locale: 'en-SU' })
    expect(fetchBundle.mock.calls[1][0].locale).toBe('en-SU')
    loader.clear()
    await expect(loader.load(query)).rejects.toThrow('does not match')
    await expect(loader.load(query)).rejects.toThrow('does not match')
    await expect(loader.load({ ...query, locale: 'en_US' })).rejects.toThrow('locale is invalid')
    loader.dispose()
  })

  it('renders remote markup and interpolation as text without modifying global i18next resources', async () => {
    await i18next.init({ lng: 'en-US', resources: { 'en-US': { common: { title: 'Global' } } } })
    const loader = createPageI18nLoader({ requestContext: new AuthRequestContext(), fetchBundle: async () => bundle({
      'actions.create': 'Create {{name}}', markup: '<img src=x onerror=alert(1)>', nesting: '$t(title, {"ns":"common"})',
    }) })
    loader.setIdentity(identity())
    const page = await loader.load(query)
    const { container } = render(<div>{page.t('actions.create', { name: '<script>alert(1)</script>' })}{page.t('markup')}</div>)
    expect(screen.getByText('Create <script>alert(1)</script><img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(container.querySelector('script,img')).toBeNull()
    expect(page.t('nesting')).toContain('$t(')
    expect(i18next.t('title', { ns: 'common' })).toBe('Global')
    loader.dispose()
  })
})

describe('page bundle session cache', () => {
  const start = (fetchBundle: () => Promise<PageI18nBundle>, binding = identity(), requestContext = new AuthRequestContext(), cacheTtlMs?: number) => {
    const loader = createPageI18nLoader({ fetchBundle, requestContext, cacheTtlMs })
    loader.setIdentity({ ...binding, requestEpoch: requestContext.epoch })
    return loader
  }

  it('reuses validated text on reload under a new local epoch without storing authorization facts', async () => {
    const binding = identity({ subject: 'private-subject' })
    const response = { ...bundle({ title: 'Orders' }), accessToken: 'secret-token', permissionCodes: ['order:read'] }
    const first = start(async () => response, binding)
    await first.load(query)
    first.dispose()

    expect(storedBundles()).toHaveLength(1)
    const [key] = storedBundles()
    expect(key).toMatch(/^stellar:page-i18n:v2:[a-f0-9]{64}:bundle:[a-f0-9]{64}$/)
    const stored = sessionStorage.getItem(key)!
    expect(stored).toContain('Orders')
    for (const privateValue of [binding.subject, binding.issuer, 'rootRoleIds', 'permissionCodes', 'secret-token']) {
      expect(stored).not.toContain(privateValue)
    }
    const fetchBundle = vi.fn().mockRejectedValue(new Error('Unexpected request'))
    const context = new AuthRequestContext()
    context.invalidate()
    const next = createPageI18nLoader({ fetchBundle, requestContext: context })
    await expect(next.load(query)).rejects.toMatchObject({ name: 'AbortError' })
    next.setIdentity({ ...binding, requestEpoch: context.epoch })
    const cached = await next.load(query)
    expect(cached.source).toBe('cache')
    expect(cached.t('title')).toBe('Orders')
    expect(fetchBundle).not.toHaveBeenCalled()
    next.dispose()
  })

  it.each([[500, 500], [60_000, 120_000]])('re-reads a published override when the session deadline is %s ms', async (expiresIn, authorizationLifetime) => {
    vi.useFakeTimers()
    const now = Date.now()
    const binding = identity({ snapshotExpiresAt: new Date(now + authorizationLifetime).toISOString() })
    const first = start(async () => bundle({ title: 'Old publication' }), binding, undefined, 120_000)
    await first.load(query)
    first.dispose()

    vi.setSystemTime(now + expiresIn)
    const next = start(async () => bundle({ title: 'New publication' }, { version: 'v2', publishedOverrideRevisions: { 'order.list': '2' } }))
    const current = await next.load(query)
    expect(current.source).toBe('remote')
    expect(current.t('title')).toBe('New publication')
    next.dispose()
  })

  it.each([
    ['issuer', identity({ issuer: 'https://idp.example/alternate' })],
    ['subject', identity({ subject: 'bob' })],
    ['tenant', identity({ catalogScope: { ...permissionBinding().catalogScope, tenantId: '1002' } })],
    ['policy version', identity({ policyVersion: '14' })],
    ['authorization version', identity({ authVersion: '12' })],
    ['roles', identity({ activeRoleContext: { applicationCode: 'orders', rootRoleIds: ['20'], effectiveRoleIds: ['20', '23'] } })],
    ['catalog scope', identity({ catalogScope: { ...permissionBinding().catalogScope, catalogScopeId: '501' } })],
    ['activation version', identity({ catalogVersion: '8' })],
  ] as const)('never reuses a stored bundle after a change of %s', async (_change, changed) => {
    const first = start(async () => bundle({ title: 'Private' }))
    await first.load(query)
    first.dispose()
    expect(storedBundles()).toHaveLength(1)

    const response = bundle({ title: 'Current' }, { catalogScope: changed.catalogScope, catalogActivationVersion: changed.catalogVersion })
    const next = start(async () => response, changed)
    const current = await next.load({ ...query, catalogScopeId: changed.catalogScope.catalogScopeId, catalogActivationVersion: changed.catalogVersion })
    expect(current.source).toBe('remote')
    expect(current.t('title')).toBe('Current')
    next.dispose()
  })

  it.each([
    ['locale', { locale: 'zh-CN' }],
    ['scope', { catalogScope: { ...permissionBinding().catalogScope, tenantId: '1002' } }],
    ['diagnostics', { diagnostics: [{ pageCode: 'common', key: 'hint', reason: 12 }] }],
    ['unsafe message keys', { messages: { 'constructor.prototype': 'rejected' } }],
  ] as const)('ignores invalid stored %s and reads the remote bundle', async (_change, changed) => {
    const first = start(async () => bundle({ title: 'Original' }))
    await first.load(query)
    first.dispose()
    const [key] = storedBundles()
    const saved = JSON.parse(sessionStorage.getItem(key)!)
    sessionStorage.setItem(key, JSON.stringify({ ...saved, bundle: { ...saved.bundle, ...changed } }))

    const next = start(async () => bundle({ title: 'Authoritative' }))
    const current = await next.load(query)
    expect(current.source).toBe('remote')
    expect(current.t('title')).toBe('Authoritative')
    next.dispose()
  })

  it('lets an explicit remote refresh replace a restored bundle even at the same version', async () => {
    const first = start(async () => bundle({ title: 'Restored' }))
    await first.load(query)
    first.dispose()
    const next = start(async () => bundle({ title: 'Authoritative' }))
    expect((await next.load(query)).source).toBe('cache')
    expect((await next.load(query, { refresh: true })).t('title')).toBe('Authoritative')
    next.dispose()
  })

  it('keeps successful in-memory data when browser storage quota is exhausted', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota', 'QuotaExceededError') })
    const fetchBundle = vi.fn().mockResolvedValue(bundle({ title: 'Current' }))
    const loader = start(fetchBundle)
    expect((await loader.load(query)).t('title')).toBe('Current')
    expect((await loader.load(query)).source).toBe('cache')
    expect(fetchBundle).toHaveBeenCalledTimes(1)
    loader.dispose()
  })

  it('never writes an oversized bundle to browser storage', async () => {
    const messages = { title: 'a'.repeat(81 * 1024) }
    const loader = start(async () => bundle(messages))
    expect((await loader.load(query)).messages).toEqual(messages)
    expect(storedBundles()).toHaveLength(0)
    loader.dispose()
  })

  it('does not recreate browser cache from a response in flight after its scope is cleared', async () => {
    const response = deferred<PageI18nBundle>()
    const started = deferred<void>()
    const loader = start(() => {
      started.resolve()
      return response.promise
    })
    const loading = loader.load(query)
    await started.promise
    clearPageI18nSessionCache(identity())
    response.resolve(bundle({ title: 'Late page bundle' }))
    await loading
    expect(privateCacheKeys()).toEqual([])
    loader.dispose()
  })

  it('replaces the persisted scope lease and bundle after remount with a different role', async () => {
    const first = start(async () => bundle({ title: 'First role' }))
    await first.load(query)
    first.dispose()
    const [old] = storedBundles()
    const sibling = identity({ subject: 'another-user' })
    const other = start(async () => bundle({ title: 'Sibling account' }), sibling)
    await other.load(query)
    other.dispose()
    const [siblingKey] = storedBundles().filter(key => key !== old)

    const changed = identity({ activeRoleContext: { applicationCode: 'orders', rootRoleIds: ['22'], effectiveRoleIds: ['22'] } })
    const next = start(async () => bundle({ title: 'New role' }), changed)
    expect((await next.load(query)).source).toBe('remote')
    expect(sessionStorage.getItem(old)).toBeNull()
    expect(sessionStorage.getItem(siblingKey)).toContain('Sibling account')
    expect(storedBundles()).toHaveLength(2)
    next.dispose()
  })

  it('clears only session translation entries, including after the loader has been disposed', async () => {
    sessionStorage.setItem('preference', 'zh-CN')
    localStorage.setItem('preference', 'en-US')
    const loader = start(async () => bundle({ title: 'Private' }))
    await loader.load(query)
    loader.dispose()
    expect(storedBundles()).toHaveLength(1)
    clearPageI18nSessionCache()
    expect(storedBundles()).toHaveLength(1)
    clearPageI18nSessionCache(identity())
    expect(privateCacheKeys()).toEqual([])
    expect(sessionStorage.getItem('preference')).toBe('zh-CN')
    expect(localStorage.getItem('preference')).toBe('en-US')
    localStorage.removeItem('preference')
  })
})
