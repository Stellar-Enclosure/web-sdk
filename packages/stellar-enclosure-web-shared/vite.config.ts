import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const EXTERNAL_PACKAGES = new Set([
  'react',
  'react-dom',
  'antd',
  '@ant-design/icons',
  '@ant-design/x',
  '@ant-design/x-markdown',
  '@tanstack/react-query',
  'react-router-dom',
  'i18next',
  'react-i18next',
  'vite',
  'vitest',
])

const EXTERNAL_PREFIXES = [
  'react/',
  'react-dom/',
  'antd/',
  'vitest/',
  'node:',
]

export default defineConfig({
  plugins: [react()],
  build: {
    emptyOutDir: false,
    lib: {
      entry: {
        'admin-web-shared': resolve(import.meta.dirname, 'src/index.ts'),
        'permissions': resolve(import.meta.dirname, 'src/permissions/index.ts'),
        'react-permissions': resolve(import.meta.dirname, 'src/permissions/react.ts'),
        // Vite 插件与统一配置独立入口：node 环境专用，避免 node 内置模块进入浏览器主入口。
        'vite-plugin': resolve(import.meta.dirname, 'src/vite-plugin.ts'),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      external: (id) =>
        EXTERNAL_PACKAGES.has(id) ||
        EXTERNAL_PREFIXES.some((prefix) => id.startsWith(prefix)),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    exclude: ['node_modules/**', 'dist/**'],
  },
})
