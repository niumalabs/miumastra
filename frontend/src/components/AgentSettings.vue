<script setup lang="ts">
import {onMounted,onUnmounted,ref,watch} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import WorkspaceIcon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
import Employees from './fieldwork/Employees.vue'
import {useContext} from './fieldwork/useContext'
import AgentMode from './AgentMode.vue'
import AgentActivity,{type AgentEntry} from './AgentActivity.vue'
import PraxisAccess from './PraxisAccess.vue'
import type {PraxisStatus} from './praxis-permissions'
import {useConfirm} from './use-confirm'

type Grant={delegationOnly?:boolean;assign?:boolean;reminders?:boolean;drafts?:boolean;agent:string;write:boolean;reports:boolean;expiresAt:number}
const delegationOnly=ref(false),assign=ref(false),reminders=ref(false),drafts=ref(false)
const {data:desk,error:routeError,reload}=useContext('routing')
type Access={grants:Grant[];token?:string;writes:AgentEntry[];praxis?:PraxisStatus;warning?:string}
const praxis=ref<PraxisStatus>(),loaded=ref(false)
const writes=ref<AgentEntry[]>([])
const confirm=useConfirm()
const agent=ref(''),write=ref(false),reports=ref(false),busy=ref(false),error=ref('')
const grants=ref<Grant[]>([]),token=ref(''),issuedTo=ref('')
watch(reports,value=>{if(!value)drafts.value=false})
const port=location.port
const scope=(g:Omit<Grant,'expiresAt'>)=>g.delegationOnly?'仅查看指派给此标识的委派、摘录和历史，允许交回成果': ['读取全部任务、项目和清单',g.write&&'新建任务、记录进展、完成及关闭任务',g.reports&&'读取报告及素材',g.assign&&'调整任务归属',g.reminders&&'读取提醒与通知时间设置',g.drafts&&'保存报告草稿'].filter(Boolean).join('，')
let timer:number|undefined
const controller=new AbortController()
async function refresh(body?:object){
  if(busy.value)return
  busy.value=true;error.value=''
  try{
    const data=await requestWorkspaceJson<Access>('/api/settings/agents',body,{signal:controller.signal})
    const issued=grants.value.find(g=>g.agent===issuedTo.value)
    const preserve=body&&issued&&data.grants.some(g=>g.agent===issued.agent&&g.expiresAt===issued.expiresAt)
    grants.value=data.grants;writes.value=data.writes;praxis.value=data.praxis;error.value=data.warning??''
    loaded.value=true
    token.value=data.token??(preserve?token.value:'')
    if(data.token){issuedTo.value=agent.value;agent.value='';write.value=false;reports.value=false;assign.value=false;reminders.value=false;drafts.value=false}
  }catch(cause){error.value=cause instanceof Error?cause.message:'无法读取授权，请刷新。'}
  finally{busy.value=false}
}
async function grant(){
  const next=delegationOnly.value?{agent:agent.value,delegationOnly:true,write:false,reports:false}:{agent:agent.value,write:write.value,reports:reports.value,assign:assign.value,reminders:reminders.value,drafts:reports.value&&drafts.value}
  if(await confirm('允许 '+next.agent+' 在一小时内'+scope(next)+'？请仅授权可信客户端。'))await refresh({...next,action:'grant',confirmed:true})
}
async function revoke(id:string){
  if(await confirm('立即撤销 '+id+' 的工作台访问权限？'))await refresh({agent:id,action:'revoke',confirmed:true})
}
onMounted(()=>{
  void refresh()
  timer=window.setInterval(()=>{
    grants.value=grants.value.filter(g=>g.expiresAt>Date.now())
    if(!grants.value.some(g=>g.agent===issuedTo.value))token.value=''
  },10000)
})
onUnmounted(()=>{controller.abort();window.clearInterval(timer);token.value=''})
</script>
<template>
  <section class="agent-settings">
    <div class="section-heading"><h2 class="settings-title"><WorkspaceIcon name="link"/>Agent 接入</h2><UiButton :disabled="busy" @click="refresh()"><WorkspaceIcon name="restart"/>{{busy?'读取中…':'刷新授权'}}</UiButton></div>
    <Employees :desk="desk" :error="routeError" @reload="reload"/>
    <p v-if="!loaded&&busy" role="status">正在读取授权…</p>
    <p v-if="error" role="alert" class="agent-error">{{error}}</p>
    <PraxisAccess v-if="praxis" :access="praxis" :busy="busy" :replace-temporary="grants.some(g=>g.agent==='praxis-mac')" @change="refresh"/>
    <details v-if="loaded" class="agent-disclosure temporary" :open="!praxis">
      <summary class="agent-summary temporary-toggle">
        <span class="agent-mark"><WorkspaceIcon name="key"/></span>
        <span class="agent-title">临时授权</span>
        <span class="agent-meta">MCP 客户端 · 1 小时</span>
      </summary>
      <form id="temporary-agent" @submit.prevent="grant">
        <p class="muted">本机端口 {{port}}。凭证在 1 小时后或服务重启时失效，不能发送消息或发布报告。</p>
        <div class="temporary-identity">
          <label class="ui-field"><span>Agent 标识</span><input required v-model.trim="agent" :disabled="busy" maxlength="40" pattern="[a-z][a-z0-9_\-]{1,39}" placeholder="例如 project-helper" autocomplete="off" aria-describedby="agent-id-hint"></label>
          <AgentMode v-model="delegationOnly" name="temporary-mode" label="访问范围" :disabled="busy"
            :options="[{id:'temp-workspace',icon:'layers',text:'工作区'},{id:'temp-delegate',icon:'transfer',text:'仅限委派'}]"/>
        </div>
        <p id="agent-id-hint" class="muted">标识以小写字母开头，可用小写字母、数字、下划线和短横线，共 2 至 40 个字符。</p>
        <p v-if="delegationOnly" class="muted">仅接收本渠道的委派和摘录，可交回成果。请在「岗位与执行渠道」添加同标识的 MCP 渠道。</p>
        <template v-else>
          <p class="muted">默认可读取全部任务、项目和清单。按需增加权限。</p>
          <div class="temp-permissions" role="group" aria-label="附加权限">
            <label><input type="checkbox" v-model="write" :disabled="busy">新建任务、记进展、完成和关闭任务</label>
            <label><input type="checkbox" v-model="assign" :disabled="busy">调整任务所属清单和项目</label>
            <label><input type="checkbox" v-model="reminders" :disabled="busy">读取提醒与通知时间</label>
            <label><input type="checkbox" v-model="reports" :disabled="busy">读取报告和素材</label>
            <label v-if="reports"><input type="checkbox" v-model="drafts" :disabled="busy">新建和修改报告草稿</label>
          </div>
        </template>
        <div class="form-footer"><UiButton type="submit" variant="primary" :disabled="busy||!agent||!!token">生成临时凭证</UiButton></div>
      </form>
      <div v-if="token" class="issued-token">
        <label class="ui-field"><span>{{issuedTo}} 的临时凭证</span><input readonly :value="token" @focus="($event.target as HTMLInputElement).select()" autocomplete="off"></label>
        <p class="muted">仅本次显示。请存入客户端的密钥配置，勿发送到聊天中。离开页面不会撤销授权。</p>
        <UiButton @click="token=''">隐藏凭证</UiButton>
      </div>
    </details>
    <section v-if="loaded&&(!praxis||grants.length)" class="grant-list">
      <h3>{{praxis?'有效的临时授权':'当前授权'}}（{{grants.length}}）</h3>
      <p v-if="loaded&&!grants.length&&!praxis" class="muted">暂无有效授权。</p>
      <article class="settings-row" v-for="g in grants" :key="g.agent">
        <div><strong>{{g.agent}}</strong> · {{new Date(g.expiresAt).toLocaleTimeString()}} 到期<p class="muted">{{scope(g)}}</p></div>
        <UiButton :disabled="busy" @click="revoke(g.agent)">撤销授权</UiButton>
      </article>
    </section>
    <AgentActivity v-if="loaded" :writes="writes" :channels="desk?.channels"/>
  </section>
