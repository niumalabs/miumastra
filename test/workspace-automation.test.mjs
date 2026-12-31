import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../database/sqlite.mjs';
import {createWorkspaceServices} from '../database/workspace-services.mjs';
import {createWorkspaceRunner,scheduledLane} from '../database/workspace-runner.mjs';
import {createWorkspaceAi} from '../database/workspace-ai.mjs';
import {createWorkbenchReportAutomation} from '../database/workbench-report-automation.mjs';
import {createWorkbenchModelSettings} from '../database/workbench-model-settings.mjs';
import {createTrustedChannelIntake} from '../database/trusted-channel-intake.mjs';
import {createReportDeliverySettings} from '../database/report-delivery-settings.mjs';
import {exportWorkspaceBackup,restoreWorkspaceBackup} from '../database/workbench-json-backup.mjs';
import {recordModelRun,recentModelRuns} from '../database/model-runs.mjs';

function setup(t){
  const workspace=mkdtempSync(join(tmpdir(),'niuma-e2e-'));
  mkdirSync(join(workspace,'blobs'),{mode:0o700});
  const db=openDatabase(join(workspace,'test.sqlite'));
  const date='2026-12-20';
  let now=Date.parse(date+'T21:50:00+08:00');
  const clock=()=>now;
  const calls=[];
  const {tasks,board,catalog,reports}=createWorkspaceServices({db,clock});
  const models=createWorkbenchModelSettings(workspace,{clock,record:e=>recordModelRun(db,e),
    fetcher:async(url,options)=>{
      const body=JSON.parse(options.body),system=body.messages[0].content;
      const input=JSON.parse(body.messages.at(-1).content);
      calls.push(input);
      const output=input.sources&&input.mode?[{ref:'1',evidence:'演示',text:'准备演示'}]:input.lists?{listId:'client',confidence:'high',evidence:JSON.stringify(input).includes('示例能源集团')?'示例能源集团':'示例公司总部'}:
        system.includes('共同原文')?{assignments:[{taskId:input.tasks[0].id,projectId:input.projects[0].id,
        confidence:'high',evidence:'专用迁移交付材料'}]}:
        system.includes('待办提取器')?{intent:'task',confidence:'high',action:input.text.endsWith('交流样例平台')?'交流样例平台':input.text,timeEvidence:'下午4点'}:
        {sections:[{name:'产品方案建设',items:[{project:'示例航空',summary:'准备架构设计资料。'}]}]};
      return Response.json({usage:{prompt_tokens:39,completion_tokens:18},choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
    }});
  const config={providers:[{id:'mock',name:'模拟',format:'openai',baseUrl:'https://synthetic.invalid/v1',
    apiKey:'only-for-tests',noKey:false,models:['private-deployment']}],defaultRoute:{providerId:'mock',model:'private-deployment'},routes:{}};
  models.save(config);
  const make=()=>createWorkspaceAi(db,{workspace,clock,board,models});
  const ai=make();
  const authorize=kind=>ai.change({...ai.view().find(r=>r.kind===kind),confirmed:true,enabled:true});
  t.after(async()=>{await ai.stop();if(db.isOpen)db.close();rmSync(workspace,{recursive:true,force:true});});
  return {workspace,db,date,clock,tasks,board,catalog,reports,models,ai,config,make,authorize,calls,
    advance(){now=Date.parse(date+'T22:00:00+08:00');}};
}

test('独立本机服务无浏览器：受信消息、项目任务、日报生成、模拟本人推送、重启防重和恢复',async t=>{
  const f=setup(t);
  const {db,clock,workspace,ai,reports,models,date}=f;
  const project=f.catalog.createProject({name:'示例航空',aliases:['示航']});
  const receive=createTrustedChannelIntake({binding:{channel:'weixin',account:'owner',bot:'bot'},enabledFrom:clock()-1,clock,receive:ai.receive});
  const event={message_id:'one',from_user_id:'owner',to_user_id:'bot',message_type:1,create_time_ms:clock(),
    item_list:[{type:1,text_item:{text:'示航：准备架构设计资料'}}]};
  await Promise.all([receive(event),receive(event)]);
  assert.equal(f.tasks.list().length,1);
  assert.equal(f.tasks.list()[0].projectId,project.id);
  const settings=createReportDeliverySettings(db,{clock});
  const {revision,...values}=settings.read();
  settings.save({...values,expectedRevision:revision,daily:true});
  const sends=[];
  function runtime(){
    const app=createWorkbenchReportAutomation(db,{workspace,clock,reports,settings,models,
      wechat:{deliveryBinding:()=>({ref:'d'.repeat(64),ready:true})},
      async send(event){sends.push(event);return {outcome:'sent',receipt:'mock'};}});
    const runner=createWorkspaceRunner({reports:app},{clock});
    runner.start();
    return {app,runner};
  }
  const first=runtime();
  first.app.authorize({signature:first.app.describe().signature,confirmed:true});
  f.advance();
  const busy=models.busy;
  models.busy=()=>true;
  await first.runner.tick();
  assert.equal(f.calls.length,0);
  models.busy=busy;
  await Promise.all([first.runner.tick(),first.runner.tick()]);
  await first.runner.stop();
  const second=runtime();await second.runner.tick();await second.runner.stop();
  assert.equal(sends.length,1);
  assert.match(sends[0].text,/示例航空/);
  assert.equal(f.calls.length,1);
  assert.match(JSON.stringify(f.calls),/示例航空/);
  const log=recentModelRuns(db,clock());
  assert.equal(log[0].inputTokens,39);
  assert.equal(log[0].outputTokens,18);
  assert.doesNotMatch(JSON.stringify(log),/only-for-tests|private-deployment|示例航空/);
  const backup=exportWorkspaceBackup(db,workspace);
  assert.doesNotMatch(JSON.stringify(backup),/only-for-tests|private-deployment/);
  const restore=join(workspace,'restored');
  mkdirSync(restore,{mode:0o700});
  mkdirSync(join(restore,'blobs'),{mode:0o700});
  const copy=openDatabase(':memory:');
  try{
    restoreWorkspaceBackup(copy,restore,backup);
    assert.equal(copy.prepare('SELECT count(*) n FROM tasks').get().n,1);
    assert.equal(copy.prepare('SELECT state FROM notifications').get().state,'sent');
  }finally{copy.close();}
});

test('补判授权仅处理新消息，重复输入不重发，授权撤销后停止',async t=>{
  const f=setup(t);
  const event={kind:'weixin',scope:'verified-provider:test',body:'示航迁移材料需要过一遍',id:'one'};
  await f.ai.receive(event);
  assert.equal(f.calls.length,0);
  f.authorize('im');
  await f.ai.receive(event);
  assert.equal(f.calls.length,0);
  const second={...event,id:'two'};
  await Promise.all([f.ai.receive(second),f.ai.receive(second)]);
  assert.equal(f.calls.length,1);
  assert.equal(f.tasks.list().length,1);
  f.ai.change({kind:'im',enabled:false,confirmed:true});
  await f.ai.receive({...event,id:'three'});
  assert.equal(f.calls.length,1);
});

test('归类授权仅对授权后新建的任务生效，重启接续、保留人工留空、支持撤销',async t=>{
  const f=setup(t);
  const project=f.catalog.createProject({name:'示例航空',summary:'专用迁移交付材料'});
  const title='整理专用迁移交付材料';
  const old=f.tasks.create({title});
  f.authorize('project');
  const manual=f.tasks.create({title,manualProjectChoice:true});
  const fresh=f.tasks.create({title});
  await f.ai.stop();
  const next=f.make();
  await next.tick();await next.tick();
  assert.equal(f.tasks.get(old.id).projectId,null);
  assert.equal(f.tasks.get(manual.id).projectId,null);
  assert.equal(f.tasks.get(fresh.id).projectId,project.id);
  assert.equal(f.calls.length,1);
  const [entry]=f.board.recentAssignments();
  assert.equal(f.board.undoAssignment(entry.batchId).undone,1);
  assert.equal(f.tasks.get(fresh.id).projectId,null);
  await next.stop();
});

test('运行器隔离慢作业，停止等待完成，重复启动与并发检查均不重入',async()=>{
  let release,count=0,quick=0;
  const runner=createWorkspaceRunner({slow:{tick(){count++;return new Promise(r=>{release=r;});}},
    fast:{tick(){quick++;}},broken:{tick(){throw Error('private');}}});
  runner.start();runner.start();
  const first=runner.tick();
  await new Promise(r=>setImmediate(r));
  const second=runner.tick();
  await new Promise(r=>setImmediate(r));
  assert.deepEqual([count,quick],[1,2]);
  assert.deepEqual(runner.health().map(r=>r.name),['broken']);
  const idle=runner.stop();release();
  await Promise.all([first,second,idle]);
  await runner.tick();assert.equal(quick,2);
});

test('模型明细上限、按日归档和清理均不保留业务内容',t=>{
  const {db,clock}=setup(t);
  function add(day){
    recordModelRun(db,{feature:'im',model:'secret',state:'ok',startedAt:clock()+day*86400000,elapsedMs:10,text:'private'});
  }
  for(let i=0;i<502;i++)add(0);
  const daily=()=>db.prepare("SELECT detail_json FROM audit_logs WHERE operation='ai_daily'").all();
  assert.equal(db.prepare('SELECT count(*) n FROM ai_runs').get().n,500);
  assert.deepEqual(JSON.parse(daily()[0].detail_json),{total:2,successes:2});
  add(31);
  assert.deepEqual(JSON.parse(daily()[0].detail_json),{total:502,successes:502});
  assert.doesNotMatch(JSON.stringify(recentModelRuns(db,clock())),/secret|private/);
  add(122);
  assert.equal(daily().length,0);
});

test('撤销消息授权会中止所有正在等待的请求',async t=>{
  const f=setup(t);
  const signals=[];
  f.models.assistMessage=(_target,_port,_input,signal)=>new Promise(resolve=>{
    signals.push(signal);
    signal.addEventListener('abort',()=>resolve(null),{once:true});
  });
  f.authorize('im');
  const work=['one','two'].map(id=>f.ai.receive({kind:'weixin',scope:'verified-provider:test',id,body:'示航迁移材料需要过一遍'}));
  await new Promise(r=>setImmediate(r));
  f.ai.change({kind:'im',enabled:false,confirmed:true});
  assert.equal(signals.length,2);
  assert.ok(signals.every(s=>s.aborted));
  await Promise.all(work);
  assert.equal(f.tasks.list().length,0);
});

test('模型占用时不发送，重开 SQLite 和模型配置后仅补判一次',async t=>{
  const f=setup(t);
  f.authorize('im');
  f.models.busy=()=>true;
  const body='示航迁移材料需要过一遍';
  await f.ai.receive({id:'paused',scope:'verified-provider:test',kind:'weixin',body});
  assert.equal(f.calls.length,0);
  assert.equal(f.db.prepare("SELECT state FROM automation_jobs WHERE kind='im-assist'").get().state,'queued');
  await f.ai.stop();
  f.db.close();
  f.advance();
  const {workspace,clock}=f;
  const db=openDatabase(join(workspace,'test.sqlite'));
  const {board,tasks}=createWorkspaceServices({db,clock});
  let calls=0;
  const models=createWorkbenchModelSettings(workspace,{clock,fetcher:async()=>{
    calls++;
    const content=JSON.stringify({intent:'task',confidence:'high',action:body});
    return Response.json({choices:[{finish_reason:'stop',message:{content}}]});
  }});
  const ai=createWorkspaceAi(db,{workspace,clock,board,models});
  try{
    await ai.tick();await ai.tick();
    assert.equal(calls,1);
    assert.equal(tasks.list().length,1);
  }finally{await ai.stop();db.close();}
});

test('消息排队后立即撤权再授权，不向新授权发送旧消息',async t=>{
  const f=setup(t);
  f.authorize('im');
  const event={kind:'weixin',scope:'verified-provider:test',body:'示航迁移材料需要过一遍',id:'revoked'};
  const pending=f.ai.receive(event);
  f.ai.change({kind:'im',enabled:false,confirmed:true});
  f.authorize('im');
  await pending;
  await f.ai.receive(event);
  assert.equal(f.calls.length,0);
  assert.equal(f.tasks.list().length,0);
  await f.ai.receive({...event,id:'after'});
  assert.equal(f.calls.length,1);
});

test('新任务归类区分模型失败、依据不足和人工更新，避免记录虚假成功',async t=>{
  const f=setup(t);
  f.catalog.createProject({name:'示例航空',summary:'专用迁移交付材料'});
  f.authorize('project');
  for(const [code,assist] of [
    ['MODEL_UNAVAILABLE',async()=>{throw Error('private');}],
    ['MODEL_UNAVAILABLE',async()=>({})],
    ['EVIDENCE_INSUFFICIENT',async()=>({assignments:[]})],
    ['SOURCE_CHANGED',async task=>{
      f.tasks.update(task.id,{title:'已手动修改'},{expectedRevision:task.revision});
      return {assignments:[]};
    }]
  ]){
    const task=f.tasks.create({title:'整理专用迁移交付材料'});
    f.models.assistProject=()=>assist(task);
    await f.ai.tick();
    const job=f.db.prepare("SELECT state,last_error_code code FROM automation_jobs WHERE kind='project-assist' ORDER BY rowid DESC LIMIT 1").get();
    assert.equal(job.code,code);
    assert.equal(job.state,code==='MODEL_UNAVAILABLE'?'failed':'cancelled');
    assert.equal(f.tasks.get(task.id).projectId,null);
  }
});

test('AI 直接分类跳过关键词，按描述独立选清单，可撤回并尊重手动留空',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  f.catalog.createList({id:'test',name:'POC 与测试'});
  f.authorize('smart');
  const title='交流测试环境',notes='示例公司总部 今天下午4点交流测试环境';
  const create=(extra={})=>f.tasks.create({title,notes,...f.catalog.matchAssignment({title,notes,...extra})});
  const task=create();
  assert.equal(task.listId,null);
  await f.ai.tick();
  assert.equal(f.calls[0].notes,notes);
  assert.equal(f.tasks.get(task.id).listId,'client');
  assert.equal(f.tasks.get(task.id).projectId,null);
  f.board.undoAssignment(f.board.recentAssignments()[0].batchId);
  assert.equal(f.tasks.get(task.id).listId,null);
  const manual=create({listId:null,projectId:null});
  await f.ai.tick();
  assert.equal(f.calls.length,1);
  assert.equal(f.tasks.get(manual.id).listId,null);
  f.ai.change({kind:'smart',enabled:false,confirmed:true});
  assert.equal(create().listId,'test');
});

test('微信提取短标题后，按完整原文分类，保留时间，无对应项目也可分清单',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  f.authorize('im');
  f.authorize('smart');
  const body='示例公司总部 今天下午4点交流样例平台';
  await f.ai.receive({kind:'weixin',scope:'verified-provider:test',id:'short',body});
  await f.ai.tick();
  const [task]=f.tasks.list();
  assert.equal(task.title,'交流样例平台');
  assert.equal(task.dueTime,'16:00');
  assert.equal(f.calls.at(-1).notes,body);
  assert.equal(task.listId,'client');
  assert.equal(task.projectId,null);
});

