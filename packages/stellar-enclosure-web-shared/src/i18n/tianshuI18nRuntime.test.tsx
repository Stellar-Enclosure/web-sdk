import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetTianquanSessionForTest } from '../auth/tianquanSession'
import { I18nProvider, useT } from './index'
import {
  clearTianshuRuntimeI18nCache,
  createStellarAppI18n,
  ensureStellarAppI18n,
  TIANSHU_LOCALE_CHANGE_EVENT,
  TIANSHU_LOCALE_STORAGE_KEY,
  usePlatformLocale,
  useTianshuPageI18n,
  writePlatformLocale,
  type TianshuLocaleHost,
} from './tianshuI18nRuntime'

afterEach(() => {
  cleanup()
  clearTianshuRuntimeI18nCache()
  resetTianquanSessionForTest()
  try {
    window.localStorage?.clear?.()
  } catch {
    // ignore environments without localStorage
  }
  delete (window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__
  delete (window as unknown as Record<string, unknown>).$wujie
  vi.restoreAllMocks()
})

describe('useTianshuPageI18n & upgraded Tianshu I18n Runtime', () => {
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
      'zh-CN': { 'hero.title': '星垣本地', greeting: '你好 {{name}}' },
      'en-US': { 'hero.title': 'Stellar Local', greeting: 'Hello {{name}}' },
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

  it('authenticates Tianshu runtime i18n requests via Portal host bridge readTianquanAccessToken()', async () => {
    ;(window as unknown as Record<string, unknown>).__STELLAR_TIANQUAN_AUTH__ = {
      getAccessToken: () => 'portal-bridge-jwt',
      ensureFreshAccessToken: async () => 'portal-bridge-jwt',
      getTenantCode: () => 'control',
    }

    let capturedAuthHeader: string | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedAuthHeader = new Headers(init?.headers).get('Authorization')
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            locale: 'zh-CN',
            defaultLocale: 'zh-CN',
            pages: { 'bodu.common': { title: '帛度远端标题' } },
            elements: { title: '帛度远端标题' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const { result } = renderHook(() =>
      useTianshuPageI18n(['bodu.common'], { appCode: 'bodu' }),
    )

    await waitFor(() => {
      expect(result.current.t('title')).toBe('帛度远端标题')
    })
    expect(capturedAuthHeader).toBe('Bearer portal-bridge-jwt')
  })

  it('syncs bidirectionally with window.$wujie.props.tianshuLocaleHost and integrates createStellarAppI18n with useT()', async () => {
    let hostPreferred = 'zh-CN'
    let hostChangeCallback: ((locale: string) => Promise<boolean>) | undefined
    let disconnected = false

    const tianshuLocaleHost: TianshuLocaleHost = {
      getPreferredLocale: () => hostPreferred,
      connect: ({ changeLocale }) => {
        hostChangeCallback = async (next: string) => {
          hostPreferred = next
          return changeLocale(next)
        }
        return () => {
          disconnected = true
        }
      },
    }
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: { tianshuLocaleHost },
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      const en = url.includes('locale=en-US')
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            locale: en ? 'en-US' : 'zh-CN',
            defaultLocale: 'zh-CN',
            pages: {
              'demo.common': {
                remoteBanner: en ? 'Remote Banner EN' : '远端标题 ZH',
              },
            },
            elements: {
              remoteBanner: en ? 'Remote Banner EN' : '远端标题 ZH',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const appI18n = createStellarAppI18n({
      appCode: 'demo',
      catalogs: {
        'zh-CN': {
          common: { localLabel: '本地标签', remoteBanner: '本地默认' },
        },
        'en-US': {
          common: { localLabel: 'Local Label', remoteBanner: 'Local Default' },
        },
      },
      runtimePageCodes: ['common', 'demo.common'],
      autoInit: false,
    })
    await ensureStellarAppI18n(appI18n)

    function Probe() {
      const { locale } = usePlatformLocale()
      const t = useT('common')
      return (
        <div>
          <span data-testid="probe-locale">{locale}</span>
          <span data-testid="probe-local">{t('localLabel')}</span>
          <span data-testid="probe-remote">{t('remoteBanner')}</span>
        </div>
      )
    }

    const view = render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('probe-locale')).toHaveTextContent('zh-CN')
      expect(screen.getByTestId('probe-local')).toHaveTextContent('本地标签')
      expect(screen.getByTestId('probe-remote')).toHaveTextContent('远端标题 ZH')
    })

    // Host-driven locale switch via tianshuLocaleHost.connect
    expect(hostChangeCallback).toBeTypeOf('function')
    await act(async () => {
      await hostChangeCallback!('en-US')
    })

    await waitFor(() => {
      expect(screen.getByTestId('probe-locale')).toHaveTextContent('en-US')
      expect(screen.getByTestId('probe-local')).toHaveTextContent('Local Label')
      expect(screen.getByTestId('probe-remote')).toHaveTextContent('Remote Banner EN')
    })

    // Custom event locale switch back to zh-CN
    hostPreferred = 'zh-CN'
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(TIANSHU_LOCALE_CHANGE_EVENT, { detail: 'zh-CN' }),
      )
    })

    await waitFor(() => {
      expect(screen.getByTestId('probe-locale')).toHaveTextContent('zh-CN')
      expect(screen.getByTestId('probe-local')).toHaveTextContent('本地标签')
    })
    expect(window.localStorage.getItem(TIANSHU_LOCALE_STORAGE_KEY)).toBe('zh-CN')

    view.unmount()
    expect(disconnected).toBe(true)
  })
})
