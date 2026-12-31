import {verifyFiles} from '../database/employee-files.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setImmediate as turn} from 'node:timers/promises';
import {openDatabase} from '../database/sqlite.mjs';
import {createWorkspaceServices} from '../database/workspace-services.mjs';
import {createCloudWorkspace} from '../database/cloud-workspace.mjs';
import {createEmployeeDispatch} from '../database/employee-dispatch.mjs';
import {createFieldwork} from '../database/fieldwork.mjs';
import {createIntakeAutomation} from '../database/intake-automation.mjs';
import {channelScope,createTrustedChannelIntake} from '../database/trusted-channel-intake.mjs';

const instruction='@售前助理 联调项目 明天下午四点整理三条访谈问题';
function pair(t,channelId='model'){
  const drive=mkdtempSync(join(tmpdir(),'employee-pair-'));
  let now=Date.parse('2026-12-30T01:00Z');
  const clock=()=>now;
  const binding={channel:'weixin',account:'fixture',bot:'fixture-bot'};
  const start=now;
  function device(name){
    const local=join(drive,name);
    mkdirSync(local,{mode:0o700});mkdirSync(join(local,'blobs'));
    const db=openDatabase(join(local,'workspace.sqlite'));
    const host={local,db,drive,clock,verified:true,verify:()=>host.verified,calls:0};
    const cloud=createCloudWorkspace(host);
    const modelSettings={busy:()=>false,reportTarget:()=>({target:'fixture'}),
      runnerImage:'sha256:'+'a'.repeat(64),
      async assistRunner(engine,target,port,input,signal,key,check){
        await check(signal);
        host.calls++;
        await check(signal);
        return {result:'测试交付',run:{engine,turns:2,toolCalls:1,elapsedMs:20},
          files:verifyFiles([{name:'访谈提纲.md',data:Buffer.from('访谈提纲').toString('base64')}])};
      },
      async assistEmployee(){host.calls++;await host.block;return {result:'三条访谈问题的测试正文'};}};
    const shared={...createWorkspaceServices({db,clock}),cloud,clock,modelSettings,workspaceDirectory:local};
    const lane=createEmployeeDispatch(db,shared,()=>cloud.active()?channelScope(binding):null);
    const service=createFieldwork(db,{...shared,employeeDispatch:lane},{live:true});
    const intake=createIntakeAutomation(db,{clock,dispatch:lane.dispatch});
    const receive=createTrustedChannelIntake({clock,binding,enabledFrom:start,receive:intake.receive});
    // Pass the same validated envelope to both desks to exercise an in-flight
    // delivery during handoff even when only one receiver would normally run.
    const send=(id='delivery',text=instruction,patch={})=>receive({message_type:1,message_id:id,
      from_user_id:binding.account,to_user_id:binding.bot,create_time_ms:start+60000,
      item_list:[{type:1,text_item:{text}}],...patch});
    const rows=table=>db.prepare('SELECT * FROM '+table).all();
    const order=()=>shared.sales.records.all()[0];
    const result=()=>service.overview({scope:'task',taskId:order().taskId,projectId:order().projectId}).assignments[0];
    return Object.assign(host,{...shared,lane,service,send,order,rows,result});
  }
  const a=device('a'),b=device('b');
  t.after(()=>{for(const d of [a,b]){d.lane.stop();d.db.close();}rmSync(drive,{recursive:true,force:true});});
  const projectId=a.catalog.createProject({name:'联调项目'}).id;
  a.service.route({roleId:'follow',channelId,expectedVersion:''});
  const {code}=a.cloud.command({action:'create'});
  b.cloud.command({action:'join',code});
  function sync(...devices){
    now+=30000;
    for(const d of devices){d.cloud.cycle();assert.equal(d.cloud.status().error,'');}
  }
  sync(a,b);sync(a,b);
  assert.ok(a.cloud.employeeActive()&&!b.cloud.employeeActive());
  const role=a.service.options().roles[0];
  const grant={enabled:true,confirmed:true,roleId:role.id,roleName:role.name,routeVersion:role.routeVersion,
    channelId,projectId,projectName:'联调项目',target:'fixture',instruction:role.instruction};
  a.service.dispatch(grant);
  assert.throws(()=>b.service.dispatch(grant));
  return {a,b,sync,advance:ms=>{now+=ms;}};
}

test('双机 · 同源双投、不同 ID 重发、并发调度、加密增量往返后只有一单一版',async t=>{
  const {a,b,sync}=pair(t);
  await Promise.all([a.send(),b.send(),a.send()]);
  assert.equal((await a.send('resend')).state,'linked');
  assert.equal(a.lane.view().left,4);
  sync(b,a);sync(a,b);
  assert.equal(b.result().execution,'remote');
  let finish;
  a.block=new Promise(resolve=>{finish=resolve;});
  const work=a.lane.tick();
  await Promise.all([a.lane.tick(),b.lane.tick()]);
  assert.equal(a.calls,1);
  sync(a,b);
  assert.equal(b.result().execution,'remote');
  assert.throws(()=>b.service.delegate({confirmed:true,target:'fixture',id:b.order().id,version:b.order().version},65432));
  finish();await work;
  sync(a,b);sync(b,a);
  for(const d of [a,b]){
    await d.send();await d.lane.tick();
    assert.equal(d.rows('tasks').length,1);
    assert.equal(d.rows('messages').filter(m=>m.state==='imported').length,2);
    assert.equal(d.rows('task_sources').length,2);
    assert.equal(d.sales.records.all().length,1);
    assert.equal(d.rows('automation_jobs').filter(j=>j.kind==='employee-run'&&j.state==='succeeded'&&j.attempt===1).length,1);
    assert.equal(d.rows('audit_logs').filter(r=>r.operation==='employee_dispatch_v1').length,1);
    assert.equal(d.cloud.status().conflicts.length,0);
    assert.equal(d.result().version,1);
    assert.equal(d.order().delivery,d.result().delivery);
    assert.equal(d.result().phase,'submitted');
    assert.equal(d.result().delivery,'三条访谈问题的测试正文');
  }
  assert.deepEqual([a.calls,b.calls],[1,0]);
});

