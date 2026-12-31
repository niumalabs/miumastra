<script setup lang="ts">
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {channelApi,createWechatBindingFlow,dingtalkDraft,sameDingtalkBinding,dingStates,wechatStates,wechatOutbound,wechatReceipts,type BindingView,type ChannelConnections,type DingtalkDraft,type ReceiverState} from '../api/channel-commands'
import {useWorkspace} from '../stores/workspace'
import {formatDateTime} from '../composables/dates'
import WorkspaceIcon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
const emit=defineEmits<{dirty:[boolean];devices:[]}>()
const store=useWorkspace()
const currentOrigin=typeof location==='undefined'?'':location.origin
const state=ref<ChannelConnections|null>(null),loading=ref(false),feedback=ref(''),failed=ref(false)
const binding=ref<BindingView>({phase:'idle',image:'',message:''}),pin=ref('')
const ding=ref<DingtalkDraft|null>(null),token=ref('')
let alive=true,loadEpoch=0,refreshTimer:number
const pairing=computed(()=>['requesting','waiting','scanned','pin'].includes(binding.value.phase))
const locked=computed(()=>pairing.value||!!ding.value||!!token.value)
watch(locked,value=>emit('dirty',value),{flush:'sync'})
const disabled=computed(()=>store.busy||loading.value||locked.value)
const issueText={'invalid-binding':'账号信息不完整，请断开并重新绑定。',occupied:'同一绑定已在其他工作台接收。请先暂停原连接，再在此继续接收。','lock-unavailable':'暂时无法锁定接收账号，请检查本机临时目录权限后重试。'}
const wx=computed(()=>state.value?.wechat)
const dingState=computed(()=>state.value?.dingtalk)
const receiverText:Record<ReceiverState,string>={
  local:'本机负责自动接收。每台 Mac 单独配置渠道。',
  waiting:'正在等待主设备确认。页面会自动刷新。',
  pending:'请先在首选 Mac 上同意本机接入。',
  paused:'iCloud 同步已暂停。请先恢复同步，再确认主设备。',
  peer:'另一台 Mac 负责自动接收。请在那台 Mac 上设置微信。',
  standby:'本机为备用设备，未开启自动接管。请在首选 Mac 上设置微信。',
  error:'暂时无法确认主设备。请刷新状态或检查 iCloud 同步。'
}
const canReceive=computed(()=>state.value?.mode==='local'&&state.value.receiver==='local')
const receiver=computed(()=>state.value?.mode==='local'&&(wx.value||dingState.value)
  ?receiverText[state.value.receiver??'error']??receiverText.error:'')
