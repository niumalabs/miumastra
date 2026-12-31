import {isOpenStatus} from './task-contract.mjs';
import {jsonDigest as hash} from './workspace-values.mjs';
import {salesTools,salesRead,salesSubmit,requireAssignment} from './sales-agent.mjs';
import {inTransaction} from './sqlite.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {str,int,day,enumOf,tool,taskFields,pick,paramsFor} from './tool-schema.mjs';

const number=int(Number.MAX_SAFE_INTEGER);
const page={offset:int(Number.MAX_SAFE_INTEGER,0),limit:int(50)};
const period={kind:enumOf('day','week'),date:day};
const writeFields={confirmed:{type:'boolean',const:true},idempotencyKey:{...str(116,8),pattern:'^[a-zA-Z0-9:_-]{8,116}$'}};
function write(description,fields,required){
  return tool(description,{...writeFields,...fields},['confirmed','idempotencyKey',...required],true);
}
const edit=(description,field)=>write(description,{number,expectedRevision:number,[field]:str(2000)},['number','expectedRevision',field]);
const definitions={
  list_tasks:tool('可按 projectId 查询任务，number 为稳定编号，revision 用于并发检查。',{...page,number,projectId:str(240),q:str(120,0),from:day,until:day,status:enumOf('todo','doing','waiting','done','closed')}),
  list_catalog:tool('分页读取可用项目和清单。',page),
  get_report:tool('读取周期内保存的报告稿件。',period,['kind','date']),
  get_report_materials:tool('分页读取周期内的报告素材，不生成或发送报告。',{...period,...page},['kind','date']),
  create_task:write('经用户确认新建任务，重试请复用原幂等键。',{title:str(120),notes:str(1800,0),projectId:str(240),listId:str(240),dueDate:day,dueTime:{...str(5),pattern:'^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'}},['title']),
  get_reminder_settings:tool('读取任务截止提醒和每日简报时间设置，不含渠道凭证。'),
  list_reminders:tool('读取任务和子任务的提醒，不标记已读。',page),
  assign_task:write('确认后给任务指定清单或项目，未提供的字段保持不变。',{number,expectedRevision:number,listId:str(240),projectId:str(240)},['number','expectedRevision']),
  save_report_draft:write('保存报告正文。新稿传版本 0，修改需最新版本。不会发布。',{...period,expectedRevision:int(Number.MAX_SAFE_INTEGER,0),body:str(12000)},['kind','date','expectedRevision','body']),
  record_progress:edit('记录任务进展，未开始任务进入进行中。','progress'),
  complete_task:edit('经确认完成任务，记录实际结果。','result'),
  close_task:edit('经确认关闭任务，记录原因，不计为完成。','result')
};
for(const name of ['complete_task','close_task','save_report_draft','assign_task'])definitions[name].annotations.destructiveHint=true;
const string={type:'string'},optionalText={type:['string','null']};
const entity=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const array=items=>({type:'array',items});
const version={type:'integer',const:1};
const status=enumOf('todo','doing','waiting','done','closed');
const paged=(row,extra={})=>entity({version,...extra,items:array(row),total:int(Number.MAX_SAFE_INTEGER,0),nextOffset:{type:['integer','null']}});
const outputs={
  get_reminder_settings:entity({version,revision:int(Number.MAX_SAFE_INTEGER,0),enabled:{type:'boolean'},deadline:{type:'boolean'},first:int(168),second:int(168),brief:{type:'boolean'},clock:string}),
  list_reminders:paged(entity({number,title:string,kind:string,at:number,readAt:{type:['integer','null']}})),
  save_report_draft:entity({version,id:string,kind:string,periodStart:day,revision:number,replayed:{type:'boolean'}}),
  list_tasks:paged(entity({id:string,number,title:string,notes:string,status,projectId:optionalText,listId:optionalText,
    dueDate:optionalText,dueTime:optionalText,completedDate:optionalText,revision:number,sources:array(string)})),
  list_catalog:paged({type:'object',properties:{id:string,name:string,kind:enumOf('project','list'),status:string},required:['id','name','kind']}),
  get_report:entity({version,report:{anyOf:[{type:'null'},entity({id:string,kind:string,periodStart:day,revision:number,body:string,editedAt:{type:['integer','null']}})]}}),
  get_report_materials:paged(entity({number,title:string,status,projectName:optionalText,occurredOn:day,
    completedInPeriod:{type:'boolean'},closedInPeriod:{type:'boolean'},
    activities:array(entity({kind:string,detail:optionalText,occurredOn:day}))}),
    {kind:enumOf('daily','weekly'),periodStart:day,periodEnd:day})
};
const writeReceipt=entity({version,id:string,number,revision:number,status,replayed:{type:'boolean'}});
for(const [name,spec] of Object.entries(definitions))spec.outputSchema=outputs[name]??writeReceipt;
const salesDefinitions=salesTools(write);
Object.assign(definitions,salesDefinitions);
const problem=code=>{throw Object.assign(Error(code),{agentCode:code});};
function response(value,isError=false){
  const structuredContent={version:1,...value};
  return {isError,content:[{type:'text',text:JSON.stringify(structuredContent)}],...(isError?{}:{structuredContent})};
}
function paginate(rows,{offset=0,limit=20}){
  const items=rows.slice(offset,offset+limit);
  return {items,total:rows.length,nextOffset:offset+items.length<rows.length?offset+items.length:null};
}
export function createAgentTools(db,{tasks,catalog,reports,reminders,notificationSettings,sales,employeeActive=()=>true},clock=Date.now){
  const adapters=createWorkspaceAdapters(db,{clock});
  const sources=db.prepare('SELECT DISTINCT source_kind kind FROM task_sources WHERE task_id=? ORDER BY source_kind');
  const receipt=db.prepare("SELECT detail_json FROM audit_logs WHERE id=? AND operation='agent_write_v1'");
  // Resolve the project from the signed grant, never from the tool's arguments.
  // Lists are shared across projects. Only expose lists used by visible tasks.
  function scopedLists(projectId){
    const used=projectId&&new Set(tasks.list({projectId,includeClosed:true}).map(t=>t.listId));
    return catalog.listLists().filter(l=>!used||used.has(l.id));
  }
  function read(grant,name,a){
    const projectId=grant.sales?.projectId||undefined;
    if(name==='list_assignments'&&!employeeActive())problem('NOT_ALLOWED');
    if(Object.hasOwn(salesDefinitions,name))return salesRead(sales,grant,name,a);
    if(name==='list_tasks'){
      for(const date of [a.from,a.until]){
        if(date!==undefined&&(!Number.isFinite(Date.parse(date))||date<'0001-01-01'||new Date(date).toISOString().slice(0,10)!==date))problem('INVALID_INPUT');
      }
      if(a.from&&a.until&&a.from>a.until)problem('INVALID_INPUT');
      if(projectId&&a.projectId&&projectId!==a.projectId)problem('NOT_ALLOWED');
      const target=projectId||a.projectId;
      const tasksFound=a.number?[tasks.getByNumber(a.number)]:tasks.list({projectId:target,includeClosed:true});
      const result=paginate(tasksFound.filter(t=>t&&t.deletedAt===null&&(!target||t.projectId===target)&&(!a.status||a.status===t.status)&&
        (!a.from||t.dueDate&&t.dueDate>=a.from)&&(!a.until||t.dueDate&&t.dueDate<=a.until)&&
        (!a.q||t.title.toLowerCase().includes(a.q.toLowerCase()))),a);
      result.items=result.items.map(t=>({...pick(t,taskFields),sources:sources.all(t.id).map(s=>s.kind)}));
      return result;
    }
    if(name==='get_reminder_settings')return notificationSettings.read();
    if(name==='list_reminders')return paginate(reminders.list(projectId?tasks.list({projectId}):undefined).map(r=>pick(r,['number','title','kind','at','readAt'])),a);
    if(name==='list_catalog'){
      return paginate([...catalog.listProjects().filter(p=>!projectId||p.id===projectId).map(p=>({kind:'project',...pick(p,['id','name','status'])})),
        ...scopedLists(projectId).map(l=>({kind:'list',...pick(l,['id','name'])}))],a);
    }
    if(name==='get_report')return {report:pick(reports.getReport(a.kind,a.date),['id','kind','periodStart','revision','body','editedAt'])??null};
    const {items,...period}=reports.getMaterials(a.kind,a.date);
    const result=paginate(projectId?items.filter(row=>row.projectId===projectId):items,a);
    result.items=result.items.map(row=>({...pick(row,['number','title','status','projectName','occurredOn','completedInPeriod','closedInPeriod']),
      activities:row.activities.map(event=>pick(event,['kind','detail','occurredOn']))}));
    return {...period,...result};
  }
  function apply(grant,name,a){
    const {agent}=grant;
    const projectId=grant.sales?.projectId;
    if(projectId&&a.projectId!==undefined&&a.projectId!==projectId)problem('NOT_ALLOWED');
    const {confirmed,idempotencyKey,...fields}=a;
    const id='agent:v1:'+hash([agent,idempotencyKey]);
    const signature=hash([name,fields]);
    const old=receipt.get(id);
    if(old){
      if(name==='submit_assignment')requireAssignment(sales,grant,a.id);
      const previous=JSON.parse(old.detail_json);
      if(projectId&&name!=='submit_assignment'){
        const original=previous.receipt.number&&tasks.getByNumber(previous.receipt.number);
        if(!original||original.deletedAt!==null||original.id!==previous.receipt.id||original.projectId!==projectId||
           previous.projectId!==projectId)problem('NOT_ALLOWED');
      }
      if(previous.signature!==signature)problem('KEY_CONFLICT');
      return {...previous.receipt,replayed:true};
    }
    if(name==='submit_assignment'){
      if(!employeeActive())problem('NOT_ALLOWED');
      const result=salesSubmit(sales,grant,a);
      db.prepare("INSERT INTO audit_logs VALUES(?,'agent_write_v1','assignment',?,?,?)")
        .run(id,result.id,clock(),JSON.stringify({agent,name,signature,receipt:result}));
      return {...result,replayed:false};
    }
    if(name==='save_report_draft'){
      const saved=reports.saveReport({kind:a.kind,day:a.date,body:a.body,expectedRevision:a.expectedRevision});
      const result=pick(saved,['id','kind','periodStart','revision']);
      db.prepare("INSERT INTO audit_logs VALUES(?,'agent_write_v1','report',?,?,?)")
        .run(id,saved.id,clock(),JSON.stringify({agent,name,signature,receipt:result}));
      return {...result,replayed:false};
    }
    if(projectId&&a.listId&&!scopedLists(projectId).some(l=>l.id===a.listId))problem('NOT_ALLOWED');
    let task;
    if(name==='create_task'){
      if(projectId){
        fields.projectId=projectId;
        fields.listId??=null; // Do not infer an unrelated workspace list.
      }
      const result=adapters.acceptDraft({kind:'mcp',scope:'agent:'+agent,id,confirmed,draft:fields});
      if(result.state!=='created')problem('SOURCE_CONFLICT');
      task=result.task;
    }else{
      const current=tasks.getByNumber(a.number);
      if(!current||current.deletedAt!==null||projectId&&current.projectId!==projectId)problem('NOT_FOUND');
      if(current.revision!==a.expectedRevision)problem('REVISION_CONFLICT');
      if(!isOpenStatus(current.status))problem('TASK_NOT_OPEN');
      const options={actor:'mcp:'+agent,expectedRevision:a.expectedRevision};
      if(name==='assign_task'){
        if(!a.projectId&&!a.listId)problem('INVALID_INPUT');
        if(a.projectId&&!catalog.listProjects().some(p=>p.id===a.projectId&&['active','planned'].includes(p.status)))problem('INVALID_INPUT');
        if(a.listId&&!catalog.listLists().some(l=>l.id===a.listId&&!l.archivedAt))problem('INVALID_INPUT');
        const patch={};
        if(a.projectId)patch.projectId=a.projectId;
        if(a.listId)patch.listId=a.listId;
        task=tasks.update(current.id,patch,options);
      }else task=name==='record_progress'?tasks.recordProgress(current.id,a.progress,options):
        tasks.transition(current.id,name==='close_task'?'close':'complete',{...options,result:a.result});
    }
    if(projectId&&task.projectId!==projectId)problem('NOT_ALLOWED');
    const result=pick(task,['id','number','revision','status']);
    db.prepare("INSERT INTO audit_logs VALUES(?,'agent_write_v1','task',?,?,?)")
      .run(id,task.id,clock(),JSON.stringify({agent,name,signature,receipt:result,projectId:task.projectId}));
    return {...result,replayed:false};
  }
  function tools(grant){
    const projectId=grant.sales?.projectId;
    if(projectId&&!catalog.listProjects().some(p=>p.id===projectId))return [];
    return Object.entries(definitions).filter(([name,def])=>
      Object.hasOwn(salesDefinitions,name)?!!(sales&&grant.sales&&(def.annotations.readOnlyHint?grant.allowedReads:grant.allowedWrites)?.includes(name)):
      // Persistent grants list individual tools. New tools require a new scope.
      grant.allowedReads?(def.annotations.readOnlyHint?grant.allowedReads:grant.allowedWrites).includes(name):
      name==='assign_task'?grant.assign===true:
      (name==='list_reminders'||name==='get_reminder_settings')?grant.reminders===true:
      name==='save_report_draft'?grant.drafts===true&&grant.reports:
      def.annotations.readOnlyHint?
      (!name.startsWith('get_report')||grant.reports):grant.write).map(([name,def])=>({name,...def}));
  }
  function call(grant,name,args){
    const spec=tools(grant).find(t=>t.name===name);
    if(!spec)return response({error:'NOT_ALLOWED'},true);
    let a;
    try{a=paramsFor(spec.inputSchema,args);}catch{return response({error:'INVALID_INPUT'},true);}
    try{
      const result=spec.annotations.readOnlyHint?read(grant,name,a):inTransaction(db,()=>apply(grant,name,a));
      return response(result);
    }catch(error){
      const code=error.agentCode??({400:'INVALID_INPUT',403:'NOT_ALLOWED',404:'NOT_FOUND',409:'CONFLICT'})[error.status]??'UNAVAILABLE';
      return response({error:code},true);
    }
  }
  return {tools,call};
}
