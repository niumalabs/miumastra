<script setup lang="ts">
import {computed,ref,onMounted,onUnmounted} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {usePreferences} from '../stores/preferences'
import UiButton from './UiButton.vue'
import Icon from './WorkspaceIcon.vue'

type Status={
  enabled?:boolean;side:number;paused:boolean;active:boolean;peerOnline:boolean;peerActive:boolean
  waitSeconds?:number;verified:boolean;last:number;peerTime:number;paired:boolean;checked:number;confirmed:number
  confirmedAt:number;receivedAt:number;uploadedSeq:number
  modelState:string;modelSharing:boolean;modelVersion:number
  error?:string;issue?:string;broken?:boolean;backup:string;conflicts:{id:string;kind:string;created:number}[]
  name:string;peerName?:string;space?:{group:string;name:string};pending?:boolean;fingerprint?:string
  request?:{id:string;name:string;fingerprint:string};approved?:boolean;legacy?:boolean
  allowTakeover:boolean;canSetTakeover:boolean;received:boolean
}
const prefs=usePreferences()
const checkedNow=ref(0),adoptVersion=ref(0)
const modelHints:Record<string,string>={
  unsupported:'请将另一台 Mac 升级到 1.8.14 或更新版本。',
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
  if(!s)return '检查中…'
  if(s.broken||s.error||s.issue)return '等待处理'
  if(s.pending||s.request)return '等待确认'
  if(!s.enabled)return s.space?'可接入':'未开启'
  if(s.paused)return '已暂停'
  if(!s.paired)return s.approved?'等待接入':'等待另一台 Mac'
  if(s.checked>s.confirmed)return s.uploadedSeq>=s.checked?'待对端确认':'等待上传'
  if(!s.peerOnline)return '对端离线'
  if(!s.verified)return '核对心跳'
  return s.received?'已同步':'同步中'
})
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
      <Icon name="cloud"/><h2>iCloud 同步</h2>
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
        <p v-else-if="!status.issue">两台 Mac 日常共用任务、听记、消息和附件。先在常用 Mac 开启，另一台看到设备名后再开启。首次同步前自动备份本机。</p>
        <p>只需换机？直接用下方「历史备份」恢复即可。</p>
      </template>
      <template v-else>
        <div class="row rule"><h3>我的设备</h3>
          <UiButton v-if="!status.paused" :disabled="busy" @click="run('sync')">立即同步</UiButton>
        </div>
        <div class="row device"><Icon :name="/mini|imac|studio/i.test(status.name)?'desktop':'laptop'" /><b>{{status.name}} · 本机</b><span>{{status.side?'备用':'首选'}}</span>
          <strong :class="{ok:status.active}">{{status.paused?'已暂停':status.active?'主设备':status.error?'等待重试':'待命中'}}</strong>
        </div>
        <div v-if="status.paired" class="row device"><Icon :name="/book/i.test(status.peerName||'')?'laptop':'desktop'" /><b>{{status.peerName||'另一台 Mac'}}</b><span>{{status.side?'首选':'备用'}}</span>
          <strong :class="{ok:status.peerActive&&!status.paused}">{{status.paused||status.error?'状态未知':status.peerActive?'主设备':status.peerOnline?'在线待命':'未收到心跳'}}</strong>
        </div>
        <p v-if="status.paused">本机已暂停同步和后台任务。重新打开上方开关即可恢复。</p>
        <div v-else-if="status.request" class="row request">
          <div><b>{{status.request.name}} 请求接入</b><p>请核对另一台 Mac 的标识 <code>{{status.request.fingerprint}}</code>，同意后两端将合并数据。</p></div>
          <UiButton variant="primary" :disabled="busy" @click="run('approve')">同意接入</UiButton>
        </div>
        <UiButton v-else-if="status.legacy" :disabled="busy" @click="run('advertise')">允许另一台 Mac 发现本机</UiButton>
        <p v-else-if="!status.paired">{{status.approved?'已同意接入，等待另一台 Mac 完成首次同步。':'在同一 iCloud 账户的另一台 Mac 上，看到本机名称后开启同步，再回到这里确认。'}}</p>
        <p v-if="status.paired&&!status.paused" aria-live="polite" class="receipts">
          <span v-if="status.checked>status.confirmed">第 {{status.checked}} 批{{status.uploadedSeq>=status.checked?'已上传，等待对端确认':'等待 iCloud 上传'}}</span>
          <span v-else-if="status.confirmedAt">对端已接收 {{receiptTime(status.confirmedAt)}}</span>
          <span>本机最近接收 {{receiptTime(status.receivedAt)}}</span>
          <span v-if="checkedNow">已请求更新 {{receiptTime(checkedNow)}}</span>
        </p>
        <div v-if="status.paired" class="row rule request handoff">
          <div><b>自动切换主设备</b>
            <p v-if="status.waitSeconds">约 {{status.waitSeconds}} 秒后尝试接管后台任务。</p>
            <p v-else>{{status.allowTakeover?'首选 Mac 离线约 3 分钟后由备用 Mac 尝试接管，重新上线后自动交回。':'仅首选 Mac 执行后台任务。'}}{{status.side?'在首选 Mac 上设置。':''}}</p>
          </div>
          <button v-if="status.canSetTakeover" class="switch" role="switch" aria-label="自动切换主设备" :aria-checked="status.allowTakeover" :disabled="busy||status.paused" @click="run('handoff')"></button>
        </div>
        <div v-if="status.paired" class="row rule request model-sync">
          <div><b>同步模型与密钥</b>
            <p>{{status.side?'由首选 Mac 开启。':'加密发送到已配对的 Mac。'}}包含接口、API Key、模型和功能分配，不写入历史备份。</p>
            <p v-if="!status.paused&&modelHints[status.modelState]" :class="{ok:status.modelState==='synced',warning:['error','conflict','remoteConflict'].includes(status.modelState)}">{{modelHints[status.modelState]}}</p>
            <p v-if="status.modelSharing&&!status.side">关闭后，另一台 Mac 已接收的配置会保留。</p>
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
          <p>最近检查 {{time(status.last)}} · 对端心跳 {{time(status.peerTime)}} · 已确认 {{status.confirmed}} / {{status.checked}} 批</p>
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
.cloud-panel{container-type:inline-size;display:grid;grid-template-columns:minmax(0,1fr);gap:9px;min-width:0;margin-bottom:12px;padding:16px 18px;border:1px solid #7fbaff45;border-radius:13px;background:linear-gradient(115deg,#538aff1c,transparent 70%),var(--surface);font-size:13px;overflow-wrap:anywhere}
.cloud-panel :is(h2,h3,p){margin:0}
.cloud-panel h2{font-size:17px}
.cloud-panel h3{font-size:14px;margin-right:auto}
.cloud-panel p,.device span,summary{color:var(--muted);font-size:12px;line-height:1.6}
.cloud-panel header svg{width:24px;height:24px;color:#8ec8ff}
.row{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.row>*{min-width:0;max-width:100%}
.sync-state,.device strong{margin-left:auto;color:var(--muted);font-size:12px;font-weight:500}
.sync-state:before{content:'';background:currentColor;display:inline-block;vertical-align:2px;border-radius:50%;width:7px;height:7px;margin-right:6px}
.cloud-panel .ok{color:var(--green)}
.cloud-panel .warning,.cloud-panel [role=alert]{color:var(--amber)}
.rule{padding-top:12px;border-top:1px solid var(--line)}
.device svg,summary:hover,code{color:var(--focus)}
.request>div{flex:1 1 180px}
.model-sync{flex-wrap:nowrap;align-items:flex-start}
.model-sync:has(.adopt){flex-wrap:wrap}
.model-sync .adopt{flex:0 1 auto}
.receipts{font-variant-numeric:tabular-nums;display:flex;flex-wrap:wrap;gap:2px 16px}
.request p,details p{margin-top:5px}
summary{cursor:pointer}
pre{white-space:pre-wrap;max-height:240px;overflow:auto}
.switch{position:relative;flex:none;width:38px;height:22px;min-height:0;border-radius:14px;border:1px solid var(--line-strong);background:var(--line-strong);padding:0;cursor:pointer}
.switch:before{position:absolute;content:'';top:2px;left:2px;width:16px;height:16px;background:#fff;border-radius:50%}
.switch[aria-checked=true]{background:var(--accent)}
.switch[aria-checked=true]:before{left:18px}
.switch:hover:not(:disabled){border-color:var(--focus)}
.switch:disabled{opacity:.55;cursor:default}
.switch:focus-visible,summary:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
@media(max-width:600px){.cloud-panel{padding:12px}.row{gap:6px}.cloud-panel h2{font-size:15px}.sync-state{font-size:11px}.device b{flex:1}}
@container(max-width:275px){
  .cloud-panel header svg{display:none}
  .cloud-panel header{flex-wrap:nowrap}
  .cloud-panel header h2{flex:none}
  .handoff{flex-wrap:nowrap;align-items:baseline}
  .handoff .switch{align-self:flex-start}
}
</style>
