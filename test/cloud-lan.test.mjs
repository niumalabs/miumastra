import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {cloudSchedule} from '../database/cloud-schedule.mjs';
import {cloudFiles,digest} from '../database/cloud-files.mjs';
import {createCloudWorkspace} from '../database/cloud-workspace.mjs';
import {lanInterfaces,sameLan} from '../database/cloud-lan.mjs';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';

test('空闲 30 秒兜底，无每秒查询，突发事件合并，失败退避，停止后不唤醒',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let count=0,retry=false;
  const scheduler=cloudSchedule({cycle(){count++;},retrying:()=>retry,changed:()=>false});
  scheduler.start();
  const tick=ms=>t.mock.timers.tick(ms);
  tick(29999);assert.equal(count,1);
  tick(1);assert.equal(count,2);
  scheduler.request(false);tick(150);assert.equal(count,2);
  retry=true;
  for(let i=0;i<25;i++)scheduler.request();
  tick(149);assert.equal(count,2);
  tick(1);assert.equal(count,3);
  for(const delay of [5000,10000,20000,30000,30000]){
    const before=count;tick(delay-1);assert.equal(count,before);
    tick(1);assert.equal(count,before+1);
  }
  scheduler.request();scheduler.stop();tick(31000);assert.equal(count,8);
});

test('直连只允许同一私有 IPv4 子网，拒绝跨网、广播、公网与回环',()=>{
  const nic={address:'172.16.110.12',netmask:'255.255.255.0'};
  assert.ok(sameLan(nic,'172.16.110.165'));
  for(const ip of ['172.16.109.12','172.16.110.255','172.16.110.0','127.0.0.1','10.1.1.1','::1','example.com','169.254.169.254'])
    assert.ok(!sameLan(nic,ip),ip);
  assert.ok(!sameLan({...nic,address:'172.32.0.1'},'172.32.0.2'));
});

async function until(fn){
  for(let i=0;i<250;i++){
    if(fn())return;
    await sleep(20);
  }
  assert.fail('未在 5 秒内收到预期状态');
}
function twins(t){
  const root=mkdtempSync(join(tmpdir(),'niuma-sync-'));
  const first=join(root,'first'),second=join(root,'second');
  mkdirSync(first);
  let signal=true;
  const nics=lanInterfaces().slice(0,1);
  const lanOptions={interfaces:()=>signal?nics:[],resolve:async()=>[nics[0].address]};
  let stamp=Date.now();
  const make=side=>{
    const local=join(root,'mac'+side);mkdirSync(local);mkdirSync(join(local,'blobs'));
    const db=openDatabase(join(local,'workspace.sqlite'));
    const options={local,db,drive:first,clock:()=>stamp,verify:()=>true,lanOptions};
    return {options,db,tasks:createTaskService(db),cloud:createCloudWorkspace(options),local,
      count:()=>db.prepare('SELECT count(*) n FROM tasks').get().n};
  };
  const a=make(0),b=make(1);
  t.after(()=>{
    for(const m of [a,b]){m.cloud.stop();m.db.close();}
    rmSync(root,{recursive:true,force:true});
  });
  const {code}=a.cloud.command({action:'create'});
  b.cloud.command({action:'join',code});
  for(const m of [a,b,a,b])m.cloud.cycle();
  cpSync(first,second,{recursive:true});
  b.cloud=createCloudWorkspace({...b.options,drive:second});
  a.files=cloudFiles(first,a.local,code,false);
  b.files=cloudFiles(second,b.local,code,false);
  const copy=(from,to,name)=>cpSync(from.files.path(name),to.files.path(name));
  a.cloud.start();b.cloud.start();
  return {a,b,copy,network:value=>{signal=value;},tick:()=>{stamp+=30000;a.cloud.cycle();b.cloud.cycle();}};
}

