<script setup lang="ts">
import {ref,onMounted,onUnmounted} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {usePreferences} from '../stores/preferences'
import UiButton from './UiButton.vue'
type Status={
  enabled?:boolean; side:number; paused:boolean;active:boolean;peerOnline:boolean;peerActive:boolean
  waitSeconds?:number;verified:boolean;last:number;peerTime:number;paired:boolean;checked:number;confirmed:number
  error?:string;broken?:boolean;backup:string;code?:string;conflicts:{id:string;kind:string;created:number}[]
}
const prefs=usePreferences()
const status=ref<Status>(),mode=ref(''),key=ref(''),error=ref(''),busy=ref(false),copied=ref(false)
const versions=ref(''),selected=ref('')
const names:Record<string,string>={tasks:'任务',messages:'消息',meetings:'听记',reports:'报告',reviews:'复盘',lists:'清单',projects:'项目',cloud_preferences:'个人偏好',notification_settings:'通知设置',report_delivery_settings:'报告计划',task_sources:'任务来源'}
const time=(stamp:number)=>stamp?new Date(stamp).toLocaleString('zh-CN',{hour12:false}):'暂无记录'
let timer:ReturnType<typeof setInterval>
async function run(action='status',id=''){
  if(busy.value)return
  busy.value=true
  if(action!=='status')error.value=''
  try{
    const data=await requestWorkspaceJson<Status&{versions?:unknown}>('/api/settings/cloud',action==='status'?undefined:
      {action,id,code:action==='join'?key.value.trim():undefined,layout:action==='create'?prefs.settings:undefined})
    if(action==='versions'){versions.value=JSON.stringify(data.versions,null,2);selected.value=id;return}
    if(action==='show'){key.value=data.code||'';return}
    if(action==='join'||data.paired)key.value=''
    if(data.code)key.value=data.code
    status.value=data
    if(data.enabled)mode.value=''
  }catch(e){error.value=e instanceof Error?e.message:'未能连接本机同步服务'}
  finally{busy.value=false}
}
async function copy(){
  try{await navigator.clipboard.writeText(key.value);copied.value=true}
  catch{error.value='请选中配对码手动复制。'}
}
onMounted(()=>{void run();timer=setInterval(()=>run(),6000)})
onUnmounted(()=>clearInterval(timer))
</script>
<template>
  <div class="cloud-panel">
    <div v-if="status?.enabled||status?.broken" class="cloud-heading">
      <div class="line"><strong>双机同步</strong><span class="state" :class="{ok:status?.verified&&!status?.error&&!status?.paused}">{{status?.broken||status?.error?'等待处理':status?.paused?'已暂停':!status?.enabled?'未开启':!status.paired?'等待配对':!status.verified?'等待云端确认':status.confirmed>=status.checked?'对端已接收':'等待对端接收'}}</span></div>
      <p>两台 Mac 持续交换变更，自动切换主设备。</p>
    </div>
    <p v-if="error||status?.error" role="alert">{{error||status?.error}}</p>
    <template v-if="status&&!status.broken">
      <details v-if="!status.enabled" class="setup">
        <summary>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 16H3V5h16v4M1 19h7M11 19V12h11v7M10 20h13"/></svg>
          <span><strong>双机同步</strong><small>两台 Mac 持续同步并自动切换主设备，单次换机无需开启。</small></span>
          <span class="state">未开启</span>
        </summary>
        <h3>设置这台 Mac</h3>
        <div class="choices">
          <button :class="{chosen:mode==='create'}" @click="mode='create';key=''"><b>首选设备</b><span>在日常使用的 Mac 创建同步空间</span></button>
          <button :class="{chosen:mode==='join'}" @click="mode='join';key=''"><b>备用设备</b><span>在 Mac mini 输入工作区配对码</span></button>
        </div>
        <template v-if="mode">
          <input v-if="mode==='join'" v-model="key" type="password" autocomplete="off" placeholder="粘贴 43 位工作区配对码" aria-label="工作区配对码">
          <p>首次开启会先备份本机，再将两端数据合并并上传至同一 iCloud 云盘。并发修改优先保留删除状态，其余优先首选设备，冲突副本可查看。请确认两台设备均属于你。</p>
          <div class="line"><UiButton variant="primary" :loading="busy" :disabled="mode==='join'&&key.trim().length!==43" @click="run(mode)">{{mode==='create'?'备份并开启同步':'备份并加入同步'}}</UiButton>
          <UiButton :disabled="busy" @click="mode='';key=''">取消</UiButton></div>
        </template>
      </details>
      <template v-else>
        <template v-if="!status.paired&&status.side===0">
          <p>请在 Mac mini 选择「备用设备」并输入工作区配对码。它是解密密钥，请勿发给他人或截屏分享。</p>
          <div v-if="key" class="line"><input readonly :value="key" aria-label="工作区配对码"><UiButton @click="copy">{{copied?'已复制':'复制'}}</UiButton><UiButton @click="key=''">隐藏</UiButton></div>
          <div v-else><UiButton @click="run('show')">显示配对码</UiButton></div>
        </template>
        <div class="devices">
          <div class="line"><b>本机 · {{status.side?'备用设备':'首选设备'}}</b><span>{{status.active?'主设备 · 执行中':status.paused?'暂停中':'后台待命'}}</span></div>
          <div class="line"><b>{{status.side?'首选设备':'备用设备'}}</b><span>{{status.peerActive?'主设备 · 执行中':status.peerOnline?'在线待命':status.paired?'未收到近期心跳':'未配对'}}</span></div>
        </div>
        <p v-if="status.paired&&!status.active&&!status.error&&!status.paused" role="status">
          {{!status.verified?'等待本机心跳上传，后台任务暂不执行。':status.waitSeconds?'首选设备失联，约 '+status.waitSeconds+' 秒后尝试接管。':status.peerActive?'由对端执行后台任务，本机继续同步。':'正在核对对端心跳和变更，等待交接。'}}
        </p>
        <p>最近检查 {{time(status.last)}}<br>对端心跳 {{time(status.peerTime)}} · 已确认 {{status.confirmed}} / {{status.checked}} 批变更</p>
        <div class="line"><UiButton v-if="!status.paused" variant="primary" :loading="busy" @click="run('sync')">立即同步</UiButton>
          <UiButton :disabled="busy" @click="run(status.paused?'resume':'pause')">{{status.paused?'恢复同步':'暂停本机同步与后台任务'}}</UiButton></div>
        <details v-if="status.conflicts.length"><summary>冲突副本 · {{status.conflicts.length}}</summary>
          <p>已保留两个版本。可复制需要的内容，在相应页面重新编辑。</p>
          <div v-for="c in status.conflicts" :key="c.id">
            <UiButton @click="run('versions',c.id)">{{names[c.kind]||c.kind}} · {{time(c.created)}}</UiButton>
            <pre v-if="selected===c.id">{{versions}}</pre>
          </div>
        </details>
        <details><summary>本机同步前备份</summary><p>工作区目录下的 {{status.backup}}</p></details>
      </template>
      <template v-if="status.enabled"><h3>自动切换主设备</h3>
      <p>每 30 秒更新心跳。首选设备失联约 3 分钟后，备用设备尝试接管。首选设备恢复后自动交回。无法确认上传时，后台任务暂停。</p>
      <p>保持两端罗盘运行。接收消息和自动发送需要每台 Mac 分别配置渠道及授权。云盘延迟可能影响切换，测试期间请核对发送记录。</p></template>
    </template>
  </div>
