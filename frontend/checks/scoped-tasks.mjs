import assert from 'node:assert/strict'
import {shiftDay} from '../src/composables/dates.ts'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {checkRouteControls} from './control-alignment.mjs'

export function seedListNavigation(catalog,tasks,day){
  const list=catalog.createList({id:'list-navigation',name:'清单切换样本',color:'#71dabe'})
  catalog.createList({id:'list-empty',name:'长清单标题与窄窗口任务切换检查'.repeat(3)})
  catalog.archiveList(catalog.createList({id:'list-archived',name:'归档空清单'}).id)
  const timeline=catalog.createList({id:'schedule-check',name:'跟进安排'})
  const dates=[[-2,'核实试点范围和网络需求'],[0,'整理本次沟通纪要'],[1,'确认集群选型'],[5,'完成技术方案评审'],[9,'与客户确认交付计划']]
  for(const [offset,title] of dates)tasks.create({listId:timeline.id,title,dueDate:shiftDay(day,offset)})
  tasks.create({listId:timeline.id,title:'梳理可复用的材料'})
  const closed=tasks.create({listId:timeline.id,title:'旧版选型说明'})
  tasks.transition(closed.id,'close',{expectedRevision:closed.revision})
  tasks.create({listId:timeline.id,title:'初步调研',status:'done',completedDate:day})
  tasks.create({listId:list.id,title:'指定清单已完成',status:'done',completedDate:day})
  tasks.create({listId:list.id,title:'指定清单待处理',priority:'high'})
}

export async function checkTaskContext(evaluate,title){
  assert.equal(await evaluate("document.querySelector('.classic-crumb strong').textContent"),title)
  assert.equal(await evaluate("document.querySelector('.task-intro h1').textContent"),title)
  assert(await evaluate("!document.querySelector('.task-tabs,.has-task-tabs,.show-deleted,.deleted-list')"),title+' global controls')
}

function listHeaderFits(){
  const rect=selector=>document.querySelector(selector).getBoundingClientRect()
  const art=rect('.list-intro .workspace-scene')
  const metrics=rect('.legacy-task-metrics')
  const top=rect('.classic-canvas').top+parseFloat(getComputedStyle(document.querySelector('.classic-canvas')).paddingTop)
  return document.documentElement.scrollWidth<=innerWidth+1 && Math.abs(top-rect('.task-intro').top)<1
    && (!art.width || art.left>=rect('.page-heading-identity').right-1 && (art.bottom<=metrics.top+1 || art.right<=metrics.left+1))
}

