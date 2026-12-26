<script setup lang="ts">
import {ref,watch} from 'vue'
import UiButton from './UiButton.vue'
import {useConfirm} from './use-confirm'

export type PraxisStatus={command:string;active:boolean;reports?:boolean;issuedAt?:number;invalid?:boolean;offline?:boolean}
const props=defineProps<{access:PraxisStatus;busy:boolean;replaceTemporary:boolean}>()
const emit=defineEmits<{change:[body:object]}>()
const confirm=useConfirm()
const reports=ref(false),copied=ref(false),copyError=ref(false)
const command=ref<HTMLInputElement>()
const justEnabled=ref(false)
watch(()=>props.access.active,value=>{justEnabled.value=value})
async function enable(){
  const include=reports.value
  const scope='全部任务及备注、项目、清单'+(include?'、报告和素材':'')
  const replace=props.replaceTemporary?'原有 praxis-mac 临时凭证将失效。':''
  if(await confirm('允许开物连接脚本长期读取'+scope+'？本机当前用户下能运行该脚本的程序都可查询，开物可能将结果提供给所选模型。只读权限持续到撤销。'+replace)){
    emit('change',{action:'enable-praxis',agent:'praxis-mac',reports:include,confirmed:true})
    reports.value=false
  }
}
async function revoke(){
  const label=props.access.invalid?'清除授权':'撤销授权'
  if(await confirm('立即停用这台 Mac 的开物长期授权？已连接的会话将无法继续读取罗盘。',label))
    emit('change',{action:'revoke-praxis',agent:'praxis-mac',confirmed:true})
}
async function copy(){
  try{await navigator.clipboard.writeText(props.access.command);copied.value=true;copyError.value=false}
  catch{copied.value=false;copyError.value=true;command.value?.focus();command.value?.select()}
}
</script>

<template>
  <section class="connection-card praxis-access" aria-labelledby="praxis-title">
    <div class="praxis-head">
      <h3 id="praxis-title">开物 Praxis</h3>
      <span class="praxis-state" :class="{enabled:access.active}" aria-live="polite">{{access.invalid?'授权异常':access.active?'已授权 · 长期只读':'长期只读'}}</span>
    </div>
    <template v-if="access.invalid">
      <p role="alert">本机授权记录异常，已停止读取。请清除后重新授权。</p>
      <UiButton :disabled="busy" @click="revoke">清除授权</UiButton>
    </template>
    <template v-else-if="access.active">
      <p v-if="access.offline" role="alert">本机连接未启动。请检查罗盘目录权限并重新打开罗盘。</p>
      <p>可读取全部任务、项目和清单{{access.reports?'，以及报告和素材':'。报告和素材未授权'}}。</p>
      <div class="praxis-actions">
        <span v-if="justEnabled&&!access.offline" role="status">已配置开物的用户请在开物里停用再启用一次「牛马罗盘」。</span>
        <span v-else class="muted">仅限本机，重启后仍有效。更改范围请先撤销。</span>
        <UiButton :disabled="busy" @click="revoke">撤销授权</UiButton>
      </div>
    </template>
    <template v-else>
      <p>读取全部任务、项目和清单。凭证保存在本机钥匙串，重启后仍有效。</p>
      <div class="praxis-actions">
        <label><input type="checkbox" v-model="reports" :disabled="busy">同时读取报告和素材</label>
        <UiButton variant="primary" :disabled="busy" @click="enable">{{replaceTemporary?'改为长期只读':'授权开物'}}</UiButton>
      </div>
    </template>
    <details v-if="!access.invalid" @toggle="copied=false;copyError=false">
      <summary>如何连接开物</summary>
      <p class="muted">已使用「开物连接.zsh」时，授权后在开物停用再启用一次连接器。首次添加 MCP 时，服务标识填 niuma，选择 stdio，启动命令用下方路径，参数留空。</p>
      <div class="praxis-actions">
        <input ref="command" readonly aria-label="开物启动命令" :value="access.command" @focus="command?.select()">
        <UiButton @click="copy">{{copied?'已复制':'复制命令'}}</UiButton>
      </div>
      <p v-if="copyError" role="alert">已选中命令，请手动复制。</p>
    </details>
  </section>
</template>

<style scoped>
.praxis-access{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;justify-items:start;line-height:1.55;font-size:13px}
.praxis-head,.praxis-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;width:100%;min-width:0}
.praxis-actions{justify-content:space-between}
.praxis-head h3,.praxis-access p{margin:0}
.praxis-state{color:var(--muted);font-size:12px}
.praxis-state.enabled{color:var(--green)}
.praxis-actions label{display:inline-flex;gap:8px;align-items:center;cursor:pointer;min-height:32px}
.praxis-actions input[type=checkbox]{margin:0}
.praxis-actions input[readonly]{flex:1 1 210px;min-width:0;font-size:12px;max-width:100%}
.praxis-access details{border-top:1px solid var(--line);padding-top:8px;width:100%;min-width:0}
.praxis-access summary{cursor:pointer;color:var(--accent);font-size:12px;line-height:24px;width:fit-content}
.praxis-access summary:hover{color:var(--text)}
.praxis-access summary:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:4px}
.praxis-access details p{padding:6px 0 10px}
</style>
