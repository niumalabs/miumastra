<script setup lang="ts">
import TaskLink from '../components/TaskLink.vue'
import PagedRows from '../components/PagedRows.vue'
import CollectionSearch from '../components/CollectionSearch.vue'
import UiSelect from '../components/UiSelect.vue'
import WorkspaceHeader from '../components/WorkspaceHeader.vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { organizerApi, type TaskTemplate } from '../api/organizer'
import { useWorkspace } from '../stores/workspace'
const store=useWorkspace()
const taskNumber=ref<number|null>(null)
const all=ref<TaskTemplate[]>([]), error=ref(''), busy=ref(false), loading=ref(true)
const empty=()=>({id:'',name:'',title:'',listId:'',projectId:'',priority:'none',dueAfter:'',tags:'',notes:'',steps:'',revision:0})
const form=ref<ReturnType<typeof empty>|null>(null)
const draft=ref<{row:TaskTemplate;title:string;requestKey:string}|null>(null)
const firstField=ref<HTMLInputElement>()
let opener:HTMLElement|null=null
const remove=ref('')
const expanded=ref(new Set<string>())
const previewSize=3
function toggleSteps(id:string){
  if(expanded.value.has(id))expanded.value.delete(id)
  else expanded.value.add(id)
}
const hasDraft=computed(()=>Boolean(form.value||draft.value))
watch(hasDraft,value=>{store.editing=value},{flush:'sync'})
watch(hasDraft,open=>{
  if(open){
    const field=firstField.value
    field?.focus({preventScroll:true})
    if(field){
      const {top,bottom}=field.getBoundingClientRect()
      if(top<0||bottom>window.innerHeight)field.form?.scrollIntoView({block:'start'})
    }
  }else{
    if(!busy.value&&opener?.isConnected)opener.focus()
    opener=null
  }
},{flush:'post'})
onUnmounted(()=>{store.editing=false})

