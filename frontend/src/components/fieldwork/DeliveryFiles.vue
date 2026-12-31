<script setup lang="ts">
import {ref} from 'vue'
import {errorMessage,field,runnerNames} from '../../api/fieldwork'
import type {RunnerDelivery,DeliveryFile} from '../../api/sales'
import WorkspaceIcon from '../WorkspaceIcon.vue'

const props=defineProps<{id:string;version?:number;item:RunnerDelivery}>()
const pending=ref(''),status=ref('')
async function download(file:DeliveryFile){
  if(pending.value)return
  pending.value=file.digest
  status.value=''
  try{
    const {data,name}=await field<{name:string;data:string}>('file',{id:props.id,version:props.version,digest:file.digest})
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
    a.download=name
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
    status.value='已请求下载 '+name
  }catch(e){status.value=errorMessage(e)+'，可点击文件重试。'}
  finally{pending.value=''}
}
</script>
<template>
  <div v-if="item.run" class="delivery-files">
    <small>{{runnerNames.get(item.run.engine)??item.run.engine}} · {{item.run.turns}} 轮模型请求 · {{item.run.toolCalls}} 次工具调用 · {{Math.ceil(item.run.elapsedMs/1000)}} 秒</small>
    <div v-if="item.files?.length" class="downloads" role="group" aria-label="下载原始交付文件">
      <button v-for="file in item.files" :key="file.name" type="button" :disabled="!!pending" :aria-label="'下载 '+file.name" @click="download(file)">
        <WorkspaceIcon name="download"/><span>{{file.name}}</span><small>{{pending===file.digest?'下载中':Math.ceil(file.size/1024)+' KB'}}</small>
      </button>
    </div>
    <small v-if="item.files?.length">采纳前请打开文件，核对关键数据、操作顺序和缺失项。</small>
    <small v-if="status" role="status">{{status}}</small>
  </div>
</template>
<style scoped>
.delivery-files{display:grid;gap:8px;min-width:0;overflow-wrap:anywhere;padding:3px 0}
small{color:var(--muted);font-size:12px;line-height:1.6}
.downloads{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:8px}
.downloads button{display:flex;gap:9px;align-items:center;padding:10px 12px;min-width:0;text-align:left;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:8px;cursor:pointer;font-size:13px}
.downloads button:not(:disabled):hover{background:var(--active);border-color:var(--accent)}
.downloads button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.downloads button:disabled{cursor:progress;opacity:.75}
svg{flex:none;color:var(--accent);width:16px;height:16px}
span{flex:1;min-width:0;overflow-wrap:anywhere;white-space:normal}
</style>
