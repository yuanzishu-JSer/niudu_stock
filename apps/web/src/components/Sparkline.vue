<script setup lang="ts">
import {computed} from 'vue'
const props = defineProps<{values:number[],id:string}>()
const line = computed(()=>{
  const min=Math.min(...props.values)
  return props.values.map((v,i)=>`${i*130/(props.values.length-1)},${43-(v-min)*39}`).join(' ')
})
</script>
<template>
  <svg viewBox="0 0 130 50" class="spark" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient :id="'fill'+id" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".19"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <polygon :points="`0,50 ${line} 130,50`" :fill="`url(#fill${id})`"/>
    <polyline :points="line" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
  </svg>
</template>