test('直接分类拒绝凭空归属、撤权结果及异步期间的人工改动',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  const task=f.tasks.create({title:'样例沟通'});
  const valid={listId:'client',confidence:'high',evidence:task.title};
  for(const bad of [{confidence:'low'},{evidence:'无关内容'},{listId:'unknown'}]){
    assert.equal(await f.board.directAssignment(task.id,'pl',async()=>({...valid,...bad}),()=>true),false);
  }
  let enabled=true;
  assert.equal(await f.board.directAssignment(task.id,'pl',async()=>{enabled=false;return valid},()=>enabled),false);
  assert.equal(await f.board.directAssignment(task.id,'pl',async()=>{
    f.tasks.update(task.id,{title:'新标题'},{expectedRevision:1});
    return valid;
  },()=>true),false);
  assert.equal(f.tasks.get(task.id).listId,null);
});

test('启用直接分类后重发同一微信，补分原任务且不重复分类',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  f.authorize('im');
  f.authorize('project');
  const body='示例公司总部 今天下午4点交流样例平台';
  const send=id=>f.ai.receive({kind:'weixin',scope:'verified-provider:test',id,body});
  await send('before');
  await f.ai.tick();
  const [original]=f.tasks.list();
  assert.equal(original.listId,null);
  f.authorize('smart');
  await send('again');
  await send('again2');
  await f.ai.tick();
  await f.ai.tick();
  const [saved]=f.tasks.list();
  assert.equal(f.tasks.list().length,1);
  assert.equal(saved.id,original.id);
  assert.equal(saved.listId,'client');
  assert.equal(saved.dueTime,'16:00');
  assert.equal(f.calls.filter(c=>c.lists).length,1);
});

