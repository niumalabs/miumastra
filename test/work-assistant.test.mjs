import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../database/sqlite.mjs';
import {createWorkspaceServices} from '../database/workspace-services.mjs';
import {askAssistant} from '../database/work-assistant.mjs';

function setup(t){
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 const f=createWorkspaceServices({db,clock:()=>Date.parse('2026-12-20T10:00:00Z')});
 db.exec(`INSERT INTO meetings VALUES ('meeting','source','合成会议','2026-12-19T12:00:00Z','决定完成演示',NULL,NULL);
   INSERT INTO meetings VALUES ('other','other','示例航空沟通','2026-12-18T12:00:00Z','下周联系',NULL,NULL);
   INSERT INTO messages VALUES ('message','weixin','demo','mid',1797573600000,'示例航空需要部署','review',NULL);
   INSERT INTO messages VALUES ('hidden','weixin','demo','old',1234,NULL,'deleted',1235)`);
 const p=f.catalog.createProject({name:'示例航空'});
 return {...f,p,db};
}
test('timeline preserves evidence scope, dates, live source receipts and duplicate guards',t=>{
 const {assistant:a,p,db,tasks}=setup(t);
 const result=a.search({projectId:p.id});
 assert.equal(result.items.filter(x=>x.mention).length,2);
 const meeting=a.search({kind:'meeting',q:'决定'}).items[0];
 const payload={operation:'create',confirmed:true,kind:'meeting',id:meeting.id,title:'客户演示',revision:meeting.revision,projectId:p.id};
 const task=a.apply(payload);
 assert.throws(()=>a.apply(payload),/同名/);
 assert.equal(a.search({meetingId:meeting.id,kind:'meeting'}).total,2);
 assert.equal(a.search({from:'2026-12-19',until:'2026-12-19',kind:'meeting'}).total,1);
 const msg=a.search({kind:'message'}).items[0];
 assert.equal(msg.group,'pending');
 assert.equal(msg.page,1);
 a.apply({...payload,title:'部署',kind:'message',id:msg.id,revision:msg.revision});
 assert.equal(a.search({kind:'message',projectId:p.id}).items[0].mention,false);
 assert.equal(a.search({kind:'message'}).total,1);
 db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)').run('file',task.id,'清单.pdf','application/pdf',10,'hash','test');
 assert.equal(a.search({q:'清单'}).items[0].taskId,task.id);
 const progress={operation:'progress',confirmed:true,id:task.id,kind:'task',title:'已沟通',revision:task.revision};
 a.apply(progress);
 assert.equal(a.search({kind:'progress'}).items[0].excerpt,'已沟通');
 assert.throws(()=>a.apply(progress),/刷新/);
 db.exec("UPDATE meetings SET summary='变更' WHERE id='meeting'");
 assert.throws(()=>a.apply({...payload,title:'另一任务'}),/变化/);
 assert.equal(tasks.get(task.id).projectId,p.id);
});
test('assistant validates target, quotations and ignores model-provided operations',async()=>{
 const models={reportTarget:()=>({target:'x'}),assistWorkspace:async()=>[
  {ref:'4',text:'wrong ref',evidence:'演示'},{ref:'1',text:'fake',evidence:'下单'},
  {ref:1,text:'准备演示',evidence:'演示',operation:'delete'}]};
 const body={mode:'提取任务',items:['需要演示'],question:'',target:'x'};
 assert.deepEqual(await askAssistant(models,body),[{ref:'1',text:'准备演示',evidence:'演示',task:''}]);
 await assert.rejects(askAssistant(models,{...body,target:'old'}),/确认/);
 await assert.rejects(askAssistant(models,{...body,items:[]}),/范围/);
});

