<script setup lang="ts">
import PagedRows from '../components/PagedRows.vue'
import TaskLink from '../components/TaskLink.vue'
import {requestWorkspaceJson} from '../api/transport'
import {projectLink,type Digest} from '../api/fieldwork'
import {salesApi,type SalesFocus} from '../api/sales'
import {sectionFor} from '../components/sales/model'
import SalesLaunch from '../components/sales/SalesLaunch.vue'
import WorkspaceEmblem from '../components/WorkspaceEmblem.vue'
import HomeTaskRow from '../components/HomeTaskRow.vue'
import { nameMark } from '../workbench/catalog/name-mark'
import WorkPlan from '../components/WorkPlan.vue'
import WorkAssistant from '../components/WorkAssistant.vue'
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {useWorkspace} from '../stores/workspace'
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
const projectOf=(t:Task)=>projects.value.get(t.projectId||'')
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
   .map(p=>({...p,progress:Math.round(100*p.done/(p.done+p.pending)),tone:nameMark(p.name,'project',p.icon).color}))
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
   today.value.length?'定时安排 '+schedule.value.length+' 项':'今日已清空',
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
const follow=ref<SalesFocus>(),digest=ref<Digest>()
watch(()=>[store.generation,store.minute.slice(0,13)],async(_,__,clean)=>{
 const ctl=new AbortController()
 clean(()=>ctl.abort())
 const data=await requestWorkspaceJson<Digest>('/api/fieldwork/overview',{compact:true},{signal:ctl.signal}).catch(()=>undefined)
 if(!ctl.signal.aborted)digest.value=data
},{immediate:true})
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
 const upcoming=(digest.value?.suggestions||[]).filter(s=>['项目跟进','会前准备'].includes(s.tag)).map(s=>({
   text:[s.tag,s.title,s.reason].join(' · '),to:s.tag==='会前准备'?projectLink(s.projectId):{name:'projects',query:{project:s.projectId}}
 }))
 return [...pending,...upcoming,...risks,...meetings.value.filter(m=>m.pending).map(m=>({text:m.title+' · '+m.pending+' 项会议待办',to:{name:'meetings',query:{id:m.id}}})),
   ...(messages.value?[{text:messages.value+' 条待确认消息',to:'/messages?group=pending'}]:[]),
   ...(unfiled.value?[{text:unfiled.value+' 项未归清单',to:'/inbox'}]:[])]
})
</script>

