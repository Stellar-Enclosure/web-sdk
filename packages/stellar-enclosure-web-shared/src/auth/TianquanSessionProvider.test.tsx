import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  resetTianquanSessionForTest,
  TIANQUAN_AUTH_BROADCAST_CHANNEL,
} from './tianquanSession'
import {
  TianquanSessionProvider,
  useTianquanSession,
} from './TianquanSessionProvider'

describe('TianquanSessionProvider (Zero-Token BFF Session Lifecycle)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetTianquanSessionForTest()
    window.history.replaceState({}, '', '/yuheng/routes')
    delete (window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__
    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
    delete (window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__
    delete (window as unknown as Record<string, unknown>).$wujie
  })

  afterEach(() => {
    cleanup()
    resetTianquanSessionForTest()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('bootstraps authenticated session from /bff/auth/me with same-origin credentials and X-CSRF: 1', async () => {
    let seenHeaders: Headers | undefined
    let seenCredentials: RequestCredentials | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      expect(String(input)).toBe('/bff/auth/me')
      seenCredentials = init?.credentials
      seenHeaders = new Headers(init?.headers)
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: '10',
            tenantCode: 'test1',
            superAdmin: false,
            userId: '501',
            username: 'dana',
            displayName: 'Dana Chen',
            subscribedApps: ['yuheng'],
            roleCodes: ['YUHENG_ADMIN'],
            roleNames: ['玉衡管理员'],
            pageCodes: ['yuheng.page.routes'],
            actionCodes: ['yuheng:route:write'],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const wrapper = ({ children }: { readonly children: ReactNode }) => (
      <TianquanSessionProvider appCode="yuheng" strictPermissions strictBffAuth>
        {children}
      </TianquanSessionProvider>
    )

    const { result } = renderHook(() => useTianquanSession(), { wrapper })
    await waitFor(() => {
      expect(result.current.loading).toBe(false)
      expect(result.current.status).toBe('authenticated')
    })

    expect(seenCredentials).toBe('same-origin')
    expect(seenHeaders?.get('X-CSRF')).toBe('1')
    expect(seenHeaders?.has('Authorization')).toBe(false)
    expect(result.current.authenticated).toBe(true)
    expect(result.current.identity).toBe('Dana Chen')
    expect(result.current.tenantId).toBe('10')
    expect(result.current.tenantCode).toBe('test1')
    expect(result.current.allowsPage('yuheng.page.routes')).toBe(true)
    expect(result.current.allowsPage('yuheng.page.secret')).toBe(false)
    expect(result.current.allowsAction('yuheng:route:write')).toBe(true)
    expect(result.current.allowsAction('yuheng:route:delete')).toBe(false)
    await expect(result.current.buildAuthHeaders()).resolves.toEqual({ 'X-CSRF': '1' })
  })

  it('transitions to forbidden when /bff/auth/me user is not subscribed to appCode', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: '10',
            tenantCode: 'test1',
            superAdmin: false,
            username: 'bob',
            subscribedApps: ['tianshu'],
            pageCodes: [],
            actionCodes: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const wrapper = ({ children }: { readonly children: ReactNode }) => (
      <TianquanSessionProvider appCode="yuheng">{children}</TianquanSessionProvider>
    )

    const { result } = renderHook(() => useTianquanSession(), { wrapper })
    await waitFor(() => {
      expect(result.current.status).toBe('forbidden')
    })
    expect(result.current.authenticated).toBe(false)
    expect(result.current.allowsPage('yuheng.page.routes')).toBe(false)
  })

  it('transitions to unauthenticated on HTTP 401 when deployed (__STELLAR_CONFIG__), embedded, or strictBffAuth is enabled', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }))

    // 1. strictBffAuth=true
    const strictWrapper = ({ children }: { readonly children: ReactNode }) => (
      <TianquanSessionProvider appCode="yuheng" strictBffAuth>
        {children}
      </TianquanSessionProvider>
    )
    const strictHook = renderHook(() => useTianquanSession(), { wrapper: strictWrapper })
    await waitFor(() => {
      expect(strictHook.result.current.status).toBe('unauthenticated')
    })
    expect(strictHook.result.current.authenticated).toBe(false)
    strictHook.unmount()

    // 2. Deployed runtime (__STELLAR_CONFIG__ present) NEVER grants localDevFallbackProfile on 401
    ;(window as unknown as Record<string, unknown>).__STELLAR_CONFIG__ = {
      apiBaseUrl: '/yuheng',
    }
    const deployedWrapper = ({ children }: { readonly children: ReactNode }) => (
      <TianquanSessionProvider
        appCode="yuheng"
        localDevFallbackProfile={{ displayName: 'Should Not Activate' }}
      >
        {children}
      </TianquanSessionProvider>
    )
    const deployedHook = renderHook(() => useTianquanSession(), {
      wrapper: deployedWrapper,
    })
    await waitFor(() => {
      expect(deployedHook.result.current.status).toBe('unauthenticated')
    })
    expect(deployedHook.result.current.profile).toBeNull()
    deployedHook.unmount()

    // 3. Embedded in Wujie Portal NEVER grants localDevFallbackProfile on 401
    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    const embeddedHook = renderHook(() => useTianquanSession(), {
      wrapper: deployedWrapper,
    })
    await waitFor(() => {
      expect(embeddedHook.result.current.status).toBe('unauthenticated')
    })
    embeddedHook.unmount()
  })

  it('uses localDevFallbackProfile only in standalone local dev / component tests without __STELLAR_CONFIG__', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Not Found', { status: 404 }))

    const wrapper = ({ children }: { readonly children: ReactNode }) => (
      <TianquanSessionProvider
        appCode="yuheng"
        localDevFallbackProfile={{
          displayName: '本地开发运营员',
          username: 'dev-ops',
          permissions: ['yuheng:*'],
        }}
      >
        {children}
      </TianquanSessionProvider>
    )

    const { result } = renderHook(() => useTianquanSession(), { wrapper })
    await waitFor(() => {
      expect(result.current.status).toBe('authenticated')
    })
    expect(result.current.identity).toBe('本地开发运营员')
    expect(result.current.allowsAction('yuheng:route:write')).toBe(true)
  })

  it('handles login(), logout(), and cross-tab BroadcastChannel LOGGED_OUT / SESSION_UPDATED events', async () => {
    const rawParentAssign = vi.fn()
    ;(window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__ = {
      parent: { location: { assign: rawParentAssign } },
    }

    let currentTenant = 'control'
    let logoutPosts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/bff/auth/logout') {
        logoutPosts += 1
        expect(init?.method).toBe('POST')
        expect(init?.credentials).toBe('same-origin')
        expect(new Headers(init?.headers).get('X-CSRF')).toBe('1')
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: currentTenant === 'control' ? '1' : '2',
            tenantCode: currentTenant,
            superAdmin: true,
            username: 'admin',
            displayName: 'Admin',
            subscribedApps: ['yuheng'],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const wrapper = ({ children }: { readonly children: ReactNode }) => (
      <TianquanSessionProvider appCode="yuheng" strictBffAuth>
        {children}
      </TianquanSessionProvider>
    )

    const { result } = renderHook(() => useTianquanSession(), { wrapper })
    await waitFor(() => {
      expect(result.current.status).toBe('authenticated')
      expect(result.current.tenantCode).toBe('control')
    })

    // Cross-tab SESSION_UPDATED reloads /bff/auth/me
    currentTenant = 'test2'
    const peerChannel = new BroadcastChannel(TIANQUAN_AUTH_BROADCAST_CHANNEL)
    act(() => {
      peerChannel.postMessage({ type: 'SESSION_UPDATED' })
    })
    await waitFor(() => {
      expect(result.current.tenantCode).toBe('test2')
    })

    // Cross-tab LOGGED_OUT immediately clears authenticated session
    act(() => {
      peerChannel.postMessage({ type: 'LOGGED_OUT' })
    })
    await waitFor(() => {
      expect(result.current.status).toBe('unauthenticated')
      expect(result.current.profile).toBeNull()
    })
    peerChannel.close()

    // login() redirects top-level to /bff/auth/login?return_to=...
    await act(async () => {
      await result.current.login('/yuheng/models')
    })
    expect(rawParentAssign).toHaveBeenCalledWith(
      '/bff/auth/login?return_to=%2Fyuheng%2Fmodels',
    )

    // logout() posts /bff/auth/logout and redirects top-level
    rawParentAssign.mockClear()
    await act(async () => {
      await result.current.logout()
    })
    expect(logoutPosts).toBe(1)
    expect(rawParentAssign).toHaveBeenCalledWith('/bff/auth/login?return_to=%2F')
  })
})
