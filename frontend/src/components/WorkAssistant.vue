<script setup lang="ts">
import TaskLink from './TaskLink.vue'
import {computed,nextTick,ref,useId,watch} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {assistant,types,type Source,type Answer} from '../api/assistant'
import {useAssistantQuery} from '../composables/useAssistantQuery'
import Capture from './fieldwork/Capture.vue'
import AssistantReview from './AssistantReview.vue'
import Icon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import UiSchedulePicker from './UiSchedulePicker.vue'
import {useConfirm} from './use-confirm'
const props=defineProps<{projectId?:string;meetingId?:string}>()
const store=useWorkspace(),confirm=useConfirm()
const title=props.meetingId?'关联会议与决策':props.projectId?'项目助理':'工作助理'
const capturing=ref(false)
const modes=['问答',...(!props.meetingId&&store.data?.projects.length?['记录与安排']:[]),'提取任务','会议决策','承诺排查','日报','周报','项目汇报','客户拜访总结'].map(value=>({label:value,value}))
const {q,question,kind,project,range,mode,isOpen,result,page,selected,sources,review,answers,
 previous,lastQuestion,error,needsModel,busy,reading,pending,filtered,matched,stop,select,search,prepare,send,reset,resetSources,toggle}=useAssistantQuery(props)
const questionId=useId()
const editor=ref<HTMLElement>(),field=ref<HTMLInputElement>(),timeline=ref<HTMLElement>()
const projects=computed(()=>(store.data?.projects||[]).filter(p=>!p.deletedAt).map(p=>({label:p.name,value:p.id})))
const kindOptions=[{value:'',label:'全部资料'},...Object.entries(types).map(([value,label])=>({value,label}))]
const periods=['全部时间','今天','本周','上周','近 30 天'].map((label,i)=>({label,value:i?label:''}))
const arranging=computed(()=>mode.value==='记录与安排')
const hint=computed(()=>arranging.value?'描述进展或下一步安排，核对后保存':previous.value?'继续追问…':mode.value!=='问答'?'补充要求（可选）':
 props.meetingId?'这次会议的待办？':props.projectId?'项目进展如何？':'今天要跟进谁？')
const canAsk=computed(()=>!arranging.value&&mode.value!=='问答'||!!question.value.trim())
function ask(){
 if(!canAsk.value||busy.value)return
 if(arranging.value){capturing.value=true;return}
 void prepare()
}
function focusQuestion(){
 nextTick(()=>field.value?.focus({preventScroll:true}))
}
function restart(){reset();focusQuestion()}
function submit(event:KeyboardEvent){
 if(event.isComposing||event.keyCode===229)return
 event.preventDefault()
 if(!event.repeat&&!edit.value)ask()
}
function selectRecord(i:number){
 select(selected.value.includes(i)?selected.value.filter(n=>n!==i):[...selected.value,i])
}
watch(result,()=>{if(timeline.value)timeline.value.scrollTop=0})
function link(r:Source){
 if(r.kind==='meeting')return {name:'meetings',query:{id:r.id}}
 if(r.kind==='message')return {path:'/messages',query:{group:r.group,id:r.id,page:r.page}}
 if(r.kind==='promise'||r.kind==='log')return {name:'projects',query:{project:r.projectId,section:'follow',entry:r.id}}
 if(r.kind==='attachment'&&r.projectId&&r.position!=null)return {name:'projects',query:{project:r.projectId,section:'documents',document:r.id,part:r.position}}
 if(r.kind==='project')return {path:'/projects',query:{project:r.id}}
 return {name:'tasks',state:{homeTask:r.taskId||r.id}}
}
const edit=ref<{operation:string;title:string;projectId:string;dueDate:string;source?:Source;notes:string}>()
function begin(r?:Source,a?:Answer,operation='create'){
 edit.value={source:r,operation,title:operation==='progress'?'':a?.task||'',notes:a?.evidence||'',projectId:project.value||store.data?.tasks.find(t=>r?.numbers.length===1&&t.number===r.numbers[0])?.projectId||'',dueDate:''}
 error.value=''
}
watch(edit,async value=>{
 if(!value)return
 await nextTick()
 editor.value?.scrollIntoView({block:'nearest'})
 editor.value?.querySelector('input')?.focus({preventScroll:true})
})
async function save(){
 const entry=edit.value
 if(!entry)return
 const r=entry.source
 const payload={operation:entry.operation,title:entry.title,notes:entry.notes,projectId:entry.projectId,dueDate:entry.dueDate,
   kind:r?.kind||'manual',id:r?.id||'',revision:r?.revision}
 const message=entry.operation==='progress'?'记录进展并将未开始任务转为进行中':r?.kind==='message'?'将这条消息转成任务':'创建任务'
 if(!await confirm(message+'「'+entry.title+'」？'))return
 if(await store.write(()=>assistant.apply(payload),'已保存到任务')){edit.value=undefined;await search()}
}
async function copy(){
 try{await navigator.clipboard.writeText(answers.value.map(a=>a.text+' ['+a.ref+']').join('\n\n')+'\n\n'+[...new Set(answers.value.map(a=>a.ref))].map(i=>'['+i+'] '+sources.value[Number(i)-1].title).join('\n'));store.tell('已复制正文和来源')}
 catch{error.value='无法访问剪贴板，请选中文本复制'}
}
const sourceOf=(a:Answer)=>sources.value[Number(a.ref)-1]
const creatable=(r:Source)=>r.kind==='meeting'||(r.kind==='message'&&r.group==='pending')
const related=computed(()=>{
 const name=edit.value?.title.trim().toLowerCase().replace(/[\s\p{P}]/gu,'')
 if(!name||name.length<2)return []
 const tokens=new Set(Array.from(name.slice(1),(_,i)=>name.slice(i,i+2)))
 return (store.data?.tasks||[]).filter(t=>{
  if(t.deletedAt||['done','closed'].includes(t.status))return false
  const s=t.title.toLowerCase().replace(/[\s\p{P}]/gu,'')
  return [...tokens].filter(k=>s.includes(k)).length>=tokens.size*.65
 }).slice(0,3)
})
</script>

