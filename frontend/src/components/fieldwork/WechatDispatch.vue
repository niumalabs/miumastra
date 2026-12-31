<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {useWorkspace} from '../../stores/workspace'
import {isRunner,runnerScope,usesModel,field,selectedModel,errorMessage,type Choices} from '../../api/fieldwork'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import UiButton from '../UiButton.vue'
import UiSelect from '../UiSelect.vue'
import {useConfirm} from '../use-confirm'
const props=defineProps<{desk:Choices}>()
const emit=defineEmits<{reload:[];expanded:[open:boolean]}>()
const store=useWorkspace(),confirm=useConfirm(),projectId=ref(''),roleId=ref(''),busy=ref(false),error=ref('')
const durations=[{value:'session',label:'临时 · 8 小时'},{value:'persistent',label:'长期有效'}] as const
const duration=ref<'session'|'persistent'>('session')
const projects=computed(()=>(store.data?.projects||[]).filter(p=>!p.deletedAt&&p.status==='active'))
const roles=computed(()=>props.desk.roles.filter(r=>props.desk.channels.some(c=>c.id===r.defaultChannel&&(usesModel(c.mode)||c.mode==='mcp'))))
const role=computed(()=>roles.value.find(r=>r.id===roleId.value))
const channel=computed(()=>props.desk.channels.find(c=>c.id===role.value?.defaultChannel))
const model=computed(()=>usesModel(channel.value?.mode)&&role.value?selectedModel(props.desk,role.value.modelKey):null)
const project=computed(()=>projects.value.find(p=>p.id===projectId.value))
const status=computed(()=>props.desk.dispatch)
const locked=computed(()=>!!(status.value?.roleId||status.value?.unreadable))
const changing=computed(()=>status.value?.enabled&&status.value.duration!==duration.value)
const summary=computed(()=>{
  const d=status.value
  if(!d?.enabled)return locked.value?'已暂停':'未开启'
  const name=d.duration==='persistent'?'长期有效':'临时开启'
  return name+' · '+(d.left?'剩余 '+d.left+' 单':'额度已用完')
})
const policy=computed(()=>duration.value==='persistent'?'仅本机有效，重启后自动恢复。每 8 小时最多 5 单。':'8 小时内最多 5 单，重启服务后失效。')
const localTime=(at:number)=>new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
watch(status,(d,old)=>{
  if(d?.ready!==old?.ready)error.value=''
  if(old&&old.roleId===d?.roleId&&old.projectId===d?.projectId&&old.duration===d?.duration)return
  if(d?.roleId)roleId.value=d.roleId
  if(d?.projectId)projectId.value=d.projectId
  duration.value=d?.duration||'session'
  error.value=''
},{immediate:true})
async function change(enabled:boolean){
  if(busy.value)return
  const r=role.value,p=project.value,c=channel.value,m=model.value,term=duration.value
  busy.value=true;error.value=''
  try{
    if(enabled&&(!r||!p||!c||!await confirm('仅允许本人微信明确点名「'+r.name+'」处理「'+p.name+'」。'+
      (m?(isRunner(c.mode)?runnerScope+'本条消息中明确标注的资料也会发送。':c.mode==='hermes'?'通过本机 Hermes，':'')+'将任务标题、项目名、期限和岗位要求交给 '+m.label+'（'+m.host+'）自动生成待审成果。':'对应的授权客户端「'+c.name+'」可领取协作单。')+
      (duration.value==='persistent'?'长期有效，可随时关闭。':'')+policy.value+(changing.value?'确认更改有效期？':'确认开启派工？'))))return
    await field('dispatch',{enabled,confirmed:true,duration:term,roleId:r?.id,projectId:p?.id,routeVersion:r?.routeVersion,roleName:r?.name,
      projectName:p?.name,channelId:c?.id,instruction:r?.instruction,target:m?.target})
    emit('reload')
  }catch(e){error.value=errorMessage(e)}
  finally{busy.value=false}
}
</script>
<template>
  <details class="wx" @toggle="emit('expanded',($event.currentTarget as HTMLDetailsElement).open)">
    <summary><WorkspaceIcon name="chat"/>微信点名派工 <span :class="{active:status?.enabled,paused:locked&&!status?.enabled}">{{summary}}</span></summary>
    <div class="body">
      <div class="picks">
        <UiSelect label="员工岗位" v-model="roleId" :options="roles.map(r=>({value:r.id,label:r.name}))" :disabled="busy||locked" placeholder="选择可执行的岗位"/>
        <UiSelect label="指定项目" v-model="projectId" :options="projects.map(p=>({value:p.id,label:p.name}))" :disabled="busy||locked" placeholder="选择进行中的项目"/>
      </div>
      <div class="policy">
        <fieldset :disabled="busy||(locked&&!status?.enabled)">
          <legend>授权有效期</legend>
          <div class="periods">
            <label v-for="item in durations" :key="item.value">
              <input type="radio" name="dispatch-period" v-model="duration" :value="item.value">
              <span>{{item.label}}</span>
            </label>
          </div>
        </fieldset>
        <p>{{policy}}</p>
      </div>
      <p v-if="locked&&!status?.enabled&&status?.status" role="alert">{{status.status}}</p>
      <p v-else-if="!roles.length">请先为岗位选择模型、Hermes 或 MCP 渠道。</p>
      <p v-else-if="!status?.ready" role="status">{{desk.runBlockedReason||'请在首选 Mac 连接本人微信。'}} 连接恢复后自动刷新。</p>
      <p v-else-if="!projects.length">请先将要派工的项目设为进行中。</p>
      <p v-else-if="usesModel(channel?.mode)&&!model">请先配置岗位模型。</p>
      <p v-else>仅处理本人单聊中按下方格式发送的新消息。{{model?(isRunner(channel?.mode)?channel?.name+' 使用 ':channel?.mode==='hermes'?'本机 Hermes 使用 ':'由 ')+model.label+' 起草，不附加历史消息。':channel?'等待 '+channel.name+' 领取，不会唤醒客户端。':''}}</p>
      <p class="example">@{{role?.name||'售前助理'}} {{project?.name||'项目全名'}} 明天下午四点准备交流提纲</p>
      <p v-if="isRunner(channel?.mode)">可在同一行末尾加「，资料：」和本单原文，最多 700 字。暂缓、等确认或要求外发的消息留待核对。</p>
      <p v-if="status?.enabled&&status.status" role="status">{{status.status}}</p>
      <p v-if="error" role="alert">{{error}}</p>
      <footer>
        <small v-if="changing">确认保存后生效</small>
        <small v-else-if="status?.enabled&&status.nextAt">下次可派工 {{localTime(status.nextAt)}}</small>
        <small v-else-if="status?.enabled&&status.until">有效至 {{localTime(status.until)}}</small>
        <UiButton :disabled="busy" @click="emit('reload')">刷新</UiButton>
        <UiButton v-if="locked" :disabled="busy" @click="change(false)">{{status?.unreadable?'清除授权':'关闭派工'}}</UiButton>
        <UiButton v-if="!locked||changing" variant="primary" :disabled="busy||!status?.ready||!role||!project||usesModel(channel?.mode)&&!model" @click="change(true)">{{changing?'保存有效期':'开启派工'}}</UiButton>
      </footer>
    </div>
  </details>
