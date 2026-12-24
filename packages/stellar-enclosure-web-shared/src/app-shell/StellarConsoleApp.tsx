import { GlobalOutlined, LogoutOutlined } from '@ant-design/icons'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App as AntdApp, Badge, Button, ConfigProvider, Result, Space, Spin, Tag } from 'antd'
import enUS from 'antd/locale/en_US'
import zhCN from 'antd/locale/zh_CN'
import i18next from 'i18next'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  BrowserRouter,
  createMemoryRouter,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom'
import {
  createStellarOAuthClient,
  isEmbeddedInPortal,
  relayStellarPopupCallback,
  STELLAR_OIDC_LOGIN_CALLBACK_PATH,
  STELLAR_OIDC_POPUP_CALLBACK_PATH,
} from '../auth/tianquanSession'
import {
  TianquanSessionProvider,
  useTianquanSession,
  type TianquanLocalDevFallbackProfile,
} from '../auth/TianquanSessionProvider'
import { AppErrorBoundary } from '../components/AppErrorBoundary'
import { DashboardLoading } from '../components/DashboardLoading'
import { I18nProvider, useT } from '../i18n'
import {
  usePlatformLocale,
  type StellarAppI18n,
} from '../i18n/tianshuI18nRuntime'
import { EnterpriseLayout } from '../layout/EnterpriseLayout'
import type { EnterpriseLayoutConfig, EnterpriseNavigationItem } from '../layout/types'
import { AdminThemeProvider } from '../theme/ThemeProvider'
import {
  bridgeFail,
  bridgeOk,
  validateRelativeRoutePath,
  type AppCatalogStatus,
  type AppPageDescriptor,
  type BridgeResult,
  type Presentation,
  type RouteTarget,
  type WorkbenchHost,
} from '../workbench/contracts'
import { EmbeddedWorkbench, useEmbeddedWorkbench } from '../workbench/EmbeddedWorkbench'

export interface StellarConsoleMenuGroup {
  readonly key: string
  readonly labelZh: string
  readonly labelEn: string
  readonly labelKey?: string
  readonly icon?: ReactNode
}

export interface StellarConsoleRedirectDescriptor {
  readonly from: string
  readonly to: string
  readonly defaultSearch?: string
}

export interface StellarConsolePageDescriptor {
  readonly pageId: string
  readonly pageCode?: string
  readonly path: string
  readonly navKey?: string
  readonly labelZh: string
  readonly labelEn: string
  readonly navLabelKey?: string
  readonly icon?: ReactNode
  readonly groupKey?: string
  readonly groupLabelZh?: string
  readonly groupLabelEn?: string
  readonly element: ReactNode
  readonly hideInMenu?: boolean
  readonly hideInWorkbench?: boolean
  readonly activePathPrefixes?: readonly string[]
  readonly identityParams?: readonly string[]
  readonly queryKeys?: readonly string[]
  readonly isDashboard?: boolean
}

export interface StellarConsoleDashboardSkeletonConfig {
  readonly kpiCount?: number
  readonly chartColumns?: readonly number[]
  readonly tableColumns?: readonly number[]
}

export interface StellarConsolePublicRoute {
  readonly path: string
  readonly element: ReactNode
}

export interface StellarConsoleConfig {
  readonly appCode: string
  readonly basePath?: string
  readonly defaultPath?: string
  readonly titleZh: string
  readonly titleEn: string
  readonly shortNameZh?: string
  readonly shortNameEn?: string
  readonly version?: string
  readonly tenantTagColor?: string
  readonly langToggleTestId?: string
  readonly logo?: ReactNode
  readonly extraHeaderActions?: ReactNode
  readonly groups?: readonly StellarConsoleMenuGroup[]
  readonly pages: readonly StellarConsolePageDescriptor[]
  readonly redirects?: readonly StellarConsoleRedirectDescriptor[]
  readonly publicRoutes?: readonly StellarConsolePublicRoute[]
  readonly workbenchHost?: WorkbenchHost
  readonly i18n?: StellarAppI18n
  readonly i18nNamespace?: string
  readonly localDevFallbackProfile?: TianquanLocalDevFallbackProfile | boolean | null
  readonly strictPermissions?: boolean
  readonly portalLoginUrl?: string
  readonly dashboardSkeleton?: StellarConsoleDashboardSkeletonConfig
  readonly queryClient?: QueryClient
  readonly queryRetry?: number | boolean
}

