import { createContext, useContext } from 'react'

export interface WorkspaceListContextValue {
  readonly pageCurrent: number
  readonly pageSize: number
  readonly onSelectedCountChange?: (count: number) => void
}

export const WorkspaceListContext = createContext<WorkspaceListContextValue | null>(null)

export function useWorkspaceListContext(): WorkspaceListContextValue | null {
  return useContext(WorkspaceListContext)
}
