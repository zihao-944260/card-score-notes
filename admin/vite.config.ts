import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * 开发期把 /api 代理到本地 server，浏览器侧同源，不碰 CORS（技术方案 §4、§6.2）。
 * 生产由 nginx 在同一子域名下反代 /api（§4），所以站点自身不需要配跨域。
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:3000'
  return {
    plugins: [vue()],
    esbuild: { jsx: 'automatic' },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: Number(env.VITE_DEV_PORT || 5173),
      proxy: { '/api': { target, changeOrigin: true } },
    },
    build: { outDir: 'dist', sourcemap: false },
    test: {
      // useTableRequest 只依赖纯逻辑 + 对 http 的 mock，node 环境足够，不引 jsdom/element-plus
      environment: 'node',
      globals: true,
      include: ['src/**/*.test.ts'],
    },
  }
})
