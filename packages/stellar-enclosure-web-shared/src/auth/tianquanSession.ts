import {
  createPublicOAuthClient,
  relayPublicOAuthPopupCode,
  type PublicOAuthClient,
  type PublicOAuthIdentity,
  type PublicOAuthRegistration,
} from './gatewayAuthClient'

export const TIANQUAN_TOKEN_KEY = 'stellar.tianquan.access_token'
export const TIANQUAN_SESSION_HINT_KEY = 'stellar.tianquan.session_active'
export const TIANQUAN_ACTIVE_TENANT_KEY = 'stellar.tianquan.active_tenant'
export const TIANQUAN_AUTH_BROADCAST_CHANNEL = 'stellar.tianquan.auth'
export const TIANQUAN_REFRESH_LOCK_NAME = 'stellar.tianquan.refresh'
export const TIANQUAN_SESSION_ISSUER = 'https://tianquan.stellar.internal/session'

export const STELLAR_OIDC_LOGIN_CALLBACK_PATH = '/auth/oidc/callback/:registrationId'
export const STELLAR_OIDC_POPUP_CALLBACK_PATH = '/auth/oidc/popup/:registrationId'

const TIANQUAN_API_PREFIX = '/tianquan/api/v1/tianquan'
const CSRF_HEADER = 'X-Tianquan-Requested-By'
const CSRF_HEADER_VALUE = 'stellar-web'
const REFRESH_LEAD_MS = 60_000
const MIN_REFRESH_TIMER_DELAY_MS = 15_000
const MIN_FRESH_WINDOW_MS = 30_000

export interface StellarTianquanAuthBridge {
  readonly getAccessToken: () => string | null
  readonly ensureFreshAccessToken: (signal?: AbortSignal) => Promise<string | null>
  readonly getTenantCode: () => string
}

export interface StellarOAuthRegistration extends PublicOAuthRegistration {
  readonly embeddedPopupRedirectUri?: string
}

export interface StellarRuntimeOAuthConfig {
  readonly webOrigin?: string
  readonly embeddedOrigin?: string
  readonly resource?: string
  readonly apiBaseUrl?: string
  readonly activeResource: string
  readonly registrations: readonly StellarOAuthRegistration[]
}

export interface StellarWindowRuntimeConfig {
  readonly oauthConfig?: unknown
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

export interface TianquanSessionProfile {
  readonly tenantId: string
  readonly tenantCode: string
  readonly superAdmin: boolean
  readonly userId?: string
  readonly staffId?: string
  readonly username: string
  readonly displayName: string
  readonly subscribedApps: readonly string[]
  readonly roleCodes: readonly string[]
  readonly roleNames: readonly string[]
  readonly pageCodes: readonly string[]
  readonly actionCodes: readonly string[]
  readonly permissions: readonly string[]
}

export interface EnsureTianquanAccessTokenOptions {
  readonly forceRefresh?: boolean
  readonly rejectedToken?: string | null
}

export interface LoadTianquanSessionProfileOptions {
  readonly appCode?: string
  readonly signal?: AbortSignal
}

export interface TianquanProfileInspectionResult {
  readonly status: 'ok' | 'unauthenticated' | 'forbidden'
  readonly profile: TianquanSessionProfile | null
}

export interface LogoutTianquanSessionOptions {
  readonly oauthClient?: PublicOAuthClient | null
  readonly redirectToPortal?: boolean
  readonly portalLoginUrl?: string
}

export interface BuildStellarAuthHeadersOptions {
  readonly oauthClient?: PublicOAuthClient | null
  readonly appCode?: string
  readonly signal?: AbortSignal
}

type AuthBroadcastMessage =
  | {
      readonly type: 'TOKEN_REFRESHED'
      readonly accessToken: string
      readonly expiresAtMs: number | null
      readonly tenantCode?: string
    }
  | {
      readonly type: 'LOGGED_OUT'
    }

let standaloneAccessToken: string | null = null
let standaloneExpiresAtMs: number | null = null
let standaloneTenantCode: string | null = null
let standaloneRefreshInFlight: Promise<string | null> | null = null
let standaloneRefreshTimer: ReturnType<typeof setTimeout> | undefined
let broadcastChannel: BroadcastChannel | null = null

const cachedOAuthClients = new Map<string, PublicOAuthClient | null>()
const sessionListeners = new Set<() => void>()

function notifySessionListeners(): void {
  for (const listener of sessionListeners) {
    listener()
  }
}

export function subscribeTianquanSessionEvents(listener: () => void): () => void {
  sessionListeners.add(listener)
  ensureBroadcastChannel()
  return () => {
    sessionListeners.delete(listener)
  }
}

function safeGetLocalStorage(key: string): string | null {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function'
      ? window.localStorage.getItem(key)
      : null
  } catch {
    return null
  }
}

function safeSetLocalStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
      window.localStorage.setItem(key, value)
    }
  } catch {
    // Ignore storage restrictions
  }
}

function safeRemoveLocalStorage(key: string): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.removeItem === 'function') {
      window.localStorage.removeItem(key)
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function isEmbeddedInPortal(): boolean {
  if (typeof window === 'undefined') return false
  const win = window as HostAwareWindow
  return win.__POWERED_BY_WUJIE__ === true || win.$wujie?.props?.embedded === true
}

export function parseJwtExpMs(token: string | null | undefined): number | null {
  if (!token || typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const parsed = JSON.parse(atob(padded)) as { readonly exp?: unknown }
    return typeof parsed.exp === 'number' && Number.isFinite(parsed.exp) ? parsed.exp * 1000 : null
  } catch {
    return null
  }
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

function clearProactiveRefreshTimer(): void {
  if (standaloneRefreshTimer !== undefined) {
    clearTimeout(standaloneRefreshTimer)
    standaloneRefreshTimer = undefined
  }
}

function scheduleProactiveRefresh(): void {
  clearProactiveRefreshTimer()
  if (!standaloneAccessToken || !standaloneExpiresAtMs) return
  const delayMs = Math.max(
    MIN_REFRESH_TIMER_DELAY_MS,
    standaloneExpiresAtMs - Date.now() - REFRESH_LEAD_MS,
  )
  const timer = setTimeout(() => {
    void ensureTianquanAccessToken()
  }, delayMs)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  standaloneRefreshTimer = timer
}

function ensureBroadcastChannel(): BroadcastChannel | null {
  if (broadcastChannel) return broadcastChannel
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    const channel = new BroadcastChannel(TIANQUAN_AUTH_BROADCAST_CHANNEL)
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as AuthBroadcastMessage | null | undefined
      if (!data || typeof data !== 'object') return
      if (data.type === 'TOKEN_REFRESHED' && typeof data.accessToken === 'string' && data.accessToken.trim()) {
        standaloneAccessToken = data.accessToken.trim()
        standaloneExpiresAtMs =
          typeof data.expiresAtMs === 'number' && Number.isFinite(data.expiresAtMs)
            ? data.expiresAtMs
            : parseJwtExpMs(standaloneAccessToken)
        if (typeof data.tenantCode === 'string' && data.tenantCode.trim()) {
          standaloneTenantCode = data.tenantCode.trim()
          safeSetLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY, standaloneTenantCode)
        }
        safeRemoveLocalStorage(TIANQUAN_TOKEN_KEY)
        safeSetLocalStorage(TIANQUAN_SESSION_HINT_KEY, '1')
        scheduleProactiveRefresh()
        notifySessionListeners()
      } else if (data.type === 'LOGGED_OUT') {
        clearStandaloneTianquanTokenInternal(false)
        notifySessionListeners()
      }
    }
    broadcastChannel = channel
    return channel
  } catch {
    return null
  }
}

function setStandaloneToken(
  token: string,
  expiresInSec?: number,
  tenantCode?: string,
  broadcastSync = false,
): void {
  ensureBroadcastChannel()
  standaloneAccessToken = token
  standaloneExpiresAtMs =
    parseJwtExpMs(token) ??
    (typeof expiresInSec === 'number' && Number.isFinite(expiresInSec) && expiresInSec > 0
      ? Date.now() + expiresInSec * 1000
      : null)
  const cleanTenant = typeof tenantCode === 'string' ? tenantCode.trim() : ''
  if (cleanTenant) {
    standaloneTenantCode = cleanTenant
    safeSetLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY, cleanTenant)
  } else if (!standaloneTenantCode) {
    const savedTenant = safeGetLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY)?.trim()
    if (savedTenant) standaloneTenantCode = savedTenant
  }
  safeRemoveLocalStorage(TIANQUAN_TOKEN_KEY)
  safeSetLocalStorage(TIANQUAN_SESSION_HINT_KEY, '1')
  scheduleProactiveRefresh()

  if (broadcastSync) {
    const channel = ensureBroadcastChannel()
    if (channel) {
      try {
        const msg: AuthBroadcastMessage = {
          type: 'TOKEN_REFRESHED',
          accessToken: token,
          expiresAtMs: standaloneExpiresAtMs,
          ...(standaloneTenantCode ? { tenantCode: standaloneTenantCode } : {}),
        }
        channel.postMessage(msg)
      } catch {
        // Ignore BroadcastChannel errors
      }
    }
  }
}

