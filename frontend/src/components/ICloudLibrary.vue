<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import Icon from './WorkspaceIcon.vue'

type Version={name:string;stamp:number;size:number}
type State={ready:boolean;auto:boolean;hasCode:boolean;last?:Version;uploaded?:boolean;missing?:boolean;error?:string}
type Preview={previewId:string;counts:Record<string,number>}
const store=useWorkspace()
const state=ref<State>(),action=ref(''),error=ref(''),notice=ref('')
const code=ref(''),input=ref(''),restoring=ref(false),copied=ref(false)
const versions=ref<Version[]>([]),name=ref(''),preview=ref<Preview>()
const path='/api/settings/icloud-library'
const busy=computed(()=>!!action.value||store.busy)
const labels={tasks:'任务',lists:'清单',projects:'项目',meetings:'听记',messages:'消息',attachments:'附件',reports:'报告',reviews:'复盘',ideas:'灵感',task_templates:'模板'}
const time=(stamp:number)=>new Date(stamp).toLocaleString('zh-CN',{hour12:false})
const size=(bytes:number)=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(bytes/1024))+' KB'
const options=computed(()=>versions.value.map(v=>({value:v.name,label:time(v.stamp)+' · '+(v.name.startsWith('auto-')?'自动':'手动')+' · '+size(v.size)})))
const status=computed(()=>{
  const s=state.value
  if(!s)return error.value?'检查失败':'检查中'
  if(!s.ready)return '云盘不可用'
  if(s.missing)return '未找到完整备份'
  if(!s.last)return '尚未备份'
  return s.uploaded?'已上传':'等待上传确认'
})
let timer:ReturnType<typeof setTimeout>,alive=true
function beginRestore(){clearTimeout(timer);reset();restoring.value=true}
function reset(){
  input.value='';versions.value=[];name.value='';preview.value=undefined;restoring.value=false
  error.value='';notice.value='';code.value='';copied.value=false
}
async function run(op:string){
  if(action.value)return
  clearTimeout(timer)
  action.value=op;error.value=''
  if(op!=='status')notice.value=''
  try{
    if(op==='code'){
      code.value=(await requestWorkspaceJson<{code:string}>(path,{action:'code'})).code
      copied.value=false
    }else if(op==='versions'){
      versions.value=(await requestWorkspaceJson<{versions:Version[]}>(path,{action:op,code:input.value.trim()})).versions
      name.value=versions.value[0]?.name||''
    }else if(op==='check'||op==='apply'){
      const result=await requestWorkspaceJson<Preview>('/api/icloud-import/'+op,{code:input.value.trim(),name:name.value,previewId:preview.value?.previewId})
      if(op==='check')preview.value=result
      else{
        reset()
        notice.value='已恢复 '+result.counts.tasks+' 条任务及关联数据。请重新配置渠道、模型密钥与授权。'
        await store.refresh(true,true)
      }
    }else{
      state.value=await requestWorkspaceJson<State>(path,op==='status'?undefined:{action:op})
      if(op==='save')notice.value='已写入云盘目录。换机前请确认已上传，并单独保管恢复码。'
    }
  }catch(e){
    if(op==='apply')preview.value=undefined
    error.value=e instanceof Error?e.message:'未能完成操作，请重试。'
  }finally{
    action.value=''
    const s=state.value
    if(alive&&!restoring.value&&!error.value&&s?.ready&&s.last&&!s.uploaded&&!s.missing)
      timer=setTimeout(()=>run('status'),12000)
  }
}
async function copy(){
  try{await navigator.clipboard.writeText(code.value);copied.value=true}
  catch{error.value='请选中恢复码手动复制。'}
}
onMounted(()=>run('status'))
onUnmounted(()=>{alive=false;clearTimeout(timer);reset()})
</script>

