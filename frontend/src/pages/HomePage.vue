<script setup lang="ts">
import {salesApi,type SalesFocus} from '../api/sales'
import {sectionFor} from '../components/sales/model'
import SalesLaunch from '../components/sales/SalesLaunch.vue'
import WorkPlan from '../components/WorkPlan.vue'
import WorkAssistant from '../components/WorkAssistant.vue'
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {useWorkspace,statusLabels} from '../stores/workspace'
import {api} from '../api/client'
import type {Task,MeetingRow} from '../api/types'
import {parseDay,shiftDay} from '../composables/dates'
import {inToday,overdueAt,paused} from '../composables/task-focus'
import {scopeTask,taskIsOpen} from '../composables/task-views'
import WorkBrief from '../components/WorkBrief.vue'
import {usePreferences} from '../stores/preferences'
import NightCompass from '../components/NightCompass.vue'
import PageHeading from '../workbench/core/PageHeading.vue'
import Icon from '../components/WorkspaceIcon.vue'

const store=useWorkspace()
const background=ref(false)
function visibility(){background.value=document.hidden}
onMounted(()=>{visibility();document.addEventListener('visibilitychange',visibility)})
onUnmounted(()=>document.removeEventListener('visibilitychange',visibility))
const day=computed(()=>store.minute.slice(0,10))
const weekday=computed(()=>(parseDay(day.value).getUTCDay()+6)%7)
const monday=computed(()=>shiftDay(day.value,-weekday.value))
const weekdays='一二三四五六日'
const date=computed(()=>Number(day.value.slice(5,7))+'月'+Number(day.value.slice(8))+'日 · 星期'+weekdays[weekday.value])
const greeting=computed(()=>{
 const hour=Number(store.minute.slice(11,13))
 return hour<6?'夜深了':hour<12?'上午好':hour<18?'下午好':'晚上好'
})
const lists=computed(()=>new Map(store.data?.lists.map(l=>[l.id,l])))
const projects=computed(()=>new Map(store.data?.projects.map(p=>[p.id,p])))
const listOf=(t:Task)=>lists.value.get(t.listId||'')
const scoped=(t:Task,view:string)=>scopeTask(t,view,day.value,day.value,listOf(t))
const open=computed(()=>(store.data?.tasks||[]).filter(t=>taskIsOpen(t)&&scoped(t,'all')))
const late=(t:Task)=>overdueAt(t,store.minute)
const due=(t:Task)=>(t.dueDate||'9999')+(t.dueTime||'23:59')
const today=computed(()=>open.value.filter(t=>inToday(t,scoped(t,'today'),store.minute)))
const completed=computed(()=>(store.data?.tasks||[]).filter(t=>scoped(t,'done')&&t.completedDate&&t.completedDate>=monday.value&&t.completedDate<=day.value))
const doneToday=computed(()=>completed.value.filter(t=>t.completedDate===day.value).length)
const unfiled=computed(()=>open.value.filter(t=>scoped(t,'inbox')).length)
const metrics=computed(()=>[
 {label:'今日待办',icon:'sun',color:'accent',rows:today.value},
 {label:'已逾期',icon:'alert',color:'red',rows:open.value.filter(late)},
 {label:'等待反馈',icon:'chat',color:'amber',rows:open.value.filter(t=>t.status==='waiting')},
 {label:'本周完成',icon:'checkcircle',color:'green',rows:completed.value}
])
const current=ref(-1),more=ref(false)
function select(i:number){if(!visible('今日重点'))toggle('今日重点');current.value=current.value===i?-1:i;more.value=false}
const rank=(t:Task)=>late(t)?0:t.priority==='high'?1:t.status==='waiting'?3:2
const focus=computed(()=>{
 const items=metrics.value[current.value]?.rows??open.value.filter(t=>late(t)||(!paused(t,store.minute)&&(t.priority==='high'||t.status==='waiting'||inToday(t,scoped(t,'today'),store.minute))))
 return [...items].sort((a,b)=>current.value===3?(b.completedDate||'').localeCompare(a.completedDate||''):rank(a)-rank(b)||due(a).localeCompare(due(b)))
})
const time=(t:Task)=>(t.startDate===day.value&&t.startTime)||(t.dueDate===day.value&&t.dueTime)||''
const schedule=computed(()=>today.value.filter(time).sort((a,b)=>time(a).localeCompare(time(b))))
const nextTask=computed(()=>schedule.value.find(t=>time(t)>=store.minute.slice(11,16)))
const taskLink=(t:Task)=>({name:'tasks',state:{homeTask:t.id},query:listOf(t)?.archivedAt?{list:t.listId}:{}})
const projectCards=computed(()=>{
 const map=new Map<string,{pending:number;done:number;late:number}>()
 for(const t of [...open.value,...(store.data?.tasks||[]).filter(t=>scoped(t,'done')&&!listOf(t)?.archivedAt)]){
   if(!t.projectId)continue
   const entry=map.get(t.projectId)??{pending:0,done:0,late:0}
   if(taskIsOpen(t))entry.pending++
   else entry.done++
   if(late(t))entry.late++
   map.set(t.projectId,entry)
 }
 return [...projects.value.values()].filter(p=>!p.deletedAt&&!p.archivedAt&&map.get(p.id)?.pending)
   .map(p=>({...p,...map.get(p.id)!})).sort((a,b)=>b.late-a.late||b.pending-a.pending).slice(0,3)
})
const week=computed(()=>{
 const totals=new Map<string,number>()
 for(const t of completed.value)if(t.completedDate)totals.set(t.completedDate,(totals.get(t.completedDate)??0)+1)
 return Array.from(weekdays,(label,i)=>({label,count:totals.get(shiftDay(monday.value,i))??0}))
})
const max=computed(()=>Math.max(1,...week.value.map(d=>d.count)))
const metricNotes=computed(()=>{
 const overdue=metrics.value[1].rows
 const oldest=overdue.reduce((date,t)=>t.dueDate&&t.dueDate<date?t.dueDate:date,day.value)
 const days=(parseDay(day.value).getTime()-parseDay(oldest).getTime())/86400000
 const waiting=metrics.value[2].rows
 const count=new Set(waiting.map(t=>t.projectId).filter(Boolean)).size
 return [
   nextTask.value?'下一项 '+time(nextTask.value):today.value.length?'定时安排 '+schedule.value.length+' 项':'今日已清空',
   !overdue.length?'暂无逾期':days?'最久 '+days+' 天':'今日逾期',
   !waiting.length?'暂无等待':count?'涉及 '+count+' 个项目':'未关联项目',
   '今日完成 '+doneToday.value+' 项'
 ]
})
function share(n:number){return open.value.length?Math.round(100*n/open.value.length):0}
const trendLabel=computed(()=>week.value.slice(0,weekday.value+1).map(d=>'周'+d.label+'完成 '+d.count+' 项').join('，'))
const messages=ref<number|null>(null),meetings=ref<MeetingRow[]>([])
watch(()=>store.generation,(_,__,cleanup)=>{
 let active=true
 cleanup(()=>{active=false})
 api.messages({group:'pending',q:'',channel:'',page:'1'}).then(r=>{if(active)messages.value=r.total}).catch(()=>{if(active)messages.value=null})
 api.meetings({q:'',month:'',page:'1'}).then(r=>{if(active)meetings.value=r.items.slice(0,2)}).catch(()=>{if(active)meetings.value=[]})
},{immediate:true})
const prefs=usePreferences()
const defaults=[['今日重点','项目动态','本周完成'],['今日安排','待整理','最近听记']]
const layout=computed(()=>{
 let value:any
 try{value=JSON.parse(prefs.settings.homeLayout||'{}')}catch{}
 const groups=defaults.map((group,i)=>{
   const saved=value?.groups?.[i]
   return Array.isArray(saved)?[...new Set<string>([...saved.filter(k=>group.includes(k)),...group])]:group
 })
 const hidden=[...defaults.flat(),'跟进与简报'].filter(k=>Array.isArray(value?.hidden)&&value.hidden.includes(k))
 return {groups,hidden}
})
function visible(key:string){return !layout.value.hidden.includes(key)}
function toggle(key:string){
 const hidden=visible(key)?[...layout.value.hidden,key]:layout.value.hidden.filter(k=>k!==key)
 prefs.settings.homeLayout=JSON.stringify({...layout.value,hidden})
}
function move(i:number,j:number,delta:number){
 const groups=layout.value.groups.map(g=>g.slice())
 const group=groups[i]
 group.splice(j+delta,0,...group.splice(j,1))
 prefs.settings.homeLayout=JSON.stringify({...layout.value,groups})
}
function order(i:number,key:string){return {order:layout.value.groups[i].indexOf(key)}}
const follow=ref<SalesFocus>()
watch([()=>store.generation,day],async(_,__,onCleanup)=>{
 const ctl=new AbortController()
 onCleanup(()=>ctl.abort())
 try{const value=await salesApi.focus(ctl.signal);if(!ctl.signal.aborted)follow.value=value}
 catch{if(!ctl.signal.aborted)follow.value=undefined}
},{immediate:true})
const facts=computed(()=>{
 const now=Date.parse(day.value+'T00:00:00+08:00')
 const last=new Map<string,number>()
 for(const a of store.data?.taskActivities||[])if(a.kind==='progress')last.set(a.taskId,Math.max(last.get(a.taskId)||0,a.whenAt))
 const todaySet=new Set(today.value)
 const risks=open.value.slice().sort((a,b)=>rank(a)-rank(b)||due(a).localeCompare(due(b))).flatMap(t=>{
   const project=projects.value.get(t.projectId||'')?.name
   const since=last.get(t.id)||t.createdAt||t.updatedAt
   const age=since?Math.ceil((now-since)/86400000):0
   const reason=[late(t)?'已逾期 '+t.dueDate:'',t.status==='waiting'?'等反馈':'',
     project&&age>=7?'已有 '+age+' 天未记录进展':'',
     t.priority==='high'&&!t.startDate&&!t.dueDate?'高优先级未安排日期':''].filter(Boolean)
   if(!reason.length&&todaySet.has(t))reason.push('今日安排 '+(t.startTime||t.dueTime||''))
   return reason.length?[{text:[reason.join('、'),project,'#'+t.number+' '+t.title].filter(Boolean).join(' · '),to:taskLink(t)}]:[]
 })
 const pending=(follow.value?.items||[]).map(item=>({text:item.reason+' · '+item.projectName+' · '+item.title,
   to:{name:'projects',query:{project:item.projectId,section:sectionFor(item.kind),entry:item.id}}}))
 return [...pending,...risks,...meetings.value.filter(m=>m.pending).map(m=>({text:m.title+' · '+m.pending+' 项会议待办',to:{name:'meetings',query:{id:m.id}}})),
   ...(messages.value?[{text:messages.value+' 条待确认消息',to:'/messages?group=pending'}]:[]),
   ...(unfiled.value?[{text:unfiled.value+' 项未归清单',to:'/inbox'}]:[])]
})
</script>

