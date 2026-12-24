import {
  buildStellarAuthHeaders,
  ensureTianquanAccessToken,
  findTianquanHostBridge,
  readRuntimeApiPrefix,
} from '../auth/tianquanSession'
import {
  isEnglishLocale,
  normalizePlatformLocale,
  readPlatformLocale,
} from '../i18n/tianshuI18nRuntime'
import { ApiError, type ErrorClassification } from './errors'

export type StellarErrorCategory = ErrorClassification['type']

export interface StellarApiEnvelope<T> {
  readonly success: boolean
  readonly code?: number | string
  readonly errorCode?: string
  readonly message?: string
  readonly traceId?: string
  readonly data: T
}

export interface StellarPageResult<T> {
  readonly items: readonly T[]
  readonly total: number
  readonly pageNo: number
  readonly pageSize: number
}

export interface StellarRecordsPageResult<T> {
  readonly records: readonly T[]
  readonly total: number
  readonly pageNo: number
  readonly pageSize: number
}

export interface StellarApiErrorOptions {
  readonly code?: string | number
  readonly errorCode?: string
  readonly traceId?: string
  readonly decisionId?: string
  readonly retryable?: boolean
  readonly category?: StellarErrorCategory
}

function classifyStatusCategory(status: number): StellarErrorCategory {
  if (status === 0) return 'network'
  if (status === 401) return 'auth'
  if (status === 403) return 'permission'
  if (status === 400 || status === 409 || status === 422) return 'validation'
  return 'server'
}

export class StellarApiError extends ApiError {
  readonly errorCode?: string
  readonly traceId?: string
  readonly category: StellarErrorCategory

  constructor(status: number, message: string, options: StellarApiErrorOptions = {}) {
    const resolvedCode =
      options.errorCode ?? (options.code !== undefined ? String(options.code) : `HTTP_${status}`)
    super(message, status, resolvedCode, {
      requestId: options.traceId,
      decisionId: options.decisionId,
      retryable: options.retryable,
    })
    this.name = 'StellarApiError'
    this.errorCode = options.errorCode
    this.traceId = options.traceId
    this.category = options.category ?? classifyStatusCategory(status)
  }
}

export type StellarQueryParamValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly (string | number | boolean)[]

export type StellarQueryParams = Readonly<Record<string, StellarQueryParamValue>>

export interface StellarRequestOptions {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly params?: StellarQueryParams
  readonly body?: unknown
  readonly headers?: Readonly<Record<string, string>>
  readonly signal?: AbortSignal
  readonly allowEmptyResponse?: boolean
}

export interface CreateStellarApiClientOptions {
  readonly defaultBasePath: string
  readonly apiPathPrefix?: string
  readonly appCode?: string
  readonly getLocale?: () => string
  readonly getAuthHeaders?: (signal?: AbortSignal) => Promise<Record<string, string>>
  readonly refreshToken?: (
    signal?: AbortSignal,
    rejectedToken?: string | null,
  ) => Promise<string | null>
  readonly tenantHeaderName?: string
  readonly getTenantCode?: () => string | undefined
  readonly onUnauthorized?: () => void
  readonly fetch?: typeof globalThis.fetch
}

