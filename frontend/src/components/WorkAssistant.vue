<script setup lang="ts">
import {computed,ref,watch,onUnmounted,nextTick} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {assistant,types,type Result,type Source,type Answer} from '../api/assistant'
import {shiftDay,parseDay} from '../composables/dates'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import UiDate from './UiDate.vue'
import {useConfirm} from './use-confirm'
const props=defineProps<{projectId?:string;meetingId?:string}>()
const store=useWorkspace(),confirm=useConfirm()
const title=props.meetingId?'关联会议与决策':props.projectId?'客户跟进时间线':'工作助理'
const modes=['问答','提取任务','会议决策','承诺排查','日报','周报','项目汇报','客户拜访总结'].map(value=>({label:value,value}))
const mode=ref(props.meetingId?'会议决策':props.projectId?'项目汇报':'问答')
const range=ref(''),q=ref(''),kind=ref(''),project=ref(props.projectId||''),question=ref('')
const result=ref<Result>(),selected=ref<number[]>([]),page=ref(1),answers=ref<Answer[]>([]),error=ref(''),pending=ref(false)
const isOpen=ref(false),reading=ref(false)
const editor=ref<HTMLElement>()
const projects=computed(()=>(store.data?.projects||[]).filter(p=>!p.deletedAt).map(p=>({label:p.name,value:p.id})))
const kindOptions=[{value:'',label:'全部资料'},...Object.entries(types).map(([value,label])=>({value,label}))]
const periods=['全部时间','今天','本周','上周','近 30 天'].map((label,i)=>({label,value:i?label:''}))
const dates=computed(()=>{
 const today=store.minute.slice(0,10),monday=shiftDay(today,-((parseDay(today).getUTCDay()+6)%7))
 if(!range.value)return {}
 return {from:range.value==='今天'?today:range.value==='本周'?monday:range.value==='上周'?shiftDay(monday,-7):shiftDay(today,-29),
 until:range.value==='上周'?shiftDay(monday,-1):today}
})
const sources=computed(()=>selected.value.map(i=>result.value!.items[i]))
const filter=ref<object>({})
const previous=ref(''),lastQuestion=ref('')
function resetConversation(){previous.value='';lastQuestion.value='';answers.value=[]}
function link(r:Source){
 if(r.kind==='meeting')return {name:'meetings',query:{id:r.id}}
 if(r.kind==='message')return {path:'/messages',query:{group:r.group,id:r.id,page:r.page}}
 if(r.kind==='project')return {path:'/projects',query:{project:r.id}}
 return {name:'tasks',state:{homeTask:r.taskId||r.id}}
}
const edit=ref<{operation:string;title:string;projectId:string;dueDate:string;source?:Source;notes:string}>()
let ticket=0,controller:AbortController|undefined
function clear(){
 ticket++;controller?.abort();resetConversation();error.value='';edit.value=undefined
 selected.value=[];result.value=undefined;reading.value=false;pending.value=false
}
async function search(n=1){
 clear()
 const current=ticket
 reading.value=true
 try{
  filter.value={q:q.value,projectId:project.value,meetingId:props.meetingId,kind:kind.value,...dates.value,page:n}
  const data=await assistant.search(filter.value)
  if(ticket!==current)return
  page.value=n;result.value=data
  selected.value=data.items.map((_,i)=>i)
 }catch(e){if(ticket===current)error.value=(e as Error).message}
 finally{if(ticket===current)reading.value=false}
}
function toggle(e:Event){
 isOpen.value=(e.target as HTMLDetailsElement).open
 if(isOpen.value&&!result.value)void search()
 if(!isOpen.value)controller?.abort()
}
watch([kind,range,project],()=>{if(isOpen.value)void search()})
watch(q,clear)
watch(mode,m=>{
 resetConversation()
 if(m==='日报')range.value='今天'
 if(m==='周报')range.value='本周'
})
watch(selected,()=>{resetConversation();edit.value=undefined})
onUnmounted(clear)
async function ask(){
 const current=ticket
 pending.value=true;error.value=''
 const refs=sources.value.map(({id,kind,text,revision})=>({id,kind,text,revision}))
 const input=question.value
 controller=new AbortController()
 try{
  const route=await assistant.target()
  if(current!==ticket)return
  if(!route.target)throw Error('请在个人设置中配置日报模型')
  if(!await confirm('将问题、'+(previous.value?'上一轮问答摘要、':'')+'北京时间日期及已选 '+refs.length+' 条资料摘要发给 '+route.label+'（'+route.host+'）？不含附件文件。')||current!==ticket||controller.signal.aborted)return
  const data=await assistant.ask({mode:mode.value,question:input,previous:previous.value,filter:filter.value,refs,target:route.target},controller.signal)
  if(current!==ticket)return
  answers.value=data
  lastQuestion.value=input||mode.value
  previous.value=(lastQuestion.value+'\n'+data.map(a=>a.text).join('\n')).slice(0,2400)
  question.value=''
 }catch(e){if(current===ticket&&!controller.signal.aborted)error.value=(e as Error).message}
 finally{if(current===ticket)pending.value=false}
}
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
 if(await store.write(()=>assistant.apply(payload),'已保存到任务'))await search()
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
<details v-if="store.data?.backup" class="assistant" @toggle="toggle">
 <summary><span class="star">✦</span> {{title}} <small>{{meetingId?'查看相关记录':projectId?'会议 · 消息 · 进展':'查资料、问进展、写报告'}}</small></summary>
 <div v-if="isOpen" class="desk">
  <form class="bar" @submit.prevent="search()">
   <input v-model="q" type="search" maxlength="240" aria-label="本地检索" placeholder="搜客户、任务、听记、消息或附件名">
   <UiSelect v-if="!projectId&&!meetingId" v-model="project" label="客户项目" :options="[{value:'',label:'所有项目'},...projects]"/>
   <UiSelect v-model="kind" label="资料类型" :options="kindOptions"/>
   <UiSelect v-model="range" label="时间范围" :options="periods"/>
   <UiButton type="submit" :loading="reading">检索</UiButton>
  </form>
  <p v-if="reading" role="status">正在本机查找…</p>
  <template v-if="result">
   <div class="bar">
    <b>{{result.total}} 条记录</b>
    <button class="minor" :disabled="pending" @click="selected=selected.length?[]:result.items.map((_,i)=>i)">{{selected.length?'取消选择':'全选本页'}}</button>
    <span class="flex"></span>
    <template v-if="result.pages>1">
     <UiButton :disabled="page<=1" @click="search(page-1)">上一页</UiButton>
     {{page}} / {{result.pages}}
     <UiButton :disabled="page>=result.pages" @click="search(page+1)">下一页</UiButton>
    </template>
   </div>
   <p v-if="!result.total">没有匹配资料，可调整关键词或时间范围。</p>
   <div v-if="result.items.length" class="timeline">
    <div v-for="(r,i) in result.items" :key="r.kind+r.id" class="record">
     <input v-model="selected" type="checkbox" :value="i" :disabled="pending" :aria-label="'引用'+r.title">
     <div>
      <div class="meta">{{r.date}}　{{types[r.kind]}}　{{r.names}} <em v-if="r.mention">仅提及</em> <small v-if="r.numbers.length&&['meeting','message'].includes(r.kind)">关联任务 {{r.numbers.map(n=>'#'+n).join('、')}}</small></div>
      <span v-if="r.group==='reconcile'">{{r.title}} · 历史记录待核对</span>
      <RouterLink v-else :to="link(r)">{{r.title}} ›</RouterLink>
      <details v-if="r.excerpt"><summary>{{r.excerpt.slice(0,75)}}</summary><p>{{r.excerpt}}</p></details>
     </div>
     <button v-if="creatable(r)" class="minor" @click="begin(r)">转任务</button>
     <button v-else-if="r.kind==='task'&&store.data?.tasks.some(t=>t.id===r.id&&['todo','doing','waiting'].includes(t.status))" class="minor" @click="begin(r,undefined,'progress')">写进展</button>
    </div>
   </div>
   <div class="bar">
    <UiSelect v-model="mode" :disabled="pending" label="助理模式" :options="modes"/>
    <input v-model="question" :disabled="pending" maxlength="1200" :placeholder="previous?'继续追问当前选中的资料…':'例如，哪些事情答应客户了还没完成？'" aria-label="工作问题" @keydown.enter.prevent="!pending&&selected.length&&ask()">
    <UiButton v-if="pending" @click="controller?.abort()">停止生成</UiButton>
    <UiButton v-else variant="primary" :disabled="!selected.length" @click="ask">生成 · {{selected.length}} 条</UiButton>
    <UiButton @click="begin()">新建任务</UiButton>
   </div>
   <small>只引用本页已选摘要。点开记录可核对节选，日期按任务更新、会议或消息时间筛选，附件按所属任务更新时间。</small>
  </template>
  <div v-if="answers.length" class="answers">
   <div class="bar"><b>{{lastQuestion}} · AI 草稿</b><button class="minor" :disabled="pending" @click="resetConversation">清除上下文</button><span class="flex"></span><UiButton @click="copy">复制含来源的正文</UiButton></div>
   <div v-for="(a,i) in answers" :key="i">
    <p>{{a.text}}</p>
    <span v-if="sourceOf(a).group==='reconcile'">[{{a.ref}}] {{a.evidence}} · 历史记录待核对</span>
    <RouterLink v-else :to="link(sourceOf(a))">[{{a.ref}}] {{a.evidence}} ↗</RouterLink>
    <button v-if="sourceOf(a).kind==='task'" class="minor" @click="begin(sourceOf(a),undefined,'progress')">记录实际进展</button>
    <button v-if="a.task" class="minor" @click="begin(creatable(sourceOf(a))?sourceOf(a):undefined,a)">＋ {{a.task}}</button>
   </div>
  </div>
  <div v-if="edit" ref="editor" class="editor">
   <b>{{edit.operation==='progress'?'记录进展':'确认任务'}} · {{edit.source?.title||'手动新建'}}</b>
   <input aria-label="待确认内容" v-model="edit.title" :placeholder="edit.operation==='progress'?'实际进展':'任务名称'" maxlength="240">
   <template v-if="edit.operation==='create'">
    <div class="bar">
     <UiSelect v-model="edit.projectId" label="项目" :options="[{value:'',label:'自动匹配项目'},...projects]"/>
     <UiDate v-model="edit.dueDate" label="截止日期"/>
    </div>
    <p v-if="related.length">相似任务 <RouterLink v-for="t in related" :key="t.id" :to="{name:'tasks',state:{homeTask:t.id}}">#{{t.number}} {{t.title}}　</RouterLink></p>
   </template>
   <small v-if="edit.source?.kind==='message'">会保留消息原文作为任务描述。</small>
   <div class="bar"><UiButton @click="edit=undefined">取消</UiButton><UiButton variant="primary" :disabled="!edit.title.trim()||store.busy" @click="save">确认保存</UiButton></div>
  </div>
  <p v-if="error" role="alert">{{error}}</p>
 </div>
