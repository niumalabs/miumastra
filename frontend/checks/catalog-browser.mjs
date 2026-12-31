import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

// All writes go to router-workbench-browser's temporary desktop workspace.
async function seedCatalog(longNames){
  async function post(path,data){
    const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    if(!res.ok)throw Error(path+' '+res.status+' '+await res.text())
    return res.json()
  }
  if(longNames){
    await post('lists/create',{name:'跨团队客户需求评审与联合解决方案验证'.repeat(3),color:'#0a0a0a'})
    await post('projects/create',{name:'Atlas'.repeat(12)})
    await post('projects/create',{name:'青云航空',status:'paused'})
    return
  }
  const groups=[
    ['客户项目','#ad9aff','云帆智造','active',5,8],
    ['投标相关','#8fa9ff','星河物流','active',3,7],
    ['POC 与测试','#efb783','北辰航空','paused',2,6],
    ['周报与知识沉淀','#71dabe','青禾能源','completed',5,5],
    ['个人事务','#df9fdb','海岚科技','planned',0,0]
  ]
  const yesterday=new Date(Date.now()-16*3600_000).toISOString().slice(0,10)
  for(const [name,color,company,status,done,total] of groups){
    const {list}=await post('lists/create',{name,color})
    const {project}=await post('projects/create',{name:company,status})
    for(let i=0;i<total;i++){
      const {task}=await post('tasks/create',{listId:list.id,projectId:project.id,title:company+' · 方案评审 '+(i+1),
        ...(i===done&&done===3?{dueDate:yesterday}:{})})
      if(i<done)await post('tasks/transition',{id:task.id,expectedRevision:task.revision,action:'complete',result:'评审通过'})
    }
  }
  const {list}=await post('lists/create',{name:'旧版资料',color:'#101014'})
  await post('lists/archive',{id:list.id})
  await post('projects/create',{name:'澄海物联网',status:'planned'})
  await post('organizer/ideas/save',{title:'把巡检结果整理成一页报告',categoryId:'idea',body:'先写结论，再列出需要跟进的异常项。',tags:'巡检,报告'})
  await post('organizer/ideas/save',{title:'支持按项目查看资源用量',categoryId:'need',body:'下次演示时加入按部门筛选和导出明细。',tags:'需求调研'})
  await post('organizer/ideas/save',{title:'离线演示环境搭建笔记',categoryId:'case',body:'整理部署步骤和验收清单，方便下次复用。',tags:'演示环境'})
}

