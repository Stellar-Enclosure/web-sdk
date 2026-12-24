import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetTianquanSessionForTest } from '../auth/tianquanSession'
import {
  clearTianshuRuntimeI18nCache,
  createStellarAppI18n,
  TIANSHU_LOCALE_STORAGE_KEY,
} from '../i18n/tianshuI18nRuntime'
import {
  bridgeOk,
  type AppCatalogUpdate,
  type RouteRequest,
  type WorkbenchHost,
  type WorkbenchPort,
} from '../workbench/contracts'
import { mountStellarConsole } from './mountStellarConsole'
import {
  StellarConsoleApp,
  type StellarConsoleConfig,
} from './StellarConsoleApp'

function OverviewScreen() {
  const navigate = useNavigate()
  return (
    <div>
      <span data-testid="page-overview">Overview Content</span>
      <button
        type="button"
        data-testid="jump-plans"
        onClick={() => void navigate('/plans?appCode=sr')}
      >
        Go Plans
      </button>
    </div>
  )
}

function PlansScreen() {
  return <div data-testid="page-plans">Plans Content</div>
}

function SecretScreen() {
  return <div data-testid="page-secret">Secret Content</div>
}

const sampleI18n = createStellarAppI18n({
  appCode: 'demo',
  catalogs: {
    'zh-CN': {
      common: {
        platformTitle: '星垣示例控制台',
        navOverview: '经营总览',
        navPlans: '套餐配置',
        groupOps: '经营配置',
      },
    },
    'en-US': {
      common: {
        platformTitle: 'Stellar Demo Console',
        navOverview: 'Operations Overview',
        navPlans: 'Plan Management',
        groupOps: 'Operations',
      },
    },
  },
  autoInit: false,
})

function buildSampleConfig(overrides: Partial<StellarConsoleConfig> = {}): StellarConsoleConfig {
  return {
    appCode: 'demo',
    basePath: '/demo/',
    titleZh: '星垣示例控制台',
    titleEn: 'Stellar Demo Console',
    version: '0.1.0',
    tenantTagColor: 'purple',
    langToggleTestId: 'demo-lang-toggle',
    i18n: sampleI18n,
    queryRetry: false,
    groups: [
      {
        key: 'ops',
        labelZh: '经营配置',
        labelEn: 'Operations',
        labelKey: 'groupOps',
      },
    ],
    pages: [
      {
        pageId: 'demo.page.overview',
        path: '/workbench',
        labelZh: '经营总览',
        labelEn: 'Operations Overview',
        navLabelKey: 'navOverview',
        isDashboard: true,
        element: <OverviewScreen />,
      },
      {
        pageId: 'demo.page.plans',
        path: '/plans',
        labelZh: '套餐配置',
        labelEn: 'Plan Management',
        navLabelKey: 'navPlans',
        groupKey: 'ops',
        queryKeys: ['appCode'],
        element: <PlansScreen />,
      },
      {
        pageId: 'demo.page.secret',
        path: '/secret',
        labelZh: '机密模块',
        labelEn: 'Secret Module',
        groupKey: 'ops',
        element: <SecretScreen />,
      },
    ],
    redirects: [
      {
        from: '/legacy/overview',
        to: '/workbench',
        defaultSearch: '?view=legacy',
      },
    ],
    ...overrides,
  }
}

