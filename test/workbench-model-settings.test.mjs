import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdtemp,stat,rm,readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

for (const router of [false,true]) test((router?'Vue Router ':'原工作台 ')+'独立工作台 AI 设置：鉴权、无密钥回显、保存不联网、手动测试只发固定短句且跨重启保存',
  {skip:Number(process.versions.node.split('.')[0])<24},async t=>{
  const [{openDatabase},{createPreviewServer}]=await Promise.all([import('../database/sqlite.mjs'),import('../database/preview-server.mjs')]);
  const dir=await mkdtemp(join(tmpdir(),'niuma-model-settings-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const secret='synthetic-only-secret';
  const requests=[];
  const upstream=createServer(async(req,res)=>{
    const data=[];for await(const chunk of req)data.push(chunk);
    requests.push({path:req.url,key:req.headers.authorization,body:JSON.parse(Buffer.concat(data).toString())});
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({choices:[{message:{content:'OK'}}]}));
  });
  const start=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port;};
  const stop=async s=>{s.closeAllConnections();await new Promise(resolve=>s.close(resolve));};
  const endpoint=await start(upstream);t.after(()=>stop(upstream));
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const key='separate-synthetic-test-pin';
  const frontendDirectory=join(dir,'frontend');
  if(router){await mkdir(join(frontendDirectory,'assets'),{recursive:true});await writeFile(join(frontendDirectory,'index.html'),'<div id="app"></div>');await writeFile(join(frontendDirectory,'assets','app.js'),'');}
  const make=()=>createPreviewServer({db,key,workspaceDirectory:dir,...(router?{frontendDirectory}:{workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url))})});
  let server=make();t.after(()=>stop(server));
  let origin=await start(server),cookie;
  async function login(){
    const response=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
    assert.equal(response.status,200);
    cookie=response.headers.get('set-cookie').split(';')[0];
  }
  const route='/api/settings/ai-models';
  const ask=(path,body)=>fetch(origin+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  assert.equal((await fetch(origin+route)).status,401);
  await login();
  assert.deepEqual((await (await ask(route)).json()).providers,[]);
  await assert.rejects(stat(join(dir,'model-settings')),{code:'ENOENT'});
  const provider={id:'local',name:'测试模型',baseUrl:endpoint+'/v1',format:'openai',apiKey:secret,noKey:false,models:['fictional-model']};
  const selection={providerId:'local',model:'fictional-model'};
  const payload={providers:[provider],defaultRoute:selection,routes:{daily:selection}};
  const result=await ask(route,payload);
  assert.equal(result.status,200);
  const config=await result.json();
  assert.equal(config.providers[0].hasKey,true);
  assert.equal(config.automaticUse,false);
  assert.equal(requests.length,0);
  assert.doesNotMatch(JSON.stringify(config),/synthetic-only-secret|apiKey/);
  assert.equal((await stat(join(dir,'model-settings','report-ai.json'))).mode&0o777,0o600);
  assert.equal((await stat(join(dir,'model-settings'))).mode&0o777,0o700);
  assert.equal((await ask(route+'/test',{...selection,draft:{...provider,apiKey:''}})).status,200);
  assert.deepEqual(requests.map(r=>({path:r.path,key:r.key,model:r.body.model,text:r.body.messages.at(-1).content})),
    [{path:'/v1/chat/completions',key:'Bearer '+secret,model:'fictional-model',text:'Reply OK.'}]);
  const invalid=await ask(route,{...payload,providers:[{...provider,baseUrl:'https://another.example.com/v1',apiKey:''}]});
  assert.equal(invalid.status,400);
  await stop(server);server=make();origin=await start(server);await login();
  const restored=await (await ask(route)).json();
  assert.deepEqual(restored.defaultRoute,selection);
  assert.equal(restored.providers[0].hasKey,true);
  assert.equal(requests.length,1);
  assert.doesNotMatch(await readFile(join(dir,'model-settings','report-ai.json'),'utf8'),/separate-synthetic-test-pin/);
});

