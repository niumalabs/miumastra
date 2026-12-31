import type { TaskAction, TaskInput, TaskStatus } from './types'

/** A command is only a typed transport envelope. The service owns identity,
 * task state, history, recurrence, assignment and revision conflict decisions. */
export type TaskRef = {id:string;revision:number}
export type BoardStatus = Exclude<TaskStatus,'closed'>
export type AttachmentEdit = {keep:string[];add:string[]}
export type TaskCommand = {path:string;body:object}
export type OrganizerSource = {kind:'ideas'|'templates';id:string;expectedRevision:number}
type CreateSource =
  | {kind:'meeting';id:string}
  | {kind:'message';id:string;expectedRevision:string}
  | {kind:'organizer';source:OrganizerSource;requestKey:string}
  | {kind:'workspace';id?:string}

const envelope=(path:string,body:object):TaskCommand=>({path:'/api/'+path,body})
const refFields=(task:TaskRef)=>({id:task.id,expectedRevision:task.revision})
const files=(edit?:AttachmentEdit)=>edit?{attachments:edit}:{}

export const taskCommands = {
  create(draft:TaskInput,source:CreateSource={kind:'workspace'},edit?:AttachmentEdit):TaskCommand {
    if(source.kind==='message')return envelope('messages/convert',{id:source.id,expectedRevision:source.expectedRevision,draft,...files(edit)})
    if(source.kind==='meeting')return envelope('meetings/task',{id:source.id,draft,...files(edit)})
    if(source.kind==='organizer')return envelope('organizer/'+source.source.kind+'/task',{
      id:source.source.id,expectedRevision:source.source.expectedRevision,requestKey:source.requestKey,draft,...files(edit)})
    return envelope('tasks/create',{...draft,...(source.id?{id:source.id}:{}),...files(edit)})
  },
  update(task:TaskRef,patch:TaskInput,edit?:AttachmentEdit):TaskCommand {
    return envelope('tasks/update',{...refFields(task),patch,...files(edit)})
  },
  transition(task:TaskRef,action:TaskAction,result?:string):TaskCommand {
    return envelope('tasks/transition',{...refFields(task),action,...(result===undefined?{}:{result})})
  },
  progress(task:TaskRef,text:string):TaskCommand {
    return envelope('tasks/progress',{...refFields(task),text})
  },
  checklist(task:TaskRef,stepId:string,done:boolean):TaskCommand {
    return envelope('tasks/checklist',{...refFields(task),stepId,done})
  },
  boardCreate(draft:Pick<TaskInput,'title'|'status'|'projectId'|'listId'>):TaskCommand {
    return envelope('board/tasks',draft)
  },
  boardMove(task:TaskRef,status:BoardStatus):TaskCommand {
    return envelope('board/stage',{...refFields(task),status})
  }
}
