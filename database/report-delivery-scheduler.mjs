import {isTime} from './workspace-values.mjs';
import {createDeliveryQueue} from './notification-delivery.mjs';
import {createReportService} from './report-service.mjs';
import {legacyWechatScheduleKey,checkLegacyWechatOutbound} from './legacy-wechat-outbound.mjs';
import {inTransaction} from './sqlite.mjs';

import {reportWindows} from './report-window.mjs';
const codes={discarded:'CANDIDATE_DISCARDED','model-unverified':'MODEL_UNVERIFIED',stale:'MATERIAL_CHANGED',
  'draft-changed':'DRAFT_CHANGED','invalid-body':'OUTPUT_INVALID'};
const resultCodes={failed:'GENERATION_FAILED',cancelled:'GENERATION_CANCELLED','too-large':'MATERIAL_TOO_LARGE'};
function validatePolicy(policy) {
  const {enabled=false,dailyTime=null,weeklyTime=null,weeklyDay=0,enabledSince=0,dailySince=0,weeklySince=0,graceMinutes=10}=policy??{};
  if(typeof enabled!=='boolean'||[dailyTime,weeklyTime].some(t=>t!==null&&!isTime(t))||
    !Number.isInteger(weeklyDay)||weeklyDay<0||weeklyDay>6||
    [enabledSince,dailySince,weeklySince].some(value=>!Number.isSafeInteger(value)||value<0)||!Number.isInteger(graceMinutes)||graceMinutes<1||graceMinutes>30)
    throw Error('无效的报告发送计划');
  return {enabled,dailyTime,weeklyTime,weeklyDay,enabledSince,dailySince,weeklySince,graceMinutes};
}

// An authorized binding and a verified-model candidate worker must be provided
// by the runtime. The preview only injects synthetic transport; no real credentials here.
export function createReportDeliveryScheduler(db,{worker,binding,send,readPolicy,clock=Date.now,
  retryMs=30000,leaseMs=60000,deliveryTimeoutMs=10000,maxAttempts=3,onStatus=()=>{}}={}) {
  if(typeof worker?.generate!=='function'||typeof worker?.deliveryPayload!=='function'||typeof readPolicy!=='function'||
    !binding||!['weixin','dingtalk','simulation'].includes(binding.channel)||typeof binding.ref!=='string'||
    !binding.ref.trim()||binding.ref.length>160||typeof send!=='function'||!Number.isSafeInteger(deliveryTimeoutMs)||
    deliveryTimeoutMs<1||deliveryTimeoutMs>=leaseMs||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>3)
    throw Error('报告发送需要固定绑定、模型候选工作器及有效计划');
  const {channel,ref}=binding,kind='report-delivery';
  const queue=createDeliveryQueue(db,{kind,binding,send,clock,retryMs,leaseMs,maxAttempts,deliveryTimeoutMs});
  const {jobs}=queue,reports=createReportService(db,{clock});
  const existing=db.prepare('SELECT state FROM notifications WHERE channel=? AND binding_ref=? AND schedule_key=?');
  function plans() {
    const policy=validatePolicy(readPolicy()),rows=new Map();
    if(!policy.enabled)return rows;
    for(const {type,day,at} of reportWindows(clock(),policy)){
      if(at<=Math.max(policy.enabledSince,policy[type+'Since']))continue;
      const periodEnd=reports.getMaterials(type,day).periodEnd,scheduleKey=type+':'+periodEnd;
      const key=queue.keyFor(scheduleKey);
      rows.set(key,{type,day,at,periodEnd,scheduleKey,key,identity:JSON.stringify(policy)});
    }
    return rows;
  }
  function alreadyHandled(plan) {
    const prior=existing.get(channel,ref,plan.scheduleKey);
    if(prior?.state==='sent'||prior?.state==='unknown')return true;
    return channel==='weixin'&&checkLegacyWechatOutbound(db,{scheduleKey:legacyWechatScheduleKey({kind:plan.type,date:plan.periodEnd})}).blocked;
  }
  function runAfterGeneration(plan,result) {
    return inTransaction(db,()=>{
      const latest=plans().get(plan.key);
      if(!latest||latest.identity!==plan.identity||alreadyHandled(latest))return null;
      const candidate=result.candidate;
      // A model job still running/queued, or an empty period receiving new
      // materials, is not terminal. Leave it to the candidate worker.
      if(!candidate&&!resultCodes[result.state]){onStatus(plan,result.state,result.errorCode??null);return null;}
      const job=queue.enqueue(plan);
      if(!job)return null;
      if(!candidate){jobs.cancel(job.id,resultCodes[result.state]);onStatus(plan,result.state,result.errorCode??resultCodes[result.state]);return null;}
      const payload=worker.deliveryPayload({id:candidate.id});
      if(payload.state!=='ready'){const code=codes[payload.state]??'CANDIDATE_UNAVAILABLE';jobs.cancel(job.id,code);onStatus(plan,'cancelled',code);return null;}
      const reserved=queue.claim(plan);
      if(!reserved)return null;
      const adopted=worker.deliveryPayload({id:candidate.id,adopt:true});
      if(adopted.state!=='ready')throw Error('报告候选在预留事务中变化');
      return {...reserved,body:adopted.body};
    });
  }
  async function dispatch(plan) {
    const current=db.prepare('SELECT id,state,lease_until FROM automation_jobs WHERE kind=? AND idempotency_key=?').get(kind,plan.key);
    if(alreadyHandled(plan)){
      if(current&&(current.state==='queued'||current.state==='running'&&current.lease_until<=clock()))
        jobs.cancel(current.id,'ALREADY_HANDLED');
      return;
    }
    if(current&&!['queued','running'].includes(current.state))return;
    onStatus(plan,'generating');
    const result=await worker.generate({kind:plan.type,day:plan.day,refreshStale:true});
    if(!result.candidate&&['failed','cancelled','queued'].includes(result.state)&&worker.inspect){
      const detail=worker.inspect({kind:plan.type,day:plan.day});result.errorCode=detail.errorCode??null;
    }
    const reserved=runAfterGeneration(plan,result);
    if(!reserved)return;
    const outcome=await queue.deliver(plan.type,reserved);
    const receipt=db.prepare('SELECT failure_code FROM notifications WHERE id=?').get(reserved.receipt.id);
    onStatus(plan,outcome,receipt?.failure_code??null);
    return outcome;
  }
  return queue.scheduler(plans,dispatch);
}
