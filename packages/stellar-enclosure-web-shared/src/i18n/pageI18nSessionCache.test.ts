// @vitest-environment-options {"url": "https://locale.example/"}
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthRequestContext } from '../auth/authRequestContext'
import { permissionBinding } from '../test/permissionFixtures'
import type { PageI18nBundle } from './pageI18n'
import { clearPageI18nSessionCache, clearPageI18nSessionCacheForIdentity, maxSessionBundleAgeMs, readSessionBundle,
  sessionBundleAddress, trackPageI18nSessionCacheScope, writeSessionBundle } from './pageI18nSessionCache'

const a = permissionBinding()
const extra = (overrides: Partial<typeof a.catalogScope>) => {
  const catalogScope = { ...a.catalogScope, ...overrides }
  return permissionBinding({ catalogScope, activeRoleContext: { ...a.activeRoleContext, applicationCode: catalogScope.applicationCode } })
}
const b = extra({ applicationCode: 'inventory' })
const principal = { issuer: a.issuer, subject: a.subject, tenantId: a.catalogScope.tenantId }
type BundleAddress = NonNullable<Awaited<ReturnType<typeof sessionBundleAddress>>>
const persistBundle = (address: BundleAddress, binding: typeof a, pageCode: string, value: string) => {
  const bundle: PageI18nBundle = { pageCode, locale: 'en-US', defaultLocale: 'en-US', version: 'v1', messages: { title: value },
    catalogScope: binding.catalogScope, catalogActivationVersion: binding.catalogVersion, sourceVersions: {}, publishedOverrideRevisions: {}, diagnostics: [] }
  const now = Date.now()
  writeSessionBundle(address, bundle, now, now + maxSessionBundleAgeMs)
  return bundle
}
const storeBundle = async (binding: typeof a, pageCode = 'page.list', value = 'Orders') => {
  const address = await sessionBundleAddress(binding, pageCode, 'en-US')
  if (!address) throw new Error('Expected a session cache address')
  const bundle = persistBundle(address, binding, pageCode, value)
  return { address, bundle }
}
const read = (address: BundleAddress) => readSessionBundle(address, maxSessionBundleAgeMs)?.bundle
const scopedKeys = (address: BundleAddress) =>
  Object.keys(sessionStorage).filter(key => key.startsWith(address.leaseKey.slice(0, -':lease'.length)))
const pendingKeys = () => Object.keys(sessionStorage).filter(key => key.startsWith('stellar:page-i18n:v2:pending:'))
const delayDigests = () => {
  const pending: (() => void)[] = []
  const originalDigest = webcrypto.subtle.digest.bind(webcrypto.subtle)
  vi.stubGlobal('crypto', { randomUUID: webcrypto.randomUUID.bind(webcrypto), subtle: {
    digest: (...args: Parameters<typeof originalDigest>) => new Promise<ArrayBuffer>((resolve, reject) => {
      pending.push(() => { void originalDigest(...args).then(resolve, reject) })
    }),
  } })
  return {
    request: (binding: typeof a, pageCode: string) => {
      const start = pending.length
      const address = sessionBundleAddress(binding, pageCode, 'en-US')
      const digests = pending.slice(start)
      return { address, complete: () => digests.forEach(resolve => resolve()) }
    },
  }
}

beforeEach(() => { vi.stubGlobal('crypto', webcrypto) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear() })

