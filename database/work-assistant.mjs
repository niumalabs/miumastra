import {isOpenStatus,statusLabels as status} from './task-contract.mjs';
import {beijingDay as dayOf} from './workspace-values.mjs';
import {currentActivity,listSalesRecords} from './sales-records.mjs';
import {hashOf,topics,phaseNames} from './sales-fields.mjs';
import {inTransaction} from './sqlite.mjs';
import {fail} from './workspace-request.mjs';
import {questionMatcher} from './assistant-relevance.mjs';


const kinds=['task','meeting','message','attachment','progress','project','log','promise'];
const normal=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
const limit=16;
const labels={task:'任务',meeting:'听记',message:'消息',attachment:'附件',progress:'进展',project:'项目',log:'工作记录',promise:'客户承诺'};
function sourceText(r){
  return [labels[r.kind],r.date,r.title,r.names,r.mention?'仅提及':'',
    r.location&& !r.excerpt.startsWith(r.location)?r.location:'',r.numbers.length?'关联 '+r.numbers.map(n=>'#'+n).join('、'):'',r.excerpt].filter(Boolean).join(' · ').slice(0,1600);
}
const addLink=(map,key,t)=>{
  if(!map.has(key))map.set(key,new Set());
  map.get(key).add(t.id);
};

// Build a bounded view on demand. No second index containing private messages.
export function createWorkAssistant(db,{tasks,catalog,intake,documents,clock=Date.now}){
  function search({q='',question='',projectId='',meetingId='',kind='',from='',until='',page=1},scope={}){
    if(![q,projectId,meetingId,kind,from,until].every(v=>typeof v==='string'&&v.length<=240)||
       typeof question!=='string'||question.length>1200||(kind&&!kinds.includes(kind))||!Number.isSafeInteger(page)||page<1||
       [from,until].some(v=>v&&!/^\d{4}-\d\d-\d\d$/.test(v))||(from&&until&&from>until))fail(400,'请核对检索条件');
    const terms=q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const projects=new Map(catalog.listProjects().map(p=>[p.id,p]));
    if(projectId&&!projects.has(projectId))fail(404,'项目已不存在');
    const today=dayOf(clock());
    const match=question.trim()?questionMatcher(question,projects,today):null;
    const all=new Map(tasks.list({includeClosed:true}).filter(t=>!t.deletedAt).map(t=>[t.id,t]));
    const meetings=new Map(),messages=new Map();
    const links=db.prepare(`SELECT DISTINCT s.task_id taskId,m.id FROM task_sources s JOIN meetings m
      ON m.id=s.source_id OR (m.source_key=s.source_id AND NOT EXISTS(SELECT 1 FROM meetings WHERE id=s.source_id))
      WHERE s.source_kind='hearing' AND m.deleted_at IS NULL`);
    if(!kind||kind==='meeting'||meetingId)for(const row of links.iterate())if(all.has(row.taskId))addLink(meetings,row.id,all.get(row.taskId));
    if(!kind||kind==='message')for(const row of intake.messageOrigins())if(all.has(row.taskId))addLink(messages,row.messageId,all.get(row.taskId));
    const anchor=meetingId?intake.getMeeting(meetingId):null;
    const related=new Set([...(meetings.get(meetingId)||[])].map(id=>all.get(id).projectId).filter(Boolean));
    if(anchor)for(const p of projects.values())if([p.name,...p.aliases||[]].some(n=>n.length>=2&&anchor.title.includes(n)))related.add(p.id);
    const scoped=projectId?[projects.get(projectId)]:anchor?[...related].map(id=>projects.get(id)).filter(Boolean):[];
    const rows=[];
    function add(type,id,at,title,body,ids=[],extra={}){
      if(kind&&kind!==type||scope.ids&&!scope.ids.has(type+':'+id))return;
      const date=at?dayOf(at):'';
      if((from&&date<from)||(until&&(!date||date>until)))return;
      const linked=[...ids].map(key=>all.get(key)).filter(Boolean);
      const pids=[...new Set([...linked.map(t=>t.projectId),extra.projectId].filter(Boolean))];
      if(scope.strict&&projectId&&(pids.length!==1||pids[0]!==projectId||linked.some(t=>t.projectId!==projectId)))return;
      if(scope.manualProject&&pids.length&&(pids.some(p=>p!==scope.manualProject)||linked.some(t=>!t.projectId)))return;
      const names=pids.map(key=>projects.get(key)?.name).filter(Boolean).join('、');
      if(scope.source){
        extra.projects=pids;
        extra.mixed=!!pids.length&&linked.some(t=>!t.projectId);
        extra.fingerprint=hashOf([type,title,body,extra.digest,extra.position,extra.location]);
        if(scope.raw)extra.body=body;
      }
      const text=terms.length||scoped.length?(title+' '+body).toLowerCase():'';
      let mention=false;
      if((projectId||anchor)&&!(type==='meeting'&&id===meetingId)&&!scoped.some(p=>pids.includes(p.id))&&
         !(anchor&&linked.some(t=>meetings.get(meetingId)?.has(t.id)))){
        if(!['message','meeting'].includes(type)||!scoped.some(p=>[p.name,...p.aliases||[]].some(n=>n.length>=2&&text.includes(n.toLowerCase()))))return;
        mention=true;
      }
      if(!terms.every(term=>text.includes(term)||names.toLowerCase().includes(term)))return;
      const rank=match?.({type,date,body,title,linked,pids,anchor:type==='meeting'&&id===meetingId,
        related:anchor&&linked.some(t=>meetings.get(meetingId)?.has(t.id))});
      if(match&&!rank)return;
      if(rank?.mention)mention=true;
      const offset=terms.length?Math.max(0,body.toLowerCase().indexOf(terms[0])-100):rank?.offset??0;
      rows.push({kind:type,id,at,date,score:rank?.score??0,title:title.slice(0,240),excerpt:(offset?'…':'')+body.slice(offset,offset+900)+(body.length>offset+900?'…':''),
        names,mention,numbers:linked.map(t=>t.number),...extra});
    }
    if(!kind||kind==='project')for(const p of projects.values())add('project',p.id,0,p.name,[p.owner,p.summary,...p.aliases||[]].filter(Boolean).join(' · '),[],{projectId:p.id});
    if(scope.includeTasks!==false&&(!kind||kind==='task'))for(const t of all.values())add('task',t.id,t.updatedAt||t.createdAt,'#'+t.number+' '+t.title,
      [status[t.status],t.priority==='high'&&'高优先级',t.startDate&&('开始 '+t.startDate+' '+(t.startTime||'')).trim(),
        t.dueDate&&('截止 '+t.dueDate+' '+(t.dueTime||'')).trim(),t.completedDate&&'完成于 '+t.completedDate,t.tags,t.notes].filter(Boolean).join(' · '),[t.id],{revision:t.revision});
    // Read project-only notes as well as linked ones. Do not recursively offer a note as its own evidence.
    const salesSearch=(!scope.source||scope.includeSales)&&(!kind||kind==='log'||kind==='promise');
    if(salesSearch){
      const records=listSalesRecords(db,projectId).filter(r=>!r.archived&&r.data.visibility!=='personal'&&(!r.taskId||all.get(r.taskId)?.projectId===r.projectId));
      const superseded=new Set(records.map(r=>r.data.supersedes).filter(Boolean));
      for(const r of records){
        if(!['log','promise'].includes(r.kind)||superseded.has(r.id))continue;
        const d=r.data;
        const at=r.kind==='log'?Date.parse(d.when+'T00:00:00+08:00'):r.updatedAt;
        const body=(r.kind==='log'?[topics[d.topic],d.detail,d.speaker,d.reason,d.next,d.due]:
          [d.party==='ours'?'我方承诺':'客户方承诺',phaseNames[r.phase],d.owner,d.due,d.detail,r.delivery,r.review]).filter(Boolean).join(' · ');
        add(r.kind,r.id,at,r.title,body,r.taskId?[r.taskId]:[],
          {projectId:r.projectId,revision:r.version,location:r.kind==='log'?topics[d.topic]:phaseNames[r.phase]});
      }
    }
    const relevant=currentActivity(db);
    if(!kind||kind==='progress')for(const a of db.prepare("SELECT task_id,coalesce(occurred_at,recorded_at) AS occurred_at,detail,id,kind,actor FROM task_activities WHERE kind IN ('progress','completed','complete','closed','close')").iterate()){
      if((salesSearch||scope.originalProgress)&&a.actor?.startsWith('sales/'))continue;
      const t=all.get(a.task_id);
      if(t&&relevant(a,t.id,t.projectId))add('progress',a.id,a.occurred_at,'#'+t.number+' '+t.title,a.detail||status[t.status],[t.id],{taskId:t.id});
    }
    if(!kind||kind==='attachment')for(const a of db.prepare('SELECT id,name,task_id,digest FROM attachments').iterate()){
      const t=all.get(a.task_id);
      if(!t||projectId&&t.projectId!==projectId||scope.ids&&!scope.ids.has('attachment:'+a.id))continue;
      const label='所属任务 #'+t.number+' '+t.title;
      const parts=documents&&(scope.source||terms.length||match)?documents.parts(a.id,a.digest):[];
      const requested=scope.positions?.get(a.id);
      const addPart=part=>{
        const extra={taskId:t.id,...(scope.source?{digest:a.digest}:{}),...(part?{location:part.location,position:part.position,projectId:t.projectId}:{})};
        add('attachment',a.id,t.updatedAt,a.name,part?part.location+' · '+part.text:label,[t.id],extra);
      };
      if(requested instanceof Set){
        for(const i of requested)if(i==null||parts[i])addPart(parts[i??0]);
        continue;
      }
      let part;
      if(requested!=null){
        if(!parts[requested])continue;
        part=parts[requested];
      }
      else if(terms.length)part=parts.find(p=>terms.every(term=>[a.name,t.title,p.location,p.text,projects.get(t.projectId)?.name||''].some(s=>s.toLowerCase().includes(term))));
      else if(match){
        let best=0;
        for(const p of parts){
          const rank=match({type:'attachment',date:dayOf(t.updatedAt),body:p.text,title:a.name,linked:[t],pids:[t.projectId].filter(Boolean)});
          if(rank&&rank.score>best){part=p;best=rank.score;}
        }
      }else part=parts[0];
      addPart(part);
    }
    if(!kind||kind==='meeting')for(const m of db.prepare('SELECT id,title,summary,recorded_at FROM meetings WHERE deleted_at IS NULL').iterate())
      add('meeting',m.id,Date.parse(m.recorded_at)||0,m.title,m.summary||'',meetings.get(m.id));
    if(!kind||kind==='message')for(const m of intake.searchableMessages())
      add('message',m.id,m.received_at,m.channel==='weixin'?'微信消息':m.channel==='dingtalk'?'钉钉消息':'消息',m.body||'',messages.get(m.id),{group:m.group_name,page:m.position});
    rows.sort((a,b)=>b.score-a.score||b.at-a.at||a.id.localeCompare(b.id));
    const start=(page-1)*limit;
    // Only internal brief readers supply a window. Public search keeps its fixed limit.
    const window=scope.window;
    const items=scope.all?rows:window?rows.slice(window.start,window.end):rows.slice(start,start+limit);
    for(const r of items){
      delete r.score;
      if(!scope.source&&(r.kind==='meeting'||r.kind==='message')){
        const linked=[...((r.kind==='meeting'?meetings:messages).get(r.id)||[])].map(id=>all.get(id));
        const trail=linked.map(t=>'#'+t.number+' '+status[t.status]+' '+t.title).join('、').slice(0,240);
        if(trail)r.excerpt='关联任务 '+trail+'\n'+r.excerpt;
      }
      r.text=sourceText(r);
      if(r.kind==='meeting')r.revision=intake.getMeeting(r.id).revision;
      if(r.kind==='message'&&r.group==='pending')r.revision=intake.getMessage(r.id).revision;
    }
    return {items,total:rows.length,pages:Math.ceil(rows.length/limit),today};
  }
  function apply({confirmed,kind,id,revision,title,notes='',projectId,dueDate,operation}){
    if(confirmed!==true||typeof id!=='string'||typeof title!=='string'||!title.trim()||title.length>240||
       typeof notes!=='string'||notes.length>2000)fail(400,'请确认操作和内容');
    return inTransaction(db,()=>{
      if(operation==='progress'){
        const t=tasks.get(id);
        if(kind!=='task'||!t||t.deletedAt||t.revision!==revision||!isOpenStatus(t.status))fail(409,'请刷新后核对任务');
        return tasks.recordProgress(id,title,{expectedRevision:revision,actor:'web'});
      }
      if(operation!=='create')fail(400,'不支持的操作');
      const duplicate=tasks.list().find(t=>!t.deletedAt&&isOpenStatus(t.status)&&normal(t.title)===normal(title)&&(!projectId||projectId===t.projectId));
      if(duplicate)fail(409,'已有同名待办 #'+duplicate.number+'，请核对后再建');
      const draft={title:title.trim(),notes,projectId:projectId||undefined,dueDate:dueDate||null};
      if(kind==='meeting'){
        if(intake.getMeeting(id).revision!==revision)fail(409,'听记已变化，请重新检索');
        return intake.createMeetingTask({id,draft});
      }
      if(kind==='message'){
        // Keep the source body for the same classification context as inbox conversion.
        draft.notes=intake.getMessage(id).body;
        return intake.convertMessage({id,draft,expectedRevision:revision});
      }
      if(kind!=='manual')fail(400,'请核对来源');
      return tasks.create({...draft,...catalog.matchAssignment({...draft,kind:'web'}),actor:'web'});
    });
  }
  function verify({filter,refs}){
    if(!filter||!Array.isArray(refs)||refs.length<1||refs.length>limit)fail(400,'请先检索资料');
    const {items,today}=search(filter);
    const texts=refs.map(ref=>{
      const live=items.find(r=>r.id===ref?.id&&r.kind===ref.kind);
      if(!live||live.text!==ref.text||live.revision!==ref.revision)fail(409,'资料已经变更，请重新检索再生成');
      return live.text;
    });
    return {items:texts,today};
  }
  return {search,apply,verify};
}

