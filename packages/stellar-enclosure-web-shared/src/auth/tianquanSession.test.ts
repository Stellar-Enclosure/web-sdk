import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BFF_AUTH_LOGIN_PATH,
  BFF_AUTH_LOGOUT_PATH,
  BFF_AUTH_ME_PATH,
  broadcastTianquanSessionUpdated,
  buildBffLoginUrl,
  buildStellarAuthHeaders,
  findTianquanHostBridge,
  getStellarCsrfHeaders,
  inspectTianquanSessionProfile,
  isEmbeddedInPortal,
  loadTianquanSessionProfile,
  logoutTianquanSession,
  PublicOAuthError,
  readRuntimeApiPrefix,
  redirectToBffLogin,
  resetTianquanSessionForTest,
  sanitizeBffReturnTo,
  STELLAR_CSRF_HEADER,
  STELLAR_CSRF_HEADER_VALUE,
  StellarAuthError,
  subscribeTianquanSessionEvents,
  TIANQUAN_AUTH_BROADCAST_CHANNEL,
  TIANQUAN_SESSION_ISSUER,
  type PublicOAuthIdentity,
  type StellarTianquanAuthBridge,
  type TianquanAuthBroadcastEvent,
} from './tianquanSession'

describe('tianquanSession (Zero-Token BFF Same-Origin Architecture)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetTianquanSessionForTest()
    window.history.replaceState({}, '', '/tianshu/configs?env=test#active')
    delete (window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__
    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
    delete (window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__
    delete (window as unknown as Record<string, unknown>).$wujie
  })

  afterEach(() => {
    resetTianquanSessionForTest()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('exposes zero-token BFF constants, CSRF headers, and transitional error/identity contracts', async () => {
    expect(STELLAR_CSRF_HEADER).toBe('X-CSRF')
    expect(STELLAR_CSRF_HEADER_VALUE).toBe('1')
    expect(BFF_AUTH_LOGIN_PATH).toBe('/bff/auth/login')
    expect(BFF_AUTH_ME_PATH).toBe('/bff/auth/me')
    expect(BFF_AUTH_LOGOUT_PATH).toBe('/bff/auth/logout')
    expect(TIANQUAN_SESSION_ISSUER).toBe('https://control.stellar.k8s.internal.egon.top/tianquan')

    expect(getStellarCsrfHeaders()).toEqual({ 'X-CSRF': '1' })
    const headers = await buildStellarAuthHeaders({ appCode: 'tianshu' })
    expect(headers).toEqual({ 'X-CSRF': '1' })
    expect(headers).not.toHaveProperty('Authorization')

    const err = new PublicOAuthError('SESSION_EXPIRED')
    expect(err).toBeInstanceOf(StellarAuthError)
    expect(err).toBeInstanceOf(PublicOAuthError)
    expect(err.code).toBe('SESSION_EXPIRED')

    const identity: PublicOAuthIdentity = {
      issuer: TIANQUAN_SESSION_ISSUER,
      subject: 'user-101',
      tenantId: '1',
      tenantCode: 'control',
      accessExpiresAt: Date.now() + 60_000,
      username: 'admin',
      displayName: '管理员',
    }
    expect(Object.keys(identity)).not.toContain('accessToken')
    expect(Object.keys(identity)).not.toContain('token')
  })

  it('detects Wujie embedding and discovers zero-token host bridge across window hierarchies', () => {
    expect(isEmbeddedInPortal()).toBe(false)
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    expect(isEmbeddedInPortal()).toBe(true)
    delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
    ;(window as unknown as Record<string, unknown>).$wujie = { props: { embedded: true } }
    expect(isEmbeddedInPortal()).toBe(true)

    const rawParentBridge: StellarTianquanAuthBridge = {
      getTenantCode: () => 'test1',
    }
    ;(window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__ = {
      parent: { __STELLAR_TIANQUAN_AUTH__: rawParentBridge },
    }
    expect(findTianquanHostBridge()).toBe(rawParentBridge)

    const ownBridge: StellarTianquanAuthBridge = {
      getTenantCode: () => 'control',
    }
    ;(window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__ = ownBridge
    expect(findTianquanHostBridge()).toBe(ownBridge)
  })

  it('sanitizes return_to against open redirects and builds/navigates BFF login URLs safely', () => {
    expect(sanitizeBffReturnTo('/yuheng/routes?page=2#top')).toBe('/yuheng/routes?page=2#top')
    expect(sanitizeBffReturnTo('/')).toBe('/')

    // Open-redirect attempts fall back to current browser path
    for (const unsafe of [
      'https://evil.com/phish',
      'http://evil.com',
      '//evil.com/path',
      '/\\evil.com/path',
      'javascript:alert(1)',
      '/valid\r\nSet-Cookie: bad=1',
      '',
      undefined,
    ]) {
      expect(sanitizeBffReturnTo(unsafe)).toBe('/tianshu/configs?env=test#active')
    }

    expect(buildBffLoginUrl('/portal/workbench')).toBe(
      '/bff/auth/login?return_to=%2Fportal%2Fworkbench',
    )
    expect(buildBffLoginUrl('https://evil.com')).toBe(
      '/bff/auth/login?return_to=%2Ftianshu%2Fconfigs%3Fenv%3Dtest%23active',
    )

    // Top-level navigation via navigate callback or Wujie raw parent window
    const navigated: string[] = []
    redirectToBffLogin('/yaoguang/kb', (url) => navigated.push(url))
    expect(navigated).toEqual(['/bff/auth/login?return_to=%2Fyaoguang%2Fkb'])

    const rawParentAssign = vi.fn()
    ;(window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__ = {
      parent: { location: { assign: rawParentAssign } },
    }
    redirectToBffLogin('//evil.com')
    expect(rawParentAssign).toHaveBeenCalledWith(
      '/bff/auth/login?return_to=%2Ftianshu%2Fconfigs%3Fenv%3Dtest%23active',
    )

    // Host bridge redirectToLogin takes precedence when registered
    const bridgeRedirect = vi.fn()
    ;(window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__ = {
      getTenantCode: () => 'control',
      redirectToLogin: bridgeRedirect,
    }
    redirectToBffLogin('/tianji/flows')
    expect(bridgeRedirect).toHaveBeenCalledExactlyOnceWith('/tianji/flows')
  })

  it('inspects /bff/auth/me with same-origin credentials, X-CSRF: 1, zero storage/cookie access, and enforces appCode subscription', async () => {
    const localGetSpy = vi.spyOn(Storage.prototype, 'getItem')
    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem')
    const localRemoveSpy = vi.spyOn(Storage.prototype, 'removeItem')
    const cookieSpy = vi.spyOn(document, 'cookie', 'get')

    const seenCalls: Array<{
      url: string
      method: string
      credentials?: RequestCredentials
      headers: Headers
    }> = []

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seenCalls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        credentials: init?.credentials,
        headers: new Headers(init?.headers),
      })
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
            avatarUrl: '/avatars/alice.png',
            subscribedApps: ['tianshu'],
            subscribedAppCatalog: [{ appCode: 'tianshu' }],
            roleCodes: ['OPS_MGR'],
            roleNames: ['运营主管'],
            pageCodes: ['tianshu.page.overview', 'tianshu.page.configs'],
            actionCodes: ['tianshu:config:write'],
            sessionExpiresAt: '2026-12-27T12:00:00Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const allowed = await inspectTianquanSessionProfile({
      appCode: 'tianshu',
      fetch: fetchMock,
    })
    expect(allowed).toEqual({
      status: 'ok',
      httpStatus: 200,
      profile: {
        tenantId: '2',
        tenantCode: 'test1',
        superAdmin: false,
        userId: '101',
        staffId: '202',
        username: 'alice',
        displayName: 'Alice Wang',
        avatarUrl: '/avatars/alice.png',
        subscribedApps: ['tianshu'],
        subscribedAppCatalog: [{ appCode: 'tianshu' }],
        roleCodes: ['OPS_MGR'],
        roleNames: ['运营主管'],
        pageCodes: ['tianshu.page.overview', 'tianshu.page.configs'],
        actionCodes: ['tianshu:config:write'],
        permissions: ['tianshu:config:write'],
        sessionExpiresAt: '2026-12-27T12:00:00Z',
      },
    })

    expect(seenCalls).toHaveLength(1)
    expect(seenCalls[0]?.url).toBe('/bff/auth/me')
    expect(seenCalls[0]?.method).toBe('GET')
    expect(seenCalls[0]?.credentials).toBe('same-origin')
    expect(seenCalls[0]?.headers.get('Accept')).toBe('application/json')
    expect(seenCalls[0]?.headers.get('X-CSRF')).toBe('1')
    expect(seenCalls[0]?.headers.has('Authorization')).toBe(false)

    // Non-subscribed app returns forbidden
    const denied = await inspectTianquanSessionProfile({
      appCode: 'yuheng',
      fetch: fetchMock,
    })
    expect(denied.status).toBe('forbidden')
    await expect(
      loadTianquanSessionProfile({ appCode: 'yuheng', fetch: fetchMock }),
    ).resolves.toBeNull()

    // HTTP 401 maps immediately to unauthenticated without any refresh attempt
    const unauthFetch = vi.fn(async () => new Response('', { status: 401 }))
    const unauth = await inspectTianquanSessionProfile({
      appCode: 'tianshu',
      fetch: unauthFetch,
    })
    expect(unauth).toEqual({ status: 'unauthenticated', profile: null, httpStatus: 401 })
    expect(unauthFetch).toHaveBeenCalledTimes(1)

    // Zero Web Storage or cookie access occurred
    expect(localGetSpy).not.toHaveBeenCalled()
    expect(localSetSpy).not.toHaveBeenCalled()
    expect(localRemoveSpy).not.toHaveBeenCalled()
    expect(cookieSpy).not.toHaveBeenCalled()
  })

  it('uses desensitized Wujie host bridge getSessionProfile() when present without leaking any extra fields', async () => {
    const rawWithUnexpectedField = {
      tenantId: '1',
      tenantCode: 'control',
      superAdmin: false,
      username: 'bob',
      displayName: 'Bob Ops',
      subscribedApps: ['yuheng'],
      roleCodes: [],
      roleNames: [],
      pageCodes: [],
      actionCodes: [],
      permissions: [],
      accessToken: 'must-never-survive',
    }
    ;(window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__ = {
      getTenantCode: () => 'control',
      getSessionProfile: () => rawWithUnexpectedField,
    }
    const fetchSpy = vi.fn()

    const okRes = await inspectTianquanSessionProfile({
      appCode: 'yuheng',
      fetch: fetchSpy,
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(okRes.status).toBe('ok')
    expect(okRes.profile).not.toHaveProperty('accessToken')

    const forbiddenRes = await inspectTianquanSessionProfile({
      appCode: 'tianji',
      fetch: fetchSpy,
    })
    expect(forbiddenRes.status).toBe('forbidden')
  })

  it('posts /bff/auth/logout with same-origin + X-CSRF: 1, broadcasts zero-token events, and redirects top-level', async () => {
    const inTabEvents: TianquanAuthBroadcastEvent[] = []
    const unsubscribe = subscribeTianquanSessionEvents((ev) => inTabEvents.push(ev))

    const crossTabEvents: unknown[] = []
    const peerChannel = new BroadcastChannel(TIANQUAN_AUTH_BROADCAST_CHANNEL)
    peerChannel.onmessage = (ev) => crossTabEvents.push(ev.data)

    let capturedInit: RequestInit | undefined
    let capturedUrl = ''
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedInit = init
      return new Response(JSON.stringify({ success: true }), { status: 200 })
    })
    const navigateSpy = vi.fn()

    await logoutTianquanSession({
      redirectToLogin: true,
      fetch: fetchMock,
      navigate: navigateSpy,
    })

    expect(capturedUrl).toBe('/bff/auth/logout')
    expect(capturedInit?.method).toBe('POST')
    expect(capturedInit?.credentials).toBe('same-origin')
    const headers = new Headers(capturedInit?.headers)
    expect(headers.get('X-CSRF')).toBe('1')
    expect(headers.get('Accept')).toBe('application/json')
    expect(headers.has('Authorization')).toBe(false)

    expect(inTabEvents).toEqual([{ type: 'LOGGED_OUT' }])
    expect(navigateSpy).toHaveBeenCalledExactlyOnceWith('/bff/auth/login?return_to=%2F')

    broadcastTianquanSessionUpdated()
    expect(inTabEvents).toEqual([{ type: 'LOGGED_OUT' }, { type: 'SESSION_UPDATED' }])

    await vi.waitFor(() => {
      expect(crossTabEvents).toEqual([
        { type: 'LOGGED_OUT' },
        { type: 'SESSION_UPDATED' },
      ])
    })

    unsubscribe()
    peerChannel.close()
  })

  it('resolves runtime API prefix from __STELLAR_CONFIG__.apiBaseUrl or defaultBasePath', () => {
    ;(window as unknown as Record<string, unknown>).__STELLAR_CONFIG__ = {
      apiBaseUrl: '/yuheng-custom/',
    }
    expect(readRuntimeApiPrefix('/yuheng/')).toBe('/yuheng-custom')

    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    expect(readRuntimeApiPrefix('/yuheng/')).toBe('/yuheng')
    expect(readRuntimeApiPrefix('yuheng')).toBe('/yuheng')
    expect(readRuntimeApiPrefix('/')).toBe('')
  })
})