export interface StellarConsoleAppProps {
  readonly config: StellarConsoleConfig
}

interface WujieWorkbenchWindow extends Window {
  $wujie?: {
    props?: {
      embedded?: boolean
      workbenchHost?: WorkbenchHost
    }
  }
}

export function extractRouteIdentityParams(pattern: string): readonly string[] {
  const segments = pattern.split('/').filter(Boolean)
  const params: string[] = []
  for (const seg of segments) {
    if (seg.startsWith(':') && seg.length > 1) {
      params.push(seg.slice(1))
    }
  }
  return params
}

function matchRoutePattern(pattern: string, targetPath: string): boolean {
  if (pattern === targetPath) return true
  const patternSegments = pattern.split('/').filter(Boolean)
  const targetSegments = targetPath.split('/').filter(Boolean)
  if (patternSegments.length !== targetSegments.length) return false
  for (let i = 0; i < patternSegments.length; i += 1) {
    const p = patternSegments[i]!
    const t = targetSegments[i]!
    if (p.startsWith(':')) {
      if (!t) return false
    } else if (p !== t) {
      return false
    }
  }
  return true
}

export interface MatchedStellarConsoleRoute {
  readonly page: StellarConsolePageDescriptor
  readonly targetPath: string
  readonly defaultSearch?: string
}

export function matchStellarConsolePage(
  rawPath: string,
  pages: readonly StellarConsolePageDescriptor[],
  options: {
    readonly defaultPath?: string
    readonly redirects?: readonly StellarConsoleRedirectDescriptor[]
  } = {},
): MatchedStellarConsoleRoute | null {
  if (!validateRelativeRoutePath(rawPath)) return null
  const defaultPath = options.defaultPath ?? '/workbench'
  const trimmed =
    rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath

  const matchedRedirect = options.redirects?.find((r) => r.from === trimmed)
  if (matchedRedirect) {
    const redirectedPage =
      pages.find((p) => p.path === matchedRedirect.to) ??
      pages.find((p) => matchRoutePattern(p.path, matchedRedirect.to))
    if (!redirectedPage) return null
    return {
      page: redirectedPage,
      targetPath: matchedRedirect.to,
      defaultSearch: matchedRedirect.defaultSearch,
    }
  }

  const hasExplicitMatch = pages.some((p) => p.path === trimmed)
  const canonical =
    !hasExplicitMatch &&
    (trimmed === '/' ||
      trimmed === '/workbench' ||
      trimmed === '/dashboard' ||
      trimmed === '/overview')
      ? defaultPath
      : trimmed

  const exact = pages.find((p) => p.path === canonical)
  if (exact) {
    return { page: exact, targetPath: canonical }
  }

  const parameterized = pages.find((p) => matchRoutePattern(p.path, canonical))
  if (parameterized) {
    return { page: parameterized, targetPath: canonical }
  }

  return null
}

export function buildStellarConsoleCatalogPages(
  pages: readonly StellarConsolePageDescriptor[],
  options: {
    readonly isEn: boolean
    readonly groups?: readonly StellarConsoleMenuGroup[]
    readonly allowsPage?: (pageCode: string) => boolean
    readonly translate?: (key: string, fallback: string) => string
  },
): readonly AppPageDescriptor[] {
  const groupMap = new Map(options.groups?.map((g) => [g.key, g]) ?? [])
  const resolveText = (key: string | undefined, zh: string, en: string): string => {
    const fallback = options.isEn ? en : zh
    return key && options.translate ? options.translate(key, fallback) : fallback
  }

  return pages
    .filter((page) => !page.hideInWorkbench)
    .filter((page) =>
      options.allowsPage ? options.allowsPage(page.pageCode ?? page.pageId) : true,
    )
    .map((page) => {
      const group = page.groupKey ? groupMap.get(page.groupKey) : undefined
      const groupLabel = page.groupKey
        ? group
          ? resolveText(group.labelKey, group.labelZh, group.labelEn)
          : page.groupLabelZh || page.groupLabelEn
            ? options.isEn
              ? page.groupLabelEn || page.groupLabelZh || page.groupKey
              : page.groupLabelZh || page.groupLabelEn || page.groupKey
            : undefined
        : undefined

      return {
        pageId: page.pageId,
        pattern: page.path,
        label: resolveText(page.navLabelKey, page.labelZh, page.labelEn),
        ...(page.groupKey && groupLabel
          ? {
              groupKey: page.groupKey,
              groupLabel,
            }
          : {}),
        identityParams: page.identityParams ?? extractRouteIdentityParams(page.path),
        queryKeys: page.queryKeys ?? [],
      }
    })
}

