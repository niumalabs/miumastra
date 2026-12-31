<script setup lang="ts">
import {nextTick,ref,watch} from 'vue'
import {useContext} from './useContext'
import EmployeeResult from './EmployeeResult.vue'
import {useProgress,externalPending,stateName} from './execution'
import WorkspaceIcon from '../WorkspaceIcon.vue'

const props=defineProps<{taskId:string;projectId:string;recent:string;deleted?:boolean}>()
const emit=defineEmits<{open:[id:string]}>()
const expanded=ref(false),orders=ref<HTMLElement>()
const {data,error,reload}=useContext('task',()=>({projectId:props.projectId,taskId:props.taskId,deleted:props.deleted}))
watch(data,async next=>{
  if(!next)return
  if(next.assignments.slice(2).some(r=>r.delivery||r.id===props.recent))expanded.value=true
  if(!props.recent)return
  await nextTick()
  orders.value?.querySelector('[data-recent]')?.scrollIntoView({block:'center'})
},{once:true})
useProgress(()=>error.value?undefined:data.value?.assignments.map(r=>({
  execution:r.execution,external:r.execution==='remote'||externalPending(r.mode,r.phase)
})),reload)
</script>
<template>
  <p v-if="error" role="alert">协作进度未加载 <button type="button" @click="reload">重试</button></p>
  <p v-else-if="deleted&&!data" role="status">正在读取成果…</p>
  <p v-else-if="deleted&&!data?.assignments.length" role="status">成果已变化，请刷新任务列表。</p>
  <div v-else-if="data?.assignments.length" ref="orders" class="task-delegations" role="group" aria-label="关联协作单">
    <div v-for="r in data.assignments.slice(0,expanded?undefined:2)" :key="r.id" class="linked" :data-recent="recent===r.id?true:undefined">
      <button type="button" class="order" :data-phase="r.phase" :data-busy="r.execution" @click="emit('open',r.id)">
        <WorkspaceIcon :name="r.agent?'robot':'person'"/>
        <span><strong>{{r.recipient}}</strong><small>{{r.agent&&r.channel?r.channel+' · ':''}}{{r.title}}</small></span>
        <span class="state">{{stateName(r)}}<small>{{r.agent?'查看协作单':r.due+' 前交付'}}</small></span>
        <span aria-hidden="true">›</span>
      </button>
      <EmployeeResult v-if="r.delivery||r.agent&&(r.execution||r.mode==='mcp')" :item="r" :version="r.version" :channel="r.channel" compact/>
    </div>
    <button v-if="data.assignments.length>2" type="button" :aria-expanded="expanded" @click="expanded=!expanded">
      {{expanded?'收起协作单':'全部协作单 · '+data.assignments.length}}
    </button>
  </div>
</template>
<style scoped>
.task-delegations{display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}
button{background:none;border:0;padding:5px 0;color:var(--accent);cursor:pointer;text-align:left;font-size:12px}
.linked{min-width:0}
.order{width:100%;display:grid;grid-template-columns:18px minmax(0,1fr) auto 8px;align-items:center;gap:9px;padding:9px 11px;
  background:color-mix(in srgb,var(--accent) 6%,var(--surface));border:1px solid var(--line);border-radius:9px;line-height:1.45}
.order[data-busy=offline] .state,.order[data-busy=failed] .state,.order[data-busy=interrupted] .state{color:var(--amber)}
.linked:has(.employee-result) .order{border-radius:9px 9px 0 0}
.order:hover{border-color:var(--accent);background:var(--active)}
button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
svg{width:17px;height:17px}
strong,small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
strong{color:var(--text);font-size:13px}
small{font-size:11px;color:var(--muted)}
.order>span{min-width:0}
.state{text-align:right}
[data-phase=approved] .state{color:var(--green)}
[data-phase=rework] .state,[data-phase=submitted] .state{color:var(--amber)}
</style>
