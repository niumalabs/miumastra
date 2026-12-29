// Exercise the bundled menu pipe with a private HOME and a throwaway copy of
// the backend. Only the temporary copy listens on an ephemeral port.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {prepareStandard} from '../../database/standard-entry.mjs';
import {localDesktopRelease} from '../../database/desktop-local-release.mjs';

const temp=mkdtempSync(join(tmpdir(),'niuma-app-smoke-'));
const support=join(temp,'Library/Application Support/牛马罗盘本地版');
const contents=resolve(process.argv[2],'Contents');
let child;
try{
  mkdirSync(support,{recursive:true,mode:0o700});
  const {root,generation}=await prepareStandard(support,contents);
  writeFileSync(join(root,'online-update.json'),'{"enabled":false}');
  const file=join(root,'releases',generation,'workbench/database/standard-backend.mjs');
  const source=readFileSync(file,'utf8');
  assert.ok(source.includes('localRelease:true,routed:true,updates}'));
  writeFileSync(file,source.replace('localRelease:true,routed:true,updates}', 'localRelease:true,routed:true,updates,port:0}')
    .replace('process.send({ready:generation});',"console.log(app.origin);process.send({ready:generation});"));
  for(let i=0;i<2;i++){
    child=spawn(join(contents,'Helpers/node'),[join(contents,'Resources/workbench/database/standard-entry.mjs')],{
      env:{HOME:temp,TMPDIR:temp,PATH:'/usr/bin:/bin'},stdio:['pipe','pipe','inherit'],timeout:25000
    });
    const ended=once(child,'exit');
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
    const line=async()=>(await lines.next()).value;
    const origin=await line();
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(!origin.endsWith(':65432'));
    assert.equal(await line(),'NIUMA_READY');
    child.stdin.write('OPEN\n');
    const ticket=(await line()).split(' ')[1];
    const headers={origin,'content-type':'application/json'};
    const post=(path,data)=>fetch(origin+'/api/'+path,{method:'POST',headers,body:JSON.stringify(data)});
    const login=await post('desktop-session',{ticket});
    assert.equal(login.status,200);
    headers.cookie=login.headers.get('set-cookie').split(';')[0];
    const update=await (await post('settings/update',{action:'status'})).json();
    assert.equal(update.restartable,true);
    assert.equal(update.version,localDesktopRelease.version);
    assert.equal(update.enabled,false);
    assert.equal(update.standard,true);
    if(!i){
      const result=await post('fieldwork/edit',{kind:'client',requestId:crypto.randomUUID(),data:{name:'标准版隔离客户'}});
      assert.equal(result.status,200);
    }
    const desk=await (await post('fieldwork/overview',{})).json();
    assert.equal(desk.clients[0].name,'标准版隔离客户');
    assert.equal(desk.roles.find(r=>r.id==='follow').defaultChannel,'manual');
    if(!i)assert.equal((await post('tasks/create',{title:'标准版隔离测试'})).status,201);
    child.stdin.write('WAKE\nOPEN\n');
    assert.match(await line(),/^NIUMA_OPEN [A-Za-z0-9_-]{43}$/);
    const data=await (await fetch(origin+'/api/workspace',{headers})).json();
    assert.equal(data.tasks.length,1);
    assert.equal(data.tasks[0].title,'标准版隔离测试');
    child.stdin.end();
    assert.deepEqual(await ended,[0,null]);
    child=undefined;
  }
  console.log('标准版临时工作区启动、菜单重开、唤醒、更新偏好和退出后数据回读通过');
}finally{
  if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await once(child,'exit');}
  rmSync(temp,{recursive:true,force:true});
}
