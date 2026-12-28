// Independent, portable snapshots. No heartbeat, device slot, or shared SQLite files.
import {createDecipheriv,randomBytes} from 'node:crypto';
import {closeSync,constants,fstatSync,openSync,readFileSync,readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {atomic,directory,digest,requestCloudDownload,stat} from './cloud-files.mjs';
import {uploaded} from './cloud-workspace.mjs';
import {exportWorkspaceBackup,previewWorkspaceBackup,workspaceBackupLimit} from './workbench-json-backup.mjs';

const hour=3600000;
const folderId=/^[a-f0-9]{24}$/;
const validName=/^(v2-)?(manual-[0-9]{13}-[a-f0-9]{12}|auto-[0-6])\.nmbackup$/;
const header=Buffer.from('NIUMA2\n');
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
// Drive controls access. This checksum detects corruption, it is not encryption or authentication.
function pack(data){
  const payload=gzipSync(data,{level:3});
  return Buffer.concat([header,Buffer.from(digest(payload),'hex'),payload]);
}
function unpack(bytes){
  const payload=bytes.subarray(header.length+32);
  if(!bytes.subarray(0,header.length).equals(header)||
    bytes.subarray(header.length,header.length+32).toString('hex')!==digest(payload))fail('备份完整性校验失败，请选择其他版本。',422);
  return gunzipSync(payload,{maxOutputLength:workspaceBackupLimit});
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
function unseal(key,name,bytes){
  try{
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    cipher.setAAD(aad(name));
    cipher.setAuthTag(bytes.subarray(-16));
    const raw=Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
    return gunzipSync(raw,{maxOutputLength:workspaceBackupLimit});
  }catch{fail('旧版备份校验失败，请选择其他版本。',422);}
}
export function createICloudLibrary({db,local,clock=Date.now,verify=uploaded,download=requestCloudDownload,
  drive=join(homedir(),'Library/Mobile Documents/com~apple~CloudDocs')}){
  const configFile=join(local,'icloud-library-v2.json');
  let timer,lastCheck=0,error='';
  function config({readOnly=false}={}){
    try{
      if(!stat(configFile))return null;
      const c=JSON.parse(readFile(configFile,4096,true));
      if(typeof c.id!=='string'||!folderId.test(c.id)||typeof c.auto!=='boolean'||!Number.isInteger(c.slot)||c.slot<0||c.slot>6||
        !c.last?.name.startsWith(c.id+'/v2-')||!validName.test(c.last.name.slice(25)))throw Error();
      return c;
    }catch{
      // Loss of a local rotation setting must not prevent discovery on a replacement Mac.
      if(readOnly)return {broken:true};
      fail('本机备份设置或权限异常，已停止写入。');
    }
  }
  // Older encrypted backups remain readable only on a Mac with the original private configuration.
  function legacy(){
    const file=join(local,'icloud-library-v1.json');
    try{
      if(!stat(file))return null;
      const {code,auto}=JSON.parse(readFile(file,4096,true));
      if(typeof code!=='string'||!/^NM1-[\w-]{43}$/.test(code))throw Error();
      const key=Buffer.from(code.slice(4),'base64url');
      if(key.toString('base64url')!==code.slice(4))throw Error();
      return {key,id:digest(key).slice(0,24),auto};
    }catch{return {broken:true};}
  }
  const persist=c=>atomic(configFile,JSON.stringify(c));
  function root(create=false){
    const parent=directory(join(directory(drive),'牛马罗盘'),create);
    return join(parent,'资料库');
  }
  function folder(id,create=false){
    return directory(join(directory(root(create),create),id),create);
  }
  function versions(c=config({readOnly:true}),old=legacy()){
    const items=[];
    const parent=join(directory(drive),'牛马罗盘');
    if(!stat(parent)||!stat(root()))return items;
    for(const id of readdirSync(directory(root()))){
      if(!folderId.test(id)||!stat(join(root(),id))?.isDirectory())continue;
      const dir=folder(id);
      for(const entry of readdirSync(dir)){
        const placeholder=entry.startsWith('.')&&entry.endsWith('.icloud');
        const file=placeholder?entry.slice(1,-7):entry;
        if(placeholder&&(!validName.test(file)||stat(join(dir,file))))continue;
        if(!validName.test(file))continue;
        const legacy=!file.startsWith('v2-');
        if(legacy&&id!==old?.id)continue;
        const info=stat(join(dir,entry));
        if(!info?.isFile())continue;
        const pending=placeholder||process.platform==='darwin'&&info.size>0&&info.blocks===0;
        const automatic=file.includes('auto-');
        const stamp=automatic?Math.round(info.mtimeMs):Number(file.match(/manual-(\d{13})/)[1]);
        items.push({name:id+'/'+file,stamp,size:placeholder?0:info.size,automatic,legacy,pending,local:legacy||id===c?.id});
      }
    }
    return items.sort((a,b)=>b.stamp-a.stamp);
  }
  function status(){
    const c=config({readOnly:true}),old=legacy();
    const result={ready:false,auto:!!c?.auto,canEnable:!!c?.last,error};
    if(c?.broken){
      result.readOnly=true;
      result.error='本机备份设置或权限异常，已暂停写入。仍可校验云盘备份。';
    }else if(!c&&old?.auto)result.error='旧版自动备份已暂停。请先手动备份，再按需开启。';
    else if(old?.broken)result.error='本机旧版备份设置异常，已跳过旧版。';
    try{
      if(!stat(drive)?.isDirectory())return result;
      const items=versions(c,old);
      result.ready=true;
      // A newer file from another device cannot confirm this Mac's upload.
      result.last=c?.last?items.find(v=>v.name===c.last.name):items[0];
      result.missing=!!c?.last&&(!result.last||(!result.last.pending&&result.last.size!==c.last.size));
      if(!result.missing&&result.last&&!result.last.pending){
        const [id,file]=result.last.name.split('/');
        result.uploaded=verify(join(folder(id),file));
      }
    }catch{result.ready=false;}
    return result;
  }
  function save(automatic=false){
    const c=config()??{id:randomBytes(12).toString('hex'),auto:false,slot:0};
    const dir=folder(c.id,!automatic);
    const backup=exportWorkspaceBackup(db,local);
    const data=Buffer.from(JSON.stringify(backup)),hash=digest(data);
    if(automatic&&c.hash===hash&&c.last){
      const previous=join(dir,c.last.name.slice(25)),info=stat(previous);
      // Cloud metadata can change after upload. Compare bytes rather than relying on mtime.
      if(info?.isFile()&&info.size===c.last.size&&!(process.platform==='darwin'&&!info.blocks)){
        const stored=readFile(previous,workspaceBackupLimit+1024*1024);
        if(c.fileHash?digest(stored)===c.fileHash:stored.equals(pack(data)))return;
      }
    }
    const stamp=clock();
    const file=automatic?'v2-auto-'+c.slot+'.nmbackup':'v2-manual-'+stamp+'-'+randomBytes(6).toString('hex')+'.nmbackup';
    const path=join(dir,file),bytes=pack(data);
    previewWorkspaceBackup(JSON.parse(unpack(bytes)));
    atomic(path,bytes);
    if(!readFile(path,workspaceBackupLimit+1024*1024).equals(bytes))fail('写入后校验失败，请重试。');
    if(automatic)c.slot=(c.slot+1)%7;
    c.hash=hash;c.fileHash=digest(bytes);
    c.last={name:c.id+'/'+file,stamp,size:bytes.length};
    persist(c);
    lastCheck=stamp;error='';
  }
  function load(name){
    const [id,file,...rest]=typeof name==='string'?name.split('/'):[];
    if(rest.length||!folderId.test(id)||!validName.test(file))fail('请选择有效的备份版本。',400);
    const old=file.startsWith('v2-')?null:legacy();
    if(!file.startsWith('v2-')&&old?.id!==id)fail('请在原 Mac 上重新备份后再换机。');
    const dir=folder(id),path=join(dir,file),s=stat(path);
    if((!s&&stat(join(dir,'.'+file+'.icloud'))?.isFile())||
        (s?.isFile()&&s.size>0&&process.platform==='darwin'&&s.blocks===0)){
      download(path);
      fail('已请求从 iCloud 下载备份。下载完成后请重新校验。',425);
    }
    if(!s?.isFile()||!s.size)fail('备份文件缺失或为空，请重新选择版本。',422);
    const bytes=readFile(path,workspaceBackupLimit+1024*1024);
    try{return JSON.parse(old?unseal(old.key,file,bytes):unpack(bytes));}
    catch{fail('备份完整性校验失败，请选择其他版本。',422);}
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
      case 'versions':return {versions:versions()};
      case 'enable':
      case 'disable':{
        const c=config();
        if(!c?.last)fail('请先点击「立即备份」。');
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
