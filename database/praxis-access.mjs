import {randomBytes,randomUUID} from 'node:crypto';
import {lstatSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {macCredential,matches,pairingPath,praxisAgent,praxisHome,privateHome,proof,readPairing} from './praxis-credential.mjs';
import {fail} from './workspace-request.mjs';
import {praxisTransport} from './praxis-transport.mjs';

// There is just one managed, read-only connection per local Mac. Never select
// the user's keychain in a preview, an acceptance build or a test workspace.
export function localPraxisAccess({workspaceDirectory,clock,acceptance,tryout}){
  const home=praxisHome();
  if(acceptance||tryout||workspaceDirectory!==join(home,'workspace'))return null;
  const credential=macCredential();
  return credential?createPraxisAccess(home,credential,clock):null;
}

export function createPraxisAccess(home,credential,clock=Date.now){
  const path=pairingPath(home);
  const command=join(home,'launcher','开物连接.zsh');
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
      return {command,active:!!record,...record&&{reports:record.reports,issuedAt:record.issuedAt,offline}};
    }catch{return {command,active:false,invalid:true};}
  }
  function authorize(token){
    try{
      const record=current();
      const secret=Buffer.from(token,'base64url');
      if(record&&secret.toString('base64url')===token&&matches(record,secret))
        return {agent:praxisAgent,write:false,reports:record.reports,
          allowedReads:record.reports?['list_tasks','list_catalog','get_report','get_report_materials']:['list_tasks','list_catalog']};
    }catch{/* Missing, unsafe or damaged local approval must never grant access. */}
    return null;
  }
  async function enable(reports,stillActive){
    if(pending)fail(409,'开物授权处理中，请稍后刷新。');
    if(status().invalid)fail(409,'开物授权记录异常，请先清除授权。');
    if(current())fail(409,'已授权开物，请先撤销再变更范围。');
    const secret=randomBytes(32);
    const id=randomUUID();
    let saved=false;
    pending=true;
    try{
      const record={version:1,id,workspace:identity(),issuedAt:clock(),reports};
      if(dispatch)await transport.open(dispatch).catch(()=>fail(409,'无法建立本机连接，请检查罗盘目录权限。'));
      offline=false;
      record.digest=proof(record,secret);
      await credential('add',id,secret);
      saved=true;
      if(!stillActive())fail(401,'会话已结束，请重新打开罗盘后授权。');
      privateHome(home);
      if(record.workspace!==identity())fail(409,'工作区已变化，请刷新后重试。');
      writeFileSync(path,JSON.stringify(record),{mode:0o600,flag:'wx'});
    }catch(error){
      if(saved)await credential('remove',id).catch(()=>{});
      if(error.status)throw error;
      fail(409,'无法完成长期授权。请检查本机目录权限，解锁登录钥匙串后重试。');
    }finally{secret.fill(0);pending=false;}
  }
  // Invalidate on disk before touching Keychain. A locked keychain cannot
  // postpone revocation. A later pairing always uses a fresh ID and secret.
  function revoke(){
    if(pending)fail(409,'开物授权处理中，请稍后重试。');
    let id;
    try{id=readPairing(home)?.id;}catch{/* Permit removal of a corrupt record only in the private app directory. */}
    try{
      privateHome(home);
      unlinkSync(path);
    }catch(e){if(e.code!=='ENOENT')fail(409,'无法撤销开物授权，请检查本机罗盘目录权限。');}
    if(id)return credential('remove',id).then(()=>true,()=>false);
    return Promise.resolve(true);
  }
  return {attach,status,authorize,enable,revoke,reserved:()=>pending||status().active};
}
