import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDatabase} from '../database/sqlite.mjs';
import {createCatalogService} from '../database/catalog-service.mjs';
import {exportWorkspaceBackup,restoreWorkspaceBackup} from '../database/workbench-json-backup.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createCloudWorkspace} from '../database/cloud-workspace.mjs';
import {createWorkbenchModelSettings} from '../database/workbench-model-settings.mjs';
import {createWorkspaceServices} from '../database/workspace-services.mjs';
import {cloudFiles,digest} from '../database/cloud-files.mjs';

function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'nm-cloud-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const drive=join(dir,'drive');mkdirSync(drive);
  let now=1000000;
  function mac(name){
    const local=join(dir,name);mkdirSync(local);mkdirSync(join(local,'blobs'));
    const db=openDatabase(join(local,'workspace.sqlite'));
    t.after(()=>db.close());
    const host={db,local,drive,clock:()=>now,verify:()=>host.online,online:true};
    return {...createCloudWorkspace(host),db,host,tasks:createTaskService(db),local,
      rows:table=>db.prepare('SELECT * FROM '+table).all()};
  }
  const a=mac('a'),b=mac('b');
  const pair=()=>{
    const result=a.command({action:'create'});
    assert.equal(result.error,'');
    const joined=b.command({action:'join',code:result.code});
    assert.equal(joined.error,'');
    return result.code;
  };
  function tick(...devices){
    now+=30000;
    for(const d of devices){d.cycle();assert.equal(d.status().error,'');}
  }
  return {a,b,mac,drive,tick,pair};
}

test('首轮双向合并、听记和收件箱、附件、离线冲突与删除',t=>{
  const {a,b,pair,tick,drive}=setup(t);
  const task=a.tasks.create({title:'confidential-title'});
  b.tasks.create({title:'来自 mini'});
  a.db.exec(`INSERT INTO meetings VALUES('m','source','会议',NULL,'纪要',NULL,NULL);
    INSERT INTO messages VALUES('i','weixin','scope','source',1,'收件箱','archived',NULL);
    INSERT INTO reviews VALUES('r','daily',NULL,'2026-12-21','{}');`);
  const bytes=Buffer.from('file contents'),id=digest(bytes);
  writeFileSync(join(a.local,'blobs',id),bytes);
  a.db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)').run('f',task.id,'test','text/plain',bytes.length,id,'blobs/'+id);
  pair();tick(a,b);
  assert.equal(a.rows('tasks').length,2);
  assert.equal(b.rows('tasks').length,2);
  assert.equal(b.rows('messages')[0].body,'收件箱');
  assert.equal(b.rows('meetings')[0].summary,'纪要');
  assert.equal(b.rows('reviews').length,1);
  assert.deepEqual(readFileSync(join(b.local,'blobs',id)),bytes);
  for(const path of readdirSync(drive,{recursive:true}).filter(p=>p.endsWith('.nm2'))){
    const raw=readFileSync(join(drive,path));
    assert.ok(!raw.includes('confidential-title')&&!raw.includes(bytes));
  }
  a.db.prepare("UPDATE tasks SET title='A' WHERE id=?").run(task.id);
  b.db.prepare("UPDATE tasks SET title='B' WHERE id=?").run(task.id);
  tick(b,a);tick(b,a);
  for(const d of [a,b]){
    assert.equal(d.rows('tasks').find(r=>r.id===task.id).title,'A');
    assert.equal(d.status().conflicts.length,1);
  }
  b.db.exec('UPDATE messages SET body=NULL,deleted_at=100;DELETE FROM reviews');
  tick(b,a);
  assert.equal(a.rows('messages')[0].deleted_at,100);
  assert.equal(a.rows('reviews').length,0);
  assert.ok(readFileSync(join(a.local,a.status().backup,'workspace.sqlite')).length>0);
});

