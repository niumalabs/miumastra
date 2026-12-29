<script setup lang="ts">
import WorkspaceIcon from './WorkspaceIcon.vue'
import {computed,nextTick,onMounted,onUnmounted,ref,watch} from 'vue'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'
import PraxisGrantForm from './PraxisGrantForm.vue'
import {useConfirm} from './use-confirm'

import {isFullAccess,type PraxisStatus} from './praxis-permissions'

const props=defineProps<{access:PraxisStatus;busy:boolean;replaceTemporary:boolean}>()
const emit=defineEmits<{change:[body:object]}>()
const confirm=useConfirm(),store=useWorkspace()
const scopeName=computed(()=>store.data?.projects.find(p=>p.id===props.access.sales?.projectId&&p.deletedAt==null)?.name||'原项目不可用')
const command=ref<HTMLInputElement>(),card=ref<HTMLElement>()
const copied=ref(false),copyError=ref(false),editing=ref(false),justEnabled=ref(false)
const reached=ref(false)
const expired=computed(()=>props.access.expired||reached.value)
const configured=computed(()=>!!props.access.revision)
const active=computed(()=>props.access.active&&!expired.value)
const endLabel=computed(()=>props.access.expiresAt?new Date(props.access.expiresAt).toLocaleString('zh-CN',{
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false
}):'')
const full=computed(()=>isFullAccess(props.access))
const label=computed(()=>{
  if(props.access.invalid)return '授权异常'
  if(expired.value)return '已到期'
  if(!active.value)return '未授权'
  const mode=full.value?'全局托管':props.access.write||props.access.drafts||props.access.sales?.assignments==='submit'?'读写':'只读'
  return (editing.value?'当前授权':'已授权')+' · '+mode
})
const scope=computed(()=>props.access.sales?.projectId?'仅限「'+scopeName.value+'」':'全部项目，含未关联数据')
const summary=computed(()=>{
  const {sales,write,reminders,drafts,reports}=props.access
  const items=[]
  if(sales?.tasks??!sales?.only)items.push({icon:'checkcircle',label:write?'管理任务':'查看任务和项目'})
  if(sales?.materials)items.push({icon:'folder',label:'查阅项目资料'})
  if(reminders)items.push({icon:'bell',label:'查看任务提醒'})
  if(sales?.assignments==='submit')items.push({icon:'transfer',label:'接收委派并交回成果'})
  else if(sales?.assignments==='read')items.push({icon:'transfer',label:'接收委派'})
  if(drafts||reports)items.push({icon:'report',label:drafts?'查看报告和保存草稿':sales?.projectId?'查看报告素材':'查看报告和素材'})
  return items
})
let timer:number
function updateExpiry(){
  const end=props.access.expiresAt
  reached.value=end!=null&&Date.now()>=end
}
watch(()=>props.access.expiresAt,updateExpiry,{immediate:true})
onMounted(()=>{
  timer=window.setInterval(updateExpiry,1000)
  document.addEventListener('visibilitychange',updateExpiry)
})
onUnmounted(()=>{
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange',updateExpiry)
})
watch(()=>props.access.revision,()=>{
  justEnabled.value=props.access.active
  editing.value=false
})
async function edit(value:boolean){
  editing.value=value
  justEnabled.value=false
  await nextTick()
  card.value?.querySelector<HTMLElement>(value?'.grant-mode input:checked':'.praxis-edit')?.focus({preventScroll:true})
}
async function revoke(){
  const invalid=!!props.access.invalid
  const clear=invalid||expired.value
  const action=clear?'清除授权':'撤销授权'
  const question=clear?'清除这台 Mac 上的开物授权记录？工作区数据会保留。':
    '撤销这台 Mac 上的开物授权？已连接的会话将无法继续使用罗盘工具，已保存的内容会保留。'
  const body={action:'revoke-praxis',agent:'praxis-mac',confirmed:true,...(!invalid&&{expectedRevision:props.access.revision})}
  if(await confirm(question,action))emit('change',body)
}
async function copy(){
  try{await navigator.clipboard.writeText(props.access.command);copied.value=true;copyError.value=false}
  catch{copied.value=false;copyError.value=true;command.value?.focus();command.value?.select()}
}
</script>

