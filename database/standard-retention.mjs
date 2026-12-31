// Opt-in per Mac. Rotate exactly the two registered paths, never enumerate
// release/backup directories to guess what can be deleted.
import {createHash} from 'node:crypto';
import {cp} from 'node:fs/promises';
import {constants,createReadStream,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync} from 'node:fs';
import {basename,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {atomic,statIfPresent as stat} from './private-files.mjs';
import {privateHome} from './praxis-credential.mjs';
import {generationPattern} from './update-install.mjs';
import {newer} from './update-feed.mjs';
import {verifyMigrationHistory} from './sqlite.mjs';

const exec=promisify(execFile);
export const installedApp='/Applications/牛马罗盘本地版.app';
const savedApp=basename(installedApp)+'.saved';
const backupName=/^rollback-(\d+\.\d+\.\d+)\.[a-zA-Z0-9_-]{6,32}$/;
const version=id=>id.split('-')[0];
function pointer(dir){
  const file=join(dir,'active-release');
  requireSafe(stat(file)?.isFile());
  return readFileSync(file,'utf8').trim();
}
function requireSafe(ok){
  if(!ok)throw Error('版本或备份状态有变化，已保留原文件，请核对');
}
function layout(home){
  const root=join(home,'standard'),releases=join(root,'releases');
  for(const dir of [home,root,releases])privateHome(dir);
  const file=join(root,'retention.json');
  const info=stat(file);
  if(info)requireSafe(info.isFile()&&info.nlink===1&&info.uid===process.getuid()&&!(info.mode&0o077)&&info.size<2048);
  const record=info?readFileSync(file,'utf8'):null;
  const prior=record&&JSON.parse(record);
  if(info)requireSafe(prior?.schema===1&&typeof prior.active==='string'&&generationPattern.test(prior.active)&&
    typeof prior.backup==='string'&&backupName.test(prior.backup));
  return {home,root,releases,file,record,prior};
}

// Streaming keeps the Node executable and SQLite snapshots out of the JS heap.
// A modified file, extra file, symlink or foreign mount prevents retirement.
export async function fingerprint(dir){
  const hash=createHash('sha256'),device=stat(dir)?.dev;
  async function add(name){
    const path=join(dir,name),info=stat(path);
    requireSafe(info&&info.uid===process.getuid()&&info.dev===device);
    if(info.isDirectory()){
      hash.update('D'+name+'\0');
      for(const child of readdirSync(path).sort())await add(join(name,child));
    }else{
      requireSafe(info.isFile()&&info.nlink===1);
      if(name.endsWith('/.DS_Store')||name==='.DS_Store')return;
      hash.update('F'+name+'\0'+info.size+'\0');
      for await(const chunk of createReadStream(path))hash.update(chunk);
    }
  }
  requireSafe(stat(dir)?.isDirectory());
  await add('');
  return hash.digest('hex');
}
async function idle(dir){
  if(process.platform!=='darwin')return;
  try{await exec('/usr/sbin/lsof',['-nP','+D',dir],{timeout:12000});}
  catch(error){
    if(error.code===1&&!error.stdout&&!error.stderr)return;
    throw error;
  }
  throw Error('旧版本仍在使用，已保留');
}

async function database(path,copy){
  requireSafe(stat(path)?.isFile());
  const {DatabaseSync,backup}=await import('node:sqlite');
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    if(copy)await backup(db,copy);
    else{
      verifyMigrationHistory(db);
      requireSafe(db.prepare('PRAGMA quick_check').get()?.quick_check==='ok'&&!db.prepare('PRAGMA foreign_key_check').get());
    }
  }finally{db.close();}
}

async function verifySavedApp(folder,previous,duplicate){
  const app=join(folder,savedApp),contents=join(app,'Contents');
  requireSafe(stat(app)?.isDirectory());
  await exec('/usr/bin/codesign',['--verify','--deep','--strict',app]);
  const plist=join(contents,'Info.plist');
  const {stdout}=await exec('/usr/libexec/PlistBuddy',['-c','Print CFBundleShortVersionString',plist]);
  const shell=stdout.trim();
  requireSafe(!newer(shell,version(previous)));
  // A prior online upgrade may have advanced beyond the bundled seed.
  const seed=shell+'-'+createHash('sha256').update(readFileSync(plist)).digest('hex').slice(0,12);
  if(seed!==previous){requireSafe(duplicate);return false;}
  if(!duplicate)return true;
  // Only a byte-for-byte reconstructible local seed may be discarded.
  requireSafe(readdirSync(duplicate).every(n=>['node','NiumaCredential','workbench','.DS_Store'].includes(n)));
  for(const tool of ['node','NiumaCredential'])
    await exec('/usr/bin/cmp',[join(duplicate,tool),join(contents,'Helpers',tool)]);
  requireSafe(await fingerprint(join(duplicate,'workbench'))===await fingerprint(join(contents,'Resources/workbench')));
  return true;
}

