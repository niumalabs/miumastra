<script setup lang="ts">
import PagedRows from '../PagedRows.vue'
import CollectionSearch from '../CollectionSearch.vue'
import {computed,onMounted,onUnmounted,ref} from 'vue'
import {isRunner,runnerScope,channelsFor,usesModel,choices,edit,errorMessage,field,modelOptions,selectedModel,type Choices,type Role} from '../../api/fieldwork'
import {useConfirm} from '../use-confirm'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import UiSelect from '../UiSelect.vue'
import UiButton from '../UiButton.vue'
import WechatDispatch from './WechatDispatch.vue'
import EditRow from './EditRow.vue'
import './fieldwork.css'

const emit=defineEmits<{navigate:[tab:'routes'|'agents']}>()
const desk=ref<Choices>(),busy=ref(false),failure=ref(''),savedRole=ref('')
let clearSaved:ReturnType<typeof setTimeout>|undefined
onUnmounted(()=>clearTimeout(clearSaved))
const dispatchOpen=ref(false)
const editor=ref<{item?:Role}>()
const confirm=useConfirm()
const icons:Record<string,string>={follow:'chat',design:'layers',tender:'note',test:'pulse',review:'report'}
const search=ref(''),rolePage=ref(1),roleSize=8
const roles=computed(()=>(desk.value?.roles??[]).filter(r=>
  (r.name+' '+r.instruction).toLowerCase().includes(search.value.trim().toLowerCase())))
const channel=(r:Role)=>desk.value?.channels.find(c=>c.id===r.defaultChannel)
const unavailable=(r:Role)=>usesModel(channel(r)?.mode)&&desk.value&&!selectedModel(desk.value,r.modelKey)
function routeLabel(r:Role){
  const c=channel(r)
  if(unavailable(r))return '请选择模型'
  if(!desk.value||!usesModel(c?.mode)||!r.modelKey)return c?.name
  const label=selectedModel(desk.value,r.modelKey)?.label
  return c?.mode==='model'?label:[c?.mode==='hermes'?'Hermes':c?.name,label].join(' · ')
}
async function update(work?:()=>Promise<unknown>,roleId=''){
  if(busy.value)return
  clearTimeout(clearSaved)
  busy.value=true;failure.value='';savedRole.value=''
  try{
    if(work)await work()
    desk.value=await choices()
    if(roleId){
      savedRole.value=roleId
      clearSaved=setTimeout(()=>{savedRole.value=''},2500)
    }
  }catch(e){failure.value=errorMessage(e)}
  finally{busy.value=false}
}
async function roleSaved(id:string){
  editor.value=undefined
  search.value=''
  await update(undefined,id)
  const index=roles.value.findIndex(r=>r.id===id)
  if(index>=0)rolePage.value=Math.floor(index/roleSize)+1
}
function save(r:Role,channelId:string,modelKey=''){
  void update(()=>field('route',{roleId:r.id,expectedVersion:r.routeVersion,channelId,modelKey}),r.id)
}
async function retire(r:Role){
  if(await confirm('停用「'+r.name+'」？历史委派将保留。','停用'))void update(()=>edit('role',{},r,true))
}
// Read a new snapshot without resetting controls or replacing an in-flight edit.
let poll:number|undefined,polling=false
async function refreshDispatch(){
  const current=desk.value
  if(!current?.dispatch||(!current.dispatch.roleId&&!dispatchOpen.value)||document.hidden||busy.value||polling)return
  polling=true
  try{
    const next=await choices()
    if(!busy.value&&desk.value===current)desk.value=next
  }catch{/* The explicit refresh action provides failure feedback. */}
  finally{polling=false}
}
onMounted(()=>{
  void update()
  poll=window.setInterval(refreshDispatch,4000)
})
onUnmounted(()=>window.clearInterval(poll))
</script>
<template>
  <section class="employees">
    <div class="section-heading">
      <h2 class="settings-title"><WorkspaceIcon name="robot"/>数字员工</h2>
      <UiButton :disabled="busy" @click="editor={}">＋ 新增岗位</UiButton>
    </div>
    <WechatDispatch v-if="desk" :desk="desk" @expanded="dispatchOpen=$event" @reload="update()"/>
    <div class="section-heading roster-head"><h3>岗位与分工 <small v-if="desk">{{desk.roles.length}}</small></h3>
      <div><button class="link" @click="emit('navigate','routes')">功能分配</button><button class="link" @click="emit('navigate','agents')">渠道与授权</button></div>
    </div>
    <p v-if="failure" role="alert">{{failure}} <button class="link" @click="update()">重新读取</button></p>
    <p v-else-if="!desk" role="status">正在读取配置…</p>
    <template v-if="desk">
    <CollectionSearch v-if="desk.roles.length>8||search" v-model="search" label="搜索岗位或职责" :count="roles.length"/>
    <p v-if="!roles.length" role="status">没有匹配的岗位。</p>
    <PagedRows v-else :rows="roles" v-model:page="rolePage" :size="roleSize" :reset="search" :disabled="busy" v-slot="{items}">
    <div class="roster fw">
      <details v-for="r in items" :key="r.id">
        <summary>
          <span class="badge"><WorkspaceIcon :name="icons[r.id]||'target'"/></span>
          <span class="name">
            <strong>{{r.name}}</strong>
            <span class="saved" role="status"><template v-if="savedRole===r.id"><WorkspaceIcon name="check"/>已保存</template></span>
            <small>{{r.instruction}}</small>
          </span>
          <span class="via" :class="{warn:unavailable(r)}">{{routeLabel(r)}}</span>
        </summary>
        <div class="config">
          <UiSelect label="默认渠道" :model-value="r.defaultChannel" :options="channelsFor(desk,r.id).map(c=>({value:c.id,label:c.name}))"
            :disabled="busy" @update:model-value="v=>save(r,v)"/>
          <UiSelect v-if="usesModel(channel(r)?.mode)" label="岗位模型" placeholder="原模型不可用，请重新选择"
            :model-value="r.modelKey" :options="modelOptions(desk)" :disabled="busy" @update:model-value="v=>save(r,r.defaultChannel,v)"/>
          <div v-else class="ui-field handoff">
            <span>执行方式</span>
            <p v-if="channel(r)?.mode==='manual'"><WorkspaceIcon name="copy"/>复制协作单发给对方，收到回复后登记成果。</p>
            <p v-else-if="channel(r)?.mode==='mcp'"><WorkspaceIcon name="link"/>授权后由「{{channel(r)?.name}}」领取委派，模型在该渠道设置。</p>
            <p v-else class="warn">原渠道不可用，请重新选择。</p>
          </div>
          <p v-if="isRunner(channel(r)?.mode)" class="isolated"><WorkspaceIcon name="robot"/>{{runnerScope}}</p>
          <p v-else-if="channel(r)?.mode==='hermes'" class="isolated"><WorkspaceIcon name="robot"/>本机独立容器 · 每单单独处理，模型由罗盘调用。</p>
          <div v-if="r.version" class="tools"><UiButton :disabled="busy" @click="editor={item:r}">编辑岗位</UiButton><UiButton :disabled="busy" @click="retire(r)">停用</UiButton></div>
        </div>
      </details>
    </div>
    </PagedRows>
    </template>
    <EditRow v-if="editor" kind="role" :item="editor.item" @saved="roleSaved($event.id)" @cancel="editor=undefined"/>
  </section>
