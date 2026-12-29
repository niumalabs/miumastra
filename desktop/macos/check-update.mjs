// Rehearse an actual signed update on an isolated volume, never the installed launcher.
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync,cpSync,createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {latest} from '../../database/update-feed.mjs';
import {createOnlineUpdate} from '../../database/online-update.mjs';
import {stageUpdate} from '../../database/update-install.mjs';
import {startDesktopCandidate} from '../../database/rc-desktop-entry.mjs';

const dir=process.argv[2];
if(!dir)throw Error('请提供含签名清单的构建目录');
const root=mkdtempSync(join(tmpdir(),'niuma-update-check-')),workspace=join(root,'workspace');
const generation='1.8.14-0123456789ab';
const fetcher=async url=>new Response(Readable.toWeb(createReadStream(join(dir,url.pathname.split('/').at(-1)))));
async function open(start){
  const app=await start({workspace,key:'isolated-ota-smoke',localRelease:true,routed:true,port:0});
  const headers={origin:app.origin,'content-type':'application/json'};
  const post=(path,data)=>fetch(app.origin+'/api/'+path,{headers,method:'POST',body:JSON.stringify(data)});
  const login=await post('desktop-session',{ticket:app.issueDesktopLaunch()});
  headers.cookie=login.headers.get('set-cookie').split(';')[0];
  return {app,post,headers};
}
let active;
try{
  const base=join(root,'releases',generation,'workbench/database');
  mkdirSync(base,{recursive:true,mode:0o700});
  cpSync(fileURLToPath(new URL('../../database/migrations',import.meta.url)),join(base,'migrations'),{recursive:true});
  writeFileSync(join(root,'active-release'),generation+'\n');
  active=await open(startDesktopCandidate);
  assert.equal((await active.post('tasks/create',{title:'隔离升级数据'})).status,201);
  let next;
  const updater=createOnlineUpdate({root,generation,feed:()=>latest({fetcher}),
    stage:(root,id,manifest,options)=>stageUpdate(root,id,manifest,{...options,fetcher}),
    activate:async id=>{await active.app.close();next=id;}});
  await updater.check();
  assert.equal(updater.status().phase,'ready');
  await updater.tick(()=>false);
  assert.equal(next,undefined);
  await updater.tick(()=>true);
  assert.ok(next);
  const staged=join(root,'releases',next,'workbench/database/rc-desktop-entry.mjs');
  const candidate=await import(pathToFileURL(staged).href);
  active=await open(candidate.startDesktopCandidate);
  const data=await (await fetch(active.app.origin+'/api/workspace',{headers:active.headers})).json();
  assert.equal(data.tasks[0].title,'隔离升级数据');
  console.log('签名清单、完整程序包、安装自检、延迟切换、隔离工作区重开通过',next);
}finally{await active?.app.close();rmSync(root,{recursive:true,force:true});}
