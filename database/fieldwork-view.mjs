import {taskIsOpen as open} from './task-contract.mjs';
import {beijing,day,shiftDay,phaseNames,topics,str} from './sales-fields.mjs';
import {basisLookup} from './sales-records.mjs';
import {fail} from './workspace-request.mjs';
import {rankCards,validateLayout} from './fieldwork-store.mjs';

const when=r=>r.data.when||beijing(r.approvedAt||r.updatedAt);
const categories={visit:'客户拜访',solution:'方案交流',poc:'技术验证',bid:'投标',result:'成果'};
const category=r=>['poc','bid'].includes(r.kind)?r.kind:r.kind==='log'?r.data.activity||'':(r.kind==='promise'&&r.phase==='confirmed'||r.kind==='assignment'&&r.phase==='approved')?'result':'';
const time=ms=>ms?beijing(ms):'';
export function interval(period,d){
  day(d);
  if(period==='day')return {start:d,end:d,prior:shiftDay(d,-1)};
  if(period==='week'){
    const start=shiftDay(d,-((new Date(d).getUTCDay()+6)%7));
    return {start,end:shiftDay(start,6),prior:shiftDay(start,-7)};
  }
  const year=Number(d.slice(0,4)),m=Number(d.slice(5,7))-1;
  const size={month:1,quarter:3,year:12}[period];
  if(!Number.isInteger(size))fail(400,'请选择月份、季度或年度');
  const first=m-m%size,ym=n=>new Date(Date.UTC(year,n,1)).toISOString().slice(0,10);
  return {start:ym(first),end:shiftDay(ym(first+size),-1),prior:ym(first-size)};
}
export function fieldViews({catalog,tasks,sales,assistant,employeeDispatch,clock=Date.now},store,db){
  function context(){
    const projects=catalog.listProjects(),names=new Map(projects.map(p=>[p.id,p.name]));
    const list=tasks.list({includeClosed:true}),members=new Map(list.map(t=>[t.id,t.projectId]));
    const entries=sales.records.all().filter(r=>!r.archived&&r.data.visibility!=='personal'&&names.has(r.projectId)&&(!r.taskId||members.get(r.taskId)===r.projectId));
    const replaced=new Set(entries.map(r=>r.data.supersedes).filter(Boolean));
    return {today:beijing(clock()),projects,names,list,entries:entries.filter(r=>!replaced.has(r.id))};
  }
  function progressRows(start,end,projectId=''){
    return db.prepare(`SELECT t.id,t.project_id AS projectId,t.revision,t.title,a.detail,a.occurred_at AS at
      FROM task_activities a JOIN tasks t ON a.task_id=t.id
      WHERE t.deleted_at IS NULL AND a.kind='progress' AND a.actor NOT LIKE 'sales/%'
      AND a.occurred_at>=? AND a.occurred_at<? AND (?='' OR t.project_id=?)
      ORDER BY a.occurred_at DESC`).all(Date.parse(start+'T00:00:00+08:00'),Date.parse(end+'T00:00:00+08:00')+86400000,projectId,projectId);
  }
  function overview({compact=false,q='',projectId='',taskId='',scope='',deleted=false,audience=''}={}){
    if(scope==='task'){
      const task=taskId&&tasks.get(str(taskId,240,true));
      if(!projectId||!task||!!task.deletedAt!==(deleted===true)||task.projectId!==projectId)return {assignments:[]};
      const assignments=sales.records.all(projectId)
        .filter(r=>!r.archived&&r.kind==='assignment'&&r.taskId===taskId&&(!deleted||r.delivery))
        .sort((a,b)=>b.updatedAt-a.updatedAt)
        .map(r=>({id:r.id,title:r.title,phase:r.phase,label:phaseNames[r.phase],due:r.data.due,
          recipient:r.data.target==='agent'?r.data.role||r.data.channel||r.data.owner:r.data.owner,
          agent:r.data.target==='agent',mode:r.data.mode,channel:r.data.channel,
          delivery:r.delivery||'',...(r.run?{files:r.files,run:r.run}:{}),execution:employeeDispatch?.state(r),version:r.delivery?r.deliveryVersion||1:0}));
      return {assignments};
    }
    const reports=()=>store.list('report').filter(r=>!r.archived).map(({id,title,version,updatedAt,periodKey,audienceKey,projectId,period,audience})=>({id,title,version,updatedAt,periodKey,audienceKey,projectId,period,audience}));
    if(scope==='reports')return {reports:reports(),...(audience?{rules:store.reportRules({audience})}:{}),pipeline:catalog.listProjects().map(p=>({projectId:p.id,name:p.name}))};
    if(scope==='routing')return {roles:store.roleList(),channels:store.channelList()};

    const {today,projects,names,list,entries}=context();
    const assignments=entries.filter(r=>r.kind==='assignment'&&(!projectId||projectId===r.projectId));
    if(scope==='board')return {assignments:assignments.map(r=>({id:r.id,projectId:r.projectId,title:r.title,
      taskId:r.taskId,phase:r.phase,mode:r.data.mode,hasDelivery:!!r.delivery,execution:employeeDispatch?.state(r)}))};
    const work=list.filter(open),done=list.filter(t=>t.status==='done'&&t.completedDate===today);
    const suggestions=[],lookupBasis=basisLookup(entries);
    const add=(priority,tag,title,pid,reason,entry='',number=0)=>suggestions.push({priority,tag,title,projectId:pid||'',project:names.get(pid)||'',reason,entry,number});
    for(const r of entries){
      if(r.kind==='promise'&&['open','delivered'].includes(r.phase)){
        const check=lookupBasis(r)?.changed;
        const due=r.phase==='delivered'?r.data.check:r.data.due;
        if(check||due&&due<=shiftDay(today,2)||r.data.check&&r.data.check<=today)
          add(check?0:1,check?'承诺变化':'跟进承诺',r.title,r.projectId,check?'依据已更新，请先复核':r.data.owner+' · '+(r.phase==='delivered'?'待验收':'交付 ' +due),r.id);
      }
      if(r.kind==='assignment'&&r.phase==='submitted')add(1,'审核成果',r.title,r.projectId,r.data.owner,r.id);
    }
    for(const t of work){
      const date=t.startDate||t.dueDate;
      if(t.projectId&&date===today&&(t.startTime||/拜访|交流|评审|会议|沟通|汇报/.test(t.title)))add(1,'会前准备',t.title,t.projectId,(t.startTime||'今天')+' · 查看共识和待确认问题');
      else if(t.status==='waiting'||t.dueDate&&t.dueDate<=today)add(2,t.status==='waiting'?'等待反馈':'待完成',t.title,t.projectId,t.dueDate?'截止 '+t.dueDate:'确认下一步','',t.number);
    }
    const projectKey=row=>row.projectId;
    const byProject=Map.groupBy(entries,projectKey),byTask=Map.groupBy(list,projectKey);
    const deals=new Map();
    for(const d of store.list('deal')){
      if(!d.archived&&names.has(d.projectId)&&!deals.has(d.projectId))deals.set(d.projectId,d);
    }
    const stalledBefore=shiftDay(today,-14);
    const pipeline=projects.filter(p=>scope!=='project'||p.id===projectId).map(p=>{
      const history=byProject.get(p.id)??[],projectTasks=byTask.get(p.id)??[];
      const active=projectTasks.filter(open),deal=deals.get(p.id);
      const latest=[...history.map(when),...projectTasks.map(t=>time(t.updatedAt||t.createdAt)),
        time(deal?.updatedAt),time(p.updatedAt||p.createdAt)].reduce((max,d)=>d>max?d:max,'');
      const late=active.filter(t=>t.dueDate&&t.dueDate<today).length;
      const stalled=!!latest&&latest<=stalledBefore;
      const closed=deal?['成交','失单','暂停'].includes(deal.stage):['done','completed','paused'].includes(p.status);
      const risk=history.some(r=>r.kind==='promise'&&r.phase==='open'&&r.data.due<today)||!!(deal?.due&&deal.due<today);
      const health=closed?'已结束或暂停':risk||late?'有逾期':stalled?'跟进停滞':latest?'推进中':'待记录';
      if(!closed&&(stalled&&active.length||deal?.due&&deal.due<=today))add(3,'项目跟进',p.name,p.id,deal?.next||'上次更新 '+latest);
      return {projectId:p.id,name:p.name,health,latest,late,count:active.length,deal,
        timeline:compact||scope&&scope!=='project'?[]:history.map(r=>({id:r.id,title:r.title,kind:r.kind,date:when(r),label:topics[r.data.topic]||phaseNames[r.phase]})).sort((a,b)=>b.date.localeCompare(a.date))};
    });
    suggestions.sort((a,b)=>a.priority-b.priority||a.reason.localeCompare(b.reason));
    const at=clock(),evening=new Date(at+28800000).getUTCHours()>=17;
    const summary={today,evening,done:done.map(t=>t.title),waiting:work.filter(t=>t.status==='waiting').length,
      pending:work.filter(t=>t.dueDate&&t.dueDate<=today||t.startDate===today).map(t=>t.title),suggestions};
    if(compact)return summary;
    if(scope==='project'){
      const item=pipeline[0];
      if(!item)fail(404,'项目不存在');
      const local=progressRows(shiftDay(today,-365),today,projectId).slice(0,40);
      item.timeline.push(...local.map(r=>({id:r.id,title:r.title+' · '+r.detail.slice(0,100),kind:'task',date:time(r.at),label:'进展'})));
      // Only include sources linked to this project through tasks. Mentions alone are insufficient.
      for(const kind of ['meeting','message']){
        const {items}=assistant.search({projectId,kind},{source:true,strict:true});
        for(const r of items)item.timeline.push({kind,id:r.id,date:r.date,group:r.group,page:r.page,
          label:kind==='meeting'?'听记':'消息',title:kind==='meeting'?r.title:r.title+' · '+r.excerpt.replace(/\s+/g,' ').slice(0,80)});
      }
      item.timeline.sort((a,b)=>b.date.localeCompare(a.date));
      return {pipeline,clients:store.list('client').filter(c=>!c.archived)};
    }
    if(scope==='review'){
      const tomorrow=shiftDay(today,1);
      const next=work.filter(t=>t.dueDate===tomorrow||t.startDate===tomorrow).map(t=>t.title);
      const progress=[...entries.filter(r=>(r.kind==='log'||r.kind==='assignment'&&r.phase==='approved')&&when(r)===today).map(r=>r.title),...progressRows(today,today).map(r=>r.title+' · '+r.detail.slice(0,180))];
      return {...summary,next,progress};
    }
    const cards=store.activeCards(today),project=projects.find(p=>p.id===projectId);
    const query=str(q,240);
    const related=project?[project.name,project.summary,...entries.filter(r=>r.projectId===projectId).slice(0,8).map(r=>r.title)].join(' '):'';
    const all=store.list('card').filter(r=>!r.archived);
    const knowledge={cards:query?rankCards(cards,query):all,recommended:related?rankCards(cards,related).slice(0,5):[],
      expired:all.filter(c=>c.expiry&&c.expiry<today).length,
      reusable:entries.filter(r=>(!projectId||projectId===r.projectId)&&(r.kind==='retro'&&r.data.reusable||r.kind==='assignment'&&r.phase==='approved'&&r.delivery))
        .map(r=>({id:r.id,title:(r.kind==='assignment'?'已采纳 · ':'')+r.title,body:r.data.reusable||r.delivery}))};
    if(scope==='library')return {today,pipeline:pipeline.map(({projectId,name})=>({projectId,name})),...knowledge};
    return {...summary,pipeline,clients:store.list('client').filter(c=>!c.archived),roles:store.roleList(),channels:store.channelList(),
      ...knowledge,assignments:assignments.map(r=>sales.records.view(r,false)),reports:reports()};
  }
  function report({period,date,audience,projectId='',template,expectedRuleVersion}){
    const {start,end,prior}=interval(period,date);
    const {entries,list,names}=context();
    const audienceName={owner:'个人复盘',lead:'领导汇报',team:'部门汇报',client:'客户项目',custom:'自定义汇报'}[audience];
    if(!Object.hasOwn({owner:1,lead:1,team:1,client:1,custom:1},audience)||audience==='client'&&!projectId||projectId&&!names.has(projectId))fail(400,'请核对汇报对象和项目');
    const material=[];
    for(const r of entries){
      if(projectId&&r.projectId!==projectId||when(r)<prior||when(r)>end)continue;
      if(audience==='client'&&!(r.kind==='promise'&&r.phase==='confirmed'))continue;
      if(!['log','promise','poc','bid'].includes(r.kind)&&!(r.kind==='assignment'&&r.phase==='approved')||r.phase==='cancelled')continue;
      const topic=category(r),tag=topics[r.data.topic]||phaseNames[r.phase];
      material.push({id:r.id,projectId:r.projectId,version:r.version,date:when(r),kind:r.kind,title:r.kind==='assignment'?(r.title+' · '+r.review).slice(0,340):r.title,tag,topic,
        section:r.data.topic==='risk'||r.data.topic==='delay'?'风险':r.data.topic==='help'?'需协调':r.data.topic==='plan'||r.phase==='open'?'下一步':'进展'});
    }
    if(audience!=='client')for(const t of list){
      if(t.status!=='done'||!t.completedDate||t.completedDate<prior||t.completedDate>end||projectId&&t.projectId!==projectId)continue;
      material.push({id:t.id,projectId:t.projectId||'',date:t.completedDate,kind:'task',version:String(t.revision),title:t.title.slice(0,340),tag:'完成',topic:'result',section:'进展'});
    }
    if(audience!=='client')for(const r of progressRows(prior,end,projectId)){
      material.push({id:r.id,projectId:r.projectId||'',date:time(r.at),kind:'task',version:String(r.revision),title:(r.title+' · '+r.detail).slice(0,340),tag:'进展',topic:'',section:'进展'});
    }
    const sources=material.filter(r=>r.date>=start).sort((a,b)=>b.date.localeCompare(a.date));
    if(sources.length>500)fail(400,'超过 500 条来源，请按项目或更短周期生成');
    const stats=Object.entries(categories).map(([key,label])=>({label,current:sources.filter(r=>r.topic===key).length,previous:material.filter(r=>r.date<start&&r.topic===key).length}));
    const title=[names.get(projectId),period==='day'?date+' 日报':period==='week'?start+' 周报':start.slice(0,4)+' 年'+(period==='month'?' '+Number(start.slice(5,7))+' 月':period==='quarter'?' 第 '+Math.ceil(Number(start.slice(5,7))/3)+' 季度':'度'),audienceName].filter(Boolean).join(' · ');
    const rules=store.reportRules({audience});
    if(expectedRuleVersion!==undefined&&expectedRuleVersion!==rules.version)fail(409,'汇报要求已更新，请刷新后生成');
    // Older clients supply a one-off custom template, also on other audiences where it must be ignored.
    const pattern=audience==='custom'&&template!==undefined?validateLayout(audience,template):rules.template;
    const body=[title,start+' 至 '+end];
    const columns=new Map();
    const lines=rows=>rows.map(r=>'• '+r.date+' '+(names.get(r.projectId)||'')+' '+r.tag+' · '+r.title+(audience==='client'?'':' 〔'+(sources.indexOf(r)+1)+'〕')).join('\n');
    if(audience==='client'){
      columns.set('已验收事项',lines(sources));
    }else{
      const active=stats.filter(s=>s.current||s.previous);
      const totals=['本期 '+sources.length+' 条记录，上期 '+(material.length-sources.length)+' 条'];
      if(active.length)totals.push(active.map(s=>s.label+' '+s.current+'（上期 '+s.previous+'）').join('，'));
      columns.set('统计',totals.join('\n'));
      const projects=new Set(sources.map(s=>s.projectId));
      columns.set('项目分布',[...projects].map(id=>(names.get(id)||'未分配')+' '+sources.filter(s=>s.projectId===id).length+' 条').join('，')||'暂无项目进展');
      for(const section of ['进展','风险','下一步','需协调'])columns.set(section,lines(sources.filter(r=>r.section===section)));
    }
    // Hide empty default sections. Text and headings explicitly saved by the user stay intact.
    const blocks=pattern.split('\n\n').filter(block=>rules.customized||audience==='custom'||audience==='client'||!/^(.+)\n\{\1\}$/.test(block)||columns.get(block.split('\n')[0]));
    body.push(blocks.join('\n\n').replace(/\{([^{}]+)\}/g,(_,key)=>columns.get(key)||'暂无记录'));
    if(body.join('\n').length>70000)fail(400,'正文超过 7 万字，请缩小汇报范围');
    return {title,periodKey:period,audienceKey:audience,projectId,period:start+' 至 '+end,audience:audienceName,body:body.join('\n'),stats,sources};
  }
  function reportReceipt(){
    const latest=db.prepare(`SELECT substr(schedule_key,instr(schedule_key,':')+1) AS date,state,
      CASE WHEN failure_code='WECHAT_REJECTED' THEN 1 ELSE 0 END AS rejected
      FROM notifications WHERE channel='weixin' AND schedule_key GLOB ? AND attempted_at IS NOT NULL
      ORDER BY attempted_at DESC,id DESC LIMIT 1`);
    return {daily:latest.get('daily:????-??-??')||null,brief:latest.get('brief:????-??-??')||null};
  }
  return {overview,report,reportReceipt};
}
