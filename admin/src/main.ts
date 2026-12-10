import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import * as ElementPlusIcons from '@element-plus/icons-vue'
import 'element-plus/dist/index.css'
import App from './App.vue'
import { router } from './router'
import { setAuthTokenGetter, setUnauthorizedHandler } from './api/http'
import { useAdminStore } from './stores/admin'
import './styles/base.css'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(ElementPlus, { locale: zhCn })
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
