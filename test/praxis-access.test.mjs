import assert from 'node:assert/strict';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,statSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createAgentAccess} from '../database/agent-access.mjs';
import {createAgentClient} from '../database/agent-client.mjs';
import {createPraxisAccess,localPraxisAccess} from '../database/praxis-access.mjs';
import {pairingPath,praxisAgent,readPairing} from '../database/praxis-credential.mjs';
import {createPraxisClient} from '../database/praxis-transport.mjs';
import {migrateLegacy} from '../database/legacy-import.mjs';
import {createNotificationSettings} from '../database/notification-settings.mjs';
import {openPreviewWorkspace} from '../database/preview-mcp.mjs';
import {createWorkspaceHttpServer} from '../database/workspace-http.mjs';

const grant={agent:praxisAgent,action:'enable-praxis',confirmed:true,reports:false};
const revoke={agent:praxisAgent,action:'revoke-praxis',confirmed:true};
const configure={...grant,action:'configure-praxis',expectedRevision:null,write:false,drafts:false,reminders:false,durationMinutes:null};
const task={confirmed:true,idempotencyKey:'praxis-task-001',title:'开物演示复盘'};
const call=async(client,name,params)=>JSON.parse((await client.call(name,params)).content[0].text);
function isolated(t){
  const home=mkdtempSync(join(tmpdir(),'praxis-approval-')),workspace=join(home,'workspace');
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  migrateLegacy({browser:{tasks:[],lists:[]},output:workspace});
  const keys=new Map();
  const options={locked:false};
  const credential=async(action,id,bytes)=>{
    if(options.locked)throw Error('locked');
    if(action==='add'){assert.equal(bytes.length,32);keys.set(id,Buffer.from(bytes));}
    if(action==='remove'){keys.delete(id);}
    if(action==='read')return Buffer.from(keys.get(id));
  };
  let time=Date.parse('2026-12-22T10:00:00+08:00');
  const clock=()=>time;
  const pairing=()=>createPraxisAccess(home,credential,clock);
  const token=()=>keys.get(readPairing(home).id).toString('base64url');
  return {home,workspace,path:pairingPath(home),keys,credential,options,clock,pairing,token,advance:ms=>time+=ms};
}

async function serve(t,{files=false}={}){
  const f=isolated(t);
  const frontendDirectory=files?join(f.home,'frontend'):undefined;
  if(files){
    mkdirSync(join(frontendDirectory,'assets'),{recursive:true});
    writeFileSync(join(frontendDirectory,'index.html'),'<body></body>');
    writeFileSync(join(frontendDirectory,'assets','app.js'),'');
  }
  let db,server,origin,cookie;
  async function stop(){
    if(server){
      server.closeEventStreams();
      await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
      db.close();server=null;
    }
  }
  const post=(path,body,extra={cookie})=>fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...extra},body:JSON.stringify(body)});
  async function start(){
    await stop();
    db=openPreviewWorkspace(f.workspace,{writable:true});
    server=createWorkspaceHttpServer({db,frontendDirectory,workspaceDirectory:f.workspace,key:'synthetic-owner',localRelease:true,clock:f.clock},
      (_,shared)=>({agents:createAgentAccess(db,{...shared,notificationSettings:createNotificationSettings(db,{clock:f.clock})},f.clock,f.pairing())}));
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;
    const login=await post('/api/desktop-session',{ticket:server.issueDesktopLaunch()},{});
    assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
  }
  t.after(stop);
  await start();
  const manage=(body,extra)=>post('/api/settings/agents',body,extra);
  const status=async()=>await (await fetch(origin+'/api/settings/agents',{headers:{cookie}})).json();
  const tcp=token=>createAgentClient({NIUMA_AGENT_PORT:String(server.address().port),NIUMA_AGENT_TOKEN:token});
  const client=(token=f.token())=>createPraxisClient(f.home,token);
  async function backup(){
    const response=await fetch(origin+'/api/workspace-backup',{headers:{cookie}});
    assert.equal(response.status,200);
    return response.text();
  }
  async function stage(name){
    const res=await fetch(origin+'/api/attachments/stage?'+new URLSearchParams({name,mime:'text/plain'}),
      {method:'POST',headers:{cookie,origin,'content-type':'application/octet-stream'},body:name});
    assert.equal(res.status,201);
    return (await res.json()).token;
  }
  return {...f,post,start,manage,status,client,tcp,backup,stop,stage};
}

test('开物长期授权须明确确认，不延长旧授权，不新增任何写权限',async t=>{
  const f=await serve(t);
  assert.equal((await f.manage(grant,{})).status,401);
  for(const bad of [{confirmed:false},{agent:'other'},{reports:1},{write:true},{assign:true},{drafts:true},{reminders:true}]){
    assert.equal((await f.manage({...grant,...bad})).status,400);
  }
  assert.equal(f.keys.size,0);
  const short={agent:praxisAgent,action:'grant',write:true,reports:true,confirmed:true};
  const old=f.tcp((await (await f.manage(short)).json()).token);
  assert.ok((await old.tools).some(tool=>tool.name==='create_task'));
  const response=await f.manage(grant);
  assert.equal(response.status,200);
  const visible=await response.json();
  assert.equal(visible.praxis.active,true);
  assert.equal(visible.praxis.reports,false);
  assert.deepEqual(visible.grants,[]);
  assert.equal(visible.token,undefined);
  assert.equal((await f.manage(grant)).status,409);
  assert.equal((await f.manage(short)).status,409);
  await assert.rejects(old.tools,/AUTH_EXPIRED/);
  await assert.rejects(f.tcp(f.token()).tools,/AUTH_EXPIRED/);
  const client=f.client();
  assert.deepEqual((await client.tools).map(t=>t.name),['list_tasks','list_catalog']);
  for(const name of ['create_task','complete_task','record_progress','assign_task','close_task','save_report_draft',
    'list_reminders','get_reminder_settings','get_report','get_report_materials']){
    const result=await client.call(name,{});
    assert.equal(result.isError,true);
    assert.equal(JSON.parse(result.content[0].text).error,'NOT_ALLOWED');
  }
  assert.equal(statSync(f.path).mode&0o777,0o600);
  const record=readPairing(f.home);
  for(const data of [JSON.stringify(visible),JSON.stringify(await f.status()),await f.backup()]){
    for(const value of [record.id,record.digest,f.token()])assert.ok(!data.includes(value));
  }
  assert.ok(!readFileSync(f.path,'utf8').includes(f.token()));
});

