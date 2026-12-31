import {usesModel} from './employee-contract.mjs';
import {validDay,jsonDigest as hashOf,beijingDay as beijing} from './workspace-values.mjs';
import {fail} from './workspace-request.mjs';

export const shiftDay=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
export function day(value,optional=false){
  if(optional&&!value)return '';
  if(!validDay(value)||value<'1900-01-01'||value>'9998-12-31')fail(400,'请核对日期');
  return value;
}
export function str(value,max=240,required=false){
  if(value==null&&!required)return '';
  if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)||required&&!value.trim())
    fail(400,'请核对必填内容和长度限制');
  return value.trim();
}
export function allow(value,keys){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))fail(400,'不支持的字段');
}
export const kinds={
  profile:'项目档案',log:'工作记录',promise:'客户承诺',assignment:'协作委派',
  poc:'POC 验证',bid:'投标条款',retro:'项目复盘'
};
export const initial={profile:'active',log:'recorded',promise:'open',assignment:'offered',poc:'planned',bid:'draft',retro:'recorded'};
export const phaseNames={
  active:'使用中',recorded:'已记录',open:'待交付',delivered:'待验收',confirmed:'已验收',cancelled:'已取消',
  offered:'待接单',accepted:'已接单',declined:'已婉拒',submitted:'待审阅',rework:'需补充',approved:'已采纳',
  planned:'待验证',tested:'待确认',passed:'已通过',failed:'未通过',draft:'待核对',reviewed:'已复核',handed:'已交接'
};
export const topics={progress:'进展',need:'需求',decision:'共识',risk:'风险',help:'需支持',plan:'计划',delay:'延期',result:'成果'};
const fields={
  profile:{background:3000,contacts:1500,direction:2000,competition:1500,decisions:3000},
  log:{activity:30,topic:Object.keys(topics),when:'day',detail:3000,next:1000,due:'date',reason:1000,speaker:120,supersedes:64,visibility:['project','personal']},
  promise:{party:['ours','theirs'],owner:120,due:'day',check:'date',detail:1800,basisId:64,basisVersion:64},
  assignment:{target:['person','agent'],owner:120,mode:20,channel:80,role:80,modelKey:64,upstreamId:32,upstreamVersion:64,handoff:2500,due:'day',output:2000,instruction:2500,promiseId:64},
  poc:{goal:1800,environment:1500,version:300,inputs:1500,metric:1000,target:1200,actual:2000,evidence:2000,owner:120,due:'date'},
  bid:{clause:5000,origin:400,level:['mandatory','scored','general'],response:4000,deviation:['unanswered','none','positive','negative','uncertain'],
    proof:1200,expiry:'date',risk:1200,owner:120,due:'date'},
  retro:{outcome:['won','lost','paused'],reason:2400,lesson:2400,reusable:3000,handover:3000,recipient:120,when:'day'}
};
const mandatory={log:['topic','when'],promise:['owner','party','due'],assignment:['target','owner','output','due'],
  poc:['goal','metric','target'],bid:['clause','origin','deviation','level'],retro:['outcome','reason','lesson','when']};