function clearStandaloneTianquanTokenInternal(broadcastLogout: boolean): void {
  clearProactiveRefreshTimer()
  standaloneAccessToken = null
  standaloneExpiresAtMs = null
  standaloneTenantCode = null
  safeRemoveLocalStorage(TIANQUAN_TOKEN_KEY)
  safeRemoveLocalStorage(TIANQUAN_SESSION_HINT_KEY)
  safeRemoveLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY)
  try {
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      window.parent.localStorage.removeItem(TIANQUAN_TOKEN_KEY)
    }
  } catch {
    // Ignore cross-origin parent restrictions
  }
  if (broadcastLogout) {
    const channel = ensureBroadcastChannel()
    if (channel) {
      try {
        channel.postMessage({ type: 'LOGGED_OUT' } satisfies AuthBroadcastMessage)
      } catch {
        // Ignore BroadcastChannel errors
      }
    }
  }
}

export function clearStandaloneTianquanToken(): void {
  clearStandaloneTianquanTokenInternal(false)
}

export function readTianquanAccessToken(): string | null {
  const bridge = findTianquanHostBridge()
  if (bridge) {
    const hostToken = bridge.getAccessToken()
    if (hostToken && hostToken.trim()) {
      return hostToken.trim()
    }
  }

  ensureBroadcastChannel()

  const direct = safeGetLocalStorage(TIANQUAN_TOKEN_KEY)
  if (direct && direct.trim()) {
    setStandaloneToken(direct.trim(), undefined, undefined, false)
    return standaloneAccessToken
  }

  try {
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      const parentStored = window.parent.localStorage.getItem(TIANQUAN_TOKEN_KEY)
      if (parentStored && parentStored.trim()) {
        window.parent.localStorage.removeItem(TIANQUAN_TOKEN_KEY)
        setStandaloneToken(parentStored.trim(), undefined, undefined, false)
        return standaloneAccessToken
      }
    }
  } catch {
    // Ignore cross-origin parent restrictions
  }

  if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
    const hint = safeGetLocalStorage(TIANQUAN_SESSION_HINT_KEY)
    if (hint !== '1') {
      clearProactiveRefreshTimer()
      standaloneAccessToken = null
      standaloneExpiresAtMs = null
      return null
    }
  }

  return standaloneAccessToken
}

async function performRefreshHttpRequest(
  signal: AbortSignal | undefined,
  rejectedToken: string | null | undefined,
  forceRefresh: boolean,
): Promise<string | null> {
  if (
    standaloneAccessToken &&
    standaloneAccessToken !== rejectedToken &&
    (!standaloneExpiresAtMs || standaloneExpiresAtMs - Date.now() > MIN_FRESH_WINDOW_MS) &&
    (!forceRefresh || rejectedToken !== undefined)
  ) {
    return standaloneAccessToken
  }

  const activeTenant =
    standaloneTenantCode || safeGetLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY)?.trim() || ''
  const headers: Record<string, string> = {
    Accept: 'application/json',
    [CSRF_HEADER]: CSRF_HEADER_VALUE,
  }
  if (activeTenant) {
    headers['X-Tenant-Code'] = activeTenant
  }

  const currentBeforeFetch = standaloneAccessToken
  try {
    const resp = await globalThis.fetch(`${TIANQUAN_API_PREFIX}/auth/refresh`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      signal,
    })
    if (!resp.ok) {
      if (resp.status === 401 || resp.status === 403) {
        clearStandaloneTianquanTokenInternal(false)
      }
      return null
    }
    const json = (await resp.json()) as {
      readonly success?: boolean
      readonly data?: {
        readonly accessToken?: string
        readonly expiresIn?: number
        readonly tenantCode?: string
      }
    }
    const nextToken = json?.data?.accessToken?.trim()
    if (!json?.success || !nextToken) {
      clearStandaloneTianquanTokenInternal(false)
      return null
    }
    setStandaloneToken(nextToken, json.data?.expiresIn, json.data?.tenantCode, true)
    return nextToken
  } catch {
    if (signal?.aborted || forceRefresh) return null
    return currentBeforeFetch
  }
}

