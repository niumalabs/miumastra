<script setup lang="ts">
import { computed,nextTick,onMounted,onUnmounted,ref,watch } from 'vue'
import {useRoute} from 'vue-router'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'
import OnlineUpdate from '../components/OnlineUpdate.vue'
import SettingsOverview from '../components/SettingsOverview.vue'
import UiButton from '../components/UiButton.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import NotificationPlanSettings from '../components/NotificationPlanSettings.vue'
import AgentSettings from '../components/AgentSettings.vue'
import ModelSettings from '../components/ModelSettings.vue'
import ChannelConnectionsSettings from '../components/ChannelConnectionsSettings.vue'
import ICloudLibrary from '../components/ICloudLibrary.vue'
import CloudWorkspace from '../components/CloudWorkspace.vue'
import WorkspaceBackupSettings from '../components/WorkspaceBackupSettings.vue'

const emit=defineEmits<{close:[]}>()
const preferences=usePreferences(),store=useWorkspace()
const desktop=typeof document!=='undefined'&&document.body.dataset.niumaLocalLaunch==='true'
const tabs=[
  {key:'home',label:'设置概览',icon:'grid',group:'',hint:'首页'},
  {key:'workspace',label:'工作区偏好',icon:'panels',group:'',hint:'名称 统计 侧边栏 日历 数量 显示'},
  {key:'connections',label:'消息接入',icon:'chat',group:'消息与提醒',hint:'微信 钉钉 AI 听记 扫码 绑定 机器人'},
  {key:'notify',label:'任务提醒',icon:'bell',group:'消息与提醒',hint:'通知计划 截止 简报 微信 推送 授权'},
  {key:'reports',label:'自动报告',icon:'report',group:'消息与提醒',hint:'日报 周报 模板 微信 发送授权'},
  {key:'ai',label:'模型接口',icon:'bolt',group:'智能助手',hint:'AI 地址 API Key 密钥 服务商'},
  {key:'routes',label:'功能分配',icon:'layers',group:'智能助手',hint:'AI 默认模型 日报 周报 归类'},
  {key:'automation',label:'测试与授权',icon:'checkcircle',group:'智能助手',hint:'AI 自动化 后台 连接测试'},
  {key:'backup',label:desktop?'iCloud 与备份':'数据与备份',icon:desktop?'cloud':'archive',group:'数据与安全',hint:'导出 恢复 导入 JSON iCloud 云盘 资料库 校验 换机 备份 同步 配对 主设备 Mac mini 设备与同步 数据与备份'},
  ...(desktop?[{key:'agents',label:'Agent 接入',icon:'settings',group:'数据与安全',hint:'开物 Praxis MCP 只读 读写 授权 有效期 长期 凭证 权限'}] as const:[]),
  {key:'about',label:'关于牛马罗盘',icon:'info',group:'',hint:'版本 软件更新 自动更新 重启'}
] as const
type Tab=typeof tabs[number]['key']
const route=useRoute()
const initial=route.query.section==='cloud'?'backup':route.query.section==='notify'&&route.query.view==='connections'?'connections':route.query.section
const current=ref<Tab>(tabs.find(t=>t.key===initial)?.key??'home')
const version=typeof document==='undefined'?'':document.body.dataset.niumaVersion
const query=ref('')
const visible=computed(()=>tabs.filter(t=>[t.label,t.group,t.hint].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
const modelTab=computed(()=>current.value==='ai'||current.value==='routes'||current.value==='automation'?current.value:null)
const counts=ref(preferences.settings.showCounts)
const name=ref(preferences.settings.workspaceName),stats=ref(preferences.settings.showStats),side=ref(preferences.settings.showSidebar)
const dirty=computed(()=>counts.value!==preferences.settings.showCounts||name.value!==preferences.settings.workspaceName||stats.value!==preferences.settings.showStats||side.value!==preferences.settings.showSidebar)
const planDirty=ref(false),modelDirty=ref(false),channelDirty=ref(false),backupDirty=ref(false)
const anyDirty=computed(()=>dirty.value||planDirty.value||modelDirty.value||channelDirty.value||backupDirty.value)
watch(anyDirty,value=>{store.editing=value},{flush:'sync'})
onUnmounted(()=>{if(anyDirty.value)store.editing=false})
const status=ref('')
function cancel(){counts.value=preferences.settings.showCounts;name.value=preferences.settings.workspaceName;stats.value=preferences.settings.showStats;side.value=preferences.settings.showSidebar;store.editing=false}
function save(){
  if(!name.value.trim())return
  preferences.save({workspaceName:name.value.trim(),showStats:stats.value,showSidebar:side.value,showCounts:counts.value})
  cancel()
  status.value=preferences.storageAvailable?'设置已保存。':'浏览器存储暂不可用，设置仅本次会话生效。'
}
function locked(tab:Tab){
  return store.busy||(anyDirty.value&&!(modelDirty.value&&['ai','routes','automation'].includes(tab)))
}
const navigation=ref<HTMLElement>()
let navObserver:ResizeObserver|undefined
// Switching between a column and a horizontal strip must only scroll the tab list.
function revealCurrentTab(){
  const nav=navigation.value
  const tab=nav?.querySelector('[aria-selected=true]')
  if(!nav||!tab)return
  const box=nav.getBoundingClientRect(),item=tab.getBoundingClientRect()
  const x=item.left-box.left,y=item.top-box.top
  nav.scrollBy(x<0?x:Math.max(0,x+item.width-nav.clientWidth),y<0?y:Math.max(0,y+item.height-nav.clientHeight))
}
onMounted(()=>{
  if(navigation.value&&typeof ResizeObserver!=='undefined'){
    navObserver=new ResizeObserver(revealCurrentTab)
    navObserver.observe(navigation.value)
  }
})
onUnmounted(()=>navObserver?.disconnect())
watch(query,value=>{if(!value)revealCurrentTab()},{flush:'post'})
function select(tab:Tab){
  if(locked(tab))return
  current.value=tab
  status.value=''
  query.value=''
  void nextTick(()=>{
    document.getElementById('classic-settings-panel')?.scrollTo(0,0)
    document.getElementById('classic-setting-'+tab)?.focus({preventScroll:true})
    revealCurrentTab()
  })
}
function moveTab(event:KeyboardEvent){
 const list=visible.value.filter(t=>!locked(t.key))
 if(!list.length)return
 const i=list.findIndex(t=>t.key===current.value)
 const next=event.key==='ArrowRight'||event.key==='ArrowDown'?(i+1)%list.length:
  event.key==='ArrowLeft'||event.key==='ArrowUp'?(i+list.length-1)%list.length:
  event.key==='Home'?0:event.key==='End'?list.length-1:-1
 if(next>=0){event.preventDefault();select(list[next].key)}
}
</script>
<template>
  <section class="classic-settings">
    <header class="section-heading"><h1>个人设置</h1>
      <label class="find"><WorkspaceIcon name="search"/><input type="search" aria-label="搜索设置" placeholder="搜索设置" v-model="query" :disabled="anyDirty||store.busy" @keydown.enter.prevent="!$event.isComposing&&visible.length&&select(visible[0].key)" @keydown.esc="query&&($event.preventDefault(),query='')"></label>
      <button type="button" class="classic-icon" aria-label="关闭" @click="emit('close')"><WorkspaceIcon name="close"/></button></header>
    <div class="settings-layout">
      <div ref="navigation" role="tablist" aria-label="设置分类" class="settings-nav" @keydown="moveTab">
        <template v-for="(tab,i) in visible" :key="tab.key">
        <span v-if="tab.group&&tab.group!==visible[i-1]?.group" class="settings-group" aria-hidden="true">{{ tab.group }}</span>
        <button :id="'classic-setting-'+tab.key" type="button" role="tab" :tabindex="(current===tab.key||(!visible.some(t=>t.key===current)&&i===0))?0:-1" :aria-selected="current===tab.key" :disabled="locked(tab.key)&&current!==tab.key" aria-controls="classic-settings-panel" @click="select(tab.key)"><WorkspaceIcon :name="tab.icon"/>{{ tab.label }}</button>
        </template>
        <p v-if="!visible.length" role="status" class="muted">没找到相关设置</p>
      </div>
      <div :key="modelTab?'models':current" data-picker-scroll id="classic-settings-panel" role="tabpanel" :aria-label="tabs.find(t=>t.key===current)?.label" class="settings-pane" :data-area="current">
        <SettingsOverview v-if="current==='home'" :name="preferences.settings.workspaceName" @select="select"/>
        <template v-else-if="current==='workspace'">
          <h2>工作区偏好</h2><p class="muted">调整工作区名称、侧边栏和今日页显示。</p>
          <form id="classic-preferences-form" @submit.prevent="save">
            <label class="settings-row"><span>工作区名称</span><input v-model="name" maxlength="30" required :aria-invalid="!name.trim()"></label>
            <p v-if="!name.trim()" class="field-error" role="alert">请输入工作区名称</p>
            <label class="settings-row"><span>显示任务统计</span><span class="toggle-control"><input v-model="stats" type="checkbox"><span aria-hidden="true"/></span></label>
            <label class="settings-row"><span>在今日页显示日历和交付节点</span><span class="toggle-control"><input v-model="side" type="checkbox"><span aria-hidden="true"/></span></label>
            <label class="settings-row"><span>侧边栏显示任务数量</span><span class="toggle-control"><input v-model="counts" type="checkbox"><span aria-hidden="true"/></span></label>
          </form>
        </template>
        <ChannelConnectionsSettings v-else-if="current==='connections'" @dirty="channelDirty=$event"/>
        <NotificationPlanSettings v-else-if="current==='notify'||current==='reports'" :reports="current==='reports'" @connect="select('connections')" @model="select('routes')" @dirty="planDirty=$event"/>
        <ModelSettings v-else-if="modelTab" :view="modelTab" @dirty="modelDirty=$event"/>
        <section v-else-if="current==='about'" class="about">
          <div class="about-brand">
            <img v-if="desktop" :src="'/compass-mark.svg'" alt="" width="56" height="56">
            <h2>牛马罗盘<span>{{desktop?'当前版本':'测试版本'}} {{version}}</span></h2>
            <svg aria-hidden="true" class="dial" viewBox="0 0 360 160" fill="none">
              <g transform="translate(236 80)" stroke="currentColor">
                <circle r="128" opacity=".13"/><circle r="99" opacity=".25"/>
                <circle r="91" stroke-width="7" stroke-dasharray="1 4.956" opacity=".5"/>
                <circle r="87" stroke-width="14" stroke-dasharray="1.5 21.28" opacity=".65"/>
                <circle r="73" opacity=".4"/><circle r="46" stroke-dasharray="2 5" opacity=".4"/>
                <path d="M-210 0H160M0-95V95M-90-90 90 90M90-90-90 90" opacity=".17"/>
                <g transform="rotate(38)" stroke="none">
                  <path d="M0-63 14 0H0Z" fill="#b5a5ff"/><path d="M0-63-14 0H0Z" fill="#f1eff9"/>
                  <path d="M0 63 14 0H0Z" fill="#786abb"/><path d="M0 63-14 0H0Z" fill="#534984"/>
                  <circle r="8" fill="#242036" stroke="#dcd6ff" stroke-width="2"/>
                </g>
              </g>
            </svg>
          </div>
          <OnlineUpdate v-if="desktop"/>
        </section>
        <AgentSettings v-else-if="current==='agents'"/>
        <template v-else-if="desktop">
          <CloudWorkspace :inert="backupDirty"/>
          <ICloudLibrary :inert="backupDirty"/>
          <details class="backup-advanced">
            <summary @click="backupDirty&&$event.preventDefault()">高级选项 <span>本地 JSON 导入与导出</span></summary>
            <WorkspaceBackupSettings compact @dirty="backupDirty=$event"/>
          </details>
        </template>
        <WorkspaceBackupSettings v-else @dirty="backupDirty=$event"/>
      </div>
    </div>
    <footer v-if="current!=='about'" id="settings-actions" class="settings-footer">
      <p class="muted" role="status">{{ channelDirty?'请先完成或取消接入操作。':anyDirty?'有未保存的修改。':status }}</p>
      <UiButton v-if="dirty" @click="cancel">取消</UiButton><UiButton v-else-if="!planDirty&&!modelDirty" :disabled="anyDirty||store.busy" @click="emit('close')">关闭</UiButton>
      <UiButton v-if="dirty" variant="primary" type="button" :disabled="!name.trim()" @click="save">保存设置</UiButton>
    </footer>
  </section>
</template>
<style scoped>
.classic-settings h1{font-size:17px}
.settings-layout{display:grid;grid-template-columns:clamp(158px,19vw,206px) minmax(0,1fr);gap:16px}
.settings-pane{container:settings / inline-size}
@media(min-width:800px){
  .settings-layout .settings-pane{padding:20px 24px;background:var(--surface-subtle)}
  .settings-nav button[role=tab]{padding:8px 12px}

}

.settings-group{font-size:var(--caption-size);font-weight:600;color:var(--muted);padding:6px 8px}
.settings-group:not(:first-child){margin-top:4px;border-top:1px solid var(--line);padding-top:9px}
@media(max-width:570px){.settings-group{display:none}}
.settings-nav{display:flex;flex-direction:column;gap:4px;min-width:0}
.settings-nav button{display:flex;align-items:center;gap:7px;color:#bdb7cb;background:transparent;border:0;border-radius:8px;text-align:left;padding:9px 8px}
.settings-nav button:hover,.settings-nav button[aria-selected=true]{background:#2b2440;color:#e0d4ff}
.settings-pane{min-width:0;padding:16px;border:1px solid var(--line);border-radius:10px;background:var(--bg)}
.settings-pane .muted{margin:7px 0 12px}
.settings-row{padding:12px 0}
.settings-row input:not([type=checkbox]){max-width:220px}
.settings-row input[aria-invalid=true]{border-color:var(--red)}
.settings-pane :deep(:is(.muted,small)){line-height:1.65;font-size:12px;margin:0;overflow-wrap:anywhere}
.settings-pane :deep(.section-heading){margin:0;gap:8px;flex-wrap:wrap}
.settings-pane :deep(h2){font-size:17px}
.settings-pane :deep(h3){font-size:14px}
.settings-pane :deep(.ui-button){font-size:13px;min-height:32px;padding:6px 11px}
.settings-pane :deep(.ui-field){min-width:0;gap:5px}
.settings-pane :deep(:is(.model-card,.connection-card,.backup-block,#temporary-agent,#classic-preferences-form)){
  background:var(--surface);padding:16px;border-radius:12px;border:1px solid var(--line);min-width:0
}
.settings-pane :deep(:is(.connection-card,.model-card,.backup-block,.agent-settings) h3){display:flex;align-items:center;gap:8px}
.settings-pane :deep(:is(.connection-card,.model-card,.backup-block,.agent-settings) h3:before){content:"";width:4px;height:14px;border-radius:4px;background:var(--tint,var(--accent))}
.settings-pane :deep(.connection-card:first-of-type),.settings-pane :deep(.backup-block:first-of-type){--tint:var(--green)}
.settings-pane :deep(.connection-card:nth-of-type(2)),.settings-pane :deep(.model-routes){--tint:var(--aqua)}
.settings-pane :deep(.connection-card small){color:var(--tint,var(--accent))}
.settings-pane :deep([role=alert]){color:var(--amber);overflow-wrap:anywhere}
.settings-pane :deep([role=status]){color:var(--green);overflow-wrap:anywhere}
.settings-pane[data-area=workspace]>.muted{margin:5px 0 16px}
#classic-preferences-form .settings-row:first-child{border-top:none;padding-top:0}
#classic-preferences-form .settings-row:last-child{padding-bottom:0}
.settings-nav button[aria-selected=true]{box-shadow:inset 3px 0 var(--accent)}
.settings-nav button:disabled{opacity:.55}
.settings-nav button :deep(svg){color:var(--accent)}
#classic-setting-notify :deep(svg){color:var(--amber)}
#classic-setting-backup :deep(svg){color:#89c3ff}
.backup-advanced>summary{padding:12px 15px;background:var(--surface);border:1px solid var(--line);border-radius:11px;cursor:pointer;font-weight:600;font-size:13px}
.backup-advanced>summary span{margin-left:8px;font-size:12px;font-weight:400;color:var(--muted)}
.backup-advanced>summary:hover,.backup-advanced>summary:focus-visible{border-color:var(--focus);color:var(--focus)}
.backup-advanced[open]>summary{margin-bottom:12px}
#classic-setting-agents :deep(svg){color:var(--aqua)}
@container settings (max-width:335px){
  .settings-pane :deep(:is(.model-card,.connection-card,.backup-block,#temporary-agent,#classic-preferences-form)){padding:10px}
  #classic-preferences-form .settings-row:first-child{align-items:stretch;flex-direction:column;gap:5px}
}
.settings-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:12px}
.settings-footer p{margin-right:auto;min-width:0;overflow-wrap:anywhere}
.settings-footer{flex-wrap:wrap}
.settings-nav button{min-height:36px}
@media(min-height:480px){
  .classic-settings{height:min(680px,calc(100dvh - 26px - 2 * var(--dialog-pad)))}
  .settings-layout{flex:1;min-height:0;grid-template-rows:minmax(0,1fr)}
  .settings-pane,.settings-nav{overflow:auto;overscroll-behavior:contain;scroll-padding:16px;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
  .settings-footer,header{flex:none}
  .settings-pane{scrollbar-gutter:stable}
  .settings-pane:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
}
@media(max-width:570px) and (min-height:480px){
  .settings-layout{grid-template-rows:auto minmax(0,1fr)}
  .settings-nav button{justify-content:center;white-space:nowrap;font-size:12px}
}
@media(max-width:400px) and (min-height:480px){
  .settings-nav button :deep(svg){display:none}
}
@media(max-width:570px){
  .settings-pane{padding:12px}
  .settings-footer p:empty{display:none}
  .settings-footer p:not(:empty){flex:1 1 80px;font-size:12px}
}
@media(max-width:570px){.settings-nav button{padding:6px}.settings-row input:not([type=checkbox]){max-width:150px}}
.find{display:flex;align-items:center;gap:8px;margin-left:auto;background:var(--surface-subtle);border:1px solid var(--line);border-radius:8px;padding:0 10px;color:var(--muted)}
.find:focus-within{border-color:var(--accent)}
.find input{background:none;outline:none;box-shadow:none;border:0;width:clamp(88px,20vw,200px);height:32px;min-height:0;padding:0;font-size:13px}
.find svg{width:15px;height:15px}
.about{display:grid;gap:18px}
.about-brand{position:relative;isolation:isolate;overflow:hidden;display:flex;gap:16px;align-items:center;border-radius:14px;padding:32px 26px;background:radial-gradient(ellipse 210px 170px at calc(100% - 124px) 50%,#433975 0,transparent 96%),linear-gradient(110deg,#292638,#1b1b29);border:1px solid #423d59}
.about-brand img{border-radius:23%;box-shadow:0 5px 12px #09081540,0 0 0 1px #ffffff18}
.about .about-brand h2{margin:0;font-size:24px;line-height:1.25;letter-spacing:.02em}
.about-brand span{display:block;margin-top:7px;color:#c3bed6;font-size:13px;font-weight:500;letter-spacing:0;font-variant-numeric:tabular-nums}
.about-brand .dial{position:absolute;z-index:-1;width:360px;height:160px;right:0;top:50%;transform:translateY(-50%);color:#b6aaff;mask-image:linear-gradient(90deg,transparent,#000 40%)}
@container settings (max-width:480px){
  .about{gap:10px}
  .about-brand{padding:21px 16px;gap:11px;background:linear-gradient(110deg,#292638,#252340)}
  .about-brand img{width:42px;height:42px}
  .about .about-brand h2{font-size:19px}
  .about-brand span{margin-top:5px;font-size:12px}
  .about-brand .dial{width:220px;height:100px;opacity:.72}
}
@container settings (max-width:300px){
  .about-brand .dial{width:132px;opacity:.75;mask-image:linear-gradient(90deg,transparent 40%,#000 62%)}
}
.settings-nav button{font-size:13px}
#classic-setting-connections :deep(svg){color:var(--green)}
#classic-setting-reports :deep(svg){color:var(--aqua)}
@media(min-width:571px){
  .settings-nav{gap:2px}
  #classic-setting-about{margin-top:auto}
}
@media(max-width:570px){
  .settings-nav{display:flex;flex-direction:row;flex-wrap:nowrap;overflow:auto;padding-bottom:4px}
  .settings-nav button{flex:none;white-space:nowrap}
  .settings-layout{grid-template-columns:minmax(0,1fr);gap:8px}
  .classic-settings header{gap:5px}
  .classic-settings h1{font-size:15px}
  .find{gap:4px;padding:0 6px}
}
</style>
