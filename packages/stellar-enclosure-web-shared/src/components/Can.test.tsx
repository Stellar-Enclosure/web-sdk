import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Can, PermissionProvider } from './Can'
import { permissionBinding, permissionSnapshot } from '../test/permissionFixtures'

describe('Can', () => {
  it('evaluates perm, anyOf, and allOf from PermissionProvider context', () => {
    const binding = permissionBinding()
    const snapshot = permissionSnapshot({ permissionCodes: ['order:read', 'order:write'] })

    render(
      <PermissionProvider snapshot={snapshot} binding={binding}>
        <Can perm="order:read"><span>single-allowed</span></Can>
        <Can perm="order:delete" fallback={<span>single-denied</span>}><span>should-not-show</span></Can>
        <Can anyOf={['order:delete', 'order:write']}><span>any-allowed</span></Can>
        <Can anyOf={['order:delete', 'order:archive']} fallback={<span>any-denied</span>}><span>no-any</span></Can>
        <Can allOf={['order:read', 'order:write']}><span>all-allowed</span></Can>
        <Can allOf={['order:read', 'order:delete']} fallback={<span>all-denied</span>}><span>no-all</span></Can>
        <Can fallback={<span>empty-denied</span>}><span>no-condition</span></Can>
      </PermissionProvider>,
    )

    expect(screen.getByText('single-allowed')).toBeInTheDocument()
    expect(screen.getByText('single-denied')).toBeInTheDocument()
    expect(screen.queryByText('should-not-show')).toBeNull()
    expect(screen.getByText('any-allowed')).toBeInTheDocument()
    expect(screen.getByText('any-denied')).toBeInTheDocument()
    expect(screen.queryByText('no-any')).toBeNull()
    expect(screen.getByText('all-allowed')).toBeInTheDocument()
    expect(screen.getByText('all-denied')).toBeInTheDocument()
    expect(screen.queryByText('no-all')).toBeNull()
    expect(screen.getByText('empty-denied')).toBeInTheDocument()
    expect(screen.queryByText('no-condition')).toBeNull()
  })

  it('supports explicit snapshot/binding overrides and fails closed without context', () => {
    const binding = permissionBinding()
    const snapshot = permissionSnapshot({ permissionCodes: ['order:read'] })

    render(
      <>
        <Can perm="order:read" fallback={<span>no-ctx</span>}><span>hidden</span></Can>
        <Can perm="order:read" snapshot={snapshot} binding={binding}><span>override-allowed</span></Can>
      </>,
    )

    expect(screen.getByText('no-ctx')).toBeInTheDocument()
    expect(screen.queryByText('hidden')).toBeNull()
    expect(screen.getByText('override-allowed')).toBeInTheDocument()
  })
})
