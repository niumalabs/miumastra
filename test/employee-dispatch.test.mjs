import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,chmodSync,statSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createEmployeeDispatch} from '../database/employee-dispatch.mjs';
import {createWorkspaceServices} from '../database/workspace-services.mjs';
import {openDatabase} from '../database/sqlite.mjs';
import {createWorkbenchModelSettings} from '../database/workbench-model-settings.mjs';
import {createWorkbenchWeixin} from '../database/workbench-weixin.mjs';
import {createFieldwork} from '../database/fieldwork.mjs';
import {createIntakeAutomation} from '../database/intake-automation.mjs';
import {channelScope,createTrustedChannelIntake} from '../database/trusted-channel-intake.mjs';
import {exportWorkspaceBackup} from '../database/workbench-json-backup.mjs';

function fixture(t,channelId='model',wechatTransport){
  const dir=mkdtempSync(join(tmpdir(),'niuma-dispatch-'));
  const file=join(dir,'employee-dispatch.json'),binding={channel:'weixin',account:'fixture-owner',bot:'fixture-bot'};
  let now=Date.parse('2026-12-29T04:00Z'),db,lane,service,models,receive,projectId,shared,wechat;
  const clock=()=>now,calls=[],device={scope:channelScope(binding),since:now-1000,active:true};
  const config=key=>({providers:[{id:'mock',name:'测试',baseUrl:'https://example.com/v1',apiKey:key,noKey:false,format:'openai',models:['general','special']}],
    defaultRoute:{providerId:'mock',model:'general'},routes:{}});
  function close(){wechat?.stop();lane?.stop();db?.close();}
  t.after(()=>{close();rmSync(dir,{recursive:true,force:true});});
  function boot(){
    close();
    db=openDatabase(join(dir,'test.sqlite'));
    models=createWorkbenchModelSettings(dir,{fetcher:async(url,options)=>{
      calls.push(JSON.parse(options.body).model);
      return Response.json({choices:[{message:{content:JSON.stringify({result:'模拟交回'})},finish_reason:'stop'}]});
    }});
    shared={...createWorkspaceServices({db,clock,workspaceDirectory:dir,frontendDirectory:dir}),clock,workspaceDirectory:dir,
      modelSettings:models,cloud:{employeeActive:()=>device.active},bindingSince:()=>wechatTransport?wechat.dispatchBindingSince():device.since};
    lane=createEmployeeDispatch(db,shared,()=>wechatTransport?wechat.dispatchBinding():device.scope);
    service=createFieldwork(db,{...shared,employeeDispatch:lane},{live:true});
    if(!projectId){
      models.save(config('test-only-credential'));
      projectId=shared.catalog.createProject({name:'样例项目'}).id;
      service.route({roleId:'follow',channelId,expectedVersion:'',modelKey:channelId==='model'?models.employeeChoices()[1].key:''});
    }
    const intake=createIntakeAutomation(db,{clock,dispatch:lane.dispatch});
    if(wechatTransport){
      wechat=createWorkbenchWeixin(db,{workspace:dir,clock,receiver:intake,fetcher:wechatTransport});
      wechat.boot();
    }
    receive=createTrustedChannelIntake({binding,enabledFrom:now-1000,clock,receive:intake.receive});
  }
  boot();
  const setup=(duration,confirmed=true)=>{
    const r=service.options().roles[0];
    return service.dispatch({enabled:true,confirmed,duration,roleId:r.id,roleName:r.name,routeVersion:r.routeVersion,channelId,
      projectId,projectName:'样例项目',target:channelId==='model'?models.reportTarget('employee',r.modelKey).target:undefined,instruction:r.instruction});
  };
  const text=(id,body)=>receive({message_id:id,from_user_id:binding.account,to_user_id:binding.bot,message_type:1,
    create_time_ms:now,item_list:[{type:1,text_item:{text:'@售前助理 样例项目 明天下午四点'+body}}]});
  const send=(id,subject=id)=>text(id,'整理'+subject+'交流提纲');
  return {text,setup,boot,device,calls,file,send,advance:ms=>{now+=ms;},tick:()=>lane.tick(),view:()=>lane.view(),clock,wechat:()=>wechat,
    disable:()=>service.dispatch({enabled:false}),rotate:()=>models.save(config('another-test-key')),
    reroute:()=>service.route({roleId:'follow',channelId:'manual',expectedVersion:service.options().roles[0].routeVersion}),
    backup:()=>JSON.stringify(exportWorkspaceBackup(db,dir)),orders:()=>shared.sales.records.all()};
}

