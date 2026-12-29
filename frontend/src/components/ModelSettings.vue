<script setup lang="ts">
import {useConfirm} from './use-confirm'
import type {AutomationChoice} from '../api/model-commands'
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {draftFromStatus,modelChoices,modelNames,modelFeatures,routeKey,modelSettingsApi,modelSettingsWrite,type ModelDraft,type ModelSettings} from '../api/model-commands'
import {useWorkspace} from '../stores/workspace'
import WorkspaceIcon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
const emit=defineEmits<{dirty:[boolean]}>()
const store=useWorkspace()
const props=defineProps<{view:'ai'|'routes'|'automation'}>()
const saved=ref<ModelSettings|null>(null),draft=ref<ModelDraft|null>(null)
const selected=ref(''),testSelection=ref(''),loading=ref(false),feedback=ref(''),failed=ref(false)
const choices=computed(()=>modelChoices(draft.value?.providers??[]))
const provider=computed(()=>draft.value?.providers.find(p=>p.id===selected.value))
const canRetainKey=computed(()=>{
  const item=provider.value
  const original=saved.value?.providers.find(p=>p.id===item?.id)
  return !!item&&!!original?.hasKey&&item.format===original.format&&item.baseUrl.trim()===original.baseUrl
})
const headings={ai:{icon:'model',title:'AI 模型接口'},routes:{icon:'route',title:'功能分配'},automation:{icon:'shield',title:'测试与授权'}}
const featureIcons={im:'chat',project:'folder',daily:'sun',weekly:'calendar',hearing:'mic'}
const scopeSummary={im:'把规则无法识别的微信、钉钉消息原文发给模型，识别明确的任务。',project:'只为未归类任务匹配项目，开启后替代 AI 直接分类。',smart:'根据任务内容选择清单与项目，开启后替代单独的项目归类。'}
const resultFor=ref<'test'|'settings'>('settings')
watch(()=>props.view,()=>{if(saved.value)feedback.value='';resultFor.value='settings'})
watch(testSelection,()=>{if(resultFor.value==='test')feedback.value=''})
const enabledCount=computed(()=>saved.value?.automation?.filter(item=>item.enabled).length??0)
const defaultLabel=computed(()=>choices.value.find(item=>item.value===draft.value?.defaultRoute)?.label)
const activeDefault=computed(()=>!!provider.value&&modelNames(provider.value.modelsText).some(
  model=>routeKey({providerId:selected.value,model})===draft.value?.defaultRoute))
