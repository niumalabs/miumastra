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

function layoutIssues(){
  const issues=[]
  const one=s=>document.querySelector(s)
  const rect=s=>one(s).getBoundingClientRect()
  const watch='.page,.catalog-hero,.page-heading,.catalog-tiles article,.project-toolbar,.list-tabs,.list-footer,.project-name,.catalog-metrics'
  for(const el of [document.documentElement,...document.querySelectorAll(watch)]){
    if(el.clientWidth && el.scrollWidth>el.clientWidth+1)issues.push([el.className,el.clientWidth,el.scrollWidth])
  }
  if(rect('.catalog-hero h1').right>=rect('.catalog-hero button').left)issues.push('标题与新建按钮相交')
  if(!one('.catalog-hero img').naturalWidth)issues.push('背景未加载')
  if(!one('.catalog-hero svg[aria-hidden=true]'))issues.push('页头图标缺失')
  for(const el of document.querySelectorAll('.paper-edges,.bearings')){
    if(el.getBoundingClientRect().height<40)issues.push('装饰图被全局图标样式压缩')
  }
  for(const row of document.querySelectorAll('.list-footer')){
    if(new Set([...row.children].map(el=>el.offsetTop)).size>1)issues.push('卡片操作换行')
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
  async function checkWidths(route,widths=[320,390,540,768,1024,1600,1366]){
    await evaluate("document.querySelector('.catalog-hero img').decode()")
    for(const width of widths){
      await view(width)
      if(output){
        const {data}=await command('Page.captureScreenshot',{format:'png'})
        await writeFile(join(output,route+'-'+width+'.png'),Buffer.from(data,'base64'))
      }
      const issues=await evaluate('('+layoutIssues.toString()+')()')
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
  await click('.card-link[aria-label="查看任务 · 客户项目"]')
  await waitText('.list-intro h1','客户项目')
  assert.ok(await evaluate("!document.querySelector('.catalog-hero')"))

  await go('projects')
  await waitText('.project-grid','云帆智造')
  await evaluate("document.querySelector('.classic-notice button')?.click()")
  await checkWidths('projects')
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
  await click('.project-actions .back')
  await waitText('.catalog-hero','项目总览')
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
  await go('lists')
  await waitText('.collection-grid','跨团队')
  await checkWidths('lists-long',[320,768,1366])
  assert.equal(await evaluate("parseFloat(getComputedStyle(document.querySelector('.top-sheet')).transitionDuration)"),0)
  console.log('清单和项目总览检查通过，含空页、窄屏、进度、深色清单、归档恢复、逾期、状态筛选、键盘跳转、长标题和减少动态效果')
}
