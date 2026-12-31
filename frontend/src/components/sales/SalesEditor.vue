<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {salesApi,cleanRef,revision,reference,type Reference,type SalesItem,type SalesKind,type SourceKind} from '../../api/sales'
import {useWorkspace,today} from '../../stores/workspace'
import UiSelect from '../UiSelect.vue'
import UiSchedulePicker from '../UiSchedulePicker.vue'
import UiField from '../UiField.vue'
import {useConfirm} from '../use-confirm'
import {defaults,fields,labels,errorText} from './model'
import {isRunner,runnerScope,usesModel,channelsFor,field,modelOptions} from '../../api/fieldwork'
import {useAssignment} from './use-assignment'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import SalesDialog from './SalesDialog.vue'
import SourcePicker from './SourcePicker.vue'
const props=defineProps<{kind:SalesKind;item?:SalesItem;from?:SalesItem;items?:SalesItem[];projectId?:string;taskId?:string;
  source?:{kind:SourceKind;id:string;position?:number};initialTitle?:string;initialOutput?:string;initialRefs?:Reference[]}>()
const emit=defineEmits<{cancel:[];saved:[item:SalesItem]}>()
const store=useWorkspace(),confirm=useConfirm()
const name=ref(props.item?.title??props.initialTitle?.slice(0,240)??'')
const project=ref(props.item?.projectId||props.projectId||''),task=ref(props.item?.taskId||props.taskId||'')
const relay=props.from?.kind==='assignment'&&props.kind==='assignment'?props.from:null
if(relay)task.value=relay.taskId
const refs=ref<Reference[]>((props.item?.refs??props.initialRefs??[]).map(r=>({...r})))
const data=ref({...defaults(props.kind),...props.item?.data})
if(relay){
  data.value.upstreamId=relay.id
  data.value.upstreamVersion=relay.version
  data.value.handoff=(relay.delivery||'').slice(0,2500)
}
if(props.initialOutput&&props.kind==='assignment'&&!props.item)data.value.output=props.initialOutput
if(props.kind==='log')data.value.visibility||='project'
if(props.from?.kind==='log'&&props.kind==='promise'){
  data.value.basisId=props.from.id
  data.value.basisVersion=props.from.version
  data.value.due=props.from.data.due||''
}
if(props.from?.kind==='promise'&&props.kind==='assignment'){
  data.value.promiseId=props.from.id
  data.value.output=props.from.data.detail||''
  data.value.due=props.from.data.due
}
if(props.kind==='log'&&!props.item&&props.initialTitle&&props.initialTitle.length>240){
  data.value.detail=props.initialTitle.slice(240,3240)
}
if(props.kind==='bid'&&!props.item&&refs.value[0]){
  const ref=refs.value[0]
  name.value=ref.quote.trim().slice(0,90)
  data.value.origin=[ref.title,ref.location].filter(Boolean).join(' · ').slice(0,400)
  data.value.clause=ref.quote.trim()
}
const {agent,model,routing,role,channel,loading,loadError,ready,handoff,switchTarget,loadRouting,selectRole,routeTo}
  =useAssignment(data.value,props.kind==='assignment',()=>name.value)
const autoSubmit=computed(()=>agent.value&&usesModel(data.value.mode))
const blocked=computed(()=>autoSubmit.value&&(!routing.value?.canRun||!model.value?.target))
const initial=JSON.stringify([name.value,project.value,task.value,data.value,refs.value])
const dirty=computed(()=>JSON.stringify([name.value,project.value,task.value,data.value,refs.value])!==initial)
const busy=ref(false),matching=ref(false),finding=ref(false),error=ref(''),hint=ref(''),sourceError=ref('')
const projects=computed(()=>[{value:'',label:'请选择项目'},...(store.data?.projects??[]).filter(p=>!p.deletedAt).map(p=>({label:p.name,value:p.id}))])
const attachProject=!!props.taskId&&!props.projectId&&!props.item&&props.kind==='assignment'
const projectName=computed(()=>projects.value.find(p=>p.value===project.value)?.label)
const tasks=computed(()=>(store.data?.tasks||[]).filter(t=>(t.projectId===project.value||attachProject&&!t.projectId&&t.id===props.taskId)&&!t.deletedAt&&(['todo','doing','waiting'].includes(t.status)||t.id===props.item?.taskId||t.id===relay?.taskId)))
const options=computed(()=>[{label:'仅关联项目',value:''},...tasks.value.map(t=>({label:'#'+t.number+' '+t.title,value:t.id}))])
const links=computed(()=>[{value:'',label:'不关联'},...(props.items??[]).filter(r=>!r.archived&&r.id!==props.item?.id&&
  (props.kind==='assignment'?r.kind==='promise':r.kind==='log'&&r.data.visibility!=='personal'&&(!r.replacedBy||r.replacedBy===props.item?.id)))
  .map(r=>({value:r.id,label:r.title+(r.data.due?' · '+r.data.due:'')}))])