const dirty=computed(()=>!!saved.value&&JSON.stringify(draft.value)!==JSON.stringify(draftFromStatus(saved.value)))
const disabled=computed(()=>store.busy||!!saved.value?.readError)
const orphaned=computed(()=>{try{if(draft.value)modelSettingsWrite(draft.value);return false}catch{return true}})
const protocols=[{value:'openai',label:'OpenAI 兼容'},{value:'anthropic',label:'Anthropic 兼容'}] as const
function options(value:string,empty:string){
  return [{value:'',label:empty},...choices.value,...(value&&!choices.value.some(o=>o.value===value)?[{value,label:'原模型已移除，请重新选择',disabled:true}]:[])]
}
watch(dirty,v=>{if(v)feedback.value='';emit('dirty',v)},{flush:'sync'})
let alive=true
onUnmounted(()=>{alive=false;emit('dirty',false)})
function setStatus(status:ModelSettings){
  saved.value=status;draft.value=draftFromStatus(status)
  if(!draft.value.providers.some(p=>p.id===selected.value))selected.value=draft.value.providers[0]?.id??''
  testSelection.value=choices.value.some(o=>o.value===testSelection.value)?testSelection.value:draft.value.defaultRoute||choices.value[0]?.value||''
}
const confirmAction=useConfirm()
const automationNames={...modelFeatures,smart:'AI 直接分类（清单与项目）'}
const scopes={smart:'使用项目归类模型。新任务及重发相同消息关联的未编辑、未归类任务会参与分类。把标题、描述、候选清单名称和项目名称、别名、说明发送给模型，分别判断清单和项目。跳过关键词规则，不确定时留空。开启后替代原项目归类。',im:'将微信、钉钉新收到且规则无法确定的候选消息原文发送给模型。只有高置信且有原文依据的事项才会自动建任务。',project:'开启后替代 AI 直接分类。将新建未归类任务的标题、描述及项目名称、别名、说明发送给模型。仅在证据唯一时归类，可在提醒与运行撤回。'}
async function toggle(choice:AutomationChoice){
  if(dirty.value||disabled.value)return
  const prompt=choice.enabled?'停止'+automationNames[choice.kind]+'的后台模型调用？':scopes[choice.kind]+'目标为 '+choice.label+'（'+choice.host+'）。确认持续授权？'
  if(!await confirmAction(prompt)||!alive)return
  resultFor.value='settings'
  const ok=await store.write(async()=>{
    const next=await modelSettingsApi.authorize(choice)
    if(alive)setStatus(next)
  },'后台授权已更新。')
  feedback.value=store.notice;failed.value=!ok
}
async function load(){
  if(loading.value||store.busy)return
  loading.value=true;feedback.value='';failed.value=false
  try{const result=await modelSettingsApi.read();if(alive)setStatus(result)}
  catch(cause){if(alive){feedback.value=cause instanceof Error?cause.message:'无法读取模型配置。';failed.value=true}}
  finally{loading.value=false}
}
function add(){
  if(!draft.value||disabled.value||draft.value.providers.length>=12)return
  const id=crypto.randomUUID()
  draft.value.providers.push({id,name:'',format:'openai',baseUrl:'',apiKey:'',hasKey:false,noKey:false,modelsText:''})
  selected.value=id
}
function remove(){
  if(!draft.value||!provider.value||disabled.value)return
  draft.value.providers=draft.value.providers.filter(p=>p.id!==selected.value)
  selected.value=draft.value.providers[0]?.id??''
}
function cancel(){if(saved.value)setStatus(saved.value);feedback.value='';failed.value=false}
async function save(){
  if(!draft.value||disabled.value||!dirty.value||orphaned.value)return
  const current=draft.value
  let next:ModelSettings|undefined
  feedback.value='';failed.value=false
  const ok=await store.write(async()=>{next=await modelSettingsApi.save(current)},'模型设置已保存。',()=>{if(next&&alive)setStatus(next)})
  if(alive){feedback.value=ok?'模型设置已保存，未发送模型请求。':store.notice;failed.value=!ok}
}
async function testModel(){
  if(disabled.value||dirty.value||!testSelection.value)return
  const [providerId,model]=JSON.parse(testSelection.value)
  feedback.value='';failed.value=false
  resultFor.value='test'
  const ok=await store.write(()=>modelSettingsApi.test({providerId,model}),'模型连接测试通过。')
  if(alive){feedback.value=ok?'模型连接测试通过。':store.notice;failed.value=!ok}
}
onMounted(load)
</script>
<template>
  <div class="model-settings">
    <div class="section-heading">
      <h2 class="settings-title"><WorkspaceIcon :name="headings[view].icon"/>{{headings[view].title}}</h2>
      <UiButton v-if="view==='ai'&&draft" :variant="provider?'secondary':'primary'" :disabled="disabled||draft.providers.length>=12" @click="add">
        <WorkspaceIcon name="plus"/>新增接口
      </UiButton>
    </div>
    <p v-if="loading" role="status">正在读取模型配置…</p>
    <template v-if="draft&&saved">
      <p v-if="saved.readError" role="alert">无法读取已有配置。为避免覆盖，请从本机备份恢复。</p>
      <template v-if="view==='ai'">
        <section v-if="provider" class="model-card provider" aria-label="接口配置">
          <div class="provider-head">
            <div class="active-provider">
              <svg class="provider-symbol" viewBox="0 0 36 36" aria-hidden="true">
                <path d="M18 2 33 10 18 18 3 10Z" fill="#c5b6ff"/>
                <path d="M3 13 16.5 20V34L3 27Z" fill="#9581ff"/>
                <path d="M33 13 19.5 20V34L33 27Z" fill="#6d60e4"/>
                <path d="M18 7 24 10 18 13 12 10Z" fill="#6654cd"/>
              </svg>
              <UiSelect v-if="draft.providers.length>1" label="当前接口" compact v-model="selected" :options="draft.providers.map((p,i)=>({value:p.id,label:p.name||'新接口 '+(i+1)}))" :disabled="disabled"/>
              <h3 v-else>{{provider.name.trim()||'新接口'}}</h3>
              <span class="muted">{{modelNames(provider.modelsText).length}} 个模型</span>
              <span v-if="activeDefault" class="default-label">默认接口</span>
            </div>
            <UiButton class="remove" :disabled="disabled" @click="remove" aria-label="移除此接口" title="移除此接口"><WorkspaceIcon name="trash"/><span>移除</span></UiButton>
          </div>
          <label class="ui-field"><span>接口名称</span><input v-model="provider.name" maxlength="60" :disabled="disabled" placeholder="例如：硅基流动"/></label>
          <UiSelect label="接口协议" v-model="provider.format" :options="[...protocols]" :disabled="disabled"/>
          <label class="ui-field wide"><span>API 地址</span><input v-model="provider.baseUrl" maxlength="2048" :disabled="disabled" placeholder="https://example.com/v1" autocomplete="off" spellcheck="false"/></label>
          <div class="key-field wide">
            <div class="key-header">
              <label :for="provider.noKey?undefined:'provider-key'">API Key</label>
              <span v-if="canRetainKey&&!provider.apiKey&&!provider.noKey" class="saved-key"><WorkspaceIcon name="lock"/>已保存</span>
              <label class="key-toggle">本机模型免密<input v-model="provider.noKey" class="settings-switch" type="checkbox" :disabled="disabled"></label>
            </div>
            <div v-if="!provider.noKey" class="ui-field">
              <input id="provider-key" v-model="provider.apiKey" type="password" maxlength="4096" :placeholder="canRetainKey?'留空保留已保存的密钥':provider.hasKey?'接口地址或协议已变，请重新填写密钥':'填写 API Key'" :disabled="disabled" autocomplete="new-password"/>
            </div>
            <p v-else class="muted">仅适用于在这台电脑上运行的模型。保存时会清除该接口的密钥。</p>
          </div>
          <label class="ui-field wide"><span>模型名称 <small class="muted">每行一个</small></span><textarea v-model="provider.modelsText" rows="2" :disabled="disabled" spellcheck="false" placeholder="model-name"/></label>
        </section>
        <section v-else class="model-card blank"><WorkspaceIcon name="model"/><h3>尚未配置模型接口</h3>
          <p class="muted">添加服务商或本机接口后，前往「功能分配」选择模型。</p>
        </section>
      </template>

      <template v-else-if="view==='routes'">
        <section class="model-card default-model">
          <UiSelect label="默认模型" v-model="draft.defaultRoute" :options="options(draft.defaultRoute,'不配置默认模型')" :disabled="disabled"/>
          <p class="muted">{{choices.length?'未单独指定模型的功能会使用默认模型。':'请先在「模型接口」中填写模型名称。'}}</p>
        </section>
        <section class="model-card model-routes" aria-label="按功能分配">
          <div class="feature" v-for="(label,feature) in modelFeatures" :key="feature">
            <WorkspaceIcon :name="featureIcons[feature]"/>
            <UiSelect :label="label" v-model="draft.routes[feature]" :options="options(draft.routes[feature],defaultLabel?'使用默认模型':'未分配（无默认模型）')" :disabled="disabled"/>
          </div>
        </section>
      </template>

      <template v-else>
        <p v-if="dirty" class="muted">请先保存或取消修改，再测试连接和管理授权。</p>
        <section v-else-if="!choices.length" class="model-card blank">
          <WorkspaceIcon name="pulse"/><h3>还没有可测试的模型</h3><p class="muted">请先添加模型接口并保存。</p>
        </section>
        <section v-else-if="!saved.readError" class="model-card connection-test">
          <h3><WorkspaceIcon name="pulse"/>连接测试</h3>
          <div class="tester">
            <UiSelect label="已保存模型" compact v-model="testSelection" :options="choices" :disabled="disabled"/>
            <UiButton variant="primary" :disabled="disabled||!testSelection" @click="testModel">测试连接</UiButton>
          </div>
          <p class="muted">仅向所选接口发送固定短句，不发送工作数据。</p>
          <p v-if="feedback&&resultFor==='test'" :role="failed?'alert':'status'" class="muted">{{feedback}}</p>
        </section>
        <section v-if="saved.automation?.length && choices.length" class="model-card auth-list">
          <h3><WorkspaceIcon name="shield"/>后台 AI 授权<span v-if="enabledCount" class="enabled-count">已授权 {{enabledCount}} 项</span></h3>
          <p class="muted">授权在重启后继续有效。重新保存模型设置会撤销授权。</p>
          <article v-for="item in saved.automation" :key="item.kind">
            <div>
              <strong>{{automationNames[item.kind]}}</strong>
              <p class="muted">{{scopeSummary[item.kind]}}</p>
              <p class="target" :class="{active:item.enabled}">{{item.enabled?'已授权 · ':''}}{{item.label??'未配置模型'}}<span v-if="item.host"> · {{item.host}}</span></p>
            </div>
            <UiButton :class="{stop:item.enabled}" :disabled="disabled||dirty||(!item.enabled&&!item.target)" @click="toggle(item)">{{item.enabled?'停止自动处理':'授权自动处理'}}</UiButton>
          </article>
        </section>
      </template>
      <p v-if="orphaned" role="alert">{{view==='routes'?'存在已移除的模型，请重新分配后保存。':'模型已移除，请在「功能分配」中重新选择。'}}</p>
      <p v-if="dirty&&view!=='automation'" class="save-hint muted">
        <WorkspaceIcon name="info"/>保存不会调用模型或开启发送。
      </p>
      <Teleport v-if="dirty" to="#settings-actions" defer>
        <span v-if="enabledCount" role="alert">保存将撤销现有的 {{enabledCount}} 项后台 AI 授权。</span>
        <UiButton :disabled="store.busy" @click="cancel">取消修改</UiButton>
        <UiButton variant="primary" :disabled="!dirty||disabled||orphaned" @click="save">保存模型设置</UiButton>
      </Teleport>
    </template>
    <UiButton v-else-if="!loading" @click="load">重新读取</UiButton>
    <p v-if="feedback&&resultFor!=='test'" :role="failed?'alert':'status'" class="muted">{{feedback}}</p>
  </div>
