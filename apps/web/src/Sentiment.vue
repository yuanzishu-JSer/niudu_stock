<script setup lang="ts">
import {ref,onMounted} from 'vue'
import {api,member} from './api'
type Score={score:number|null,grade:string|null}
type Day={date:string,market:Score,short:Score|null,detail?:{limitUpCount:number,limitDownCount:number,maxBoard:number,consecutiveCount:number}|null,trend?:{netAdvance:number}}
const days=ref<Day[]>([]),error=ref(''),period=ref(20)
async function load(n:number){
  error.value='';period.value=n
  try{const rows=await api<Day[]>('sentiment/history?period='+n);if(period.value===n)days.value=rows.reverse()}
  catch(e){error.value=(e as Error).message}
}
onMounted(()=>load(20))
</script>
<template>
  <main class="wrap">
    <div class="page-title"><h1>市场情绪</h1><span class="live-badge">Tushare 日频</span></div>
    <p v-if="error||!days.length" class="data-status">{{error||'读取中…'}}</p>
    <section v-else class="panel summary">
      <div class="heading"><h2>情绪温度</h2><div class="switch"><button v-for="n in member?[20,250,750,1250]:[20]" :key="n" :class="{chosen:period===n}" @click="load(n)">近 {{n}} 日</button></div></div>
      <p class="data-status">全市场参照前 750 个交易日，短线参照前 250 日。历史不足或无法确认历史 ST 身份时显示 —。{{member?'':'登录可查看连板和长周期数据。'}}</p>
      <div style="overflow:auto"><table><thead><tr><th>交易日</th><th>全市场</th><th>短线</th><template v-if="member"><th>净上涨</th><th>涨停 / 跌停</th><th>连板家数</th><th>最高板</th></template></tr></thead>
        <tbody><tr v-for="d in days" :key="d.date"><td>{{d.date}}</td><td>{{d.market.score??'—'}} {{d.market.grade}}</td><td>{{d.short?.score??'—'}} {{d.short?.grade}}</td><template v-if="member"><td>{{d.trend?.netAdvance}}</td><td>{{d.detail?.limitUpCount??'—'}} / {{d.detail?.limitDownCount??'—'}}</td><td>{{d.detail?.consecutiveCount??'—'}}</td><td>{{d.detail?.maxBoard??'—'}}</td></template></tr></tbody>
      </table></div>
    </section>
  </main>
</template>
<style scoped>table{width:100%;text-align:right;border-collapse:collapse;white-space:nowrap}th,td{padding:12px;border-bottom:1px solid #e4ecf4}th:first-child,td:first-child{text-align:left}</style>
