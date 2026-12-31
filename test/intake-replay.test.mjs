import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../database/sqlite.mjs';
import {createIntakeAutomation} from '../database/intake-automation.mjs';
import {createIntakeService} from '../database/intake-service.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createPreviewHearingImport} from '../database/preview-hearing-import.mjs';
import {createTrustedChannelIntake} from '../database/trusted-channel-intake.mjs';

const sent=Date.parse('2026-12-31T15:59:58Z'),clock=()=>sent+60000;
test('双连接重复投递和跨年重启重读，原编号、日期、删除回执和追溯分页保持一致',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'intake-restart-')),path=join(dir,'test.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const event={kind:'weixin',scope:'isolated',id:'sleep',receivedAt:sent,body:'明天提交清单；后天整理设备清单'};
  const first=openDatabase(path),second=openDatabase(path);
  let ids;
  try{
    const workers=[first,second].map(db=>createIntakeAutomation(db,{clock}));
    await Promise.all(Array.from({length:20},(_,i)=>workers[i%2].receive(event)));
    const tasks=createTaskService(first,{clock}),saved=tasks.list();
    assert.equal(saved.length,2);
    ids=saved.map(r=>r.id).sort();
    assert.deepEqual(saved.map(r=>r.dueDate).sort(),['2027-01-01','2027-01-02']);
    for(let i=0;i<21;i++)await workers[0].receive({...event,id:'more'+i,receivedAt:clock(),body:'核对设备清单'+i});
    const links=createIntakeService(second,{clock}).messageOrigins().filter(o=>ids.includes(o.taskId));
    assert.deepEqual(links.map(o=>o.page),[2,2]);
    tasks.transition(saved[0].id,'delete',{expectedRevision:saved[0].revision});
  }finally{first.close();second.close();}
  const db=openDatabase(path);
  try{
    await createIntakeAutomation(db,{clock}).receive({...event,receivedAt:clock()});
    const inbox=createIntakeService(db,{clock}),link=inbox.messageOrigins().find(o=>ids.includes(o.taskId));
    const old=inbox.listMessages({group:link.inboxGroup,page:link.page}).items.find(m=>m.id===link.messageId);
    assert.equal(inbox.getMessage(old.id).body,event.body);
    assert.deepEqual(old.tasks.map(r=>r.id).sort(),ids);
    assert.equal(old.tasks.filter(r=>r.deletedAt!==null).length,1);
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  }finally{db.close();}
});

function fixture(t,options={}){
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  const tasks=createTaskService(db,{clock}),inbox=createIntakeService(db,{clock});
  const {receive}=createIntakeAutomation(db,{clock,...options});
  const sender=(channel,account='owner')=>{
    const push=createTrustedChannelIntake({binding:{channel,account,bot:'bot',corp:'corp'},enabledFrom:sent-1,clock,receive});
    return (id,body,at=sent)=>push(channel==='weixin'?
      {message_type:1,from_user_id:account,to_user_id:'bot',message_id:id,create_time_ms:at,item_list:[{type:1,text_item:{text:body}}]}:
      {conversationType:'1',senderStaffId:account,chatbotCorpId:'corp',chatbotUserId:'bot',msgtype:'text',msgId:id,createAt:String(at),text:{content:body}});
  };
  return {db,tasks,inbox,receive,sender};
}