</template>
<style scoped>
.model-settings,.model-card{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0;overflow-wrap:anywhere}
.model-settings :is(h3,.provider-head,.active-provider,.key-header,.saved-key,.key-toggle,.feature,.tester,.save-hint,article){display:flex;align-items:center;gap:8px}
.model-settings h3 svg,.feature>svg{color:var(--accent);width:17px;height:17px}
.model-settings .provider-head{justify-content:space-between;padding-bottom:11px;border-bottom:1px solid var(--setting-divider)}
.active-provider,.active-provider h3{min-width:0}
.provider-symbol{width:31px;height:31px;flex:none;margin-right:2px}
.active-provider .default-label,.enabled-count{font-size:11px;font-weight:530;border-radius:6px;color:#c6bbff;padding:3px 7px;background:#a99aff1a;flex:none}
.enabled-count{margin-left:auto;color:var(--green);background:#7ad8b515}
.active-provider h3{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.active-provider .muted,.key-toggle,.tester button,.auth-list article button{flex:none}
.model-settings .remove{background:none;border:0;color:var(--muted);padding-inline:8px;min-height:30px;flex:none}
.model-settings .remove:hover:enabled{background:#ff829317;color:var(--red)}
.wide,.provider-head{grid-column:1/-1}
.provider textarea{resize:vertical;min-height:64px;padding:9px 10px}
.provider .ui-field small{font-weight:400;margin-left:6px}
.key-header{font-weight:600;color:#ccc9dc;font-size:13px;flex-wrap:wrap;margin-bottom:6px}
.key-header .saved-key{color:var(--green);font-size:11px;gap:4px;font-weight:500}
.saved-key svg{width:13px;height:13px}
.key-toggle{font-weight:500;margin-left:auto;cursor:pointer}
.save-hint svg{width:15px;height:15px}
.model-settings .blank{justify-items:center;text-align:center;padding-block:44px;gap:7px}
.blank>svg{width:36px;height:36px;color:var(--accent);margin-bottom:5px}
.model-settings .default-model{background:linear-gradient(105deg,#28253d,#1e1e29);border-color:#423d59;gap:6px}
.model-settings .model-routes{gap:0;padding-block:4px}
.feature{padding:11px 0}
.feature+.feature,.auth-list article{border-top:1px solid var(--setting-divider)}
.feature:nth-child(1)>svg{color:var(--green)}
.feature:nth-child(2)>svg{color:#91bfff}
.feature:nth-child(3)>svg{color:var(--amber)}
.feature:nth-child(4)>svg{color:var(--aqua)}
.feature:nth-child(5)>svg{color:#db9ef1}
.feature>.ui-field,.tester>.ui-field,.auth-list article>div{flex:1;min-width:0}
.model-settings .connection-test,.model-settings .auth-list{gap:8px}
.auth-list article{justify-content:space-between;margin-top:4px;padding-top:12px;gap:14px}
.auth-list article p{margin:4px 0 0}
.target{font-size:12px;line-height:1.5;color:#c8c1f7}
.target.active{color:var(--green)}
.target span{color:var(--muted)}
.auth-list .stop{color:var(--red)}
@container settings (min-width:495px){
  .provider{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:16px}
  .feature>.ui-field,.default-model>.ui-field{grid-template-columns:minmax(126px,1fr) minmax(0,1.55fr);align-items:center}
  .default-model>.ui-field{padding-left:25px;position:relative}
  .default-model>.ui-field::before{content:"✦";position:absolute;inset-inline-start:1px;color:var(--accent);font-size:18px}
  .feature :deep(.ui-field>span),.default-model :deep(.ui-field>span){font-size:13px;color:var(--text);font-weight:550}
  .active-provider .ui-field{width:clamp(180px,42cqi,360px)}
}
@container settings (max-width:494px){
  .model-settings .feature{align-items:flex-start}
  .feature>svg{margin-top:1px}
  .auth-list article{align-items:flex-start;flex-direction:column;gap:8px}
  .remove span,.active-provider .default-label{display:none}
}
@container settings (max-width:360px){
  .active-provider .muted{display:none}
  .key-toggle{font-size:11px;gap:5px}
  .model-settings .section-heading{gap:4px}
  .key-header{gap:5px}
}
</style>