test('主设备休眠接管、恢复交接、上传中断保护、重启和第三端拒绝',t=>{
  const {a,b,pair,tick,mac}=setup(t);
  const code=pair();
  tick(a,b);tick(a,b);
  assert.ok(a.active()&&!b.active());
  assert.ok(a.employeeActive()&&!b.employeeActive());
  assert.equal(a.employeeBlockReason(),'');
  assert.match(b.employeeBlockReason(),/备用 Mac/);
  assert.throws(()=>mac('c').command({action:'join',code}),/已绑定/);
  for(let i=0;i<5;i++)tick(b);
  assert.ok(!a.active()&&!b.active());
  tick(b);
  assert.ok(b.active());
  assert.ok(!b.employeeActive()&&!a.employeeActive());
  tick(a,b);
  assert.ok(!b.active()&&!a.active());
  tick(a,b);
  assert.ok(a.active()&&!b.active());
  a.host.online=false;
  for(let i=0;i<4;i++)tick(a,b);
  assert.ok(!a.active()&&!b.active());
  a.command({action:'pause'});
  const restarted=createCloudWorkspace(a.host);
  assert.ok(restarted.status().paused&&!restarted.active());
});

test('心跳上传延迟时不连续覆盖，业务变更立即同步且不放宽接管授权',t=>{
  const {a,b,pair,tick,drive}=setup(t);
  pair();tick(a,b);tick(a,b);
  assert.ok(a.active());
  const config=JSON.parse(readFileSync(join(a.local,'cloud-pair-v2.json')));
  const files=cloudFiles(drive,a.local,config.secret,false);
  const beat=()=>files.read('heartbeat-0');
  const at=beat().time;
  a.host.online=false;
  tick(a,b);
  assert.equal(beat().time,at);
  a.tasks.create({title:'上传期间新建的任务'});
  a.cycle();b.cycle();
  assert.equal(beat().time,at+30000);
  assert.equal(b.rows('tasks').length,1);
  tick(a,b);
  assert.ok(!a.active()&&!b.employeeActive());
  a.host.online=true;
  tick(a,b);tick(a,b);
  assert.ok(a.employeeActive()&&!b.employeeActive());
});

test('相同听记来源合并，双端离线新建编号分离，旧消息回执不回退',t=>{
  const {a,b,pair,tick}=setup(t);
  const source={kind:'hearing',scope:'test',id:'meeting',itemKey:'item-1'};
  for(const d of [a,b]){
    d.tasks.create({title:'同一待办',source});
    d.db.prepare('INSERT INTO notifications VALUES(?,?,?,?,?,?,?,?,?)').run(d===a?'one':'two','weixin','scope','today',d===a?'queued':'sent',1,10,null,null);
  }
  pair();tick(a,b);
  for(const d of [a,b]){
    assert.equal(d.rows('tasks').length,1);
    assert.equal(d.rows('task_sources')[0].task_id,d.rows('tasks')[0].id);
    assert.equal(d.rows('notifications')[0].state,'sent');
  }
  const first=a.tasks.create({title:'A'}),second=b.tasks.create({title:'B'});
  assert.notEqual(first.number,second.number);
  tick(a,b);tick(a,b);
  for(const d of [a,b]){
    assert.equal(d.tasks.get(first.id).number,first.number);
    assert.equal(d.tasks.get(second.id).number,second.number);
    assert.equal(d.db.prepare('PRAGMA foreign_key_check').get(),undefined);
  }
});

