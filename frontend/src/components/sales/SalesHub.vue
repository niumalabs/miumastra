<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount,nextTick,defineAsyncComponent} from 'vue'
import {useRouter,useRoute} from 'vue-router'
import {useWorkspace} from '../../stores/workspace'
import {salesApi,reference,type SalesItem,type SalesKind,type SalesView,type Reference} from '../../api/sales'
import {sections,sectionFor,errorText,type Section} from './model'
import UiButton from '../UiButton.vue'
import SalesLaunch from './SalesLaunch.vue'
import Clients from '../fieldwork/Clients.vue'
import {choices,field} from '../../api/fieldwork'
import {useConfirm} from '../use-confirm'
import SalesEditor from './SalesEditor.vue'
import SalesAction from './SalesAction.vue'
import SalesRecords from './SalesRecords.vue'
import VisitBrief from './VisitBrief.vue'
const SalesDocuments=defineAsyncComponent(()=>import('./SalesDocuments.vue'))
const props=defineProps<{projectId:string;section:Section}>()
const route=useRoute(),router=useRouter(),store=useWorkspace()
const view=ref<SalesView>(),loading=ref(false),error=ref('')
const editor=ref<{kind:SalesKind;item?:SalesItem;from?:SalesItem;initialTitle?:string;initialRefs?:Reference[]}>()
const operation=ref<{item:SalesItem;action:string;reply?:Reference;draft?:string}>()
const target=computed(()=>String(route.query.entry||''))
const groups:Record<string,SalesKind[]>={follow:['log','promise','assignment'],technical:['poc','bid'],profile:['profile','retro']}
const area=computed(()=>groups[props.section])
const ready=computed(()=>props.section!=='overview'&&props.section!=='documents')
let pending:AbortController|undefined
async function refresh(){
  pending?.abort()
  if(!ready.value){loading.value=false;return}
  const ctl=pending=new AbortController()
  error.value='';loading.value=true
  try{
    const data=await salesApi.view(props.projectId,ctl.signal)
    if(ctl.signal.aborted)return
    view.value=data
    if(route.query.reply&&target.value&&!store.editing){
      const item=data.items.find(r=>r.id===target.value&&r.kind==='assignment'&&['offered','accepted','rework'].includes(r.phase))
      const reply=String(route.query.reply)
      if(!item)throw Error('当前协作单不可再接收回执，请核对原单状态。')
      const res=await salesApi.sources({projectId:props.projectId,kind:'message',id:reply,unlinked:true},ctl.signal)
      if(ctl.signal.aborted)return
      const hit=res.items[0]
      if(!hit||!hit.excerpt.toUpperCase().includes(item.code))throw Error('该消息与协作编号不匹配。')
      await router.replace({query:{...route.query,reply:undefined}})
      if(!ctl.signal.aborted)operation.value={item,action:'reply',reply:reference(hit)}
    }
  }catch(e){if(!ctl.signal.aborted)error.value=errorText(e)}
  finally{if(!ctl.signal.aborted)loading.value=false}
}
watch([()=>props.section,()=>store.generation],()=>{if(!store.editing)void refresh()},{immediate:true})
onBeforeUnmount(()=>pending?.abort())
function path(key:Section,id=''){
  return {name:'projects',query:{project:props.projectId,section:key==='overview'?undefined:key,
    entry:key!=='documents'?id||undefined:undefined,document:key==='documents'?id||undefined:undefined}}
}
function open(id:string){
  const r=view.value?.items.find(r=>r.id===id)
  if(r)void router.push(path(sectionFor(r.kind),id))
}
const confirm=useConfirm(),running=ref(false)
async function act(item:SalesItem,action:string){
  if(action!=='run'){operation.value={item,action};return}
  if(running.value)return
  running.value=true;error.value=''
  try{
    const {target}=await choices()
    if(!target)throw Error('请先配置工作助理使用的日报模型。')
    if(!await confirm('将岗位、委派要求、补充意见和 '+item.refs.length+' 段选定原文交给日报模型生成草稿？'))return
    const {result}=await field<{result:string}>('infer',{mode:'run',id:item.id,version:item.version,confirmed:true,target})
    if(!store.editing)operation.value={item,action:'submit',draft:result}
  }catch(e){error.value=errorText(e)}
  finally{running.value=false}
}
function edit(kind:SalesKind,item?:SalesItem){editor.value={kind,item}}
function derive(from:SalesItem,kind:'promise'|'assignment'){
  editor.value={kind,from,initialTitle:from.title}
}
function cite(r:Reference,kind:SalesKind){editor.value={kind,initialRefs:[r]}}
async function saved(r:SalesItem){
  editor.value=undefined;operation.value=undefined
  await nextTick()
  const destination=sectionFor(r.kind)
  const same=props.section===destination
  await router.replace(path(destination,r.id))
  if(same)await refresh()
}
</script>
<template>
  <div class="sales-hub" :class="{expanded:section!=='overview'}">
    <div class="hub-bar">
      <nav aria-label="项目工作区">
        <RouterLink v-for="(title,key) in sections" :key="key" :to="path(key)" :class="{chosen:section===key}"
          active-class="" exact-active-class="" :aria-current-value="section===key?'page':'false'">{{title}}</RouterLink>
      </nav>
      <UiButton v-if="section==='overview'" class="delegate" :disabled="store.busy||store.editing" @click="edit('assignment')">发起协作</UiButton>
      <SalesLaunch v-if="section==='overview'" :project-id="projectId" @saved="refresh"/>
      <UiButton v-else-if="section!=='follow'" class="record" :disabled="store.busy||store.editing" @click="edit('log')">＋ 记工作</UiButton>
    </div>
    <p v-if="error" role="alert">{{error}} <button type="button" class="text-link" @click="refresh">重试</button></p>
    <Clients v-if="section==='overview'" :key="projectId" :project-id="projectId"/>
    <p v-if="running" role="status">正在生成协作草稿…</p>
    <div v-if="section!=='overview'" class="sales-content">
      <SalesDocuments v-if="section==='documents'" :project-id="projectId" :initial-id="String(route.query.document||'')" :initial-part="Number(route.query.part)" @cite="cite"
        @imported="id=>router.push(path('technical',id))"/>
      <p v-else-if="loading&&!view" class="muted" role="status">正在读取项目记录…</p>
      <VisitBrief v-else-if="view&&section==='brief'" :brief="view.summary" @open="open" @document="id=>router.push(path('documents',id))" @add="edit('promise')"/>
      <SalesRecords v-else-if="view&&area" :key="section" :kinds="area" :project-id="projectId" :target="target" :items="view.items"
        @edit="r=>edit(r.kind,r)" @act="act" @choose="r=>router.replace(path(sectionFor(r.kind),r.id))" @create="edit" @derive="derive" @doc="router.push(path('documents'))"/>
    </div>
    <SalesEditor v-if="editor" v-bind="editor" :project-id="projectId" :items="view?.items" @cancel="editor=undefined" @saved="saved"/>
    <SalesAction v-if="operation" v-bind="operation" @cancel="operation=undefined" @saved="saved"/>
  </div>
</template>
<style scoped>
.sales-hub{min-width:0;container-type:inline-size;margin:0 0 16px}
.delegate{margin-left:auto}
.hub-bar{display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:8px}
nav{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
nav a{position:relative;text-decoration:none;color:var(--muted);font-size:13px;line-height:20px;padding:8px 12px;border-radius:8px;font-weight:550;transition:color .14s,background .14s}
nav a:hover{background:var(--control-hover);color:var(--text)}
nav a.chosen{background:var(--active);color:var(--accent)}
nav a.chosen:after{position:absolute;content:"";height:2px;bottom:-9px;left:10px;right:10px;background:var(--accent);border-radius:2px}
.sales-content{padding:20px 0;min-width:0}
.sales-hub [role=alert]{font-size:13px;color:var(--red)}
.text-link{background:none;color:var(--accent);padding-inline:5px;cursor:pointer;border:none}
@container(max-width:670px){
  nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;flex:1 1 100%}
  nav a{font-size:12px;padding:7px 2px;text-align:center}
  nav a.chosen:after{display:none}
  .hub-bar{gap:6px}
  .sales-content{padding-top:14px}
  .expanded .record{display:none}
}
</style>
