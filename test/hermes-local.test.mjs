import {test} from 'node:test';
import {verifyFiles} from '../database/employee-files.mjs';
import {loadRunners,runnerNames} from '../database/employee-runners.mjs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,writeFileSync,rmSync,chmodSync,readFileSync} from 'node:fs';
import {openDatabase} from '../database/sqlite.mjs';
import {createWorkspaceServices} from '../database/workspace-services.mjs';
import {createWorkbenchModelSettings} from '../database/workbench-model-settings.mjs';
import {hermesRoles,localHermes,validateContainer} from '../database/hermes-local.mjs';
import {createFieldwork} from '../database/fieldwork.mjs';
import {createEmployeeDispatch} from '../database/employee-dispatch.mjs';
import {createIntakeAutomation} from '../database/intake-automation.mjs';
import {channelScope,createTrustedChannelIntake} from '../database/trusted-channel-intake.mjs';

const mock={version:1,image:'sha256:'+'a'.repeat(64),containers:Object.fromEntries(
  Object.keys(hermesRoles).map((id,i)=>[id,String(i+1).repeat(64)]))};
const staging=process.env.NIUMA_HERMES_TEST_MANIFEST;
function fixture(t,manifest,runner){
  const dir=mkdtempSync(join(tmpdir(),'hermes-check-')),file=join(dir,'hermes-local.json');
  const db=openDatabase(join(dir,'test.sqlite'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  if(manifest)writeFileSync(file,JSON.stringify(manifest),{mode:0o600});
  const clock=()=>Date.parse('2026-12-29T04:00:00Z'),calls=[];
  const models=createWorkbenchModelSettings(dir,{fetcher:async (url,options)=>{
    const {messages,model}=JSON.parse(options.body);
    assert.equal(model,'employee-test');
    assert.doesNotMatch(JSON.stringify(messages),/fixture-key|other-project-secret/);
    const job=JSON.parse(messages.at(-1).content);
    assert.ok(messages[0].content.includes(job.role));
    assert.ok(!job.quotes.length);
    calls.push(job);
    return Response.json({choices:[{message:{content:job.role+' · 模拟成果\n待核实测试数据。'},finish_reason:'stop'}]});
  }});
  models.save({providers:[{id:'mock',name:'测试',baseUrl:'https://example.invalid/v1',apiKey:'fixture-key',noKey:false,format:'openai',models:['other','employee-test']}],
    defaultRoute:{providerId:'mock',model:'other'},routes:{}});
  if(runner)Object.assign(models,runner);
  const shared={...createWorkspaceServices({db,clock,workspaceDirectory:dir,frontendDirectory:dir}),workspaceDirectory:dir,
    clock,modelSettings:models,cloud:{employeeActive:()=>true}};
  const binding={channel:'weixin',account:'fixture-owner',bot:'fixture-bot'};
  const lane=createEmployeeDispatch(db,shared,()=>channelScope(binding));
  const f=createFieldwork(db,{...shared,employeeDispatch:lane},{live:true});
  const intake=createIntakeAutomation(db,{clock,dispatch:lane.dispatch});
  const receive=createTrustedChannelIntake({binding,enabledFrom:clock()-1000,clock,receive:intake.receive});
  const projectId=shared.catalog.createProject({name:'联调项目'}).id;
  shared.catalog.createProject({name:'other-project-secret'});
  const select=(roleId,channelId='hermes')=>{
    const role=f.options().roles.find(r=>r.id===roleId);
    return f.route({roleId,expectedVersion:role.routeVersion,channelId,modelKey:models.employeeChoices()[1].key});
  };
  const send=(text,id)=>receive({message_id:id,from_user_id:binding.account,to_user_id:binding.bot,message_type:1,
    create_time_ms:clock(),item_list:[{type:1,text_item:{text}}]});
  return {db,dir,file,lane,select,calls,send,projectId,models,f,records:shared.sales.records,shared};
}

test('Hermes · 未安装和异常配置不显示，注册文件必须私有，岗位不可共用容器',t=>{
  const {f,select,dir,file}=fixture(t);
  assert.equal(f.options().channels.some(c=>c.mode==='hermes'),false);
  assert.throws(()=>select('follow'));
  writeFileSync(file,JSON.stringify(mock),{mode:0o600});
  assert.equal(typeof localHermes(dir),'function');
  chmodSync(file,0o644);
  assert.equal(localHermes(dir),undefined);
  chmodSync(file,0o600);
  writeFileSync(file,JSON.stringify({...mock,containers:{...mock.containers,test:mock.containers.follow}}));
  assert.equal(localHermes(dir),undefined);
});
test('Hermes · 检查镜像、岗位、独立卷、网络及权限',()=>{
  const c={Image:'im',Name:'/niuma-hermes-test',Config:{User:'10000:10000',Labels:{'com.niuma.hermes.role':'test'},Env:['NIUMA_ROLE=test']},
    HostConfig:{NetworkMode:'none',ReadonlyRootfs:true,CapDrop:['ALL'],SecurityOpt:['no-new-privileges']},
    Mounts:[{Type:'volume',Name:'niuma-hermes-test-home',Destination:'/opt/data'}]};
  assert.ok(validateContainer(c,'test','im'));
  assert.ok(!validateContainer(c,'review','im'));
  assert.ok(!validateContainer(c,'test','other'));
  for(const change of [{NetworkMode:'bridge'},{Privileged:true},{CapAdd:['SYS_ADMIN']},{ReadonlyRootfs:false}])
    assert.ok(!validateContainer({...c,HostConfig:{...c.HostConfig,...change}},'test','im'));
  assert.ok(!validateContainer({...c,Mounts:[...c.Mounts,{}]},'test','im'));
});
test('Hermes · 默认渠道不变，失败不回落到内置模型，非主设备和过期版本均不得发送',async t=>{
  const {f,select,calls,projectId,models,records,shared}=fixture(t,mock);
  assert.ok(f.options().roles.every(r=>r.defaultChannel==='manual'));
  select('follow');
  const {modelKey}=f.options().roles[0];
  const target=models.reportTarget('employee',modelKey).target;
  const {record}=records.write({kind:'assignment',requestId:'hermes-fixture-001',title:'隔离验证',projectId,refs:[],
    data:{role:'售前助理',channel:'Hermes · 本机',owner:'hermes',mode:'hermes',modelKey,target:'agent',due:'2026-12-30',output:'检查要点'}});
  const input={mode:'run',id:record.id,version:record.version,target,confirmed:true,autoSubmit:true};
  let runs=0;
  models.assistHermes=async()=>{runs++;throw Error('offline');};
  shared.cloud.employeeActive=()=>false;
  await assert.rejects(f.infer(input,65432),/首选/);
  shared.cloud.employeeActive=()=>true;
  await assert.rejects(f.infer({...input,confirmed:false},65432),/核对/);
  await assert.rejects(f.infer({...input,version:'old'},65432),/变化/);
  assert.equal(runs,0);
  await assert.rejects(f.infer(input,65432),/offline/);
  await assert.rejects(f.infer(input,65432),/发起过/);
  assert.equal(runs,1);
  assert.equal(calls.length,0);
  assert.equal(records.get(record.id).phase,'offered');
});

if(staging)for(const [roleId,roleName] of Object.entries(hermesRoles)){
  test('OrbStack 实例 · 模拟微信点名 → '+roleName+' → 岗位模型 → 待审阅',async t=>{
    const {models,select,f,projectId,send,records,lane,calls}=fixture(t,JSON.parse(readFileSync(staging,'utf8')));
    select(roleId);
    const r=f.options().roles.find(x=>x.id===roleId);
    assert.equal(r.defaultChannel,'hermes');
    const target=models.reportTarget('employee',r.modelKey).target;
    f.dispatch({enabled:true,confirmed:true,duration:'persistent',roleId,roleName,routeVersion:r.routeVersion,channelId:'hermes',
      projectId,projectName:'联调项目',target,instruction:r.instruction});
    const text='@'+roleName+' 联调项目 明天下午四点整理交流提纲';
    await send(text,'first');
    await send(text,'second');
    assert.equal(records.all().length,1);
    const order=records.all()[0];
    assert.equal(order.data.mode,'hermes');
    await lane.tick();
    await lane.tick();
    const result=records.get(order.id);
    assert.equal(result.phase,'submitted',lane.view().status);
    assert.equal(result.delivery,roleName+' · 模拟成果\n待核实测试数据。');
    assert.equal(calls.length,1);
    assert.equal(calls[0].role,roleName);
    assert.equal(result.deliveryVersion,1);
    select(roleId,'model');
    assert.equal(lane.view().enabled,false);
  });
}

if(staging)test('OrbStack 实例 · 单次委派草稿不改变默认渠道，同一版本不能重复执行',async t=>{
  const {f,projectId,models,records,calls}=fixture(t,JSON.parse(readFileSync(staging,'utf8')));
  const modelKey=models.employeeChoices()[1].key;
  const target=models.reportTarget('employee',modelKey).target;
  const {record}=records.write({kind:'assignment',requestId:'hermes-single-001',title:'请整理模拟项目需求',projectId,refs:[],
    data:{role:'售前助理',channel:'Hermes · 本机',owner:'hermes',mode:'hermes',modelKey,target:'agent',due:'2026-12-30',output:'列出待核实项'}});
  const input={mode:'run',id:record.id,version:record.version,target,confirmed:true};
  const draft=await f.infer(input,65432);
  assert.ok(draft.result.includes('模拟成果'));
  await assert.rejects(f.infer(input,65432),/发起过/);
  assert.equal(calls.length,1);
  assert.equal(records.get(record.id).phase,'offered');
  assert.ok(f.options().roles.every(r=>r.defaultChannel==='manual'));
});

function uiOrder(t,mode='model',manifest=mock){
  const env=fixture(t,manifest);
  const {projectId,shared,models,f}=env;
  const task=shared.tasks.create({projectId,title:'撰写操作指引'});
  const modelKey=models.employeeChoices()[1].key;
  const target=models.reportTarget('employee',modelKey).target;
  const write={kind:'assignment',requestId:'employee-auto-request-01',title:task.title,projectId,refs:[],
    taskId:task.id,taskRevision:task.revision,data:{role:'售前助理',channel:mode==='hermes'?'Hermes · 本机':'罗盘内置模型',
      owner:mode,mode,modelKey,target:'agent',due:'2026-12-30',output:'列出操作步骤'}};
  const status=()=>f.overview({scope:'task',taskId:task.id,projectId}).assignments[0];
  const issue=(args={})=>f.delegate({write,target,confirmed:true,...args},65432);
  return {...env,status,issue,write,target};
}

test('单次派工和写单原子提交，首选机独占，断开页面后执行，退回重做保留上版',async t=>{
  const {lane,models,records,issue,status,shared}=uiOrder(t);
  assert.throws(()=>issue({confirmed:false}),/确认/);
  assert.throws(()=>issue({target:'changed'}),/模型/);
  shared.cloud.employeeActive=()=>false;
  assert.throws(()=>issue(),/首选/);
  assert.equal(records.all().length,0);
  shared.cloud.employeeActive=()=>true;
  const order=issue().record;
  assert.equal(order.execution,'queued');
  assert.equal(status().execution,'queued');
  assert.equal(issue().replayed,true);
  let finish,runs=0;
  models.assistEmployee=async()=>{runs++;return new Promise(resolve=>{finish=resolve;});};
  const job=lane.tick();
  assert.equal(status().execution,'running');
  assert.equal(lane.busy(),true);
  await lane.tick();
  assert.throws(()=>issue({write:undefined,id:order.id,version:order.version}),/已派工/);
  finish({result:'## 使用说明\n第一版'});
  await job;
  assert.equal(runs,1);
  assert.equal(lane.busy(),false);
  assert.equal(status().phase,'submitted');
  assert.equal(status().delivery,'## 使用说明\n第一版');
  assert.equal(status().version,1);
  assert.equal(status().execution,undefined);
  const first=records.get(order.id);
  const redo={requestId:'employee-redo-request-02',id:first.id,expectedRevision:first.revision,expectedVersion:first.version,
    action:'return',note:'补充第二步'};
  assert.throws(()=>issue({write:redo,target:'stale'}));
  assert.equal(status().phase,'submitted');
  issue({write:redo});
  assert.equal(status().delivery,first.delivery);
  assert.equal(status().execution,'queued');
  models.assistEmployee=async(a,b,prompt)=>{
    assert.equal(prompt.previous,first.delivery);
    assert.equal(prompt.feedback,redo.note);
    return {result:'修订版'};
  };
  await lane.tick();
  assert.equal(status().delivery,'修订版');
  assert.equal(status().version,2);
  assert.equal(status().phase,'submitted');
});
test('Hermes 异常不盲重试，旧单与重启中断不自动执行',async t=>{
  const {lane,models,records,issue,status,write}=uiOrder(t,'hermes');
  let runs=0;
  models.assistHermes=async()=>{runs++;throw Object.assign(Error('offline'),{status:503});};
  const {record}=records.write(write);
  assert.equal(status().execution,'idle');
  await lane.tick();
  assert.equal(runs,0);
  issue({write:undefined,id:record.id,version:record.version});
  await lane.tick();
  assert.equal(status().execution,'offline');
  await lane.tick();
  assert.equal(runs,1);
  assert.equal(status().delivery,'');
  issue({write:{...write,requestId:'employee-auto-request-02'}});
  lane.stop();
  await lane.tick();
  assert.equal(runs,1);
  assert.equal(records.all().filter(r=>lane.state(r)==='interrupted').length,1);
});
test('排队时改派或执行时撤销，旧版本不回写成果',async t=>{
  const {issue,lane,models,records,status}=uiOrder(t);
  const {record:r}=issue();
  let finish;
  models.assistEmployee=async()=>new Promise(resolve=>{finish=resolve;});
  const job=lane.tick();
  records.write({requestId:'employee-order-cancel-02',id:r.id,expectedVersion:r.version,expectedRevision:r.revision,action:'cancel',note:'任务取消'});
  finish({result:'失效草稿'});
  await job;
  assert.equal(status().phase,'cancelled');
  assert.equal(status().delivery,'');
});
if(staging)test('OrbStack 实例 · 界面派工 → 后台执行 → 任务内直接读取待审阅成果',async t=>{
  const {issue,lane,status,calls}=uiOrder(t,'hermes',JSON.parse(readFileSync(staging,'utf8')));
  issue();
  await lane.tick();
  assert.equal(status().phase,'submitted');
  assert.equal(status().delivery,'售前助理 · 模拟成果\n待核实测试数据。');
  assert.equal(calls.length,1);
});
test('单次派工按序执行，关闭微信授权不撤销已确认的界面单，失去首选资格不发送',async t=>{
  const {lane,issue,write,models,shared,records}=uiOrder(t);
  const first=issue().record;
  const second=issue({write:{...write,requestId:'employee-other-02',title:'另一事项'}}).record;
  const titles=[];
  models.assistEmployee=async(a,b,input)=>{titles.push(input.title);return {result:'合成成果'};};
  lane.configure({enabled:false});
  models.busy=()=>true;
  await lane.tick();
  assert.deepEqual(titles,[]);
  assert.equal(lane.state(first),'queued');
  models.busy=()=>false;
  await lane.tick();
  assert.deepEqual(titles,[first.title]);
  assert.equal(records.get(first.id).phase,'submitted');
  assert.equal(lane.state(second),'queued');
  shared.cloud.employeeActive=()=>false;
  await lane.tick();
  shared.cloud.employeeActive=()=>true;
  await lane.tick();
  assert.deepEqual(titles,[first.title]);
  assert.equal(lane.state(second),'interrupted');
  assert.equal(records.get(second.id).phase,'offered');
});

function change(r,action){
  return {id:r.id,expectedRevision:r.revision,expectedVersion:r.version,action,requestId:'order-'+action+'-'+r.version};
}
test('任务删除后可单独查看原项目成果，协作单删除与恢复均不改变原任务',async t=>{
  const {shared,f,models,lane,records,issue,write,status}=uiOrder(t);
  const {record:r}=issue();
  models.assistEmployee=async()=>({result:'原始交付成果'});
  await lane.tick();
  const order=records.get(r.id),task=shared.tasks.get(write.taskId);
  const hidden={scope:'task',projectId:write.projectId,taskId:task.id,deleted:true};
  assert.deepEqual(f.overview(hidden).assignments,[]);
  const board=f.overview({scope:'board'}).assignments.find(row=>row.id===order.id);
  assert.equal(board.hasDelivery,true);
  assert.ok(!('delivery' in board));
  shared.tasks.transition(task.id,'delete',{expectedRevision:task.revision});
  const removed=shared.tasks.get(task.id);
  assert.equal(status(),undefined);
  assert.equal(records.view(order).deletedTaskNumber,task.number);
  assert.equal(f.overview(hidden).assignments[0].delivery,'原始交付成果');
  assert.deepEqual(f.overview({...hidden,projectId:'other'}).assignments,[]);
  const del=change(order,'delete');
  assert.throws(()=>records.write(change(r,'delete')),/变化/);
  assert.throws(()=>records.write(del,{agent:true}),/只能提交/);
  const trash=records.write(del).record;
  assert.equal(trash.trashed,true);
  assert.equal(trash.delivery,undefined);
  assert.equal(records.write(del).replayed,true);
  assert.throws(()=>records.history({id:r.id}),/先恢复/);
  assert.throws(()=>records.write(change(trash,'restore')),/归档/);
  assert.deepEqual(f.overview(hidden).assignments,[]);
  assert.deepEqual(shared.tasks.get(task.id),removed);
  const restored=records.write(change(trash,'undelete')).record;
  assert.equal(restored.delivery,order.delivery);
  assert.equal(restored.deliveryVersion,order.deliveryVersion);
  assert.equal(restored.archived,false);
  assert.equal(f.overview(hidden).assignments[0].delivery,order.delivery);
  assert.deepEqual(shared.tasks.get(task.id),removed);
  assert.equal(lane.busy(),false);
});

test('删除可中止排队和在途派工，恢复不触发重跑，迟到回执不能覆盖',async t=>{
  for(const running of [false,true]){
    const {models,issue,lane,records,status}=uiOrder(t);
    const {record:r}=issue();
    let finish,calls=0;
    models.assistEmployee=async()=>{calls++;return new Promise(resolve=>{finish=resolve;});};
    const job=running&&lane.tick();
    const trash=records.write(change(r,'delete')).record;
    lane.cancel(r.id,r.version);
    assert.equal(status(),undefined);
    records.write(change(trash,'undelete'));
    if(running){finish({result:'过期结果'});await job;}
    await lane.tick();
    assert.equal(calls,running?1:0);
    assert.equal(status().execution,'idle');
    assert.equal(status().delivery,'');
    assert.equal(lane.busy(),false);
  }
});

test('已归档的协作单删除后仍恢复至归档，原任务、成果版本和历史不变',async t=>{
  const {shared,f,models,lane,records,issue,write,status}=uiOrder(t);
  const {record:r}=issue();
  models.assistEmployee=async()=>({result:'归档前的成果'});
  await lane.tick();
  const task=shared.tasks.get(write.taskId),order=records.get(r.id);
  const archived=records.write(change(order,'archive')).record;
  const trash=records.write(change(archived,'delete')).record;
  assert.equal(status(),undefined);
  assert.equal(f.overview({scope:'board'}).assignments.length,0);
  const view=shared.sales.workspace({projectId:write.projectId}).items.find(row=>row.id===r.id);
  assert.equal(view.trashed,true);
  assert.equal(view.attention,'');
  assert.ok(!JSON.stringify(view).includes('归档前的成果'));
  const restored=records.write(change(trash,'undelete')).record;
  assert.equal(restored.archived,true);
  assert.equal(status(),undefined);
  const active=records.write(change(restored,'restore')).record;
  assert.equal(status().delivery,'归档前的成果');
  assert.equal(active.deliveryVersion,1);
  const events=records.history({id:r.id}).items;
  assert.ok(events.some(e=>e.deliveryVersion===1&&e.note===active.delivery));
  assert.deepEqual(events.slice(1,3).map(e=>e.action),['恢复协作单','删除协作单']);
  assert.deepEqual(shared.tasks.get(task.id),task);
  assert.equal(lane.busy(),false);
});

test('永久删除仅限已删除的当前版本，移除全部交付记录，保留任务且禁止原请求重放',async t=>{
  const {db,shared,models,lane,records,issue,write,status}=uiOrder(t);
  const {record:r}=issue();
  models.assistEmployee=async()=>({result:'需要删除的交付内容'});
  await lane.tick();
  const task=shared.tasks.get(write.taskId),order=records.get(r.id);
  const args=item=>({id:item.id,expectedVersion:item.version,expectedRevision:item.revision,confirmed:true});
  assert.throws(()=>records.purge(args(order)),/只能永久删除/);
  const deleted=records.write(change(order,'delete')).record;
  assert.throws(()=>records.purge({...args(deleted),confirmed:false}),/确认/);
  assert.throws(()=>records.purge(args(order)),/变化/);
  const restored=records.write(change(deleted,'undelete')).record;
  assert.throws(()=>records.purge(args(deleted)),/只能永久删除/);
  const trash=records.write(change(restored,'delete')).record;
  assert.deepEqual(records.purge(args(trash)),{id:r.id});
  assert.equal(status(),undefined);
  assert.ok(!records.all(write.projectId).some(item=>item.id===r.id));
  assert.throws(()=>records.get(r.id),/不存在/);
  assert.throws(()=>records.history({id:r.id}),/不存在/);
  assert.throws(()=>records.write(change(trash,'undelete')),/不存在/);
  assert.throws(()=>records.write(write),/已有/);
  assert.deepEqual(shared.tasks.get(task.id),task);
  const rows=db.prepare("SELECT detail_json FROM audit_logs WHERE entity_type='sales' AND entity_id=?").all(r.id);
  assert.deepEqual(rows.map(row=>JSON.parse(row.detail_json)),[{id:r.id,purged:true}]);
});

test('备用设备可仅退回保存要求，首选设备同步后显式重做一次',async t=>{
  const {shared,models,lane,records,issue,status,target,f}=uiOrder(t);
  const {record:r}=issue();
  let calls=0;
  models.assistEmployee=async()=>({result:'交付内容'+(++calls)});
  await lane.tick();
  shared.cloud.employeeActive=()=>false;
  shared.cloud.employeeBlockReason=()=>'这是备用 Mac';
  assert.equal(f.options().runBlockedReason,'这是备用 Mac');
  const returned=records.write({...change(records.get(r.id),'return'),note:'补充实际操作步骤'}).record;
  assert.equal(returned.phase,'rework');
  assert.equal(returned.review,'补充实际操作步骤');
  assert.equal(returned.delivery,'交付内容1');
  assert.equal(status().execution,'remote');
  const request={id:r.id,version:returned.version,confirmed:true,target};
  assert.throws(()=>f.delegate(request,65432));
  shared.cloud.employeeActive=()=>true;
  await lane.tick();
  assert.equal(calls,1);
  assert.equal(status().execution,'idle');
  f.delegate(request,65432);
  await lane.tick();
  assert.equal(calls,2);
  assert.equal(status().delivery,'交付内容2');
});

function runnerFixture(t,engine,runner){
  const env=fixture(t,null,runner),{models,f,projectId}=env;
  const model=models.employeeChoices().find(m=>m.label===(runner.choice||'测试 · employee-test'));
  assert.ok(model,'指定模型不可用');
  const roleId='follow',roleName='售前助理';
  const target=models.reportTarget('employee',model.key).target;
  f.route({roleId,expectedVersion:'',channelId:engine,modelKey:model.key});
  const r=f.options().roles.find(x=>x.id===roleId);
  f.dispatch({enabled:true,confirmed:true,duration:'session',roleId,roleName,routeVersion:r.routeVersion,
    channelId:engine,projectId,projectName:'联调项目',target,instruction:r.instruction});
  return {...env,target};
}
const message='@售前助理 联调项目 明天下午四点写一份新员工签到说明';
const evidence='星河试点，签到地点是 2 楼前台，出示工牌。';
const fileText=(name,text)=>({name,data:Buffer.from(text).toString('base64')});
for(const engine of runnerNames.keys()){
  if(process.env.NIUMA_TEST_RUNNERS)test(engine+' · 隔离容器读取资料、回传文件，消息重投只执行一次',async t=>{
    const runtime=loadRunners(process.env.NIUMA_TEST_RUNNERS);
    assert.ok(runtime);
    let turns=0;
    const {send,lane,records,f}=runnerFixture(t,engine,{
      runnerImage:runtime.image,
      assistRunner:(mode,to,port,job,signal,key,check)=>runtime.execute(mode,job,signal,async({messages,tools},stop)=>{
        await check(stop);
        if(++turns===1){
          const tool=tools.find(t=>['terminal','bash'].includes(t.function.name));
          assert.ok(tool);
          const command='cat /tmp/work/sources.txt | tee /tmp/work/output/checkin.txt';
          return {role:'assistant',content:'',tool_calls:[{id:'call_read',type:'function',
            function:{name:tool.function.name,arguments:JSON.stringify({command})}}]};
        }
        assert.ok(messages.some(m=>m.role==='tool'&&JSON.stringify(m.content).includes(evidence)));
        return {role:'assistant',content:'已核对签到资料'};
      })
    });
    for(const id of ['a','a','b'])await send(message+'，资料：'+evidence,id);
    await lane.tick();await lane.tick();
    assert.equal(records.all().length,1);
    const [order]=records.all();
    assert.equal(order.phase,'submitted',lane.view().status);
    assert.equal(turns,2);
    assert.equal(order.deliveryVersion,1);
    const file=f.file({id:order.id,version:1,digest:order.files[0].digest});
    assert.deepEqual(JSON.parse(Buffer.from(file.data,'base64')).摘录,[evidence]);
  });

  test(engine+' · 点名原文、去重、回传、分版取件及删除',async t=>{
    const calls=[];
    const {send,lane,records,f,projectId,target}=runnerFixture(t,engine,{
      runnerImage:mock.image,assistRunner:async (mode,to,port,job,signal,key,check)=>{
        assert.equal(mode,engine);await check(signal);
        calls.push(job);
        return {result:'签到说明',run:{engine,turns:2,toolCalls:1,elapsedMs:10},
          files:verifyFiles([fileText('签到说明.md',String(calls.length))])};
      }});
    for(const [i,bad] of ['','先别做','等我确认再做','other-project-secret','发送给客户','x'.repeat(701)].entries())
      assert.equal((await send(message+'，资料：'+bad,'held-'+i)).state,'review');
    for(const id of ['a','a','b'])await send(message+'，资料：'+evidence,id);
    assert.equal(records.all().length,1);
    await lane.tick();await lane.tick();
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0].quotes,[evidence]);
    assert.doesNotMatch(calls[0].title,/资料|工牌/);
    const [order]=records.all(projectId);
    assert.equal(order.phase,'submitted',lane.view().status);
    const {id,taskId}=order;
    const download={id,version:1,digest:order.files[0].digest};
    const [result]=f.overview({scope:'task',taskId,projectId}).assignments;
    assert.equal(result.run.engine,engine);
    assert.deepEqual(result.files,order.files);
    assert.equal(result.files[0].data,undefined);
    assert.equal(f.file(download).data,'MQ==');
    assert.throws(()=>f.file({...download,version:2}));
    assert.throws(()=>f.file({...download,digest:'0'.repeat(64)}));
    const update=(r,action)=>({id,action,expectedRevision:r.revision,expectedVersion:r.version,requestId:'employee-'+action+'-v01'});
    f.delegate({write:{...update(order,'return'),note:'写明地点'},target,confirmed:true},65432);
    await lane.tick();
    const v2=records.get(id);
    assert.equal(v2.deliveryVersion,2);
    assert.equal(calls[1].feedback,'写明地点');
    assert.equal(calls[1].priorFiles[0].data,'MQ==');
    assert.equal(f.file(download).data,'MQ==');
    assert.equal(f.file({id,version:2,digest:v2.files[0].digest}).data,'Mg==');
    const hist=records.history({id}).items.filter(r=>r.files);
    assert.equal(hist.length,2);assert.ok(hist.every(h=>!h.files[0].data));
    const trashed=records.write(update(v2,'delete')).record;
    assert.throws(()=>f.file(download));
    records.purge({id,expectedRevision:trashed.revision,expectedVersion:trashed.version,confirmed:true});
    assert.throws(()=>f.file(download));
  });
  test(engine+' · 每轮重新校验主设备，失去资格不继续执行、不登记',async t=>{
    let attempts=0;
    const env=runnerFixture(t,engine,{runnerImage:mock.image,assistRunner:async (mode,to,port,job,signal,key,check)=>{
      await check(signal);attempts++;
      env.shared.cloud.employeeActive=()=>false;
      await check(signal);attempts++;
    }});
    await env.send(message,'one');
    await env.lane.tick();await env.lane.tick();
    assert.equal(attempts,1);
    assert.equal(env.records.all()[0].phase,'offered');
  });
  // Explicit, opt-in only. Use a synthetic sender and a throwaway business database.
  if(process.env.NIUMA_RUNNER_TRIAL&&process.env.MODEL_WORKSPACE&&process.env.COMPARE_MODEL)
    test(engine+' · 隔离微信入站与实际岗位模型生成文件',async t=>{
      const live=createWorkbenchModelSettings(process.env.MODEL_WORKSPACE,{runnerDirectory:process.env.NIUMA_RUNNER_TRIAL});
      assert.ok(live.assistRunner);
      let count=0;
      const {send,f,records,lane,projectId}=runnerFixture(t,engine,{choice:process.env.COMPARE_MODEL,
        runnerImage:live.runnerImage,employeeChoices:live.employeeChoices,reportTarget:live.reportTarget,
        assistRunner:(...args)=>{count++;return live.assistRunner(...args).catch(e=>{t.diagnostic(e.stack);throw e;});}});
      const text=message+'，然后导出 Word，资料：'+evidence;
      for(const id of ['a','a','b'])await send(text,id);
      await lane.tick();await lane.tick();
      assert.equal(count,1);
      assert.equal(records.all().length,1);
      const [r]=records.all();
      assert.equal(r.phase,'submitted',lane.view().status);
      const [task]=f.overview({scope:'task',taskId:r.taskId,projectId}).assignments;
      const file=task.files.find(x=>x.name.toLowerCase().endsWith('.docx'));
      const saved=f.file({id:r.id,version:task.version,digest:file.digest});
      assert.equal(saved.size,file.size);
      writeFileSync(join(process.env.NIUMA_RUNNER_TRIAL,engine+'-checkin.docx'),Buffer.from(saved.data,'base64'),{flag:'wx',mode:0o600});
      t.diagnostic(JSON.stringify({orders:records.all().length,count,phase:r.phase,run:r.run,file}));
      f.delegate({confirmed:true,target:live.reportTarget('employee',r.data.modelKey).target,write:{id:r.id,
        expectedRevision:r.revision,expectedVersion:r.version,requestId:'rework-offline-trial',
        action:'return',note:'读取原 Word，文末加一个小节“到场核对”，列出地点和需出示的物品，再交回完整 Word。'}},65432);
      await lane.tick();
      const next=records.get(r.id);
      assert.equal(next.deliveryVersion,2);
      assert.equal(count,2);
      const revised=f.file({id:r.id,version:2,digest:next.files.find(x=>x.name.endsWith('.docx')).digest});
      assert.notEqual(revised.digest,file.digest);
      assert.equal(f.file({id:r.id,version:1,digest:file.digest}).digest,file.digest);
      writeFileSync(join(process.env.NIUMA_RUNNER_TRIAL,engine+'-revised.docx'),Buffer.from(revised.data,'base64'),{flag:'wx',mode:0o600});
      t.diagnostic(JSON.stringify({rework:next.deliveryVersion,run:next.run,digest:revised.digest}));
    });
}
test('不接受文件越界、空文件、伪装文档或漏交指定格式',()=>{
  for(const file of [fileText('../x.md','x'),fileText('x.md',''),fileText('x.docx','x'),fileText('x.xlsm','x'),fileText('x.md','x'.repeat(1048577))])
    assert.throws(()=>verifyFiles([file]));
  assert.throws(()=>verifyFiles([],'请导出 Word 和 Excel'));
  assert.throws(()=>verifyFiles([fileText('a.md','x'),fileText('A.md','y')]));
});
test('文件校验或执行额度失败显示具体原因，不自动重试',async t=>{
  for(const [code,state] of [['RUN_BUDGET','limit'],['INVALID_DELIVERY','invalidFiles']]){
    let calls=0;
    const {send,records,lane}=runnerFixture(t,'dsh',{runnerImage:mock.image,
      assistRunner:async()=>{calls++;throw Object.assign(Error('fixture'),{status:502,code});}});
    await send(message,'delivery');
    await lane.tick();await lane.tick();
    const [r]=records.all();
    assert.equal(calls,1);
    assert.equal(lane.state(r),state);
    assert.equal(r.delivery,undefined);
  }
});