<template>
<section class="page home" :class="{background}">
  <div class="vista">
    <NightCompass :done="doneToday" :total="doneToday+today.length"/>
    <PageHeading :title="greeting" glyph="sun" tone="warm" :date="date"/>
    <TaskLink v-if="nextTask" class="next-up" :aria-label="'下一项 '+time(nextTask)+' '+nextTask.title" :to="taskLink(nextTask)" :title="nextTask.title">
      <Icon name="clock"/><time>下一项 {{time(nextTask)}}</time><span>{{nextTask.title}}</span><Icon name="right"/>
    </TaskLink>
    <p v-else>{{today.length?'今日还有 '+today.length+' 项待办':doneToday?'今天的任务都完成了':'今天暂无待办'}}<strong v-if="metrics[1].rows.length">，其中 {{metrics[1].rows.length}} 项逾期</strong></p>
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
  <div class="action-panel">
  <WorkAssistant class="home-assistant"/>
  <div class="extras">
    <WorkBrief v-if="visible('跟进与简报')"  :facts="facts" :evening="digest?.evening" :done="doneToday"/>
    <div v-if="projects.size" class="sales-launch"><SalesLaunch/></div>
    <details class="layout">
      <summary><Icon name="grid"/>首页布局</summary>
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
  </div>
  <div class="columns" :class="{single:layout.groups.some(g=>!g.some(visible))}">
    <div class="stack" v-show="layout.groups[0].some(visible)">
      <article v-show="visible('今日重点')" :style="order(0,'今日重点')">
        <h2><Icon name="bolt"/>{{metrics[current]?.label||'今日重点'}}<button v-if="current>=0" @click="select(current)">返回重点</button><RouterLink v-else to="/tasks">全部任务 ›</RouterLink></h2>
        <WorkPlan v-if="current<0&&store.data?.backup">
          <template #items="{rows}">
            <HomeTaskRow v-for="r in rows" :key="r.task.id" :task="r.task" :to="taskLink(r.task)" :highlight="!!r.highlight" :list="listOf(r.task)" :project="projectOf(r.task)"
              :late="r.late" :reason="r.reason||r.alert?.trigger" :age="r.age"/>
          </template>
        </WorkPlan>
        <template v-else>
        <PagedRows :rows="more?focus:focus.slice(0,5)" :size="8" :reset="current" v-slot="{items}">
        <HomeTaskRow v-for="t in items" :key="t.id"
          :task="t" :to="taskLink(t)" :list="listOf(t)" :project="projectOf(t)" :late="late(t)"/>
        </PagedRows>
        <p v-if="!focus.length" class="empty">{{current<0?'当前没有需要优先处理的任务':'暂无相关任务'}}</p>
        <button class="expand" v-if="focus.length>5" @click="more=!more">{{more?'收起':'展开其余 '+(focus.length-5)+' 项'}}</button>
        </template>
      </article>
      <article v-show="visible('项目动态')" :style="order(0,'项目动态')" v-if="projectCards.length">
        <h2><Icon name="folder"/>项目动态<RouterLink to="/projects">全部项目 ›</RouterLink></h2>
        <div class="projects">
          <RouterLink v-for="p in projectCards" :key="p.id" :to="{name:'projects',query:{project:p.id}}" :style="{'--tone':p.tone}">
            <div class="project-title"><WorkspaceEmblem kind="project" :name="p.name" :icon="p.icon"/><b :title="p.name">{{p.name}}</b></div>
            <div class="completion"><small>已完成 {{p.done}} / {{p.pending+p.done}}</small><strong>{{p.progress}}%</strong></div>
            <div class="progress"><i :style="{width:p.progress+'%'}"/></div>
            <div class="counts"><small>{{p.pending}} 项待办</small><small v-if="p.late" class="risk">{{p.late}} 项逾期</small></div>
          </RouterLink>
        </div>
      </article>
      <article v-show="visible('本周完成')" :style="order(0,'本周完成')">
        <h2><Icon name="report"/>本周完成 <span class="total">{{completed.length}} 项</span><RouterLink to="/reports">工作报告 ›</RouterLink></h2>
        <div class="chart" role="img" :aria-label="trendLabel">
          <div v-for="(d,i) in week" :key="d.label" :class="{now:i===weekday,future:i>weekday}">
            <span>{{i>weekday?'':d.count}}</span>
            <div class="track"><i :style="{height:100*d.count/max+'%'}"/></div>
            <span>周{{d.label}}</span>
          </div>
        </div>
      </article>
    </div>
    <div class="stack" v-show="layout.groups[1].some(visible)">
      <article v-show="visible('今日安排')" :style="order(1,'今日安排')">
        <h2><Icon name="calendar"/>今日安排<RouterLink to="/calendar">日历 ›</RouterLink></h2>
        <PagedRows :rows="schedule" :size="6" :reset="store.minute.slice(0,10)" v-slot="{items}">
        <TaskLink class="scheduled" :class="{next:t===nextTask}" v-for="t in items" :key="t.id" :to="taskLink(t)"><time>{{time(t)}}</time><b>{{t.title}}</b></TaskLink>
        </PagedRows>
        <p v-if="!schedule.length" class="empty">今天没有定时安排</p>
      </article>
      <article v-show="visible('待整理')" :style="order(1,'待整理')" v-if="messages!==0||unfiled">
        <h2><Icon name="inbox"/>待整理</h2>
        <RouterLink v-if="messages!==0" class="entry" to="/messages?group=pending"><Icon name="chat"/>待确认消息<span>{{messages??'查看'}} ›</span></RouterLink>
        <RouterLink v-if="unfiled" class="entry" to="/inbox"><Icon name="layers"/>待分类任务<span>{{unfiled}} ›</span></RouterLink>
      </article>
      <article v-show="visible('最近听记')" :style="order(1,'最近听记')" v-if="meetings.length">
        <h2><Icon name="mic"/>最近听记<RouterLink to="/meetings">全部 ›</RouterLink></h2>
        <RouterLink v-for="m in meetings" :key="m.id" class="note" :to="{name:'meetings',query:{id:m.id}}"><span class="wave" aria-hidden="true"><i v-for="n in 5" :key="n"/></span><span><b :title="m.title">{{m.title}}</b><small>{{m.pending}} 项待办</small></span></RouterLink>
      </article>
      <RouterLink class="review" to="/reviews">
        <span><b>每日复盘</b><small>记录今天的收获 <Icon name="right"/></small></span>
        <svg class="dusk" viewBox="0 0 190 80" aria-hidden="true">
          <path fill="#ffe4b1" d="M136 10a16 16 0 1 0 17 20 19 19 0 0 1-17-20"/>
          <path fill="#eeeaff" d="m103 18 1 3 3 1-3 1-1 3-1-3-3-1 3-1ZM166 14l1 2 2 1-2 1-1 2-1-2-2-1 2-1Z"/>
          <path fill="#897dcc" d="M0 80 86 33l31 18 40-15 33 13v31Z"/>
          <path fill="#514e94" d="m0 80 48-23 36-12 49 16 57-31v50Z"/>
          <path fill="#292d5b" d="M0 80 85 62l30 7 75-20v31Z"/>
        </svg>
      </RouterLink>
    </div>
  </div>