test('临时授权与长期凭证的通道互不通用，撤销开物不会撤销其他客户端',async t=>{
  const f=await serve(t);
  const other={action:'grant',agent:'another',confirmed:true,write:true,reports:true,reminders:true};
  const {token}=await (await f.manage(other)).json();
  await f.manage(grant);
  await assert.rejects(f.client(token).tools,/AUTH_EXPIRED/);
  const long=f.client();
  assert.equal((await long.call('list_tasks',{})).structuredContent.total,0);
  assert.ok((await f.tcp(token).tools).some(t=>t.name==='create_task'));
  f.options.locked=true;
  const result=await (await f.manage(revoke)).json();
  assert.equal(result.praxis.active,false);
  assert.match(result.warning,/已撤销/);
  await assert.rejects(long.tools,/AUTH_EXPIRED/);
  assert.ok((await f.tcp(token).tools).some(t=>t.name==='list_reminders'));
  assert.equal((await f.manage(revoke)).status,200);
});

test('开物授权跨服务重启、长期离线仍可只读，临时授权独立到期，撤销后原连接失效',async t=>{
  const f=await serve(t);
  const issued=await f.manage({...grant,reports:true});
  assert.equal(issued.status,200);
  const token=f.token();
  const temporary=f.tcp((await (await f.manage({agent:'short-lived',action:'grant',write:false,reports:false,confirmed:true})).json()).token);
  f.advance(3600000);
  await assert.rejects(temporary.tools,/AUTH_EXPIRED/);
  const client=f.client(token);
  assert.equal((await client.tools).length,4);
  await f.stop();
  await assert.rejects(client.tools);
  f.advance(365*86400000);
  await f.start();
  assert.equal((await f.status()).praxis.reports,true);
  assert.deepEqual((await client.tools).map(t=>t.name),['list_tasks','list_catalog','get_report','get_report_materials']);
  assert.ok((await client.tools).every(t=>t.annotations.readOnlyHint));
  for(const name of ['save_report_draft','get_reminder_settings','create_task']){
    assert.equal(JSON.parse((await client.call(name,{})).content[0].text).error,'NOT_ALLOWED');
  }
  assert.equal((await client.call('get_report_materials',{kind:'week',date:'2026-12-22'})).structuredContent.total,0);
  assert.equal((await f.manage(revoke)).status,200);
  assert.equal(f.keys.size,0);
  await assert.rejects(client.tools,/AUTH_EXPIRED/);
  assert.equal((await f.manage(grant)).status,200);
  assert.notEqual(f.token(),token);
  await assert.rejects(client.tools,/AUTH_EXPIRED/);
  assert.equal((await f.client().tools).length,2);
});

test('开物授权不随备份恢复，预览无影响，导入后重启也不能访问新数据',async t=>{
  const f=await serve(t);
  await f.manage(grant);
  const token=f.token();
  const backup={tasks:[{id:'synth',done:false,created:1,title:'恢复后才出现的任务'}],lists:[]};
  const preview=await (await f.post('/api/legacy-import/check',{backup})).json();
  assert.equal((await f.client().tools).length,2);
  const applied=await f.post('/api/legacy-import/apply',{backup,previewId:preview.previewId});
  assert.equal(applied.status,201);
  assert.ok(!existsSync(f.path));
  await f.start();
  assert.equal((await f.status()).praxis.active,false);
  await assert.rejects(f.client(token).tools);
});

test('锁定、取消、重复授权与清理失败均不遗留可用的长期权限',async t=>{
  const f=isolated(t),p=f.pairing();
  f.options.locked=true;
  await assert.rejects(p.enable(false,()=>true),{status:409});
  assert.equal(p.status().active,false);
  f.options.locked=false;
  await assert.rejects(p.enable(false,()=>false),{status:401});
  assert.equal(f.keys.size,0);
  const enabling=p.enable(false,()=>true);
  await assert.rejects(p.enable(true,()=>true),{status:409});
  await enabling;
  const token=f.token();
  f.options.locked=true;
  assert.equal(await p.revoke(),false);
  assert.equal(p.authorize(token),null);
  assert.equal(f.pairing().authorize(token),null);
});

test('授权等待钥匙串时拒绝覆盖、恢复与同标识临时写权限，会话退出后停止签发',async t=>{
  const f=isolated(t),db=openPreviewWorkspace(f.workspace,{writable:true});
  t.after(()=>db.close());
  const gate=Promise.withResolvers();
  const access=createPraxisAccess(f.home,async(...args)=>{
    if(args[0]==='add')await gate.promise;
    return f.credential(...args);
  },f.clock);
  const agents=createAgentAccess(db,{},f.clock,access);
  let active=true;
  const granting=agents.settings(grant,()=>active);
  await assert.rejects(agents.settings({...grant,action:'grant',write:true}),{status:409});
  assert.throws(()=>agents.beforeRestore(),{status:409});
  active=false;
  gate.resolve();
  await assert.rejects(granting,{status:401});
  assert.equal(f.keys.size,0);
  assert.equal(existsSync(f.path),false);
  assert.equal(access.reserved(),false);
});

