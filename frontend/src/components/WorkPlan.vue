<script setup lang="ts">
import {computed,ref} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {actions,triggers,useWorkPlan,timeSuggestion} from '../composables/work-plan'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
const props=defineProps<{projectId?:string}>()
const store=useWorkspace(),{plan,rules,save}=useWorkPlan()
const options=(values:string[])=>values.map(value=>({value,label:value}))
const trigger=ref(triggers[0]),action=ref(actions[2]),days=ref('7'),project=ref('')
const projects=computed(()=>[{value:'',label:'所有项目'},...(store.data?.projects||[]).map(p=>({value:p.id,label:p.name}))])
const items=computed(()=>plan.value.filter(r=>!props.projectId||r.task.projectId===props.projectId))
const risks=computed(()=>items.value.filter(r=>r.reason||r.alert))
const health=computed(()=>!items.value.length?'暂无待办':items.value.some(r=>r.late)?'有逾期风险':
 items.value.some(r=>r.age>=7||r.task.status==='waiting')?'需要跟进':'推进中')
const slot=computed(()=>timeSuggestion(plan.value.map(r=>r.task),store.minute))
const showAll=ref(false)
const shown=computed(()=>risks.value.slice(0,showAll.value?undefined:3))
function add(){
 const next={trigger:trigger.value,action:action.value,days:trigger.value===triggers[3]?days.value:'7',project:project.value}
 save([...rules.value.filter(r=>r.trigger!==next.trigger||r.project!==next.project),next])
}
</script>
<template>
<section class="work-plan" v-if="store.data?.backup">
 <div v-if="projectId||(slot&&risks.length)" class="top">
  <strong v-if="projectId">项目健康 · {{health}}</strong>
  <span v-if="slot&&!projectId&&risks.length" title="按罗盘内定时任务估计，不占用日历">可安排 {{slot}}</span>
  <button v-if="projectId&&risks.length>3" :aria-expanded="showAll" @click="showAll=!showAll">{{showAll?'收起':'全部 '+risks.length+' 项 ›'}}</button>
 </div>
 <slot v-if="risks.length&&$slots.items" name="items" :rows="shown"/>
 <div v-else-if="risks.length" class="choices">
  <RouterLink v-for="(r,i) in shown" :key="r.task.id" :to="{name:'tasks',state:{homeTask:r.task.id}}">
   <small :class="{hot:r.late||r.highlight}">{{String(i+1).padStart(2,'0')}}　{{r.reason||r.alert?.trigger}} {{r.age>=7?'· '+r.age+' 天未记进展':''}}</small>
   <b>{{r.task.title}}</b>
   <small class="context">{{[!projectId&&projects.find(p=>p.value===r.task.projectId)?.label,r.task.dueDate&&'截止 '+r.task.dueDate.slice(5)].filter(Boolean).join(' · ')}}</small>
  </RouterLink>
 </div>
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
</style>
