<script setup lang="ts">
import { ElTooltip } from 'element-plus'
import { ArrowDownRight, ArrowUpRight, CircleHelp } from '@lucide/vue'
import { ref,onMounted } from 'vue'
import { api,date,member,type Overview,type Comparison } from './api'
import { formatMarketCap,signed,tone } from './domain/market'
import Sparkline from './components/Sparkline.vue'
import Distribution from './components/Distribution.vue'
import IndexTable from './components/IndexTable.vue'
import IndexComparison from './components/IndexComparison.vue'
const overview=ref<Overview>(),comparison=ref<Comparison>(),error=ref(''),chartError=ref('')
date.value=''
onMounted(async()=>{
  try{
    overview.value=await api<Overview>('market/overview')
    date.value=overview.value.date.replace(/(....)(..)(..)/,'$1-$2-$3')
  }catch(e){error.value=(e as Error).message;return}
  if(member.value)try{comparison.value=await api<Comparison>('market/comparison')}catch(e){chartError.value=(e as Error).message}
})
function counts(b:Overview['breadth']){return [['上涨',b.up,'up'],['平盘',b.flat,'flat'],['下跌',b.down,'down']] as const}
</script>
<template>
  <main class="wrap" id="overview">
    <div class="page-title"><h1>指数与市场表现</h1><span v-if="overview" class="live-badge">Tushare 日频</span></div>
    <p v-if="!overview" class="data-status">{{error||'正在读取市场数据…'}}</p>
    <template v-for="{breadth:b,indices,distribution,earnings} in overview?[overview]:[]" :key="date">
    <div class="quotes">
      <article class="panel quote" v-for="q in indices.slice(0,4)" :key="q.code">
        <div class="quote-title">{{ q.name }} <small>{{ q.code }}</small></div>
        <div class="quote-price">
        <strong>{{ q.close.toFixed(2) }}</strong>
        <div :class="['change',tone(q.returns[0])]">
          <component :is="q.returns[0]>0?ArrowUpRight:ArrowDownRight" :size="16" :stroke-width="2.6"/>{{ signed(q.returns[0]) }}
          <Sparkline v-if="q.path.length>1" :values="q.path" :id="q.code"/>
        </div>
        </div>
        <div class="quote-values">
          <div>总市值<b>{{ formatMarketCap(q.marketCap,'万亿') }}</b></div>
          <div>PE-TTM<b>{{ q.pe?.toFixed(2)??'—' }}</b></div>
          <div>PE分位<b>{{ q.pePercentile==null?'—':q.pePercentile.toFixed(0)+'%' }}</b></div>
        </div>
      </article>
    </div>
    <div class="overview-grid">
      <section class="panel summary">
        <div class="heading"><h2>市场涨跌</h2><small>沪深 A 股 · {{ b.total.toLocaleString() }} 家</small></div>
        <div class="counts"><div v-for="[name,n,color] in counts(b)" :key="name"><span>{{ name }}</span><strong :class="color">{{ n.toLocaleString() }}</strong></div></div>
        <div class="strip"><i v-for="[name,n,color] in counts(b)" :key="name" :class="color" :style="{flex:n}" :title="`${name} ${(n/b.total*100).toFixed(2)}%`"/></div>
        <div class="limits"><span>涨停 <b class="up">{{ b.limitUp }}</b></span><span>上涨占比 {{ (b.up/b.total*100).toFixed(1) }}%</span><span>跌停 <b class="down">{{ b.limitDown }}</b></span></div>
        <div class="metrics">
          <div>个股中位数 <b :class="tone(earnings[0].median)">{{ signed(earnings[0].median) }}</b></div>
          <div><ElTooltip content="中证全指含分红收益率 − 研究样本个股收益中位数" placement="top"><span>指数体感差 <CircleHelp :size="13"/></span></ElTooltip><b>{{ signed(earnings[0].gap,'') }} <small>个百分点</small></b></div>
        </div>
      </section>
      <Distribution :distribution="distribution" :breadth="b"/>
    </div>
    <IndexTable :indices="indices"/>
    <IndexComparison v-if="comparison" :data="comparison"/>
    <p v-else class="data-status">{{member?chartError||'加载历史走势…':'登录后可查看多指数叠加对比'}}</p>
    <footer>观市 · 市场观察站　 /　 Tushare · {{date}}</footer>
    </template>
  </main>
</template>
