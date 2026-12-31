<script setup lang="ts">
import OfflinePanel from './OfflinePanel.vue'
import {hasBrowserBackup,browserBackup} from '../api/browser-backup'
import {ref,computed,onUnmounted} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {useWorkspace} from '../stores/workspace'
import WorkspaceIcon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
defineProps<{compact?:boolean}>()
const emit=defineEmits<{dirty:[boolean]}>()
const store=useWorkspace()
const web=typeof document!=='undefined'&&document.body.dataset.niumaWeb==='true'
const legacy=web&&hasBrowserBackup()
const includeHistory=ref(false)
const limit=computed(()=>store.data?.backup?.maxBytes??0)
const maxMB=computed(()=>limit.value/1024/1024)
type Check={previewId:string;kind:'workspace'|'legacy';counts:Record<string,number>;warnings:string[]}
const labels:Record<string,string>={tasks:'任务',projects:'项目',lists:'清单',reports:'报告',reviews:'复盘',attachments:'附件',ideas:'灵感',task_templates:'任务模板'}
const file=ref<HTMLInputElement>(),filename=ref(''),check=ref<Check>(),busy=ref(false),error=ref(''),notice=ref('')
let payload:object|undefined,alive=true
function clear(){payload=undefined;check.value=undefined;filename.value='';if(file.value)file.value.value='';emit('dirty',false)}
onUnmounted(()=>{alive=false;payload=undefined})
function fail(cause:unknown){error.value=cause instanceof Error?cause.message:'备份操作失败。'}
async function exportBackup(){
  if(!limit.value||busy.value||store.busy)return
  busy.value=true;emit('dirty',true);error.value='';notice.value=''
  try{
    const backup=await requestWorkspaceJson<object>('/api/workspace-backup')
    if(!alive)return
    const url=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:'application/json'}))
    const link=document.createElement('a');link.href=url;link.download='牛马罗盘工作区备份-'+new Date().toISOString().slice(0,10)+'.json';link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
    notice.value='已请求保存备份文件，请检查下载目录。'
  }catch(cause){if(alive)fail(cause)}finally{if(alive){busy.value=false;emit('dirty',!!check.value)}}
}
async function inspect(event?:Event,historyOnly=false){
  if(busy.value||!limit.value)return
  // Keep the File before clearing the picker so the same file can be selected again.
  const picked=event?(event.target as HTMLInputElement).files?.[0]:undefined
  clear();error.value='';notice.value=''
  busy.value=true;emit('dirty',true)
  try{
    const selected=historyOnly?new File(['{"lists":[],"tasks":[]}'],'服务端接收记录.json'):event?picked:await browserBackup(limit.value)
    if(!selected)return
    if(selected.size>limit.value)throw Error('备份超过 '+maxMB.value+' MB，请保留原文件。')
    const text=await selected.text()
    let loaded:unknown
    try{loaded=JSON.parse(text)}catch{throw Error('无法读取 JSON，请选择完整的牛马罗盘备份文件。')}
    if(!loaded||typeof loaded!=='object'||Array.isArray(loaded))throw Error('请选择牛马罗盘导出的 JSON 备份文件。')
    const result=await requestWorkspaceJson<Check>('/api/legacy-import/check',{backup:loaded,includeHistory:includeHistory.value})
    if(!alive)return
    payload=loaded;check.value=result;filename.value=selected.name
  }catch(cause){if(alive){fail(cause);clear()}}finally{if(alive){busy.value=false;emit('dirty',!!check.value)}}
}
async function restore(){
  if(!check.value||!payload||busy.value||store.busy)return
  busy.value=true;error.value='';notice.value=''
  try{
    const result=await requestWorkspaceJson<{counts:Record<string,number>}>('/api/legacy-import/apply',{backup:payload,includeHistory:includeHistory.value,previewId:check.value.previewId})
    if(!alive)return
    clear();notice.value='已恢复 '+(result.counts.tasks??0)+' 条任务及其关联数据。'
    await store.refresh(true,true)
  }catch(cause){if(alive){fail(cause);clear()}}
  finally{if(alive){busy.value=false;emit('dirty',false)}}
}
</script>
<template>
  <section class="backup-settings" :class="{compact}">
    <h2 v-if="!compact" class="settings-title"><WorkspaceIcon name="archive"/>数据与备份</h2>
    <p v-if="!limit" class="muted">当前为独立测试环境，未启用正式备份恢复。</p>
    <template v-else>
      <OfflinePanel v-if="web"/>
      <section v-if="web" class="backup-block">
        <div><h3>旧服务接收记录</h3>
          <label class="history-choice"><input type="checkbox" v-model="includeHistory" :disabled="busy||!!check">检查旧版数据时一并核对本服务的消息、听记和提醒回执</label>
          <p v-if="includeHistory" class="muted">有浏览器旧任务时，请在下方一起检查。单独恢复接收记录后，无法再向同一工作区恢复任务。</p>
        </div>
        <UiButton v-if="includeHistory&&!legacy" :disabled="busy||store.busy||!!check" @click="inspect(undefined,true)">只检查接收记录</UiButton>
      </section>
      <section v-if="legacy" class="backup-block">
        <div><h3>原浏览器数据</h3>
          <p class="muted">检查时会将旧任务和附件提交给当前服务器。确认恢复前不会写入工作区，浏览器原件会保留。</p>
        </div>
        <UiButton :disabled="busy||store.busy||!!check" @click="inspect()">检查旧数据</UiButton>
      </section>
      <section v-if="web" class="backup-block">
        <div><h3>私有同步</h3><p class="muted">在配对设备上离线编辑私有版本、自动合并、核对冲突或下载历史备份。</p></div>
        <a href="/transfer.html" target="_blank" rel="noopener">打开私有同步 ↗</a>
      </section>
      <section class="backup-block">
        <div><h3>导出备份</h3>
          <p class="muted">将任务、项目、清单、报告、复盘和附件等保存为 JSON。文件不含模型密钥与渠道绑定，请妥善保管。</p>
        </div>
        <UiButton :disabled="busy||store.busy||!!check" @click="exportBackup"><WorkspaceIcon name="download"/>导出工作区备份</UiButton>
      </section>
      <section class="backup-block">
        <div><h3>恢复备份</h3>
          <p class="muted">新版和旧版 JSON 都可恢复到空工作区。不会覆盖现有数据，也不会补发历史通知。</p>
        </div>
        <input ref="file" hidden type="file" accept=".json,application/json" :disabled="busy||store.busy||!!check" @change="inspect">
        <div v-if="!check" class="backup-picker">
          <UiButton aria-describedby="backup-format" :disabled="busy||store.busy" @click="file?.click()">
            <WorkspaceIcon name="folder"/>选择备份文件
          </UiButton>
          <span id="backup-format" class="muted">JSON · 最大 {{maxMB}} MB</span>
        </div>
      </section>
      <div v-if="check" class="backup-preview">
        <h3>{{ check.kind==='workspace'?'新版工作区备份':'旧版 JSON 备份' }}</h3><p class="muted">{{ filename }}</p>
        <dl><template v-for="(label,key) in labels" :key="key"><dt>{{ label }}</dt><dd>{{ check.counts[key]??0 }}</dd></template></dl>
        <p v-if="check.warnings.length" role="alert">备份包含需要核对的旧数据（{{ check.warnings.join('、') }}）。原文件不会修改，请保留。</p>
        <p class="muted">确认后写入空工作区。预览五分钟内有效，过期需重新选择文件。</p>
        <div class="form-footer"><UiButton :disabled="busy||store.busy" @click="clear">取消</UiButton><UiButton variant="primary" :disabled="busy||store.busy" @click="restore">确认恢复</UiButton></div>
      </div>
    </template>
    <p v-if="busy" role="status">正在处理备份…</p>
    <p v-if="error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
  </section>