export async function askAssistant(models,{target,mode,question,items,previous='',today},port,signal){
  if(!target||models.reportTarget('daily')?.target!==target)fail(409,'请重新确认模型');
  if(!['问答','提取任务','会议决策','承诺排查','日报','周报','项目汇报','客户拜访总结'].includes(mode)||
    typeof previous!=='string'||previous.length>2400||typeof question!=='string'||question.length>1200||!Array.isArray(items)||!items.length||items.length>limit||
    items.some(s=>typeof s!=='string'||!s.trim()||s.length>1600))fail(400,'请核对问题和引用范围');
  const sources=items.map((text,i)=>({ref:String(i+1),text}));
  const output=await models.assistWorkspace(target,port,{today,mode,previous,question,sources},signal);
  const answers=[];
  if(Array.isArray(output))for(const a of output.slice(0,20)){
    const row=sources.find(s=>s.ref===String(a?.ref));
    if(!row||typeof a.evidence!=='string'||!a.evidence.trim()||a.evidence.length>220||!row.text.includes(a.evidence)||
       typeof a.text!=='string'||!a.text.trim())continue;
    answers.push({ref:row.ref,text:a.text.trim().slice(0,850),evidence:a.evidence,
      task:typeof a.task==='string'?a.task.trim().slice(0,180):''});
  }
  if(!answers.length)fail(502,'没有可核对的引用，请调整问题或资料范围');
  return answers;
}
