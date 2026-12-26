<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {useWorkspace} from '../stores/workspace'
import type {PraxisStatus,PraxisSales} from './PraxisAccess.vue'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import {useConfirm} from './use-confirm'

const props=defineProps<{access:PraxisStatus;busy:boolean;expired:boolean;replaceTemporary:boolean;endLabel:string}>()
const emit=defineEmits<{change:[body:object];cancel:[]}>()
const confirm=useConfirm()
const write=ref(!!props.access.write),reminders=ref(!!props.access.reminders)
const report=ref(props.access.drafts?'draft':props.access.reports?'read':'none')
const reportOptions=computed(()=>[
  {value:'none',label:'不授权'},{value:'read',label:'只读'},
  ...(write.value?[{value:'draft',label:'读取并保存草稿'}]:[])
])
watch(write,v=>{if(!v&&report.value==='draft')report.value='read'})

const store=useWorkspace()
const sales=props.access.sales
const assignments=ref<PraxisSales['assignments']>(sales?.assignments??'none')
const materials=ref(!!sales?.materials),only=ref(!!sales?.only),project=ref(sales?.projectId??'')
const projectOptions=computed(()=>[
  {label:'全部项目（含未关联资料）',value:''},
  ...(store.data?.projects??[]).map(p=>({label:p.name,value:p.id}))
])
const scopeOptions:{value:PraxisSales['assignments'];label:string}[]=[
  {value:'none',label:'不授权'},{value:'read',label:'只读委派单'},{value:'submit',label:'读取并交回成果'}
]
const extraScope=computed<PraxisSales|undefined>(()=>materials.value||assignments.value!=='none'?
  {materials:materials.value,assignments:assignments.value,only:only.value,projectId:project.value}:undefined)
const projectLabel=computed(()=>projectOptions.value.find(p=>p.value===project.value)?.label)
const extraText=computed(()=>extraScope.value?
  '售前范围为'+projectLabel.value+'。'+(materials.value?'可检索项目简报、听记、消息、附件文本、进展及承诺。':'')+
  (assignments.value==='none'?'':'可读发给本机开物的委派和所选摘录。')+(assignments.value==='submit'?'可交回成果，验收由本人操作。':''):'')
watch(only,v=>{
  if(v){
    write.value=reminders.value=materials.value=false
    report.value='none'
    if(assignments.value==='none')assignments.value='read'
  }
})
const hasDeadline=!!props.access.expiresAt&&!props.expired
const term=ref(hasDeadline?'keep':props.expired?'60':'long')
const terms=computed(()=>[
  ...(hasDeadline?[{value:'keep',label:props.expired?'原授权已到期':'保持原到期时间',disabled:props.expired}]:[]),
  {value:'60',label:'1 小时'},{value:'1440',label:'24 小时'},
  {value:'10080',label:'7 天'},{value:'43200',label:'30 天'},
  {value:'129600',label:'90 天'},{value:'525600',label:'365 天'},
  {value:'long',label:'长期有效'},{value:'custom',label:'自定义时长'}
])
const units=[{value:'1',label:'分钟'},{value:'60',label:'小时'},{value:'1440',label:'天'}]
const amount=ref<number|string>(2),unit=ref('60')
const maximum=computed(()=>3650*1440/Number(unit.value))
const minutes=computed(()=>term.value==='long'?null:term.value==='keep'?'keep':
  term.value==='custom'?Number(amount.value)*Number(unit.value):Number(term.value))
const invalid=computed(()=>{
  if(only.value&&assignments.value==='none')return '请至少允许查看委派单。'
  if(extraScope.value&&!projectLabel.value)return '原项目不可用，请重新选择范围。'
  if(term.value==='keep'&&props.expired)return '原授权已到期，请重新选择有效期。'
  if(term.value==='custom'&&(!Number.isInteger(amount.value)||Number(amount.value)<1||Number(amount.value)>maximum.value))
    return '请输入 1 到 '+maximum.value+' 之间的整数。'
  return ''
})
const unchanged=computed(()=>props.access.active&&!props.expired&&
  (props.access.expiresAt?term.value==='keep':term.value==='long')&&
  !!extraScope.value===!!sales&&only.value===!!sales?.only&&materials.value===!!sales?.materials&&
  assignments.value===(sales?.assignments??'none')&&(!extraScope.value||project.value===sales?.projectId)&&
  write.value===!!props.access.write&&reminders.value===!!props.access.reminders&&
  (report.value!=='none')===!!props.access.reports&&(report.value==='draft')===!!props.access.drafts)