export async function ensureTianquanAccessToken(
  signal?: AbortSignal,
  options: EnsureTianquanAccessTokenOptions = {},
): Promise<string | null> {
  const bridge = findTianquanHostBridge()
  if (bridge) {
    const fresh = await bridge.ensureFreshAccessToken(signal)
    if (fresh && fresh.trim()) {
      return fresh.trim()
    }
  }

  const current = readTianquanAccessToken()
  const forceRefresh = options.forceRefresh === true
  const rejectedToken =
    options.rejectedToken !== undefined
      ? options.rejectedToken
      : forceRefresh
        ? current
        : undefined

  if (
    !forceRefresh &&
    current &&
    (!standaloneExpiresAtMs || standaloneExpiresAtMs - Date.now() > MIN_FRESH_WINDOW_MS)
  ) {
    return current
  }

  if (
    forceRefresh &&
    current &&
    rejectedToken !== undefined &&
    current !== rejectedToken &&
    (!standaloneExpiresAtMs || standaloneExpiresAtMs - Date.now() > MIN_FRESH_WINDOW_MS)
  ) {
    return current
  }

  if (isEmbeddedInPortal()) {
    return forceRefresh ? null : current
  }

  const hasHint = Boolean(current) || safeGetLocalStorage(TIANQUAN_SESSION_HINT_KEY) === '1'
  if (!hasHint) return null

  if (standaloneRefreshInFlight) {
    return standaloneRefreshInFlight
  }

  const run = async (): Promise<string | null> => {
    if (typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function') {
      return navigator.locks.request(TIANQUAN_REFRESH_LOCK_NAME, () =>
        performRefreshHttpRequest(signal, rejectedToken, forceRefresh),
      )
    }
    return performRefreshHttpRequest(signal, rejectedToken, forceRefresh)
  }

  const flight = run().finally(() => {
    if (standaloneRefreshInFlight === flight) {
      standaloneRefreshInFlight = null
    }
  })
  standaloneRefreshInFlight = flight
  return flight
}

export async function logoutTianquanSession(
  options: LogoutTianquanSessionOptions = {},
): Promise<void> {
  const existingToken = standaloneAccessToken || safeGetLocalStorage(TIANQUAN_TOKEN_KEY)?.trim() || null
  const hadStandaloneSession =
    Boolean(existingToken) || safeGetLocalStorage(TIANQUAN_SESSION_HINT_KEY) === '1'
  const tenant =
    standaloneTenantCode || safeGetLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY)?.trim() || ''

  if (hadStandaloneSession && !isEmbeddedInPortal() && typeof globalThis.fetch === 'function') {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      [CSRF_HEADER]: CSRF_HEADER_VALUE,
    }
    if (existingToken) {
      headers.Authorization = `Bearer ${existingToken}`
    }
    if (tenant) {
      headers['X-Tenant-Code'] = tenant
    }
    try {
      await globalThis.fetch(`${TIANQUAN_API_PREFIX}/auth/logout`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
      })
    } catch {
      // Ignore network errors during logout
    }
  }

  clearStandaloneTianquanTokenInternal(true)
  options.oauthClient?.logout({ sso: false })
  notifySessionListeners()

  if (options.redirectToPortal && !isEmbeddedInPortal() && typeof window !== 'undefined') {
    window.location.assign(options.portalLoginUrl ?? '/portal/')
  }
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

interface RawMePermissionsResponse {
  readonly success?: boolean
  readonly data?: {
    readonly tenantId?: number | string
    readonly tenantCode?: string
    readonly superAdmin?: boolean
    readonly userId?: number | string
    readonly staffId?: number | string
    readonly username?: string
    readonly displayName?: string
    readonly realName?: string
    readonly subscribedApps?: readonly unknown[]
    readonly roleCodes?: readonly unknown[]
    readonly roleNames?: readonly unknown[]
    readonly pageCodes?: readonly unknown[]
    readonly actionCodes?: readonly unknown[]
    readonly actions?: readonly unknown[]
    readonly permissions?: readonly unknown[]
  }
}

async function fetchMePermissionsWithToken(
  token: string,
  signal?: AbortSignal,
): Promise<Response> {
  const activeTenant =
    findTianquanHostBridge()?.getTenantCode?.()?.trim() ||
    standaloneTenantCode ||
    safeGetLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY)?.trim() ||
    ''
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  }
  if (activeTenant) {
    headers['X-Tenant-Code'] = activeTenant
  }
  return globalThis.fetch(`${TIANQUAN_API_PREFIX}/me/permissions`, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
    signal,
  })
}