test('开物凭据与工作区、权限绑定。变更范围、关联链接或损坏的记录拒绝访问',async t=>{
  const f=isolated(t),p=f.pairing();
  assert.equal(localPraxisAccess({workspaceDirectory:f.workspace,clock:f.clock}),null);
  await p.enable(false,()=>true);
  const token=f.token(),record=readPairing(f.home);
  writeFileSync(f.path,JSON.stringify({...record,reports:true}));
  assert.equal(p.authorize(token),null);
  writeFileSync(f.path,JSON.stringify(record));
  chmodSync(f.path,0o644);
  assert.equal(p.authorize(token),null);
  chmodSync(f.path,0o600);
  assert.equal(p.authorize(token).write,false);
  const db=join(f.workspace,'workspace.sqlite');
  renameSync(db,db+'.old');
  writeFileSync(db,'',{mode:0o600});
  assert.equal(p.authorize(token),null);
  assert.equal(p.status().invalid,true);
  const target=join(f.home,'other');
  renameSync(f.path,target);symlinkSync(target,f.path);
  assert.equal(p.authorize(token),null);
  assert.equal(p.status().invalid,true);
  await p.revoke();
  assert.equal(readFileSync(target,'utf8'),JSON.stringify(record));
  writeFileSync(f.path,'{broken',{mode:0o600});
  assert.equal(p.status().invalid,true);
  assert.equal(p.authorize(token),null);
  unlinkSync(f.path);
});

test('升级前的 1.7.13 配对始终只读。修改时换证，旧会话和过期页面不能沿用新权限',async t=>{
  const f=await serve(t);
  const s=statSync(join(f.workspace,'workspace.sqlite'),{bigint:true});
  const workspace=s.ino+'-'+s.birthtimeNs;
  const id=randomUUID(),issuedAt=f.clock(),secret=randomBytes(32);
  f.keys.set(id,secret);
  const digest=createHmac('sha256',secret).update(JSON.stringify([1,praxisAgent,id,workspace,true,issuedAt])).digest('hex');
  const record={version:1,id,workspace,issuedAt,reports:true,digest};
  writeFileSync(f.path,JSON.stringify(record),{mode:0o600});
  await f.start();
  const old=f.client();
  const {praxis:prior}=await f.status();
  assert.equal(prior.expiresAt,null);
  assert.equal(prior.active,true);
  assert.equal(prior.write,false);
  assert.equal(prior.reports,true);
  assert.equal((await call(old,'create_task',task)).error,'NOT_ALLOWED');
  writeFileSync(f.path,JSON.stringify({...record,write:true}));
  await assert.rejects(old.tools,/AUTH_EXPIRED/);
  writeFileSync(f.path,JSON.stringify(record));
  const edit={...configure,write:true,expectedRevision:prior.revision};
  f.options.locked=true;
  assert.equal((await f.manage(edit)).status,409);
  assert.equal((await old.tools).length,4);
  assert.equal((await f.status()).praxis.revision,prior.revision);
  f.options.locked=false;
  const result=await f.manage(edit);
  assert.equal(result.status,200);
  const updated=await result.json();
  assert.equal(updated.praxis.write,true);
  assert.equal(updated.praxis.expiresAt,null);
  assert.notEqual(updated.praxis.revision,prior.revision);
  assert.equal(updated.token,undefined);
  assert.ok(!f.keys.has(id));
  assert.equal(f.keys.size,1);
  assert.equal((await f.manage(edit)).status,409);
  assert.equal((await f.manage({...revoke,expectedRevision:prior.revision})).status,409);
  await assert.rejects(old.tools,/AUTH_EXPIRED/);
  const writer=f.client();
  const created=await call(writer,'create_task',task);
  assert.equal(created.revision,1);
  f.advance(365*86400000);
  await f.start();
  assert.equal((await call(writer,'create_task',task)).replayed,true);
  const reader=await f.manage({...configure,expectedRevision:updated.praxis.revision});
  assert.equal(reader.status,200);
  assert.equal((await call(writer,'create_task',task)).error,'AUTH_EXPIRED');
  assert.equal((await call(f.client(),'create_task',task)).error,'NOT_ALLOWED');
  assert.equal((await call(f.client(),'list_tasks',{})).total,1);
});

