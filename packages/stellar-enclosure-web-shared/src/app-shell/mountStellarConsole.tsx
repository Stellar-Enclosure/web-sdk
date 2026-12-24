import { StrictMode, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { injectTokens } from '../theme/tokens'

export interface MountStellarConsoleOptions {
  readonly containerId?: string
  readonly beforeMount?: () => void | Promise<void>
}

export interface StellarConsoleMountHandle {
  readonly mount: () => void
  readonly unmount: () => void
}

interface WujieLifecycleWindow extends Window {
  __POWERED_BY_WUJIE__?: boolean
  __WUJIE_MOUNT?: () => void
  __WUJIE_UNMOUNT?: () => void
  __WUJIE?: { mount?: () => void }
}

export function mountStellarConsole(
  render: () => ReactNode,
  options: MountStellarConsoleOptions = {},
): StellarConsoleMountHandle {
  const containerId = options.containerId ?? 'root'
  injectTokens()

  let root: Root | undefined

  const mount = (): void => {
    if (root) return
    if (options.beforeMount) {
      void options.beforeMount()
    }
    const container = document.getElementById(containerId)
    if (!container) {
      throw new Error(`Stellar console mount container "#${containerId}" was not found`)
    }
    root = createRoot(container)
    root.render(<StrictMode>{render()}</StrictMode>)
  }

  const unmount = (): void => {
    try {
      root?.unmount()
    } finally {
      root = undefined
    }
  }

  if (typeof window !== 'undefined') {
    const win = window as WujieLifecycleWindow
    if (win.__POWERED_BY_WUJIE__) {
      win.__WUJIE_MOUNT = mount
      win.__WUJIE_UNMOUNT = unmount
      win.__WUJIE?.mount?.()
    } else {
      mount()
    }
  }

  return { mount, unmount }
}
