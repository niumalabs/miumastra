import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare,project,rebase,keepOtherVersion} from '../frontend/src/api/offline-edits.ts'
import {mergeTasks,taskMap} from '../dist/private-edits.js'

const base={id:'task',number:1,title:'原任务',revision:7,status:'todo',notes:'',steps:[],dueTime:'14:00',dueDate:'2026-05-01'}
const edit=patch=>prepare({tasks:[base]},{path:'/api/tasks/update',body:{id:base.id,expectedRevision:base.revision,patch}})

test('离线编辑只带改动字段，计划时间按一组核对，远端删除或结束时禁止静默覆盖',()=>{
  const update=edit({title:'本机',notes:''}),other={...base,notes:'另一端',revision:8}
  assert.deepEqual(rebase(update,other),{id:'task',expectedRevision:8,patch:{title:'本机'}})
  assert.match(rebase(update,{...other,title:'另一端'}),/同一项/)
  assert.match(rebase(edit({dueTime:'16:00'}),{...other,dueDate:'2026-05-02'}),/同一项/)
  assert.match(rebase(update,undefined),/删除/)
  assert.match(rebase(update,{...other,status:'done'}),/结束/)
  assert.throws(()=>prepare({tasks:[other]},{path:update.path,body:update.body}),/刷新/)
})
test('本机进展可追加，任务状态和子任务变化需要重新核对，投影不修改快照',()=>{
  const data={tasks:[base]},other={...base,revision:8,notes:'新进展'}
  const progress=prepare(data,{path:'/api/tasks/progress',body:{id:'task',expectedRevision:7,text:'已确认'}})
  assert.equal(rebase(progress,other).expectedRevision,8)
  assert.match(rebase(progress,{...other,status:'closed'}),/状态/)
  const step=prepare(data,{path:'/api/tasks/checklist',body:{id:'task',expectedRevision:7,stepId:'s',done:true}})
  assert.match(rebase(step,{...other,steps:[{id:'s'}]}),/状态/)
  const shown=project({data,edits:[edit({title:'已改'}),progress]})
  assert.equal(shown.tasks[0].title,'已改')
  assert.equal(shown.taskActivities[0].detail,'已确认')
  assert.equal(base.title,'原任务')
  assert.equal(data.taskActivities,undefined)
})
test('私有版本合并保留两端新增任务和另一端附件，重放相同版本无冲突',()=>{
  const mine={...base,title:'本机'},theirs={...base,notes:'对端',attachments:[{id:'file'}]}
  const a={id:'a',title:'第一条'},b={id:'b',title:'第二条'}
  const merged=mergeTasks([base],[mine,a],[theirs,b])
  assert.deepEqual(merged,{conflicts:[],tasks:[{...theirs,title:'本机'},b,a]})
  assert.deepEqual(mergeTasks([base],[mine,a],merged.tasks),merged)
  assert.throws(()=>taskMap([mine,base]),/重复/)
})
test('私有版本同字段冲突需显式选择，另一端删除时不会自动恢复',()=>{
  const mine={...base,title:'本机',notes:'补充'},theirs={...base,title:'另一端'}
  const run=(remote,choice)=>mergeTasks([base],[mine],remote,new Map(choice?[['task',choice]]:[]))
  assert.deepEqual(run([theirs]).conflicts[0].keys,['title'])
  assert.deepEqual(run([theirs],'local').tasks,[mine])
  assert.deepEqual(run([theirs],'remote').tasks,[{...theirs,notes:'补充'}])
  assert.equal(run([],'local').conflicts[0].deleted,true)
  assert.deepEqual(run([],'remote'),{conflicts:[],tasks:[]})
})
test('采用远端冲突字段不丢弃无关的本机改动，时间冲突不拆散日程',()=>{
  const update=edit({title:'本机',notes:'需保留',dueTime:'17:30'})
  assert.deepEqual(keepOtherVersion(update,{...base,title:'远端'}),{notes:'需保留',dueTime:'17:30'})
  assert.deepEqual(keepOtherVersion(update,{...base,dueDate:'2026-06-03'}),{title:'本机',notes:'需保留'})
})

test('私有同步和断网编辑对同一字段采用相同的冲突判断，日期相关字段保持一组',()=>{
  for(const title of [base.title,'本机','另一个标题']){
    const remote={...base,title,revision:8}
    const merged=mergeTasks([base],[{...base,title:'本机'}],[remote])
    assert.equal(merged.conflicts.length>0,typeof rebase(edit({title:'本机'}),remote)==='string')
  }
  const remote={...base,dueTime:'09:00',revision:9}
  assert.deepEqual(keepOtherVersion(edit({dueDate:'2026-05-02',notes:'保留'}),remote),{notes:'保留'})
})