export function buildStellarConsoleNavigation(
  pages: readonly StellarConsolePageDescriptor[],
  options: {
    readonly isEn: boolean
    readonly groups?: readonly StellarConsoleMenuGroup[]
    readonly allowsPage?: (pageCode: string) => boolean
    readonly translate?: (key: string, fallback: string) => string
  },
): readonly EnterpriseNavigationItem[] {
  const groupMap = new Map(options.groups?.map((g) => [g.key, g]) ?? [])
  const resolveText = (key: string | undefined, zh: string, en: string): string => {
    const fallback = options.isEn ? en : zh
    return key && options.translate ? options.translate(key, fallback) : fallback
  }

  const visiblePages = pages
    .filter((page) => !page.hideInMenu)
    .filter((page) =>
      options.allowsPage ? options.allowsPage(page.pageCode ?? page.pageId) : true,
    )

  type NavSlot =
    | { readonly kind: 'item'; readonly item: EnterpriseNavigationItem }
    | {
        readonly kind: 'group'
        readonly groupKey: string
        readonly children: EnterpriseNavigationItem[]
      }

  const slots: NavSlot[] = []
  const groupSlots = new Map<string, Extract<NavSlot, { kind: 'group' }>>()

  for (const page of visiblePages) {
    const navItem: EnterpriseNavigationItem = {
      key: page.navKey ?? page.pageId,
      label: resolveText(page.navLabelKey, page.labelZh, page.labelEn),
      path: page.path,
      icon: page.icon,
      ...(page.activePathPrefixes ? { activePathPrefixes: page.activePathPrefixes } : {}),
    }

    if (!page.groupKey) {
      slots.push({ kind: 'item', item: navItem })
    } else {
      let groupSlot = groupSlots.get(page.groupKey)
      if (!groupSlot) {
        groupSlot = { kind: 'group', groupKey: page.groupKey, children: [] }
        groupSlots.set(page.groupKey, groupSlot)
        slots.push(groupSlot)
      }
      groupSlot.children.push(navItem)
    }
  }

  const result: EnterpriseNavigationItem[] = []
  for (const slot of slots) {
    if (slot.kind === 'item') {
      result.push(slot.item)
    } else if (slot.children.length > 0) {
      const group = groupMap.get(slot.groupKey)
      const firstPageInGroup = visiblePages.find((p) => p.groupKey === slot.groupKey)
      const label = group
        ? resolveText(group.labelKey, group.labelZh, group.labelEn)
        : options.isEn
          ? firstPageInGroup?.groupLabelEn || firstPageInGroup?.groupLabelZh || slot.groupKey
          : firstPageInGroup?.groupLabelZh || firstPageInGroup?.groupLabelEn || slot.groupKey
      result.push({
        key: `group-${slot.groupKey}`,
        label,
        icon: group?.icon,
        children: slot.children,
      })
    }
  }
  return result
}

