import {currentActivity} from './sales-records.mjs';
import {fieldStore,rankCards} from './fieldwork-store.mjs';
import {fieldViews} from './fieldwork-view.mjs';
import {beijing,day,hashOf,str,topics} from './sales-fields.mjs';
import {inTransaction} from './sqlite.mjs';
import {fail,readBody,whileConnected} from './workspace-request.mjs';

export function createFieldwork(db,shared,{live=false}={}){
  const {catalog,tasks,intake,sales,assistant,modelSettings:models,clock=Date.now}=shared;
  const store=fieldStore(db,shared),views=fieldViews(shared,store,db);
  const today=()=>beijing(clock());
  const target=()=>live&&models?.reportTarget('daily')?.target||'';
  function readSource(source){
    if(!source)return null;
    if(!['meeting','message'].includes(source.kind))fail(400,'只支持消息或听记');
    const {kind,id}=source;
    const item=assistant.search({kind},{source:true,raw:true,ids:new Set([kind+':'+str(id,240,true)])}).items[0];
    if(!item||source.fingerprint&&source.fingerprint!==item.fingerprint)fail(409,'原文已变化，请重新打开');
    if(item.mixed||item.projects.length>1)fail(409,'来源涉及多个项目，请分开记录');
    return item;
  }
  function prepare({source,text}){
    const item=readSource(source),body=(item?.body||item?.title||str(text,12000)).slice(0,12000);
    const task=item?.numbers?.length===1?tasks.getByNumber(String(item.numbers[0])):null;
    return {text:body,today:today(),date:item?.date||today(),projectId:item?.projects[0]||'',taskId:task?.projectId?task.id:'',
      source:item?{kind:item.kind,id:item.id,fingerprint:item.fingerprint}:null};
  }
  function capture(input){
    if(input.confirmed!==true)fail(400,'请先核对工作记录');
    return inTransaction(db,()=>{
      const {projectId,source}=input,item=readSource(source);
      const text=str(input.text,12000,true);
      if(item&&(!source.fingerprint||!(item.body||item.title).includes(text)||item.projects.some(p=>p!==projectId)))fail(409,'请核对原项目');
      const evidence=str(input.evidence,600)||text.slice(0,500).trim();
      if(!text.includes(evidence))fail(409,'请核对原文依据');
      const origin=item&&(source.kind==='meeting'?
        db.prepare('SELECT source_key FROM meetings WHERE id=?').get(source.id):
        db.prepare('SELECT channel,source_scope,source_id FROM messages WHERE id=?').get(source.id));
      const key=hashOf(item?[source.kind,origin||source.id]:[projectId,text.normalize('NFKC').replace(/\s+/g,''),input.when]);
      const prior=store.get('capture',key);
      if(prior)return {...prior,replayed:true};
      const refs=item?[{...source,quote:evidence}]:[];
      const title=str(input.title,240,true),next=str(input.next,240),due=day(input.due,true);
      const issue=!!input.promise||!!input.delegate;
      if((issue||input.newTask)&&!next||issue&&!due)fail(400,'请填写下一步和交付期限');
      if(!catalog.listProjects().some(p=>p.id===projectId))fail(400,'请选择有效项目');
      let task=input.taskId?tasks.get(str(input.taskId)):null;
      if(input.taskId&&(!task||task.revision!==input.taskRevision||task.deletedAt||task.projectId!==projectId))fail(409,'关联任务已变化');
      if(input.newTask){
        if(input.taskId||tasks.list({projectId}).some(t=>t.title.trim().toLowerCase()===next.toLowerCase()&&t.status!=='done'))fail(409,'已有相同任务，请直接关联');
        if(input.listId&&!catalog.listLists().some(l=>l.id===input.listId))fail(400,'请选择有效清单');
        const draft={title:next,projectId,listId:input.listId||null,dueDate:due||null};
        if(!item)task=tasks.create({...draft,actor:'web'});
        else if(source.kind==='meeting')task=intake.createMeetingTask({id:source.id,draft});
        else task=intake.convertMessage({id:source.id,expectedRevision:intake.getMessage(source.id).revision,draft});
      }else if(item&&task)intake.linkProgress(source,task.id);
      const save=(kind,data,label,extra={})=>sales.records.write({kind,requestId:hashOf([key,kind]),projectId,title:label,data,...extra}).record;
      const log=save('log',{topic:input.topic,when:day(input.when),detail:str(input.detail,3000),activity:input.activity||'',next,due,visibility:'project'},title,
        {refs,taskId:task?.id,taskRevision:task?.revision});
      const promise=input.promise?save('promise',{party:input.party,owner:str(input.owner,120,true),due,detail:next,basisId:log.id,basisVersion:log.version},next):null;
      const assignment=input.delegate?save('assignment',{target:'person',owner:str(input.colleague,120,true),due,output:str(input.output,240,true),promiseId:promise?.id||''},str(input.output,240,true),{taskId:task?.id,taskRevision:task?tasks.get(task.id).revision:undefined}):null;
      return store.write('capture',key,{projectId,entry:log.id,number:task?.number||0,promise:promise?.id||'',assignment:assignment?.id||''});
    });
  }
  async function infer(input,port,signal){
    if(input.confirmed!==true||!input.target||target()!==input.target)fail(409,'请核对工作助理模型并确认本次处理');
    const invoke=data=>models.assistFieldwork(input.target,port,data,signal);
    if(input.mode==='task'){
      const task=tasks.get(str(input.id,240,true));
      if(!task||task.deletedAt||task.revision!==input.revision)fail(409,'任务已更新，请重新打开');
      const visible=currentActivity(db);
      const progress=tasks.activities(task.id).filter(a=>a.kind==='progress'&&visible(a,task.id,task.projectId)).slice(-16)
        .map(a=>({date:beijing(a.occurredAt),text:a.detail.slice(0,1000)}));
      const out=await invoke({mode:'task',title:task.title,progress,due:task.dueDate,status:task.status});
      const latest=tasks.get(task.id);
      if(latest?.revision!==task.revision||latest.deletedAt)fail(409,'任务已变化，请重新整理');
      return {result:str(out?.result,4000,true)};
    }
    if(input.mode==='search'){
      const query=str(input.q,240,true),cards=store.activeCards(today());
      const pool=[...new Set([...rankCards(cards,query),...cards].map(x=>x.id))].slice(0,60);
      const map=new Map(cards.map(c=>[c.id,c]));
      const out=await invoke({mode:'search',query,cards:pool.map(id=>{const c=map.get(id);return {id,title:c.title,tags:c.tags,excerpt:c.body.slice(0,250)};})});
      if(!Array.isArray(out?.ids))fail(422,'模型未返回有效资料');
      const current=new Map(store.activeCards(today()).map(r=>[r.id,r]));
      return {cards:[...new Set(out.ids)].filter(id=>pool.includes(id)&&current.get(id)?.version===map.get(id).version).map(id=>current.get(id))};
    }
    if(input.mode==='run'){
      const r=sales.records.view(sales.records.get(input.id));
      sales.records.project(r.projectId);
      if(r.archived||r.kind!=='assignment'||r.data.target!=='agent'||r.data.mode!=='model'||!['offered','accepted','rework'].includes(r.phase)||r.version!==input.version||r.taskLost||r.refs.some(x=>x.stale))fail(409,'委派状态或资料已变化');
      const out=await invoke({mode:'run',role:r.data.role,title:r.title,output:r.data.output,instruction:r.data.instruction,feedback:r.review,quotes:r.refs.map(x=>x.quote)});
      const current=sales.records.view(sales.records.get(r.id));
      if(current.version!==r.version||current.taskLost||current.refs.some(x=>x.stale))fail(409,'委派或摘录已变化');
      return {result:str(out?.result,6000,true)};
    }
    if(input.mode!=='capture')fail(400,'未知处理方式');
    const text=str(input.text,12000,true),source=readSource(input.source);
    if(source&&!(source.body||source.title).includes(text))fail(409,'请核对来源');
    const projects=catalog.listProjects().map(p=>({id:p.id,name:p.name,aliases:p.aliases})),lists=catalog.listLists().map(l=>({id:l.id,name:l.name}));
    const candidates=tasks.list().filter(t=>t.projectId&&(!source?.projects.length||source.projects.includes(t.projectId))&&['todo','doing','waiting'].includes(t.status))
      .slice(0,80).map(t=>({id:t.id,title:t.title,projectId:t.projectId}));
    const out=await invoke({mode:'capture',text,date:source?.date||today(),projects,lists,candidates});
    const projectId=source?.projects[0]||projects.find(p=>p.id===out?.projectId)?.id||'';
    const taskId=candidates.find(t=>t.id===out?.taskId&&t.projectId===projectId)?.id||'';
    const value=(key,len=240)=>typeof out?.[key]==='string'?out[key].trim().slice(0,len):'';
    const evidence=value('evidence',600);
    if(!evidence||!text.includes(evidence)||!value('title'))fail(422,'没有可核对的原文依据，请手动补充');
    const person=value('colleague',120);
    return {title:value('title'),topic:Object.hasOwn(topics,out.topic)&&!['delay'].includes(out.topic)?out.topic:'progress',
      activity:['visit','solution','result'].includes(out.activity)?out.activity:'',
      detail:value('detail',3000),next:value('next'),due:day(value('due'),true),evidence,
      projectId,taskId,listId:lists.find(p=>p.id===out.listId)?.id||'',
      colleague:text.includes(person)?person:'',output:value('output'),owner:value('owner',120),party:out.party==='theirs'?'theirs':'ours',promise:out.promise===true};
  }
  function follow(input){
    return inTransaction(db,()=>{
      const clientId=input.data?.clientId||store.edit({kind:'client',requestId:input.requestId,data:{name:input.name}}).id;
      return store.edit({...input,kind:'deal',archive:false,data:{...input.data,clientId}});
    });
  }
  return {...views,prepare,capture,infer,follow,edit:store.edit,route:store.route,
    options:()=>({roles:store.roleList(),channels:store.channelList(),target:target()}),
    saved:({id})=>({report:store.get('report',str(id,64,true))})};
}
export function registerFieldwork(routes,db,shared,sessions,options){
  const service=createFieldwork(db,{...shared,clock:options.clock},{live:options.localRelease&&!options.tryout&&!options.acceptance});
  for(const [name,fn] of Object.entries(service))routes.set('/api/fieldwork/'+name,async({req,res,port,token,send,searchParams})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'请从工作台操作');
    const data=await readBody(req,name==='edit'?1024*1024:128*1024);
    if(!sessions.active(token))fail(401,'请重新连接工作台');
    const result=name==='infer'?await whileConnected(res,signal=>fn(data,port,signal)):fn(data);
    if(!sessions.active(token))fail(401,'请重新连接工作台');
    send(200,result);
  });
}
