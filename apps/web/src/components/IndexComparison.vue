<script setup lang="ts">
import { computed, ref } from "vue";
import { use } from "echarts/core";
import { LineChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import VChart from "vue-echarts";
import type {Comparison} from '../api'
const {data}=defineProps<{data:Comparison}>()
const {indices}=data
const ranges=[1,3,5]
import { signed } from "../domain/market";

use([LineChart, GridComponent, TooltipComponent, SVGRenderer]);
const groups = [
  {
    name: "大盘与宽基",
    codes: ["000016", "000300", "000510", "000001", "000985", "399001"]
  },
  { name: "中小盘", codes: ["000905", "000852", "932000", "899050"] },
  { name: "成长板块", codes: ["399006", "000688"] },
  { name: "风格与跨境", codes: ["000922", "HSI", "HSTECH", "SPX", "NDX"] }
].map((g) => ({
  name: g.name,
  items: indices.filter(q=>g.codes.includes(q.code))
})).filter(g=>g.items.length);
const years = ref(1);
const palette = [
  "#ad761a",
  "#205ea9",
  "#078078",
  "#7254b7",
  "#db3928",
  "#cc4980"
];
const selected = ref(
  new Map(
    indices.slice(0,4).map(({code}, i) => [
      code,
      palette[i]
    ])
  )
);
function toggle(code: string) {
  const active = selected.value;
  if (active.has(code)) {
    if (active.size > 1) active.delete(code);
    return;
  }
  const unused = palette.find((color) => ![...active.values()].includes(color));
  if (unused) active.set(code, unused);
}
const option = computed(() => {
  const lines = [...selected.value].map(([code, color]) => {
    const q = indices.find((item) => item.code === code)!;
    const levels=q.levels.slice(-250*years.value),base=levels.find(v=>v!==null)
    return {name:q.name,color,labels:data.dates.slice(-levels.length).map(d=>d.replace(/(....)(..)(..)/,'$1-$2-$3')),values:levels.map(v=>v&&base?v/base*100:null)};
  });
  return {
    animation: false,
    grid: { top: 14, left: 46, right: 30, bottom: 32 },
    tooltip: {
      trigger: "axis",
      confine: true,
      order: "valueDesc",
      valueFormatter: (v: number|null) => v==null?'—':`${v.toFixed(2)}（${signed(v - 100)}）`
    },
    xAxis: {
      type: "category",
      data: lines[0].labels,
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "#dce5ef" } },
      axisLabel: {
        color: "#7487a1",
        hideOverlap: true,
        showMaxLabel: true,
        formatter: (label: string) => label.slice(0, 7)
      }
    },
    yAxis: {
      type: "value",
      scale: true,
      splitNumber: 5,
      axisLabel: { color: "#7487a1" },
      splitLine: { lineStyle: { color: "#e4ecf4" } }
    },
    series: lines.map((line) => ({
      type: "line",
      name: line.name,
      data: line.values,
      showSymbol: false,
      lineStyle: { width: 1.8 },
      itemStyle: { color: line.color }
    }))
  };
});
</script>

<template>
  <section id="comparison" class="panel comparison">
    <div class="toolbar">
      <h2>多指数叠加对比</h2>
      <div class="switch" role="group" aria-label="对比周期">
        <button
          v-for="n in ranges"
          :key="n"
          :aria-pressed="years === n"
          :class="{ chosen: years === n }"
          @click="years = n"
        >
          近{{ n }}年
        </button>
      </div>
    </div>
    <small>首个有效收盘 = 100 · 最多 {{ years*250 }} 个交易日</small>
    <VChart
      class="trend"
      :option="option"
      :update-options="{ notMerge: true }"
      autoresize
      aria-label="多指数归一化走势"
    />
    <div v-for="g in groups" :key="g.name" class="choice-row">
      <small>{{ g.name }}</small>
      <div class="choices">
        <button
          v-for="q in g.items"
          :key="q.code"
          :aria-pressed="selected.has(q.code)"
          :disabled="
            selected.has(q.code)
              ? selected.size === 1
              : selected.size === palette.length
          "
          @click="toggle(q.code)"
        >
          <i :style="{ backgroundColor: selected.get(q.code) }" />{{ q.name }}
        </button>
      </div>
    </div>
    <small
      >已选 {{ selected.size }}/{{ palette.length }} ·
      价格指数，缺失交易日不填补。</small
    >
  </section>
</template>

<style scoped>
.comparison {
  margin-bottom: 16px;
  padding: 16px 22px;
}
.toolbar,
.choices,
.choices button,
h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.toolbar {
  justify-content: space-between;
  margin-bottom: 4px;
}
.trend {
  height: clamp(275px, 25vw, 360px);
  width: 100%;
  margin: 10px 0 20px;
}
.choice-row {
  display: grid;
  grid-template-columns: 78px 1fr;
  margin-bottom: 14px;
}
.choice-row small {
  line-height: 30px;
}
.choices button {
  color: #435e7e;
  font-size: 13px;
  padding: 5px 12px;
  border-radius: 7px;
  border: 1px solid #dce5ef;
}
.choices button[aria-pressed="true"] {
  font-weight: 600;
  color: #163f6d;
  background: #eaf2fc;
  border-color: #bfdbfa;
}
.choices button:hover:not(:disabled) {
  border-color: #74a1cf;
}
.choices button:disabled {
  cursor: default;
}
.choices button:disabled[aria-pressed="false"] {
  opacity: 0.55;
}
.choices i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #cbd6e4;
}
@media (max-width: 650px) {
  .comparison {
    padding: 14px 12px;
  }
  .choice-row {
    grid-template-columns: 68px 1fr;
  }
  .choices button {
    padding: 4px 7px;
    font-size: 12px;
  }
  .toolbar {
    margin-bottom: 10px;
  }
  .choices {
    gap: 6px;
  }
}
</style>
