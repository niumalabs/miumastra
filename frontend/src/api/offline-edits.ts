import {equal,conflictsWith} from '../../../dist/private-edits.js'
import type {Task,Workspace} from './types'
import type {TaskCommand} from './task-commands'

type Body={id?:string;expectedRevision?:number;patch?:Partial<Task>;stepId?:string;done?:boolean;status?:Task['status'];action?:string;text?:string;title?:string}
export type Edit={id:string;taskId:string;path:string;body:Body;base?:Task;time:number;problem?:string;attempt?:Body}
export type Copy={scope:string;data:Workspace;edits:Edit[];locked?:boolean}
const get=(task:Task,key:string)=>task[key as keyof Task]
const create=(path:string)=>path==='/api/tasks/create'||path==='/api/board/tasks'

export function prepare(data:Workspace,command:TaskCommand):Edit{
  const {path}=command,body:Body=JSON.parse(JSON.stringify(command.body))
  const base=create(path)?undefined:data.tasks.find(task=>task.id===body.id)
  if(!create(path)&&(!base||base.revision!==body.expectedRevision))throw Error('任务已更新，请刷新后重试。')
  if(body.patch&&base){
    const delta=Object.entries(body.patch).filter(([key,value])=>!equal(get(base,key),value))
    body.patch=Object.fromEntries(delta)
  }
  return {id:crypto.randomUUID(),taskId:base?.id??'draft-'+crypto.randomUUID(),path,body,base,time:Date.now()}
}

export function project(copy:Copy):Workspace{
  const data=structuredClone(copy.data)
  const map=new Map(data.tasks.map(task=>[task.id,task]))
  let number=0
  for(const task of map.values())number=Math.max(number,task.number)
  for(const edit of copy.edits){
    const {taskId:id,path,body,base,time}=edit
    if(create(path)){
      map.set(id,{notes:'',status:'todo',priority:'normal',steps:[],listId:null,projectId:null,startDate:null,startTime:null,dueDate:null,dueTime:null,completedDate:null,closedAt:null,deletedAt:null,...body,title:body.title??'',createdAt:time,updatedAt:time,id,number:++number,revision:1})
      continue
    }
    const task=map.get(id)??(base&&structuredClone(base))
    if(!task)continue
    if(body.patch)Object.assign(task,body.patch)
    if(body.status)task.status=body.status
    if(body.stepId)task.steps=task.steps.map(s=>s.id===body.stepId?{...s,done:!!body.done}:s)
    if(body.action==='complete'){task.status='done';task.completedDate=new Date(time+28800000).toISOString().slice(0,10)}
    if(body.action==='close'){task.status='closed';task.closedAt=time}
    if(body.action==='reopen'){task.status='todo';task.closedAt=null;task.completedDate=null}
    if(body.action==='delete')task.deletedAt=time
    if(body.text)(data.taskActivities??=[]).push({taskId:id,kind:'progress',detail:body.text,whenAt:time})
    task.updatedAt=time
    task.revision++
    map.set(id,task)
  }
  data.tasks=Array.from(map.values()).filter(t=>!t.deletedAt)
  return data
}

const schedule=['startDate','startTime','dueDate','dueTime','reminders','repeat']
export function comparedFields(patch:Partial<Task>){
  const keys=new Set(Object.keys(patch))
  if(schedule.some(k=>keys.has(k)))for(const k of schedule)keys.add(k)
  return [...keys] as (keyof Task)[]
}
export function conflictingFields(edit:Edit,remote:Task){
  const {base,body:{patch}}=edit
  if(!base||!patch)return []
  const changed=comparedFields(patch).filter(k=>
    conflictsWith(base[k],Object.hasOwn(patch,k)?patch[k]:base[k],remote[k]))
  if(changed.some(k=>schedule.includes(k)))return [...new Set([...changed,...schedule])]
  return changed
}
// Accepting the other title should not discard a new note or a later edit.
export function keepOtherVersion(edit:Edit,remote:Task){
  const patch=edit.body.patch
  if(!patch)return
  const conflicts=conflictingFields(edit,remote)
  if(!conflicts.length)return
  const rest=Object.fromEntries(Object.entries(patch).filter(([key])=>!conflicts.includes(key)))
  return Object.keys(rest).length?rest:undefined
}

// Omitted fields stay omitted. Never turn a pending edit into a create after
// another device has removed the task. Date/time pairs form a single decision.
export function rebase(edit:Edit,remote:Task|undefined):Body|string{
  const {base,body}=edit
  if(!base)return body
  if(!remote||remote.deletedAt)return '另一端已删除该任务'
  if(remote.revision===base.revision&&equal(base,remote))return body
  const patch=body.patch
  if(patch){
    if(['closed','done'].includes(remote.status))return '另一端已结束任务'
    if(conflictingFields(edit,remote).length)return '两端修改了同一项'
  }else if(edit.path.endsWith('/progress')&&base.status===remote.status){
    // Appending progress does not replace another entry.
  }else if(edit.path.endsWith('/checklist')&&equal(base.steps,remote.steps)&&base.status===remote.status){
    // A title change can coexist with a checklist change.
  }else if(base.revision!==remote.revision||base.status!==remote.status)return '另一端已修改任务，请核对状态'
  return {...body,expectedRevision:remote.revision}
}
