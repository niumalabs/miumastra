<script setup lang="ts">
import {computed,ref,nextTick,onMounted,onBeforeUnmount,watch} from 'vue'
import {salesApi,reference,type Clause,type Doc,type Page,type Part,type Reference} from '../../api/sales'
import {attachmentDownloadPath} from '../../api/attachment-commands'
import {useConfirm} from '../use-confirm'
import {useWorkspace} from '../../stores/workspace'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import UiButton from '../UiButton.vue'
import PaginationBar from '../PaginationBar.vue'
import {errorText} from './model'
const props=defineProps<{projectId:string;initialId?:string;initialPart?:number}>()
const emit=defineEmits<{imported:[id:string];cite:[ref:Reference,kind:'log'|'assignment'|'bid']}>()
const store=useWorkspace(),confirm=useConfirm(),files=ref<Doc[]>([]),active=ref<Doc>()
const results=ref<HTMLElement>(),anchor=ref<number>()
const q=ref(''),query=ref(''),status=ref(''),error=ref(''),working=ref(''),busy=ref(false)
const mode=ref<'text'|'bid'>('text'),selected=ref<string[]>([])
const page=ref<Page<Part>>(),clauses=ref<Page<Clause>>()
const current=computed(()=>mode.value==='text'?page.value:clauses.value)
const pending=computed(()=>files.value.filter(f=>f.supported&&!f.count))
const levels:Record<string,string>={mandatory:'重点',scored:'评分',general:'一般'}
const size=(n:number)=>n<1024*1024?Math.max(1,Math.ceil(n/1024))+' KB':(n/1024/1024).toFixed(1)+' MB'
const controller=new AbortController()
let batch:AbortController|undefined
async function command(fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;error.value='';status.value=''
  try{await fn()}
  catch(e){error.value=errorText(e)}
  finally{busy.value=false}
}
async function load(){
  files.value=await salesApi.documents(props.projectId)
  active.value=files.value.find(f=>f.id===(active.value?.id||props.initialId))||files.value[0]
}
async function find(n=1){
  const doc=active.value
  page.value=clauses.value=undefined
  selected.value=[]
  if(!doc?.count)return
  if(mode.value==='bid')clauses.value=await salesApi.clauses(doc,query.value,n)
  else page.value=await salesApi.read(doc,query.value,n)
}
function search(n=1){
  anchor.value=undefined
  void command(async()=>{if(n===1)query.value=q.value;await find(n)})
}
function open(doc:Doc,target:'text'|'bid'='text'){
  anchor.value=undefined
  void command(async()=>{active.value=doc;mode.value=target;q.value=query.value='';await find()})
}
async function build(docs:Doc[]){
  await command(async()=>{
    batch=new AbortController()
    const ctl=batch
    const problems:string[]=[]
    let count=0
    try{
      const {extractDocument}=await import('./read-document')
      for(const [i,doc] of docs.entries()){
        if(ctl.signal.aborted||controller.signal.aborted)break
        working.value=(i+1)+' / '+docs.length+' · '+doc.name
        try{
          const parts=await extractDocument(doc,ctl.signal)
          const saved=await salesApi.index(doc,parts,ctl.signal)
          doc.count=saved.count
          count++
        }catch(e){
          if(ctl.signal.aborted)break
          problems.push(doc.name+' · '+errorText(e))
        }
      }
      status.value=(ctl.signal.aborted?'已停止，':'')+'已为 '+count+' 份附件建立索引。'
      error.value=problems.join('\n')
      if(!controller.signal.aborted){await load();await find()}
    }finally{working.value='';batch=undefined}
  })
}
async function remove(doc:Doc){
  if(!await confirm('仅移除本机的「'+doc.name+'」文字索引？原附件会保留，相关引用需要重建索引后才能核对。','移除索引'))return
  void command(async()=>{await salesApi.remove(doc);await load();await find()})
}
async function importSelected(){
  const doc=active.value
  if(!doc||!clauses.value||!selected.value.length||!await confirm('新增 '+selected.value.length+' 条待核对条款？重点和评分标记由原文初筛，请逐条复核。'))return
  void command(async()=>{
    const {ids}=await salesApi.import(doc,query.value,clauses.value!.page,selected.value)
    store.tell('已添加 '+ids.length+' 条投标条款。')
    emit('imported',ids[0]||'')
  })
}
function cite(part:Part,kind:'log'|'assignment'|'bid'){
  void command(async()=>{
    const hit=(await salesApi.sources({kind:'attachment',projectId:props.projectId,id:active.value!.id,position:part.position})).items[0]
    if(!hit)throw Error('附件已变化，请刷新。')
    const i=query.value?part.text.toLowerCase().indexOf(query.value.toLowerCase()):0
    const start=Math.max(0,i-100)
    emit('cite',reference(hit,part.text.slice(start,start+550)),kind)
  })
}
function refresh(){void command(async()=>{await load();await find()})}
function locate(){
  void command(async()=>{
    await load()
    anchor.value=undefined
    if(props.initialId){
      const file=files.value.find(d=>d.id===props.initialId)
      if(!file){active.value=undefined;throw Error('引用的文件已移除或不属于本项目。请选择其他文件。')}
      active.value=file
    }
    q.value=query.value='';mode.value='text'
    const index=props.initialPart
    if(!active.value?.count||index==null||!Number.isSafeInteger(index)||index<0){await find();return}
    if(index>=active.value.count){await find();throw Error('段落已经变化，请核对原件。')}
    await find(Math.floor(index/20)+1)
    anchor.value=index
    await nextTick()
    const hit=results.value?.querySelector<HTMLElement>('[data-hit=true]')
    if(hit&&results.value)results.value.scrollTop=hit.getBoundingClientRect().top-results.value.getBoundingClientRect().top
    hit?.focus({preventScroll:true})
  })
}
onMounted(locate)
watch([()=>props.initialId,()=>props.initialPart],locate)
onBeforeUnmount(()=>{controller.abort();batch?.abort()})
</script>
<template>
  <section class="documents">
    <header class="doc-row">
      <h2><WorkspaceIcon name="folder"/>项目资料 <small v-if="files.length">{{files.length}} 份</small></h2>
      <div class="doc-row">
        <UiButton :disabled="busy" @click="refresh"><WorkspaceIcon name="restart"/>刷新</UiButton>
        <UiButton v-if="pending.length" variant="primary" :disabled="busy" @click="build(pending)">索引未处理附件 · {{pending.length}}</UiButton>
      </div>
    </header>
    <div v-if="working" class="doc-row" role="status"><span>正在读取 {{working}}</span><UiButton @click="batch?.abort()">停止</UiButton></div>
    <p v-if="error" class="problem" role="alert">{{error}}</p>
    <p v-if="status" role="status">{{status}}</p>
    <div v-if="files.length" class="doc-body">
      <aside aria-label="附件列表">
        <button v-for="doc in files" type="button" :key="doc.id" :aria-pressed="active?.id===doc.id" :disabled="busy" @click="open(doc)">
          <span>{{doc.name}}</span><small>#{{doc.number}} · {{size(doc.size)}} · {{doc.count?doc.count+' 段':doc.supported?'待建索引':'仅下载'}}</small>
        </button>
      </aside>
      <div v-if="active" class="reader">
        <header class="doc-row">
          <strong>{{active.name}}</strong>
          <div class="doc-row">
            <a :href="attachmentDownloadPath(active.id)" download>下载原件</a>
            <button v-if="active.supported" :disabled="busy" @click="build([active])">{{active.count?'重建索引':'建立索引'}}</button>
            <button v-if="active.count" :disabled="busy" @click="remove(active)">移除索引</button>
          </div>
        </header>
        <template v-if="active.count">
          <form class="doc-row" @submit.prevent="search()">
            <div class="modes">
              <button type="button" :aria-pressed="mode==='text'" :disabled="busy" @click="open(active)">正文</button>
              <button type="button" :aria-pressed="mode==='bid'" :disabled="busy" @click="open(active,'bid')">条款提取</button>
            </div>
            <input v-model.trim="q" type="search" maxlength="180" aria-label="搜索文档正文" placeholder="搜索当前文档" :disabled="busy">
            <UiButton type="submit" :disabled="busy">检索</UiButton>
          </form>
          <div v-if="mode==='bid'" class="doc-row">
            <small>初筛 {{clauses?.total||0}} 条，勾选本页原文后导入。请核对重点标记。</small>
            <UiButton variant="primary" :disabled="busy||!selected.length" @click="importSelected">添加条款 · {{selected.length}}</UiButton>
          </div>
          <p v-if="!busy&&!current?.total">没有匹配的内容，试试原文中的关键词。</p>
          <div class="results" ref="results" :key="(current?.page||0)+mode+query">
            <article v-for="part in page?.items" :key="part.position" :data-hit="part.position===anchor" tabindex="-1">
              <div class="doc-row"><strong>{{part.location}}</strong><div class="doc-row">
                <button :disabled="busy" @click="cite(part,'log')">记工作</button><button :disabled="busy" @click="cite(part,'assignment')">委派</button><button :disabled="busy" @click="cite(part,'bid')">引用为条款</button>
              </div></div><p>{{part.text}}</p>
            </article>
            <label v-for="(c,i) in clauses?.items" :key="c.key+i">
              <input v-model="selected" type="checkbox" :value="c.key" :disabled="busy||c.imported||c.clause.length>5000">
              <span><small :class="c.level">{{levels[c.level]}} · {{c.origin}} {{c.imported?'· 已添加':c.clause.length>5000?'· 请手动选段':''}}</small>{{c.clause}}</span>
            </label>
          </div>
          <PaginationBar v-if="current" :page="current.page" :pages="current.pages" :total="current.total" :disabled="busy" @change="search"/>
        </template>
        <p v-else>{{active.supported?'建立本机索引后，可在工作助理检索正文，并引用段落或提取投标条款。':'此文件支持下载，暂不支持正文检索。'}}</p>
      </div>
    </div>
    <div v-else-if="busy" role="status" class="doc-loading">正在读取项目资料…</div>
    <section v-else-if="!error" class="doc-empty">
      <div class="files-mark" aria-hidden="true">
        <WorkspaceIcon name="report"/><WorkspaceIcon name="note"/><WorkspaceIcon name="folder"/>
      </div>
      <div>
        <h3>还没有项目附件</h3>
        <p>在项目任务里添加附件后，可以在这里检索正文、引用原文或提取投标条款。</p>
        <div class="add-files">
          <RouterLink class="ui-button ui-button--primary" :to="{name:'tasks',query:{project:projectId,create:'1'}}"><WorkspaceIcon name="plus"/>新建带附件的任务</RouterLink>
          <RouterLink v-if="store.data?.tasks.some(t=>t.projectId===projectId&&!t.deletedAt)" class="ui-button" :to="{name:'tasks',query:{project:projectId}}">查看已有任务<WorkspaceIcon name="right"/></RouterLink>
        </div>
      </div>
    </section>
    <div class="formats">
      <div><WorkspaceIcon name="note"/>支持格式</div>
      <div class="kinds"><span v-for="ext in ['DOCX','XLSX','PPTX','文本型 PDF','TXT','MD','CSV']" :key="ext">{{ext}}</span></div>
      <small>索引仅保存在本机。图片和扫描件需先识别文字。</small>
    </div>
  </section>
