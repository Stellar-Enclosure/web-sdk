import '@testing-library/jest-dom/vitest'

function createSpecCompliantWebStorage() {
  class WebStorage {
    protected readonly _map = new Map<string, string>()

    get length(): number {
      return this._map.size
    }

    clear(): void {
      this._map.clear()
    }

    getItem(key: string): string | null {
      const k = String(key)
      return this._map.has(k) ? (this._map.get(k) ?? null) : null
    }

    key(index: number): string | null {
      if (index < 0 || index >= this._map.size) return null
      let i = 0
      for (const k of this._map.keys()) {
        if (i === index) return k
        i += 1
      }
      return null
    }

    removeItem(key: string): void {
      this._map.delete(String(key))
    }

    setItem(key: string, value: string): void {
      this._map.set(String(key), String(value))
    }
  }

  const createInstance = (): Storage => {
    const raw = new WebStorage()
    const map = (raw as unknown as { readonly _map: Map<string, string> })._map
    return new Proxy(raw, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && !(prop in target)) {
          return map.has(prop) ? map.get(prop) : undefined
        }
        const value = Reflect.get(target, prop, receiver)
        return typeof value === 'function' ? value.bind(target) : value
      },
      set(target, prop, value) {
        if (typeof prop === 'string' && !(prop in target)) {
          target.setItem(prop, String(value))
          return true
        }
        return Reflect.set(target, prop, value)
      },
      deleteProperty(target, prop) {
        if (typeof prop === 'string' && !(prop in target)) {
          target.removeItem(prop)
          return true
        }
        return Reflect.deleteProperty(target, prop)
      },
      has(target, prop) {
        if (typeof prop === 'string' && map.has(prop)) return true
        return Reflect.has(target, prop)
      },
      ownKeys() {
        return Array.from(map.keys())
      },
      getOwnPropertyDescriptor(target, prop) {
        if (typeof prop === 'string' && !(prop in target) && map.has(prop)) {
          return {
            configurable: true,
            enumerable: true,
            writable: true,
            value: map.get(prop),
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, prop)
      },
    }) as unknown as Storage
  }

  return { WebStorage, createInstance }
}

if (typeof window !== 'undefined') {
  let hasWorkingLocalStorage: boolean
  try {
    hasWorkingLocalStorage =
      typeof globalThis.localStorage?.setItem === 'function' &&
      typeof window.localStorage?.setItem === 'function' &&
      globalThis.Storage === window.Storage
  } catch {
    hasWorkingLocalStorage = false
  }

  if (!hasWorkingLocalStorage) {
    const { WebStorage, createInstance } = createSpecCompliantWebStorage()
    const local = createInstance()
    const session = createInstance()
    for (const target of [window, globalThis]) {
      Object.defineProperty(target, 'Storage', {
        configurable: true,
        writable: true,
        value: WebStorage,
      })
      Object.defineProperty(target, 'localStorage', {
        configurable: true,
        writable: true,
        value: local,
      })
      Object.defineProperty(target, 'sessionStorage', {
        configurable: true,
        writable: true,
        value: session,
      })
    }
  }

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })

  // antd 的 Menu/Grid 等组件依赖 ResizeObserver，jsdom 未提供。
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  Object.defineProperty(window, 'ResizeObserver', {
    writable: true,
    configurable: true,
    value: ResizeObserverStub,
  })
  Object.defineProperty(globalThis, 'ResizeObserver', {
    writable: true,
    configurable: true,
    value: ResizeObserverStub,
  })

  // @ant-design/x Bubble.List relies on IntersectionObserver in jsdom.
  class IntersectionObserverStub {
    readonly root = null
    readonly rootMargin = ''
    readonly thresholds: readonly number[] = []
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }

  Object.defineProperty(window, 'IntersectionObserver', {
    writable: true,
    configurable: true,
    value: IntersectionObserverStub,
  })
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    writable: true,
    configurable: true,
    value: IntersectionObserverStub,
  })
}
