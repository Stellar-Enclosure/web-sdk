export const STELLAR_CSRF_HEADER = 'X-CSRF'
export const STELLAR_CSRF_HEADER_VALUE = '1'
export const BFF_AUTH_LOGIN_PATH = '/bff/auth/login'
export const BFF_AUTH_ME_PATH = '/bff/auth/me'
export const BFF_AUTH_LOGOUT_PATH = '/bff/auth/logout'

export const TIANQUAN_SESSION_ISSUER = 'https://control.stellar.k8s.internal.egon.top/tianquan'
export const TIANQUAN_AUTH_BROADCAST_CHANNEL = 'stellar.tianquan.auth'

export interface StellarSessionIdentity {
  readonly issuer: string
  readonly subject: string
  readonly tenantId: string
  readonly tenantCode?: string
  readonly clientId?: string
  readonly resource?: string
  readonly accessExpiresAt: number
  readonly username?: string
  readonly displayName?: string
}

export type PublicOAuthIdentity = StellarSessionIdentity

export type StellarAuthErrorCode =
  | 'AUTHORIZATION_REQUIRED'
  | 'FORBIDDEN'
  | 'SESSION_EXPIRED'
  | string

export type PublicOAuthErrorCode = StellarAuthErrorCode

export class StellarAuthError extends Error {
  constructor(
    readonly code: StellarAuthErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'StellarAuthError'
  }
}

export { StellarAuthError as PublicOAuthError }

export interface TianquanSessionProfile {
  readonly tenantId: string
  readonly tenantCode: string
  readonly superAdmin: boolean
  readonly userId?: string
  readonly staffId?: string
  readonly username: string
  readonly displayName: string
  readonly avatarUrl?: string
  readonly subscribedApps: readonly string[]
  readonly subscribedAppCatalog?: readonly unknown[]
  readonly roleCodes: readonly string[]
  readonly roleNames: readonly string[]
  readonly pageCodes: readonly string[]
  readonly actionCodes: readonly string[]
  readonly permissions: readonly string[]
  readonly sessionExpiresAt?: string
}

export interface StellarTianquanAuthBridge {
  readonly getTenantCode: () => string
  readonly getSessionProfile?: () => TianquanSessionProfile | null
  readonly redirectToLogin?: (returnTo?: string) => void
}

export interface StellarWindowRuntimeConfig {
  readonly apiBaseUrl?: string
  readonly permissionEnvironment?: string
  readonly permissionNamespace?: string
}

interface HostAwareWindow extends Window {
  __STELLAR_TIANQUAN_AUTH__?: StellarTianquanAuthBridge
  __STELLAR_CONFIG__?: StellarWindowRuntimeConfig
  __POWERED_BY_WUJIE__?: boolean
  __WUJIE_RAW_WINDOW__?: HostAwareWindow
  $wujie?: {
    props?: {
      embedded?: boolean
      workbenchHost?: unknown
      tianshuLocaleHost?: unknown
    }
  }
}

export interface LoadTianquanSessionProfileOptions {
  readonly appCode?: string
  readonly signal?: AbortSignal
  readonly forceNetwork?: boolean
  readonly fetch?: typeof globalThis.fetch
}

export interface TianquanProfileInspectionResult {
  readonly status: 'ok' | 'unauthenticated' | 'forbidden'
  readonly profile: TianquanSessionProfile | null
  readonly httpStatus?: number
}

export interface LogoutTianquanSessionOptions {
  readonly redirectToPortal?: boolean
  readonly redirectToLogin?: boolean
  readonly portalLoginUrl?: string
  readonly navigate?: (url: string) => void
  readonly fetch?: typeof globalThis.fetch
}

export interface BuildStellarAuthHeadersOptions {
  readonly appCode?: string
  readonly signal?: AbortSignal
}

export type TianquanAuthBroadcastEvent =
  | { readonly type: 'LOGGED_OUT' }
  | { readonly type: 'SESSION_UPDATED' }

let broadcastChannel: BroadcastChannel | null = null
const sessionListeners = new Set<(event: TianquanAuthBroadcastEvent) => void>()

function isAuthBroadcastEvent(value: unknown): value is TianquanAuthBroadcastEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    Object.keys(record).length === 1 &&
    (record.type === 'LOGGED_OUT' || record.type === 'SESSION_UPDATED')
  )
}

function notifySessionListeners(event: TianquanAuthBroadcastEvent): void {
  for (const listener of sessionListeners) {
    listener(event)
  }
}

