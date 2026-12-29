<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import type {Task,TaskActivity} from '../api/types'
import {activityMessage,activityTime} from '../workbench/core/task-activity-model'
import {choices,errorMessage,field} from '../api/fieldwork'
import {useWorkspace} from '../stores/workspace'
import {useConfirm} from './use-confirm'
import SalesEditor from './sales/SalesEditor.vue'
import Icon from './WorkspaceIcon.vue'
const props=defineProps<{rows:TaskActivity[];task?:Task;dirty?:boolean;readOnly?:boolean}>()
const emit=defineEmits<{saved:[]}>()
const expanded=ref(false),busy=ref(false),result=ref(''),error=ref('')
const editor=ref<'assignment'|'log'>(),store=props.task?useWorkspace():undefined,confirm=useConfirm()
const recent=computed(()=>[...props.rows].sort((a,b)=>b.whenAt-a.whenAt))
const shown=computed(()=>expanded.value?recent.value:recent.value.slice(0,3))
async function summarize(){
 const t=props.task
 if(!t||busy.value)return
 if(result.value){result.value='';return}
 busy.value=true;error.value=''
 try{
   const {target}=await choices()
   if(!target)throw Error('请先配置工作助理使用的日报模型。')
   if(!await confirm('将任务标题、状态、期限和最近 16 条进展交给日报模型总结？不另行读取附件或消息。'))return
   const answer=await field<{result:string}>('infer',{mode:'task',target,confirmed:true,id:t.id,revision:t.revision})
   result.value=answer.result
 }catch(e){error.value=errorMessage(e)}
 finally{busy.value=false}
}
async function saved(){
 const progress=editor.value==='log'
 editor.value=undefined
 await nextTick()
 if(progress)emit('saved')
 else store?.tell('已保存委派，可在项目的「跟进与协作」中查看')
}
</script>
<template>
  <section class="task-history" aria-label="任务动态">
    <div class="tools"><h3>任务动态</h3>
      <template v-if="task">
        <button v-if="!readOnly&&task.projectId" type="button" :disabled="busy||dirty" @click="editor='log'">记进展</button>
        <button v-if="!readOnly&&task.projectId" type="button" :disabled="busy||dirty" @click="editor='assignment'">交给协作者</button>
        <button type="button" :disabled="busy||dirty" @click="summarize"><Icon name="bolt"/>{{busy?'整理中…':result?'收起总结':'AI 总结'}}</button>
      </template>
    </div>
    <p v-if="dirty" class="muted">保存任务后可继续操作。</p>
    <p v-if="result" class="result">{{result}}</p>
    <p v-if="error" role="alert">{{error}}</p>
    <p v-if="!rows.length" class="muted">暂无任务动态</p>
    <ol v-else><li v-for="(row,index) in shown" :key="row.whenAt+'-'+index" :class="{progress:row.kind==='progress'}">
      <time>{{activityTime(row.whenAt)}} <b v-if="row.origin">{{row.origin}}</b></time>
      <p>{{activityMessage(row)}}</p>
    </li></ol>
    <button v-if="rows.length>3" type="button" class="history-more" :aria-expanded="expanded" @click="expanded=!expanded">{{expanded?'收起':'查看全部 '+rows.length+' 条'}}</button>
    <SalesEditor v-if="editor&&task?.projectId" :kind="editor" :project-id="task.projectId" :task-id="task.id"
      :initial-title="editor==='assignment'?task.title:undefined" @saved="saved" @cancel="editor=undefined"/>
  </section>
</template>
<style scoped>
.task-history{padding-top:12px;border-top:1px solid var(--line);min-width:0;font-size:13px}
.tools{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.tools h3{margin:0 auto 0 0;font-size:15px}
button{display:inline-flex;align-items:center;gap:4px;padding:6px 9px;color:var(--accent);border:0;border-radius:7px;background:var(--active);cursor:pointer;font-size:12px}
button:disabled{opacity:.5;cursor:default}button:enabled:hover{background:var(--control-hover);color:var(--text)}
button svg{height:14px;width:14px}
ol{list-style:none;padding:0;margin:13px 0 0 5px}
li{position:relative;border-left:1px solid var(--line);padding:0 0 11px 17px;display:grid;grid-template-columns:165px minmax(0,1fr);gap:5px;line-height:1.6}
li:last-child{border-color:transparent}
li:before{position:absolute;content:"";left:-4px;top:6px;width:7px;height:7px;border-radius:50%;background:var(--muted);box-shadow:0 0 0 3px var(--surface)}
.progress:before{background:var(--green)}
p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
time,.muted{font-size:12px;color:var(--muted)}time b{color:var(--green);margin-left:4px}
.result{padding:10px 14px;margin:10px 0;line-height:1.75;background:var(--active);border-left:2px solid var(--accent)}
[role=alert]{color:var(--red)}.history-more{background:none}
@container task-editor (max-width:540px){li{grid-template-columns:minmax(0,1fr);gap:2px}.tools h3{width:100%}}
</style>