test('读写授权包含任务操作。报告、草稿和提醒的附加权限各自检查',async t=>{
  const f=await serve(t);
  const basic={...configure,write:true,durationMinutes:60};
  assert.equal((await f.manage(basic)).status,200);
  const client=f.client();
  assert.deepEqual((await client.tools).map(t=>t.name),
    ['list_tasks','list_catalog','create_task','assign_task','record_progress','complete_task','close_task']);
  assert.equal((await call(client,'create_task',{...task,confirmed:false})).error,'INVALID_INPUT');
  assert.equal((await call(client,'create_task',{title:'缺少幂等键',confirmed:true})).error,'INVALID_INPUT');
  const {number}=await call(client,'create_task',task);
  const args={number,expectedRevision:1,idempotencyKey:'progress-1',progress:'已完成部署',confirmed:true};
  assert.equal((await call(client,'record_progress',args)).status,'doing');
  assert.equal((await call(client,'record_progress',args)).replayed,true);
  assert.equal((await call(client,'record_progress',{...args,idempotencyKey:'progress-2'})).error,'REVISION_CONFLICT');
  const done={number,expectedRevision:2,idempotencyKey:'complete-1',result:'核对通过',confirmed:true};
  assert.equal((await call(client,'complete_task',done)).status,'done');
  for(const name of ['save_report_draft','get_report','list_reminders','get_reminder_settings','delete_task','send_report'])
    assert.equal((await call(client,name,{})).error,'NOT_ALLOWED');
  const add=async next=>{
    const {praxis}=await f.status();
    const response=await f.manage({...basic,expectedRevision:praxis.revision,reports:true,...next});
    assert.equal(response.status,200);
    return f.client();
  };
  const readReport=await add({reminders:true});
  assert.equal((await call(readReport,'get_reminder_settings',{})).first,24);
  const day={kind:'day',date:'2026-12-22'};
  const save={...day,confirmed:true,expectedRevision:0,idempotencyKey:'save-draft-1',body:'回顾部署进度'};
  assert.equal((await call(readReport,'save_report_draft',save)).error,'NOT_ALLOWED');
  const drafts=await add({drafts:true});
  assert.equal((await call(drafts,'get_reminder_settings',{})).error,'NOT_ALLOWED');
  assert.equal((await call(drafts,'save_report_draft',save)).revision,1);
  assert.equal((await call(drafts,'save_report_draft',save)).replayed,true);
  assert.equal((await call(drafts,'get_report',day)).report.body,save.body);
  const {writes}=await f.status();
  assert.equal(writes.length,4);
  assert.ok(writes.every(w=>w.agent===praxisAgent));
});

test('自定义期限精确到分钟，调整权限不强制续期，已连接、休眠和重启后都严格到期',async t=>{
  const f=await serve(t);
  const start=f.clock();
  assert.equal((await f.manage({...configure,durationMinutes:37})).status,200);
  const first=(await f.status()).praxis;
  assert.equal(first.expiresAt,start+37*60000);
  f.advance(15*60000);
  const change={...configure,write:true,durationMinutes:'keep',expectedRevision:first.revision};
  assert.equal((await f.manage(change)).status,200);
  const changed=(await f.status()).praxis;
  assert.equal(changed.issuedAt,f.clock());
  assert.equal(changed.expiresAt,first.expiresAt);
  const client=f.client();
  await f.start();
  f.advance(22*60000-1);
  assert.ok((await client.tools).some(t=>t.name==='create_task'));
  f.advance(1);
  assert.equal((await call(client,'create_task',task)).error,'AUTH_EXPIRED');
  const expired=(await f.status()).praxis;
  assert.equal(expired.active,false);
  assert.equal(expired.expired,true);
  assert.equal((await f.manage({...change,expectedRevision:expired.revision})).status,409);
  await f.start();
  await assert.rejects(client.tools);
  const renew={...configure,durationMinutes:1,expectedRevision:expired.revision};
  assert.equal((await f.manage(renew)).status,200);
  assert.equal((await f.status()).praxis.expiresAt,f.clock()+60000);
  assert.equal((await call(f.client(),'list_tasks',{})).total,0);
  await assert.rejects(client.tools,/AUTH_EXPIRED/);
  f.advance(86400000);
  assert.equal((await f.status()).praxis.expired,true);
  assert.equal((await f.manage(revoke)).status,200);
  assert.equal(f.keys.size,0);
});

test('钥匙串确认期间到期，保留期限的改权不能续期。重新授权从保存成功时起算',async t=>{
  const f=isolated(t),first=f.pairing();
  await first.configure({...configure,durationMinutes:1},()=>true);
  const prior=first.status(),token=f.token();
  const slow=createPraxisAccess(f.home,async(...args)=>{
    if(args[0]==='add')f.advance(60000);
    return f.credential(...args);
  },f.clock);
  const change={...configure,write:true,expectedRevision:prior.revision,durationMinutes:'keep'};
  await assert.rejects(slow.configure(change,()=>true),{status:409});
  assert.equal(f.keys.size,1);
  assert.equal(slow.status().revision,prior.revision);
  assert.equal(slow.status().expired,true);
  assert.equal(slow.authorize(token),null);
  await slow.configure({...change,durationMinutes:1},()=>true);
  assert.equal(f.keys.size,1);
  assert.equal(slow.status().expiresAt,f.clock()+60000);
  assert.equal(slow.authorize(f.token()).write,true);
  assert.equal(slow.authorize(token),null);
});

test('收回写权限后即使无法清理旧钥匙串，旧会话也不能继续写入',async t=>{
  const f=isolated(t);
  const access=createPraxisAccess(f.home,async(...args)=>{
    if(args[0]==='remove')throw Error('locked');
    return f.credential(...args);
  },f.clock);
  await access.configure({...configure,write:true,reports:true,drafts:true},()=>true);
  const token=f.token();
  const edit={...configure,reminders:true,expectedRevision:access.status().revision};
  assert.equal(await access.configure(edit,()=>true),false);
  assert.equal(f.keys.size,2);
  const restarted=f.pairing();
  assert.equal(restarted.authorize(token),null);
  const reader=restarted.authorize(f.token());
  assert.deepEqual(reader.allowedWrites,[]);
  assert.deepEqual(reader.allowedReads,['list_tasks','list_catalog','list_reminders','get_reminder_settings']);
});

