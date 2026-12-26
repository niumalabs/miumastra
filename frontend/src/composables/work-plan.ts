import {computed,watch,onUnmounted} from 'vue'
import {useWorkspace} from '../stores/workspace'
import {usePreferences} from '../stores/preferences'
import {paused,overdueAt,beijing} from './task-focus'
import {taskIsOpen} from './task-views'
import type {Task} from '../api/types'

export const triggers=['已逾期','今天到期','等待反馈','长期无进展','会议待办未安排']
export const actions=['首页突出显示','站内提醒','突出显示并提醒']
export type Rule={trigger:string;action:string;days:string;project:string}
export function readRules(raw?:string):Rule[]{
 try{
   const parsed=JSON.parse(raw||'[]')
   if(Array.isArray(parsed))return parsed.filter(r=>r&&triggers.includes(r.trigger)&&actions.includes(r.action)&&
     typeof r.project==='string'&&['1','3','7','14','30'].includes(r.days)).slice(0,8)
 }catch{}
 return []
}
export function useWorkPlan(){
 const store=useWorkspace(),prefs=usePreferences()
 const rules=computed(()=>readRules(prefs.settings.workRules))
 const plan=computed(()=>{
   const data=store.data,now=store.minute,day=now.slice(0,10)
   if(!data)return []
   const archived=new Set(data.lists.filter(l=>l.archivedAt||l.deletedAt).map(l=>l.id))
   const progress=new Map<string,number>()
   for(const a of data.taskActivities||[])if(a.kind==='progress')progress.set(a.taskId,Math.max(progress.get(a.taskId)||0,a.whenAt))
   const meetings=new Set(data.taskOrigins?.map(s=>s.taskId))
   return data.tasks.filter(t=>taskIsOpen(t)&&!t.deletedAt&&!archived.has(t.listId||'')&&!paused(t,now)).map(task=>{
     const last=progress.get(task.id)||task.createdAt||task.updatedAt
     const age=last?Math.max(0,Math.round((Date.parse(day)-Date.parse(beijing(last).slice(0,10)))/86400000)):0
     const flags=[overdueAt(task,now),task.dueDate===day,task.status==='waiting',true,meetings.has(task.id)&&!task.dueDate&&!task.startDate]
     const matching=rules.value.filter(r=>(!r.project||r.project===task.projectId)&&flags[triggers.indexOf(r.trigger)]&&
       (r.trigger!==triggers[3]||age>=Number(r.days)))
     const highlight=matching.find(r=>r.action!==actions[1])
     const alert=matching.find(r=>r.action!==actions[0])
     const reason=highlight?.trigger||(flags[0]?'已逾期':flags[1]?'今日截止':task.startDate===day?'今日安排':
       task.priority==='high'?'高优先级':flags[4]?'会议待办未安排':flags[2]?'等待反馈':age>=7?'长期无进展':'')
     const score=(flags[0]?100:0)+(highlight?80:0)+(flags[1]?50:0)+(task.startDate===day?30:0)+(task.priority==='high'?20:0)+(flags[4]?15:0)+(flags[2]?10:0)+Math.min(age,9)
     return {task,age,reason,score,alert,highlight,late:flags[0]}
   }).sort((a,b)=>b.score-a.score||(a.task.dueDate||'9999').localeCompare(b.task.dueDate||'9999')||a.task.number-b.task.number)
 })
 function save(next:Rule[]){prefs.settings.workRules=JSON.stringify(next)}
 return {plan,rules,save}
}
export function useWorkAlerts(){
 const store=useWorkspace(),{plan}=useWorkPlan()
 let sent=new Set<string>(),date=''
 const key='niuma:work-alerts:v1'
 function check(){
   if(!store.online||!store.authenticated||store.busy||store.editing||document.hidden||!store.data?.backup)return
   const day=store.minute.slice(0,10)
   if(day!==date){
     date=day;sent=new Set()
     try{const state=JSON.parse(localStorage.getItem(key)||'{}');if(state.day===day&&Array.isArray(state.ids))sent=new Set(state.ids)}catch{}
   }
   const fresh=plan.value.filter(r=>r.alert&&!sent.has(r.task.id+'|'+r.alert.trigger))
   if(!fresh.length)return
   for(const r of fresh)sent.add(r.task.id+'|'+r.alert!.trigger)
   try{localStorage.setItem(key,JSON.stringify({day,ids:[...sent]}))}catch{}
   store.tell('跟进提醒 · '+fresh.length+' 项待处理，打开工作总览查看')
 }
 watch([plan,()=>store.online,()=>store.minute,()=>store.editing,()=>store.busy],check,{flush:'post'})
 document.addEventListener('visibilitychange',check)
 onUnmounted(()=>document.removeEventListener('visibilitychange',check))
}
export function timeSuggestion(rows:Task[],now:string){
 const day=now.slice(0,10)
 const minute=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3))
 const slots=rows.filter(t=>t.startDate&&t.startDate<=day&&(t.dueDate||t.startDate)>=day&&t.startTime).map(t=>{
   const start=t.startDate===day?minute(t.startTime!):0
   return [start,t.dueDate&&t.dueDate>day?1440:t.dueTime?Math.max(start+1,minute(t.dueTime)):start+30]
 })
 const label=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
 for(let n=Math.max(540,Math.ceil(minute(now.slice(11))/30)*30);n<1080;n+=30){
   if(n>=720&&n<810||slots.some(([start,end])=>start<n+30&&end>n))continue
   return label(n)+' – '+label(n+30)
 }
 return ''
}
