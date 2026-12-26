<script setup lang="ts">
import {ref,onUnmounted} from 'vue'
import UiButton from './UiButton.vue'
import {requestWorkspaceJson} from '../api/transport'
const messages={
  downloading:'正在从 iCloud 取回测试文件。若长时间未完成，请在访达中对 Niuma-Sync-Test 选择「立即下载」。',
  sent:'已写入本机云盘目录，等待另一台 Mac 回传。',
  waiting:'还没收到测试文件，请核对测试码和 iCloud 账户。',
  replied:'已收到测试文件，正在等待第一台 Mac 确认。',
  verified:'已收到另一端的加密回执。请确认两台 Mac 都显示通过。'
}
type State=keyof typeof messages
const state=ref<State>(),code=ref(''),joining=ref(false),busy=ref(false),error=ref(''),copied=ref(false)
let timer:ReturnType<typeof setTimeout>,alive=true
onUnmounted(()=>{alive=false;clearTimeout(timer)})
function reset(){
  clearTimeout(timer)
  code.value='';state.value=undefined;joining.value=false;error.value='';copied.value=false
}
async function run(action:'create'|'check'){
  if(busy.value)return
  clearTimeout(timer)
  busy.value=true;error.value=''
  try{
    const result=await requestWorkspaceJson<{code:string,state:State,error?:string}>('/api/settings/icloud-trial',
      {action,code:code.value.trim().toLowerCase()})
    if(result.error)throw Error(result.error)
    code.value=result.code;state.value=result.state
    if(alive&&result.state!=='verified')timer=setTimeout(()=>run('check'),5000)
  }catch(e){
    error.value=e instanceof Error?e.message:'测试失败，请重试'
    if(alive&&action==='check'&&state.value)timer=setTimeout(()=>run('check'),10000)
  }
  finally{busy.value=false}
}
async function copy(){
  try{await navigator.clipboard.writeText(code.value);copied.value=true}
  catch{error.value='请选中测试码手动复制。'}
}
</script>
<template>
  <section class="cloud-trial">
    <header>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 19a5 5 0 0 1-1-9.9 7 7 0 0 1 13.6 1A4.5 4.5 0 0 1 18 19Z"/></svg>
      <strong>iCloud Drive</strong><span>双机测试</span>
    </header>
    <p>两台 Mac 使用同一 iCloud 云盘。只交换加密测试记录，任务和附件仍保留在本机。</p>
    <div v-if="!state&&!joining" class="actions">
      <UiButton variant="primary" :loading="busy" @click="run('create')">创建测试码</UiButton>
      <UiButton :disabled="busy" @click="joining=true">输入已有测试码</UiButton>
    </div>
    <template v-else>
      <p v-if="!joining">在另一台 Mac 打开「数据与备份」，输入下方测试码。</p>
      <div class="actions">
        <input v-model="code" aria-label="双机测试码" autocomplete="off" spellcheck="false" placeholder="粘贴第一台 Mac 的测试码" :readonly="!!state" @keyup.enter="run('check')"/>
        <UiButton v-if="state" @click="copy">{{copied?'已复制':'复制'}}</UiButton>
        <UiButton v-else variant="primary" :loading="busy" @click="run('check')">加入测试</UiButton>
      </div>
      <p v-if="state" role="status" :class="{pass:state==='verified'}">{{state==='verified'?'✓ 通过 · ':''}}{{messages[state]}}</p>
      <div class="actions">
        <UiButton v-if="state&&state!=='verified'" :loading="busy" @click="run('check')">立即检查</UiButton>
        <UiButton :disabled="busy" @click="reset">{{state?'结束测试':'返回'}}</UiButton>
        <small v-if="state&&state!=='verified'">请保持两端页面打开，系统会自动检查</small>
      </div>
    </template>
    <p v-if="error" role="alert">{{error}}</p>
  </section>
</template>
<style scoped>
.cloud-trial{display:grid;gap:12px;padding:16px;margin-bottom:14px;border:1px solid var(--line);border-radius:12px;background:linear-gradient(115deg,color-mix(in srgb,#588ff0 12%,var(--surface)),var(--surface))}
header,.actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
header svg{color:#81b6ff}header span{font-size:12px;color:var(--accent)}
p,small{font-size:13px;line-height:1.6;margin:0}
input{flex:1 1 280px;min-width:0;font:13px monospace}
.pass{color:var(--accent);font-weight:700}
</style>
