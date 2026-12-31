import {pendingEmployeeOrder} from './employee-contract.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {createJobService} from './job-service.mjs';
import {employeeWork,employeeKey} from './employee-work.mjs';
import {inTransaction} from './sqlite.mjs';
import {fail} from './workspace-request.mjs';

// Execution tickets stay on the authorizing Mac and expire with the process.
// Durable claims prevent replay. Never infer permission from a synced assignment.
export function createEmployeeQueue(db,shared){
  const {sales,modelSettings:models,clock=Date.now}=shared;
  const jobs=createJobService(db,{clock}),worker=employeeWork(db,shared,true);
  const lookup=db.prepare("SELECT state,last_error_code FROM automation_jobs WHERE kind='employee-run' AND idempotency_key=?");
  const pending=new Map();
  let current;
  function state(r){
    if(!pendingEmployeeOrder(r))return;
    const key=employeeKey(r);
    if(current?.key===key)return current.stage;
    if(pending.has(key))return 'queued';
    const job=lookup.get(key);
    if(!job)return shared.cloud&&!shared.cloud.employeeActive()?'remote':'idle';
    if(['queued','running'].includes(job.state)&&shared.cloud&&!shared.cloud.employeeActive())return 'remote';
    if(job.state==='succeeded')return 'unfiled';
    if(job.state==='failed'){
      if(job.last_error_code==='RUN_BUDGET')return 'limit';
      if(job.last_error_code==='INVALID_DELIVERY')return 'invalidFiles';
      return job.last_error_code==='WORKER_UNAVAILABLE'?'offline':'failed';
    }
    return 'interrupted';
  }
  function reserve(r,details){
    const key=employeeKey(r);
    if(lookup.get(key)||pending.has(key)||current?.key===key)fail(409,'本版已派工，请查看执行进度或补充要求后重新派工');
    const claim=jobs.enqueue({kind:'employee-run',key});
    return {key,id:r.id,version:r.version,claim:claim.id,...details};
  }
  function delegate({write,id,version,confirmed,target},port){
    if(confirmed!==true||typeof target!=='string'||!target)fail(409,'请核对岗位和模型后确认派工');
    const {result,ticket}=inTransaction(db,()=>{
      if(write&&!['save','return'].includes(write.action??'save'))fail(400,'请核对派工操作');
      const result=write?sales.records.write(write):{record:sales.records.view(sales.records.get(id)),replayed:false};
      const r=result.record;
      if(result.replayed)return {result};
      if(!write&&version!==r.version)fail(409,'协作单已更新，请刷新');
      worker.check({id:r.id,version:r.version,confirmed,target});
      return {result,ticket:reserve(r,{port,target})};
    });
    if(ticket)schedule(ticket);
    return {...result,record:{...result.record,execution:state(result.record)}};
  }
  const reserveWechat=(record,grant)=>reserve(record,{port:65432,grant});
  const schedule=ticket=>pending.set(ticket.key,ticket);
  function progress(grant){
    if(!grant)return '';
    if(current?.grant===grant){
      if(current.stage==='returning')return '成果已生成，等待首选 Mac 恢复同步后交回。';
      if(current.stage==='syncing')return '等待同步和模型就绪，尚未发起模型请求。';
      return '数字员工正在执行，成果将自动交回。';
    }
    return [...pending.values()].some(job=>job.grant===grant)?'已派工，正在排队。':'';
  }
  function cancel(id,version){
    const key=employeeKey({id,version}),job=pending.get(key);
    if(job){
      pending.delete(key);
      jobs.cancel(job.claim,'ORDER_DELETED');
    }
    if(current?.key===key)current.controller.abort();
  }
  function stop(wechatOnly=false){
    if(!wechatOnly||current?.grant)current?.controller.abort();
    for(const [key,job] of pending){
      if(wechatOnly&&!job.grant)continue;
      pending.delete(key);
      jobs.cancel(job.claim,'CONSENT_ENDED');
    }
  }
  async function tick(resolve,feedback){
    if(current||!pending.size||models.busy())return;
    const job=pending.values().next().value;
    pending.delete(job.key);
    const controller=new AbortController();
    current={...job,controller,stage:'running'};
    // Waiting is local to this one in-memory ticket. Never put a sent request
    // back into the model queue, including after a restart or a lost reply.
    const waitForSync=async(stage,budget,signal=controller.signal)=>{
      const start=clock(),deadline=AbortSignal.timeout(budget);
      const timeout=AbortSignal.any([signal,deadline]);
      current.stage=stage;
      try{
        while(shared.cloud?.employeeWaiting?.()||stage==='syncing'&&models.busy()){
          if(clock()<start||clock()-start>=budget)fail(409,'等待同步超时');
          await delay(500,undefined,{signal:timeout});
        }
        timeout.throwIfAborted();
      }finally{if(current?.key===job.key)current.stage='running';}
    };
    try{
      if(shared.cloud?.employeeWaiting?.())await waitForSync('syncing',120000);
      const allowed=()=>!controller.signal.aborted&&(!job.grant||!!resolve(job.grant));
      const target=job.grant?resolve(job.grant)?.model?.target:job.target;
      if(!target||!allowed())fail(409,'派工授权已变化');
      await worker.run({id:job.id,version:job.version,confirmed:true,target,autoSubmit:true},
        job.port,controller.signal,allowed,job.claim,waitForSync);
      if(job.grant)feedback(job.grant,'成果已交回，请在项目中审核。');
    }catch{
      // Before claim, e.g. if the project, role, target or authorization changed.
      jobs.cancel(job.claim,'CHECK_BEFORE_RETRY');
      if(job.grant)feedback(job.grant,'执行未确认，已停止重试。请在项目中检查该单。');
    }finally{current=undefined;}
  }
  return {delegate,state,cancel,reserveWechat,schedule,progress,stop,tick,busy:()=>!!current||!!pending.size};
}
