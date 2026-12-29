import {execFile} from 'node:child_process';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join} from 'node:path';

export const praxisAgent='praxis-mac';
export const praxisHome=()=>join(homedir(),'Library','Application Support','牛马罗盘本地版');
export const pairingPath=home=>join(home,'praxis-pairing.json');
export const maxMinutes=3650*24*60;
export const pairingExpired=(record,now)=>record?.expiresAt!=null&&now>=record.expiresAt;
// An opaque compare-and-swap value. Do not expose the keychain account or MAC.
export const pairingRevision=record=>record?createHash('sha256').update(record.id).digest('hex').slice(0,24):null;

// A v3 approval names new capabilities explicitly. v1/v2 credentials never
// imply access to project materials, messages or delegated work.
export function validSalesScope(s,version=3){
  return !!s&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).length===(version===5?5:4)&&
    (version!==5||s.extended===true&&(s.materials||s.assignments!=='none'))&&
    ['none','read','submit'].includes(s.assignments)&&typeof s.materials==='boolean'&&typeof (version>=4?s.tasks:s.only)==='boolean'&&
    typeof s.projectId==='string'&&s.projectId.length<=240&&!/[\u0000-\u001f]/.test(s.projectId)&&s.projectId===s.projectId.trim()&&
    (version>=4||((s.materials||s.assignments!=='none')&&(!s.only||(!s.materials&&s.assignments!=='none'))));
}

// v4 separates task access from materials, reports and delegation. A workspace
// report has no project owner, so never allow a scoped grant to save one.
export function validCapabilities({sales,write,reports,drafts,reminders},version=sales?.extended===true?5:4){
  return validSalesScope(sales,version)&&(!write||sales.tasks)&&(!drafts||(reports&&!sales.projectId))&&
    (sales.tasks||sales.materials||sales.assignments!=='none'||reports||reminders);
}

export function privateHome(home){
  const s=lstatSync(home);
  if(!s.isDirectory()||s.mode&0o077||s.uid!==process.getuid())throw Error('UNSAFE_DIRECTORY');
}

// The account ID selects just one approval. The only secret is held by the
// login keychain. Bind scope and workspace to it, including on later restarts.
export function proof(record,secret){
  const {version,id,workspace,reports,issuedAt,write,drafts,reminders,expiresAt}=record;
  // 1.7.13 approvals retain their original read-only scope and signature.
  const fields=[version,praxisAgent,id,workspace,reports,issuedAt];
  if(version>=2)fields.push(write,drafts,reminders,expiresAt);
  if(version>=4)fields.push(record.sales.materials,record.sales.assignments,record.sales.tasks,record.sales.projectId);
  if(version===5)fields.push(record.sales.extended);
  if(version===3)fields.push(record.sales.materials,record.sales.assignments,record.sales.only,record.sales.projectId);
  return createHmac('sha256',secret).update(JSON.stringify(fields)).digest('hex');
}
export function matches(record,secret){
  return timingSafeEqual(Buffer.from(record.digest,'hex'),Buffer.from(proof(record,secret),'hex'));
}

export function readPairing(home){
  privateHome(home);
  const path=pairingPath(home);
  let s;
  try{s=lstatSync(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||s.mode&0o077||s.size>2048)throw Error('UNSAFE_PAIRING');
  const record=JSON.parse(readFileSync(path,'utf8'));
  if(![1,2,3,4,5].includes(record?.version)||typeof record.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(record.id)||
    typeof record.digest!=='string'||!/^[a-f0-9]{64}$/.test(record.digest)||
    !Number.isSafeInteger(record.issuedAt)||record.issuedAt<0||typeof record.reports!=='boolean'||typeof record.workspace!=='string')throw Error('INVALID_PAIRING');
  if(record.version===1){
    if(Object.keys(record).length!==6)throw Error('INVALID_PAIRING');
  }else{
    const {write,drafts,reminders,reports,expiresAt,issuedAt}=record;
    if(record.version>=4&&!validCapabilities(record,record.version))throw Error('INVALID_PAIRING');
    if(record.version===3&&(!validSalesScope(record.sales)||record.sales.only&&(write||drafts||reminders||reports)))throw Error('INVALID_PAIRING');
    if(Object.keys(record).length!==(record.version>=3?11:10)||![write,drafts,reminders].every(v=>typeof v==='boolean')||
      (record.version<4&&drafts&&(!write||!reports))||
      (expiresAt!==null&&(!Number.isSafeInteger(expiresAt)||expiresAt<=issuedAt||expiresAt-issuedAt>maxMinutes*60000)))
      throw Error('INVALID_PAIRING');
  }
  return record;
}

// Only use the helper bundled with this Node executable, never PATH, shell
// arguments containing credentials or a configurable keychain command.
export function macCredential(){
  if(process.platform!=='darwin')return null;
  const path=join(dirname(process.execPath),'NiumaCredential');
  const home=homedir();
  try{
    const s=lstatSync(path);
    if(!s.isFile()||s.mode&0o022||!(s.mode&0o111)||![0,process.getuid()].includes(s.uid))return null;
  }catch{return null;}
  return (action,id,secret)=>new Promise((resolve,reject)=>{
    const child=execFile(path,[action,id],{timeout:30000,encoding:'buffer',maxBuffer:512,
      env:{HOME:home,PATH:'/usr/bin:/bin'}},(error,out)=>{
      if(error||out.length!==(action==='read'?32:0))reject(Error('KEYCHAIN_UNAVAILABLE'));
      else resolve(out);
    });
    child.stdin.on('error',()=>{}); // An early helper exit is handled above.
    child.stdin.end(secret);
  });
}
