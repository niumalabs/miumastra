// Only a signed stable release for this product and platform can name an asset.
import {createHash,verify} from 'node:crypto';
import {open} from 'node:fs/promises';

export const updateKey=`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA/TBukfuTpm1f5rHrBG9wQfSogMheNO19V+I9UVKOFz0=
-----END PUBLIC KEY-----`;
const base='https://github.com/niumalabs/miumastra/releases/';
const assetHosts=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com']);
export function isUpdateSource(url){
  return url.protocol==='https:'&&!url.username&&!url.password&&
    (url.href.startsWith(base)||assetHosts.has(url.host));
}
const versionPattern=/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;
export function newer(candidate,current){
  if(!versionPattern.test(candidate)||!versionPattern.test(current))throw Error('version');
  const a=candidate.split('.').map(Number),b=current.split('.').map(Number);
  return (a[0]-b[0]||a[1]-b[1]||a[2]-b[2])>0;
}
export function validateNotes(notes){
  if(!Array.isArray(notes)||notes.length<1||notes.length>5||new Set(notes).size!==notes.length||
    notes.some(line=>typeof line!=='string'||line!==line.trim()||!line||line.length>100||
      /[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(line)||!/[\p{L}\p{N}]/u.test(line)))throw Error('manifest');
  return notes;
}
export function verifyManifest({payload,signature},key=updateKey){
  if(typeof payload!=='string'||payload.length>4096||typeof signature!=='string'||
     !/^[A-Za-z0-9+/]{86}==$/.test(signature)||!verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64')))throw Error('signature');
  const m=JSON.parse(payload);
  if(m.format!==1||typeof m.version!=='string'||!versionPattern.test(m.version)||
     m.asset!=='Niuma-Compass-Local-'+m.version+'-macOS-AppleSilicon.zip'||
     !Number.isSafeInteger(m.size)||m.size<1||m.size>256*1024*1024||
     typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256))throw Error('manifest');
  // Clients through 1.8.20 already accept extra signed fields. Keep historical manifests readable.
  if(m.notes!==undefined||newer(m.version,'1.8.20'))validateNotes(m.notes);
  return m;
}
async function request(url,fetcher,signal){
  for(let count=0;count<5;count++){
    const target=new URL(url);
    if(!isUpdateSource(target))throw Error('origin');
    const response=await fetcher(target,{redirect:'manual',signal,headers:{'Cache-Control':'no-cache'}});
    if(response.status===200)return response;
    await response.body?.cancel();
    if(response.status===404)throw Error('unpublished');
    const next=response.headers.get('location');
    if(![301,302,303,307,308].includes(response.status)||!next)throw Error('unavailable');
    url=new URL(next,target);
  }
  throw Error('redirect');
}
export async function latest({fetcher=fetch,key=updateKey,signal,onVerified}={}){
  const res=await request(base+'latest/download/niuma-stable.json',fetcher,AbortSignal.any([AbortSignal.timeout(20000),...signal?[signal]:[]]));
  let size=0;
  const chunks=[];
  for await(const chunk of res.body){
    if((size+=chunk.length)>8192)throw Error('size');
    chunks.push(chunk);
  }
  const envelope=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const manifest=verifyManifest(envelope,key);
  onVerified?.(envelope);
  return manifest;
}
export async function download(m,path,{fetcher=fetch,signal,progress=()=>{}}={}){
  const res=await request(base+'download/'+m.version+'/'+m.asset,fetcher,AbortSignal.any([AbortSignal.timeout(600000),...signal?[signal]:[]]));
  const hash=createHash('sha256');
  let size=0;
  const file=await open(path,'wx',0o600);
  try{
    for await(const chunk of res.body){
      if((size+=chunk.length)>m.size)throw Error('size');
      hash.update(chunk);
      await file.writeFile(chunk);
      progress(Math.floor(size*100/m.size));
    }
    if(size!==m.size||hash.digest('hex')!==m.sha256)throw Error('integrity');
  }finally{await file.close();}
}
