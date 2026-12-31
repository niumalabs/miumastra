<script setup lang="ts">
import {computed,ref} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {enableOffline,resolveEdit,syncState as sync} from '../api/offline'
import type {Task} from '../api/types'
import {comparedFields,type Edit} from '../api/offline-edits'
import UiButton from './UiButton.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
defineProps<{compact?:boolean}>()
const store=useWorkspace(),busy=ref(false),error=ref(''),expanded=ref(false)
const summary=computed(()=>sync.message||(sync.syncing?'正在同步':sync.conflicts.length?sync.conflicts.length+' 项需要核对':
  sync.offline?'离线编辑':sync.pending?'等待同步':'已与工作台同步'))
async function run(fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;error.value=''
  try{await fn();await store.refresh(true,true)}
  catch(e){error.value=e instanceof Error?e.message:'操作未完成，请重试'}
  finally{busy.value=false}
}
function toggle(){
  if(!store.data||!confirm(sync.enabled?'关闭离线编辑并清除此浏览器的工作区副本？':'此浏览器将保留任务、项目、汇报等工作区数据，断网后可直接查看。请仅在本人的可信设备开启。'))return
  void run(()=>enableOffline(!sync.enabled,store.data!))
}
function resolve(id:string,mode:'local'|'remote',remote?:Task){
  const message=remote?'采用另一端的冲突内容，后续修改会单独核对。确定继续？':'另一端已删除任务。放弃此任务的所有待同步修改？'
  if(!confirm(mode==='local'?'将本次修改的字段应用到所展示的最新版本？':message))return
  void run(()=>resolveEdit(id,mode,remote))
}
function comparison(edit:Edit,remote?:Task){
  const patch=edit.body.patch??{}
  return comparedFields(patch).filter(key=>Object.hasOwn(patch,key)||JSON.stringify(edit.base?.[key])!==JSON.stringify(remote?.[key]))
}
const fields:Record<string,string>={startDate:'开始日',startTime:'开始时间',repeat:'重复',reminders:'提醒',title:'标题',notes:'备注',status:'状态',dueDate:'截止日',dueTime:'截止时间',steps:'子任务',projectId:'项目',listId:'清单',priority:'优先级',tags:'标签'}
const text=(v:unknown)=>typeof v==='object'&&v?JSON.stringify(v):String(v??'无')
</script>
<template>
  <section class="offline-panel" :class="{compact}">
    <div class="offline-line">
      <strong role="status"><WorkspaceIcon name="cloud"/>{{ compact?summary:'断网编辑与自动同步' }}</strong>
      <span v-if="sync.pending">待同步 {{ sync.pending }} 项</span>
      <div class="actions">
        <UiButton v-if="sync.conflicts.length" :disabled="busy" :aria-expanded="expanded" @click="expanded=!expanded">{{ expanded?'收起':'处理冲突' }}</UiButton>
        <UiButton v-if="sync.enabled" :disabled="busy||store.editing||store.busy" @click="run(async()=>{})">立即同步</UiButton>
        <UiButton v-if="!compact" :disabled="busy||!!sync.pending||sync.offline" @click="toggle">{{ sync.enabled?'关闭并清除':'在此设备开启' }}</UiButton>
      </div>
    </div>
    <p v-if="!compact">{{ sync.enabled?summary+'。':'' }}开启后，本浏览器会保存工作区副本。可离线新建、修改任务和记录进展，联网后自动合并。附件变更和派工需要联网。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="expanded" class="decisions">
      <article v-for="{edit,remote} in sync.conflicts" :key="edit.id">
        <strong>{{ edit.base?.title||edit.body.title }} · {{ edit.problem }}</strong>
        <template v-if="edit.body.patch">
          <div v-for="key in comparison(edit,remote)" :key="key" class="versions">
            <b>{{ fields[key]||key }}</b><span>本机　{{ text(Object.hasOwn(edit.body.patch,key)?edit.body.patch[key]:edit.base?.[key]) }}</span><span>另一端　{{ text(remote?.[key]) }}</span>
          </div>
        </template>
        <p v-else>本机　{{ edit.body.text||edit.body.action||edit.body.title||'修改任务状态' }}　另一端　{{ remote?.title||'已删除' }}</p>
        <div class="actions">
          <UiButton :disabled="busy||sync.offline||store.editing||store.busy" @click="resolve(edit.id,'remote',remote)">采用另一端</UiButton>
          <UiButton v-if="remote&&edit.body.patch&&!['closed','done'].includes(remote.status)" variant="primary" :disabled="busy||sync.offline||store.editing||store.busy" @click="resolve(edit.id,'local',remote)">保留本机修改</UiButton>
        </div>
      </article>
    </div>
  </section>
</template>
<style scoped>
.offline-panel{border:1px solid var(--line);background:var(--surface,#1c1b26);padding:16px;border-radius:12px;margin-block:10px;font-size:13px;overflow-wrap:anywhere;min-width:0}
.compact{margin:0;border-width:0 0 1px;border-radius:0;padding:9px 16px;max-height:48vh;overflow:auto;flex:none}
.offline-line,.actions,.offline-line strong{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.offline-line strong{color:var(--accent,#b6afff);font-size:14px}
.offline-line svg{width:17px;height:17px}
.actions{margin-left:auto;justify-content:flex-end}
p,.offline-line span{color:var(--muted);line-height:1.6;margin-bottom:0}
[role=alert]{color:#ff97aa}
.decisions article{padding-top:12px;margin-top:12px;border-top:1px solid var(--line)}
.versions{margin-block:9px;display:grid;grid-template-columns:70px repeat(2,minmax(0,1fr));gap:10px;white-space:pre-wrap}
.versions span{padding:9px;background:#ffffff08;border-radius:6px;max-height:160px;overflow:auto}
@media(max-width:690px){.versions{grid-template-columns:1fr}.actions{margin-left:0}}
</style>
