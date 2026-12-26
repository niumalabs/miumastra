import {execFile} from 'node:child_process';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join} from 'node:path';

export const praxisAgent='praxis-mac';
export const praxisHome=()=>join(homedir(),'Library','Application Support','牛马罗盘本地版');
export const pairingPath=home=>join(home,'praxis-pairing.json');

export function privateHome(home){
  const s=lstatSync(home);
  if(!s.isDirectory()||s.mode&0o077||s.uid!==process.getuid())throw Error('UNSAFE_DIRECTORY');
}

// The account ID selects just one approval. The only secret is held by the
// login keychain. Bind scope and workspace to it, including on later restarts.
export function proof(record,secret){
  const {id,workspace,reports,issuedAt}=record;
  return createHmac('sha256',secret).update(JSON.stringify([1,praxisAgent,id,workspace,reports,issuedAt])).digest('hex');
}
export function matches(record,secret){
  return timingSafeEqual(Buffer.from(record.digest,'hex'),Buffer.from(proof(record,secret),'hex'));
}

export function readPairing(home){
  privateHome(home);
  const path=pairingPath(home);
  let s;
  try{s=lstatSync(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||s.mode&0o077||s.size>1024)throw Error('UNSAFE_PAIRING');
  const record=JSON.parse(readFileSync(path,'utf8'));
  if(record?.version!==1||typeof record.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(record.id)||
    typeof record.digest!=='string'||!/^[a-f0-9]{64}$/.test(record.digest)||
    !Number.isSafeInteger(record.issuedAt)||typeof record.reports!=='boolean'||typeof record.workspace!=='string')throw Error('INVALID_PAIRING');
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
