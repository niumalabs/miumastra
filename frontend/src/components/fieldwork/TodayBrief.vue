<script setup lang="ts">
import {ref,watch} from 'vue'
import {useWorkspace} from '../../stores/workspace'
import {field,type Digest,errorMessage} from '../../api/fieldwork'
import Icon from '../WorkspaceIcon.vue'
import UiButton from '../UiButton.vue'
defineProps<{disabled:boolean}>()
const emit=defineEmits<{apply:[wins:string[],risks:string[],next:string[]]}>()
const store=useWorkspace(),brief=ref<Digest&{progress:string[];next:string[]}>(),error=ref(''),refresh=ref(0)
watch(()=>[store.generation,store.minute.slice(0,10),refresh.value],async(_,__,dispose)=>{
 let stale=false
 dispose(()=>{stale=true})
 error.value=''
 try{
   const next=await field<typeof brief.value>('overview',{scope:'review'})
   if(!stale)brief.value=next
 }catch(e){if(!stale)error.value=errorMessage(e)}
},{immediate:true})
function append(){
 const r=brief.value
 if(!r)return
 const incomplete=r.pending.map(t=>'未完成 · '+t)
 const next=[...r.next.map(t=>'明日安排 · '+t),...r.suggestions.filter(s=>s.tag!=='会前准备'&&!r.pending.includes(s.title)).map(s=>s.tag+' · '+s.title)]
 emit('apply',[...r.done.map(t=>'已完成 · '+t),...r.progress],incomplete,next.slice(0,8))
}
</script>
<template>
 <div class="review-brief">
  <p role="alert" v-if="error">{{error}} <UiButton @click="refresh++">重试</UiButton></p>
  <template v-else-if="brief">
   <span><Icon name="bolt"/> 今日进展 {{brief.progress.length}} · 未完成 {{brief.pending.length}} · 明日安排 {{brief.next.length}}</span>
   <UiButton :disabled="disabled" @click="append">整理到复盘</UiButton>
  </template>
 </div>
</template>
<style scoped>
.review-brief,.review-brief span{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
.review-brief{font-size:13px;color:var(--muted);border-bottom:1px solid var(--line);padding-bottom:12px}
.review-brief svg{width:16px;height:16px;color:var(--accent)}
</style>
