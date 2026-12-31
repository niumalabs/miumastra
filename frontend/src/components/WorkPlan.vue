<script setup lang="ts">
import PagedRows from './PagedRows.vue'
import TaskLink from './TaskLink.vue'
import {computed,ref} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {actions,triggers,useWorkPlan,timeSuggestion} from '../composables/work-plan'
import Icon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
const props=defineProps<{projectId?:string}>()
const store=useWorkspace(),{plan,rules,save}=useWorkPlan()
const options=(values:string[])=>values.map(value=>({value,label:value}))
const trigger=ref(triggers[0]),action=ref(actions[2]),days=ref('7'),project=ref('')
const projects=computed(()=>[{value:'',label:'所有项目'},...(store.data?.projects||[]).map(p=>({value:p.id,label:p.name}))])
const items=computed(()=>plan.value.filter(r=>!props.projectId||r.task.projectId===props.projectId))
const risks=computed(()=>items.value.filter(r=>r.reason||r.alert))
const slot=computed(()=>timeSuggestion(plan.value.map(r=>r.task),store.minute))
const showAll=ref(false)
const shown=computed(()=>risks.value.slice(0,showAll.value?undefined:3))
function add(){
 const next={trigger:trigger.value,action:action.value,days:trigger.value===triggers[3]?days.value:'7',project:project.value}
 save([...rules.value.filter(r=>r.trigger!==next.trigger||r.project!==next.project),next])
}
</script>
<template>
<section class="work-plan" :class="{'project-focus':projectId}" v-if="store.data?.backup&&(!projectId||risks.length)">
 <div v-if="projectId||(slot&&risks.length)" class="top">
  <strong v-if="projectId"><Icon name="target"/>优先跟进 <small>{{risks.length}}</small></strong>
  <span v-if="slot&&!projectId&&risks.length" title="按罗盘内定时任务估计，不占用日历">可安排 {{slot}}</span>
  <button v-if="projectId&&risks.length>3" :aria-expanded="showAll" @click="showAll=!showAll">{{showAll?'收起':'全部 '+risks.length+' 项 ›'}}</button>
 </div>
 <PagedRows v-if="risks.length" :rows="shown" :size="8" v-slot="{items}">
 <slot v-if="$slots.items" name="items" :rows="items"/>
 <div v-else class="choices">
  <TaskLink v-for="(r,i) in items" :key="r.task.id" :to="{name:'tasks',state:{homeTask:r.task.id}}">
   <small :class="{hot:r.late||r.highlight}"><template v-if="!projectId">{{String(i+1).padStart(2,'0')}}　</template>{{r.reason||r.alert?.trigger}} {{r.age>=7?'· '+r.age+' 天未记进展':''}}</small>
   <b>{{r.task.title}}</b>
   <Icon v-if="projectId" name="right"/>
   <small class="context">{{[!projectId&&projects.find(p=>p.value===r.task.projectId)?.label,r.task.dueDate&&(!projectId||r.reason!=='今日截止')&&'截止 '+r.task.dueDate.slice(5)].filter(Boolean).join(' · ')}}</small>
  </TaskLink>
 </div>
 </PagedRows>
 <p v-else>暂无需要优先跟进的事项</p>
 <button v-if="!projectId&&risks.length>3" class="more-focus" :aria-expanded="showAll" @click="showAll=!showAll">{{showAll?'收起':'展开其余 '+(risks.length-3)+' 项'}}</button>
 <details v-if="!projectId">
  <summary>自动跟进规则 · {{rules.length}}</summary>
  <p>在罗盘页面打开时生效。按项目和条件自动突出显示或提醒，同一浏览器每天每项同类提醒一次。不会修改任务或发消息。</p>
  <div v-for="(r,i) in rules" :key="i" class="rule">
   {{projects.find(p=>p.value===r.project)?.label||'项目已移除'}} · {{r.trigger}}{{r.trigger===triggers[3]?' ≥ '+r.days+' 天':''}} → {{r.action}}
   <button @click="save(rules.filter((_,n)=>n!==i))">移除</button>
  </div>
  <div class="rule-form control-line">
   <UiSelect v-model="project" label="适用范围" :options="projects"/>
   <UiSelect v-model="trigger" label="触发条件" :options="options(triggers)"/>
   <UiSelect v-if="trigger===triggers[3]" class="rule-days" v-model="days" label="天数" :options="['1','3','7','14','30'].map(value=>({value,label:value+' 天'}))"/>
   <UiSelect v-model="action" label="执行动作" :options="options(actions)"/>
   <UiButton :disabled="rules.length>=8&&!rules.some(r=>r.trigger===trigger&&r.project===project)" @click="add">{{rules.some(r=>r.trigger===trigger&&r.project===project)?'更新规则':'添加规则'}}</UiButton>
  </div>
 </details>
