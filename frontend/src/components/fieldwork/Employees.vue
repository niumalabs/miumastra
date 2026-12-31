<script setup lang="ts">
import {ref} from 'vue'
import {channelInfo,edit,errorMessage,type Row,type Desk} from '../../api/fieldwork'
import {useConfirm} from '../use-confirm'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import UiButton from '../UiButton.vue'
import EditRow from './EditRow.vue'
defineProps<{desk?:Pick<Desk,'channels'>;error:string}>()
const emit=defineEmits<{reload:[]}>()
const reload=()=>emit('reload')
const confirm=useConfirm()
const saving=ref(false),failure=ref('')
const editor=ref<{item?:Row}>()
async function retire(item:Row){
  if(!item||!await confirm('停用后不再用于新委派。历史委派和已授予的权限不变。','停用'))return
  saving.value=true;failure.value=''
  try{await edit('channel',{},item,true);saved()}
  catch(e){failure.value=errorMessage(e)}
  finally{saving.value=false}
}
function saved(){editor.value=undefined;failure.value='';reload()}
</script>
<template>
  <details class="routing-options agent-disclosure">
    <summary class="agent-summary">
      <span class="agent-mark"><WorkspaceIcon name="route"/></span>
      <span class="agent-title">执行渠道</span>
      <span v-if="error" class="agent-meta warn">读取失败</span>
      <span v-else-if="desk" class="agent-meta">{{desk.channels.length}} 个渠道</span>
      <span v-else class="agent-meta">正在读取…</span>
    </summary>
    <div class="fw routing-body">
      <p v-if="error" role="alert">{{error}} <UiButton @click="reload">重试</UiButton></p>
      <p v-else-if="failure" role="alert">{{failure}}</p>
      <p v-else class="muted">岗位和模型请在「数字员工」设置。MCP 客户端需单独授权。</p>
      <div v-if="desk" class="routes">
        <section>
          <header><h3>已配置渠道</h3>
            <UiButton :disabled="saving" @click="editor={}">＋ 渠道</UiButton>
          </header>
          <details v-for="r in desk.channels" :key="r.id">
            <summary>
              <WorkspaceIcon :name="channelInfo(r.mode).icon"/>
              <span class="route-name">{{r.name}}</span>
              <span class="via">{{channelInfo(r.mode).via}}</span>
            </summary>
            <div class="route-info">
              <p class="muted">{{channelInfo(r.mode).description||'客户端标识 '+r.agent}}</p>
              <div v-if="r.version" class="route-actions">
                <UiButton :disabled="saving" @click="editor={item:r}">编辑</UiButton>
                <UiButton :disabled="saving" @click="retire(r)">停用</UiButton>
              </div>
            </div>
          </details>
        </section>
      </div>
    </div>
    <EditRow v-if="editor" kind="channel" v-bind="editor" @saved="saved" @cancel="editor=undefined"/>
  </details>
</template>
<style scoped>
.routing-body{padding:0 var(--agent-pad) 12px}
.routing-body>p{margin:0 0 12px;font-size:12px;line-height:1.65}
.routes{display:grid;grid-template-columns:minmax(0,1fr);gap:24px}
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
.routes details summary svg{color:var(--aqua)}
.via{font-size:12px;color:var(--muted);max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.route-info{display:grid;gap:9px;grid-template-columns:minmax(0,1fr);padding:0 0 13px}
.route-actions{justify-content:flex-end}
.route-actions button:last-child{color:var(--red)}
.warn{color:var(--amber)}
@container (max-width:595px){.routes{grid-template-columns:minmax(0,1fr);gap:14px}}
</style>
