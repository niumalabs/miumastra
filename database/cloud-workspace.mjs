import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync,chmodSync,copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {atomic,cloudFiles,digest,directory,stat} from './cloud-files.mjs';
import {cloudModels} from './cloud-models.mjs';
import {cloudLan} from './cloud-lan.mjs';
import {cloudSchedule} from './cloud-schedule.mjs';
import {deviceLink} from './cloud-devices.mjs';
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
  if(side===1)return peer.allowTakeover!==false&&age>=180000&&now-started>=30000;
  if(age>=180000)return wasLeader||now-started>=90000;
  return !peer.leader&&(wasLeader||peer.observed>=started);
}

export function createCloudWorkspace({db,local,clock=Date.now,drive=join(homedir(),'Library/Mobile Documents/com~apple~CloudDocs'),
  deviceName,lanOptions,verify=uploaded,onRole=()=>{},models,onModelChange=()=>{}}){
  const sharing=cloudModels(models,onModelChange);
  const configPath=join(local,'cloud-pair-v2.json');
  const link=deviceLink({drive,local,clock,deviceName});
  let pending,received=false;
  let config,merge,started=clock(),proof=0,leader=false,peer,last=0,error='',busy=false,broken=false;
  let checked=0,confirmed=0,confirmedAt=0,receivedAt=0,uploadedSeq=0,lastProbe=0,localRevision;
  let running=false,lan,lastDownload=0,lastDirect=0;
  const schedule=cloudSchedule({local,cycle,
    changed:()=>!!(merge&&!broken&&!config.paused&&!error&&(merge.changed()||localRevision!==models?.revision?.())),
    retrying:()=>!!(pending||config&&!config.paused&&(error||sharing.retrying()||!received||Math.max(confirmed,lan?.status().confirmed||0)<checked||!proof||clock()-proof>=45000))
  });
  const persist=()=>atomic(configPath,JSON.stringify(config));
  function updateConfig(patch){
    const next={...config,...patch};
    atomic(configPath,JSON.stringify(next));
    Object.assign(config,patch);
  }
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
    }else pending=link.pending();
  }catch{broken=true;error='本机配对配置损坏或权限异常，后台任务已暂停';}
  function active(){
    return !broken&&!pending&&(!config||(!config.paused&&leader&&!error&&clock()>=proof&&clock()-proof<=75000));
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
    if(!models||config.shareModels||config.sentModels||config.receivedModels||peer?.models?.enabled)return;
    let status;
    try{status=models.status();}catch{return;} // An unsafe local model file must not stop task delivery.
    const {providers,defaultRoute,routes,readError}=status;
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
    onModelChange();
    config.modelStamp=JSON.stringify(wanted);persist();
  }
  function bind(side,secret,layout,automatic=false){
    if(typeof secret!=='string'||!keyPattern.test(secret)||Buffer.from(secret,'base64url').toString('base64url')!==secret)throw Error('请输入完整的工作区配对码');
    const files=side?cloudFiles(drive,local,secret,false):null;
    if(side&&!files.read('heartbeat-0'))throw Error('尚未收到首选设备心跳，请确认配对码并等待云盘同步');
    if(files?.read('heartbeat-'+side))throw Error('该位置已绑定其他设备');
    const copy=backup(db,local);
    if(!side)cloudFiles(drive,local,secret,true);
    const next={side,secret,device:pending?.id||randomUUID(),backup:copy,paused:false,automatic};
    atomic(configPath,JSON.stringify(next));
    config=next;started=clock();onRole(false);
    if(pending){
      try{link.clear(pending);}catch{/* The permanent binding takes precedence on restart. */}
      pending=undefined;
    }
    init();
    if(layout&&!side)put('layout',layout);
  }
  function disconnect(){
    if(lan?.status().connected)lastDirect=clock();
    lan?.stop();lan=undefined;
  }
  function direct(files,state,manual){
    if(!running||!config.peer||lanOptions===false)return;
    const side=config.side;
    try{
      lan??=cloudLan({...lanOptions,config,clock,
        onChange(){
          lastDirect=clock();
          if(side&&lan?.status().connected)role(false);
          schedule.request();
        },
        read:seq=>files.outgoing(side,seq),
        apply(seq,data){
          if(!running||busy||error||config.paused)throw Error();
          const incoming=files.incoming(1-side,seq,data);
          // Preserve offline edits before merging. The iCloud heartbeat can lag
          // behind both peers and must retain its own rollback watermark.
          let cursor=merge.publish(files,checked);
          if(seq>cursor.seen){
            cursor=merge.apply(incoming.packet,incoming.files,cursor.announced??cursor.seen,clock());
            receivedAt=cursor.receivedAt;
          }
          checked=cursor.seq;
          schedule.request();
          return cursor;
        }
      });
      return lan.update(state,peer,manual);
    }catch{disconnect();}
  }
  function cycle(closing=false,manual=false,consent){
    if(broken||(!config&&!pending)||config?.paused||busy||closing&&pending)return;
    busy=true;
    try{
      if(pending){
        const secret=link.accept(pending);
        if(!secret){error='';return;}
        bind(1,secret,null,true);
      }
      const now=clock(),{side,secret,device}=config;
      if(last&&(now<last||now-last>75000)){role(false);started=now;proof=0;}
      const files=cloudFiles(drive,local,secret,false);
      schedule.observe(files.dir,1-side);
      link.advertise(config,files);
      if(config.grant&&!config.peer){
        atomic(join(files.dir,'grant.json'),JSON.stringify(config.grant));
        delete config.grant;persist();
      }
      const mine='heartbeat-'+side,other='heartbeat-'+(1-side);
      if(manual&&config.peer)files.download(other);
      const prior=files.read(mine);
      if(last&&!prior)throw Error('本机心跳文件缺失，请检查 iCloud 云盘');
      if(prior&&prior.time>now+15000)throw Error('本机时间回退，请校准系统时间');
      if(prior&&prior.device!==device)throw Error('该设备位置已被占用，已暂停');
      if(prior&&prior.time>=started&&prior.time>proof&&verify(files.path(mine)))proof=prior.time;
      // Publish immutable local changes even when iCloud is still downloading the remote heartbeat.
      syncRoutes(false);
      let state=merge.publish(files,prior?.seq);
      checked=state.seq;
      receivedAt=state.receivedAt||0;
      peer=files.read(other);
      if(config.peer&&(!peer||peer.device!==config.peer))throw Error('对端心跳缺失或设备身份变化');
      if(peer&&!side&&config.automatic&&peer.device!==config.approved)throw Error('设备身份与授权不匹配');
      if(peer&&!config.peer){config.peer=peer.device;persist();link.advertise(config,files);}
      if(peer&&(!Number.isSafeInteger(peer.seq)||peer.seq<1||!Number.isSafeInteger(peer.time)||!Number.isSafeInteger(peer.seen)||peer.seen<0||peer.time>now+15000))throw Error('请校准两端时间并检查同步版本');
      if(side===1&&!peer)throw Error('等待首选设备发布同步数据');
      if(peer&&now-peer.time>=90000&&!manual&&!lan?.status().connected&&(!lastDownload||now-lastDownload>=60000)){
        files.download(other);lastDownload=now;
      }
      if(peer&&(peer.seq<(state.announced??state.seen)||peer.seen>state.seq||peer.seen<confirmed))
        throw Error('版本回退，暂停同步以保护数据');
      if(peer){
        merge.acknowledge(state,peer.seq);
        if(peer.seen>confirmed)confirmedAt=peer.receivedAt||peer.time;
        confirmed=peer.seen;
      }
      // Send new local batches before probing iCloud upload progress. A
      // delayed download must not tear down an authenticated direct link.
      const addresses=closing?undefined:direct(files,state,manual);
      if(confirmed>=checked)uploadedSeq=checked;
      else if(uploadedSeq<checked&&(manual||!lastProbe||now-lastProbe>=12000)){
        lastProbe=now;
        if(verify(files.path(side+'-'+checked)))uploadedSeq=checked;
      }
      const before=state.seen;
      for(let i=0;peer&&i<25;i++){
        const name=(1-side)+'-'+(state.seen+1);
        try{
          const delta=files.read(name);
          if(!delta){
            if(state.seen>=peer.seq)break;
            files.download(name);
            if(lan)break;
            throw Error('等待 iCloud 下载第 '+(state.seen+1)+' 批变更，正在重试');
          }
          state=merge.apply(delta,files,peer.seq,now);
          receivedAt=now;
        }catch(e){
          if(!lan||e.code!=='CLOUD_PENDING')throw e;
          break;
        }
      }
      const modelBeat=sharing.exchange(files,config,peer,updateConfig,consent);
      syncRoutes(true);
      localRevision=models?.revision?.();
      if(lan&&state.seen!==before)direct(files,state,false);
      // Direct connectivity can veto takeover but can never grant a lease.
      const hold=side&&(lan?.status().connected||lastDirect&&now-lastDirect<180000);
      const next=!closing&&!hold&&(!peer||state.seen>=peer.seq)&&
        canLead({side,now,proof,peer,started,paired:!!config.peer,wasLeader:leader});
      if(!next)role(false);
      const beat={lan:addresses,models:modelBeat,device,receivedAt,name:link.name,allowTakeover:config.allowTakeover!==false,time:now,seq:state.seq,seen:state.seen,leader:next,observed:peer?.time||0};
      // Don't continually replace a heartbeat while iCloud is still uploading it.
      // Changes to role, batch or settings are always advertised immediately.
      const refresh=prior&&now-prior.time>=(prior.time>proof?60000:30000);
      if(closing||!prior||prior.time<started||JSON.stringify(prior.lan)!==JSON.stringify(beat.lan)||JSON.stringify(prior.models)!==JSON.stringify(beat.models)||refresh||prior.seq!==beat.seq||prior.seen!==beat.seen||prior.leader!==next||prior.allowTakeover!==beat.allowTakeover||prior.name!==beat.name)
        files.write(mine,beat);
      received=!!peer&&state.seen>=peer.seq;
      checked=state.seq;confirmed=peer?.seen||0;
      error='';last=now;
      role(next);
    }catch(err){
      disconnect();
      error=/^[\u4e00-\u9fff]/u.test(err.message)?err.message:'同步暂停，正在重试。请检查云盘、空间和文件完整性。'+(err.code||'');
      role(false);
    }finally{busy=false;}
  }
  function status(){
    if(broken)return {broken,error};
    if(pending)return {enabled:false,pending:true,name:link.name,error,peerName:pending.peerName,fingerprint:link.fingerprint(pending.publicKey)};
    if(!config)return {enabled:false,name:link.name};
    const direct=lan?.status();
    const now=clock(),online=!!direct?.connected||peer&&now-peer.time<90000;
    const verified=!!proof&&now>=proof&&now-proof<=75000&&!config.paused&&!error;
    const allowTakeover=(config.side?peer:config)?.allowTakeover!==false;
    const waitSeconds=allowTakeover&&config.side&&peer&&!online&&!active()&&verified?
      Math.max(0,Math.ceil((Math.max(peer.time+180000,lastDirect+180000,started+30000)-now)/1000)):0;
    return {...sharing.status(config),enabled:true,name:link.name,peerName:peer?.name,approved:!!config.approved,allowTakeover,received,
      canSetTakeover:!config.side&&(!config.peer||typeof peer?.allowTakeover==='boolean'),side:config.side,paused:config.paused,active:active(),peerActive:!!(online&&peer.leader),
      peerOnline:!!online,peerTime:peer?.time||0,paired:!!config.peer,last,error,backup:config.backup,
      verified,waitSeconds,checked,lan:direct,cloudConfirmed:confirmed,
      confirmed:Math.max(confirmed,direct?.confirmed||0),confirmedAt:direct?.confirmed>confirmed?direct.confirmedAt:confirmedAt,
      receivedAt,uploadedSeq,conflicts:merge.conflicts(),preferences:pref('layout')};
  }
  function command(body){
    if(broken)return status();
    const {action}=body;
    if(action==='status')return status();
    if(action==='inspect'){
      const result=status();
      try{
        if(!config&&!pending)result.space=link.discover();
        if(config&&!config.side&&!config.peer&&!config.paused&&!config.approved){
          const files=cloudFiles(drive,local,config.secret,false);
          if(config.automatic)result.request=link.incoming(config,files);
          else result.legacy=true;
        }
      }catch(e){result.issue=/^[一-龥]/u.test(e.message)?e.message:'暂时无法读取 iCloud 设备信息';}
      return result;
    }
    if(pending){
      if(action!=='cancel')throw Error('等待首选 Mac 同意接入');
      link.clear(pending,true);pending=undefined;error='';onRole(true);
      return status();
    }
    if(action==='enable'){
      if(config)throw Error('本机已开启同步');
      const space=link.discover();
      if((space?.group||'')!==body.group)throw Error('设备信息已变化，请刷新后重试');
      if(space){pending=link.begin(space);onRole(false);}
      else{bind(0,randomBytes(32).toString('base64url'),body.layout,true);cycle();}
      return status();
    }
    if(action==='create'||action==='join'){
      if(config)throw Error('本机已配对');
      const side=action==='create'?0:1;
      const secret=side?body.code:randomBytes(32).toString('base64url');
      bind(side,secret,body.layout);
      cycle();
      return {...status(),...(!side?{code:secret}:{})};
    }
    if(!config)throw Error('尚未配对');
    if(action==='advertise'&&!config.side&&!config.peer&&!config.paused){
      config.automatic=true;persist();cycle();return status();
    }
    if(action==='approve'&&config.automatic&&!config.side&&!config.approved&&!config.peer&&!config.paused){
      const grant=link.incoming(config,cloudFiles(drive,local,config.secret,false),body);
      if(!grant)throw Error('请求已失效，请重新开启');
      const next={...config,approved:grant.id,grant};
      atomic(configPath,JSON.stringify(next));config=next;
      cycle();return status();
    }
    if(action==='handoff'&&status().canSetTakeover&&!config.paused&&typeof body.allowed==='boolean'){
      config.allowTakeover=body.allowed;persist();cycle();return status();
    }
    if(action==='modelSync'&&!config.side&&config.peer&&!config.paused&&models?.snapshotForSync&&typeof body.allowed==='boolean'){
      updateConfig({shareModels:body.allowed});
      cycle();return status();
    }
    if(action==='adoptModels'&&config.side&&config.peer&&!config.paused){
      cycle(false,false,sharing.adopt(body.version));return status();
    }
    if(action==='versions')return {versions:merge.versions(body.id)};
    if(action==='show'&&!config.automatic&&!config.side&&!config.peer)return {code:config.secret};
    if(action==='layout'){
      if(!body.layout||typeof body.layout.workspaceName!=='string'||!body.layout.collapsed)throw Error('偏好格式错误');
      put('layout',body.layout);
      return {ok:true};
    }
    if(action==='pause'){disconnect();schedule.unwatch();config.paused=true;proof=0;role(false);persist();}
    else if(action==='resume'){config.paused=false;started=clock();proof=0;persist();cycle();}
    else if(action==='sync')cycle(false,true);
    else throw Error('操作不可用');
    return status();
  }
  function start(){
    if(!config&&!pending&&!broken)onRole(true);
    running=true;
    schedule.start();
  }
  function stop(){
    running=false;disconnect();
    cycle(true);
    schedule.stop();
    role(false);
  }
  const employeeActive=()=>active()&&(!config||config.side===0&&!merge.conflicts().length);
  // Only a temporary loss of the preferred Mac's lease may hold an existing
  // ticket. A deliberate pause, unpaired device or data conflict is a hard stop.
  function employeeWaiting(){
    return !broken&&!pending&&config?.side===0&&!config.paused&&!active()&&!merge.conflicts().length;
  }
  function employeeBlockReason(){
    if(broken)return '本机配对配置异常，请检查 iCloud 同步设置。';
    if(pending)return '两台 Mac 尚未完成配对，请先完成配对。';
    if(!config)return '';
    if(config.side!==0)return '这是备用 Mac，数字员工只在首选 Mac 上执行。';
    if(config.paused)return 'iCloud 同步已暂停，请先恢复同步。';
    if(error)return 'iCloud 同步异常，请在「iCloud 与备份」中检查并重新同步。';
    if(merge.conflicts().length)return '两台 Mac 的数据存在冲突，请先在同步详情中解决冲突。';
    if(!active())return '尚未确认首选 Mac 的主设备状态，请点击「立即同步」后重试。';
    return '';
  }
  return {active,employeeActive,employeeWaiting,employeeBlockReason,command,status,start,stop,cycle};
}
