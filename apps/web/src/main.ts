import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import 'element-plus/theme-chalk/base.css'
import 'element-plus/theme-chalk/el-table.css'
import 'element-plus/theme-chalk/el-table-column.css'
import 'element-plus/theme-chalk/el-scrollbar.css'
import 'element-plus/theme-chalk/el-popper.css'
import 'element-plus/theme-chalk/el-tooltip.css'
import 'element-plus/theme-chalk/el-dialog.css'
import 'element-plus/theme-chalk/el-overlay.css'
import './style.css'
import App from './App.vue'
import Dashboard from './Dashboard.vue'
import Funds from './Funds.vue'

const router = createRouter({
  history:createWebHashHistory(),
  routes:[{path:'/',component:Dashboard},{path:'/funds',component:Funds},{path:'/sentiment',component:()=>import('./Sentiment.vue')}],
  scrollBehavior(to) {
    return to.hash ? {el:to.hash,top:86,behavior:'smooth'} : {top:0}
  },
})
createApp(App).use(router).mount('#app')
