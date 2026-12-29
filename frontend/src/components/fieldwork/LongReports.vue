<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {onBeforeRouteLeave,onBeforeRouteUpdate} from 'vue-router'
import {field,edit,errorMessage,projectLink,type Row,type Report} from '../../api/fieldwork'
import {useWorkspace} from '../../stores/workspace'
import {useConfirm} from '../use-confirm'
import UiButton from '../UiButton.vue'
import UiSelect from '../UiSelect.vue'
import {useContext} from './useContext'
import {download} from './office'
import {timeLabel,sectionFor} from '../sales/model'
import type {SalesKind} from '../../api/sales'
const props=defineProps<{period:string;date:string;audience:string}>()
const {data:desk,error,reload}=useContext('reports')
const projectId=ref(''),pattern=ref('本期工作\n{进展}\n\n需要支持\n{需协调}\n\n风险和应对\n{风险}\n\n后续安排\n{下一步}')
const draft=ref<Report>(),saved=ref<Row>(),original=ref(''),busy=ref(false),confirm=useConfirm(),store=useWorkspace()
const projects=computed(()=>[{label:props.audience==='client'?'请选择项目':'全部项目',value:''},...(desk.value?.pipeline||[]).map(p=>({label:p.name,value:p.projectId}))])
function inScope(r:Pick<Report,'audienceKey'|'periodKey'|'projectId'>){
  if(!r.audienceKey||!r.periodKey)return props.audience==='owner'&&!projectId.value
  return r.audienceKey===props.audience&&r.periodKey===props.period&&(r.projectId||'')===projectId.value
}
const history=computed(()=>(desk.value?.reports||[]).filter(inScope))
const dirty=computed(()=>!!draft.value&&draft.value.body!==original.value)
const canLeave=()=>!busy.value&&(!dirty.value||confirm('放弃未保存的汇报修改？'))
async function changeView(){
  if(!await canLeave())return false
  if(draft.value)draft.value.body=original.value
  return true
}
defineExpose({changeView,dirty,busy})
watch([()=>props.date,projectId,pattern],()=>{if(!dirty.value){draft.value=undefined;saved.value=undefined}})
onBeforeRouteLeave(canLeave)
onBeforeRouteUpdate(canLeave)
async function load(id?:string){
  if(!await canLeave())return
  busy.value=true
  try{
    if(id){
      const r=await field<{report:Report&Row}>('saved',{id})
      if(!r.report||!inScope(r.report))throw Error('汇报已变更，请刷新后重试')
      draft.value=r.report;saved.value=r.report
    }else{
      draft.value=await field<Report>('report',{period:props.period,date:props.date,audience:props.audience,template:pattern.value,projectId:projectId.value})
      saved.value=undefined
    }
    original.value=draft.value.body
  }catch(e){store.tell(errorMessage(e),true)}
  finally{busy.value=false}
}
async function save(){
  if(!draft.value||busy.value)return
  busy.value=true
  try{
    const {title,period,audience,body,sources,periodKey,audienceKey,projectId:scope}=draft.value
    saved.value=await edit('report',{title,period,audience,body,sources,periodKey,audienceKey,projectId:scope},saved.value)
    original.value=body;reload();store.tell('汇报与引用记录已保存')
  }catch(e){store.tell(errorMessage(e),true)}
  finally{busy.value=false}
}
</script>
<template>
  <div class="fw">
  <p v-if="error" role="alert">{{error}} <UiButton @click="reload">重试</UiButton></p>
  <div v-if="desk" class="fw-grid">
    <aside class="fw-panel">
      <div class="filters">
        <label v-if="audience==='custom'" class="ui-field">汇报模板<textarea v-model="pattern" rows="8" :disabled="dirty||busy" maxlength="2000"/><small>保留需要的栏目，花括号内的文字会替换为对应记录。</small></label>
        <UiSelect label="项目范围" v-model="projectId" :disabled="dirty||busy" :options="projects"/>
        <p v-if="audience==='client'">请选择单个项目，仅列出已验收承诺。对外使用前请核对标题和正文。</p>
        <UiButton variant="primary" :disabled="busy||audience==='client'&&!projectId" @click="load()">生成汇报</UiButton>
      </div>
      <details v-if="history.length" class="history"><summary>已保存 · {{history.length}}</summary>
        <button v-for="r in history" :key="r.id" class="fw-line" :disabled="busy" :class="{picked:r.id===saved?.id}" @click="load(r.id)">
          <span class="fw-fill">{{r.periodKey?r.title:'早期汇报 · '+r.title}}</span><small>{{timeLabel(r.updatedAt)}}</small>
        </button>
      </details>
    </aside>
    <section class="fw-panel">
      <template v-if="draft">
        <h2>{{saved?'已保存的汇报':'汇报草稿'}} <UiButton :disabled="busy||!draft.body.trim()" @click="save">{{saved?'保存修改':'保存汇报'}}</UiButton></h2>
        <small v-if="saved">{{draft.period}} · {{draft.audience}}</small>
        <textarea rows="16" v-model="draft.body" maxlength="70000" aria-label="汇报正文" :disabled="busy"/>
        <div class="fw-tools">
          <UiButton v-for="(label,type) in {docx:'Word',xlsx:'Excel',pptx:'PPT'}" :key="type" :disabled="!draft.body.trim()" @click="download(draft,type)">导出 {{label}}</UiButton>
        </div>
        <details><summary>生成时的来源 · {{draft.sources.length}} 条</summary>
          <small>导出只包含上方正文。点击查看当前记录，内容可能已发生变化。</small>
          <RouterLink v-for="(s,i) in draft.sources" :key="i" class="fw-line" :to="s.kind==='task'?{name:'tasks',state:{homeTask:s.id}}:projectLink(s.projectId,s.id,sectionFor(s.kind as SalesKind))">
            <small>〔{{i+1}}〕 {{s.date}}</small><span class="fw-fill">{{s.title}}</span> ›
          </RouterLink>
        </details>
      </template>
      <template v-else><h2>汇报预览</h2><p>{{({owner:'从本期任务和项目记录整理进展与下一步。',lead:'优先列出需要协调的事项和风险。',team:'汇总各项目工作量、成果和风险。',client:'仅使用所选项目已验收的交付事项。',custom:'按左侧模板填入本期记录。'} as Record<string,string>)[audience]}}</p><p>生成后可修改正文、核对来源，或导出 Word、Excel 和 PPT。</p></template>
    </section>
  </div>
  </div>
</template>
<style scoped>
.history{margin-top:16px;border-top:1px solid var(--line);padding-top:12px;font-size:13px}
.history summary{cursor:pointer;color:var(--muted)}
.filters{display:grid;gap:12px}
@container(min-width:450px) and (max-width:730px){.filters{grid-template-columns:repeat(2,minmax(0,1fr))}.filters>p,.filters>button{grid-column:1/-1}}
textarea{width:100%;line-height:1.8;margin:4px 0 13px;resize:vertical}
</style>