<template>
<section class="page home" :class="{background}">
  <div class="vista">
    <NightCompass :done="doneToday" :total="doneToday+today.length"/>
    <PageHeading :title="greeting" glyph="sun" tone="warm" :date="date"/>
    <p>今日待办 <b>{{today.length}}</b> 项<span v-if="metrics[1].rows.length">，<strong>{{metrics[1].rows.length}} 项逾期</strong></span>。<span v-if="schedule.length" class="agenda-count">定时安排 {{schedule.length}} 项。</span></p>
    <RouterLink class="add" :to="{name:'today',state:{homeTask:'new'}}"><Icon name="plus"/>新建任务</RouterLink>
  </div>
  <div class="stats" role="group" aria-label="切换任务范围">
      <button v-for="(m,i) in metrics" :key="m.label" :aria-pressed="current===i" :style="{'--tone':'var(--'+m.color+')'}" @click="select(i)">
        <span class="metric-label"><Icon :name="m.icon"/>{{m.label}}</span>
        <b>{{m.rows.length}}<span>项</span></b>
        <span class="metric-note">{{metricNotes[i]}}</span>
        <span v-if="i<3" class="dial" :title="'占全部未完成任务的比例（'+m.rows.length+' / '+open.length+'）'">
          <svg viewBox="0 0 80 80" aria-hidden="true" fill="none">
            <circle cx="40" cy="40" r="37" stroke="currentColor" stroke-dasharray="1 4" opacity=".5"/>
            <circle cx="40" cy="40" r="31" stroke="currentColor" stroke-width="5" opacity=".16"/>
            <circle v-if="m.rows.length" class="sweep" cx="40" cy="40" r="31" stroke="currentColor" stroke-width="5" stroke-linecap="round" pathLength="100" :stroke-dasharray="share(m.rows.length)+' 100'" transform="rotate(-90 40 40)"/>
          </svg>
          <span>{{open.length?share(m.rows.length)+'%':'—'}}</span>
        </span>
        <span v-else class="mini-week" role="img" :aria-label="trendLabel" :title="trendLabel">
          <span v-for="(d,j) in week" :key="d.label" :class="{future:j>weekday}"><i :style="{height:(d.count/max*100)+'%'}"/></span>
        </span>
        <span class="metric-key">{{i===3?'周一至周日':'占未完成'}}</span>
      </button>
  </div>
  <WorkAssistant class="home-assistant"/>
  <div class="extras">
    <WorkBrief v-if="visible('跟进与简报')" :facts="facts"/>
    <SalesLaunch class="sales-launch"/>
    <details class="layout">
      <summary>首页布局</summary>
      <div class="layout-panel">
        <label><input type="checkbox" :checked="visible('跟进与简报')" @change="toggle('跟进与简报')"> 跟进与简报</label>
        <div v-for="(group,i) in layout.groups" :key="i">
          <div v-for="(key,j) in group" :key="key" class="setting">
            <label><input type="checkbox" :checked="visible(key)" @change="toggle(key)"> {{key}}</label>
            <button :disabled="!j" :aria-label="'上移'+key" @click="move(i,j,-1)">↑</button>
            <button :disabled="j===group.length-1" :aria-label="'下移'+key" @click="move(i,j,1)">↓</button>
          </div>
        </div>
        <button @click="prefs.settings.homeLayout='{}'">恢复默认</button>
      </div>
    </details>
  </div>
  <div class="columns" :class="{single:layout.groups.some(g=>!g.some(visible))}">
    <div class="stack" v-show="layout.groups[0].some(visible)">
      <article v-show="visible('今日重点')" :style="order(0,'今日重点')">
        <h2><Icon name="bolt"/>{{metrics[current]?.label||'今日重点'}}<button v-if="current>=0" @click="select(current)">返回重点</button><RouterLink v-else to="/tasks">全部任务 ›</RouterLink></h2>
        <WorkPlan v-if="current<0&&store.data?.backup"/>
        <template v-else>
        <RouterLink class="line" :class="{urgent:late(t)}" v-for="t in focus.slice(0,more?focus.length:5)" :key="t.id" :to="taskLink(t)">
          <em :class="{risk:late(t)}">#{{t.number}}</em>
          <span><b>{{t.title}}</b><small>{{[projects.get(t.projectId||'')?.name,listOf(t)?.name||'待分类',t.status==='done'?t.completedDate:t.dueDate?'截止 '+t.dueDate.slice(5):''].filter(Boolean).join('　·　')}}</small></span>
          <i :class="{risk:late(t),wait:t.status==='waiting',done:t.status==='done'}">{{late(t)?'已逾期':statusLabels[t.status]}}</i>
        </RouterLink>
        <p v-if="!focus.length" class="empty">{{current<0?'当前没有需要优先处理的任务':'暂无相关任务'}}</p>
        <button class="expand" v-if="focus.length>5" @click="more=!more">{{more?'收起':'展开其余 '+(focus.length-5)+' 项'}}</button>
        </template>
      </article>
      <article v-show="visible('项目动态')" :style="order(0,'项目动态')" v-if="projectCards.length">
        <h2><Icon name="folder"/>项目动态<RouterLink to="/projects">全部项目 ›</RouterLink></h2>
        <div class="projects">
          <RouterLink v-for="p in projectCards" :key="p.id" :to="{name:'projects',query:{project:p.id}}">
            <div class="meter" :style="{'--fill':(100*p.done/(p.done+p.pending))+'%'}"><span>{{Math.round(100*p.done/(p.done+p.pending))}}%</span></div>
            <b>{{p.name}}</b><small :class="{risk:p.late}">{{p.pending}} 项待办 {{p.late?' · '+p.late+' 项逾期':''}}</small>
            <small>已完成 {{p.done}} / {{p.pending+p.done}}</small>
          </RouterLink>
        </div>
      </article>
      <article v-show="visible('本周完成')" :style="order(0,'本周完成')">
        <h2><Icon name="report"/>本周完成 · {{completed.length}} 项<RouterLink to="/reports">工作报告 ›</RouterLink></h2>
        <div class="chart"><div v-for="(d,i) in week" :key="d.label" :class="{now:i===weekday}">{{i>weekday?'':d.count}}<div :style="{height:(2+d.count/max*52)+'px'}"/>周{{d.label}}</div></div>
      </article>
    </div>
    <div class="stack" v-show="layout.groups[1].some(visible)">
      <article v-show="visible('今日安排')" :style="order(1,'今日安排')">
        <h2><Icon name="calendar"/>今日安排<RouterLink to="/calendar">日历 ›</RouterLink></h2>
        <RouterLink class="scheduled" :class="{next:t===nextTask}" v-for="t in schedule" :key="t.id" :to="taskLink(t)"><time>{{time(t)}}</time><b>{{t.title}}</b></RouterLink>
        <p v-if="!schedule.length" class="empty">今天没有定时安排</p>
      </article>
      <article v-show="visible('待整理')" :style="order(1,'待整理')" v-if="messages!==0||unfiled">
        <h2><Icon name="inbox"/>待整理</h2>
        <RouterLink v-if="messages!==0" class="entry" to="/messages?group=pending"><Icon name="chat"/>待确认消息<span>{{messages??'查看'}} ›</span></RouterLink>
        <RouterLink v-if="unfiled" class="entry" to="/inbox"><Icon name="layers"/>待分类任务<span>{{unfiled}} ›</span></RouterLink>
      </article>
      <article v-show="visible('最近听记')" :style="order(1,'最近听记')" v-if="meetings.length">
        <h2><Icon name="mic"/>最近听记<RouterLink to="/meetings">全部 ›</RouterLink></h2>
        <RouterLink v-for="m in meetings" :key="m.id" class="note" :to="{name:'meetings',query:{id:m.id}}"><b>{{m.title}}</b><small>{{m.pending}} 项待办</small></RouterLink>
      </article>
      <RouterLink class="review" to="/reviews"><Icon name="review"/>每日复盘<span>记录今天的收获 ›</span></RouterLink>
    </div>
  </div>
