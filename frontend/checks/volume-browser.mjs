import assert from 'node:assert/strict'
import {writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {today,shiftDay} from '../src/composables/dates.ts'
import {createFieldwork} from '../../database/fieldwork.mjs'
import {createWorkspaceServices} from '../../database/workspace-services.mjs'

// The caller always opens a new temporary workspace. Never use live data.
function seed(db){
  const services=createWorkspaceServices({db,clock:Date.now})
  const {tasks,catalog,sales,organizer,reports}=services
  const fieldwork=createFieldwork(db,{...services,clock:Date.now},{live:false})
  const day=today()
  // The first page crosses midnight in Beijing. The second group mixes sources.
  const latest=Date.parse(shiftDay(day,-1)+'T12:30:00+08:00')
  const subjects=['边缘推理集群','生产网络改造','应用监控平台','数据中心迁移','异构资源调度','智能巡检','影像归档','容灾演练']
  const verbs=['确认交付边界','整理现场测试结果','校对验收清单','安排二次拜访','评估扩容计划','跟进投标答疑','确认联调窗口']
  const long='基于国产化环境的多可用区跨区域业务连续性保障方案与详细实施计划'
  const longId='MultiRegionFailoverPolicy'.repeat(4)
  const title=i=>subjects[i%8]+' · '+verbs[i%7]+' '+(i+1)
  for(let i=0;i<42;i++){
    catalog.createProject({id:'demo-'+i,name:subjects[i%8]+(i%9===0?' · '+long:'')+' '+(i+1),status:['active','planned','active','paused','completed'][i%5]})
    catalog.createList({id:'list-'+i,name:verbs[i%7]+(i%5?'':' · '+long)+' '+(i+1)})
  }
  const categories=Array.from({length:21},(_,i)=>organizer.saveCategory({name:subjects[i%8]+' '+(i+1)}))
  for(let i=0;i<240;i++){
    const date=shiftDay(day,i<112?0:(i%19)-8)
    const projectId=i<128?'demo-0':'demo-'+(i%42)
    const t=tasks.create({title:title(i)+(i%7===0?' '+longId:i%5===0?' '+long:''),projectId,listId:i%3?'list-'+(i%42):null,
      status:['todo','waiting','doing','todo','doing'][i%5],priority:['high','low','none','medium'][i%4],dueDate:date,
      ...(i%3===0?{startDate:date,startTime:'09:00',dueTime:'10:00'}:{}),milestone:i%5===0})
    if(i%8===0)tasks.transition(t.id,'complete',{expectedRevision:t.revision})
    else if(i%11===0)tasks.transition(t.id,'close',{expectedRevision:t.revision})
    else if(i%5===0)tasks.recordProgress(t.id,'现场完成联调，等待核对关键参数。'.repeat(7),{expectedRevision:t.revision})
    if(i>=60)continue
    const at=latest-i*3600000
    const body=title(i)+'，请确认交付时间。'+(i%4===0?longId.repeat(3):'')
    db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,NULL)').run('volume-'+i,i===14?'dingtalk':'weixin','demo','msg'+i,at,body,'review')
    db.prepare('INSERT INTO meetings VALUES(?,?,?,?,?,NULL,NULL)').run('talk'+i,'src'+i,title(i)+(i%5===0?long:''),new Date(at).toISOString(),body)
    organizer.saveIdea({title:title(i)+(i%7===0?' '+longId.slice(0,80):''),body:body.repeat(4),categoryId:categories[i%21].id})
    organizer.saveTemplate({name:title(i)+(i%6?'':' '+long),title:title(i),steps:verbs,notes:body})
    reports.saveReview({kind:'daily',occurredOn:shiftDay(day,-i),body})
    const record=(kind,data)=>sales.records.write({requestId:randomUUID(),projectId:'demo-0',kind,title:title(i),data})
    record('log',{topic:'need',detail:body,when:shiftDay(day,-i)})
    fieldwork.edit({kind:'card',requestId:randomUUID(),data:{title:title(i),category:'案例',tags:'运维',body,reviewed:true}})
    if(i<16)fieldwork.edit({kind:'role',requestId:randomUUID(),data:{name:'联调岗位 '+(i+1),instruction:title(i)}})
    if(i<24){
      record('assignment',{target:'person',owner:'交付同事',output:body,due:day})
      record('promise',{party:'ours',owner:'项目组',detail:body,due:day})
      record('poc',{goal:body,metric:'时延',target:'小于 10 ms'})
      record('bid',{clause:body,origin:'第 '+(i+1)+' 条',level:'mandatory',deviation:'unanswered'})
      record('retro',{outcome:'won',reason:body,lesson:'按周核对',when:shiftDay(day,-i)})
    }
  }
}
const views=['home','today','upcoming','tasks','inbox','quadrants','tasks?status=done','messages','messages?group=pending','meetings','projects','lists','board','week-plan','calendar','calendar?mode=timeline','ideas','templates','reviews','reviews?kind=daily','reports','operations','operations?kind=jobs',...['overview','brief','follow','technical','documents','profile'].map(section=>'projects?project=demo-0&section='+section)]
export async function checkVolume({sample,command,evaluate,click,fill,waitFor,waitText,textClick}){
  const shots=process.env.NIUMA_VOLUME_SHOTS
  if(shots)await mkdir(shots,{recursive:true})
  const resize=async(width,height=width<600?810:850)=>{
    await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await settle()
  }
  const settle=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(()=>resolve(true),80))))')
  async function go(view){
    await evaluate("location.hash='#/"+view+"';true")
    await waitFor(()=>evaluate("!!document.querySelector('main[data-page=\""+view.split('?')[0]+"\"] .page')"),view)
    await settle()
  }
  async function capture(name,width){
    if(!shots)return
    const {data}=await command('Page.captureScreenshot',{format:'png'})
    await writeFile(join(shots,name+'-'+width+'.png'),Buffer.from(data,'base64'))
  }
  const audit=()=>evaluate(`(()=>{
    const canvas=document.querySelector('.classic-canvas'),page=canvas.querySelector('.page')
    const overflow=[...page.querySelectorAll('*')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflowX==='visible').map(e=>e.tagName+'.'+e.className).slice(0,4)
    return {height:page.offsetHeight,wide:Math.max(canvas.scrollWidth-canvas.clientWidth,document.documentElement.scrollWidth-innerWidth),overflow,text:page.innerText.slice(0,16)}
  })()`)
  const count=selector=>evaluate("document.querySelectorAll("+JSON.stringify(selector)+").length")
  const key=async(key,windowsVirtualKeyCode)=>{
    for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,...(key==='Enter'&&type==='keyDown'?{text:'\r'}:{})})
  }
  if(process.env.NIUMA_EMPTY_CHECK==='1'){
    for(const view of views.filter(route=>!route.includes('project=demo-'))){
      await go(view)
      if(view==='tasks'){
        assert.equal(await count('.legacy-quick-task .detailed-create'),1)
        assert.equal(await count('.legacy-task-metrics,.task-results .empty-state button'),0,'保留快捷和详细新建，移除重复入口和零值统计')
      }
      if(['projects','lists'].includes(view)){
        assert.equal(await count('.project-toolbar,.list-tabs,.empty-state button'),0,'空目录只有顶部新建入口')
      }
      for(const width of [1366,390]){
        await resize(width)
        assert.ok((await audit()).wide<=1,'empty '+view+' overflow at '+width)
        await capture('empty-'+view.split('=').at(-1),width)
      }
    }
    console.log('Empty workspace checked')
    return
  }
  async function reload(){
    await evaluate("window.volumeReload=true")
    await command('Page.reload',{ignoreCache:true})
    await waitFor(()=>evaluate("!window.volumeReload&&!!document.querySelector('.home h2')"),'seeded home')
  }
  if(process.env.NIUMA_SPAN_CHECK==='1'){
    const {tasks}=createWorkspaceServices({db:sample,clock:Date.now})
    const body='明年1月4-6公司开会'
    sample.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,NULL)').run('span','weixin','demo','span',Date.parse('2026-12-31T09:40:00+08:00'),body,'review')
    for(const title of ['确认技术评审时间','校对会议资料','整理跨区域业务连续性演练的切换步骤、依赖清单与现场复核事项']){
      const task=tasks.create({title,dueDate:'2027-01-05'})
      if(title.startsWith('整理'))tasks.transition(task.id,'complete',{expectedRevision:task.revision})
    }
    await reload()
    await resize(1366)
    await go('messages?group=pending')
    await waitText('.inbox-detail','2027-01-04 至 2027-01-06')
    await textClick('转成任务','.inbox-detail button')
    await waitText('.legacy-task-dialog[open]','确认任务')
    await settle()
    await capture('wechat',1366)
    await click('.legacy-task-dialog button[type=submit]')
    await waitFor(async()=>await count('.legacy-task-dialog[open]')===0,'确认建单')
    const meeting=tasks.list({}).find(t=>t.title==='公司开会')
    assert.deepEqual([meeting.startDate,meeting.dueDate,meeting.notes],['2027-01-04','2027-01-06',body])
    await go('calendar?day=2027-01-05')
    assert.equal(await count('.month-task[title^=公司开会]'),3,'起止日和中间一天均显示')
    await waitText('.selectedCell .month-more','另有 1 项')
    const point=await evaluate("(()=>{const b=document.querySelector('.selectedCell .month-more');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
    for(const type of ['mousePressed','mouseReleased'])await command('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
    await waitText('.day-dialog[open]','整理跨区域')
    assert.equal(await count('.day-dialog .agenda-task'),4)
    await settle()
    await capture('four',1366)
    await click('.day-dialog .agenda-task:last-child a')
    await waitFor(async()=>await count('dialog[open]')===2,'查看第4项')
    await key('Escape',27)
    await waitFor(async()=>await count('dialog[open]')===1,'返回当天')
    await key('Escape',27)
    await settle()
    assert.ok(await evaluate("document.activeElement.matches('.month-more')&&location.hash.includes('calendar')"))
    await resize(390,520)
    await click('.selectedCell .month-day')
    await waitText('.day-dialog[open]','整理跨区域')
    await capture('four',390)
    assert.ok(await evaluate("[...document.querySelectorAll('.day-dialog strong')].every(e=>e.scrollHeight<=e.clientHeight+1)"))
    await click('.day-dialog header button')
    console.log('微信待确认转任务、连续三天、月历第 4 项、任务详情往返与窄屏通过')
    return
  }
  async function checkDayList(){
    const field='.collection-search input'
    await resize(1366)
    await go('calendar')
    await evaluate("document.querySelector('.selectedCell .month-more').focus();true")
    await key('Enter',13)
    await settle()
    await waitFor(async()=>await count('.day-dialog[open] .agenda-task')===10,'当天统一分页显示')
    const first=await evaluate("document.querySelector('.day-dialog .agenda-task strong').textContent")
    await textClick('下一页','.day-dialog .rows-start button')
    assert.notEqual(await evaluate("document.querySelector('.day-dialog .agenda-task strong').textContent"),first)
    await capture('day',1366)
    await resize(320,500)
    assert.ok(await evaluate("(()=>{const e=document.querySelector('.day-scroll');e.scrollTop=e.scrollHeight;return e.scrollTop>0&&e.scrollWidth<=e.clientWidth+1})()"),'日程弹窗可滚动且无横向溢出')
    await fill('.day-dialog '+field,'#1')
    await waitFor(async()=>await count('.day-dialog .agenda-task')===1,'搜索已完成的长标题')
    assert.ok(await evaluate("(()=>{const t=document.querySelector('.day-dialog strong');return t.scrollHeight<=t.clientHeight+1&&t.scrollWidth<=t.clientWidth+1})()"))
    await capture('day',320)
    await key('Escape',27)
  }
  seed(sample)
  await reload()
  for(const view of views){
    await go(view)
    if(view==='reviews?kind=daily'){
      await click('[aria-controls=review-history]')
      await waitFor(()=>evaluate("!!document.querySelector('.legacy-review-record')"),'history')
    }
    if(view==='messages?group=pending'){
      await waitFor(()=>evaluate("document.querySelector('.inbox-rows .intake-day h3 span')?.textContent==='微信机器人'"),'同一天标明共同来源')
      assert.equal(await count('.inbox-rows .intake-day:first-child .inbox-row-copy small'),0,'同一来源不逐条重复')
      const mixed='.inbox-rows .intake-day:nth-child(2)'
      await waitText(mixed,'企业钉钉')
      await waitText(mixed,'微信机器人')
      assert.equal(await count(mixed+' .inbox-row-copy small'),await count(mixed+' button'),'混合来源每行标明渠道')
    }
    if(view.endsWith('section=follow')){
      await waitFor(async()=>await count('.record-list button')>0,'项目工作记录')
      assert.equal(await count('.record-list .row-top'),0,'已记录的日志只显示主题、内容与日期')
    }
    if(view==='meetings'){
      await waitFor(async()=>await count('.hearing-records .intake-row')>2,'听记列表')
      const days=await count('.hearing-records .record-date')
      assert.ok(days>0&&days<await count('.hearing-records .intake-row'),'相同日期归到一组')
    }
    const name=view.split('=').at(-1)
    for(const width of [1366,768,390,320]){
      await resize(width)
      const {height,wide,overflow,text}=await audit()
      console.log(name,width,height,wide,overflow.join(','),text.replaceAll('\n',' '))
      assert.ok(wide<=1,name+' overflow at '+width)
      if(['ideas','templates','projects','lists','week-plan','timeline','calendar'].includes(name)){
        assert.ok(height>200&&height<4300,name+' expanded too far at '+width)
      }
      if(width===1366||width===390)await capture(name,width)
      if(width===390&&['pending','meetings'].includes(name)){
        const check=await evaluate(`(()=>{
          const list=document.querySelector('.intake-list')
          const top=()=>list.querySelector('h3').getBoundingClientRect().top
          const start=top()
          list.scrollTop=130
          return list.scrollTop>100&&Math.abs(top()-start)<1&&Math.abs(top()-list.getBoundingClientRect().top)<1
        })()`)
        assert.ok(check,name+' 滚动后日期仍然可见')
        await capture(name+'-scroll',width)
        if(name==='pending'){
          await evaluate("document.querySelector('.inbox-rows').scrollTop=document.querySelector('.inbox-rows').scrollHeight")
          await settle()
          await capture(name+'-mixed',width)
        }
        await evaluate("document.querySelector('.intake-list').scrollTop=0")
      }
    }
  }

  await go('tasks?status=done')
  assert.equal(await count('.legacy-task-row'),12)
  assert.equal(await count('.legacy-task-meta :is(.status-badge,.legacy-task-date)'),0,'归档不重复状态和日期')
  await textClick('下一页','.archive-top button')
  await textClick('下一页','.legacy-task-list > .pagination-bar button')
  await waitFor(()=>evaluate("document.activeElement.matches('.archive-top')"),'从页尾翻页时定位到列表开头')
  assert.equal(await count('.legacy-task-row'),6)
  await click('.archive-group .picker-trigger')
  await waitFor(()=>evaluate("!!document.querySelector('.picker-search input')"),'搜索已完成项目')
  await fill('.picker-search input','边缘推理集群 3')
  await waitFor(async()=>await count('.picker-option')>0,'查找完成分组')
  await click('.picker-option')
  await waitFor(async()=>await count('.legacy-task-row')===1,'筛选归档后重置页码')
  assert.equal(await count('.legacy-task-row .task-context span'),1,'选中项目后仅显示清单')
  await textClick('按清单','.archive-mode button')
  await waitFor(async()=>await count('.legacy-task-row')===12,'归档切换到全部清单')
  const field='.collection-search input'
  const next=()=>textClick('下一页','.rows-start button')
  const jump=async page=>{
    await fill('.rows-start .jump-page input',String(page))
    await textClick('跳转','.rows-start button')
    await settle()
  }
  await resize(390)
  for(const [view,selector,query,limit] of [
    ['projects','.project-card','生产网络改造 42',12],
    ['lists','.catalog-card','确认联调窗口 42',12],
    ['templates','[data-template=personal]','确认交付边界 15',9],
    ['ideas','.idea-note','确认交付边界 15',9],
  ]){
    console.log('Checking search',view)
    await go(view)
    const search=view==='ideas'?'.idea-search input':field
    await waitFor(async()=>await count(selector)===limit,view+' first page')
    await next()
    await settle()
    await fill(search,'没有这样的关键词')
    assert.equal(await count(selector),0)
    await fill(search,query.trim())
    await waitFor(async()=>await count(selector)>0&&await count(selector)<limit,view+' cross-page search')
    await fill(search,'')
    assert.ok(await evaluate("document.querySelector('.rows-start .pagination-bar>div button').disabled"),view+' reset page')
    await textClick('下一页','.rows-end button')
    assert.ok(await evaluate("document.activeElement.matches('.rows-start')&&document.activeElement.getBoundingClientRect().top>=0"),view+' return to first item')
  }
  console.log('Checking last page and filters')
  await jump(7)
  assert.equal(await count('.idea-note'),6)
  for(let i=6;i>0;i--){
    await click('.idea-note .remove')
    await textClick('确认删除','.idea-note button')
    await waitFor(async()=>await count('.idea-note')===(i===1?9:i-1),'clamp last page')
  }
  assert.equal(await evaluate("document.querySelector('.rows-start .jump-page input').value"),'6')
  await click('.idea-filter .picker-trigger')
  await waitFor(()=>evaluate("!!document.querySelector('.picker-search input')"),'category picker')
  await fill('.picker-search input','边缘推理集群 1')
  await click('.picker-option')
  assert.ok(await count('.idea-note')>0&&await count('.idea-note')<=3)
  console.log('Checking agendas')
  await go('week-plan')
  await jump(3)
  await fill(field,'#1')
  assert.equal(await count('.week-agenda .source-task-row'),1)
  assert.equal(await count('.week-agenda .source-task-row a'),1,'每项任务只保留一个打开入口')
  await evaluate("document.querySelector('.week-agenda .source-task-row a').focus();true")
  await key('Enter',13)
  await waitFor(()=>evaluate("!!document.querySelector('dialog[open]')&&location.hash.includes('week-plan')"),'键盘原地查看任务')
  await key('Escape',27)
  await waitFor(async()=>await count('dialog[open]')===0,'关闭任务详情')
  assert.ok(await evaluate("document.activeElement.matches('.week-agenda .source-task-row a')&&document.querySelector('.collection-search input').value==='#1'"),'返回原任务与查询')
  await fill(field,'')
  await click('.week-agenda .finished')
  assert.equal(await count('.week-agenda .source-task-row'),20)
  await click('.week-days button:not([aria-pressed=true])')
  await settle()
  assert.equal(await count('.week-agenda .rows-start'),0)
  await checkDayList()
  await resize(390)
  await go('calendar?mode=timeline')
  assert.equal(await count('.all-day-task'),4)
  await next()
  await click('.time-tools>button')
  await settle()
  assert.ok(await evaluate("document.querySelector('.timeline-scroll').scrollTop>0&&document.activeElement.matches('.timeline-event')"))
  await capture('locate',390)
  const label=()=>evaluate("document.querySelector('.timeline-event').ariaLabel")
  const first=await label()
  await textClick('下一组','.lane-controls button')
  assert.notEqual(await label(),first)
  assert.ok(await evaluate("document.querySelector('.timeline-scroll').clientWidth>=document.querySelector('.timeline-scroll').scrollWidth"))
  console.log('Checking project dialog')
  await go('projects?project=demo-0')
  await click('.project-cover button[aria-haspopup=dialog]')
  await waitFor(()=>evaluate("!!document.querySelector('.project-tasks[open]')"),'project task dialog')
  await capture('preview',390)
  await fill('.project-tasks '+field,'#9')
  assert.equal(await count('.task-groups a'),1)
  await evaluate("document.querySelector('.task-groups a').focus();true")
  await click('.task-groups a')
  await waitFor(()=>evaluate("document.querySelectorAll('dialog[open]').length===2&&location.hash.includes('demo-0')"),'in-place task')
  await settle()
  await capture('task-open',390)
  await key('Escape',27)
  await settle()
  await waitFor(async()=>await count('dialog[open]')===1,'close detail')
  assert.equal(await evaluate("document.querySelector('.project-tasks .collection-search input').value"),'#9')
  assert.ok(await evaluate("document.activeElement.matches('.task-groups a')"))
  await click('.project-tasks header button')
  console.log('Checking focus and task groups')
  await go('home')
  await waitText('.home h2','今日重点')
  await click('.home .more-focus')
  assert.equal(await count('.work-plan .line'),8)
  await next()
  await resize(1366)
  await capture('focus',1366)
  await go('lists')
  await click('.list-disclosure')
  assert.equal(await count('.classic-list-link'),42)
  await click('.list-disclosure')
  assert.equal(await count('.classic-list-link'),8)
  await go('tasks')
  const before=await count('.legacy-task-row')
  await click('.legacy-show-more')
  assert.equal(await count('.legacy-task-row'),before+20)
  await textClick('收起','.group-paging button')
  assert.equal(await count('.legacy-task-row'),before)
  for(const [section,n] of [['technical',2],['follow',3],['profile',2]]){
    await go('projects?project=demo-0&section='+section)
    await waitFor(async()=>await count('.record-types button')===n,section+' tabs')
    await click('.record-types button:last-child')
    await settle()
    for(const width of [1366,390]){
      await resize(width)
      assert.ok((await audit()).wide<=1)
      await capture(section+'-detail',width)
    }
  }
  await go('reports')
  await textClick('按项目查看','.counts button')
  await waitFor(()=>evaluate("!!document.querySelector('.layout .picker-trigger')"),'large project selector')
  await click('.layout .picker-trigger')
  await waitFor(()=>evaluate("!!document.querySelector('.picker-search input')"),'project picker')
  await fill('.picker-search input','生产网络改造 42')
  await click('.picker-option')
  await waitText('.materials-list summary','生产网络改造 42')
  await capture('report-groups',390)
  await go('ideas')
  await textClick('可复用资料')
  await waitFor(async()=>await count('.fw-grid aside button.fw-line')===6,'knowledge')
  const picked=()=>evaluate("document.querySelector('.fw-grid aside .picked b').textContent")
  const previous=await picked()
  await next()
  assert.notEqual(await picked(),previous)
  await waitText('.fw-grid section h2',await picked())
  await capture('knowledge',390)
  assert.ok((await audit()).wide<=1)
  await resize(1366)
  await click('.classic-profile')
  await waitText('dialog[open] h1','个人设置')
  await click('#classic-setting-employees')
  await waitFor(async()=>await count('.roster details')===8,'employee roles')
  await fill('.employees '+field,'联调岗位 16')
  await waitText('.roster summary','联调岗位 16')
  assert.equal(await count('.roster details'),1)
  await click('.roster summary')
  for(const w of [1366,390,320]){
    await resize(w)
    await capture('employees',w)
    assert.ok(await evaluate("document.querySelector('.employees').scrollWidth<=document.querySelector('.employees').clientWidth+1"))
  }
  console.log(views.length+' views × 4 widths, paging, filtering, keyboard focus, last-page deletion, task preview and timeline passed')
}