test('同周期报告与素材映射到本地标识，重复同步无回声，密文篡改不写入',t=>{
  const {a,b,pair,tick,drive}=setup(t);
  for(const [d,id] of [[a,'one'],[b,'two']]){
    d.db.prepare('INSERT INTO reports VALUES(?,?,?,?,?,?)').run(id,'daily','2026-12-22',1,1,id);
    d.db.prepare('INSERT INTO report_items VALUES(?,?,?,?,?)').run(id,'item',null,'2026-12-22','{}');
  }
  pair();tick(a,b);tick(a,b);
  assert.equal(b.rows('reports')[0].body,'one');
  assert.equal(b.rows('report_items')[0].report_id,'two');
  assert.equal(a.status().checked,1);
  assert.equal(b.status().checked,1);
  a.tasks.create({title:'new'});
  tick(a);
  const file=readdirSync(drive,{recursive:true}).find(p=>p.endsWith('0-2.nm2'));
  const path=join(drive,file);
  const original=readFileSync(path);
  writeFileSync(path,original.subarray(1));
  b.cycle();
  assert.ok(b.status().error);
  assert.equal(b.rows('tasks').length,0);
  writeFileSync(path,original);tick(b);
  assert.equal(b.rows('tasks').length,1);
});

test('两套桌面服务通过正式会话配对，工作区重启后继续同步，未登录不可读取配对信息',async t=>{
  const {startDesktopCandidate}=await import('../database/rc-desktop-entry.mjs');
  const home=mkdtempSync(join(tmpdir(),'nm-two-desktops-'));
  mkdirSync(join(home,'Library/Mobile Documents/com~apple~CloudDocs'),{recursive:true});
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  async function start(name){
    const original=process.env.HOME;
    let app;
    try{
      process.env.HOME=home;
      app=await startDesktopCandidate({workspace:join(home,name),key:'isolated-desktop-synthetic',localRelease:true,port:0});
    }finally{if(original===undefined)delete process.env.HOME;else process.env.HOME=original;}
    t.after(()=>app.close());
    const {origin}=app,headers={origin,'content-type':'application/json'};
    const post=(path,body)=>fetch(origin+'/api/'+path,{method:'POST',headers,body:JSON.stringify(body)});
    assert.equal((await post('settings/cloud',{action:'show'})).status,401);
    const login=await post('desktop-session',{ticket:app.issueDesktopLaunch()});
    headers.cookie=login.headers.get('set-cookie').split(';')[0];
    // The retired test-code API must stay separate from real device pairing.
    assert.equal((await post('settings/icloud-trial',{action:'check',code:'retired'})).status,404);
    return {app,saveModels:payload=>post('settings/ai-models',payload),
      modelStatus:async()=>(await fetch(origin+'/api/settings/ai-models',{headers})).json(),
      cloud:async body=>(await post('settings/cloud',body)).json(),
      add:async title=>assert.equal((await post('tasks/create',{title})).status,201),
      tasks:async()=>(await (await fetch(origin+'/api/workspace',{headers})).json()).tasks};
  }
  const a=await start('a'),b=await start('b');
  await a.add('甲');
  const {code}=await a.cloud({action:'create'});
  assert.equal((await b.cloud({action:'join',code})).error,'');
  assert.equal((await b.tasks())[0].title,'甲');
  await b.add('乙');
  await b.app.close();
  const again=await start('b');
  assert.equal((await again.cloud({action:'status'})).enabled,true);
  assert.equal((await a.cloud({action:'sync'})).error,'');
  assert.equal((await a.tasks()).length,2);
  assert.equal((await a.saveModels(modelConfig('synthetic-key-http'))).status,200);
  assert.equal((await a.cloud({action:'modelSync',allowed:true})).modelState,'sending');
  assert.equal((await again.cloud({action:'sync'})).modelState,'synced');
  const view=await again.modelStatus();
  assert.equal(view.providers[0].hasKey,true);
  assert.ok(!JSON.stringify(view).includes('synthetic-key-http'));
  assert.equal((await a.cloud({action:'sync'})).modelState,'synced');
});

test('备用端显示剩余接管等待，暂停后旧心跳不再授权',t=>{
  const {a,b,pair,tick}=setup(t);
  pair();tick(a,b);tick(a,b);
  for(let i=0;i<4;i++)tick(b);
  assert.equal(b.status().waitSeconds,60);
  assert.equal(b.command({action:'pause'}).verified,false);
  assert.equal(b.command({action:'resume'}).active,false);
  tick(a,b);tick(a,b);
  assert.ok(a.active()&&!b.active());
});

