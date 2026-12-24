<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElTable, ElTableColumn, ElTooltip } from 'element-plus'
import { CircleHelp } from '@lucide/vue'
import { number, rankEtfs, parseFundsData, type EtfSort, type FundsData } from '../domain/funds'
import { signed, tone } from '../domain/market'
import {api,member} from '../api'

const props = defineProps<{ data: FundsData }>()
const sort = ref<EtfSort>('scale')
const sorts: { key: EtfSort | null; label: string; reason?: string }[] = [
  { key: 'scale', label: '按规模' },
  { key: 'change', label: '按涨跌' },
  { key: null, label: '按净额', reason: '主力净流入暂不可得' },
  { key: null, label: '按成交', reason: '成交额暂不可得' },
  { key: null, label: '净流出最多', reason: '主力净流入暂不可得' },
]
const ranking=ref(props.data.etfRanking),busy=ref(false),error=ref('')
const rows = computed(() => rankEtfs(ranking.value.rows, sort.value, 20))
async function choose(key:EtfSort|null){
  if(!key||busy.value||key===sort.value)return
  busy.value=true;error.value=''
  try{
    if(member.value){
      const etfRanking=await api('funds/etf?limit=20&sort='+key)
      ranking.value=parseFundsData({...props.data,etfRanking}).etfRanking
    }
    sort.value=key
  }catch(e){error.value=(e as Error).message}
  finally{busy.value=false}
}
</script>

<template>
  <section class="panel funds-etf">
    <div class="etf-head">
      <div class="etf-title">
        <h2>资金进出排行</h2>
        <p class="etf-sub">{{member?'前 20 只 · 全市场':'规模前 10 只内排序'}} · 数据日期 {{ ranking.date }}</p>
        <p v-if="busy||error" role="status">{{error||'加载排行中…'}}</p>
      </div>
      <div class="tabs etf-sorts" role="group" aria-label="排行排序">
        <ElTooltip v-for="option in sorts" :key="option.label" :content="option.reason || ''" :disabled="!option.reason" placement="top">
          <span class="etf-sort-wrap" :tabindex="option.reason ? 0 : undefined" :title="option.reason" :aria-label="option.reason">
            <button type="button" class="etf-sort" :class="{ selected: sort === option.key }" :disabled="!!option.reason" :aria-pressed="sort === option.key" @click="choose(option.key)">{{ option.label }}</button>
          </span>
        </ElTooltip>
      </div>
    </div>
    <ElTable :data="rows" row-key="code" empty-text="暂无排行数据" scrollbar-always-on class="etf-ranking-table">
      <ElTableColumn label="基金" fixed min-width="250">
        <template #default="{ row }"><b class="etf-name">{{ row.name }}</b><small class="fund-code">{{ row.code }}</small></template>
      </ElTableColumn>
      <ElTableColumn label="类型" min-width="112">
        <template #default="{ row }"><span class="etf-type">{{ row.type }}</span></template>
      </ElTableColumn>
      <ElTableColumn label="最新净值" align="right" min-width="104">
        <template #default="{ row }">{{ number(row.nav, 3) }}</template>
      </ElTableColumn>
      <ElTableColumn label="净值涨跌" align="right" min-width="104">
        <template #default="{ row }"><span :class="tone(row.navChangePct)">{{ signed(row.navChangePct) }}</span></template>
      </ElTableColumn>
      <ElTableColumn label="主力净流入" align="right" min-width="126">
        <template #default><span class="etf-empty">—</span></template>
      </ElTableColumn>
      <ElTableColumn label="成交额" align="right" min-width="112">
        <template #default><span class="etf-empty">—</span></template>
      </ElTableColumn>
      <ElTableColumn label="规模（亿）" align="right" min-width="128">
        <template #default="{ row }"><b>{{ number(row.scale, 2) }}</b></template>
      </ElTableColumn>
    </ElTable>
    <div class="footnote etf-note"><CircleHelp :size="15"/><span>全市场场内 ETF 共 {{ ranking.total }} 只，{{ ranking.covered }} 只可计算规模。规模 = 当日份额 × 当日单位净值（估算，亿元）。主力净流入、成交额暂未接入，保留为空且不参与排序。</span></div>
  </section>
</template>