test('正式模型路由显式提炼和项目归类复用配置，只传本次合成素材并验证目标',async t=>{
  const {createWorkbenchModelSettings}=await import('../database/workbench-model-settings.mjs');
  const dir=await mkdtemp(join(tmpdir(),'niuma-model-evidence-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[];
  const model=createWorkbenchModelSettings(dir,{fetcher:async(url,options)=>{
    const body=JSON.parse(options.body);calls.push({url:String(url),body});
    const text=body.messages[0].content.includes('共同原文')?JSON.stringify({assignments:[{taskId:'t',projectId:'p',confidence:'high',evidence:'专用迁移交付材料'}]}):JSON.stringify({items:[{category:'依据',excerpt:'专用迁移交付材料'}]});
    return Response.json({choices:[{message:{content:text},finish_reason:'stop'}]});
  }});
  const route={providerId:'mock',model:'fixture'};
  model.save({providers:[{id:'mock',name:'合成模型',baseUrl:'http://127.0.0.1:65530/v1',format:'openai',apiKey:'',noKey:true,models:['fixture']}],defaultRoute:route,routes:{}});
  assert.equal(calls.length,0);
  const hearing=model.reportTarget('hearing'),project=model.reportTarget('project');
  const controller=new AbortController();
  const hearingResult=await model.assistHearing(hearing.target,43210,{title:'合成会',summary:'专用迁移交付材料',question:'交付什么'},controller.signal);
  assert.equal(hearingResult.items[0].excerpt,'专用迁移交付材料');
  const projectResult=await model.assistProject(project.target,43210,{projects:[{id:'p',name:'合成项目',summary:'专用迁移交付材料'}],tasks:[{id:'t',title:'专用迁移交付材料'}]},controller.signal);
  assert.equal(projectResult.assignments[0].evidence,'专用迁移交付材料');
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.url==='http://127.0.0.1:65530/v1/chat/completions'));
  await assert.rejects(model.assistProject('old',43210,{},controller.signal),{status:409});assert.equal(calls.length,2);
});