<template>
<section v-if="store.data?.backup" class="assistant" :aria-label="title">
 <Capture v-if="capturing" :initial="question" :project-id="projectId" @cancel="capturing=false" @saved="capturing=false;question='';mode='问答'"/>
 <div class="ask-row control-line">
  <label :for="questionId"><span aria-hidden="true">✦</span>{{title}}</label>
  <input ref="field" :id="questionId" class="question" v-model="question" :disabled="busy||!!edit" maxlength="1200"
     :placeholder="hint" aria-label="工作问题" @keydown.enter="submit">
  <div class="ask-options">
   <UiSelect v-model="mode" compact :disabled="busy||!!edit" label="助理模式" :options="modes"/>
   <UiButton v-if="!arranging" class="source-toggle" :aria-expanded="isOpen" :disabled="busy||!!edit" @click="toggle">
    <Icon name="filter"/>{{selected.length?'已选 '+selected.length+' 条':filtered?'已筛选':'选资料'}}
   </UiButton>
  </div>
  <UiButton v-if="pending||reading" class="ask-submit" @click="stop();focusQuestion()">停止</UiButton>
  <UiButton v-else class="ask-submit" variant="primary" :disabled="!canAsk||busy||!!edit" @click="ask">
    {{arranging?'整理':mode==='问答'?'提问':'生成'}}<Icon name="right"/>
  </UiButton>
 </div>
 <div v-if="!arranging&&(reading||pending||error||needsModel||isOpen||answers.length||edit)" class="desk">
  <p v-if="reading||pending" role="status">{{reading?'正在本机查找相关资料…':'正在处理，请稍候…'}}</p>
  <p v-if="error" role="alert">{{error}}</p>
  <p v-if="needsModel" role="status">已在本机找到资料，提问前请先<RouterLink :to="{name:'settings',query:{section:'routes'}}">配置日报模型 ›</RouterLink></p>
  <div v-if="isOpen" class="sources">
   <div class="source-tools control-line">
    <form role="search" class="source-search" @submit.prevent="search()">
     <div class="search-box"><Icon name="search"/><input v-model="q" :disabled="pending||!!edit" type="search" maxlength="240" aria-label="本地检索" placeholder="搜索任务、听记或消息"></div>
     <UiButton type="submit" :disabled="busy||!!edit">检索</UiButton>
    </form>
    <div class="limits" :class="{scoped:projectId||meetingId}">
     <UiSelect v-if="!projectId&&!meetingId" compact :disabled="pending||!!edit" v-model="project" label="客户项目" :options="[{value:'',label:'所有项目'},...projects]"/>
     <UiSelect v-model="kind" compact :disabled="pending||!!edit" label="资料类型" :options="kindOptions"/>
     <UiSelect v-model="range" compact :disabled="pending||!!edit" label="时间范围" :options="periods"/>
    </div>
   </div>
   <div class="source-summary">
    <div class="row">
     <strong v-if="result">{{matched?'匹配到 ':''}}{{result.total}} 条记录</strong>
     <button v-if="result?.items.length" class="minor" :disabled="busy||!!edit" @click="select(selected.length?[]:result.items.map((_,i)=>i))">{{selected.length?'取消选择':'全选本页'}}</button>
     <button v-if="filtered||matched||selected.length||answers.length" class="minor" :disabled="busy||!!edit" @click="resetSources();focusQuestion()">重置范围</button>
    </div>
    <div class="row">
     <div v-if="result&&result.pages>1" class="pages" role="group" aria-label="资料翻页">
      <UiButton aria-label="上一页" title="上一页" :disabled="busy||!!edit||page<=1" @click="search(page-1,matched)"><Icon name="left"/></UiButton>
      <span>{{page}} / {{result.pages}}</span>
      <UiButton aria-label="下一页" title="下一页" :disabled="busy||!!edit||page>=result.pages" @click="search(page+1,matched)"><Icon name="right"/></UiButton>
     </div>
     <button class="minor create" :disabled="busy||!!edit" @click="begin()">新建任务</button>
    </div>
   </div>
   <p v-if="result&&!result.total&&!error" class="muted">没有匹配资料，可更换关键词或调整筛选范围。</p>
   <div v-if="result?.items.length" ref="timeline" class="timeline">
    <div v-for="(r,i) in result.items" :key="r.kind+r.id" class="record">
     <input :checked="selected.includes(i)" type="checkbox" :disabled="busy||!!edit" :aria-label="'引用'+r.title" @change="selectRecord(i)">
     <div>
      <div class="meta">{{r.date}}　{{types[r.kind]}}　{{r.names}} <em v-if="r.mention">仅提及</em> <small v-if="r.numbers.length&&['meeting','message'].includes(r.kind)">关联任务 {{r.numbers.map(n=>'#'+n).join('、')}}</small></div>
      <span v-if="r.group==='reconcile'">{{r.title}} · 历史记录待核对</span>
      <TaskLink v-else :to="link(r)">{{r.title}} ›</TaskLink>
      <details v-if="r.excerpt"><summary>{{r.excerpt.slice(0,75)}}</summary><p>{{r.excerpt}}</p></details>
     </div>
     <button v-if="creatable(r)" class="minor" :disabled="busy||!!edit" @click="begin(r)">转任务</button>
     <button v-else-if="r.kind==='task'&&store.data?.tasks.some(t=>t.id===r.id&&['todo','doing','waiting'].includes(t.status))" class="minor" :disabled="busy||!!edit" @click="begin(r,undefined,'progress')">写进展</button>
    </div>
   </div>
   <small v-if="result?.items.length">{{selected.length?'只引用本页已选的 '+selected.length+' 条摘要。':'未勾选时，提问会在当前范围内自动匹配资料。'}}发送前可核对内容。</small>
  </div>
  <div v-if="answers.length" class="answers">
   <div class="row"><b>{{lastQuestion}}</b><button class="minor" :disabled="busy||!!edit" @click="restart">新问题</button><UiButton @click="copy"><Icon name="copy"/>复制含来源的正文</UiButton></div>
   <div v-for="(a,i) in answers" :key="i">
    <p>{{a.text}}</p>
    <span v-if="sourceOf(a).group==='reconcile'">[{{a.ref}}] {{a.evidence}} · 历史记录待核对</span>
    <TaskLink v-else :to="link(sourceOf(a))">[{{a.ref}}] {{a.evidence}} ↗</TaskLink>
    <button v-if="sourceOf(a).kind==='task'" class="minor" :disabled="busy||!!edit" @click="begin(sourceOf(a),a,'progress')">记录实际进展</button>
    <button v-if="a.task" class="minor" :disabled="busy||!!edit" @click="begin(creatable(sourceOf(a))?sourceOf(a):undefined,a)">＋ {{a.task}}</button>
   </div>
  </div>
  <div v-if="edit" ref="editor" class="editor">
   <b>{{edit.operation==='progress'?'记录进展':'确认任务'}} · {{edit.source?.title||'手动新建'}}</b>
   <input aria-label="待确认内容" v-model="edit.title" :placeholder="edit.operation==='progress'?'实际进展':'任务名称'" maxlength="240">
   <template v-if="edit.operation==='create'">
    <div class="form-grid">
     <UiSelect v-model="edit.projectId" label="项目" :options="[{value:'',label:'自动匹配项目'},...projects]"/>
     <UiSchedulePicker kind="date" v-model="edit.dueDate" label="截止日期"/>
    </div>
    <p v-if="related.length">相似任务 <TaskLink v-for="t in related" :key="t.id" :to="{name:'tasks',state:{homeTask:t.id}}">#{{t.number}} {{t.title}}　</TaskLink></p>
   </template>
   <small v-if="edit.source?.kind==='message'">会保留消息原文作为任务描述。</small>
   <div class="row"><UiButton :disabled="store.busy" @click="edit=undefined">取消</UiButton><UiButton variant="primary" :disabled="!edit.title.trim()||store.busy" @click="save">确认保存</UiButton></div>
  </div>
 </div>
 <AssistantReview v-if="review" v-bind="review" :previous="previous" :mode="mode" @cancel="review=undefined;focusQuestion()" @send="send"/>
