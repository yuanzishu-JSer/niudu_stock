<script setup lang="ts">
import { computed, ref } from 'vue'
import { use } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import { activity, financing, number, type FundsData } from '../domain/funds'
use([BarChart, LineChart, GridComponent, TooltipComponent, LegendComponent, SVGRenderer])
const props = defineProps<{ data: FundsData; kind: 'activity' | 'margin'; end: string }>()
import {member} from '../api'
const days = ref(member.value?60:20)
const emit=defineEmits<{period:[days:number]}>()
const visible = computed(() => (props.kind === 'activity' ? props.data.activity : props.data.margin).filter(d => d.date <= props.end))
const totals = computed(() => [5,20].map(n => {
  const values = props.data.margin.filter(r => r.date <= props.end).slice(-n).map(r => financing(r, 'all').net)
  return values.length === n && values.every(v => v !== null) ? values.reduce<number>((s,v) => s + v!,0) : null
}))
const option = computed(() => {
  const rows = visible.value.slice(-days.value)
  const margin = rows.map(r => financing(props.data.margin.find(d => d.date === r.date), 'all'))
  const turnover = rows.map(r => activity(props.data.activity, props.data.activity.findIndex(d => d.date === r.date), 'all'))
  return {
    animation: false, color: ['#93b7c5', '#087f76'],
    tooltip: { trigger: 'axis', confine: true, formatter: (params: {dataIndex:number}[]) => {
      const index=params[0]?.dataIndex
      if(index===undefined) return ''
      const details=props.kind==='activity'
        ? [['成交额',turnover[index].amount],['前20日均值',turnover[index].average]] as const
        : [['融资余额',margin[index].balance],['融资净买入',margin[index].net],['融资买入额',margin[index].buy],['融资偿还额',margin[index].repay]] as const
      const lines = details.map(([label,value])=>`${label}　${number(value)} 亿元`)
      if (props.kind === 'activity') {
        const {amount,relative} = turnover[index]
        const prior = activity(props.data.activity, visible.value.length - rows.length + index - 1, 'all').amount
        lines.push(`较前日　${amount == null || prior == null ? '—' : number(amount-prior)+' 亿元'}`, `相对成交水平　${relative == null ? '—' : number(relative)+' 倍'}`)
      }
      return [rows[index].date,...lines].join('<br/>')
    } },
    legend: { bottom: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 7, textStyle: { color: '#65748a', fontSize: 11 } },
    grid: { top: 24, bottom: 55, left: 58, right: props.kind === 'margin' ? 48 : 22 },
    xAxis: { type: 'category', data: rows.map(r => r.date), axisLabel: { color: '#8793a3', formatter: (v: string) => v.slice(5), hideOverlap: true }, axisTick: { show: false }, axisLine: { lineStyle: { color: '#e1e7ed' } } },
    yAxis: [{ type: 'value', scale: props.kind === 'margin', name: '亿元', nameTextStyle: { color: '#8793a3' }, axisLabel: { color: '#8793a3', fontSize: 10 }, splitLine: { lineStyle: { color: '#edf1f5', type: 'dashed' } } }, ...(props.kind === 'margin' ? [{ type: 'value', name: '亿元', axisLabel: { color: '#8793a3', fontSize: 10 }, splitLine: { show: false } }] : [])],
    series: props.kind === 'activity' ? [
      { name: '成交额', type: 'bar', barMaxWidth: 12, data: turnover.map(r => r.amount), itemStyle: { borderRadius: [2, 2, 0, 0] } },
      { name: '前20日均值', type: 'line', symbol: 'none', data: turnover.map(r => r.average), lineStyle: { width: 2 } },
    ] : [
      { name: '融资余额', type: 'line', symbol: 'none', data: margin.map(r => r.balance), itemStyle: { color: '#087f76' }, lineStyle: { width: 2 } },
      { name: '融资净买入', type: 'bar', yAxisIndex: 1, barMaxWidth: 10, data: margin.map(r => ({ value: r.net, itemStyle: { color: r.net == null ? '#aaa' : r.net >= 0 ? '#e56a70' : '#40aa89' } })) },
    ],
  }
})
</script>
<template>
  <section class="panel funds-trend">
    <div class="heading"><h2>{{ kind === 'activity' ? '成交活跃度' : '融资资金' }}</h2></div>
    <div class="trend-meta"><span>{{ kind === 'activity' ? '沪深 A 股成交额 · 不含基金与债券' : '沪深交易所融资标的口径 · 包含基金等标的' }}</span><span>截至 {{ visible.at(-1)?.date ?? '—' }}</span></div>
    <VChart v-if="visible.length" class="funds-chart" :option="option" :update-options="{notMerge:true}" autoresize :aria-label="kind==='activity'?'成交额与前20日均值':'融资余额与每日净买入'"/>
    <p v-else class="empty">该日期暂无数据</p>
    <div class="trend-period switch"><button v-for="n in member?[20,60,250]:[20]" :key="n" :class="{chosen:days===n}" @click="days=n;emit('period',n)">近{{ n }}日</button></div>
    <p v-if="kind==='margin'" class="totals">累计净买入 · 近5日 {{ number(totals[0]) }} 亿元 · 近20日 {{ number(totals[1]) }} 亿元</p>
    <p v-else class="totals">均值采用观察日前 20 个交易日的成交额</p>
  </section>
</template>
<style scoped>
.totals{margin:10px 12px 0;text-align:center;font-size:12px;color:var(--secondary)}
</style>