test('点名派工 · 模拟扫码后重启微信接收组件，首条新消息只派一次，关闭后重启不再派工',async t=>{
  const bot='dispatch-bot-'+process.pid,account='fixture-owner';
  let message;
  async function transport(url,{signal}){
    switch(new URL(url).pathname.split('/').at(-1)){
      case 'get_bot_qrcode':return Response.json({qrcode:'fixture-qr',qrcode_img_content:'https://example.invalid/qr'});
      case 'get_qrcode_status':return Response.json({status:'confirmed',bot_token:'mock',ilink_bot_id:bot,ilink_user_id:account});
      case 'getupdates':
        if(message){
          const msg=message;message=null;
          return Response.json({get_updates_buf:msg.message_id,msgs:[msg,msg]});
        }
        return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
      default:throw Error('unexpected request');
    }
  }
  const f=fixture(t,'model',transport);
  const {id}=await f.wechat().begin({handoffConfirmed:true});
  assert.equal((await f.wechat().poll({id})).status,'confirmed');
  f.setup('persistent');
  async function restart(subject){
    f.advance(60000);
    message={message_id:subject,context_token:'fixture-context',message_type:1,from_user_id:account,to_user_id:bot,create_time_ms:f.clock(),
      item_list:[{type:1,text_item:{text:'@售前助理 样例项目 明天下午四点整理'+subject+'交流提纲'}}]};
    f.boot();
    for(let i=0;i<100&&f.wechat().status().outbound!=='ready';i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(f.wechat().status().outbound,'ready');
    assert.equal(message,null);
    await f.tick();
  }
  await restart('第一场');
  assert.equal(f.view().enabled,true);
  assert.equal(f.orders().length,1);
  assert.deepEqual(f.calls,['special']);
  f.disable();
  await restart('第二场');
  assert.equal(f.view().enabled,false);
  assert.equal(f.orders().length,1);
  assert.deepEqual(f.calls,['special']);
});

test('点名派工 · 旧版默认临时，长期需确认，本机重启后继续使用指定模型，不恢复旧队列',async t=>{
  const f=fixture(t);
  assert.throws(()=>f.setup('persistent',false));
  assert.throws(()=>f.setup('forever'));
  assert.equal(f.setup().duration,'session');
  assert.equal(existsSync(f.file),false);
  f.boot();
  assert.equal(f.view().enabled,false);
  f.setup('session');
  f.setup('persistent');
  assert.equal(statSync(f.file).mode&0o777,0o600);
  const saved=JSON.parse(readFileSync(f.file,'utf8'));
  assert.deepEqual(Object.keys(saved).sort(),['duration','projectId','roleId','stamp','start','version']);
  assert.ok(!f.backup().includes(saved.stamp));
  await f.send('one','第一场');
  f.boot();
  await f.tick();
  assert.equal(f.calls.length,0);
  assert.equal(f.view().left,4);
  await f.send('one','第一场');
  await f.send('重复','第一场');
  f.advance(9*3600000);
  assert.equal(f.view().enabled,true);
  await f.send('two','第二场');
  await f.tick();
  assert.deepEqual(f.calls,['special']);
  assert.equal(f.orders().length,2);
  f.disable();
  assert.equal(existsSync(f.file),false);
  f.boot();
  assert.equal(f.view().enabled,false);
});
test('点名派工 · 长期授权跨进程保留滚动额度，满额转待核对，恢复时不补派',async t=>{
  const f=fixture(t,'praxis');
  f.setup('persistent');
  const start=f.clock();
  for(const s of ['甲方','乙方','丙方','丁方','戊方']){
    await f.send(s);f.advance(1000);
  }
  assert.equal(f.orders().length,5);
  f.boot();
  assert.equal(f.view().left,0);
  assert.equal(f.view().nextAt,start+8*3600000);
  await f.send('己方');
  assert.equal(f.orders().length,5);
  f.advance(8*3600000-5000);
  assert.equal(f.view().left,1);
  await f.send('己方');
  assert.equal(f.orders().length,5);
  await f.send('庚方');
  assert.equal(f.orders().length,6);
  assert.equal(f.view().left,0);
  assert.equal(f.calls.length,0);
});
test('点名派工 · 等待本人微信与首选设备，重新绑定、模型密钥或岗位路由变化后暂停',async t=>{
  const f=fixture(t);
  f.setup('persistent');
  const scope=f.device.scope;
  f.device.scope=null;f.boot();
  assert.equal(f.view().enabled,false);
  f.device.scope=channelScope({channel:'weixin',account:'other',bot:'fixture-bot'});
  assert.equal(f.view().enabled,false);
  f.device.scope=scope;
  assert.equal(f.view().enabled,true);
  f.device.active=false;
  await f.send('备用机');
  assert.equal(f.view().enabled,false);
  f.device.active=true;
  f.device.since++;
  assert.equal(f.view().enabled,false);
  f.disable();f.setup('persistent');
  f.rotate();f.boot();
  assert.equal(f.view().enabled,false);
  await f.send('变更后');
  assert.equal(f.orders().length,0);
  f.disable();f.setup('persistent');
  f.reroute();f.boot();
  assert.equal(f.view().enabled,false);
});
test('点名派工 · 改回临时会移除长期授权，损坏或权限过宽的授权不生效',t=>{
  const f=fixture(t);
  f.setup('persistent');
  f.setup('session');
  assert.equal(existsSync(f.file),false);
  f.boot();
  assert.equal(f.view().enabled,false);
  f.setup('persistent');
  chmodSync(f.file,0o644);
  f.boot();
  assert.equal(f.view().enabled,false);
  assert.equal(f.view().unreadable,true);
  f.disable();
  writeFileSync(f.file,'{',{mode:0o600});
  f.boot();
  assert.equal(f.view().unreadable,true);
  f.disable();f.boot();
  assert.equal(f.view().unreadable,false);
});

test('微信点名 · 暂缓、等确认、对外动作均不派工，不占额度',async t=>{
  const f=fixture(t);f.setup('persistent');
  for(const suffix of ['先别做','先不要执行','等我确认再做','先放一放','等领导同意后再开始','先记一下','并发给客户','然后导出 Word 并发送给客户','先 别 做','先别做，别发客户']){
    assert.equal((await f.text('negative-'+suffix.length+'-'+suffix.replaceAll(' ',''),'整理会议纪要，'+suffix)).state,'review',suffix);
    await f.tick();
  }
  assert.equal(f.orders().length,0);assert.equal(f.calls.length,0);assert.equal(f.view().left,5);
});
test('微信点名 · 交付目标保留文件要求，授权仅限本单',async t=>{
  for(const text of ['写一份数字员工操作手册','整理一份数字员工操作手册','整理一份数字员工操作手册，导出 Word','整理一份数字员工操作手册，然后导出 Word','整理会议纪要','整理会议纪要，先别发客户']){
    const f=fixture(t);f.setup('persistent');
    assert.equal((await f.text('msg',text)).state,'created',text);
    await f.tick();
    const [order]=f.orders();
    assert.equal(order.data.output,order.title);
    assert.doesNotMatch(order.data.output,/拜访问题/);
    if(text.includes('Word'))assert.match(order.data.output,/导出 Word/);
    if(text.includes('客户'))assert.match(order.title,/仅供内部审阅/);
    assert.equal(f.calls.length,1);
  }
});

test('微信点名 · 手机全角符号、额外空格、识别一词，仍须精确点名和项目',async t=>{
  const {employeeOrder,addressedBody}=await import('../database/employee-intent.mjs');
  const take=body=>addressedBody(body,'售前助理','业务项目');
  const when=Date.parse('2026-12-29T04:00Z');
  for(const text of ['＠售前助理　业务项目  明天下午四点整理微信识别方案','@售前助理  业务项目　明天下午四点写一份两种渠道的区别']){
    assert.ok(employeeOrder(take(text),when,true)?.draft);
  }
  for(const text of ['@售前助理2 业务项目 明天整理方案','@售前助理 业务项目甲 明天整理方案','@售前助理 业务项目\n明天整理方案'])assert.equal(take(text),undefined);
  const {classifyMessage,aiCandidate}=await import('../im-intake.mjs');
  for(const suffix of ['先 别 做','等我确认再做','先放一放','暂缓']){
    const text='明天下午四点整理材料，'+suffix;
    assert.equal(classifyMessage(text,{reference:new Date(when)}).eligible,false);
    assert.equal(aiCandidate(text),false);
  }
});