export async function checkListNavigation({command,evaluate,resize,click,fill,textClick,waitText,waitFor,day}){
  await evaluate("location.hash='#/tasks?list=schedule-check';true")
  await waitText('.list-intro h1','跟进安排')
  for(const width of [1366,390]){
    await resize(width,900)
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.legacy-task-group')].map(g=>g.dataset.group)"),['overdue','today','tomorrow','near','later','undated','done','closed'])
    assert.equal(await evaluate("document.querySelectorAll('.legacy-task-row').length"),6)
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
    if(process.env.NIUMA_TASK_SHOTS){
      await evaluate("document.querySelector('[data-group=closed]').scrollIntoView({block:'end'});true")
      const {data}=await command('Page.captureScreenshot',{format:'png'})
      await writeFile(join(process.env.NIUMA_TASK_SHOTS,'groups-'+width+'.png'),Buffer.from(data,'base64'))
    }
  }
  await click('[data-group=closed] .legacy-group-heading')
  await waitText('[data-group=closed] .legacy-task-row','旧版选型说明')
  await resize(1280,800)
  const sidebar='.classic-list-section details'
  if(!await evaluate("document.querySelector('.classic-list-section details').open"))await click(sidebar+' > summary')
  await click('.classic-nav-link[title="清单切换样本"]')
  await waitText('.list-intro h1','清单切换样本')
  await checkTaskContext(evaluate,'清单切换样本')
  const doneHeading='[data-group="done"] .legacy-group-heading'
  assert.equal(await evaluate("document.querySelector('[data-group=done] button').ariaExpanded"),'false')
  assert.equal(await evaluate("document.querySelectorAll('.legacy-task-row').length"),1)
  await click(doneHeading)
  await waitText('[data-group=done] .legacy-task-row','指定清单已完成')
  assert.equal(await evaluate("document.querySelectorAll('.legacy-task-row').length"),2)
  assert(await evaluate("!document.querySelector('.legacy-task-list').textContent.includes('清单切换样本')"))
  assert(await evaluate(`(()=>{
    const side=document.querySelector('.classic-list-link[aria-current=page] [data-list-mark]')
    const header=document.querySelector('.list-intro [data-list-mark]')
    return side.dataset.listMark===header.dataset.listMark && getComputedStyle(side).color===getComputedStyle(header).color
      && side.textContent.trim()===header.textContent.trim()
  })()`),'侧栏与清单任务页的图案、颜色和首字一致')
  for(const width of [1440,1080,768,375,320]){
    await resize(width,800)
    await checkRouteControls(evaluate,'tasks')
    assert(await evaluate('('+listHeaderFits.toString()+')()'),'list header at '+width)
  }
  await resize(1280,800)
  const batchX=()=>evaluate("document.querySelector('.task-list-title [aria-pressed]').getBoundingClientRect().x")
  const origin=await batchX()
  await fill('input[aria-label="搜索本清单"]','待处理')
  await waitText('.task-list-title small','匹配 1 项')
  assert.equal(await batchX(),origin,'search keeps the batch button in place')
  await fill('input[aria-label="搜索本清单"]','')
  const completed='.legacy-task-metric:last-child'
  await click(completed)
  await waitText('.task-list-title small','匹配 1 项')
  await waitText('.legacy-task-row','指定清单已完成')
  await checkTaskContext(evaluate,'清单切换样本')
  assert.equal(await evaluate("document.querySelector('[data-group=done] button').ariaExpanded"),'true')
  await click('.scope-reset')
  await waitText('.task-tabs [aria-current=page]','全部任务')
  assert(await evaluate("location.hash==='#/tasks?status=completed-inline' && !!document.querySelector('.show-deleted')"))
  await evaluate('history.back();true')
  await waitText('.list-intro h1','清单切换样本')
  await waitText('.task-list-title small','匹配 1 项')
  await click(completed)
  await waitText('.legacy-task-list','指定清单待处理')
  await textClick('批量处理','.task-list-title button')
  await waitText('.task-list-title','退出批量')
  await click('.classic-nav-link[title^="长清单标题"]')
  await waitText('.task-intro h1','长清单标题')
  await resize(320,780)
  assert(await evaluate("!document.querySelector('.batch,.task-tabs,.legacy-task-row') && document.documentElement.scrollWidth<=innerWidth+1"))
  await click('.detailed-create')
  await waitText('dialog[open] .task-editor .picker-trigger[title^="长清单标题"]','长清单标题')
  await textClick('取消','dialog[open] button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'return to empty list')
  await fill('.legacy-quick-task input','核对快速新建归属')
  await click('.legacy-quick-task button[type=submit]')
  await waitText('.legacy-task-row','核对快速新建归属')
  await resize(1440,840)
  await evaluate("location.hash='#/tasks?list=list-archived';true")
  await waitText('.list-intro','已归档')
  await waitText('.classic-nav-link[aria-current=page]','清单管理')
  assert(await evaluate("!document.querySelector('.legacy-quick-task,.empty-state button,.task-tabs')"))
  await click('.classic-nav-link[aria-current=page]')
  await waitText('.collection-grid','清单切换样本')
  await click('.collection-grid .card-link[href*="list-navigation"]')
  await waitText('.list-intro h1','清单切换样本')
  await checkTaskContext(evaluate,'清单切换样本')
  assert.equal(await evaluate("document.querySelector('[data-group=done] button').ariaExpanded"),'false')
  await evaluate("location.hash='#/tasks?scheduled=1&day="+day+"';true")
  await waitText('.task-intro','星期')
  assert(await evaluate("!document.querySelector('.task-tabs,.has-task-tabs,.show-deleted')"))
  await click('.scope-reset')
  await waitText('.task-tabs [aria-current=page]','全部任务')
  assert.equal(await evaluate("location.hash"),'#/tasks')
}
