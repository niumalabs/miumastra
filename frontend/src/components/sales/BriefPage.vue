<script setup lang="ts" generic="K extends BriefSection">
import {computed,nextTick,onUnmounted,ref,shallowRef,watch} from 'vue'
import {salesApi,type Brief,type BriefSection,type Page} from '../../api/sales'
import PaginationBar from '../PaginationBar.vue'

const props=defineProps<{brief:Brief;section:K}>()
const rows=ref<HTMLElement>()
const current=shallowRef<Page<Brief[K][number]>>()
const busy=ref(false),error=ref('')
const total=computed(()=>current.value?.total??props.brief.totals?.[props.section]??props.brief[props.section].length)
const pages=computed(()=>current.value?.pages??Math.ceil(total.value/Math.max(1,props.brief[props.section].length)))
let request:AbortController|undefined
function reset(){
  request?.abort()
  current.value=undefined
  error.value=''
  busy.value=false
}
watch([()=>props.brief,()=>props.section],([brief,key],[before,previousKey])=>{
  const page=current.value?.page??1
  reset()
  if(page>1&&before.project.id===brief.project.id&&previousKey===key)void turn(page,false)
})
onUnmounted(reset)
async function turn(page:number,scroll=true){
  if(busy.value)return
  request=new AbortController()
  const {signal}=request
  busy.value=true
  error.value=''
  try{
    const result=await salesApi.briefPage(props.brief.project.id,props.section,page,signal)
    if(signal.aborted)return
    current.value=result
    await nextTick()
    if(scroll&&!signal.aborted&&rows.value&&rows.value.getBoundingClientRect().top<0)
      rows.value.scrollIntoView({block:'start'})
  }catch{
    if(!signal.aborted)error.value='读取失败，请重新翻页。'
  }finally{
    if(!signal.aborted)busy.value=false
  }
}
</script>
<template>
  <div ref="rows" :aria-busy="busy">
    <slot :items="current?.items??brief[section] as Brief[K][number][]" :total="total"/>
  </div>
  <p v-if="error" role="alert">{{error}}</p>
  <p v-if="!total" class="muted">暂无记录</p>
  <PaginationBar jump :total="total" :pages="pages" :page="current?.page??1" :disabled="busy" @change="turn"/>
</template>
<style scoped>
[aria-busy]{scroll-margin-top:20px}
.pagination-bar{margin-top:6px;gap:6px;font-size:12px}
.pagination-bar :deep(button){min-height:28px;height:auto;font-size:12px;padding:4px 9px}
</style>
