<script setup lang="ts">
import {computed,reactive,ref,watch} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {fullPermissions,isFullAccess,permissionsOf,type Capability,type PraxisStatus} from './praxis-permissions'
import WorkspaceIcon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import {useConfirm} from './use-confirm'

const props=defineProps<{access:PraxisStatus;busy:boolean;expired:boolean;replaceTemporary:boolean;endLabel:string}>()
const emit=defineEmits<{change:[body:object];cancel:[]}>()
const confirm=useConfirm()
const store=useWorkspace()
const sales=props.access.sales
const globalMode=ref(isFullAccess(props.access))
const customProject=ref(sales?.projectId??'')
const project=computed(()=>globalMode.value?'':customProject.value)
const projectOptions=computed(()=>[
  {label:'全部项目',value:''},
  ...(store.data?.projects??[]).filter(p=>p.deletedAt==null).map(p=>({label:p.name,value:p.id}))
])
const projectLabel=computed(()=>projectOptions.value.find(p=>p.value===project.value)?.label)
const scope=computed(()=>project.value?'仅限「'+(projectLabel.value??'原项目不可用')+'」':'全部项目，含未关联数据')
const origin=permissionsOf(props.access)
const custom=reactive({...origin})
const enabled=computed(()=>globalMode.value?fullPermissions:custom)
const choices=computed<{key:Capability;title:string;hint:string}[]>(()=>[
  {key:'tasks',title:'查看任务和项目',hint:'查看任务详情、备注和关联清单'},
  {key:'write',title:'新建和修改任务',hint:'记录进展、调整归属、完成或关闭任务'},
  {key:'materials',title:'查阅项目资料',hint:'查看简报与完整纪要，检索消息、进展和附件'},
  {key:'reminders',title:'查看任务提醒',hint:project.value?'仅查看所选项目的任务提醒':'查看任务提醒和通知时间'},
  {key:'read',title:'接收委派',hint:'查看给本机开物的委派、摘录与协作记录'},
  {key:'submit',title:'交回成果',hint:'开物提交结果，由你验收'},
  {key:'reports',title:project.value?'查看报告素材':'查看报告和素材',hint:project.value?'用本项目的任务和进展在对话里起草':'查看日报、周报和相关任务进展'},
  {key:'drafts',title:'保存报告草稿',hint:project.value?'报告跨项目汇总，选「全部项目」才可保存':'新建或修改日报、周报草稿，不能发送'}
])
const selected=computed(()=>choices.value.filter(c=>enabled.value[c.key]))
const dependencies: [Capability,Capability][]=[['tasks','write'],['read','submit'],['reports','drafts']]
function toggle(key:Capability){
  custom[key]=!custom[key]
  for(const [view,edit] of dependencies){
    if(key===edit&&custom[edit])custom[view]=true
    if(key===view&&!custom[view])custom[edit]=false
  }
}
watch(customProject,id=>{if(id)custom.drafts=false},{flush:'sync'})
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
  if(!selected.value.length)return '请至少勾选一项权限。'
  if(!projectLabel.value)return '原项目不可用，请重新选择范围。'
  if(term.value==='keep'&&props.expired)return '原授权已到期，请重新选择有效期。'
  if(term.value==='custom'&&(!Number.isInteger(amount.value)||Number(amount.value)<1||Number(amount.value)>maximum.value))
    return '请输入 1 到 '+maximum.value+' 之间的整数。'
  return ''
})
const details=computed(()=>[enabled.value.materials?'完整会议纪要':'',enabled.value.read?'本机开物的委派历史':''].filter(Boolean).join('和'))
const upgrading=computed(()=>props.access.active&&!sales?.extended&&!!details.value)
const unchanged=computed(()=>!upgrading.value&&props.access.active&&!props.expired&&
  (props.access.expiresAt?term.value==='keep':term.value==='long')&&
  project.value===(sales?.projectId??'')&&choices.value.every(({key})=>enabled.value[key]===origin[key]))
const action=computed(()=>props.replaceTemporary?'替换临时授权':props.expired?'重新授权':props.access.active?'保存授权':'授权开物')
const termLabel=computed(()=>term.value==='keep'?props.endLabel+' 到期':
  term.value==='custom'?amount.value+' '+units.find(u=>u.value===unit.value)?.label:
  terms.value.find(t=>t.value===term.value)?.label)
