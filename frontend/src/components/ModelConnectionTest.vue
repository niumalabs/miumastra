<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {modelNames,modelSettingsApi,routeKey,type ProviderDraft} from '../api/model-commands'
import UiSelect from './UiSelect.vue'
import UiButton from './UiButton.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props=defineProps<{provider:ProviderDraft;defaultRoute:string;canRetainKey:boolean;disabled:boolean}>()
const models=computed(()=>modelNames(props.provider.modelsText))
const choice=ref('')
const selected=computed({
  get:()=>models.value.includes(choice.value)?choice.value:
    models.value.find(model=>routeKey({providerId:props.provider.id,model})===props.defaultRoute)??models.value[0]??'',
  set:(model:string)=>{choice.value=model}
})
const missing=computed(()=>{
  const p=props.provider
  if(!selected.value)return '填写模型名称后即可测试'
  if(!p.name.trim())return '请填写接口名称'
  if(!p.baseUrl.trim())return '请填写 API 地址'
  if(!p.noKey&&!p.apiKey.trim()&&!props.canRetainKey)return '请填写当前地址的 API Key'
  return ''
})
const state=ref<'idle'|'running'|'ok'|'error'>('idle')
const message=ref('')
let active:AbortController|undefined
function reset(){
  active?.abort()
  active=undefined
  state.value='idle'
  message.value=''
}
// The result belongs only to this exact draft. Never show an old reply on a new address.
watch([()=>props.provider,selected],reset,{deep:true})
onBeforeUnmount(reset)
async function test(){
  if(active||props.disabled||missing.value)return
  const call=new AbortController()
  active=call
  state.value='running'
  message.value='正在连接…'
  const started=performance.now()
  try{
    const reply=await modelSettingsApi.test(props.provider,selected.value,call.signal)
    if(call.signal.aborted)return
    if(!reply.ok)throw Error('接口未返回有效结果')
    state.value='ok'
    message.value='连接成功 · '+Math.round(performance.now()-started)+' ms'
  }catch(error){
    if(call.signal.aborted)return
    state.value='error'
    message.value=error instanceof Error?error.message:'连接失败，请检查地址、密钥和模型名称。'
  }finally{
    if(active===call)active=undefined
  }
}
</script>

<template>
  <div class="connection-test" aria-label="测试当前接口" role="group">
    <div class="target">
      <span class="label"><WorkspaceIcon name="pulse"/>测试模型</span>
      <UiSelect v-if="models.length>1" v-model="selected" label="测试模型" compact
        :options="models.map(value=>({label:value,value}))" :disabled="disabled"/>
      <span v-else class="single" :title="selected">{{selected||'未填写'}}</span>
    </div>
    <UiButton class="test-button" :disabled="disabled||!!missing" :loading="state==='running'" @click="test">
      {{state==='running'?'测试中…':state==='error'?'重新测试':'测试连接'}}
    </UiButton>
    <p class="response" aria-live="polite" :role="state==='error'?'alert':undefined" :class="state">
      <WorkspaceIcon v-if="state==='ok'||state==='error'" :name="state==='ok'?'check':'alert'"/>
      {{message||missing||'只发送固定短句，不包含工作数据。测试不会保存设置。'}}
    </p>
  </div>
</template>
<style scoped>
.connection-test{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:7px 12px;min-width:0;border-top:1px solid var(--setting-divider);padding-top:13px}
.target,.label,.response{display:flex;align-items:center;gap:7px;min-width:0}
.label{font-size:13px;font-weight:600;flex:none;color:var(--text)}
.label svg{width:17px;height:17px;color:var(--accent)}
.target{gap:14px}
.target>.ui-field{min-width:0;flex:1}
.single{font-size:13px;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;color:var(--muted)}
.connection-test .test-button{background:var(--active);color:var(--accent);border:1px solid color-mix(in srgb,var(--accent) 32%,transparent);min-width:92px}
.connection-test .test-button:hover:enabled{border-color:var(--accent)}
.connection-test .response{grid-column:1/-1;margin:0;font-size:12px;line-height:1.5;color:var(--muted);overflow-wrap:anywhere}
.response svg{width:15px;height:15px;flex:none}
.connection-test .response.idle{color:var(--muted)}
.connection-test .response.ok{color:var(--green)}
.connection-test .response.error{color:var(--red)}
.connection-test .response.running{color:var(--accent)}
@container settings (max-width:470px){
  .connection-test{gap:8px}
  .target{display:contents}
  .label{grid-column:1/-1}
  .connection-test .test-button{min-width:0;padding-inline:10px}
}
</style>