</template>
<style scoped>
.wx{border:1px solid var(--setting-divider);border-radius:12px;background:var(--panel);margin-bottom:8px}
summary,.wx footer{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
summary{padding:14px 16px;cursor:pointer;font-weight:650}
summary svg{width:18px;height:18px;color:var(--aqua)}
summary span,.wx small{font-size:12px;color:var(--muted);font-weight:400}
summary span{margin-left:auto}
summary .active{color:var(--green)}
summary .paused{color:var(--amber)}
summary:after{content:'＋';color:var(--accent)}
.wx[open] summary:after{content:'−'}
.body{display:grid;gap:12px;padding:0 16px 14px;grid-template-columns:minmax(0,1fr)}
.picks,.policy{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
.picks>*,.policy>*{min-width:0}
.policy{align-items:end}
fieldset{padding:0;border:0;margin:0}
legend{padding:0;margin-bottom:6px;font-size:13px;color:#ccc9dc;font-weight:550}
.periods{display:flex;gap:3px;padding:3px;border-radius:8px;border:1px solid var(--control-border);background:var(--control-bg)}
.periods label{flex:1;position:relative;cursor:pointer}
.periods input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:inherit}
.periods span{display:grid;place-items:center;min-height:28px;font-size:13px;border-radius:5px;color:var(--muted)}
.periods :checked+span{background:color-mix(in srgb,var(--accent) 17%,var(--panel));color:var(--accent);font-weight:600}
.periods input:enabled:hover+span{color:var(--text)}
.periods input:disabled{cursor:default}
.periods input:focus-visible+span,summary:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
.body p{font-size:12px;margin:0;line-height:1.6;color:var(--muted);overflow-wrap:anywhere}
.policy p{display:flex;align-items:center;min-height:36px}
.body .example{background:var(--control-bg);padding:8px 12px;border-radius:6px;color:var(--aqua)}
.body [role=alert]{color:var(--red)}
.wx footer{justify-content:flex-end}
.wx small{margin-right:auto}
@container (max-width:520px){
  .picks,.policy{grid-template-columns:minmax(0,1fr);gap:8px}
  .policy p{min-height:0}
  .wx small{flex-basis:100%}
  .wx footer{gap:6px}
  .wx footer .ui-button{padding:5px 9px}
}
</style>