function layoutIssues(surface,expectedScene){
  const issues=[]
  const one=s=>document.querySelector(s)
  const rect=s=>one(s).getBoundingClientRect()
  const watch='.page,.catalog-hero,.page-heading,.catalog-tiles article,.project-toolbar,.list-tabs,.list-footer,.project-name,.catalog-metrics,.workspace-banner,.inbox-header-actions,.board-tools,.cover-heading,.channel-status,.template-grid article,.record-actions,.idea-quick,.idea-note,.day-controls'
  for(const el of [document.documentElement,...document.querySelectorAll(watch)]){
    if(el.clientWidth && el.scrollWidth>el.clientWidth+1)issues.push([el.className,el.clientWidth,el.scrollWidth])
  }
  if(window.innerWidth>=1700){
    const header=rect('.catalog-hero,.workspace-banner,.project-cover')
    if(Math.abs(header.left-rect('.classic-crumb').left)>1||Math.abs(header.right-rect('.classic-top-actions').right)>1){
      issues.push('宽屏工作区与顶部导航错位')
    }
  }
  if(surface==='templates'){
    const cards=[...document.querySelectorAll('.template-grid article')]
    if(cards.length!==4||one('.template-group').textContent.includes('暂无模板'))issues.push('空模板组占位或模板缺失')
    if(rect('.page').width>1050&&new Set(cards.map(card=>card.offsetTop)).size!==1)issues.push('内置模板未排成一行')
  }
  if(surface==='ideas'&&rect('.idea-quick').height>60)issues.push('灵感快速记录占用过多空间')
  if(surface==='catalog'){
    if(rect('.catalog-hero h1').right>=rect('.catalog-hero button').left)issues.push('标题与新建按钮相交')
    if(!one('.catalog-hero img').naturalWidth)issues.push('背景未加载')
    const emblem=one('.catalog-hero .emblem[aria-hidden=true][focusable=false]')
    const subject=one('.catalog-hero.projects')?'.project-files':'.top-sheet'
    if(!emblem?.querySelector(subject))issues.push('页头图标与当前模块不匹配')
    if(emblem){
      const mark=emblem.getBoundingClientRect()
      if(mark.width<35||mark.right>=rect('.catalog-hero h1').left)issues.push('页头图标过小或与标题相交')
    }
  }else if(surface==='cover'){
    if(!one('.project-cover [data-emblem=project]'))issues.push('项目详情图标缺失')
  }else{
    const banner=one('.workspace-banner')
    if(banner?.dataset.banner!==surface)return ['页头类型不匹配',surface]
    const bounds=banner.getBoundingClientRect()
    const identity=rect('.workspace-banner .page-heading-identity')
    const mark=rect('.workspace-banner .visual-mark')
    const scene=banner.querySelector('[data-scene]')
    if(scene?.dataset.scene!==expectedScene||scene.getAttribute('aria-hidden')!=='true'){
      issues.push(['插图与视图不匹配',expectedScene,scene?.dataset.scene])
    }
    const subject=scene?.querySelector('svg > g')
    if(surface!=='today'&&!subject)issues.push('缺少模块插图主体')
    if(surface==='meetings'&&!one('.records-toggle')?.offsetWidth&&!subject?.getBoundingClientRect().width){
      issues.push('听记标题旁的空白区域未显示插图')
    }
    if(surface==='templates'&&bounds.width<400&&!subject?.getBoundingClientRect().width)issues.push('模板说明挤掉窄屏插图')
    if(surface==='ideas'&&bounds.width>=770&&Math.abs(rect('.idea-search').top-rect('.categories').top)>2){
      issues.push('搜索框没有和分类对齐')
    }
    if(surface==='project'&&expectedScene!=='project'){
      const chosen=one('.sales-hub nav .chosen[aria-current=page]')
      if(!chosen?.hash.includes('section='+expectedScene))issues.push('项目栏目与当前视图不一致')
      if(chosen&&banner.querySelector('.page-heading-copy p')?.textContent===chosen.textContent)issues.push('页头重复栏目名称')
    }
    const art=banner.querySelector('.workspace-scene')?.getBoundingClientRect()
    const actions=banner.querySelector('.page-heading-actions')?.getBoundingClientRect()
    if(surface==='quadrants'){
      const cells=[...banner.querySelectorAll('[data-cell]')]
      const sections=[...document.querySelectorAll('.quadrant-card')]
      if(!subject?.getBoundingClientRect().width||cells.length!==4||sections.length!==4)issues.push('四象限矩阵缺失')
      cells.forEach((cell,i)=>{
        const section=sections[i]
        if(cell.dataset.cell!==section?.dataset.quadrant||
            getComputedStyle(cell).color!==getComputedStyle(section.querySelector('.legacy-group-heading')).color){
          issues.push(['四象限插图与任务分区不对应',cell.dataset.cell])
        }
      })
    }
    if(!one('[data-emblem="'+surface+'"][aria-hidden=true]')||mark.width<35)issues.push('立体图标缺失或过小')
    const sameRow=actions?.width&&art&&actions.top<art.bottom-1
    if(art?.width&&(art.left<identity.right-1||art.right>(sameRow?actions.left:bounds.right)+1||
        art.top<bounds.top-1||art.bottom>bounds.bottom+1))issues.push('模块插图遮挡页头或越界')
    if(actions?.width&&actions.left<identity.right-1&&actions.top<identity.bottom-1)issues.push('标题与操作相交')
    for(const control of banner.querySelectorAll('a,button:not(:disabled),input:not(:disabled)')){
      const {left,top,width,height}=control.getBoundingClientRect()
      if(!width||!height)continue
      if(!control.contains(document.elementFromPoint(left+width/2,top+height/2)))issues.push('控件被遮挡 '+control.className)
    }
    if(!banner.classList.contains('long-name')&&bounds.width>=900){
      if(surface!=='today'&&(!subject?.getBoundingClientRect().width||art.height<70))issues.push('宽屏模块插图缺失')
      if(Math.abs(bounds.height-88)>1||Math.abs(mark.left-bounds.left-19)>1)issues.push('页头未对齐')
    }
  }
  for(const row of document.querySelectorAll('.list-footer')){
    if(new Set([...row.children].map(el=>el.offsetTop)).size>1)issues.push('卡片操作换行')
  }
  for(const title of document.querySelectorAll('.catalog-name')){
    if(title.clientHeight>41)issues.push('长标题撑高清单或项目卡片')
  }
  if(one('.report-range strong')&&rect('.report-range strong').height>26)issues.push('统计周期日期断行')
  for(const row of document.querySelectorAll('.board-actions,.inbox-search')){
    const cells=row.querySelectorAll(row.matches('.board-actions')?'.ui-button':'.ui-popover')
    if(new Set([...cells].map(el=>el.offsetTop)).size>1)issues.push('同组操作未对齐')
  }
  const filterRows=new Set([...document.querySelectorAll('.project-toolbar button')].map(el=>el.offsetTop))
  if(filterRows.size>2)issues.push('项目工具栏超过两排')
  return issues
}

