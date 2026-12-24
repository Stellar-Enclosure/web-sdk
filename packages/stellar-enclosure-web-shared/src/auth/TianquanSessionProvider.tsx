import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { PublicOAuthClient } from './gatewayAuthClient'
import {
  buildStellarAuthHeaders,
  createStellarOAuthClient,
  inspectTianquanSessionProfile,
  isEmbeddedInPortal,
  logoutTianquanSession,
  readTianquanAccessToken,
  restoreStellarOAuthSession,
  subscribeTianquanSessionEvents,
  type TianquanSessionProfile,
} from './tianquanSession'

export type TianquanSessionStatus =
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'forbidden'
  | 'error'

export interface TianquanLocalDevFallbackProfile {
  readonly tenantId?: string
  readonly tenantCode?: string
  readonly superAdmin?: boolean
  readonly userId?: string
  readonly staffId?: string
  readonly username?: string
  readonly displayName?: string
  readonly subscribedApps?: readonly string[]
  readonly roleCodes?: readonly string[]
  readonly roleNames?: readonly string[]
  readonly pageCodes?: readonly string[]
  readonly actionCodes?: readonly string[]
  readonly permissions?: readonly string[]
}

export interface TianquanSessionProviderProps {
  readonly appCode?: string
  readonly oauthClient?: PublicOAuthClient | null
  readonly enableOAuthFallback?: boolean
  readonly localDevFallbackProfile?: TianquanLocalDevFallbackProfile | boolean | null
  readonly strictPermissions?: boolean
  readonly portalLoginUrl?: string
  readonly children: ReactNode
}

export interface TianquanSessionContextValue {
  readonly status: TianquanSessionStatus
  readonly loading: boolean
  readonly authenticated: boolean
  readonly isEmbedded: boolean
  readonly profile: TianquanSessionProfile | null
  readonly identity: string
  readonly username: string
  readonly tenantId: string
  readonly tenantCode: string
  readonly superAdmin: boolean
  readonly pageCodes: readonly string[]
  readonly actionCodes: readonly string[]
  readonly permissions: readonly string[]
  readonly error?: string
  readonly allowsPage: (pageCode: string) => boolean
  readonly allowsAction: (actionCode: string) => boolean
  readonly login: (returnTo?: string) => Promise<void>
  readonly logout: () => Promise<void>
  readonly refresh: () => Promise<void>
  readonly buildAuthHeaders: (signal?: AbortSignal) => Promise<Record<string, string>>
}

const TianquanSessionContext = createContext<TianquanSessionContextValue | null>(null)
const EMPTY_STRING_LIST: readonly string[] = []

function buildLocalFallbackProfile(
  input: TianquanLocalDevFallbackProfile | true,
  appCode?: string,
): TianquanSessionProfile {
  const cfg = input === true ? {} : input
  const username = cfg.username?.trim() || (appCode ? `${appCode}-ops` : 'local-ops')
  const displayName = cfg.displayName?.trim() || '本地运营管理员'
  const actionCodes = cfg.actionCodes ?? cfg.permissions ?? []
  const permissions = cfg.permissions ?? cfg.actionCodes ?? []
  return {
    tenantId: cfg.tenantId ?? '1',
    tenantCode: cfg.tenantCode ?? 'control',
    superAdmin: cfg.superAdmin ?? true,
    ...(cfg.userId ? { userId: cfg.userId } : {}),
    ...(cfg.staffId ? { staffId: cfg.staffId } : {}),
    username,
    displayName,
    subscribedApps: cfg.subscribedApps ?? (appCode ? [appCode] : []),
    roleCodes: cfg.roleCodes ?? [],
    roleNames: cfg.roleNames ?? [],
    pageCodes: cfg.pageCodes ?? [],
    actionCodes,
    permissions,
  }
}

