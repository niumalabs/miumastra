<script setup lang="ts">
import ReportRequirements from './ReportRequirements.vue'
import PagedRows from '../PagedRows.vue'
import TaskLink from '../TaskLink.vue'
import {computed,ref,watch} from 'vue'
import {onBeforeRouteLeave,onBeforeRouteUpdate} from 'vue-router'
import {field,edit,errorMessage,projectLink,type Row,type Report,type ReportRules} from '../../api/fieldwork'
import {useWorkspace} from '../../stores/workspace'
import {useConfirm} from '../use-confirm'
import UiButton from '../UiButton.vue'
import UiSelect from '../UiSelect.vue'
import {useContext} from './useContext'
import {download} from './office'
import {timeLabel,sectionFor} from '../sales/model'
import type {SalesKind} from '../../api/sales'
const props=defineProps<{period:string;date:string;audience:string;label:string}>()
const {data:desk,error,reload}=useContext('reports',()=>({audience:props.audience}))
const projectId=ref(''),editing=ref<ReportRules>()
const headings=computed(()=>Array.from(desk.value?.rules.template.matchAll(/\{([^{}]+)\}/g)??[],m=>m[1]))
function savedRules(rules?:ReportRules){
  editing.value=undefined
  if(desk.value&&rules)desk.value={...desk.value,rules}
  reload()
}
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
function open(){
  if(!busy.value&&desk.value)editing.value=desk.value.rules
}
defineExpose({changeView,dirty,busy,open,ready:computed(()=>!!desk.value)})
watch([()=>props.date,projectId,()=>props.period],()=>{if(!dirty.value){draft.value=undefined;saved.value=undefined}})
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
      draft.value=await field<Report>('report',{period:props.period,date:props.date,audience:props.audience,expectedRuleVersion:desk.value?.rules.version,projectId:projectId.value})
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
        <div class="rule-title"><strong>汇报栏目</strong><small>{{desk.rules.customized?'已自定义':'默认要求'}}</small></div>
        <div class="rule-summary">
          <span v-for="heading in headings" :key="heading">{{heading}}</span>
        </div>
        <UiSelect label="项目范围" v-model="projectId" :disabled="dirty||busy" :options="projects"/>
        <p v-if="audience==='client'">请选择单个项目，仅列出已验收承诺。对外使用前请核对标题和正文。</p>
        <UiButton variant="primary" :disabled="busy||audience==='client'&&!projectId" @click="load()">{{period==='day'?'生成日报':'生成汇报'}}</UiButton>
      </div>
      <details v-if="history.length" class="history"><summary>已保存 · {{history.length}}</summary>
        <PagedRows :rows="history" :reset="JSON.stringify([audience,period,projectId])" :disabled="busy" v-slot="{items}">
        <button v-for="r in items" :key="r.id" class="fw-line" :disabled="busy" :class="{picked:r.id===saved?.id}" @click="load(r.id)">
          <span class="fw-fill">{{r.periodKey?r.title:'早期汇报 · '+r.title}}</span><small>{{timeLabel(r.updatedAt)}}</small>
        </button>
        </PagedRows>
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
          <PagedRows :rows="draft.sources" :reset="saved?.id||draft.title" v-slot="{items,offset}">
          <TaskLink v-for="(s,i) in items" :key="i" class="fw-line" :to="s.kind==='task'?{name:'tasks',state:{homeTask:s.id}}:projectLink(s.projectId,s.id,sectionFor(s.kind as SalesKind))">
            <small>〔{{offset+i+1}}〕 {{s.date}}</small><span class="fw-fill">{{s.title}}</span> ›
          </TaskLink>
          </PagedRows>
        </details>
      </template>
      <template v-else>
        <h2>汇报预览 <small>{{date.replaceAll('-','/')}} · {{label}}</small></h2>
        <div class="outline" aria-label="当前汇报结构"><template v-for="(part,i) in desk.rules.template.split(/(\{[^{}]+\})/)" :key="i"><span v-if="i%2">{{part.slice(1,-1)}}</span><template v-else>{{part}}</template></template></div>
        <p>生成后可编辑正文、核对来源，或导出 Word、Excel 和 PPT。</p>
      </template>
    </section>
  </div>
  <ReportRequirements v-if="editing" :label="label" :source="editing" @close="editing=undefined" @saved="savedRules"/>
  </div>
</template>
<style scoped>
.rule-title,.rule-summary{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.rule-title{justify-content:space-between;font-size:15px}
.rule-summary{border-bottom:1px solid var(--line);padding-bottom:14px;font-size:12px}
.rule-summary span,.outline span{color:var(--accent);padding:3px 7px;border-radius:6px;background:color-mix(in srgb,var(--accent) 9%,transparent)}
.outline{padding:14px 16px;margin-bottom:12px;max-height:310px;overflow:auto;white-space:pre-wrap;background:var(--surface);border:1px solid var(--line);border-radius:10px;line-height:1.8;font-weight:600}
.outline span{font-size:12px;font-weight:500}
.history{margin-top:16px;border-top:1px solid var(--line);padding-top:12px;font-size:13px}
.history summary{cursor:pointer;color:var(--muted)}
.filters{display:grid;gap:12px}
@container(min-width:450px) and (max-width:730px){.filters{grid-template-columns:repeat(2,minmax(0,1fr))}.filters>.rule-summary,.filters>.rule-title,.filters>p{grid-column:1/-1}.filters{align-items:end}.filters>.ui-button{min-height:40px}}
textarea{width:100%;line-height:1.8;margin:4px 0 13px;resize:vertical}
</style>
