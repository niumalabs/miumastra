import {requestWorkspaceJson as post} from './transport'
import type {Task} from './types'
export const types={task:'任务',meeting:'听记',message:'消息',attachment:'附件',progress:'进展',project:'项目',log:'工作记录',promise:'客户承诺'}
export type Source={text:string;kind:keyof typeof types;id:string;revision?:number|string;date:string;title:string;excerpt:string;names:string;mention:boolean;numbers:number[];taskId?:string;group?:string;page?:number;projectId?:string;position?:number;location?:string}
export type Result={items:Source[];total:number;pages:number;today:string}
export type Answer={text:string;ref:string;evidence:string;task:string}
export const assistant={
 search:(params:object,signal?:AbortSignal)=>post<Result>('/api/assistant/search',params,{signal}),
 target:(signal?:AbortSignal)=>post<{target?:string;host:string;label:string}>('/api/tasks/brief-target',{},{signal}),
 ask:(params:object,signal:AbortSignal)=>post<Answer[]>('/api/assistant/ask',params,{signal}),
 apply:(params:object)=>post<{task:Task}>('/api/assistant/apply',{...params,confirmed:true})
}