function channelLabel(channel:'wechat'|'dingtalk',status?:string){
  if(!status)return state.value?.unavailable.includes(channel)?'状态读取失败':'未启用真实接入'
  if(!canReceive.value&&status==='connected')return channel==='wechat'?'已绑定':'已配置'
  return (channel==='wechat'?wechatStates:dingStates)[status]??'状态待核对'
}
const flow=createWechatBindingFlow(channelApi,view=>{
  binding.value=view
  if(view.phase==='confirmed'||view.phase==='failed'){pin.value='';void load(false)}
})
async function load(clear=true,background=false){
  if(!alive)return false
  const ticket=++loadEpoch
  if(!background)loading.value=true
  if(clear){feedback.value='';failed.value=false}
  try{
    const result=await channelApi.read(AbortSignal.timeout(5000))
    if(!alive||ticket!==loadEpoch||(background&&(ding.value||token.value||store.busy)))return false
    state.value=result
    if((pairing.value||binding.value.phase==='failed')&&(!canReceive.value||wx.value?.state!=='unbound')){
      pin.value=''
      flow.cancel()
    }
    return true
  }catch{
    if(!alive||ticket!==loadEpoch)return false
    if(!background){state.value=null;tell('无法读取接入状态，请点击「刷新状态」重试。',true)}
    else if(state.value&&!locked.value&&!store.busy)state.value.receiver='error'
    return false
  }
  finally{if(alive&&ticket===loadEpoch)loading.value=false}
}
function refresh(){
  if(document.hidden||loading.value||store.busy||ding.value||token.value||!receiver.value)return
  void load(false,true)
}
onMounted(()=>{
  void load()
  refreshTimer=window.setInterval(refresh,5000)
  document.addEventListener('visibilitychange',refresh)
})
onUnmounted(()=>{
  alive=false;loadEpoch++;clearInterval(refreshTimer);document.removeEventListener('visibilitychange',refresh)
  flow.dispose();token.value='';ding.value=null;pin.value='';emit('dirty',false)
})
function tell(message:string,isError=false){feedback.value=message;failed.value=isError}
async function action(operation:()=>Promise<unknown>,success:string){
  if(store.busy)return false
  let ok=false
  try{
    ok=await store.write(operation,success)
    if(alive)tell(ok?success:store.notice||'操作未完成。',!ok)
    if(ok)await load(false)
  }finally{
    // Dirty forms and one-time tokens must still protect navigation after store.write.
    if(alive&&locked.value)store.editing=true
  }
  return ok
}
async function confirmReceiver(eligible:()=>boolean,message:string){
  // The role can change both while the page is idle and while the dialog is open.
  const ready=()=>alive&&!disabled.value&&canReceive.value&&eligible()
  const check=async()=>ready()&&await load()&&ready()
  if(!await check()||!await confirmAction(message))return false
  return check()
}
async function begin(){
  if(await confirmReceiver(()=>wx.value?.state==='unbound','同一微信账号只能由一个工作台接收。请确认其他工作台已停止接收该账号，再继续扫码。'))void flow.begin(true)
}
function verify(){flow.verify(pin.value.trim());pin.value=''}
function stopPairing(){pin.value='';flow.cancel();void load()}
async function resume(){
  if(!await confirmReceiver(()=>wx.value?.state==='paused','请确认其他工作台已停止接收该账号。要在本机继续接收微信消息吗？'))return
  await action(()=>channelApi.resume(true),'已请求继续接收，请查看连接状态。')
}
async function pause(){if(!disabled.value)await action(()=>channelApi.pause(),'微信接收已暂停。')}
async function disconnect(){
  if(disabled.value||!await confirmAction('断开会移除本机微信绑定，再次连接需要扫码。已保存的任务与消息会保留。若只想暂时停收，请保留绑定并暂停接收。','断开连接'))return
  await action(()=>channelApi.disconnect(true),'微信连接已断开。')
}
async function testSend(){
  if(!await confirmReceiver(()=>wx.value?.outbound==='ready','向当前绑定的本人微信发送一条固定测试消息？'))return
  let result:Awaited<ReturnType<typeof channelApi.send>>|undefined
  const ok=await action(async()=>{result=await channelApi.send(crypto.randomUUID(),undefined,true)},'已提交发送请求。')
  if(alive&&ok&&result)tell(wechatReceipts[result.status]??wechatReceipts.unknown,result.status!=='accepted')
  else if(alive&&!ok)tell((store.notice||'发送未确认。')+' 请先在微信核对，不要盲目重复发送。',true)
}
function editDing(){if(!disabled.value&&dingState.value)ding.value=dingtalkDraft(dingState.value)}
async function saveDing(){
  if(!ding.value||!dingState.value||store.busy||!await confirmAction('请确认其他工作台已停止接收该机器人消息。保存后，本机担任主设备时会自动接收。'))return
  const draft=ding.value,saved=dingState.value
  const ok=await action(()=>channelApi.saveDing(draft,true,saved),'配置已保存，连接状态以实际回读为准。')
  if(ok){ding.value=null}
}
async function pauseDing(){if(!disabled.value)await action(()=>channelApi.pauseDing(),'钉钉接收已暂停。')}
async function changeHearing(actionName:'issue'|'revoke'){
  if(disabled.value||!state.value?.hearing)return
  const message=actionName==='issue'?'生成新听记接收凭证会立即使旧凭证失效。确认继续？':'撤销后外部听记服务不能再写入，已保存纪要保留。确认撤销？'
  if(!await confirmAction(message))return
  let result:Awaited<ReturnType<typeof channelApi.hearing>>|undefined
  const ok=await action(async()=>{result=await channelApi.hearing(actionName,true)},actionName==='issue'?'听记接收已授权。':'听记接收已撤销。')
  if(ok&&alive&&result?.token)token.value=result.token
}
</script>
<template>
  <div class="connection-settings">
    <div class="section-heading"><h2 class="settings-title"><WorkspaceIcon name="chat"/>消息接入</h2><UiButton :disabled="disabled" @click="load()"><WorkspaceIcon name="restart"/>刷新状态</UiButton></div>
    <p v-if="loading&&!state" role="status">正在读取接入状态…</p>
    <template v-if="state">
      <p v-if="state.mode==='preview'" class="muted">当前为独立验收工作区，不启用真实渠道，不读取正式绑定。</p>
      <div v-if="receiver" class="receiver-state" :class="{waiting:!canReceive}">
        <p aria-live="polite">{{ receiver }}</p>
        <UiButton v-if="!canReceive" :disabled="disabled" @click="emit('devices')">查看设备</UiButton>
      </div>
      <section class="connection-card">
        <div class="section-heading"><h3><WorkspaceIcon name="chat"/>个人微信</h3><small :class="{connected:canReceive&&wx?.state==='connected'}">{{ channelLabel('wechat',wx?.state) }}</small></div>
        <p v-if="wx?.issue" role="alert">{{issueText[wx.issue]}}</p>
        <template v-if="wx">
          <p v-if="wx.state==='unbound'" class="muted">{{ canReceive?'用本人微信扫码连接，仅接收本人消息。':'本机成为主设备后可扫码连接。' }}</p>
          <p v-else-if="canReceive" class="muted">发送状态：{{ wechatOutbound[wx.outbound]??'待核对' }}<template v-if="wx.lastReceived"> · 最近收件 {{ formatDateTime(wx.lastReceived) }}</template></p>
          <p v-else-if="wx.state!=='expired'&&!wx.issue" class="muted">无需断开连接或重新扫码。</p>
          <div v-if="pairing" class="binding-panel">
            <img v-if="binding.image" :src="binding.image" alt="微信 ClawBot 绑定二维码">
            <p role="status">{{ binding.message }}</p>
            <form v-if="binding.phase==='pin'" class="form-grid" @submit.prevent="verify"><label class="ui-field"><span>微信验证码</span><input v-model="pin" inputmode="numeric" maxlength="12" autocomplete="one-time-code" required pattern="[0-9]{1,12}"></label><UiButton type="submit" variant="primary">验证</UiButton></form>
            <div class="form-footer"><UiButton @click="stopPairing">取消扫码</UiButton></div>
          </div>
          <div v-else-if="canReceive&&binding.phase==='failed'" class="binding-error">
            <p role="alert">{{ binding.message }}</p>
            <UiButton variant="primary" :disabled="disabled" @click="begin">重新获取二维码</UiButton>
          </div>
          <div v-else-if="canReceive||wx.state!=='unbound'" class="connection-actions">
            <UiButton v-if="wx.state==='unbound'" variant="primary" :disabled="disabled" @click="begin">扫码连接</UiButton>
            <template v-else>
              <UiButton v-if="canReceive&&wx.state==='paused'" :disabled="disabled" @click="resume">继续接收</UiButton>
              <UiButton v-if="!['paused','expired'].includes(wx.state)" :disabled="disabled" @click="pause">暂停接收</UiButton>
              <UiButton v-if="canReceive&&wx.outbound==='ready'" :disabled="disabled" @click="testSend">发送测试</UiButton>
              <UiButton :disabled="disabled" @click="disconnect">断开连接</UiButton>
            </template>
          </div>
        </template>
      </section>
      <section class="connection-card">
        <div class="section-heading"><h3><WorkspaceIcon name="send"/>企业钉钉</h3><small :class="{connected:canReceive&&dingState?.dingtalk==='connected'}">{{ channelLabel('dingtalk',dingState?.dingtalk) }}</small></div>
        <p v-if="dingState?.issue" role="alert">{{issueText[dingState.issue]}}</p>
        <p v-if="dingState?.capabilities?.send==='none'" class="muted">仅接收本人单聊，不自动回复或转发。</p>
        <form v-if="ding&&dingState" class="ding-form" @submit.prevent="saveDing">
          <p class="muted">使用企业内部机器人的 Stream 模式，应用可用范围仅限本人。</p>
          <label class="ui-field"><span>Client ID</span><input v-model="ding.clientId" required maxlength="200" :disabled="store.busy"></label>
          <label class="ui-field"><span>Client Secret</span><input v-model="ding.clientSecret" type="password" autocomplete="new-password" maxlength="1024" :required="!dingState.hasSecret||!sameDingtalkBinding(dingState,ding)" :placeholder="dingState.hasSecret&&sameDingtalkBinding(dingState,ding)?'留空保留原密钥':'填写密钥'" :disabled="store.busy"></label>
          <label class="ui-field"><span>企业 Corp ID</span><input v-model="ding.corpId" required maxlength="200" :disabled="store.busy"></label>
          <label class="ui-field"><span>本人 User ID</span><input v-model="ding.userId" required maxlength="200" :disabled="store.busy"></label>
          <p v-if="!canReceive" class="muted">可先保存配置，本机成为主设备后再接收。</p>
          <div class="form-footer"><UiButton :disabled="store.busy" @click="ding=null">取消</UiButton><UiButton variant="primary" type="submit" :disabled="store.busy">{{canReceive?'保存并连接':'保存配置'}}</UiButton></div>
        </form>
        <div v-else-if="dingState" class="connection-actions"><UiButton :disabled="disabled" @click="editDing">{{ canReceive&&dingState.dingtalk==='paused'?'配置并继续接收':'配置机器人' }}</UiButton><UiButton v-if="!['paused','unconfigured'].includes(dingState.dingtalk)" :disabled="disabled" @click="pauseDing">暂停接收</UiButton></div>
      </section>
      <section class="connection-card">
        <div class="section-heading"><h3><WorkspaceIcon name="mic"/>AI 听记</h3><small :class="{connected:state.hearing?.enabled}">{{ state.hearing?state.hearing.enabled?'接收已授权':'未授权':state.unavailable.includes('hearing')?'状态读取失败':'未启用真实接入' }}</small></div>
        <template v-if="state.hearing">
          <p class="muted">需由外部 Agent 提交听记。罗盘不会主动拉取，运行频率由外部任务决定。</p>
          <p v-if="state.hearing.receipts" class="muted">
            <template v-if="state.hearing.receipts.lastReceiptAt">
              最近导入回执 {{ formatDateTime(state.hearing.receipts.lastReceiptAt) }} · 累计纪要 {{ state.hearing.receipts.meetings }} 条、待办 {{ state.hearing.receipts.tasks }} 项（含已删除）
            </template>
            <template v-else>暂无外部导入回执</template>
          </p>
          <p v-if="state.hearing.enabled" class="muted receiver-address">接收接口：<code>{{ currentOrigin }}/api/collab/hearing/</code></p>
          <p v-if="state.hearing.changedAt" class="muted">最近授权：{{ formatDateTime(state.hearing.changedAt) }}</p>
          <div v-if="token" class="receiver-token">
            <label class="ui-field"><span>接收凭证（仅本次显示）</span><input :value="token" readonly autocomplete="off" @focus="($event.target as HTMLInputElement).select()"></label>
            <p class="muted">请妥善保存到自己的外部接收服务，不要转发给他人。</p>
            <UiButton @click="token=''">完成并隐藏凭证</UiButton>
          </div>
          <div v-else class="connection-actions"><UiButton :disabled="disabled" @click="changeHearing('issue')">{{ state.hearing.enabled?'重新生成凭证':'生成接收凭证' }}</UiButton><UiButton v-if="state.hearing.enabled" :disabled="disabled" @click="changeHearing('revoke')">撤销授权</UiButton></div>
        </template>
      </section>
    </template>
    <p v-if="feedback" :role="failed?'alert':'status'">{{ feedback }}</p>
  </div>
