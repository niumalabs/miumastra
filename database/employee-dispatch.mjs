import {usesModel,isRunner} from './employee-contract.mjs';
import {lstatSync,readFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {atomic} from './cloud-files.mjs';
import {inTransaction} from './sqlite.mjs';
import {beijing,hashOf} from './sales-fields.mjs';
import {fieldStore} from './fieldwork-store.mjs';
import {createEmployeeQueue} from './employee-queue.mjs';
import {employeeOrder,addressedBody} from './employee-intent.mjs';
import {fail} from './workspace-request.mjs';

const windowMs=8*3600000,limit=5;
// This file stays out of the replicated database, exports and iCloud backups.
// Restore consent only. Never restore the old execution queue or an in-flight request.
function readConsent(path){
  if(!path)return;
  const file=lstatSync(path,{throwIfNoEntry:false});
  if(!file)return;
  if(!file.isFile()||file.nlink!==1||file.size>2048||(file.mode&0o077)||
      (process.getuid&&file.uid!==process.getuid()))throw Error('unsafe consent');
  const {version,duration,roleId,projectId,stamp,start}=JSON.parse(readFileSync(path,'utf8'));
  if(version!==1||duration!=='persistent'||![roleId,projectId].every(id=>typeof id==='string'&&id.length>0&&id.length<=128)||
     typeof stamp!=='string'||!/^[a-f0-9]{64}$/.test(stamp)||!Number.isSafeInteger(start)||start<=0)throw Error('invalid consent');
  return {duration,roleId,projectId,stamp,start};
}
export function createEmployeeDispatch(db,shared,bindingId){
  const {modelSettings:models,catalog,sales,clock=Date.now,cloud,workspaceDirectory,bindingSince}=shared;
  const store=fieldStore(db,shared),queue=createEmployeeQueue(db,shared);
  const path=workspaceDirectory&&join(workspaceDirectory,'employee-dispatch.json');
  const recent=db.prepare("SELECT occurred_at FROM audit_logs WHERE operation='employee_dispatch_v1' AND occurred_at>? ORDER BY occurred_at DESC LIMIT ?");
  let grant,status='',unreadable=false;
  try{grant=readConsent(path);}catch{unreadable=true;}
  const available=()=>!cloud||cloud.employeeActive();
  function resolve(roleId,projectId,duration){
    const role=store.roleList().find(r=>r.id===roleId);
    const channel=store.channelList().find(c=>c.id===role?.defaultChannel);
    const project=catalog.listProjects().find(p=>p.id===projectId&&p.status==='active');
    if(!role||!channel||!project||channel.mode==='manual')return;
    const needsModel=usesModel(channel.mode);
    const model=needsModel?models.reportTarget('employee',role.modelKey):null;
    if(needsModel&&!model)return;
    const account=bindingId();
    if(!account||!available())return;
    // reportTarget includes a process-local revision. Persistent approval instead
    // binds to the exact effective provider, endpoint, credential and model.
    const destination=model&&duration==='persistent'?models.employeeDispatchTarget?.(role.modelKey):model?.target;
    if(model&&!destination)return;
    const stamp=hashOf([role,channel,project.id,project.name,destination,account,bindingSince?.(),...(isRunner(channel.mode)?[models.runnerImage]:[])]);
    return {stamp,role,project,model,channel};
  }
  function valid(){
    if(!grant||grant.start>clock()||(grant.duration==='session'&&grant.until<=clock()))return;
    const current=resolve(grant.roleId,grant.projectId,grant.duration);
    if(current?.stamp===grant.stamp)return current;
  }
  function quota(){
    if(grant?.duration!=='persistent')return {left:grant?.left};
    const rows=recent.all(clock()-windowMs,limit);
    return {left:limit-rows.length,nextAt:rows.length===limit?rows.at(-1).occurred_at+windowMs:undefined};
  }
  function view(){
    const ready=!!bindingId()&&available(),current=valid(),expired=grant?.duration==='session'&&grant.until<=clock();
    const progress=queue.progress(grant);
    const message=unreadable?'无法读取本机派工授权，请清除后重新设置。':
      expired?'临时授权已到期，请关闭后重新开启。':grant&&!current?
      (ready?'微信绑定或委派配置已变化，请关闭派工后重新确认。':progress||'等待首选 Mac 恢复微信连接和同步，暂不派工。'):progress||status;
    return {ready,enabled:!!current,unreadable,duration:grant?.duration,roleId:grant?.roleId,projectId:grant?.projectId,
      until:grant?.until,...quota(),status:message};
  }
  function stop(wechatOnly=false){
    grant=undefined;
    queue.stop(wechatOnly);
    status='';
  }
  function persist(next){
    try{
      if(next?.duration==='persistent'){
        if(!path)fail(409,'当前环境无法保存长期授权');
        atomic(path,JSON.stringify({version:1,...next}));
      }else if(path&&lstatSync(path,{throwIfNoEntry:false}))unlinkSync(path);
      unreadable=false;
    }catch{fail(409,'未能更新本机派工授权，请检查工作区权限后重试');}
  }
  function configure({enabled,roleId,projectId,confirmed,target,routeVersion,roleName,projectName,channelId,instruction,duration='session'}){
    if(enabled===false){persist();stop(true);return view();}
    if(!['session','persistent'].includes(duration)||unreadable)fail(409,'请重新核对派工有效期');
    const next=resolve(roleId,projectId,duration);
    if(enabled!==true||confirmed!==true||!next||next.role.routeVersion!==routeVersion||next.role.name!==roleName||
      next.role.instruction!==instruction||next.project.name!==projectName||next.channel.id!==channelId||next.model?.target!==target)
      fail(409,'请核对微信连接、项目、岗位和执行渠道后重新确认');
    if(grant&&(!valid()||roleId!==grant.roleId||projectId!==grant.projectId))
      fail(409,'派工范围已变化，请关闭后重新开启');
    const approval={roleId,projectId,stamp:next.stamp,start:grant?.start??clock(),duration};
    if(duration==='session')Object.assign(approval,{until:clock()+windowMs,left:limit});
    persist(approval);
    // Editing the term of the same live grant must not cancel work already accepted.
    if(grant){
      delete grant.until;
      delete grant.left;
      Object.assign(grant,approval);
    }else grant=approval;
    return view();
  }
  function dispatch(event,createParts,linkExisting){
    if(event.kind!=='weixin'||!/^verified-provider:[a-f0-9]{64}$/.test(event.scope)||!/^[@＠]/u.test(event.body))return;
    const hold={state:'review'};
    if(!grant||event.scope!==bindingId()||event.receivedAt>clock()||event.receivedAt<grant.start)return hold;
    const next=valid();
    if(!next||quota().left<=0)return hold;
    const {role,project,model,channel}=next;
    const raw=addressedBody(event.body,role.name,project.name);
    if(!raw)return hold;
    const body=raw.normalize('NFKC').trim();
    if(catalog.listProjects().some(p=>p.id!==project.id&&[p.name,...p.aliases||[]].some(n=>n.length>1&&body.toLowerCase().includes(n.normalize('NFKC').toLowerCase()))))return hold;
    const {draft,quote}=employeeOrder(raw,event.receivedAt,isRunner(channel.mode))||{};
    if(!draft||draft.date<beijing(clock()))return hold;
    if(draft.time&&Date.parse(draft.date+'T'+draft.time+':59+08:00')<clock())return hold;
    const key=hashOf([project.id,role.id,draft.title,draft.date,draft.time]);
    const prior=db.prepare("SELECT entity_id FROM audit_logs WHERE operation='employee_dispatch_v1' AND id=?").get('employee-dispatch:'+key);
    if(prior){
      // A second send has a new provider id. Attach only an identical source
      // to its still-active task. Never recreate deleted, changed or closed work.
      const record=db.prepare("SELECT detail_json FROM audit_logs WHERE operation='sales_record_v1' AND id=?").get('sales:'+prior.entity_id);
      const order=record&&JSON.parse(record.detail_json);
      if(!linkExisting||!order?.taskId||order.archived||order.trashed||order.projectId!==project.id||
         order.data.role!==role.name||['cancelled','declined'].includes(order.phase))return hold;
      const match=db.prepare(`SELECT 1 FROM tasks t JOIN task_sources s ON s.task_id=t.id
        JOIN messages m ON m.channel=s.source_kind AND m.source_scope=s.source_scope AND m.source_id=s.source_id
        WHERE t.id=? AND t.project_id=? AND t.deleted_at IS NULL AND t.status IN ('todo','doing','waiting')
        AND t.title=? AND t.due_date=? AND t.due_time IS ? AND m.channel='weixin'
        AND m.source_scope=? AND m.body=? AND m.deleted_at IS NULL`).get(
        order.taskId,project.id,draft.title,draft.date,draft.time||null,event.scope,event.body);
      if(!match)return hold;
      linkExisting(order.taskId);
      return {state:'linked'};
    }
    const result=inTransaction(db,()=>{
      const accepted=createParts(event,[{draft:{...draft,projectId:project.id},itemKey:'original'}]);
      if(accepted.state!=='created'||accepted.tasks.length!==1)return {accepted};
      const task=accepted.tasks[0];
      const refs=[];
      if(quote){
        const [item]=sales.sources.lookup({kind:'message',projectId:project.id,id:event.messageId},true).items;
        if(!item||item.id!==event.messageId||!item.numbers.includes(task.number))
          fail(409,'派工资料已变化，请重新确认');
        refs.push({kind:'message',id:item.id,fingerprint:item.fingerprint,quote});
      }
      const {record}=sales.records.write({kind:'assignment',requestId:key,title:task.title,projectId:project.id,
        taskId:task.id,taskRevision:task.revision,refs,data:{target:'agent',role:role.name,owner:channel.agent||channel.id,
          channel:channel.name,mode:channel.mode,modelKey:role.modelKey,due:draft.date,output:task.title,
          instruction:'项目 '+project.name+'。直接交付本次要求的成品。仅使用本单信息，缺少必要依据时说明需补充的材料，不对外发送。'}});
      db.prepare("INSERT INTO audit_logs VALUES(?,'employee_dispatch_v1','assignment',?,?,?)")
        .run('employee-dispatch:'+key,record.id,clock(),JSON.stringify({version:record.version}));
      return {accepted,record,ticket:model?queue.reserveWechat(record,grant):null};
    });
    if(result.record){
      if(grant.duration==='session')grant.left--;
      if(result.ticket)queue.schedule(result.ticket);
      status=model?'已派工，等待生成成果。':'已派工，等待授权客户端领取。';
    }
    return result.accepted;
  }
  function tick(){
    return queue.tick(g=>g===grant&&valid(),(g,message)=>{if(g===grant)status=message;});
  }
  return {dispatch,configure,view,stop,tick,cancel:queue.cancel,delegate:queue.delegate,state:queue.state,busy:queue.busy};
}