test('非法配置、过期时间和写权限篡改均拒绝访问',async t=>{
  const f=await serve(t);
  assert.equal((await f.manage(configure,{})).status,401);
  for(const invalid of [
    {confirmed:false},{agent:'another'},{write:1},{drafts:true},{write:true,drafts:true},{drafts:true,reports:true},
    {reminders:1},{reports:null},{assign:true},{expiresAt:null},{allowedWrites:['create_task']},{durationMinutes:undefined},
    {expectedRevision:undefined},...[0,-2,'60',true,'keep',1.5,3650*1440+1].map(durationMinutes=>({durationMinutes}))
  ]){
    const res=await f.manage({...configure,...invalid});
    assert.equal(res.status,invalid.durationMinutes==='keep'?409:400);
  }
  assert.equal(f.keys.size,0);
  assert.equal((await f.manage({...configure,reports:true,durationMinutes:60})).status,200);
  const client=f.client(),record=readPairing(f.home);
  for(const patch of [{expiresAt:null},{expiresAt:record.expiresAt+1},{reminders:true},{write:true},{write:true,drafts:true},{assign:true}]){
    writeFileSync(f.path,JSON.stringify({...record,...patch}));
    await assert.rejects(client.tools,/AUTH_EXPIRED/);
  }
  writeFileSync(f.path,JSON.stringify(record));
  assert.equal((await client.tools).length,4);
});

test('开物 10 种权限范围与 9 种时长交叉验证，更换后仅新凭证有效',async t=>{
  const f=await serve(t);
  let expectedRevision=null,old,runs=0;
  const base=['list_tasks','list_catalog'];
  const edits=['create_task','record_progress','assign_task','close_task','complete_task'];
  const materials=['get_report_materials','get_report'];
  const notifications=['get_reminder_settings','list_reminders'];
  const all=[...base,...edits,'save_report_draft',...materials,...notifications];
  for(const write of [false,true])for(const mode of (write?[0,1,2]:[0,1]))for(const reminders of [false,true]){
    const reports=mode>=1,drafts=mode===2;
    const allowed=new Set([...base,...(write?edits:[]),...(reports?materials:[]),
      ...(drafts?['save_report_draft']:[]),...(reminders?notifications:[])]);
    for(const durationMinutes of [1,60,1440,10080,43200,129600,525600,3650*1440,null]){
      const response=await f.manage({...configure,expectedRevision,write,reminders,reports,drafts,durationMinutes});
      assert.equal(response.status,200);
      const {praxis:a}=await response.json();
      assert.equal(a.expiresAt,durationMinutes===null?null:f.clock()+durationMinutes*60000);
      expectedRevision=a.revision;
      const c=f.client();
      if(old)await assert.rejects(old.tools,/AUTH_EXPIRED/);
      assert.deepEqual(new Set((await c.tools).map(t=>t.name)),allowed);
      for(const name of all)if(!allowed.has(name))assert.equal((await call(c,name,{})).error,'NOT_ALLOWED');
      assert.equal(f.keys.size,1);
      runs++;
      old=c;
    }
  }
  assert.equal(runs,90);
  // The final combination is an unrestricted-duration task writer.
  const list=(await(await f.post('/api/lists/create',{name:'验证专用清单',color:'#ad9aff'})).json()).list;
  const item=await call(old,'create_task',task);
  const assigned=await call(old,'assign_task',{number:item.number,expectedRevision:item.revision,listId:list.id,confirmed:true,idempotencyKey:'assign-test'});
  assert.equal(assigned.revision,2);
  assert.equal((await call(old,'list_tasks',{number:item.number})).items[0].listId,list.id);
  const closed=await call(old,'close_task',{number:item.number,expectedRevision:assigned.revision,result:'演示结束',idempotencyKey:'close-demo',confirmed:true});
  assert.equal(closed.status,'closed');
  assert.equal((await f.manage({...revoke,expectedRevision})).status,200);
  assert.equal(f.keys.size,0);
});