function validateAndNormalizeBasePath(rawBase: string | undefined, appCode: string): string {
  const candidate = rawBase?.trim() || `/${appCode}/`
  if (
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    /[\\?#%]/.test(candidate) ||
    /\/{2,}/.test(candidate) ||
    candidate.split('/').some((seg) => seg === '.' || seg === '..')
  ) {
    return `/${appCode}/`
  }
  return candidate === '/' ? '/' : candidate.replace(/\/?$/, '/')
}

function resolveBrowserBasename(normalizedBasePath: string, appCode: string): string {
  if (typeof window === 'undefined') return '/'
  const pathname = window.location.pathname
  const trimmed = normalizedBasePath === '/' ? '' : normalizedBasePath.replace(/\/+$/, '')
  if (trimmed && (pathname === trimmed || pathname.startsWith(`${trimmed}/`))) {
    return trimmed
  }
  const appPrefix = `/${appCode}`
  if (pathname === appPrefix || pathname.startsWith(`${appPrefix}/`)) {
    return appPrefix
  }
  return '/'
}

function useConsoleTranslate(ns: string) {
  const rawT = useT(ns)
  const { locale } = usePlatformLocale()
  return useCallback(
    (key: string, fallback: string): string => {
      if (i18next.isInitialized && i18next.exists(key, { ns, lng: locale })) {
        const val = rawT(key)
        if (typeof val === 'string' && val.trim() && val !== key) {
          return val
        }
      }
      return fallback
    },
    [locale, ns, rawT],
  )
}

function ConsoleOidcCallbackPage({
  appCode,
  defaultPath,
}: {
  readonly appCode: string
  readonly defaultPath: string
}) {
  const navigate = useNavigate()
  const { isEn } = usePlatformLocale()
  const { refresh } = useTianquanSession()
  const [error, setError] = useState('')

  useEffect(() => {
    const client = createStellarOAuthClient(appCode)
    if (!client) {
      void navigate(defaultPath, { replace: true })
      return
    }
    client
      .completeRedirect(window.location.href)
      .then(async (res) => {
        client.enableSilentRenewal()
        await refresh()
        void navigate(res.returnTo || defaultPath, { replace: true })
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : isEn
              ? 'OIDC callback processing failed'
              : 'OIDC 回调处理失败',
        )
      })
  }, [appCode, defaultPath, isEn, navigate, refresh])

  if (error) {
    return (
      <Result
        status="error"
        title={isEn ? 'Sign-In Callback Failed' : '登录回调失败'}
        subTitle={error}
        extra={
          <Button type="primary" onClick={() => void navigate(defaultPath, { replace: true })}>
            {isEn ? 'Back to Workbench' : '返回工作台'}
          </Button>
        }
      />
    )
  }

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        flex: '1 1 0%',
        width: '100%',
        height: '100%',
        minHeight: 320,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        boxSizing: 'border-box',
      }}
    >
      <Spin
        size="large"
        description={isEn ? 'Completing sign-in...' : '正在完成身份认证...'}
      />
    </div>
  )
}

function ConsoleOidcPopupPage() {
  const { registrationId = '' } = useParams()
  const { isEn } = usePlatformLocale()

  useEffect(() => {
    relayStellarPopupCallback(registrationId)
  }, [registrationId])

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        flex: '1 1 0%',
        width: '100%',
        height: '100%',
        minHeight: 240,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        boxSizing: 'border-box',
      }}
    >
      <Spin
        size="large"
        description={isEn ? 'Syncing authentication state...' : '正在同步认证状态...'}
      />
    </div>
  )
}

function isConsoleDashboardPath(
  pathname: string,
  config: StellarConsoleConfig,
  defaultPath: string,
): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  if (
    normalized === '/' ||
    normalized === '/workbench' ||
    normalized === '/dashboard' ||
    normalized === '/overview' ||
    normalized === defaultPath
  ) {
    return true
  }
  const matched = matchStellarConsolePage(normalized, config.pages, {
    defaultPath,
    redirects: config.redirects,
  })
  return Boolean(matched?.page.isDashboard || matched?.targetPath === defaultPath)
}

function RequireConsoleAuth({
  config,
  defaultPath,
  children,
}: {
  readonly config: StellarConsoleConfig
  readonly defaultPath: string
  readonly children: ReactNode
}) {
  const { status, loading, authenticated, error, login, refresh } = useTianquanSession()
  const { isEn } = usePlatformLocale()
  const translate = useConsoleTranslate(config.i18nNamespace ?? 'common')
  const { pathname } = useLocation()

  if (loading) {
    const description = translate(
      'authLoading',
      isEn ? 'Verifying session...' : '正在加载...',
    )
    if (isConsoleDashboardPath(pathname, config, defaultPath)) {
      const skeleton = config.dashboardSkeleton
      return (
        <div
          style={{
            width: '100%',
            height: '100%',
            padding: 12,
            boxSizing: 'border-box',
            overflowY: 'auto',
          }}
        >
          <DashboardLoading
            loading
            description={description}
            kpiCount={skeleton?.kpiCount ?? 4}
            chartColumns={skeleton?.chartColumns ? [...skeleton.chartColumns] : [13, 11]}
            tableColumns={skeleton?.tableColumns ? [...skeleton.tableColumns] : [24]}
          />
        </div>
      )
    }
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          flex: '1 1 0%',
          width: '100%',
          height: '100%',
          minHeight: 320,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          boxSizing: 'border-box',
        }}
      >
        <Spin size="large" description={description} />
      </div>
    )
  }

  if (status === 'forbidden') {
    return (
      <Result
        status="403"
        title={isEn ? 'Access Denied (403)' : '无访问权限 (403)'}
        subTitle={
          error ||
          (isEn
            ? 'Your current account is not subscribed or authorized for this console.'
            : '当前账号暂未开通或无权访问该控制台。')
        }
        extra={
          <Button onClick={() => void refresh()}>
            {translate('retry', isEn ? 'Retry' : '重试')}
          </Button>
        }
      />
    )
  }

  if (!authenticated) {
    const platformTitle = translate(
      'platformTitle',
      isEn ? config.titleEn : config.titleZh,
    )
    const promptText = translate(
      'authPromptSubTitle',
      isEn ? 'Please sign in via Portal first.' : '请先通过星垣工作台登录。',
    )
    const signInText = translate(
      'signInPortal',
      isEn ? 'Go to Portal' : '前往工作台登录',
    )
    return (
      <Result
        status="info"
        title={platformTitle}
        subTitle={error || promptText}
        extra={
          <Button type="primary" size="large" onClick={() => void login()}>
            {signInText}
          </Button>
        }
      />
    )
  }

  return <>{children}</>
}