</section>
</template>
<style scoped>
.work-plan :deep(.rows-start),.work-plan :deep(.rows-end){padding-block:7px}
.work-plan{min-width:0;container-type:inline-size;font-size:13px;overflow-wrap:anywhere}
.top,.rule{display:flex;flex-wrap:wrap;align-items:center;gap:9px;padding:6px 0}
.top strong{font-size:15px}.top span,p,summary{color:var(--muted)}summary{cursor:pointer}
.more-focus{float:right;cursor:pointer;margin-top:8px;line-height:22px;padding:0;font-size:12px}
.top button,.rule button,.more-focus{margin-left:auto;border:0;background:none;color:var(--accent)}
details[open] summary{margin-bottom:8px}
.rule-form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) auto;gap:10px;margin-top:12px}
.rule-form:has(.rule-days){grid-template-columns:repeat(2,minmax(0,1fr)) 82px minmax(0,1fr) auto}
.rule-form :deep(.picker-trigger){font-size:13px;gap:5px;padding-inline:9px}
.rule-form .ui-button{color:var(--focus);background:var(--active);border-color:var(--line-strong)}
@container(max-width:610px){
 .rule-form,.rule-form:has(.rule-days){grid-template-columns:repeat(2,minmax(0,1fr))}
 .rule-form:has(.rule-days) .ui-button{grid-column:1/-1}
}
@container(max-width:306px){
 .rule-form,.rule-form:has(.rule-days){grid-template-columns:minmax(0,1fr)}
 .rule-form :deep(.ui-field){grid-template-columns:4.5em minmax(0,1fr);align-items:center}
}
.choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:5px 0 10px}
.choices a{display:grid;gap:5px;padding:6px 12px;color:inherit;text-decoration:none;border-left:2px solid #998afa77}
.choices a:hover{background:#9784fc16}.choices b{line-height:1.5}.choices .context{color:var(--muted)}.context:empty{display:none}.choices small{font-size:12px;color:var(--accent)}.choices .hot{color:#ef9864}.rule>*{max-width:100%}
@container(max-width:610px){.choices{grid-template-columns:minmax(0,1fr)}}
.project-focus{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:8px 10px 10px}
.project-focus .top{padding:2px 8px 7px}
.project-focus .top strong{display:flex;align-items:center;gap:8px;font-size:14px;min-height:30px}
.project-focus .top svg{color:var(--accent)}
.project-focus .top small{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.project-focus .top button{cursor:pointer;border-radius:6px;padding:5px 8px;font-size:12px}
.project-focus .choices{grid-template-columns:minmax(0,1fr);margin:0;gap:3px}
.project-focus .choices a{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto 85px 14px;gap:5px 14px;padding:10px 9px;border:0;border-radius:8px;transition:background .15s ease}
.project-focus .choices b{grid-column:1;grid-row:1;min-width:0;font-weight:550}
.project-focus .choices small:first-child{grid-column:2;grid-row:1;color:var(--amber)}
.project-focus .choices small.hot{color:var(--red)}
.project-focus .choices .context{grid-column:3;grid-row:1;text-align:right;font-variant-numeric:tabular-nums}
.project-focus .choices a svg{grid-column:4;grid-row:1;width:14px;color:var(--muted)}
.project-focus :is(.choices a,.top button):is(:hover,:focus-visible){background:var(--active);text-decoration:none;color:var(--text)}
.project-focus .choices a:is(:hover,:focus-visible) svg{color:var(--accent)}
.project-focus :is(button,a):focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
@container(max-width:740px){
 .project-focus .choices a{grid-template-columns:minmax(0,1fr) auto 14px;gap:4px 8px}
 .project-focus .choices b{grid-column:1/3}
 .project-focus .choices small:first-child{grid-column:1;grid-row:2}
 .project-focus .choices .context{grid-column:2;grid-row:2}
 .project-focus .choices a svg{grid-column:3;grid-row:1/3}
}
</style>