for(const channel of ['weixin','dingtalk']){
  test(channel+' · 跨年同名不同时间分项，同一项重复只取一次，归档、删除、恢复都有原文',async t=>{
    const {sender,inbox,tasks}=fixture(t),send=sender(channel);
    const text='今天提交周报，明天上午九点提交周报，明天下午三点提交周报，明天下午三点提交周报';
    await Promise.all([send('one',text),send('one',text)]);
    const [entry]=inbox.listMessages({group:'task'}).items;
    const detail=inbox.getMessage(entry.id);
    assert.equal(detail.body,text);
    assert.deepEqual(detail.tasks.map(r=>[r.dueDate,r.dueTime]).sort(),[
      ['2026-12-31',null],['2027-01-01','09:00'],['2027-01-01','15:00']]);
    const originals=tasks.list().map(r=>r.id).sort();
    assert.deepEqual(inbox.messageOrigins().map(o=>o.taskId).sort(),originals);
    const removed=tasks.transition(originals[0],'delete',{expectedRevision:1});
    await send('one',text,clock());
    assert.equal(tasks.list().length,2);
    assert.equal(inbox.messageOrigins().length,2);
    tasks.transition(removed.id,'restore',{expectedRevision:removed.revision});
    for(const id of originals)tasks.transition(id,'complete',{expectedRevision:tasks.get(id).revision});
    const archived=inbox.getMessage(entry.id);
    assert.equal(archived.group,'archived');
    assert.ok(inbox.messageOrigins().every(o=>o.inboxGroup==='archived'));
    inbox.deleteArchivedMessage({id:entry.id,expectedRevision:archived.revision,confirmed:true});
    assert.equal((await send('one',text)).state,'deleted');
    assert.deepEqual(inbox.messageOrigins(),[]);
    assert.equal(tasks.list({includeClosed:true}).length,3);
  });

  test(channel+' · 明确分行事项与同日不同钟点，混入否定、疑问或不确定内容整条待核对',async t=>{
    let calls=0;
    const {sender,tasks,inbox}=fixture(t,{assist:async()=>{calls++;return {intent:'task',confidence:'high',action:'提交报告'};}});
    const send=sender(channel);
    for(const [i,text] of ['明天不需要提交报告','明天无需提交报告','明天不整理报告','明天不开会','明天开会，等通知','明天开会待确认','明天开会还没确认','明天开会暂定',
      '明天开会先不去了','明天提交报告，后天不提交报告','明天提交报告，暂时不参加','明天提交报告吗？',
      '明天提交报告；后天待定','明天提交报告\n不用再核对材料','明天提交报告，暂缓','转发：明天提交报告',
      '明年2月29日提交报告','明天25:00提交报告','明天提交报告，后天可能开会','明天提交报告，是否需要复核'].entries()){
      assert.equal((await send('review-'+i,text)).state,'review',text);
    }
    assert.equal(tasks.list().length,0);
    assert.equal((await send('pair','明天上午九点核对清单，下午三点整理报告')).tasks?.length,2);
    assert.equal((await send('lines','整理日报\n提交报价单')).tasks?.length,2);
    assert.equal(inbox.listMessages({group:'task'}).total,2);
    assert.deepEqual(tasks.list().map(r=>r.dueTime).filter(Boolean).sort(),['09:00','15:00']);
    assert.equal(calls,0);
  });
}

test('同名和相同外部编号按渠道及账号隔离，同一账号原文重发保留两条可回查来源',async t=>{
  const {sender,tasks,inbox}=fixture(t);
  const send=sender('weixin'),text='核对清单';
  const [a,b,c]=await Promise.all([send('same',text),sender('dingtalk')('same',text),sender('weixin','other')('same',text)]);
  assert.deepEqual([a.state,b.state,c.state],['created','created','created']);
  assert.equal((await send('resent',text)).state,'linked');
  const first=a.tasks[0];
  tasks.update(first.id,{title:'核对新设备台账'},{expectedRevision:first.revision});
  const hits=inbox.listMessages({group:'task',q:'新设备台账'});
  assert.equal(hits.total,2);
  const links=inbox.messageOrigins().filter(o=>o.taskId===first.id);
  assert.deepEqual(hits.items.map(m=>m.id),links.map(o=>o.messageId));
  for(const link of links)assert.equal(inbox.getMessage(link.messageId).body,text);
  assert.equal(tasks.list().length,3);
});

test('同一消息重投不得从待核对变成指令或自动执行，钉钉不参与微信点名',async t=>{
  let dispatches=0;
  const {tasks,inbox,receive,sender}=fixture(t,{dispatch:()=>{dispatches++;},assist:async()=>({intent:'task',confidence:'high',action:'提交报告'})});
  const original=tasks.create({title:'保护状态'});
  const event={kind:'weixin',scope:'fixture',id:'forward',body:'明天提交报告'};
  await receive({...event,forwarded:true});
  await receive(event);
  await receive({...event,body:'关闭 #'+original.number});
  assert.equal(tasks.get(original.id).status,'todo');
  await sender('dingtalk')('named','@售前助理 测试项目 明天提交报告');
  assert.equal(dispatches,0);
  assert.equal(tasks.list().length,1);
  assert.equal(inbox.listMessages({group:'pending'}).total,2);
});

test('同名昨日进展不能跨渠道写入，整条消息保留待核对，今日计划也不部分写入',async t=>{
  const {sender,tasks,inbox}=fixture(t);
  const [first]=(await sender('weixin')('w','核对方案')).tasks;
  const body='昨日进展：核对方案：已通过，今日计划：提交说明';
  const result=await sender('dingtalk')('d',body);
  assert.equal(result.state,'review');
  assert.equal(tasks.get(first.id).revision,first.revision);
  assert.equal(tasks.list().length,1);
  assert.equal(inbox.listMessages().items[0].excerpt,body);
  const later=await sender('weixin')('new','明天，核对报价');
  assert.equal(later.tasks[0].dueDate,'2027-01-01');
});

