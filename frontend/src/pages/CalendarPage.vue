<script setup lang="ts">
import AgendaRows from '../components/AgendaRows.vue'
import PagedRows from '../components/PagedRows.vue'
import TaskLink from '../components/TaskLink.vue'
import WorkspaceHeader from '../components/WorkspaceHeader.vue'
import {computed,nextTick,ref,watch} from 'vue'
import {RouterLink,useRoute,useRouter} from 'vue-router'
import {useWorkspace} from '../stores/workspace'
import {validDay,monthDays,monthLabel,shiftMonth,shiftDay,shortDay,parseDay} from '../composables/dates'
import type {Task} from '../api/types'
import { taskViewFields } from '../composables/task-views'
import { taskOnCalendarDay } from '../composables/task-scope'
import { calendarInterval,placeCalendarIntervals,calendarRuleMatches } from '../workbench/planning/schedule-model'
import { filterEntries, resolveFilter } from '../workbench/planning/filter-model'
import UiButton from '../components/UiButton.vue'
import PeriodNavigation from '../components/PeriodNavigation.vue'
import UiSchedulePicker from '../components/UiSchedulePicker.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import AgendaTask from '../components/AgendaTask.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const current=computed(()=>store.minute.slice(0,10))
const calendarDay=(value:unknown):value is string=>validDay(value)&&value>='1900-01-01'&&value<='9999-12-31'
const selected=computed(()=>calendarDay(route.query.day)?route.query.day:current.value)
const dayFormatter=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'})
const dayLabel=(day:string)=>dayFormatter.format(parseDay(day))
const month=computed(()=>selected.value.slice(0,7))
const days=computed(()=>monthDays(month.value))
const timeline=computed(()=>route.query.mode==='timeline')
const filter=computed(()=>typeof route.query.filter==='string'?route.query.filter:
  typeof route.query.list==='string'?route.query.list?'list:'+route.query.list:'inbox':'all')
