import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,chmodSync,copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {atomic,cloudFiles,digest,directory,stat} from './cloud-files.mjs';
import {cloudMerge} from './cloud-merge.mjs';

const keyPattern=/^[A-Za-z0-9_-]{43}$/;
const proofScript=`ObjC.import("Foundation");
function run(a){
 const u=$.NSURL.fileURLWithPath(a[0]),v=Ref();
 return u.getResourceValueForKeyError(v,$.NSURLUbiquitousItemIsUploadedKey,null)&&ObjC.unwrap(v[0])?"yes":"no"
}`;
export function uploaded(path){
  if(process.platform!=='darwin')return false;
  try{return execFileSync('/usr/bin/osascript',['-l','JavaScript','-e',proofScript,path],
    {timeout:2500,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()==='yes';}
  catch{return false;}
}
function backup(db,local){
  const name='before-sync-'+randomUUID();
  const folder=directory(join(local,name),true);
  const path=join(folder,'workspace.sqlite');
  db.prepare('VACUUM INTO ?').run(path);
  chmodSync(path,0o600);
  const blobs=directory(join(folder,'blobs'),true);
  for(const {digest:id} of db.prepare('SELECT DISTINCT digest FROM attachments').iterate()){
    if(!/^[a-f0-9]{64}$/.test(id))throw Error('附件标识异常');
    const file=join(directory(join(local,'blobs')),id);
    if(!stat(file)?.isFile()||digest(readFileSync(file))!==id)throw Error('本地附件缺失，未开始同步');
    copyFileSync(file,join(blobs,id));
  }
  if(stat(join(local,'READY.json')))copyFileSync(join(local,'READY.json'),join(folder,'READY.json'));
  return name;
}

// Lease is conditional on a recently uploaded heartbeat. Sleep and upload failures expire it.
export function canLead({side,now,proof,peer,started,paired,wasLeader}){
  if(!proof||now-proof>75000||proof>now)return false;
  if(!peer)return !paired&&side===0;
  const age=now-peer.time;
  if(!Number.isSafeInteger(peer.time)||age< -15000)return false;
  if(side===1)return age>=180000&&now-started>=30000;
  if(age>=180000)return wasLeader||now-started>=90000;
  return !peer.leader&&(wasLeader||peer.observed>=started);
}

export function createCloudWorkspace({db,local,clock=Date.now,drive=join(homedir(),'Library/Mobile Documents/com~apple~CloudDocs'),
  verify=uploaded,onRole=()=>{},models}){
  const configPath=join(local,'cloud-pair-v2.json');
  let config,merge,timer,started=clock(),proof=0,leader=false,peer,last=0,error='',busy=false,broken=false;
  let checked=0,confirmed=0;
  const persist=()=>atomic(configPath,JSON.stringify(config));
  function init(){
    if(!keyPattern.test(config.secret)||![0,1].includes(config.side))throw Error('配对信息异常');
    merge=cloudMerge(db,digest(Buffer.from(config.secret,'base64url')).slice(0,32),config.side);
  }
  try{
    const file=stat(configPath);
    if(file){
      if(!file.isFile()||file.mode&0o077)throw Error('配置权限异常');
      config=JSON.parse(readFileSync(configPath,'utf8'));
      init();
    }
  }catch{broken=true;error='本机配对配置损坏或权限异常，后台任务已暂停';}
  function active(){
    return !broken&&(!config||(!config.paused&&leader&&!error&&clock()>=proof&&clock()-proof<=75000));
  }
  function role(value){
    if(leader===value)return;
    leader=value;
    onRole(value);
  }
  function pref(id){
    const row=db.prepare('SELECT value FROM cloud_preferences WHERE id=?').get(id);
    return row&&JSON.parse(row.value);
  }
  function put(id,value){
    db.prepare('INSERT OR REPLACE INTO cloud_preferences VALUES(?,?)').run(id,JSON.stringify(value));
  }
  function syncRoutes(incoming){
    if(!models)return;
    const {providers,defaultRoute,routes,readError}=models.status();
    if(readError)return;
    const current={defaultRoute,routes};
    if(!incoming){
      if(providers.length&&JSON.stringify(current)!==config.modelStamp){
        put('routes',current);
        config.modelStamp=JSON.stringify(current);
        persist();
      }
      return;
    }
    const wanted=pref('routes');
    if(!wanted||JSON.stringify(wanted)===JSON.stringify(current))return;
    const all=[wanted.defaultRoute,...Object.values(wanted.routes)].filter(Boolean);
    if(!all.every(r=>providers.some(p=>p.id===r.providerId&&p.models.includes(r.model))))return;
    models.save({...wanted,providers:providers.map(p=>({...p,apiKey:''}))});
    config.modelStamp=JSON.stringify(wanted);persist();
  }
  function cycle(closing=false){
    if(broken||!config||config.paused||busy)return;
    busy=true;
    try{
      const now=clock(),{side,secret,device}=config;
      if(last&&(now<last||now-last>75000)){role(false);started=now;proof=0;}
      const files=cloudFiles(drive,local,secret,false);
      const mine='heartbeat-'+side,other='heartbeat-'+(1-side);
      const prior=files.read(mine);
      if(last&&!prior)throw Error('本机心跳文件缺失，请检查 iCloud 云盘');
      if(prior&&prior.time>now+15000)throw Error('本机时间回退，请校准系统时间');
      if(prior&&prior.device!==device)throw Error('该设备位置已被占用，已暂停');
      if(prior&&prior.time>=started&&prior.time>proof&&verify(files.path(mine)))proof=prior.time;
      peer=files.read(other);
      if(config.peer&&(!peer||peer.device!==config.peer))throw Error('对端心跳缺失或设备身份变化');
      if(peer&&!config.peer){config.peer=peer.device;persist();}
      if(peer&&(!Number.isSafeInteger(peer.seq)||peer.seq<1||!Number.isSafeInteger(peer.time)||!Number.isSafeInteger(peer.seen)||peer.seen<0||peer.time>now+15000))throw Error('请校准两端时间并检查同步版本');
      if(side===1&&!peer)throw Error('等待首选设备发布同步数据');
      syncRoutes(false);
      let state=merge.publish(files);
      if(prior&&prior.seq>state.seq||peer&&(peer.seq<state.seen||peer.seen>state.seq||peer.seen<confirmed))throw Error('版本回退，暂停同步以保护数据');
      for(let i=0;peer&&state.seen<peer.seq&&i<25;i++){
        const delta=files.read((1-side)+'-'+(state.seen+1));
        if(!delta)throw Error('等待 iCloud 传输变更包');
        state=merge.apply(delta,files);
      }
      syncRoutes(true);
      const next=!closing&&(!peer||state.seen===peer.seq)&&canLead({side,now,proof,peer,started,paired:!!config.peer,wasLeader:leader});
      if(!next)role(false);
      const beat={device,time:now,seq:state.seq,seen:state.seen,leader:next,observed:peer?.time||0};
      if(closing||!prior||now-prior.time>=30000||prior.seq!==beat.seq||prior.seen!==beat.seen||prior.leader!==next)
        files.write(mine,beat);
      checked=state.seq;confirmed=peer?.seen||0;
      error='';last=now;
      role(next);
    }catch(err){
      error=/^[\u4e00-\u9fff]/u.test(err.message)?err.message:'同步暂停，正在重试。请检查云盘、空间和文件完整性。'+(err.code||'');
      role(false);
    }finally{busy=false;}
  }
  function status(){
    if(broken)return {broken,error};
    if(!config)return {enabled:false};
    const now=clock(),online=peer&&now-peer.time<90000;
    const verified=!!proof&&now>=proof&&now-proof<=75000&&!config.paused&&!error;
    const waitSeconds=config.side&&peer&&!online&&!active()&&verified?
      Math.max(0,Math.ceil((Math.max(peer.time+180000,started+30000)-now)/1000)):0;
    return {enabled:true,side:config.side,paused:config.paused,active:active(),peerActive:!!(online&&peer.leader),
      peerOnline:!!online,peerTime:peer?.time||0,paired:!!config.peer,last,error,backup:config.backup,
      verified,waitSeconds,checked,confirmed,conflicts:merge.conflicts(),preferences:pref('layout')};
  }
  function command(body){
    if(broken)return status();
    const {action}=body;
    if(action==='status')return status();
    if(action==='create'||action==='join'){
      if(config)throw Error('本机已配对');
      const side=action==='create'?0:1;
      const secret=side?body.code:randomBytes(32).toString('base64url');
      if(typeof secret!=='string'||!keyPattern.test(secret)||Buffer.from(secret,'base64url').toString('base64url')!==secret)throw Error('请输入完整的工作区配对码');
      const files=cloudFiles(drive,local,secret,!side);
      if(side&&!files.read('heartbeat-0'))throw Error('尚未收到首选设备心跳，请确认配对码并等待云盘同步');
      if(files.read('heartbeat-'+side))throw Error('该位置已绑定其他设备');
      const copy=backup(db,local);
      const next={side,secret,device:randomUUID(),backup:copy,paused:false};
      atomic(configPath,JSON.stringify(next));
      config=next;started=clock();onRole(false);init();
      if(body.layout&&!side)put('layout',body.layout);
      cycle();
      return {...status(),...(!side?{code:secret}:{})};
    }
    if(!config)throw Error('尚未配对');
    if(action==='versions')return {versions:merge.versions(body.id)};
    if(action==='show'&&!config.side&&!config.peer)return {code:config.secret};
    if(action==='layout'){
      if(!body.layout||typeof body.layout.workspaceName!=='string'||!body.layout.collapsed)throw Error('偏好格式错误');
      put('layout',body.layout);
      return {ok:true};
    }
    if(action==='pause'){config.paused=true;proof=0;role(false);persist();}
    else if(action==='resume'){config.paused=false;started=clock();proof=0;persist();cycle();}
    else if(action==='sync')cycle();
    else throw Error('操作不可用');
    return status();
  }
  function start(){
    if(!config&&!broken)onRole(true);
    cycle();
    timer=setInterval(cycle,15000);timer.unref();
  }
  function stop(){
    clearInterval(timer);
    cycle(true);
    role(false);
  }
  return {active,command,status,start,stop,cycle};
}