test('本地模型允许私网 HTTP 和免密，保存不发送，换址后不能沿用旧密钥',async t=>{
  const {createWorkbenchModelSettings}=await import('../database/workbench-model-settings.mjs');
  const dir=await mkdtemp(join(tmpdir(),'niuma-model-lan-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[],route={providerId:'private',model:'demo'};
  const local=()=>createWorkbenchModelSettings(dir,{fetcher:async(url,options)=>{
    calls.push({url:String(url),options});
    return Response.json({choices:[{message:{content:'OK'}}]});
  }});
  const settings=(baseUrl,apiKey='',noKey=!apiKey)=>({providers:[{id:'private',name:'局域网模型',baseUrl,format:'openai',
    apiKey,noKey,models:['demo']}],defaultRoute:route,routes:{employee:route}});
  const server='http://172.16.0.8:8080/v1',model=local();
  model.save(settings(server,'synthetic-lan-key'));
  assert.equal(calls.length,0);
  assert.throws(()=>model.save(settings('http://10.1.2.3:8080/v1','',false)),/API Key/);
  await local().test(route,65432);
  assert.equal(calls[0].url,server+'/chat/completions');
  assert.equal(calls[0].options.headers.Authorization,'Bearer synthetic-lan-key');
  assert.equal(calls[0].options.redirect,'error');
  assert.equal(JSON.parse(calls[0].options.body).messages.at(-1).content,'Reply OK.');
  model.save(settings('http://192.168.0.9:11555/v1'));
  await local().test(route,65432);
  assert.ok(!calls[1].options.headers.Authorization);
  model.save(settings('http://10.0.1.2:65432/v1'));
  await assert.rejects(local().test(route,65432));
  assert.equal(calls.length,2);
});

test('明确限制本地模型 HTTP 地址，不接受公网、链路本地、冒充私网的域名或 URL 凭据',async()=>{
  const {aiModelEndpoint}=await import('../ai/model-protocol.mjs');
  const {validateModelSettings}=await import('../ai/model-settings.mjs');
  for(const ip of ['10.0.1.1','172.16.1.1','172.31.254.1','192.168.3.4','127.0.0.1','[::1]','localhost']){
    assert.equal(aiModelEndpoint('http://'+ip+':8023/v1','anthropic').pathname,'/v1/messages');
  }
  for(const host of ['172.15.1.1','172.32.1.1','192.169.1.1','169.254.169.254','0.0.0.0','8.8.8.8',
    '10.0.0.1.example.org','192.168.1.1@localhost','user:secret@10.0.0.1','localhost.example.org','[fe80::1]']){
    assert.throws(()=>aiModelEndpoint('http://'+host+'/v1'));
  }
  assert.throws(()=>validateModelSettings({providers:[{id:'cloud',name:'云端',baseUrl:'https://example.org/v1',apiKey:'',noKey:true,models:['m']}],routes:{},defaultRoute:null}),/API Key/);
});

test('仅试连当前接口草稿，不改已保存的配置、模型分配、后台授权目标或版次',async t=>{
  const {createWorkbenchModelSettings}=await import('../database/workbench-model-settings.mjs');
  const dir=await mkdtemp(join(tmpdir(),'niuma-draft-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[];
  const service=createWorkbenchModelSettings(dir,{fetcher:async(url,options)=>{
    calls.push({url:String(url),key:options.headers.Authorization,body:JSON.parse(options.body)});
    return Response.json({choices:[{message:{content:'OK'}}]});
  }});
  const saved={id:'source',name:'已保存',baseUrl:'https://example.com/v1',format:'openai',models:['original'],apiKey:'saved-secret',noKey:false};
  const route={providerId:saved.id,model:'original'};
  const draft={...saved,baseUrl:'http://10.0.0.7:8080/v1',apiKey:'trial-secret',models:['trial']};
  await service.test({...route,model:'trial',draft},65432);
  await assert.rejects(stat(join(dir,'model-settings')),{code:'ENOENT'});
  service.save({providers:[saved],defaultRoute:route,routes:{im:route}});
  const snapshot=()=>({settings:service.snapshotForSync(),revision:service.revision(),target:service.automationTarget('im')});
  const before=snapshot();
  await assert.rejects(service.test({...route,model:'trial',draft:{...draft,apiKey:''}},65432),/API Key/);
  await assert.rejects(service.test({...route,draft:{...saved,apiKey:'',format:'anthropic'}},65432),/API Key/);
  await service.test({...route,model:'trial',draft},65432);
  await service.test({...route,draft:{...saved,apiKey:''}},65432);
  assert.deepEqual(calls.map(c=>[c.key,c.body.model]),[['Bearer trial-secret','trial'],['Bearer trial-secret','trial'],['Bearer saved-secret','original']]);
  assert.ok(calls.every(c=>c.body.messages.length===1&&c.body.messages[0].content==='Reply OK.'));
  assert.deepEqual(snapshot(),before);
  assert.doesNotMatch(await readFile(join(dir,'model-settings','report-ai.json'),'utf8'),/trial-secret/);
});

test('模型连接失败给出可操作的提示，不回显上游响应、凭据或请求内容',async t=>{
  const {createWorkbenchModelSettings}=await import('../database/workbench-model-settings.mjs');
  const dir=await mkdtemp(join(tmpdir(),'niuma-test-error-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const draft={id:'test',name:'模拟服务',baseUrl:'https://example.com/v1',format:'openai',models:['model'],apiKey:'secret-test-only',noKey:false};
  for(const [status,hint] of [[401,'API Key'],[403,'权限'],[404,'API 地址'],[422,'接口协议'],[429,'频繁'],[503,'暂时不可用']]){
    const model=createWorkbenchModelSettings(dir,{fetcher:async()=>Response.json({error:draft.apiKey},{status})});
    await assert.rejects(model.test({providerId:draft.id,model:'model',draft},65432),e=>e.message.includes(hint)&&!e.message.includes(draft.apiKey));
  }
});