</details>
</template>
<style scoped>
.assistant{min-width:0;container-type:inline-size;border:1px solid var(--line);background:linear-gradient(105deg,#9280ff12,transparent 75%);border-radius:14px;font-size:14px;overflow-wrap:anywhere;color:var(--text)}
.assistant>summary{display:flex;white-space:nowrap;gap:9px;align-items:center;list-style:none;padding:12px 16px;font-weight:650;cursor:pointer}
.assistant>summary small{min-width:0;overflow:hidden;text-overflow:ellipsis}
.assistant>summary::after{content:'＋';margin-left:auto;color:var(--muted)}.assistant[open]>summary::after{content:'−'}
.star{font-size:18px;color:var(--accent)}.desk,.editor,.answers{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding:0 16px 16px}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.flex,.bar>input{flex:1 1 160px;min-width:0}.flex{flex-basis:0}
.bar>:deep(*){max-width:100%}.desk input:not([type=checkbox]){background:var(--control,#8682ac0c);color:var(--text);font:inherit;border:1px solid var(--line);border-radius:8px;padding:9px 11px;width:100%;box-sizing:border-box}.desk input:focus-visible{outline:2px solid var(--accent);outline-offset:1px}.minor{background:none;border:none;color:var(--accent);font:inherit;cursor:pointer;padding:5px}.minor:hover,a:hover{text-decoration:underline}
.timeline{max-height:clamp(220px,37vh,480px);overflow:auto;overscroll-behavior:contain}
.record{display:grid;grid-template-columns:18px minmax(0,1fr) auto;align-items:start;gap:10px;padding:11px 4px;border-top:1px solid var(--line)}
.record input{accent-color:var(--accent);width:16px;height:16px;margin:2px 0}a{color:inherit;font-weight:550;text-decoration:none}
.meta,small,.record summary{font-size:12px;font-weight:400;color:var(--muted);line-height:1.8}.record summary{cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
p{white-space:pre-wrap;line-height:1.75;margin:0}em,[role=alert]{color:var(--orange,#db9348);font-style:normal}
.answers,.editor{background:#9c8bed10;border-radius:10px;padding:14px}.answers a{color:var(--accent);font-size:12px}
@container (max-width:480px){.assistant>summary small{display:none}.record{grid-template-columns:18px minmax(0,1fr)}.record .minor{grid-column:2;justify-self:start}}
@media(max-width:420px){.assistant>summary small{display:none}}
</style>