</template>
<style scoped>
.employees{container-type:inline-size;display:grid;gap:10px;grid-template-columns:minmax(0,1fr)}
.employees h3,.employees p{margin:0}
.employees p,.employees small{color:var(--muted);font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.roster{background:var(--panel);border:1px solid var(--setting-divider);border-radius:12px}
.name{flex:1;min-width:0;overflow-wrap:anywhere}
.name small{display:block;margin-top:3px}
.saved:not(:empty){display:inline-flex;align-items:center;vertical-align:middle;gap:3px;margin-left:9px;font-size:12px;font-weight:500;white-space:nowrap}
.saved svg{width:14px;height:14px}
.link{color:var(--accent);background:none;border:0;cursor:pointer;padding:4px;font-size:13px}
.link:hover{text-decoration:underline}
.roster-head{flex-wrap:wrap;margin-top:8px}
.roster-head small{margin-left:5px}
.roster-head .link+.link{margin-left:10px}
.roster{display:block}
.name small{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
details[open] .name small{display:block}
.isolated{grid-column:1/-1;display:flex;align-items:center;gap:6px}
.isolated svg{color:var(--aqua);width:15px;height:15px;flex:none}
.roster details+details{border-top:1px solid var(--setting-divider)}
.roster summary,.tools,.badge{display:flex;align-items:center;gap:12px}
.roster summary{padding:14px 16px;cursor:pointer;list-style:none}
.roster summary:focus-visible,.link:focus-visible{outline:2px solid var(--focus);outline-offset:-3px;border-radius:8px}
.roster summary::-webkit-details-marker{display:none}
.roster summary:after{content:'';width:6px;height:6px;flex:none;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);margin:0 3px 3px;color:var(--muted)}
.roster details[open] summary:after{transform:rotate(225deg)}
.roster summary:hover strong,.roster details[open] strong,.badge{color:var(--accent)}
.badge{background:color-mix(in srgb,currentColor 10%,transparent);width:32px;height:32px;border-radius:9px;justify-content:center}
.badge svg{width:17px;height:17px}
details:nth-child(2n) .badge{color:var(--aqua)}
.via{max-width:38%;overflow-wrap:anywhere;font-size:12px;color:var(--muted)}
.employees [role=alert],.warn{color:var(--amber)}
.config{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 18px;align-items:start;padding:0 16px 16px 60px}
.config>*{min-width:0}
.handoff p{display:flex;align-items:center;gap:8px;min-height:36px;font-size:13px;font-weight:400;line-height:1.5}
.handoff svg{flex:none;width:16px;height:16px;color:var(--aqua)}
.tools{grid-column:1/-1;justify-content:flex-end}
@container (max-width:520px){
  .config{grid-template-columns:minmax(0,1fr);padding:0 12px 14px;gap:9px}
  .handoff>span{display:none}
  .handoff p{min-height:0;font-size:12px;align-items:flex-start}
  .handoff svg{margin-top:1px}
  .roster summary{display:grid;grid-template-columns:30px minmax(0,1fr) 12px;padding:12px;gap:5px 9px}
  .via{grid-column:2;max-width:100%}
  .roster details[open] .via:not(.warn){display:none}
  .via:not(.warn){color:var(--accent)}
  .roster summary:after{grid-column:3;grid-row:1}
}
</style>
