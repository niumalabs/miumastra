<script setup lang="ts">
import {computed,ref} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {requestWorkspaceJson as post} from '../api/transport'
import type {Task} from '../api/types'
import UiSelect from './UiSelect.vue'
import UiButton from './UiButton.vue'
const props=defineProps<{tasks:Task[]}>()
const store=useWorkspace()
const route=computed(()=>store.data?.projectAi)
const candidates=computed(()=>props.tasks.filter(t=>!t.listId&&['todo','doing','waiting'].includes(t.status)))
const selected=ref<string[]>([]),busy=ref(false),remember=ref(false),stop=ref(false)
type Row={task:Task,listId:string,projectId:string,newProject:string,failed:boolean}
const rows=ref<Row[]>([])
const lists=computed(()=>[{value:'',label:'保留收集箱'},...(store.data?.lists||[]).filter(l=>!l.archivedAt&&!l.deletedAt).map(l=>({label:l.name,value:l.id}))])
const projects=computed(()=>[{value:'',label:'暂不关联'},...(store.data?.projects||[]).filter(p=>!p.deletedAt&&['active','planned'].includes(p.status||'')).map(p=>({label:p.name,value:p.id}))])
const changes=computed(()=>rows.value.filter(r=>r.listId||r.projectId).map(r=>({id:r.task.id,revision:r.task.revision,listId:r.listId,
  ...(r.projectId===':new'?{newProject:r.newProject}:{projectId:r.projectId})})))
function duplicates(t:Task){
  const normalize=(s:string)=>s.toLowerCase().replace(/[\s\p{P}]/gu,'')
  return (store.data?.tasks||[]).filter(x=>x.id!==t.id&&!x.deletedAt&&normalize(x.title)===normalize(t.title)).map(x=>'#'+x.number).join('、')
}
async function preview(retry=false){
  const target=route.value?.target
  if(!target||busy.value)return
  busy.value=true
  stop.value=false
  if(!retry)rows.value=candidates.value.filter(t=>selected.value.includes(t.id)).slice(0,20)
    .map(task=>({task,listId:'',projectId:'',newProject:'',failed:true}))
  try{
    for(const r of rows.value){
      if(stop.value)break
      if(!r.failed||r.listId||r.projectId)continue
      const {title,notes,projectId}=r.task
      try{
        const suggestion=await post<Partial<Pick<Row,'listId'|'projectId'|'newProject'>>>('/api/tasks/suggest-assignment',
          {title,notes,target,fields:projectId?'l':'pl',previewProject:!projectId})
        Object.assign(r,suggestion,{failed:false})
      }catch{r.failed=true}
    }
  }finally{busy.value=false}
}
function reset(){rows.value=[];selected.value=[];remember.value=false}
function apply(){
  store.write(()=>post('/api/tasks/apply-reviewed',{items:changes.value,remember:remember.value}),'已保存归类',reset)
}
</script>
<template>
<details v-if="route&&candidates.length" class="review">
  <summary>AI 整理收集箱 · {{candidates.length}} 项</summary>
  <p>仅将勾选任务的标题、描述、候选清单和项目及已授权示例发至 {{route.host}}。每批最多 20 项。</p>
  <template v-if="!rows.length">
    <div class="choices"><label v-for="t in candidates" :key="t.id"><input v-model="selected" type="checkbox" :value="t.id" :disabled="selected.length>=20&&!selected.includes(t.id)"> #{{t.number}} {{t.title}}</label></div>
    <UiButton @click="selected=candidates.slice(0,20).map(t=>t.id)">选前 {{Math.min(20,candidates.length)}} 项</UiButton>
    <UiButton :disabled="!selected.length" @click="preview()">生成预览 · {{selected.length}}</UiButton>
    <UiButton @click="store.write(()=>post('/api/tasks/forget-examples',{}),'已停用所有归类示例')">清除已授权示例</UiButton>
  </template>
  <template v-else>
    <div v-for="r in rows" :key="r.task.id" class="result">
      <div>#{{r.task.number}} {{r.task.title}}
        <small v-if="duplicates(r.task)">同名任务 {{duplicates(r.task)}}，请核对</small>
        <small v-if="r.failed">{{busy?'等待建议':'未取得建议，可手选'}}</small>
      </div>
      <UiSelect v-model="r.listId" label="清单" :options="lists" :disabled="busy"/>
      <UiSelect v-if="!r.task.projectId" v-model="r.projectId" label="项目" :disabled="busy" :options="r.newProject?[...projects,{label:'新建 · '+r.newProject,value:':new'}]:projects" :placeholder="r.newProject?'建议新建 · '+r.newProject:''"/>
      <span v-else>保留原项目</span>
    </div>
    <UiButton v-if="busy" @click="stop=true">本项完成后停止</UiButton>
    <template v-else>
      <label><input v-model="remember" type="checkbox"> 允许后续分类发送本批标题和归属作为示例（本机最多引用 5 条）</label>
      <UiButton @click="reset">取消</UiButton>
      <UiButton v-if="rows.some(r=>r.failed)" @click="preview(true)">重试未处理项</UiButton>
      <UiButton :disabled="!changes.length" @click="apply">确认保存 {{changes.length}} 项</UiButton>
    </template>
  </template>
</details>
</template>
<style scoped>
.review{padding:12px 16px;border:1px solid #9781dd44;border-radius:12px;background:#9882ed09;font-size:13px;overflow-wrap:anywhere}
summary{cursor:pointer;font-weight:600}p{opacity:.8}.choices{max-height:32vh;overflow:auto}
label{display:block;padding:6px 0}input{accent-color:#9684e9}small{display:block;color:#dc9751}
.result{display:grid;grid-template-columns:minmax(0,2fr) repeat(2,minmax(0,1fr));align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #9088ba33}
button{margin:8px 6px 0 0}
@media(max-width:760px){.result{grid-template-columns:1fr}}
</style>
