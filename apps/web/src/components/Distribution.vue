<script setup lang="ts">
import { use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import { computed, ref } from 'vue'
const {distribution,breadth}=defineProps<{distribution:[string,number][],breadth:{total:number}}>()
use([BarChart,GridComponent,TooltipComponent,SVGRenderer])
const ratio=ref(false)
const option=computed(()=>({
  animationDuration:350,
  grid:{left:2,right:4,top:24,bottom:4,containLabel:true},
  tooltip:{trigger:'axis',confine:true,axisPointer:{type:'shadow'},
    formatter:(params:{dataIndex:number}[])=>{
      const [label,n] = distribution[params[0].dataIndex]
      return `${label}${label==='平盘'||label.includes('%')?'':'%'}　${n} 家（${(100*n/breadth.total).toFixed(2)}%）`
    }},
  xAxis:{type:'category',data:distribution.map(d=>d[0]),axisLine:{lineStyle:{color:'#e0e6eb'}},axisTick:{show:false},axisLabel:{color:'#687688',fontSize:11,margin:12,hideOverlap:true}},
  yAxis:{type:'value',splitNumber:3,axisLabel:{color:'#8894a3',fontSize:11,formatter:ratio.value?'{value}%':'{value}'},splitLine:{lineStyle:{type:'dashed',color:'#e7ecf0'}}},
  series:[{type:'bar',barMaxWidth:35,barWidth:'58%',itemStyle:{borderRadius:[4,4,0,0]},
    label:{show:true,position:'top',fontSize:11,color:'#4c596a',formatter:({value}:{value:number})=>ratio.value?`${value}%`:value},
    data:distribution.map(([,n],i)=>({value:ratio.value?+(100*n/breadth.total).toFixed(1):n,itemStyle:{color:i<6?'#23a47a':i>6?'#ef6268':'#b8c2cf'}}))}]
}))
</script>
<template>
  <section class="panel distribution">
    <div class="heading"><h2>涨跌幅分布</h2><div class="switch"><button :class="{chosen:!ratio}" @click="ratio=false">家数</button><button :class="{chosen:ratio}" @click="ratio=true">占比</button></div></div>
    <VChart class="chart" :option="option" autoresize aria-label="沪深A股涨跌幅分布，横轴单位为百分比"/>
  </section>
</template>
