import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetTianquanSessionForTest, TIANQUAN_TOKEN_KEY } from '../auth/tianquanSession'
import {
  clearTianshuRuntimeI18nCache,
  TIANSHU_LOCALE_STORAGE_KEY,
} from '../i18n/tianshuI18nRuntime'
import { ApiError } from './errors'
import { createStellarApiClient, StellarApiError } from './stellarApiClient'

function makeJwt(expEpochSec: number): string {
  const encode = (obj: Record<string, unknown>) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ sub: 'ops', exp: expEpochSec })}.sig`
}

describe('createStellarApiClient & StellarApiError', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, 'zh-CN')
    resetTianquanSessionForTest()
    clearTianshuRuntimeI18nCache()
    delete (window as unknown as Record<string, unknown>).__STELLAR_CONFIG__
    delete (window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__
  })

  afterEach(() => {
    resetTianquanSessionForTest()
    clearTianshuRuntimeI18nCache()
    vi.restoreAllMocks()
  })

  it('constructs clean URLs, attaches locale/auth/tenant headers, and unwraps envelopes across HTTP verbs', async () => {
    const token = makeJwt(Math.floor(Date.now() / 1000) + 600)
    window.localStorage.setItem(TIANQUAN_TOKEN_KEY, token)

    const seen: Array<{ url: string; method: string; headers: Headers; body?: string }> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      const headers = new Headers(init?.headers)
      seen.push({
        url,
        method,
        headers,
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
    expect(seen[0]?.headers.get('Accept')).toBe('application/json')
    expect(seen[0]?.headers.get('Accept-Language')).toBe('zh-CN')
    expect(seen[0]?.headers.get('Authorization')).toBe(`Bearer ${token}`)
    expect(seen[0]?.headers.get('X-Tenant-Code')).toBe('control')

    await api.post('/schemes', { appCode: 'dev-api' })
    expect(seen[1]?.method).toBe('POST')
    expect(seen[1]?.headers.get('Content-Type')).toBe('application/json')
    expect(seen[1]?.body).toBe(JSON.stringify({ appCode: 'dev-api' }))

    await api.put('/schemes/1', { status: 'ACTIVE' })
    expect(seen[2]?.method).toBe('PUT')

    await api.patch('/schemes/1', { sortOrder: 20 })
    expect(seen[3]?.method).toBe('PATCH')

    await api.delete('/schemes/1', { force: true })
    expect(seen[4]?.method).toBe('DELETE')
    expect(seen[4]?.url).toBe('/bodu/api/v1/bodu/admin/schemes/1?force=true')
  })

  it('performs a single forced token refresh on HTTP 401 and retries once before succeeding', async () => {
    const expiredJwt = makeJwt(Math.floor(Date.now() / 1000) + 600)
    const renewedJwt = makeJwt(Math.floor(Date.now() / 1000) + 1200)
    window.localStorage.setItem(TIANQUAN_TOKEN_KEY, expiredJwt)

    let businessAttempts = 0
    let refreshAttempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/tianquan/api/v1/tianquan/auth/refresh') {
        refreshAttempts += 1
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: renewedJwt, expiresIn: 1200 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      businessAttempts += 1
      const auth = new Headers(init?.headers).get('Authorization')
      if (auth === `Bearer ${expiredJwt}`) {
        return new Response(JSON.stringify({ success: false }), { status: 401 })
      }
      return new Response(
        JSON.stringify({ success: true, code: 200, data: { activePlans: 4 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const onUnauthorized = vi.fn()
    const api = createStellarApiClient({
      defaultBasePath: '/bodu/',
      apiPathPrefix: '/api/v1/bodu/admin',
      onUnauthorized,
    })

    const res = await api.get<{ activePlans: number }>('/overview')
    expect(res).toEqual({ activePlans: 4 })
    expect(refreshAttempts).toBe(1)
    expect(businessAttempts).toBe(2)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('throws StellarApiError with localized 401/403 defaults, traceId, errorCode, and category', async () => {
    window.localStorage.setItem(TIANSHU_LOCALE_STORAGE_KEY, 'en-US')
    const onUnauthorized = vi.fn()

    const api = createStellarApiClient({
      defaultBasePath: '/chuanshe',
      apiPathPrefix: '/api/v1/chuanshe/admin',
      refreshToken: async () => null,
      onUnauthorized,
      fetch: vi.fn(async (input: RequestInfo | URL) => {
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
      }),
    })

    await expect(api.get('/unauth')).rejects.toMatchObject({
      name: 'StellarApiError',
      status: 401,
      category: 'auth',
      traceId: 'trace-401',
      message: 'Session expired (401), please sign in again',
    })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)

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
