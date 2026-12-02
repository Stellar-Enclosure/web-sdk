// @vitest-environment-options {"url": "https://portal.example/"}
import { webcrypto } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpClient } from '../api/httpClient'
import { sessionBundleAddress, trackPageI18nSessionCacheScope } from '../i18n/pageI18nSessionCache'
import { permissionBinding } from '../test/permissionFixtures'
import type { AuthRequestContext } from './authRequestContext'
import { createPublicOAuthClient, relayPublicOAuthPopupCode, type PublicOAuthRegistration } from './gatewayAuthClient'

const crypto = webcrypto as unknown as Crypto
const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }
const issuer = 'https://issuer.example/tenants/101'
const origin = 'https://portal.example'
const primary = registration('knowledge', 'https://api.example/knowledge')
const secondary = registration('metrics', 'https://api.example/metrics')
let key: CryptoKeyPair
let jwk: JsonWebKey

beforeAll(async () => {
  key = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])
  jwk = { ...await crypto.subtle.exportKey('jwk', key.publicKey), kid: 'primary-key', alg: 'RS256', use: 'sig' } as JsonWebKey
})
beforeEach(() => { vi.stubGlobal('crypto', webcrypto) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.sessionStorage.clear() })

const storePageBundle = async (context?: AuthRequestContext, subject = 'subject-123', applicationCode = 'orders') => {
  const fixture = permissionBinding()
  const binding = permissionBinding({ issuer, subject, catalogScope: { ...fixture.catalogScope, tenantId: primary.tenantId, applicationCode },
    activeRoleContext: { ...fixture.activeRoleContext, applicationCode } })
  if (context) trackPageI18nSessionCacheScope(context, binding)
  const address = await sessionBundleAddress(binding, 'page.list', 'en-US')
  if (!address) throw new Error('Expected a session cache address')
  window.sessionStorage.setItem(address.key, 'cached language bundle')
  return address
}

function registration(id: string, target: string, realm = issuer, tenantId = '101'): PublicOAuthRegistration {
  return { id, tenantId, issuer: realm, clientId: 'public-' + id, resource: target, apiBaseUrl: target,
    scopes: ['openid', id + ':read'], authorizationEndpoint: realm + '/oauth2/authorize', tokenEndpoint: realm + '/oauth2/token',
    jwksUri: realm + '/.well-known/jwks.json', redirectUri: origin + '/auth/' + tenantId + '/callback',
    popupRedirectUri: origin + '/auth/' + tenantId + '/popup', browserBound: false }
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const bytes = (data: string | Uint8Array) => Buffer.from(data).toString('base64url')
async function jwt(typ: string, claims: Record<string, unknown>) {
  const content = bytes(JSON.stringify({ alg: 'RS256', typ, kid: 'primary-key' })) + '.' + bytes(JSON.stringify(claims))
  const signature = await crypto.subtle.sign(algorithm.name, key.privateKey, new TextEncoder().encode(content))
  return content + '.' + bytes(new Uint8Array(signature))
}

async function tokens(reg: PublicOAuthRegistration, nonce: string, alterId = {}, alterAccess = {}) {
  const now = Math.floor(Date.now() / 1000)
  const common = { iss: reg.issuer, sub: 'subject-123', iat: now, exp: now + 300 }
  const access_token = await jwt('at+jwt', { ...common, aud: [reg.resource], client_id: reg.clientId,
    tenant_id: reg.tenantId, principal_type: 'USER', scope_context: 'TENANT', scope: reg.scopes.join(' '), ...alterAccess })
  const atHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(access_token))
  const id_token = await jwt('JWT', { ...common, aud: [reg.clientId], nonce,
    at_hash: bytes(new Uint8Array(atHash).subarray(0, 16)), ...alterId })
  return { token_type: 'Bearer', expires_in: 300, access_token, id_token }
}