describe('identity and catalog scoped session bundles', () => {
  it.each([
    ['application', b],
    ['environment', extra({ environment: 'staging' })],
    ['namespace', extra({ namespaceCode: 'admin' })],
    ['tenant', extra({ tenantId: '1002' })],
    ['issuer', permissionBinding({ issuer: 'https://idp.example/alternate' })],
    ['subject', permissionBinding({ subject: 'bob' })],
  ] as const)('keeps %s lease and data independent with identical page and locale', async (_dimension, other) => {
    const first = await storeBundle(a)
    const second = await storeBundle(other, 'page.list', 'Sibling')
    expect(first.address.leaseKey).not.toBe(second.address.leaseKey)
    expect(read(first.address)).toEqual(first.bundle)
    expect(read(second.address)).toEqual(second.bundle)
    clearPageI18nSessionCache(a)
    expect(scopedKeys(first.address)).toEqual([])
    expect(read(second.address)).toEqual(second.bundle)
  })

  it('clears only tracked scopes when one auth context invalidates, even after its loader unmounts', async () => {
    const first = await storeBundle(a)
    const second = await storeBundle(b)
    const firstAuth = new AuthRequestContext()
    const secondAuth = new AuthRequestContext()
    trackPageI18nSessionCacheScope(firstAuth, a)
    trackPageI18nSessionCacheScope(secondAuth, b)
    firstAuth.invalidate()
    expect(scopedKeys(first.address)).toEqual([])
    expect(read(second.address)).toEqual(second.bundle)
    const reactivated = await storeBundle(a)
    trackPageI18nSessionCacheScope(firstAuth, a)
    secondAuth.invalidate()
    expect(read(reactivated.address)).toEqual(reactivated.bundle)
    expect(scopedKeys(second.address)).toEqual([])
  })

  it('removes every scope for the exiting identity and leaves another user and preferences', async () => {
    const first = await storeBundle(a)
    const second = await storeBundle(b)
    const other = await storeBundle(permissionBinding({ subject: 'bob' }))
    sessionStorage.setItem('stellar.public-oauth.v1.portal-path-v1', 'unrelated PKCE fixture')
    sessionStorage.setItem('language', 'en-US')

    clearPageI18nSessionCacheForIdentity(principal)
    expect(scopedKeys(first.address)).toEqual([])
    expect(scopedKeys(second.address)).toEqual([])
    expect(read(other.address)).toEqual(other.bundle)
    expect(sessionStorage.getItem('stellar.public-oauth.v1.portal-path-v1')).toBe('unrelated PKCE fixture')
    expect(sessionStorage.getItem('language')).toBe('en-US')
  })

  it('does not recreate logout metadata or bundles when hashing completes after logout', async () => {
    const { request } = delayDigests()
    const old = request(a, 'page.list')
    const sibling = request(permissionBinding({ subject: 'bob' }), 'page.list')
    expect(pendingKeys()).toHaveLength(2)
    clearPageI18nSessionCacheForIdentity(principal)
    expect(pendingKeys()).toHaveLength(1)
    old.complete()
    sibling.complete()
    await expect(old.address).resolves.toBeUndefined()
    await expect(sibling.address).resolves.toMatchObject({ key: expect.stringContaining(':bundle:') })
    expect(pendingKeys()).toEqual([])
    expect(Object.keys(sessionStorage).filter(key => key.endsWith(':lease'))).toHaveLength(1)
  })

  it('fences the first scope lease against an older binding whose hash finishes late', async () => {
    const { request } = delayDigests()
    const next = permissionBinding({ authVersion: '12' })
    const old = request(a, 'page.list')
    const current = request(next, 'page.list')
    const concurrent = request(next, 'page.detail')
    expect(Object.keys(sessionStorage).filter(key => key.endsWith(':lease'))).toEqual([])

    current.complete()
    const currentAddress = await current.address
    if (!currentAddress) throw new Error('Expected the latest binding to receive a lease')
    const currentBundle = persistBundle(currentAddress, next, 'page.list', 'Current')
    old.complete()
    await expect(old.address).resolves.toBeUndefined()
    expect(read(currentAddress)).toEqual(currentBundle)

    concurrent.complete()
    const concurrentAddress = await concurrent.address
    if (!concurrentAddress) throw new Error('Expected a concurrent load to share the lease')
    expect(concurrentAddress.lease).toBe(currentAddress.lease)
    const concurrentBundle = persistBundle(concurrentAddress, next, 'page.detail', 'Detail')
    expect(read(concurrentAddress)).toEqual(concurrentBundle)
    expect(read(currentAddress)).toEqual(currentBundle)
  })

  it('does not open a scope lease from a hash delayed beyond its ticket deadline', async () => {
    vi.useFakeTimers()
    const { request } = delayDigests()
    const delayed = request(a, 'page.list')
    vi.setSystemTime(Date.now() + maxSessionBundleAgeMs)
    delayed.complete()
    await expect(delayed.address).resolves.toBeUndefined()
    expect(pendingKeys()).toEqual([])
    expect(Object.keys(sessionStorage).filter(key => key.endsWith(':lease'))).toEqual([])
  })

  it('rejects old responses after a lease expiry and after the next lease is issued', async () => {
    vi.useFakeTimers()
    const initial = await storeBundle(a)
    vi.setSystemTime(Date.now() + maxSessionBundleAgeMs)
    expect(read(initial.address)).toBeUndefined()
    const replacement = await storeBundle(a, 'page.list', 'Replacement')
    expect(initial.address.lease).not.toBe(replacement.address.lease)
    const now = Date.now()
    writeSessionBundle(initial.address, initial.bundle, now, now + maxSessionBundleAgeMs)
    expect(read(replacement.address)).toEqual(replacement.bundle)
  })

  it('enforces the per-scope bundle quota without evicting or renewing a sibling lease', async () => {
    const sibling = await storeBundle(b)
    const first = await storeBundle(a, 'page.0')
    const otherPages = await Promise.all(Array.from({ length: 26 }, (_, page) => storeBundle(a, 'page.' + (page + 1))))
    expect(scopedKeys(first.address)).toHaveLength(25) // 24 bundles and their lease
    expect(otherPages.filter(page => read(page.address) !== undefined)).toHaveLength(24)
    expect(read(first.address)).toBeUndefined()
    expect((await sessionBundleAddress(b, 'page.list', 'en-US'))?.lease).toBe(sibling.address.lease)
    expect(read(sibling.address)).toEqual(sibling.bundle)
  })

  it('purges v1 once without touching other namespaces or promoting legacy contents', async () => {
    const legacyLease = 'stellar:page-i18n:v1:lease'
    const legacyBundle = 'stellar:page-i18n:v1:' + 'a'.repeat(64)
    sessionStorage.setItem(legacyLease, 'old lease')
    sessionStorage.setItem(legacyBundle, 'old private translations')
    sessionStorage.setItem('other', 'untouched')
    const first = await storeBundle(a)
    expect(sessionStorage.getItem(legacyLease)).toBeNull()
    expect(sessionStorage.getItem(legacyBundle)).toBeNull()
    expect(sessionStorage.getItem('other')).toBe('untouched')
    const remove = vi.spyOn(Storage.prototype, 'removeItem')
    await storeBundle(b)
    expect(remove.mock.calls.some(([key]) => key.startsWith('stellar:page-i18n:v1:'))).toBe(false)
    expect(read(first.address)).toEqual(first.bundle)
  })

  it('rejects malformed and removed storage without exposing another scope', async () => {
    const first = await storeBundle(a)
    const second = await storeBundle(b)
    sessionStorage.setItem(first.address.key, '{bad json')
    expect(read(first.address)).toBeUndefined()
    expect(sessionStorage.getItem(first.address.key)).toBeNull()
    expect(read(second.address)).toEqual(second.bundle)
    sessionStorage.clear()
    const now = Date.now()
    writeSessionBundle(first.address, first.bundle, now, now + maxSessionBundleAgeMs)
    expect(sessionStorage.length).toBe(0)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Storage disabled', 'SecurityError') })
    await expect(sessionBundleAddress(a, 'page.list', 'en-US')).resolves.toBeUndefined()
    expect(() => clearPageI18nSessionCache(a)).not.toThrow()
  })
})
