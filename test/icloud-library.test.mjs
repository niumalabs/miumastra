import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync,statSync,symlinkSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../database/sqlite.mjs';
import {digest} from '../database/cloud-files.mjs';
import {createICloudLibrary} from '../database/icloud-library.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {restoreWorkspaceBackup} from '../database/workbench-json-backup.mjs';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

function setup(t){
  const home=mkdtempSync(join(tmpdir(),'niuma-library-'));
  const drive=join(home,'Library/Mobile Documents/com~apple~CloudDocs');
  mkdirSync(drive,{recursive:true});
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  let now=Date.now(),online=false;
  function mac(name){
    const local=join(home,name);
    mkdirSync(join(local,'blobs'),{recursive:true});
    const db=openDatabase(join(local,'workspace.sqlite'));
    t.after(()=>db.close());
    const opts={db,local,drive,clock:()=>now,verify:()=>online};
    return {...createICloudLibrary(opts),db,local,tasks:createTaskService(db),opts};
  }
  return {home,drive,mac,tick(){now+=3600001;},uploaded(){online=true;}};
}
test('iCloud 资料库 · 业务数据、附件、上传确认与空库保护',t=>{
  const {mac,drive,uploaded}=setup(t),a=mac('a'),b=mac('b');
  const task=a.tasks.create({title:'仅用于加密验证'});
  const bytes=Buffer.from('示例材料'),id=digest(bytes);
  writeFileSync(join(a.local,'blobs',id),bytes);
  a.db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)').run('f',task.id,'示例','text/plain',bytes.length,id,'blobs/'+id);
  a.db.exec(`INSERT INTO meetings VALUES('m','source','会议',NULL,'纪要',NULL,NULL);
    INSERT INTO messages VALUES('i','weixin','scope','source',1,'收件箱','archived',NULL);
    INSERT INTO notifications VALUES('n','weixin','scope','today','queued',1,10,null,null);`);
  const result=a.command({action:'save'}),{name}=result.last;
  assert.equal(result.auto,false);assert.equal(result.uploaded,false);
  uploaded();assert.equal(a.command({action:'status'}).uploaded,true);
  const {code}=a.command({action:'code'});
  assert.ok(!JSON.stringify(result).includes(code));
  assert.equal(statSync(join(a.local,'icloud-library-v1.json')).mode&0o777,0o600);
  const file=join(drive,readdirSync(drive,{recursive:true}).find(f=>f.endsWith(name)));
  const data=readFileSync(file);
  assert.ok(!data.includes(code)&&!data.includes(task.title));
  assert.equal(b.command({action:'versions',code}).versions[0].name,name);
  const value=b.load(code,name);
  assert.equal(value.rows.meetings[0].summary,'纪要');
  assert.equal(value.rows.messages[0].body,'收件箱');
  restoreWorkspaceBackup(b.db,b.local,value);
  assert.equal(b.tasks.get(task.id).title,task.title);
  assert.deepEqual(readFileSync(join(b.local,'blobs',id)),bytes);
  assert.equal(b.db.prepare('SELECT state FROM notifications').get().state,'cancelled');
  assert.throws(()=>restoreWorkspaceBackup(b.db,b.local,value),/已有数据/);
  assert.throws(()=>b.load(code,'../file'),/请选择/);
  assert.throws(()=>b.load('NM1-'+'A'.repeat(43),name));
  data[22]^=1;writeFileSync(file,data);
  assert.throws(()=>b.load(code,name),/完整性/);
});
test('iCloud 资料库 · 按需自动保存、重启、暂停和 7 个轮换版本，保留手动版',t=>{
  const {mac,tick}=setup(t),a=mac('a');
  a.tasks.create({title:'第一项'});
  const {last}=a.command({action:'save'}),{code}=a.command({action:'code'});
  const count=()=>a.command({action:'versions',code}).versions.length;
  a.command({action:'enable'});
  const restart=createICloudLibrary(a.opts);
  tick();restart.tick();assert.equal(count(),1);
  for(let i=0;i<10;i++){a.tasks.create({title:'自动 '+i});tick();restart.tick();}
  assert.equal(count(),8);assert.equal(a.load(code,last.name).rows.tasks.length,1);
  restart.command({action:'disable'});
  const old=restart.command({action:'status'}).last;
  a.tasks.create({title:'暂停'});tick();restart.tick();
  assert.deepEqual(restart.command({action:'status'}).last,old);
});
test('iCloud 资料库 · 拒绝符号链接、权限过宽的恢复码与缺失附件',t=>{
  const {mac,drive}=setup(t),a=mac('a');
  symlinkSync(a.local,join(drive,'牛马罗盘'));
  assert.throws(()=>a.command({action:'save'}));
  rmSync(join(drive,'牛马罗盘'));
  const {id}=a.tasks.create({title:'缺失'});
  a.command({action:'save'});
  const hash=digest('missing');
  a.db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)').run('file',id,'file','text/plain',7,hash,'blobs/'+hash);
  assert.throws(()=>a.command({action:'save'}));
  chmodSync(join(a.local,'icloud-library-v1.json'),0o644);
  assert.throws(()=>a.command({action:'code'}),/权限/);
});
test('iCloud 换机 · 正式会话预检、过期与非空拦截',async t=>{
  const {mac,home,tick}=setup(t),a=mac('a');
  a.tasks.create({title:'换机测试'});
  const {last}=a.command({action:'save'});
  const body={...a.command({action:'code'}),name:last.name};
  const prior=process.env.HOME;
  let app;
  try{
    process.env.HOME=home;
    app=await startDesktopCandidate({workspace:join(home,'new'),key:'isolated-desktop-synthetic',localRelease:true,clock:a.opts.clock,port:0});
  }finally{process.env.HOME=prior;}
  t.after(()=>app.close());
  const {origin}=app;
  const post=(cookie,path,data)=>fetch(origin+'/api/'+path,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(data)});
  const login=async()=>(await post('','desktop-session',{ticket:app.issueDesktopLaunch()})).headers.get('set-cookie').split(';')[0];
  assert.equal((await post('','settings/icloud-library',{action:'code'})).status,401);
  const cookie=await login(),other=await login();
  const check=async()=> (await post(cookie,'icloud-import/check',body)).json();
  const preview=await check();
  assert.equal(preview.counts.tasks,1);
  const apply=(session,previewId)=>post(session,'icloud-import/apply',{...body,previewId});
  assert.equal((await apply(other,preview.previewId)).status,409);
  tick();assert.equal((await apply(cookie,preview.previewId)).status,409);
  assert.equal((await apply(cookie,(await check()).previewId)).status,201);
  assert.equal((await post(cookie,'icloud-import/check',body)).status,409);
});