function fixture(registrations = [primary, secondary]) {
  const values = new Map<string, string>()
  const sessionStorage = { getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => { values.set(name, value) }, removeItem: (name: string) => { values.delete(name) } }
  const fetch = vi.fn<typeof globalThis.fetch>()
  const navigate = vi.fn<(url: string) => void>()
  const replaceLocation = vi.fn<(url: string) => void>()
  const opts = { registrations, activeResource: registrations[0].id, sessionStorage, fetch, navigate, replaceLocation, crypto }
  const client = createPublicOAuthClient(opts)
  return { values, fetch, navigate, replaceLocation, opts, client }
}

const redirect = (address: URL, responseIssuer?: string) => {
  const url = new URL(address.searchParams.get('redirect_uri')!)
  url.searchParams.set('state', address.searchParams.get('state')!)
  url.searchParams.set('code', 'test-code')
  if (responseIssuer !== undefined) url.searchParams.set('iss', responseIssuer)
  return url.href
}

async function start(f: ReturnType<typeof fixture>) {
  await f.client.login('/dashboard')
  return new URL(f.navigate.mock.lastCall![0])
}

const callbackTokens = (f: ReturnType<typeof fixture>, body: unknown) => {
  f.fetch.mockResolvedValueOnce(json(body)).mockResolvedValueOnce(json({ keys: [jwk] }))
}

