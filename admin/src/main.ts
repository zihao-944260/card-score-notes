import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import * as ElementPlusIcons from '@element-plus/icons-vue'
import 'element-plus/dist/index.css'
// 暗色变量表：html.dark 时由 Element Plus 自己接管组件底色，base.css 只补 shell 与对齐项
import 'element-plus/theme-chalk/dark/css-vars.css'
import App from './App.vue'
import GlassButton from './components/GlassButton.vue'
import GlassInput from './components/GlassInput.vue'
import GlassSelect from './components/GlassSelect.vue'
import { router } from './router'
import { setAuthTokenGetter, setUnauthorizedHandler } from './api/http'
import { useAdminStore } from './stores/admin'
import { useThemeStore } from './stores/theme'
import './styles/base.css'

const app = createApp(App)
app.use(createPinia())
app.use(router)
// 主题在挂载前实例化：store 构造即给 <html> 打 dark 类，刷新时不会先闪一帧浅色背景
useThemeStore()
app.use(ElementPlus, { locale: zhCn })
app.component('GlassButton', GlassButton)
app.component('GlassInput', GlassInput)
app.component('GlassSelect', GlassSelect)
for (const [name, component] of Object.entries(ElementPlusIcons)) {
  app.component(name, component)
}

// 请求层与 store / router 的接线：避免 api 层反向 import 它们
const store = useAdminStore()
setAuthTokenGetter(() => store.token)
setUnauthorizedHandler(() => {
  store.clear()
  const current = router.currentRoute.value
  if (current.name !== 'login') {
    void router.replace({ path: '/login', query: { redirect: current.fullPath } })
  }
})

app.mount('#app')
