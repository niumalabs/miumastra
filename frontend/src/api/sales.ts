import type {RunnerEngine} from './fieldwork'
import {requestWorkspaceJson} from './transport'

export type SalesKind='log'|'profile'|'promise'|'assignment'|'poc'|'bid'|'retro'
export type Data=Record<string,string>
export type SourceKind='task'|'project'|'message'|'meeting'|'attachment'|'progress'
export interface Hit {
  id:string; kind:SourceKind; title:string; date:string; excerpt:string; numbers:number[]
  fingerprint:string; location:string; position?:number; unlinked?:boolean; group?:string; page?:number
}
export type Reference=Pick<Hit,'kind'|'id'|'position'|'fingerprint'> & {
  title?:string; date?:string; location?:string; quote:string; stale?:boolean;unlinked?:boolean;group?:string;page?:number
}
export type Execution='queued'|'running'|'syncing'|'returning'|'idle'|'remote'|'unfiled'|'offline'|'limit'|'invalidFiles'|'failed'|'interrupted'
export type DeliveryFile={name:string;size:number;digest:string}
export type RunnerDelivery={files?:DeliveryFile[];run?:{engine:RunnerEngine;turns:number;toolCalls:number;elapsedMs:number}}
export interface SalesItem extends RunnerDelivery {
  execution?:Execution
  id:string; code:string; kind:SalesKind; type:string; title:string; projectId:string; taskId:string
  revision:number; version:string; taskNumber:number|null; taskLost:boolean;deletedTaskNumber?:number;trashed?:boolean
  phase:string; label:string; data:Data; attention:string; createdAt:number; updatedAt:number
  refs:Reference[]; receipt?:Reference; delivery?:string; deliveryVersion?:number; review?:string; lastNote?:string
  upstream?:{code:string;changed:boolean}
  basis?:{id?:string;title?:string;version?:string;changed:boolean;missing?:boolean};linkedPromise?:{title:string;due:string;atRisk:boolean};replacedBy?:string;archived:boolean;issues?:string[]
}
type Note={id:string;title:string;date:string;detail:string;next?:string}
export type BriefSection='latest'|'progress'|'next'|'materials'|'promises'
export type Brief={
  totals?:Record<BriefSection,number>
  project:{id:string;name:string;summary:string;owner:string}
  today:string; profile:Data; changes:Note[]; needs:Note[];decisions:Note[];risks:Note[]
  promises:{id:string;title:string;owner:string;party:string;due:string;check:string;phase:string;changed:boolean}[]
  next:{number:number;title:string;due:string;status:string}[];questions:string[];latest:Hit[];progress:Hit[];materials:Hit[];promiseCount:number
}
export type SalesView={summary:Brief;items:SalesItem[]}
export type HistoryLine=RunnerDelivery & {deliveryVersion?:number;action:string;phase:string;actor:string;note:string;at:number;revision:number;version:string;due?:string;receipt?:Reference;snapshot?:{title:string;data:Data}}
export type SalesFocus={today:string;total:number;items:{id:string;projectId:string;projectName:string;reason:string;title:string;kind:SalesKind;date:string;priority:number}[]}
export type WeeklyChange={start:string;end:string;last:string;previousRevision:number;asOf:string;sections:{key:string;title:string;lines:string[];origins:{token:string;kind:string;revision:number;id?:string;projectId?:string}[]}[]}
export type Page<T>={items:T[];page:number;total:number;pages:number}
export type Doc={id:string;name:string;projectId:string;taskId:string;number:number;size:number;digest:string;count:number;supported:boolean}
export type Part={text:string;location:string;position?:number}
export type Clause={key:string;clause:string;level:string;origin:string;position:number;imported:boolean}
export const docKey=(d:Doc)=>({id:d.id,digest:d.digest,projectId:d.projectId})
export const revision=(item?:SalesItem)=>item?{id:item.id,expectedRevision:item.revision,expectedVersion:item.version}:{}
export const cleanRef=(r:Reference)=>({kind:r.kind,id:r.id,position:r.position,fingerprint:r.fingerprint,quote:r.quote})
export const reference=(hit:Hit,quote=hit.excerpt)=>({...hit,quote} as Reference)
const post=<T>(op:string,body:object={},signal?:AbortSignal)=>requestWorkspaceJson<T>('/api/sales/'+op,body,{signal})
export const salesApi={
  briefPage:<K extends BriefSection>(projectId:string,section:K,page:number,signal:AbortSignal)=>
    post<Page<Brief[K][number]>>('brief-page',{projectId,section,page},signal),
  view:(projectId:string,signal?:AbortSignal)=>post<SalesView>('workspace',{projectId},signal),
  focus:(signal?:AbortSignal)=>post<SalesFocus>('focus',{},signal),
  suggest:(text:string,projectId:string)=>post<{projectId:string;taskId:string;reason:string}>('suggest',{text,projectId}),
  weekly:(date:string,projectId:string,signal?:AbortSignal)=>post<WeeklyChange>('weekly',{date,projectId},signal),
  history:(id:string)=>post<{items:HistoryLine[]}>('history',{id}),
  purge:(item:SalesItem)=>post<{id:string}>('purge',{...revision(item),confirmed:true}),
  write:(body:object)=>post<{record:SalesItem;replayed:boolean}>('write',body),
  sources:(body:object,signal?:AbortSignal)=>post<Page<Hit>>('sources',body,signal),
  match:(projectId:string,text:string)=>post<{projectId:string;title:string;id:string;version:string;code:string}>('match-receipt',{projectId,text}),
  documents:(projectId:string)=>post<Doc[]>('documents/list',{projectId}),
  read:(doc:Doc,q:string,page:number)=>post<Page<Part>>('documents/read',{...docKey(doc),q,page}),
  index:(doc:Doc,parts:Part[],signal?:AbortSignal)=>post<{count:number}>('documents/index',{...docKey(doc),parts},signal),
  remove:(doc:Doc)=>post<{count:number}>('documents/remove',docKey(doc)),
  clauses:(doc:Doc,q:string,page:number)=>post<Page<Clause>>('documents/clauses',{...docKey(doc),q,page}),
  import:(doc:Doc,q:string,page:number,keys:string[])=>post<{ids:string[]}>('documents/import',{...docKey(doc),q,page,keys,requestId:crypto.randomUUID()}),
}