describe('tenant public OAuth authorization', () => {
  it.each([false, true])('starts S256, validates a signed response after navigation, and never persists either token (browserBound=%s)', async browserBound => {
    const reg = { ...primary, browserBound }
    const f = fixture([reg, secondary])
    const destination = await start(f)
    expect(destination.origin + destination.pathname).toBe(reg.authorizationEndpoint)
    expect(Object.fromEntries(destination.searchParams)).toMatchObject({ response_type: 'code', client_id: reg.clientId,
      redirect_uri: reg.redirectUri, code_challenge_method: 'S256', resource: reg.resource })
    expect(destination.searchParams.has('client_secret')).toBe(false)
    expect(destination.searchParams.has('browser_binding')).toBe(browserBound)
    if (browserBound) expect(destination.searchParams.get('browser_binding')).toMatch(/^[0-9a-f]{64}$/)
    const [tx] = [...f.values.values()].map(value => JSON.parse(value))
    expect(destination.searchParams.get('code_challenge')).toBe(bytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tx.verifier)))))
    expect(new Set([tx.state, tx.nonce, tx.verifier]).size).toBe(3)
    expect([tx.state, tx.nonce, tx.verifier]).toEqual(Array.from({ length: 3 }, () => expect.stringMatching(/^[A-Za-z0-9_-]{43}$/)))

    const signed = await tokens(reg, destination.searchParams.get('nonce')!)
    callbackTokens(f, signed)
    const returned = createPublicOAuthClient(f.opts)
    const callback = redirect(destination, reg.issuer)
    await expect(returned.completeRedirect(callback)).resolves.toMatchObject({ returnTo: '/dashboard', identity: {
      issuer: reg.issuer, tenantId: reg.tenantId, subject: 'subject-123', resource: reg.resource,
    } })
    expect(f.replaceLocation).toHaveBeenCalledWith(reg.redirectUri)
    expect(f.values.size).toBe(0)
    expect(JSON.stringify(returned.identity())).not.toContain(signed.access_token)
    expect(JSON.stringify(returned.identity())).not.toContain(signed.id_token)
    expect(f.fetch.mock.calls.map(([url]) => url)).toEqual([reg.tokenEndpoint, reg.jwksUri])
    expect(f.fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
    const body = f.fetch.mock.calls[0][1]?.body as URLSearchParams
    expect(Object.fromEntries(body)).toMatchObject({ grant_type: 'authorization_code', client_id: reg.clientId,
      code: 'test-code', code_verifier: tx.verifier, redirect_uri: reg.redirectUri, resource: reg.resource })
    expect(body.get('browser_binding')).toBe(destination.searchParams.get('browser_binding'))
    expect(body.has('client_secret')).toBe(false)
    expect(returned.authority(reg.id).authorizationHeader()).toBe('Bearer ' + signed.access_token)
    expect(() => returned.authority(secondary.id).authorizationHeader()).toThrow('AUTHORIZATION_REQUIRED')
    expect(createPublicOAuthClient(f.opts).identity()).toBeUndefined()
    await expect(returned.completeRedirect(callback)).rejects.toMatchObject({ code: 'INVALID_CALLBACK' })
    expect(f.fetch).toHaveBeenCalledTimes(2)
  })

  it('requires separate callbacks for distinct tenant issuers, and fixed endpoints and API addresses', () => {
    const f = fixture()
    const other = registration('other', 'https://other.example', 'https://issuer.example/tenants/102', '102')
    for (const input of [{ ...other, redirectUri: primary.redirectUri }, { ...other, tokenEndpoint: primary.tokenEndpoint },
      { ...other, jwksUri: 'https://unregistered.example/jwks' }, { ...other, apiBaseUrl: 'http://resource.example' }]) {
      expect(() => createPublicOAuthClient({ ...f.opts, registrations: [primary, input] })).toThrow('INVALID_CONFIGURATION')
    }
  })

  it('rejects wrong origins, issuer, state and duplicate parameters before the code exchange', async () => {
    const f = fixture()
    const destination = await start(f)
    const callback = redirect(destination)
    await expect(f.client.completeRedirect(callback.replace('portal.example', 'third-party.example'))).rejects.toMatchObject({ code: 'INVALID_CALLBACK' })
    await expect(f.client.completeRedirect(callback + '&code=second')).rejects.toMatchObject({ code: 'INVALID_CALLBACK' })
    const wrongState = new URL(callback)
    wrongState.searchParams.set('state', '0'.repeat(43))
    await expect(f.client.completeRedirect(wrongState.href)).rejects.toMatchObject({ code: 'INVALID_CALLBACK' })
    await expect(f.client.completeRedirect(redirect(destination, 'https://issuer.example/tenants/102'))).rejects.toMatchObject({ code: 'INVALID_CALLBACK' })
    expect(f.fetch).not.toHaveBeenCalled()
    expect(f.values.size).toBe(0)
  })

  it('retires an expired transaction without sending the code', async () => {
    const f = fixture()
    const target = await start(f)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300_001)
    await expect(f.client.completeRedirect(redirect(target))).rejects.toMatchObject({ code: 'INVALID_CALLBACK' })
    expect(f.values.size).toBe(0)
    expect(f.fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['nonce', { nonce: 'wrong-nonce' }, {}], ['ID audience', { aud: ['another-client'] }, {}],
    ['access audience', {}, { aud: [secondary.resource] }], ['issuer', { iss: 'https://wrong.example' }, {}],
    ['tenant', {}, { tenant_id: '102' }], ['scope', {}, { scope: 'openid excessive:scope' }],
    ['SERVICE token', {}, { principal_type: 'SERVICE' }], ['access hash', { at_hash: 'wrong' }, {}],
  ])('rejects invalid signed %s claims', async (_name, alterId, alterAccess) => {
    const f = fixture()
    const address = await start(f)
    callbackTokens(f, await tokens(primary, address.searchParams.get('nonce')!, alterId, alterAccess))
    await expect(f.client.completeRedirect(redirect(address))).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    expect(f.client.identity()).toBeUndefined()
    expect(f.values.size).toBe(0)
  })

  const skewedBrowserTime = Date.parse('2026-11-30T04:06:24.811Z')

  it('accepts a small signed not-before clock difference without extending the browser credential', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(skewedBrowserTime)
    const issuedAt = Math.floor(skewedBrowserTime / 1_000) + 1
    const claims = { iat: issuedAt, nbf: issuedAt, exp: issuedAt + 300 }
    const f = fixture([primary])
    const address = await start(f)
    callbackTokens(f, await tokens(primary, address.searchParams.get('nonce')!, claims, claims))

    await expect(f.client.completeRedirect(redirect(address))).resolves.toMatchObject({
      identity: { accessExpiresAt: skewedBrowserTime + 300_000 },
    })
    vi.setSystemTime(skewedBrowserTime + 300_000)
    expect(() => f.client.authority().authorizationHeader()).toThrow('AUTHORIZATION_REQUIRED')
  })

  it.each([
    ['not-before outside the tolerance', { iat: 1, nbf: 6, exp: 301 }],
    ['expiration at the current second', { iat: -300, nbf: -300, exp: 0 }],
    ['not-before at expiration', { iat: 1, nbf: 3, exp: 3 }],
  ])('rejects signed credentials with %s', async (_name, offsets) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(skewedBrowserTime)
    const now = Math.floor(skewedBrowserTime / 1_000)
    const claims = { iat: now + offsets.iat, nbf: now + offsets.nbf, exp: now + offsets.exp }
    const f = fixture([primary])
    const address = await start(f)
    callbackTokens(f, await tokens(primary, address.searchParams.get('nonce')!, {}, claims))

    await expect(f.client.completeRedirect(redirect(address))).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    expect(f.client.identity()).toBeUndefined()
  })

  it('accepts a user-approved subset without requiring unapproved optional scopes', async () => {
    const reg = { ...primary, scopes: ['openid', 'profile', 'knowledge:read'] }
    const f = fixture([reg])
    const address = await start(f)
    const signed = await tokens(reg, address.searchParams.get('nonce')!, {}, { scope: 'openid knowledge:read' })
    callbackTokens(f, signed)

    await expect(f.client.completeRedirect(redirect(address))).resolves.toMatchObject({
      returnTo: '/dashboard', identity: { subject: 'subject-123', resource: reg.resource },
    })
    expect(f.client.authority().authorizationHeader()).toBe('Bearer ' + signed.access_token)
    expect(f.values.size).toBe(0)
  })

  it.each(['knowledge:read', 'openid openid', 'openid  knowledge:read', 'openid\tknowledge:read'])('rejects malformed or non-OIDC approved scopes (%s)', async scope => {
    const f = fixture([primary])
    const address = await start(f)
    callbackTokens(f, await tokens(primary, address.searchParams.get('nonce')!, {}, { scope }))

    await expect(f.client.completeRedirect(redirect(address))).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    expect(f.client.identity()).toBeUndefined()
  })

  it('returns profile names only from the verified ID token after profile consent', async () => {
    const reg = { ...primary, scopes: ['openid', 'profile', 'knowledge:read'] }
    const f = fixture([reg])
    const address = await start(f)
    callbackTokens(f, await tokens(reg, address.searchParams.get('nonce')!, {
      name: '星垣管理员', preferred_username: 'stellar-admin',
    }, { name: 'Untrusted access-token profile', preferred_username: 'wrong-name' }))

    await expect(f.client.completeRedirect(redirect(address))).resolves.toMatchObject({
      identity: { displayName: '星垣管理员', username: 'stellar-admin', subject: 'subject-123' },
    })
    expect(f.client.identity()).toMatchObject({ displayName: '星垣管理员', username: 'stellar-admin' })
  })

  it('omits names when profile was not approved', async () => {
    const reg = { ...primary, scopes: ['openid', 'profile', 'knowledge:read'] }
    const f = fixture([reg])
    const address = await start(f)
    callbackTokens(f, await tokens(reg, address.searchParams.get('nonce')!, {
      name: 'Unapproved name', preferred_username: 'unapproved-username',
    }, { scope: 'openid knowledge:read' }))

    const result = await f.client.completeRedirect(redirect(address))
    expect(result.identity.displayName).toBeUndefined()
    expect(result.identity.username).toBeUndefined()
  })

  it.each([
    { name: 'a'.repeat(257) }, { name: 'name\nwith control' }, { name: 12 },
    { preferred_username: 'a'.repeat(129) }, { preferred_username: ' ' },
  ])('rejects invalid verified profile claims (%j)', async profile => {
    const reg = { ...primary, scopes: ['openid', 'profile', 'knowledge:read'] }
    const f = fixture([reg])
    const address = await start(f)
    callbackTokens(f, await tokens(reg, address.searchParams.get('nonce')!, profile))

    await expect(f.client.completeRedirect(redirect(address))).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    expect(f.client.identity()).toBeUndefined()
  })

  it('rejects a changed signature, an unexpected refresh token and misplaced authority responses', async () => {
    const f = fixture()
    let address = await start(f)
    const signed = await tokens(primary, address.searchParams.get('nonce')!)
    const pieces = signed.id_token.split('.')
    pieces[2] = (pieces[2][0] === 'A' ? 'B' : 'A') + pieces[2].slice(1)
    callbackTokens(f, { ...signed, id_token: pieces.join('.') })
    await expect(f.client.completeRedirect(redirect(address))).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    address = await start(f)
    f.fetch.mockResolvedValueOnce(json({ ...signed, refresh_token: 'unexpected' }))
    await expect(f.client.completeRedirect(redirect(address))).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    address = await start(f)
    f.fetch.mockResolvedValueOnce(json({ error: 'temporarily_unavailable' }, 503))
    await expect(f.client.completeRedirect(redirect(address))).rejects.toMatchObject({ code: 'AUTHORITY_UNAVAILABLE' })
    expect(f.client.identity()).toBeUndefined()
    expect(f.fetch).toHaveBeenCalledTimes(4)
  })

  it('uses the current resource for bootstrap, then ends expired or switched tenant authority', async () => {
    const other = registration('other', 'https://other.example', 'https://issuer.example/tenants/102', '102')
    const f = fixture([primary, secondary, other])
    const address = await start(f)
    const token = await tokens(primary, address.searchParams.get('nonce')!)
    callbackTokens(f, token)
    vi.useFakeTimers()
    await f.client.completeRedirect(redirect(address))
    f.fetch.mockResolvedValueOnce(json({ success: true, data: { result: true } }))
      .mockResolvedValueOnce(json({ user: { identitySub: 'subject-123', tenantId: '101' } }))
    await expect(f.client.bootstrap('/api/v1/bootstrap', primary.id)).resolves.toEqual({ result: true })
    await expect(f.client.bootstrap('/api/v1/bootstrap', primary.id)).resolves.toEqual({ user: { identitySub: 'subject-123', tenantId: '101' } })
    const [url, options] = f.fetch.mock.lastCall!
    expect(url).toBe(primary.apiBaseUrl + '/api/v1/bootstrap')
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer ' + token.access_token)
    const authority = f.client.authority()
    const waiting = authority.context.capture()
    const first = await storePageBundle(authority.context)
    const sibling = await storePageBundle(undefined, 'subject-123', 'inventory')
    await vi.advanceTimersByTimeAsync(300_001)
    expect(waiting.signal.aborted).toBe(true)
    expect(() => authority.authorizationHeader()).toThrow('AUTHORIZATION_REQUIRED')
    expect(window.sessionStorage.getItem(first.key)).toBeNull()
    expect(window.sessionStorage.getItem(sibling.key)).toBe('cached language bundle')
    const currentGeneration = authority.context.capture()
    const current = await storePageBundle(authority.context)
    f.client.selectResource(secondary.id)
    expect(window.sessionStorage.getItem(current.key)).toBe('cached language bundle')
    f.client.selectResource(other.id)
    expect(currentGeneration.signal.aborted).toBe(true)
    expect(() => authority.authorizationHeader()).toThrow('AUTHORIZATION_REQUIRED')
    expect(window.sessionStorage.getItem(current.key)).toBeNull()
    expect(window.sessionStorage.getItem(sibling.key)).toBe('cached language bundle')
    await f.client.login()
    expect(f.navigate.mock.lastCall![0]).toContain(other.authorizationEndpoint)
    f.client.logout({ sso: true })
    expect(f.navigate.mock.lastCall![0]).toBe(other.issuer + '/logout')
    expect(f.values.size).toBe(0)
  })

  it('preserves sibling translations when a client logs out without a bound identity', async () => {
    const f = fixture()
    const cached = await storePageBundle()
    window.sessionStorage.setItem('portal.preference', 'zh-CN')
    f.client.logout()
    expect(window.sessionStorage.getItem(cached.key)).toBe('cached language bundle')
    expect(window.sessionStorage.getItem('portal.preference')).toBe('zh-CN')
  })

  it('discards an outstanding exchange on local logout', async () => {
    const f = fixture()
    const address = await start(f)
    let resolve!: (value: Response) => void
    f.fetch.mockReturnValueOnce(new Promise<Response>(done => { resolve = done }))
    const result = f.client.completeRedirect(redirect(address)).catch(error => error)
    const capture = f.client.authority().context.capture()
    f.client.logout()
    expect(capture.signal.aborted).toBe(true)
    resolve(json({}))
    expect(await result).toMatchObject({ name: 'AbortError' })
    expect(f.values.size).toBe(0)
    expect(f.navigate).toHaveBeenCalledTimes(1)
  })
})