test('重发不覆盖人工编辑，也不把旧任务描述发送给新授权模型',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  f.authorize('im');
  const event={kind:'weixin',scope:'verified-provider:test',body:'示例公司总部 今天下午4点交流样例平台'};
  await f.ai.receive({...event,id:'before'});
  const [task]=f.tasks.list();
  f.tasks.update(task.id,{priority:'high'},{expectedRevision:task.revision,actor:'web'});
  f.authorize('smart');
  await f.ai.receive({...event,id:'again'});
  await f.ai.tick();
  assert.equal(f.tasks.get(task.id).listId,null);
  assert.equal(f.calls.filter(c=>c.lists).length,0);
});

test('直接分类临时失败后复用原任务重试，不覆盖用户后续选择',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  f.authorize('smart');
  const make=()=>f.tasks.create({title:'参与客户会议',...f.catalog.matchAssignment({title:'参与客户会议'})});
  const first=make(),second=make();
  let calls=0;
  f.models.assistAssignment=async()=>{
    if(++calls<=2)throw Error('offline');
    return {listId:'client',confidence:'high',evidence:'客户会议'};
  };
  await f.ai.tick();await f.ai.tick();await f.ai.tick();
  assert.equal(calls,2);
  f.tasks.update(second.id,{title:'已手工修改'},{expectedRevision:1});
  f.advance();await f.ai.tick();await f.ai.tick();
  assert.equal(calls,3);
  assert.equal(f.tasks.get(first.id).listId,'client');
  assert.equal(f.tasks.get(second.id).listId,null);
});

