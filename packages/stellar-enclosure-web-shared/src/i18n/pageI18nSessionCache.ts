import type { AuthRequestContext } from '../auth/authRequestContext'
import { catalogScopeKey, isCatalogScope, permissionBindingKey, type PermissionSnapshotBinding } from '../permissions/permissionSnapshot'
import type { PageI18nBundle } from './pageI18n'

const legacyPrefix = 'stellar:page-i18n:v1:'
const prefix = 'stellar:page-i18n:v2:'
const migrationKey = prefix + 'migrated'
const pendingPrefix = prefix + 'pending:'
const leaseSuffix = ':lease'
const bundlePrefix = ':bundle:'
const maxEntries = 24
const maxEntryLength = 80 * 1024
export const maxSessionBundleAgeMs = 60_000

export type PageI18nSessionCacheScope = Pick<PermissionSnapshotBinding, 'issuer' | 'subject' | 'catalogScope'>
interface Principal {
  readonly issuer: string
  readonly tenantId: string
  readonly subject: string
}
interface ScopeOwner {
  readonly principal: string
  readonly catalog: string
}
interface ScopeLease extends ScopeOwner {
  readonly lease: string
  readonly expiresAt: number
  readonly bindingDigest: string
  readonly order: number
}
interface SessionBundleAddress {
  readonly key: string
  readonly leaseKey: string
  readonly lease: string
}
interface StoredBundle {
  readonly loadedAt: number
  readonly bundle: unknown
}

const principalKey = ({ issuer, tenantId, subject }: Principal) => JSON.stringify([issuer, tenantId, subject])
const scopeOwner = (scope: PageI18nSessionCacheScope): ScopeOwner => ({
  principal: principalKey({ issuer: scope.issuer, tenantId: scope.catalogScope.tenantId, subject: scope.subject }),
  catalog: catalogScopeKey(scope.catalogScope),
})

/** An unbound caller has no authority to clear another loader's session cache. */
export const clearPageI18nSessionCache = (scope?: PageI18nSessionCacheScope): void => {
  if (!scope || !isCatalogScope(scope.catalogScope)) return
  const owner = scopeOwner(scope)
  clearMatching(owner.principal, owner.catalog)
}

/** The Portal calls this only for the verified identity whose SSO logout succeeded. */
export const clearPageI18nSessionCacheForIdentity = (principal?: Principal): void => {
  if (principal) clearMatching(principalKey(principal))
}

type ContextOwners = Map<string, ScopeOwner & { readonly bindingKey: string }>
const contextOwners = new WeakMap<AuthRequestContext, ContextOwners>()

/** Keep the scope attached to this auth context across page unmounts and remounts. */
export const trackPageI18nSessionCacheScope = (context: AuthRequestContext, binding: PermissionSnapshotBinding): void => {
  const owner = scopeOwner(binding)
  let owners = contextOwners.get(context)
  if (!owners) {
    const tracked: ContextOwners = new Map()
    const unsubscribe = context.subscribe(() => {
      unsubscribe()
      contextOwners.delete(context)
      for (const entry of tracked.values()) clearMatching(entry.principal, entry.catalog)
    })
    owners = tracked
    contextOwners.set(context, owners)
  }
  const key = JSON.stringify([owner.principal, owner.catalog])
  const bindingKey = permissionBindingKey(binding)
  const previous = owners.get(key)
  if (previous && previous.bindingKey !== bindingKey) clearMatching(owner.principal, owner.catalog)
  owners.set(key, { ...owner, bindingKey })
}

export const sessionBundleAddress = async (binding: PermissionSnapshotBinding, pageCode: string, locale: string,
  signal?: AbortSignal): Promise<SessionBundleAddress | undefined> => {
  try {
    const crypto = window.crypto
    if (!crypto.subtle || signal?.aborted) return undefined
    const storage = window.sessionStorage
    migrate(storage)
    const owner = scopeOwner(binding)
    const ticket = pendingPrefix + crypto.randomUUID()
    // A sibling iframe has its own SDK instance. Register the pending lookup before
    // Web Crypto yields. Its scope-local start order fences an older binding even
    // if that binding's hash finishes after the first lease was installed.
    const expiresAt = Date.now() + maxSessionBundleAgeMs
    const order = nextOrder(storage, owner)
    if (!Number.isSafeInteger(order)) return undefined
    const pending = JSON.stringify({ ...owner, order, expiresAt })
    storage.setItem(ticket, pending)
    try {
      const bindingKey = permissionBindingKey(binding)
      const [scope, entry, bindingDigest] = await Promise.all([
        digest(crypto, [binding.issuer, binding.catalogScope.tenantId, binding.subject, owner.catalog]),
        digest(crypto, [bindingKey, pageCode, locale]),
        digest(crypto, [bindingKey]),
      ])
      if (signal?.aborted || expiresAt <= Date.now() || storage.getItem(ticket) !== pending) return undefined
      const namespace = prefix + scope
      const leaseKey = namespace + leaseSuffix
      const savedLease = readLease(storage, leaseKey)
      let lease = savedLease?.principal === owner.principal && savedLease.catalog === owner.catalog ? savedLease : undefined
      if (lease && lease.bindingDigest !== bindingDigest && order < lease.order) return undefined
      if (!lease || lease.bindingDigest !== bindingDigest) {
        removeScope(storage, leaseKey)
        lease = { ...owner, bindingDigest, order, lease: crypto.randomUUID(), expiresAt: Date.now() + maxSessionBundleAgeMs }
        storage.setItem(leaseKey, JSON.stringify(lease))
      } else if (order > lease.order) {
        lease = { ...lease, order }
        storage.setItem(leaseKey, JSON.stringify(lease))
      }
      return { key: namespace + bundlePrefix + entry, leaseKey, lease: lease.lease }
    } finally { storage.removeItem(ticket) }
  } catch { return undefined }
}

