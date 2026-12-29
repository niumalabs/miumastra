import { requestWorkspaceJson } from './transport'
import type {SalesItem} from './sales'

export type Row={id:string;version:string;updatedAt:number}
export type Client=Row & {name:string;industry:string;contacts:string;decisions:string}
export type Deal=Row & {clientId:string;projectId:string;stage:string;amount:string;next:string;due:string;competitors:string}
export type Card=Row & {title:string;category:string;body:string;expiry:string;tags:string}
export type Channel=Row & {name:string;mode:string;agent:string}
export type Role=Row & {name:string;instruction:string;routeVersion:string;defaultChannel:string}
export type Choices={channels:Channel[];roles:Role[];target:string}
export type Entry={page?:number;group?:string;id:string;date:string;kind:string;title:string;label:string}
export type Pipeline={projectId:string;name:string;health:string;latest:string;count:number;late:number;deal?:Deal;timeline:Entry[]}
export type Suggestion={priority:number;tag:string;reason:string;project:string;projectId:string;entry:string;number:number;title:string}
export type Digest={today:string;evening:boolean;waiting:number;pending:string[];done:string[];suggestions:Suggestion[]}
export type Desk=Digest & Omit<Choices,'target'> & {clients:Client[];pipeline:Pipeline[];assignments:SalesItem[];cards:Card[];expired:number;recommended:Card[];reports:(Row & Pick<Report,'title'|'period'|'audience'|'periodKey'|'audienceKey'|'projectId'>)[];reusable:{id:string;title:string;body:string}[]}
export type Report={periodKey?:string;audienceKey?:string;projectId?:string;title:string;body:string;period:string;audience:string;sources:{id:string;date:string;projectId:string;title:string;kind:string;version:string}[]}
export const field=<T>(op:string,data:object={})=>requestWorkspaceJson<T>('/api/fieldwork/'+op,data)
export const choices=()=>field<Choices>('options')
export const edit=(kind:string,data:object,r?:Row,archive=false)=>field<Row>('edit',{kind,data,id:r?.id,expectedVersion:r?.version,requestId:crypto.randomUUID(),archive})
export const options=(values:Record<string,string>)=>Object.entries(values).map(([value,label])=>({value,label}))
export const errorMessage=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重试'
export const projectLink=(project:string,entry='',section='brief')=>({name:'projects',query:{project,section:entry&&section==='brief'?'follow':section,entry:entry||undefined}})