const priorityLabels:Record<string,string>={low:'低优先级',medium:'中优先级',high:'高优先级'}
function templateMeta(t:TaskTemplate){
  const list=store.data?.lists.find(r=>r.id===t.listId&&!r.archivedAt&&!r.deletedAt)?.name
  const project=store.data?.projects.find(r=>r.id===t.projectId&&!r.archivedAt&&!r.deletedAt)?.name
  const due=t.dueAfter===null?'':t.dueAfter===0?'当天截止':'套用后 '+t.dueAfter+' 天截止'
  return [project,list!==project&&list,priorityLabels[t.priority],due].filter(Boolean).join(' · ')
}
const query=ref(''),saved=ref(0)
const filtered=computed(()=>{
  const terms=query.value.trim().toLowerCase().split(/\s+/)
  return all.value.filter(t=>{
    const text=[t.name,t.title,t.notes,t.tags,...t.steps].join(' ').toLowerCase()
    return terms.every(term=>text.includes(term))
  })
})
const groups=computed(()=>[
  {name:'我的模板',rows:filtered.value.filter(t=>t.revision>0)},
  {name:'内置模板',rows:filtered.value.filter(t=>t.revision===0)}
].filter(group=>group.rows.length))
const templateIcons:Record<string,string>={
  'builtin:discovery':'chat','builtin:bid':'checkcircle','builtin:poc':'target','builtin:weekly':'report',
}
async function load(){all.value=(await organizerApi.list()).templates;loading.value=false}
onMounted(async()=>{try{await load()}catch(e){error.value=String(e instanceof Error?e.message:e);loading.value=false}})
async function run(fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=true; error.value='';taskNumber.value=null
  try{await fn()}catch(e){error.value=e instanceof Error?e.message:'操作未完成'}finally{busy.value=false}
}
function edit(event:MouseEvent,t?:TaskTemplate){
  opener=event.currentTarget as HTMLElement
  draft.value=null;remove.value=''
  form.value=t?{...t,listId:t.listId??'',projectId:t.projectId??'',dueAfter:t.dueAfter===null?'':String(t.dueAfter),steps:t.steps.join('\n')}:empty()
}
function save(){
  const f=form.value;if(!f)return
  void run(async()=>{
    await organizerApi.save('templates',{...(f.id?{id:f.id,expectedRevision:f.revision}:{}),name:f.name,title:f.title,
      listId:f.listId||null,projectId:f.projectId||null,priority:f.priority,notes:f.notes,tags:f.tags,
      dueAfter:f.dueAfter===''?null:Number(f.dueAfter),steps:f.steps.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)})
    form.value=null;await load();query.value='';saved.value++;store.tell('模板已保存')
  })
}
function start(event:MouseEvent,t:TaskTemplate){
  opener=event.currentTarget as HTMLElement
  remove.value=''
  form.value=null
  draft.value={row:t,title:t.title||t.name,requestKey:crypto.randomUUID()}
}
function create(){
  const d=draft.value;if(!d)return
  void run(async()=>{const {task}=await organizerApi.task('templates',d.row,d.title,d.requestKey);draft.value=null;taskNumber.value=task.number;await store.refresh(true,true)})
}
function deleteTemplate(t:TaskTemplate){
  void run(async()=>{
    await organizerApi.remove('templates',t)
    expanded.value.delete(t.id)
    remove.value=''
    await load()
    store.tell('模板已删除')
  })
}
</script>
<template>
  <section class="page collection-page">
    <WorkspaceHeader class="template-heading" title="任务模板" summary="预设项目、清单和子任务，方便复用" kind="templates">
      <button class="ui-button ui-button--primary" :disabled="busy || hasDraft" @click="edit($event)"><CoreIcon name="plus"/>新建模板</button>
    </WorkspaceHeader>
    <p v-if="error" class="workspace-notice is-error" role="alert">{{ error }}</p>
    <p v-if="taskNumber" class="collection-result" role="status"><CoreIcon name="checkcircle"/>已创建任务 #{{ taskNumber }} <TaskLink :to="{path:'/tasks',query:{q:'#'+taskNumber}}">查看任务</TaskLink></p>
    <p v-if="loading">正在加载模板…</p>
    <form v-if="form" class="editor-panel template-editor" @submit.prevent="save">
      <h2>{{ form.id?'编辑模板':'新建模板' }}</h2>
      <div class="form-grid">
        <label class="ui-field">模板名称<input ref="firstField" v-model="form.name" required maxlength="60"></label>
        <label class="ui-field">默认任务名称<input v-model="form.title" maxlength="120" placeholder="留空时使用模板名称"></label>
        <UiSelect label="默认清单" v-model="form.listId" :options="[{value:'',label:'收集箱'},...(store.data?.lists??[]).filter(row=>!row.archivedAt&&!row.deletedAt).map(row=>({value:row.id,label:row.name}))]" :disabled="busy"/>
        <UiSelect label="默认项目" v-model="form.projectId" :options="[{value:'',label:'未分配'},...(store.data?.projects??[]).map(row=>({value:row.id,label:row.name}))]" :disabled="busy"/>
        <UiSelect label="优先级" v-model="form.priority" :options="[{value:'none',label:'普通'},{value:'low',label:'低'},{value:'medium',label:'中'},{value:'high',label:'高'}]" :disabled="busy"/>
        <label class="ui-field">套用后几天截止<input :value="form.dueAfter" @input="form.dueAfter=($event.target as HTMLInputElement).value" type="number" min="0" max="365" step="1" placeholder="0 表示当天，可留空"></label>
        <label class="ui-field">标签<input v-model="form.tags" maxlength="100"></label>
      </div>
      <div class="form-grid template-notes">
        <label class="ui-field">备注<textarea v-model="form.notes" maxlength="3000" rows="4" /></label>
        <label class="ui-field">子任务<textarea v-model="form.steps" maxlength="3630" rows="4" placeholder="每行一项，最多 30 项" /></label>
      </div>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" :disabled="busy" @click="form=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">保存模板</button></div>
    </form>
    <form v-if="draft" class="editor-panel" @submit.prevent="create">
      <h2>套用「{{ draft.row.name }}」</h2><label class="ui-field">任务名称<input ref="firstField" v-model="draft.title" required maxlength="240"></label>
      <p v-if="draft.row.dueAfter!==null">{{ draft.row.dueAfter===0?'当天截止':'套用后 '+draft.row.dueAfter+' 天截止' }}</p>
      <ul v-if="draft.row.steps.length"><li v-for="(step,index) in draft.row.steps" :key="index">{{ step }}</li></ul>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" :disabled="busy" @click="draft=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">创建任务</button></div>
    </form>
    <CollectionSearch v-if="all.length" v-model="query" label="搜索模板、备注或子任务" :count="filtered.length"/>
    <p v-if="!loading&&!error&&!groups.length" class="muted">{{query?'没有匹配的模板，请更换关键词。':'暂无模板'}}</p>
    <div class="template-group" v-for="group in groups" :key="group.name">
      <h2>{{ group.name }} <small>{{ group.rows.length }}</small></h2>
      <PagedRows :rows="group.rows" :size="9" :reset="JSON.stringify([query,saved])" :disabled="busy" v-slot="{items}">
      <div class="collection-grid template-grid">
        <article v-for="t in items" :key="t.id" class="editor-panel" :data-template="t.revision?'personal':t.id">
          <header>
            <CoreIcon v-if="templateIcons[t.id]" :name="templateIcons[t.id]"/>
            <div><h3>{{ t.name }}</h3><p v-if="templateMeta(t)" class="muted">{{ templateMeta(t) }}</p></div>
          </header>
          <ul v-if="t.steps.length" class="template-preview">
            <li v-for="(step,index) in expanded.has(t.id)?t.steps:t.steps.slice(0,previewSize)" :key="index">{{ step }}</li>
          </ul>
          <div v-if="remove===t.id" class="record-actions">
            <button class="ui-button ui-button--danger" :disabled="busy" @click="deleteTemplate(t)">确认删除</button>
            <button class="ui-button ui-button--secondary" :disabled="busy" @click="remove=''">取消</button>
          </div>
          <div v-else class="record-actions">
            <button class="ui-button ui-button--secondary" :disabled="busy || hasDraft" @click="start($event,t)">套用模板<CoreIcon v-if="!t.revision" name="right"/></button>
            <button v-if="t.steps.length>previewSize" class="step-toggle" :aria-expanded="expanded.has(t.id)" @click="toggleSteps(t.id)">
              {{ expanded.has(t.id)?'收起':'另有 '+(t.steps.length-previewSize)+' 项' }}<CoreIcon name="down"/>
            </button>
            <span v-if="t.revision" class="template-tools">
              <button aria-label="编辑模板" title="编辑模板" :disabled="busy || hasDraft" @click="edit($event,t)"><CoreIcon name="edit"/></button>
              <button aria-label="删除模板" title="删除模板" :disabled="busy || hasDraft" @click="remove=t.id"><CoreIcon name="trash"/></button>
            </span>
          </div>
        </article>
      </div>
      </PagedRows>
    </div>
  </section>