test('不同云盘副本，双向直连任务和附件，迟到的云盘批次不会重复入库，断网后由云盘接续',async t=>{
  if(!lanInterfaces().length)return t.skip('本机无私有 IPv4 局域网接口');
  const {a,b,copy,network}=twins(t);
  await until(()=>a.cloud.status().lan?.connected&&b.cloud.status().lan?.connected);
  const data=Buffer.from('test attachment'),hash=digest(data);
  const {id}=a.tasks.create({title:'测试附件'});
  writeFileSync(join(a.local,'blobs',hash),data);
  a.db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)').run('f',id,'test','text/plain',data.length,hash,'blobs/'+hash);
  b.tasks.create({title:'反向传输'});
  await until(()=>a.cloud.status().lan?.confirmed===2&&b.cloud.status().lan?.confirmed===2);
  assert.deepEqual([a.count(),b.count()],[2,2]);
  assert.deepEqual(readFileSync(join(b.local,'blobs',hash)),data);
  assert.ok(!existsSync(b.files.path('0-2'))&&!existsSync(a.files.path('1-2')));
  assert.equal(a.cloud.status().cloudConfirmed,1);
  assert.ok(a.cloud.status().lan.ms>=0);
  assert.ok(!b.cloud.employeeActive());
  for(const m of [a,b]){m.cloud.cycle();assert.equal(m.cloud.status().error,'');}
  copy(a,b,'0-2');copy(a,b,'heartbeat-0');
  copy(b,a,'1-2');copy(b,a,'heartbeat-1');
  for(const m of [a,b,a,b]){
    m.cloud.cycle();
    assert.equal(m.cloud.status().error,'');assert.equal(m.count(),2);
    assert.deepEqual(m.cloud.status().conflicts,[]);
  }
  network(false);
  a.cloud.command({action:'sync'});
  await until(()=>!a.cloud.status().lan?.connected&&!b.cloud.status().lan?.connected);
  a.tasks.create({title:'通过云盘补发'});
  a.cloud.cycle();copy(a,b,'heartbeat-0');b.cloud.cycle();
  assert.equal(b.count(),2);assert.ok(!b.cloud.status().received);
  copy(a,b,'0-3');b.cloud.cycle();assert.equal(b.count(),3);
  network(true);
  a.cloud.command({action:'sync'});b.cloud.command({action:'sync'});
  await until(()=>a.cloud.status().lan?.connected&&b.cloud.status().lan?.connected);
  assert.equal(b.count(),3);
  b.cloud.command({action:'pause'});
  await until(()=>!a.cloud.status().lan?.connected);
  assert.ok(!b.cloud.status().lan);
  assert.ok(!b.cloud.employeeActive());
});

test('心跳先到但云盘仍缺业务包时，立即同步通过直连补齐，异常密文不会写入',async t=>{
  if(!lanInterfaces().length)return t.skip('本机无私有 IPv4 局域网接口');
  const {a,b,copy,network}=twins(t);
  network(false);
  b.cloud.command({action:'pause'});a.cloud.command({action:'sync'});
  a.tasks.create({title:'仅直连提供'});
  a.cloud.cycle();copy(a,b,'heartbeat-0');
  const envelope=a.files.outgoing(0,2);
  assert.throws(()=>b.files.incoming(0,2,{...envelope,batch:envelope.batch.slice(8)}));
  assert.throws(()=>b.files.incoming(0,3,envelope));
  assert.equal(b.count(),0);
  b.cloud.command({action:'resume'});
  assert.equal(b.cloud.status().received,false);
  network(true);
  a.cloud.command({action:'sync'});b.cloud.command({action:'sync'});
  await until(()=>b.count()===1&&a.cloud.status().lan?.confirmed===2);
  assert.equal(b.cloud.status().error,'');
  assert.ok(!existsSync(b.files.path('0-2')));
});

test('直连存活时云端心跳过期不接管，断开后重新计时，接管后仍禁止备机派工',async t=>{
  if(!lanInterfaces().length)return t.skip('本机无私有 IPv4 局域网接口');
  const {a,b,tick,network}=twins(t);
  await until(()=>a.cloud.status().lan?.connected&&b.cloud.status().lan?.connected);
  for(let i=0;i<8;i++)tick();
  assert.ok(!b.cloud.active());
  network(false);
  a.cloud.command({action:'sync'});
  await until(()=>!b.cloud.status().lan?.connected);
  for(let i=0;i<5;i++){tick();assert.ok(!b.cloud.active());}
  assert.equal(b.cloud.status().waitSeconds,30);
  tick();
  assert.ok(b.cloud.active());
  assert.ok(!b.cloud.employeeActive());
});
