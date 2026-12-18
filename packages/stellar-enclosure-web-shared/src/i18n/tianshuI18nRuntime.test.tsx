import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearTianshuRuntimeI18nCache,
  useTianshuPageI18n,
  writePlatformLocale,
} from './tianshuI18nRuntime'

afterEach(() => {
  cleanup()
  clearTianshuRuntimeI18nCache()
  try {
    window.localStorage?.clear?.()
  } catch {
    // ignore environments without localStorage
  }
  vi.restoreAllMocks()
})

describe('useTianshuPageI18n', () => {
  it('renders fallback immediately, overlays Tianshu batch response, and reacts to global locale switches', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('locale=en-US')) {
        return new Response(
          JSON.stringify({
            success: true,
            code: 200,
            data: {
              locale: 'en-US',
              defaultLocale: 'zh-CN',
              pages: { 'portal.home': { 'hero.title': 'Stellar Cloud EN' } },
              elements: { 'hero.title': 'Stellar Cloud EN' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          success: true,
          code: 200,
          data: {
            locale: 'zh-CN',
            defaultLocale: 'zh-CN',
            pages: { 'portal.home': { 'hero.title': '星垣云平台（远端）' } },
            elements: { 'hero.title': '星垣云平台（远端）' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const fallback = {
      'zh-CN': { 'hero.title': '星垣本地', 'greeting': '你好 {{name}}' },
      'en-US': { 'hero.title': 'Stellar Local', 'greeting': 'Hello {{name}}' },
    }

    const { result } = renderHook(() =>
      useTianshuPageI18n(['common', 'portal.home'], { appCode: 'portal', fallback }),
    )

    // Instant fallback before network resolves
    expect(result.current.t('greeting', { name: 'Mario' })).toBe('你好 Mario')

    // Remote override applied
    await waitFor(() => {
      expect(result.current.t('hero.title')).toBe('星垣云平台（远端）')
    })

    // Global locale switch triggers batch fetch in en-US
    act(() => {
      writePlatformLocale('en-US')
    })

    await waitFor(() => {
      expect(result.current.isEn).toBe(true)
      expect(result.current.t('hero.title')).toBe('Stellar Cloud EN')
      expect(result.current.t('greeting', { name: 'Mario' })).toBe('Hello Mario')
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