export function TianquanSessionProvider({
  appCode,
  oauthClient: explicitOAuthClient,
  enableOAuthFallback = true,
  localDevFallbackProfile = true,
  strictPermissions = false,
  portalLoginUrl = '/portal/',
  children,
}: TianquanSessionProviderProps) {
  const [status, setStatus] = useState<TianquanSessionStatus>('loading')
  const [profile, setProfile] = useState<TianquanSessionProfile | null>(null)
  const [error, setError] = useState<string | undefined>(undefined)

  const resolvedOAuthClient = useMemo<PublicOAuthClient | null>(() => {
    if (!enableOAuthFallback) return null
    if (explicitOAuthClient !== undefined) return explicitOAuthClient
    return appCode ? createStellarOAuthClient(appCode) : null
  }, [appCode, enableOAuthFallback, explicitOAuthClient])

  const bootstrap = useCallback(
    async (signal?: AbortSignal) => {
      setStatus('loading')
      setError(undefined)
      try {
        const inspected = await inspectTianquanSessionProfile({ appCode, signal })
        if (signal?.aborted) return

        if (inspected.status === 'ok' && inspected.profile) {
          setProfile(inspected.profile)
          setStatus('authenticated')
          return
        }

        if (inspected.status === 'forbidden') {
          setProfile(inspected.profile)
          setStatus('forbidden')
          return
        }

        if (resolvedOAuthClient) {
          const oauthIdentity = await restoreStellarOAuthSession(resolvedOAuthClient, signal)
          if (signal?.aborted) return
          if (oauthIdentity) {
            const username = oauthIdentity.username || oauthIdentity.subject
            const displayName =
              oauthIdentity.displayName || oauthIdentity.username || oauthIdentity.subject
            setProfile({
              tenantId: oauthIdentity.tenantId,
              tenantCode: oauthIdentity.tenantId === '1' ? 'control' : oauthIdentity.tenantId,
              superAdmin: oauthIdentity.tenantId === '1',
              username,
              displayName,
              subscribedApps: appCode ? [appCode] : [],
              roleCodes: [],
              roleNames: [],
              pageCodes: [],
              actionCodes: [],
              permissions: [],
            })
            setStatus('authenticated')
            return
          }
        }

        if (
          localDevFallbackProfile &&
          !readTianquanAccessToken() &&
          !resolvedOAuthClient &&
          !isEmbeddedInPortal()
        ) {
          setProfile(buildLocalFallbackProfile(localDevFallbackProfile, appCode))
          setStatus('authenticated')
          return
        }

        setProfile(null)
        setStatus('unauthenticated')
      } catch (err) {
        if (signal?.aborted) return
        setProfile(null)
        setStatus('error')
        setError(err instanceof Error ? err.message : '身份认证校验失败')
      }
    },
    [appCode, localDevFallbackProfile, resolvedOAuthClient],
  )

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void bootstrap(controller.signal)
      }
    })
    return () => controller.abort()
  }, [bootstrap])

  useEffect(() => {
    return subscribeTianquanSessionEvents(() => {
      if (!readTianquanAccessToken() && !localDevFallbackProfile) {
        setProfile(null)
        setStatus('unauthenticated')
      }
    })
  }, [localDevFallbackProfile])

  const login = useCallback(
    async (returnTo = '/') => {
      setError(undefined)
      if (resolvedOAuthClient) {
        try {
          await resolvedOAuthClient.login(returnTo)
          return
        } catch (err) {
          setError(err instanceof Error ? err.message : '无法发起统一身份登录')
        }
      }
      if (typeof window !== 'undefined') {
        window.location.assign(portalLoginUrl)
      }
    },
    [portalLoginUrl, resolvedOAuthClient],
  )

  const logout = useCallback(async () => {
    await logoutTianquanSession({
      oauthClient: resolvedOAuthClient,
      redirectToPortal: true,
      portalLoginUrl,
    })
    setProfile(null)
    setStatus('unauthenticated')
  }, [portalLoginUrl, resolvedOAuthClient])

  const refresh = useCallback(async () => {
    await bootstrap()
  }, [bootstrap])

  const buildHeaders = useCallback(
    (signal?: AbortSignal) =>
      buildStellarAuthHeaders({
        oauthClient: resolvedOAuthClient,
        appCode,
        signal,
      }),
    [appCode, resolvedOAuthClient],
  )

  const authenticated = status === 'authenticated'
  const loading = status === 'loading'
  const superAdmin = profile?.superAdmin ?? false
  const pageCodes = profile?.pageCodes ?? EMPTY_STRING_LIST
  const actionCodes = profile?.actionCodes ?? EMPTY_STRING_LIST
  const permissions = profile?.permissions ?? EMPTY_STRING_LIST

  const permSet = useMemo(() => new Set(permissions), [permissions])

  const allowsPage = useCallback(
    (pageCode: string): boolean => {
      if (!authenticated) return false
      if (!pageCode) return true
      if (superAdmin) return true
      const scopedPages = appCode
        ? pageCodes.filter((c) => c.startsWith(`${appCode}.page.`))
        : pageCodes
      if (!strictPermissions && scopedPages.length === 0) return true
      return (
        scopedPages.includes(pageCode) ||
        pageCodes.includes(pageCode) ||
        (appCode ? pageCodes.includes(`${appCode}.*`) : false)
      )
    },
    [appCode, authenticated, pageCodes, strictPermissions, superAdmin],
  )

  const allowsAction = useCallback(
    (actionCode: string): boolean => {
      if (!authenticated) return false
      if (!actionCode) return true
      if (superAdmin) return true
      if (!strictPermissions && permSet.size === 0) return true
      if (permSet.has(actionCode) || permSet.has('*')) return true
      if (appCode && permSet.has(`${appCode}:*`)) return true
      const prefix = actionCode.split(':')[0]
      if (prefix && permSet.has(`${prefix}:*`)) return true
      return false
    },
    [appCode, authenticated, permSet, strictPermissions, superAdmin],
  )

  const isEmbedded = isEmbeddedInPortal()
  const identity = profile?.displayName ?? '运营管理员'
  const username = profile?.username ?? 'admin'
  const tenantId = profile?.tenantId ?? '1'
  const tenantCode = profile?.tenantCode || (tenantId === '1' ? 'control' : '')

  const value = useMemo<TianquanSessionContextValue>(
    () => ({
      status,
      loading,
      authenticated,
      isEmbedded,
      profile,
      identity,
      username,
      tenantId,
      tenantCode,
      superAdmin,
      pageCodes,
      actionCodes,
      permissions,
      error,
      allowsPage,
      allowsAction,
      login,
      logout,
      refresh,
      buildAuthHeaders: buildHeaders,
    }),
    [
      actionCodes,
      allowsAction,
      allowsPage,
      authenticated,
      buildHeaders,
      error,
      identity,
      isEmbedded,
      loading,
      login,
      logout,
      pageCodes,
      permissions,
      profile,
      refresh,
      status,
      superAdmin,
      tenantCode,
      tenantId,
      username,
    ],
  )

  return (
    <TianquanSessionContext.Provider value={value}>
      {children}
    </TianquanSessionContext.Provider>
  )
}

export function useTianquanSession(): TianquanSessionContextValue {
  const ctx = useContext(TianquanSessionContext)
  if (!ctx) {
    throw new Error('useTianquanSession must be used within TianquanSessionProvider')
  }
  return ctx
}
