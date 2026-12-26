import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCloudJournal } from '../database/icloud-journal.mjs';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(),'nm-sync-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const workspace = randomUUID(), key = randomBytes(32), record = randomUUID();
  function peer(secret=key) {
    const db = new DatabaseSync(':memory:');
    t.after(()=>db.close());
    return createCloudJournal({db,root,device:randomUUID(),workspace,key:secret});
  }
  return {a:peer(),b:peer(),peer,record,path:id=>join(root,workspace,id+'.nm1')};
}

test('双向自动交换、加密和幂等',t=>{
  const {a,b,record,path}=setup(t);
  const id=a.commit(record,{title:'私有测试'});
  const updates=[];
  a.start(x=>updates.push(x))();
  assert.equal(updates[0].published,1);
  assert.ok(!readFileSync(path(id)).includes('私有测试'));
  assert.deepEqual(b.sync().changed,[record]);
  b.commit(record,{title:'更新'},[id]);
  b.sync();
  a.sync();
  assert.deepEqual(a.heads(record),b.heads(record));
  assert.equal(a.heads(record)[0].value.title,'更新');
  assert.deepEqual(a.sync(),{published:0,changed:[],failed:[],waiting:0});
});

test('离线修改与删除冲突保留两份，明确选择删除后新设备不复活',t=>{
  const {a,b,peer,record}=setup(t);
  const id=a.commit(record,{title:'初始'});
  a.sync(); b.sync();
  const left=a.commit(record,null,[id]);
  const right=b.commit(record,{title:'离线编辑'},[id]);
  b.sync(); a.sync(); b.sync();
  assert.equal(a.heads(record).length,2);
  assert.deepEqual(a.heads(record),b.heads(record));
  assert.throws(()=>a.commit(record,null,[left]),/冲突/);
  a.commit(record,null,[left,right]);
  a.sync(); b.sync();
  const c=peer();
  c.sync();
  assert.deepEqual(c.heads(record).map(x=>x.value),[null]);
  assert.deepEqual(b.heads(record),c.heads(record));
});

test('缺失父版本暂缓，补齐后重试，错误密钥和损坏文件拒绝导入',t=>{
  const {a,b,peer,record,path}=setup(t);
  const id=a.commit(record,{title:'初始'});
  a.commit(record,null,[id]);
  a.sync();
  const file=path(id);
  renameSync(file,file+'.tmp');
  assert.equal(b.sync().waiting,1);
  assert.deepEqual(b.heads(record),[]);
  renameSync(file+'.tmp',file);
  const wrong=peer(randomBytes(32));
  wrong.commit(randomUUID(),{title:'不应发布'});
  const result=wrong.sync();
  assert.equal(result.failed.length,2);
  assert.equal(result.published,0);
  const original=readFileSync(file);
  writeFileSync(file,original.subarray(1));
  assert.equal(b.sync().failed.length,1);
  assert.deepEqual(b.heads(record),[]);
  writeFileSync(file,original);
  assert.equal(b.sync().waiting,0);
  assert.deepEqual(b.heads(record).map(x=>x.value),[null]);
});

test('本地 SQLite 关闭后重启，自动重试尚未发出的改动',async t=>{
  const local=mkdtempSync(join(tmpdir(),'nm-local-'));
  t.after(()=>rmSync(local,{recursive:true,force:true}));
  const file=join(local,'local.db');
  const root=join(local,'unavailable');
  const config={root,device:randomUUID(),workspace:randomUUID(),key:randomBytes(32)};
  const record=randomUUID();
  const db=new DatabaseSync(file);
  const a=createCloudJournal({...config,db});
  const id=a.commit(record,{title:'离线'});
  assert.throws(()=>a.sync(),{code:'ENOENT'});
  db.close();
  const reopened=new DatabaseSync(file);
  t.after(()=>reopened.close());
  const b=createCloudJournal({...config,db:reopened});
  mkdirSync(root);
  const results=[];
  const stop=b.start(r=>results.push(r),20);
  try {
    await new Promise(resolve=>setTimeout(resolve,70));
    assert.equal(results[0].published,1);
    assert.equal(results[1].published,0);
    assert.equal(b.heads(record)[0].id,id);
  } finally { stop(); }
});
