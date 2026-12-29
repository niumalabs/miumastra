import {beijing,day,shiftDay,phaseNames,topics,str} from './sales-fields.mjs';
import {basisStatus} from './sales-records.mjs';
import {fail} from './workspace-request.mjs';
import {rankCards} from './fieldwork-store.mjs';

const open=t=>['todo','doing','waiting'].includes(t.status);
const when=r=>r.data.when||beijing(r.updatedAt);
const categories={visit:'客户拜访',solution:'方案交流',poc:'技术验证',bid:'投标',result:'成果'};
const category=r=>['poc','bid'].includes(r.kind)?r.kind:r.kind==='log'?r.data.activity||'':r.kind==='promise'&&r.phase==='confirmed'?'result':'';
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
export function fieldViews({catalog,tasks,sales,assistant,clock=Date.now},store,db){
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
  function overview({compact=false,q='',projectId='',scope=''}={}){
    const reports=()=>store.list('report').filter(r=>!r.archived).map(({id,title,version,updatedAt,periodKey,audienceKey,projectId,period,audience})=>({id,title,version,updatedAt,periodKey,audienceKey,projectId,period,audience}));
    if(scope==='reports')return {reports:reports(),pipeline:catalog.listProjects().map(p=>({projectId:p.id,name:p.name}))};
    if(scope==='routing')return {roles:store.roleList(),channels:store.channelList()};

    const {today,projects,names,list,entries}=context();
    const assignments=entries.filter(r=>r.kind==='assignment'&&(!projectId||projectId===r.projectId));
    if(scope==='board')return {assignments:assignments.map(({id,projectId,title,taskId,phase})=>({id,projectId,title,taskId,phase}))};
    const work=list.filter(open),done=list.filter(t=>t.status==='done'&&t.completedDate===today);
    const suggestions=[];
    const add=(priority,tag,title,pid,reason,entry='',number=0)=>suggestions.push({priority,tag,title,projectId:pid||'',project:names.get(pid)||'',reason,entry,number});
    for(const r of entries){
      if(r.kind==='promise'&&['open','delivered'].includes(r.phase)){
        const check=basisStatus(r,entries)?.changed;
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
    const deals=store.list('deal').filter(d=>!d.archived&&names.has(d.projectId));
    const grouped=(rows,key)=>{
      const map=new Map();
      for(const row of rows){
        const id=key(row);
        if(!map.has(id))map.set(id,[]);
        map.get(id).push(row);
      }
      return id=>map.get(id)||[];
    };
    const byProject=grouped(entries,r=>r.projectId),byTask=grouped(list,t=>t.projectId);
    const pipeline=projects.filter(p=>scope!=='project'||p.id===projectId).map(p=>{
      const history=byProject(p.id);
      const active=byTask(p.id).filter(open);
      const deal=deals.find(d=>d.projectId===p.id);
      const latest=[...history.map(when),...byTask(p.id).map(t=>time(t.updatedAt||t.createdAt)),time(deal?.updatedAt),time(p.updatedAt||p.createdAt)].sort().pop()||'';
      const late=active.filter(t=>t.dueDate&&t.dueDate<today).length;
      const stalled=!!latest&&latest<=shiftDay(today,-14);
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
      const progress=[...entries.filter(r=>r.kind==='log'&&when(r)===today).map(r=>r.title),...progressRows(today,today).map(r=>r.title+' · '+r.detail.slice(0,180))];
      return {...summary,next,progress};
    }
    const cards=store.activeCards(today),project=projects.find(p=>p.id===projectId);
    const query=str(q,240);
    const related=project?[project.name,project.summary,...entries.filter(r=>r.projectId===projectId).slice(0,8).map(r=>r.title)].join(' '):'';
    const all=store.list('card').filter(r=>!r.archived);
    const knowledge={cards:query?rankCards(cards,query):all,recommended:related?rankCards(cards,related).slice(0,5):[],
      expired:all.filter(c=>c.expiry&&c.expiry<today).length,
      reusable:entries.filter(r=>r.kind==='retro'&&r.data.reusable&&(!projectId||projectId===r.projectId)).map(r=>({id:r.id,title:r.title,body:r.data.reusable}))};
    if(scope==='library')return {today,pipeline:pipeline.map(({projectId,name})=>({projectId,name})),...knowledge};
    return {...summary,pipeline,clients:store.list('client').filter(c=>!c.archived),roles:store.roleList(),channels:store.channelList(),
      ...knowledge,assignments:assignments.map(r=>sales.records.view(r,false)),reports:reports()};
  }
  function report({period,date,audience,projectId='',template=''}){
    const {start,end,prior}=interval(period,date);
    const {entries,list,names}=context();
    const audienceName={owner:'个人复盘',lead:'领导汇报',team:'部门汇报',client:'客户项目',custom:'自定义汇报'}[audience];
    if(!Object.hasOwn({owner:1,lead:1,team:1,client:1,custom:1},audience)||audience==='client'&&!projectId||projectId&&!names.has(projectId))fail(400,'请核对汇报对象和项目');
    const material=[];
    for(const r of entries){
      if(projectId&&r.projectId!==projectId||when(r)<prior||when(r)>end)continue;
      if(audience==='client'&&!(r.kind==='promise'&&r.phase==='confirmed'))continue;
      if(!['log','promise','poc','bid'].includes(r.kind)||r.phase==='cancelled')continue;
      const topic=category(r),tag=topics[r.data.topic]||phaseNames[r.phase];
      material.push({id:r.id,projectId:r.projectId,version:r.version,date:when(r),kind:r.kind,title:r.title,tag,topic,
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
    const body=[title,start+' 至 '+end];
    if(audience!=='client'){
      body.push('本期 '+sources.length+' 条记录，上期 '+(material.length-sources.length)+' 条');
      const active=stats.filter(s=>s.current||s.previous);
      if(active.length)body.push(active.map(s=>s.label+' '+s.current+'（上期 '+s.previous+'）').join('，'));
    }
    if(audience==='team'){
      const projects=new Set(sources.map(s=>s.projectId));
      body.push('项目分布',[...projects].map(id=>(names.get(id)||'未分配')+' '+sources.filter(s=>s.projectId===id).length+' 条').join('，')||'暂无项目进展');
    }
    const sections=audience==='lead'?['需协调','风险','进展','下一步']:['进展','风险','下一步','需协调'];
    const pattern=audience==='custom'?str(template,2000,true):'';
    if(pattern&&!sections.some(k=>pattern.includes('{'+k+'}')))fail(400,'模板需要至少一个栏目占位符');
    const columns=new Map();
    for(const section of sections){
      const rows=sources.filter(r=>r.section===section);
      const lines=rows.map(r=>'• '+r.date+' '+(names.get(r.projectId)||'')+' '+r.tag+' · '+r.title+(audience==='client'?'':' 〔'+(sources.indexOf(r)+1)+'〕'));
      if(pattern)columns.set(section,lines.join('\n')||'暂无记录');
      else if(rows.length)body.push('',audience==='client'?'已验收事项':section,...lines);
    }
    if(pattern)body.push('',pattern.replace(/\{(进展|风险|下一步|需协调)\}/g,(_,section)=>columns.get(section)));
    if(body.join('\n').length>70000)fail(400,'正文超过 7 万字，请缩小汇报范围');
    return {title,periodKey:period,audienceKey:audience,projectId,period:start+' 至 '+end,audience:audienceName,body:body.join('\n'),stats,sources};
  }
  return {overview,report};
}
