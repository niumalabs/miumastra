<script setup lang="ts">
import {computed,onMounted,onUnmounted} from 'vue'
import {storeToRefs} from 'pinia'
import {useOnlineUpdate} from '../stores/online-update'
import ReleaseNotes from './ReleaseNotes.vue'
import UiButton from './UiButton.vue'
import Icon from './WorkspaceIcon.vue'

const update=useOnlineUpdate()
const {state,loading,error}=storeToRefs(update)
const {run}=update
const phase=computed(()=>error.value?'error':state.value?.phase??'loading')
const active=computed(()=>['loading','checking','downloading','verifying','switching'].includes(phase.value))
const messages:Record<string,string>={
  loading:'正在读取…',error:'无法获取更新状态',idle:'等待检查',checking:'正在检查更新…',current:'已是最新版本',
  available:'有新版本',verifying:'正在验证更新…',ready:'已就绪',switching:'正在重启…',
  rollback:'新版启动失败，已恢复旧版',schema:'新版需要迁移数据，已暂停更新',
  rejected:'更新未通过安全校验',invalid:'新版自检失败，已保留当前版本',offline:'暂时无法连接更新服务',
  unpublished:'暂无可用的正式版本',changed:'版本已切换，请重新打开罗盘',settings:'未能保存偏好，请检查目录权限'
}
const tone=computed(()=>{
  if(['current','ready'].includes(phase.value))return 'ok'
  if(['error','offline','rejected','invalid','rollback','schema','settings'].includes(phase.value))return 'warning'
  return 'normal'
})
const text=computed(()=>{
  const value=state.value
  if(phase.value==='idle'&&!value?.enabled)return '已关闭自动更新'
  const prefix=value?.available&&['available','downloading','ready','verifying'].includes(phase.value)?'v'+value.available+' ':''
  return prefix+(phase.value==='downloading'?'正在下载 '+value?.percent+'%':messages[phase.value]||'等待检查')
})
const hint=computed(()=>{
  if(update.ready)return '下次启动罗盘时自动安装'
  if(phase.value==='available')return '开启自动更新后下载'
  if(!state.value?.checked||active.value||error.value||phase.value==='idle')return ''
  return '上次检查 '+new Date(state.value.checked).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
})
let timer:ReturnType<typeof setInterval>
onMounted(()=>{void run();timer=setInterval(()=>{if(!document.hidden&&state.value?.supported)void run()},2000)})
onUnmounted(()=>clearInterval(timer))
</script>
<template>
  <section v-if="state?.supported!==false" class="updater" aria-label="软件更新">
    <h3>软件更新<span v-if="state?.standard" class="runtime">标准版</span></h3>
    <div class="update-row" :data-tone="tone">
      <div class="summary">
        <Icon :name="tone==='warning'?'alert':tone==='ok'?'checkcircle':'download'"/>
        <div>
          <strong role="status">{{text}}</strong>
          <p v-if="hint">{{hint}}</p>
        </div>
      </div>
      <UiButton v-if="update.ready" variant="primary" @click="update.prompt">
        <Icon v-if="state?.restartable" name="restart"/>{{state?.restartable?'重启并更新':'如何更新'}}
      </UiButton>
      <UiButton v-else-if="!active" :disabled="loading" @click="run(error?'status':'check')">{{error?'重试':'检查更新'}}</UiButton>
      <progress v-if="phase==='downloading'&&state" :value="state.percent" max="100" aria-label="下载进度"/>
      <ReleaseNotes v-if="state?.notes?.length&&['available','downloading','verifying','ready','current'].includes(phase)"
        :items="state.notes" :installed="phase==='current'"/>
    </div>
    <div v-if="state" class="auto">
      <div><strong>自动更新</strong><p>{{state.enabled?'每 4 小时检查，关闭全部工作台页面并空闲 1 分钟后安装。':'仅在手动检查时查询新版本。'}}</p></div>
      <button class="toggle" role="switch" aria-label="自动更新" :disabled="loading||state.phase==='switching'||error"
        :aria-checked="state.enabled" @click="run('auto')"></button>
    </div>
  </section>
</template>
<style scoped>
.updater{font-size:14px;line-height:1.5}
.updater h3{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 10px;font-weight:600}
.runtime{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:8px;background:color-mix(in srgb,var(--accent) 10%,transparent);color:var(--accent);font-size:12px;font-weight:550;font-variant-numeric:tabular-nums}
.runtime::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.update-row,.auto,.summary{display:flex;align-items:center;gap:14px;min-width:0}
.update-row,.auto{justify-content:space-between;padding:18px 20px}
.update-row{--tone:var(--focus);flex-wrap:wrap;border-radius:12px;border:1px solid var(--line);background:var(--surface)}
.update-row[data-tone=ok]{--tone:var(--green)}
.update-row[data-tone=warning]{--tone:var(--amber)}
.summary{flex:1 1 195px;gap:12px}
.summary>svg{color:var(--tone);width:36px;height:36px;flex:none;padding:8px;background:color-mix(in srgb,var(--tone) 11%,transparent);border-radius:50%}
.summary strong[role=status]{color:var(--tone);font-weight:600;font-variant-numeric:tabular-nums}
p{margin:3px 0 0;color:var(--muted);font-size:12px}
.update-row .ui-button{gap:6px;white-space:nowrap}
.update-row .ui-button svg{width:15px;height:15px;stroke-width:2}
.auto{padding-inline:2px}
.auto strong{font-weight:550}
progress{appearance:none;width:100%;height:5px;border:0;border-radius:5px;overflow:hidden;accent-color:var(--accent)}
progress::-webkit-progress-bar{background:var(--line-strong)}
progress::-webkit-progress-value{background:var(--accent)}
.toggle{width:38px;height:22px;min-height:0;border:1px solid var(--line-strong);background:var(--line-strong);border-radius:12px;padding:2px;cursor:pointer;flex:none}
.toggle:before{content:'';display:block;width:16px;height:16px;border-radius:50%;background:#fff}
.toggle[aria-checked=true]{background:var(--accent)}
.toggle[aria-checked=true]:before{transform:translateX(16px)}
.toggle:hover:not(:disabled),.toggle:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
@media(prefers-reduced-motion:no-preference){.toggle:before{transition:transform var(--motion-fast) ease}}
@container settings (max-width:390px){
  .update-row{padding:14px;gap:12px}
  .update-row .ui-button{width:100%;justify-content:center}
  .summary{gap:9px}
  .auto{padding-block:14px}
}
</style>
