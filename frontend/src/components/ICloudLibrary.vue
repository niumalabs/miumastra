<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import Icon from './WorkspaceIcon.vue'

type Version={name:string;stamp:number;size:number;automatic:boolean;local:boolean;legacy:boolean;pending:boolean}
type State={ready:boolean;readOnly?:boolean;auto:boolean;canEnable:boolean;last?:Version;uploaded?:boolean;missing?:boolean;error?:string}
type Preview={previewId?:string;blocked?:string;counts:Record<string,number>}
const store=useWorkspace()
const state=ref<State>(),action=ref(''),error=ref(''),notice=ref('')
const versions=ref<Version[]>([]),name=ref(''),preview=ref<Preview>()
const path='/api/settings/icloud-library'
const busy=computed(()=>!!action.value||store.busy)
const labels={tasks:'任务',lists:'清单',projects:'项目',meetings:'听记',messages:'消息',attachments:'附件',reports:'报告',reviews:'复盘',ideas:'灵感',task_templates:'模板'}
const time=(stamp:number)=>new Date(stamp).toLocaleString('zh-CN',{hour12:false})
const size=(bytes:number)=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(bytes/1024))+' KB'
const volume=(v:Version)=>v.pending?'待下载':size(v.size)
const source=(v:Version)=>v.legacy?'旧版':v.local?'本机':'其他 Mac'
const options=computed(()=>versions.value.map(v=>({value:v.name,label:time(v.stamp)+' · '+source(v)+' · '+(v.automatic?'自动':'手动')+(v.pending||v.size?' · '+volume(v):'')})))
const status=computed(()=>{
  const s=state.value
  if(!s)return error.value?'检查失败':'检查中'
  if(!s.ready)return '云盘不可用'
  if(s.missing)return '本机备份缺失'
  if(!s.last)return '尚未备份'
  if(s.last.pending)return '待下载'
  return s.uploaded?'已上传':'等待上传确认'
})
const downloading=ref(false)
let timer:ReturnType<typeof setTimeout>,alive=true,downloadStart=0
function stopWaiting(){
  clearTimeout(timer)
  downloading.value=false
  downloadStart=0
}
function reset(){
  stopWaiting()
  versions.value=[];name.value='';preview.value=undefined
  error.value='';notice.value=''
}
async function run(op:string){
  if(action.value)return
  clearTimeout(timer)
  action.value=op;error.value=''
  if(op!=='status')notice.value=''
  try{
    if(op==='versions'){
      versions.value=(await requestWorkspaceJson<{versions:Version[]}>(path,{action:op})).versions
      if(!alive)return
      name.value=versions.value.find(v=>v.name===state.value?.last?.name)?.name||versions.value[0]?.name||''
      if(!name.value){error.value='未找到备份。请在原 Mac 上备份，等待访达下载「牛马罗盘」后重试。';return}
      op='check'
    }
    if(op==='check'){
      const result=await requestWorkspaceJson<Preview|{pending:true}>('/api/icloud-import/check',{name:name.value})
      if(!alive)return
      if('pending' in result){
        if(!downloadStart)downloadStart=Date.now()
        if(Date.now()-downloadStart>=90000)throw Error('下载尚未完成。请在访达检查云盘下载进度，再重试校验。')
        downloading.value=true
        timer=setTimeout(()=>run('check'),3000)
        return
      }
      stopWaiting()
      // A downloaded file may have replaced a metadata-only placeholder.
      const selected=versions.value.find(v=>v.name===name.value)
      if(selected)selected.pending=false
      preview.value=result
      if(result.previewId)timer=setTimeout(()=>{
        preview.value=undefined
        error.value='校验已过期，请重新校验后再恢复。'
      },300000)
    }else if(op==='apply'){
      if(!preview.value?.previewId)return
      const result=await requestWorkspaceJson<Preview>('/api/icloud-import/apply',{name:name.value,previewId:preview.value.previewId})
      reset()
      notice.value='已恢复 '+result.counts.tasks+' 条任务及关联数据。请重新配置渠道、模型密钥与授权。'
      await store.refresh(true,true)
    }else{
      state.value=await requestWorkspaceJson<State>(path,op==='status'?undefined:{action:op,protection:'drive'})
      if(op==='save')notice.value='备份已写入并通过校验。'
    }
  }catch(e){
    stopWaiting()
    preview.value=undefined
    error.value=e instanceof Error?e.message:'未能完成操作，请重试。'
  }finally{
    action.value=''
    const s=state.value
    if(alive&&!versions.value.length&&!error.value&&s?.ready&&s.last&&!s.last.pending&&!s.uploaded&&!s.missing)
      timer=setTimeout(()=>run('status'),12000)
  }
}
function selectVersion(value:string){
  stopWaiting()
  name.value=value;preview.value=undefined
  run('check')
}
onMounted(()=>run('status'))
onUnmounted(()=>{alive=false;stopWaiting()})
</script>

