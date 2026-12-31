import {test} from 'node:test';
import assert from 'node:assert/strict';
import {employeeTurnMessage,employeeTurnRequest} from '../ai/model-protocol.mjs';
import {orderFor,loadRunners} from '../database/employee-runners.mjs';
import {tmpdir} from 'node:os';
import {mkdtempSync,writeFileSync,chmodSync,rmSync} from 'node:fs';
import {join} from 'node:path';
const tools=[{type:'function',function:{name:'read',description:'读取本单',parameters:{type:'object'}}}];
const call={type:'function',id:'t1',function:{name:'read',arguments:'{"path":"sources.txt"}'}};
const args={tools,model:'chosen',apiKey:'fixture-key',endpoint:new URL('https://api.deepseek.com/v1/chat/completions'),
  messages:[{role:'system',content:'规则'},{role:'user',content:'制作手册'},{role:'assistant',content:'',tool_calls:[call]},
    {role:'tool',tool_call_id:'t1',content:'原文'}]};
test('两种协议只使用主机指定的模型，工具结果和序号往返一致',()=>{
  for(const format of ['openai','anthropic']){
    const {body}=employeeTurnRequest({...args,format});
    assert.equal(body.model,'chosen');
    assert.ok(!JSON.stringify(body).includes(args.apiKey));
    if(format==='anthropic'){
      assert.equal(body.system,'规则');
      assert.deepEqual(body.messages[2].content,[{type:'tool_result',tool_use_id:'t1',content:'原文'}]);
      assert.deepEqual(employeeTurnMessage({type:'message',stop_reason:'tool_use',content:body.messages[1].content},format,tools).tool_calls,[call]);
      assert.equal(employeeTurnMessage({type:'message',stop_reason:'max_tokens',content:[{type:'text',text:'部分'}]},format,tools),undefined);
    }else{
      assert.equal(body.messages[3].content,'原文');
      assert.equal(body.thinking.type,'disabled');
      const reply=(finish_reason,tool_calls)=>employeeTurnMessage({choices:[{finish_reason,message:{tool_calls}}]},format,tools);
      assert.deepEqual(reply('tool_calls',[call]).tool_calls,[call]);
      assert.ok(!reply('tool_calls',[call,call]));
      assert.ok(!reply('tool_calls',[{...call,function:{...call.function,name:'email'}}]));
      assert.ok(!reply('length',[call]));
    }
  }
});
test('同一订单两侧共享规则与材料，独立上版文件不混入模型提示',()=>{
  const request={title:'日程',quotes:['出示工牌'],priorFiles:[{name:'v1.txt',data:'privatebytes'}]};
  const {engine,...a}=orderFor('hermes-agent',request),{engine:other,...b}=orderFor('dsh',request);
  assert.notEqual(engine,other);
  assert.deepEqual(a,b);
  assert.match(a.prompt,/previous\/v1.txt/);
  assert.doesNotMatch(a.prompt+a.materials,/privatebytes/);
});
test('执行环境配置只认可私有文件和完整镜像标识',t=>{
  const dir=mkdtempSync(join(tmpdir(),'test-runner-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'employee-runners.json');
  writeFileSync(path,JSON.stringify({version:1,image:'latest'}),{mode:0o600});
  assert.equal(loadRunners(dir),undefined);
  writeFileSync(path,JSON.stringify({version:1,image:'sha256:'+'a'.repeat(64)}));
  assert.equal(typeof loadRunners(dir).execute,'function');
  chmodSync(path,0o644);
  assert.equal(loadRunners(dir),undefined);
});

test('容器分片保留中文和边界，拒绝超长、残缺和无效消息',async()=>{
  const {Readable}=await import('node:stream');
  const {workerFrames}=await import('../database/employee-runtime.mjs');
  const collect=async(chunks,limit=128)=>{
    const items=[];
    for await(const frame of workerFrames(Readable.from(chunks),limit,()=>{throw Error('invalid frame');}))items.push(frame);
    return items;
  };
  const first='{"text":"签到"}',second='{"event":"done"}';
  const bytes=Buffer.from(first+'\n'+second+'\n');
  const frames=await collect([bytes.subarray(0,10),bytes.subarray(10)]);
  assert.deepEqual(frames,[{msg:{text:'签到'},size:first.length},{msg:{event:'done'},size:second.length}]);
  for(const bad of ['null\n','{\n','{}\n{}',first,'x'.repeat(129)])await assert.rejects(collect([bad]),/invalid frame/);
});
