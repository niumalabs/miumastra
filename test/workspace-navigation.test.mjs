import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaceNav,workspacePageKey,taskTabFor,taskViewFor} from '../frontend/src/workspace-navigation.ts'
import {shortDay} from '../frontend/src/composables/dates.ts'

const key=(name,query={})=>workspacePageKey({name,query})

test('任务视图按实际查询参数确定唯一选中项，四象限和其他页面不显示任务标签',()=>{
  const tabs=['today','upcoming','tasks','inbox','done','filters']
  for(const {id,to} of workspaceNav.tasks.links){
    assert.equal(taskTabFor({query:{},...to}),tabs.includes(id)?id:'')
  }
  assert.equal(taskTabFor({name:'tasks',query:{filters:'1',status:'done'}}),'filters')
  assert.equal(taskTabFor({name:'tasks',query:{status:'completed-inline'}}),'tasks')
  assert.equal(taskTabFor({name:'projects',query:{status:'done'}}),'')
})

test('清单、项目、来源和指定日期使用独立抬头，不出现未选中的全局标签栏',()=>{
  for(const query of [{list:'A'},{project:'B'},{meeting:'C',focus:'12'},{message:'D'},{scheduled:'1',day:'2026-12-31'}]){
    for(const [filter,view] of [[{},'tasks'],[{status:'completed-inline',q:'客户'},'tasks'],[{status:'done'},'done'],[{filters:'1'},'filters']]){
      const route={name:'tasks',query:{...query,...filter}}
      assert.equal(taskTabFor(route),'')
      assert.equal(taskViewFor(route),view)
    }
  }
  for(const query of [{list:''},{project:['a','b']},{message:null},{scheduled:'1',day:'2026-02-30'},{day:'2026-12-31',create:'1'}]){
    assert.equal(taskTabFor({name:'tasks',query}),'tasks')
  }
})

test('仅在跨视图、清单及项目切换时重置位置，检索和排序保留当前页',()=>{
  const tasks=key('tasks')
  for(const q of [{q:'项目'},{status:'open'},{sort:'due'},{status:'completed-inline'}]){
    assert.equal(key('tasks',q),tasks)
  }
  for(const q of [{filters:'1'},{status:'done'},{project:'A'},{list:'B'},{meeting:'C'},{message:'D'},{scheduled:'1'}]){
    assert.notEqual(key('tasks',q),tasks)
  }
  assert.notEqual(key('projects',{project:'A'}),key('projects',{project:'B'}))
  assert.notEqual(key('tasks',{list:'A'}),key('tasks',{list:'B'}))
  assert.equal(key('tasks',{list:'A',q:'客户',status:'high'}),key('tasks',{list:'A'}))
  assert.notEqual(key('tasks',{scheduled:'1',day:'2026-12-31'}),key('tasks',{scheduled:'1',day:'2027-01-01'}))
  assert.equal(key('calendar',{day:'2027-01-02'}),key('calendar',{day:'2026-12-31'}))
})

test('跨年显示完整日期，年内保留紧凑的月日',()=>{
  assert.equal(shortDay('2026-12-31','2026-12-26'),'12/31')
  assert.equal(shortDay('2027-01-01','2026-12-26'),'2027/01/01')
  assert.equal(shortDay('2026-12-31','2027-01-01'),'2026/12/31')
})