const kind=props.kind
const targets=fields.assignment.find(f=>f.key==='target')!.options
const linkKey=kind==='assignment'?'promiseId':kind==='promise'?'basisId':'supersedes'
const personal=computed(()=>kind==='log'&&data.value.visibility==='personal')
function pickLink(id:string){
  data.value[linkKey]=id
  if(kind==='promise')data.value.basisVersion=props.items?.find(r=>r.id===id)?.version||''
}
const more=ref(!!props.item||kind!=='log'||!!data.value.detail)
const fieldsShown=computed(()=>fields[kind].filter(f=>(kind!=='assignment'||!['target','owner','due'].includes(f.key))&&
  (more.value||['when','topic'].includes(f.key)||data.value.topic==='delay'&&f.key==='reason'||data.value.topic==='plan'&&f.key==='due')))
const required=(key:string)=>key==='reason'&&kind==='log'&&data.value.topic==='delay'
watch(()=>data.value.topic,(topic)=>{if(['delay','plan'].includes(topic))more.value=true})
let userPicked=false,taskPicked=false,sequence=0,timeout:number|undefined
function pickProject(value:string){
  userPicked=true;taskPicked=false;sequence++;window.clearTimeout(timeout);hint.value='';matching.value=false;finding.value=false;sourceError.value=''
  project.value=value;task.value=attachProject?props.taskId||'':'';refs.value=[]
}
function pickTask(value:string){taskPicked=true;sequence++;window.clearTimeout(timeout);matching.value=false;task.value=value;hint.value=''}
async function suggest(ticket:number){
  try{
    const result=await salesApi.suggest(name.value,userPicked||props.projectId||refs.value.length?project.value:'')
    if(ticket!==sequence)return
    if(!props.projectId&&!userPicked&&!refs.value.length)project.value=result.projectId
    if(!taskPicked)task.value=result.projectId===project.value&&tasks.value.some(t=>t.id===result.taskId)?result.taskId:''
    hint.value=result.reason
  }catch{if(sequence===ticket)hint.value='请手动选择项目或任务。'}
  finally{if(sequence===ticket)matching.value=false}
}
watch(personal,value=>{
  if(value){
    taskPicked=true;sequence++;window.clearTimeout(timeout);matching.value=false
    task.value='';data.value.supersedes=''
  }
})
watch(name,()=>{
  if(personal.value||props.item||props.taskId||kind!=='log'||taskPicked)return
  const ticket=++sequence
  window.clearTimeout(timeout)
  task.value=''
  if(!props.projectId&&!userPicked&&!refs.value.length)project.value=''
  matching.value=!!name.value.trim()
  hint.value=''
  if(matching.value)timeout=window.setTimeout(()=>void suggest(ticket),220)
},{immediate:!!name.value,flush:'sync'})
const preparing=ref(false),contextError=ref('')
let prepared:Reference[]=[],priorDue='',priorTitle=''
watch([task,project],async([id,p],_,cleanup)=>{
  if(kind!=='assignment'||props.item||props.source||relay||props.initialRefs)return
  let valid=true
  cleanup(()=>{valid=false})
  refs.value=refs.value.filter(r=>!prepared.some(x=>x.kind===r.kind&&x.id===r.id))
  prepared=[]
  if(data.value.due===priorDue)data.value.due=''
  if(name.value===priorTitle)name.value=''
  contextError.value='';preparing.value=false
  if(!id||!p)return
  preparing.value=true
  try{
    const t=tasks.value.find(t=>t.id===id)
    const c=await field<{title:string;due:string;references:Reference[]}>('context',{taskId:id,projectId:p,revision:t?.revision})
    if(!valid)return
    if(!name.value)name.value=priorTitle=c.title.slice(0,240)
    if(!data.value.due&&c.due>=today())data.value.due=priorDue=c.due
    prepared=c.references.filter(r=>!refs.value.some(x=>x.id===r.id&&x.kind===r.kind))
    refs.value.push(...prepared)
  }catch(e){if(valid)contextError.value=errorText(e)}
  finally{if(valid)preparing.value=false}
},{immediate:true})
const ctl=new AbortController()
watch(project,async p=>{
  if(!props.source||!p){finding.value=false;sourceError.value='';return}
  finding.value=true;sourceError.value=''
  try{
    const response=await salesApi.sources({...props.source,projectId:p,unlinked:true},ctl.signal)
    if(p!==project.value)return
    const hit=response.items[0]
    if(!hit)throw Error('该资料已删除或关联了其他项目，请核对。')
    refs.value=[reference(hit)]
  }catch(e){if(p===project.value)sourceError.value=errorText(e)}
  finally{if(p===project.value)finding.value=false}
},{immediate:true})
onBeforeUnmount(()=>{ctl.abort();sequence++;window.clearTimeout(timeout)})
let sent='',requestId=''
async function save(){
  if(busy.value||finding.value||preparing.value||!ready.value||blocked.value)return
  error.value=''
  if(matching.value){
    window.clearTimeout(timeout)
    const ticket=++sequence
    await suggest(ticket)
    if(ticket!==sequence||busy.value||finding.value||sourceError.value)return
  }
  if(!project.value){error.value='请先选择归属项目。';return}
  if(kind!=='profile'&&!name.value.trim()){error.value='请填写标题。';return}
  const missing=fields[kind].find(f=>(f.required||required(f.key))&&!data.value[f.key]?.trim())
  if(missing){error.value='请填写'+missing.label+'。';return}
  if(refs.value.some(r=>r.stale)){error.value='请移除失效的引用，重新选择资料。';return}
  if(props.source&&!refs.value.length){error.value='来源尚未确认，请核对关联资料。';return}
  const redirect=props.item&&kind==='assignment'&&['target','owner','role','mode','modelKey'].some(k=>(props.item?.data[k]||'')!==(data.value[k]||''))
  if(redirect&&(refs.value.length||data.value.handoff)&&!await confirm('改派后，新的接手方可以读取保留的摘录。已核对共享范围，继续改派？'))return
  if(attachProject&&!await confirm('将原任务归入「'+projectName.value+'」并保存这份协作单？'))return
  const run=autoSubmit.value?model.value:null
  if(agent.value&&!await confirm('委派给「'+data.value.role+'」 · '+data.value.channel+'，含 '+refs.value.length+' 段选定原文。'+
    (data.value.handoff?'包含上一单成果摘录。':'')+
    (isRunner(data.value.mode)?runnerScope+(!redirect&&props.item?.files?.length?'将读取本单上版交付文件。':''):'')+(run?'将本单要求、选定原文及已有成果与反馈发送至 '+run.label+'（'+run.host+'），自动交回待审核成果？':'确认委派？')))return
  const payload={kind,attachProject,confirmTransfer:!!redirect,projectId:project.value,title:name.value.trim(),taskId:task.value,taskRevision:tasks.value.find(t=>t.id===task.value)?.revision,
    data:data.value,refs:refs.value.map(cleanRef),...revision(props.item)}
  const signature=JSON.stringify(payload)
  if(signature!==sent){sent=signature;requestId=crypto.randomUUID()}
  busy.value=true
  try{
    const write={...payload,requestId}
    const {record}=run?await field<{record:SalesItem}>('delegate',{write,target:run.target,confirmed:true}):await salesApi.write(write)
    if(!run)store.tell(labels[kind]+'已保存'+(kind==='log'&&task.value?'，已同步至任务进展。':'。'))
    emit('saved',record)
    void store.refresh(true,true)
  }catch(e){error.value=errorText(e)}
  finally{busy.value=false}
}
</script>

