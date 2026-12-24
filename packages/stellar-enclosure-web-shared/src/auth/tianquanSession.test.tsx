import { cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildStellarAuthHeaders,
  clearStandaloneTianquanToken,
  createStellarOAuthClient,
  ensureTianquanAccessToken,
  findTianquanHostBridge,
  isEmbeddedInPortal,
  loadTianquanSessionProfile,
  logoutTianquanSession,
  parseJwtExpMs,
  readRuntimeApiPrefix,
  readRuntimeOAuthConfig,
  readTianquanAccessToken,
  resetTianquanSessionForTest,
  TIANQUAN_ACTIVE_TENANT_KEY,
  TIANQUAN_AUTH_BROADCAST_CHANNEL,
  TIANQUAN_SESSION_HINT_KEY,
  TIANQUAN_TOKEN_KEY,
  type StellarTianquanAuthBridge,
} from './tianquanSession'
import {
  TianquanSessionProvider,
  useTianquanSession,
} from './TianquanSessionProvider'

function makeJwt(expEpochSec: number, sub = 'ops-admin'): string {
  const encode = (obj: Record<string, unknown>) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ sub, exp: expEpochSec })}.sig`
}

describe('tianquanSession & TianquanSessionProvider', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetTianquanSessionForTest()
    delete (window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__
    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
    delete (window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__
    delete (window as unknown as Record<string, unknown>).$wujie
  })

  afterEach(() => {
    cleanup()
    resetTianquanSessionForTest()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('parses JWT expiration timestamps and detects Portal Wujie embedding', () => {
    const expSec = Math.floor(Date.now() / 1000) + 600
    expect(parseJwtExpMs(makeJwt(expSec))).toBe(expSec * 1000)
    expect(parseJwtExpMs('invalid.jwt')).toBeNull()
    expect(parseJwtExpMs(null)).toBeNull()

    expect(isEmbeddedInPortal()).toBe(false)
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    expect(isEmbeddedInPortal()).toBe(true)
    delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
    ;(window as unknown as Record<string, unknown>).$wujie = { props: { embedded: true } }
    expect(isEmbeddedInPortal()).toBe(true)
  })

  it('discovers host bridge across window, window.parent, and __WUJIE_RAW_WINDOW__.parent', async () => {
    const rawParentBridge: StellarTianquanAuthBridge = {
      getAccessToken: () => 'wujie-raw-parent-token',
      ensureFreshAccessToken: async () => 'wujie-raw-fresh-token',
      getTenantCode: () => 'test1',
    }
    ;(window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__ = {
      parent: { __STELLAR_TIANQUAN_AUTH__: rawParentBridge },
    }
    expect(findTianquanHostBridge()).toBe(rawParentBridge)
    expect(readTianquanAccessToken()).toBe('wujie-raw-parent-token')
    await expect(ensureTianquanAccessToken()).resolves.toBe('wujie-raw-fresh-token')

    const ownBridge: StellarTianquanAuthBridge = {
      getAccessToken: () => 'own-bridge-token',
      ensureFreshAccessToken: async () => 'own-fresh-token',
      getTenantCode: () => 'control',
    }
    ;(window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__ = ownBridge
    expect(findTianquanHostBridge()).toBe(ownBridge)
    expect(readTianquanAccessToken()).toBe('own-bridge-token')
  })

  it('migrates and scrubs legacy localStorage token into memory, sets session hint, and coordinates single-flight refresh + Web Locks + BroadcastChannel', async () => {
    const staleJwt = makeJwt(Math.floor(Date.now() / 1000) + 10)
    const freshJwt = makeJwt(Math.floor(Date.now() / 1000) + 900)
    window.localStorage.setItem(TIANQUAN_TOKEN_KEY, staleJwt)

    expect(readTianquanAccessToken()).toBe(staleJwt)
    expect(window.localStorage.getItem(TIANQUAN_TOKEN_KEY)).toBeNull()
    expect(window.localStorage.getItem(TIANQUAN_SESSION_HINT_KEY)).toBe('1')

    const lockRequests: string[] = []
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async <T,>(name: string, cb: () => Promise<T>): Promise<T> => {
          lockRequests.push(name)
          return cb()
        },
      },
    })

    const broadcasted: unknown[] = []
    const peerChannel = new BroadcastChannel(TIANQUAN_AUTH_BROADCAST_CHANNEL)
    peerChannel.onmessage = (ev) => broadcasted.push(ev.data)

    let refreshCallCount = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/tianquan/api/v1/tianquan/auth/refresh') {
        refreshCallCount += 1
        const headers = new Headers(init?.headers)
        expect(headers.get('X-Tianquan-Requested-By')).toBe('stellar-web')
        expect(init?.credentials).toBe('same-origin')
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: freshJwt, expiresIn: 900, tenantCode: 'test2' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 404 })
    })

    const [t1, t2] = await Promise.all([
      ensureTianquanAccessToken(),
      ensureTianquanAccessToken(),
    ])
    expect(t1).toBe(freshJwt)
    expect(t2).toBe(freshJwt)
    expect(refreshCallCount).toBe(1)
    expect(lockRequests).toEqual(['stellar.tianquan.refresh'])
    expect(window.localStorage.getItem(TIANQUAN_ACTIVE_TENANT_KEY)).toBe('test2')

    await waitFor(() => {
      expect(broadcasted).toContainEqual(
        expect.objectContaining({
          type: 'TOKEN_REFRESHED',
          accessToken: freshJwt,
          tenantCode: 'test2',
        }),
      )
    })

    peerChannel.close()
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
  })

  it('loads Tianquan session profile, retries once on 401, enforces appCode subscription, and logs out cleanly', async () => {
    const firstJwt = makeJwt(Math.floor(Date.now() / 1000) + 600)
    const secondJwt = makeJwt(Math.floor(Date.now() / 1000) + 900)
    window.localStorage.setItem(TIANQUAN_TOKEN_KEY, firstJwt)

    let meAttempts = 0
    let logoutCalled = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/tianquan/api/v1/tianquan/me/permissions') {
        meAttempts += 1
        const auth = new Headers(init?.headers).get('Authorization')
        if (auth === `Bearer ${firstJwt}`) {
          return new Response(JSON.stringify({ success: false }), { status: 401 })
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantId: 2,
              tenantCode: 'test1',
              superAdmin: false,
              userId: 101,
              staffId: 202,
              username: 'alice',
              realName: 'Alice Wang',
              subscribedApps: ['bodu'],
              roleCodes: ['OPS_MGR'],
              roleNames: ['运营主管'],
              pageCodes: ['bodu.page.overview', 'bodu.page.plans'],
              actionCodes: ['bodu:plan:write'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/tianquan/api/v1/tianquan/auth/refresh') {
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: secondJwt, expiresIn: 900, tenantCode: 'test1' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/tianquan/api/v1/tianquan/auth/logout') {
        logoutCalled = true
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }
      return new Response('{}', { status: 404 })
    })

    const allowedProfile = await loadTianquanSessionProfile({ appCode: 'bodu' })
    expect(meAttempts).toBe(2)
    expect(allowedProfile).toEqual({
      tenantId: '2',
      tenantCode: 'test1',
      superAdmin: false,
      userId: '101',
      staffId: '202',
      username: 'alice',
      displayName: 'Alice Wang',
      subscribedApps: ['bodu'],
      roleCodes: ['OPS_MGR'],
      roleNames: ['运营主管'],
      pageCodes: ['bodu.page.overview', 'bodu.page.plans'],
      actionCodes: ['bodu:plan:write'],
      permissions: ['bodu:plan:write'],
    })

    const headers = await buildStellarAuthHeaders()
    expect(headers).toEqual({ Authorization: `Bearer ${secondJwt}` })

    const deniedProfile = await loadTianquanSessionProfile({ appCode: 'yuheng' })
    expect(deniedProfile).toBeNull()

    await logoutTianquanSession()
    expect(logoutCalled).toBe(true)
    expect(readTianquanAccessToken()).toBeNull()
    expect(window.localStorage.getItem(TIANQUAN_SESSION_HINT_KEY)).toBeNull()
  })

  it('reads runtime OAuth config, API prefix, and rewrites embedded popup redirect URIs', () => {
    ;(window as unknown as Record<string, unknown>).__STELLAR_CONFIG__ = {
      oauthConfig: JSON.stringify({
        webOrigin: 'https://control.stellar.test',
        embeddedOrigin: window.location.origin,
        apiBaseUrl: '/bodu-custom/',
        activeResource: 'bodu-admin',
        registrations: [],
      }),
    }
    expect(readRuntimeOAuthConfig()?.activeResource).toBe('bodu-admin')
    expect(readRuntimeApiPrefix('/bodu/')).toBe('/bodu-custom')
    expect(createStellarOAuthClient('bodu')).toBeNull()

    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    expect(readRuntimeApiPrefix('/bodu/')).toBe('/bodu')
    expect(readRuntimeApiPrefix('/')).toBe('')
  })

  it('provides TianquanSessionProvider bootstrap, forbidden app guard, and localDevFallbackProfile', async () => {
    const wrapper = ({ children }: { readonly children: ReactNode }) => (
      <TianquanSessionProvider
        appCode="bodu"
        localDevFallbackProfile={{
          displayName: '本地运营管理员',
          username: 'local-ops',
          permissions: ['bodu:*'],
        }}
      >
        {children}
      </TianquanSessionProvider>
    )

    const { result, unmount } = renderHook(() => useTianquanSession(), { wrapper })
    await waitFor(() => {
      expect(result.current.loading).toBe(false)
      expect(result.current.authenticated).toBe(true)
    })
    expect(result.current.status).toBe('authenticated')
    expect(result.current.identity).toBe('本地运营管理员')
    expect(result.current.allowsPage('bodu.page.plans')).toBe(true)
    expect(result.current.allowsAction('bodu:plan:write')).toBe(true)
    unmount()

    // Now simulate a real signed-in user who is NOT subscribed to 'bodu' -> status: 'forbidden'
    clearStandaloneTianquanToken()
    const validJwt = makeJwt(Math.floor(Date.now() / 1000) + 600)
    window.localStorage.setItem(TIANQUAN_TOKEN_KEY, validJwt)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: 3,
            tenantCode: 'test2',
            superAdmin: false,
            username: 'bob',
            subscribedApps: ['chuanshe'],
            pageCodes: [],
            actionCodes: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const forbiddenHook = renderHook(() => useTianquanSession(), { wrapper })
    await waitFor(() => {
      expect(forbiddenHook.result.current.loading).toBe(false)
      expect(forbiddenHook.result.current.status).toBe('forbidden')
    })
    expect(forbiddenHook.result.current.authenticated).toBe(false)
    expect(forbiddenHook.result.current.allowsPage('bodu.page.overview')).toBe(false)
  })
})
