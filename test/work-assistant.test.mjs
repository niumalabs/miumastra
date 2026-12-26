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