function ConsolePageGuard({
  pageCode,
  defaultPath,
  children,
}: {
  readonly pageCode: string
  readonly defaultPath: string
  readonly children: ReactNode
}) {
  const { allowsPage } = useTianquanSession()
  const { isEn } = usePlatformLocale()
  const navigate = useNavigate()

  if (!allowsPage(pageCode)) {
    return (
      <Result
        status="403"
        title={isEn ? 'Access Denied (403)' : '无访问权限 (403)'}
        subTitle={
          isEn
            ? 'Your current account does not have permission for this page.'
            : '当前账号缺少该页面的访问权限。'
        }
        extra={
          <Button type="primary" onClick={() => void navigate(defaultPath, { replace: true })}>
            {isEn ? 'Back' : '返回'}
          </Button>
        }
      />
    )
  }

  return <>{children}</>
}

function ConsoleShellLayout({
  config,
  normalizedBasePath,
  workbenchMode,
}: {
  readonly config: StellarConsoleConfig
  readonly normalizedBasePath: string
  readonly workbenchMode: boolean
}) {
  const { identity, tenantCode, tenantId, allowsPage, logout } = useTianquanSession()
  const { isEn, toggleLocale } = usePlatformLocale()
  const translate = useConsoleTranslate(config.i18nNamespace ?? 'common')

  const navigation = useMemo(
    () =>
      buildStellarConsoleNavigation(config.pages, {
        isEn,
        groups: config.groups,
        allowsPage,
        translate,
      }),
    [allowsPage, config.groups, config.pages, isEn, translate],
  )

  const embedded = isEmbeddedInPortal()
  const platformName = translate('platformTitle', isEn ? config.titleEn : config.titleZh)
  const shortName = translate(
    'platformShort',
    isEn
      ? config.shortNameEn || config.titleEn
      : config.shortNameZh || config.titleZh,
  )
  const tenantPrefix = translate(
    'tenantLabel',
    translate('tenantPrefix', isEn ? 'Tenant' : '租户'),
  )
  const connectedText = translate('connected', isEn ? 'Connected' : '已连接')
  const signOutText = translate('signOut', isEn ? 'Sign Out' : '退出登录')

  const baseLayoutConfig: EnterpriseLayoutConfig = {
    platformName,
    logo: config.logo ?? (
      <img
        src={`${normalizedBasePath}favicon.png`}
        alt={shortName}
        width={28}
        height={28}
        style={{ display: 'block' }}
      />
    ),
    navigation,
    labels: {
      mainMenu: translate('mainMenu', isEn ? 'Main Menu' : '主菜单'),
      userMenu: translate('userMenu', isEn ? 'User Menu' : '用户菜单'),
      openNavigation: translate('openNavigation', isEn ? 'Open Navigation' : '打开导航'),
      version: translate('version', isEn ? 'Version' : '版本'),
    },
    actions: (
      <Space size={12}>
        {config.extraHeaderActions}
        <Button
          size="small"
          type="text"
          icon={<GlobalOutlined />}
          data-testid={config.langToggleTestId ?? `${config.appCode}-lang-toggle`}
          onClick={toggleLocale}
        >
          {isEn ? '中文' : 'EN'}
        </Button>
        <Tag color={config.tenantTagColor ?? 'blue'}>
          {tenantCode || `${tenantPrefix} #${tenantId}`}
        </Tag>
        <Badge status="success" text={connectedText} />
      </Space>
    ),
    user: {
      name: identity,
      menu: [
        {
          key: 'logout',
          label: signOutText,
          icon: <LogoutOutlined />,
          onClick: () => {
            void logout()
          },
        },
      ],
    },
    ...(config.version ? { footer: { version: config.version } } : {}),
    contentStyle: {
      height: '100%',
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      padding: 12,
    },
  }

  const layoutConfig: EnterpriseLayoutConfig = workbenchMode
    ? { ...baseLayoutConfig, layoutMode: 'content', hideHeader: true, hideFooter: true }
    : embedded
      ? { ...baseLayoutConfig, layoutMode: 'embedded', hideHeader: true, hideFooter: true }
      : baseLayoutConfig

  return (
    <EnterpriseLayout config={layoutConfig}>
      <div
        data-workbench-app-id={config.appCode}
        data-workbench-app={config.appCode}
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: '1 1 0%',
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <Outlet />
      </div>
    </EnterpriseLayout>
  )
}