test('only the current local selection is eligible for inference',t=>{
 const {assistant:a,db}=setup(t);
 const filter={kind:'meeting'},refs=a.search(filter).items;
 assert.deepEqual(a.verify({filter,refs}).items,refs.map(r=>r.text));
 assert.throws(()=>a.verify({filter,refs:[{...refs[0],text:'不匹配'}]}),/变更/);
 db.exec("UPDATE meetings SET deleted_at=1 WHERE id='meeting'");
 assert.throws(()=>a.verify({filter,refs}),/变更/);
});

test('direct questions rank the entire local scope before paging and recheck the exact evidence',t=>{
 const {assistant:a,tasks,catalog,db}=setup(t);
 const project=catalog.createProject({name:'星河科技',aliases:['星科']});
 const task=tasks.create({title:'推理验证',projectId:project.id,notes:'实验条件'.repeat(260)+'首字时延 180ms',dueDate:'2026-12-21',dueTime:'14:00'});
 db.prepare('UPDATE tasks SET created_at=?,updated_at=? WHERE id=?').run(Date.parse('2026-10-01'),Date.parse('2026-10-01'),task.id);
 for(let i=0;i<24;i++)tasks.create({title:'另一个客户的周计划 '+i});
 assert(!a.search({}).items.some(item=>item.id===task.id));
 const filter={question:'星科明天几点要做推理验证？'};
 const {items}=a.search(filter);
 assert.deepEqual(items.map(item=>item.id),[task.id]);
 assert.match(items[0].text,/2026-12-21 14:00/);
 assert.deepEqual(a.verify({filter,refs:items}).items,items.map(r=>r.text));
 assert.match(a.search({question:'首字时延是多少？'}).items[0].excerpt,/首字时延 180ms/);
 assert.deepEqual(a.search({question:'#'+task.number+' 怎么样了'}).items.map(r=>r.id),[task.id]);
 assert.equal(a.search({question:'不存在的月球基地进展如何？'}).total,0);
 assert.throws(()=>a.search({question:'x'.repeat(1201)}),/核对/);
 assert.throws(()=>a.search({question:['test']}),/核对/);
 db.prepare("UPDATE tasks SET title='已变更' WHERE id=?").run(task.id);
 assert.throws(()=>a.verify({filter,refs:items}),/变更/);
});

test('direct questions respect project, meeting, channel, date and task state boundaries',t=>{
 const {assistant:a,tasks,catalog,p}=setup(t);
 const another=catalog.createProject({name:'示例航空研究所'});
 const other=tasks.create({title:'试点材料',projectId:another.id});
 const waiting=tasks.create({title:'评估反馈',status:'waiting',projectId:p.id,dueDate:'2026-12-18'});
 tasks.create({title:'提前交付',status:'done',completedDate:'2026-12-20',projectId:p.id,dueDate:'2026-12-18'});
 assert.deepEqual(a.search({question:'示例航空哪些任务逾期了'}).items.map(row=>row.id),[waiting.id]);
 assert.deepEqual(a.search({question:'示例航空研究所进展如何',kind:'task'}).items.map(row=>row.id),[other.id]);
 assert.equal(a.search({projectId:p.id,question:'示例航空研究所进展如何'}).total,0);
 assert.equal(a.search({projectId:another.id,question:'示例航空哪些任务逾期了'}).total,0);
 assert.equal(a.search({meetingId:'meeting',question:'这次会议决定了什么'}).items[0].id,'meeting');
 assert.equal(a.search({question:'昨天的会议有哪些结论？',kind:'meeting'}).items[0].id,'meeting');
 assert.equal(a.search({question:'示例航空最近有哪些消息？',kind:'message'}).items[0].id,'message');
 assert.equal(a.search({question:'示例航空最近有哪些消息？',kind:'message',from:'2026-12-22'}).total,0);
 assert.equal(a.search({question:'今天有哪些任务需要跟进？',kind:'task'}).items.some(r=>r.title.includes('提前交付')),false);
});

