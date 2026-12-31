export type RunnerEngine=keyof typeof import('../../../database/employee-contract.mjs').runnerLabels
import { requestWorkspaceJson } from './transport'
import type {SalesItem} from './sales'

export type ReportRules={audience:string;version:string;template:string;defaultTemplate:string;customized:boolean;tokens:string[]}
export type DeliveryReceipt={date:string;state:'queued'|'sent'|'unknown'|'failed'|'cancelled';rejected:number}
export type Row={id:string;version:string;updatedAt:number}
export type Client=Row & {name:string;industry:string;contacts:string;decisions:string}
export type Deal=Row & {clientId:string;projectId:string;stage:string;amount:string;next:string;due:string;competitors:string}
export type Card=Row & {title:string;category:string;body:string;expiry:string;tags:string}
export type Channel=Row & {name:string;mode:string;agent:string;roleIds?:string[]}
export {channelInfo,runnerNames,isRunner,runnerScope,usesModel,localOrder,pendingPhase} from '../../../database/employee-contract.mjs'
export const channelsFor=(c:Choices,roleId:string)=>c.channels.filter(ch=>!ch.roleIds||ch.roleIds.includes(roleId))
export type Role=Row & {name:string;instruction:string;routeVersion:string;defaultChannel:string;modelKey:string}
export type EmployeeModel={label:string;target:string;host:string}
export type Choices={dispatch?:{enabled:boolean;ready:boolean;duration?:'session'|'persistent';roleId?:string;projectId?:string;left?:number;until?:number;nextAt?:number;status?:string;unreadable?:boolean};channels:Channel[];roles:Role[];target:string;employeeModels:(EmployeeModel & {key:string})[];employeeDefault:EmployeeModel|null;canRun:boolean;runBlockedReason?:string}
export const selectedModel=(c:Choices,key:string)=>key?c.employeeModels?.find(m=>m.key===key):c.employeeDefault
export const modelOptions=(c:Choices)=>[{value:'',label:c.employeeDefault?'跟随默认 · '+c.employeeDefault.label:'跟随默认（未配置）'},...(c.employeeModels||[]).map(m=>({value:m.key,label:m.label+' · '+m.host}))]
export type Entry={page?:number;group?:string;id:string;date:string;kind:string;title:string;label:string}
export type Pipeline={projectId:string;name:string;health:string;latest:string;count:number;late:number;deal?:Deal;timeline:Entry[]}
export type Suggestion={priority:number;tag:string;reason:string;project:string;projectId:string;entry:string;number:number;title:string}
export type Digest={today:string;evening:boolean;waiting:number;pending:string[];done:string[];suggestions:Suggestion[]}
export type Desk=Digest & Pick<Choices,'roles'|'channels'> & {clients:Client[];pipeline:Pipeline[];assignments:SalesItem[];cards:Card[];expired:number;recommended:Card[];reports:(Row & Pick<Report,'title'|'period'|'audience'|'periodKey'|'audienceKey'|'projectId'>)[];reusable:{id:string;title:string;body:string}[]}
export type Report={periodKey?:string;audienceKey?:string;projectId?:string;title:string;body:string;period:string;audience:string;sources:{id:string;date:string;projectId:string;title:string;kind:string;version:string}[]}
export const field=<T>(op:string,data:object={})=>requestWorkspaceJson<T>('/api/fieldwork/'+op,data)
export const choices=()=>field<Choices>('options')
export const edit=(kind:string,data:object,r?:Row,archive=false)=>field<Row>('edit',{kind,data,id:r?.id,expectedVersion:r?.version,requestId:crypto.randomUUID(),archive})
export const options=(values:Record<string,string>)=>Object.entries(values).map(([value,label])=>({value,label}))
export const errorMessage=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重试'
export const projectLink=(project:string,entry='',section='brief')=>({name:'projects',query:{project,section:entry&&section==='brief'?'follow':section,entry:entry||undefined}})
