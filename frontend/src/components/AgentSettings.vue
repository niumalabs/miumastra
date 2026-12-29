<script setup lang="ts">
import {onMounted,onUnmounted,ref} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import WorkspaceIcon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
import Employees from './fieldwork/Employees.vue'
import PraxisAccess from './PraxisAccess.vue'
import type {PraxisStatus} from './praxis-permissions'
import {useConfirm} from './use-confirm'

type Grant={delegationOnly?:boolean;assign?:boolean;reminders?:boolean;drafts?:boolean;agent:string;write:boolean;reports:boolean;expiresAt:number}
const delegationOnly=ref(false),assign=ref(false),reminders=ref(false),drafts=ref(false)
const actions={submit_assignment:'交回委派成果',assign_task:'调整归属',save_report_draft:'保存报告草稿',create_task:'新建',record_progress:'记录进展',complete_task:'完成',close_task:'关闭'}
type Entry={at:number;agent:string;action:keyof typeof actions;number:number}
type Access={grants:Grant[];token?:string;writes:Entry[];praxis?:PraxisStatus;warning?:string}
const praxis=ref<PraxisStatus>(),temporaryOpen=ref(false),loaded=ref(false)
const writes=ref<Entry[]>([])
const confirm=useConfirm()
const agent=ref(''),write=ref(false),reports=ref(false),busy=ref(false),error=ref('')
const grants=ref<Grant[]>([]),token=ref(''),issuedTo=ref('')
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
    <div class="section-heading"><h2 class="settings-title"><WorkspaceIcon name="link"/>Agent 接入</h2><UiButton :disabled="busy" @click="refresh()"><WorkspaceIcon name="restart"/>刷新授权</UiButton></div>
    <p v-if="!loaded&&busy" role="status" class="muted">正在读取授权…</p>
    <details class="routing-options">
      <summary><WorkspaceIcon name="layers"/>岗位与执行渠道 <small>新委派的默认选择</small></summary>
      <Employees/>
    </details>
    <PraxisAccess v-if="praxis" :access="praxis" :busy="busy" :replace-temporary="grants.some(g=>g.agent==='praxis-mac')" @change="refresh"/>
    <p v-if="error" role="alert">{{error}}</p>
    <button v-if="praxis" type="button" class="temporary-toggle" aria-controls="temporary-agent" :aria-expanded="temporaryOpen" @click="temporaryOpen=!temporaryOpen">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m6 3 5 5-5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      临时授权 <span>其他 MCP 客户端 · 1 小时</span>
    </button>
    <form v-if="loaded" id="temporary-agent" v-show="!praxis||temporaryOpen" @submit.prevent="grant">
      <p class="muted">本机 MCP 端口 {{port}}。临时授权一小时后或服务重启后失效，不能发消息或发布报告。</p>
      <label class="ui-field"><span>Agent 标识</span><input required v-model.trim="agent" :disabled="busy" maxlength="40" pattern="[a-z][a-z0-9_\-]{1,39}" placeholder="例如 project-helper" autocomplete="off"></label>
      <p class="muted">以小写字母开头，限 2 至 40 个小写字母、数字、下划线或短横线。每个客户端使用独立标识，续授权时沿用原标识。</p>
      <label class="settings-row"><span>仅接收本渠道的委派并交回成果</span><input type="checkbox" v-model="delegationOnly" :disabled="busy"></label>
      <p v-if="delegationOnly" class="muted">在「售前工作 → 数字员工」添加同标识的 MCP 渠道。此凭证无法查询其他任务或验收成果。</p>
      <template v-else><strong>访问权限</strong><p class="muted">默认可读取全部任务、项目和清单。按需开启以下权限。</p>
      <label class="settings-row"><span>允许新建、记录进展、完成及关闭任务</span><input type="checkbox" v-model="write" :disabled="busy"></label>
      <label class="settings-row"><span>允许调整任务清单和项目</span><input type="checkbox" v-model="assign" :disabled="busy"></label>
      <label class="settings-row"><span>允许读取任务提醒与通知时间设置</span><input type="checkbox" v-model="reminders" :disabled="busy"></label>
      <label v-if="reports" class="settings-row"><span>允许新建和修改报告草稿</span><input type="checkbox" v-model="drafts" :disabled="busy"></label>
      <label class="settings-row"><span>允许读取报告和素材</span><input type="checkbox" v-model="reports" :disabled="busy"></label>
      </template>
      <div class="form-footer"><UiButton type="submit" variant="primary" :disabled="busy||!agent||!!token">生成临时凭证</UiButton></div>
    </form>
    <div v-if="token">
      <label class="ui-field"><span>{{issuedTo}} 的临时凭证</span><input readonly :value="token" @focus="($event.target as HTMLInputElement).select()" autocomplete="off"></label>
      <p class="muted">仅本次显示。请存入客户端的密钥配置，勿发送到聊天中。离开页面不会撤销授权。</p>
      <UiButton @click="token=''">隐藏凭证</UiButton>
    </div>
    <h3 v-if="loaded&&(!praxis||grants.length)">{{praxis?'有效的临时授权':'当前授权'}}（{{grants.length}}）</h3>
    <p v-if="loaded&&!grants.length&&!praxis" class="muted">暂无有效授权。</p>
    <article class="settings-row" v-for="g in grants" :key="g.agent">
      <div><strong>{{g.agent}}</strong> · {{new Date(g.expiresAt).toLocaleTimeString()}} 到期<p class="muted">{{scope(g)}}</p></div>
      <UiButton :disabled="busy" @click="revoke(g.agent)">撤销授权</UiButton>
    </article>
    <template v-if="writes.length">
      <h3>最近的任务操作</h3>
      <p v-for="(entry,i) in writes" :key="i">{{entry.agent}} · {{actions[entry.action]}} <span v-if="entry.number">#{{entry.number}}</span> · {{new Date(entry.at).toLocaleString()}}</p>
    </template>
  </section>