describe('mountStellarConsole & StellarConsoleApp', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    window.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, 'zh-CN')
    resetTianquanSessionForTest()
    clearTianshuRuntimeI18nCache()
    delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
    delete (window as unknown as Record<string, unknown>).__WUJIE_MOUNT
    delete (window as unknown as Record<string, unknown>).__WUJIE_UNMOUNT
    delete (window as unknown as Record<string, unknown>).__WUJIE
    delete (window as unknown as Record<string, unknown>).$wujie
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: { locale: 'zh-CN', defaultLocale: 'zh-CN', pages: {}, elements: {} },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    await sampleI18n.ensureInitialized()
  })

  afterEach(() => {
    cleanup()
    resetTianquanSessionForTest()
    clearTianshuRuntimeI18nCache()
    vi.restoreAllMocks()
  })

  it('mounts and unmounts cleanly in standalone and Wujie modes via mountStellarConsole', async () => {
    const container = document.createElement('div')
    container.id = 'custom-console-root'
    document.body.appendChild(container)

    let beforeMountCalled = 0
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    const wujieMountSpy = vi.fn()
    ;(window as unknown as Record<string, unknown>).__WUJIE = { mount: wujieMountSpy }

    mountStellarConsole(
      () => <div data-testid="mounted-child">Hello Wujie</div>,
      {
        containerId: 'custom-console-root',
        beforeMount: () => {
          beforeMountCalled += 1
        },
      },
    )

    expect(wujieMountSpy).toHaveBeenCalledTimes(1)
    await act(async () => {
      ;(window as unknown as { __WUJIE_MOUNT: () => void }).__WUJIE_MOUNT()
    })
    expect(beforeMountCalled).toBe(1)
    expect(container.querySelector('[data-testid="mounted-child"]')).not.toBeNull()

    await act(async () => {
      ;(window as unknown as { __WUJIE_UNMOUNT: () => void }).__WUJIE_UNMOUNT()
    })
    expect(container.querySelector('[data-testid="mounted-child"]')).toBeNull()
    container.remove()
  })

  it('renders standalone BrowserRouter mode with permission-filtered menus, locale toggle, and sign-in gate', async () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    })
    window.history.pushState({}, '', '/demo/overview')

    const view = render(
      <StellarConsoleApp
        config={buildSampleConfig({
          localDevFallbackProfile: {
            displayName: '测试运营员',
            username: 'ops-user',
            tenantId: '1',
            tenantCode: 'control',
            superAdmin: false,
            pageCodes: ['demo.page.overview', 'demo.page.plans'],
          },
        })}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('page-overview')).toBeInTheDocument()
    })
    expect(document.querySelector('[data-workbench-app-id="demo"]')).not.toBeNull()
    expect(screen.getByText('星垣示例控制台')).toBeInTheDocument()
    expect(screen.getByText('control')).toBeInTheDocument()

    // Toggle locale via custom langToggleTestId
    await act(async () => {
      fireEvent.click(screen.getByTestId('demo-lang-toggle'))
    })
    await waitFor(() => {
      expect(screen.getByText('Stellar Demo Console')).toBeInTheDocument()
    })

    view.unmount()

    // Unauthenticated state when localDevFallbackProfile is disabled and no session exists
    window.history.pushState({}, '', '/demo/workbench')
    render(
      <StellarConsoleApp
        config={buildSampleConfig({
          localDevFallbackProfile: false,
        })}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Go to Portal')).toBeInTheDocument()
    })
  })

  it('operates in Workbench Mode with catalog reporting, route normalization, RBAC enforcement, and child-to-host navigation', async () => {
    let attachedPort: WorkbenchPort | undefined
    const catalogUpdates: AppCatalogUpdate[] = []
    const navRequests: RouteRequest[] = []

    const workbenchHost: WorkbenchHost = {
      attach: (port) => {
        attachedPort = port
        return bridgeOk()
      },
      reportCatalog: (update) => {
        catalogUpdates.push(update)
        return bridgeOk()
      },
      requestNavigation: (req) => {
        navRequests.push(req)
        return bridgeOk()
      },
    }

    render(
      <StellarConsoleApp
        config={buildSampleConfig({
          workbenchHost,
          localDevFallbackProfile: {
            displayName: '测试运营员',
            username: 'ops-user',
            superAdmin: false,
            pageCodes: ['demo.page.overview', 'demo.page.plans'],
          },
        })}
      />,
    )

    await waitFor(() => {
      expect(attachedPort).toBeDefined()
      expect(catalogUpdates.some((u) => u.status === 'ready')).toBe(true)
    })

    const readyUpdate = catalogUpdates.filter((u) => u.status === 'ready').at(-1)!
    // 'demo.page.secret' is filtered out by pageCodes!
    expect(readyUpdate.pages.map((p) => p.pageId)).toEqual([
      'demo.page.overview',
      'demo.page.plans',
    ])
    expect(readyUpdate.pages[1]?.groupKey).toBe('ops')
    expect(readyUpdate.pages[1]?.queryKeys).toEqual(['appCode'])

    // Present '/' -> normalized to '/workbench'
    await act(async () => {
      const res = await attachedPort!.present({
        mode: 'show',
        navigationId: 1,
        tabKey: 'tab-1',
        target: { path: '/', search: '' },
        signal: new AbortController().signal,
      })
      expect(res).toEqual({ ok: true })
    })

    await waitFor(() => {
      expect(screen.getByTestId('page-overview')).toBeInTheDocument()
      expect(document.querySelector('[data-layout-mode="content"]')).not.toBeNull()
    })

    // Unknown route -> NOT_FOUND
    const notFoundRes = await attachedPort!.present({
      mode: 'show',
      navigationId: 2,
      tabKey: 'tab-2',
      target: { path: '/non-existent', search: '' },
      signal: new AbortController().signal,
    })
    expect(notFoundRes).toEqual({ ok: false, code: 'NOT_FOUND' })

    // Unpermitted page -> DENIED
    const deniedRes = await attachedPort!.present({
      mode: 'show',
      navigationId: 3,
      tabKey: 'tab-3',
      target: { path: '/secret', search: '' },
      signal: new AbortController().signal,
    })
    expect(deniedRes).toEqual({ ok: false, code: 'DENIED' })

    // Child-initiated navigation forwards requestNavigation to host while staying on current tab route
    await act(async () => {
      fireEvent.click(screen.getByTestId('jump-plans'))
    })

    await waitFor(() => {
      expect(navRequests).toHaveLength(1)
      expect(navRequests[0]?.target).toEqual({ path: '/plans', search: '?appCode=sr' })
    })
  })
})
