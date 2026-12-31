import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {readFileSync,mkdirSync} from 'node:fs';
import {atomic,statIfPresent as stat} from './private-files.mjs';
export {atomic,stat};
import {join,basename} from 'node:path';
import {execFile} from 'node:child_process';
import {gzipSync,gunzipSync} from 'node:zlib';

export const digest=data=>createHash('sha256').update(data).digest('hex');
export function directory(path,create=false){
  if(create&&!stat(path))mkdirSync(path,{mode:0o700});
  if(!stat(path)?.isDirectory())throw Error('目录不可用，请检查 iCloud 云盘和工作区权限');
  return path;
}
const fetching=new Set(),requested=new Map();
export function requestCloudDownload(path){
  const now=Date.now();
  if(process.platform==='darwin'&&!fetching.has(path)&&(requested.get(path)||0)<=now){
    for(const [file,until] of requested)if(until<=now)requested.delete(file);
    requested.set(path,now+15000);
    fetching.add(path);
    execFile('/usr/bin/brctl',['download',path],{timeout:15000},()=>fetching.delete(path));
  }
}
function request(path){
  requestCloudDownload(path);
  throw Object.assign(Error('等待 iCloud 下载文件，稍后自动重试'),{code:'CLOUD_PENDING'});
}
export function cloudFiles(drive,workspace,secret,create=true){
  const key=Buffer.from(secret,'base64url');
  if(key.length!==32)throw Error('配对密钥无效');
  const group=digest(key).slice(0,32);
  const parent=join(directory(drive),'Niuma-Sync');
  if(!create&&(!stat(parent)?.isDirectory()||!stat(join(parent,group))?.isDirectory()))
    throw Error('尚未找到同步空间，请检查配对码并等待 iCloud 同步');
  const dir=directory(join(directory(parent,create),group),create);
  const path=name=>join(dir,name+'.nm2');
  const aad=name=>Buffer.from('niuma/2/'+group+'/'+name);
  function exists(name){
    const file=path(name),s=stat(file);
    if(!s&&stat(join(dir,'.'+basename(file)+'.icloud')))request(file);
    if(!s)return false;
    if(!s.isFile()||s.size>128*1024*1024)throw Error('同步文件类型或大小异常');
    if(!s.size||process.platform==='darwin'&&s.blocks===0)request(file);
    return true;
  }
  function write(name,data,binary=false){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(aad(name));
    const bytes=binary?data:gzipSync(JSON.stringify(data));
    atomic(path(name),Buffer.concat([iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]));
  }
  function read(name,binary=false){
    if(!exists(name))return null;
    return decode(name,readFileSync(path(name)),binary);
  }
  function decode(name,bytes,binary=false){
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    cipher.setAAD(aad(name));
    cipher.setAuthTag(bytes.subarray(-16));
    const plain=Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
    return binary?plain:JSON.parse(gunzipSync(plain,{maxOutputLength:128*1024*1024}));
  }
  function blob(row,upload,provided){
    const id=row.digest;
    if(!/^[0-9a-f]{64}$/.test(id)||row.storage_key!=='blobs/'+id)throw Error('附件路径校验失败');
    const local=join(directory(join(workspace,'blobs')),id);
    const name='blob-'+digest(Buffer.concat([key,Buffer.from(id)]));
    const s=stat(local);
    if(s&&(!s.isFile()||s.size!==row.byte_length))throw Error('本地附件异常');
    const bytes=s?readFileSync(local):provided??read(name,true);
    if(!bytes)throw Object.assign(Error('等待完整附件，稍后重新校验'),{code:'CLOUD_PENDING'});
    if(bytes.length!==row.byte_length||digest(bytes)!==id)throw Error('等待完整附件，稍后重新校验');
    if(!s)atomic(local,bytes,{exclusive:true});
    if(upload&&!exists(name))write(name,bytes,true);
    return bytes;
  }
  // Only already-published, immutable task batches are eligible for direct
  // transfer. Model credentials, control files and arbitrary paths are excluded.
  function outgoing(side,seq){
    const name=side+'-'+seq;
    const limit=8*1024*1024;
    if(!exists(name)||stat(path(name)).size>limit)return;
    const bytes=readFileSync(path(name)),packet=decode(name,bytes);
    const blobs=Object.create(null);
    let total=bytes.length;
    for(const [key,row] of packet.changes){
      if(!row||JSON.parse(key)[0]!=='attachments'||blobs[row.digest])continue;
      total+=row.byte_length;
      if(total>limit)return;
      blobs[row.digest]=blob(row,false).toString('base64');
    }
    return {batch:bytes.toString('base64'),blobs};
  }
  function incoming(side,seq,{batch,blobs}){
    const packet=decode(side+'-'+seq,Buffer.from(batch,'base64'));
    if(packet.seq!==seq||packet.side!==side)throw Error('同步顺序异常');
    return {packet,files:{blob:row=>blob(row,false,Buffer.from(blobs[row.digest],'base64'))}};
  }
  function download(name){
    const target=path(name),s=stat(target);
    if(!s||s.isFile())requestCloudDownload(target);
  }
  return {write,read,blob,outgoing,incoming,path,group,dir,download,present:exists};
}