export const readSessionBundle = (address: SessionBundleAddress, ttlMs: number): StoredBundle | undefined => {
  try {
    const storage = window.sessionStorage
    if (!activeLease(storage, address)) return undefined
    const { key } = address
    const raw = storage.getItem(key)
    if (raw === null) return undefined
    const saved: unknown = raw.length <= maxEntryLength ? JSON.parse(raw) : null
    const now = Date.now()
    if (!record(saved) || Object.keys(saved).length !== 4 || saved.key !== key || !isTime(saved.loadedAt) || !isTime(saved.expiresAt)
      || saved.loadedAt > now || now - saved.loadedAt >= ttlMs || saved.expiresAt <= now
      || saved.expiresAt > saved.loadedAt + maxSessionBundleAgeMs) {
      storage.removeItem(key)
      return undefined
    }
    return { loadedAt: saved.loadedAt, bundle: saved.bundle }
  } catch {
    removeSessionBundle(address)
    return undefined
  }
}

export const writeSessionBundle = (address: SessionBundleAddress, bundle: PageI18nBundle, loadedAt: number, expiresAt: number): void => {
  try {
    const storage = window.sessionStorage
    const lease = activeLease(storage, address)
    if (!lease) return
    const { key, leaseKey } = address
    const deadline = Math.floor(Math.min(expiresAt, lease.expiresAt))
    const serialized = JSON.stringify({ key, loadedAt, expiresAt: deadline, bundle })
    if (deadline <= loadedAt || serialized.length > maxEntryLength) {
      storage.removeItem(key)
      return
    }
    const namespace = leaseKey.slice(0, -leaseSuffix.length)
    const otherKeys = keysWithPrefix(storage, namespace + bundlePrefix).filter(stored => stored !== key)
    for (const excessKey of otherKeys.slice(0, Math.max(0, otherKeys.length - maxEntries + 1))) {
      storage.removeItem(excessKey)
    }
    storage.setItem(key, serialized)
  } catch { /* A full or disabled browser cache cannot interrupt translation loads. */ }
}

export const removeSessionBundle = (address: SessionBundleAddress): void => {
  try {
    const storage = window.sessionStorage
    if (activeLease(storage, address)) storage.removeItem(address.key)
  } catch { /* Storage is optional. */ }
}

const migrate = (storage: Storage): void => {
  if (storage.getItem(migrationKey) === '1') return
  for (const key of keysWithPrefix(storage, legacyPrefix)) storage.removeItem(key)
  storage.setItem(migrationKey, '1')
}

const clearMatching = (principal: string, catalog?: string): void => {
  try {
    const storage = window.sessionStorage
    migrate(storage)
    for (const { key } of matchingMetadata(storage, principal, catalog)) {
      if (key.startsWith(pendingPrefix)) storage.removeItem(key)
      else removeScope(storage, key)
    }
  } catch { /* Session storage may be disabled. */ }
}

const removeScope = (storage: Storage, leaseKey: string): void => {
  storage.removeItem(leaseKey)
  const namespace = leaseKey.slice(0, -leaseSuffix.length)
  for (const key of keysWithPrefix(storage, namespace + bundlePrefix)) storage.removeItem(key)
}

const activeLease = (storage: Storage, address: SessionBundleAddress): ScopeLease | undefined => {
  const lease = readLease(storage, address.leaseKey)
  return lease?.lease === address.lease ? lease : undefined
}

const readLease = (storage: Storage, leaseKey: string): ScopeLease | undefined => {
  const value = metadata(storage, leaseKey)
  if (value && typeof value.principal === 'string' && typeof value.catalog === 'string' && typeof value.lease === 'string'
    && typeof value.bindingDigest === 'string' && isTime(value.expiresAt) && value.expiresAt > Date.now() && isTime(value.order)) {
    return { principal: value.principal, catalog: value.catalog, lease: value.lease, expiresAt: value.expiresAt,
      bindingDigest: value.bindingDigest, order: value.order }
  }
}

const nextOrder = (storage: Storage, owner: ScopeOwner): number => {
  const now = Date.now()
  let order = 0
  for (const { value } of matchingMetadata(storage, owner.principal, owner.catalog)) {
    if (isTime(value.expiresAt) && value.expiresAt > now && isTime(value.order)) order = Math.max(order, value.order)
  }
  return order + 1
}

const matchingMetadata = (storage: Storage, principal: string, catalog?: string) => {
  const matches = []
  for (const key of keysWithPrefix(storage, prefix)) {
    if (!key.startsWith(pendingPrefix) && !key.endsWith(leaseSuffix)) continue
    const value = metadata(storage, key)
    if (value?.principal === principal && (catalog === undefined || value.catalog === catalog)) matches.push({ key, value })
  }
  return matches
}

const metadata = (storage: Storage, key: string): Record<string, unknown> | undefined => {
  const raw = storage.getItem(key)
  try {
    const value: unknown = raw !== null && raw.length <= 16_000 ? JSON.parse(raw) : null
    return record(value) ? value : undefined
  } catch { return undefined }
}

const digest = async (crypto: Crypto, value: readonly string[]): Promise<string> => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

const keysWithPrefix = (storage: Storage, keyPrefix: string): string[] => {
  const keys: string[] = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (key?.startsWith(keyPrefix)) keys.push(key)
  }
  return keys
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)
