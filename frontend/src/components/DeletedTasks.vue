<script setup lang="ts">
import {ref,watch,onUnmounted} from 'vue'
import {api} from '../api/client'
import {useWorkspace,statusLabels} from '../stores/workspace'
import {useRouter} from 'vue-router'
import {projectLink} from '../api/fieldwork'
import TaskDelegations from './fieldwork/TaskDelegations.vue'
import UiButton from './UiButton.vue'
const store=useWorkspace(),router=useRouter(),opened=ref('')
type Result=Awaited<ReturnType<typeof api.deletedTasks>>
const result=ref<Result>(),loading=ref(false),error=ref('')
let ticket=0
async function load(page=1){
  const id=++ticket
  loading.value=true
  error.value=''
  try{
    const data=await api.deletedTasks(page)
    if(id===ticket)result.value=data
  }catch{
    if(id===ticket)error.value='读取已删除任务失败'
  }finally{
    if(id===ticket)loading.value=false
  }
}
async function restore(task:Result['items'][number]){
  const saved=await store.write(()=>api.transition(task,'restore'),'已恢复任务 #'+task.number+'。')
  if(!saved)await load(result.value?.page)
}
watch(()=>store.generation,()=>load(result.value?.page),{immediate:true})
onUnmounted(()=>{ticket++})
</script>
<template>
  <section class="deleted-tasks" aria-label="已删除任务" :aria-busy="loading">
    <header><strong>已删除 · {{result?.total??'…'}}</strong>
      <template v-if="result && result.pages>1">
        <UiButton :disabled="loading||store.busy||result.page===1" @click="load(result.page-1)">上一页</UiButton>
        {{result.page}} / {{result.pages}}
        <UiButton :disabled="loading||store.busy||result.page===result.pages" @click="load(result.page+1)">下一页</UiButton>
      </template>
    </header>
    <p v-if="error" role="alert">{{error}} <UiButton @click="load(result?.page)">重试</UiButton></p>
    <div v-else class="deleted-list">
      <article v-for="task in result?.items" :key="task.id">
        <span>#{{task.number}} · {{statusLabels[task.status]}}</span>
        <b>{{task.title}}</b>
        <UiButton v-if="task.deliveryProject" class="view-result" :aria-expanded="opened===task.id"
          @click="opened=opened===task.id?'':task.id">{{opened===task.id?'收起成果':'查看成果'}}</UiButton>
        <UiButton :disabled="loading||store.busy||store.editing" :aria-label="'恢复任务 #'+task.number" @click="restore(task)">恢复</UiButton>
        <div v-if="task.deliveryProject&&opened===task.id" class="deleted-results">
          <TaskDelegations deleted :task-id="task.id" :project-id="task.deliveryProject" recent=""
            @open="id=>router.push(projectLink(task.deliveryProject||'',id))"/>
        </div>
      </article>
    </div>
  </section>
</template>
<style scoped>
.deleted-tasks{margin-bottom:14px;border:1px solid var(--line);border-radius:12px;background:var(--surface);padding:12px 16px;font-size:13px}
header,article{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
strong{margin-right:auto}
.deleted-list{max-height:52vh;overflow:auto;padding-right:4px}
.deleted-list:has(.deleted-results){max-height:none;overflow:visible}
.deleted-results{flex:0 0 100%;min-width:0;padding:2px 0 8px}
.view-result{color:var(--green);border-color:color-mix(in srgb,var(--green) 35%,var(--line))}
.view-result:hover,.view-result[aria-expanded=true]{background:color-mix(in srgb,var(--green) 12%,var(--surface))}
article{border-top:1px solid var(--line);padding-top:8px;margin-top:8px}
span{color:var(--muted)}
b{flex:1;min-width:6em;overflow-wrap:anywhere}
.ui-button{min-height:30px;font-size:12px;padding:4px 10px}
</style>