const action=computed(()=>props.replaceTemporary?'替换临时授权':props.expired?'重新授权':props.access.active?'保存授权':'授权开物')
const scope=computed(()=>only.value?'只允许处理明确交给开物的工作。':write.value?'可新建任务、记录进展、调整归属、完成和关闭任务。':'可查看全部任务和备注、项目及清单。')
const termLabel=computed(()=>term.value==='keep'?props.endLabel+' 到期':
  term.value==='custom'?amount.value+' '+units.find(u=>u.value===unit.value)?.label:
  terms.value.find(t=>t.value===term.value)?.label)
async function submit(){
  if(props.busy||invalid.value||unchanged.value)return
  const request={action:'configure-praxis',agent:'praxis-mac',confirmed:true,write:write.value,
    reports:report.value!=='none',drafts:report.value==='draft',reminders:reminders.value,
    ...(extraScope.value?{sales:extraScope.value}:{}),durationMinutes:minutes.value,expectedRevision:props.access.revision??null}
  const extra=(request.reports?(request.drafts?'可读取报告和素材，保存或修改草稿。':'可读取报告和素材。'):'')+
    (request.reminders?'可读取提醒和通知时间。':'')
  const replace=props.replaceTemporary?'原有 praxis-mac 临时凭证将失效。':
    props.access.active&&!props.expired?'旧连接会失效，需在开物重连。':''
  const question='确认授予开物'+(request.write||assignments.value==='submit'?'读写':'只读')+'权限（'+termLabel.value+'）？'+
    (request.write?'可读全部任务、备注、项目和清单。':'')+scope.value+extra+extraText.value+replace+
    '本机当前用户下能运行连接脚本的程序都可使用这些权限，开物可能把查询结果提供给所选模型。'
  if(await confirm(question))emit('change',request)
}
</script>

<template>
  <form class="praxis-form" novalidate @submit.prevent="submit">
    <div class="grant-fields">
      <div class="ui-field">
        <span id="praxis-permission">访问权限</span>
        <div class="grant-mode" role="radiogroup" aria-labelledby="praxis-permission">
          <label v-for="choice in [false,true]" :key="String(choice)">
            <input v-model="write" type="radio" name="praxis-mode" :value="choice" :disabled="busy||only">
            <span>{{choice?'读写':'只读'}}</span>
          </label>
        </div>
      </div>
      <UiSelect v-model="report" control-id="praxis-report" label="报告与素材" :options="reportOptions" :disabled="busy||only"/>
      <UiSelect v-model="term" control-id="praxis-term" label="有效期" :options="terms" :disabled="busy" align-end/>
      <div v-if="term==='custom'" class="custom-time">
        <input type="number" min="1" :max="maximum" step="1" inputmode="numeric" v-model.number="amount"
          aria-label="自定义时长" :disabled="busy" :aria-invalid="!!invalid" :aria-describedby="invalid?'praxis-invalid':undefined">
        <UiSelect v-model="unit" control-id="praxis-unit" label="时长单位" :options="units" :disabled="busy" compact align-end/>
      </div>
      <label class="reminder-option">
        <input v-model="reminders" type="checkbox" :disabled="busy||only">同时读取任务提醒和通知时间
      </label>
    </div>
    <details class="sales-permissions" :open="!!sales">
      <summary>售前资料与委派 <span>{{only?'仅委派':extraScope?'已选择':'未授权'}}</span></summary>
      <div class="scope-checks">
        <label><input v-model="only" type="checkbox" :disabled="busy">仅委派，关闭常规任务、报告与提醒</label>
        <label v-if="!only"><input v-model="materials" type="checkbox" :disabled="busy">允许检索听记、消息、项目进展及附件正文</label>
      </div>
      <div class="sales-selects">
        <UiSelect v-model="assignments" label="开物委派单" control-id="praxis-assignment" :options="scopeOptions" :disabled="busy"/>
        <UiSelect v-if="extraScope" v-model="project" label="售前资料与委派范围" control-id="praxis-sales-scope" :options="projectOptions" :disabled="busy" align-end/>
      </div>
      <p v-if="extraScope" class="muted">{{extraText}}<template v-if="!only">常规任务和报告权限仍覆盖整个工作区。</template></p>
    </details>
    <p v-if="invalid" role="alert" id="praxis-invalid">{{invalid}}</p>
    <div class="grant-actions">
      <p class="muted">{{scope}}<template v-if="term==='keep'&&!expired"> {{endLabel}} 到期。</template></p>
      <div>
        <UiButton v-if="access.revision" :disabled="busy" @click="emit('cancel')">取消</UiButton>
        <UiButton variant="primary" type="submit" :disabled="busy||!!invalid||unchanged">{{action}}</UiButton>
      </div>
    </div>
  </form>
