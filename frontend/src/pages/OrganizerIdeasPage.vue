<script setup lang="ts">
import TaskLink from '../components/TaskLink.vue'
import Library from '../components/fieldwork/Library.vue'
import EditRow from '../components/fieldwork/EditRow.vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import { formatDateTime } from '../composables/dates'
import PagedRows from '../components/PagedRows.vue'
import UiSelect from '../components/UiSelect.vue'
import WorkspaceHeader from '../components/WorkspaceHeader.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { organizerApi, type Idea, type Category } from '../api/organizer'
import { useWorkspace } from '../stores/workspace'
const store=useWorkspace(),knowledge=ref(false),excerpt=ref('')
function collected(){excerpt.value='';knowledge.value=true;store.tell('已收录到可复用资料')}
const taskNumber=ref<number|null>(null)
const ideas=ref<Idea[]>([]), categories=ref<Category[]>([])
const quickTitle=ref(''), quickInput=ref<HTMLInputElement|null>(null)
const saved=ref(0)
const query=ref(''), filter=ref('all'), busy=ref(false), error=ref(''), notice=ref(''), loading=ref(true)
const form=ref<{id:string;revision:number;title:string;categoryId:string;tags:string;body:string;url:string}|null>(null)
const categoryForm=ref<{id:string;revision:number;name:string}|null>(null)
const conversion=ref<{row:Idea;title:string;requestKey:string}|null>(null)
const draftTitle=ref<HTMLInputElement>(),categoryName=ref<HTMLInputElement>()
watch([form,conversion],()=>draftTitle.value?.focus(),{flush:'post'})
watch(categoryForm,()=>categoryName.value?.focus(),{flush:'post'})
const manager=ref<HTMLDialogElement>(), confirm=ref('')
const categoryIcons:Record<string,string>={idea:'spark',need:'chat',case:'layers',trend:'target',memo:'note'}
const expanded=ref<string[]>([])
function toggleBody(id:string){
  expanded.value=expanded.value.includes(id)?expanded.value.filter(x=>x!==id):[...expanded.value,id]
}
function manage(){
  confirm.value=''; error.value='';notice.value=''
  manager.value?.showModal()
}
function closeManager(){
  if(busy.value)return
  if(categoryForm.value){categoryForm.value=null;return}
  if(confirm.value){confirm.value='';return}
  manager.value?.close()
}
function changeCategory(c?:Category){
  confirm.value=''
  categoryForm.value=c?{...c}:{id:'',revision:0,name:''}
}

const hasDraft=computed(()=>Boolean(form.value||conversion.value||categoryForm.value))
watch(hasDraft,value=>{store.editing=value},{flush:'sync'})
onUnmounted(()=>{store.editing=false})

const categoryOptions=computed(()=>categories.value.map(c=>({value:c.id,label:c.name})))
const filters=computed(()=>[{value:'all',label:'全部'},...categoryOptions.value,{value:'none',label:'未分类'}])
const shown=computed(()=>ideas.value.filter(r=>(filter.value==='all'||(r.categoryId??'none')===filter.value)&&
  query.value.trim().toLowerCase().split(/\s+/).every(w=>(r.title+' '+r.body+' '+r.tags+' '+r.url).toLowerCase().includes(w))))
