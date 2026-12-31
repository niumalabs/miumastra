<script setup lang="ts">
import {computed,onMounted,reactive,ref,watch} from 'vue'
import {choices,errorMessage,field,options} from '../../api/fieldwork'
import {today,useWorkspace} from '../../stores/workspace'
import SalesDialog from '../sales/SalesDialog.vue'
import UiButton from '../UiButton.vue'
import UiField from '../UiField.vue'
import UiSchedulePicker from '../UiSchedulePicker.vue'
import UiSelect from '../UiSelect.vue'
import {useConfirm} from '../use-confirm'
type Origin={id:string;kind:'meeting'|'message';fingerprint?:string}
const props=defineProps<{source?:Origin;projectId?:string;initial?:string;manual?:boolean}>()
const emit=defineEmits<{cancel:[];saved:[];manual:[text:string]}>()
const store=useWorkspace(),confirm=useConfirm(),busy=ref(true),error=ref(''),prepared=ref(false)
const linked=ref(''),locked=ref(false),extra=ref(false)
const source=ref<Origin>(),text=ref(''),evidence=ref(''),target=ref(''),task=ref(''),dirty=ref(false)
const form=reactive({title:'',when:today(),projectId:props.projectId||'',listId:'',topic:'progress',activity:'',detail:'',next:'',due:'',promise:false,party:'ours',owner:'',delegate:false,colleague:'',output:''})
const projects=computed(()=>(store.data?.projects||[]).filter(p=>!p.archivedAt&&!p.deletedAt).map(p=>({value:p.id,label:p.name})))
const lists=computed(()=>[{value:'',label:'不指定清单'},...(store.data?.lists||[]).filter(l=>!l.archivedAt&&!l.deletedAt).map(l=>({value:l.id,label:l.name}))])
const tasks=computed(()=>(store.data?.tasks||[]).filter(t=>t.projectId===form.projectId&&!t.deletedAt&&['todo','doing','waiting'].includes(t.status)))
const selected=computed(()=>tasks.value.find(t=>t.id===task.value))
const taskOptions=computed(()=>[{value:'',label:'只记录到项目'},...(linked.value?[]:[{value:'new',label:'＋ 新建任务'}]),...tasks.value.filter(t=>!linked.value||t.id===linked.value).map(t=>({value:t.id,label:'#'+t.number+' '+t.title}))])
const topics=options({progress:'进展',need:'需求',decision:'共识',risk:'风险',help:'需支持',plan:'计划',result:'成果'})
const activities=options({'':'普通记录',visit:'客户拜访',solution:'方案交流',result:'交付成果'})
const parties=options({ours:'我方',theirs:'客户方'})
watch(task,value=>{if(value==='new')extra.value=true})
const required=computed(()=>task.value==='new'||form.promise||form.delegate)
async function more(){
  if(!dirty.value||await confirm('切换到详细记录会保留原文，放弃其他未保存的编辑。'))emit('manual',text.value)
}
watch(()=>form.projectId,()=>{task.value=''}, {flush:'sync'})
watch([form,text,task],()=>{if(!busy.value)dirty.value=true},{deep:true,flush:'sync'})
onMounted(async()=>{
  try{
    const [s,c]=await Promise.all([field<{source?:Origin;text:string;date:string;projectId:string;taskId:string}>('prepare',{source:props.source}),choices()])
    text.value=s.text||props.initial||'';source.value=s.source;form.projectId=s.projectId||props.projectId||''
    locked.value=!!s.projectId||!!props.projectId
    linked.value=s.source?.kind==='message'?s.taskId:''
    if(!form.projectId&&projects.value.length===1)form.projectId=projects.value[0].value
    if(s.date<=today())form.when=s.date
    if(tasks.value.some(t=>t.id===s.taskId))task.value=s.taskId
    target.value=c.target;prepared.value=true
  }catch(e){error.value=errorMessage(e)}
  finally{busy.value=false}
})
async function analyze(){
  if(!await confirm('将上方原文、记录日期、项目名称与别名、清单名称及最多 80 个未完成任务标题交给已配置的日报模型整理？会更新下方建议，核对后才保存。'))return
  busy.value=true;error.value=''
  try{
    const r=await field<Partial<typeof form>&{evidence:string;taskId:string}>('infer',{mode:'capture',source:source.value,text:text.value.trim(),target:target.value,confirmed:true})
    const {evidence:quote,taskId,...data}=r
    evidence.value=quote;Object.assign(form,{...data,projectId:locked.value?form.projectId:data.projectId||form.projectId});dirty.value=true
    const matches=tasks.value.filter(t=>t.title.trim()===form.next.trim())
    const match=tasks.value.find(t=>t.id===(linked.value||taskId))||(matches.length===1?matches[0]:undefined)
    if(match&&(!linked.value||match.id===linked.value))task.value=match.id
    else if(!linked.value)task.value=form.next&&!matches.length?'new':''
    extra.value=true
    form.delegate=!!(form.colleague&&form.output)
  }catch(e){error.value=errorMessage(e)}
  finally{busy.value=false}
}
async function save(){
  if(!prepared.value||busy.value)return
  if(task.value&&task.value!=='new'&&!selected.value){error.value='任务状态已变化，请重新选择。';return}
  if(!form.title.trim())form.title=text.value.trim().split('\n')[0].slice(0,240)
  if(!source.value&&!form.detail.trim()&&form.title!==text.value.trim()){
    if(text.value.trim().length>3000){extra.value=true;error.value='请在「需求与结论」中提炼到 3000 字以内。保存摘要和结论，不保存全文。';return}
    form.detail=text.value.trim()
  }
  busy.value=true;error.value=''
  try{
    const result=await field<{number:number;replayed:boolean}>('capture',{...form,source:source.value,text:text.value.trim(),evidence:evidence.value,
      confirmed:true,newTask:task.value==='new',taskId:selected.value?.id,taskRevision:selected.value?.revision})
    store.tell(result.replayed?'此来源已记录，未重复创建。':'已记入项目'+(result.number?' · 任务 #'+result.number:''))
    emit('saved');void store.refresh(true,true)
  }catch(e){error.value=errorMessage(e)}
  finally{busy.value=false}
}
</script>
<template>
  <SalesDialog title="记工作" subtitle="保留原文依据，进展和汇报素材一起整理" :busy="busy" :error="error" :dirty="dirty"
    primary="确认记录" :disabled="!prepared||!text.trim()||!form.projectId" @save="save" @cancel="emit('cancel')">
    <button v-if="manual&&!prepared&&!busy&&error" type="button" class="expander" @click="more">更多记录选项</button>
    <fieldset v-if="!error||prepared" class="capture" :disabled="busy">
      <UiField class="wide" :label="source?'来源原文 · 最多 12000 字':'工作原文'"><textarea data-focus rows="3" maxlength="12000" :readonly="!!source" placeholder="客户说了什么，下一步谁来做？" v-model="text" @input="evidence=''"/></UiField>
      <div v-if="target" class="ai wide"><span>整理后可修改建议</span>
        <UiButton :disabled="!prepared||!text.trim()||busy" @click="analyze">✦ AI 整理</UiButton></div>
      <blockquote v-if="evidence" class="wide">{{evidence}}</blockquote>
      <UiField class="wide" label="工作摘要"><input maxlength="240" placeholder="留空使用原文首行" v-model="form.title"></UiField>
      <UiSelect v-model="form.projectId" label="项目 *" :disabled="locked" :options="projects"/>
      <UiSchedulePicker kind="date" v-model="form.when" label="发生日期" :clearable="false" :max="today()"/>
      <UiSelect label="任务处理" :options="taskOptions" v-model="task"/>
      <UiSelect v-if="task==='new'" v-model="form.listId" label="清单" :options="lists"/>
      <p v-else-if="selected" class="hint">追加进展，保留任务状态和原期限</p>
      <button v-if="!required" class="expander wide" type="button" :aria-expanded="extra" @click="extra=!extra">{{extra?'−':'＋'}} 下一步、承诺与协作</button>
      <template v-if="extra||required">
      <UiSelect v-model="form.topic" label="记录类型" :options="topics"/>
      <UiSelect v-model="form.activity" label="汇报统计" :options="activities"/>
      <UiField class="wide" label="需求与结论"><textarea rows="2" maxlength="3000" v-model="form.detail"/></UiField>
      <UiField label="下一步"><input maxlength="240" v-model="form.next" :required="task==='new'||form.promise||form.delegate"></UiField>
      <UiSchedulePicker kind="date" v-model="form.due" label="交付期限"/>
      <div class="choices wide"><label><input type="checkbox" v-model="form.promise"> 记录承诺</label><label><input type="checkbox" v-model="form.delegate"> 生成同事协作单</label></div>
      <template v-if="form.promise"><UiSelect v-model="form.party" label="承诺方" :options="parties"/><UiField label="负责人"><input required maxlength="120" v-model="form.owner"></UiField></template>
      <template v-if="form.delegate"><UiField label="协作人"><input required maxlength="120" v-model="form.colleague"></UiField><UiField label="协作交付物"><input required maxlength="240" v-model="form.output"></UiField></template>
      </template>
    </fieldset>
    <template #footer><button v-if="manual" type="button" class="expander" :disabled="busy" @click="more">更多记录选项</button></template>
  </SalesDialog>
</template>
<style scoped>
.hint{margin:auto 0 9px;color:var(--green);font-size:12px}
.expander{border:0;background:transparent;font:inherit;color:var(--accent);text-align:left;cursor:pointer;font-size:13px;padding:5px 0}
.capture{margin:0;padding:0;min-width:0;border:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}
.wide{grid-column:1/-1}.choices,.ai{display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-size:13px}.choices label{display:flex;gap:7px;align-items:center}
.ai{justify-content:space-between;color:var(--muted);font-size:12px}.ai button{color:var(--accent)}
blockquote{margin:0;color:var(--green);padding:6px 12px;border-left:2px solid;line-height:1.65;overflow-wrap:anywhere;font-size:13px}
@media(max-width:520px){.capture{grid-template-columns:minmax(0,1fr)}}
</style>
