<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import UiButton from './UiButton.vue'
import Icon from './WorkspaceIcon.vue'

type Update={supported:boolean;enabled:boolean;phase:string;available:string;percent:number;checked:number}
const state=ref<Update>(),loading=ref(false),error=ref(false)
const active=computed(()=>['checking','downloading','verifying','ready','switching'].includes(state.value?.phase||''))
const messages:Record<string,string>={
  idle:'等待检查',checking:'正在检查更新…',current:'已是最新版本',available:'发现新版本，开启自动更新即可安装',
  verifying:'正在验证程序并进行启动自检…',ready:'验证通过，工作台页面全部关闭并空闲 1 分钟后自动更新',
  switching:'正在切换版本…',rollback:'新版启动失败，已恢复旧版。可手动重新检查。',
  schema:'新版需要迁移数据，本次保留原版本',rejected:'更新签名或文件校验未通过，已拒绝安装',
  invalid:'新版自检失败，已保留当前版本',offline:'暂时无法连接 GitHub，请稍后重试',
  unpublished:'尚未找到正式更新清单',changed:'本机版本已切换，请重新打开启动器',settings:'无法保存更新偏好，请检查目录权限'
}
const text=computed(()=>{
  const value=state.value
  if(error.value)return '无法获取更新状态，请稍后重试'
  if(!value)return '正在读取…'
  if(!value.enabled&&value.phase==='idle')return '已关闭自动更新'
  const prefix=value.available&&['available','downloading','ready','verifying'].includes(value.phase)?'v'+value.available+' · ':''
  return prefix+(value.phase==='downloading'?'正在下载 '+value.percent+'%':messages[value.phase]||'等待检查')
})
let timer:ReturnType<typeof setInterval>
async function run(action='status'){
  if(loading.value)return
  loading.value=true
  try{
    state.value=await requestWorkspaceJson<Update>('/api/settings/update',action==='status'?undefined:
      action==='auto'?{action,enabled:!state.value?.enabled}:{action})
    error.value=false
  }catch{error.value=true}
  finally{loading.value=false}
}
onMounted(()=>{void run();timer=setInterval(()=>{if(!document.hidden&&state.value?.supported)void run()},2000)})
onUnmounted(()=>clearInterval(timer))
</script>
<template>
  <section v-if="state?.supported!==false" class="updater" aria-label="软件更新">
    <header><Icon name="download"/><strong>软件更新</strong><small>GitHub Releases</small></header>
    <div class="row">
      <div>
        <b role="status" :class="{ok:state?.phase==='current'&&!error}">{{text}}</b>
        <p v-if="state?.checked">上次检查 {{new Date(state.checked).toLocaleString('zh-CN',{hour12:false})}}</p>
      </div>
      <UiButton :disabled="loading||active" @click="run('check')">检查更新</UiButton>
    </div>
    <progress v-if="state?.phase==='downloading'" :value="state.percent" max="100" aria-label="下载进度"/>
    <div class="row auto">
      <div><b>自动更新</b><p>启动时和每 4 小时检查。后台下载，关闭工作台页面后空闲安装。</p></div>
      <button class="toggle" role="switch" aria-label="自动更新" :disabled="loading||!state||state.phase==='switching'"
        :aria-checked="!!state?.enabled" @click="run('auto')"></button>
    </div>
  </section>
</template>
<style scoped>
.updater{display:grid;gap:14px;margin:18px 0;padding:16px 18px;border:1px solid var(--line);border-radius:12px;background:linear-gradient(125deg,color-mix(in srgb,var(--accent) 9%,transparent),transparent 65%),var(--panel);font-size:13px;line-height:1.55}
header,.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
header{gap:8px;font-size:15px}
header svg{color:var(--accent);width:19px;height:19px}
small,p{font-size:12px;color:var(--muted)}
small{margin-left:auto}
.row>div{min-width:0;flex:1 1 180px}
.row b{font-weight:550}
p{margin:4px 0 0}
.ok{color:var(--green)}
.auto{border-top:1px solid var(--line);padding-top:14px;flex-wrap:nowrap}
progress{width:100%;height:5px;accent-color:var(--accent)}
.toggle{width:38px;height:22px;min-height:0;border:1px solid var(--line-strong);background:var(--line-strong);border-radius:12px;padding:2px;cursor:pointer;flex:none}
.toggle:before{content:'';display:block;width:16px;height:16px;border-radius:50%;background:#fff}
.toggle[aria-checked=true]{background:var(--accent)}
.toggle[aria-checked=true]:before{margin-left:auto}
.toggle:hover,.toggle:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
@media(max-width:600px){.updater{padding:12px}.row{gap:8px}small{display:none}}
</style>