const name=(id:string|null)=>categories.value.find(c=>c.id===id)?.name??'未分类'
async function load(){const data=await organizerApi.list();ideas.value=data.ideas;categories.value=data.categories;loading.value=false}
onMounted(async()=>{try{await load()}catch(e){error.value=e instanceof Error?e.message:'暂时无法读取灵感';loading.value=false}})
async function run(fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;error.value='';notice.value='';taskNumber.value=null
  try{await fn()}catch(e){error.value=e instanceof Error?e.message:'操作未完成'}finally{busy.value=false}
}
async function quickSave(){
  const title=quickTitle.value.trim()
  if(!title||loading.value||busy.value||hasDraft.value)return
  const categoryId=filter.value==='all'?(categories.value.find(c=>c.id==='idea')?.id??null):
    filter.value==='none'?null:categories.value.find(c=>c.id===filter.value)?.id??null
  await run(async()=>{
    await organizerApi.save('ideas',{title,categoryId,tags:'',body:'',url:''})
    // Clear only once the write succeeds; a failed reload must not create a second record.
    quickTitle.value='';query.value='';await load();saved.value++;store.tell('灵感已保存')
  })
  quickInput.value?.focus()
}
function edit(r?:Idea){
  conversion.value=null;confirm.value=''
  form.value=r?{...r,categoryId:r.categoryId??''}:{id:'',revision:0,title:'',categoryId:['all','none'].includes(filter.value)?'':filter.value,tags:'',body:'',url:''}
}
function save(){
  const f=form.value;if(!f)return
  void run(async()=>{await organizerApi.save('ideas',{...(f.id?{id:f.id,expectedRevision:f.revision}:{}),
    title:f.title,categoryId:f.categoryId||null,tags:f.tags,body:f.body,url:f.url})
    form.value=null;filter.value=f.categoryId||'none';query.value='';await load();saved.value++;store.tell('灵感已保存')
  })
}
function saveCategory(){
  const f=categoryForm.value;if(!f)return
  void run(async()=>{await organizerApi.save('categories',{...(f.id?{id:f.id,expectedRevision:f.revision}:{}),name:f.name})
    categoryForm.value=null;await load();notice.value='分类已保存'
  })
}
function convert(r:Idea){form.value=null;conversion.value={row:r,title:r.title,requestKey:crypto.randomUUID()}}
function create(){
  const c=conversion.value;if(!c)return
  void run(async()=>{const {task}=await organizerApi.task('ideas',c.row,c.title,c.requestKey)
    conversion.value=null;taskNumber.value=task.number;await store.refresh(true,true)
  })
}
</script>
<template>
  <section class="page collection-page">
    <WorkspaceHeader title="灵感与资料库" kind="ideas" :summary="knowledge?'核对敏感内容后，收录可跨项目复用的经验':loading?'正在读取…':'共 '+ideas.length+' 条记录'">
      <button class="ui-button ui-button--secondary" :disabled="busy||hasDraft" :aria-pressed="knowledge" @click="knowledge=!knowledge">{{knowledge?'返回灵感记录':'可复用资料'}}</button>
      <button v-if="!knowledge" class="ui-button ui-button--secondary" :disabled="loading||busy||hasDraft" @click="manage"><CoreIcon name="tag"/>管理分类</button>
      <button v-if="!knowledge" class="ui-button ui-button--primary" :disabled="loading||busy||hasDraft" @click="edit()"><CoreIcon name="plus"/>新建记录</button>
    </WorkspaceHeader>
    <div v-if="knowledge" class="fw"><Library/></div>
    <template v-else>
    <EditRow v-if="excerpt" kind="card" :content="excerpt" @saved="collected" @cancel="excerpt=''"/>
    <p v-if="error" class="workspace-notice is-error" role="alert">{{ error }}</p>
    <p v-if="taskNumber" class="collection-result" role="status"><CoreIcon name="checkcircle"/>已创建任务 #{{ taskNumber }} <TaskLink :to="{path:'/tasks',query:{q:'#'+taskNumber}}">查看任务</TaskLink></p>
    <dialog ref="manager" class="idea-manager" @close="notice='';error=''" aria-labelledby="category-title" @cancel.prevent="closeManager">
      <div class="section-heading">
        <h2 id="category-title">管理分类</h2>
        <button class="icon-action" aria-label="关闭分类管理" :disabled="busy" @click="closeManager"><CoreIcon name="close"/></button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="notice" role="status">{{ notice }}</p>
      <button v-if="!categoryForm" class="new-category" :disabled="busy" @click="changeCategory()"><CoreIcon name="plus"/>新建分类</button>
      <form v-if="categoryForm" class="category-form" @submit.prevent="saveCategory">
        <label class="ui-field">分类名称<input ref="categoryName" :disabled="busy" v-model="categoryForm.name" required maxlength="30"></label>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" :disabled="busy" @click="categoryForm=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">保存分类</button></div>
      </form>
      <ul class="category-list">
        <li v-for="c in categories" :key="c.id" :data-category="c.id">
          <div class="category-row">
            <strong>{{ c.name }}</strong><small>{{ ideas.filter(r=>r.categoryId===c.id).length }} 条</small>
            <button class="icon-action" :disabled="busy||!!categoryForm" :aria-label="'重命名 '+c.name" title="重命名" @click="changeCategory(c)"><CoreIcon name="edit"/></button>
            <button class="icon-action remove" :disabled="busy||!!categoryForm" :aria-label="'删除分类 '+c.name" title="删除分类" @click="confirm='cat:'+c.id"><CoreIcon name="trash"/></button>
          </div>
        <div v-if="confirm==='cat:'+c.id" class="category-confirm"><span>记录将移至未分类。</span><button class="ui-button ui-button--secondary" :disabled="busy" @click="run(async()=>{await organizerApi.remove('categories',c);confirm='';if(filter===c.id)filter='none';if(form?.categoryId===c.id)form.categoryId='';await load();notice='分类已删除'})">确认删除</button><button class="ui-button ui-button--secondary" @click="confirm=''">取消</button></div>
        </li>
      </ul>
    </dialog>
    <form v-if="form" class="editor-panel" @submit.prevent="save">
      <h2>{{ form.id?'编辑记录':'新建记录' }}</h2>
      <div class="form-grid"><label class="ui-field">标题<input ref="draftTitle" v-model="form.title" required maxlength="120"></label>
        <UiSelect label="分类" v-model="form.categoryId" :options="[{value:'',label:'未分类'},...categoryOptions]" :disabled="busy"/>
        <label class="ui-field">标签<input v-model="form.tags" maxlength="100"></label><label class="ui-field">来源链接<input v-model="form.url" maxlength="2048" type="url"></label>
      </div>
      <label class="ui-field">内容<textarea v-model="form.body" rows="4" maxlength="4000" /></label>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" @click="form=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">保存记录</button></div>
    </form>
    <form v-if="conversion" class="editor-panel" @submit.prevent="create">
      <h2>转成任务</h2><label class="ui-field">任务名称<input ref="draftTitle" v-model="conversion.title" required maxlength="240"></label>
      <p>记录内容、来源链接与标签将保留在任务描述中。</p>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" @click="conversion=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">创建任务</button></div>
    </form>
    <form v-if="!form&&!conversion" class="idea-quick" @submit.prevent="quickSave">
      <CoreIcon name="edit"/>
      <input ref="quickInput" v-model="quickTitle" aria-label="快速记录" required maxlength="120" placeholder="刚刚想到了什么？" :disabled="loading||busy">
      <button type="submit" :disabled="loading||busy||!quickTitle.trim()">快速记录 <span aria-hidden="true">↵</span></button>
    </form>
    <div class="idea-tools">
      <UiSelect v-if="filters.length>8" class="idea-filter" label="灵感分类" compact v-model="filter" :options="filters" :disabled="busy"/>
      <div v-else class="categories" role="group" aria-label="分类筛选">
        <button v-for="c in filters" :key="c.value" :data-category="c.value" :aria-pressed="filter===c.value" :disabled="busy" @click="filter=c.value">
          <CoreIcon v-if="Object.hasOwn(categoryIcons,c.value)" :name="categoryIcons[c.value]"/>{{ c.label }}
        </button>
      </div>
      <label class="idea-search"><CoreIcon name="search"/><input v-model="query" aria-label="搜索灵感" type="search" placeholder="搜索灵感、标签或链接"></label>
    </div>
    <p v-if="loading">正在加载灵感…</p>
    <p v-else-if="!shown.length" class="empty-ideas">{{ query?'没有找到匹配的灵感。':'还没有记录，写下第一个想法吧。' }}</p>
    <PagedRows v-else :rows="shown" :size="9" :reset="JSON.stringify([query,filter,saved])" :disabled="busy" v-slot="{items}">
    <div class="idea-grid">
      <article v-for="r in items" :key="r.id" class="idea-note" :data-category="r.categoryId">
        <header><span>{{ name(r.categoryId) }}</span><time>{{ formatDateTime(r.updatedAt) }}</time></header>
        <h3>{{ r.title }}</h3>
        <template v-if="r.body && r.body.trim()!==r.title.trim()">
          <p class="excerpt">{{ expanded.includes(r.id)?r.body:r.body.slice(0,150) }}{{ r.body.length>150&&!expanded.includes(r.id)?'…':'' }}</p>
          <button v-if="r.body.length>150" class="read-more" :aria-expanded="expanded.includes(r.id)" @click="toggleBody(r.id)">{{ expanded.includes(r.id)?'收起':'展开全文' }}</button>
        </template>
        <div v-if="r.tags" class="tags"><span v-for="(tag,i) in r.tags.split(/[,，、]+/).filter(t=>t.trim())" :key="i">#{{ tag.trim().replace(/^#/,'') }}</span></div>
        <a v-if="r.url" :href="r.url" target="_blank" rel="noopener noreferrer"><CoreIcon name="external"/>打开来源链接</a>
        <div class="note-actions">
          <template v-if="confirm!=='idea:'+r.id">
            <button :disabled="busy||hasDraft" @click="convert(r)"><CoreIcon name="transfer"/>转成任务</button>
            <button :disabled="busy||hasDraft" @click="excerpt=(r.body||r.title).slice(0,6000)">脱敏入库</button>
            <button class="icon-action" :disabled="busy||hasDraft" aria-label="编辑记录" title="编辑记录" @click="edit(r)"><CoreIcon name="edit"/></button>
            <button class="icon-action remove" :disabled="busy||hasDraft" aria-label="删除记录" title="删除记录" @click="confirm='idea:'+r.id"><CoreIcon name="trash"/></button>
          </template>
        <template v-else><button class="ui-button ui-button--secondary" :disabled="busy" @click="run(async()=>{await organizerApi.remove('ideas',r);confirm='';if(form?.id===r.id)form=null;await load();store.tell('记录已删除')})">确认删除</button><button class="ui-button ui-button--secondary" @click="confirm=''">取消</button></template>
          </div>
      </article>
    </div>
    </PagedRows>
    </template>
  </section>