export async function checkCatalog({evaluate,command,waitFor,click,fill,waitText,textClick,formal}){
  assert.ok(formal)
  const output=process.env.NIUMA_CATALOG_SHOTS
  if(output)await mkdir(output,{recursive:true})
  const settle=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  const go=route=>evaluate('location.hash='+JSON.stringify('#/'+route)+';true')
  const emblemColor=parent=>evaluate('getComputedStyle(document.querySelector('+JSON.stringify(parent+' [data-emblem]')+')).color')
  const markAt=(parent,kind)=>evaluate(`(()=>{
    const mark=document.querySelector(${JSON.stringify(parent+' [data-'+kind+'-mark]')})
    const field=mark.querySelector('linearGradient')
    return [mark.dataset.projectMark??mark.dataset.listMark,getComputedStyle(mark).color,mark.textContent.trim(),
      field.getAttribute('gradientTransform'),getComputedStyle(field.lastElementChild).stopColor]
  })()`)
  const projectMark=parent=>markAt(parent,'project')
  const listMark=parent=>markAt(parent,'list')
  async function view(width){
    await command('Emulation.setDeviceMetricsOverride',{width,height:width<600?812:900,deviceScaleFactor:1,mobile:false})
    await settle()
  }
  async function load(longNames=false){
    await evaluate('('+seedCatalog.toString()+')('+longNames+')')
    await evaluate('window.beforeCatalogReload=true')
    await command('Page.reload',{ignoreCache:true})
    await waitFor(()=>evaluate("!window.beforeCatalogReload && !!document.querySelector('.catalog-hero')"),'catalog reload')
  }
  const widths=[320,390,540,768,1024,1600,1920,1366]
  async function checkWidths(route,sizes=widths,surface='catalog',expectedScene=surface){
    if(surface==='catalog')await evaluate("document.querySelector('.catalog-hero img').decode()")
    for(const width of sizes){
      await view(width)
      if(output){
        const {data}=await command('Page.captureScreenshot',{format:'png'})
        await writeFile(join(output,route+'-'+width+'.png'),Buffer.from(data,'base64'))
      }
      const issues=await evaluate('('+layoutIssues.toString()+')('+JSON.stringify(surface)+','+JSON.stringify(expectedScene)+')')
      assert.deepEqual(issues,[],route+' '+width+'px '+JSON.stringify(issues))
    }
  }
  await view(1366)
  await go('lists')
  await waitText('.empty-state','还没有清单')
  await go('projects')
  await waitText('.empty-state','还没有项目')
  await load()
  await go('lists')
  await waitText('.collection-grid','客户项目')
  await checkWidths('lists')
  const clientCard='.catalog-card:has(.card-link[title="客户项目"])'
  const clientMark=await listMark(clientCard)
  assert.deepEqual(await listMark('.classic-list-link[title="客户项目"]'),clientMark)
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.catalog-card [data-list-mark]'),m=>m.dataset.listMark).sort()"),
    ['bid','briefcase','flask','person','report'])
  assert.ok(await evaluate(`[...document.querySelectorAll('.catalog-card')].every(card=>{
    const hit=selector=>{
      const {x,y,width,height}=card.querySelector(selector).getBoundingClientRect()
      return document.elementFromPoint(x+width/2,y+height/2)
    }
    return hit('.list-mark')?.closest('.card-link')&&hit('.catalog-metrics')?.closest('.card-link')
      &&hit('button')?.closest('button')===card.querySelector('button')
      &&hit('button:last-child')?.closest('button')===card.querySelector('button:last-child')
  })`),'清单整卡可以打开，编辑和归档按钮保持独立')
  assert.equal(await evaluate(`document.querySelector('[aria-label="客户项目任务进度"]').getAttribute('aria-valuenow')`),'63')
  // A 320px window can leave just 309px for content with a classic 11px scrollbar.
  await checkWidths('lists-scrollbar',[309,390])
  const width=await evaluate("document.querySelector('.catalog-hero').clientWidth")
  await click('.list-tabs button:last-child')
  await waitText('.collection-grid','旧版资料')
  await settle()
  assert.equal(await evaluate("document.querySelector('.catalog-hero').clientWidth"),width,'切换短清单时页头宽度不变')
  await checkWidths('archive',[320,768,1366])
  const oldMark=await listMark('.catalog-card')
  await textClick('恢复使用','.list-footer button')
  await waitText('.empty-state','暂无已归档清单')
  await click('.list-tabs button:first-child')
  await waitText('.collection-grid','旧版资料')
  const restored='.catalog-card:has(.card-link[title="旧版资料"])'
  await waitText(restored+' .catalog-metrics','暂无任务')
  assert.equal(await evaluate(`document.querySelectorAll('${restored} [role=progressbar]').length`),0)
  await click(restored+' button')
  await waitText('.list-dialog[open]','编辑清单')
  assert.deepEqual(await listMark('.list-dialog'),oldMark)
  assert.equal(await evaluate("document.querySelector('.list-dialog input[type=color]').value"),'#101014')
  await fill('.list-dialog input[maxlength]','客户会议')
  assert.equal((await listMark('.list-dialog'))[0],'meeting')
  assert.equal(await evaluate("document.querySelector('.list-dialog input[type=color]').value"),'#101014')
  await fill('.list-dialog input[type=color]','#ffffff')
  assert.notEqual((await listMark('.list-dialog'))[1],oldMark[1])
  await textClick('取消','.list-dialog button')
  assert.deepEqual(await listMark(restored),oldMark)
  await click(restored+' button:last-child')
  await textClick('确认','.ui-confirm button')
  await waitFor(()=>evaluate("document.querySelectorAll('.catalog-card').length===5"),'archive list')
  await evaluate("document.querySelector('.classic-notice button')?.click()")
  await click('.card-link[aria-label="查看任务 · 客户项目"]')
  await waitText('.list-intro h1','客户项目')
  assert.deepEqual(await listMark('.list-intro'),clientMark)
  assert.ok(await evaluate("!document.querySelector('.catalog-hero')"))
  await click('.classic-nav-link[title="周报与知识沉淀"]')
  await waitText('.list-intro h1','周报与知识沉淀')
  assert.deepEqual(await listMark('.list-intro'),await listMark('.classic-list-link[aria-current=page]'))
  await checkWidths('list',widths,'list')
  await go('messages?group=pending')
  await waitText('.inbox-heading','接入管理')
  await waitText('.inbox-list','云帆智造')
  await checkWidths('unbound',[320,1366],'messages')
  // Simulate connection state only. Never connect to a personal account.
  await evaluate(`(()=>{
    const original=window.fetch
    window.dingState='unconfigured'
    window.restoreChannels=()=>{window.fetch=original;delete window.restoreChannels;delete window.dingState}
    window.fetch=(url,opts)=>new URL(url,location.href).pathname==='/api/settings/connections'
      ?Promise.resolve(Response.json({mode:'local',wechat:{state:'connected',outbound:'ready'},dingtalk:{dingtalk:window.dingState}}))
      :original(url,opts)
    return true
  })()`)
  await click('.inbox-refresh')
  await waitText('.inbox-heading','发到微信')
  await checkWidths('messages',widths,'messages')
  await evaluate("window.dingState='disconnected'")
  await click('.inbox-refresh')
  await waitText('.channel-status','钉钉已断开')
  await checkWidths('messages-two',[309,390,474,768,1366],'messages')
  await evaluate("window.restoreChannels();true")
  await go('board')
  await waitText('.board-heading','项目看板')
  assert.ok(await evaluate("!document.querySelector('.board-heading [data-project-mark]')"))
  await checkWidths('board',widths,'board')

  // Check the same alignment contract when the sidebar, task tabs and toolbar change.
  const otherViews=[
    ['today'],['upcoming','calendar','upcoming'],['tasks'],['inbox'],['tasks?status=done','done'],['tasks?filters=1','filters'],
    ['tasks?message=catalog-ui','tasks','messages'],['tasks?meeting=sample','tasks','meetings'],
    ['tasks?scheduled=1&day=2026-12-28','calendar','timeline'],
    ['quadrants'],['meetings'],['week-plan','calendar','week'],['calendar'],['calendar?mode=timeline','calendar','timeline'],
    ['templates'],['ideas'],['reports'],['reports?kind=weekly','reports','weekly'],['operations'],['reviews']
  ]
  for(const [route,kind=route,scene=kind] of otherViews){
    await go(route)
    await waitFor(()=>evaluate("!!document.querySelector('.workspace-banner [data-scene="+scene+"]')"),route)
    if(route==='ideas')await waitText('.idea-grid','离线演示')
    if(route==='templates')await waitText('.template-group','售前周报整理')
    const sizes=['ideas','templates','reviews'].includes(route)?[320,768,1024,1920,1366]:[320,768,1366]
    await checkWidths(route.replace('?','-'),sizes,kind,scene)
    if(route==='templates'){
      const weekly='[data-template="builtin:weekly"]'
      await click(weekly+' .step-toggle')
      await waitText(weekly,'行业洞察')
      await click(weekly+' .step-toggle')
      assert.equal(await evaluate(`document.querySelectorAll('${weekly} li').length`),3)
      await view(320)
      await evaluate('window.scrollTo(0,document.body.scrollHeight);true')
      await click(weekly+' .record-actions .ui-button')
      await waitText('form.editor-panel','行业洞察')
      assert.ok(await evaluate("document.activeElement.matches('form.editor-panel input')&&document.activeElement.getBoundingClientRect().top>=0"))
      await textClick('取消','form.editor-panel button')
      assert.ok(await evaluate(`document.activeElement.matches('${weekly} .record-actions .ui-button')`))
      await evaluate("window.scrollTo(0,0);true")
      await textClick('新建模板','.template-heading button')
      await fill('.template-editor input[required]','客户演示')
      await fill('.template-notes label:last-child textarea','整理需求\n部署环境\n确认流程\n验收')
      await textClick('保存模板','.template-editor button')
      await waitText('[data-template=personal]','客户演示')
      await settle()
      assert.ok(await evaluate(`(()=>{
        const card=document.querySelector('[data-template=personal]')
        const controls=[...card.querySelectorAll('button')]
        const rows=new Set(controls.map(el=>Math.round(el.offsetTop+el.offsetHeight/2)))
        return rows.size===1&&controls.length===4&&card.scrollWidth<=card.clientWidth+1
      })()`),'个人模板的操作按钮应排列在同一行')
      await click('[data-template=personal] [aria-label="删除模板"]')
      await textClick('取消','[data-template=personal] button')
      assert.ok(await evaluate("!!document.querySelector('[data-template=personal] [aria-label=编辑模板]')"))
      await evaluate("document.querySelector('.classic-notice button')?.click()")
      await view(1366)
    }
    if(route==='ideas'){
      const before=await evaluate("document.querySelector('.idea-quick').getBoundingClientRect().top")
      await click('.categories [data-category="case"]')
      await fill('.idea-quick input','演示验收笔记')
      await click('.idea-quick button')
      await waitText('.idea-note[data-category="case"]','演示验收笔记')
      assert.equal(await evaluate("document.querySelector('.idea-quick').getBoundingClientRect().top"),before)
      assert.ok(await evaluate("document.activeElement.matches('.idea-quick input')&&document.querySelectorAll('.idea-note').length===2"))
      await evaluate("document.querySelector('.classic-notice button')?.click()")
    }
  }
  await view(320)
  const controlBounds=()=>evaluate("Array.from(document.querySelectorAll('.day-controls>button'),b=>[b.offsetLeft,b.offsetTop])")
  const todayBounds=await controlBounds()
  await click('.day-controls button[aria-label="前一天"]')
  await waitText('.day-title','回到今天')
  assert.deepEqual(await controlBounds(),todayBounds)
  await click('.day-title button')
  await waitText('.day-title small','今天')
  await view(1366)
  await click('.review-segment button:last-child')
  await waitText('.workspace-banner h1','复盘记录')
  await checkWidths('history',[320,641,768,1366],'reviews','history')
  await textClick('新建项目复盘','#review-history button')
  await waitText('.workspace-banner h1','项目复盘')
  await checkWidths('project-review',[320,768,1366],'reviews','project-review')

  await go('projects')
  await waitText('.project-grid','云帆智造')
  await evaluate("document.querySelector('.classic-notice button')?.click()")
  await checkWidths('projects')
  const firstMark=await projectMark('.project-card')
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.project-card [data-project-mark]'),m=>m.dataset.projectMark).sort()"),
    ['chip','factory','network','parcel','plane','power'])
  assert.ok(await evaluate(`[...document.querySelectorAll('.project-card [data-project-mark]')].every(m=>{
    const {x,y,width,height}=m.getBoundingClientRect()
    return width>27&&document.elementFromPoint(x+width/2,y+height/2)?.closest('.project-name')
  })`),'卡片图标不遮挡项目入口')
  const firstColor=await emblemColor('.project-card')
  const metricsPoint=await evaluate(`(()=>{
    const {x,y,width,height}=document.querySelector('.project-card .catalog-metrics').getBoundingClientRect()
    return {x:x+width/2,y:y+height/2}
  })()`)
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...metricsPoint})
  await settle()
  assert.ok(await evaluate(`!!document.elementFromPoint(${metricsPoint.x},${metricsPoint.y})?.closest('.project-name')`),'悬停和点按进度区都指向对应项目')
  const first=await evaluate("document.querySelector('.project-name').textContent")
  for(const type of ['mousePressed','mouseReleased']){
    await command('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...metricsPoint})
  }
  await waitText('.project-cover h1',first)
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1})
  await checkWidths('project',[390,1366],'cover')
  assert.deepEqual(await projectMark('.project-cover'),firstMark)
  assert.equal(await emblemColor('.project-cover'),firstColor)
  for(const section of ['brief','follow','technical','documents','profile']){
    await click('.sales-hub nav a[href*="section='+section+'"]')
    await waitText('.workspace-banner h1',first)
    await checkWidths('sales-'+section,[320,768,1366],'project',section)
    assert.deepEqual(await projectMark('.workspace-banner'),firstMark)
  }
  await textClick('概况','.sales-hub nav a')
  await waitText('.project-cover h1',first)
  const beforeTasks=await evaluate('location.hash')
  await click('.cover-progress button')
  await waitText('.project-tasks[open]',first)
  assert.equal(await evaluate('location.hash'),beforeTasks)
  await click('.project-tasks footer a')
  await waitText('.task-intro h1',first)
  assert.equal(await emblemColor('.task-intro'),firstColor)
  assert.deepEqual(await projectMark('.task-intro'),firstMark)
  await checkWidths('project-tasks',[320,768,1366],'project')
  await evaluate('history.back();true')
  await waitText('.project-cover h1',first)
  await click('.project-actions .back')
  await waitText('.catalog-hero','项目总览')
  const paused='.project-card[data-project-status="paused"]'
  const pausedColor=await emblemColor(paused)
  const pausedMark=await projectMark(paused)
  await click(paused+' .project-name')
  await waitText('.project-cover h1','北辰航空')
  assert.equal(await emblemColor('.project-cover'),pausedColor)
  await click('.catalog-controls a[href*="board"]')
  await waitText('.board-heading','北辰航空')
  assert.equal(await emblemColor('.board-heading'),pausedColor)
  assert.deepEqual(await projectMark('.board-heading'),pausedMark)
  await checkWidths('board-project',[309,320,540,768,900,960,1366],'board')
  await go('projects')
  await waitText('.project-grid','云帆智造')
  await click('.late-toggle')
  await waitText('.legacy-project-late','星河物流')
  await click('.project-toolbar button:nth-child(3)')
  await waitFor(()=>evaluate("document.querySelectorAll('.project-card').length===2 && !document.querySelector('.legacy-project-late')"),'active projects')
  const project=await evaluate("document.querySelector('.project-name').focus();document.activeElement.textContent")
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'})
  await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  await waitText('.project-cover h1',project)
  assert.ok(await evaluate("!document.querySelector('.catalog-hero')"))
  await click('.project-actions .back')
  await waitText('.catalog-hero','项目总览')

  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'prefers-color-scheme',value:'light'}]})
  await load(true)
  await waitText('.project-grid','Atlas')
  const planes=await evaluate(`[...document.querySelectorAll('.project-card [data-project-mark=plane]')].map(mark=>[
    getComputedStyle(mark).color,mark.querySelector('linearGradient').getAttribute('gradientTransform')
  ])`)
  assert.equal(planes.length,2)
  assert.notEqual(planes[0][0],planes[1][0],'同行业同状态的北辰航空和青云航空原来会撞色')
  assert.notEqual(planes[0][1],planes[1][1],'项目图标的底纹也应随名称变化')
  await checkWidths('projects-long',[309,320,768,1366])
  assert.equal(await evaluate("parseFloat(getComputedStyle(document.querySelector('.project-files')).transitionDuration)"),0)
  await textClick('Atlas'.repeat(12),'.project-name')
  await waitText('.project-cover h1','Atlas')
  assert.equal((await projectMark('.project-cover'))[2],'A')
  await click('.catalog-controls a[href*="board"]')
  await waitText('.board-heading','Atlas')
  await checkWidths('board-long',[309,390,768,1366],'board')
  await go('lists')
  await waitText('.collection-grid','跨团队')
  await checkWidths('lists-long',[320,768,1366])
  assert.equal(await evaluate("parseFloat(getComputedStyle(document.querySelector('.top-sheet')).transitionDuration)"),0)
  await click('.card-link[aria-label^="查看任务 · 跨团队"]')
  await waitText('.list-intro h1','跨团队')
  await checkWidths('list-long',[309,320,768,1366],'list')
  await click('.classic-list-new')
  await waitText('.list-dialog[open]','新建清单')
  await fill('.list-dialog input[maxlength]','客户需求')
  await click('.swatches input:checked')
  const pinned=await evaluate("document.querySelector('.list-dialog input[type=color]').value")
  await fill('.list-dialog input[maxlength]','【远航】')
  const preview=await listMark('.list-dialog')
  assert.equal(preview[2],'远')
  assert.equal(await evaluate("document.querySelector('.list-dialog input[type=color]').value"),pinned)
  await click('.list-dialog button[type=submit]')
  const created='.catalog-card:has(.card-link[title="【远航】"])'
  await waitText('.collection-grid','【远航】')
  assert.deepEqual(await listMark(created),preview)
  assert.deepEqual(await listMark('.classic-list-link[title="【远航】"]'),preview)
  await evaluate(`document.querySelector('${created} .card-link').focus();true`)
  for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  await waitText('.list-intro h1','【远航】')
  assert.deepEqual(await listMark('.list-intro'),preview)
  async function checkPicker(kind,choice){
    await click('.pick-icon')
    await waitText('.pick-icon','按名称自动')
    await waitText('.icon-tabs [aria-pressed=true]',kind==='list'?'办公':'技术')
    const seen=new Set()
    for(const group of ['办公','售前','技术','行业','生活']){
      await textClick(group,'.icon-tabs button')
      const labels=await evaluate(`[...document.querySelectorAll('.icon-grid label')].map(label=>{
        const svg=label.querySelector('svg')
        return !svg.querySelector('text') && svg.querySelector('path,rect,circle') && label.textContent.trim()
      })`)
      assert.equal(labels.length,12)
      assert.ok(labels.every(Boolean))
      labels.forEach(label=>seen.add(label))
      if(output && kind==='list'){
        await settle()
        const clip=await evaluate("(()=>{const {x,y,width,height}=document.querySelector('.icon-library').getBoundingClientRect();return {x,y,width,height,scale:1}})()")
        const {data}=await command('Page.captureScreenshot',{format:'png',clip})
        await writeFile(join(output,'library-'+group+'.png'),Buffer.from(data,'base64'))
      }
    }
    assert.equal(seen.size,60)
    await fill('.icon-search input','不存在的图标')
    await waitText('.no-icons','没有匹配')
    await fill('.icon-search input','ＧＰＵ')
    await waitText('.icon-grid','芯片')
    await evaluate("document.querySelector('.icon-search input').focus();true")
    for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
    await textClick(kind==='list'?'售前':'技术','.icon-tabs button')
    assert.equal(await evaluate("document.querySelector('.icon-search input').value"),'')
    await evaluate("document.querySelector('.icon-search input').blur();true")
    await click('.icon-grid input[aria-label="'+choice+'"]')
    for(const width of [320,1366]){
      await view(width)
      const bounds=await evaluate(`(()=>{
        const dialog=document.querySelector('dialog[open]')
        const {x,y,width,height}=dialog.getBoundingClientRect()
        const cells=[...dialog.querySelectorAll('.icon-grid input')]
        return {x,y,width,height,scale:1,count:cells.length,overflow:dialog.scrollWidth-dialog.clientWidth}
      })()`)
      assert.equal(bounds.count,12)
      assert.equal(bounds.overflow,0)
      if(output){
        const {count,overflow,...clip}=bounds
        const {data}=await command('Page.captureScreenshot',{format:'png',clip})
        await writeFile(join(output,kind+'-picker-'+width+'.png'),Buffer.from(data,'base64'))
      }
    }
  }
  await go('lists')
  await waitText('.collection-grid','【远航】')
  await click(created+' button')
  await waitText('.list-dialog[open]','编辑清单')
  await checkPicker('list','演示')
  await fill('.list-dialog input[maxlength]','远航会议')
  const chosenList=await listMark('.list-dialog')
  assert.equal(chosenList[0],'presentation')
  await click('.list-dialog button[type=submit]')
  await waitText('.collection-grid','远航会议')
  await evaluate('window.beforeCatalogReload=true')
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("!window.beforeCatalogReload && document.querySelector('.collection-grid')?.textContent.includes('远航会议')"),'reload manual list icon')
  const renamed='.catalog-card:has(.card-link[title="远航会议"])'
  assert.deepEqual(await listMark(renamed),chosenList)
  assert.deepEqual(await listMark('.classic-list-link[title="远航会议"]'),chosenList)
  await click(renamed+' .card-link')
  await waitText('.list-intro h1','远航会议')
  assert.deepEqual(await listMark('.list-intro'),chosenList)
  await go('lists')
  await waitText('.collection-grid','远航会议')
  await click(renamed+' button')
  await waitText('.list-dialog[open]','编辑清单')
  await click('.reset-icon')
  assert.equal(await evaluate("document.activeElement.matches('.pick-icon')"),true)
  assert.equal((await listMark('.list-dialog'))[0],'meeting')
  await click('.list-dialog button[type=submit]')
  await waitFor(async()=>(await listMark(renamed))[0]==='meeting','restore list icon after snapshot refresh')

  await go('projects')
  await waitText('.catalog-hero','项目总览')
  await click('.catalog-hero .ui-button')
  await waitText('.project-editor[open]','新建项目')
  await fill('.project-editor input[required]','远航科技')
  assert.equal((await projectMark('#project-editor-heading'))[0],'chip')
  await checkPicker('project','机器人')
  await click('.project-editor-actions button')
  await waitText('.project-cover h1','远航科技')
  assert.equal((await projectMark('.project-cover'))[0],'bot')
  await click('.catalog-controls button')
  await waitText('.project-editor[open]','编辑项目')
  await fill('.project-editor input[required]','远航航空')
  const chosenProject=await projectMark('#project-editor-heading')
  assert.equal(chosenProject[0],'bot')
  await click('.project-editor-actions button')
  await waitText('.project-cover h1','远航航空')
  await click('.catalog-controls a[href*="board"]')
  await waitText('.board-heading','远航航空')
  assert.deepEqual(await projectMark('.board-heading'),chosenProject)
  await go('projects')
  await waitText('.project-grid','远航航空')
  assert.deepEqual(await projectMark('.project-card:has([title="远航航空"])'),chosenProject)
  await click('.project-name[title="远航航空"]')
  await waitText('.project-cover h1','远航航空')
  await click('.catalog-controls button')
  await waitText('.project-editor[open]','编辑项目')
  await click('.pick-icon')
  assert.equal(await evaluate("document.querySelector('.icon-grid input:checked').getAttribute('aria-label')"),'机器人')
  await click('.reset-icon')
  await click('.project-editor-actions button')
  await waitFor(()=>evaluate("!!document.querySelector('.project-cover [data-project-mark=plane]')"),'restore project icon')
  console.log('清单及项目手选图标、改名保留、跨页显示和恢复自动通过')
  console.log('清单、项目、任务、收件箱和看板检查通过，含清单和项目图标跨页一致性、改名预览、卡片点击区域、长标题、报告周期、宽窄屏、模板预览与焦点、灵感快记、复盘翻页、模块插图、键盘跳转和减少动态效果')
}
