// Two independent test workspaces. The seed contains only synthetic records and
// a one-off test pair. Neither process has access to the other's cloud folder.
import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {hostname,tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {openDatabase} from '../../database/sqlite.mjs';
import {createWorkspaceServices} from '../../database/workspace-services.mjs';
import {cloudFiles} from '../../database/cloud-files.mjs';
import {lanInterfaces} from '../../database/cloud-lan.mjs';
import {createWorkbenchModelSettings} from '../../database/workbench-model-settings.mjs';
import {createCloudWorkspace} from '../../database/cloud-workspace.mjs';
import {createEmployeeDispatch} from '../../database/employee-dispatch.mjs';
import {createFieldwork} from '../../database/fieldwork.mjs';
import {createIntakeAutomation} from '../../database/intake-automation.mjs';
import {channelScope,createTrustedChannelIntake} from '../../database/trusted-channel-intake.mjs';

const [, ,mode,seed]=process.argv;
const binding={channel:'weixin',account:'fixture',bot:'fixture-bot'};
const result='一、进度。二、约束。三、下一步。';
if(mode==='prepare'){
  mkdirSync(seed,{mode:0o700});
  const drive=join(seed,'drive');mkdirSync(drive);
  const stamp=Date.now(),clock=()=>stamp;
  const hosts=['a','b'].map(id=>{
    const local=join(seed,id);mkdirSync(local);mkdirSync(join(local,'blobs'));
    const db=openDatabase(join(local,'workspace.sqlite'));
    return {db,cloud:createCloudWorkspace({local,db,drive,clock,verify:()=>true})};
  });
  const [a,b]=hosts;
  const shared={...createWorkspaceServices({db:a.db,clock}),cloud:a.cloud,clock};
  const projectId=shared.catalog.createProject({name:'联调项目'}).id;
  createFieldwork(a.db,shared,{live:true}).route({roleId:'follow',channelId:'model',expectedVersion:''});
  const {code}=a.cloud.command({action:'create'});
  b.cloud.command({action:'join',code});
  for(const d of [a,b,a,b]){d.cloud.cycle();assert.equal(d.cloud.status().error,'');}
  const files=cloudFiles(drive,join(seed,'a'),code,false);
  files.write('heartbeat-0',{...files.read('heartbeat-0'),lan:lanInterfaces().map(n=>n.address)});
  for(const d of hosts)d.db.close();
  writeFileSync(join(seed,'fixture.json'),JSON.stringify({stamp,projectId}));
}else{
  assert.ok(mode==='a'||mode==='b');
  const root=mkdtempSync(join(tmpdir(),'niuma-link-'));
  const {stamp,projectId}=JSON.parse(readFileSync(join(seed,'fixture.json')));
  const clock=()=>stamp;
  const drive=join(root,'drive'),local=join(root,mode);
  for(const path of ['drive',mode])cpSync(join(seed,path),join(root,path),{recursive:true});
  const db=openDatabase(join(local,'workspace.sqlite'));
  const cloud=createCloudWorkspace({db,local,drive,clock,verify:()=>true});
  let calls=0,finish;
  const block=new Promise(resolve=>{finish=resolve;});
  // Optionally use the existing role container. Only an isolated provider
  // with an in-memory response is configured in this temporary workspace.
  const manifest=mode==='a'&&process.env.NIUMA_HERMES_TEST_MANIFEST;
  let modelSettings={busy:()=>false,reportTarget:()=>({target:'fixture'}),
    async assistEmployee(){calls++;await block;return {result};}};
  if(manifest){
    writeFileSync(join(local,'hermes-local.json'),readFileSync(manifest),{mode:0o600,flag:'wx'});
    modelSettings=createWorkbenchModelSettings(local,{clock,fetcher:async(_,options)=>{
      const job=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
      assert.equal(job.role,'售前助理');
      calls++;await block;
      return Response.json({choices:[{message:{content:result},finish_reason:'stop'}]});
    }});
    modelSettings.save({providers:[{id:'mock',name:'测试',baseUrl:'https://example.invalid/v1',apiKey:'fixture-key',
      noKey:false,format:'openai',models:['employee-test']}],defaultRoute:{providerId:'mock',model:'employee-test'},routes:{}});
  }
  const shared={...createWorkspaceServices({db,clock}),cloud,clock,modelSettings,workspaceDirectory:local};
  const lane=createEmployeeDispatch(db,shared,()=>cloud.active()?channelScope(binding):null);
  const service=createFieldwork(db,{...shared,employeeDispatch:lane},{live:true});
  const intake=createIntakeAutomation(db,{clock,dispatch:lane.dispatch});
  const receive=createTrustedChannelIntake({clock,binding,enabledFrom:stamp,receive:intake.receive});
  const send=(id='delivery')=>receive({message_type:1,message_id:id,from_user_id:binding.account,
    to_user_id:binding.bot,create_time_ms:stamp,item_list:[{type:1,text_item:{text:'@售前助理 联调项目 明天下午四点整理三条访谈问题'}}]});
  const task=prefix=>db.prepare('SELECT title FROM tasks WHERE title LIKE ?').get(prefix+'%')?.title;
  const order=()=>shared.sales.records.all()[0];
  const wait=async(fn,stage,timeout=25000)=>{
    const start=performance.now();
    while(!fn()){
      assert.equal(cloud.status().error,'');
      if(performance.now()-start>timeout)throw Error(stage+' 超时，请检查两端在同一个局域网且允许本地网络访问');
      await sleep(stage==='建立连接'?250:10);
    }
    return Math.round(performance.now()-start);
  };
  const samples=[];
  async function probe(label){
    const before=cloud.status().checked;
    shared.tasks.create({title:label});
    const took=await wait(()=>{const s=cloud.status();return s.checked>before&&s.lan?.confirmed>=s.checked;},label);
    samples.push(took);console.log(label,'写入至确认',took,'ms');
  }
  try{
    cloud.start();
    console.log('临时联测已启动，等待另一台 Mac 直连。请保留本窗口。');
    await wait(()=>cloud.status().lan?.connected,'建立连接',mode==='a'?3600000:180000);
    console.log('已连接，开始双向同步测试。');
    assert.equal(cloud.employeeActive(),mode==='a');
    if(mode==='a'){
      const follow=()=>service.options().roles.find(r=>r.id==='follow');
      if(manifest)service.route({roleId:'follow',expectedVersion:follow().routeVersion,
        channelId:'hermes',modelKey:modelSettings.employeeChoices()[0].key});
      const role=follow(),channelId=manifest?'hermes':'model';
      assert.equal(role.defaultChannel,channelId);
      service.dispatch({enabled:true,confirmed:true,roleId:role.id,roleName:role.name,
        routeVersion:role.routeVersion,channelId,projectId,projectName:'联调项目',
        target:modelSettings.reportTarget('employee',role.modelKey).target,instruction:role.instruction});
    }
    for(let i=1;i<=5;i++)await probe('联测'+mode+i);
    await wait(()=>task('联测'+(mode==='a'?'b':'a')+5),'接收对端任务');
    if(mode==='a'){
      await Promise.all([send(),send()]);
      assert.equal((await send('resend')).state,'linked');
      const work=lane.tick();
      await lane.tick();
      await wait(()=>task('备机见到派工'),'派工');
      finish();await work;
    }else{
      await wait(()=>order(),'派工');
      await send();await lane.tick();
      await probe('备机见到派工');
    }
    await wait(()=>order()?.delivery===result,'成果回传');
    await send();await Promise.all([lane.tick(),lane.tick()]);
    const view=service.overview({scope:'task',taskId:order().taskId,projectId}).assignments[0];
    assert.equal(view.phase,'submitted');assert.equal(view.version,1);
    assert.equal(shared.sales.records.all().length,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM tasks WHERE project_id=?').get(projectId).n,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM task_sources').get().n,2);
    assert.equal(calls,mode==='a'?1:0);
    assert.deepEqual(cloud.status().conflicts,[]);
    if(manifest)assert.equal(order().data.mode,'hermes');
    const report={host:hostname(),channel:order().data.mode,calls,samples:samples.slice(0,5),orders:1,versions:view.version,conflicts:0};
    console.log(JSON.stringify(report));
    if(mode==='b'){
      await probe('联测回执 '+JSON.stringify(report));
      await wait(()=>task('主机已核对'),'主机核对');
      await sleep(1000);
    }else{
      await wait(()=>task('联测回执'),'备机核对');
      const receipt=JSON.parse(task('联测回执').slice('联测回执 '.length));
      assert.deepEqual([receipt.calls,receipt.orders,receipt.versions,receipt.conflicts],[0,1,1,0]);
      console.log('备机回执',JSON.stringify(receipt));
      if(process.argv.includes('--two-hosts'))assert.notEqual(receipt.host,hostname(),'请在另一台 Mac 上运行备机包');
      const timings=[...report.samples,...receipt.samples].sort((a,b)=>a-b);
      assert.equal(timings.length,10);
      console.log('双向 10 次任务写入至入库确认，用时 '+timings[0]+'–'+timings.at(-1)+' 毫秒。首选机执行 1 次，备机 0 次，两端各有 1 单、1 版成果。');
      await probe('主机已核对');
    }
    console.log('通过。仅使用临时数据库、模拟微信消息和计数模型，没有修改罗盘设置。');
  }finally{
    finish();lane.stop();cloud.stop();db.close();rmSync(root,{recursive:true,force:true});
  }
}