<template>
  <section ref="card" class="connection-card praxis-access" aria-labelledby="praxis-title">
    <div class="praxis-head">
      <span class="agent-mark"><WorkspaceIcon name="link"/></span>
      <h3 id="praxis-title">开物 Praxis</h3>
      <span class="praxis-state" :class="{enabled:active,warning:expired||access.invalid}" aria-live="polite">{{label}}</span>
      <UiButton v-if="!access.invalid&&!editing" variant="primary" class="praxis-edit" :disabled="busy" @click="edit(true)">
        {{expired?'重新授权':configured?'调整授权':'设置授权'}}
      </UiButton>
    </div>
    <div v-if="access.invalid" class="praxis-actions invalid-access">
      <p role="alert">本机授权记录异常，已停止访问。请清除后重新授权。</p>
      <UiButton :disabled="busy" @click="revoke">清除授权</UiButton>
    </div>
    <PraxisGrantForm v-else-if="editing" :key="access.revision??'new'" :access="access"
      :expired="expired" :busy="busy" :replace-temporary="replaceTemporary" :end-label="endLabel"
      @cancel="edit(false)" @change="emit('change',$event)"/>
    <p v-else-if="!configured" class="muted">需要开物访问工作台时，选择项目范围、权限和有效期。</p>
    <p v-else-if="expired" class="muted">{{endLabel?'授权已于 '+endLabel+' 到期。':'授权已到期。'}}重新授权后，开物才可继续访问。</p>
    <template v-else-if="active">
      <p v-if="access.offline" role="alert">本机连接未启动。请检查罗盘目录权限并重新打开罗盘。</p>
      <div class="scope-summary">
        <p><span>项目范围</span>{{scope}}</p>
        <p><span>有效期</span>{{endLabel?endLabel+' 到期':'长期有效'}}</p>
        <ul aria-label="当前权限">
          <li v-for="item in summary" :key="item.icon"><WorkspaceIcon :name="item.icon"/>{{item.label}}</li>
        </ul>
      </div>
      <p v-if="access.sales&&!access.sales.extended&&(access.sales.materials||access.sales.assignments!=='none')" class="upgrade-hint">
        <WorkspaceIcon name="info"/>在「调整授权」中确认后，可读取{{[access.sales.materials?'完整纪要':'',access.sales.assignments!=='none'?'本机开物的委派历史':''].filter(Boolean).join('和')}}。
      </p>
      <p v-if="justEnabled&&!access.offline" role="status">请在开物中停用再启用一次「牛马罗盘」连接器。</p>
    </template>
    <div v-if="!access.invalid&&!editing" class="praxis-tools">
      <details @toggle="copied=false;copyError=false">
        <summary>如何连接开物</summary>
        <p class="muted">凭证保存在这台 Mac 的钥匙串中。在开物添加 MCP 时，服务标识填 niuma，选择 stdio，粘贴以下启动命令，参数留空。修改授权后，在开物停用再启用连接器。</p>
        <div class="praxis-actions">
          <input ref="command" readonly aria-label="开物启动命令" :value="access.command" @focus="command?.select()">
          <UiButton @click="copy">{{copied?'已复制':'复制命令'}}</UiButton>
        </div>
        <p v-if="copyError" role="alert">已选中命令，请手动复制。</p>
      </details>
      <button v-if="configured" type="button" class="revoke" :disabled="busy" @click="revoke">{{expired?'清除授权':'撤销授权'}}</button>
    </div>
  </section>
</template>

<style scoped>
.upgrade-hint{display:flex;align-items:center;gap:6px;color:var(--accent);font-size:12px;line-height:1.6}
.praxis-access{display:grid;grid-template-columns:minmax(0,1fr);gap:13px;line-height:1.55;container-type:inline-size}
.praxis-access{--mark-color:var(--aqua)}
.invalid-access{justify-content:space-between}
.invalid-access button{color:var(--red)}
.praxis-head,.praxis-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;min-width:0}
.praxis-head h3,.praxis-access p{margin:0}
.praxis-head .praxis-edit{margin-left:auto}
.praxis-state{color:var(--muted);font-size:12px;display:inline-flex;align-items:center;gap:6px}
.praxis-state::before{content:'';width:6px;height:6px;background:currentColor;border-radius:50%}
.praxis-state.enabled{color:var(--green)}
.praxis-state.warning{color:var(--amber)}
.scope-summary{display:flex;gap:11px 26px;flex-wrap:wrap;align-items:baseline}
.scope-summary p{display:flex;gap:10px;min-width:0;font-weight:520;font-variant-numeric:tabular-nums}
.scope-summary p span{flex:none;font-weight:400;color:var(--muted)}
.scope-summary ul{display:flex;align-items:center;flex-wrap:wrap;gap:7px 17px;width:100%;margin:0;padding:0;list-style:none}
.scope-summary li{display:flex;align-items:center;gap:5px;color:#ccc9dc;font-size:12px}
.scope-summary svg{width:15px;height:15px;color:var(--aqua)}
.praxis-actions input[readonly]{flex:1 1 200px;min-width:0;font-size:12px;max-width:100%}
.praxis-tools{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;align-items:start;border-top:1px solid var(--setting-divider);padding-top:9px}
.praxis-tools details{grid-column:1/-1;grid-row:1;min-width:0}
.praxis-tools summary,.revoke{display:block;color:var(--accent);font-size:12px;line-height:26px;cursor:pointer;width:fit-content}
.praxis-tools summary:hover{color:var(--text)}
.revoke{grid-column:2;grid-row:1;position:relative;background:none;padding:0 3px;border:0;color:var(--muted)}
.revoke:hover{color:var(--red)}
.revoke:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:4px}
.praxis-tools details p{padding:9px 0}
@container (max-width:435px){
  .praxis-head{display:grid;grid-template-columns:auto 1fr auto;gap:4px 8px}
  .praxis-head .praxis-state{grid-row:2;grid-column:1/-1}
  .praxis-head .praxis-edit{grid-area:1/3}
  .scope-summary{gap:7px}
  .scope-summary p{width:100%}
  .scope-summary p span{width:55px}
}
@container (max-width:290px){.praxis-head .agent-mark{display:none}.praxis-head{grid-template-columns:1fr auto}.praxis-head .praxis-edit{grid-column:2}}
</style>