export async function inspectTianquanSessionProfile(
  options: LoadTianquanSessionProfileOptions = {},
): Promise<TianquanProfileInspectionResult> {
  let token = await ensureTianquanAccessToken(options.signal)
  if (!token) {
    return { status: 'unauthenticated', profile: null }
  }

  let resp = await fetchMePermissionsWithToken(token, options.signal)
  if (resp.status === 401) {
    const refreshed = await ensureTianquanAccessToken(options.signal, {
      forceRefresh: true,
      rejectedToken: token,
    })
    if (refreshed && refreshed !== token) {
      token = refreshed
      resp = await fetchMePermissionsWithToken(token, options.signal)
    } else if (!findTianquanHostBridge()) {
      clearStandaloneTianquanTokenInternal(false)
      return { status: 'unauthenticated', profile: null }
    }
  }

  if (!resp.ok) {
    if (resp.status === 403) {
      return { status: 'forbidden', profile: null }
    }
    return { status: 'unauthenticated', profile: null }
  }

  let json: RawMePermissionsResponse | undefined
  try {
    json = (await resp.json()) as RawMePermissionsResponse
  } catch {
    return { status: 'unauthenticated', profile: null }
  }

  const me = json?.data
  if (
    !json?.success ||
    !me ||
    me.tenantId === undefined ||
    me.tenantId === null ||
    String(me.tenantId).trim() === ''
  ) {
    return { status: 'unauthenticated', profile: null }
  }

  const tenantId = String(me.tenantId).trim()
  const hostTenant = findTianquanHostBridge()?.getTenantCode?.()?.trim() ?? ''
  const tenantCode =
    (typeof me.tenantCode === 'string' && me.tenantCode.trim()) ||
    hostTenant ||
    (tenantId === '1' ? 'control' : '')
  if (tenantCode && !findTianquanHostBridge()) {
    standaloneTenantCode = tenantCode
    safeSetLocalStorage(TIANQUAN_ACTIVE_TENANT_KEY, tenantCode)
  }

  const superAdmin = Boolean(me.superAdmin)
  const username =
    typeof me.username === 'string' && me.username.trim() ? me.username.trim() : 'admin'
  const displayName =
    (typeof me.displayName === 'string' && me.displayName.trim()) ||
    (typeof me.realName === 'string' && me.realName.trim()) ||
    username
  const subscribedApps = cleanStringArray(me.subscribedApps)
  const roleCodes = cleanStringArray(me.roleCodes)
  const roleNames = cleanStringArray(me.roleNames)
  const pageCodes = cleanStringArray(me.pageCodes)
  const actionCodes = cleanStringArray(me.actionCodes ?? me.actions)
  const explicitPermissions = cleanStringArray(me.permissions)
  const permissions = cleanStringArray([
    ...explicitPermissions,
    ...actionCodes,
    ...cleanStringArray(me.actions),
  ])

  const profile: TianquanSessionProfile = {
    tenantId,
    tenantCode,
    superAdmin,
    ...(me.userId !== undefined && me.userId !== null ? { userId: String(me.userId) } : {}),
    ...(me.staffId !== undefined && me.staffId !== null ? { staffId: String(me.staffId) } : {}),
    username,
    displayName,
    subscribedApps,
    roleCodes,
    roleNames,
    pageCodes,
    actionCodes,
    permissions,
  }

  const appCode = options.appCode?.trim()
  if (appCode && !superAdmin && subscribedApps.length > 0 && !subscribedApps.includes(appCode)) {
    return { status: 'forbidden', profile }
  }

  return { status: 'ok', profile }
}

export async function loadTianquanSessionProfile(
  options: LoadTianquanSessionProfileOptions = {},
): Promise<TianquanSessionProfile | null> {
  const result = await inspectTianquanSessionProfile(options)
  return result.status === 'ok' ? result.profile : null
}

export function readRuntimeOAuthConfig<T = StellarRuntimeOAuthConfig>(): T | undefined {
  if (typeof window === 'undefined') return undefined
  const configured = (window as HostAwareWindow).__STELLAR_CONFIG__?.oauthConfig
  if (!configured) return undefined
  if (typeof configured === 'string') {
    const trimmed = configured.trim()
    if (!trimmed) return undefined
    return JSON.parse(trimmed) as T
  }
  return configured as T
}

