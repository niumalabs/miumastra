import type {InjectionKey} from 'vue'
import type {Task,TaskInput} from '../api/types'

export type TaskOperation='progress'|'complete'|'close'
export type TaskDialog =
  | {mode:'create';initial?:Partial<TaskInput>;projectId?:string;listId?:string;onCreated?:()=>void}
  | {mode:'edit';task:Task}
  | {mode:TaskOperation;task:Task}
// Cards use IDs, reports use numbers. Both resolve against the current workspace.
export type TaskTarget=string|number|TaskDialog
export const showTaskKey:InjectionKey<(target:TaskTarget)=>void> = Symbol('showTask')
