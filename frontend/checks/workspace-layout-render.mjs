import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {createSSRApp,h} from 'vue'
import {renderToString} from '@vue/server-renderer'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const vite=await createServer({root,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},appType:'custom'})
try {
  const load=async path=>(await vite.ssrLoadModule('/src/'+path)).default
  const render=async(component,props)=>renderToString(createSSRApp({render:()=>h(component,props)}))
  const assertHeader=(html,title,tone)=>{
    const header=html.match(/<header class="page-heading workbench-page-heading"[\s\S]*?<\/header>/)?.[0]
    assert.ok(header,title+' uses the common page header')
    assert.match(header,new RegExp('<h1>'+title+'<\/h1>'))
    assert.match(header,/class="visual-mark visual-mark-module"/)
    assert.match(header,new RegExp('data-visual-tone="'+tone+'"'))
    assert.match(header,/<svg[^>]*aria-hidden="true"[^>]*>[\s\S]+?<\/svg>/)
    return header
  }
  const {inToday}=await vite.ssrLoadModule('/src/composables/task-focus.ts')
  const pausedTask={status:'doing',snoozeUntil:'2026-12-23T09:00'}
  const before='2026-12-23T08:59',wake='2026-12-23T09:00'
  assert.equal(inToday(pausedTask,true,before),false)
  assert.equal(inToday(pausedTask,false,wake),true)
  const overdueTask={...pausedTask,dueDate:'2026-12-23',dueTime:'08:30'}
  assert.equal(inToday(overdueTask,true,before),true)
  const midnight={status:'doing',startDate:'2026-12-22',dueDate:'2026-12-23',dueTime:'00:00'}
  assert.equal(inToday(midnight,false,'2026-12-23T00:00'),false)
  assert.equal(inToday(midnight,false,'2026-12-23T00:01'),true)
  const heading=await load('workbench/core/PageHeading.vue')
  for(const [title,tone] of [['全部任务','neutral'],['已完成','success'],['工作汇报','report'],['提醒中心','neutral']]){
    assertHeader(await render(heading,{title,tone}),title,tone)
  }
  const today=await render(heading,{title:'今日任务',date:'2026年12月20日'})
  assert.ok(today.indexOf('<h1>')<today.indexOf('hero-date'))
  const filterForm=await load('workbench/planning/FilterForm.vue')
  const {emptyFilter,filterFormModel}=await vite.ssrLoadModule('/src/workbench/planning/filter-model.ts')
  const filterModel=filterFormModel({...emptyFilter(),name:'自定义筛选',dateMode:'range'},[],true)
  const routedForm=await render(filterForm,{model:filterModel})
  assert.match(routedForm,/aria-haspopup="listbox"/)
  assert.match(routedForm,/区间起始日/)
  assert.doesNotMatch(routedForm,/<select name="dateMode"/)
  assert.match(routedForm,/保存筛选器/)
  const extras=await load('components/TaskExtrasFields.vue')
  const {taskExtras}=await vite.ssrLoadModule('/src/workbench/core/task-extras-model.ts')
  const modelValue=taskExtras(undefined,{steps:[{id:'s',title:'核对',done:false}],reminders:[{id:'r',kind:'at',at:''}]})
  const stepsHtml=await render(extras,{modelValue,section:'steps'})
  const extrasHtml=await render(extras,{modelValue,section:'reminders'})
  assert.match(stepsHtml,/子任务名称 1/)
  assert.doesNotMatch(extrasHtml,/子任务名称 1/)
  assert.match(stepsHtml,/事项提醒日期/)
  assert.match(extrasHtml,/提醒日期/)
  assert.doesNotMatch(stepsHtml+extrasHtml,/08:30|17:30/)
  const attachments=await load('components/TaskAttachmentsField.vue')
  const file={taskId:'sample-task',id:'sample-file',name:'合成附件.txt',type:'text/plain',size:12}
  const attached=await render(attachments,{modelValue:{keep:[file.id],files:[]},files:[file],enabled:true})
  assert.match(attached,/type="file"/);assert.match(attached,/合成附件.txt/);assert.match(attached,/attachments\/download/)
  const locked=await render(attachments,{modelValue:{keep:[file.id],files:[]},files:[file],enabled:true,readOnly:true})
  assert.doesNotMatch(locked,/type="file"|移除/)
  const activity=await load('components/TaskActivityList.vue')
  const emptyHistory=await render(activity,{rows:[]})
  assert.match(emptyHistory,/暂无任务动态/)
  for(const section of ['steps','reminders']){
    const extrasReadonly=await render(extras,{section,modelValue:taskExtras(),readOnly:true})
    assert.doesNotMatch(extrasReadonly,/添加子任务|添加提醒/)
  }
  console.log('Vue workbench: shared headings, schedules, filters, reminders, attachments and activity verified.')
} finally {await vite.close()}