test('R18-01 从 1.7 重新授权才可读取限定项目的资料与简报，保留独立的只读和期限',async t=>{
  const f=await serve(t);
  const projectId=(await (await f.post('/api/projects/create',{name:'合成客户'})).json()).project.id;
  const other=(await (await f.post('/api/projects/create',{name:'另一客户'})).json()).project.id;
  const sales={materials:true,assignments:'none',only:false,projectId};
  const old=(await (await f.manage({...configure,write:true,reports:true,reminders:true,drafts:true})).json()).praxis;
  const oldClient=f.client();
  assert.equal((await oldClient.tools).length,12);
  assert.equal((await call(oldClient,'search_materials',{})).error,'NOT_ALLOWED');
  for(const invalid of [null,{}, {...sales,only:true},{...sales,projectId:'invalid'},{...sales,unknown:true}]){
    assert.equal((await f.manage({...configure,expectedRevision:old.revision,sales:invalid})).status,400);
  }
  for(const pid of [projectId,other]){
    assert.equal((await f.post('/api/sales/write',{requestId:randomUUID(),kind:'log',title:'记录 '+pid,projectId:pid,data:{topic:'progress',when:'2026-12-22'}})).status,200);
  }
  await f.post('/api/sales/write',{requestId:randomUUID(),kind:'log',title:'内部备忘项',projectId,data:{topic:'progress',when:'2026-12-22',visibility:'personal'}});
  const next=await (await f.manage({...configure,sales,expectedRevision:old.revision,durationMinutes:5})).json();
  assert.deepEqual(next.praxis.sales,sales);
  assert.equal(readPairing(f.home).version,3);
  await assert.rejects(oldClient.tools,/AUTH_EXPIRED/);
  let c=f.client();
  assert.deepEqual((await c.tools).map(r=>r.name),['list_tasks','list_catalog','search_materials','get_project_brief']);
  const logs=await call(c,'search_materials',{kind:'log'});
  assert.equal(logs.total,1);
  assert.equal((await call(c,'search_materials',{q:'内部备忘项'})).total,0);
  assert.equal((await call(c,'search_materials',{q:'记录 '+projectId})).items[0].id,logs.items[0].id);
  assert.equal(logs.items[0].title,'记录 '+projectId);
  const source=await call(c,'search_materials',{kind:'project'});
  assert.equal(source.total,1);
  const brief=await call(c,'get_project_brief',{projectId});
  assert.equal(brief.questions.length,3);
  assert.ok(!brief.brief.includes(other));
  assert.ok(!brief.brief.includes('内部备忘项'));
  for(const tool of ['search_materials','get_project_brief'])assert.equal((await call(c,tool,{projectId:other})).error,'NOT_ALLOWED');
  await f.start();
  c=f.client();
  assert.equal((await call(c,'search_materials',{kind:'project'})).items[0].id,projectId);
  f.advance(300001);
  await assert.rejects(c.tools,/AUTH_EXPIRED/);
});
test('R18-07 仅委派权限只读受托摘录，提交幂等、版本校验及人工退回，不能自行验收',async t=>{
  const f=await serve(t);
  const projectId=(await (await f.post('/api/projects/create',{name:'隔离项目'})).json()).project.id;
  const write=async data=>(await (await f.post('/api/sales/write',{requestId:randomUUID(),projectId,...data})).json()).record;
  const data={owner:'praxis-mac',target:'agent',due:'2026-12-24',output:'验证清单'};
  await write({kind:'log',title:'内部底价',data:{topic:'progress',when:'2026-12-22'}});
  await write({kind:'assignment',title:'其他人',data:{...data,owner:'other'}});
  const assigned=await write({kind:'assignment',title:'整理验证清单',data});
  const sales={materials:false,assignments:'submit',only:true,projectId};
  for(const invalid of [{write:true},{reports:true},{reminders:true}])
    assert.equal((await f.manage({...configure,...invalid,sales})).status,400);
  const saved=await (await f.manage({...configure,sales})).json();
  const c=f.client();
  assert.deepEqual((await c.tools).map(t=>t.name),['list_assignments','submit_assignment']);
  for(const tool of ['search_materials','get_project_brief','get_report','list_tasks','list_catalog','create_task','approve_assignment'])
    assert.equal((await call(c,tool,{})).error,'NOT_ALLOWED');
  const read=()=>call(c,'list_assignments',{});
  const first=await read();
  assert.equal(first.total,1);
  assert.ok(!JSON.stringify(first).includes('内部底价'));
  assert.equal(first.items[0].id,assigned.id);
  const submission={id:assigned.id,expectedRevision:assigned.revision,expectedVersion:assigned.version,result:'含证据的草稿',
    confirmed:true,idempotencyKey:'sales-submit-001'};
  assert.equal((await call(c,'submit_assignment',{...submission,confirmed:false})).error,'INVALID_INPUT');
  assert.equal((await call(c,'submit_assignment',submission)).status,'submitted');
  assert.equal((await call(c,'submit_assignment',submission)).replayed,true);
  assert.equal((await call(c,'submit_assignment',{...submission,result:'改稿'})).error,'KEY_CONFLICT');
  assert.equal((await read()).total,0);
  const current=(await (await f.post('/api/sales/workspace',{projectId})).json()).items.find(i=>i.id===assigned.id);
  assert.equal(current.delivery,submission.result);
  await write({id:current.id,action:'return',note:'补上出处',expectedVersion:current.version,expectedRevision:current.revision});
  assert.equal((await read()).items[0].feedback,'补上出处');
  assert.equal((await call(c,'submit_assignment',{...submission,idempotencyKey:'sales-submit-002'})).error,'CONFLICT');
  assert.equal((await f.manage({...revoke,expectedRevision:saved.praxis.revision})).status,200);
  await assert.rejects(c.tools,/AUTH_EXPIRED/);
});

