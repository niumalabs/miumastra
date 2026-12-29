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
test('固定地址下载，限制重定向、大小、截断和篡改',async t=>{
  const root=setup(t),seen=[];
  const fetcher=async url=>{
    seen.push(url.href);
    return seen.length===1?Response.redirect('https://release-assets.githubusercontent.com/demo'):Response.json(envelope(m));
  };
  assert.deepEqual(await latest({key:publicKey,fetcher}),m);
  assert.equal(seen[0],'https://github.com/rockpanda/niuma/releases/latest/download/niuma-stable.json');
  for(const url of ['https://example.com/','http://github.com/x','https://github.com:444/']){
    await assert.rejects(latest({fetcher:async()=>Response.redirect(url)}),/origin/);
  }
  await assert.rejects(latest({fetcher:async()=>new Response('x'.repeat(8193))}),/size/);
  await assert.rejects(latest({fetcher:async()=>new Response(null,{status:404})}),/unpublished/);
  for(const data of ['tamper!','trunc','too-long']){
    await assert.rejects(download(m,join(root,data),{fetcher:async()=>new Response(data)}),/size|integrity/);
  }
  await download(m,join(root,'zip'),{fetcher:async url=>{
    assert.equal(url.pathname,'/rockpanda/niuma/releases/download/1.8.15/'+m.asset);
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