test('R18 同源听记和待办使用各自的本地标识，离线修改保留两份历史且周报引用可回看',t=>{
  const {a,b,pair,tick}=setup(t);
  const day='2026-12-23',projectId='dual-project',clock=()=>Date.parse(day+'T02:00Z');
  for(const [d,id] of [[a,'pref'],[b,'mini']]){
    const services=createWorkspaceServices({db:d.db,workspaceDirectory:d.local,frontendDirectory:d.local,clock});
    d.sales=services.sales;d.reports=services.reports;
    services.catalog.createProject({id:projectId,name:'双机样例'});
    d.db.prepare('INSERT INTO meetings VALUES(?,?,?,?,?,NULL,NULL)').run(id,'same-origin','同一会议',day+'T01:00Z','确认范围');
    d.task=services.tasks.create({title:'首轮核对',source:{kind:'hearing',scope:'test',id:'same-origin',itemKey:'one'},projectId});
  }
  const hit=a.sales.sources.lookup({kind:'meeting',projectId}).items[0];
  assert.equal(hit.id,'pref');
  const data={topic:'decision',when:day};
  const record=a.sales.records.write({kind:'log',title:'仅统计离线样本',projectId,taskId:a.task.id,taskRevision:1,
    requestId:'dual-source-log',refs:[{kind:hit.kind,id:hit.id,quote:hit.excerpt,fingerprint:hit.fingerprint}],data}).record;
  const token=a.sales.weekly({date:day}).sections.find(s=>s.key==='results').origins[0].token;
  a.sales.saveWeek({day,kind:'weekly',expectedRevision:0,selection:[token],body:'记录双机素材'});
  pair();tick(a,b);tick(b,a);
  for(const [d,id] of [[a,'pref'],[b,'mini']]){
    const view=d.sales.workspace({projectId}).items[0];
    assert.equal(view.taskId,d.task.id);
    assert.equal(view.refs[0].id,id);
    assert.equal(view.refs[0].quote,'确认范围');
    const saved=d.reports.getReport('weekly',day).items[0];
    assert.equal(saved.taskId,d.task.id);
    assert.equal(saved.snapshot.origin.taskId,d.task.id);
    assert.equal(view.version,record.version);
    d.sales.records.write({id:record.id,expectedVersion:record.version,expectedRevision:1,taskRevision:d.tasks.get(d.task.id).revision,
      requestId:'offline-update-'+id,title:'修改-'+id,data});
  }
  tick(b,a);tick(a,b);
  for(const d of [a,b]){
    const view=d.sales.workspace({projectId}).items[0];
    assert.equal(view.title,'修改-pref');
    assert.equal(d.sales.records.history({id:record.id}).items.length,3);
    assert.equal(d.rows('task_activities').filter(x=>x.actor==='sales/'+record.id).length,1);
    assert.match(d.rows('task_activities').find(x=>x.actor==='sales/'+record.id).detail,/修改-pref/);
    assert.equal(d.db.prepare('PRAGMA foreign_key_check').get(),undefined);
  }
});

test('手选图标随清单和项目同步与备份，切回自动也同步',t=>{
  const {a,b,mac,pair,tick}=setup(t);
  const first=createCatalogService(a.db),second=createCatalogService(b.db);
  const list=first.createList({name:'客户会议',icon:'presentation',color:'#223344'});
  const project=first.createProject({name:'远航科技',icon:'bot'});
  pair();tick(a,b);
  const copy=mac('restore');
  restoreWorkspaceBackup(copy.db,copy.local,exportWorkspaceBackup(b.db,b.local));
  const restored=createCatalogService(copy.db);
  assert.deepEqual(restored.getList(list.id),list);
  assert.deepEqual(restored.getProject(project.id),project);
  second.updateList(list.id,{icon:null});
  second.updateProject(project.id,{icon:null});
  tick(b,a);
  assert.equal(first.getList(list.id).icon,undefined);
  assert.equal(first.getList(list.id).color,list.color);
  assert.equal(first.getProject(project.id).icon,undefined);
});