test('听记确认待办按会议独立，改名后更换投递键仍能回到原任务，删除后不复活',t=>{
  const {db,tasks,inbox}=fixture(t);
  const {write}=createPreviewHearingImport(db,{clock,verifyLocalToken:()=>true,scoped:true});
  const record=n=>write('record',{title:'例会',summary:'核对清单',idempotencyKey:'record-0'+n,
    recordedAt:'2027-01-01T00:01:00+08:00',sourceUrl:'https://example.invalid/'+n}).body.id;
  const a=record(1),b=record(2);
  const send=(key,overrides={})=>write('task',{confirmed:true,recordId:a,idempotencyKey:'confirm-'+key,title:'核对清单',sourceRef:'01:20',...overrides});
  assert.throws(()=>send('unconfirmed',{confirmed:false}),{status:400});
  const {id}=send('first').body,other=send('next',{recordId:b}).body.id;
  assert.notEqual(id,other);
  assert.throws(()=>send('first',{sourceRef:'03:00'}),{status:409});
  assert.throws(()=>send('conflict',{sourceRef:'03:00'}),{status:409});
  const edited=tasks.update(id,{title:'核对新台账'},{expectedRevision:1});
  assert.equal(send('renamed').body.id,id);
  assert.deepEqual(inbox.listMeetings({q:'新台账',month:'2027-01'}).items.map(item=>item.id),[a]);
  assert.deepEqual(inbox.getMeeting(a).tasks.map(t=>t.id),[id]);
  tasks.transition(id,'delete',{expectedRevision:edited.revision});
  assert.throws(()=>send('after-delete'),{status:410});
  assert.equal(inbox.listMeetings({q:'新台账'}).total,0);
  inbox.deleteMeeting({id:b,expectedRevision:inbox.getMeeting(b).revision});
  assert.throws(()=>send('deleted-record',{recordId:b}),{status:410});
  assert.deepEqual(tasks.list().map(t=>t.id),[other]);
});

test('复合消息按北京时间跨日、跨周和月末逐项排期，重发关联原任务，时间不同时不合并',async t=>{
  const {sender,tasks,inbox}=fixture(t),send=sender('dingtalk');
  const text='明天16:00核对清单，18:00提交材料；下周一提交报告，下周二整理资料；明年2月1日准备资料';
  const a=await send('first',text),b=await send('second',text);
  assert.equal(a.state,'created');
  assert.equal(b.state,'linked');
  assert.deepEqual(a.tasks.map(r=>[r.dueDate,r.dueTime]),[
    ['2027-01-01','16:00'],['2027-01-01','18:00'],['2027-01-04',null],['2027-01-05',null],['2027-02-01',null]]);
  assert.deepEqual(b.tasks.map(r=>r.id),a.tasks.map(r=>r.id));
  assert.equal(tasks.list().length,5);
  assert.equal(inbox.messageOrigins().length,10);
  const c=await send('next-day','明天16:00核对清单',clock());
  assert.equal(c.tasks[0].dueDate,'2027-01-02');
  assert.notEqual(c.tasks[0].id,a.tasks[0].id);
});

test('听记手动转任务后改名、软删除，再次确认原题不会把旧任务当作新建成功',t=>{
  const {db,tasks,inbox}=fixture(t);
  db.prepare("INSERT INTO meetings(id,source_key,title,summary) VALUES('manual','record-key','例会','分派清单')").run();
  const create=()=>inbox.createMeetingTask({id:'manual',draft:{title:'安排复核'}});
  const first=create(),changed=tasks.update(first.id,{title:'复核清单'},{expectedRevision:first.revision});
  assert.throws(create,{status:409});
  tasks.transition(first.id,'delete',{expectedRevision:changed.revision});
  assert.throws(create,/已删除/);
  assert.equal(tasks.list().length,0);
  assert.equal(inbox.getMeeting('manual').tasks[0].number,first.number);
});

test('消息转任务重试遇到已存在的微信指令回执，不能写入第二份任务',async t=>{
  const {sender,inbox,tasks}=fixture(t),send=sender('weixin');
  const task=tasks.create({title:'核对方案'});
  assert.equal((await send('command','关闭 #'+task.number)).state,'command');
  await send('command','明天准备汇报');
  assert.equal(tasks.get(task.id).status,'closed');
  assert.equal(tasks.list({includeClosed:true}).length,1);
  assert.equal(inbox.listMessages({group:'task'}).total,0);
});