export function readRuntimeApiPrefix(defaultBasePath?: string): string {
  const oauth = readRuntimeOAuthConfig()
  if (oauth && typeof oauth.apiBaseUrl === 'string' && oauth.apiBaseUrl.trim()) {
    return oauth.apiBaseUrl.trim().replace(/\/+$/, '')
  }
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

export function createStellarOAuthClient(appCode: string): PublicOAuthClient | null {
  const key = appCode.trim()
  if (cachedOAuthClients.has(key)) {
    return cachedOAuthClients.get(key) ?? null
  }
  const config = readRuntimeOAuthConfig()
  if (!config || !Array.isArray(config.registrations) || config.registrations.length === 0) {
    cachedOAuthClients.set(key, null)
    return null
  }

  const usePortalSession = Boolean(
    config.embeddedOrigin &&
      isEmbeddedInPortal() &&
      typeof window !== 'undefined' &&
      window.origin === config.embeddedOrigin,
  )

  const registrations: PublicOAuthRegistration[] = config.registrations.map((reg) => {
    const { embeddedPopupRedirectUri, ...baseReg } = reg
    if (usePortalSession && embeddedPopupRedirectUri && config.embeddedOrigin) {
      return {
        ...baseReg,
        redirectUri: `${config.embeddedOrigin}/auth/oidc/child-callback/${encodeURIComponent(key)}/${encodeURIComponent(reg.id)}`,
        popupRedirectUri: embeddedPopupRedirectUri,
      }
    }
    return baseReg
  })

  try {
    const client = createPublicOAuthClient({
      activeResource: config.activeResource,
      registrations,
      fetch: (...args) => globalThis.fetch(...args),
      replaceLocation: (url) => window.history.replaceState(window.history.state, '', url),
    })
    cachedOAuthClients.set(key, client)
    return client
  } catch {
    cachedOAuthClients.set(key, null)
    return null
  }
}

export async function restoreStellarOAuthSession(
  client: PublicOAuthClient | null,
  signal?: AbortSignal,
): Promise<PublicOAuthIdentity | null> {
  if (!client) return null
  const existing = client.identity()
  if (existing) return existing
  try {
    return await client.authorizeSilently(undefined, signal)
  } catch {
    return null
  }
}

export function relayStellarPopupCallback(registrationId: string): void {
  const config = readRuntimeOAuthConfig()
  const reg = config?.registrations?.find((item) => item.id === registrationId)
  const usePortalPopup = Boolean(
    config?.embeddedOrigin &&
      isEmbeddedInPortal() &&
      typeof window !== 'undefined' &&
      window.origin === config.embeddedOrigin &&
      reg?.embeddedPopupRedirectUri,
  )
  const redirectUri =
    (usePortalPopup ? reg?.embeddedPopupRedirectUri : reg?.popupRedirectUri) ??
    `${window.location.origin}${window.location.pathname}`
  relayPublicOAuthPopupCode(redirectUri, window)
}

export async function buildStellarAuthHeaders(
  options: BuildStellarAuthHeadersOptions = {},
): Promise<Record<string, string>> {
  const tianquanToken = await ensureTianquanAccessToken(options.signal)
  if (tianquanToken) {
    return { Authorization: `Bearer ${tianquanToken}` }
  }
  const client =
    options.oauthClient !== undefined
      ? options.oauthClient
      : options.appCode
        ? createStellarOAuthClient(options.appCode)
        : null
  if (!client) return {}
  try {
    const authority = client.authority()
    if (authority.beforeRequest) {
      await authority.beforeRequest(options.signal ?? new AbortController().signal)
    }
    if (client.identity()) {
      const authHeader = authority.authorizationHeader()
      if (authHeader) {
        return { Authorization: authHeader }
      }
    }
  } catch {
    // Graceful fallback when running in local/dev environment without mandatory OAuth bearer
  }
  return {}
}

export function resetTianquanSessionForTest(): void {
  clearProactiveRefreshTimer()
  standaloneAccessToken = null
  standaloneExpiresAtMs = null
  standaloneTenantCode = null
  standaloneRefreshInFlight = null
  cachedOAuthClients.clear()
  if (broadcastChannel) {
    try {
      broadcastChannel.close()
    } catch {
      // Ignore BroadcastChannel close error
    }
    broadcastChannel = null
  }
}
