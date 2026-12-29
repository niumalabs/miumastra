import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {prepareStandard} from '../database/standard-entry.mjs';
import {supervise} from '../database/update-supervisor.mjs';
import {localDesktopRelease} from '../database/desktop-local-release.mjs';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

function temp(t){
  const root=mkdtempSync(join(tmpdir(),'niuma-standard-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
const mkdir=path=>mkdirSync(path,{recursive:true,mode:0o700});
const read=path=>readFileSync(path,'utf8');
test('标准版独立启动与桥接，保留升级偏好、用户文件及高版本服务',async t=>{
  const dir=temp(t),app=join(dir,'App Contents'),home=join(dir,'support'),legacy=join(home,'launcher');
  const name='开物连接.zsh',script=readFileSync(new URL('../desktop/macos/'+name,import.meta.url),'utf8');
  mkdir(join(app,'Helpers'));mkdir(join(app,'Resources/workbench'));mkdir(legacy);
  writeFileSync(join(app,'Info.plist'),'seed');
  for(const file of ['node','NiumaCredential'])writeFileSync(join(app,'Helpers',file),'fixture');
  writeFileSync(join(app,'Resources/workbench',name),script);
  writeFileSync(join(legacy,name),script);
  writeFileSync(join(legacy,'online-update.json'),JSON.stringify({enabled:false,source:'legacy'}));
  const {root,generation}=await prepareStandard(home,app);
  assert.equal(generation.split('-')[0],localDesktopRelease.version);
  assert.match(read(join(root,name)),/牛马罗盘本地版\/standard"/);
  assert.equal(read(join(legacy,name)),read(join(root,name)));
  assert.deepEqual(JSON.parse(read(join(root,'online-update.json'))),{enabled:false});
  assert.ok(!existsSync(join(home,'workspace')));
  writeFileSync(join(legacy,name),'我的脚本');
  const newer='999.0.0-0123456789ab';
  mkdir(join(root,'releases',newer));
  writeFileSync(join(root,'active-release'),newer);
  assert.equal((await prepareStandard(home,app)).generation,newer);
  assert.equal(read(join(legacy,name)),'我的脚本');
  const other=join(dir,'other');
  mkdir(other);
  symlinkSync(root,join(other,'standard'));
  await assert.rejects(prepareStandard(other,app),/UNSAFE_DIRECTORY/);
});
for(const ok of [true,false])test('标准版离线升级'+(ok?'验证服务就绪后提交':'启动失败回退并保留菜单控制'),async t=>{
  const root=temp(t),old='1.8.19-aaaaaaaaaaaa',pending='1.8.20-bbbbbbbbbbbb';
  writeFileSync(join(root,'active-release'),old);
  for(const id of [old,pending]){
    const dir=join(root,'releases',id);
    mkdir(join(dir,'workbench/database'));
    symlinkSync(process.execPath,join(dir,'node'));
    writeFileSync(join(dir,'workbench/database/standard-backend.mjs'),!ok&&id===pending?'process.exit(2)':[
      "process.send({ready:process.env.NIUMA_LOCAL_GENERATION})",
      "process.on('message',m=>{if(m.command==='OPEN')process.exit(0)})",
      "setTimeout(()=>process.exit(3),2500)"
    ].join(';'));
  }
  let count=0;
  const result=await supervise(root,2000,30,{pending,ready(child){
    assert.equal(read(join(root,'active-release')).trim(),ok?pending:old);
    count++;child.send({command:'OPEN'});
  },detached(){}});
  assert.equal(count,1);
  assert.equal(result,0);
  assert.equal(existsSync(join(root,'failed-update')),!ok);
});
test('待机唤醒后原会话仍能查询，旧事件流重连且无凭据不能读取',async t=>{
  const dir=temp(t);
  const app=await startDesktopCandidate({workspace:join(dir,'ws'),key:'temporary-standard-test',localRelease:true,port:0});
  t.after(()=>app.close());
  const login=await fetch(app.origin+'/api/desktop-session',{method:'POST',body:JSON.stringify({ticket:app.issueDesktopLaunch()}),
    headers:{origin:app.origin,'content-type':'application/json'}});
  const headers={cookie:login.headers.get('set-cookie').split(';')[0]};
  const listen=()=>fetch(app.origin+'/api/events',{headers,signal:AbortSignal.timeout(5000)});
  const events=await listen();
  app.wake();
  assert.match(await events.text(),/event: ready/);
  assert.equal((await fetch(app.origin+'/api/workspace',{headers})).status,200);
  assert.equal((await fetch(app.origin+'/api/workspace')).status,401);
  const next=await listen();
  assert.equal(next.status,200);
  await next.body.cancel();
});