test('spoken questions use Beijing schedules, actual completion days and customer boundaries',t=>{
 const {assistant:a,tasks,p,catalog}=setup(t);
 const due=tasks.create({projectId:p.id,title:'核对技术材料',dueDate:'2026-12-20'});
 const future=tasks.create({title:'核对报价',dueDate:'2026-12-21'});
 const last=tasks.create({title:'准备演示',status:'done',completedDate:'2026-12-11'});
 const ask=question=>a.search({kind:'task',question}).items.map(r=>r.id);
 for(const question of ['今天要跟进谁？','我今天要干什么','今天有哪些待办？','今天的工作还剩多少？'])
   assert.deepEqual(ask(question),[due.id],question);
 assert.deepEqual(ask('我有哪些待办事项？').sort(),[due.id,future.id].sort());
 assert.deepEqual(ask('上周完成了多少任务？'),[last.id]);
 assert.equal(a.search({question:'今天完成了多少任务？'}).total,0);
 assert.deepEqual(ask('12月21日有哪些安排？'),[future.id]);
 assert.deepEqual(ask('2026-12-21 的待办有哪些？'),[future.id]);
 assert.deepEqual(ask('今天到期的任务有哪些？'),[due.id]);
 assert(ask('帮我汇总一下这周的工作').includes(due.id));
 assert.equal(ask('火星基地有哪些待办？').length,0);
 const client=catalog.createProject({name:'示例航空研究所'});
 tasks.create({projectId:client.id,title:'梳理约束条件',dueDate:'2026-12-20'});
 assert.deepEqual(ask('示例航空今天有哪些待办？'),[due.id]);
 const customer=a.search({question:'示例航空有哪些待办需要跟进？'}).items;
 assert.equal(customer[0].id,due.id);
 assert(!customer.some(r=>r.id===client.id));
 assert(customer.find(r=>r.id==='message').mention);
});

test('questions in a meeting prioritize the current record even among newer meetings on the same project',t=>{
 const {assistant:a,db,p}=setup(t);
 const original=a.search({kind:'meeting',q:'决定'}).items[0];
 a.apply({operation:'create',confirmed:true,kind:'meeting',id:original.id,title:'演示安排',
    revision:original.revision,projectId:p.id});
 for(let i=0;i<20;i++)db.prepare('INSERT INTO meetings VALUES (?,?,?,?,?,NULL,NULL)')
   .run('more'+i,'key'+i,'示例航空交流 '+i,'2026-12-20T12:00:00Z','记录');
 const filter={meetingId:'meeting',question:'这次会议的待办？'};
 const result=a.search(filter);
 assert.equal(result.items[0].id,'meeting');
 assert.equal(result.items[1].kind,'task');
 assert.equal(result.items.length,16);
 assert.equal(a.search({...filter,page:2}).total,result.total);
 assert.equal(a.search({meetingId:'meeting',question:'上次会议的行动项有哪些'}).items[0].id,'meeting');
 assert.throws(()=>a.search({meetingId:'gone',question:'有哪些待办？'}),/不存在/);
});

test('assistant creates reuse the smart assignment queue without overriding manual projects',async t=>{
 const {assistant:a,p,db}=setup(t);
 const {onTaskCreated}=await import('../database/task-service.mjs');
 const {registerDirectMode}=await import('../database/catalog-service.mjs');
 const fields=[];
 t.after(registerDirectMode(db,()=>true));
 t.after(onTaskCreated(db,(_,mask)=>fields.push(mask)));
 const arg={operation:'create',confirmed:true,id:'',kind:'manual',title:'核对方案'};
 a.apply(arg);
 const chosen=a.apply({...arg,title:'跟进交付',projectId:p.id});
 assert.equal(chosen.projectId,p.id);
 const m=a.search({kind:'message'}).items[0];
 const saved=a.apply({...arg,id:m.id,kind:'message',revision:m.revision,title:'讨论部署'});
 assert.equal(saved.notes,'示例航空需要部署');
 assert.deepEqual(fields,['pl','l','pl']);
});
