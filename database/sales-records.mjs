import {inTransaction} from './sqlite.mjs';
import {fail} from './workspace-request.mjs';
import {allow,beijing,bidIssues,hashOf,initial,kinds,phaseNames,str,topics,transition,validateFields} from './sales-fields.mjs';

const HEAD='sales_record_v1',EVENT='sales_event_v1';
const editable=['active','recorded','open','offered','planned','draft'];
export const codeFor=id=>'LP-'+id.slice(0,12).toUpperCase();
export const receiptCodes=text=>[...new Set(text.toUpperCase().match(/\bLP-[A-F0-9]{12}\b/g)||[])];
const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const stored=row=>row?.detail_json?JSON.parse(row.detail_json):null;
const sameTask=(task,pid)=>task&&task.deletedAt==null&&task.projectId===pid;
// A changed conclusion is an alert, never permission to silently change a commitment.
export function basisStatus(record,entries){
  if(record.kind!=='promise'||!record.data.basisId)return;
  let basis=entries.find(r=>r.id===record.data.basisId&&r.kind==='log'&&r.projectId===record.projectId);
  const seen=new Set();
  while(basis&&!seen.has(basis.id)){
    seen.add(basis.id);
    const next=entries.find(r=>!r.archived&&r.projectId===record.projectId&&r.data.supersedes===basis.id);
    if(!next)break;
    basis=next;
  }
  if(!basis||basis.archived||basis.data.visibility==='personal')return {changed:true,missing:true};
  return {id:basis.id,title:basis.title,version:basis.version,changed:basis.version!==record.data.basisVersion};
}
const verbs={align:'复核依据',handover:'确认交接',save:'保存',archive:'归档',restore:'恢复',accept:'接单',decline:'婉拒',reschedule:'改期',submit:'提交成果',approve:'采纳',
  deliver:'交付',confirm:'验收',cancel:'取消',return:'退回',test:'提交实测',pass:'通过',fail:'未通过',review:'复核'};

export function listSalesRecords(db,projectId=''){
  const rows=db.prepare("SELECT a.detail_json FROM audit_logs a JOIN projects p ON p.id=json_extract(a.detail_json,'$.projectId') AND p.deleted_at IS NULL WHERE a.entity_type='sales' AND a.operation=? AND (?='' OR p.id=?) ORDER BY a.occurred_at DESC,a.id");
  return rows.all(HEAD,projectId,projectId).map(stored).filter(r=>r&&Object.hasOwn(kinds,r.kind)&&r.data&&Array.isArray(r.refs));
}

function activityDetail(r){
  return [topics[r.data.topic]+' · '+r.title,r.data.detail,r.data.reason&&'原因 '+r.data.reason,r.data.next&&'下一步 '+r.data.next].filter(Boolean).join('\n');
}
// Task history travels with a reassigned task. Its project notes must not.
// Recheck the live head once per read, including after a sync conflict.
export function currentActivity(db){
  let visible;
  return (activity,taskId,projectId)=>{
    if(!activity.actor?.startsWith('sales/'))return true;
    if(activity.kind!=='progress'||!projectId)return false;
    if(!visible){
      const logs=listSalesRecords(db).filter(r=>r.kind==='log'&&!r.archived&&r.data.visibility!=='personal');
      const replaced=new Set(logs.map(r=>r.data.supersedes));
      visible=new Map(logs.filter(r=>r.taskId&&!replaced.has(r.id)).map(r=>['sales/'+r.id,r]));
    }
    const record=visible.get(activity.actor);
    return record?.taskId===taskId&&record.projectId===projectId&&activityDetail(record)===activity.detail;
  };
}

