<script setup lang="ts">
import { ref } from 'vue'
import { CircleHelp, CalendarDays } from '@lucide/vue'
import { ElDialog } from 'element-plus'
import { date, member } from './api'
const help = ref(false)
const login=ref(false),signup=ref(false),email=ref(''),password=ref(''),error=ref(''),ready=ref(false)
fetch('/api/auth/get-session',{cache:'no-store'}).then(r=>r.json()).then(s=>{member.value=!!s?.user}).catch(()=>{}).finally(()=>ready.value=true)
async function submit(){
  error.value=''
  const path=member.value?'sign-out':signup.value?'sign-up/email':'sign-in/email'
  try{
    const result=await fetch('/api/auth/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(member.value?{}:{email:email.value,password:password.value,...signup.value?{name:email.value.split('@')[0]}:{}})})
    if(!result.ok)throw Error()
    location.reload()
  }catch{error.value='操作失败，请检查账号、密码或稍后重试';login.value=true}
}
</script>

<template>
  <header><div class="wrap header-in">
    <RouterLink to="/" class="brand" aria-label="观市首页">
      <svg viewBox="0 0 36 36" width="35" height="35" fill="none" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="#087f76"/>
        <path d="M8 24V19M15 24V14M22 24V18M29 24V10" stroke="white" stroke-width="3.2" stroke-linecap="round"/>
        <path d="m7 14 8-6 7 4 7-7" stroke="#83e6c9" stroke-width="2" stroke-linejoin="round"/>
      </svg>观市
    </RouterLink>
    <nav><RouterLink to="/" :class="{active:$route.path==='/'}">指数与市场表现</RouterLink><RouterLink to="/funds" :class="{active:$route.path==='/funds'}">资金观察</RouterLink><RouterLink to="/sentiment" :class="{active:$route.path==='/sentiment'}">市场情绪</RouterLink></nav>
    <button class="help" :disabled="!ready" @click="member?submit():login=true">{{member?'退出':'登录'}}</button>
    <div class="tools"><span v-if="$route.path==='/'" class="date"><CalendarDays :size="16"/>{{ date }}</span><button class="help" @click="help=true" aria-label="指标说明"><CircleHelp :size="18"/> <span>指标说明</span></button></div>
  </div></header>
  <RouterView v-if="ready"/>
  <ElDialog v-model="login" :title="signup?'创建账号':'登录观市'" width="min(380px,92vw)" align-center>
    <form class="auth-form" @submit.prevent="submit">
      <input required type="email" v-model.trim="email" placeholder="邮箱" autocomplete="email"/>
      <input required type="password" minlength="8" v-model="password" placeholder="密码（至少 8 位）" :autocomplete="signup?'new-password':'current-password'"/>
      <span role="alert" v-if="error">{{error}}</span><button>{{signup?'注册并登录':'登录'}}</button>
      <button type="button" @click="signup=!signup;error=''">{{signup?'已有账号，去登录':'没有账号？注册'}}</button>
    </form>
  </ElDialog>
  <ElDialog v-model="help" title="数据与指标说明" width="min(510px,92vw)" align-center>
    <div class="guide">
      <b>数据说明</b><p>Tushare 盘后数据，红涨绿跌。各模块显示实际数据日期。游客可查看近 20 个交易日，登录后可查看更长历史及详细分析。</p>
      <b>市场统计</b><p>沪深 A 股当日有效交易样本，含 ST 和新股。涨跌停按实际收盘封板统计，与涨跌幅达到 10% 的数量不同。</p>
      <b>规模与估值</b><p>总市值以万亿元计。PE 分位使用已采集的有效历史数据，缺失值显示为 —。卡片曲线为最近 20 个交易日收盘走势。</p>
      <b>距一年高点</b><p>（当前收盘点位 ÷ 近 250 个交易日最高收盘点位 − 1）× 100%。</p>
      <b>个股中位数与指数体感差</b><p>研究样本上市满 60 个交易日，剔除 ST。中证全指当日含分红收益率减去个股当日收益率中位数，得到体感差，单位为百分点。指数表现表采用价格指数。</p>
    </div>
  </ElDialog>
</template>
<style scoped>
.auth-form{display:grid;gap:14px}.auth-form input,.auth-form button{padding:12px;border:1px solid #dae3ed;border-radius:8px}.auth-form button:first-of-type{background:#087f76;color:white}
</style>