<template>
  <section class="library" aria-label="历史备份">
    <header>
      <Icon name="review"/><h2>历史备份</h2>
      <span v-if="versions.length" class="drive-state" :class="{ok:preview,warning:error}" role="status">{{preview?'校验通过':error?'待重试':downloading?'下载中…':'校验中…'}}</span>
      <span v-else class="drive-state" :class="{ok:state?.ready&&state.uploaded&&!state.missing,warning:state&&(!state.ready||state.missing)}" aria-live="polite">{{status}}</span>
      <button v-if="!versions.length" class="refresh" :disabled="busy" title="刷新状态" aria-label="刷新状态" @click="run('status')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10a8 8 0 1 0-1 6M20 5v5h-5"/></svg></button>
    </header>
    <template v-if="!versions.length">
      <div class="overview">
        <div>
          <b v-if="state?.last" class="stamp">{{state.last.legacy?'旧版备份':state.last.local?'本机备份':'最近备份'}} <span>{{time(state.last.stamp)}} · {{volume(state.last)}}</span></b>
          <b v-else-if="state?.missing">上次备份未找到，请检查云盘或重新备份</b>
          <b v-else-if="!state">正在检查 iCloud 云盘…</b>
          <b v-else>{{state.ready?'备份当前工作区，换机时可直接恢复':'请确认已开启 iCloud 云盘'}}</b>
          <p class="location"><Icon class="folder" name="folder"/>iCloud 云盘 <Icon name="right"/> 牛马罗盘 <Icon name="right"/> 资料库</p>
        </div>
        <div class="actions">
          <UiButton variant="primary" :disabled="busy||!state?.ready||state.readOnly" @click="run('save')">{{action==='save'?'备份中…':'立即备份'}}</UiButton>
          <UiButton :disabled="busy||!state?.ready" @click="run('versions')">{{action==='versions'?'校验中…':'校验与恢复'}}</UiButton>
        </div>
      </div>
      <div class="auto">
        <div><b>自动备份</b><p>{{state?.canEnable?'服务运行时每小时检查变更，保留最近 7 份自动备份。':'首次手动备份后可开启，每小时检查变更。'}}</p></div>
        <button class="switch" role="switch" aria-label="自动备份" :aria-checked="!!state?.auto" :disabled="busy||!state?.canEnable||(!state?.auto&&!state?.ready)" @click="run(state?.auto?'disable':'enable')"></button>
      </div>
      <p v-if="state?.last?.legacy">旧版仅可在原 Mac 校验。换机前请点击「立即备份」。</p>
      <p class="hint">备份由 iCloud 云盘权限保护，持有文件即可读取，请勿共享。</p>
    </template>
    <template v-else>
      <div class="version">
        <UiSelect :model-value="name" :options="options" label="备份版本" :disabled="busy" @update:model-value="selectVersion"/>
        <span class="total">共 {{versions.length}} 份备份</span>
      </div>
      <p v-if="downloading" role="status">正在从 iCloud 下载，完成后自动校验。可以切换版本或返回。</p>
      <template v-if="preview">
        <dl><div v-for="(label,key) in labels" :key="key"><dt>{{label}}</dt><dd>{{preview.counts[key]}}</dd></div></dl>
        <p>{{preview.blocked||'请核对数量，5 分钟内确认恢复到本机空工作区。历史通知不会补发。'}}</p>
      </template>
      <div class="actions">
        <UiButton v-if="preview?.previewId" variant="primary" :disabled="busy" @click="run('apply')">{{action==='apply'?'恢复中…':'确认恢复'}}</UiButton>
        <UiButton v-if="!preview&&!busy&&!downloading" @click="run('check')">重试校验</UiButton>
        <UiButton :disabled="busy" @click="reset();run('status')">返回</UiButton>
      </div>
    </template>
    <p v-if="error||(!versions.length&&state?.error&&!notice)" role="alert">{{error||state?.error}}</p>
    <p v-else-if="notice" role="status">{{notice}}</p>
  </section>
