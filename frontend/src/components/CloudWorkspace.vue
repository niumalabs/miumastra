<script setup lang="ts">
import {computed,ref,onMounted,onUnmounted} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {usePreferences} from '../stores/preferences'
import UiButton from './UiButton.vue'
import SyncDevice from './SyncDevice.vue'
import Icon from './WorkspaceIcon.vue'

type Status={
  enabled?:boolean;side:number;paused:boolean;active:boolean;peerOnline:boolean;peerActive:boolean
  waitSeconds?:number;verified:boolean;last:number;peerTime:number;paired:boolean;checked:number;confirmed:number
  confirmedAt:number;receivedAt:number;uploadedSeq:number;cloudConfirmed?:number
  lan?:{connected:boolean;fallback:boolean;ms?:number}
  modelState:string;modelSharing:boolean;modelVersion:number
  error?:string;issue?:string;broken?:boolean;backup:string;conflicts:{id:string;kind:string;created:number}[]
  name:string;peerName?:string;space?:{group:string;name:string};pending?:boolean;fingerprint?:string
  request?:{id:string;name:string;fingerprint:string};approved?:boolean;legacy?:boolean
  allowTakeover:boolean;canSetTakeover:boolean;received:boolean
}
const prefs=usePreferences()
const checkedNow=ref(0),adoptVersion=ref(0)
const modelHints:Record<string,string>={
  unsupported:'尚未确认另一台 Mac 支持模型同步，请检查对方的版本和连接。',
  waiting:'正在等待 iCloud 下载配置。',sending:'等待另一台 Mac 接收配置。',synced:'两端模型配置一致。',
  conflict:'本机配置不同，已保留。使用首选配置将替换本机接口和密钥。',
  remoteConflict:'另一台 Mac 已保留本地配置，请在该设备确认是否替换。',
  error:'配置同步失败，正在重试。请检查两端模型设置与云盘文件。'
}
const status=ref<Status>(),error=ref(''),busy=ref(false),versions=ref(''),selected=ref('')
const names:Record<string,string>={tasks:'任务',messages:'消息',meetings:'听记',reports:'报告',reviews:'复盘',lists:'清单',projects:'项目',cloud_preferences:'个人偏好',notification_settings:'通知设置',report_delivery_settings:'报告计划',task_sources:'任务来源'}
const receiptTime=(stamp:number)=>stamp&&new Date(stamp).toDateString()===new Date().toDateString()
  ?new Date(stamp).toLocaleTimeString('zh-CN',{hour12:false}):time(stamp)
const time=(stamp:number)=>stamp?new Date(stamp).toLocaleString('zh-CN',{hour12:false}):'暂无记录'
let timer:ReturnType<typeof setInterval>
const state=computed(()=>{
  const s=status.value
  if(error.value||s?.broken||s?.error||s?.issue)return '等待处理'
  if(!s)return '检查中…'
  if(s.pending||s.request)return '等待确认'
  if(!s.enabled)return s.space?'可接入':'未开启'
  if(s.paused)return '已暂停'
  if(!s.paired)return s.approved?'等待接入':'等待另一台 Mac'
  if(s.checked>s.confirmed&&s.lan?.connected&&!s.lan.fallback)return '直连发送中'
  if(s.checked>s.confirmed)return s.uploadedSeq>=s.checked?'等待接收':'等待上传'
  if(!s.peerOnline)return '另一台 Mac 离线'
  if(!s.verified)return '确认连接中'
  return s.received?'已同步':'同步中'
})
const direct=computed(()=>status.value?.lan?.connected&&!status.value.lan.fallback)
const api='/api/settings/cloud'
async function run(action='inspect',id=''){
  if(busy.value)return
  busy.value=true
  if(action!=='inspect')error.value=''
  const s=status.value
  try{
    if(action==='versions'){
      const data=await requestWorkspaceJson<{versions:unknown}>(api,{action,id})
      versions.value=JSON.stringify(data.versions,null,2);selected.value=id;return
    }
    if(action!=='inspect'){
      await requestWorkspaceJson(api,{action,
        ...(action==='enable'?{group:s?.space?.group||'',layout:prefs.settings}:{}),
        ...(action==='approve'?{id:s?.request?.id,fingerprint:s?.request?.fingerprint}:{}),
        ...(action==='modelSync'?{allowed:!s?.modelSharing}:{}),
        ...(action==='adoptModels'?{version:adoptVersion.value}:{}),
        ...(action==='handoff'?{allowed:!s?.allowTakeover}:{})})
    }
    status.value=await requestWorkspaceJson<Status>(api,{action:'inspect'})
    if(action==='sync')checkedNow.value=Date.now()
    if(action==='adoptModels'||status.value.modelState!=='conflict'||status.value.modelVersion!==adoptVersion.value)adoptVersion.value=0
    if(error.value==='未能读取同步状态')error.value=''
  }catch(e){error.value=action==='inspect'?'未能读取同步状态':e instanceof Error?e.message:'操作未完成'}
  finally{busy.value=false}
}
onMounted(()=>{void run();timer=setInterval(()=>run(),3000)})
onUnmounted(()=>clearInterval(timer))
</script>

