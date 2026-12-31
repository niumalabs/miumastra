import {isOpenStatus} from './task-contract.mjs';
// Rank local evidence before pagination. No question, index or score is stored.
// Explicit search filters, including the current project/meeting, are applied
// by the caller first. The same search runs again when verifying a selection.
const words=new Intl.Segmenter('zh-CN',{granularity:'word'});
// Remove the request and its scope before tokenizing the topic. In particular,
// ICU can split 待办 into 待 + 办; neither is a literal search requirement.
const phrases=list=>new RegExp(list.trim().split(/\s+/u).join('|'),'gu');
const scopes=phrases(`
  今天 今日 明天 明日 昨天 昨日 本周 这周 上周 下周 最近 最新 近期 本月 本次
  工作 待办事项 事项 事情 计划 安排 日程 项目 客户 任务 待办 待处理 进展 进度 跟进
  推进 完成 已办 逾期 超期 到期 截止 风险 重点 高优先级 优先 反馈 等待 处理 进行
  变化 动向 更新 会议 开会 结论 决定 决策 纪要 听记 行动项 消息 微信 钉钉 附件 资料
  承诺 答应 落实 待确认 回复 日报 周报 汇报 报告 几点 时间
`);
const filler=phrases(`
  还剩 我有 我该 有啥 请问 帮忙 帮我 有没有 哪个 哪些 干什么 为什么 什么 如何 怎样
  怎么样 怎么 多少 现在 目前 一下 一个 一份 几件事 可以 需要 应该 还有 没有 做的
  做得 做了 这个 那个 这次 上次 那次 我的 我们 关于 相关 具体 情况 整理 总结 汇总
  生成 告诉 看看 列出 出来 了没 存在 重要 都在
`);
const calendarDate=/(?<![a-z0-9.-])(?:(\d{4})[-/年])?(0?[1-9]|1[012])[-/月](0?[1-9]|[12]\d|3[01])(?:日|号)?(?![\da-z.-])/u;
const normalize=value=>value.normalize('NFKC').toLowerCase();
const day=(today,offset)=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10);
function period(q,today){
  const explicit=q.match(calendarDate);
  if(explicit){
    const date=[explicit[1]||today.slice(0,4),explicit[2].padStart(2,'0'),explicit[3].padStart(2,'0')].join('-');
    return [date,date];
  }
  const monday=-((new Date(today).getUTCDay()+6)%7);
  const week=q.match(/上周|本周|这周|下周|周报/u)?.[0];
  if(week){
    const start=monday+(week==='上周'?-7:week==='下周'?7:0);
    return [day(today,start),day(today,start+6)];
  }
  const which=q.match(/今天|今日|明天|明日|昨天|昨日|日报/u)?.[0];
  if(which){
    const date=day(today,which.startsWith('昨')?-1:which.startsWith('明')?1:0);
    return [date,date];
  }
  if(q.includes('本月'))return [today.slice(0,7)+'-01',today.slice(0,7)+'-31'];
}

