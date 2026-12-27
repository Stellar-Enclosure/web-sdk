import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  buildStellarAuthHeaders,
  inspectTianquanSessionProfile,
  isEmbeddedInPortal,
  logoutTianquanSession,
  redirectToBffLogin,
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
  readonly avatarUrl?: string
  readonly subscribedApps?: readonly string[]
  readonly roleCodes?: readonly string[]
  readonly roleNames?: readonly string[]
  readonly pageCodes?: readonly string[]
  readonly actionCodes?: readonly string[]
  readonly permissions?: readonly string[]
  readonly sessionExpiresAt?: string
}

export interface TianquanSessionProviderProps {
  readonly appCode?: string
  readonly localDevFallbackProfile?: TianquanLocalDevFallbackProfile | boolean | null
  readonly strictPermissions?: boolean
  readonly strictBffAuth?: boolean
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

function hasDeployedRuntimeConfig(): boolean {
  if (typeof window === 'undefined') return false
  return Boolean((window as { __STELLAR_CONFIG__?: unknown }).__STELLAR_CONFIG__)
}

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
    ...(cfg.avatarUrl ? { avatarUrl: cfg.avatarUrl } : {}),
    subscribedApps: cfg.subscribedApps ?? (appCode ? [appCode] : []),
    roleCodes: cfg.roleCodes ?? [],
    roleNames: cfg.roleNames ?? [],
    pageCodes: cfg.pageCodes ?? [],
    actionCodes,
    permissions,
    ...(cfg.sessionExpiresAt ? { sessionExpiresAt: cfg.sessionExpiresAt } : {}),
  }
}

export function TianquanSessionProvider({
  appCode,
  localDevFallbackProfile = true,
  strictPermissions = false,
  strictBffAuth = false,
  portalLoginUrl,
  children,
}: TianquanSessionProviderProps) {
  const [status, setStatus] = useState<TianquanSessionStatus>('loading')
  const [profile, setProfile] = useState<TianquanSessionProfile | null>(null)
  const [error, setError] = useState<string | undefined>(undefined)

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

        if (
          !strictBffAuth &&
          localDevFallbackProfile &&
          !isEmbeddedInPortal() &&
          !hasDeployedRuntimeConfig()
        ) {
          setProfile(buildLocalFallbackProfile(localDevFallbackProfile, appCode))
          setStatus('authenticated')
          return
        }

        setProfile(null)
        setStatus('unauthenticated')
      } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return
        }
        setProfile(null)
        setStatus('error')
        setError(err instanceof Error ? err.message : '身份认证校验失败')
      }
    },
    [appCode, localDevFallbackProfile, strictBffAuth],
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
    return subscribeTianquanSessionEvents((event) => {
      if (event.type === 'LOGGED_OUT') {
        setProfile(null)
        setStatus('unauthenticated')
      } else if (event.type === 'SESSION_UPDATED') {
        void bootstrap()
      }
    })
  }, [bootstrap])

  const login = useCallback(async (returnTo?: string) => {
    setError(undefined)
    redirectToBffLogin(returnTo)
  }, [])

  const logout = useCallback(async () => {
    await logoutTianquanSession({
      redirectToLogin: true,
      portalLoginUrl,
    })
    setProfile(null)
    setStatus('unauthenticated')
  }, [portalLoginUrl])

  const refresh = useCallback(async () => {
    await bootstrap()
  }, [bootstrap])

  const buildHeaders = useCallback(
    (signal?: AbortSignal) =>
      buildStellarAuthHeaders({
        appCode,
        signal,
      }),
    [appCode],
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