</template>
<style scoped>
[data-category],.idea-note{--ink:var(--accent)}
[data-category=idea]{--ink:#ffc277}
[data-category=need]{--ink:#92caff}
[data-category=case]{--ink:#76dcc1}
[data-category=trend]{--ink:#d3a6ff}
[data-category=memo]{--ink:#f8aab8}
svg{width:16px;height:16px;flex:none}
.idea-quick{
  display:flex;align-items:center;gap:11px;padding:8px 9px 8px 16px;
  background:linear-gradient(100deg,color-mix(in srgb,var(--amber) 6%,var(--panel)),var(--panel) 65%);
  border:1px solid color-mix(in srgb,var(--amber) 22%,var(--line));border-radius:var(--radius)
}
.idea-quick:focus-within{border-color:var(--amber);box-shadow:0 0 0 3px color-mix(in srgb,var(--amber) 10%,transparent)}
.idea-quick svg{width:18px;height:18px;color:var(--amber)}
.idea-quick input,.idea-search input{min-width:0;flex:1;padding:8px 0;background:none;color:inherit;border:none;outline:none}
.idea-quick input,.idea-quick button{height:36px;min-height:36px}
.idea-quick input{font-size:15px}
.idea-quick input::placeholder{color:var(--muted)}
.idea-quick button{padding:0 13px;color:#301f10;background:var(--amber);font-weight:600;border:0;border-radius:8px;cursor:pointer}
.idea-quick button:enabled:hover{background:color-mix(in srgb,var(--amber) 75%,white)}
.idea-quick button:disabled{opacity:1;color:#cebaa6;background:#39302c;cursor:default}
.idea-quick button span{margin-left:6px}
.idea-tools,.categories,.category-confirm,.tags,.note-actions,.category-row,.idea-note header{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.idea-tools,.idea-note header{justify-content:space-between}
.categories{gap:4px;min-width:0;max-height:112px;overflow:auto}
.categories button,.icon-action,.note-actions button,.read-more,.idea-note a,.idea-note header span,.new-category,.idea-search{display:inline-flex;gap:6px;align-items:center;border:0;background:none;color:var(--muted);border-radius:7px;font-size:13px;padding:8px;cursor:pointer;overflow-wrap:anywhere;text-align:left}
.categories button svg,.idea-note header span,.read-more,.idea-note a{color:var(--ink)}
.categories button[aria-pressed=true]{background:color-mix(in srgb,var(--ink) 15%,transparent);color:var(--ink)}
.categories button[aria-pressed=false]:hover,.icon-action:hover,.note-actions button:hover{background:var(--surface-raised);color:var(--focus)}
.idea-filter{flex:1 1 150px;min-width:0;max-width:280px}
.idea-search{border:1px solid var(--line);padding:0 10px;cursor:text;flex:1 1 184px;max-width:245px;height:35px}
.idea-search:focus-within{border-color:var(--accent)}
.idea-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,296px),1fr));gap:16px;align-items:start}
.idea-note{display:grid;min-width:0;gap:12px;overflow-wrap:anywhere;padding:17px 18px 10px;border-radius:12px;border:1px solid color-mix(in srgb,var(--ink) 18%,var(--line));background:color-mix(in srgb,var(--ink) 6%,var(--panel))}
.idea-note h3,.excerpt{margin:0}
.idea-note h3{font-size:17px;line-height:1.5}
.idea-note header span,.idea-note a,.read-more{padding:0;justify-self:start}
.idea-note time,.tags{color:var(--muted);font-size:12px}
.excerpt{white-space:pre-wrap;line-height:1.75;color:#d5d3df;font-size:14px}
.note-actions{gap:2px;border-top:1px solid #ffffff16;padding-top:6px}
.note-actions button:first-child{margin-right:auto;padding-left:0}
.note-actions button:first-child:hover{background:none}
.note-actions .remove:hover,.remove:hover,.category-confirm .ui-button:first-of-type{color:var(--red)}
.empty-ideas{color:var(--muted);text-align:center;padding-block:34px}
.idea-manager{width:min(462px,calc(100vw - 24px));max-height:85dvh;padding:20px;background:var(--panel);color:inherit;border:1px solid var(--line);border-radius:14px;box-shadow:0 24px 70px #0006}
.idea-manager::backdrop{background:#080812b5}
.idea-manager[open]{display:flex;flex-direction:column}
.idea-manager[open]>*{flex:none}
.idea-manager[open] .category-list{flex:1 1 auto;min-height:80px;overflow:auto;overscroll-behavior:contain}
.category-list{padding:0;margin:10px 0 0;list-style:none}
.category-list li{border-top:1px solid var(--line);padding-block:8px}
.category-row strong{font-weight:500;flex:1;overflow-wrap:anywhere;min-width:0}
.category-row small{color:var(--muted);margin-right:10px}
.category-form{display:grid;gap:8px}
.category-confirm{font-size:13px;justify-content:flex-end}
.new-category{color:var(--focus)}
@container (max-width:760px){
  .idea-search{flex-basis:100%;max-width:none}
}
@media(max-width:640px){
  .idea-quick{padding:7px 8px 7px 11px;gap:8px}
  .idea-quick input{font-size:14px}
  .idea-quick button{font-size:12px;padding:8px}
  .idea-quick button span{display:none}
  .categories button{padding:6px}
  .idea-manager{padding:14px}
}
@media(max-width:600px){.idea-tools .idea-filter,.idea-tools .idea-search{max-width:100%;width:100%;flex-basis:100%}}
</style>
