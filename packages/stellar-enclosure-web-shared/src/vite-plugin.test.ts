import { afterEach, describe, expect, it } from 'vitest'
import {
  defineStellarViteConfig,
  egonFaviconPlugin,
  STELLAR_STANDARD_VITE_DEDUPE,
  validateStellarBasePath,
} from './vite-plugin'

describe('vite-plugin & defineStellarViteConfig', () => {
  const originalBase = process.env.VITE_BASE_PATH

  afterEach(() => {
    if (originalBase === undefined) {
      delete process.env.VITE_BASE_PATH
    } else {
      process.env.VITE_BASE_PATH = originalBase
    }
  })

  it('re-exports egonFaviconPlugin and validates VITE_BASE_PATH strictly', () => {
    const plugin = egonFaviconPlugin()
    expect(plugin.name).toBe('egon-favicon')

    expect(validateStellarBasePath('/')).toBe('/')
    expect(validateStellarBasePath('/bodu')).toBe('/bodu/')
    expect(validateStellarBasePath('/bodu/')).toBe('/bodu/')

    expect(() => validateStellarBasePath('')).toThrow('Invalid VITE_BASE_PATH')
    expect(() => validateStellarBasePath('bodu/')).toThrow('Invalid VITE_BASE_PATH')
    expect(() => validateStellarBasePath('//evil.com/')).toThrow('Invalid VITE_BASE_PATH')
    expect(() => validateStellarBasePath('/bodu/../etc')).toThrow('Invalid VITE_BASE_PATH')
    expect(() => validateStellarBasePath('/bodu?x=1')).toThrow('Invalid VITE_BASE_PATH')
    expect(() => validateStellarBasePath('/bodu#hash')).toThrow('Invalid VITE_BASE_PATH')
    expect(() => validateStellarBasePath('/bodu%20path')).toThrow('Invalid VITE_BASE_PATH')
  })

  it('generates standardized Vite + Vitest configuration with dedupe, strictPort, and overrides', () => {
    delete process.env.VITE_BASE_PATH
    const configFn = defineStellarViteConfig({
      appCode: 'bodu',
      port: 18156,
      extraDedupe: ['@ant-design/charts'],
      testGlobals: true,
      chunkSizeWarningLimit: 1100,
    })

    const resolved = configFn({ command: 'serve', mode: 'test' })
    expect(resolved.base).toBe('/bodu/')
    expect(resolved.server?.host).toBe('127.0.0.1')
    expect(resolved.server?.port).toBe(18156)
    expect(resolved.server?.strictPort).toBe(true)
    expect(resolved.build?.sourcemap).toBe(false)
    expect(resolved.build?.chunkSizeWarningLimit).toBe(1100)
    expect(resolved.resolve?.dedupe).toEqual(
      expect.arrayContaining([...STELLAR_STANDARD_VITE_DEDUPE, '@ant-design/charts']),
    )
    expect(resolved.test).toEqual({
      environment: 'jsdom',
      fileParallelism: false,
      globals: true,
      setupFiles: './src/test/setup.ts',
      exclude: ['node_modules/**', 'dist/**'],
    })

    process.env.VITE_BASE_PATH = '//invalid'
    expect(() => configFn({ command: 'build', mode: 'production' })).toThrow(
      'Invalid VITE_BASE_PATH',
    )
  })
})