function ensureBroadcastChannel(): BroadcastChannel | null {
  if (broadcastChannel) return broadcastChannel
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    const channel = new BroadcastChannel(TIANQUAN_AUTH_BROADCAST_CHANNEL)
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (!isAuthBroadcastEvent(event.data)) return
      notifySessionListeners(event.data)
    }
    broadcastChannel = channel
    return channel
  } catch {
    return null
  }
}

function postSessionBroadcast(event: TianquanAuthBroadcastEvent): void {
  const channel = ensureBroadcastChannel()
  if (!channel) return
  try {
    channel.postMessage(event)
  } catch {
    // Ignore BroadcastChannel post errors in restricted contexts
  }
}

export function subscribeTianquanSessionEvents(
  listener: (event: TianquanAuthBroadcastEvent) => void,
): () => void {
  sessionListeners.add(listener)
  ensureBroadcastChannel()
  return () => {
    sessionListeners.delete(listener)
  }
}

export function broadcastTianquanSessionUpdated(): void {
  const event: TianquanAuthBroadcastEvent = { type: 'SESSION_UPDATED' }
  postSessionBroadcast(event)
  notifySessionListeners(event)
}

export function isEmbeddedInPortal(): boolean {
  if (typeof window === 'undefined') return false
  const win = window as HostAwareWindow
  return win.__POWERED_BY_WUJIE__ === true || win.$wujie?.props?.embedded === true
}

export function findTianquanHostBridge(): StellarTianquanAuthBridge | null {
  if (typeof window === 'undefined') return null
  const win = window as HostAwareWindow
  if (win.__STELLAR_TIANQUAN_AUTH__) {
    return win.__STELLAR_TIANQUAN_AUTH__
  }
  try {
    if (win.parent && win.parent !== window) {
      const parentBridge = (win.parent as HostAwareWindow).__STELLAR_TIANQUAN_AUTH__
      if (parentBridge) return parentBridge
    }
  } catch {
    // Ignore cross-origin parent restrictions
  }
  try {
    const rawParent = win.__WUJIE_RAW_WINDOW__?.parent as HostAwareWindow | undefined
    if (rawParent?.__STELLAR_TIANQUAN_AUTH__) {
      return rawParent.__STELLAR_TIANQUAN_AUTH__
    }
  } catch {
    // Ignore sandbox restrictions
  }
  return null
}

function isSafeRelativeReturnPath(candidate: string | undefined): candidate is string {
  if (typeof candidate !== 'string' || candidate.length === 0) return false
  if (
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    candidate.startsWith('/\\')
  ) {
    return false
  }
  for (let i = 0; i < candidate.length; i += 1) {
    const code = candidate.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return false
  }
  return true
}

export function sanitizeBffReturnTo(returnTo?: string): string {
  const trimmed = typeof returnTo === 'string' ? returnTo.trim() : undefined
  if (isSafeRelativeReturnPath(trimmed)) {
    return trimmed
  }
  if (typeof window !== 'undefined' && window.location) {
    const current = `${window.location.pathname ?? ''}${window.location.search ?? ''}${window.location.hash ?? ''}`
    if (isSafeRelativeReturnPath(current)) {
      return current
    }
  }
  return '/portal/'
}

export function buildBffLoginUrl(returnTo?: string): string {
  return `${BFF_AUTH_LOGIN_PATH}?return_to=${encodeURIComponent(sanitizeBffReturnTo(returnTo))}`
}

function assignTopLevelLocation(url: string, navigate?: (url: string) => void): void {
  if (navigate) {
    navigate(url)
    return
  }
  if (typeof window === 'undefined') return
  const win = window as HostAwareWindow
  const candidates: Array<Window | undefined> = [
    win.__WUJIE_RAW_WINDOW__?.parent,
    win.top ?? undefined,
    win,
  ]
  for (const target of candidates) {
    if (!target) continue
    try {
      if (typeof target.location?.assign === 'function') {
        target.location.assign(url)
        return
      }
    } catch {
      // Fall back when cross-origin frame restrictions block parent/top location
    }
  }
}

export function redirectToBffLogin(
  returnTo?: string,
  navigate?: (url: string) => void,
): void {
  const bridge = findTianquanHostBridge()
  if (bridge?.redirectToLogin) {
    bridge.redirectToLogin(returnTo)
    return
  }
  assignTopLevelLocation(buildBffLoginUrl(returnTo), navigate)
}

