import {createPublicKey,generateKeyPairSync,publicEncrypt,privateDecrypt,randomUUID} from 'node:crypto';
import {readdirSync,readFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {hostname} from 'node:os';
import {atomic,cloudFiles,digest,directory,stat,requestCloudDownload} from './cloud-files.mjs';

const groupPattern=/^[a-f0-9]{32}$/;
const uuid=/^[a-f0-9-]{36}$/;
const label=value=>String(value||'Mac').replace(/[\p{Cc}\p{Cf}]/gu,'').slice(0,48);
const lifetime=15*60*1000;
const fingerprint=key=>digest(key).slice(0,12).toUpperCase();
function read(folder,file,privateFile=false){
  const path=join(folder,file),s=stat(path);
  if(!s&&!stat(join(folder,'.'+file+'.icloud')))return;
  if(s&&(!s.isFile()||s.size>8192||privateFile&&(s.mode&0o077)))throw Error('设备文件权限或格式异常');
  if(!s||!s.size||process.platform==='darwin'&&!s.blocks){
    if(!privateFile)requestCloudDownload(path);
    throw Error('等待 iCloud 下载设备信息');
  }
  return JSON.parse(readFileSync(path,'utf8'));
}

// Discovery metadata is untrusted. Only an approved public key receives a wrapped group key.
export function deviceLink({local,drive,clock,deviceName=hostname().replace(/\.local$/i,'')}){
  const name=label(deviceName),file='cloud-request-v1.json';
  const root=()=>join(directory(drive),'Niuma-Sync');
  function groups(){
    const path=root();
    return stat(path)?readdirSync(directory(path)).filter(x=>groupPattern.test(x)):[];
  }
  function discover(){
    const ids=groups();
    if(!ids.length)return;
    if(ids.length>1)throw Error('发现多个同步空间，已停止自动接入。请检查两台 Mac 的同步目录。');
    const group=ids[0],dir=directory(join(root(),group));
    const info=read(dir,'primary.json');
    if(!info||info.group!==group||!uuid.test(info.owner))throw Error('等待首选 Mac 发布设备信息，请确认两端已更新并开启同步');
    const saved=pending(true);
    const resuming=saved?.cancelled&&saved.group===group&&saved.owner===info.owner&&saved.id===info.reserved;
    if(info.full&&!resuming||stat(join(dir,'heartbeat-1.nm2'))||stat(join(dir,'.heartbeat-1.nm2.icloud')))throw Error('这个同步空间已绑定两台 Mac');
    return {group,owner:info.owner,name:label(info.name)};
  }
  function advertise(config,files){
    if(config.side||!config.automatic)return;
    if(!config.peer&&groups().length!==1)throw Error('发现多个同步空间，已暂停自动接入');
    const info={group:files.group,owner:config.device,name,reserved:config.approved,full:!!(config.peer||config.approved)};
    const prior=read(files.dir,'primary.json');
    if(prior&&prior.owner!==info.owner)throw Error('首选设备身份变化，已暂停');
    if(JSON.stringify(prior)!==JSON.stringify(info))atomic(join(files.dir,'primary.json'),JSON.stringify(info));
  }
  function pending(includeCancelled=false){
    const p=read(local,file,true);
    if(p&&(!groupPattern.test(p.group)||!uuid.test(p.owner)||!uuid.test(p.id)||!p.privateKey||!p.publicKey||!Number.isSafeInteger(p.expires)))
      throw Error('本机接入请求异常');
    return p?.cancelled&&!includeCancelled?undefined:p;
  }
  function folder(p){return directory(join(directory(root()),p.group));}
  function request(dir){
    const r=read(dir,'request.json');
    if(!r||r.expires<=clock())return;
    if(!uuid.test(r.id)||!Number.isSafeInteger(r.expires)||r.expires>clock()+lifetime+15000||typeof r.publicKey!=='string')
      throw Error('接入请求无效，请在另一台 Mac 重新开启');
    return r;
  }
  function begin(space){
    const dir=folder(space);
    const saved=pending(true);
    const reuse=saved?.cancelled&&saved.group===space.group&&saved.owner===space.owner;
    const existing=request(dir);
    if(existing&&(!reuse||existing.id!==saved.id))throw Error('已有设备正在请求接入，请稍后重试');
    const {privateKey,publicKey}=reuse?saved:generateKeyPairSync('rsa',{modulusLength:2048,
      publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
    const req={group:space.group,owner:space.owner,name,id:reuse?saved.id:randomUUID(),expires:clock()+lifetime,publicKey};
    const localRequest={...req,privateKey,peerName:space.name};
    atomic(join(local,file),JSON.stringify(localRequest));
    try{atomic(join(dir,'request.json'),JSON.stringify(req));}
    catch(e){if(reuse)atomic(join(local,file),JSON.stringify(saved));else unlinkSync(join(local,file));throw e;}
    return localRequest;
  }
  function incoming(config,files,approve){
    const r=request(files.dir);
    if(!r||r.group!==files.group||r.owner!==config.device||config.peer||config.side)return;
    const item={id:r.id,name:label(r.name),fingerprint:fingerprint(r.publicKey)};
    if(config.approved&&config.approved!==item.id)throw Error('已授权另一台 Mac，等待其连接');
    if(!approve)return item;
    if(approve.id!==item.id||approve.fingerprint!==item.fingerprint)throw Error('设备请求已变化，请重新核对');
    const key=createPublicKey(r.publicKey);
    if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength!==2048)throw Error('设备公钥异常');
    const wrapped=publicEncrypt({key,oaepHash:'sha256'},Buffer.from(config.secret,'base64url')).toString('base64');
    return {id:item.id,wrapped};
  }
  function accept(p){
    const grant=read(folder(p),'grant.json');
    if(grant?.id!==p.id){
      if(clock()>=p.expires)throw Error('接入请求已过期，请取消后重新开启');
      return;
    }
    const secret=privateDecrypt({key:p.privateKey,oaepHash:'sha256'},Buffer.from(grant.wrapped,'base64'));
    if(digest(secret).slice(0,32)!==p.group)throw Error('同步空间不匹配');
    const code=secret.toString('base64url');
    if(cloudFiles(drive,local,code,false).read('heartbeat-0')?.device!==p.owner)throw Error('等待首选 Mac 身份验证');
    return code;
  }
  function clear(p,cancel=false){
    if(cancel){
      // A grant may already be in transit. Keep the private request dormant until explicit opt-in.
      atomic(join(local,file),JSON.stringify({...p,cancelled:true}));
      try{
        const dir=folder(p);
        if(read(dir,'request.json')?.id===p.id)unlinkSync(join(dir,'request.json'));
      }catch{/* Offline requests expire on the primary even if cancellation cannot propagate. */}
      return;
    }
    unlinkSync(join(local,file));
  }
  return {name,discover,advertise,pending,begin,incoming,accept,clear,fingerprint};
}
