<script setup lang="ts">
import {ref} from 'vue'
import type {Channel} from '../api/fieldwork'
import WorkspaceIcon from './WorkspaceIcon.vue'

const actions={
  submit_assignment:['transfer','交回委派成果'],assign_task:['folder','调整任务归属'],
  save_report_draft:['report','保存报告草稿'],create_task:['plus','新建任务'],
  record_progress:['edit','记录任务进展'],complete_task:['checkcircle','完成任务'],close_task:['archive','关闭任务']
}
export type AgentEntry={at:number;agent:string;action:keyof typeof actions;number?:number}
const props=defineProps<{writes:AgentEntry[];channels?:Channel[]}>()
const expanded=ref(false)
const date=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function client(id:string){return props.channels?.find(c=>c.mode==='mcp'&&c.agent===id)?.name||id}
</script>
<template>
  <section class="agent-activity" aria-labelledby="activity-heading">
    <header>
      <h3 id="activity-heading"><WorkspaceIcon name="review"/>最近操作</h3>
      <button v-if="writes.length>3" :aria-expanded="expanded" @click="expanded=!expanded">
        {{expanded?'收起':'查看全部 '+writes.length+' 条'}}
      </button>
    </header>
    <ul v-if="writes.length">
      <li v-for="(entry,i) in writes.slice(0,expanded?writes.length:3)" :key="i">
        <WorkspaceIcon :name="actions[entry.action][0]"/>
        <span class="activity-title">{{actions[entry.action][1]}} <b v-if="entry.number">#{{entry.number}}</b></span>
        <span class="client" :title="entry.agent">{{client(entry.agent)}}</span>
        <time :datetime="new Date(entry.at).toISOString()" :title="new Date(entry.at).toLocaleString()">{{date.format(entry.at)}}</time>
      </li>
    </ul>
    <p v-else class="muted">暂无操作。Agent 修改任务、保存报告草稿或交回成果后，记录会显示在这里。</p>
  </section>
</template>
<style scoped>
.agent-activity{padding:6px 2px 0}
header,h3{display:flex;align-items:center;gap:8px}
header{justify-content:space-between;margin-bottom:7px}
h3,p,ul{margin:0}
button{background:none;color:var(--accent);border:0;font:inherit;font-size:12px;cursor:pointer;padding:4px}
button:hover{text-decoration:underline}
button:focus-visible{outline:2px solid var(--focus);border-radius:5px}
svg{width:16px;height:16px;color:var(--muted)}
h3 svg{color:var(--aqua);width:18px;height:18px}
ul{list-style:none;padding:0}
li{display:grid;align-items:center;grid-template-columns:auto minmax(0,1fr) minmax(0,30%) auto;gap:10px;padding:10px 0;border-top:1px solid var(--setting-divider)}
li svg{color:var(--accent)}
.activity-title{font-weight:530}
b,time,.client{color:var(--muted);font-size:12px;font-weight:450}
time{font-variant-numeric:tabular-nums;white-space:nowrap}
@container settings (max-width:490px){
  li{grid-template-columns:auto minmax(0,1fr) auto;gap:2px 8px}
  li svg{grid-row:1;align-self:start;margin-top:2px}
  .activity-title{grid-column:2/-1}
  .client{grid-column:2}
}
@container settings (max-width:295px){
  li{grid-template-columns:auto minmax(0,1fr)}
  time{grid-column:2}
}
</style>
