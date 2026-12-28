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
  const projects=['云帆智造','北辰航空','星河物流'].map((name,i)=>catalog.createProject({name,icon:i===0?'bot':undefined}))
  const add=(title,i,props)=>tasks.create({title,listId:lists[i].id,projectId:projects[i].id,...props})
  add('确认智能助手的试点范围与验收标准',0,{dueDate:date(-2),status:'waiting'})
  add('提交容器平台扩容方案及报价',2,{dueDate:date(-1)})
  add('算力平台方案评审',0,{startDate:date(0),startTime:'09:30',status:'doing'})
  add('核对推理性能测试数据',1,{startDate:date(0),startTime:'14:00',dueDate:date(0),dueTime:'15:00'})
  add('与客户确认投标资料清单',2,{dueDate:date(0),dueTime:'20:30',status:'waiting'})
  add('整理客户访谈纪要',0,{dueDate:date(1)})
  tasks.create({title:'补充会议材料'})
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
  await evaluate('new Promise(resolve=>setTimeout(()=>resolve(true),950))')
  for(const selector of ['.projects [data-project-mark=bot]','.projects [data-project-mark=plane]','.work-plan [data-list-mark=presentation]'])
    assert.ok(await evaluate(`!!document.querySelector('.home ${selector}')`),selector)
  for(const width of [320,390,480,640,768,900,1024,1100,1280,1600,1366])await view(width,'home')
  await click('.home .more-focus')
  assert.ok(await evaluate("document.querySelectorAll('.work-plan .line').length>3"))
  await click('.home .more-focus')
  assert.equal(await evaluate("document.querySelectorAll('.work-plan .line').length"),3)
  await click('.home .stats button')
  await waitText('.home h2','今日待办')
  await view(1366,'tasks')
  await click('.home .layout summary')
  await view(390,'layout')
  await click('.home .layout summary')
  await click('.home .stats button')
  await waitText('.home h2','今日重点')
  await click('.home .brief summary')
  await waitText('.home .brief','工作简报')
  await view(320,'brief')
  await click('.home .brief summary')
  await evaluate(`document.querySelectorAll('.home .project-title b,.home .line b,.home .line small span,.home .scheduled b').forEach(el=>el.textContent='项目长名称示例'.repeat(15))`)
  await view(320,'long')
  await view(1280,'long')
  const action=await evaluate("document.querySelector('.home .next-up')?'.home .next-up':'.home .work-plan .line'")
  await click(action)
  await waitFor(()=>evaluate("!!document.querySelector('dialog[open] .task-editor-fields')"),'首页打开任务')
  console.log('工作总览检查通过')
}