</section>
</template>

<style scoped>
.home{position:relative;isolation:isolate;display:grid;grid-template-columns:minmax(0,1fr);font-size:14px;color:var(--text);font-variant-numeric:tabular-nums}
.home-assistant{margin:0 18px}
@media(max-width:650px){.home-assistant{margin-inline:9px}}
.home a,.home button{color:inherit;text-decoration:none;cursor:pointer}
.home button{background:none;border:0;font:inherit}
.home svg{width:18px;height:18px;flex:none}
.vista,article,.home .review{border:1px solid var(--line);border-radius:16px;background:var(--panel);overflow:hidden;min-width:0}
.vista{position:relative;padding:36px 32px;min-height:222px;display:flex;flex-direction:column;justify-content:center;background:none;overflow:visible;border:0}
.home:before{content:'';position:absolute;inset:0 -1px -16px;background:linear-gradient(165deg,#111730,#0b0f1e);z-index:-2;border-radius:22px}
.home{border-radius:22px;overflow:hidden;padding-bottom:18px!important}
.stats,.columns{margin:0 18px}
.vista :deep(.visual-mark){display:none}
.vista :deep(.page-heading){margin:0;padding:0;min-height:0}
.vista :deep(.page-heading-copy){display:flex;flex-direction:column-reverse;align-items:start;gap:8px}
.vista :deep(.hero-date){margin:0;font-weight:500;font-size:13px;color:#c8c5df}
.vista :deep(h1){font-size:39px;line-height:1.25}
.vista p{margin:10px 0 0;line-height:1.65;color:#e1defa;max-width:46%;text-shadow:0 1px 5px #16132b}
 .vista strong{white-space:nowrap}
strong,.home .risk{color:var(--red)}
.home .add{display:flex;align-items:center;gap:6px;position:absolute;right:22px;top:20px;padding:10px 15px;border-radius:10px;background:#1619348c;backdrop-filter:blur(14px);border:1px solid #ffffff6e;color:white;box-shadow:inset 0 1px #ffffff33;font-weight:650;font-size:13px}
.home .add:hover{background:#323b71}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.stats{container-type:inline-size}
.stats button{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 6px;text-align:left;padding:14px 16px;position:relative;isolation:isolate;border-radius:16px;overflow:hidden;border:1px solid color-mix(in srgb,var(--tone) 34%,#161b36);background:radial-gradient(ellipse at 90% 50%,color-mix(in srgb,var(--tone) 18%,transparent),transparent 69%),linear-gradient(110deg,#151831ed,#141831ca);backdrop-filter:blur(15px);box-shadow:inset 0 1px #ffffff12,0 5px 20px #05061c2b}
.stats button:before{content:'';position:absolute;top:0;left:9%;width:48%;height:1px;background:linear-gradient(90deg,transparent,var(--tone),transparent)}
.metric-label{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:600;color:#f4f3ff}
.metric-label svg{color:var(--tone);width:17px;height:17px}
.stats b{grid-column:1;font-size:31px;color:var(--tone);line-height:1.17;font-weight:700}
.stats b span{font-size:12px;margin-left:6px;color:#bfbed2;font-weight:450}
.metric-note{grid-column:1;color:#bfbed2;font-size:12px;line-height:1.45}
.dial,.mini-week{grid-area:1/2/3/3;width:clamp(54px,6.3cqi,68px);color:var(--tone)}
.metric-key{grid-area:3/2;text-align:center;color:#b5b8d0;font-size:10px;white-space:nowrap}
.dial{position:relative;display:grid;place-items:center;aspect-ratio:1;font-size:12px;font-weight:650}
.dial svg{width:100%;height:100%;position:absolute;overflow:visible}
.sweep{filter:drop-shadow(0 0 4px currentColor)}
.mini-week{height:54px;display:flex;align-items:end;gap:5%}
.mini-week span{display:flex;align-items:end;background:#d0ffe815;height:100%;flex:1;border-radius:4px}
.mini-week .future{opacity:.32}
.mini-week i{display:block;flex:1;background:linear-gradient(#a8ffe6,#35bf9a);border-radius:4px;box-shadow:0 0 9px #53ffd744}
.stats button[aria-pressed=true],.stats button:hover{border-color:var(--tone);box-shadow:inset 0 -2px var(--tone),0 0 22px color-mix(in srgb,var(--tone) 22%,transparent)}
@media(prefers-reduced-motion:no-preference){
 .sweep{animation:metric-draw .85s ease-out;transition:stroke-dasharray .5s}
 .mini-week i{transform-origin:bottom;animation:rise .7s ease-out}
}
@keyframes metric-draw{from{stroke-dasharray:0 100}}
@container(max-width:880px){
 .stats button{padding:12px;column-gap:4px}
 .stats b{font-size:26px}
 .dial{font-size:12px}
}
@container(max-width:400px){
 .stats button{padding:10px;gap:4px}
 .metric-label{grid-column:1/3}
 .metric-key{font-size:9px}
 .metric-note{font-size:10px;white-space:nowrap}
 .dial,.mini-week{grid-area:2/2;width:46px;font-size:10px}
 .mini-week{height:32px}
 .stats b{font-size:25px}
}
.columns,.stack{display:grid;align-items:start;gap:16px;min-width:0}
.columns{grid-template-columns:minmax(0,1.85fr) minmax(275px,1fr)}
.stack{grid-template-columns:minmax(0,1fr)}
article{padding:18px 20px 12px;background:radial-gradient(ellipse 85% 160px at 0 0,#796cff15,transparent),linear-gradient(135deg,#1c1c2b,#181923);border-color:#37374a}
.stack:nth-child(2) article{background:radial-gradient(ellipse 90% 130px at 0 0,#459dda18,transparent),#191b27}
.stack:nth-child(2) h2 svg,.scheduled time{color:#86dfff}
.home h2 svg{filter:drop-shadow(0 0 6px #957eff88)}
.home .review{background:linear-gradient(112deg,#292344,#22223c 62%,#253657);border-color:#484267}
.home .review span{color:#ccc4fc}
.home .line small{color:#acaec2}
.home .line i{border:1px solid color-mix(in srgb,currentColor 20%,transparent)}
.scheduled{position:relative}
.scheduled+.scheduled:before{content:'';position:absolute;height:calc(100% - 16px);width:1px;background:#86dfff55;left:57px;bottom:calc(50% + 8px)}
.home h2,.entry,.review,.scheduled,.line{display:flex;align-items:center;gap:10px}
.home h2{font-size:16px;margin:0 0 10px;line-height:26px}
h2 svg,.review svg,.scheduled time{color:var(--focus)}
.home h2 :is(a,button),.home .expand,.entry span,.review span{margin-left:auto;font-size:13px;font-weight:500;color:var(--muted)}
.home h2 :is(a,button):hover,.home .expand:hover,.home a:hover b{color:var(--focus)}
.home .line,.entry,.scheduled,.note{padding:13px 6px;margin:0 -6px;min-width:0}
.home :is(.line,.note,.entry,.scheduled)+:is(.line,.note,.entry,.scheduled){border-top:1px solid var(--line)}
.home :is(.line,.note,.entry,.scheduled,.review,.projects a):hover{background:var(--active);border-radius:9px}
.home :is(.line b,.note b,.projects b,small,.note){display:block;overflow-wrap:anywhere}
.home small,.home em,.empty{font-size:12px;color:var(--muted);font-style:normal}
.home small{margin-top:6px;line-height:1.45}
.home .line em{min-width:34px;text-align:center;line-height:27px;background:#a89cff12;border-radius:8px;color:#b7afff}.home .urgent em{color:#ff9caa;background:#fc688d18}
.home b{line-height:1.45;font-weight:620}
.line i{flex:none;margin-left:auto;color:var(--focus);font-size:12px;font-style:normal;background:var(--active);padding:4px 8px;border-radius:7px}
.line i.wait{color:var(--amber);background:#efbd8014}
.line i.done,.entry svg{color:var(--green)}
.line i.risk{background:#f48da315;color:var(--red)}
.home .expand{display:block;margin:auto;padding:9px}
.empty{padding:13px 0;font-size:14px}
.scheduled time{flex:none;width:55px;justify-content:space-between;font-weight:600;font-size:13px;display:flex;align-items:center;gap:0}
.scheduled time:after{content:'';height:7px;width:7px;border-radius:50%;background:currentColor;box-shadow:0 0 0 4px var(--active)}
.projects,.chart{display:grid;gap:10px;margin:14px 0 6px;grid-template-columns:repeat(auto-fit,minmax(min(146px,100%),1fr))}
.projects a{--ring:#b29aff;padding:13px;background:linear-gradient(145deg,color-mix(in srgb,var(--ring) 14%,#11152a),#12182a);border:1px solid #ffffff14;border-radius:12px}
.projects a:nth-child(2){--ring:#65deff}
.projects a:nth-child(3){--ring:#6defcc}
.meter{display:grid;place-items:center;float:right;width:45px;height:45px;border-radius:50%;background:conic-gradient(var(--ring) var(--fill),#ffffff17 0);margin-left:5px}
.meter span{display:grid;place-items:center;background:#191d35;border-radius:50%;width:38px;height:38px;font-size:11px;color:var(--ring)}
.home article{background:linear-gradient(125deg,#1d203acc,#10162bf5);border:1px solid #8095e03b;backdrop-filter:blur(24px);box-shadow:inset 0 1px #ffffff08}
.home .stack:nth-child(2) article{background:linear-gradient(140deg,#183051d9,#10152afb)}
.home h2 svg{color:#ffc580}
.home .scheduled.next{background:linear-gradient(92deg,#4ca7ff27,transparent);border-radius:8px}
.home .next time{color:#72f4ff}
.home .next time:after{box-shadow:0 0 12px 3px #5aebff9c}
.home .line{padding-block:11px}
.home .line b{font-size:15px}
.home .line small{color:#b4bad1}
.home .line i{font-style:normal}
.home .line+.line{border-color:#ffffff12}
.home .review{background:linear-gradient(125deg,#503977,#213966)}
.chart{grid-template-columns:repeat(7,1fr);align-items:end;text-align:center;font-size:12px;color:var(--muted)}
.chart div div{margin:6px auto;background:linear-gradient(#a593ff,#6054b1);width:65%;max-width:42px;border-radius:5px}
.chart .now{color:var(--focus)}
.chart .now div{background:linear-gradient(#85fff5,#3882d8);box-shadow:0 0 16px #54baff55}
.review{padding:18px 20px;font-weight:600}
@media(max-width:1120px){.stats{gap:8px}.columns{grid-template-columns:minmax(0,1.6fr) minmax(235px,1fr)}}
@media(max-width:940px){.columns{grid-template-columns:minmax(0,1fr)}.vista{padding:22px}.home .add{right:12px;top:12px}}
@media(max-width:1020px){.stats{grid-template-columns:1fr 1fr}}
@media(max-width:650px){.stats,.columns{margin:0 9px}.vista{padding:19px 15px;min-height:199px;align-items:flex-start}.vista p{max-width:56%;font-size:12px;margin:5px 0 10px}.vista :deep(h1){font-size:26px}.agenda-count{display:none}.home .add{position:static;padding:6px 9px;font-size:12px}.home article{padding:13px}.home .line em{display:none}.home .line{gap:6px}.home .line b{font-size:14px}.chart{gap:3px}}
@media(max-width:380px){.vista p{max-width:54%}.stats button{padding:8px 6px}.stats .metric-key{font-size:9px}.stats .metric-note{white-space:normal}}
.home.background :deep(*),.home.background .next time:after{animation-play-state:paused!important}
@media(prefers-reduced-motion:no-preference){
 .home .next time:after{animation:beacon 2.8s ease-in-out infinite}
 .home .chart div div{transform-origin:bottom;animation:rise .7s ease-out}
 .home .stats button,.home .projects a{transition:transform .25s,border-color .25s,box-shadow .25s}
 .home .stats button:after{content:'';position:absolute;inset:0;background:linear-gradient(110deg,transparent 34%,#ffffff24 50%,transparent 66%);transform:translateX(-100%);pointer-events:none}
}
@media(hover:hover) and (prefers-reduced-motion:no-preference){
 .home .stats button:hover,.home .projects a:hover{transform:translateY(-3px)}
 .home .projects a:hover{border-color:var(--ring)}
 .home .stats button:hover:after{transform:translateX(100%);transition:transform .65s}
}
@keyframes beacon{0%,100%{box-shadow:0 0 7px 2px #5aebff80,0 0 0 0 #62e9ff61}70%{box-shadow:0 0 13px 3px #5aebffbd,0 0 0 7px #62e9ff00}}
@keyframes rise{from{transform:scaleY(.05)}}
.extras .sales-launch{align-self:flex-start;flex:none;font-size:12px;min-height:32px;height:auto}
.extras{display:flex;align-items:start;gap:12px;margin:0 18px;font-size:13px}
.extras>:first-child:not(.layout){flex:1;min-width:0}
.layout{position:relative;margin-left:auto;color:var(--muted)}
.layout summary{cursor:pointer}
.layout-panel{position:absolute;right:0;top:26px;z-index:6;padding:14px;width:min(230px,72vw);border-radius:12px;background:var(--panel,#22212c);border:1px solid #9587cb55;box-shadow:0 8px 28px #0003;color:var(--text)}
.layout-panel>div{border-block-start:1px solid #9587cb44;margin-top:8px;padding-top:6px}
.setting{display:flex;align-items:center}.setting label{flex:1}
.layout button{color:inherit;border:0;background:transparent;cursor:pointer;padding:6px 8px}
.layout button:hover{background:#9686ee22;border-radius:6px}.layout button:disabled{opacity:.3}
.columns.single{grid-template-columns:1fr}
</style>