</template>

<style scoped>
.agent-settings{--agent-pad:16px;display:grid;gap:12px;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere;line-height:1.55}
.agent-settings .section-heading{margin-bottom:4px}
.agent-settings p,.agent-settings h3{margin:0}
.agent-settings .agent-disclosure{min-width:0;background:var(--setting-surface);border:1px solid var(--setting-divider);border-radius:13px}
.agent-settings :deep(.agent-summary){display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:10px;padding:12px var(--agent-pad);border-radius:12px}
.agent-settings :deep(.agent-summary:hover){background:#ffffff05;color:var(--focus)}
.agent-settings :deep(.agent-title){font-size:14px;font-weight:620}
.agent-settings :deep(.agent-meta){font-size:12px;color:var(--muted)}
.agent-settings :deep(.agent-mark){display:grid;place-items:center;width:30px;height:30px;color:var(--mark-color,var(--accent));background:color-mix(in srgb,currentColor 11%,transparent);border-radius:9px}
.agent-settings :deep(.agent-mark svg){width:17px;height:17px}
.temporary{--mark-color:var(--blue)}
.agent-settings :deep(details.agent-disclosure>summary::after){margin:0 3px 3px 4px;color:var(--muted);flex:none}
.agent-settings :deep(details.agent-disclosure[open]>summary::after){margin-block:3px 0}
.agent-settings .temporary #temporary-agent,.issued-token{display:grid;gap:10px;grid-template-columns:minmax(0,1fr);padding:0 var(--agent-pad) var(--agent-pad);border:0}
.agent-settings .settings-row{gap:12px;padding-top:10px;line-height:1.5}
.agent-settings .settings-row>div{min-width:0}
.agent-settings .form-footer{justify-content:flex-end;margin:0}
.agent-settings input[readonly]{font-family:ui-monospace,monospace}
.temporary-identity,.temp-permissions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 16px}
.temp-permissions label{display:flex;gap:9px;align-items:center;cursor:pointer;min-height:32px}
.issued-token button{justify-self:end}
.grant-list{padding:4px 2px;display:grid;gap:10px}
.grant-list button{flex:none;color:var(--red)}
.agent-error{display:flex;align-items:center;gap:10px}
#temporary-agent input[type=checkbox]{
  appearance:none;display:grid;place-items:center;width:16px;height:16px;min-height:0;padding:0;margin:0;
  border:1.5px solid #78748e;background:#161620;border-radius:5px;flex:none;cursor:pointer
}
#temporary-agent input[type=checkbox]:checked{background:var(--accent);border-color:var(--accent)}
#temporary-agent input[type=checkbox]:checked::after{content:"";border:solid #22193e;border-width:0 2px 2px 0;width:4px;height:8px;transform:translateY(-1px) rotate(45deg)}
#temporary-agent input[type=checkbox]:enabled:hover{border-color:var(--focus)}
#temporary-agent input[type=checkbox]:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
#temporary-agent input[type=checkbox]:disabled{cursor:default;opacity:.55}
@container settings (max-width:590px){.temporary-identity,.temp-permissions{grid-template-columns:minmax(0,1fr);row-gap:9px}}
@container settings (max-width:420px){
  .agent-settings{--agent-pad:12px}
  .agent-settings :deep(.agent-summary){grid-template-columns:auto minmax(0,1fr) auto;gap:1px 10px}
  .agent-settings :deep(.agent-summary .agent-mark){grid-row:1/3}
  .agent-settings :deep(.agent-summary .agent-meta){grid-column:2}
  .agent-settings :deep(details.agent-disclosure>summary::after){grid-column:3;grid-row:1/3}
}
</style>