<template>
  <SalesDialog :title="(item?'编辑':'新增')+labels[kind]" :subtitle="projectId?projectName:undefined" :busy="busy" :dirty="dirty"
    :disabled="preparing||finding||!!sourceError||!ready||blocked" :primary="autoSubmit?(item?'重新派工':'派工并执行'):'保存'+(kind==='log'?'记录':'')" :error="error||sourceError" @cancel="emit('cancel')" @save="save">
    <div class="sales-fields" :class="{assignment:kind==='assignment'}">
      <UiField v-if="kind!=='profile'" :label="kind==='log'?'一句话记录':kind==='promise'?'承诺事项':kind==='assignment'?'委派事项':'标题'" class="span">
        <input v-model="name" data-focus required maxlength="240" :placeholder="kind==='log'?'今天推进了什么？可带项目名或 #任务编号':'简明描述事项'">
      </UiField>
      <UiSelect v-if="!projectId&&!item" :model-value="project" label="项目 *" :options="projects" @update:model-value="pickProject"/>
      <p class="span tip" v-if="attachProject">保存时会将原任务归入所选项目，保留来源和清单。</p>
      <p class="span tip" v-if="relay">接力自 {{relay.code}} · {{relay.data.role||relay.data.owner}}。已带入采纳成果{{(relay.delivery?.length||0)>2500?'的前 2500 字':''}}，请核对转交范围。</p>
      <UiSelect v-if="kind!=='profile'&&!taskId&&!item&&!personal&&!relay" :model-value="task" label="关联任务" :disabled="!project" :options="options"
        :class="{span:projectId}" @update:model-value="pickTask"/>
      <p class="span tip" v-if="initialTitle&&initialTitle.length>3240">长消息已截取前 3240 字，完整内容请查看原消息。</p>
      <p class="span muted" v-if="hint&&!projectId">{{hint}}</p>
      <template v-if="kind==='assignment'">
        <fieldset class="assignee-switch ui-field" :disabled="busy">
          <legend>协作对象</legend>
          <div>
            <label v-for="option in targets" :key="option.value">
              <input type="radio" name="target" :value="option.value" :checked="data.target===option.value"
                @change="switchTarget(option.value);error=''">
              <span><WorkspaceIcon :name="option.value==='agent'?'robot':'person'"/>{{option.label}}</span>
            </label>
          </div>
        </fieldset>
        <UiSchedulePicker kind="date" v-model="data.due" label="交付期限 *" :clearable="false"/>
        <UiField v-if="!agent" class="span" label="接手人">
          <input v-model="data.owner" required maxlength="120" placeholder="填写同事姓名">
        </UiField>
        <template v-else-if="routing">
          <UiSelect label="员工岗位" :model-value="role" :options="routing.roles.map(r=>({value:r.id,label:r.name}))" @update:model-value="selectRole"/>
          <UiSelect label="执行渠道" :model-value="channel" :options="channelsFor(routing,role).map(r=>({value:r.id,label:r.name}))" @update:model-value="routeTo"/>
          <div v-if="usesModel(data.mode)" class="span model-pick">
            <UiSelect label="本次执行模型" v-model="data.modelKey" placeholder="原模型不可用，请重新选择" :options="modelOptions(routing)"/>
            <span v-if="!blocked" class="auto-run"><WorkspaceIcon name="bolt"/>派工后自动执行</span>
          </div>
        </template>
        <p v-else-if="loading" class="span muted route-status" role="status">正在读取岗位和渠道…</p>
        <p v-else class="span route-status" role="alert">{{loadError}} <button type="button" class="expand" @click="loadRouting">重试</button></p>
      </template>
      <template v-for="f in fieldsShown" :key="f.key">
        <UiSchedulePicker kind="date" v-if="f.date" v-model="data[f.key]" :label="f.label+(f.required?' *':'')" :clearable="!f.required" :max="f.key==='when'?today():undefined"/>
        <UiSelect v-else-if="f.options" v-model="data[f.key]" :options="f.options" :label="f.label"/>
        <UiField v-else :label="kind==='assignment'&&!agent&&f.key==='instruction'?'补充说明':f.label" :class="{span:f.wide}">
          <textarea v-if="f.wide" v-model="data[f.key]" :required="f.required||required(f.key)" :rows="kind==='assignment'?2:3" :maxlength="f.max"
            :placeholder="kind==='assignment'&&!agent&&f.key==='instruction'?'需要转达的背景或注意事项（选填）':f.placeholder"/>
          <input v-else v-model="data[f.key]" :required="f.required" :maxlength="f.max" :placeholder="f.placeholder">
        </UiField>
      </template>
      <UiField v-if="data.upstreamId" class="span" label="上游成果摘录（可删减）">
        <textarea aria-label="上游成果摘录" v-model="data.handoff" rows="3" maxlength="2500"/>
      </UiField>
      <UiSelect v-if="kind==='log'&&more&&!taskId&&!item" class="span" v-model="data.visibility" label="记录用途"
        :options="[{value:'project',label:'项目跟进'},{value:'personal',label:'个人备忘，不进入简报、周报和工作助理'}]"/>
      <p v-if="personal" class="span tip">仅在本人的项目记录中查看，随工作区同步和备份。原始听记、消息的授权范围不变。</p>
      <UiSelect v-if="more&&!personal&&['log','promise','assignment'].includes(kind)&&(links.length>1||data[linkKey])"
        :model-value="data[linkKey]||''" class="span" @update:model-value="pickLink"
        :options="links" :label="kind==='assignment'?'关联客户承诺':kind==='promise'?'承诺依据':'替代原记录（保留历史）'"/>
      <p v-if="item?.basis?.changed" class="span tip">原依据已变化，请重新选择当前依据或解除关联后保存。</p>
      <button v-if="kind==='log'" type="button" class="expand span" :aria-expanded="more" @click="more=!more">
        {{more?'收起补充信息':'＋ 陈述人、补充说明与下一步'}}
      </button>
      <p v-if="finding||preparing" class="span muted">正在核对来源…</p>
      <p v-else-if="contextError" class="span" role="alert">未能准备任务资料，请手动核对。{{contextError}}</p>
      <p v-else-if="prepared.length&&refs.length" class="span tip">已准备关联任务的摘录，可编辑或移除。仅转交下方保留的内容。</p>
      <SourcePicker v-if="project" v-model="refs" class="span" :project-id="project" :share="kind==='assignment'"/>
    </div>
    <template #footer><span>{{kind==='log'&&task?'同步到所选任务进展，保留原任务状态。':kind==='poc'?'实测与验收分开记录。':kind==='assignment'?handoff:'保留修改历史。'}}</span></template>
  </SalesDialog>