</template>

<style scoped>
.library{container-type:inline-size;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0;margin-bottom:12px;padding:16px 18px;border-radius:13px;border:1px solid var(--line);background:var(--surface);font-size:13px;overflow-wrap:anywhere}
header,.overview,.version,.stamp,.actions,.auto,.location,.drive-state{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.library header>svg{width:23px;height:23px;color:var(--accent)}
.library h2,.library p,dl,dd{margin:0}
.library h2{font-size:17px}
.drive-state,.switch{margin-left:auto}
.library .drive-state{color:#aacaff;font-size:12px;gap:6px}
.drive-state:before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor}
.library .drive-state.ok{color:var(--green)}
.library .drive-state.warning,.library [role=alert]{color:var(--amber)}
.overview,.version{justify-content:space-between;gap:13px}
.library p{line-height:1.6;color:var(--muted);font-size:12px}
.library .location,.auto p{margin-top:4px;gap:4px}
.library svg{width:16px;height:16px}.location svg:not(:first-child){width:12px}
.library p[role=status]{color:#afcffd}
.library .refresh{display:grid;place-items:center;width:28px;min-height:28px;color:var(--muted);border:0;border-radius:7px;background:none;cursor:pointer}
.library .refresh:hover{color:var(--focus);background:#ffffff0c}
.library button:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.auto{border-top:1px solid var(--line);padding-top:12px;flex-wrap:nowrap}
.library .switch{flex:none;position:relative;width:38px;height:22px;min-height:0;border-radius:14px;border:1px solid var(--line-strong);background:var(--line-strong);padding:0;cursor:pointer}
.switch:before{position:absolute;content:'';top:2px;left:2px;width:16px;height:16px;background:#fff;border-radius:50%}
.library .switch[aria-checked=true]{background:var(--accent)}.switch[aria-checked=true]:before{left:18px}
.library button:disabled{opacity:.55;cursor:default}
dl{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
dl div{display:flex;justify-content:space-between;background:#ffffff09;padding:8px;border-radius:6px}dd{color:var(--focus);font-weight:650}
.version{align-items:flex-end}
.version>*{min-width:0;max-width:100%}
.total{color:var(--muted);font-size:12px;line-height:36px}
.stamp{gap:4px 12px}.stamp span{font-weight:500;color:var(--text)}
.version :deep(.picker-trigger){height:auto;min-height:36px}
.version :deep(.picker-value){white-space:normal;line-height:1.5;text-align:left}
@container(max-width:350px){
 .library .location{gap:2px}.location .folder,.total{display:none}
 .version :deep(.picker-trigger){padding:6px 9px;font-size:12px}
 .library .refresh{margin-left:auto}
}
@container(max-width:500px){dl{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container(max-width:410px){
 .actions{width:100%}.actions .ui-button{flex:1 1 auto}
 .drive-state{margin-left:0}
}
@media(max-width:600px){.library{padding:12px}.library h2{font-size:15px}}
@container(max-width:275px){
 .library header>svg{display:none}
 .library header{flex-wrap:nowrap;gap:6px}
 .library h2{flex:none}
 .library .drive-state{margin-left:auto;font-size:11px}
 .library .refresh{margin-left:0;flex:none}
}
</style>
