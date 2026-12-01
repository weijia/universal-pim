// 可选云后端必须在应用启动前静态进入依赖图：App.vue 挂载时就会 initStorage()
// 去连后端。zen-fs-config 的核心只能用运行时 import(pkg) 加载可选后端，打包器
// 解析不了，所以引入它提供的子路径入口（入口里就是一句字面量 import）。
// 四个后端都挂上：少挂一个，用户在设置里选到那个后端就会报
// "Backend package "zen-fs-xxx" is not available"（后端本体是懒加载 chunk，
// 没用到就不会下载）。
import 'zen-fs-config/backends/gitee'
import 'zen-fs-config/backends/webdav'
import 'zen-fs-config/backends/remotestorage'
import 'zen-fs-config/backends/github'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router.js'
import './style.css'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')