test('reviewed assignments are atomic, teach only with consent and support undo',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  const task=f.tasks.create({title:'示例航空演示'});
  const item={id:task.id,revision:task.revision,listId:'client',newProject:'示例航空'};
  assert.throws(()=>f.board.applyReviewed([item,item],true),/变化/);
  assert.equal(f.tasks.get(task.id).listId,null);
  const {batchId}=f.board.applyReviewed([item],true);
  assert.equal(f.tasks.get(task.id).listId,'client');
  const suggest=()=>f.board.suggestAssignment({title:'示例科技演示',fields:'pl',previewProject:true},async frame=>{
    assert.equal(frame.examples?.length,1);
    return {confidence:'high',newProject:'示例科技',evidence:'示例科技'};
  });
  assert.equal((await suggest()).newProject,'示例科技');
  f.board.forgetExamples();
  await f.board.suggestAssignment({title:'其他',fields:'l'},async frame=>{assert.equal(frame.examples,undefined);return {}});
  assert.equal(f.board.undoAssignment(batchId).undone,1);
  assert.equal(f.tasks.get(task.id).projectId,null);
});

test('brief binds the confirmed model and drops invented and duplicate references',async()=>{
  const {registerTaskRoutes}=await import('../database/workspace-task-routes.mjs');
  const routes=new Map();
  let runs=0;
  const modelSettings={
    reportTarget:()=>({target:'current',host:'example.test',label:'隔离模型'}),
    assistBrief:async(target,port,input)=>{
      runs++;
      assert.deepEqual(input,{facts:[{ref:'1',text:'跟进示例'}]});
      return [{ref:'404',advice:'无依据'},{ref:'1',advice:'重复'},{ref:'1',advice:'核对进展'}];
    }
  };
  registerTaskRoutes(routes,{modelSettings},{},{localRelease:true});
  const send=body=>routes.get('/api/tasks/brief')({req:{method:'POST',headers:{'content-type':'application/json'},
    async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify(body));}},send:(_,value)=>value});
  await assert.rejects(send({target:'old',items:['跟进示例']}),/重新确认/);
  assert.deepEqual(await send({target:'current',items:['跟进示例']}),[{ref:'1',advice:'核对进展'}]);
  assert.equal(runs,1);
});