<template>
  <section class="cloud-panel" aria-label="iCloud 同步">
    <header class="row">
      <h2><Icon name="cloud"/>iCloud 同步</h2>
      <span aria-live="polite" class="sync-state" :class="{ok:state==='已同步',warning:state==='等待处理'}">{{state}}</span>
      <button v-if="!status?.pending" class="switch" role="switch" aria-label="iCloud 同步"
        :aria-checked="!!status?.enabled&&!status.paused" :disabled="busy||!status||status.broken||!!status.issue&&!status.enabled"
        @click="run(!status?.enabled?'enable':status.paused?'resume':'pause')"></button>
    </header>
    <p v-if="error||status?.error||status?.issue" role="alert">{{error||status?.error||status?.issue}}</p>
    <template v-if="status&&!status.broken">
      <div v-if="status.pending" class="row request">
        <div><b>等待 {{status.peerName}} 同意</b><p>请在首选 Mac 核对设备标识 <code>{{status.fingerprint}}</code>。等待期间本机后台任务暂停。</p></div>
        <UiButton :disabled="busy" @click="run('cancel')">取消接入</UiButton>
      </div>
      <template v-else-if="!status.enabled">
        <p v-if="status.space">发现「{{status.space.name}}」。开启后请在该 Mac 确认，两端会先备份本机数据，再合并工作区。</p>
        <p v-else-if="!status.issue">在常用 Mac 开启后，再从另一台 Mac 接入。首次合并任务、听记、消息与附件前会自动备份。</p>
        <p>如果只是换机，用下方「历史备份」恢复即可。</p>
      </template>
      <template v-else>
        <div class="row devices-head">
          <h3>我的设备</h3>
          <span v-if="checkedNow&&!status.paused" class="muted" role="status">已请求更新 {{receiptTime(checkedNow)}}</span>
          <UiButton v-if="!status.paused" :disabled="busy" @click="run('sync')"><Icon name="transfer"/>立即同步</UiButton>
        </div>
        <div class="devices" :class="{paired:status.paired}">
          <SyncDevice local :name="status.name" :laptop="!/mini|imac|studio/i.test(status.name)" :preferred="!status.side"
            :active="status.active&&!status.paused" :state="status.paused?'已暂停':status.active?'主设备':status.error?'等待重试':'待命中'"/>
          <template v-if="status.paired">
            <Icon class="transfer" name="transfer"/>
            <SyncDevice :name="status.peerName||'另一台 Mac'" :laptop="/book/i.test(status.peerName||'')" :preferred="!!status.side"
              :active="status.peerActive&&!status.paused&&!status.error" :state="status.paused||status.error?'状态未知':status.peerActive?'主设备':status.peerOnline?'在线待命':'暂未连接'"/>
          </template>
          <div v-if="status.paired&&!status.paused" class="route row">
            <strong :class="{ok:direct}"><Icon :name="direct?'transfer':'cloud'"/>{{direct?'局域网直连':'iCloud 中转'}}</strong>
            <span v-if="direct&&status.lan?.ms!=null">最近一批直连确认用时 {{status.lan.ms}} 毫秒</span>
            <span v-else-if="direct">有变更时直接传给另一台 Mac</span>
            <span v-else-if="status.lan?.fallback">这批数据通过 iCloud 传输</span>
            <span v-else>两台 Mac 使用新版并在同一局域网时优先直连</span>
          </div>
          <p v-if="status.paired&&!status.paused" aria-live="polite" class="receipts">
            <span>本机最近接收 {{receiptTime(status.receivedAt)}}</span>
            <span v-if="status.checked>status.confirmed&&direct">等待直连回执</span>
            <span v-else-if="status.checked>status.confirmed" class="warning">{{status.uploadedSeq>=status.checked?'已上传，等待对方接收':'等待 iCloud 上传'}}</span>
            <span v-else>对方已接收 {{receiptTime(status.confirmedAt)}}</span>
          </p>
        </div>
        <p v-if="status.paused">本机已暂停同步和后台任务。重新打开上方开关即可恢复。</p>
        <div v-else-if="status.request" class="row request">
          <div><b>{{status.request.name}} 请求接入</b><p>请核对另一台 Mac 的标识 <code>{{status.request.fingerprint}}</code>，同意后两端将合并数据。</p></div>
          <UiButton variant="primary" :disabled="busy" @click="run('approve')">同意接入</UiButton>
        </div>
        <UiButton v-else-if="status.legacy" :disabled="busy" @click="run('advertise')">允许另一台 Mac 发现本机</UiButton>
        <p v-else-if="!status.paired">{{status.approved?'已同意接入，等待另一台 Mac 完成首次同步。':'在同一 iCloud 账户的另一台 Mac 上，看到本机名称后开启同步，再回到这里确认。'}}</p>
        <div v-if="status.paired" class="row rule request handoff">
          <div><b>自动切换主设备</b>
            <p v-if="status.waitSeconds">约 {{status.waitSeconds}} 秒后尝试接管后台任务。</p>
            <p v-else>{{status.allowTakeover?'首选 Mac 离线约 3 分钟后，备用 Mac 尝试接管。首选 Mac 上线后自动交回。':'仅首选 Mac 执行后台任务。'}}{{status.side?'在首选 Mac 上设置。':''}}</p>
          </div>
          <button v-if="status.canSetTakeover" class="switch" role="switch" aria-label="自动切换主设备" :aria-checked="status.allowTakeover" :disabled="busy||status.paused" @click="run('handoff')"></button>
        </div>
        <div v-if="status.paired" class="row rule request model-sync">
          <div><b>同步模型与密钥</b>
            <p>{{status.side?'由首选 Mac 开启。':''}}加密同步接口、API Key、模型和功能分配，不写入历史备份。</p>
            <p v-if="!status.paused&&modelHints[status.modelState]" :class="{ok:status.modelState==='synced',warning:['error','conflict','remoteConflict'].includes(status.modelState)}">{{modelHints[status.modelState]}}</p>

          </div>
          <button v-if="!status.side" class="switch" role="switch" aria-label="同步模型与密钥" :aria-checked="status.modelSharing" :disabled="busy||status.paused" @click="run('modelSync')"></button>
          <div v-else-if="status.modelState==='conflict'&&!status.paused" class="row adopt">
            <UiButton v-if="!adoptVersion" :disabled="busy" @click="adoptVersion=status.modelVersion">使用首选配置</UiButton>
            <template v-else>
              <UiButton :disabled="busy" @click="adoptVersion=0">取消</UiButton>
              <UiButton variant="primary" :disabled="busy" @click="run('adoptModels')">确认替换本机配置</UiButton>
            </template>
          </div>
        </div>
        <details><summary>同步详情</summary>
          <p>最近检查 {{time(status.last)}} · 对方 iCloud 心跳 {{time(status.peerTime)}}</p>
          <p>对方已确认 {{status.confirmed}} / {{status.checked}} 批<span v-if="status.cloudConfirmed!=null">，iCloud 回执已到第 {{status.cloudConfirmed}} 批</span>。</p>
          <p>有变更时同步，空闲时约每 30 秒检查主备状态。直连中断后自动使用 iCloud。点「立即同步」可马上检查两端进度。</p>
          <p v-if="status.modelSharing&&!status.side">关闭模型同步后，另一台 Mac 已接收的配置会保留。</p>
          <p>关闭同步会暂停本机后台任务。两端需分别配置渠道和授权，云盘延迟会影响交接。同步前副本保存在本机工作区 {{status.backup}}。</p>
        </details>
        <details v-if="status.conflicts.length"><summary>冲突副本 · {{status.conflicts.length}}</summary>
          <p>已保留两个版本。可复制需要的内容，在相应页面重新编辑。</p>
          <div v-for="c in status.conflicts" :key="c.id">
            <UiButton @click="run('versions',c.id)">{{names[c.kind]||c.kind}} · {{time(c.created)}}</UiButton>
            <pre v-if="selected===c.id">{{versions}}</pre>
          </div>
        </details>
      </template>
    </template>
  </section>
