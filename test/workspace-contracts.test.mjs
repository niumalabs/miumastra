import test from 'node:test';
import assert from 'node:assert/strict';
import {taskDraft} from '../database/task-draft.mjs';
import {boardStages,isOpenStatus,statusLabels} from '../database/task-contract.mjs';
import {isRunner,usesModel,runnerNames,runnerScope,runnerLimit,pendingEmployeeOrder} from '../database/employee-contract.mjs';
import {basisLookup} from '../database/sales-records.mjs';

test('editor drafts allow matching on omission, preserve explicit null and ignore privileged fields',()=>{
  const catalog={matchAssignment:({projectId})=>({projectId:projectId===undefined?'suggested':projectId})};
  const draft={title:'签到说明',actor:'worker',source:{id:'fake'},id:'existing',completedDate:'2026-12-29',
    deletedAt:1,revision:5,manualProjectChoice:true,steps:[]};
  assert.deepEqual(taskDraft(catalog,draft),{title:draft.title,actor:'web',notes:'',projectId:'suggested',steps:[],manualProjectChoice:false});
  const manual=taskDraft(catalog,{...draft,projectId:null},{kind:'weixin',notes:'原文'});
  assert.equal(manual.projectId,null);
  assert.equal(manual.manualProjectChoice,true);
  assert.equal(manual.notes,'原文');
});

test('board stages include completed tasks but only active states are editable',()=>{
  assert.deepEqual(Object.keys(statusLabels).filter(isOpenStatus),['todo','doing','waiting']);
  assert.deepEqual(boardStages,['todo','doing','waiting','done']);
  assert.equal(isOpenStatus('unknown'),false);
});

test('employee channel capabilities distinguish file runners, local models and external handoff',()=>{
  assert.deepEqual([...runnerNames.keys()],['hermes-agent','dsh']);
  assert.ok(runnerScope.includes(String(runnerLimit)));
  const order={kind:'assignment',data:{target:'agent'},phase:'offered'};
  for(const mode of ['model','hermes',...runnerNames.keys(),'mcp','manual','toString','constructor','unknown',undefined]){
    const local=['model','hermes','hermes-agent','dsh'].includes(mode);
    assert.equal(isRunner(mode),runnerNames.has(mode));
    assert.equal(usesModel(mode),local);
    order.data.mode=mode;
    assert.equal(pendingEmployeeOrder(order),local);
    assert.equal(pendingEmployeeOrder({...order,archived:true}),false);
    assert.equal(pendingEmployeeOrder({...order,phase:'submitted'}),false);
  }
});

test('promise evidence is scoped, follows the newest valid revision and respects visibility',()=>{
  const log={projectId:'p',kind:'log',id:'start',title:'初版',data:{},version:1};
  const revision={...log,id:'latest',title:'修订',version:3,data:{supersedes:'start'}};
  const promise={projectId:'p',kind:'promise',data:{basisId:log.id,basisVersion:1}};
  const rows=[{...revision,projectId:'other'},{...revision,id:'archived',archived:true},revision,{...revision,id:'older'},log];
  const check=basisLookup(rows);
  assert.deepEqual(check(promise),{id:'latest',title:'修订',changed:true,version:3});
  assert.deepEqual(check({...promise,projectId:'other'}),{changed:true,missing:true});
  assert.deepEqual(basisLookup([log,{...revision,data:{...revision.data,visibility:'personal'}}])(promise),{changed:true,missing:true});
  assert.equal(basisLookup([log])(promise).changed,false);
  assert.equal(basisLookup([log,revision,{...log,data:{supersedes:'latest'}}])(promise).id,'start');
});