<template>
  <section class="library" aria-label="iCloud 资料库">
    <header>
      <svg width="31" height="26" viewBox="0 0 32 26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M10 22H8A6.5 6.5 0 0 1 7 9a9 9 0 0 1 17.5 1A6 6 0 1 1 24 22h-2M16 23V11m-4 4 4-4 4 4"/>
      </svg>
      <h2>iCloud 资料库</h2>
      <span class="drive-state" :class="{ok:state?.uploaded,warning:state&&(!state.ready||state.missing)}" aria-live="polite">{{status}}</span>
    </header>
    <div class="location"><Icon name="folder"/>iCloud 云盘 <Icon name="right"/> 牛马罗盘 <Icon name="right"/> 资料库</div>
    <div class="line">
      <span v-if="restoring">仅恢复到空工作区</span>
      <span v-else-if="state?.last">最近保存　{{time(state.last.stamp)}} · {{size(state.last.size)}}</span>
      <span v-else>本机保留原数据，云盘保存加密副本。</span>
      <button class="refresh" :disabled="busy" @click="run('status')">刷新状态</button>
    </div>
    <p v-if="state&&!state.ready">请开启 iCloud 云盘，并确认罗盘有访问权限。</p>
    <template v-if="!restoring">
      <div class="actions">
        <UiButton variant="primary" :disabled="busy||!state?.ready" @click="run('save')">{{action==='save'?'正在保存…':'立即保存'}}</UiButton>
        <UiButton v-if="state?.hasCode" :disabled="busy" @click="code?reset():run('code')">{{code?'隐藏恢复码':'查看恢复码'}}</UiButton>
        <UiButton :disabled="busy||!state?.ready" @click="beginRestore">从 iCloud 恢复</UiButton>
      </div>
      <div v-if="code" class="secret">
        <p>请单独保存到密码管理器。丢失恢复码且旧 Mac 不可用时，无法解密备份。</p>
        <div class="line"><input aria-label="本机恢复码" readonly :value="code" @focus="($event.target as HTMLInputElement).select()"><UiButton @click="copy"><Icon name="copy"/>{{copied?'已复制':'复制'}}</UiButton></div>
      </div>
      <div class="auto">
        <div><b>自动保存</b><p>罗盘服务运行时每小时检查变更，保留最近 7 份自动备份。手动备份单独保留。</p></div>
        <button class="switch" role="switch" aria-label="自动保存" :aria-checked="!!state?.auto" :disabled="busy||!state?.last" @click="run(state?.auto?'disable':'enable')"></button>
      </div>
      <p v-if="!state?.last">首次请点「立即保存」，再另存恢复码，即可按需开启自动保存。</p>
      <p>包含任务、项目、听记、消息、报告和附件等，单份未压缩数据最多 70 MB。浏览器偏好、账号凭证和授权留在本机。</p>
    </template>
    <template v-else>
      <h3>换机恢复</h3>
      <p>在新 Mac 登录同一 iCloud 账户，输入旧 Mac 的恢复码。已配对双机同步的工作区不能恢复。历史通知不会补发。</p>
      <input v-model="input" type="password" aria-label="输入恢复码" autocomplete="off" placeholder="NM1- 开头的恢复码" :disabled="busy||!!versions.length" @keydown.enter.prevent="!busy&&!versions.length&&input.trim()&&run('versions')">
      <UiSelect v-if="versions.length" v-model="name" :options="options" label="备份版本" :disabled="!!preview||busy" />
      <template v-if="preview">
        <dl><div v-for="(label,key) in labels" :key="key"><dt>{{label}}</dt><dd>{{preview.counts[key]}}</dd></div></dl>
        <p>核对后请在 5 分钟内确认。恢复不会开启双机同步或自动保存。</p>
      </template>
      <div class="actions">
        <UiButton variant="primary" :disabled="busy||!input.trim()" @click="run(preview?'apply':versions.length?'check':'versions')">{{preview?'确认恢复':versions.length?'预览备份':'查找备份'}}</UiButton>
        <UiButton v-if="preview" :disabled="busy" @click="preview=undefined">重选版本</UiButton>
        <UiButton :disabled="busy" @click="reset">取消</UiButton>
      </div>
    </template>
    <p v-if="error||state?.error" role="alert">{{error||state?.error}}</p>
    <p v-else-if="notice" role="status">{{notice}}</p>
  </section>
</template>

<style scoped>
.library{container-type:inline-size;display:grid;grid-template-columns:minmax(0,1fr);gap:13px;min-width:0;margin-bottom:16px;padding:18px;border-radius:13px;border:1px solid #7fbaff45;background:linear-gradient(130deg,#669dff19,transparent 60%),var(--surface);font-size:13px;overflow-wrap:anywhere}
header,.line,.actions,.auto,.location,.drive-state{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.library header>svg{width:28px;height:25px}
header>svg,.location svg:first-child{color:#86c1ff}
.library h2,.library h3,.library p,dl,dd{margin:0}
.library h2{font-size:18px}.library h3{font-size:15px}
.drive-state,.refresh,.switch{margin-left:auto}
.library .drive-state{color:#aacaff;font-size:12px;gap:6px}
.drive-state:before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor}
.library .drive-state.ok{color:var(--green)}.library .drive-state.warning,.library [role=alert]{color:var(--amber)}
.location{padding:10px 11px;border:1px solid var(--line);border-radius:8px;background:#10132155;gap:6px}
.location svg,.ui-button svg{width:16px;height:16px}.location svg:not(:first-child){width:12px;color:var(--muted)}
.library p,.line{line-height:1.65;color:var(--muted)}
.library p[role=status]{color:#afcffd}
.library .refresh{font:inherit;padding:3px;color:var(--focus);border:none;background:none;cursor:pointer}
.refresh:hover{text-decoration:underline}
.secret{display:grid;gap:9px}.secret p{color:var(--amber)}
.library input{max-width:100%;min-width:0;flex:1 1 245px;font:13px monospace}
.auto{border-top:1px solid var(--line);padding-top:13px;flex-wrap:nowrap}
.auto p{margin-top:4px}
.library .switch{flex:none;position:relative;width:38px;height:22px;min-height:0;border-radius:14px;border:1px solid var(--line-strong);background:var(--line-strong);padding:0;cursor:pointer}
.switch:before{position:absolute;content:'';top:2px;left:2px;width:16px;height:16px;background:#fff;border-radius:50%}
.library .switch[aria-checked=true]{background:var(--accent)}.switch[aria-checked=true]:before{left:18px}
.library button:disabled{opacity:.55;cursor:default}
dl{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
dl div{display:flex;justify-content:space-between;background:#ffffff09;padding:8px;border-radius:6px}dd{color:var(--focus);font-weight:650}
@container(max-width:500px){dl{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container(max-width:410px){
 .location{font-size:12px;gap:3px;padding:8px 5px}
 .actions .ui-button{flex:1 1 auto}
 .drive-state{margin-left:0}
}
</style>
