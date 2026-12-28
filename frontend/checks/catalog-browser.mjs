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
}

function layoutIssues(surface,expectedScene){
  const issues=[]
  const one=s=>document.querySelector(s)
  const rect=s=>one(s).getBoundingClientRect()
  const watch='.page,.catalog-hero,.page-heading,.catalog-tiles article,.project-toolbar,.list-tabs,.list-footer,.project-name,.catalog-metrics,.workspace-banner,.inbox-header-actions,.board-tools,.cover-heading,.channel-status'
  for(const el of [document.documentElement,...document.querySelectorAll(watch)]){
    if(el.clientWidth && el.scrollWidth>el.clientWidth+1)issues.push([el.className,el.clientWidth,el.scrollWidth])
  }
  if(surface==='catalog'){
    if(rect('.catalog-hero h1').right>=rect('.catalog-hero button').left)issues.push('标题与新建按钮相交')
    if(!one('.catalog-hero img').naturalWidth)issues.push('背景未加载')
    if(!one('.catalog-hero svg[aria-hidden=true]'))issues.push('页头图标缺失')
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
    if(surface==='project'&&expectedScene!=='project'&&
        banner.querySelector('.page-heading-copy p')?.textContent!==one('.sales-hub nav .chosen')?.textContent){
      issues.push('项目栏目和标题不一致')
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
  for(const el of document.querySelectorAll('.paper-edges,.bearings')){
    if(el.getBoundingClientRect().height<40)issues.push('装饰图被全局图标样式压缩')
  }
  for(const row of document.querySelectorAll('.list-footer')){
    if(new Set([...row.children].map(el=>el.offsetTop)).size>1)issues.push('卡片操作换行')
  }
  for(const row of document.querySelectorAll('.board-actions,.inbox-search')){
    const cells=row.querySelectorAll(row.matches('.board-actions')?'.ui-button':'.ui-popover')
    if(new Set([...cells].map(el=>el.offsetTop)).size>1)issues.push('同组操作未对齐')
  }
  const filterRows=new Set([...document.querySelectorAll('.project-toolbar button')].map(el=>el.offsetTop))
  if(filterRows.size>2)issues.push('项目工具栏超过两排')
  return issues
}

export async function checkCatalog({evaluate,command,waitFor,click,waitText,textClick,formal}){
  assert.ok(formal)
  const output=process.env.NIUMA_CATALOG_SHOTS
  if(output)await mkdir(output,{recursive:true})
  const settle=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  const go=route=>evaluate('location.hash='+JSON.stringify('#/'+route)+';true')
  const emblemColor=parent=>evaluate('getComputedStyle(document.querySelector('+JSON.stringify(parent+' [data-emblem]')+')).color')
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
  const widths=[320,390,540,768,1024,1600,1366]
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
  assert.equal(await evaluate(`document.querySelector('[aria-label="客户项目任务进度"]').getAttribute('aria-valuenow')`),'63')
  // A 320px window can leave just 309px for content with a classic 11px scrollbar.
  await checkWidths('lists-scrollbar',[309,390])
  const width=await evaluate("document.querySelector('.catalog-hero').clientWidth")
  await click('.list-tabs button:last-child')
  await waitText('.collection-grid','旧版资料')
  await settle()
  assert.equal(await evaluate("document.querySelector('.catalog-hero').clientWidth"),width,'切换短清单时页头宽度不变')
  await checkWidths('archive',[320,768,1366])
  await textClick('恢复使用','.list-footer button')
  await waitText('.empty-state','暂无已归档清单')
  await click('.list-tabs button:first-child')
  await waitText('.collection-grid','旧版资料')
  await click('.catalog-card:has([aria-label="旧版资料任务进度"]) button')
  await waitText('.list-dialog[open]','编辑清单')
  assert.equal(await evaluate("document.querySelector('.list-dialog input[type=color]').value"),'#101014')
  await textClick('取消','.list-dialog button')
  await click('.catalog-card:has([aria-label="旧版资料任务进度"]) button:last-child')
  await textClick('确认','.ui-confirm button')
  await waitFor(()=>evaluate("document.querySelectorAll('.catalog-card').length===5"),'archive list')
  await evaluate("document.querySelector('.classic-notice button')?.click()")
  await click('.card-link[aria-label="查看任务 · 客户项目"]')
  await waitText('.list-intro h1','客户项目')
  assert.ok(await evaluate("!document.querySelector('.catalog-hero')"))
  await click('.classic-nav-link[title="周报与知识沉淀"]')
  await waitText('.list-intro h1','周报与知识沉淀')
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
    await checkWidths(route.replace('?','-'),[320,768,1366],kind,scene)
  }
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
  const firstColor=await emblemColor('.project-card')
  const arrow=await evaluate(`(()=>{
    const {x,y,width,height}=document.querySelector('.project-card .arrow').getBoundingClientRect()
    return {x:x+width/2,y:y+height/2}
  })()`)
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...arrow})
  await settle()
  assert.ok(await evaluate(`!!document.elementFromPoint(${arrow.x},${arrow.y})?.closest('.project-name')`),'悬停箭头不遮挡卡片点击区域')
  const first=await evaluate("document.querySelector('.project-name').textContent")
  for(const type of ['mousePressed','mouseReleased']){
    await command('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...arrow})
  }
  await waitText('.project-cover h1',first)
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1})
  await checkWidths('project',[390,1366],'cover')
  assert.equal(await emblemColor('.project-cover'),firstColor)
  for(const section of ['brief','follow','technical','documents','profile']){
    await click('.sales-hub nav a[href*="section='+section+'"]')
    await waitText('.workspace-banner h1',first)
    await checkWidths('sales-'+section,[320,768,1366],'project',section)
  }
  await textClick('概况','.sales-hub nav a')
  await waitText('.project-cover h1',first)
  await click('.cover-progress a')
  await waitText('.task-intro h1',first)
  assert.equal(await emblemColor('.task-intro'),firstColor)
  await checkWidths('project-tasks',[320,768,1366],'project')
  await evaluate('history.back();true')
  await waitText('.project-cover h1',first)
  await click('.project-actions .back')
  await waitText('.catalog-hero','项目总览')
  const paused='.project-card[data-project-status="paused"]'
  const pausedColor=await emblemColor(paused)
  await click(paused+' .project-name')
  await waitText('.project-cover h1','北辰航空')
  assert.equal(await emblemColor('.project-cover'),pausedColor)
  await click('.catalog-controls a[href*="board"]')
  await waitText('.board-heading','北辰航空')
  assert.equal(await emblemColor('.board-heading'),pausedColor)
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
  await checkWidths('projects-long',[309,320,768,1366])
  await textClick('Atlas'.repeat(12),'.project-name')
  await waitText('.project-cover h1','Atlas')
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
  console.log('清单、项目、任务、收件箱和看板检查通过，含模块插图切换、四象限分区配色、双渠道、空页、窄屏、深色清单、归档恢复、逾期、键盘跳转、长标题和减少动态效果')
}