// A local swap supplies the old app and source archive. An online update
// leaves the host in place, so clone it for an independently usable rollback.
async function localSeed(folder,previous,old){
  const zip=join(folder,'source-'+version(previous)+'.zip');
  requireSafe(stat(zip)?.isFile());
  await exec('/usr/bin/unzip',['-tq',zip]);
  return verifySavedApp(folder,previous,old);
}
async function onlineSeed(folder,previous,old){
  requireSafe(stat(installedApp)?.isDirectory());
  await cp(installedApp,join(folder,savedApp),{recursive:true,mode:constants.COPYFILE_FICLONE,force:false,errorOnExist:true});
  return verifySavedApp(folder,previous,old);
}

async function retire(state,active,name,seed){
  const {home,root,file,releases,prior}=state;
  requireSafe(typeof active==='string'&&generationPattern.test(active)&&pointer(root)===active&&
    typeof name==='string'&&backupName.test(name));
  const folder=join(home,name),live=join(releases,active);
  privateHome(folder);
  privateHome(live);
  const previous=pointer(folder);
  requireSafe(generationPattern.test(previous)&&version(previous)===name.match(backupName)[1]&&newer(version(active),version(previous)));
  const old=join(releases,previous);
  const retired=prior&&join(home,prior.backup);
  if(prior?.active===active&&prior.backup===name){
    requireSafe(await fingerprint(live)===prior.runtimeHash&&await fingerprint(folder)===prior.backupHash);
    return;
  }
  if(prior){
    requireSafe(prior.active===previous&&prior.backup!==name);
    requireSafe(await fingerprint(old)===prior.runtimeHash&&await fingerprint(retired)===prior.backupHash);
  }else requireSafe(!stat(old));
  await database(join(folder,'workspace.sqlite'));
  const moveRuntime=!await seed(folder,previous,prior&&old);
  for(const file of ['node','NiumaCredential','workbench/database/standard-backend.mjs'])
    requireSafe(stat(join(live,file))?.isFile());
  const runtimeHash=await fingerprint(live);
  const saved=join(folder,'runtime');
  requireSafe(!stat(saved));
  if(prior){await idle(old);await idle(retired);}
  const unchanged=()=>layout(home).record===state.record&&pointer(root)===active&&pointer(folder)===previous;
  requireSafe(unchanged());
  if(moveRuntime)renameSync(old,saved);
  try{
    const backupHash=await fingerprint(folder);
    if(moveRuntime)requireSafe(await fingerprint(saved)===prior.runtimeHash);
    requireSafe(unchanged());
    atomic(file,JSON.stringify({schema:1,active,runtimeHash,backup:name,backupHash}),{exclusive:!prior});
  }catch(error){
    if(moveRuntime&&!stat(old))renameSync(saved,old);
    throw error;
  }
  // The new rollback is durable first. An interruption can only leave extras.
  async function removeRegistered(dir,expected){
    await idle(dir);
    requireSafe(await fingerprint(dir)===expected);
    requireSafe(pointer(root)===active&&layout(home).prior?.backup===name);
    rmSync(dir,{recursive:true});
  }
  if(prior){
    if(!moveRuntime)await removeRegistered(old,prior.runtimeHash);
    await removeRegistered(retired,prior.backupHash);
  }
}

export async function retainLocalUpgrade(home,active,backup){
  await retire(layout(home),active,backup,localSeed);
}

// Online releases replace only the backend. Keep its exact executable tree
// with a snapshot from before first launch; the installed menu app stays put.
export async function prepareOnlineRollback(home,active,seed=onlineSeed){
  const state=layout(home),previous=state.prior?.active;
  if(!previous||!generationPattern.test(active)||!newer(version(active),version(previous))||pointer(state.root)!==previous)return;
  privateHome(join(home,'workspace'));
  const folder=mkdtempSync(join(home,'rollback-'+version(previous)+'.'));
  const name=basename(folder),inode=stat(folder).ino;
  const cancel=()=>{
    try{
      // Once committed, even a cleanup failure must leave this package intact.
      if(stat(folder)?.ino!==inode||layout(home).prior?.backup===name)return;
      if(readdirSync(folder).some(n=>!['workspace.sqlite','active-release',savedApp].includes(n)))return;
      rmSync(folder,{recursive:true});
    }catch{/* A changed or busy folder is kept for manual review. */}
  };
  try{
    atomic(join(folder,'active-release'),previous+'\n');
    await database(join(home,'workspace/workspace.sqlite'),join(folder,'workspace.sqlite'));
  }catch(error){cancel();throw error;}
  return {cancel,async commit(){
    try{await retire(state,active,name,seed);}
    catch(error){cancel();throw error;}
  }};
}