test('assistant uses the confirmed daily gateway for all modes with a mocked provider',async t=>{
  const {askAssistant}=await import('../database/work-assistant.mjs');
  const {models,calls}=setup(t);
  const {target}=models.reportTarget('daily');
  for(const mode of ['问答','提取任务','会议决策','承诺排查','日报','周报','项目汇报','客户拜访总结']){
    const result=await askAssistant(models,{mode,target,question:'如何准备',items:['演示']},65432,AbortSignal.timeout(5000));
    assert.equal(result[0].evidence,'演示');
    assert.equal(calls.at(-1).mode,mode);
  }
});

test('微信首条 · 跨天唤醒按发送时间计算，中文时刻和地区总部，重投不重复建单',async t=>{
  const f=setup(t);
  f.catalog.createList({id:'client',name:'客户项目'});
  f.authorize('smart');
  const sent=Date.parse('2026-12-19T14:12:00+08:00');
  const receive=createTrustedChannelIntake({binding:{channel:'weixin',account:'owner',bot:'bot'},enabledFrom:sent-1,clock:f.clock,receive:f.ai.receive});
  const text='示例能源集团有限公司西南总部 今天下午四点半交流样例平台';
  const event={message_id:'sleep',from_user_id:'owner',to_user_id:'bot',message_type:1,create_time_ms:sent,item_list:[{type:1,text_item:{text}}]};
  await receive(event);
  await f.ai.tick();
  const first=f.tasks.list()[0];
  assert.equal(first.listId,'client');
  assert.equal(first.title,'示例能源集团有限公司西南总部：交流样例平台');
  assert.ok(!first.projectId);
  await receive(event);
  await f.ai.tick();
  const [task]=f.tasks.list();
  assert.equal(f.tasks.list().length,1);
  assert.equal(task.dueDate,'2026-12-19');
  assert.equal(task.dueTime,'16:30');
  assert.equal(task.listId,'client');
  assert.equal(f.calls.length,1);
  assert.equal(f.db.prepare('SELECT received_at FROM messages').get().received_at,sent);
});
test('微信 · 相同短标题不同客户禁止静默合并，冲突项目不得自动绑定',async t=>{
  const f=setup(t);
  f.authorize('im');
  const send=(id,client)=>f.ai.receive({kind:'weixin',scope:'verified-provider:test',id,body:client+' 今天下午4点交流样例平台'});
  await send('a','示例公司总部');
  assert.equal((await send('b','另家公司总部')).state,'review');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM task_sources').get().n,1);
  const p=f.catalog.createProject({name:'乙方科技'});
  f.catalog.createProject({name:'示例公司总部'});
  const task=f.tasks.list()[0];
  const applied=await f.board.directAssignment(task.id,'p',async()=>({confidence:'high',evidence:'交流样例平台',projectId:p.id}),()=>true);
  assert.equal(applied,false);
  assert.equal(f.tasks.get(task.id).projectId,null);
});
test('微信 · 口语时间、多个时刻、取消、改期和遗漏时刻的模型结果',async()=>{
  const {classifyMessage,verifyAutomaticImSuggestion}=await import('../im-intake.mjs');
  const reference=new Date('2026-12-31T15:59:00Z');
  for(const [text,clock] of [['明天上午十点十五分检查客户方案','10:15'],['明天下午两点半提交标书','14:30'],['明天 上午九点提交标书','09:00']]){
    const parsed=classifyMessage(text,{reference});
    assert.equal(parsed.eligible,true,text);
    assert.equal(parsed.draft.date,'2027-01-01');
    assert.equal(parsed.draft.time,clock);
  }
  const output={intent:'task',confidence:'high',action:'提交标书',timeEvidence:'下午四点'};
  for(const text of ['明天下午四点提交标书，已结束','明天下午四点提交标书取消','明天下午四点提交标书已经完成','明天下午四点提交标书的资料已发送','明天下午四点提交标书或许有变化','明天下午四点改到五点提交标书','明天下午四点或五点提交标书','明天下午四点提交标书吗','不确定明天下午四点提交标书']){
    assert.equal(classifyMessage(text,{reference}).eligible,false,text);
    assert.equal(verifyAutomaticImSuggestion(text,reference,output),null,text);
  }
  for(const [message,time] of [['明早十点钟提交测试报告','10:00'],['今晚8点给王工发方案','20:00'],['明天下午两点十五分跟进客户','14:15'],['明天下午４：３０提交方案','16:30']]){
    const result=classifyMessage(message,{reference});
    assert.equal(result.eligible,true,message);
    assert.equal(result.draft.time,time,message);
  }
  assert.equal(verifyAutomaticImSuggestion('明天下午四点提交标书',reference,{...output,timeEvidence:''}),null);
  assert.equal(verifyAutomaticImSuggestion('明天下午四点提交标书',reference,output).time,'16:00');
});

test('managed and standalone delivery skip overlapping ticks and drain before closing',async()=>{
  for(const managed of [true,false]){
    let calls=0;
    const {promise,resolve}=Promise.withResolvers();
    const lane=scheduledLane(async()=>{calls++;return promise;},()=>resolve('stopped'));
    assert.equal(await lane.tick(),undefined);
    lane.start({managed});
    const first=lane.tick();
    assert.equal(await lane.tick(),undefined);
    await lane.stop();
    assert.equal(await first,'stopped');
    assert.equal(await lane.tick(),undefined);
    assert.equal(calls,1);
  }
});