export function getStellarCsrfHeaders(): Record<string, string> {
  return {
    [STELLAR_CSRF_HEADER]: STELLAR_CSRF_HEADER_VALUE,
  }
}

export async function buildStellarAuthHeaders(
  _options?: BuildStellarAuthHeadersOptions,
): Promise<Record<string, string>> {
  void _options
  return getStellarCsrfHeaders()
}

function cleanStringArray(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim()
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed)
        out.push(trimmed)
      }
    }
  }
  return out
}

interface RawBffMePayload {
  readonly tenantId?: number | string
  readonly tenantCode?: string
  readonly superAdmin?: boolean
  readonly userId?: number | string
  readonly staffId?: number | string
  readonly username?: string
  readonly displayName?: string
  readonly realName?: string
  readonly avatarUrl?: string
  readonly subscribedApps?: readonly unknown[]
  readonly subscribedAppCatalog?: readonly unknown[]
  readonly roleCodes?: readonly unknown[]
  readonly roleNames?: readonly unknown[]
  readonly pageCodes?: readonly unknown[]
  readonly actionCodes?: readonly unknown[]
  readonly actions?: readonly unknown[]
  readonly permissions?: readonly unknown[]
  readonly sessionExpiresAt?: string
}

interface RawBffMeResponse {
  readonly success?: boolean
  readonly data?: RawBffMePayload
}

function sanitizeSessionProfile(raw: RawBffMePayload): TianquanSessionProfile | null {
  if (
    raw.tenantId === undefined ||
    raw.tenantId === null ||
    String(raw.tenantId).trim() === ''
  ) {
    return null
  }

  const tenantId = String(raw.tenantId).trim()
  const hostTenant = findTianquanHostBridge()?.getTenantCode?.()?.trim() ?? ''
  const tenantCode =
    (typeof raw.tenantCode === 'string' && raw.tenantCode.trim()) ||
    hostTenant ||
    (tenantId === '1' ? 'control' : '')
  const superAdmin = Boolean(raw.superAdmin)
  const username =
    typeof raw.username === 'string' && raw.username.trim() ? raw.username.trim() : 'admin'
  const displayName =
    (typeof raw.displayName === 'string' && raw.displayName.trim()) ||
    (typeof raw.realName === 'string' && raw.realName.trim()) ||
    username
  const avatarUrl =
    typeof raw.avatarUrl === 'string' && raw.avatarUrl.trim()
      ? raw.avatarUrl.trim()
      : undefined
  const subscribedApps = cleanStringArray(raw.subscribedApps)
  const subscribedAppCatalog = Array.isArray(raw.subscribedAppCatalog)
    ? [...raw.subscribedAppCatalog]
    : undefined
  const roleCodes = cleanStringArray(raw.roleCodes)
  const roleNames = cleanStringArray(raw.roleNames)
  const pageCodes = cleanStringArray(raw.pageCodes)
  const actionCodes = cleanStringArray(raw.actionCodes ?? raw.actions)
  const explicitPermissions = cleanStringArray(raw.permissions)
  const permissions = cleanStringArray([
    ...explicitPermissions,
    ...actionCodes,
    ...cleanStringArray(raw.actions),
  ])
  const sessionExpiresAt =
    typeof raw.sessionExpiresAt === 'string' && raw.sessionExpiresAt.trim()
      ? raw.sessionExpiresAt.trim()
      : undefined

  return {
    tenantId,
    tenantCode,
    superAdmin,
    ...(raw.userId !== undefined && raw.userId !== null && String(raw.userId).trim() !== ''
      ? { userId: String(raw.userId).trim() }
      : {}),
    ...(raw.staffId !== undefined && raw.staffId !== null && String(raw.staffId).trim() !== ''
      ? { staffId: String(raw.staffId).trim() }
      : {}),
    username,
    displayName,
    ...(avatarUrl ? { avatarUrl } : {}),
    subscribedApps,
    ...(subscribedAppCatalog !== undefined ? { subscribedAppCatalog } : {}),
    roleCodes,
    roleNames,
    pageCodes,
    actionCodes,
    permissions,
    ...(sessionExpiresAt ? { sessionExpiresAt } : {}),
  }
}