type WorkbenchNavRequestFn = (
  mode: 'push' | 'replace',
  target: { readonly path: string; readonly search?: string },
) => BridgeResult

function WorkbenchNavigationSync({
  requestNavRef,
}: {
  readonly requestNavRef: { current: WorkbenchNavRequestFn | null }
}) {
  const { requestNavigation } = useEmbeddedWorkbench()
  useEffect(() => {
    requestNavRef.current = requestNavigation
    return () => {
      if (requestNavRef.current === requestNavigation) {
        requestNavRef.current = null
      }
    }
  }, [requestNavRef, requestNavigation])
  return null
}

function ConsoleWorkbenchRouter({
  config,
  workbenchHost,
  normalizedBasePath,
  defaultPath,
}: {
  readonly config: StellarConsoleConfig
  readonly workbenchHost: WorkbenchHost
  readonly normalizedBasePath: string
  readonly defaultPath: string
}) {
  const { status: authStatus, loading, authenticated, allowsPage } = useTianquanSession()
  const { isEn } = usePlatformLocale()
  const translate = useConsoleTranslate(config.i18nNamespace ?? 'common')

  const hostNavigationDepthRef = useRef(0)
  const hostNavigationSeqRef = useRef(0)
  const lastHostUrlRef = useRef('/__workbench/idle')
  const activePresentedTabKeyRef = useRef<string | undefined>(undefined)
  const requestNavRef = useRef<WorkbenchNavRequestFn | null>(null)

  const hasOverviewPage = config.pages.some((p) => p.path === '/overview')
  const hasDashboardPage = config.pages.some((p) => p.path === '/dashboard')

  const memRouter = useMemo(() => {
    const businessChildren = [
      ...config.pages.map((page) => ({
        path: page.path.replace(/^\/+/, ''),
        element: (
          <ConsolePageGuard
            pageCode={page.pageCode ?? page.pageId}
            defaultPath={defaultPath}
          >
            {page.element}
          </ConsolePageGuard>
        ),
      })),
      ...(!hasOverviewPage && defaultPath !== '/overview'
        ? [{ path: 'overview', element: <Navigate to={defaultPath} replace /> }]
        : []),
      ...(!hasDashboardPage && defaultPath !== '/dashboard'
        ? [{ path: 'dashboard', element: <Navigate to={defaultPath} replace /> }]
        : []),
      ...(config.redirects ?? []).map((r) => ({
        path: r.from.replace(/^\/+/, ''),
        element: (
          <Navigate to={`${r.to}${r.defaultSearch ?? ''}`} replace />
        ),
      })),
    ]

    return createMemoryRouter(
      [
        {
          path: STELLAR_OIDC_LOGIN_CALLBACK_PATH,
          element: (
            <ConsoleOidcCallbackPage
              appCode={config.appCode}
              defaultPath={defaultPath}
            />
          ),
        },
        {
          path: STELLAR_OIDC_POPUP_CALLBACK_PATH,
          element: <ConsoleOidcPopupPage />,
        },
        ...(config.publicRoutes ?? []).map((route) => ({
          path: route.path,
          element: route.element,
        })),
        {
          path: '/',
          element: (
            <RequireConsoleAuth config={config} defaultPath={defaultPath}>
              <ConsoleShellLayout
                config={config}
                normalizedBasePath={normalizedBasePath}
                workbenchMode
              />
            </RequireConsoleAuth>
          ),
          children: [
            { path: '__workbench/idle', element: null },
            ...businessChildren,
          ],
        },
      ],
      { initialEntries: ['/__workbench/idle'] },
    )
  }, [config, defaultPath, hasDashboardPage, hasOverviewPage, normalizedBasePath])

  useEffect(() => {
    const unsubscribe = memRouter.subscribe((state) => {
      if (hostNavigationDepthRef.current > 0) return
      if (state.location.pathname === '/__workbench/idle') return
      const matched = matchStellarConsolePage(state.location.pathname, config.pages, {
        defaultPath,
        redirects: config.redirects,
      })
      if (!matched) return
      const mode = state.historyAction === 'REPLACE' ? 'replace' : 'push'
      const target: RouteTarget = {
        path: state.location.pathname,
        search: state.location.search,
      }
      hostNavigationDepthRef.current += 1
      void memRouter
        .navigate(lastHostUrlRef.current, { replace: true })
        .finally(() => {
          hostNavigationDepthRef.current = Math.max(0, hostNavigationDepthRef.current - 1)
          requestNavRef.current?.(mode, target)
        })
    })
    return () => {
      unsubscribe()
    }
  }, [config.pages, config.redirects, defaultPath, memRouter])

  const navigateFromHost = useCallback(
    async (nextUrl: string) => {
      const seq = ++hostNavigationSeqRef.current
      lastHostUrlRef.current = nextUrl
      hostNavigationDepthRef.current += 1
      try {
        await memRouter.navigate(nextUrl, { replace: true })
        if (hostNavigationSeqRef.current === seq) {
          lastHostUrlRef.current = nextUrl
        }
      } finally {
        hostNavigationDepthRef.current = Math.max(0, hostNavigationDepthRef.current - 1)
      }
    },
    [memRouter],
  )

  const catalogStatus: AppCatalogStatus = loading
    ? 'authorizing'
    : authStatus === 'error'
      ? 'failed'
      : authenticated
        ? 'ready'
        : 'denied'

  const catalogPages = useMemo(() => {
    if (catalogStatus !== 'ready') return []
    return buildStellarConsoleCatalogPages(config.pages, {
      isEn,
      groups: config.groups,
      allowsPage,
      translate,
    })
  }, [allowsPage, catalogStatus, config.groups, config.pages, isEn, translate])

  const handlePresent = useCallback(
    async (presentation: Presentation): Promise<BridgeResult> => {
      if (presentation.signal.aborted) {
        return bridgeFail('SUPERSEDED')
      }
      if (presentation.mode === 'suspend') {
        return bridgeOk()
      }
      if (presentation.mode === 'close') {
        if (activePresentedTabKeyRef.current === presentation.tabKey) {
          activePresentedTabKeyRef.current = undefined
          if (memRouter.state.location.pathname !== '/__workbench/idle') {
            await navigateFromHost('/__workbench/idle')
          }
        }
        return bridgeOk()
      }

      const matched = matchStellarConsolePage(presentation.target.path, config.pages, {
        defaultPath,
        redirects: config.redirects,
      })
      if (!matched) {
        return bridgeFail('NOT_FOUND')
      }
      const effectivePageCode = matched.page.pageCode ?? matched.page.pageId
      if (!authenticated || !allowsPage(effectivePageCode)) {
        return bridgeFail('DENIED')
      }

      activePresentedTabKeyRef.current = presentation.tabKey
      const effectiveSearch =
        presentation.target.search || matched.defaultSearch || ''
      await navigateFromHost(`${matched.targetPath}${effectiveSearch}`)
      return bridgeOk()
    },
    [
      allowsPage,
      authenticated,
      config.pages,
      config.redirects,
      defaultPath,
      memRouter,
      navigateFromHost,
    ],
  )

  return (
    <EmbeddedWorkbench
      host={workbenchHost}
      status={catalogStatus}
      pages={catalogPages}
      onPresent={handlePresent}
    >
      <WorkbenchNavigationSync requestNavRef={requestNavRef} />
      <RouterProvider router={memRouter} />
    </EmbeddedWorkbench>
  )
}

