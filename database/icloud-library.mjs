// Independent, portable snapshots. No heartbeat, device slot, or shared SQLite files.
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {closeSync,constants,fstatSync,openSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {atomic,directory,digest,stat} from './cloud-files.mjs';
import {uploaded} from './cloud-workspace.mjs';
import {exportWorkspaceBackup,previewWorkspaceBackup,workspaceBackupLimit} from './workbench-json-backup.mjs';

const hour=3600000;
const validName=/^(?:manual-\d{13}-[a-f0-9]{12}|auto-[0-6])\.nmbackup$/;
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
function keyFor(code){
  if(typeof code!=='string'||!/^NM1-[\w-]{43}$/.test(code))fail('请输入以 NM1- 开头的完整恢复码。',400);
  const key=Buffer.from(code.slice(4),'base64url');
  if(key.toString('base64url')!==code.slice(4))fail('恢复码格式有误。',400);
  return key;
}
function readFile(file,max,privateFile=false){
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const info=fstatSync(fd);
    if(!info.isFile()||info.size>max||privateFile&&(info.mode&0o077||info.nlink!==1||info.uid!==process.getuid()))
      fail('文件权限或大小异常，请检查资料库。');
    return readFileSync(fd);
  }finally{closeSync(fd);}
}
const aad=name=>Buffer.from('niuma/library/v1/'+name);
function seal(key,name,bytes){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(aad(name));
  return Buffer.concat([iv,cipher.update(gzipSync(bytes,{level:3})),cipher.final(),cipher.getAuthTag()]);
}
function unseal(key,name,bytes){
  try{
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    cipher.setAAD(aad(name));
    cipher.setAuthTag(bytes.subarray(-16));
    const raw=Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
    return gunzipSync(raw,{maxOutputLength:workspaceBackupLimit});
  }catch{fail('备份解密或完整性校验失败。请核对恢复码，或选择其他版本。',422);}
}
export function createICloudLibrary({db,local,clock=Date.now,verify=uploaded,
  drive=join(homedir(),'Library/Mobile Documents/com~apple~CloudDocs')}){
  const configFile=join(local,'icloud-library-v1.json');
  let timer,lastCheck=0,error='';
  function config(){
    if(!stat(configFile))return null;
    try{
      const value=JSON.parse(readFile(configFile,4096,true));
      keyFor(value.code);
      if(typeof value.auto!=='boolean'||!Number.isInteger(value.slot)||value.slot<0||value.slot>6||
        (value.last&&!validName.test(value.last.name)))throw Error();
      return value;
    }catch{fail('本机恢复码文件或权限异常，已停止写入。请保留原文件。');}
  }
  const persist=c=>atomic(configFile,JSON.stringify(c));
  function folder(key,create=false){
    const root=join(directory(drive),'牛马罗盘');
    const dir=join(directory(root,create),'资料库');
    const path=join(directory(dir,create),digest(key).slice(0,24));
    return directory(path,create);
  }
  function status(){
    const c=config(),last=c?.last;
    let ready=false;
    try{ready=!!stat(drive)?.isDirectory();}catch{/* The recovery code remains available offline. */}
    const result={ready,auto:!!c?.auto,hasCode:!!c,last,error};
    if(last&&result.ready){
      try{
        const path=join(folder(keyFor(c.code)),last.name);
        const info=stat(path);
        result.missing=!info?.isFile()||info.size!==last.size;
        result.uploaded=!result.missing&&verify(path);
      }catch{result.missing=true;}
    }
    return result;
  }
  function save(automatic=false){
    const c=config()??{code:'NM1-'+randomBytes(32).toString('base64url'),auto:false,slot:0};
    const key=keyFor(c.code),dir=folder(key,true);
    const backup=exportWorkspaceBackup(db,local);
    const data=Buffer.from(JSON.stringify(backup)),hash=digest(data);
    if(automatic&&c.hash===hash&&c.last){
      const info=stat(join(dir,c.last.name));
      if(info?.isFile()&&info.size===c.last.size&&info.mtimeMs===c.mtime)return;
    }
    // Refuse to publish a snapshot that cannot be restored into a fresh workspace.
    previewWorkspaceBackup(backup);
    const stamp=clock();
    const name=automatic?'auto-'+c.slot+'.nmbackup':'manual-'+stamp+'-'+randomBytes(6).toString('hex')+'.nmbackup';
    const path=join(dir,name),bytes=seal(key,name,data);
    // Never publish an encrypted file before its key is safely on this device.
    if(!stat(configFile))writeFileSync(configFile,JSON.stringify(c),{flag:'wx',flush:true,mode:0o600});
    atomic(path,bytes);
    if(!readFile(path,workspaceBackupLimit+1024*1024).equals(bytes))fail('写入后校验失败，请重试。');
    if(automatic)c.slot=(c.slot+1)%7;
    c.hash=hash;c.mtime=stat(path).mtimeMs;
    c.last={name,stamp,size:bytes.length};
    persist(c);
    lastCheck=stamp;error='';
  }
  function versions(code){
    const key=keyFor(code);
    let dir;
    try{dir=folder(key);}catch{fail('尚未找到资料库。请核对恢复码和 iCloud 账户，等待资料库下载后重试。');}
    const items=[];
    for(const name of readdirSync(dir)){
      if(!validName.test(name))continue;
      const info=stat(join(dir,name));
      if(info?.isFile())items.push({name,stamp:Math.round(info.mtimeMs),size:info.size});
    }
    if(!items.length)fail('没有找到已下载的备份。请在访达中对「牛马罗盘」选择立即下载。');
    return items.sort((a,b)=>b.stamp-a.stamp);
  }
  function load(code,name){
    const key=keyFor(code);
    if(typeof name!=='string'||!validName.test(name))fail('请选择有效的备份版本。',400);
    const path=join(folder(key),name),s=stat(path);
    if(!s?.isFile()||!s.size||process.platform==='darwin'&&!s.blocks)
      fail('请在访达中下载完整的资料库，再重试。');
    const raw=unseal(key,name,readFile(path,workspaceBackupLimit+1024*1024));
    return JSON.parse(raw.toString());
  }
  function tick(){
    try{
      if(!config()?.auto||clock()>=lastCheck&&clock()-lastCheck<hour)return;
      save(true);lastCheck=clock();error='';
    }catch(e){error=e.status?e.message:'自动保存失败，请检查 iCloud 空间和权限。';}
  }
  function command(body){
    switch(body?.action){
      case 'status':return status();
      case 'save':save();return status();
      case 'code':return {code:config()?.code??''};
      case 'versions':return {versions:versions(body.code)};
      case 'enable':
      case 'disable':{
        const c=config();
        if(!c?.last)fail('请先保存一份备份并保管好恢复码。');
        c.auto=body.action==='enable';
        persist(c);error='';
        if(c.auto)tick();
        return status();
      }
      default:fail('资料库操作无效。',400);
    }
  }
  return {command,load,tick,start(){timer=setInterval(tick,60_000);timer.unref();},stop(){clearInterval(timer);}};
}