async function submit(){
  if(props.busy||invalid.value||unchanged.value)return
  const rights=enabled.value
  const request={action:'configure-praxis',agent:'praxis-mac',confirmed:true,write:rights.write,
    reports:rights.reports,drafts:rights.drafts,reminders:rights.reminders,
    sales:{...(details.value?{extended:true}:{}),tasks:rights.tasks,materials:rights.materials,projectId:project.value,
      assignments:rights.submit?'submit':rights.read?'read':'none'},
    durationMinutes:minutes.value,expectedRevision:props.access.revision??null}
  const replace=props.replaceTemporary?'原有开物临时凭证将失效。':
    props.access.active&&!props.expired?'保存后，需在开物重新连接。':''
  const all=!project.value&&selected.value.length===choices.value.length
  const question=[all?'确认开启开物全局托管？':'确认授权开物访问罗盘？',
    (all?'全部项目（含今后新建项目）和未关联数据':scope.value)+' · '+termLabel.value,
    selected.value.map(c=>c.title).join('、'),details.value?'允许读取'+details.value+'。':'',
    replace+'本机当前用户下能运行连接脚本的程序都可使用这些权限。开物可能把结果提供给所选模型。'].join('\n')
  if(await confirm(question))emit('change',request)
}
</script>

<template>
  <form class="praxis-form" novalidate @submit.prevent="submit">
    <div class="grant-fields" :class="{global:globalMode}">
      <div class="ui-field">
        <span id="praxis-mode-label">授权方式</span>
        <div class="grant-mode" role="radiogroup" aria-labelledby="praxis-mode-label">
          <label v-for="mode in [false,true]" :key="String(mode)">
            <input type="radio" name="praxis-mode" :id="mode?'praxis-global':'praxis-custom'" :value="mode" v-model="globalMode" :disabled="busy">
            <span><WorkspaceIcon :name="mode?'layers':'filter'"/>{{mode?'全局托管':'自定义'}}</span>
          </label>
        </div>
      </div>
      <UiSelect v-if="!globalMode" v-model="customProject" control-id="praxis-sales-scope" label="项目范围" :options="projectOptions" placeholder="原项目不可用" :disabled="busy"/>
      <UiSelect v-model="term" control-id="praxis-term" label="有效期" :options="terms" :disabled="busy" align-end/>
      <div v-if="term==='custom'" class="custom-time">
        <input type="number" min="1" :max="maximum" step="1" inputmode="numeric" v-model.number="amount"
          aria-label="自定义时长" :disabled="busy" :aria-invalid="!!invalid" :aria-describedby="invalid?'praxis-invalid':undefined">
        <UiSelect v-model="unit" control-id="praxis-unit" label="时长单位" :options="units" :disabled="busy" compact align-end/>
      </div>
    </div>
    <section v-if="globalMode" class="global-summary" aria-label="全局托管范围">
      <strong>全部项目与未关联数据</strong>
      <p>今后新建的项目也会自动包含在内。</p>
      <ul>
        <li><WorkspaceIcon name="checkcircle"/>新建、修改和完成任务</li>
        <li><WorkspaceIcon name="folder"/>查阅完整纪要、消息和附件正文</li>
        <li><WorkspaceIcon name="transfer"/>查看委派历史、接收委派并交回成果</li>
        <li><WorkspaceIcon name="report"/>查看提醒和报告，保存草稿</li>
      </ul>
    </section>
    <div v-else class="capabilities" role="group" aria-label="允许开物执行的操作">
      <label v-for="item in choices" :key="item.key" class="capability">
        <input type="checkbox" :id="'praxis-'+item.key" :checked="enabled[item.key]"
          :disabled="busy||!!project&&item.key==='drafts'" @change="toggle(item.key)">
        <span class="check" aria-hidden="true"></span>
        <span><strong>{{item.title}}</strong><span class="hint">{{item.hint}}</span></span>
      </label>
    </div>
    <div class="grant-actions">
      <p v-if="invalid" role="alert" id="praxis-invalid">{{invalid}}</p>
      <p v-else-if="upgrading" aria-live="polite">保存后可读取<strong>{{details}}</strong>。</p>
      <p v-else-if="globalMode" aria-live="polite">删除任务、验收成果和对外发送仍由你操作。<template v-if="term==='keep'"> {{endLabel}} 到期。</template></p>
      <p v-else aria-live="polite"><strong>{{scope}}</strong> · 已选 {{selected.length}} 项<template v-if="term==='keep'"> · {{endLabel}} 到期</template></p>
      <div>
        <UiButton v-if="access.revision" :disabled="busy" @click="emit('cancel')">取消</UiButton>
        <UiButton variant="primary" type="submit" :disabled="busy||!!invalid||unchanged">{{action}}</UiButton>
      </div>
    </div>
  </form>