export function questionMatcher(question,projects,today){
  const query=normalize(question);
  const numbers=new Set(Array.from(query.matchAll(/#\s*(\d+)/g),m=>Number(m[1])));
  const named=[];
  for(const p of projects.values()){
    const names=[p.name,...p.aliases||[]].map(normalize).filter(n=>n.length>=2);
    const matches=names.filter(n=>query.includes(n));
    if(matches.length)named.push({id:p.id,names,matches});
  }
  // A short alias embedded in a longer customer name must not pull in a
  // second customer's unrelated material.
  const matches=named.flatMap(p=>p.matches);
  const customers=named.filter(p=>p.matches.some(m=>!matches.some(n=>n!==m&&n.includes(m))));
  const names=customers.flatMap(p=>p.names);
  const terms=new Set();
  // A matched project already limits the scope. Its name alone should not
  // boost a project profile above a task about the subject of the question.
  const subject=matches.reduce((text,name)=>text.replaceAll(name,' '),query);
  const stripped=subject.replace(scopes,' ');
  const general=stripped!==subject;
  const topic=stripped.replace(filler,' ').replace(calendarDate,' ');
  let fragment='';
  for(const {segment,isWordLike} of words.segment(topic)){
    // ICU can split a technical term into single characters. Retain adjacent
    // pairs in those runs, but never match a single common Han character.
    if(isWordLike&&/^\p{Script=Han}$/u.test(segment)&&!/[我你他的了是个有没在帮请问吗呢这那要及和]/u.test(segment)){
      if(fragment)terms.add(fragment+segment);
      fragment=segment;
    }else{
      fragment='';
      if(isWordLike&&segment.length>=2)terms.add(segment);
    }
    if(terms.size>=20)break;
  }
  const window=period(subject,today);
  const within=date=>date&&date>=window[0]&&date<=window[1];
  const waiting=/等反馈|等待反馈|没回|待回复|未回复/.test(subject);
  const late=/逾期|超期/.test(subject);
  const due=/到期|截止/.test(subject);
  const todo=waiting||late||/待办|没完成|未完成|要完成|待处理|跟进|未落实|安排|要做|优先|还剩|干什么|要处理|还要/.test(subject);
  const done=!todo&&/完成|已办/.test(subject);
  const meeting=/会议|听记|纪要|决策/.test(subject);
  const message=/消息|微信|钉钉/.test(subject);
  const progress=/进度|进展|跟进|推进/.test(subject);
  const focus=/重点|风险|优先/.test(subject);
  return ({type,date,title,body,pids,linked,anchor,related})=>{
    if(numbers.size&&!linked.some(t=>numbers.has(t.number)))return null;
    const heading=normalize(title),content=normalize(body);
    const customer=customers.find(p=>pids.includes(p.id));
    const mention=!customer&&!pids.length&&names.find(n=>heading.includes(n)||content.includes(n));
    if(customers.length&&!customer&&!mention)return null;
    const task=type==='task'?linked[0]:null;
    const active=task&&isOpenStatus(task.status);
    const overdue=active&&task.dueDate&&task.dueDate<today;
    if(window){
      const [from,until]=window;
      const first=task?.startDate||task?.dueDate;
      const last=task?.dueDate||task?.startDate;
      const scheduled=active&&first&&first<=until&&last>=from;
      if(done&&task){
        if(!within(task.completedDate))return null;
      }else if(due&&task){
        if(!within(task.dueDate))return null;
      }else if(active&&first&&todo){
        if(!scheduled&&!(overdue&&within(today)))return null;
      }else if(!within(date)&&!within(task?.completedDate)&&!scheduled)return null;
    }
    let score=customer?10:0;
    let hit=mention||'';
    for(const term of terms){
      if(heading.includes(term))score+=8;
      else if(content.includes(term)){score+=4;hit||=term}
    }
    if(!numbers.size&&!customers.length&&!score&&(terms.size||(!general&&!window&&!todo)))return null;
    if(task){
      if(todo&&!active||done&&task.status!=='done'||late&&!overdue||waiting&&task.status!=='waiting')return null;
      score+=todo||done?10:2;
      if(active&&(overdue||task.priority==='high'))score+=focus?10:2;
      if(task.dueDate===today)score+=2;
    }else if(!numbers.size&&!anchor&&!related){
      if(late||waiting||(done||due)&&!meeting&&!message)return null;
      if(todo&&!meeting&&!message&&!progress)return null;
    }
    if(anchor)score+=30;
    else if(related)score+=15;
    if(type==='meeting'&&meeting)score+=12;
    if(type==='message'&&message)score+=12;
    if(type==='progress'&&progress)score+=10;
    if(type==='attachment'&&query.includes('附件'))score+=12;
    return {score,mention:!!mention,offset:hit?Math.max(0,content.indexOf(hit)-100):0};
  };
}
