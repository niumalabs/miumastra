// Rehearse an actual signed update on an isolated volume, never the installed launcher.
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,cpSync,createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {releaseNotes} from './release-notes.mjs';
import {localDesktopRelease} from '../../database/desktop-local-release.mjs';
import {isUpdateSource} from '../../database/update-feed.mjs';

// Optional read-only baseline: exercise the previous release's downloader and server.
const baseline=process.argv[3]||fileURLToPath(new URL('../../database/',import.meta.url));
const load=name=>import(pathToFileURL(join(baseline,name+'.mjs')).href);
const {latest}=await load('update-feed');
const {createOnlineUpdate}=await load('online-update');
const {stageUpdate}=await load('update-install');
const {startDesktopCandidate}=await load('rc-desktop-entry');
const from=process.argv[3]?(await load('desktop-local-release')).localDesktopRelease.version:'1.8.15';

const dir=process.argv[2];
if(!dir)throw Error('请提供含签名清单的构建目录');
const root=mkdtempSync(join(tmpdir(),'niuma-update-check-')),workspace=join(root,'workspace');
const generation=from+'-0123456789ab';
process.env.HOME=root;
// A previous release can still point at a retired repository. Keep that rehearsal offline.
const fetcher=dir==='--online'?(url,options)=>{
  if(!isUpdateSource(url))throw Error('基准版本使用其他更新地址，请用本地签名包演练');
  return fetch(url,options);
}:async url=>new Response(Readable.toWeb(createReadStream(join(dir,url.pathname.split('/').at(-1)))));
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
  cpSync(join(baseline,'migrations'),join(base,'migrations'),{recursive:true});
  writeFileSync(join(root,'active-release'),generation+'\n');
  active=await open(startDesktopCandidate);
  assert.equal((await active.post('tasks/create',{title:'隔离升级数据'})).status,201);
  let next;
  const manifest=await latest({fetcher});
  assert.equal(manifest.version,localDesktopRelease.version);
  assert.deepEqual(manifest.notes,releaseNotes(manifest.version),'签名更新说明与待发布原稿不一致');
  const updater=createOnlineUpdate({root,generation,feed:async()=>manifest,
    stage:(root,id,manifest,options)=>stageUpdate(root,id,manifest,{...options,fetcher}),
    activate:async id=>{await active.app.close();next=id;}});
  await updater.check();
  assert.equal(updater.status().phase,'ready');
  assert.equal(updater.status().available,localDesktopRelease.version);
  await updater.tick(()=>false);
  assert.equal(next,undefined);
  await updater.tick(()=>true);
  assert.ok(next?.startsWith(localDesktopRelease.version+'-'));
  const staged=join(root,'releases',next,'workbench/database/rc-desktop-entry.mjs');
  const candidate=await import(pathToFileURL(staged).href);
  active=await open(candidate.startDesktopCandidate);
  assert.ok((await (await fetch(active.app.origin)).text()).includes('data-niuma-version="v'+localDesktopRelease.version+'"'));
  const data=await (await fetch(active.app.origin+'/api/workspace',{headers:active.headers})).json();
  assert.equal(data.tasks[0].title,'隔离升级数据');
  console.log('签名清单、更新说明、完整程序包、安装自检、延迟切换、隔离工作区重开通过',next);
}finally{await active?.app.close();rmSync(root,{recursive:true,force:true});}
