import { createContext, useContext, type ReactNode } from 'react'
import { usePermission } from '../hooks/usePermission'
import type { PermissionSnapshot, PermissionSnapshotBinding } from '../permissions/permissionSnapshot'

export interface PermissionContextValue {
  readonly snapshot: PermissionSnapshot | null
  readonly binding: PermissionSnapshotBinding | null
}

export const PermissionContext = createContext<PermissionContextValue>({
  snapshot: null,
  binding: null,
})

export interface PermissionProviderProps extends PermissionContextValue {
  readonly children: ReactNode
}

export const PermissionProvider = ({ snapshot, binding, children }: PermissionProviderProps) => (
  <PermissionContext.Provider value={{ snapshot, binding }}>
    {children}
  </PermissionContext.Provider>
)

export const usePermissionContext = (): PermissionContextValue => useContext(PermissionContext)

export interface CanProps {
  readonly perm?: string
  readonly anyOf?: readonly string[]
  readonly allOf?: readonly string[]
  readonly snapshot?: PermissionSnapshot | null
  readonly binding?: PermissionSnapshotBinding | null
  readonly fallback?: ReactNode
  readonly children: ReactNode
}

/**
 * Lightweight UI visibility guard wrapping {@link usePermission} and {@link PermissionContext}.
 * Server-side authorization always remains authoritative for every API request.
 */
export const Can = ({
  perm,
  anyOf,
  allOf,
  snapshot,
  binding,
  fallback = null,
  children,
}: CanProps) => {
  const ctx = useContext(PermissionContext)
  const effectiveSnapshot = snapshot !== undefined ? snapshot : ctx.snapshot
  const effectiveBinding = binding !== undefined ? binding : ctx.binding
  const permission = usePermission(effectiveSnapshot, effectiveBinding)

  const hasCondition = perm !== undefined || anyOf !== undefined || allOf !== undefined
  const allowed = hasCondition
    && (perm === undefined || permission.has(perm))
    && (anyOf === undefined || permission.hasAny(...anyOf))
    && (allOf === undefined || permission.hasAll(...allOf))

  return allowed ? children : fallback
}
