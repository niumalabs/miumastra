import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {openDatabase} from '../../database/sqlite.mjs'
import {createCatalogService} from '../../database/catalog-service.mjs'
import {createTaskService} from '../../database/task-service.mjs'

function seed(db){
  const catalog=createCatalogService(db),tasks=createTaskService(db)
  const date=n=>new Date(Date.now()+8*3600_000+n*86400_000).toISOString().slice(0,10)
  const lists=['客户项目','POC 与测试','投标相关'].map((name,i)=>catalog.createList({name,color:['#ab99ff','#ffc577','#72dfcc'][i],icon:i===0?'presentation':undefined}))
  const projects=['云帆智造','北辰航空','测试项目'].map((name,i)=>catalog.createProject({name,icon:i===0?'bot':undefined}))
  const add=(title,i,props)=>tasks.create({title,listId:lists[i].id,projectId:projects[i].id,...props})
  const personal=catalog.createList({name:'个人事务'})
  tasks.create({title:'完成 2026 年终总结',listId:personal.id,dueDate:date(-2),status:'waiting'})
  add('整理松柏联测的三条反馈',2,{listId:lists[0].id,dueDate:date(-1)})
  add('准备松柏联测的两条验证用例',2,{listId:lists[1].id,priority:'high',startDate:date(0),dueDate:date(0),dueTime:'17:30'})
  createTaskService(db,{clock:()=>Date.now()-8*86400_000}).create({
    title:'算力平台方案评审',projectId:projects[0].id,listId:lists[0].id,
    startDate:date(0),startTime:'09:30',dueDate:date(1),status:'doing'
  })
  add('核对推理性能测试数据',1,{startDate:date(0),startTime:'14:00',dueDate:date(0),dueTime:'15:00'})
  add('与客户确认投标资料清单',2,{dueDate:date(0),dueTime:'20:30',status:'waiting'})
  add('整理客户访谈纪要',0,{dueDate:date(1)})
  tasks.create({title:'补充会议材料',priority:'high'})
  tasks.create({title:'整理清单资料',listId:lists[0].id,priority:'high'})
  const monday=(new Date(date(0)).getUTCDay()+6)%7
  for(let i=0;i<9;i++)add('验证任务 '+i,i%3,{status:'done',completedDate:date(-(i*i%(monday+1)))})
  db.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,?,?,?,?,?)')
    .run('home','weixin','demo','home',Date.now(),'确认演示时间','review')
  for(const [i,title] of ['智能制造平台试点需求沟通','北辰航空 · 容器平台技术交流'].entries())
    db.prepare('INSERT INTO meetings(id,source_key,title,recorded_at,summary) VALUES(?,?,?,?,?)')
      .run('meeting'+i,'key'+i,title,date(-i)+'T06:00:00Z','评审议题')
}