</template>
<style scoped>
.documents,.reader{min-width:0;display:grid;gap:14px;font-size:13px;align-content:start;line-height:1.7;overflow-wrap:anywhere}
.documents{container-type:inline-size}
.doc-row,.modes{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;min-width:0}
.doc-row input{flex:1 1 130px;min-width:80px;max-width:100%}
.doc-body{display:grid;grid-template-columns:minmax(170px,27%) minmax(0,1fr);gap:20px}
aside{max-height:560px;overflow:auto;border-right:1px solid var(--line);padding-right:14px}
h2{font-size:17px;margin:0}
small,p{color:var(--muted);font-size:12px;margin:0;white-space:pre-wrap}
button:not(.ui-button),a:not(.ui-button){font:inherit;color:var(--accent);border:0;background:none;cursor:pointer;padding:3px 0;text-decoration:none}
button:not(.ui-button):hover,a:not(.ui-button):hover{color:var(--text)}
aside button:not(.ui-button){display:grid;text-align:left;width:100%;padding:10px;color:var(--text);border-radius:9px;gap:4px}
aside button[aria-pressed=true]:not(.ui-button),.modes button[aria-pressed=true]:not(.ui-button){background:color-mix(in srgb,var(--accent) 13%,transparent);color:var(--accent)}
.modes{gap:3px}
.modes button:not(.ui-button){padding:6px 9px;color:var(--muted);border-radius:6px}
.results{overflow-y:auto;max-height:55vh;scrollbar-gutter:stable}
article,label{display:block;padding:12px 6px;border-top:1px solid var(--line);line-height:1.8}
article[data-hit=true]{background:color-mix(in srgb,var(--accent) 10%,transparent);box-shadow:inset 3px 0 var(--accent);padding-inline:12px;outline-offset:-2px}
article p{font-size:14px;color:var(--text);margin:5px 0;white-space:pre-wrap}
article strong{color:var(--muted);font-size:12px}
label{display:flex;gap:10px;cursor:pointer}label small{display:block}
label input{flex:none;margin-top:3px}
.mandatory,.problem{color:var(--red)}
.scored{color:var(--amber)}
svg{width:16px;height:16px;flex:none}
h2,.formats>div,.add-files{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
h2 svg{color:var(--accent);width:19px;height:19px}
h2 small{font-weight:500}
.doc-empty,.doc-body{border:1px solid var(--line);border-radius:12px;background:var(--surface);padding:16px}
.doc-empty{display:flex;align-items:center;gap:clamp(24px,5cqi,60px);padding:clamp(26px,5cqi,56px);
 background:linear-gradient(110deg,color-mix(in srgb,var(--blue) 8%,var(--surface)),var(--surface) 65%)}
.doc-empty h3{font-size:17px;margin:0 0 5px}
.doc-empty p{font-size:13px;line-height:1.8}
.add-files{margin-top:18px}
.add-files a{font-size:13px;text-decoration:none}
.add-files a:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.files-mark{position:relative;flex:none;width:106px;height:92px;color:var(--blue);isolation:isolate}
.files-mark svg{position:absolute;stroke-width:1.3px;width:52px;height:60px;top:0;left:17px;transform:rotate(-14deg);fill:var(--surface)}
.files-mark svg:nth-child(2){left:43px;transform:rotate(12deg);color:var(--green)}
.files-mark svg:last-child{inset:9px 0 auto;width:104px;height:92px;transform:none;stroke-width:1.1px;color:var(--accent);fill:color-mix(in srgb,var(--accent) 28%,var(--surface))}
.formats{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;align-items:center;font-size:12px;color:var(--muted);padding:4px 2px}
.formats small{grid-column:2}
.formats .kinds{gap:5px}
.kinds span{border-radius:5px;padding:2px 7px;background:var(--surface);color:var(--muted);font-size:11px}
.doc-loading{color:var(--muted);padding:16px}
@container(max-width:540px){
 .doc-empty{flex-direction:column;text-align:center;gap:12px;padding:20px 14px}
 .add-files{justify-content:center}
 .formats{grid-template-columns:minmax(0,1fr)}
 .formats small{grid-column:1}
 .doc-body{padding:12px}
}
@container(max-width:680px){.doc-body{grid-template-columns:1fr}aside{border-right:0;padding:0;max-height:138px}}
</style>