test('同云盘发现并核对设备，等待期间重启，免输码合并且不泄露密钥',t=>{
  const {a,b,tick,mac,drive}=setup(t);
  const inspect=d=>d.command({action:'inspect'});
  const enable=d=>d.command({action:'enable',group:inspect(d).space?.group||''});
  a.tasks.create({title:'来自主机'});b.tasks.create({title:'来自备用机'});
  assert.equal(enable(a).code,undefined);
  assert.throws(()=>a.command({action:'show'}));
  assert.throws(()=>b.command({action:'enable',group:''}),/变化/);
  const pending=enable(b);
  assert.ok(pending.pending&&!b.active());
  const second=createCloudWorkspace(b.host);
  assert.equal(second.active(),false);
  const request=inspect(a).request;
  assert.equal(request.fingerprint,pending.fingerprint);
  assert.throws(()=>a.command({...request,action:'approve',fingerprint:'wrong'}),/变化/);
  tick(a,second);assert.equal(b.rows('tasks').length,1);
  a.command({...request,action:'approve'});
  assert.throws(()=>enable(mac('c')),/绑定/);
  tick(second,a);tick(second,a);
  assert.ok(second.status().paired&&a.status().paired);
  assert.equal(a.rows('tasks').length,2);assert.equal(b.rows('tasks').length,2);
  assert.ok(a.active()&&!second.active());
  const {secret}=JSON.parse(readFileSync(join(a.local,'cloud-pair-v2.json')));
  for(const f of readdirSync(drive,{recursive:true}).filter(x=>x.endsWith('.json'))){
    const raw=readFileSync(join(drive,f),'utf8');
    assert.ok(!raw.includes(secret)&&!raw.includes('PRIVATE KEY'));
  }
  assert.ok(!readdirSync(b.local).includes('cloud-request-v1.json'));
  a.command({action:'handoff',allowed:false});tick(second);
  assert.equal(second.status().allowTakeover,false);
  for(let i=0;i<7;i++)tick(second);
  assert.equal(second.active(),false);
  tick(a,second);tick(a,second);
  a.command({action:'handoff',allowed:true});
  for(let i=0;i<7;i++)tick(second);
  assert.ok(second.active()&&!a.active());
  tick(a,second);tick(a,second);
  assert.ok(a.active()&&!second.active());
});

test('兼容旧首选设备，取消、过期与多空间保护',t=>{
  const {a,b,tick,mac}=setup(t);
  a.command({action:'create'});
  assert.match(b.command({action:'inspect'}).issue,/首选/);
  a.command({action:'advertise'});
  const {space}=b.command({action:'inspect'});
  b.command({action:'enable',group:space.group});
  const req=a.command({action:'inspect'}).request;
  b.command({action:'cancel'});assert.ok(b.active());
  assert.throws(()=>a.command({...req,action:'approve'}));
  b.command({action:'enable',group:space.group});
  for(let i=0;i<31;i++)tick(a);
  b.cycle();assert.match(b.status().error,/过期/);
  b.command({action:'cancel'});
  mac('other').command({action:'create'});
  assert.match(b.command({action:'inspect'}).issue,/多个/);
  a.cycle();assert.equal(a.active(),false);
});