</section>
</template>
<style scoped>
.assistant{
 --assist-pad:14px;
 min-width:0;container-type:inline-size;border:1px solid color-mix(in srgb,var(--accent) 18%,var(--line));
 background:linear-gradient(105deg,#9280ff12,transparent 75%);border-radius:14px;
 font-size:14px;overflow-wrap:anywhere;color:var(--text)
}
.ask-row,.source-tools,.source-search,.limits,.search-box,.ask-options,.pages,.row,.source-summary{
 display:flex;align-items:center;gap:8px;min-width:0
}
.ask-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;padding:11px var(--assist-pad)}
.ask-row label{display:flex;gap:9px;align-items:center;font-size:14px;font-weight:650;line-height:1.4;white-space:nowrap;margin-right:7px}
.ask-row label span{font-size:19px;color:var(--focus)}
.assistant :is(.ask-row,.source-tools) :deep(.picker-trigger),
.ask-row .ui-button,.source-tools .ui-button,.ask-row .question,.search-box input{
 font-size:13px
}
.ask-row .question,.search-box input{
 padding-inline:12px;background:color-mix(in srgb,var(--bg) 56%,transparent);border-color:var(--line-strong);
 color:var(--text);font-size:14px;line-height:1.5
}
.ask-row .question:focus,.search-box input:focus{border-color:var(--accent);outline:2px solid #aa9aff38;outline-offset:1px}
.ask-row input::placeholder,.search-box input::placeholder{color:var(--muted)}
.ask-options :deep(.picker-trigger),.source-toggle{background:transparent;border-color:transparent;color:var(--text);gap:6px;padding-inline:9px}
.ask-options .ui-popover{flex-shrink:1;min-width:0}
.source-toggle[aria-expanded=true],.source-toggle:not(:disabled):hover,.ask-options :deep(.picker-trigger.picker-open){
 background:var(--control-selected);border-color:var(--line-strong);color:var(--focus)
}
.ask-submit{min-width:76px;gap:4px}
.ask-submit:disabled{background:#aa9aff20;color:var(--focus);border-color:transparent;opacity:1}
.desk,.sources,.editor,.answers{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.desk{padding:0 var(--assist-pad) var(--assist-pad)}
.sources{border-top:1px solid var(--line);padding-top:12px}
.source-search{flex:1}
.search-box{flex:1;position:relative}
.search-box svg{position:absolute;left:10px;color:var(--muted);pointer-events:none}
.search-box input{padding-left:33px;font-size:13px}
.limits{display:grid;grid-template-columns:minmax(110px,1fr) repeat(2,minmax(94px,110px));width:min(49%,470px)}
.limits.scoped{width:auto;grid-template-columns:repeat(2,minmax(94px,115px))}
.source-summary,.row{flex-wrap:wrap}
.source-summary{justify-content:space-between;font-size:13px}
.source-summary>.row:last-child{margin-left:auto}
.pages{font-variant-numeric:tabular-nums;color:var(--muted);font-size:12px;white-space:nowrap}
.pages .ui-button{padding:0;width:30px;min-height:30px}
.minor{background:none;border:0;color:var(--focus);font:inherit;font-size:13px;cursor:pointer;padding:4px;line-height:1.6}
.minor:hover:not(:disabled),a:hover{text-decoration:underline}
.timeline{max-height:clamp(200px,35vh,460px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.record{display:grid;grid-template-columns:18px minmax(0,1fr) auto;align-items:start;gap:9px;padding:10px 5px;border-top:1px solid var(--line)}
.record:has(input:checked){background:#a99aff0c}
.record input{margin:3px 0}
@media(forced-colors:none){
 .assistant :deep(input[type=checkbox]){
  appearance:none;display:grid;place-items:center;border:1.5px solid var(--muted);
  border-radius:5px;background:transparent
 }
 .assistant :deep(input[type=checkbox]:hover:enabled){border-color:var(--focus)}
 .assistant :deep(input[type=checkbox]:checked){background:var(--accent);border-color:var(--accent)}
 .assistant :deep(input[type=checkbox]:checked::after){
  content:'';width:4px;height:8px;border:solid var(--accent-ink);border-width:0 2px 2px 0;
  transform:translateY(-1px) rotate(45deg)
 }
}
.record a{display:block;font-weight:550;line-height:1.6;color:var(--text)}
.record a:hover{color:var(--focus)}
.meta,small,.record summary{font-size:12px;font-weight:400;color:var(--muted);line-height:1.8}
.record summary{cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.record summary:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
p{white-space:pre-wrap;line-height:1.75;margin:0}
em,[role=alert]{color:var(--amber);font-style:normal}
.answers,.editor{background:#9c8bed10;border-radius:10px;padding:14px}
.answers .row b{flex:1 1 160px}
.answers a{color:var(--focus);font-size:13px;line-height:1.7}
.answers .minor{margin-inline-start:5px}
.editor .row{justify-content:flex-end}
@container(max-width:720px){
 .ask-row{grid-template-columns:auto minmax(0,1fr) auto;gap:7px;padding-block:9px}
 .ask-options{grid-row:1;grid-column:2/-1;justify-self:end;max-width:100%}
 .question{grid-row:2;grid-column:1/3}
 .ask-row .ask-submit{grid-row:2;grid-column:3;min-width:70px;padding-inline:8px}
 .source-tools{align-items:stretch;flex-direction:column}
 .limits,.limits.scoped{grid-template-columns:minmax(0,1.25fr) repeat(2,minmax(0,1fr));width:100%}
 .limits.scoped{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@container(max-width:480px){
 .ask-row,.desk{--assist-pad:10px}
 .ask-row label{gap:5px;margin:0;font-size:13px}
 .ask-row label span{font-size:16px}
 .ask-options{gap:1px}
 .ask-options :deep(.picker-trigger),.source-toggle{padding-inline:4px;gap:4px;font-size:12px}
 .limits:not(.scoped){grid-template-columns:repeat(2,minmax(0,1fr))}
 .limits:not(.scoped) .ui-field:first-child{grid-column:1/-1}
 .record{grid-template-columns:16px minmax(0,1fr);gap:5px 8px}
 .record .minor{grid-column:2;justify-self:start;padding:0}
 .source-summary .row{gap:6px}
 .editor .form-grid{grid-template-columns:minmax(0,1fr)}
 .editor,.answers{padding:10px}
}
@container(max-width:355px){
 .ask-row label span,.source-toggle svg{display:none}
 .ask-options :deep(.picker-trigger),.ask-options .source-toggle{font-size:12px}
 .ask-row .ask-submit{min-width:58px}
 .ask-submit svg{display:none}
 .ask-row .question{padding-inline:9px}
 .source-summary{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
 .source-summary>.row:last-child{justify-content:space-between;margin-left:0}
}
</style>
