import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '../database/sqlite.mjs';
import {fingerprint,prepareOnlineRollback,retainLocalUpgrade} from '../database/standard-retention.mjs';

// Simulate a host whose bundled seed predates the current online runtime.
const stage=(home,next)=>prepareOnlineRollback(home,next,async()=>false);
const generation=n=>'2.1.'+n+'-123456789abc';
const read=path=>readFileSync(path,'utf8').trim();
const mkdir=dir=>mkdirSync(dir,{recursive:true,mode:0o700});
async function fixture(t){
  const home=mkdtempSync(join(tmpdir(),'niuma-retain-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const root=join(home,'standard'),releases=join(root,'releases');
  const active=join(root,'active-release'),file=join(root,'retention.json');
  const backup='rollback-2.1.8.fixture',previous=join(home,backup);
  const runtime=n=>join(releases,generation(n));
  function addRuntime(n){
    mkdir(join(runtime(n),'workbench/database'));
    for(const name of ['node','NiumaCredential','workbench/database/standard-backend.mjs'])
      writeFileSync(join(runtime(n),name),'runtime-'+n);
  }
  addRuntime(9);addRuntime(10);
  mkdir(previous);
  writeFileSync(join(previous,'active-release'),generation(8));
  writeFileSync(active,generation(9));
  mkdir(join(home,'workspace'));
  const db=openDatabase(join(home,'workspace/workspace.sqlite'));
  t.after(()=>db.close());
  db.exec("INSERT INTO projects(id,name) VALUES('1','before')");
  const state={schema:1,active:generation(9),runtimeHash:await fingerprint(runtime(9)),backup,backupHash:await fingerprint(previous)};
  writeFileSync(file,JSON.stringify(state),{mode:0o600});
  return {home,active,releases,runtime,addRuntime,previous,file,db,backups:()=>readdirSync(home).filter(n=>n.startsWith('rollback-'))};
}

test('连续在线更新只保留一版，回退包内是更新前的数据库与原程序',async t=>{
  const {home,active,releases,addRuntime,file,db,backups}=await fixture(t);
  for(const n of [10,11]){
    const next=generation(n);
    if(n===11)addRuntime(n);
    const pending=await stage(home,next);
    db.prepare('INSERT INTO projects(id,name) VALUES(?,?)').run(String(n),'after');
    writeFileSync(active,next);
    await pending.commit();
    const state=JSON.parse(read(file)),saved=join(home,state.backup);
    assert.equal(state.active,next);
    assert.deepEqual(backups(),[state.backup]);
    assert.deepEqual(readdirSync(releases),[next]);
    assert.equal(read(join(saved,'active-release')),generation(n-1));
    assert.equal(read(join(saved,'runtime/node')),'runtime-'+(n-1));
    assert.equal(await fingerprint(saved),state.backupHash);
    const count=db=>db.prepare('SELECT count(*) AS n FROM projects').get().n;
    const copy=new DatabaseSync(join(saved,'workspace.sqlite'),{readOnly:true});
    try{assert.equal(count(copy),n-9);}finally{copy.close();}
    assert.equal(count(db),n-8);
  }
});

test('启动取消、未切换或未登记时不清理',async t=>{
  const {home,active,file,runtime,backups}=await fixture(t);
  const next=generation(10);
  (await stage(home,next)).cancel();
  const pending=await stage(home,next);
  await assert.rejects(pending.commit());
  assert.equal(read(active),generation(9));
  assert.ok(existsSync(runtime(9)));
  assert.deepEqual(backups(),['rollback-2.1.8.fixture']);
  rmSync(file);
  assert.equal(await stage(home,next),undefined);
  await assert.rejects(retainLocalUpgrade(home,generation(9),'../workspace'));
});

for(const which of ['运行目录变更','回退包新增文件','目录软链接','登记变化','快照损坏'])
  test('跳过清理并保护原文件 · '+which,async t=>{
    const {home,active,file,runtime,previous,backups}=await fixture(t);
    const next=generation(10),pending=await stage(home,next);
    if(which==='运行目录变更')writeFileSync(join(runtime(9),'node'),'changed');
    if(which==='回退包新增文件')writeFileSync(join(previous,'手动保留'),'important');
    if(which==='目录软链接')symlinkSync(join(home,'workspace'),join(previous,'data'));
    if(which==='登记变化')writeFileSync(file,read(file)+'\n');
    if(which==='快照损坏')writeFileSync(join(home,backups().find(n=>n.startsWith('rollback-2.1.9.')),'workspace.sqlite'),'invalid');
    writeFileSync(active,next);
    await assert.rejects(pending.commit());
    assert.equal(read(active),next);
    assert.ok(existsSync(runtime(9))&&existsSync(runtime(10))&&existsSync(previous));
    assert.ok(existsSync(join(home,'workspace/workspace.sqlite')));
  });

test('签名应用可重建时只留一份，重复取消不会移除已登记的回退包',async t=>{
  const {home,active,file,releases,backups}=await fixture(t);
  const next=generation(10),manual=join(home,'rollback-1.0.0.manual');
  mkdir(manual);
  const pending=await prepareOnlineRollback(home,next,async folder=>{
    mkdir(join(folder,'牛马罗盘本地版.app.saved'));
    return true;
  });
  writeFileSync(active,next);
  await pending.commit();
  pending.cancel();
  const saved=JSON.parse(read(file)).backup;
  assert.deepEqual(backups().sort(),['rollback-1.0.0.manual',saved]);
  assert.deepEqual(readdirSync(releases),[next]);
  assert.ok(!existsSync(join(home,saved,'runtime')));
});

test('不能验证旧程序时保留两版和原回退包',async t=>{
  const {home,active,releases,backups}=await fixture(t);
  const next=generation(10),pending=await prepareOnlineRollback(home,next,async()=>{throw Error('signature');});
  writeFileSync(active,next);
  await assert.rejects(pending.commit(),/signature/);
  assert.deepEqual(backups(),['rollback-2.1.8.fixture']);
  assert.deepEqual(readdirSync(releases).sort(),[next,generation(9)]);
});
