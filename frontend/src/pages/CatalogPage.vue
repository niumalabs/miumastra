<script setup lang="ts">
import {matchesTaskQuery} from '../composables/task-views'
import TaskLink from '../components/TaskLink.vue'
import SalesHub from '../components/sales/SalesHub.vue'
import {sections,type Section} from '../components/sales/model'
import WorkPlan from '../components/WorkPlan.vue'
import AssignmentReview from '../components/AssignmentReview.vue'
import WorkAssistant from '../components/WorkAssistant.vue'
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { CatalogEntry, CatalogKind, ProjectInput } from '../api/types'
import { catalogTasks,catalogOverviewModel,projectTaskSlices } from '../workbench/catalog/project-model'
import { listColors } from '../workbench/catalog/list-colors'
import { listTint, type CatalogIcon } from '../workbench/catalog/name-mark'
import { taskViewFields } from '../composables/task-views'
import { useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import ProjectPanorama from '../components/ProjectPanorama.vue'
import ListOverviewCard from '../components/ListOverviewCard.vue'
import CatalogHero from '../components/CatalogHero.vue'
import WorkspaceEmblem from '../components/WorkspaceEmblem.vue'
import WorkspaceHeader from '../components/WorkspaceHeader.vue'
import PagedRows from '../components/PagedRows.vue'
import CollectionSearch from '../components/CollectionSearch.vue'
import ProjectOverviewCard from '../components/ProjectOverviewCard.vue'
import UiField from '../components/UiField.vue'
import EmptyState from '../components/EmptyState.vue'
import CatalogIconPicker from '../components/CatalogIconPicker.vue'
import ProjectEditor from '../components/ProjectEditor.vue'
import StatusBadge from '../components/StatusBadge.vue'

const props = defineProps<{ kind: CatalogKind }>()
const store = useWorkspace(),route=useRoute(),router=useRouter()
const projectStates={planned:'待启动',active:'进行中',paused:'已暂停',completed:'已完成'}
const filter=ref('all')
const showLate=ref(false)
const byId=computed(()=>new Map((store.data?.tasks??[]).map(task=>[task.id,task])))
const live=computed(()=>catalogTasks((store.data?.tasks??[]).map(taskViewFields),store.data?.lists??[]))
const overview=computed(()=>catalogOverviewModel(store.data?.projects??[],live.value,store.minute))
const lateTasks=computed(()=>overview.value.lateTasks.map(t=>byId.value.get(t.id)!))
const unassigned=computed(()=>overview.value.unassigned)
const projectSection=computed<Section>(()=>typeof route.query.section==='string'&&Object.hasOwn(sections,route.query.section)?route.query.section as Section:'overview')
const scope=computed(()=>rows.value.find(row=>row.id===route.query.project))
const listTab=ref<'active'|'archived'>('active')
const colorNames=['藤紫','雾蓝','杏橙','薄荷绿','丁香粉','珊瑚红']
const listDialog=ref<HTMLDialogElement>()
const projectTasks=ref<HTMLDialogElement>()
const previewTasks=ref(false)
const catalogSize=12
const query=ref(''),taskQuery=ref(''),catalogPage=ref(1)
const matches=(text:string,term:string)=>text.toLowerCase().includes(term.trim().toLowerCase())
watch(previewTasks,()=>{taskQuery.value=''})
watch(projectTasks,dialog=>dialog?.showModal(),{flush:'post'})
const taskGroups=computed(()=>[
  {label:'待完成',tasks:detailSlices.value.open},
  {label:'已完成',tasks:detailSlices.value.done},
].map(group=>({...group,tasks:group.tasks.filter(t=>matchesTaskQuery(byId.value.get(t.id)!,taskQuery.value))})))
const listError=ref('')
watch(listDialog,dialog=>dialog?.showModal(),{flush:'post'})
const listIcon=ref<CatalogIcon|null>(null)
const editingList=ref<CatalogEntry>()
const shown=computed(()=>rows.value.filter(row=>matches(row.name,query.value)&&(isProject.value?filter.value==='all'||(row.status||'active')===filter.value:listTab.value==='archived'?!!row.archivedAt:!row.archivedAt)))
const detailSlices=computed(()=>projectTaskSlices(live.value.filter(t=>t.projectId===scope.value?.id),store.minute,()=>0))
const detailMetrics=computed(()=>[{label:'待完成',status:'open',icon:'layers',tone:'var(--blue)',count:String(detailSlices.value.open.length)},{label:'已完成',status:'completed-inline',icon:'checkcircle',tone:'var(--green)',count:String(detailSlices.value.done.length)},{label:'逾期任务',status:'overdue',icon:'clock',tone:'var(--red)',count:String(detailSlices.value.late.length)},{label:'交付节点',status:'milestones',icon:'flag',tone:'var(--amber)',count:detailSlices.value.milestones.filter(t=>t.done).length+'/'+detailSlices.value.milestones.length}])
function detail(id?:string){void router.replace({query:id?{project:id}:{}})}
const name = ref('')
const selectedColor=ref('')
const listColor=computed({
  get:()=>listTint(name.value,selectedColor.value),
  set:(color:string)=>{selectedColor.value=color},
})
const usesCustomColor=computed(()=>!listColors.includes(listColor.value))
const open = ref(false)
const editingProject=ref<CatalogEntry>()
const projectError=ref('')
const isProject = computed(() => props.kind === 'projects')
const title = computed(() => isProject.value ? '项目' : '清单')
const tasksByCatalog=computed(()=>{
  const tasks=isProject.value?live.value:(store.data?.tasks??[]).filter(t=>!t.deletedAt&&t.status!=='closed').map(taskViewFields)
  const index=new Map<string,typeof tasks>()
  for(const task of tasks){
    const key=isProject.value?task.projectId:task.list
    if(!key)continue
    const group=index.get(key)
    if(group)group.push(task)
    else index.set(key,[task])
  }
  return index
})
const rows = computed(() => (store.data?.[props.kind] ?? []).filter(entry=>!entry.deletedAt).map(entry => {
  const tasks=tasksByCatalog.value.get(entry.id)??[]
  const {progress,late,open}=projectTaskSlices(tasks,store.minute,()=>0)
  return { ...entry, late:late.length,total:progress.total,completed:progress.done,pending:open.length,ratio:progress.percent }
}))
const archivedCount = computed(() => rows.value.filter(row => row.archivedAt).length)
const projectFilters=computed(()=>[
  {key:'all',label:'全部项目',count:rows.value.length},
  ...Object.entries(projectStates).map(([key,label])=>({key,label,count:rows.value.filter(row=>(row.status||'active')===key).length}))
])
function start(entry?:CatalogEntry) {
  if(store.busy||store.editing)return
  if(isProject.value)editingProject.value=entry
  else{
    editingList.value=entry
    listIcon.value=entry?.icon??null
    name.value=entry?.name??''
    selectedColor.value=entry?.color?.toLowerCase()||''
  }
  projectError.value=''
  open.value = true; store.editing = true
}
watch(()=>route.query.create,async flag=>{
  if(flag!=='1'||store.editing||store.busy)return
  await router.replace({query:{...route.query,create:undefined}})
  start()
},{immediate:true})
function cancel() { listDialog.value?.close(); listError.value = ''; open.value = false; name.value = ''; editingProject.value=undefined;editingList.value=undefined; store.editing = false }
onBeforeUnmount(()=>{if(open.value)cancel()})
async function create() {
  listError.value = ''
  const previous=editingList.value
  let id=''
  const saved = await store.write(()=>api.saveList(name.value.trim(),listColor.value,previous?.id,listIcon.value),
    previous?'清单已更新。':'清单已创建。',({list})=>{id=list.id;cancel()})
  if(!saved){listError.value=store.notice||'保存失败，请重试。';return}
  if(!previous)listTab.value='active'
  if(!shown.value.some(row=>row.id===id))query.value=''
  await nextTick()
  const index=shown.value.findIndex(row=>row.id===id)
  if(index>=0)catalogPage.value=Math.floor(index/catalogSize)+1
}
async function archive(row:CatalogEntry){
  if(store.editing||store.busy)return
  const restore=!!row.archivedAt
  if(!restore&&!await confirmAction('归档「'+row.name+'」？任务会保留，可随时恢复清单。'))return
  await store.write(()=>api.archiveList(row.id,restore),restore?'清单已恢复。':'清单已归档。')
}
async function saveProject(input:ProjectInput){
  const previous=editingProject.value
  projectError.value=''
  if(rows.value.some(row=>row.id!==previous?.id&&row.name.toLocaleLowerCase()===input.name.toLocaleLowerCase())){
    projectError.value='项目名称已存在';return
  }
  let id=previous?.id,assigned=0
  const message=previous?'已保存项目':'已新建项目'
  const saved=await store.write(async()=>{
    try {
      const result=await api.saveProject(input,previous?.id)
      id=result.project.id;assigned=result.assigned??0
    }catch(cause){
      projectError.value=cause instanceof Error?cause.message:'无法保存项目'
      throw cause
    }
  },message,cancel)
  if(saved&&id){detail(id);if(assigned&&store.online)store.tell(message+'，已归入 '+assigned+' 项任务。')}
}
</script>

<template>
  <section class="page">
    <template v-if="isProject&&scope">
      <div class="project-actions">
        <button type="button" class="back" @click="detail()"><CoreIcon name="left"/>项目总览</button>
        <div class="catalog-controls"><UiButton :disabled="store.editing || store.busy" @click="start(scope)">编辑项目</UiButton><RouterLink class="ui-button" :to="{path:'/board',query:{project:scope.id}}">项目看板</RouterLink><RouterLink class="ui-button ui-button--primary" :to="{name:'tasks',query:{project:scope.id,create:'1'}}">＋ 新建任务</RouterLink></div>
      </div>
      <section v-if="projectSection==='overview'" class="project-cover" :data-project-status="scope.status||'active'">
        <ProjectPanorama/>
        <div class="cover-copy">
          <div class="cover-heading">
            <PageHeading :title="scope.name">
              <template #mark><WorkspaceEmblem kind="project" :icon="scope.icon" :name="scope.name"/></template>
            </PageHeading>
            <span class="project-status">{{ projectStates[scope.status as keyof typeof projectStates]||'进行中' }}</span>
          </div>
          <dl v-if="scope.owner||scope.startDate||scope.dueDate" class="project-facts">
            <div v-if="scope.owner"><dt>负责人</dt><dd>{{ scope.owner }}</dd></div>
            <div v-if="scope.startDate"><dt>计划开始</dt><dd>{{ scope.startDate }}</dd></div>
            <div v-if="scope.dueDate"><dt>计划完成</dt><dd>{{ scope.dueDate }}</dd></div>
          </dl>
          <p v-if="scope.summary" class="project-summary">{{ scope.summary }}</p>
          <div class="cover-progress">
            <span v-if="!scope.total">暂无任务</span><span v-else>任务进度 {{ scope.completed }} / {{ scope.total }}</span><strong v-if="scope.total">{{ scope.ratio }}%</strong>
            <button type="button" aria-haspopup="dialog" @click="previewTasks=true">查看任务 ›</button>
          </div>
          <progress aria-label="任务进度" :value="scope.ratio" max="100"/>
        </div>
      </section>
      <WorkspaceHeader v-else :title="scope.name" kind="project"
        :icon="scope.icon" :scene="projectSection" :project-status="scope.status||'active'"/>
      <dialog v-if="previewTasks&&projectSection==='overview'" ref="projectTasks" @close="previewTasks=false" class="classic-dialog project-tasks" aria-label="项目任务">
        <header>
          <h2>{{scope.name}} · 项目任务</h2>
          <UiButton autofocus @click="projectTasks?.close()">关闭</UiButton>
        </header>
        <div class="task-groups">
          <CollectionSearch v-if="scope.total" v-model="taskQuery" label="搜索任务名称或编号" :count="taskGroups.reduce((n,g)=>n+g.tasks.length,0)"/>
          <p v-if="taskQuery&&!taskGroups.some(g=>g.tasks.length)" class="muted">没有找到匹配的任务。</p>
          <p v-if="!scope.total" class="muted">当前项目还没有任务。</p>
          <template v-for="group in taskGroups" :key="group.label">
            <details v-if="group.tasks.length" :open="group.label==='待完成'||!!taskQuery||!taskGroups[0].tasks.length">
              <summary>{{group.label}} · {{group.tasks.length}}</summary>
              <PagedRows :rows="group.tasks" :reset="taskQuery" v-slot="{items}">
              <TaskLink v-for="task in items" :key="task.id" :to="{name:'tasks',state:{homeTask:task.id}}">
                <small>#{{byId.get(task.id)?.number}}</small><span>{{task.title}}</span>
                <time>{{task.date}}</time><CoreIcon name="right"/>
              </TaskLink>
              </PagedRows>
            </details>
          </template>
        </div>
        <footer><RouterLink :to="{name:'tasks',query:{project:scope.id}}">进入完整任务列表 ›</RouterLink></footer>
      </dialog>
      <SalesHub :key="scope.id" :section="projectSection" :project-id="scope.id">
        <div class="detail-stats"><RouterLink v-for="metric in detailMetrics" :key="metric.status" class="stat-card" :style="{'--metric':metric.tone}" :to="{name:'tasks',query:{project:scope.id,status:metric.status}}"><CoreIcon :name="metric.icon"/><span>{{ metric.label }}</span><strong>{{ metric.count }}</strong></RouterLink></div>
      </SalesHub>
      <WorkPlan v-if="projectSection==='overview'" :project-id="scope.id"/>
      <WorkAssistant v-if="projectSection==='overview'" :key="scope.id" :project-id="scope.id"/>
    </template>
    <CatalogHero v-else :kind="kind">
      <UiButton variant="primary" :disabled="store.editing || store.busy" @click="start()">＋ 新建{{ title }}</UiButton>
    </CatalogHero>
    <ProjectEditor v-if="open&&isProject" :project="editingProject" :busy="store.busy" @save="saveProject" @cancel="cancel"><template v-if="projectError" #error>{{ projectError }}</template></ProjectEditor>
    <dialog v-if="open&&!isProject" ref="listDialog" class="classic-dialog list-dialog" aria-labelledby="list-heading" @cancel.prevent="!store.busy && cancel()">
      <form @submit.prevent="create">
        <h2 id="list-heading">
          <WorkspaceEmblem v-if="name.trim()||listIcon" :icon="listIcon" kind="list" :name="name" :style="{'--list-tint':listColor}"/>
          <span v-else :style="{'--swatch':listColor}"><CoreIcon name="layers"/></span>
          {{ editingList?'编辑清单':'新建清单' }}
        </h2>
        <UiField label="清单名称"><input v-model="name" :disabled="store.busy" autofocus required maxlength="60" placeholder="输入清单名称"></UiField>
        <CatalogIconPicker v-model="listIcon" kind="list" :name="name" :disabled="store.busy" :style="{'--list-tint':listColor}"/>
        <fieldset :disabled="store.busy">
          <legend>清单颜色</legend>
          <div class="swatches">
            <label v-for="(color,index) in listColors" :key="color" :style="{'--swatch':color}" :title="colorNames[index]">
              <input v-model="listColor" type="radio" name="list-color" :value="color" :aria-label="colorNames[index]" @click="selectedColor=color">
              <span><CoreIcon v-if="listColor===color" name="check"/></span>
            </label>
            <label class="custom-color" title="自定义颜色" :style="{'--swatch':listColor}">
              <input v-model="listColor" type="color" aria-label="自定义清单颜色">
              <span :class="{custom:usesCustomColor}"><CoreIcon :name="usesCustomColor?'check':'plus'"/></span>
            </label>
          </div>
        </fieldset>
        <p v-if="listError" role="alert">{{ listError }}</p>
        <footer>
          <UiButton :disabled="store.busy" @click="cancel">取消</UiButton>
          <UiButton variant="primary" type="submit" :disabled="store.busy||!name.trim()">保存清单</UiButton>
        </footer>
      </form>
    </dialog>
    <AssignmentReview v-if="!isProject&&store.data?.projectAi" :tasks="store.data.tasks"/>
    <div v-if="!isProject&&rows.length" class="list-tabs" role="group" aria-label="清单状态">
      <button type="button" :aria-pressed="listTab==='active'" @click="listTab='active'">
        使用中 <span>{{ rows.length - archivedCount }}</span>
      </button>
      <button type="button" :aria-pressed="listTab==='archived'" @click="listTab='archived'">
        已归档 <span>{{ archivedCount }}</span>
      </button>
    </div>
    <EmptyState v-if="!rows.length" :title="'还没有' + title" :detail="'创建' + title + '后可在任务中分配归属。'" :icon="isProject?'folder':'layers'"/>
    <div v-if="isProject&&!scope&&rows.length" class="project-toolbar" role="group" aria-label="项目状态和逾期任务">
      <button v-for="item in projectFilters" :key="item.key" type="button" :aria-pressed="filter===item.key" @click="filter=item.key;showLate=false">{{ item.label }} <span>{{ item.count }}</span></button>
      <button type="button" class="late-toggle" :class="{risk:lateTasks.length}" :aria-expanded="showLate" @click="showLate=!showLate"><CoreIcon name="clock"/>逾期任务 {{ lateTasks.length }}<CoreIcon name="down"/></button>
    </div>
    <section v-if="isProject&&!scope&&rows.length&&showLate" class="content-panel legacy-project-late"><div class="section-heading"><h2>项目逾期任务</h2><UiButton @click="showLate=false">收起明细</UiButton></div><EmptyState v-if="!lateTasks.length" title="暂无项目逾期任务" /><PagedRows :rows="lateTasks" v-slot="{items}"><article v-for="task in items" :key="task.id" class="source-task-row"><TaskLink :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</TaskLink><time>{{ task.dueDate }} {{ task.dueTime }}</time></article></PagedRows></section>
    <PagedRows v-if="!scope" :rows="shown" :size="catalogSize" v-model:page="catalogPage" :reset="JSON.stringify([query,filter,listTab,kind])">
      <template v-if="rows.length" #tools>
        <CollectionSearch v-model="query" :label="'搜索'+title+'名称'" :count="shown.length"/>
      </template>
      <template #default="{items}">
        <div v-if="isProject&&items.length" class="project-grid catalog-tiles">
          <ProjectOverviewCard v-for="row in items" :key="row.id" :project="row" :status-label="projectStates[row.status as keyof typeof projectStates]||'进行中'" @open="detail(row.id)"/>
        </div>
        <EmptyState v-else-if="isProject&&rows.length" :title="query?'没有匹配的项目':'没有符合该状态的项目'">
          <UiButton @click="filter='all';query=''">查看全部项目</UiButton>
        </EmptyState>
        <div v-else-if="items.length" class="collection-grid catalog-tiles">
          <ListOverviewCard v-for="row in items" :key="row.id" :list="row" :disabled="store.editing||store.busy"
            @edit="start(row)" @archive="archive(row)"/>
        </div>
      </template>
    </PagedRows>
    <RouterLink v-if="isProject&&!scope&&unassigned" class="unassigned" :to="{path:'/board',query:{project:''}}"><CoreIcon name="inbox"/>查看 {{ unassigned }} 项未分配项目的任务<CoreIcon name="right"/></RouterLink>
    <template v-if="isProject&&scope&&projectSection==='overview'">
      <div class="detail-panels">
        <section v-for="group in [{title:'风险与待跟进',icon:'alert',rows:detailSlices.risk},{title:'交付节点',icon:'flag',rows:detailSlices.milestones}]" :key="group.title" class="content-panel">
          <div class="section-heading"><h2><CoreIcon :name="group.icon"/>{{ group.title }} <small>{{ group.rows.length }}</small></h2></div>
          <p v-if="!group.rows.length" class="group-empty">{{group.icon==='flag'?'暂无交付节点，可在任务详情中标记。':'暂无风险与待跟进事项'}}</p>
          <article v-for="task in group.rows.slice(0,8)" :key="task.id" class="source-task-row"><TaskLink :to="{name:'tasks',query:{project:scope.id,q:'#'+byId.get(task.id)?.number}}">#{{ byId.get(task.id)?.number }} {{ task.title }}</TaskLink><div><StatusBadge v-if="byId.get(task.id)" :status="byId.get(task.id)!.status"/><small class="muted">{{ task.date||'未设置日期' }} {{ task.time }}</small></div></article>
          <RouterLink v-if="group.rows.length>8" class="card-link" :to="{name:'tasks',query:{project:scope.id,status:group.title==='交付节点'?'milestones':'risk'}}">查看全部任务 ›</RouterLink>
        </section>
      </div>
      <section class="content-panel project-review"><div class="section-heading"><h2><CoreIcon name="review"/>项目复盘</h2><RouterLink class="ui-button" :to="{name:'reviews',query:{kind:'project',projectId:scope.id}}">查看与记录复盘 ›</RouterLink></div></section>
    </template>
    <EmptyState v-if="!isProject&&rows.length&&!shown.length" :title="query?'没有匹配的清单':listTab==='archived'?'暂无已归档清单':'暂无使用中的清单'"/>
  </section>
</template>
<style scoped>
.catalog-controls,.project-actions,.back,.cover-heading,.project-facts,.project-facts div,.cover-progress,.stat-card,.detail-panels h2,.project-review h2{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.project-actions{justify-content:space-between}
.back{background:none;border:0;padding:6px 0;color:var(--muted);cursor:pointer;font-size:13px}
.back:hover{color:var(--text)}
.back svg{width:15px;height:15px}
.project-cover{isolation:isolate;position:relative;overflow:hidden;border-radius:14px;border:1px solid #474062;background:linear-gradient(120deg,#20223e,#312b53);padding:clamp(16px,1.6vw,22px) clamp(16px,2vw,26px)}
.cover-copy{width:min(54%,600px)}
.cover-heading{gap:12px}
.cover-heading :deep(.page-heading){margin:0;min-width:0;max-width:100%}
.cover-heading :deep(h1){font-size:26px;overflow-wrap:anywhere}
.cover-heading :deep(.page-heading-identity){align-items:center}
.cover-heading .workspace-emblem{color:var(--project-tint)}
.project-facts{margin:11px 0 0;gap:8px 20px;font-size:12px}
.project-facts dt{color:#b4b1cf}
.project-facts dd{margin:0;overflow-wrap:anywhere}
.project-summary{margin:9px 0 0;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
.cover-progress{font-size:13px;margin-top:15px}
.cover-progress strong{color:var(--project-tint)}
.cover-progress button{margin-left:auto;color:#ded6ff;background:none;border:0;cursor:pointer;font:inherit;padding:4px 8px;border-radius:6px}
.cover-progress button:is(:hover,:focus-visible){color:white;background:#ffffff1a}
.project-tasks[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto;padding:0;width:min(660px,calc(100vw - 24px));max-height:min(760px,90dvh);overflow:hidden}
.project-tasks header,.project-tasks footer{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;gap:12px}
.project-tasks header{border-bottom:1px solid var(--line)}
.project-tasks footer{border-top:1px solid var(--line);justify-content:flex-end;font-size:13px}
.project-tasks h2{font-size:16px;margin:0;overflow-wrap:anywhere}
.task-groups summary{padding:10px 8px;font-size:13px;font-weight:600;color:var(--muted);cursor:pointer}
.task-groups summary:hover{color:var(--focus)}
.task-groups .collection-search{width:100%;margin:8px 0 3px}
.task-groups :deep(.pagination-bar){margin:0 8px}
.task-groups{padding:4px 10px 12px;overflow:auto;overscroll-behavior:contain}
.task-groups a{display:grid;grid-template-columns:auto minmax(0,1fr) auto 14px;align-items:center;padding:10px;gap:9px;border-radius:8px;font-size:13px;color:var(--text);text-decoration:none;overflow-wrap:anywhere}
.task-groups :is(time,small,svg){color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.task-groups a:is(:hover,:focus-visible){background:var(--active);outline-offset:-2px}
@media(max-width:510px){.task-groups time{display:none}.task-groups a{grid-template-columns:auto minmax(0,1fr) 14px}}
.project-cover progress{display:block;width:100%;appearance:none;border:0;border-radius:4px;overflow:hidden;height:6px;background:#494569;margin-top:9px}
.project-cover progress::-webkit-progress-bar{background:#494569}
.project-cover progress::-webkit-progress-value{background:var(--project-progress)}
.project-cover progress::-moz-progress-bar{background:var(--project-progress)}
.legacy-project-late{margin-bottom:12px}
.detail-stats{margin-top:14px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.stat-card{color:var(--text);text-decoration:none;padding:13px 16px;border-radius:10px;border:1px solid var(--line);font-size:13px;background:linear-gradient(110deg,color-mix(in srgb,var(--metric) 9%,var(--panel)),var(--panel))}
.stat-card:hover{border-color:var(--metric)}
.stat-card svg,.detail-panels h2 svg,.project-review h2 svg{width:18px;height:18px;color:var(--metric,var(--accent))}
.stat-card strong{color:var(--metric);font-size:21px;margin-left:auto}
.detail-panels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.detail-panels .group-empty{font-size:12px;line-height:1.65;color:var(--muted);margin:8px 0 0}
.detail-panels .section-heading{margin:0}
.detail-panels .content-panel{padding:15px 17px}
.detail-panels h2 small{font-size:12px;color:var(--muted)}
.stat-card:focus-visible{outline:2px solid var(--metric);outline-offset:2px}
.detail-panels section{--metric:var(--amber)}
.detail-panels section:first-child{--metric:var(--red)}
.detail-panels .source-task-row{display:grid;gap:6px;overflow-wrap:anywhere}
.detail-panels .source-task-row div{display:flex;align-items:center;gap:8px}
.project-review .section-heading{margin:0;flex-wrap:wrap;gap:8px}
@media(max-width:1050px){.detail-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:760px){
  .cover-copy{width:100%}
  .project-facts{gap:6px 14px}
  .detail-stats{gap:7px}
  .stat-card{padding:10px;gap:5px;font-size:12px}
  .stat-card strong{font-size:17px}
  .catalog-controls .ui-button{font-size:12px;padding-inline:7px}
  .cover-progress button{background:#26213bbf;border-radius:5px;padding:3px 6px}
}
.project-toolbar,.project-toolbar button,.unassigned{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.project-toolbar{container-type:inline-size;min-width:0;border-bottom:1px solid var(--line);padding-bottom:10px}
.late-toggle{margin-left:auto}
.project-toolbar button,.unassigned{color:var(--muted);font-size:13px;background:none;border:0;border-radius:7px;cursor:pointer;padding:8px 10px}
.project-toolbar button:hover,.unassigned:hover{color:var(--focus);background:var(--surface-raised)}
.project-toolbar button[aria-pressed=true]{background:color-mix(in srgb,var(--blue) 15%,var(--panel));color:var(--blue);font-weight:600}
.project-toolbar span{font-size:12px;font-variant-numeric:tabular-nums}
.project-toolbar svg,.unassigned svg{width:15px;height:15px}
.project-toolbar .risk{color:var(--red)}
.late-toggle[aria-expanded=true] svg:last-child{transform:rotate(180deg)}
.unassigned{justify-self:start;text-decoration:none;padding-inline:4px}
.catalog-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill,minmax(min(100%,clamp(258px,30vw,288px)),1fr));
  gap: 14px;
  min-width: 0;
}
.catalog-tiles > article {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: var(--radius);
  border: 1px solid color-mix(in srgb,var(--tone) 16%,var(--line));
  background:
    radial-gradient(ellipse at var(--light-at),color-mix(in srgb,var(--tone) 13%,transparent),transparent 68%),
    var(--panel);
  font-variant-numeric: tabular-nums;
}
.catalog-tiles > article:is(:hover,:focus-within) {
  border-color: color-mix(in srgb,var(--tone) 68%,var(--line));
  box-shadow: 0 5px 18px #09091532;
}
/* Keep metrics aligned across rows. Only the text is clipped, never the card link. */
.catalog-tiles :deep(.catalog-name) {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  line-height: 1.25;
}
@media (prefers-reduced-motion:no-preference) {
  .catalog-tiles > article { transition: border-color var(--motion-fast),box-shadow var(--motion-fast); }
}
@container (max-width: 645px) {
  .project-toolbar button { flex: 1 1 calc((100% - 14px)/3); justify-content: center; gap: 4px; padding: 8px 2px; }
}
@container (max-width: 392px) {
  .project-toolbar button { font-size: 12px; }
  .late-toggle svg:first-child { display: none; }
}
.list-tabs {
  display: inline-flex;
  justify-self: start;
  align-self: start;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--panel);
}
.list-tabs button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 clamp(6px, 2vw, 13px);
  min-height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.list-tabs button:hover { background: var(--surface-raised); color: var(--focus); }
.list-tabs button[aria-pressed=true] {
  color: var(--focus);
  background: color-mix(in srgb, var(--accent) 19%, var(--panel));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent);
}
.list-tabs span {
  min-width: 19px;
  padding: 0 5px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 10%, transparent);
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}
.list-tabs [aria-pressed=true] span { background: var(--accent); color: var(--panel); }
@media (pointer:coarse) {
  .project-toolbar button,.list-tabs button { min-height: 40px; }
}
@media(max-width:650px){.detail-panels{grid-template-columns:1fr}}
.catalog-controls :deep(.picker-trigger){height:36px}
.list-dialog{width:min(408px,calc(100vw - 24px));padding:clamp(16px,4vw,22px)}
.list-dialog form{display:grid;gap:20px}
.list-dialog h2,.list-dialog footer,.swatches{display:flex;align-items:center;gap:10px}
.list-dialog h2{font-size:18px;margin:0}
.list-dialog h2 span{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;color:color-mix(in srgb,var(--swatch) 52%,white);background:color-mix(in srgb,currentColor 14%,var(--panel))}
.list-dialog h2 span svg{width:20px;height:20px}
.list-dialog h2 .workspace-emblem{--emblem-size:34px}
.list-dialog fieldset{min-width:0;border:0;padding:0;margin:0}
.list-dialog legend{padding:0;margin-bottom:9px;color:#c1bfce;font-size:13px;font-weight:550}
.swatches{justify-content:space-between;gap:3px;flex-wrap:wrap}
.swatches label{position:relative;display:grid;place-items:center;width:clamp(32px,10vw,40px);height:40px}
.swatches input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer}
.swatches span{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--swatch);color:var(--ink);pointer-events:none}
.swatches svg{width:16px;height:16px;stroke-width:2.6}
.swatches input:checked+span,.swatches .custom{box-shadow:0 0 0 3px var(--panel),0 0 0 5px var(--ring,var(--swatch))}
.swatches input:focus-visible+span,.swatches input:enabled:hover+span{outline:2px solid var(--text);outline-offset:3px}
.custom-color span{background:conic-gradient(#f58fa8,#efb783,#71dabe,#8fa9ff,#df9fdb,#f58fa8);padding:2px}
.custom-color svg{background:var(--panel);color:var(--text);width:22px;height:22px;padding:3px;border-radius:50%}
.custom-color .custom{
  --ring:color-mix(in srgb,var(--swatch) 52%,white);
  background:var(--swatch);
  border:1px solid #ffffff40;
}
.custom-color .custom svg{width:16px;height:16px;padding:1px}
@supports (color:contrast-color(black)){
  .custom-color .custom svg{background:none;color:contrast-color(var(--swatch));padding:0}
}
.list-dialog footer{justify-content:flex-end;border-top:1px solid var(--line);padding-top:16px}
.list-dialog [role=alert]{margin:0;color:var(--red)}
</style>
