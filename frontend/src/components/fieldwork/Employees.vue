<script setup lang="ts">
import {computed,ref} from 'vue'
import {edit,field,errorMessage,type Row,type Role,type Desk} from '../../api/fieldwork'
import {useConfirm} from '../use-confirm'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import UiSelect from '../UiSelect.vue'
import UiButton from '../UiButton.vue'
import EditRow from './EditRow.vue'
const props=defineProps<{desk?:Pick<Desk,'roles'|'channels'>;error:string}>()
const emit=defineEmits<{reload:[]}>()
const reload=()=>emit('reload')
const confirm=useConfirm()
const saving=ref(false),message=ref(''),failure=ref('')
const editor=ref<{kind:'channel'|'role';item?:Row}>()
const groups=computed(()=>[
  {kind:'role' as const,label:'岗位',list:props.desk?.roles||[]},
  {kind:'channel' as const,label:'渠道',list:props.desk?.channels||[]}
])
const icons:Record<string,string>={follow:'chat',design:'layers',tender:'note',test:'pulse',review:'report',manual:'transfer',model:'model',mcp:'link'}
function nameOf(id:string){return props.desk?.channels.find(c=>c.id===id)?.name}
async function defaultRoute(role:Role,channelId:string){
  if(saving.value||role.defaultChannel===channelId)return
  saving.value=true;failure.value='';message.value=''
  try{
    await field('route',{roleId:role.id,expectedVersion:role.routeVersion,channelId})
    reload()
    message.value=role.name+'的新委派将使用「'+nameOf(channelId)+'」。'
  }catch(e){failure.value=errorMessage(e);reload()}
  finally{saving.value=false}
}
async function retire(kind:string,item:Row){
  if(!item||!await confirm('停用后不再用于新委派。历史委派和已授予的权限不变。','停用'))return
  saving.value=true;failure.value='';message.value=''
  try{await edit(kind,{},item,true);saved()}
  catch(e){failure.value=errorMessage(e)}
  finally{saving.value=false}
}
function saved(){editor.value=undefined;message.value='';failure.value='';reload()}
</script>
<template>
  <details class="routing-options agent-disclosure">
    <summary class="agent-summary">
      <span class="agent-mark"><WorkspaceIcon name="route"/></span>
      <span class="agent-title">岗位与执行渠道</span>
      <span v-if="error" class="agent-meta warn">读取失败</span>
      <span v-else-if="desk" class="agent-meta">{{desk.roles.length}} 个岗位 · {{desk.channels.length}} 个渠道</span>
      <span v-else class="agent-meta">正在读取…</span>
    </summary>
    <div class="fw routing-body">
      <p v-if="error" role="alert">{{error}} <UiButton @click="reload">重试</UiButton></p>
      <p v-else-if="failure" role="alert">{{failure}}</p>
      <p v-else-if="message" role="status">{{message}}</p>
      <p v-else class="muted">展开岗位可更改默认渠道，仅影响新委派。MCP 客户端需单独授权。</p>
      <div v-if="desk" class="routes">
        <section v-for="group in groups" :key="group.kind">
          <header><h3>{{group.kind==='role'?'员工岗位':'执行渠道'}}</h3>
            <UiButton :disabled="saving" @click="editor={kind:group.kind}">＋ {{group.label}}</UiButton>
          </header>
          <details v-for="r in group.list" :key="r.id">
            <summary>
              <WorkspaceIcon :name="'instruction' in r?icons[r.id]||'target':icons[r.mode]"/>
              <span class="route-name">{{r.name}}</span>
              <span class="via" v-if="'defaultChannel' in r" :title="nameOf(r.defaultChannel)">{{nameOf(r.defaultChannel)}}</span>
              <span class="via" v-else>{{r.mode==='manual'?'手动':r.mode==='model'?'模型':'MCP'}}</span>
            </summary>
            <div class="route-info">
              <UiSelect v-if="'instruction' in r" label="默认渠道" :model-value="r.defaultChannel" :disabled="saving"
                :options="desk.channels.map(c=>({label:c.name,value:c.id}))" @update:model-value="v=>defaultRoute(r,v)"/>
              <p class="muted">{{'instruction' in r?r.instruction:r.mode==='manual'?'复制协作单并自行转交。':r.mode==='model'?'每次确认后调用日报模型。':'客户端标识 '+r.agent}}</p>
              <div v-if="r.version" class="route-actions">
                <UiButton :disabled="saving" @click="editor={kind:group.kind,item:r}">编辑</UiButton>
                <UiButton :disabled="saving" @click="retire(group.kind,r)">停用</UiButton>
              </div>
            </div>
          </details>
        </section>
      </div>
    </div>
    <EditRow v-if="editor" v-bind="editor" @saved="saved" @cancel="editor=undefined"/>
  </details>
</template>
<style scoped>
.routing-body{padding:0 var(--agent-pad) 12px}
.routing-body>p{margin:0 0 12px;font-size:12px;line-height:1.65}
.routes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
.routes section,.route-info{min-width:0}
.routes header,.routes summary,.route-actions{display:flex;align-items:center;gap:8px}
.routes header{justify-content:space-between;padding-bottom:6px}
.routes h3{margin:0}
.routes .ui-button{font-size:12px;min-height:30px;padding:4px 9px}
.routes details{border-top:1px solid var(--setting-divider)}
.routes summary{padding:11px 0;line-height:1.5;cursor:pointer}
.routes summary:hover,.routes details[open] summary{color:var(--accent)}
.route-name{flex:1;min-width:0;overflow-wrap:anywhere}
summary svg{width:16px;height:16px;flex:none;color:var(--accent)}
.routes section+section svg{color:var(--aqua)}
.via{font-size:12px;color:var(--muted);max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.route-info{display:grid;gap:9px;grid-template-columns:minmax(0,1fr);padding:0 0 13px}
.route-actions{justify-content:flex-end}
.route-actions button:last-child{color:var(--red)}
.warn{color:var(--amber)}
@container (max-width:595px){.routes{grid-template-columns:minmax(0,1fr);gap:14px}}
</style>
