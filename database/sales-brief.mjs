import {taskIsOpen as open} from './task-contract.mjs';
import {fail} from './workspace-request.mjs';
import {beijing,day,shiftDay,hashOf} from './sales-fields.mjs';
import {basisLookup} from './sales-records.mjs';
import rules from '../dist/intake-rules.js';

const byDue=(a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')||a.number-b.number;
const clip=(s,n=90)=>s.length>n?s.slice(0,n)+'…':s;
const due=r=>r.phase==='delivered'?r.data.check||r.data.due:
  [r.data.check,r.data.due].filter(Boolean).sort()[0]||'';
const lapsed=(r,today)=>r.data.expiry&&r.data.expiry<today;

function attention(r,today,lookupBasis){
  const date=due(r);
  if(r.data.basisId&&['open','delivered'].includes(r.phase)&&lookupBasis(r)?.changed)return {reason:'承诺依据有变',date,priority:0};
  if(r.kind==='bid'&&lapsed(r,today))return {reason:'证明过期',date:r.data.expiry,priority:0};
  if(r.phase==='submitted')return {reason:'成果待审阅',date,priority:1};
  if(r.phase==='tested')return {reason:'实测待确认',date,priority:1};
  if(r.phase==='delivered'&&(!r.data.check||date<=today))return {reason:'跟进验收',date,priority:1};
  if(['open','offered','accepted','rework','planned','draft'].includes(r.phase)&&date&&date<=today)
    return {reason:date===r.data.check?'到期复查':date<today?'已逾期':'今日到期',date,priority:date<today?0:2};
  return null;
}

export function createSalesBrief(db,{tasks,catalog,reports,records,sources,clock=Date.now}){
  function focus(){
    const today=beijing(clock()),projects=new Map(catalog.listProjects().map(p=>[p.id,p.name]));
    const items=[];
    const entries=records.all(),lookupBasis=basisLookup(entries);
    for(const r of entries){
      const item=!r.archived&&attention(r,today,lookupBasis);
      if(item)items.push({...item,id:r.id,kind:r.kind,projectId:r.projectId,projectName:projects.get(r.projectId),title:r.title});
    }
    items.sort((a,b)=>a.priority-b.priority||a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    return {today,total:items.length,items:items.slice(0,3)};
  }
  const sizes={progress:3,latest:4,materials:4,next:8,promises:12};
  function briefPage({projectId,section,page}){
    if(typeof section!=='string'||!Object.hasOwn(sizes,section)||!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(page*sizes[section]))
      fail(400,'请核对简报分组和页码');
    return brief({projectId},{section,page});
  }
  function brief({projectId},{external=false,entries,prepared,includeTasks=true,section,page=1}={}){
    const p=records.project(projectId),today=beijing(clock());
    const members=external?new Set(tasks.list({projectId,includeClosed:true}).map(t=>t.id)):null;
    const needsRecords=!section||section==='latest'||section==='promises';
    const list=(!needsRecords?[]:entries??records.all(projectId)).filter(r=>!r.archived&&r.data.visibility!=='personal'&&(!external||!r.taskId||members.has(r.taskId)));
    const lookupBasis=basisLookup(list);
    const replaced=new Set(list.map(r=>r.data.supersedes).filter(Boolean));
    const active=includeTasks&&(!section||section==='next')?tasks.list({projectId}).filter(open).sort(byDue):[];
    const notes=list.filter(r=>r.kind==='log'&&r.data.when<=today&&!replaced.has(r.id)).sort((a,b)=>b.data.when.localeCompare(a.data.when)||b.updatedAt-a.updatedAt);
    const profile=list.find(r=>r.kind==='profile')?.data||{};
    const milestones=list.filter(r=>r.kind==='promise'&&['open','delivered'].includes(r.phase))
      .sort((a,b)=>due(a).localeCompare(due(b)));
    const needs=notes.filter(r=>r.data.topic==='need'),decisions=notes.filter(r=>r.data.topic==='decision');
    const risks=notes.filter(r=>['delay','risk','help'].includes(r.data.topic));
    // First pages are part of the local summary. Later requests return only the
    // selected section. External briefs never include manually linked excerpts.
    const totals={};
    function read(key){
      const size=sizes[key],start=(page-1)*size,end=start+size;
      const lookup=(kind,offset=start)=>sources.briefWindow(projectId,today,kind,offset,end);
      if(key==='latest'){
        const meetings=lookup('meeting',0),messages=lookup('message',0);
        const rows=[...meetings.items,...messages.items];
        let count=meetings.total+messages.total;
        if(!external){
          prepared??=sources.prepare(list.flatMap(r=>r.refs));
          const seen=new Set();
          for(const r of list)for(const ref of sources.resolve(projectId,r.refs,false,prepared,{withTime:true})){
            const id=ref.kind+':'+ref.id;
            if(ref.stale||!ref.unlinked||!ref.date||ref.date>today||seen.has(id))continue;
            seen.add(id);
            rows.push({...ref,excerpt:ref.quote});
            count++;
          }
        }
        totals[key]=count;
        return rows.sort((a,b)=>b.at-a.at||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id)).slice(start,end);
      }
      if(key==='progress'||key==='materials'){
        const batch=lookup(key==='progress'?'progress':'attachment');
        totals[key]=batch.total;
        return batch.items;
      }
      if(key==='next'){
        totals.next=active.length;
        return active.slice(start,end).map(t=>({number:t.number,title:t.title,due:t.dueDate,status:t.status}));
      }
      totals.promises=milestones.length;
      return milestones.slice(start,end).map(r=>({id:r.id,title:r.title,owner:r.data.owner,party:r.data.party,
        due:r.data.due,check:r.data.check,phase:r.phase,changed:!!lookupBasis(r)?.changed}));
    }
    function items(key){
      const rows=read(key);
      return ['progress','latest','materials'].includes(key)?rows.map(({at,...hit})=>hit):rows;
    }
    if(section){
      const rows=items(section),total=totals[section],pages=Math.max(1,Math.ceil(total/sizes[section]));
      if(page>pages){page=pages;return {items:items(section),page,pages,total};}
      return {items:rows,page,pages,total};
    }
    const short=r=>({id:r.id,title:r.title,date:r.data.when,detail:clip(r.data.detail||r.data.reason||'',400),next:r.data.next});
    const ask=milestones.find(r=>r.phase==='delivered')||milestones[0];
    const questions=[
      needs.length?'“'+clip(needs[0].title,42)+'”的优先级和验收标准有变化吗？':(p.summary?'围绕“'+clip(p.summary,42)+'”，':'')+'这次最需要解决的问题和衡量标准是什么？',
      ask?'“'+clip(ask.title,40)+'”'+(ask.phase==='delivered'?'已交付，谁来确认验收，还缺哪些材料？':'由 '+ask.data.owner+' 在 '+ask.data.due+' 前交付，双方还有哪些依赖？'):
        decisions.length?'“'+clip(decisions[0].title,40)+'”还需要谁确认，何时定下来？':'技术、预算和采购分别由谁拍板，决策时间是什么时候？',
      risks.length?'“'+clip(risks[0].title,40)+'”需要哪一方协调，最晚何时解决？':
        active.length?'“'+clip(active[0].title,40)+'”下一步谁负责，何时回看结果？':'下次沟通前，双方分别要准备什么、由谁负责？'
    ];
    const feeds=Object.fromEntries(Object.keys(sizes).map(key=>[key,items(key)]));
    const result={project:{id:p.id,name:p.name,owner:p.owner,summary:p.summary},today,profile,
      changes:notes.slice(0,5).map(short),needs:needs.slice(0,3).map(short),decisions:decisions.slice(0,3).map(short),
      risks:risks.slice(0,4).map(short),promiseCount:milestones.length,questions,...feeds};
    return external?result:{...result,totals};
  }
  function workspace({projectId}){
    const list=records.all(projectId),lookupBasis=basisLookup(list);
    const prepared=sources.prepare(list.filter(r=>!r.trashed).flatMap(r=>r.receipt?[...r.refs,r.receipt]:r.refs));
    const summary=brief({projectId},{entries:list,prepared});
    const replaced=new Map(list.filter(r=>!r.archived&&r.data.supersedes).map(r=>[r.data.supersedes,r.id]));
    const items=list.map(r=>{
      const result=records.view(r,true,prepared,lookupBasis);
      result.replacedBy=replaced.get(r.id);
      result.attention=r.archived?'':attention(r,summary.today,lookupBasis)?.reason||'';
      return result;
    });
    return {summary,items};
  }
  function weekly({date,projectId=''}){
    const today=beijing(clock()),cursor=day(date||today);
    if(projectId)records.project(projectId);
    const start=shiftDay(cursor,-((new Date(cursor).getUTCDay()+6)%7)),end=shiftDay(start,6);
    const last=shiftDay(start,-7),next=shiftDay(end,7),until=end<today?end:today;
    const previous=reports.getReport('weekly',last);
    const projects=new Map(catalog.listProjects().map(p=>[p.id,p.name]));
    const lists=catalog.listLists({includeArchived:true});
    const allowed=t=>(!projectId||t.projectId===projectId)&&!rules.isPrivateWorkspaceTask({title:t.title,list:t.listId},lists);
    const eligible=tasks.list({includeClosed:true}).filter(allowed);
    const byNumber=new Map(eligible.map(t=>[t.number,t])),byId=new Map(eligible.map(t=>[t.id,t]));
    const inPeriod=d=>d>=start&&d<=until;
    const previousWeek=d=>d>=last&&d<start;
    const nextWeek=d=>d>end&&d<=next;
    const groups={compare:['对照上周计划'],results:['本周成果与进展'],delays:['延期与原因'],risks:['风险与依赖'],help:['需要协调'],next:['下周计划']};
    const origins=new Map();
    let source={kind:'report',revision:previous?.revision||0,periodStart:last};
    const add=(key,text)=>{
      if(!text||groups[key].includes(text))return;
      groups[key].push(text);
      origins.set(key+'|'+text,{...source,token:hashOf([start,key,text,source])});
    };
    const outcome=t=>!t?'待核实':t.status==='done'&&t.completedDate&&t.completedDate<=until?'已完成':
      t.status==='closed'&&beijing(t.closedAt)<=until?'已关闭':t.dueDate&&t.dueDate<until?'已延期':t.status==='waiting'?'待反馈':open(t)?'进行中':'待核实';
    const track=(text,task)=>add('compare',text+' · '+outcome(task));
    if(previous?.body){
      let inside=false;
      for(const line of previous.body.split(/\r?\n/)){
        const raw=line.trim(),s=raw.replace(/^[#\s*【一二三四五六七八九十\d、.（）()]+/u,'');
        if(/^(下周(?:工作)?计划|下一步(?:计划)?|下周安排)/u.test(s)){
          inside=true;
          if(!/[:：]\s*\S/.test(s))continue;
        }else if(/^#{1,5}\s|^[一二三四五六七八九]、|^【/.test(raw))inside=false;
        if(!inside||!raw)continue;
        const nums=[...raw.matchAll(/#(\d+)/g)].map(m=>Number(m[1]));
        const t=nums.length===1?byNumber.get(nums[0]):null;
        if((!projectId&&!nums.length)||nums.length&&nums.every(n=>byNumber.has(n)))track(clip(raw.replace(/^[-*]\s*/,''),360),t);
      }
    }
    const candidates=records.all(projectId).filter(r=>!r.archived&&r.data.visibility!=='personal'&&projects.has(r.projectId)&&(!r.taskId||byId.get(r.taskId)?.projectId===r.projectId));
    const lookupBasis=basisLookup(candidates);
    const replaced=new Set(candidates.filter(r=>r.data.when<=until).map(r=>r.data.supersedes));
    const items=candidates.filter(r=>!replaced.has(r.id));
    const causes=new Map();
    for(const r of items){
      source={kind:r.kind,id:r.id,projectId:r.projectId,taskId:r.taskId||null,revision:r.revision,version:r.version};
      const d=r.data,tag='【'+projects.get(r.projectId)+'】',t=byId.get(r.taskId);
      const text=tag+(t&&!r.title.match(new RegExp('^#'+t.number+'(?![0-9])'))?'#'+t.number+' ':'')+r.title;
      if(r.kind==='log'){
        if(previousWeek(d.when)&&d.when<=today&&(d.topic==='plan'||d.next))track(tag+(d.next||r.title),t);
        if(!inPeriod(d.when))continue;
        const key={risk:'risks',delay:'delays',help:'help',plan:'next'}[d.topic]||'results';
        if(d.topic==='delay'&&t)causes.set(t.id,d.reason);
        const label=d.topic==='need'?'客户需求':d.topic==='decision'?'已达共识':'';
        add(key,[label,text,d.detail,d.reason&&'原因 '+d.reason].filter(Boolean).join(' · '));
        if(d.next&&(!d.due||nextWeek(d.due)))add('next',tag+d.next+(d.due?' · '+d.due:''));
      }else if(r.kind==='promise'){
        if(beijing(r.createdAt)>until)continue;
        if(['open','delivered'].includes(r.phase)&&lookupBasis(r)?.changed)add('risks',text+' · 承诺依据已变化，待复核');
        if(inPeriod(beijing(r.updatedAt))&&['delivered','confirmed'].includes(r.phase))add('results',text+(r.phase==='confirmed'?' · 已验收':' · 已交付，待验收'));
        if(r.phase==='open'&&d.due<until)add('delays',text+' · '+d.owner+' · 原定 '+d.due+' · '+(r.lastNote||'原因待补'));
        if(r.phase==='open'&&nextWeek(d.due))add('next',text+' · '+d.owner+' · '+d.due);
      }else if(inPeriod(beijing(r.updatedAt))){
        if(r.phase==='approved')add('results',text+' · 已采纳 '+d.owner+' 的成果');
        if(r.phase==='passed')add('results',text+' · 验证已通过');
        if(r.phase==='failed'||r.kind==='bid'&&d.risk)add('risks',text+' · '+(d.risk||r.review));
      }
    }
    const material=reports.getMaterials('weekly',start);
    const linked=new Set(db.prepare("SELECT id FROM task_activities WHERE kind='progress' AND actor LIKE 'sales/%'").all().map(a=>a.id));
    for(const item of material.items){
      if(!byId.has(item.taskId))continue;
      source={kind:'progress',taskId:item.taskId,revision:byId.get(item.taskId).revision};
      for(const a of item.activities)if(a.kind==='progress'&&!linked.has(a.id)&&inPeriod(a.occurredOn))
        add('results','#'+item.number+' '+item.title+' · '+clip(a.detail,300));
    }
    for(const t of eligible){
      source={kind:'task',taskId:t.id,revision:t.revision};
      const text='#'+t.number+' '+t.title;
      if(inPeriod(t.completedDate)&&t.status==='done')add('results',text+' · 已完成');
      if(!open(t)||beijing(t.createdAt)>until)continue;
      if(t.dueDate&&t.dueDate<until&&!causes.has(t.id))add('delays',text+' · 原定 '+t.dueDate+' · 原因待补');
      if(t.status==='waiting')add('risks',text+' · 等待反馈');
      if(nextWeek(t.dueDate)||nextWeek(t.startDate))add('next',text+' · '+(t.dueDate||t.startDate));
    }
    return {start,end,last,previousRevision:previous?.revision||0,asOf:until,
      sections:Object.entries(groups).map(([key,[title,...lines]])=>({key,title,lines,origins:lines.map(text=>origins.get(key+'|'+text))}))};
  }
  return {focus,brief,briefPage,workspace,weekly};
}
