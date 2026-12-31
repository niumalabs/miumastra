import {pendingEmployeeOrder,isRunner} from './employee-contract.mjs';
import {hermesRoles} from './hermes-local.mjs';
import {createJobService} from './job-service.mjs';
import {hashOf,str} from './sales-fields.mjs';
import {inTransaction} from './sqlite.mjs';
import {fail} from './workspace-request.mjs';

export const employeeKey=r=>hashOf([r.id,r.version]);

// Only confirmed, versioned requests can run. The preferred device owns execution
// even while the other Mac is temporarily receiving messages.
export function employeeWork(db,{modelSettings:models,sales,tasks,assistant,cloud,clock=Date.now},live){
  const jobs=createJobService(db,{clock,maxAttempts:1,leaseMs:600000});
  const active=()=>!cloud||cloud.employeeActive();
  const model=key=>live?models?.reportTarget('employee',key):null;
  const blockedReason=()=>!live?'当前环境未启用数字员工执行。':cloud?.employeeBlockReason?.()||'请在同步正常且为主设备的首选 Mac 上执行';
  function routes(){
    const canRun=!!live&&active();
    const choices=models?.employeeChoices?.()||[];
    return {employeeModels:choices.map(m=>({...m,target:model(m.key)?.target||''})),
      employeeDefault:model('')||null,canRun,runBlockedReason:canRun?'':blockedReason()};
  }
  function context({taskId,projectId,revision}){
    const t=tasks.get(str(taskId,240,true));
    if(!t||t.deletedAt||!projectId||t.projectId&&t.projectId!==projectId||t.revision!==revision)fail(409,'任务或项目已变化，请重新打开');
    // Never mix a project-wide search hit, an attachment, or an unrelated customer's message into a task.
    sales.records.project(projectId);
    const references=[];
    for(const kind of ['message','progress','meeting']){
      if(!t.projectId&&kind==='progress')continue;
      const rows=assistant.search({kind,projectId:t.projectId||''},{strict:true,source:true,all:true,raw:true,originalProgress:true}).items;
      const row=rows.find(r=>r.numbers.length===1&&r.numbers[0]===t.number&&r.body?.trim());
      if(row)references.push({id:row.id,kind,title:row.title,date:row.date,location:row.location,
        quote:row.body.trim().slice(0,480),fingerprint:row.fingerprint});
    }
    if(!references.length&&t.notes?.trim()&&t.projectId){
      const [item]=sales.sources.lookup({kind:'task',projectId,id:t.id},true).items;
      if(item)references.push({kind:'task',id:t.id,title:item.title,date:item.date,location:item.location,
        quote:t.notes.trim().slice(0,480),fingerprint:item.fingerprint});
    }
    return {title:t.title,due:t.dueDate||'',references};
  }
  function check(input,allowed=()=>true){
    const r=sales.records.view(sales.records.get(input.id));
    sales.records.project(r.projectId);
    if(!pendingEmployeeOrder(r)||
       r.version!==input.version||r.taskLost||r.upstream?.changed||r.refs.some(x=>x.stale))fail(409,'委派状态或资料已变化');
    if(r.data.mode==='hermes'&&(r.data.owner!=='hermes'||!models?.assistHermes||!Object.values(hermesRoles).includes(r.data.role)))
      fail(409,'当前 Mac 未部署该岗位的 Hermes 环境，请检查执行渠道');
    if(isRunner(r.data.mode)&&(r.data.owner!==r.data.mode||!models?.assistRunner))
      fail(409,'本机未配置所选执行环境，请检查执行渠道');
    if(!active()||!allowed())fail(409,blockedReason());
    if(input.confirmed!==true||!input.target||model(r.data.modelKey)?.target!==input.target)fail(409,'请重新核对数字员工模型');
    return r;
  }
  async function run(input,port,signal,allowed,claimId,waitForSync){
    const read=()=>check(input,allowed);
    const r=read(),key=employeeKey(r),spec={kind:'employee-run',key};
    const runner=isRunner(r.data.mode);
    if(runner&&(!input.autoSubmit||!claimId))fail(409,'请通过派工队列执行并保存交付文件');
    const job=inTransaction(db,()=>{
      if(claimId){
        if(jobs.get(claimId)?.idempotencyKey!==key)fail(409,'派工版本已变化');
      }else{
        if(db.prepare("SELECT 1 FROM automation_jobs WHERE kind='employee-run' AND idempotency_key=?").get(key))
          fail(409,'本版已发起过执行，请核对成果或补充要求后再试');
        jobs.enqueue(spec);
      }
      return jobs.claim(spec);
    });
    if(!job)fail(409,'本版已发起过执行，请核对成果或补充要求后再试');
    try{
      const runModel=runner?models.assistRunner.bind(models,r.data.mode):r.data.mode==='hermes'?models.assistHermes:models.assistEmployee;
      // Starting a Hermes container takes time. Verify ownership again at the
      // actual network boundary, even if the host was eligible at enqueue.
      const beforeSend=async stop=>{
        if(waitForSync&&(cloud?.employeeWaiting?.()||models.busy()))await waitForSync('syncing',15000,stop);
        read();
      };
      // Only a return to the same assignee can carry its previous files.
      // Reassignments clear the file references when the new order is saved.
      const priorFiles=runner&&r.files?.length?r.files.map(({digest})=>
        sales.records.file({id:r.id,version:r.deliveryVersion,digest})):undefined;
      const out=await runModel(input.target,port,{mode:'run',role:r.data.role,title:r.title,due:r.data.due,
        output:r.data.output,instruction:r.data.instruction,feedback:r.review,previous:r.delivery,
        ...(priorFiles?{priorFiles}:{}),handoff:r.data.handoff,quotes:r.refs.map(x=>x.quote)},signal,r.data.modelKey,beforeSend);
      const result=str(out?.result,6000,true);
      if(waitForSync&&cloud?.employeeWaiting?.())await waitForSync('returning',120000);
      return inTransaction(db,()=>{
        read();
        if(signal?.aborted||!jobs.complete(job))fail(409,'请求已结束，请核对本次执行');
        if(!input.autoSubmit)return {result};
        const {record}=sales.records.write({id:r.id,action:'submit',requestId:key,
          expectedRevision:r.revision,expectedVersion:r.version,note:result},{agent:true,handback:runner?out:undefined,actor:'数字员工 · '+(r.data.role||'内置模型')});
        return {result,record};
      });
    }catch(e){
      const code=runner&&['RUN_BUDGET','INVALID_DELIVERY'].includes(e?.code)?e.code:
        (runner||r.data.mode==='hermes')&&e?.status===503?'WORKER_UNAVAILABLE':
        e?.status===502?'INVALID_RESPONSE':!active()?'SYNC_UNAVAILABLE':'CHECK_BEFORE_RETRY';
      jobs.fail({...job,code});
      throw e;
    }
  }
  return {context,run,routes,check};
}