const lists=computed(()=>store.data?.lists??[])
const activeLists=computed(()=>lists.value.filter(list=>!list.archivedAt&&!list.deletedAt))
const listIndex=computed(()=>new Map(activeLists.value.map(list=>[list.id,list])))
const tone=(task:Task)=>listIndex.value.get(task.listId??'')?.color||'#a5a1b6'
const filterOptions=computed(()=>[
  ...filterEntries(store.data?.savedFilters??[],true,'all'),
  {value:'inbox',label:'收集箱'},...activeLists.value.map(list=>({value:'list:'+list.id,label:'清单 · '+list.name})),
])
const effectiveFilter=computed(()=>filterOptions.value.some(o=>o.value===filter.value)?filter.value:filterOptions.value.some(o=>o.value==='preset:'+filter.value)?'preset:'+filter.value:'all')
const attachmentIds=computed(()=>new Set((store.data?.taskAttachments??[]).map(a=>a.taskId)))
// Project once per task, rather than again for every calendar cell and comparison.
const active=computed(()=>{
  const mode=effectiveFilter.value
  const rule=mode.startsWith('list:')||mode==='inbox'?{list:mode}:resolveFilter(store.data?.savedFilters??[],mode)
  return (store.data?.tasks??[]).flatMap(task=>{
    const list=listIndex.value.get(task.listId??'')
    if(task.deletedAt!==null||task.status==='closed'||task.listId&&!list||!task.startDate&&!task.dueDate)return []
    const fields=taskViewFields(task)
    if(rule&&!calendarRuleMatches({...fields,attachments:attachmentIds.value.has(task.id)?[true]:task.attachments},rule,store.minute,list?.name))return []
    return [{task,fields}]
  })
})
function scheduleLabel(t:Task) {
  if(t.startDate&&t.dueDate&&t.startDate!==t.dueDate)return [shortDay(t.startDate,current.value),t.startTime,'至',shortDay(t.dueDate,current.value),t.dueTime].filter(Boolean).join(' ')
  if(t.startTime&&t.dueTime) return t.startTime+'–'+t.dueTime
  return t.startTime||t.dueTime||'全天'
}
const clock=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0')
const taskMap=computed(()=>{
  const monthTasks=new Map<string,Task[]>()
  for(const day of days.value){
    if(!calendarDay(day))continue
    const rows=active.value.filter(row=>taskOnCalendarDay(row.fields,day))
      .map(({task,fields})=>({task,done:fields.done,start:calendarInterval(fields,day)?.start??-1}))
    rows.sort((a,b)=>Number(a.done)-Number(b.done)||a.start-b.start||a.task.number-b.task.number)
    monthTasks.set(day,rows.map(row=>row.task))
  }
  return monthTasks
})
const entries=computed(()=>taskMap.value.get(selected.value)??[])
const allDay=computed(()=>entries.value.filter(task=>!calendarInterval(taskViewFields(task),selected.value)))
const timelineData=computed(()=>{
  const byId=new Map(entries.value.map(task=>[task.id,task])),result=placeCalendarIntervals(entries.value.map(taskViewFields),selected.value)
  return {laneCount:result.laneCount,events:result.events.map(({t,start,end,point,lane})=>({task:byId.get(t.id)!,start,end,lane,label:point?t.startTime||t.time||'':clock(start)+'–'+clock(end)}))}
})
const timelineScroll=ref<HTMLElement|null>(null)
const lanePage=ref(0),laneCapacity=ref(3)
watch(timelineScroll,(pane,_,cleanup)=>{
  if(!pane)return
  const observer=new ResizeObserver(()=>{
    laneCapacity.value=Math.max(1,Math.floor((pane.clientWidth-60)/138))
  })
  observer.observe(pane)
  cleanup(()=>observer.disconnect())
})
const lanePages=computed(()=>Math.ceil(timelineData.value.laneCount/laneCapacity.value))
const firstLane=computed(()=>lanePage.value*laneCapacity.value)
const visibleLanes=computed(()=>Math.min(laneCapacity.value,timelineData.value.laneCount-firstLane.value))
const visibleEvents=computed(()=>timelineData.value.events.filter(e=>e.lane>=firstLane.value&&e.lane<firstLane.value+visibleLanes.value))
watch(lanePages,last=>{lanePage.value=Math.min(lanePage.value,last-1)})
function locateFirst(){
  if(timelineScroll.value&&visibleEvents.value.length){
    const event=timelineScroll.value.querySelector<HTMLElement>('.timeline-event')
    if(event){
      timelineScroll.value.scrollTop=Math.max(0,event.offsetTop-30)
      event.focus({preventScroll:true})
      event.scrollIntoView({block:'nearest'})
    }
  }
}
watch([selected,timeline,effectiveFilter],async()=>{
  lanePage.value=0
  await nextTick()
  // Stable day timeline opens at 00:00 so earlier tasks remain visible.
  if(timelineScroll.value)timelineScroll.value.scrollTop=0
})
function change(changes:Record<string,string|undefined>){return router.replace({query:{...route.query,...changes}})}
function select(day:string){if(calendarDay(day))change({day})}
const dayDialog=ref<HTMLDialogElement>()
const previewDay=ref('')
const previewRows=computed(()=>taskMap.value.get(previewDay.value)??[])
async function showAgenda(day:string){
  if(!calendarDay(day)||!taskMap.value.get(day)?.length)return
  previewDay.value=day
  await nextTick()
  dayDialog.value?.showModal()
}
async function pickDay(day:string){
  if(day!==selected.value)await change({day})
  if(day===selected.value)showAgenda(day)
}
function move(offset:number){
  if(timeline.value){select(shiftDay(selected.value,offset));return}
  const next=shiftMonth(month.value,offset)
  if(!/^\d{4}-\d{2}$/.test(next))return
  const dates=monthDays(next).filter(day=>day.startsWith(next+'-'))
  const last=dates.at(-1)
  if(!last)return
  select(next+'-'+String(Math.min(Number(selected.value.slice(8)),Number(last.slice(8)))).padStart(2,'0'))
}
function hourTarget(hour:number){
  const day=hour===23?shiftDay(selected.value,1):selected.value
  return calendarDay(day)?{name:'tasks',query:{create:'1',day,startDate:selected.value,startTime:clock(hour*60),dueTime:clock((hour+1)%24*60)}}:null
}
</script>
<template>
  <section class="page">
    <WorkspaceHeader class="calendar-heading" :title="timeline?'日历时间轴':'日历月视图'" :summary="timeline?dayLabel(selected):monthLabel(month)" kind="calendar" :scene="timeline?'timeline':'calendar'">
      <div class="planner-controls">
        <PeriodNavigation :period="timeline?'day':'month'" @move="move" @reset="select(current)"/>
        <UiSchedulePicker kind="date" label="跳转日期" compact :model-value="selected" :clearable="false" @update:model-value="select"/>
      </div>
    </WorkspaceHeader>
    <div class="planner-controls planner-secondary">
      <div class="planner-tabs" role="group" aria-label="切换日历视图"><UiButton :aria-pressed="!timeline" @click="change({mode:undefined})">月视图</UiButton><UiButton :aria-pressed="timeline" @click="change({mode:'timeline'})">时间轴</UiButton></div>
      <UiSelect label="筛选器" compact :model-value="effectiveFilter" :options="filterOptions" @update:model-value="change({filter:$event==='all'?undefined:$event,list:undefined})" />
    </div>
    <div v-if="!timeline" class="month-frame"><div class="month-grid">
      <span v-for="day in ['周一','周二','周三','周四','周五','周六','周日']" :key="day" class="month-weekday">{{ day }}</span>
      <div v-for="day in days" :key="day" class="month-cell" :class="{outside:!day.startsWith(month),selectedCell:day===selected,todayCell:day===current}">
        <button v-if="calendarDay(day)" type="button" class="month-day" :aria-haspopup="taskMap.get(day)?.length?'dialog':undefined" :aria-label="dayLabel(day)+'，'+(taskMap.get(day)?.length??0)+' 项任务'" :aria-current="day===current ? 'date' : undefined" :aria-pressed="day===selected" @click="pickDay(day)"><span>{{ Number(day.slice(8)) }}</span><small>{{ taskMap.get(day)?.length||'' }}</small></button>
        <div class="month-items">
          <TaskLink v-for="task in (taskMap.get(day)??[]).slice(0,3)" :key="task.id" class="month-task" :class="{done:task.status==='done'}" :title="task.title+' · '+scheduleLabel(task)" :style="{'--task-tone':tone(task)}" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}">
            <i aria-hidden="true"></i><strong>{{ task.title }}</strong>
          </TaskLink>
          <button v-if="(taskMap.get(day)?.length??0)>3" type="button" class="month-more" aria-haspopup="dialog" :aria-label="dayLabel(day)+'，查看全部任务'" @click="showAgenda(day)">另有 {{ (taskMap.get(day)?.length??0)-3 }} 项</button>
        </div>
      </div>
    </div></div>
    <template v-else>
      <section class="content-panel all-day">
        <h3>全天 <small>{{allDay.length}}</small></h3>
        <p v-if="!allDay.length" class="muted">暂无全天任务</p>
        <PagedRows :rows="allDay" :size="4" :reset="selected+effectiveFilter" v-slot="{items}">
        <TaskLink v-for="task in items" :key="task.id" :title="task.title" class="all-day-task" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}">{{ task.title }}</TaskLink>
      </PagedRows>
      </section>
      <div class="time-tools" v-if="visibleEvents.length">
        <button type="button" @click="locateFirst">定位首项 · {{clock(visibleEvents[0].start)}}</button>
        <div v-if="lanePages>1" class="lane-controls">
          <span aria-live="polite">并排日程 {{lanePage+1}} / {{lanePages}} 组</span>
          <UiButton :disabled="!lanePage" @click="lanePage--">上一组</UiButton>
          <UiButton :disabled="lanePage+1>=lanePages" @click="lanePage++">下一组</UiButton>
        </div>
      </div>
      <div ref="timelineScroll" class="timeline-scroll" aria-label="当天 24 小时时间轴">
        <div class="timeline-grid">
          <div v-for="(_,hour) in 24" :key="hour" class="timeline-hour" :style="{top:(hour/24*100)+'%'}">
            <RouterLink v-if="hourTarget(hour)" class="timeline-slot" :aria-label="'在 '+clock(hour*60)+' 新建任务'" :to="hourTarget(hour)!">{{ clock(hour*60) }}</RouterLink>
            <span v-else class="timeline-slot">{{ clock(hour*60) }}</span>
          </div>
          <div class="timeline-events">
            <TaskLink v-for="event in visibleEvents" :key="event.task.id" class="timeline-event" :class="{done:event.task.status==='done'}"
              :title="event.task.title+' · '+event.label" :aria-label="event.task.title+'，'+event.label"
              :style="{'--task-tone':tone(event.task),top:(event.start/1440*100)+'%',height:((event.end-event.start)/1440*100)+'%',left:((event.lane-firstLane)/visibleLanes*100)+'%',width:'calc('+(100/visibleLanes)+'% - 3px)'}"
              :to="{name:'tasks',query:{q:'#'+event.task.number,edit:'1'}}"><strong>{{ event.task.title }}</strong><small>{{ event.label }}</small></TaskLink>
          </div>
        </div>
      </div>
    </template>
    <section class="content-panel planner-agenda" :aria-label="dayLabel(selected)+'任务'">
      <div class="section-heading"><div><h2>{{ dayLabel(selected) }}</h2><span class="muted">{{ entries.length }} 项任务</span></div><RouterLink class="ui-button" :to="{name:'tasks',query:{create:'1',day:selected}}">＋ 新建任务</RouterLink></div>
      <EmptyState v-if="!entries.length" title="这个日期没有符合筛选的任务。" />
      <AgendaRows :rows="entries" :key="selected+effectiveFilter" v-slot="{items}">
        <AgendaTask v-for="task in items" :key="task.id" :task="task">
          {{ scheduleLabel(task) }}
        </AgendaTask>
      </AgendaRows>
    </section>
    <dialog v-if="previewDay" ref="dayDialog" class="classic-dialog day-dialog" aria-labelledby="agenda-title" @close="previewDay=''">
      <header>
        <div><h2 id="agenda-title">{{ previewDay.slice(0,4) }}年{{ dayLabel(previewDay) }}</h2><span class="muted">{{ previewRows.length }} 项任务</span></div>
        <button type="button" autofocus class="ui-button" @click="dayDialog?.close()">关闭</button>
      </header>
      <div class="day-scroll">
        <EmptyState v-if="!previewRows.length" title="当天没有符合筛选的任务。" />
        <AgendaRows :rows="previewRows" flat v-slot="{items}">
          <AgendaTask v-for="task in items" :key="task.id" :task="task">{{ scheduleLabel(task) }}</AgendaTask>
        </AgendaRows>
      </div>
    </dialog>
  </section>