</template>

<style scoped>
.agent-settings { display:grid; gap:12px; grid-template-columns:minmax(0,1fr); overflow-wrap:anywhere; }
.agent-settings .section-heading { margin-bottom:0; }
#temporary-agent { display:grid; gap:10px; grid-template-columns:minmax(0,1fr); }
.agent-settings .settings-row { gap:12px; padding-top:10px; line-height:1.5; }
.agent-settings label.settings-row { cursor:pointer; min-height:38px; }
.agent-settings .settings-row > div { min-width:0; }
.agent-settings .form-footer { margin-top:2px; }
.agent-settings h3 { border-top:1px solid var(--line); padding-top:12px; }
.agent-settings input[readonly] { font-family:ui-monospace,monospace; }
.agent-settings :deep(input[type=checkbox]){
  appearance:none;display:grid;place-items:center;width:16px;height:16px;min-height:0;padding:0;margin:0;
  border:1.5px solid #78748e;background:#161620;border-radius:5px;flex:none;cursor:pointer
}
.agent-settings :deep(input[type=checkbox]:checked){background:var(--accent);border-color:var(--accent)}
.agent-settings :deep(input[type=checkbox]:checked::after){content:"";border:solid #22193e;border-width:0 2px 2px 0;width:4px;height:8px;transform:translateY(-1px) rotate(45deg)}
.agent-settings :deep(input[type=checkbox]:enabled:hover){border-color:var(--focus)}
.agent-settings :deep(input[type=checkbox]:focus-visible){outline:2px solid var(--focus);outline-offset:3px}
.agent-settings :deep(input[type=checkbox]:disabled){cursor:default;opacity:.55}
.temporary-toggle{display:flex;align-items:center;gap:8px;flex-wrap:wrap;cursor:pointer;background:transparent;border:0;color:var(--text);font:inherit;font-weight:600;padding:6px 0;text-align:left}
.temporary-toggle span{font-size:12px;color:var(--muted);font-weight:400}
.temporary-toggle svg,.temporary-toggle:hover{color:var(--accent)}
.temporary-toggle[aria-expanded=true] svg{transform:rotate(90deg)}
.temporary-toggle:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:4px}
.agent-settings article button{flex:none}
.agent-settings form strong{margin-top:4px;color:var(--aqua)}
.agent-settings form .form-footer{margin:0}
.routing-options{border-block:1px solid var(--line);padding-block:12px;margin:10px 0}
.routing-options>summary{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:14px;font-weight:600;flex-wrap:wrap}
.routing-options>summary svg{width:16px;color:var(--accent)}.routing-options small{color:var(--muted);font-weight:400}
.routing-options>summary::after{margin-left:auto}
</style>