</section>
</template>

<style scoped>
.home{position:relative;isolation:isolate;display:grid;grid-template-columns:minmax(0,1fr);font-size:14px;color:var(--text);font-variant-numeric:tabular-nums;container-type:inline-size;--inset:16px;--glass:linear-gradient(122deg,#1a2038,#14182b);--edge:1px solid #96a8f32b}
 .classic-canvas>div>.page.home{gap:14px}
.home-assistant{border:0;background:transparent}
.home-assistant :deep(.ask-row label span){filter:drop-shadow(0 0 6px #9b89ff88)}
.home-assistant :deep(.ask-row .question){background:#0e1428ba;border-color:#a8a7ff40}
.home-assistant :deep(.ask-submit:disabled){color:#d1caff;background:#a598ff2a}
.home a,.home button{color:inherit;text-decoration:none;cursor:pointer}
.home button{background:none;border:0;font:inherit}
.add svg,.entry svg,.review small svg,.next-up svg,.layout summary svg{width:18px;height:18px;flex:none}
.vista,article,.home .review{border:1px solid var(--line);border-radius:16px;background:var(--panel);overflow:hidden;min-width:0}
.vista{position:relative;padding:24px 32px 12px;min-height:186px;display:flex;flex-direction:column;justify-content:center;background:none;overflow:visible;border:0}
.home:before{content:'';position:absolute;inset:0;background:linear-gradient(165deg,#111730,#0b0f1e);z-index:-2;border-radius:22px}
.home{border-radius:22px;padding-bottom:var(--inset)!important}
.stats,.columns,.action-panel{margin:0 var(--inset)}
.vista :deep(.visual-mark){display:none}
.vista :deep(.page-heading){margin:0;padding:0;min-height:0}
.vista :deep(.page-heading-copy){display:flex;flex-direction:column-reverse;align-items:start;gap:8px}
.vista :deep(.hero-date){margin:0;font-weight:500;font-size:13px;color:#c8c5df}
.vista :deep(h1){font-size:35px;line-height:1.25}
.vista p{margin:10px 0 0;line-height:1.65;color:#e1defa;max-width:46%;text-shadow:0 1px 5px #16132b}
.vista strong{white-space:nowrap}
.vista :deep(.landscape){height:388px;border-radius:22px 22px 0 0;inset-inline:0}
.vista :deep(.planet){width:184px;top:53%}
.home .next-up{display:flex;align-items:center;gap:8px;margin-top:12px;max-width:49%;font-size:13px;color:#e6e6ff}
.next-up time{white-space:nowrap;font-weight:600;color:#beb5ff}
.next-up span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.home .next-up svg{width:15px;color:#bdb6ff}
.home .next-up:hover span{text-decoration:underline;text-underline-offset:4px}
.vista strong,.home .risk{color:#ff9caa}
.home .add{display:flex;align-items:center;gap:6px;position:absolute;right:22px;top:20px;padding:10px 15px;border-radius:10px;background:#1619348c;backdrop-filter:blur(14px);border:1px solid #ffffff6e;color:white;box-shadow:inset 0 1px #ffffff33;font-weight:650;font-size:13px}
.home .add:hover{background:#323b71}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;container-type:inline-size}
.stats button{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 6px;text-align:left;padding:12px 16px;position:relative;isolation:isolate;border-radius:16px;overflow:hidden;border:1px solid color-mix(in srgb,var(--tone) 34%,#161b36);background:radial-gradient(ellipse at 90% 50%,color-mix(in srgb,var(--tone) 18%,transparent),transparent 69%),linear-gradient(110deg,#151831ed,#141831ca);backdrop-filter:blur(15px);box-shadow:inset 0 1px #ffffff12,0 5px 20px #05061c2b}
.stats button:before{content:'';position:absolute;top:0;left:9%;width:48%;height:1px;background:linear-gradient(90deg,transparent,var(--tone),transparent)}
.metric-label{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:600;color:#f4f3ff}
.metric-label svg{color:var(--tone);width:17px;height:17px}
.stats b{grid-column:1;overflow-wrap:anywhere;font-size:30px;color:var(--tone);line-height:1.17;font-weight:700}
.stats b span{font-size:12px;margin-left:6px;color:#bfbed2;font-weight:450}
.metric-note{grid-column:1;color:#bfbed2;font-size:12px;line-height:1.45}
.dial,.mini-week{grid-area:1/2/3/3;width:clamp(49px,5.8cqi,62px);color:var(--tone)}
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
 .metric-note{font-size:11px;grid-column:1/-1}
 .metric-key{display:none}
 .dial,.mini-week{grid-area:2/2;width:46px;font-size:10px}
 .mini-week{height:32px}
 .stats b{font-size:25px}
}
.action-panel,article,.home .review{min-width:0;border:var(--edge);background:var(--glass);box-shadow:inset 0 1px #ffffff06;border-radius:14px}
.action-panel{background:linear-gradient(105deg,#232443fa,#131b32f5 70%);position:relative;z-index:2}
.extras{display:flex;align-items:center;gap:10px;margin-inline:14px;padding-block:5px;font-size:13px}
.home-assistant+.extras{border-top:1px solid #ffffff12}
.extras .brief{min-width:0;flex:1}
.extras:has(.brief[open]){flex-wrap:wrap}
.extras .brief[open]{flex-basis:100%}
.layout:only-child, .extras .sales-launch{margin-left:auto}
.sales-launch :deep(.ui-button),.layout summary{display:flex;align-items:center;gap:6px;min-height:30px;font-size:12px;color:#c9cce2;border:0;background:transparent;border-radius:7px;padding:4px 8px;cursor:pointer;white-space:nowrap}
.sales-launch :deep(.ui-button){background:#a699ff18;color:#cec5ff}
.layout{position:relative}
.layout summary{list-style:none}
.layout summary::-webkit-details-marker{display:none}
.home .layout summary svg{width:15px}
.layout summary:hover,.layout[open] summary,.sales-launch :deep(.ui-button:hover){background:#ffffff12;color:#eeeaff}
.layout-panel{position:absolute;right:0;top:36px;padding:13px;width:min(238px,75vw);border-radius:12px;background:#1e2031;border:1px solid #514e69;box-shadow:0 12px 35px #02051188;color:var(--text)}
.layout-panel>div{border-top:1px solid #ffffff14;margin-top:8px;padding-top:6px}
.setting,.layout-panel label{display:flex;align-items:center}
.layout-panel label{flex:1;gap:8px;cursor:pointer;min-height:30px}
.layout-panel input{width:15px;height:15px;accent-color:var(--accent);margin:0}
.layout-panel button{padding:6px 8px;color:var(--focus)}
.layout-panel button:hover:enabled{background:#9686ee22;border-radius:6px}
.layout-panel button:disabled{opacity:.3;cursor:default}
.columns,.stack{display:grid;align-items:start;gap:14px;min-width:0}
.columns{grid-template-columns:minmax(0,1.72fr) minmax(282px,1fr)}
.stack,.columns.single{grid-template-columns:minmax(0,1fr)}
.home article{padding:15px 18px 12px;container-type:inline-size;--section:#b7acff}
.stack:nth-child(2) article{--section:#83d9ff;background:linear-gradient(128deg,#17253e,#14192c 80%)}
.home h2,.entry,.scheduled,.note,.review{display:flex;align-items:center;gap:9px}
.home h2{font-size:16px;margin:0 0 7px;line-height:26px}
.home h2 svg{color:var(--section);width:27px;height:27px;border-radius:8px;padding:5px;background:color-mix(in srgb,currentColor 12%,transparent)}
.home h2 :is(a,button),.home .expand,.entry span{margin-left:auto;font-size:12px;font-weight:500;color:#b5bbd5}
.home h2 :is(a,button):hover,.home .expand:hover,.home a:hover b{color:var(--focus)}
.home .expand{display:block;margin:auto;padding:9px}
.home .work-plan :deep(.top){font-size:12px;padding:0 0 3px;min-height:20px}
.home .work-plan :deep(details){padding-top:8px;border-top:1px solid #ffffff12}
.home .work-plan :deep(summary){font-size:12px;color:#aeb6d0;line-height:22px}
.home .work-plan :deep(summary:hover){color:var(--focus)}
.home .work-plan :deep(p),.empty{color:#aeb6d0;line-height:1.6;font-size:13px;margin:0;padding:13px 0 16px}
.home .entry,.home .scheduled,.home .note{padding:12px 6px;margin:0 -6px;min-width:0;line-height:1.5}
.entry+.entry,.note+.note{border-top:1px solid #ffffff10}
.home :is(.note,.entry,.scheduled):hover{background:#adadff10;border-radius:8px}
.home small{display:block;font-size:12px;color:#b1b7d0}
.home b{font-weight:600;line-height:1.5;overflow-wrap:anywhere}
.entry svg{color:var(--green)}
.entry+.entry svg{color:#b9aaff}
.entry span{color:var(--focus);font-weight:650}
.scheduled{position:relative;font-size:13px}
.scheduled+.scheduled:before{content:'';position:absolute;height:calc(100% - 12px);width:1px;background:#86dfff47;left:57px;bottom:calc(50% + 6px)}
.scheduled time{flex:none;width:55px;justify-content:space-between;font-weight:600;display:flex;align-items:center;color:#a9b2d9}
.scheduled time:after{content:'';height:7px;width:7px;border-radius:50%;background:currentColor;box-shadow:0 0 0 4px #98aaff13}
.home .scheduled.next{background:linear-gradient(92deg,#4ca7ff24,transparent);border-radius:8px}
.home .next time{color:#72eaff}
.home .next time:after{box-shadow:0 0 9px 2px #5aebff9c}
.home .scheduled b,.note b,.project-title b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.note small{margin-top:3px}
.wave{display:flex;gap:2px;align-items:center;justify-content:center;flex:none;width:32px;height:32px;border-radius:9px;color:#e6b2fa;background:#d997ff16}
.wave i{width:2px;height:6px;background:currentColor;border-radius:2px}
.wave i:nth-child(2){height:13px}.wave i:nth-child(3){height:19px}.wave i:nth-child(4){height:10px}
.home .review{order:4;position:relative;isolation:isolate;background:radial-gradient(ellipse at 80% 105%,#a0759e,transparent 49%),linear-gradient(116deg,#292948,#403d74);padding:16px 20px;min-height:80px}
.home .review small{display:flex;align-items:center;margin-top:5px;color:#ddd7ff}
.home .review .dusk{position:absolute;z-index:-1;bottom:0;right:0;width:min(190px,61%);height:auto;mask-image:linear-gradient(90deg,transparent,#000 33%)}
.home .review:hover{border-color:#b29aff88}
.projects{display:grid;gap:10px;margin:13px 0 4px;grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr))}
.projects a{display:grid;grid-template-rows:1fr auto 5px auto;gap:8px;min-width:0;padding:12px;border:1px solid color-mix(in srgb,var(--tone) 20%,transparent);border-radius:11px;background:linear-gradient(120deg,color-mix(in srgb,var(--tone) 10%,#13172a),#12182a)}
.project-title,.completion,.counts{display:flex;align-items:center;gap:7px}
.project-title{--emblem-size:29px;align-self:start}
.project-title b{font-size:14px}
.completion,.counts{justify-content:space-between;flex-wrap:wrap;align-self:end}
.completion strong{color:var(--tone);font-size:15px}
.progress{height:5px;border-radius:5px;background:#ffffff15}
.progress i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,color-mix(in srgb,var(--tone) 68%,#6575dc),var(--tone))}
.home .projects a:hover{border-color:var(--tone)}
@container(max-width:509px){
 .projects{grid-template-columns:minmax(0,1fr);gap:6px}
 .projects a{grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto 5px auto;gap:6px;padding:9px 10px}
 .progress,.counts{grid-column:1/-1}
 .completion{align-self:center}
 .completion small{display:none}
}
.home article:has(.chart){--section:var(--green)}
.total{color:var(--green);font-size:13px;font-weight:550}
.chart{display:grid;gap:6px;margin:12px 0 2px;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center;font-size:12px;color:#b4bad0}
.chart>div{display:grid;gap:6px;justify-items:center;align-items:end}
.chart .track{height:54px;width:min(60%,34px);border-radius:5px;background:#ffffff0b;display:flex;align-items:end;overflow:hidden}
.track i{display:block;width:100%;border-radius:5px;background:linear-gradient(#b3a4ff,#786bd6)}
.chart .future{opacity:.56}
.chart .now{color:#84eadd;font-weight:600}
.chart .now i{background:linear-gradient(#83f5dc,#459ac9)}
@container(max-width:875px){
 .stats{gap:9px}
 .columns{grid-template-columns:minmax(0,1.55fr) minmax(245px,1fr)}
 .vista{padding-inline:22px}
 .home .add{right:15px;top:14px}
}
@container(max-width:760px){
 .stats{grid-template-columns:repeat(2,minmax(0,1fr))}
 .columns{grid-template-columns:minmax(0,1fr)}
 .vista :deep(.planet){left:69%;width:158px}
 .home .add{padding:7px 10px}
}
@container(max-width:600px){
 .stats,.columns,.action-panel{margin-inline:9px}
 .home article{padding:13px}
 .vista{padding:18px 15px 5px;align-items:flex-start;min-height:169px}
 .vista :deep(h1){font-size:26px}
 .vista :deep(.hero-date){font-size:12px}
 .vista :deep(.planet){left:77%;width:40%;max-width:155px}
 .vista :deep(.planet strong){font-size:24px}
 .vista :deep(.planet div){font-size:10px}
 .vista p,.home .next-up{max-width:55%;font-size:12px;margin:6px 0 10px;gap:4px}
 .next-up span,.next-up svg:last-child{display:none}
 .home .add{position:static;padding:6px 9px;font-size:12px}
 .extras{margin-inline:10px;gap:4px}
 .layout summary,.sales-launch :deep(.ui-button){padding-inline:5px}
 .extras :deep(.brief summary){font-size:12px;gap:4px}
 .extras :deep(.brief summary span){font-size:11px;padding:2px 4px}
}
@container(max-width:365px){
 .stats button{padding:8px}
 .extras :deep(.brief summary svg:first-child),.layout summary svg{display:none}
 .extras :deep(.brief summary span){display:none}
 .layout summary,.sales-launch :deep(.ui-button){padding-inline:4px}
}
.home.background :deep(*),.home.background .next time:after{animation-play-state:paused!important}
@media(prefers-reduced-motion:no-preference){
 .home .next time:after{animation:beacon 2.8s ease-in-out infinite}
 .chart i,.progress i{animation:rise .65s ease-out;transform-origin:bottom}
 .progress i{animation-name:fill-bar;transform-origin:left}
 .stats button,.projects a,.review{transition:transform .2s,border-color .2s,box-shadow .2s}
}
@media(hover:hover) and (prefers-reduced-motion:no-preference){
 .stats button:hover,.projects a:hover{transform:translateY(-2px)}
}
@keyframes beacon{0%,100%{box-shadow:0 0 7px 2px #5aebff80,0 0 0 0 #62e9ff61}70%{box-shadow:0 0 13px 3px #5aebffbd,0 0 0 7px #62e9ff00}}
@keyframes rise{from{transform:scaleY(.05)}}
@keyframes fill-bar{from{transform:scaleX(0)}}
</style>