</template>

<style scoped>
.praxis-form{display:grid;width:100%;min-width:0;gap:14px;container-type:inline-size}
.grant-fields,.capabilities{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}
.grant-fields{align-items:end;grid-template-columns:minmax(230px,1.1fr) minmax(0,1fr) minmax(0,.9fr)}
.grant-fields.global{grid-template-columns:repeat(2,minmax(0,1fr))}
.grant-mode{box-sizing:border-box;height:40px;display:flex;gap:3px;background:var(--bg);border:1px solid var(--control-border);border-radius:9px;padding:3px}
.grant-mode label{position:relative;flex:1;cursor:pointer}
.grant-mode input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0;cursor:inherit}
.grant-mode label span{height:100%;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:6px;color:var(--muted);font-weight:600}
.grant-mode svg,.global-summary svg{width:16px;height:16px;flex:none}
.grant-mode input:enabled:hover+span{background:var(--control-hover);color:var(--text)}
.grant-mode input:checked+span,.grant-mode input:checked:enabled:hover+span{color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 30%,transparent)}
.grant-mode input:focus-visible+span{outline:2px solid var(--focus);outline-offset:1px}
.grant-mode input:disabled+span{opacity:.65}
.global-summary{padding:16px 18px;border:1px solid color-mix(in srgb,var(--accent) 26%,var(--line));border-radius:12px;background:linear-gradient(115deg,color-mix(in srgb,var(--accent) 10%,var(--panel)),var(--control-bg))}
.global-summary strong{font-size:15px;color:var(--text)}
.global-summary p{margin:3px 0 0;color:var(--muted);font-size:12px}
.global-summary ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 14px;margin:14px 0 0;padding:12px 0 0;border-top:1px solid color-mix(in srgb,var(--accent) 14%,transparent);list-style:none}
.global-summary li{display:flex;align-items:center;gap:8px;color:var(--text)}
.global-summary svg{color:var(--accent)}
.capability{position:relative;display:flex;gap:10px;align-items:flex-start;cursor:pointer;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--control-bg);transition:background .15s,border-color .15s}
.capability input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0;cursor:inherit}
.check{display:grid;place-items:center;width:16px;height:16px;box-sizing:border-box;flex:none;margin-top:2px;border:1px solid var(--muted);border-radius:5px}
.capability strong{display:block;color:var(--text);font-size:13px;line-height:20px}
.capability .hint{display:block;color:var(--muted);font-size:12px;line-height:1.5;margin-top:2px}
.capability:has(:checked){border-color:color-mix(in srgb,var(--accent) 42%,var(--line));background:color-mix(in srgb,var(--accent) 10%,var(--control-bg))}
.capability:has(:checked) strong,.grant-actions strong{color:var(--accent)}
.capability :checked+.check{border-color:var(--accent);background:var(--accent)}
.capability :checked+.check::after{content:'';width:7px;height:4px;border:solid var(--bg);border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
.capability:hover:has(:enabled){border-color:var(--accent)}
.capability:has(:focus-visible){outline:2px solid var(--focus);outline-offset:2px}
.capability:has(:disabled){cursor:not-allowed;background:transparent;border-style:dashed}
.capability :disabled~span strong{color:var(--muted)}
.grant-actions,.grant-actions>div{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.grant-actions{justify-content:space-between}
.grant-actions>div{margin-left:auto}
.grant-actions p{margin:0;flex:1 1 200px;font-size:12px;overflow-wrap:anywhere;color:var(--muted)}
.grant-actions p[role=alert]{color:var(--amber)}
.custom-time{grid-column:-2/-1;display:grid;grid-template-columns:minmax(0,1fr) minmax(80px,1fr);gap:8px;align-items:center}
.custom-time :deep(.picker-trigger){height:40px}
.custom-time input[aria-invalid=true]{border-color:var(--red)}
@container (max-width:630px){
  .grant-fields{grid-template-columns:repeat(2,minmax(0,1fr))}
  .grant-fields:not(.global) .ui-field:first-child{grid-column:1/-1}
}
@container (max-width:510px){
  .global-summary{padding:10px 12px}
  .global-summary ul{margin-top:8px;padding-top:8px;row-gap:6px}
  .global-summary ul,.grant-fields.global,.capabilities{grid-template-columns:minmax(0,1fr)}
  .capability{padding:8px 10px}
}
@container (max-width:385px){
  .grant-fields{grid-template-columns:minmax(0,1fr)}
  .custom-time{grid-column:auto}
}
</style>