</template>
<style scoped>
.planner-controls,.planner-tabs{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.planner-secondary{margin-bottom:12px}.planner-controls :deep(.picker-trigger){height:38px;font-size:13px}
.planner-tabs{padding:3px;gap:2px;border-radius:9px;background:var(--surface-raised)}
.planner-tabs .ui-button{min-height:32px;border-color:transparent;background:transparent;padding:0 10px;color:var(--muted)}
.planner-tabs .ui-button[aria-pressed=true]{color:var(--focus);background:var(--surface);border-color:var(--line)}
.planner-tabs .ui-button[aria-pressed=false]:hover{background:var(--control-selected);color:var(--text)}
.month-frame{overflow:auto;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.month-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}.month-weekday{text-align:center;padding:7px 4px;color:var(--muted);font-size:12px;border-bottom:1px solid var(--line)}.month-cell{min-width:0;min-height:112px;padding:4px;border:1px solid var(--line);border-top:0;border-left:0}.month-cell.outside{opacity:.58}.month-cell.selectedCell{background:#302747}.month-cell.todayCell .month-day{color:var(--accent)}.month-day,.month-more{border:0;color:inherit;background:none;font:inherit;text-align:left;padding:2px 5px}.month-day{display:flex;justify-content:space-between;width:100%;font-size:13px}.month-day small{color:var(--muted)}.month-items{display:grid;gap:3px}.month-task{display:flex;gap:5px;align-items:center;min-width:0;color:inherit;padding:2px 4px;border-radius:4px;background:#242230;font-size:11px}.month-task strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.month-task i{width:5px;height:5px;flex:none;border-radius:50%;background:var(--task-tone)}.month-task.done{opacity:.68}.month-more{font-size:12px;font-weight:600;color:var(--accent);min-height:26px;border-radius:5px;cursor:pointer}.planner-agenda{margin-top:12px}
.month-day[aria-haspopup]:hover,.month-more:is(:hover,:focus-visible){background:var(--active);color:var(--focus)}
.month-more:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
.day-dialog[open]{display:grid;grid-template-rows:auto minmax(0,1fr);width:min(660px,calc(100vw - 24px));max-height:min(760px,88dvh);padding:0;overflow:hidden}
.day-dialog header{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--line)}
.day-dialog h2{margin:0 0 3px;font-size:16px}
.day-dialog .muted{font-size:12px}
.day-scroll{min-width:0;overflow:auto;overscroll-behavior:contain;padding:6px 10px}
.day-scroll :deep(.agenda-task strong){display:block;overflow:visible;overflow-wrap:anywhere}
.day-scroll :deep(:is(.rows-start,.rows-end)){padding:8px}
.day-scroll :deep(.agenda-task:first-child){border-top:0}
.month-items { grid-template-columns:minmax(0,1fr); }
@media(max-width:640px) {
  .month-day { flex-wrap:wrap; padding-inline:1px; }
  .month-more { overflow-wrap:anywhere; padding-inline:1px; }
}
.all-day { display:grid; gap:4px; }
.all-day h3{margin:0 0 5px;font-size:14px}
.all-day small{color:var(--muted);margin-left:6px}
.all-day {grid-template-columns:minmax(0,1fr)}
.all-day-task {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:6px;padding:6px;font-size:13px;color:var(--text)}
.all-day-task:is(:hover,:focus-visible){color:var(--focus);background:var(--active)}
.time-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;color:var(--muted);font-size:12px}
.lane-controls{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.lane-controls span{font-variant-numeric:tabular-nums}
.time-tools>button{background:none;color:var(--accent);border:0;padding:6px 0;cursor:pointer}
.time-tools .ui-button{font-size:12px;min-height:32px;padding:4px 8px}
.planner-agenda :deep(.rows-start){margin:10px 0 6px}
.planner-agenda :deep(.rows-end){margin-bottom:8px}
.timeline-scroll { max-height:min(65dvh,650px); overflow:auto; border:1px solid var(--line); border-radius:11px; background:var(--surface); }
.timeline-grid { height:1380px; position:relative;  margin:8px 6px 22px; }
.timeline-hour { position:absolute; left:0; right:0; border-top:1px solid var(--line); }
.timeline-slot { display:inline-block; font:11px ui-monospace,monospace; color:var(--muted); padding:5px 4px; }
a.timeline-slot:hover { color:var(--accent); }
.timeline-events { position:absolute; inset:0 0 0 48px; pointer-events:none; }
.timeline-event { position:absolute; min-height:20px; overflow:hidden; display:flex; flex-direction:column; align-items:flex-start; padding:1px 5px; border:1px solid var(--line); border-left:3px solid var(--accent); border-radius:5px; background:#362a49; color:#f2eaff; pointer-events:auto; }
.timeline-event:hover,.timeline-event:focus-visible { background:#514064; z-index:2; }
.timeline-event strong,.timeline-event small { max-width:100%; flex-shrink:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11px; }
.timeline-event small { font-size:10px; color:#cfc0e8; }
.timeline-event.done { opacity:.72; }
@container (max-width:480px) {
  .calendar-heading.workspace-banner{grid-template-columns:minmax(0,max-content) minmax(0,1fr)}
  .calendar-heading :deep(.workspace-scene){grid-row:1/2}
  .calendar-heading.workspace-banner :deep(.page-heading-actions){grid-column:1/-1;width:100%}
}
@media(max-width:640px) {
  .planner-controls{display:grid;width:100%;grid-template-columns:auto minmax(0,1fr);gap:8px}
  .planner-controls :deep(.ui-button){padding-inline:8px}
  .planner-secondary{margin-bottom:0}
  .planner-controls :deep(.picker-trigger){padding-inline:8px;gap:4px}
  .month-cell{min-height:48px;padding:0}
  .month-weekday{font-size:11px}
  .month-cell:nth-child(7n){border-right:0}
  .month-day{display:grid;justify-items:center;justify-content:center;align-content:start;gap:2px;height:100%;min-height:48px;padding-block:6px;line-height:17px;font-variant-numeric:tabular-nums}
  .month-day small:not(:empty){font-size:10px;line-height:15px;border-radius:6px;min-width:19px;padding-inline:4px;color:#d9cfff;background:#332c49}
  .selectedCell .month-day{box-shadow:inset 0 0 0 1px var(--accent)}
  .selectedCell .month-day small:not(:empty){background:var(--accent);color:var(--ink)}
  .month-day:focus-visible{outline-offset:-2px}
  .month-items{display:none}
  .planner-agenda{margin-top:0}
}
.month-cell{font-variant-numeric:tabular-nums}
.month-weekday,.month-cell.outside{background:var(--surface-subtle)}
.month-cell.todayCell .month-day{font-weight:750;color:var(--focus)}
.month-cell.selectedCell{box-shadow:inset 0 2px var(--accent)}
.month-cell:not(.selectedCell):hover,.month-task:focus-visible,.month-task:hover{background:var(--surface-raised)}
.month-task:focus-visible{outline-offset:-2px}
</style>