function ConsoleStandaloneBrowserRouter({
  config,
  normalizedBasePath,
  defaultPath,
}: {
  readonly config: StellarConsoleConfig
  readonly normalizedBasePath: string
  readonly defaultPath: string
}) {
  const basename = resolveBrowserBasename(normalizedBasePath, config.appCode)
  const hasOverviewPage = config.pages.some((p) => p.path === '/overview')
  const hasDashboardPage = config.pages.some((p) => p.path === '/dashboard')

  return (
    <BrowserRouter basename={basename}>
      <Routes>
        <Route
          path={STELLAR_OIDC_LOGIN_CALLBACK_PATH}
          element={
            <ConsoleOidcCallbackPage
              appCode={config.appCode}
              defaultPath={defaultPath}
            />
          }
        />
        <Route
          path={STELLAR_OIDC_POPUP_CALLBACK_PATH}
          element={<ConsoleOidcPopupPage />}
        />
        {(config.publicRoutes ?? []).map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
        <Route
          path="/"
          element={
            <RequireConsoleAuth config={config} defaultPath={defaultPath}>
              <ConsoleShellLayout
                config={config}
                normalizedBasePath={normalizedBasePath}
                workbenchMode={false}
              />
            </RequireConsoleAuth>
          }
        >
          <Route index element={<Navigate to={defaultPath} replace />} />
          {config.pages.map((page) => (
            <Route
              key={page.pageId}
              path={page.path.replace(/^\/+/, '')}
              element={
                <ConsolePageGuard
                  pageCode={page.pageCode ?? page.pageId}
                  defaultPath={defaultPath}
                >
                  {page.element}
                </ConsolePageGuard>
              }
            />
          ))}
          {!hasOverviewPage && defaultPath !== '/overview' && (
            <Route path="overview" element={<Navigate to={defaultPath} replace />} />
          )}
          {!hasDashboardPage && defaultPath !== '/dashboard' && (
            <Route path="dashboard" element={<Navigate to={defaultPath} replace />} />
          )}
          {(config.redirects ?? []).map((r) => (
            <Route
              key={r.from}
              path={r.from.replace(/^\/+/, '')}
              element={<Navigate to={`${r.to}${r.defaultSearch ?? ''}`} replace />}
            />
          ))}
          <Route path="*" element={<Navigate to={defaultPath} replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

function ConsoleThemedContent({ config }: StellarConsoleAppProps) {
  const { isEn } = usePlatformLocale()
  const defaultPath = config.defaultPath ?? '/workbench'
  const normalizedBasePath = useMemo(
    () => validateAndNormalizeBasePath(config.basePath, config.appCode),
    [config.appCode, config.basePath],
  )

  const resolvedWorkbenchHost: WorkbenchHost | undefined =
    config.workbenchHost ??
    (typeof window !== 'undefined'
      ? (window as WujieWorkbenchWindow).$wujie?.props?.workbenchHost
      : undefined)

  return (
    <ConfigProvider locale={isEn ? enUS : zhCN}>
      <AntdApp
        style={{
          height: '100%',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <TianquanSessionProvider
          appCode={config.appCode}
          localDevFallbackProfile={config.localDevFallbackProfile}
          strictPermissions={config.strictPermissions}
          portalLoginUrl={config.portalLoginUrl}
        >
          {resolvedWorkbenchHost ? (
            <ConsoleWorkbenchRouter
              config={config}
              workbenchHost={resolvedWorkbenchHost}
              normalizedBasePath={normalizedBasePath}
              defaultPath={defaultPath}
            />
          ) : (
            <ConsoleStandaloneBrowserRouter
              config={config}
              normalizedBasePath={normalizedBasePath}
              defaultPath={defaultPath}
            />
          )}
        </TianquanSessionProvider>
      </AntdApp>
    </ConfigProvider>
  )
}

export function StellarConsoleApp({ config }: StellarConsoleAppProps) {
  const [queryClient] = useState(
    () =>
      config.queryClient ??
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: config.queryRetry ?? 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  )

  useEffect(() => {
    if (config.i18n) {
      void config.i18n.ensureInitialized()
    }
  }, [config.i18n])

  useEffect(() => {
    const ownsQueryClient = !config.queryClient
    return () => {
      if (ownsQueryClient) {
        void queryClient.cancelQueries()
        queryClient.clear()
      }
    }
  }, [config.queryClient, queryClient])

  return (
    <AppErrorBoundary>
      <I18nProvider>
        <AdminThemeProvider>
          <QueryClientProvider client={queryClient}>
            <ConsoleThemedContent config={config} />
          </QueryClientProvider>
        </AdminThemeProvider>
      </I18nProvider>
    </AppErrorBoundary>
  )
}