export interface StellarApiClient {
  readonly buildUrl: (path: string, params?: StellarQueryParams) => string
  readonly request: <T>(path: string, options?: StellarRequestOptions) => Promise<T>
  readonly get: <T>(
    path: string,
    params?: StellarQueryParams,
    signal?: AbortSignal,
  ) => Promise<T>
  readonly post: <T>(
    path: string,
    body?: unknown,
    options?: Omit<StellarRequestOptions, 'method' | 'body'>,
  ) => Promise<T>
  readonly put: <T>(
    path: string,
    body?: unknown,
    options?: Omit<StellarRequestOptions, 'method' | 'body'>,
  ) => Promise<T>
  readonly patch: <T>(
    path: string,
    body?: unknown,
    options?: Omit<StellarRequestOptions, 'method' | 'body'>,
  ) => Promise<T>
  readonly delete: <T>(
    path: string,
    params?: StellarQueryParams,
    options?: Omit<StellarRequestOptions, 'method' | 'params'>,
  ) => Promise<T>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizePathSegment(segment?: string): string {
  if (!segment) return ''
  const trimmed = segment.trim()
  if (!trimmed || trimmed === '/') return ''
  const leading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return leading.replace(/\/+$/, '')
}

function isBinaryOrFormBody(body: unknown): body is BodyInit {
  return (
    (typeof FormData !== 'undefined' && body instanceof FormData) ||
    (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) ||
    (typeof Blob !== 'undefined' && body instanceof Blob) ||
    (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer)
  )
}

function extractBearerToken(headers: Record<string, string>): string | null {
  const auth = headers.Authorization ?? headers.authorization
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim()
    return token || null
  }
  return null
}

function defaultLocalizedErrorMessage(status: number, locale: string): string {
  const en = isEnglishLocale(locale)
  if (status === 401) {
    return en
      ? 'Session expired (401), please sign in again'
      : '登录会话已过期 (401)，请重新登录'
  }
  if (status === 403) {
    return en
      ? 'Insufficient permission (403)'
      : '当前账号缺少该操作权限 (403)'
  }
  return `HTTP ${status}`
}

