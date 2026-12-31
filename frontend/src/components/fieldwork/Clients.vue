<script setup lang="ts">
import TaskLink from '../TaskLink.vue'
import {computed,ref} from 'vue'
import {edit,errorMessage,projectLink,type Entry} from '../../api/fieldwork'
import {useWorkspace} from '../../stores/workspace'
import {useConfirm} from '../use-confirm'
import {sectionFor} from '../sales/model'
import type {SalesKind} from '../../api/sales'
import {useContext} from './useContext'
import EditRow from './EditRow.vue'
import UiButton from '../UiButton.vue'
import Icon from '../WorkspaceIcon.vue'
const props=defineProps<{projectId:string}>()
const {data,error,reload}=useContext('project',()=>({projectId:props.projectId}))
const project=computed(()=>data.value?.pipeline[0])
const deal=computed(()=>project.value?.deal)
const client=computed(()=>data.value?.clients.find(c=>c.id===deal.value?.clientId))
const editor=ref<'deal'|'client'>(),more=ref(false),store=useWorkspace(),confirm=useConfirm()
function destination(row:Entry){
 if(row.kind==='task')return {name:'tasks',state:{homeTask:row.id}}
 if(row.kind==='meeting')return {name:'meetings',query:{id:row.id}}
 if(row.kind==='message')return {name:'messages',query:{id:row.id,group:row.group,page:row.page}}
 return projectLink(props.projectId,row.id,sectionFor(row.kind as SalesKind))
}
function saved(){editor.value=undefined;reload();store.tell('跟进信息已保存')}
async function unlink(){
 const link=deal.value
 if(!link||!await confirm('关闭该项目的客户跟进和提醒？原项目记录与客户档案会保留。','关闭跟进'))return
 try{await edit('deal',{},link,true);reload()}catch(e){store.tell(errorMessage(e),true)}
}
</script>
<template>
  <p role="alert" v-if="error">{{error}} <UiButton @click="reload">重试</UiButton></p>
  <details v-else-if="project" class="project-story">
    <summary>
      <Icon name="down"/><strong>项目动态</strong>
      <span class="health" :class="{warn:project.health==='有逾期'||project.health==='跟进停滞'}">{{project.health}}</span>
      <span v-if="deal" class="stage">{{deal.stage}}</span>
      <span class="next">{{deal?.next||project.timeline[0]?.title||'查看历程与跟进安排'}}</span>
      <time v-if="deal?.due">下次跟进 {{deal.due}}</time>
    </summary>
    <div class="story-content">
      <section>
        <h3>最近进展</h3>
        <p v-if="!project.timeline.length">记录到项目或任务的进展会出现在这里。</p>
        <TaskLink v-for="(row,i) in project.timeline.slice(0,more?40:4)" :key="row.id+i"
          :to="destination(row)">
          <time :title="row.date">{{row.date.slice(5)}}</time><b>{{row.label}}</b><span>{{row.title}}</span><Icon name="right"/>
        </TaskLink>
        <button class="link" v-if="project.timeline.length>4" @click="more=!more">{{more?'收起':'更多进展'}}</button>
      </section>
      <section>
        <template v-if="deal">
          <h3>{{client?.name}} <span class="stage">{{deal.stage}}</span></h3>
          <p v-if="deal.next">{{deal.next}}</p>
          <p v-if="client?.contacts">{{client.contacts}}</p>
          <p v-if="client?.decisions">{{client.decisions}}</p>
          <button class="link" @click="editor='deal'">调整跟进</button>
          <button class="link" v-if="client" @click="editor='client'">客户信息</button>
          <button class="link quiet" @click="unlink">关闭跟进</button>
        </template>
        <template v-else>
          <h3>下次跟进</h3><p>需要持续联系客户时，可设置阶段、下一步和跟进日期。</p>
          <UiButton @click="editor='deal'">设置客户跟进</UiButton>
        </template>
      </section>
    </div>
    <EditRow v-if="editor" :kind="editor" :desk="data" :project-id="projectId" :project-name="project.name"
      :item="editor==='client'?client:deal" @cancel="editor=undefined" @saved="saved"/>
  </details>
</template>
<style scoped>
.project-story{margin-top:12px;background:var(--surface);border-radius:11px;overflow-wrap:anywhere;border:1px solid var(--line);font-size:13px}
summary{cursor:pointer;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 15px}
summary::-webkit-details-marker{display:none}
summary svg{height:14px;width:14px;color:var(--accent);transform:rotate(-90deg)}
[open] summary svg{transform:none}
.health,.stage{color:var(--green);font-size:12px;font-weight:600}.health.warn{color:var(--red)}
.stage{color:var(--accent)}.next{flex:1 1 140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}
time,p{color:var(--muted);font-size:12px}p{line-height:1.7;white-space:pre-wrap;margin:6px 0}
h3{margin:0 0 8px;font-size:14px}
.story-content{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:20px;padding:14px 18px;border-top:1px solid var(--line)}
section+section{border-left:1px solid var(--line);padding-left:18px}
[open] summary .next{display:none}
[open] summary time{margin-left:auto}
summary{border-radius:10px}
summary:hover,summary:focus-visible,a:hover,a:focus-visible{background:var(--active)}
summary:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
a{display:grid;grid-template-columns:40px auto minmax(0,1fr) 14px;align-items:baseline;gap:9px;border-radius:8px;margin-inline:-8px;padding:9px 8px;color:var(--text);text-decoration:none;line-height:1.55}
a b{font-size:12px;color:var(--accent)}a svg{color:var(--muted);align-self:center;width:14px}a:is(:hover,:focus-visible) svg,.link:hover{color:var(--accent)}
a time{font-variant-numeric:tabular-nums}
@container(max-width:460px){a{grid-template-columns:40px minmax(0,1fr) 14px;row-gap:4px}a span{grid-column:1/3}a svg{grid-row:1/3;grid-column:3}}
.link{padding:7px 10px 5px 0;font-size:12px;border:0;color:var(--accent);background:none;cursor:pointer}.quiet{color:var(--muted)}
@container(max-width:620px){.story-content{grid-template-columns:minmax(0,1fr)}section+section{border:0;padding:0}.next{flex-basis:100%}}
</style>
