<script setup lang="ts">
import { computed } from 'vue'
import { ElTable,ElTableColumn } from 'element-plus'
import type { IndexQuote } from '../api'
const {indices}=defineProps<{indices:IndexQuote[]}>()
import { formatMarketCap,periods,signed,tone } from '../domain/market'
const indexPeriods = periods.filter(period => period !== '近250日')
const rows=computed(()=>indices.filter(q=>q.group==='A股').map(q=>({
  ...q,drawdown:q.high?(q.close/q.high-1)*100:null,
})))
</script>
<template>
  <section class="panel table-panel" id="indices">
    <div class="heading">
      <h2>指数表现</h2>
      <div class="tabs"><button type="button" class="selected" disabled>A股</button></div>
    </div>
    <ElTable :data="rows" row-key="code" scrollbar-always-on>
      <ElTableColumn prop="name" label="指数名称" fixed min-width="164"><template #default="{row}"><b>{{ row.name }}</b> <small>{{ row.code }}</small></template></ElTableColumn>
      <ElTableColumn prop="close" label="最新点位" sortable align="right" min-width="111"><template #default="{row}">{{ row.close.toFixed(2) }}</template></ElTableColumn>
      <ElTableColumn prop="marketCap" label="总市值（万亿元）" sortable align="right" min-width="164"><template #default="{row}">{{ formatMarketCap(row.marketCap) }}</template></ElTableColumn>
      <ElTableColumn prop="pe" label="PE-TTM" sortable align="right" min-width="100"><template #default="{row}">{{ row.pe?.toFixed(2)??'—' }}</template></ElTableColumn>
      <ElTableColumn v-for="(p,i) in indexPeriods" :key="p" :label="p" :prop="`returns.${i}`" :min-width="i===4?110:96" sortable align="right">
        <template #default="{row}"><span :class="[tone(row.returns[i]),{today:i===0}]">{{ signed(row.returns[i]) }}</span></template>
      </ElTableColumn>
      <ElTableColumn label="距一年高点" prop="drawdown" min-width="126" sortable align="right"><template #default="{row}"><span class="muted">{{ signed(row.drawdown) }}</span></template></ElTableColumn>
    </ElTable>
  </section>
</template>
