import assert from 'node:assert/strict'

// Exercise the actual links, not just the route URLs. A query-only change
// must not cause the task list's parent link to look selected as well.
export async function checkRouteExperience({evaluate,command,waitFor,resize,click,inView}) {
  const frames=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  const visit=async route=>{
    await evaluate("location.hash='#/"+route+"';true")
    await waitFor(()=>evaluate("document.querySelector('main[data-page="+route.split('?')[0]+"] h1')?.textContent"),route)
    await frames()
  }
  const labels=['今日','最近 7 天','全部任务','待分类','已完成','筛选器']
  const tab=i=>'.task-tabs a:nth-child('+(i+1)+')'
  const current=i=>waitFor(()=>evaluate(`document.querySelector('.task-tabs [aria-current=page]')?.textContent.trim()===${JSON.stringify(labels[i])}`),labels[i])
  const pick=async i=>{
    await click(tab(i))
    await current(i)
    await frames()
  }
  for(const width of [1440,768,375]){
    await resize(width,800)
    await visit('today')
    await evaluate('window.originalTabs=document.querySelector(".task-tabs");true')
    const geometry=()=>evaluate(`(()=>{
      const pos=element=>{
        const {x,y}=element.getBoundingClientRect()
        return [Math.round(x),Math.round(y)]
      }
      return {
        tabs:[...document.querySelectorAll('.task-tabs a')].map(pos),
        toolbar:pos(document.querySelector('.legacy-task-toolbar')),
        search:pos(document.querySelector('.legacy-task-toolbar input[type=search]')),
        quick:document.querySelector('.legacy-quick-task')?pos(document.querySelector('.legacy-quick-task')):null
      }
    })()`)
    const start=await geometry()
    assert.equal(start.tabs.length,labels.length)
    for(const i of [1,2,3,4,5,0]){
      await pick(i)
      const currentPage=await geometry()
      const key=width+' / '+labels[i]
      assert.deepEqual(currentPage.tabs,start.tabs,key+' tab positions')
      assert.deepEqual(currentPage.toolbar,start.toolbar,key+' toolbar origin')
      assert.deepEqual(currentPage.search,start.search,key+' search field')
      if(i<4)assert.deepEqual(currentPage.quick,start.quick,key+' quick creation')
      assert(await evaluate(`originalTabs===document.querySelector('.task-tabs')
        &&originalTabs.querySelectorAll('[aria-current=page]').length===1
        &&document.querySelectorAll('.classic-nav-link[aria-current=page]').length===1
        &&document.documentElement.scrollWidth<=innerWidth+1`),key)
      assert(await inView(tab(i)),key+' reachable')
    }
    await evaluate('delete window.originalTabs')
  }
  // Escape returns the keyboard to the menu button without scrolling.
  await click('.classic-mobile-toggle')
  await waitFor(()=>evaluate("document.querySelector('main').inert && document.activeElement.matches('.classic-nav-link[aria-current=page]')"),'drawer focus')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await waitFor(()=>evaluate("!document.querySelector('main').inert && document.activeElement.matches('.classic-mobile-toggle')"),'drawer Escape')

  await resize(1280,720)
  await pick(2)
  const point=await evaluate(`(()=>{const {x,y,width,height}=document.querySelector('${tab(3)}').getBoundingClientRect();return {x:x+width/2,y:y+height/2}})()`)
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...point})
  await waitFor(()=>evaluate(`document.querySelector('${tab(3)}').matches(':hover')`),'hover another tab')
  assert(await evaluate(`getComputedStyle(document.querySelector('${tab(2)}')).backgroundColor!==getComputedStyle(document.querySelector('${tab(3)}')).backgroundColor`))
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1})
  // Rapid clicks must leave the last destination usable without a queue of
  // animations. Avoid wall-clock thresholds on shared CI machines.
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
  try{
    await evaluate(`[...document.querySelectorAll('.task-tabs a')].slice(3).forEach(link=>link.click());true`)
    await current(5)
    assert(await evaluate("location.hash==='#/tasks?filters=1' && document.querySelector('.workspace-page').getAnimations().length===0"))
    assert(await inView('.filter-manager button'))
  }finally{
    await command('Emulation.setEmulatedMedia',{features:[]})
  }

  await resize(1280,380)
  await visit('tasks?q=sample')
  const search='.legacy-task-toolbar input[type=search]'
  await waitFor(()=>evaluate(`document.querySelector('${search}')?.value==='sample'`),'query restored')
  const before=await evaluate('window.scrollTo(0,120);scrollY')
  assert(before>0,'scrollable task page')
  await click('.classic-side .classic-profile')
  await waitFor(()=>evaluate("document.querySelector('.is-settings')?.open"),'settings over task view')
  assert.equal(await evaluate(`document.querySelector('${search}').value`),'sample')
  await click('.classic-settings [aria-label=关闭]')
  await waitFor(()=>evaluate("!document.querySelector('.is-settings').open && location.hash==='#/tasks?q=sample'"),'return to search')
  await frames()
  assert.equal(await evaluate('scrollY'),before)
  assert.equal(await evaluate(`document.querySelector('${search}').value`),'sample')
  await click('.classic-nav-link[data-nav=calendar]')
  await waitFor(()=>evaluate("!!document.querySelector('.month-frame') && scrollY===0"),'new page starts at top')
  await evaluate('history.back();true')
  await waitFor(()=>evaluate(`location.hash==='#/tasks?q=sample' && scrollY===${before}`),'browser back restores position')

  // Use a fixed year boundary, regardless of the day the suite is run.
  await resize(320,740)
  await visit('calendar?day=2026-12-31')
  const dateChanged=day=>waitFor(()=>evaluate(`location.hash.includes('day=${day}')`),'scheduled date '+day)
  assert(await inView('.period-navigation [aria-label=下个月]'))
  await click('.period-navigation [aria-label=下个月]')
  await dateChanged('2027-01-31')
  await click('.period-navigation [aria-label=下个月]')
  await dateChanged('2027-02-28')
  await click('.planner-tabs button:last-child')
  await waitFor(()=>inView('.period-navigation [aria-label=下一天]'),'day controls')
  await click('.period-navigation [aria-label=下一天]')
  await dateChanged('2027-03-01')
  await visit('week-plan?day=2026-12-31')
  await click('.period-navigation [aria-label=下周]')
  await dateChanged('2027-01-07')
  await click('.period-navigation button:nth-child(2)')
  await waitFor(()=>evaluate("!!document.querySelector('.week-days [aria-current=date][aria-pressed=true]')"),'current week')
  assert(await evaluate("document.querySelector('.week-today').offsetHeight<30"),'today badge on one line')

  await visit('reviews')
  await click('[aria-controls=review-history]')
  await waitFor(()=>evaluate("document.querySelector('main h1').textContent==='复盘记录'"),'review history title')
  await click('[aria-controls=review-write]')
  await waitFor(()=>evaluate("document.querySelector('main h1').textContent==='每日复盘'"),'back to daily review')

  await resize(1440,840)
  await visit('operations')
  await waitFor(()=>evaluate("!!document.querySelector('.operation-plan')"),'operation plans')
  await evaluate(`(()=>{
    const original=window.fetch
    const state=window.logsCheck={original,plan:document.querySelector('.operation-plan')}
    const gate=new Promise(resolve=>{state.release=resolve})
    window.fetch=async(url,options)=>{
      const {pathname,searchParams}=new URL(url,location.href)
      if(pathname==='/api/operations' && searchParams.get('kind')==='jobs')await gate
      return original(url,options)
    }
    return true
  })()`)
  try{
    await click('.operation-history .message-tabs button:last-child')
    await waitFor(()=>evaluate("!!document.querySelector('.operation-history[aria-busy=true] button:last-child[aria-pressed=true]')"),'switching to job history')
    assert(await evaluate("document.querySelector('.operation-plan')===logsCheck.plan && !document.querySelector('.operation-list article')"))
  }finally{
    await evaluate("logsCheck.release();window.fetch=logsCheck.original;delete window.logsCheck")
  }
  await waitFor(()=>evaluate("!!document.querySelector('.operation-history[aria-busy=false]')"),'job history loaded')
}

