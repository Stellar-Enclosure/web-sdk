import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetTianquanSessionForTest } from '../auth/tianquanSession'
import {
  clearTianshuRuntimeI18nCache,
  TIANSHU_LOCALE_STORAGE_KEY,
} from '../i18n/tianshuI18nRuntime'
import { ApiError } from './errors'
import { createStellarApiClient, StellarApiError } from './stellarApiClient'

describe('createStellarApiClient & StellarApiError (Zero-Token BFF)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, 'zh-CN')
    resetTianquanSessionForTest()
    clearTianshuRuntimeI18nCache()
    window.history.replaceState({}, '', '/bodu/plans?page=1')
    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    delete (window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__
    delete (window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__
  })

  afterEach(() => {
    resetTianquanSessionForTest()
    clearTianshuRuntimeI18nCache()
    vi.restoreAllMocks()
  })

  it('constructs clean URLs, sends same-origin credentials + X-CSRF: 1 across HTTP verbs, and strips any Authorization header', async () => {
    const seen: Array<{
      url: string
      method: string
      credentials?: RequestCredentials
      headers: Headers
      body?: string
    }> = []

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      seen.push({
        url,
        method,
        credentials: init?.credentials,
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? init.body : undefined,
      })
      if (method === 'DELETE') {
        return new Response(null, { status: 204 })
      }
      return new Response(
        JSON.stringify({
          success: true,
          code: 200,
          message: 'OK',
          data: { ok: true, method, url },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const api = createStellarApiClient({
      defaultBasePath: '/bodu/',
      apiPathPrefix: '/api/v1/bodu/admin',
      tenantHeaderName: 'X-Tenant-Code',
      getTenantCode: () => 'control',
      fetch: fetchMock,
    })

    expect(
      api.buildUrl('/plans', {
        appCode: 'smart-reader',
        empty: '',
        missing: undefined,
        nil: null,
        pageNo: 1,
      }),
    ).toBe('/bodu/api/v1/bodu/admin/plans?appCode=smart-reader&pageNo=1')

    const getRes = await api.get<{ ok: boolean; method: string }>('/plans', {
      appCode: 'smart-reader',
      keyword: '',
    })
    expect(getRes.ok).toBe(true)
    expect(seen[0]?.credentials).toBe('same-origin')
    expect(seen[0]?.headers.get('Accept')).toBe('application/json')
    expect(seen[0]?.headers.get('Accept-Language')).toBe('zh-CN')
    expect(seen[0]?.headers.get('X-CSRF')).toBe('1')
    expect(seen[0]?.headers.has('Authorization')).toBe(false)
    expect(seen[0]?.headers.get('X-Tenant-Code')).toBe('control')

    // Even if a caller accidentally passes Authorization in request headers, it is stripped
    await api.post(
      '/schemes',
      { appCode: 'dev-api' },
      { headers: { Authorization: 'Bearer accidental-token', 'x-csrf': '0' } },
    )
    expect(seen[1]?.method).toBe('POST')
    expect(seen[1]?.credentials).toBe('same-origin')
    expect(seen[1]?.headers.has('Authorization')).toBe(false)
    expect(seen[1]?.headers.get('X-CSRF')).toBe('1')
    expect(seen[1]?.headers.get('Content-Type')).toBe('application/json')
    expect(seen[1]?.body).toBe(JSON.stringify({ appCode: 'dev-api' }))

    await api.put('/schemes/1', { status: 'ACTIVE' })
    expect(seen[2]?.method).toBe('PUT')
    expect(seen[2]?.headers.get('X-CSRF')).toBe('1')

    await api.patch('/schemes/1', { sortOrder: 20 })
    expect(seen[3]?.method).toBe('PATCH')
    expect(seen[3]?.headers.get('X-CSRF')).toBe('1')

    await api.delete('/schemes/1', { force: true })
    expect(seen[4]?.method).toBe('DELETE')
    expect(seen[4]?.url).toBe('/bodu/api/v1/bodu/admin/schemes/1?force=true')
    expect(seen[4]?.headers.get('X-CSRF')).toBe('1')
  })

  it('redirects top-level to /bff/auth/login?return_to=... immediately on HTTP 401 without refresh retry when onUnauthorized is omitted', async () => {
    const rawParentAssign = vi.fn()
    ;(window as unknown as Record<string, unknown>).__WUJIE_RAW_WINDOW__ = {
      parent: { location: { assign: rawParentAssign } },
    }

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ success: false }), { status: 401 }),
    )

    const api = createStellarApiClient({
      defaultBasePath: '/bodu/',
      apiPathPrefix: '/api/v1/bodu/admin',
      fetch: fetchMock,
    })

    await expect(api.get('/overview')).rejects.toMatchObject({
      name: 'StellarApiError',
      status: 401,
      category: 'auth',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(rawParentAssign).toHaveBeenCalledExactlyOnceWith(
      '/bff/auth/login?return_to=%2Fbodu%2Fplans%3Fpage%3D1',
    )
  })

  it('invokes custom onUnauthorized immediately on HTTP 401 without refresh retry and preserves localized errors, traceId, and errorCode', async () => {
    window.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, 'en-US')
    const onUnauthorized = vi.fn()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/unauth')) {
        return new Response('', {
          status: 401,
          headers: { 'X-Trace-Id': 'trace-401' },
        })
      }
      if (url.endsWith('/forbidden')) {
        return new Response('', { status: 403 })
      }
      return new Response(
        JSON.stringify({
          success: false,
          code: 409,
          errorCode: 'TEMPLATE_CODE_DUPLICATE',
          message: 'Template code already exists',
          traceId: 'trace-409',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const api = createStellarApiClient({
      defaultBasePath: '/chuanshe',
      apiPathPrefix: '/api/v1/chuanshe/admin',
      onUnauthorized,
      fetch: fetchMock,
    })

    await expect(api.get('/unauth')).rejects.toMatchObject({
      name: 'StellarApiError',
      status: 401,
      category: 'auth',
      traceId: 'trace-401',
      message: 'Session expired (401), please sign in again',
    })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await expect(api.get('/forbidden')).rejects.toMatchObject({
      status: 403,
      category: 'permission',
      message: 'Insufficient permission (403)',
    })

    try {
      await api.post('/templates', { templateCode: 'OTP' })
      expect.unreachable('Expected StellarApiError')
    } catch (err) {
      expect(err).toBeInstanceOf(StellarApiError)
      expect(err).toBeInstanceOf(ApiError)
      const apiErr = err as StellarApiError
      expect(apiErr.status).toBe(409)
      expect(apiErr.errorCode).toBe('TEMPLATE_CODE_DUPLICATE')
      expect(apiErr.code).toBe('TEMPLATE_CODE_DUPLICATE')
      expect(apiErr.traceId).toBe('trace-409')
      expect(apiErr.category).toBe('validation')
      expect(apiErr.message).toBe('Template code already exists')
    }
  })
})