</template>
<style scoped>
.cloud-panel{display:grid;gap:14px;min-width:0;overflow-wrap:anywhere}
.cloud-heading,.devices,.choices button{border:1px solid var(--line);border-radius:12px;padding:15px}
.cloud-heading{background:radial-gradient(ellipse at top right,#369cd62b,transparent 75%),var(--surface)}
.cloud-heading strong{font-size:18px}.line{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.cloud-heading .line,.devices .line{justify-content:space-between}
.cloud-heading p{margin-top:10px}.devices .line+.line{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}
.choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:12px}
.choices button{display:grid;text-align:left;gap:6px;color:inherit;cursor:pointer;background:var(--surface);white-space:normal;height:auto}
.choices .chosen,.choices button:hover{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--surface))}
p,h3{margin:0}p,.choices span,.state{font-size:13px;line-height:1.65}h3{font-size:15px}
.state,.devices span,summary{color:var(--accent)}.ok{color:var(--success,var(--accent))}
details[open]{display:grid;gap:12px}summary{cursor:pointer}input{min-width:0;flex:1 1 240px;font:13px monospace}
pre{white-space:pre-wrap;max-height:260px;overflow:auto;font-size:12px}
.setup{border:1px solid var(--line);border-radius:13px;background:var(--surface);padding:0 18px}
.setup summary{display:flex;align-items:center;gap:10px;padding:16px 0;color:inherit;list-style:none}
.setup summary::-webkit-details-marker{display:none}
.setup summary svg{color:var(--accent);flex:none}
.setup summary strong{font-size:16px}
.setup summary small{display:block;font-size:12px;line-height:1.6;margin-top:4px;color:var(--muted)}
.setup summary .state{margin-left:auto;white-space:nowrap;color:var(--muted);font-size:12px}
.setup summary:after{content:'';width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);flex:none}
.setup[open] summary:after{transform:rotate(45deg)}
.setup[open]{padding-bottom:16px}
.setup summary:hover strong{color:var(--focus)}
@media(max-width:540px){.setup summary svg,.setup summary .state{display:none}}
</style>