</template>
<style scoped>
.history-choice{display:flex;align-items:flex-start;gap:8px;margin-top:8px;color:var(--muted);font-size:13px}
.history-choice input{flex:none;width:16px;height:16px;margin:2px 0 0;accent-color:var(--accent)}
.backup-settings{display:grid;gap:12px;min-width:0;grid-template-columns:minmax(0,1fr)}
.backup-settings.compact{gap:0;padding:0 18px}
.backup-settings.compact .backup-block{background:none;padding:16px 0;border:0;border-radius:0;border-top:1px solid var(--setting-divider)}
.backup-block{display:grid;gap:12px 22px;grid-template-columns:minmax(0,1fr);align-items:center;justify-items:start}
.backup-block .muted{margin-top:4px}
.backup-settings input[hidden]{display:none}
.backup-picker{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;font-size:12px}
.backup-block .backup-picker .ui-button{min-height:36px}
.backup-picker .muted{margin:0}
.backup-preview{border:1px solid var(--line);border-radius:10px;padding:12px;overflow-wrap:anywhere;background:#16161e}
.backup-preview dl{display:grid;grid-template-columns:1fr auto;gap:8px;margin:10px 0}
.backup-preview dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.compact>:is(.backup-preview,p){margin-bottom:14px}
@container settings (min-width:540px){
  .backup-preview dl{grid-template-columns:1fr auto 1fr auto;column-gap:24px}
  .backup-block{grid-template-columns:minmax(0,1fr) 154px;justify-items:stretch}
  .backup-picker{display:grid;justify-items:stretch;text-align:center}
}
@container settings (max-width:420px){.backup-settings.compact{padding-inline:12px}}
</style>
