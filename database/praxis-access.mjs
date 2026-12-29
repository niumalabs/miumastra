import {randomBytes,randomUUID} from 'node:crypto';
import {lstatSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {macCredential,matches,maxMinutes,validCapabilities,validSalesScope,pairingExpired,pairingPath,pairingRevision,
  praxisAgent,praxisHome,privateHome,proof,readPairing} from './praxis-credential.mjs';
import {fail} from './workspace-request.mjs';
import {praxisTransport} from './praxis-transport.mjs';

// There is just one managed connection per local Mac. Never select
// the user's keychain in a preview, an acceptance build or a test workspace.
export function localPraxisAccess({workspaceDirectory,clock,acceptance,tryout}){
  const home=praxisHome();
  if(acceptance||tryout||workspaceDirectory!==join(home,'workspace'))return null;
  const credential=macCredential();
  return credential?createPraxisAccess(home,credential,clock):null;
}

function permissions(record){
  const sales=record.version>=3?record.sales:undefined;
  return {reports:record.reports,write:record.version>=2&&record.write,
    drafts:record.version>=2&&record.drafts&&!sales?.projectId,
    reminders:record.version>=2&&record.reminders,...(sales?{sales}:{})};
}

function grantFor(record){
  const scope=permissions(record);
  const scoped=!!scope.sales?.projectId;
  const tasks=record.version>=4?scope.sales.tasks:!scope.sales?.only;
  const allowedReads=tasks?['list_tasks','list_catalog']:[];
  if(scope.reports&&!scoped)allowedReads.push('get_report');
  if(scope.reports)allowedReads.push('get_report_materials');
  if(scope.reminders)allowedReads.push('list_reminders');
  if(scope.reminders&&!scoped)allowedReads.push('get_reminder_settings');
  const allowedWrites=scope.write?['create_task','assign_task','record_progress','complete_task','close_task']:[];
  if(scope.drafts)allowedWrites.push('save_report_draft');
  if(scope.sales?.materials)allowedReads.push('search_materials','get_project_brief');
  if(scope.sales&&scope.sales.assignments!=='none')allowedReads.push('list_assignments');
  // Prior approvals never expose full minutes or completed handoffs.
  if(record.version===5&&scope.sales.materials)allowedReads.push('get_meeting_minutes');
  if(record.version===5&&scope.sales.assignments!=='none')allowedReads.push('list_collaboration_records');
  if(scope.sales?.assignments==='submit')allowedWrites.push('submit_assignment');
  return {agent:praxisAgent,...scope,allowedReads,allowedWrites};
}

function deadline(minutes,prior,now){
  if(minutes===null)return null;
  if(minutes==='keep'){
    if(!prior?.expiresAt||pairingExpired(prior,now))fail(409,'原授权已到期或没有截止时间，请重新选择有效期。');
    return prior.expiresAt;
  }
  if(!Number.isSafeInteger(minutes)||minutes<1||minutes>maxMinutes)fail(400,'授权有效期应为 1 分钟至 3650 天，或选择长期有效。');
  return now+minutes*60000;
}

export function createPraxisAccess(home,credential,clock=Date.now){
  const path=pairingPath(home);
  const command=join(home,process.env.NIUMA_STANDARD_APP==='1'?'standard':'launcher','开物连接.zsh');
  const transport=praxisTransport(home);
  let pending=false,offline=false,dispatch;
  function attach(server,handler){
    dispatch=handler;
    server.once('listening',()=>{
      if(status().active)transport.open(dispatch).catch(()=>{offline=true;});
    });
    server.once('close',()=>transport.close());
  }
  function identity(){
    const dir=join(home,'workspace');
    privateHome(dir);
    const s=lstatSync(join(dir,'workspace.sqlite'),{bigint:true});
    if(!s.isFile()||s.nlink!==1n||s.uid!==BigInt(process.getuid())||s.mode&0o077n)throw Error('UNSAFE_DATABASE');
    return s.ino+'-'+s.birthtimeNs;
  }
  function current(){
    const record=readPairing(home);
    if(record&&record.workspace!==identity())throw Error('WORKSPACE_CHANGED');
    return record;
  }
  function status(){
    try{
      const record=current();
      if(!record)return {command,active:false,revision:null};
      const expired=pairingExpired(record,clock());
      return {command,active:!expired,expired,revision:pairingRevision(record),...permissions(record),
        issuedAt:record.issuedAt,expiresAt:record.expiresAt??null,offline};
    }catch{return {command,active:false,invalid:true};}
  }
  function authorize(token){
    try{
      const record=current();
      const secret=Buffer.from(token,'base64url');
      if(record&&!pairingExpired(record,clock())&&secret.toString('base64url')===token&&matches(record,secret))
        return grantFor(record);
    }catch{/* Missing, unsafe or damaged local approval must never grant access. */}
    return null;
  }
  function enable(reports,stillActive){
    return configure({reports,write:false,reminders:false,drafts:false,durationMinutes:null,expectedRevision:null},stillActive);
  }
  async function configure({reports,write,reminders,drafts,durationMinutes,expectedRevision,sales},stillActive){
    if(pending)fail(409,'开物授权处理中，请稍后刷新。');
    const unified=sales!=null&&Object.hasOwn(sales,'tasks');
    if(![reports,write,reminders,drafts].every(v=>typeof v==='boolean')||
       (unified?!validCapabilities({sales,write,reminders,reports,drafts}):drafts&&(!reports||!write||sales?.projectId)))
      fail(400,'请核对开物权限与访问范围。');
    if(unified)sales={...sales};
    else if(sales!==undefined){
      if(!validSalesScope(sales)||sales.only&&(write||reports||drafts||reminders))fail(400,'请核对资料及委派权限。');
      sales={...sales};
    }
    let prior;
    try{prior=current();}catch{fail(409,'开物授权记录异常，请先清除授权。');}
    if(pairingRevision(prior)!==expectedRevision)fail(409,'开物授权已变化，请刷新授权后重试。');
    deadline(durationMinutes,prior,clock());
    const secret=randomBytes(32);
    const id=randomUUID();
    const temp=path+'.'+id;
    let saved=false;
    pending=true;
    try{
      const workspace=identity();
      if(dispatch)await transport.open(dispatch).catch(()=>fail(409,'无法建立本机连接，请检查罗盘目录权限。'));
      offline=false;
      await credential('add',id,secret);
      saved=true;
      if(!stillActive())fail(401,'会话已结束，请重新打开罗盘后授权。');
      privateHome(home);
      if(workspace!==identity()||pairingRevision(current())!==expectedRevision)
        fail(409,'工作区或开物授权已变化，请刷新后重试。');
      const issuedAt=clock();
      const expiresAt=deadline(durationMinutes,prior,issuedAt);
      const record={version:unified?(sales.extended?5:4):sales?3:2,id,workspace,issuedAt,expiresAt,write,reports,drafts,reminders,...(sales?{sales}:{})};
      record.digest=proof(record,secret);
      // Keep the old approval usable up to an atomic swap. A connection
      // established with a read-only credential never inherits write access.
      writeFileSync(temp,JSON.stringify(record),{mode:0o600,flag:'wx',flush:true});
      renameSync(temp,path);
    }catch(error){
      try{unlinkSync(temp);}catch{/* No published record. */}
      if(saved)await credential('remove',id).catch(()=>{});
      if(error.status)throw error;
      fail(409,'无法保存开物授权。请检查本机目录权限，解锁登录钥匙串后重试。');
    }finally{secret.fill(0);pending=false;}
    if(prior)return credential('remove',prior.id).then(()=>true,()=>false);
    return true;
  }
  // Invalidate on disk before touching Keychain. A locked keychain cannot
  // postpone revocation. A later pairing always uses a fresh ID and secret.
  function revoke(expectedRevision){
    if(pending)fail(409,'开物授权处理中，请稍后重试。');
    let id;
    let record;
    try{record=readPairing(home);id=record?.id;}catch{/* Permit removal of a corrupt record only in the private app directory. */}
    if(expectedRevision!==undefined&&pairingRevision(record)!==expectedRevision)fail(409,'开物授权已变化，请刷新授权后重试。');
    try{
      privateHome(home);
      unlinkSync(path);
    }catch(e){if(e.code!=='ENOENT')fail(409,'无法撤销开物授权，请检查本机罗盘目录权限。');}
    if(id)return credential('remove',id).then(()=>true,()=>false);
    return Promise.resolve(true);
  }
  return {attach,status,authorize,enable,configure,revoke,reserved:()=>pending||status().active};
}
