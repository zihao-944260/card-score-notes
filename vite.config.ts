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
    {
      name: 'weixin-avoid-double-transpile',
      enforce: 'post',
      generateBundle(_, bundle) {
        if (process.env.UNI_PLATFORM !== 'mp-weixin' || process.env.NODE_ENV !== 'production')
          return
        const file = bundle['project.config.json']
        if (file?.type !== 'asset' || typeof file.source !== 'string') return
        // 微信工具再次转译压缩后的 Vue Map 迭代会导致 trigger 失效，页面不再更新。
        const project = JSON.parse(file.source)
        project.setting.es6 = false
        project.setting.enhance = false
        file.source = JSON.stringify(project, null, 2)
      },
    },
  ],
})