export async function checkHome({evaluate,command,waitFor,click,waitText,workspaceDirectory,formal}){
  assert.ok(formal)
  const output=process.env.NIUMA_HOME_SHOTS
  if(output)await mkdir(output,{recursive:true})
  async function view(width,name){
    await command('Emulation.setDeviceMetricsOverride',{width,height:width<600?812:900,deviceScaleFactor:1,mobile:false})
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'首页横向溢出 '+width)
    assert.ok(await evaluate(`[...document.querySelectorAll('.home .line')].every(row=>{
      const box=selector=>row.querySelector(selector).getBoundingClientRect()
      return row.scrollWidth<=row.clientWidth+1 && box('b').left===box('small').left &&
        box('b').right<=box('.state').left && box('b').bottom<=box('small').top &&
        (!row.querySelector('time') || (Math.abs(box('time').right-box('.state').right)<1 &&
          Math.abs(box('time').top-box('small').top)<1))
    })`),'任务标题、归属、状态和日期应对齐且不重叠 '+width)
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.home .dial svg'),
      svg=>svg.clientWidth>=40&&svg.clientWidth===svg.parentElement.clientWidth)`),[true,true,true],'进度环 '+width)
    assert.ok(await evaluate(`[...document.querySelectorAll('.home .layout[open] .layout-panel,.home .extras summary,.home .stats button')].every(el=>{
      const rect=el.getBoundingClientRect()
      return rect.left>=0&&rect.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1
    })`),'操作区异常 '+width)
    if(output&&name){
      const height=await evaluate('document.documentElement.scrollHeight')
      const {data}=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height,scale:1}})
      await writeFile(join(output,name+'-'+width+'.png'),Buffer.from(data,'base64'))
    }
  }
  await view(1366,'empty')
  const db=openDatabase(join(workspaceDirectory,'workspace.sqlite'))
  try{seed(db)}finally{db.close()}
  await command('Page.reload',{ignoreCache:true})
  await waitText('.home .projects','云帆智造')
  await waitText('.home .stack:nth-child(2)','北辰航空')
  await waitFor(()=>evaluate("document.querySelectorAll('.home .work-plan .line').length===3"),'今日重点加载')
  for(const selector of ['.projects [data-project-mark=bot]','.projects [data-project-mark=plane]'])
    assert.ok(await evaluate(`!!document.querySelector('.home ${selector}')`),selector)
  const contextFor=title=>evaluate(`(()=>{
    const row=[...document.querySelectorAll('.home .line')].find(el=>el.querySelector('b')?.textContent===${JSON.stringify(title)})
    return row && Array.from(row.querySelectorAll('small span:not(.task-context)'),el=>el.textContent)
  })()`)
  for(const width of [320,390,480,640,768,900,1024,1100,1280,1600,1366])await view(width,'home')
  if(output){
    const clip=await evaluate(`(()=>{
      const {x,y,width,height}=document.querySelector('.home .work-plan').closest('article').getBoundingClientRect()
      return {x:x+scrollX,y:y+scrollY,width,height,scale:1}
    })()`)
    const {data}=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip})
    await writeFile(join(output,'today-focus.png'),Buffer.from(data,'base64'))
  }
  await click('.home .more-focus')
  assert.ok(await evaluate("document.querySelectorAll('.work-plan .line').length>3"))
  await view(390,'expanded')
  assert.deepEqual(await contextFor('完成 2026 年终总结'),['个人事务'])
  assert.deepEqual(await contextFor('整理松柏联测的三条反馈'),['测试项目','客户项目'])
  assert.deepEqual(await contextFor('准备松柏联测的两条验证用例'),['测试项目','POC 与测试'])
  assert.deepEqual(await contextFor('算力平台方案评审'),['云帆智造','客户项目','8 天未记进展'])
  assert.deepEqual(await contextFor('整理清单资料'),['客户项目'])
  assert.deepEqual(await contextFor('补充会议材料'),['待分类'])
  assert.equal(await evaluate("document.querySelectorAll('.home .line :is([data-project-mark],[data-list-mark],.inbox)').length"),0)
  assert.equal(await evaluate(`new Set(Array.from(document.querySelectorAll('.home .work-plan .line b'),
    el=>Math.round(el.getBoundingClientRect().left))).size`),1,'项目、清单和收件箱任务标题应对齐')
  const rowBox=()=>evaluate(`(()=>{
    const row=document.querySelector('.home .work-plan .line')
    row.scrollIntoView({block:'center'})
    const {x,y,width,height}=row.getBoundingClientRect()
    return {x,y,width,height}
  })()`)
  const box=await rowBox()
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:box.x+10,y:box.y+10})
  await waitFor(()=>evaluate("document.querySelector('.home .work-plan .line').matches(':hover')"),'任务行悬停')
  assert.deepEqual(await rowBox(),box,'悬停时任务行不应位移')
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0})
  await evaluate("document.querySelector('.home .work-plan .line').focus()")
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
  await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
  assert.ok(await evaluate("document.activeElement===document.querySelectorAll('.home .work-plan .line')[1] && getComputedStyle(document.activeElement).outlineStyle!=='none'"),'任务行应有键盘焦点')
  await view(1366,'expanded')
  await click('.home .more-focus')
  assert.equal(await evaluate("document.querySelectorAll('.work-plan .line').length"),3)
  await click('.home .stats button')
  await waitText('.home h2','今日待办')
  assert.deepEqual(await contextFor('核对推理性能测试数据'),['#5','北辰航空','POC 与测试'])
  await view(1366,'tasks')
  await click('.home .layout summary')
  await view(390,'layout')
  await click('.home .layout summary')
  await click('.home .stats button')
  await waitText('.home h2','今日重点')
  for(const [index,label] of [[2,'已逾期'],[3,'等待反馈'],[4,'本周完成']]){
    const selector='.home .stats button:nth-child('+index+')'
    await click(selector)
    await waitText('.home h2',label)
    await view(320)
    await click(selector)
  }
  await waitText('.home h2','今日重点')
  await click('.home .brief summary')
  await waitText('.home .brief','工作简报')
  await view(320,'brief')
  await click('.home .brief summary')
  await evaluate(`document.querySelectorAll('.home .project-title b,.home .line b,.home .line .task-context span,.home .scheduled b').forEach(el=>el.textContent='项目长名称示例'.repeat(15))`)
  await view(320,'long')
  await view(1280,'long')
  const action=await evaluate("document.querySelector('.home .next-up')?'.home .next-up':'.home .work-plan .line'")
  await click(action)
  await waitFor(()=>evaluate("!!document.querySelector('dialog[open] .task-editor-fields')"),'首页打开任务')
  console.log('工作总览检查通过')
}