export function createStellarApiClient(
  options: CreateStellarApiClientOptions,
): StellarApiClient {
  const apiPathPrefix = normalizePathSegment(options.apiPathPrefix)
  const fetcher: typeof globalThis.fetch =
    options.fetch ?? ((...args) => globalThis.fetch(...args))

  const buildUrl = (path: string, params?: StellarQueryParams): string => {
    const runtimePrefix = readRuntimeApiPrefix(options.defaultBasePath)
    const [rawPathname, inlineQuery] = path.split('?', 2)
    const cleanPathname =
      !rawPathname || rawPathname === '/'
        ? rawPathname === '/' && !apiPathPrefix
          ? '/'
          : ''
        : rawPathname.startsWith('/')
          ? rawPathname
          : `/${rawPathname}`
    const base = `${runtimePrefix}${apiPathPrefix}${cleanPathname}` || '/'
    const search = new URLSearchParams(inlineQuery ?? '')
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue
        if (Array.isArray(value)) {
          search.delete(key)
          for (const item of value) {
            if (item !== undefined && item !== null && item !== '') {
              search.append(key, String(item))
            }
          }
        } else {
          search.set(key, String(value))
        }
      }
    }
    const qs = search.toString()
    return qs ? `${base}?${qs}` : base
  }

  const request = async <T>(
    path: string,
    reqOptions: StellarRequestOptions = {},
  ): Promise<T> => {
    const method = reqOptions.method ?? 'GET'
    const locale = normalizePlatformLocale(
      options.getLocale ? options.getLocale() : readPlatformLocale(),
    )
    const authHeaders = options.getAuthHeaders
      ? await options.getAuthHeaders(reqOptions.signal)
      : await buildStellarAuthHeaders({
          appCode: options.appCode,
          signal: reqOptions.signal,
        })

    const usedBearer = extractBearerToken(authHeaders)
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Accept-Language': locale,
      ...authHeaders,
    }

    const tenantCode = (
      options.getTenantCode
        ? options.getTenantCode()
        : options.tenantHeaderName
          ? findTianquanHostBridge()?.getTenantCode?.()
          : undefined
    )?.trim()
    if (tenantCode) {
      headers[options.tenantHeaderName ?? 'X-Tenant-Code'] = tenantCode
    }

    let serializedBody: BodyInit | undefined
    if (reqOptions.body !== undefined) {
      if (isBinaryOrFormBody(reqOptions.body)) {
        serializedBody = reqOptions.body
      } else {
        headers['Content-Type'] = 'application/json'
        serializedBody = JSON.stringify(reqOptions.body)
      }
    }

    if (reqOptions.headers) {
      Object.assign(headers, reqOptions.headers)
    }

    const url = buildUrl(path, reqOptions.params)
    const dispatch = (hdrs: Record<string, string>) =>
      fetcher(url, {
        method,
        credentials: 'same-origin',
        headers: hdrs,
        body: serializedBody,
        signal: reqOptions.signal,
      })

    let resp = await dispatch(headers)

    if (resp.status === 401) {
      const refreshedToken = options.refreshToken
        ? await options.refreshToken(reqOptions.signal, usedBearer)
        : await ensureTianquanAccessToken(reqOptions.signal, {
            forceRefresh: true,
            rejectedToken: usedBearer,
          })
      if (refreshedToken && refreshedToken !== usedBearer) {
        resp = await dispatch({
          ...headers,
          Authorization: `Bearer ${refreshedToken}`,
        })
      }
      if (resp.status === 401) {
        options.onUnauthorized?.()
      }
    }

    if (resp.status === 204 && resp.ok) {
      return undefined as T
    }

    const text = await resp.text()
    let parsed: unknown
    if (text.trim()) {
      try {
        parsed = JSON.parse(text) as unknown
      } catch {
        parsed = undefined
      }
    }

    const envelope = isRecord(parsed) ? parsed : undefined
    const traceId =
      (typeof envelope?.traceId === 'string' && envelope.traceId.trim()) ||
      resp.headers.get('X-Trace-Id') ||
      undefined
    const decisionId = resp.headers.get('X-Permission-Decision-Id') || undefined
    const errorCode =
      typeof envelope?.errorCode === 'string' && envelope.errorCode.trim()
        ? envelope.errorCode.trim()
        : undefined
    const rawCode =
      typeof envelope?.code === 'number' || typeof envelope?.code === 'string'
        ? envelope.code
        : undefined

    if (!resp.ok || (envelope && envelope.success === false)) {
      const effectiveStatus = !resp.ok
        ? resp.status
        : typeof envelope?.code === 'number' && envelope.code >= 400 && envelope.code < 600
          ? envelope.code
          : 422
      const message =
        (typeof envelope?.message === 'string' && envelope.message.trim()) ||
        defaultLocalizedErrorMessage(effectiveStatus, locale)
      throw new StellarApiError(effectiveStatus, message, {
        code: rawCode,
        errorCode,
        traceId,
        decisionId,
      })
    }

    if (parsed === undefined) {
      if (reqOptions.allowEmptyResponse || method === 'DELETE') {
        return undefined as T
      }
      throw new StellarApiError(
        500,
        isEnglishLocale(locale) ? 'Empty API response payload' : '接口响应数据为空',
      )
    }

    if (envelope && 'success' in envelope) {
      return envelope.data as T
    }

    return parsed as T
  }

  return {
    buildUrl,
    request,
    get: <T>(path: string, params?: StellarQueryParams, signal?: AbortSignal) =>
      request<T>(path, { method: 'GET', params, signal }),
    post: <T>(
      path: string,
      body?: unknown,
      opts?: Omit<StellarRequestOptions, 'method' | 'body'>,
    ) => request<T>(path, { ...opts, method: 'POST', body }),
    put: <T>(
      path: string,
      body?: unknown,
      opts?: Omit<StellarRequestOptions, 'method' | 'body'>,
    ) => request<T>(path, { ...opts, method: 'PUT', body }),
    patch: <T>(
      path: string,
      body?: unknown,
      opts?: Omit<StellarRequestOptions, 'method' | 'body'>,
    ) => request<T>(path, { ...opts, method: 'PATCH', body }),
    delete: <T>(
      path: string,
      params?: StellarQueryParams,
      opts?: Omit<StellarRequestOptions, 'method' | 'params'>,
    ) => request<T>(path, { ...opts, method: 'DELETE', params }),
  }
}
