import {registerDirectMode} from './catalog-service.mjs';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {lstatSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {createJobService} from './job-service.mjs';
import {createIntakeAutomation} from './intake-automation.mjs';
import {pruneModelRuns} from './model-runs.mjs';
import {onTaskCreated} from './task-service.mjs';

const fail=message=>{throw Object.assign(Error(message),{status:409});};
const kinds=['im','project','smart'];
const routeFor=kind=>kind==='smart'?'project':kind;
// Consent is local to this installation. No permission is imported with a backup.
export function createWorkspaceAi(db,{workspace,models,board,primary=()=>true,clock=Date.now}){
  const path=join(workspace,'automatic-ai.json');
  let grants={},stopped=false,nextCleanup=0;
  try{
    const stat=lstatSync(path);
    if(stat.isFile()&&(!process.getuid||stat.uid===process.getuid())&&stat.nlink===1&&!(stat.mode&0o077)&&stat.size<4096){
      const saved=JSON.parse(readFileSync(path,'utf8'));
      if(saved?.version===1)for(const kind of kinds){
        const entry=saved[kind];
        if(/^[0-9a-f-]{36}$/.test(entry?.id)&&/^[a-f0-9]{64}$/.test(entry?.target))grants[kind]=entry;
      }
    }
  }catch{/* Missing or unreadable consent never enables inference. */}
  const jobs=createJobService(db,{clock,leaseMs:90000,maxAttempts:1});
  const smartJobs=createJobService(db,{clock,leaseMs:90000,maxAttempts:3,retryMs:60000});
  const controllers=new Map();
  function grant(kind){
    const entry=grants[kind];
    if(stopped||!primary()||!entry)return null;
    try{return models.automationTarget(routeFor(kind))?.target===entry.target?entry:null;}catch{return null;}
  }
  function view(){
    return kinds.map(kind=>{
      const route=models.reportTarget(routeFor(kind));
      return {kind,enabled:!!grant(kind),...(route??{})};
    });
  }
  function save(next){
    const tmp=path+'.'+randomUUID();
    try{
      writeFileSync(tmp,JSON.stringify({...next,version:1}),{mode:0o600,flag:'wx'});
      renameSync(tmp,path);
    }finally{rmSync(tmp,{force:true});}
    grants=next;
    for(const [controller,entry] of controllers)if(!kinds.some(kind=>grant(kind)===entry))controller.abort();
    for(const kind of kinds)if(!grant(kind))
      db.prepare("UPDATE automation_jobs SET state='cancelled',lease_until=NULL,last_error_code='AUTHORIZATION_CHANGED' WHERE kind=? AND state IN ('queued','running')").run(kind+'-assist');
  }
  function change({kind,enabled,target,confirmed}={}){
    if(!kinds.includes(kind)||typeof enabled!=='boolean'||confirmed!==true)fail('请明确确认自动处理范围');
    const next={...grants};
    if(enabled){
      const selected=models.automationTarget(routeFor(kind));
      if(!selected||!target||target!==models.reportTarget(routeFor(kind))?.target)fail('模型已变更，请重新确认');
      if(grant(kind))return view();
      if(kind==='smart')delete next.project;
      if(kind==='project')delete next.smart;
      next[kind]={id:randomUUID(),target:selected.target};
    }else delete next[kind];
    save(next);
    return view();
  }
  async function infer(kind,entry,input,signal){
    if(!entry||grant(kind)!==entry)return null;
    if(kind==='im'&&models.busy())return {state:'retryable'};
    const controller=new AbortController();
    controllers.set(controller,entry);
    try{
      const method=kind==='im'?'assistMessage':kind==='smart'?'assistAssignment':'assistProject';
      const value=await models[method](models.reportTarget(routeFor(kind)).target,65432,input,AbortSignal.any([signal,controller.signal]));
      return grant(kind)===entry?value:null;
    }finally{controllers.delete(controller);}
  }
  function enqueueSmart(task,fields){
    const smart=grant('smart');
    if(!smart||!fields||task.deletedAt||!['todo','doing','waiting'].includes(task.status))return false;
    jobs.enqueue({kind:'smart-assist',key:smart.id+':'+task.number+':'+fields});
    return true;
  }
  const intake=createIntakeAutomation(db,{clock,timeoutMs:28000,authorization:()=>grant('im')?.id,
    onLinked(task,event){
      // A new delivery can link to a task created before consent. Only classify
      // untouched receiver-created tasks whose full notes are the new message.
      if(task.revision!==1||task.listId||task.projectId||task.notes!==event.body||!event.body.includes(task.title)||
        !['weixin','dingtalk'].includes(event.kind))return;
      const created=db.prepare("SELECT actor FROM task_activities WHERE task_id=? AND kind='created'").get(task.id);
      if(created?.actor===event.kind)enqueueSmart(task,'pl');
    },
    assist:(input,signal)=>infer('im',grant('im'),input,signal)});
  const unregister=registerDirectMode(db,()=>!!grants.smart);
  const detach=onTaskCreated(db,(task,fields)=>{
    if(enqueueSmart(task,fields))return;
    const permission=grant('project');
    if(permission&&!task.projectId&&!task.deletedAt&&['todo','doing','waiting'].includes(task.status)){
      jobs.enqueue({kind:'project-assist',key:permission.id+':'+task.number});
    }
  });
  async function classify(){
    const kind=grant('smart')?'smart':'project';
    const permission=grant(kind);
    if(!permission||models.busy())return;
    const queue=kind==='smart'?smartJobs:jobs;
    const lease=queue.claim({kind:kind+'-assist'});
    if(!lease)return;
    const [grantId,number,fields]=lease.idempotencyKey.split(':');
    const task=db.prepare('SELECT t.id,t.revision FROM tasks t JOIN task_numbers n ON n.task_id=t.id WHERE n.number=?').get(Number(number));
    if(grantId!==permission.id||task?.revision!==1)return jobs.cancel(lease.id,'SOURCE_CHANGED');
    try{
      if(kind==='smart'){
        const allowed=()=>grant(kind)===permission&&clock()<lease.leaseUntil;
        const applied=await board.directAssignment(task.id,fields,
          (frame,signal)=>infer(kind,permission,frame,signal),allowed);
        if(applied)jobs.complete(lease);
        else jobs.cancel(lease.id,'EVIDENCE_INSUFFICIENT');
        return;
      }
      const result=await board.assignUnassignedWithModel((frame,signal)=>infer('project',permission,frame,signal),
        {only:task.id,timeoutMs:68000,allowed:()=>grant('project')===permission&&clock()<lease.leaseUntil});
      if(!result.assigned){
        const latest=db.prepare('SELECT revision FROM tasks WHERE id=?').get(task.id);
        jobs.cancel(lease.id,!result.remaining||latest?.revision!==task.revision?'SOURCE_CHANGED':'EVIDENCE_INSUFFICIENT');
      }
      else jobs.complete(lease);
    }catch{queue.fail({...lease,code:'MODEL_UNAVAILABLE',retryable:kind==='smart'&&grant(kind)===permission});}
  }
  const active=new Set();
  function receive(event){
    if(stopped||!primary())return Promise.resolve({state:'ignored'});
    const work=intake.receive(event);
    active.add(work);
    return work.finally(()=>active.delete(work));
  }
  function stop(){
    stopped=true;detach();unregister();
    for(const controller of controllers.keys())controller.abort();
    return Promise.allSettled(active);
  }
  return {view,change,reset:()=>save({}),receive,stop,async tick(){
    if(stopped)return;
    if(clock()>=nextCleanup){
      pruneModelRuns(db,clock());
      nextCleanup=clock()+3600000;
    }
    if(grant('im')&&!models.busy())await intake.tick();
    if(!stopped)await classify();
  }};
}