</template>
<style scoped>
.connection-settings,.connection-card,.ding-form,.receiver-token,.binding-panel{display:grid;gap:12px;min-width:0}
.receiver-state,.binding-error{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;flex-wrap:wrap;color:var(--muted)}
.receiver-state p,.binding-error p{flex:1 1 240px;overflow-wrap:anywhere}
.receiver-state.waiting{color:var(--amber)}
.connection-card{--channel:var(--green);gap:9px}
.connection-card:nth-of-type(2){--channel:#8cbdff}
.connection-card:nth-of-type(3){--channel:#e4a2ed}
.connection-card h3{display:flex;align-items:center;gap:9px}
.connection-card h3 svg{color:var(--channel);width:28px;height:28px;padding:5px;background:color-mix(in srgb,var(--channel) 11%,transparent);border-radius:8px}
.connection-card small.connected{color:var(--green)}
.connection-card small::before{content:"";display:inline-block;vertical-align:2px;width:6px;height:6px;background:currentColor;border-radius:50%;margin-right:6px}
.connection-card :is(p,small){overflow-wrap:anywhere}
@container settings (min-width:590px){
  .connection-card:has(> .connection-actions){grid-template-columns:minmax(0,1fr) auto;column-gap:16px}
  .connection-card>.section-heading{grid-column:1/-1}
  .connection-card>.connection-actions{grid-column:2;grid-row:2/span 2;align-self:center}
}
.connection-card small{color:var(--muted);text-align:right}
.connection-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.binding-panel img{width:min(100%,200px);height:auto;justify-self:center;background:white;border-radius:8px}
.binding-panel p{text-align:center}.receiver-address{overflow-wrap:anywhere}
.connection-settings,.connection-card,.ding-form{grid-template-columns:minmax(0,1fr)}
.connection-card .connection-actions{justify-content:start;gap:8px}
@container settings (min-width:520px){
  .ding-form{grid-template-columns:repeat(2,minmax(0,1fr))}
  .ding-form>:is(p,.form-footer){grid-column:1/-1}
}
</style>
