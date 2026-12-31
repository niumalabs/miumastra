import {taskCommands,type TaskRef,type AttachmentEdit,type TaskCommand,type OrganizerSource} from '../src/api/task-commands.ts'
import { activityMessage } from '../src/workbench/core/task-activity-model.ts'
import type { CatalogEntry, LegacyLayout, Task, TaskInput, TaskStep } from '../src/api/types'

type Origin = {taskId:string;hearingRecordId:string;hearingRecordTitle:string}
type File = {id:string;name:string;type:string;size:number}
type Activity = {taskId:string;kind:string;detail?:string;whenAt:number}
type ClassicSnapshot = {
  lists:CatalogEntry[]
  projects:(Omit<CatalogEntry,'aliases'>&{aliases?:string[]|string})[]
  tasks:Task[]
  taskOrigins?:Origin[]
  taskAttachments?:(File&{taskId:string})[]
  taskActivities?:Activity[]
}
/** Lossless view adapter for the classic task editor and navigation. It
 * never persists data or changes task identity, revision or business state. */
export function projectClassicWorkspace(snapshot:ClassicSnapshot,colors:readonly string[],priorities:readonly string[]) {
  const refs=new Map<string,Origin>()
  for(const row of snapshot.taskOrigins??[])if(!refs.has(row.taskId))refs.set(row.taskId,row)
  const attachments=new Map<string,File[]>()
  for(const {taskId,...file} of snapshot.taskAttachments??[]) {
    const items=attachments.get(taskId)??[];items.push(file);attachments.set(taskId,items)
  }
  const activities=new Map<string,{when:number;message:string}[]>()
  for(const row of snapshot.taskActivities??[]) {
    const items=activities.get(row.taskId)??[]
    items.push({when:row.whenAt,message:activityMessage(row)})
    activities.set(row.taskId,items)
  }
  return {
    lists:snapshot.lists.map((row,index)=>({...row,color:row.color??colors[index%colors.length]})),
    projects:snapshot.projects.map(row=>({...row,aliases:Array.isArray(row.aliases)?row.aliases.join('，'):row.aliases??''})),
    tasks:snapshot.tasks.map(row=>{
      const origin=refs.get(row.id)
      return {id:row.id,number:row.number,sqliteRevision:row.revision,title:row.title,notes:row.notes??'',list:row.listId??'',
        projectId:row.projectId??'',priority:priorities.includes(row.priority)?row.priority:'none',date:row.dueDate??'',
        time:row.dueTime??'',startDate:row.startDate??'',startTime:row.startTime??'',done:row.status==='done',
        stage:['todo','doing','waiting'].includes(row.status)?row.status:'todo',
        closedAt:row.status==='closed'?row.closedAt||1:undefined,completedDate:row.completedDate??'',created:row.createdAt,
        tags:row.tags??'',milestone:Boolean(row.milestone),repeat:row.repeat??'none',repeatAnchor:row.repeatAnchor,
        reminders:row.reminders??[],steps:row.steps??[],attachments:attachments.get(row.id)??[],activity:activities.get(row.id)??[],sample:false,
        hearingRecordId:origin?.hearingRecordId,hearingRecordTitle:origin?.hearingRecordTitle}
    })
  }
}

/** The imported layout uses canonical names; local UI choices still win. */
export function classicLegacyPreferences(layout:LegacyLayout|null|undefined) {
  return {
    ...(typeof layout?.workspaceName==='string'?{name:layout.workspaceName}:{}),
    ...(typeof layout?.showStats==='boolean'?{showMetrics:layout.showStats}:{}),
    ...(typeof layout?.showSidebar==='boolean'?{showSidebar:layout.showSidebar}:{}),
    ...(layout?.sort?{sort:layout.sort}:{})
  }
}

/** Explicit compatibility boundary: undefined classification means automatic
 * assignment, null means a deliberate empty project/list. Never collapse them. */
export interface ClassicTaskDraft {
  id:string
  sqliteRevision?:number
  title:string
  notes?:string
  list?:string
  projectId?:string
  priority?:string
  startDate?:string
  startTime?:string
  date?:string
  time?:string
  stage?:string
  milestone?:boolean
  tags?:string
  steps?: (Omit<TaskStep,'id'>&{id?:string})[]
  repeat?:string
  reminders?: {id:string;kind:string;at:string}[]
  hearingRecordId?:string
  organizerSource?:OrganizerSource
}
type DraftOptions={automaticList?:boolean;automaticProject?:boolean;makeId:()=>string}

export function classicTaskRef(task:{id:string;sqliteRevision:number}):TaskRef {
  return {id:task.id,revision:task.sqliteRevision}
}

export function classicTaskInput(row:ClassicTaskDraft,options:DraftOptions):TaskInput {
  return {
    title:row.title,notes:row.notes??'',priority:row.priority??'none',
    ...(!options.automaticList?{listId:row.list||null}:{}),
    ...(!options.automaticProject?{projectId:row.projectId||null}:{}),
    startDate:row.startDate||null,startTime:row.startTime||null,dueDate:row.date||null,dueTime:row.time||null,
    status:row.stage==='doing'||row.stage==='waiting'?row.stage:'todo',
    milestone:Boolean(row.milestone),tags:row.tags??'',
    steps:(row.steps??[]).map(step=>({id:step.id||options.makeId(),title:step.title,done:Boolean(step.done),alert:step.alert??''})),
    repeat:row.repeat??'none',reminders:row.reminders??[]
  }
}

export function classicTaskSave(row:ClassicTaskDraft,draft:TaskInput,existing:boolean,edit?:AttachmentEdit):TaskCommand {
  if(existing) {
    if(!Number.isSafeInteger(row.sqliteRevision)||!row.sqliteRevision||row.sqliteRevision<1)throw Error('任务版本缺失，请重新打开详情')
    return taskCommands.update({id:row.id,revision:row.sqliteRevision},draft,edit)
  }
  if(row.hearingRecordId)return taskCommands.create(draft,{kind:'meeting',id:row.hearingRecordId},edit)
  if(row.organizerSource)return taskCommands.create(draft,{kind:'organizer',source:row.organizerSource,requestKey:row.id},edit)
  return taskCommands.create(draft,{kind:'workspace',id:row.id},edit)
}