test('开物项目范围覆盖目录、任务、提醒、报告素材、资料检索和写入回执',async t=>{
  const f=await serve(t,{files:true});
  const make=async name=>{
    const projectId=(await (await f.post('/api/projects/create',{name})).json()).project.id;
    const listId=(await (await f.post('/api/lists/create',{name:name+'清单',color:'#ad9aff'})).json()).list.id;
    const {task}=await (await f.post('/api/tasks/create',{projectId,listId,title:name+'任务',notes:name+'备注',
      attachments:{keep:[],add:[await f.stage(name+'附件.txt')]},
      dueDate:'2026-12-22',reminders:[{id:'due',kind:'due'}]})).json();
    return task;
  };
  const a=await make('云帆'),b=await make('星河');
  await f.post('/api/tasks/create',{title:'未关联',projectId:null});
  const assign=async (projectId,title)=>(await (await f.post('/api/sales/write',{requestId:randomUUID(),projectId,
    kind:'assignment',title,data:{target:'agent',owner:'praxis-mac',due:'2026-12-24',output:'测试成果'}})).json()).record;
  const visible=await assign(a.projectId,'云帆委派'),hidden=await assign(b.projectId,'星河委派');
  const sales={tasks:true,materials:true,assignments:'submit',projectId:a.projectId};
  const body={...configure,sales,write:true,reminders:true,reports:true};
  assert.equal((await f.manage({...body,drafts:true})).status,400);
  assert.equal((await f.manage({...body,sales:{...sales,tasks:false}})).status,400);
  const saved=(await (await f.manage(body)).json()).praxis;
  assert.deepEqual(saved.sales,sales);
  assert.equal(readPairing(f.home).version,4);
  await f.start();
  const c=f.client(),period={kind:'day',date:'2026-12-22'};
  for(const name of ['get_report','save_report_draft','get_reminder_settings']){
    assert.equal((await c.tools).some(t=>t.name===name),false);
    assert.equal((await call(c,name,{})).error,'NOT_ALLOWED');
  }
  assert.deepEqual((await call(c,'list_catalog',{})).items.map(i=>i.id),[a.projectId,a.listId]);
  assert.equal((await call(c,'list_tasks',{number:b.number})).total,0);
  assert.equal((await call(c,'list_tasks',{offset:1})).total,1);
  for(const [name,params] of [['list_reminders',{}],['list_tasks',{}],['get_report_materials',period],['search_materials',{kind:'task'}]]){
    const result=await call(c,name,params);
    assert.deepEqual(result.items.map(i=>i.number??i.numbers[0]),[a.number],name);
    assert.doesNotMatch(JSON.stringify(result),/星河|未关联/);
  }
  assert.deepEqual((await call(c,'search_materials',{kind:'attachment'})).items.map(r=>r.title),['云帆附件.txt']);
  assert.deepEqual((await call(c,'list_assignments',{})).items.map(r=>r.id),[visible.id]);
  assert.equal((await call(c,'submit_assignment',{id:hidden.id,expectedVersion:hidden.version,expectedRevision:hidden.revision,
    result:'越界提交',confirmed:true,idempotencyKey:'outside-assignment'})).error,'NOT_ALLOWED');
  const command={confirmed:true,idempotencyKey:'bounded-write',expectedRevision:b.revision,number:b.number};
  for(const [name,more] of [['record_progress',{progress:'核对'}],['complete_task',{result:'已核对'}],['close_task',{result:'停用'}],['assign_task',{projectId:a.projectId}]]){
    assert.equal((await call(c,name,{...command,...more})).error,'NOT_FOUND');
  }
  for(const fields of [{projectId:b.projectId},{listId:b.listId}]){
    assert.equal((await call(c,'assign_task',{...command,number:a.number,...fields})).error,'NOT_ALLOWED');
    assert.equal((await call(c,'create_task',{...task,...fields})).error,'NOT_ALLOWED');
  }
  const made=await call(c,'create_task',task);
  assert.ok(made.number);
  assert.equal((await call(c,'list_tasks',{number:made.number})).items[0].projectId,a.projectId);
  assert.equal((await call(c,'create_task',task)).replayed,true);
  assert.equal((await f.post('/api/tasks/update',{id:made.id,expectedRevision:made.revision,patch:{projectId:b.projectId}})).status,200);
  assert.equal((await call(c,'create_task',task)).error,'NOT_ALLOWED');
  const changed=await f.manage({...body,expectedRevision:saved.revision,write:false,reports:false,reminders:false,
    sales:{...sales,tasks:false,assignments:'none'}});
  assert.equal(changed.status,200);
  await assert.rejects(c.tools,/AUTH_EXPIRED/);
  const materialOnly=f.client();
  assert.deepEqual((await materialOnly.tools).map(t=>t.name),['search_materials','get_project_brief']);
  assert.equal((await call(materialOnly,'search_materials',{kind:'task'})).total,0);
  assert.doesNotMatch(JSON.stringify(await call(materialOnly,'get_project_brief',{projectId:a.projectId})),/云帆备注|星河任务/);
});

test('独立委派和报告草稿权限不隐含普通任务权限，签名保护范围',async t=>{
  const f=await serve(t);
  const sales={tasks:false,assignments:'none',materials:false,projectId:''};
  assert.equal((await f.manage({...configure,sales})).status,400);
  const saved=await (await f.manage({...configure,sales:{...sales,assignments:'submit'}})).json();
  assert.deepEqual((await f.client().tools).map(t=>t.name),['list_assignments','submit_assignment']);
  const res=await f.manage({...configure,sales,reports:true,drafts:true,expectedRevision:saved.praxis.revision});
  assert.equal(res.status,200);
  const c=f.client();
  assert.deepEqual((await c.tools).map(t=>t.name),['get_report','get_report_materials','save_report_draft']);
  assert.equal((await call(c,'create_task',task)).error,'NOT_ALLOWED');
  const record=readPairing(f.home),token=f.token();
  writeFileSync(f.path,JSON.stringify({...record,sales:{...sales,tasks:true}}));
  assert.equal(f.pairing().authorize(token),null);
});

test('旧版单项目授权升级后限制任务和报告，保留原有效期且不改写旧授权',async t=>{
  const f=await serve(t);
  const projectId=(await (await f.post('/api/projects/create',{name:'旧版授权范围'})).json()).project.id;
  await f.post('/api/tasks/create',{title:'未归属任务'});
  const stats=statSync(join(f.workspace,'workspace.sqlite'),{bigint:true});
  const workspace=stats.ino+'-'+stats.birthtimeNs;
  const id=randomUUID(),issuedAt=f.clock(),expiresAt=issuedAt+60000,secret=randomBytes(32);
  f.keys.set(id,secret);
  const sales={materials:true,assignments:'none',only:false,projectId};
  const fields=[3,praxisAgent,id,workspace,true,issuedAt,true,true,true,expiresAt,true,'none',false,projectId];
  const digest=createHmac('sha256',secret).update(JSON.stringify(fields)).digest('hex');
  const record={version:3,id,workspace,issuedAt,expiresAt,reports:true,write:true,drafts:true,reminders:true,sales,digest};
  writeFileSync(f.path,JSON.stringify(record),{mode:0o600});
  await f.start();
  const {praxis}=await f.status(),c=f.client();
  assert.equal(praxis.active,true);
  assert.equal(praxis.drafts,false);
  assert.equal(praxis.expiresAt,expiresAt);
  assert.equal((await call(c,'list_tasks',{})).total,0);
  assert.deepEqual((await call(c,'list_catalog',{})).items.map(item=>item.id),[projectId]);
  for(const name of ['get_report','save_report_draft','get_reminder_settings'])
    assert.equal((await call(c,name,{})).error,'NOT_ALLOWED');
  assert.deepEqual(readPairing(f.home),record);
  f.advance(60001);
  await assert.rejects(c.tools,/AUTH_EXPIRED/);
});