describe('independent second resource', () => {
  it('requires the popup origin, window and one-time state, and keeps the two fetch audiences separate', async () => {
    const f = fixture()
    const replace = vi.fn<(url: string) => void>()
    const popup = { location: { replace }, close: vi.fn(), closed: false }
    const listeners = new Set<(event: MessageEvent) => void>()
    const browserWindow = { open: vi.fn(() => popup), addEventListener: (_type: string, fn: (event: MessageEvent) => void) => listeners.add(fn),
      removeEventListener: (_type: string, fn: (event: MessageEvent) => void) => listeners.delete(fn) } as unknown as Window
    // Use the same session instance for both grants.
    const client = createPublicOAuthClient({ ...f.opts, browserWindow })
    await client.login()
    const again = new URL(f.navigate.mock.lastCall![0])
    const main = await tokens(primary, again.searchParams.get('nonce')!)
    callbackTokens(f, main)
    await client.completeRedirect(redirect(again))
    const pending = client.authorizeInPopup(secondary.id)
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    const target = new URL(replace.mock.lastCall![0])
    expect(target.searchParams.get('redirect_uri')).toBe(secondary.popupRedirectUri)
    expect(target.searchParams.get('resource')).toBe(secondary.resource)
    const second = await tokens(secondary, target.searchParams.get('nonce')!)
    callbackTokens(f, second)
    const message = { type: 'stellar.public-oauth.code.v1', state: target.searchParams.get('state'), code: 'secondary-code', rejected: false }
    const send = (data: unknown, source: unknown, sender: string) => {
      listeners.forEach(listener => listener({ data, source, origin: sender } as MessageEvent))
    }
    send(message, popup, 'https://third.example')
    send(message, {}, origin)
    send({ ...message, state: '0'.repeat(43) }, popup, origin)
    expect(f.fetch).toHaveBeenCalledTimes(2)
    send(message, popup, origin)
    await expect(pending).resolves.toMatchObject({ resource: secondary.resource })
    send(message, popup, origin)
    expect(f.fetch).toHaveBeenCalledTimes(4)
    expect(popup.close).toHaveBeenCalledTimes(1)
    expect(listeners.size).toBe(0)
    expect(f.values.size).toBe(0)
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(json({})))
    for (const [reg, signed] of [[primary, main], [secondary, second]] as const) {
      const authority = client.authority(reg.id)
      await createHttpClient({ authority, baseUrl: reg.apiBaseUrl, fetch }).request('/api/info')
      expect(new Headers(fetch.mock.lastCall?.[1]?.headers).get('Authorization')).toBe('Bearer ' + signed.access_token)
    }
  })

  it('allows explicit top-level navigation after a blocked popup without starting an automatic login', async () => {
    const f = fixture()
    const browserWindow = { open: vi.fn(() => null), addEventListener: vi.fn(), removeEventListener: vi.fn() }
    const client = createPublicOAuthClient({ ...f.opts, browserWindow })
    await expect(client.authorizeInPopup(secondary.id)).rejects.toMatchObject({ code: 'POPUP_UNAVAILABLE' })
    expect(f.navigate).not.toHaveBeenCalled()
    expect(f.fetch).not.toHaveBeenCalled()
    client.selectResource(secondary.id)
    await client.login('/metrics')
    const target = new URL(f.navigate.mock.lastCall![0])
    expect(target.searchParams.get('resource')).toBe(secondary.resource)
    expect(target.searchParams.get('redirect_uri')).toBe(secondary.redirectUri)
  })

  it('relays only one authorization code to the same-origin opener after cleaning the callback address', () => {
    const state = 'a'.repeat(43)
    const postMessage = vi.fn()
    const replaceState = vi.fn()
    const callback = secondary.popupRedirectUri!
    const browser = { location: { href: callback + '?state=' + state + '&code=secondary-code', origin },
      history: { replaceState }, opener: { postMessage } } as unknown as Window
    relayPublicOAuthPopupCode(callback, browser)
    expect(replaceState).toHaveBeenCalledWith(null, '', callback)
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'stellar.public-oauth.code.v1', state, code: 'secondary-code',
      issuer: undefined, rejected: false }, origin)
  })

  it('does not schedule background work when request-time renewal is enabled after a redirect', async () => {
    const f = fixture([primary])
    const address = await start(f)
    callbackTokens(f, await tokens(primary, address.searchParams.get('nonce')!))
    vi.useFakeTimers()
    await f.client.completeRedirect(redirect(address))
    f.client.enableSilentRenewal()
    const waiting = f.client.authority().context.capture()

    await vi.advanceTimersByTimeAsync(600_000)
    expect(f.fetch).toHaveBeenCalledTimes(2)
    expect(document.querySelector('iframe')).toBeNull()
    expect(waiting.signal.aborted).toBe(false)
    expect(f.client.identity()).toBeUndefined()
    expect(() => f.client.authority().authorizationHeader()).toThrow('AUTHORIZATION_REQUIRED')
    f.client.logout()
    expect(waiting.signal.aborted).toBe(true)
  })

  it('stays idle after silent authorization and renews only for an explicit request without changing the epoch', async () => {
    const f = fixture([primary])
    const epoch = f.client.authority().context.epoch
    const reply = async (lifetime: number) => {
      let frame: HTMLIFrameElement | null = null
      await vi.waitFor(() => {
        frame = document.querySelector('iframe')
        expect(frame?.hidden).toBe(true)
      }, { timeout: 4_500 })
      const embedded = frame!
      const destination = new URL(embedded.src)
      expect(destination.searchParams.get('prompt')).toBe('none')
      expect(destination.searchParams.get('redirect_uri')).toBe(primary.popupRedirectUri)
      const now = Math.floor(Date.now() / 1000)
      callbackTokens(f, await tokens(primary, destination.searchParams.get('nonce')!, { exp: now + lifetime }, { exp: now + lifetime }))
      window.dispatchEvent(new MessageEvent('message', { source: embedded.contentWindow, origin, data: {
        type: 'stellar.public-oauth.code.v1', state: destination.searchParams.get('state'), code: 'silent-code',
        issuer: primary.issuer, rejected: false,
      } }))
    }
    const first = f.client.authorizeSilently(primary.id, undefined, 'subject-123')
    await reply(4)
    const identity = await first
    const storedPageBundle = (await storePageBundle(f.client.authority().context)).key
    const requestsAfterEntry = f.fetch.mock.calls.length
    vi.useFakeTimers()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(document.querySelector('iframe')).toBeNull()
    expect(f.fetch).toHaveBeenCalledTimes(requestsAfterEntry)
    expect(f.client.identity()).toBeUndefined()
    expect(f.client.authority().context.epoch).toBe(epoch)
    expect(window.sessionStorage.getItem(storedPageBundle)).toBe('cached language bundle')
    expect(f.navigate).not.toHaveBeenCalled()
    expect(f.values.size).toBe(0)

    // An explicit request can authorize again, sharing one flight with another caller.
    const authority = f.client.authority()
    const http = createHttpClient({ baseUrl: authority.apiBaseUrl, authority, fetch: f.fetch })
    const earlierView = new AbortController()
    const cancelled = expect(f.client.authorizeSilently(primary.id, earlierView.signal, identity.subject))
      .rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(document.querySelectorAll('iframe')).toHaveLength(1))
    const renewalFrame = document.querySelector('iframe')
    const request = http.request('/api/business')
    earlierView.abort()
    await cancelled
    expect(document.querySelector('iframe')).toBe(renewalFrame)
    await reply(300)
    f.fetch.mockResolvedValueOnce(json({ ready: true }))
    await expect(request).resolves.toEqual({ ready: true })
    expect(f.client.authority().context.epoch).toBe(epoch)
    expect(window.sessionStorage.getItem(storedPageBundle)).toBe('cached language bundle')
    f.client.logout()
    expect(window.sessionStorage.getItem(storedPageBundle)).toBeNull()
  })

  it('cancels every silent wait on logout and discards a token response that still arrives', async () => {
    const f = fixture([primary])
    const first = expect(f.client.authorizeSilently(primary.id, undefined, 'subject-123'))
      .rejects.toMatchObject({ name: 'AbortError' })
    const second = expect(f.client.authorizeSilently(primary.id, undefined, 'subject-123'))
      .rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(document.querySelectorAll('iframe')).toHaveLength(1))
    const frame = document.querySelector('iframe')!
    const request = new URL(frame.src)
    const response = json(await tokens(primary, request.searchParams.get('nonce')!))
    let finish!: (value: Response) => void
    f.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin, data: {
      type: 'stellar.public-oauth.code.v1', state: request.searchParams.get('state'), code: 'silent-code', rejected: false,
    } }))
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledOnce())
    f.client.logout()
    finish(response)
    await Promise.all([first, second])
    expect(f.client.identity()).toBeUndefined()
    expect(f.fetch).toHaveBeenCalledOnce()
  })

  it('clears the local Portal credential only after the CSRF-bound server logout succeeds', async () => {
    const f = fixture([primary])
    const address = await start(f)
    callbackTokens(f, await tokens(primary, address.searchParams.get('nonce')!))
    await f.client.completeRedirect(redirect(address))
    const primaryPage = await storePageBundle()
    const secondaryPage = await storePageBundle(undefined, 'subject-123', 'inventory')
    const anotherUser = await storePageBundle(undefined, 'subject-456')
    f.fetch.mockResolvedValueOnce(json({ csrfToken: 'csrf-example-value' })).mockResolvedValueOnce(json({}, 503))
    await expect(f.client.logoutPortal()).rejects.toMatchObject({ code: 'AUTHORITY_UNAVAILABLE' })
    expect(f.client.identity()?.subject).toBe('subject-123')
    expect(window.sessionStorage.getItem(primaryPage.key)).toBe('cached language bundle')
    expect(window.sessionStorage.getItem(secondaryPage.key)).toBe('cached language bundle')
    f.fetch.mockResolvedValueOnce(json({ csrfToken: 'csrf-example-value' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    await f.client.logoutPortal()
    const requests = f.fetch.mock.calls.slice(-2)
    expect(requests[0][0]).toBe(primary.issuer + '/logout?client_id=' + primary.clientId)
    expect(requests[0][1]).toMatchObject({ method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } })
    expect(requests[1][0]).toBe(primary.issuer + '/logout')
    expect(requests[1][1]).toMatchObject({ method: 'POST', credentials: 'include' })
    expect((requests[1][1]?.body as URLSearchParams).get('_csrf')).toBe('csrf-example-value')
    expect(f.client.identity()).toBeUndefined()
    for (const page of [primaryPage, secondaryPage]) {
      expect(window.sessionStorage.getItem(page.key)).toBeNull()
      expect(window.sessionStorage.getItem(page.leaseKey)).toBeNull()
    }
    expect(window.sessionStorage.getItem(anotherUser.key)).toBe('cached language bundle')
  })
})
