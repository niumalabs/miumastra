import {jsonDigest as hash} from './workspace-values.mjs';
// Trusted receiver entry: run deterministic admission first, then bounded,
// evidence-checked model assistance. No credentials or external transport here.
import {planIncomingMessage,verifyAutomaticImSuggestion} from '../im-intake.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {createIntakeService} from './intake-service.mjs';
import {createJobService} from './job-service.mjs';
import {inTransaction} from './sqlite.mjs';

const invalid=()=>Object.assign(Error('消息自动处理来源无效'),{status:400});

export function createIntakeAutomation(db,{clock=Date.now,assist,authorization,onLinked,dispatch,enabled=()=>true,timeoutMs=10000,leaseMs=60000,retryMs=30000}={}){
  if(assist!==undefined&&typeof assist!=='function'||typeof enabled!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<=0||timeoutMs>=leaseMs)throw invalid();
  const adapters=createWorkspaceAdapters(db,{clock}),intake=createIntakeService(db,{clock});
  const jobs=createJobService(db,{clock,leaseMs,retryMs,maxAttempts:2}),jobKind='im-assist';
  const source=db.prepare('SELECT * FROM messages WHERE channel=? AND source_scope=? AND source_id=?');
  const get=(event)=>source.get(event.kind,event.scope,event.id);
  function createParts(event,parts){
    try{return inTransaction(db,()=>{
      const results=parts.map(({draft,itemKey})=>adapters.acceptDraft({...event,draft,itemKey,linkExisting:true}));
      if(results.length===1&&results[0].state==='linked')onLinked?.(results[0].task,event);
      return {state:results.some(r=>r.state==='created')?'created':results[0]?.state??'review',
        tasks:results.map(r=>r.task).filter(Boolean)};
    });}catch(error){
      if(!error.ambiguous)throw error;
      return {state:'review',reason:'AMBIGUOUS_TASK'};
    }
  }
  async function receive(event,retry=false){
    if(!['weixin','dingtalk','feishu'].includes(event?.kind)||typeof event.scope!=='string'||event.scope==='legacy-v1.2.3'||
      typeof event.id!=='string'||typeof event.body!=='string'||!event.body.trim()||event.body.length>4000||
      event.forwarded!==undefined&&typeof event.forwarded!=='boolean')throw invalid();
    const {kind,scope,id,body,forwarded=false}=event;
    // A trusted provider timestamp keeps relative dates stable across sleep and retries.
    const receivedAt=Number.isSafeInteger(event.receivedAt)&&event.receivedAt>0&&event.receivedAt<=clock()+30000?event.receivedAt:clock();
    const ref={kind,scope,id,body,receivedAt};
    const known=get(ref);
    // A source already admitted as a message must never be reinterpreted as a command.
    if(!known&&kind==='weixin'&&!forwarded){
      const command=adapters.applyWechatCommand({scope,id,body,receivedAt:new Date(receivedAt).toISOString()});
      if(command)return {state:'command',command};
    }
    const initial=adapters.acceptDraft(ref);
    if(initial.state!=='review')return initial;
    // Only the persisted job queue can resume an undecided delivery.
    if(known&&!retry)return {state:'review'};
    const row=get(ref);
    if(!row||row.body!==body||row.deleted_at!==null||row.state!=='review'||forwarded||!enabled())return {state:'review'};
    const current=intake.getMessage(row.id);
    if(current.group!=='pending')return {state:current.group};
    if(!known&&kind==='weixin'&&dispatch&&/^[@＠]/u.test(body)){
      const result=dispatch({...ref,messageId:row.id,receivedAt:row.received_at},createParts,
        taskId=>intake.linkProgress({kind:'message',id:row.id},taskId));
      if(result)return result;
    }
    const reference=new Date(row.received_at);
    const plan=planIncomingMessage(body,reference);
    if(plan.parts)return createParts(ref,plan.parts);
    if(!assist||plan.state!=='assist')return {state:'review'};
    const grant=authorization?.();
    if(authorization&&!grant)return {state:'review'};
    const key=hash([kind,scope,id]);
    if(authorization&&known){
      const prior=db.prepare("SELECT detail_json FROM audit_logs WHERE operation='im_assist_source' AND entity_id=?").get(row.id);
      if(!prior||JSON.parse(prior.detail_json)?.grant!==grant)return {state:'review'};
    }
    const job=inTransaction(db,()=>{
      const value=jobs.enqueue({kind:jobKind,key});
      db.prepare("INSERT OR IGNORE INTO audit_logs VALUES(?,'im_assist_source','message',?,?,?)")
        .run('im-assist-source:'+value.id,row.id,clock(),JSON.stringify({jobId:value.id,grant}));
      return value;
    });
    if(job.state==='running'&&job.leaseUntil<=clock()){
      jobs.cancel(job.id,'GENERATION_UNCONFIRMED');return {state:'review'};
    }
    const lease=jobs.claim({kind:jobKind,key});
    if(!lease)return {state:'review'};
    let timer,output;
    const controller=new AbortController();
    try{
      output=await Promise.race([Promise.resolve().then(()=>{
        // A revoked grant must not inherit the replacement grant between microtasks.
        if(!enabled()||(authorization&&authorization()!==grant))return null;
        return assist({text:body,receivedAt:reference.toISOString(),automatic:true},controller.signal);
      }),
        new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({state:'unknown'});},timeoutMs);})]);
    }catch{output={state:'unknown'};}finally{clearTimeout(timer);}
    return inTransaction(db,()=>{
      if(authorization&&authorization()!==grant){
        jobs.cancel(lease.id,'AUTHORIZATION_CHANGED');return {state:'review'};
      }
      if(output?.state==='retryable'){
        jobs.fail({...lease,code:'PROVIDER_RETRYABLE',retryable:true});return {state:'review'};
      }
      if(output?.state==='unknown'||output?.state==='rejected'){
        jobs.fail({...lease,code:'MODEL_UNAVAILABLE',retryable:false});return {state:'review'};
      }
      const draft=verifyAutomaticImSuggestion(body,reference.toISOString(),output);
      let latest;
      try{latest=intake.getMessage(row.id);}catch(error){if(error.status!==404)throw error;}
      if(!enabled()||latest?.group!=='pending'||latest.revision!==current.revision){
        jobs.cancel(lease.id,'SOURCE_CHANGED');return {state:'review'};
      }
      if(!draft){jobs.cancel(lease.id,'EVIDENCE_INSUFFICIENT');return {state:'review'};}
      if(clock()>=lease.leaseUntil||jobs.get(lease.id)?.state!=='running')return {state:'review'};
      const result=createParts(ref,[{draft,itemKey:'original'}]);
      if(result.reason)jobs.cancel(lease.id,result.reason);
      else if(!jobs.complete(lease))throw Error('消息处理租约已失效');
      return result;
    });
  }
  // Restart-safe retry of only previously admitted, persisted model jobs. No
  // scan of unregistered historical messages or implicit reprocessing.
  async function tick(){
    if(!assist||!enabled())return;
    const due=db.prepare(`SELECT j.id AS jobId,json_extract(a.detail_json,'$.grant') AS grantId,m.* FROM automation_jobs j JOIN audit_logs a
      ON a.id='im-assist-source:'||j.id AND a.operation='im_assist_source'
      JOIN messages m ON m.id=a.entity_id WHERE j.kind='im-assist'
      AND ((j.state='queued' AND j.run_after<=?) OR (j.state='running' AND j.lease_until<=?))
      ORDER BY j.run_after LIMIT 8`).all(clock(),clock());
    for(const row of due){
      if(authorization&&(!row.grantId||row.grantId!==authorization())){
        jobs.cancel(row.jobId,'AUTHORIZATION_CHANGED');continue;
      }
      if(row.deleted_at!==null||row.state!=='review'){jobs.cancel(row.jobId,'SOURCE_CHANGED');continue;}
      await receive({kind:row.channel,scope:row.source_scope,id:row.source_id,body:row.body},true);
    }
  }
  return {receive:event=>receive(event),tick};
}