export function validateFields(kind,raw,today){
  if(!Object.hasOwn(fields,kind))fail(400,'未知记录类型');
  allow(raw,Object.keys(fields[kind]));
  const data={};
  for(const [name,type] of Object.entries(fields[kind])){
    const v=name==='visibility'&&raw[name]===undefined?'project':raw[name];
    if(Array.isArray(type)){
      if(!type.includes(v))fail(400,'请选择类型或状态');
      data[name]=v;
    }else if(typeof type==='string')data[name]=day(v,type==='date');
    else data[name]=str(v,type,mandatory[kind]?.includes(name));
  }
  if(kind==='log'&&!['','visit','solution','result'].includes(data.activity))fail(400,'请核对活动类型');
  if(kind==='assignment'&&data.handoff&&!data.upstreamId)fail(400,'请核对接力来源');
  if(kind==='assignment'&&data.modelKey&&(data.target!=='agent'||!usesModel(data.mode)||!/^[a-f0-9]{64}$/.test(data.modelKey)))fail(400,'请选择有效模型');
  if(kind==='assignment'&&data.target==='agent'&&(!usesModel(data.mode)&&!['','manual','mcp'].includes(data.mode)||
    (!data.mode||data.mode==='mcp')&&!/^[a-z][a-z0-9_-]{1,39}$/.test(data.owner)))fail(400,'请核对委派渠道');
  if(kind==='log'&&data.visibility==='personal'&&data.supersedes)fail(400,'个人备忘不能替代项目结论');
  if(kind==='promise'&&!!data.basisId!==!!data.basisVersion)fail(400,'请同时确认承诺依据和版本');
  if(kind==='profile'&&!Object.values(data).some(Boolean))fail(400,'请至少填写一项档案内容');
  if(data.when>today)fail(400,'记录日期不能晚于今天，可单独填写计划日期');
  if(kind==='log'&&data.topic==='delay'&&!data.reason)fail(400,'请填写延期原因');
  return data;
}
export function bidIssues(data,at){
  const issues=[];
  if(!data.response||data.deviation==='unanswered')issues.push('未应答');
  if(data.deviation==='negative')issues.push('负偏离');
  if(data.deviation==='uncertain')issues.push('偏离待核');
  if(!data.proof)issues.push('缺证明');
  if(data.expiry&&data.expiry<at)issues.push('证明过期');
  else if(data.expiry&&data.expiry<=shiftDay(at,30))issues.push('证明即将到期');
  if(data.risk)issues.push('有风险');
  return issues;
}
const paths={
  promise:{deliver:['delivered','open'],confirm:['confirmed','delivered'],return:['open','delivered'],
    reschedule:['open','open'],cancel:['cancelled','open','delivered']},
  assignment:{accept:['accepted','offered','rework'],decline:['declined','offered','accepted','rework'],
    reschedule:['accepted','offered','accepted','rework'],submit:['submitted','offered','accepted','rework'],
    return:['rework','submitted'],approve:['approved','submitted'],cancel:['cancelled','offered','accepted','rework','submitted']},
  poc:{test:['tested','planned'],pass:['passed','tested'],fail:['failed','tested'],return:['planned','tested','failed','passed']},
  retro:{handover:['handed','recorded'],return:['recorded','handed']},
  bid:{review:['reviewed','draft'],return:['draft','reviewed']}
};
export function transition(record,{action,note,due},today){
  const {kind,phase,data}=record;
  const [next,...allowed]=(paths[kind]?.[action] instanceof Array)?paths[kind][action]:[];
  if(!allowed.includes(phase))fail(409,'当前状态不能执行此操作，请刷新后核对');
  if(action!=='accept'&&!note)fail(400,'请填写结果、依据或原因');
  if(action==='reschedule'){
    if(day(due)<today||due===data.due)fail(400,'请核对新的期限');
    data.due=due;
  }
  if(action==='test'&&(!data.actual||!data.evidence))fail(400,'请先记录实测值和证据，不自动推断结果');
  if(action==='review'&&bidIssues(data,today).some(issue=>['未应答','偏离待核','缺证明','证明过期'].includes(issue)))fail(409,'请先补充应答、偏离说明和有效证明');
  if(action==='review'&&data.deviation==='negative'&&!data.risk)fail(409,'请记录负偏离风险及处理建议');
  if(action==='handover'&&(!data.recipient||!data.handover))fail(400,'请先填写接手人和交接内容');
  if(action==='deliver'||action==='submit'||action==='test')record.delivery=note;
  if(['confirm','approve','pass','fail','return','review','handover'].includes(action))record.review=note;
  record.phase=next;
}
export {hashOf,beijing};