function evaluateProfileForApp(
  profile: TianquanSessionProfile,
  appCode?: string,
  httpStatus?: number,
): TianquanProfileInspectionResult {
  const cleanAppCode = appCode?.trim()
  const isAllowed =
    profile.superAdmin || !cleanAppCode || profile.subscribedApps.includes(cleanAppCode)
  return {
    status: isAllowed ? 'ok' : 'forbidden',
    profile,
    ...(httpStatus !== undefined ? { httpStatus } : {}),
  }
}

export async function inspectTianquanSessionProfile(
  options: LoadTianquanSessionProfileOptions = {},
): Promise<TianquanProfileInspectionResult> {
  if (!options.forceNetwork) {
    const bridgeProfile = findTianquanHostBridge()?.getSessionProfile?.()
    if (bridgeProfile) {
      const sanitized = sanitizeSessionProfile(bridgeProfile)
      if (sanitized) {
        return evaluateProfileForApp(sanitized, options.appCode)
      }
    }
  }

  const fetcher: typeof globalThis.fetch | undefined =
    options.fetch ??
    (typeof globalThis.fetch === 'function'
      ? (...args) => globalThis.fetch(...args)
      : undefined)

  if (!fetcher) {
    return { status: 'unauthenticated', profile: null }
  }

  let resp: Response
  try {
    resp = await fetcher(BFF_AUTH_ME_PATH, {
      method: 'GET',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...getStellarCsrfHeaders(),
      },
      signal: options.signal,
    })
  } catch (err) {
    if (options.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw err
    }
    return { status: 'unauthenticated', profile: null }
  }

  if (resp.status === 401) {
    return { status: 'unauthenticated', profile: null, httpStatus: 401 }
  }

  if (resp.status === 403) {
    return { status: 'forbidden', profile: null, httpStatus: 403 }
  }

  if (!resp.ok) {
    return { status: 'unauthenticated', profile: null, httpStatus: resp.status }
  }

  let json: RawBffMeResponse | undefined
  try {
    json = (await resp.json()) as RawBffMeResponse
  } catch {
    return { status: 'unauthenticated', profile: null, httpStatus: resp.status }
  }

  if (!json?.success || !json.data) {
    return { status: 'unauthenticated', profile: null, httpStatus: resp.status }
  }

  const profile = sanitizeSessionProfile(json.data)
  if (!profile) {
    return { status: 'unauthenticated', profile: null, httpStatus: resp.status }
  }

  return evaluateProfileForApp(profile, options.appCode, resp.status)
}

export async function loadTianquanSessionProfile(
  options: LoadTianquanSessionProfileOptions = {},
): Promise<TianquanSessionProfile | null> {
  const result = await inspectTianquanSessionProfile(options)
  return result.status === 'ok' ? result.profile : null
}

export async function logoutTianquanSession(
  options: LogoutTianquanSessionOptions = {},
): Promise<void> {
  const fetcher: typeof globalThis.fetch | undefined =
    options.fetch ??
    (typeof globalThis.fetch === 'function'
      ? (...args) => globalThis.fetch(...args)
      : undefined)

  if (fetcher) {
    try {
      await fetcher(BFF_AUTH_LOGOUT_PATH, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          ...getStellarCsrfHeaders(),
        },
      })
    } catch {
      // Ignore network errors during logout so session broadcast and navigation complete
    }
  }

  const event: TianquanAuthBroadcastEvent = { type: 'LOGGED_OUT' }
  postSessionBroadcast(event)
  notifySessionListeners(event)

  if (options.redirectToPortal || options.redirectToLogin) {
    assignTopLevelLocation(
      options.portalLoginUrl ?? buildBffLoginUrl('/'),
      options.navigate,
    )
  }
}

export function readRuntimeApiPrefix(defaultBasePath?: string): string {
  if (typeof window !== 'undefined') {
    const explicit = (window as HostAwareWindow).__STELLAR_CONFIG__?.apiBaseUrl
    if (typeof explicit === 'string' && explicit.trim()) {
      return explicit.trim().replace(/\/+$/, '')
    }
  }
  const raw = (defaultBasePath ?? '').trim()
  if (!raw || raw === '/') return ''
  const stripped = raw.replace(/\/+$/, '')
  if (/^https?:\/\//i.test(stripped) || stripped.startsWith('/')) {
    return stripped
  }
  return `/${stripped}`
}

export function resetTianquanSessionForTest(): void {
  if (broadcastChannel) {
    try {
      broadcastChannel.close()
    } catch {
      // Ignore BroadcastChannel close error
    }
    broadcastChannel = null
  }
}
