import { loadEnv, type ConfigEnv, type PluginOption, type UserConfig } from 'vite'
import { egonFaviconPlugin, type EgonFaviconPluginOptions } from './vite/faviconPlugin'

export { egonFaviconPlugin, type EgonFaviconPluginOptions }

export const STELLAR_STANDARD_VITE_DEDUPE = [
  'react',
  'react-dom',
  'antd',
  'react-router-dom',
  '@ant-design/icons',
  '@tanstack/react-query',
  'i18next',
  'react-i18next',
] as const

export interface StellarVitestConfig {
  globals?: boolean
  environment?: string
  fileParallelism?: boolean
  setupFiles?: string | string[]
  exclude?: string[]
}

export type StellarViteUserConfig = UserConfig & {
  test?: StellarVitestConfig
}

export interface DefineStellarViteConfigOptions {
  readonly appCode: string
  readonly port: number
  readonly plugins?: PluginOption[]
  readonly reactPlugin?: PluginOption
  readonly defaultBasePath?: string
  readonly extraDedupe?: readonly string[]
  readonly testGlobals?: boolean
  readonly setupFiles?: string | readonly string[] | false
  readonly testExclude?: readonly string[]
  readonly fileParallelism?: boolean
  readonly chunkSizeWarningLimit?: number
  readonly faviconOptions?: EgonFaviconPluginOptions | false
  readonly overrides?: Partial<StellarViteUserConfig>
}

export function validateStellarBasePath(configuredBase: string): string {
  if (
    !configuredBase ||
    !configuredBase.startsWith('/') ||
    configuredBase.startsWith('//') ||
    /[\\?#%]/.test(configuredBase) ||
    /\/{2,}/.test(configuredBase) ||
    configuredBase.split('/').some((segment) => segment === '.' || segment === '..')
  ) {
    throw new Error('Invalid VITE_BASE_PATH')
  }
  return configuredBase === '/' ? '/' : configuredBase.replace(/\/?$/, '/')
}

function containsFaviconPlugin(items: readonly PluginOption[]): boolean {
  for (const item of items) {
    if (!item) continue
    if (Array.isArray(item)) {
      if (containsFaviconPlugin(item)) return true
    } else if (typeof item === 'object' && 'name' in item && item.name === 'egon-favicon') {
      return true
    }
  }
  return false
}

export function defineStellarViteConfig(
  options: DefineStellarViteConfigOptions,
): (env: ConfigEnv) => StellarViteUserConfig {
  const cleanAppCode = options.appCode.trim().replace(/^\/+|\/+$/g, '')
  const fallbackBase = options.defaultBasePath ?? `/${cleanAppCode}/`

  return ({ mode }: ConfigEnv): StellarViteUserConfig => {
    const env = loadEnv(mode, process.cwd(), 'VITE_')
    const configuredBase = process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || fallbackBase
    const basePath = validateStellarBasePath(configuredBase)

    const userPlugins: PluginOption[] = [
      ...(options.reactPlugin ? [options.reactPlugin] : []),
      ...(options.plugins ?? []),
    ]
    const shouldAddFavicon =
      options.faviconOptions !== false && !containsFaviconPlugin(userPlugins)
    const plugins: PluginOption[] = shouldAddFavicon
      ? [...userPlugins, egonFaviconPlugin(options.faviconOptions)]
      : userPlugins

    const dedupe = [
      ...new Set([
        ...STELLAR_STANDARD_VITE_DEDUPE,
        ...(options.extraDedupe ?? []),
        ...(options.overrides?.resolve?.dedupe ?? []),
      ]),
    ]

    const resolvedSetupFiles: string | string[] | undefined =
      options.setupFiles === false
        ? undefined
        : options.setupFiles === undefined
          ? './src/test/setup.ts'
          : typeof options.setupFiles === 'string'
            ? options.setupFiles
            : [...options.setupFiles]

    return {
      ...options.overrides,
      base: basePath,
      plugins,
      resolve: {
        ...options.overrides?.resolve,
        dedupe,
      },
      server: {
        host: '127.0.0.1',
        port: options.port,
        strictPort: true,
        ...options.overrides?.server,
      },
      build: {
        sourcemap: false,
        chunkSizeWarningLimit: options.chunkSizeWarningLimit ?? 900,
        ...options.overrides?.build,
      },
      test: {
        environment: 'jsdom',
        fileParallelism: options.fileParallelism ?? false,
        ...(options.testGlobals !== undefined ? { globals: options.testGlobals } : {}),
        ...(resolvedSetupFiles !== undefined ? { setupFiles: resolvedSetupFiles } : {}),
        exclude: [...(options.testExclude ?? ['node_modules/**', 'dist/**'])],
        ...options.overrides?.test,
      },
    }
  }
}