test('全局托管覆盖新增项目与未关联任务，改为单项目后旧连接失效且期限不变',async t=>{
  const f=await serve(t);
  const existing=(await (await f.post('/api/projects/create',{name:'原有项目'})).json()).project;
  const sales={tasks:true,materials:true,assignments:'submit',projectId:''};
  const body={...configure,sales,write:true,reports:true,reminders:true,drafts:true,durationMinutes:1440};
  const {praxis}=await (await f.manage(body)).json();
  assert.equal(praxis.expiresAt,f.clock()+86400000);
  const globalClient=f.client();
  const allowed=['list_tasks','list_catalog','list_reminders','get_reminder_settings','get_report','get_report_materials',
    'search_materials','get_project_brief','list_assignments','submit_assignment','create_task','assign_task',
    'record_progress','complete_task','close_task','save_report_draft'];
  assert.deepEqual((await globalClient.tools).map(tool=>tool.name).sort(),allowed.sort());
  const added=(await (await f.post('/api/projects/create',{name:'后来新增'})).json()).project;
  await f.post('/api/tasks/create',{title:'尚未分配',projectId:null});
  const created=await call(globalClient,'create_task',{...task,projectId:added.id});
  assert.ok(created.number);
  assert.deepEqual((await call(globalClient,'list_catalog',{})).items.filter(r=>r.kind==='project').map(r=>r.id).sort(),[existing.id,added.id].sort());
  assert.equal((await call(globalClient,'list_tasks',{})).total,2);
  f.advance(60000);
  const updated=await (await f.manage({...body,sales:{...sales,projectId:existing.id},expectedRevision:praxis.revision,
    durationMinutes:'keep',drafts:false})).json();
  assert.equal(updated.praxis.expiresAt,praxis.expiresAt);
  await assert.rejects(globalClient.tools,/AUTH_EXPIRED/);
  const limited=f.client();
  assert.equal((await call(limited,'list_tasks',{})).total,0);
  assert.equal((await call(limited,'get_report',{})).error,'NOT_ALLOWED');
  assert.equal((await call(limited,'create_task',{...task,projectId:added.id})).error,'NOT_ALLOWED');
  assert.equal((await f.manage({...revoke,expectedRevision:updated.praxis.revision})).status,200);
  await assert.rejects(limited.tools,/AUTH_EXPIRED/);
});

test('R18-33 旧授权不扩权，重新确认后可查纪要和委派历史，按项目过滤后分页',async t=>{
  const f=await serve(t);
  const projectId=(await (await f.post('/api/projects/create',{name:'项目范围'})).json()).project.id;
  const sales={tasks:true,materials:true,assignments:'submit',projectId:''};
  const body={...configure,sales,write:true,reports:true,reminders:true,drafts:true,durationMinutes:60};
  const old=(await (await f.manage(body)).json()).praxis;
  const legacy=f.client();
  assert.equal((await legacy.tools).length,16);
  for(const name of ['get_meeting_minutes','list_collaboration_records'])
    assert.equal((await call(legacy,name,{})).error,'NOT_ALLOWED');
  const next={...body,sales:{...sales,extended:true},expectedRevision:old.revision,durationMinutes:'keep'};
  const updated=(await (await f.manage(next)).json()).praxis;
  assert.equal(updated.expiresAt,old.expiresAt);
  await assert.rejects(legacy.tools,/AUTH_EXPIRED/);
  const upgraded=f.client();
  assert.equal((await upgraded.tools).length,18);
  assert.equal((await call(upgraded,'get_meeting_minutes',{id:'missing'})).error,'NOT_FOUND');
  await f.post('/api/tasks/create',{title:'项目任务',projectId});
  await f.post('/api/tasks/create',{title:'未分配',projectId:null});
  const result=await call(upgraded,'list_tasks',{projectId,limit:1});
  assert.equal(result.total,1);
  assert.equal(result.items[0].title,'项目任务');
  const own={target:'agent',owner:'praxis-mac',due:'2026-12-24',output:'测试成果'};
  for(const owner of ['praxis-mac','other'])
    await f.post('/api/sales/write',{projectId,requestId:randomUUID(),kind:'assignment',title:owner,data:{...own,owner}});
  const item=(await call(upgraded,'list_assignments',{})).items[0];
  const submitted=await call(upgraded,'submit_assignment',{id:item.id,expectedRevision:item.revision,expectedVersion:item.stamp,
    confirmed:true,idempotencyKey:randomUUID(),result:'待本人验收'});
  const history=await call(upgraded,'list_collaboration_records',{projectId});
  assert.equal(history.total,1);
  assert.equal(history.items[0].phase,'submitted');
  assert.equal(history.items[0].phase,submitted.status);
  assert.equal(history.items[0].id,item.id);
  assert.ok(!JSON.stringify(history).includes('待本人验收'));
  const scoped={...next,sales:{...next.sales,projectId,assignments:'none'},drafts:false,expectedRevision:updated.revision};
  assert.equal((await f.manage(scoped)).status,200);
  const limited=f.client();
  for(const name of ['list_tasks','get_meeting_minutes','list_collaboration_records'])
    assert.equal((await call(limited,name,{projectId:'other',...(name==='get_meeting_minutes'?{id:'missing'}:{})})).error,'NOT_ALLOWED');
  assert.equal((await call(limited,'list_collaboration_records',{})).error,'NOT_ALLOWED');
});
