import {randomBytes,randomUUID,hkdfSync} from 'node:crypto';
import {execFile} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,readdirSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {createCloudJournal} from './icloud-journal.mjs';

const request='00000000-0000-4000-8000-000000000001';
const reply='00000000-0000-4000-8000-000000000002';
const receipt='00000000-0000-4000-8000-000000000003';

function identity(local) {
  const path=join(local,'icloud-trial-device');
  try { writeFileSync(path,randomUUID(),{flag:'wx',mode:0o600}); }
  catch(err){ if(err.code!=='EEXIST') throw err; }
  if(!lstatSync(path).isFile()) throw Error('device');
  return readFileSync(path,'utf8');
}

// Only fixed synthetic messages. No access to the workspace database or user content.
const cloudRoot=()=>join(homedir(),'Library/Mobile Documents/com~apple~CloudDocs');
const pending=new Set();
function fetchCloudFile(path){
  if(process.platform!=='darwin'||pending.has(path))return;
  pending.add(path);
  execFile('/usr/bin/brctl',['download',path],{timeout:12000},()=>pending.delete(path));
}

export function cloudTrial(local,body,drive=cloudRoot(),fetchFile=fetchCloudFile) {
  try{return exchange(local,body,drive,fetchFile);}
  catch(error){
    const reason=error.code||error.message;
    const messages={
      EACCES:'没有读写权限。请在系统设置中允许启动罗盘的应用访问 iCloud 云盘。',
      EPERM:'系统拒绝访问。请在系统设置 → 隐私与安全性 → 文件与文件夹中检查云盘权限。',
      ENOSPC:'可用空间不足，请检查本机和 iCloud 容量。',
      EROFS:'测试目录为只读，请检查云盘写入权限。',
      drive:'未找到 iCloud 云盘，请先在系统设置中开启「同步此 Mac」。',
      files:'测试记录校验失败。请在访达中确认测试文件完整，或重新创建测试码。',
      conflict:'出现多份测试回执，请重新创建测试码，仅在另一台设备加入一次。',
      device:'本机测试标识无效，请检查工作区权限。'
    };
    const label=Object.hasOwn(messages,reason)?messages[reason]:'测试未完成，请重试。';
    const diagnostic=/^E[A-Z0-9_]{2,30}$/.test(error.code||'')?'（'+error.code+'）':'';
    return {error:label+diagnostic};
  }
}

function exchange(local,body,drive,fetchFile) {
  const code=body?.action==='create'?randomBytes(16).toString('hex'):body?.code;
  if(typeof code!=='string'||!/^[a-f0-9]{32}$/.test(code))return {error:'请填写第一台 Mac 上的完整测试码。'};
  const device=identity(local);
  const derive=label=>Buffer.from(hkdfSync('sha256',Buffer.from(code,'hex'),'niuma-trial-v1',label,32));
  const workspace=derive('folder').toString('hex').slice(0,32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
  if(!lstatSync(drive,{throwIfNoEntry:false})?.isDirectory())throw Error('drive');
  const root=join(drive,'Niuma-Sync-Test');
  const dir=join(root,workspace);
  if(body.action==='create')mkdirSync(root,{recursive:true,mode:0o700});
  const folder=lstatSync(root,{throwIfNoEntry:false});
  if(!folder)return {code,state:'waiting'};
  if(!folder.isDirectory())throw Error('drive');
  const room=lstatSync(dir,{throwIfNoEntry:false});
  if(!room&&body.action!=='create')return {code,state:'waiting'};
  if(room){
    if(!room.isDirectory())throw Error('files');
    for(const name of readdirSync(dir)){
      const match=/^\.([a-f0-9-]{36}\.nm1)\.icloud$/.exec(name);
      if(!match&&!/^[a-f0-9-]{36}\.nm1$/.test(name))continue;
      const path=join(dir,match?match[1]:name);
      const stat=lstatSync(path,{throwIfNoEntry:false});
      if(stat&&!stat.isFile())throw Error('files');
      if(!stat||stat.size===0||(process.platform==='darwin'&&stat.blocks===0)){
        fetchFile(path);
        return {code,state:'downloading'};
      }
    }
  }
  const db=new DatabaseSync(':memory:');
  try {
    const journal=createCloudJournal({root,workspace,key:derive('journal'),device,db});
    const check=()=>{
      const result=journal.sync();
      if(result.failed.length||result.waiting)throw Error('files');
    };
    check();
    const read=id=>{
      const rows=journal.heads(id);
      if(rows.length>1)throw Error('conflict');
      return rows[0];
    };
    const send=(id,parent)=>{
      journal.commit(id,{parent});
      check();
    };
    const first=read(request);
    if(!first){
      if(body.action==='create')send(request,null);
      return {code,state:body.action==='create'?'sent':'waiting'};
    }
    const second=read(reply);
    if(!second){
      if(first.device===device)return {code,state:'sent'};
      send(reply,first.id);
      return {code,state:'replied'};
    }
    if(second.value?.parent!==first.id||second.device===first.device)throw Error('reply');
    const last=read(receipt);
    if(first.device===device){
      if(!last)send(receipt,second.id);
      else if(last.device!==device||last.value?.parent!==second.id)throw Error('receipt');
      return {code,state:'verified'};
    }
    if(second.device!==device)return {error:'该测试码已被另一台设备使用，请重新创建。'};
    return {code,state:last?.device===first.device&&last.value?.parent===second.id?'verified':'replied'};
  } finally { db.close(); }
}
