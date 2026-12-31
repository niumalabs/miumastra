import {verifyFiles} from './employee-files.mjs';
const metadata=files=>files.map(({name,size,digest})=>({name,size,digest}));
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
// One index per visible snapshot. A filtered report must never inherit a
// broader project's history. Preserve the first match in newest-first order.
export function basisLookup(entries){
  const projects=new Map();
  for(const r of entries){
    if(r.kind!=='log'&&!r.data.supersedes)continue;
    if(!projects.has(r.projectId))projects.set(r.projectId,{logs:new Map(),next:new Map()});
    const {logs,next}=projects.get(r.projectId);
    if(r.kind==='log'&&!logs.has(r.id))logs.set(r.id,r);
    const prior=r.data.supersedes;
    if(prior&&!r.archived&&!next.has(prior))next.set(prior,r);
  }
  return record=>{
    if(record.kind!=='promise'||!record.data.basisId)return;
    const project=projects.get(record.projectId);
    let basis=project?.logs.get(record.data.basisId);
    const seen=new Set();
    while(basis&&project.next.has(basis.id)&&!seen.has(basis.id)){
      seen.add(basis.id);
      basis=project.next.get(basis.id);
    }
    if(!basis||basis.archived||basis.data.visibility==='personal')return {changed:true,missing:true};
    return {id:basis.id,title:basis.title,version:basis.version,changed:basis.version!==record.data.basisVersion};
  };
}
export const basisStatus=(record,entries)=>basisLookup(entries)(record);
const verbs={delete:'删除协作单',undelete:'恢复协作单',reassign:'改派',supplement:'补充要求',align:'复核依据',handover:'确认交接',save:'保存',archive:'归档',restore:'恢复',accept:'接单',decline:'婉拒',reschedule:'改期',submit:'提交成果',approve:'采纳',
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
    if(!record||record.purged)fail(404,'该记录不存在');
    return record;
  }
  const all=(projectId='')=>listSalesRecords(db,projectId);
  function view(record,withRefs=true,prepared,lookupBasis){
    const r={...record,code:codeFor(record.id),label:phaseNames[record.phase],type:kinds[record.kind]};
    if(r.trashed)return {id:r.id,projectId:r.projectId,kind:r.kind,title:r.title,code:r.code,type:r.type,
      phase:'deleted',createdAt:r.createdAt,taskId:'',taskNumber:null,taskLost:false,
      archived:true,trashed:true,label:'已删除',updatedAt:r.updatedAt,revision:r.revision,version:r.version,data:{},refs:[]};
    const task=r.taskId?tasks.get(r.taskId):null;
    if(task?.deletedAt&&task.projectId===r.projectId)r.deletedTaskNumber=task.number;
    r.taskNumber=sameTask(task,r.projectId)?task.number:null;
    r.taskLost=!!r.taskId&&!r.taskNumber;
    if(r.data.basisId)r.basis=lookupBasis?lookupBasis(r):basisStatus(r,all(r.projectId));
    if(r.kind==='assignment'&&r.data.upstreamId){
      const source=stored(select.get(HEAD,'sales:'+r.data.upstreamId));
      const ok=source&&source.projectId===r.projectId&&source.taskId===r.taskId&&source.phase==='approved'&&!source.archived;
      r.upstream={code:codeFor(r.data.upstreamId),changed:!ok||source.version!==r.data.upstreamVersion};
    }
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
  function file({id,version,digest}){
    const r=get(id);
    project(r.projectId);
    if(r.kind!=='assignment'||r.trashed||!Number.isSafeInteger(version)||version<1||
       typeof digest!=='string'||!/^[0-9a-f]{64}$/.test(digest))fail(404,'文件不可用');
    const event=stored(db.prepare(`SELECT detail_json FROM audit_logs WHERE entity_type='sales'
      AND entity_id=? AND operation=? AND json_extract(detail_json,'$.action')='submit'
      AND json_extract(detail_json,'$.deliveryVersion')=? ORDER BY rowid DESC LIMIT 1`).get(id,EVENT,version));
    const found=event?.files?.find(f=>f.digest===digest);
    if(!found)fail(404,'未找到该版文件，请检查同步状态');
    const [checked]=verifyFiles([found]);
    if(checked.digest!==digest)fail(409,'文件校验未通过');
    return checked;
  }
  function history({id}){
    const r=get(id);
    project(r.projectId);
    if(r.trashed)fail(409,'请先恢复协作单');
    const items=db.prepare("SELECT detail_json FROM audit_logs WHERE entity_type='sales' AND entity_id=? AND operation=? ORDER BY occurred_at DESC,rowid DESC LIMIT 100").all(id,EVENT).map(stored);
    const prepared=sources.prepare(items.flatMap(item=>item.receipt?[item.receipt]:[]));
    return {items:items.map(({action,phase,actor,note,at,revision,due,version,receipt,snapshot,deliveryVersion,files,run})=>({
      ...(run?{run,files:metadata(files)}:{}),
      action:verbs[action],phase:phaseNames[phase],actor,note,at,revision,due,version,snapshot,deliveryVersion,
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
  function purge(input){
    allow(input,['id','expectedRevision','expectedVersion','confirmed']);
    if(input.confirmed!==true)fail(400,'请确认永久删除协作单');
    return inTransaction(db,()=>{
      const record=get(input.id);
      project(record.projectId);
      if(record.kind!=='assignment'||!record.trashed||!record.archived)fail(409,'只能永久删除已移入回收站的协作单');
      if(record.revision!==input.expectedRevision||record.version!==input.expectedVersion)fail(409,'协作单已变化，请重新载入');
      const {id}=record;
      // Reserve the ID against retries of the original create, without retaining any order content.
      if(!save.run('sales:'+id,HEAD,id,clock(),JSON.stringify({id,purged:true})).changes)fail(409,'协作单已变化，请重新载入');
      db.prepare("DELETE FROM audit_logs WHERE entity_type='sales' AND entity_id=? AND operation=?").run(id,EVENT);
      return {id};
    });
  }
  function write(input,{actor='本人',agent=false,handback}={}){
    allow(input,['requestId','id','action','kind','projectId','title','data','refs','taskId','taskRevision','expectedRevision','expectedVersion','note','receipt','due','basisVersion','attachProject','confirmTransfer']);
    const {action='save',requestId}=input;
    if(['reassign','supplement'].includes(action)||!Object.hasOwn(verbs,action)||typeof requestId!=='string'||!/^[A-Za-z0-9_-]{12,100}$/.test(requestId))fail(400,'请核对操作或请求标识');
    const token=hashOf([actor,requestId]),signature=hashOf(handback?[input,handback.run,metadata(handback.files)]:input);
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
      if(agent&&(action!=='submit'||kind!=='assignment'||prev?.data.target!=='agent'))fail(403,'数字员工只能提交受托成果');
      const trashAction=action==='delete'||action==='undelete';
      if(trashAction){
        if(!prev||kind!=='assignment'||!!prev.trashed!==(action==='undelete'))fail(409,'请核对协作单的删除状态');
      }else if(!prev&&action!=='save'||prev&&(prev.trashed||prev.archived!==(action==='restore')))fail(409,'请核对归档状态');
      const id=prev?.id??(kind==='profile'?hashOf(['profile',pid]):token).slice(0,32);
      if(!prev&&select.get(HEAD,'sales:'+id))fail(409,'已有该项目档案，请编辑或恢复');
      const taskId=prev?.taskId??str(input.taskId);
      if(prev&&input.taskId!==undefined&&input.taskId!==prev.taskId)fail(400,'不能替换原关联任务');
      let task=taskId?tasks.get(taskId):null;
      if(input.attachProject===true){
        if(prev||agent||kind!=='assignment'||!task||task.deletedAt||task.projectId||task.revision!==input.taskRevision)
          fail(409,'只能在新委派中为尚未归属的任务选择项目');
        task=tasks.update(taskId,{projectId:pid},{expectedRevision:task.revision,actor:'web'});
      }
      if(!prev&&taskId&&(!sameTask(task,pid)||(input.attachProject!==true&&task.revision!==input.taskRevision)))fail(409,'请核对关联任务和项目');
      const r={...(prev?structuredClone(prev):{id,kind,projectId:pid,taskId,phase:initial[kind],createdAt:now,archived:false}),
        revision:(prev?.revision||0)+1,updatedAt:now,version:hashOf([prev?.version,token,signature])};
      const note=str(input.note,6000);
      if(action==='save'){
        if(!editable.includes(r.phase)&&!(kind==='assignment'&&['accepted','declined','rework'].includes(r.phase)))fail(409,'请先退回再修改原始内容');
        r.title=kind==='profile'?'项目档案':str(input.title,240,true);
        r.data=validateFields(kind,input.data,today);
        if(kind==='assignment'){
          if(prev){
            const redirect=['target','owner','role','mode','modelKey'].some(k=>(prev.data[k]||'')!==r.data[k]);
            if(redirect||prev.phase==='declined'){
              const copied=input.refs?.length&&prev.refs.some(old=>input.refs.some(ref=>ref.kind===old.kind&&ref.id===old.id));
              if(redirect&&(copied||r.data.handoff)&&input.confirmTransfer!==true)
                fail(409,'改派时请重新确认原摘录的共享范围');
              r.phase='offered';
              delete r.receipt;
              delete r.review;
              delete r.delivery;
              delete r.files;
              delete r.run;
            }
          }
          const {upstreamId,upstreamVersion}=r.data;
          if(prev&&((prev.data.upstreamId||'')!==upstreamId||(prev.data.upstreamVersion||'')!==upstreamVersion))fail(409,'不能更换接力来源');
          if(upstreamId||upstreamVersion){
            const p=get(upstreamId);
            if(p.kind!=='assignment'||p.phase!=='approved'||p.archived||p.projectId!==pid||p.version!==upstreamVersion||p.taskId!==taskId||view(p).taskLost)
              fail(409,'接力来源已变化，请核对采纳的成果');
          }
        }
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
      }else if(action==='delete'){
        // Keep deleted orders outside every active view, including older clients and MCP.
        r.trashed=true;
        r.wasArchived=r.archived;
        r.archived=true;
      }else if(action==='undelete'){
        r.archived=!!r.wasArchived;
        delete r.wasArchived;
        delete r.trashed;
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
          if(current.taskLost||current.upstream?.changed||current.refs.some(ref=>ref.stale)||current.receipt?.stale&&action==='approve')fail(409,'请先核对失效的任务或来源');
        }
        transition(r,{action,note,due:input.due},today);
        if(action==='submit'){
          r.deliveryVersion=(prev.deliveryVersion??(prev.delivery?1:0))+1;
          delete r.files;
          delete r.run;
          if(handback){
            if(!agent||handback.run?.engine!==r.data.mode)fail(409,'执行渠道不匹配');
            r.run=handback.run;
            r.files=metadata(handback.files);
          }
        }
        if(action==='approve')r.approvedAt=now;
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
      const operation=prev&&kind==='assignment'&&action==='save'?
        (r.phase==='offered'&&(prev.phase!=='offered'||prev.data.owner!==r.data.owner||prev.data.role!==r.data.role||prev.data.target!==r.data.target)?'reassign':'supplement'):action;
      const event={id,files:handback?.files,run:handback?.run,action:operation,deliveryVersion:action==='submit'?r.deliveryVersion:undefined,note,actor,at:now,phase:r.phase,revision:r.revision,version:r.version,due:r.data.due,
        receipt:input.receipt?r.receipt:undefined,signature,snapshot:{title:r.title,data:r.data,archived:r.archived}};
      if(!trashAction)r.lastNote=note;
      if(!save.run('sales:'+id,HEAD,id,now,JSON.stringify(r)).changes||!save.run(eventId,EVENT,id,now,JSON.stringify(event)).changes)
        fail(409,'记录标识已被占用');
      return {record:view(r),replayed:false};
    });
  }
  return {all,get,project,view,write,purge,file,history,suggest};
}
