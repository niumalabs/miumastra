<script setup lang="ts" generic="T">
import {computed,nextTick,ref,watch} from 'vue'
import PaginationBar from './PaginationBar.vue'

const props=withDefaults(defineProps<{
  rows:readonly T[]
  size?:number
  reset?:string|number
  disabled?:boolean
}>(),{size:10})
const page=defineModel<number>('page',{default:1})
const pages=computed(()=>Math.max(1,Math.ceil(props.rows.length/props.size)))
const items=computed(()=>props.rows.slice((page.value-1)*props.size,page.value*props.size))
const start=ref<HTMLElement>()
watch(()=>props.reset,()=>{page.value=1})
watch(pages,last=>{page.value=Math.min(page.value,last)},{immediate:true})

async function turn(value:number,fromEnd=false){
  if(props.disabled)return
  page.value=value
  await nextTick()
  if(fromEnd&&start.value){
    start.value.focus({preventScroll:true})
    start.value.scrollIntoView({block:'start'})
  }
}
</script>
<template>
  <div v-if="pages>1||$slots.tools" ref="start" tabindex="-1" class="rows-start">
    <slot name="tools"/>
    <PaginationBar jump :page="page" :pages="pages" :total="rows.length" :disabled="disabled" @change="turn"/>
  </div>
  <slot :items="items" :offset="(page-1)*size" />
  <div v-if="pages>1&&items.length>=8" class="rows-end">
    <PaginationBar :page="page" :pages="pages" :total="rows.length" :disabled="disabled" @change="turn($event,true)"/>
  </div>
</template>
<style scoped>
.rows-start,.rows-end{min-width:0;scroll-margin-block-start:12px;font-size:12px;font-variant-numeric:tabular-nums}
.rows-start{display:flex;align-items:center;flex-wrap:wrap;gap:10px 16px}
.rows-start :deep(.pagination-bar){flex:1 1 300px;min-width:0;border-top:none;padding-top:0}
.rows-start :slotted(.collection-search){flex:1 1 235px}
.rows-start:has(>label) :deep(.pagination-bar){flex-grow:0;margin-left:auto}
@media(max-width:740px){.rows-start:has(>label) :deep(.pagination-bar){flex-grow:1}}
.rows-start:focus-visible{outline:2px solid var(--focus);outline-offset:3px;border-radius:6px}
</style>
