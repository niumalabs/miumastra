import type {Data,SalesKind,SalesItem} from '../../api/sales'
import {today} from '../../stores/workspace'

export const labels={log:'工作记录',promise:'客户承诺',assignment:'协作委派',profile:'项目档案',poc:'POC 验证',bid:'投标条款',retro:'项目复盘'}
export const sections={overview:'概况',brief:'拜访简报',follow:'跟进与协作',technical:'验证与投标',documents:'资料库',profile:'档案与复盘'}
export type Section=keyof typeof sections
export function sectionFor(k:SalesKind):Section {
  return k==='bid'||k==='poc'?'technical':k==='profile'||k==='retro'?'profile':'follow'
}
export type Field={key:string;label:string;max?:number;wide?:boolean;required?:boolean;options?:{value:string;label:string}[];date?:boolean;placeholder?:string}
const option=(key:string,label:string,choices:Data):Field=>({key,label,required:true,options:Object.entries(choices).map(([value,label])=>({value,label}))})
const date=(key='due',label='截止日期',required=false):Field=>({key,label,date:true,required})
const line=(key:string,label:string,max:number,required=false,placeholder=''):Field=>({key,label,max,required,placeholder})
const area=(key:string,label:string,max=1800,required=false,placeholder=''):Field=>({...line(key,label,max,required,placeholder),wide:true})
export const fields:Record<SalesKind,Field[]>={
  log:[option('topic','记录类型',{progress:'进展',need:'需求',decision:'共识',risk:'风险',help:'需支持',plan:'计划',delay:'延期',result:'成果'}),
    date('when','发生日期',true),{key:'activity',label:'汇报统计',options:[{value:'',label:'普通记录'},{value:'visit',label:'客户拜访'},{value:'solution',label:'方案交流'},{value:'result',label:'交付成果'}]},line('speaker','陈述人',120),date('due','计划日期'),area('detail','补充说明',3000),area('reason','原因与影响',1000),area('next','下一步',1000)],
  promise:[option('party','责任方',{ours:'我方',theirs:'客户方'}),line('owner','负责人',120,true),date('due','承诺日期',true),date('check','复查日期'),
    area('detail','交付与验收标准',1800,false,'交付什么，谁来验收，怎样算完成')],
  assignment:[option('target','协作对象',{person:'同事',agent:'数字员工'}),line('owner','接手人',120,true),date('due','交付期限',true),
    area('output','交付要求',2000,true,'希望得到什么结果，怎样核对'),area('instruction','说明与边界',2500,false,'允许使用哪些资料，哪些内容需要本人确认')],
  profile:[area('background','客户背景',3000),area('contacts','关键人和决策分工',1500),area('direction','技术方向',2000),
    area('competition','竞争情况',1500),area('decisions','决策过程',3000)],
  poc:[line('owner','负责人',120),date(),area('goal','验证目标',1800,true),area('environment','环境与配置',1500),line('version','产品或模型版本',300),
    line('inputs','输入与数据集',1500),line('metric','指标与单位',1000,true),line('target','目标值',1200,true),area('actual','实测值与过程',2000),
    area('evidence','原始记录与证据',2000,false,'测试报告版本、页码、日志编号或附件出处')],
  bid:[option('level','条款类型',{mandatory:'实质性 / 重点',scored:'评分项',general:'一般条款'}),line('origin','出处',400,true),
    area('clause','条款原文',5000,true),option('deviation','偏离情况',{unanswered:'未应答',none:'无偏离',positive:'正偏离',negative:'负偏离',uncertain:'待核实'}),
    line('owner','责任人',120),area('response','应答内容',4000),area('proof','证明文件与位置',1200),date('expiry','证明有效期至'),date(),area('risk','风险与处理意见',1200)],
  retro:[option('outcome','项目结论',{won:'成交',lost:'失单',paused:'暂缓'}),date('when','复盘日期',true),
    area('reason','关键原因',2400,true),area('lesson','经验与改进',2400,true),
    area('reusable','可复用的脱敏内容',3000,false,'去除客户、人员、报价、密钥和涉密信息后再填写'),
    line('recipient','接手人',120),area('handover','交接范围与遗留事项',3000)]
}
export function recordFields(kind:SalesKind,data:Data):Field[]{
  if(kind!=='assignment')return fields[kind]
  return fields.assignment.flatMap(f=>{
    if(f.key==='owner'&&data.target==='agent'){
      return [{key:'role',label:'员工岗位'},data.channel?{key:'channel',label:'执行渠道'}:{key:'owner',label:'渠道标识'}]
    }
    return [f.key==='instruction'&&data.target==='person'?{...f,label:'补充说明'}:f]
  })
}
export function defaults(kind:SalesKind):Data{
  return Object.fromEntries(fields[kind].map(f=>[f.key,f.options?.[0]?.value??(f.key==='when'?today():'')]))
}
export function display(f:Field,value:string){return f.options?.find(o=>o.value===value)?.label||value}
export const canEdit=(r:SalesItem)=>!r.archived&&(['active','open','offered','planned','recorded','draft'].includes(r.phase)||r.kind==='assignment'&&['accepted','declined','rework'].includes(r.phase))
export const actions:Record<string,string>={
  align:'复核依据',deliver:'记录交付',confirm:'确认验收',return:'退回补充',reschedule:'改期',cancel:'取消事项',archive:'归档',restore:'恢复',
  accept:'记录接单',decline:'记录婉拒',submit:'登记成果',approve:'采纳成果',test:'提交实测',pass:'确认通过',fail:'未通过',review:'完成复核',handover:'确认交接',
}
const flow:Record<string,string[]>={
  open:['deliver','reschedule','cancel'],delivered:['confirm','return'],offered:['accept','submit','reschedule','decline','cancel'],
  accepted:['submit','reschedule','decline','cancel'],rework:['submit','reschedule','cancel'],submitted:['approve','return'],
  planned:['test'],tested:['pass','fail','return'],passed:['return'],failed:['return'],draft:['review'],reviewed:['return'],handed:['return']
}
export function available(r:SalesItem){
  if(r.archived)return ['restore']
  const options=r.kind==='retro'&&r.phase==='recorded'?['handover']:flow[r.phase]||[]
  if(r.basis?.changed&&['open','delivered'].includes(r.phase)){
    return [...(r.basis.missing?[]:['align']),...options.filter(a=>a!=='confirm'&&a!=='deliver'),'archive']
  }
  return [...options,'archive']
}
export const errorText=(e:unknown)=>e instanceof Error?e.message:'未能完成操作，请重试。'
export function timeLabel(ms:number){
  return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(ms)
}
export async function copy(text:string){
  try{await navigator.clipboard.writeText(text);return '已复制'}
  catch{return '无法自动复制，请选中文字手动复制。'}
}
