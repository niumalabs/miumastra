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
  return (editing.value?'当前 · ':'已授权 · ')+(props.access.expiresAt?'':'长期')+mode
})
const scope=computed(()=>props.access.sales?.projectId?'仅限「'+scopeName.value+'」':'全部项目，含未关联数据')
const summary=computed(()=>[
  (props.access.sales?.tasks??!props.access.sales?.only)?(props.access.write?'查看和修改任务':'查看任务和项目'):null,
  props.access.sales?.materials?'查阅项目资料':null,
  props.access.reminders?'查看任务提醒':null,
  props.access.sales?.assignments==='submit'?'接收委派并交回成果':props.access.sales?.assignments==='read'?'接收委派':null,
  props.access.drafts?'查看报告和保存草稿':props.access.reports?(props.access.sales?.projectId?'查看报告素材':'查看报告和素材'):null
].filter(Boolean).join(' · '))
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
      <h3 id="praxis-title">开物 Praxis</h3>
      <span class="praxis-state" :class="{enabled:active,warning:expired||access.invalid}" aria-live="polite">{{label}}</span>
      <span v-if="endLabel" class="muted expiry">{{endLabel}}{{expired?'':' 到期'}}</span>
    </div>
    <template v-if="access.invalid">
      <p role="alert">本机授权记录异常，已停止访问。请清除后重新授权。</p>
      <UiButton :disabled="busy" @click="revoke">清除授权</UiButton>
    </template>
    <PraxisGrantForm v-else-if="editing||!configured" :key="access.revision??'new'" :access="access"
      :expired="expired" :busy="busy" :replace-temporary="replaceTemporary" :end-label="endLabel"
      @cancel="edit(false)" @change="emit('change',$event)"/>
    <template v-else>
      <p v-if="active&&access.offline" role="alert">本机连接未启动。请检查罗盘目录权限并重新打开罗盘。</p>
      <div class="praxis-actions">
        <p v-if="expired">此前授权已失效，开物无法继续访问。</p>
        <p v-else class="scope-summary"><strong>{{scope}}</strong>{{full?'管理任务、查阅资料和提醒、处理委派、读写报告草稿':summary}}</p>
        <div class="action-group">
          <UiButton :disabled="busy" @click="revoke">{{expired?'清除授权':'撤销授权'}}</UiButton>
          <UiButton variant="primary" class="praxis-edit" :disabled="busy" @click="edit(true)">{{expired?'重新授权':'调整授权'}}</UiButton>
        </div>
      </div>
      <p v-if="active&&access.sales&&!access.sales.extended&&(access.sales.materials||access.sales.assignments!=='none')" class="upgrade-hint">
        <WorkspaceIcon name="info"/>在「调整授权」中确认后，可读取{{[access.sales.materials?'完整纪要':'',access.sales.assignments!=='none'?'本机开物的委派历史':''].filter(Boolean).join('和')}}。
      </p>
      <p v-if="active&&justEnabled&&!access.offline" role="status">请在开物中停用再启用一次「牛马罗盘」连接器。</p>
    </template>
    <details v-if="!access.invalid" @toggle="copied=false;copyError=false">
      <summary>如何连接开物</summary>
      <p class="muted">凭证保存在这台 Mac 的钥匙串。首次添加 MCP 时，服务标识填 niuma，选择 stdio，启动命令用下方路径，参数留空。更改授权后，在开物停用再启用一次连接器。</p>
      <div class="praxis-actions">
        <input ref="command" readonly aria-label="开物启动命令" :value="access.command" @focus="command?.select()">
        <UiButton @click="copy">{{copied?'已复制':'复制命令'}}</UiButton>
      </div>
      <p v-if="copyError" role="alert">已选中命令，请手动复制。</p>
    </details>
  </section>
</template>

<style scoped>
.upgrade-hint{display:flex;align-items:center;gap:6px;color:var(--accent);font-size:12px;line-height:1.6}
.praxis-access{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;justify-items:start;line-height:1.55;font-size:13px}
.praxis-head,.praxis-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;width:100%;min-width:0}
.praxis-actions{justify-content:space-between}
.praxis-head h3,.praxis-access p{margin:0}
.praxis-state{color:var(--muted);font-size:12px;display:inline-flex;align-items:center;gap:6px}
.praxis-state::before{content:'';width:6px;height:6px;background:currentColor;border-radius:50%}
.scope-summary{color:var(--muted);overflow-wrap:anywhere}
.scope-summary strong{display:block;margin-bottom:4px;color:var(--accent)}
.praxis-state.enabled{color:var(--green)}
.praxis-state.warning{color:var(--amber)}
.expiry{font-variant-numeric:tabular-nums}
.action-group{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-left:auto}
.praxis-actions>p{flex:1 1 256px}
.praxis-actions input[readonly]{flex:1 1 210px;min-width:0;font-size:12px;max-width:100%}
.praxis-access details{border-top:1px solid var(--line);padding-top:8px;width:100%;min-width:0}
.praxis-access summary{cursor:pointer;color:var(--accent);font-size:12px;line-height:24px;width:fit-content}
.praxis-access summary:hover{color:var(--text)}
.praxis-access summary:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:4px}
.praxis-access details p{padding:6px 0 10px}
</style>
