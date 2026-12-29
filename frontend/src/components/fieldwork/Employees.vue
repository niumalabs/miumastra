<script setup lang="ts">
import {computed,ref} from 'vue'
import {edit,field,errorMessage,type Row,type Role} from '../../api/fieldwork'
import {useContext} from './useContext'
import {useConfirm} from '../use-confirm'
import {useWorkspace} from '../../stores/workspace'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import UiSelect from '../UiSelect.vue'
import UiButton from '../UiButton.vue'
import EditRow from './EditRow.vue'
const {data:desk,error,reload}=useContext('routing')
const confirm=useConfirm(),store=useWorkspace()
const editor=ref<{kind:'channel'|'role';item?:Row}>()
const groups=computed(()=>[
  {kind:'role' as const,label:'岗位',list:desk.value?.roles||[]},
  {kind:'channel' as const,label:'渠道',list:desk.value?.channels||[]}
])
const icons:Record<string,string>={follow:'chat',design:'layers',tender:'note',test:'pulse',review:'report',manual:'transfer',model:'model',mcp:'link'}
function nameOf(id:string){return desk.value?.channels.find(c=>c.id===id)?.name}
async function defaultRoute(role:Role,channelId:string){
  try{
    await field('route',{roleId:role.id,expectedVersion:role.routeVersion,channelId})
    reload();store.tell('已更新新委派的默认渠道，既有委派保持不变')
  }catch(e){store.tell(errorMessage(e),true)}
}
async function retire(kind:string,item:Row){
  if(!item||!await confirm('停用后不再用于新委派。历史委派和已授予的权限不变。','停用'))return
  try{await edit(kind,{},item,true);saved()}
  catch(e){store.tell(errorMessage(e),true)}
}
function saved(){editor.value=undefined;reload()}
</script>
<template>
  <div class="fw">
    <p v-if="error" role="alert">{{error}} <UiButton @click="reload">重试</UiButton></p>
    <div v-if="desk" class="routes">
      <div v-for="group in groups" :key="group.kind">
        <h2>{{group.label}} <UiButton @click="editor={kind:group.kind}">＋ {{group.label}}</UiButton></h2>
        <details v-for="r in group.list" :key="r.id">
          <summary>
            <WorkspaceIcon :name="'instruction' in r?icons[r.id]||'target':icons[r.mode]"/>
            <span class="fw-fill">{{r.name}}</span>
            <span v-if="'defaultChannel' in r" class="via">{{nameOf(r.defaultChannel)}}</span>
          </summary>
          <UiSelect v-if="'instruction' in r" label="默认渠道" :model-value="r.defaultChannel"
            :options="desk.channels.map(c=>({label:c.name,value:c.id}))" @update:model-value="v=>defaultRoute(r,v)"/>
          <p>{{'instruction' in r?r.instruction:r.mode==='manual'?'预览协作单，自行交接':r.mode==='model'?'按次确认后调用日报模型':'MCP · '+r.agent+' · 需单独授权'}}</p>
          <UiButton v-if="r.version" @click="editor={kind:group.kind,item:r}">编辑</UiButton>
          <UiButton v-if="r.version" @click="retire(group.kind,r)">停用</UiButton>
        </details>
      </div>
    </div>
    <EditRow v-if="editor" v-bind="editor" @saved="saved" @cancel="editor=undefined"/>
  </div>
</template>
<style scoped>
.routes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:20px;margin-top:15px}
.routes h2{font-size:14px}
.routes details{border-top:1px solid var(--fw-line);font-size:13px}
.routes summary{display:flex;gap:9px;align-items:center;padding:10px 0;cursor:pointer}
.routes summary:hover,.routes details[open] summary{color:var(--accent)}
summary::-webkit-details-marker{display:none}
summary .fw-fill{flex:1}
summary svg{width:16px;height:16px;flex:none;color:var(--accent)}

.via{font-size:12px;color:var(--muted);font-weight:400;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.routes details[open]{border-block:1px solid var(--fw-line);padding-bottom:12px}
.routes details p{margin:8px 0}
</style>
