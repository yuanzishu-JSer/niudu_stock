<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowDownRight, ArrowUpRight, Activity, Layers, Wallet, ArrowLeftRight, RefreshCw, CircleHelp } from '@lucide/vue'
import FundsTrend from './components/FundsTrend.vue'
import FundsEtf from './components/FundsEtf.vue'
import { activity, financing, number, parseFundsData, type FundsData } from './domain/funds'
import { api,member } from './api'
import { tone } from './domain/market'
const data = ref<FundsData>({dates:[],activity:[],margin:[],updatedAt:'',etfRanking:{date:'',total:0,covered:0,rows:[]}}), end = ref(''), error = ref(''), loading = ref(true)
const turnover = computed(() => data.value.activity.filter(r => r.date <= end.value))
const current = computed(() => activity(turnover.value, turnover.value.length-1, 'all'))
const previous = computed(() => activity(turnover.value, turnover.value.length-2, 'all'))
const difference = computed(() => current.value.amount!=null && previous.value.amount!=null ? current.value.amount-previous.value.amount : null)
const differenceRatio = computed(() => difference.value!=null && previous.value.amount ? difference.value / previous.value.amount * 100 : null)
const margins = computed(() => data.value.margin.filter(r => r.date <= end.value))
const margin = computed(() => financing(margins.value.at(-1), 'all'))
const marginPrevious = computed(() => financing(margins.value.at(-2), 'all'))
const marginChange = computed(() => margin.value.balance!=null && marginPrevious.value.balance!=null ? margin.value.balance-marginPrevious.value.balance : null)
const five = computed(() => { const rows = margins.value.slice(-5).map(r=>financing(r,'all').net); return rows.length===5&&rows.every(n=>n!==null)?rows.reduce<number>((s,n)=>s+n!,0):null })
const formatSigned = (v: number|null) => `${v!=null&&v>0?'+':''}${number(v)}`
let period=member.value?60:20
async function history(n:number){
  const [overview,activity,margin]=await Promise.all([
    api<Pick<FundsData,'dates'|'updatedAt'>>('funds/overview?period='+n),
    api('funds/turnover?period='+n),api('funds/margin?period='+n)
  ])
  return {...overview,activity,margin}
}
async function expand(n:number){
  if(n<=period)return
  try{
    const next=await history(n)
    data.value=parseFundsData({...next,etfRanking:data.value.etfRanking})
    period=n
  }catch(e){error.value=(e as Error).message}
}
onMounted(async () => {
  try {
    const [series,etfRanking]=await Promise.all([history(period),api('funds/etf?limit=20')])
    data.value=parseFundsData({...series,etfRanking})
    end.value=data.value.dates.at(-1)!
  } catch (e) { error.value=e instanceof Error?e.message:'资金数据加载失败' }
  finally {loading.value=false}
})
</script>
<template>
  <main class="wrap funds-page">
    <div class="page-title"><h1>资金观察</h1><span v-if="!error" class="live-badge">Tushare 日频</span><div class="observation-date"><span>观察日期</span><select v-model="end" aria-label="观察日期"><option v-for="date in [...data.dates].reverse()" :key="date">{{ date }}</option></select></div></div>
    <p class="funds-subtitle">跟踪交易活跃度、融资变化与全市场 ETF 排行</p>
    <p v-if="loading" class="data-status"><RefreshCw :size="14"/>正在检查资金数据…</p>
    <div v-else-if="error" class="data-error" role="alert">{{ error }}</div>
    <template v-else>
      <p v-if="!member" class="data-status">游客可查看近 20 个交易日及规模前 10 只 ETF。登录解锁完整排行和历史分析。</p>
      <div class="funds-cards">
        <article class="panel fund-card"><div class="fund-card-title">沪深 A 股成交额<Activity :size="17"/></div><strong>{{ number(current.amount) }}<small>亿元</small></strong><div class="card-detail"><component :is="(difference??0)>=0?ArrowUpRight:ArrowDownRight" :size="14"/>较前日 {{ formatSigned(difference) }} 亿元</div><div class="card-bottom">变化 {{ formatSigned(differenceRatio) }}% · {{ turnover.at(-1)?.date??'—' }}</div></article>
        <article class="panel fund-card"><div class="fund-card-title">相对 20 日成交水平<Layers :size="17"/></div><strong>{{ number(current.relative) }}<small>倍</small></strong><div class="card-detail">{{ current.relative==null?'历史数据不足':`${current.relative>=1?'高于':'低于'}均值 ${number(Math.abs(current.relative-1)*100,1)}%` }}</div><div class="card-bottom">前 20 个交易日均值 · 不含当日</div></article>
        <article class="panel fund-card"><div class="fund-card-title">融资余额<Wallet :size="17"/></div><strong>{{ number(margin.balance) }}<small>亿元</small></strong><div class="card-detail" :class="tone(marginChange)">较前日 {{ formatSigned(marginChange) }} 亿元</div><div class="card-bottom">最新可用 · {{ margins.at(-1)?.date??'待更新' }}</div></article>
        <article class="panel fund-card"><div class="fund-card-title">融资净买入<ArrowLeftRight :size="17"/></div><strong :class="tone(margin.net)">{{ formatSigned(margin.net) }}<small>亿元</small></strong><div class="card-detail">近 5 日累计 <b :class="tone(five)">{{ formatSigned(five) }}</b> 亿元</div><div class="card-bottom">买入额 − 偿还额 · {{ margins.at(-1)?.date??'待更新' }}</div></article>
      </div>
      <div class="funds-trends"><FundsTrend v-for="kind in (['activity','margin'] as const)" :key="kind" :data="data" :kind="kind" :end="end" @period="expand"/></div>
      <FundsEtf :data="data"/>
      <section class="funds-method"><h3><CircleHelp :size="15"/>数据与口径</h3>
        <p>沪深两市成交额 = 上交所（主板 + 科创板）+ 深交所（主板 + 创业板）。交易所汇总缺失时，按沪深 A 股日线汇总。融资采用沪深交易所融资标的统计口径，可能包含基金。各模块按自身实际数据日期展示，融资与 ETF 数据通常晚于行情。</p>
        <p>来源 Tushare Pro · daily_info / daily / margin / fund_basic / fund_share / fund_nav · 采集更新 {{ data.updatedAt }}。ETF 规模由最新份额与当日单位净值估算。</p>
        <p>成交额、融资净买入与 ETF 规模含义不同，不合计为“市场净流入”。缺失值不补零。主力净流入与 ETF 成交额暂未接入。</p>
      </section>
    </template>
    <footer>观市 · 市场观察站　 /　 资金观察 · 日频复盘</footer>
  </main>
</template>
