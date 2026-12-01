import {act, cleanup, renderHook} from '@testing-library/react'
import {type PropsWithChildren} from 'react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {Rbac3RequestError} from '../errors'
import {useRbac3Authorization} from '../hooks/useRbac3Authorization'
import {about, fixture, snapshot} from '../test/permissionFixtures'
import type {PermissionSnapshot} from '../types'
import {Rbac3Provider} from './Rbac3Provider'

const NOW = Date.parse('2026-11-22T12:00:00Z')
const expiry = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString()
const flush = async () => { await act(async () => { await Promise.resolve() }) }
const advance = async (milliseconds: number) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })
}
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return {promise, resolve}
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('Rbac3Provider snapshot expiry and explicit retry', () => {
  it('makes no idle requests, clears grants at expiry, and reads once when explicitly retried', async () => {
    const first = snapshot({snapshotExpiresAt: expiry(30_000)})
    const props = fixture({getPermissionSnapshot: vi.fn().mockResolvedValueOnce(first)
      .mockImplementation(async () => snapshot({snapshotExpiresAt: expiry(30_000)}))}, first)
    const wrapper = ({children}: PropsWithChildren) => <Rbac3Provider {...props} binding={{...props.binding}}>{children}</Rbac3Provider>
    const {result, rerender} = renderHook(useRbac3Authorization, {wrapper})
    await flush()
    rerender()
    await advance(29_999)
    expect(result.current.status).toBe('READY')
    expect(result.current.snapshot?.permissionCodes).toEqual(['order:read'])
    expect(props.client.getPermissionSnapshot).toHaveBeenCalledTimes(1)
    expect(props.client.getAbout).toHaveBeenCalledTimes(1)

    await advance(1)
    expect(result.current.status).toBe('ERROR_RETRYABLE')
    expect(result.current.errorCode).toBe('PERMISSION_SNAPSHOT_EXPIRED')
    expect(result.current.snapshot).toBeNull()
    await advance(120_000)
    expect(props.client.getPermissionSnapshot).toHaveBeenCalledTimes(1)
    expect(props.client.getAbout).toHaveBeenCalledTimes(1)

    await act(async () => { await result.current.retry() })
    expect(result.current.status).toBe('READY')
    expect(result.current.snapshot?.snapshotExpiresAt).toBe(expiry(30_000))
    expect(props.client.getPermissionSnapshot).toHaveBeenCalledTimes(2)
    expect(props.client.getAbout).toHaveBeenCalledTimes(2)
  })

  it.each([[401, 'AUTHENTICATION_REQUIRED'], [403, 'FORBIDDEN_NO_ROUTE'], [503, 'ERROR_RETRYABLE']] as const)(
    'clears the view after an explicit read fails with %s and never retries in the background', async (status, expectedState) => {
      const first = snapshot()
      const props = fixture({getPermissionSnapshot: vi.fn().mockResolvedValueOnce(first).mockRejectedValue(
        new Rbac3RequestError({status, code: 'PERMISSION_DENIED', message: 'rejected', retryable: status === 503}))}, first)
      const wrapper = ({children}: PropsWithChildren) => <Rbac3Provider {...props}>{children}</Rbac3Provider>
      const {result} = renderHook(useRbac3Authorization, {wrapper})
      await flush()
      await act(async () => { await result.current.retry() })
      expect(result.current.status).toBe(expectedState)
      expect(result.current.snapshot).toBeNull()
      await advance(120_000)
      expect(props.client.getPermissionSnapshot).toHaveBeenCalledTimes(2)
      expect(props.client.getAbout).toHaveBeenCalledTimes(2)
    },
  )

  it('aborts an explicit in-flight refresh on logout and ignores its late response', async () => {
    const first = snapshot()
    const pending = deferred<PermissionSnapshot>()
    const fetchSnapshot = vi.fn().mockResolvedValueOnce(first).mockReturnValueOnce(pending.promise)
    const props = fixture({getPermissionSnapshot: fetchSnapshot}, first)
    const wrapper = ({children}: PropsWithChildren) => <Rbac3Provider {...props}>{children}</Rbac3Provider>
    const {result} = renderHook(useRbac3Authorization, {wrapper})
    await flush()
    act(() => { void result.current.retry() })
    const signal = fetchSnapshot.mock.calls[1][0] as AbortSignal
    act(() => props.requestContext.invalidate())
    expect(signal.aborted).toBe(true)
    await act(async () => pending.resolve(snapshot()))
    expect(result.current.status).toBe('AUTHENTICATION_REQUIRED')
    expect(result.current.snapshot).toBeNull()
    await advance(120_000)
    expect(fetchSnapshot).toHaveBeenCalledTimes(2)
  })

  it('rejects a fresh read if the snapshot expires while its parallel About read is pending', async () => {
    const first = snapshot()
    const pendingAbout = deferred<typeof about>()
    const props = fixture({getAbout: vi.fn().mockResolvedValueOnce(about).mockReturnValueOnce(pendingAbout.promise),
      getPermissionSnapshot: vi.fn().mockResolvedValueOnce(first)
        .mockImplementation(async () => snapshot({snapshotExpiresAt: expiry(5_000)}))}, first)
    const wrapper = ({children}: PropsWithChildren) => <Rbac3Provider {...props}>{children}</Rbac3Provider>
    const {result} = renderHook(useRbac3Authorization, {wrapper})
    await flush()
    act(() => { void result.current.retry() })
    await advance(5_000)
    await act(async () => pendingAbout.resolve(about))
    expect(result.current.status).toBe('ERROR_RETRYABLE')
    expect(result.current.errorCode).toBe('INVALID_RESPONSE')
    expect(result.current.snapshot).toBeNull()
  })
})
