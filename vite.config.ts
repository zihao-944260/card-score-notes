import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

export default defineConfig({
  plugins: [
    {
      name: 'lottie-miniprogram-compat',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/lottie-miniprogram/miniprogram_dist/index.js')) return
        // 1.0.12 在严格模式下写入未声明的变量，且会持续轮询不存在的 DOM。
        // 小程序只使用本地矢量关键帧，禁用 Web 版表达式求值。
        return (
          'var XMLHttpRequest; function unsupportedExpression(){throw new Error("Lottie expressions unsupported")}\n' +
          code
            .replace('setInterval(checkReady,100)', '0')
            .replaceAll('eval(', 'unsupportedExpression(')
        )
      },
    },
    uni(),
  ],
})
