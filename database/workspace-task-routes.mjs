import {taskDraft} from './task-draft.mjs';
import {isOpenStatus} from './task-contract.mjs';
import {askAssistant} from './work-assistant.mjs';
import {fail,readBody,whileConnected} from './workspace-request.mjs';

export function registerTaskRoutes(routes,{tasks,catalog,board,modelSettings,intake,organizer,assistant,sales},
  {projectAssist},{offline,localRelease,fixtureMode,projectTarget,withAttachments}){
  const post=(path,command,status=200)=>routes.set('/api/'+path,async context=>{
    if(context.req.method!=='POST')fail(404,'接口不存在');
    const body=await readBody(context.req);
    if(offline&&Object.hasOwn(body,'offline')){
      if(!context.active())fail(401,'请重新登录');
      const {offline:receipt,...payload}=body;
      return context.send(status,offline.run(path,body,()=>command(payload,context),tasks));
    }
    return context.send(status,await command(body,context));
  });
  const create=(path,command)=>post(path,(body,{token})=>({
    task:withAttachments(body,token,()=>command(body))
  }),201);

  create('tasks/create',body=>{
    const {id,status}=body;
    if(status!==undefined&&!isOpenStatus(status))fail(400,'无效的初始任务状态');
    return tasks.create({...taskDraft(catalog,body),...(fixtureMode&&id?{id}:{})});
  });
  create('meetings/task',body=>intake.createMeetingTask(body));
  create('messages/convert',body=>intake.convertMessage(body));
  for(const kind of ['ideas','templates']){
    create('organizer/'+kind+'/task',body=>organizer.fromOrganizer(kind,body));
  }

  const actor=({expectedRevision})=>({expectedRevision,actor:'web'});
  post('tasks/update',(body,{token})=>({
    task:withAttachments(body,token,()=>tasks.update(body.id,body.patch,actor(body)),body.id)
  }));
  if(localRelease&&assistant){
    post('assistant/search',body=>assistant.search(body));
    post('assistant/apply',body=>({task:assistant.apply(body)}));
    post('assistant/ask',(body,{port,res})=>whileConnected(res,signal=>
      askAssistant(modelSettings,{...body,...assistant.verify(body)},port,AbortSignal.any([signal,AbortSignal.timeout(85000)]))));
  }
  post('tasks/brief-target',()=>{
    const route=localRelease&&modelSettings.reportTarget('daily');
    return route?{target:route.target,host:route.host,label:route.label}:{};
  });
  post('tasks/brief',async({target,items},{port})=>{
    if(!localRelease||!target||target!==modelSettings.reportTarget('daily')?.target)fail(409,'请重新确认日报模型');
    if(!Array.isArray(items)||!items.length||items.length>20||items.some(t=>typeof t!=='string'||t.length>400))fail(400,'请核对简报内容');
    const facts=items.map((text,i)=>({ref:String(i+1),text}));
    const result=await modelSettings.assistBrief(target,port,{facts},AbortSignal.timeout(68000));
    const approved=new Map();
    if(Array.isArray(result))for(const r of result){
      if(facts.some(f=>f.ref===r?.ref)&&typeof r.advice==='string'&&r.advice.trim())
        approved.set(r.ref,{ref:r.ref,advice:r.advice.trim().slice(0,180)});
    }
    if(!approved.size)fail(502,'简报缺少可核对的来源');
    return [...approved.values()].slice(0,3);
  });
  post('tasks/apply-reviewed',({items,remember})=>board.applyReviewed(items,remember));
  post('tasks/forget-examples',()=>board.forgetExamples());
  post('tasks/suggest-assignment',({target,title,notes,fields,previewProject},{port})=>{
    if(!localRelease||typeof target!=='string'||target!==projectTarget()?.target)
      fail(409,'归类模型配置已变更，请刷新工作台');
    return board.suggestAssignment({title,notes,fields,previewProject},(input,signal)=>modelSettings.assistAssignment(target,port,input,signal));
  });
  post('tasks/deleted',body=>{
    const page=tasks.deletedPage(body.page);
    if(page.items.length&&sales){
      const projects=new Map(page.items.map(t=>[t.id,tasks.get(t.id)?.projectId]));
      const delivered=new Set(sales.records.all().filter(r=>r.kind==='assignment'&&!r.archived&&r.delivery&&
        projects.get(r.taskId)===r.projectId).map(r=>r.taskId));
      for(const row of page.items)if(delivered.has(row.id))row.deliveryProject=projects.get(row.id);
    }
    return page;
  });
  post('tasks/batch',body=>tasks.batch(body.items));
  post('tasks/transition',body=>({task:tasks.transition(body.id,body.action,{...actor(body),result:body.result})}));
  post('tasks/checklist',body=>({task:tasks.setStep(body.id,body.stepId,body.done,actor(body))}));
  post('tasks/progress',body=>({task:tasks.recordProgress(body.id,body.text,actor(body))}));
  post('board/tasks',body=>({task:board.quickCreate(body)}),201);
  post('board/stage',body=>({task:tasks.moveBoardStage(body.id,body.status,actor(body))}));
  post('board/undo-assignment',body=>board.undoAssignment(body.batchId));
  post('board/assign-unassigned',({target},{port})=>{
    if(target===undefined)return projectAssist?board.assignUnassignedWithModel(projectAssist):board.assignUnassigned();
    if(!localRelease||typeof target!=='string'||target!==projectTarget()?.target)
      fail(409,'归类模型配置已变更，请刷新工作台');
    return board.assignUnassignedWithModel((input,signal)=>modelSettings.assistProject(target,port,input,signal),{timeoutMs:68000});
  });
}