test('云盘授权延迟时取消不会自动接入，再次开启可使用已批准的本机身份',t=>{
  const {a,b,tick}=setup(t);
  a.command({action:'enable',group:''});
  const {space}=b.command({action:'inspect'});
  const enable={action:'enable',group:space.group};
  b.command(enable);
  a.command({...a.command({action:'inspect'}).request,action:'approve'});
  b.command({action:'cancel'});
  const restarted=createCloudWorkspace(b.host);
  tick(a);restarted.cycle();
  assert.ok(restarted.active()&&!restarted.status().enabled&&!restarted.status().pending);
  assert.equal(restarted.command({action:'inspect'}).space.group,space.group);
  restarted.command(enable);
  tick(restarted,a);
  assert.ok(restarted.status().paired&&a.status().paired);
});

const modelConfig=key=>({
  providers:[{id:'demo',name:'测试接口',apiKey:key,format:'openai',noKey:false,baseUrl:'https://example.com/v1',models:['demo','extra']}],
  defaultRoute:{providerId:'demo',model:'demo'},routes:{daily:{providerId:'demo',model:'extra'}}
});
function modelPair(t,existing=false){
  const {a,b,drive,tick}=setup(t);
  const source=createWorkbenchModelSettings(a.local),target=createWorkbenchModelSettings(b.local);
  source.save(modelConfig('synthetic-key-first'));
  if(existing)target.save(modelConfig('existing-key'));
  let resets=0;
  const first=createCloudWorkspace({...a.host,models:source});
  const second=createCloudWorkspace({...b.host,models:target,onModelChange(){resets++;}});
  const {code}=first.command({action:'create'});
  second.command({action:'join',code});
  tick(first,second,first);
  return {first,second,source,target,drive,a,b,tick,resets:()=>resets};
}
test('个人配置仅在首选端开启后加密发送，接收、轮换、重启与停用不泄露密钥',t=>{
  const {first,second,source,target,drive,a,b,tick,resets}=modelPair(t);
  assert.equal(target.status().providers.length,0);
  assert.throws(()=>second.command({action:'modelSync',allowed:true}));
  assert.equal(first.command({action:'modelSync',allowed:true}).modelState,'sending');
  tick(second,first);
  assert.equal(first.status().modelState,'synced');
  assert.deepEqual(target.snapshotForSync(),source.snapshotForSync());
  assert.equal(resets(),1);
  for(const host of [a,b]){
    assert.ok(!JSON.stringify(exportWorkspaceBackup(host.db,host.local)).includes('synthetic-key'));
    assert.ok(!JSON.stringify(host.rows('cloud_preferences')).includes('synthetic-key'));
  }
  for(const path of readdirSync(drive,{recursive:true}).filter(p=>p.endsWith('.nm2')))
    assert.ok(!readFileSync(join(drive,path)).includes('synthetic-key'));
  assert.ok(!JSON.stringify([first.status(),second.status(),target.status()]).includes('synthetic-key'));
  const restarted=createCloudWorkspace({...b.host,models:createWorkbenchModelSettings(b.local)});
  tick(restarted,first);
  assert.equal(restarted.status().modelState,'synced');
  source.save(modelConfig('synthetic-key-second'));
  tick(first,restarted,first);
  assert.equal(createWorkbenchModelSettings(b.local).snapshotForSync().providers[0].apiKey,'synthetic-key-second');
  first.command({action:'modelSync',allowed:false});
  source.save(modelConfig('synthetic-key-third'));
  tick(first,restarted);
  assert.equal(restarted.status().modelSharing,false);
  assert.equal(first.status().modelState,'off');
  assert.equal(createWorkbenchModelSettings(b.local).snapshotForSync().providers[0].apiKey,'synthetic-key-second');
});
test('模型冲突保留本机，确认受版本约束，损坏的独立配置不阻断任务',t=>{
  const {first,second,source,target,drive,a,b,tick}=modelPair(t,true);
  first.command({action:'modelSync',allowed:true});
  tick(second,first);
  assert.equal(second.status().modelState,'conflict');
  assert.equal(first.status().modelState,'remoteConflict');
  assert.equal(target.snapshotForSync().providers[0].apiKey,'existing-key');
  assert.throws(()=>second.command({action:'adoptModels',version:0}));
  second.command({action:'adoptModels',version:1});
  assert.deepEqual(target.snapshotForSync(),source.snapshotForSync());
  source.save(modelConfig('synthetic-key-new'));
  a.tasks.create({title:'任务仍能送达'});
  tick(first);
  const path=join(drive,readdirSync(drive,{recursive:true}).find(p=>p.endsWith('models-0.nm2')));
  const packet=readFileSync(path);
  writeFileSync(path,'invalid');
  tick(second);
  assert.equal(second.status().modelState,'error');
  assert.equal(b.rows('tasks')[0].title,'任务仍能送达');
  assert.equal(target.snapshotForSync().providers[0].apiKey,'synthetic-key-first');
  writeFileSync(path,packet);
  tick(second);
  assert.deepEqual(target.snapshotForSync(),source.snapshotForSync());
  target.save(modelConfig('local-change'));
  tick(second);
  assert.equal(second.status().modelState,'conflict');
});
test('变更先于心跳到达时可按顺序接收，并在心跳追上后防止回退',t=>{
  const {a,b,pair,drive,tick}=setup(t);
  pair();tick(a,b);
  const path=join(drive,readdirSync(drive,{recursive:true}).find(p=>p.endsWith('heartbeat-0.nm2')));
  const before=readFileSync(path);
  a.tasks.create({title:'先到达的批次'});tick(a);
  const after=readFileSync(path);
  writeFileSync(path,before);
  tick(b,b);
  assert.equal(b.rows('tasks').length,1);
  writeFileSync(path,after);tick(b,a);
  assert.equal(a.status().confirmedAt,b.status().receivedAt);
  writeFileSync(path,before);b.cycle();
  assert.match(b.status().error,/回退/);
});
test('服务运行时无需手工同步即可快速发送和确认新任务',async t=>{
  const {a,b,pair,tick}=setup(t);
  pair();tick(a,b);
  try{
    a.start();b.start();
    a.tasks.create({title:'快速发送'});
    const until=Date.now()+7000;
    while(Date.now()<until&&a.status().confirmed<2)await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(b.rows('tasks').length,1);
    assert.equal(a.status().confirmed,2);
  }finally{a.stop();b.stop();}
});

