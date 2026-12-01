import { act, renderHook, waitFor } from '@testing-library/react'
import { StrictMode, type PropsWithChildren } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { snapshotContext, type PermissionSnapshot } from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'
import { Rbac3RequestError } from '../errors'
import { fixture, snapshot, about } from '../test/permissionFixtures'
import { useRbac3Authorization } from '../hooks/useRbac3Authorization'
import { Rbac3Provider } from './Rbac3Provider'

const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

describe('Rbac3Provider version-bound authority view', () => {
  it('does one initial network read in Strict Mode when the host has not read authorization', async () => {
    const props = fixture()
    const wrapper = ({children}: PropsWithChildren) => <StrictMode>
      <Rbac3Provider {...props}>{children}</Rbac3Provider>
    </StrictMode>
    const {result} = renderHook(useRbac3Authorization, {wrapper})
    await waitFor(() => expect(result.current.status).toBe('READY'))
    expect(props.client.getAbout).toHaveBeenCalledOnce()
    expect(props.client.getPermissionSnapshot).toHaveBeenCalledOnce()
  })

  it('initializes once from a host result in Strict Mode but reads fresh data on retry', async () => {
    const permission = snapshot()
    const props = fixture({}, permission)
    const initialAuthorization = {snapshot: permission, about: {status: 'fulfilled' as const, value: about}}
    const wrapper = ({children}: PropsWithChildren) => <StrictMode>
      <Rbac3Provider {...props} initialAuthorization={initialAuthorization}>{children}</Rbac3Provider>
    </StrictMode>
    const {result} = renderHook(useRbac3Authorization, {wrapper})
    await waitFor(() => expect(result.current.status).toBe('READY'))
    expect(props.client.getAbout).not.toHaveBeenCalled()
    expect(props.client.getPermissionSnapshot).not.toHaveBeenCalled()

    await act(async () => { await result.current.retry() })
    expect(result.current.status).toBe('READY')
    expect(props.client.getAbout).toHaveBeenCalledOnce()
    expect(props.client.getPermissionSnapshot).toHaveBeenCalledOnce()
  })

  it('falls back to a fresh read when the host result has expired', async () => {
    const props = fixture()
    const expired = snapshot({snapshotExpiresAt: new Date(Date.now() - 1).toISOString()})
    const wrapper = ({children}: PropsWithChildren) => <Rbac3Provider {...props} initialAuthorization={{
      snapshot: expired, about: {status: 'fulfilled', value: about},
    }}>{children}</Rbac3Provider>
    const {result} = renderHook(useRbac3Authorization, {wrapper})
    await waitFor(() => expect(result.current.status).toBe('READY'))
    expect(props.client.getPermissionSnapshot).toHaveBeenCalledOnce()
  })

  it('does not display permissions when About belongs to a different authorization version', async () => {
    const permission = snapshot()
    const props = fixture({}, permission)
    const wrapper = ({children}: PropsWithChildren) => <Rbac3Provider {...props} initialAuthorization={{
      snapshot: permission, about: {status: 'fulfilled', value: {...about, authVersion: 12}},
    }}>{children}</Rbac3Provider>
    const {result} = renderHook(useRbac3Authorization, {wrapper})
    await waitFor(() => expect(result.current.status).toBe('ERROR_RETRYABLE'))
    expect(result.current.snapshot).toBeNull()
  })

  it('preserves the role activation flow when a host About read requires activation', async () => {
    const permission = snapshot()
    const props = fixture({}, permission)
    const wrapper = ({children}: PropsWithChildren) => <Rbac3Provider {...props} initialAuthorization={{
      snapshot: permission,
      about: {status: 'rejected', reason: new Rbac3RequestError({
        status: 409, code: 'ROLE_ACTIVATION_REQUIRED', message: 'Activation required', retryable: false,
      })},
    }}>{children}</Rbac3Provider>
    const {result} = renderHook(useRbac3Authorization, {wrapper})
    await waitFor(() => expect(result.current.status).toBe('ACTIVATION_REQUIRED'))
    expect(props.client.getActivationCandidates).toHaveBeenCalledOnce()
    expect(props.client.getPermissionSnapshot).not.toHaveBeenCalled()
    expect(result.current.snapshot).toBeNull()
  })

  it('requires about and a matching permission snapshot before READY', async () => {
    const permissions = deferred<PermissionSnapshot>()
    const props = fixture({ getPermissionSnapshot: vi.fn(() => permissions.promise) })
    const wrapper = ({ children }: PropsWithChildren) => <Rbac3Provider {...props}>{children}</Rbac3Provider>
    const { result } = renderHook(() => useRbac3Authorization(), { wrapper })
    await waitFor(() => expect(result.current.status).toBe('LOADING_ABOUT'))
    expect(result.current.snapshot).toBeNull()
    act(() => permissions.resolve(snapshot()))
    await waitFor(() => expect(result.current.status).toBe('READY'))
    expect(result.current.snapshot?.permissionCodes).toEqual(['order:read'])
  })

  it('opens role selection from the limited snapshot without interpreting legacy About permissions', async () => {
    const limited = snapshot({ catalogScope: { ...snapshot().catalogScope, applicationCode: 'tianquan-jianshen' },
      activeRoleContext: { applicationCode: 'tianquan-jianshen', rootRoleIds: [], effectiveRoleIds: [] }, permissionCodes: ['system:role-activation:use'] })
    const props = fixture({}, limited)
    const wrapper = ({ children }: PropsWithChildren) => <Rbac3Provider {...props}>{children}</Rbac3Provider>
    const { result } = renderHook(() => useRbac3Authorization(), { wrapper })
    await waitFor(() => expect(result.current.status).toBe('ACTIVATION_REQUIRED'))
    expect(result.current.snapshot).toBeNull()
    expect(props.client.getActivationCandidates).toHaveBeenCalledTimes(1)
  })

  it('fetches a new authoritative context after role replacement and never restores old grants', async () => {
    const next = snapshot({ authVersion: '12', activeRoleContext: { applicationCode: 'orders', rootRoleIds: ['22'], effectiveRoleIds: ['22'] }, permissionCodes: ['order:write'] })
    const props = fixture({ getPermissionSnapshot: vi.fn().mockResolvedValueOnce(snapshot()).mockResolvedValueOnce(next) })
    const onContextChange = vi.fn()
    const wrapper = ({ children }: PropsWithChildren) => <Rbac3Provider {...props} onContextChange={onContextChange}>{children}</Rbac3Provider>
    const { result } = renderHook(() => useRbac3Authorization(), { wrapper })
    await waitFor(() => expect(result.current.status).toBe('READY'))
    await act(async () => { await result.current.replaceActiveRoles({ roleIds: ['22'], expectedAuthVersion: 11 }) })
    expect(result.current.snapshot?.permissionCodes).toEqual(['order:write'])
    expect(result.current.binding?.authVersion).toBe('12')
    expect(onContextChange).toHaveBeenCalledWith(snapshotContext(next, 0), next)
  })

  it('does not accept a late old-user response after the host binding changes', async () => {
    const delayed = deferred<PermissionSnapshot>()
    const props = fixture({ getPermissionSnapshot: vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(snapshot({ subject: 'bob' })) })
    const bob = snapshotContext(snapshot({ subject: 'bob' }), 0)
    const wrapper = ({ children, binding }: PropsWithChildren<{ binding: typeof props.binding }>) => <Rbac3Provider {...props} binding={binding}>{children}</Rbac3Provider>
    // renderHook's wrapper does not receive hook props; use a host variable and rerender the same tree.
    let current = props.binding
    const host = ({ children }: PropsWithChildren) => wrapper({ children, binding: current })
    const { result, rerender } = renderHook(() => useRbac3Authorization(), { wrapper: host })
    await waitFor(() => expect(props.client.getPermissionSnapshot).toHaveBeenCalledTimes(1))
    current = bob
    vi.mocked(props.client.getAbout).mockResolvedValue({ ...about, user: { ...about.user, subject: 'bob' } })
    rerender()
    await waitFor(() => expect(result.current.snapshot?.subject).toBe('bob'))
    act(() => delayed.resolve(snapshot()))
    await act(async () => { await Promise.resolve() })
    expect(result.current.snapshot?.subject).toBe('bob')
  })

  it.each([401, 403, 503])('clears grants on %s and never auto-replays a role mutation', async status => {
    const props = fixture({ replaceActiveRoles: vi.fn().mockRejectedValue(new Rbac3RequestError({ status, code: 'PERMISSION_DENIED', message: 'rejected', retryable: status === 503 })) })
    const wrapper = ({ children }: PropsWithChildren) => <Rbac3Provider {...props}>{children}</Rbac3Provider>
    const { result } = renderHook(() => useRbac3Authorization(), { wrapper })
    await waitFor(() => expect(result.current.status).toBe('READY'))
    await act(async () => { await expect(result.current.replaceActiveRoles({ roleIds: ['22'], expectedAuthVersion: 11 })).rejects.toBeDefined() })
    expect(result.current.snapshot).toBeNull()
    expect(props.client.replaceActiveRoles).toHaveBeenCalledTimes(1)
  })

  it('immediately masks an old view on logout and does not requery with its stale epoch', async () => {
    const props = fixture()
    const wrapper = ({ children }: PropsWithChildren) => <Rbac3Provider {...props}>{children}</Rbac3Provider>
    const { result } = renderHook(() => useRbac3Authorization(), { wrapper })
    await waitFor(() => expect(result.current.status).toBe('READY'))
    const calls = vi.mocked(props.client.getPermissionSnapshot).mock.calls.length
    act(() => props.requestContext.invalidate())
    expect(result.current.snapshot).toBeNull()
    expect(props.client.getPermissionSnapshot).toHaveBeenCalledTimes(calls)
  })
})