</template>

<style scoped>
.praxis-form{display:grid;width:100%;min-width:0;gap:12px;container-type:inline-size}
.praxis-form p{margin:0}
.sales-permissions{padding:0 0 2px;border-top:1px solid var(--line);font-size:13px}
.sales-permissions summary{cursor:pointer;padding:10px 0;color:var(--text);font-weight:600}
.sales-permissions summary span{margin-left:8px;color:var(--accent);font-size:12px}
.sales-permissions label{display:flex;align-items:center;gap:8px;cursor:pointer}
.scope-checks{display:grid;gap:9px;padding:2px 0 10px}
.sales-selects{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,195px),1fr));gap:10px}
.sales-permissions .muted{margin-top:10px;line-height:1.65}
.grant-fields{display:grid;gap:10px 14px;grid-template-columns:repeat(3,minmax(0,1fr));align-items:end}
.grant-mode{box-sizing:border-box;display:flex;height:40px;background:var(--control-bg);border:1px solid var(--control-border);border-radius:8px;padding:3px;gap:3px}
.grant-mode label{position:relative;flex:1}
.grant-mode span{display:grid;place-content:center;height:100%;font-weight:600;color:var(--muted);border-radius:5px}
.grant-mode input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0}
.grant-mode input:hover:not(:disabled)+span{background:var(--control-hover);color:var(--text)}
.grant-mode input:checked+span,.grant-mode input:checked:hover+span{color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 30%,transparent)}
.grant-mode input:focus-visible+span{outline:2px solid var(--focus);outline-offset:1px}
.grant-mode input:disabled+span{opacity:.65}
.grant-actions,.grant-actions>div,.reminder-option{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.grant-actions{justify-content:space-between;border-top:1px solid var(--line);padding-top:12px}
.grant-actions>div{margin-left:auto}
.grant-actions p{flex:1 1 220px}
.reminder-option{grid-column:1/3;grid-row:2;align-self:center;justify-self:start;flex-wrap:nowrap;cursor:pointer;min-height:28px}
.custom-time{grid-column:3;grid-row:2;display:grid;grid-template-columns:minmax(0,1fr) minmax(80px,1fr);gap:8px;align-items:center}
.custom-time :deep(.picker-trigger){height:40px}
.custom-time input[aria-invalid=true]{border-color:var(--red)}
@container (max-width:540px){
  .grant-fields{grid-template-columns:repeat(2,minmax(0,1fr))}
  .custom-time{grid-column:2}
  .reminder-option{grid-row:auto}
}
@container (max-width:357px){
  .grant-fields{grid-template-columns:minmax(0,1fr)}
  .custom-time,.reminder-option{grid-column:auto;grid-row:auto}
}
</style>
