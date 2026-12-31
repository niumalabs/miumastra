import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdirSync,writeFileSync,readFileSync,symlinkSync,rmSync,mkdtempSync} from 'node:fs';
import {latest,verifyManifest,download,newer} from '../database/update-feed.mjs';
import {createOnlineUpdate} from '../database/online-update.mjs';
import {supervise} from '../database/update-supervisor.mjs';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

const bytes=Buffer.from('fixture');
const m={format:1,asset:'Niuma-Compass-Local-1.8.15-macOS-AppleSilicon.zip',version:'1.8.15',size:bytes.length,
  sha256:createHash('sha256').update(bytes).digest('hex')};
const old='1.8.14-abcdef123456',next=m.version+'-'+m.sha256.slice(0,12);
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
function envelope(value){
  const payload=JSON.stringify(value);
  return {payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')};
}
function setup(t){
  const root=mkdtempSync(join(tmpdir(),'niuma-update-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  writeFileSync(join(root,'active-release'),old+'\n');
  return root;
}
test('稳定更新只接受正确签名、产品、平台和正式版本，忽略旧版',async()=>{
  const valid=envelope(m);
  assert.deepEqual(verifyManifest(valid,publicKey),m);
  assert.throws(()=>verifyManifest(valid),/signature/);
  assert.throws(()=>verifyManifest({...valid,payload:valid.payload+' '},publicKey),/signature/);
  for(const patch of [{size:-1},{size:1e10},{asset:'../escape'},{version:'1.8.15-beta'},{format:2}]){
    assert.throws(()=>verifyManifest(envelope({...m,...patch}),publicKey),/manifest/);
  }
  assert.equal(newer('1.10.0','1.9.99'),true);
  assert.equal(newer('1.8.14','1.8.15'),false);
  assert.equal(newer('1.8.15','1.8.15'),false);
});
test('从 niumalabs/miumastra 读取清单和版本包，限制重定向、大小、截断和篡改',async t=>{
  const root=setup(t),seen=[];
  const base='https://github.com/niumalabs/miumastra/releases/';
  const fetcher=async (url,options)=>{
    assert.equal(options.redirect,'manual');
    seen.push(url.href);
    if(seen.length===1)return Response.redirect(base+'download/'+m.version+'/niuma-stable.json');
    if(seen.length===2)return Response.redirect('https://release-assets.githubusercontent.com/demo');
    return Response.json(envelope(m));
  };
  assert.deepEqual(await latest({key:publicKey,fetcher}),m);
  assert.deepEqual(seen,[base+'latest/download/niuma-stable.json',base+'download/1.8.15/niuma-stable.json','https://release-assets.githubusercontent.com/demo']);
  for(const url of ['https://example.com/','http://github.com/x','https://github.com:444/',
    'https://github.com/other/repo/releases/download/1.8.15/niuma-stable.json','https://github.com/login']){
    await assert.rejects(latest({fetcher:async()=>Response.redirect(url)}),/origin/);
  }
  await assert.rejects(latest({fetcher:async()=>new Response('x'.repeat(8193))}),/size/);
  const missing=[];
  await assert.rejects(latest({fetcher:async url=>{missing.push(url.href);return new Response(null,{status:404});}}),/unpublished/);
  assert.deepEqual(missing,[base+'latest/download/niuma-stable.json']);
  for(const data of ['tamper!','trunc','too-long']){
    await assert.rejects(download(m,join(root,data),{fetcher:async()=>new Response(data)}),/size|integrity/);
  }
  await download(m,join(root,'zip'),{fetcher:async url=>{
    assert.equal(url.href,base+'download/1.8.15/'+m.asset);
    return new Response(bytes);
  }});
  assert.deepEqual(readFileSync(join(root,'zip')),bytes);
});
test('启动检查、四小时周期、断网退避、空闲才切换，关闭自动更新持久生效',async t=>{
  const root=setup(t);
  let now=100,calls=0,switched,staged=0;
  const deps={root,generation:old,clock:()=>now,activate:id=>{switched=id;},
    feed:async()=>{if(++calls===1)throw Error('network');return calls===2?{...m,version:'1.8.14'}:m;},
    stage:async()=>{staged++;return next;}};
  const u=createOnlineUpdate(deps);
  await u.tick(()=>false);assert.equal(u.status().phase,'offline');
  now+=59000;await u.tick(()=>false);assert.equal(calls,1);
  now+=1000;await u.tick(()=>false);assert.equal(u.status().phase,'current');
  now+=4*3600000-1;await u.tick(()=>false);assert.equal(calls,2);
  now++;await u.tick(()=>false);assert.equal(u.status().phase,'ready');
  await u.tick(()=>false);assert.equal(switched,undefined);
  await u.tick(()=>true);assert.equal(switched,next);
  u.command({action:'auto',enabled:false});
  const disabled=createOnlineUpdate(deps);
  assert.equal(disabled.status().enabled,false);
  await disabled.tick(()=>true);assert.equal(calls,3);
  await disabled.check(true);assert.equal(disabled.status().phase,'available');
  assert.equal(staged,1);
});
test('等待期间手动安装的新版本优先，失败版本不会反复自动启动',async t=>{
  const root=setup(t);
  let calls=0;
  const opts={root,generation:old,feed:async()=>m,stage:async()=>{calls++;return next;},activate:()=>assert.fail()};
  const u=createOnlineUpdate(opts);
  await u.check();
  writeFileSync(join(root,'active-release'),'1.9.0-111111111111');
  await u.tick(()=>true);assert.equal(u.status().phase,'changed');
  writeFileSync(join(root,'failed-update'),next+'\n');
  const blocked=createOnlineUpdate(opts);
  await blocked.check();assert.equal(blocked.status().phase,'rollback');assert.equal(calls,1);
});
for(const mode of ['ready','crash','early-exit','timeout'])test('守护启动和回退 · '+mode,async t=>{
  const root=setup(t);
  function program(id,source){
    const dir=join(root,'releases',id);
    mkdirSync(join(dir,'workbench/database'),{recursive:true});
    symlinkSync(process.execPath,join(dir,'node'));
    writeFileSync(join(dir,'workbench/database/local-command-entry.mjs'),source);
  }
  program(old,`import {writeFileSync} from 'node:fs';
    process.send({ready:'${old}'});
    if(process.argv.includes('--background'))writeFileSync(${JSON.stringify(join(root,'restored'))},'yes');
    else process.send({upgrade:'${next}'});`);
  program(next,mode==='early-exit'?`process.send({ready:'${next}'});process.exitCode=1;`:mode==='ready'?`process.send({ready:'${next}'});setTimeout(()=>{},200);`:mode==='crash'?'process.exit(1)':'setInterval(()=>{},10000)');
  assert.equal(await supervise(root,1500,100),0);
  assert.equal(readFileSync(join(root,'active-release'),'utf8').trim(),mode==='ready'?next:old);
  if(mode!=='ready'){
    assert.equal(readFileSync(join(root,'failed-update'),'utf8').trim(),next);
    assert.equal(readFileSync(join(root,'restored'),'utf8'),'yes');
  }
});
test('在线更新需要本机会话，拒绝外部操作，打开的工作台会阻止切换',async t=>{
  const root=setup(t);
  let now=1e6,idle,stops=0;
  const updates={start:fn=>{idle=fn;},stop(){stops++;},command:()=>({supported:true})};
  const app=await startDesktopCandidate({workspace:join(root,'ws'),key:'isolated-test-1815',port:0,localRelease:true,updates,clock:()=>now});
  t.after(()=>app.close());
  const headers={origin:app.origin,'content-type':'application/json'};
  const url=app.origin+'/api/settings/update';
  assert.equal((await fetch(url)).status,401);
  const login=await fetch(app.origin+'/api/desktop-session',{headers,method:'POST',body:JSON.stringify({ticket:app.issueDesktopLaunch()})});
  headers.cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(url,{headers})).status,200);
  assert.equal((await fetch(url+'?url=bad',{headers})).status,400);
  assert.equal((await fetch(url,{headers:{...headers,origin:'https://example.com'},method:'POST'})).status,403);
  const stream=await fetch(app.origin+'/api/events',{headers});
  now+=70000;assert.equal(idle(),false);
  await stream.body.cancel();
  await new Promise(r=>setTimeout(r,50));
  assert.equal(idle(),false);now+=61000;assert.equal(idle(),true);
  await app.close();assert.equal(stops,1);
});

test('离线重启复验已缓存的签名和归档，不接受篡改、禁用或失败版本',async t=>{
  for(const reason of ['ok','disabled','invalid','rollback','tampered','changed']){
    const root=setup(t),file=join(root,'pending-update.zip'),config=join(root,'online-update.json');
    const signed=envelope(m);
    let checked=0;
    const options={root,generation:old,verify:e=>verifyManifest(e,publicKey),
      feed:options=>latest({...options,key:publicKey,fetcher:async()=>Response.json(signed)}),
      stage:async(dir,prev,manifest,options)=>{
        if(options.cache)writeFileSync(file,bytes);
        else{
          checked++;
          await download(manifest,join(dir,'rechecked'),options);
        }
        return next;
      }};
    const u=createOnlineUpdate(options);
    await u.check();
    assert.equal(u.status().phase,'ready');
    if(reason==='disabled')u.command({action:'auto',enabled:false});
    u.stop();
    if(reason==='rollback')writeFileSync(join(root,'failed-update'),next);
    if(reason==='invalid'){
      const data=JSON.parse(readFileSync(config,'utf8'));
      data.envelope.payload+=' ';
      writeFileSync(config,JSON.stringify(data));
    }
    if(reason==='tampered')writeFileSync(file,'tamper!');
    if(reason==='changed')writeFileSync(join(root,'active-release'),'1.9.0-abcdef123456');
    const reboot=createOnlineUpdate({...options,feed:()=>assert.fail()});
    assert.equal(await reboot.resume(),reason==='ok'?next:undefined,reason);
    assert.equal(checked,['ok','tampered'].includes(reason)?1:0);
    assert.equal(await reboot.resume(),undefined);
  }
});

test('手动重启仅由登录页面发起，其他连接拦截，仅发起会话可短时重连',async t=>{
  const root=setup(t);
  let handoff;
  const updates=createOnlineUpdate({root,generation:old,feed:async()=>m,stage:async()=>next,
    restartable:true,activate:(id,digest)=>{handoff={id,digest};}});
  await updates.check();
  const args={workspace:join(root,'ws'),key:'isolated-restart',port:0,localRelease:true};
  const app=await startDesktopCandidate({...args,updates});
  t.after(()=>app.close());
  const headers={origin:app.origin,'content-type':'application/json'};
  const post=(route,body)=>fetch(app.origin+route,{headers,method:'POST',body:JSON.stringify(body)});
  const route='/api/settings/update';
  const restart=(version=m.version)=>post(route,{action:'restart',version});
  assert.equal((await restart()).status,401);
  headers.cookie=(await post('/api/desktop-session',{ticket:app.issueDesktopLaunch()})).headers.get('set-cookie').split(';')[0];
  const other=await fetch(app.origin+'/api/events',{headers});
  assert.equal((await restart()).status,409);
  assert.equal(handoff,undefined);
  await other.body.cancel();
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal((await restart('5.5.5')).status,409);
  assert.equal((await (await restart()).json()).phase,'switching');
  assert.equal(handoff.id,next);
  assert.match(handoff.digest,/^[a-f0-9]{64}$/);
  assert.equal((await restart()).status,503);
  await app.close();
  let now=10;
  const newApp=await startDesktopCandidate({...args,clock:()=>now,updates:createOnlineUpdate({root,generation:next})});
  t.after(()=>newApp.close());
  const read=(cookie=headers.cookie)=>fetch(newApp.origin+route,{headers:{cookie}});
  newApp.resumeDesktopSession(handoff.digest);
  now+=61000;
  assert.equal((await read()).status,401);
  newApp.resumeDesktopSession(handoff.digest);
  assert.equal((await read('niuma_desktop_local='+'b'.repeat(43))).status,401);
  assert.equal((await fetch(newApp.origin+'/api/workspace',{headers:{cookie:headers.cookie}})).status,401);
  assert.equal((await read()).status,200);
  assert.equal((await fetch(newApp.origin+'/api/workspace',{headers:{cookie:headers.cookie}})).status,200);
});

for(const reopen of [true,false])test('守护进程在指针切换后通知新版'+(reopen?'打开工作台':'恢复本页'),async t=>{
  const root=setup(t);
  const handoff=reopen?{reopen:true}:{resumeDigest:'a'.repeat(64)};
  for(const id of [old,next]){
    const dir=join(root,'releases',id);
    mkdirSync(join(dir,'workbench/database'),{recursive:true});
    symlinkSync(process.execPath,join(dir,'node'));
    const program=id===old?
      `process.send({ready:'${old}'});
       process.send({upgrade:'${next}',...${JSON.stringify(handoff)}});`:
      `import {readFileSync} from 'node:fs';
       import assert from 'node:assert/strict';
       const timer=setTimeout(()=>process.exit(1),2000);
       process.once('message',message=>{
         assert.equal(readFileSync(${JSON.stringify(join(root,'active-release'))},'utf8').trim(),'${next}');
         assert.deepEqual(message,{committed:'${next}',...${JSON.stringify(handoff)}});
         clearTimeout(timer);
       });
       process.send({ready:'${next}'});`;
    writeFileSync(join(dir,'workbench/database/local-command-entry.mjs'),program);
  }
  assert.equal(await supervise(root,2500,50),0);
  assert.equal(readFileSync(join(root,'active-release'),'utf8').trim(),next);
});
test('新签名清单必须带简明说明，拒绝篡改、空缺及不可见控制字符',async()=>{
  const version='1.8.21',candidate={...m,version,asset:'Niuma-Compass-Local-'+version+'-macOS-AppleSilicon.zip'};
  const notes=['开物可按项目查任务。','从菜单栏打开工作台。'];
  const signed=envelope({...candidate,notes});
  assert.deepEqual(verifyManifest(signed,publicKey).notes,notes);
  assert.throws(()=>verifyManifest({...signed,payload:signed.payload.replace('开物','无效')},publicKey),/signature/);
  for(const invalid of [undefined,[],null,'文本',[null],[''],['   '],['说明\n换行'],['说明\u202e'],['<script>'],['文'.repeat(101)],['1','1'],['1','2','3','4','5','6']])
    assert.throws(()=>verifyManifest(envelope({...candidate,notes:invalid}),publicKey),/manifest/);
  const {releaseNotes}=await import('../desktop/macos/release-notes.mjs');
  assert.deepEqual(releaseNotes('1.8.20'),readFileSync(new URL('../desktop/macos/release-notes/1.8.20.md',import.meta.url),'utf8').trim().split('\n').map(s=>s.slice(2)));
  assert.throws(()=>releaseNotes('99.99.99999'),/ENOENT/);
});
test('只展示本次验签的目标说明，重新检查和关闭更新不会残留旧说明',async t=>{
  const root=setup(t),notes=['可从菜单栏打开工作台。'];
  let value=envelope({...m,notes});
  const u=createOnlineUpdate({root,generation:old,feed:opts=>latest({...opts,key:publicKey,fetcher:async()=>Response.json(value)}),stage:async()=>next});
  await u.check();
  assert.equal(u.status().phase,'ready');
  assert.deepEqual(u.status().notes,notes);
  u.command({action:'auto',enabled:false});
  assert.equal(u.status().notes,undefined);
  await u.check(true);
  assert.equal(u.status().phase,'available');
  assert.deepEqual(u.status().notes,notes);
  u.command({action:'auto',enabled:false});
  value.signature='bad';
  await u.check(true);
  assert.equal(u.status().phase,'rejected');
  assert.equal(u.status().notes,undefined);
  for(const version of ['1.8.15','1.8.16']){
    const current=createOnlineUpdate({root,generation:version+'-abcdef123456',feed:async()=>({...m,notes})});
    await current.check();
    assert.equal(current.status().phase,'current');
    assert.deepEqual(current.status().notes,version===m.version?notes:undefined);
  }
});