// One conflict-resolved head per item. Immutable receipts preserve provenance
// and idempotency, including edits made offline on the other Mac.
export function createSalesRecords(db,{tasks,catalog,sources,clock=Date.now}){
  const select=db.prepare("SELECT detail_json FROM audit_logs WHERE operation=? AND id=? AND entity_type='sales'");
  const save=db.prepare("INSERT INTO audit_logs VALUES(?,?,'sales',?,?,?) ON CONFLICT(id) DO UPDATE SET occurred_at=excluded.occurred_at,detail_json=excluded.detail_json WHERE audit_logs.operation=excluded.operation AND audit_logs.entity_type=excluded.entity_type AND audit_logs.entity_id=excluded.entity_id");
  function project(id){
    const p=catalog.getProject(str(id,240,true));
    if(!p||p.deletedAt!=null)fail(404,'请先选择有效项目');
    return p;
  }
  function get(id){
    const record=stored(select.get(HEAD,'sales:'+str(id,64,true)));
    if(!record)fail(404,'该记录不存在');
    return record;
  }
  const all=(projectId='')=>listSalesRecords(db,projectId);
  function view(record,withRefs=true,prepared,entries){
    const r={...record,code:codeFor(record.id),label:phaseNames[record.phase],type:kinds[record.kind]};
    const task=r.taskId?tasks.get(r.taskId):null;
    r.taskNumber=sameTask(task,r.projectId)?task.number:null;
    r.taskLost=!!r.taskId&&!r.taskNumber;
    if(r.data.basisId)r.basis=basisStatus(r,entries??all(r.projectId));
    if(r.kind==='assignment'&&r.data.promiseId){
      const p=stored(select.get(HEAD,'sales:'+r.data.promiseId));
      if(p&&p.projectId===r.projectId&&!p.archived&&['open','delivered'].includes(p.phase))
        r.linkedPromise={title:p.title,due:p.data.due,atRisk:r.data.due>=p.data.due};
    }
    if(r.kind==='bid')r.issues=bidIssues(r.data,beijing(clock()));
    if(withRefs){
      r.refs=sources.resolve(r.projectId,r.refs,false,prepared);
      r.receipt=r.receipt?sources.resolve(r.projectId,[r.receipt],false,prepared)[0]:null;
    }else{
      r.refs=[];
      r.receipt=null;
    }
    return r;
  }
  function history({id}){
    const r=get(id);
    project(r.projectId);
    const items=db.prepare("SELECT detail_json FROM audit_logs WHERE entity_type='sales' AND entity_id=? AND operation=? ORDER BY occurred_at DESC,rowid DESC LIMIT 100").all(id,EVENT).map(stored);
    const prepared=sources.prepare(items.flatMap(item=>item.receipt?[item.receipt]:[]));
    return {items:items.map(({action,phase,actor,note,at,revision,due,version,receipt,snapshot})=>({
      action:verbs[action],phase:phaseNames[phase],actor,note,at,revision,due,version,snapshot,
      receipt:receipt?sources.resolve(r.projectId,[receipt],false,prepared)[0]:null
    }))};
  }
  function suggest({text,projectId='',taskId=''}){
    const value=normalize(str(text,4000));
    const matches=[...new Set(Array.from(value.matchAll(/#([1-9]\d{0,8})(?!\d)/g),m=>m[1]))];
    const t=taskId?tasks.get(str(taskId)):matches.length===1?tasks.getByNumber(matches[0]):null;
    const p=projectId?project(projectId):null;
    if(t&&t.deletedAt==null&&t.projectId&&(!p||t.projectId===p.id)){
      const target=project(t.projectId);
      return {projectId:target.id,taskId:t.id,taskRevision:t.revision,reason:'任务 #'+t.number};
    }
    const candidates=catalog.listProjects().filter(p=>[p.name,...p.aliases].some(n=>normalize(n).length>=2&&value.includes(normalize(n))));
    const found=p||(candidates.length===1?candidates[0]:undefined);
    const titleMatches=found?tasks.list({projectId:found.id}).filter(task=>task.title.length>=4&&value.includes(normalize(task.title))):[];
    const one=!matches.length&&titleMatches.length===1?titleMatches[0]:null;
    return {projectId:found?.id||'',taskId:one?.id||'',taskRevision:one?.revision,
      reason:one?'任务 #'+one.number:p?'当前项目':found?'项目名称或别名':candidates.length?'匹配多个项目，请选择':'请指定项目'};
  }
  function progress(r,previous,task,expectedRevision,now){
    if(!r.taskId||r.kind!=='log')return;
    // An activity belongs to this one log. An edit replaces only that activity,
    // leaving manually entered progress and the task status alone.
    const actor='sales/'+r.id;
    const old=previous&&db.prepare("SELECT id FROM task_activities WHERE actor=? AND kind IN ('progress','progress_archived') AND task_id=?").get(actor,r.taskId);
    if(r.archived){
      if(old)db.prepare("UPDATE task_activities SET kind='progress_archived' WHERE id=?").run(old.id);
      return;
    }
    if(!sameTask(task,r.projectId)||task.revision!==expectedRevision)fail(409,'关联任务已变化，请刷新后核对');
    const detail=activityDetail(r);
    if(old){
      db.prepare("UPDATE task_activities SET kind='progress',detail=?,occurred_at=?,recorded_at=? WHERE id=?")
        .run(detail,Date.parse(r.data.when+'T00:00:00+08:00'),now,old.id);
    }else if(['todo','doing','waiting'].includes(task.status)){
      tasks.recordProgress(task.id,detail,{actor,expectedRevision,occurredOn:r.data.when,advance:false});
    }else{
      if(!previous)fail(409,'任务已结束，可直接记录到项目');
      db.prepare("INSERT INTO task_activities VALUES(?,?,'progress',?,?,?,?)").run('sales-log:'+r.id,r.taskId,actor,detail,Date.parse(r.data.when+'T00:00:00+08:00'),now);
    }
  }
  function write(input,{actor='本人',agent=false}={}){
    allow(input,['requestId','id','action','kind','projectId','title','data','refs','taskId','taskRevision','expectedRevision','expectedVersion','note','receipt','due','basisVersion']);
    const {action='save',requestId}=input;
    if(!Object.hasOwn(verbs,action)||typeof requestId!=='string'||!/^[A-Za-z0-9_-]{12,100}$/.test(requestId))fail(400,'请核对操作或请求标识');
    const token=hashOf([actor,requestId]),signature=hashOf(input);
    return inTransaction(db,()=>{
      const now=clock(),today=beijing(now);
      const eventId='sales-event:'+token;
      const replay=stored(select.get(EVENT,eventId));
      if(replay){
        if(signature!==replay.signature)fail(409,'操作标识已使用，请刷新');
        return {record:view(get(replay.id)),replayed:true};
      }
      const prev=input.id?get(input.id):null;
      const pid=project(prev?.projectId??input.projectId).id;
      const kind=prev?.kind??input.kind;
      if(!Object.hasOwn(kinds,kind)||input.kind&&input.kind!==kind||input.projectId&&input.projectId!==pid)fail(400,'不能更换记录类型或项目');
      if(prev&&(prev.revision!==input.expectedRevision||prev.version!==input.expectedVersion))fail(409,'该记录已变化，请重新载入');
      if(!prev&&action!=='save'||prev&&prev.archived!==(action==='restore'))fail(409,'请核对归档状态');
      if(agent&&(action!=='submit'||kind!=='assignment'||prev?.data.target!=='agent'))fail(403,'数字员工只能提交受托成果');
      const id=prev?.id??(kind==='profile'?hashOf(['profile',pid]):token).slice(0,32);
      if(!prev&&select.get(HEAD,'sales:'+id))fail(409,'已有该项目档案，请编辑或恢复');
      const taskId=prev?.taskId??str(input.taskId);
      if(prev&&input.taskId!==undefined&&input.taskId!==prev.taskId)fail(400,'不能替换原关联任务');
      const task=taskId?tasks.get(taskId):null;
      if(!prev&&taskId&&(!sameTask(task,pid)||task.revision!==input.taskRevision))fail(409,'请核对关联任务和项目');
      const r={...(prev?structuredClone(prev):{id,kind,projectId:pid,taskId,phase:initial[kind],createdAt:now,archived:false}),
        revision:(prev?.revision||0)+1,updatedAt:now,version:hashOf([prev?.version,token,signature])};
      const note=str(input.note,6000);
      if(action==='save'){
        if(!editable.includes(r.phase))fail(409,'请先退回再修改原始内容');
        r.title=kind==='profile'?'项目档案':str(input.title,240,true);
        r.data=validateFields(kind,input.data,today);
        if(kind==='log'&&r.data.visibility==='personal'&&taskId)fail(400,'个人备忘不写入任务进展，请先选择仅关联项目');
        if(kind==='log'&&prev&&prev.data.visibility!==r.data.visibility)fail(400,'不能更改已保存记录的可见范围');
        if(r.data.basisId&&basisStatus(r,all(pid))?.changed)fail(409,'依据已更新，请选择最新项目记录');
        const link=r.data.promiseId||r.data.supersedes;
        if(link){
          const parent=get(link);
          if(parent.archived||parent.data.visibility==='personal'||parent.projectId!==pid||parent.kind!==(kind==='log'?'log':'promise')||parent.id===r.id)
            fail(409,'请核对关联的承诺或原结论');
          if(kind==='log'){
            const visited=new Set([id]);
            for(let current=parent;current;current=current.data.supersedes?get(current.data.supersedes):null){
              if(visited.has(current.id))fail(409,'不能循环替代结论');
              visited.add(current.id);
            }
            if(all(pid).some(other=>other.id!==id&&!other.archived&&other.data.supersedes===link))fail(409,'该结论已经更新');
          }
        }
        r.refs=sources.resolve(pid,input.refs??[],true);
      }else if(action==='archive'||action==='restore')r.archived=action==='archive';
      else if(action==='align'){
        const current=basisStatus(r,all(pid));
        if(!current?.changed||current.missing||!['open','delivered'].includes(r.phase)||current.version!==input.basisVersion)
          fail(409,'依据已变化，重新载入后再核对');
        if(!note)fail(400,'请说明新依据对承诺的影响');
        r.data.basisId=current.id;
        r.data.basisVersion=current.version;
      }
      else{
        if(['deliver','confirm'].includes(action)&&r.data.basisId&&basisStatus(r,all(pid))?.changed)
          fail(409,'原承诺依据已经变化，请先复核');
        if(['submit','deliver','confirm','approve','review','pass'].includes(action)){
          const current=view(r);
          if(current.taskLost||current.refs.some(ref=>ref.stale)||current.receipt?.stale&&action==='approve')fail(409,'请先核对失效的任务或来源');
        }
        transition(r,{action,note,due:input.due},today);
      }
      if(input.receipt){
        const allowed=kind==='assignment'?['accept','submit','decline','reschedule']:kind==='promise'?['deliver','confirm']:[];
        if(input.receipt.kind!=='message'||!allowed.includes(action)||r.data.target==='agent'||agent)fail(400,'请核对回执来源');
        r.receipt=sources.resolve(pid,[input.receipt],true)[0];
        const duplicate=db.prepare("SELECT 1 FROM audit_logs WHERE operation=? AND entity_type='sales' AND json_extract(detail_json,'$.receipt.id')=? AND (entity_id<>? OR json_extract(detail_json,'$.action')=?)").get(EVENT,r.receipt.id,id,action);
        if(duplicate)fail(409,'该消息已作为回执处理，请查看历史记录');
      }
      else if(action==='submit')delete r.receipt;
      if(kind==='assignment'&&r.data.target==='person'&&['accept','submit','decline','reschedule'].includes(action)){
        const ids=receiptCodes([note,input.receipt?.quote].filter(Boolean).join('\n'));
        if(ids.length&&(!ids.includes(codeFor(id))||ids.length!==1))fail(409,'回执编号与协作单不一致');
      }
      if(['save','archive','restore'].includes(action))progress(r,prev,task,input.taskRevision,now);
      const event={id,action,note,actor,at:now,phase:r.phase,revision:r.revision,version:r.version,due:r.data.due,
        receipt:input.receipt?r.receipt:undefined,signature,snapshot:{title:r.title,data:r.data,archived:r.archived}};
      r.lastNote=note;
      if(!save.run('sales:'+id,HEAD,id,now,JSON.stringify(r)).changes||!save.run(eventId,EVENT,id,now,JSON.stringify(event)).changes)
        fail(409,'记录标识已被占用');
      return {record:view(r),replayed:false};
    });
  }
  return {all,get,project,view,write,history,suggest};
}