</template>
<style scoped>
.template-editor{container-type:inline-size}
.template-editor .form-footer{margin:0;padding-top:14px;border-top:1px solid var(--line)}
@container (max-width:560px){
  .template-heading :deep(.page-heading-copy p){display:none}
}
@container (min-width:680px){
  .template-editor > .form-grid:first-of-type{grid-template-columns:repeat(6,minmax(0,1fr))}
  .template-editor > .form-grid:first-of-type > :deep(.ui-field){grid-column:span 3}
  .template-editor > .form-grid:first-of-type > :deep(.ui-field:nth-child(n+5)){grid-column:span 2}
  .template-notes{grid-template-columns:repeat(2,minmax(0,1fr))}
}
.template-group :deep(.rows-start){margin-bottom:12px}
.template-group :deep(.rows-end){margin-top:12px}
.template-group > h2{margin-bottom:12px}
.template-group h2 small{font-size:12px;color:var(--muted);margin-inline-start:5px}
[data-template="builtin:discovery"]{--tint:var(--blue)}
[data-template="builtin:bid"]{--tint:var(--amber)}
[data-template="builtin:poc"]{--tint:var(--green)}
[data-template="builtin:weekly"]{--tint:var(--orchid)}
.template-grid{--tint:var(--accent)}
.template-grid article{
  background:linear-gradient(135deg,color-mix(in srgb,var(--tint) 8%,var(--panel)),var(--panel) 62%);
  border-color:color-mix(in srgb,var(--tint) 15%,var(--line))
}
.template-grid header{display:flex;gap:10px;align-items:center}
.template-grid header svg{flex:none;width:34px;height:34px;padding:7px;border-radius:9px;color:var(--tint);background:color-mix(in srgb,var(--tint) 13%,transparent)}
.template-grid header p{margin-top:2px}
.template-preview{list-style:none;margin:2px 0 4px;padding:0;font-size:13px;line-height:1.6;color:#d6d3e1}
.template-preview li{position:relative;padding-left:16px}
.template-preview li::before{content:'';position:absolute;top:.62em;left:3px;width:5px;height:5px;background:var(--tint);border-radius:50%;opacity:.72}
.template-preview li+li{margin-top:4px}
.record-actions svg{width:13px;height:13px}
.record-actions .template-tools{margin-inline-start:auto;gap:2px}
.template-tools button{display:grid;place-items:center;width:28px;height:30px;background:none;border:0;border-radius:7px;color:var(--muted);cursor:pointer}
.template-tools svg{width:16px;height:16px}
.template-tools button:enabled:hover{color:var(--focus);background:var(--surface-raised)}
.template-tools button:last-child:enabled:hover{color:var(--red)}
.step-toggle{display:inline-flex;align-items:center;gap:4px;margin-inline-start:auto;padding:6px 2px;background:none;border:0;color:var(--muted);font-size:12px;border-radius:5px;cursor:pointer}
.step-toggle:hover,.step-toggle[aria-expanded=true]{color:var(--focus)}
.step-toggle[aria-expanded=true] svg{transform:rotate(180deg)}
</style>
