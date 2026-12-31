import {jsonDigest} from './workspace-values.mjs';
import {createJobService} from './job-service.mjs';
import {inTransaction} from './sqlite.mjs';

// A reserved receipt is already marked unknown. On timeout, process interruption
// or ambiguous response, never retry that attempt. Only explicit rejection can retry.
export async function performNotificationDelivery(db,{jobs,send,type,body,lease,receipt,deliveryTimeoutMs}) {
  const controller=new AbortController();
  let timer,result;
  try {
    result=await Promise.race([
      Promise.resolve().then(()=>send({id:receipt.id,attempt:receipt.attempt,type,text:body},controller.signal)),
      new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({outcome:'unknown'});},deliveryTimeoutMs);})
    ]);
  }catch{result={outcome:'unknown'};}
  finally{clearTimeout(timer);}
  const outcome=result?.outcome;
  const code=typeof result?.code==='string'&&/^[A-Z0-9_]{1,48}$/.test(result.code)?result.code:'SEND_FAILED';
  const providerReceipt=typeof result?.receipt==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(result.receipt)?result.receipt:null;
  return inTransaction(db,()=>{
    if(outcome==='sent') {
      jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome,receipt:providerReceipt});
      jobs.complete(lease);
      return 'sent';
    }
    if(outcome==='failed') {
      jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome,code});
      jobs.fail({...lease,code,retryable:result.retryable===true});
      return 'failed';
    }
    jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome:'unknown'});
    jobs.fail({...lease,code:'DELIVERY_UNKNOWN',retryable:false});
    return 'unknown';
  });
}

// Both workers share the binding scope and receipt lifecycle. Claim must stay
// inside the transaction that rechecks the policy and adopts any report draft.
export function createDeliveryQueue(db,{kind,binding,send,clock,retryMs,leaseMs,maxAttempts,deliveryTimeoutMs}){
  const {channel,ref}=binding,scope=jsonDigest([channel,ref])+':';
  const jobs=createJobService(db,{clock,retryMs,leaseMs,maxAttempts});
  const pending=db.prepare("SELECT id,idempotency_key AS key FROM automation_jobs WHERE kind=? AND substr(idempotency_key,1,?)=? AND (state='queued' OR (state='running' AND lease_until<=?))");
  const keyFor=scheduleKey=>scope+jsonDigest(scheduleKey);
  const enqueue=plan=>{
    const job=jobs.enqueue({kind,key:plan.key,runAfter:plan.at});
    return ['running','queued'].includes(job.state)?job:null;
  };
  function claim({key,scheduleKey,alternate}){
    const lease=jobs.claim({kind,key});
    if(!lease)return null;
    const row=jobs.queueNotification({channel,bindingRef:ref,scheduleKey,alternate});
    if(!row.id){jobs.cancel(lease.id,'HISTORICAL_RECEIPT');return null;}
    if(row.state==='sent'||row.state==='unknown'){
      if(kind==='report-delivery')jobs.cancel(lease.id,'ALREADY_HANDLED');
      else if(row.state==='sent')jobs.cancel(lease.id,'ALREADY_ACCEPTED');
      else jobs.fail({...lease,code:'DELIVERY_UNKNOWN',retryable:false});
      return null;
    }
    const receipt=jobs.reserveNotification(row.id);
    if(!receipt){jobs.fail({...lease,code:'RETRY_NOT_READY',retryable:row.attempt<maxAttempts});return null;}
    return {lease,receipt};
  }
  let ticking=false;
  function scheduler(plans,dispatch,batchSize=Infinity){
    async function tick(){
      if(ticking)return {busy:true,sentAttempts:0};
      ticking=true;
      let sentAttempts=0;
      try{
        const due=plans();
        for(const row of pending.all(kind,scope.length,scope,clock()))
          if(!due.has(row.key))jobs.cancel(row.id,'STALE_SCHEDULE');
        for(const plan of due.values()){
          if(sentAttempts>=batchSize)break;
          if(await dispatch(plan,sentAttempts))sentAttempts++;
        }
        return {busy:false,sentAttempts};
      }finally{ticking=false;}
    }
    return {tick};
  }
  const deliver=(type,payload)=>performNotificationDelivery(db,{jobs,send,type,...payload,deliveryTimeoutMs});
  return {jobs,keyFor,enqueue,claim,scheduler,deliver};
}
