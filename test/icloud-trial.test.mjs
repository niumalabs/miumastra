import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cloudTrial} from '../database/icloud-trial.mjs';

test('双机回执需两个设备，重复轮询不误判，拒绝第三端',t=>{
  const base=mkdtempSync(join(tmpdir(),'nm-pair-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const [drive,a,b,c]=['drive','a','b','c'].map(n=>{
    const path=join(base,n);mkdirSync(path);return path;
  });
  const first=cloudTrial(a,{action:'create'},drive);
  assert.equal(first.state,'sent');
  const check=local=>cloudTrial(local,{action:'check',code:first.code},drive);
  assert.equal(check(a).state,'sent');
  assert.equal(check(b).state,'replied');
  assert.equal(check(b).state,'replied');
  assert.equal(check(a).state,'verified');
  assert.equal(check(b).state,'verified');
  assert.match(check(c).error,/另一台/);
  assert.ok(cloudTrial(a,{action:'check',code:'bad'},drive).error);
});

test('未收到目录时只等待，云端占位文件取回后自动接续',t=>{
  const base=mkdtempSync(join(tmpdir(),'nm-placeholder-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const [drive,a,b]=['drive','a','b'].map(n=>{
    const path=join(base,n);mkdirSync(path);return path;
  });
  const probe={action:'check',code:'1'.repeat(32)};
  assert.equal(cloudTrial(b,probe,drive).state,'waiting');
  assert.deepEqual(readdirSync(drive),[]);
  assert.match(cloudTrial(b,probe,join(base,'missing')).error,/未找到/);
  const {code}=cloudTrial(a,{action:'create'},drive);
  const root=join(drive,'Niuma-Sync-Test');
  const dir=join(root,readdirSync(root)[0]);
  const file=readdirSync(dir)[0];
  const path=join(dir,file);
  const stub=join(dir,'.'+file+'.icloud');
  renameSync(path,stub);
  const body={action:'check',code};
  const calls=[];
  assert.equal(cloudTrial(b,body,drive,p=>calls.push(p)).state,'downloading');
  assert.deepEqual(calls,[path]);
  renameSync(stub,path);
  assert.equal(cloudTrial(b,body,drive).state,'replied');
  assert.equal(cloudTrial(a,body,drive).state,'verified');
  assert.equal(cloudTrial(b,body,drive).state,'verified');
  writeFileSync(path,'broken');
  assert.match(cloudTrial(b,body,drive).error,/校验失败/);
});