</template>
<style scoped>
.sales-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px}
.sales-fields>*{min-width:0}
.assignment{gap:12px 14px}
.assignee-switch{margin:0;padding:0;border:0;display:block}
.assignee-switch legend{padding:0;margin-bottom:6px}
.assignee-switch>div{display:flex;height:40px;padding:3px;gap:3px;border:1px solid var(--control-border);border-radius:8px;background:var(--control-bg)}
.assignee-switch label{flex:1;position:relative;cursor:pointer}
.assignee-switch input[type=radio]{position:absolute;inset:0;width:100%;height:100%;opacity:0}
.assignee-switch span{display:flex;height:100%;align-items:center;justify-content:center;gap:6px;border-radius:5px;color:var(--muted)}
.assignee-switch svg{width:16px;height:16px}
.assignee-switch label:hover span{color:var(--text);background:var(--control-hover)}
.assignee-switch :checked+span{color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,var(--panel));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 32%,transparent)}
.assignee-switch input:focus-visible+span{outline:2px solid var(--accent);outline-offset:1px}
.route-status{min-height:64px;display:flex;align-items:center;gap:8px;overflow-wrap:anywhere}
.route-status[role=alert]{color:var(--red)}
.model-pick{display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px 12px;padding:12px;background:color-mix(in srgb,var(--accent) 7%,transparent);border-radius:9px}
.model-pick>:first-child{flex:1 1 250px;min-width:0}
.auto-run{display:flex;align-items:center;min-height:40px;gap:5px;color:var(--accent);font-size:13px;font-weight:600}
.auto-run svg{width:16px;height:16px}
.span{grid-column:1/-1}
.sales-fields p{margin:0;font-size:12px;line-height:1.65}
.sales-fields textarea{resize:vertical;min-height:74px}
.tip{color:var(--accent)}
.expand{border:none;background:none;color:var(--accent);justify-self:start;font-size:13px;padding:3px 0;cursor:pointer;font-weight:600}
.expand:hover{text-decoration:underline;text-underline-offset:4px}
@container (max-width:430px){.sales-fields{grid-template-columns:1fr;gap:12px}}
</style>