test('协作单永久删除优先于另一台 Mac 的离线恢复，不留下迟到的协作历史',t=>{
  const {a,b,pair,tick}=setup(t);
  const clock=()=>Date.parse('2026-12-29T04:00Z');
  for(const d of [a,b])d.services=createWorkspaceServices({db:d.db,workspaceDirectory:d.local,frontendDirectory:d.local,clock});
  const projectId=a.services.catalog.createProject({name:'双机删除验证'}).id;
  const primary=a.services.sales.records;
  const {record}=primary.write({kind:'assignment',projectId,requestId:'dual-create-order',title:'整理测试记录',
    refs:[],data:{target:'person',owner:'验收同事',output:'交回记录',due:'2026-12-30'}});
  const args=r=>({id:r.id,expectedRevision:r.revision,expectedVersion:r.version});
  const trash=primary.write({...args(record),action:'delete',requestId:'dual-trash-order'}).record;
  pair();tick(a,b);tick(b,a);
  const secondary=b.services.sales.records;
  assert.equal(secondary.get(record.id).trashed,true);
  secondary.purge({...args(trash),confirmed:true});
  primary.write({...args(trash),action:'undelete',requestId:'dual-restore-order'});
  tick(a,b);tick(b,a);tick(a,b);
  for(const d of [a,b]){
    assert.throws(()=>d.services.sales.records.get(record.id),/不存在/);
    assert.deepEqual(d.rows('audit_logs').filter(r=>r.entity_id===record.id).map(r=>JSON.parse(r.detail_json)),[{id:record.id,purged:true}]);
    assert.ok(!JSON.stringify(d.rows('cloud_conflicts')).includes('整理测试记录'));
  }
});