// Hold a real detail response until the user has already selected a different
// message. Neither the old text nor its action buttons can remain interactive.
export async function checkIntakeSelection({evaluate,waitFor,waitText,click}){
  await evaluate(`(()=>{
    const original=window.fetch
    const state=window.pendingDetail={original,lists:0,details:0}
    // The freshly inserted fixtures may also trigger an independent SSE
    // snapshot. Let it settle after counting selection and refresh requests.
    const snapshotGate=new Promise(resolve=>{state.release=resolve})
    window.fetch=async(url,options)=>{
      const {pathname,searchParams}=new URL(url,location.href)
      if(pathname==='/api/workspace')await snapshotGate
      if(pathname==='/api/messages')state.lists++
      const response=await original(url,options)
      if(pathname==='/api/messages/detail'){
        state.details++
        if(searchParams.get('id')==='next-ui'){
          await new Promise(resolve=>{state.resume=resolve})
        }
      }
      return response
    }
    return true
  })()`)
  try{
    const select=label=>evaluate(`[...document.querySelectorAll('.inbox-rows .intake-row')].find(row=>row.textContent.includes('${label}')).click();true`)
    await select('弹窗验证下一条')
    await waitFor(()=>evaluate("!!pendingDetail.resume"),'holding second detail')
    assert.equal(await evaluate("!!document.querySelector('.inbox-detail .inbox-actions')"),false)
    await select('弹窗验证第一条')
    await waitText('.inbox-detail','弹窗验证第一条')
    await evaluate("pendingDetail.resume();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
    assert(await evaluate("document.querySelector('.message-original').textContent.includes('弹窗验证第一条')"))
    assert.deepEqual(await evaluate("[pendingDetail.lists,pendingDetail.details]"),[0,2])
    await click('.inbox-refresh')
    await waitFor(()=>evaluate("!document.querySelector('.inbox-refresh').disabled"),'explicit refresh completed')
    assert.deepEqual(await evaluate("[pendingDetail.lists,pendingDetail.details]"),[1,3],'explicit refresh reloads the list and detail')
  }finally{
    await evaluate("pendingDetail.resume?.();pendingDetail.release();window.fetch=pendingDetail.original;delete window.pendingDetail")
  }
}

export async function checkDeletedToolbar({resize,evaluate,click,waitFor}){
  // Once a task is deleted the extra button used to force only All Tasks
  // to wrap at tablet widths. The same holds for the batch-action button.
  await resize(768,800)
  const positions=()=>evaluate(`['.legacy-task-toolbar input[type=search]','.legacy-quick-task'].map(selector=>{
    const {x,y}=document.querySelector(selector).getBoundingClientRect()
    return [Math.round(x),Math.round(y)]
  })`)
  await click('.task-tabs a:first-child')
  await waitFor(()=>evaluate("location.hash==='#/today' && !!document.querySelector('.day-cover') && scrollY===0"),'today with deleted tasks')
  const before=await positions()
  await click('.task-tabs a:nth-child(3)')
  await waitFor(()=>evaluate("!!document.querySelector('.show-deleted') && scrollY===0"),'visible deleted button')
  assert.deepEqual(await positions(),before,'search and quick creation aligned with trash button')
  await resize(1440,840)
}

export async function checkBoardBounds({resize,evaluate}){
  for(const width of [1080,1440]){
    await resize(width,800)
    assert(await evaluate(`(()=>{
      const cards=[...document.querySelectorAll('.board-task-card')]
      return cards.length>0 && cards.every(card=>{
        const rect=card.getBoundingClientRect()
        return [...card.querySelectorAll('.board-stage-pill,.board-meta-date,.board-card-head,.board-task-footer,button')].every(element=>{
          const area=element.getBoundingClientRect()
          return area.width===0 || (area.x>=rect.x-1 && area.right<=rect.right+1)
        })
      })
    })()`),'board contents fit inside their card at '+width)
  }
}