test('双机 · 排队后首选端短暂离线，恢复后只执行一次，备用端接管和交还不重跑',async t=>{
  const {a,b,sync,advance}=pair(t);
  await a.send();
  advance(78000);
  const work=a.lane.tick();
  assert.equal(a.result().execution,'syncing');
  assert.equal(a.calls,0);
  sync(a,b);sync(a,b);
  await work;
  assert.equal(a.result().phase,'submitted');
  sync(a,b);
  for(let i=0;i<6;i++)sync(b);
  assert.ok(b.cloud.active()&&!b.cloud.employeeActive());
  await b.send();await b.lane.tick();
  sync(a,b);sync(a,b);
  await a.send();await a.lane.tick();
  assert.deepEqual([a.calls,b.calls],[1,0]);
  assert.equal(b.result().version,1);
});

test('双机 · 已有模型结果时暂失上传证明，恢复后只回传已有正文',async t=>{
  const {a,b,advance,sync}=pair(t);
  await a.send();
  const work=a.lane.tick();
  advance(78000);await turn();
  assert.equal(a.result().execution,'returning');
  assert.equal(a.calls,1);
  sync(a,b);sync(a,b);
  await work;
  sync(a,b);
  assert.equal(b.order().deliveryVersion,1);
  assert.deepEqual([a.calls,b.calls],[1,0]);
});

for(const reason of ['撤销','暂停','超时'])test('双机 · 等待回传时'+reason+'不写回、不重试',async t=>{
  const {a,b,advance,sync}=pair(t);
  await a.send();
  const work=a.lane.tick();
  advance(78000);await turn();
  assert.equal(a.result().execution,'returning');
  if(reason==='撤销')a.service.dispatch({enabled:false});
  if(reason==='暂停')a.cloud.command({action:'pause'});
  if(reason==='超时')advance(120001);
  await work;
  if(reason==='暂停')a.cloud.command({action:'resume'});
  sync(a,b);sync(a,b);
  await a.lane.tick();await b.lane.tick();
  assert.equal(a.order().delivery,undefined);
  assert.deepEqual([a.calls,b.calls],[1,0]);
});

test('双机 · 群聊、撤回、其他发件人、冲突日期、取消、错误项目不派工',async t=>{
  const {a,b}=pair(t);
  let n=0;
  for(const patch of [{group_id:'group'},{delete_time_ms:1},{from_user_id:'stranger'},{to_user_id:'other'}])
    assert.equal((await a.send('msg'+n++,instruction,patch)).state,'ignored');
  for(const text of [instruction+'取消',instruction+'还是后天下午四点',instruction.replace('联调项目','别的项目'),instruction+'？'])
    assert.equal((await a.send('msg'+n++,text)).state,'review');
  await a.lane.tick();
  assert.equal(a.rows('tasks').length,0);
  assert.deepEqual([a.calls,b.calls],[0,0]);
});

test('双机 · 成果交回后重复投递和重发不再执行，手动改过的任务不再自动关联',async t=>{
  const {a,b,sync}=pair(t);
  await a.send();
  await a.lane.tick();
  sync(a,b);
  await Promise.all(Array.from({length:50},()=>Promise.all([a.send(),b.send()])));
  assert.equal((await a.send('new-id')).state,'linked');
  const task=a.tasks.get(a.order().taskId);
  a.tasks.update(task.id,{title:'按新要求处理'},{expectedRevision:task.revision});
  assert.equal((await a.send('after-edit')).state,'review');
  sync(a,b);sync(b,a);
  for(const d of [a,b]){
    await d.lane.tick();
    assert.equal(d.rows('tasks').length,1);
    assert.equal(d.rows('task_sources').length,2);
    assert.equal(d.rows('messages').length,3);
    assert.equal(d.sales.records.all().length,1);
    assert.equal(d.order().deliveryVersion,1);
    assert.equal(d.rows('audit_logs').filter(r=>r.operation==='sales_event_v1'&&JSON.parse(r.detail_json).action==='submit').length,1);
    assert.equal(d.cloud.status().conflicts.length,0);
  }
  assert.equal(a.lane.view().left,4);
  assert.deepEqual([a.calls,b.calls],[1,0]);
});

for(const engine of ['hermes-agent','dsh'])test(engine+' · 备机可取回同一版文件，同步与微信重发不重复执行',async t=>{
  const {a,b,sync}=pair(t,engine);
  await Promise.all([a.send(),b.send(),a.send('second')]);
  sync(b,a);sync(a,b);
  await Promise.all([a.lane.tick(),b.lane.tick(),a.lane.tick()]);
  sync(a,b);sync(b,a);
  for(const d of [a,b]){
    await d.send();await d.lane.tick();
    assert.equal(d.sales.records.all().length,1);
    const r=d.result();
    assert.equal(r.run.engine,engine);
    assert.equal(r.version,1);
    const saved=d.service.file({id:r.id,version:r.version,digest:r.files[0].digest});
    assert.equal(Buffer.from(saved.data,'base64').toString(),'访谈提纲');
    assert.equal(d.cloud.status().conflicts.length,0);
  }
  assert.deepEqual([a.calls,b.calls],[1,0]);
});
