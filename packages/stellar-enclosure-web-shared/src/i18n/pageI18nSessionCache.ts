import { permissionBindingKey, type PermissionSnapshotBinding } from '../permissions/permissionSnapshot'
import type { PageI18nBundle } from './pageI18n'

const prefix = 'stellar:page-i18n:v1:'
const leaseKey = prefix + 'lease'
const maxEntries = 24
const maxEntryLength = 80 * 1024
export const maxSessionBundleAgeMs = 60_000

export const clearPageI18nSessionCache = (): void => {
  try {
    const storage = window.sessionStorage
    storage.removeItem(leaseKey)
    for (const key of ownKeys(storage)) storage.removeItem(key)
  } catch { /* Session storage can be disabled by the browser. */ }
}

interface SessionBundleAddress {
  readonly key: string
  readonly lease: string
}

export const sessionBundleAddress = async (binding: PermissionSnapshotBinding, pageCode: string, locale: string): Promise<SessionBundleAddress | undefined> => {
  try {
    const crypto = window.crypto
    if (!crypto.subtle) return undefined
    const storage = window.sessionStorage
    let lease = storage.getItem(leaseKey)
    if (lease === null) {
      lease = crypto.randomUUID()
      storage.setItem(leaseKey, lease)
    }
    const bytes = new TextEncoder().encode(JSON.stringify([permissionBindingKey(binding), pageCode, locale]))
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const key = prefix + Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
    return { key, lease }
  } catch { return undefined }
}

interface StoredBundle {
  readonly loadedAt: number
  readonly bundle: unknown
}

export const readSessionBundle = ({ key, lease }: SessionBundleAddress, ttlMs: number): StoredBundle | undefined => {
  try {
    const storage = window.sessionStorage
    if (storage.getItem(leaseKey) !== lease) return undefined
    const raw = storage.getItem(key)
    if (raw === null) return undefined
    const saved = raw.length <= maxEntryLength ? JSON.parse(raw) : null
    const now = Date.now()
    if (!saved || Object.keys(saved).length !== 4 || saved.key !== key || !Number.isSafeInteger(saved.loadedAt) || !Number.isSafeInteger(saved.expiresAt)
      || saved.loadedAt > now || now - saved.loadedAt >= ttlMs || saved.expiresAt <= now
      || saved.expiresAt > saved.loadedAt + maxSessionBundleAgeMs) {
      storage.removeItem(key)
      return undefined
    }
    return { loadedAt: saved.loadedAt, bundle: saved.bundle }
  } catch {
    removeSessionBundle({ key, lease })
    return undefined
  }
}

export const writeSessionBundle = ({ key, lease }: SessionBundleAddress, bundle: PageI18nBundle, loadedAt: number, expiresAt: number): void => {
  try {
    const storage = window.sessionStorage
    // A logout elsewhere in this tab can clear storage while this request is in flight.
    if (storage.getItem(leaseKey) !== lease) return
    const deadline = Math.floor(expiresAt)
    const serialized = JSON.stringify({ key, loadedAt, expiresAt: deadline, bundle })
    if (deadline <= loadedAt || serialized.length > maxEntryLength) {
      storage.removeItem(key)
      return
    }
    const otherKeys = ownKeys(storage).filter(stored => stored !== key && stored !== leaseKey)
    for (const excessKey of otherKeys.slice(0, Math.max(0, otherKeys.length - maxEntries + 1))) {
      storage.removeItem(excessKey)
    }
    storage.setItem(key, serialized)
  } catch { /* Do not interrupt translation loads if the origin has exhausted its quota. */ }
}

export const removeSessionBundle = ({ key, lease }: SessionBundleAddress): void => {
  try {
    const storage = window.sessionStorage
    if (storage.getItem(leaseKey) === lease) storage.removeItem(key)
  } catch { /* Storage is optional. */ }
}

const ownKeys = (storage: Storage): string[] => {
  const keys: string[] = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (key?.startsWith(prefix)) keys.push(key)
  }
  return keys
}