</template>
<style scoped>
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.row>*{min-width:0;max-width:100%}
.devices-head h3{margin-right:auto}
.devices{display:grid;align-items:center;gap:9px 18px;grid-template-columns:minmax(0,1fr);padding:13px 15px;border-radius:10px;background:#13152188;border:1px solid #bbc6ff1d}
.transfer{display:none;color:#979bbd}
.route{grid-column:1/-1;border-top:1px solid var(--setting-divider);padding-top:10px;gap:4px 12px;color:var(--muted);font-size:12px;line-height:1.5}
.route strong{display:inline-flex;align-items:center;gap:6px;color:#b9d9ff}
.route svg{width:15px;height:15px}
.route span{overflow-wrap:anywhere}
.cloud-panel .receipts{display:grid;gap:4px;font-size:12px;font-variant-numeric:tabular-nums}
.receipts{grid-column:1/-1}
.rule{border-top:1px solid var(--setting-divider);padding-top:12px}
.handoff,.model-sync{flex-wrap:nowrap}
.model-sync:has(.adopt){flex-wrap:wrap}
.request>div{flex:1 1 220px}
.model-sync .adopt{flex:0 1 auto}
.cloud-panel :is(.request,details) p{margin-top:4px}
summary{color:var(--muted);font-size:12px;line-height:1.6}
summary:hover,code{color:var(--focus)}
pre{white-space:pre-wrap;max-height:240px;overflow:auto}
@container (min-width:505px){
  .devices.paired,.cloud-panel .receipts{grid-template-columns:minmax(0,1fr) 21px minmax(0,1fr);column-gap:clamp(12px,3.5cqi,30px)}
  .transfer{display:block;width:21px;height:21px}
  .receipts span:last-child{grid-column:3}
}
@container (max-width:504px){
  .devices{padding:11px}
  .devices .device+.transfer+.device{border-top:1px solid var(--setting-divider);padding-top:9px}
  .devices-head .muted{order:3;width:100%}
}
</style>
