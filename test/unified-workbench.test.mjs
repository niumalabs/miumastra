import assert from 'node:assert/strict'
import test from 'node:test'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,rmSync,existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createCollabServer} from '../server.mjs'
import {localDesktopRelease} from '../database/desktop-local-release.mjs'

const ownerKey='synthetic-only-unified-owner'
const backup={tasks:[{id:'web-old',title:'旧浏览器合成任务',done:false,created:1}],lists:[]}
const token='unified-receiver-synthetic-testing-0001'
async function gateway(t,history){
  const dir=mkdtempSync(join(tmpdir(),'niuma-web-unified-'))
  if(history)writeFileSync(join(dir,'collab.json'),JSON.stringify({members:[],invites:[],requests:[],sessions:[],...history}))
  const listener=createServer().listen(0,'127.0.0.1')
  await once(listener,'listening')
  const origin='http://127.0.0.1:'+listener.address().port
  let server
  function start(){
    server?.emit('close')
    server=createCollabServer({dir,origin,ownerKey,env:{NIUMA_HEARING_TOKEN:token}})
    listener.removeAllListeners('request')
    listener.on('request',server.listeners('request')[0])
  }
  start()
  t.after(async()=>{
    listener.closeAllConnections()
    await new Promise(done=>listener.close(done))
    server.emit('close')
    rmSync(dir,{recursive:true,force:true})
  })
  const call=(path,body,cookie='',extra={})=>fetch(origin+path,{headers:{cookie,origin,'Content-Type':'application/json',...extra},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})})
  return {dir,call,start,origin}
}
const cookies=res=>res.headers.getSetCookie().map(value=>value.split(';')[0])
test('Web 和桌面只加载同一份 Vue，保留独立访客、旧书签与静态离线资源',async t=>{
  const {call,dir}=await gateway(t)
  const page=await (await call('/')).text()
  const entry=readFileSync('frontend/build/index.html','utf8').match(/src="(\/assets\/[^"]+\.js)"/)[1]
  assert.ok(page.includes(entry)&&page.includes('v'+localDesktopRelease.version))
  assert.match(page,/data-niuma-web="true"/)
  assert.doesNotMatch(page,/data-niuma-local-launch/)
  assert.equal((await call(entry)).status,200)
  for(const url of ['/app.js','/workbench-board.js','/workbench-sqlite.js','/private.js','/hearing.js','/frontend/build/index.html'])
    assert.equal((await call(url)).status,404,url)
  const html=await (await call('/collaborate.html')).text()
  assert.match(html,/guest\.js/);assert.doesNotMatch(html,/workbench-board|\/assets\//)
  const sw=await (await call('/offline.js')).text()
  assert.ok(sw.includes(entry));assert.doesNotMatch(sw,/\/api\/|workbench-board/)
  assert.equal(existsSync(join(dir,'workspace-v2')),false)
  assert.ok(!readdirSync('dist').includes('workbench-board.js'))
})
test('网页授权边界、旧数据预览、单次恢复、重启与访客回填互相隔离',async t=>{
  const {call,start}=await gateway(t)
  const login=()=>call('/api/session',{key:ownerKey})
  assert.equal((await call('/api/session',{key:ownerKey},'',{origin:'https://wrong.invalid'})).status,403)
  assert.equal((await call('/api/workspace')).status,401)
  const auth=await login()
  assert.equal(auth.status,200)
  const tokens=cookies(auth)
  const cookie=tokens.find(c=>c.startsWith('niuma_workspace='))
  const owner=tokens.find(c=>c.startsWith('niuma_owner='))
  assert.ok(owner&&cookie)
  assert.equal((await call('/api/workspace',null,owner)).status,401)
  const workspace=async()=>{const res=await call('/api/workspace',null,cookie);assert.equal(res.status,200);return res.json()}
  assert.ok((await workspace()).backup.maxBytes>0)
  const preview=await call('/api/legacy-import/check',{backup},cookie)
  assert.equal(preview.status,200);assert.equal((await workspace()).tasks.length,0)
  const {previewId}=await preview.json()
  const restore=()=>call('/api/legacy-import/apply',{backup,previewId},cookie)
  assert.equal((await restore()).status,201);assert.equal((await restore()).status,409)
  assert.equal((await call('/api/workspace-backup',null,cookie)).status,200)
  const task=(await workspace()).tasks[0]
  const invite=await call('/api/collab/requests',{clientId:'web-1',taskId:task.id,title:task.title,detail:'仅共享这一段',guestName:'访客'},owner)
  assert.equal(invite.status,201)
  const {path,proof,id}=await invite.json()
  const guest=cookies(await call('/api/collab/activate',{token:path.split('#')[1],proof}))[0]
  assert.ok(guest)
  for(const url of ['/api/workspace','/api/workspace-backup','/api/collab/overview'])
    assert.equal((await call(url,null,guest)).status,401)
  assert.equal((await call('/api/collab/reply',{id,text:'交付成功'},guest)).status,200)
  start()
  assert.equal((await call('/api/workspace',null,cookie)).status,401)
  const next=cookies(await login()).join('; ')
  assert.equal((await (await call('/api/workspace',null,next)).json()).tasks[0].title,task.title)
  assert.equal((await (await call('/api/collab/overview',null,next)).json()).requests[0].reply.text,'交付成功')
})
test('Web 迁移原服务听记，新听记同一来源重放不重复，工作区重启保留',async t=>{
  const recordedAt='2026-12-01T10:00:00.000Z'
  const {origin,call,start}=await gateway(t,{hearingRecords:[{id:'old-meeting',key:'old-inbound',recordedAt,title:'历史听记',summary:'旧摘要'}]})
  const login=async()=>cookies(await call('/api/session',{key:ownerKey})).join('; ')
  const cookie=await login()
  const request={backup,includeHistory:true}
  const {previewId}=await (await call('/api/legacy-import/check',request,cookie)).json()
  assert.ok(previewId)
  assert.equal((await call('/api/legacy-import/apply',{backup,previewId},cookie)).status,409)
  assert.equal((await call('/api/legacy-import/apply',{...request,previewId},cookie)).status,201)
  const count=async c=>(await (await call('/api/meetings',null,c)).json()).items.length
  assert.equal(await count(cookie),1)
  const send=()=>fetch(origin+'/api/collab/hearing/records',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({idempotencyKey:'new-inbound-test',recordedAt,title:'新听记',summary:'合成测试'})})
  assert.equal((await send()).status,201)
  assert.equal((await send()).status,200)
  assert.equal(await count(cookie),2)
  start()
  assert.equal(await count(await login()),2)
})

test('断网恢复时丢失应答不会重复建单、追加进展或跨工作区重放',async t=>{
  const {call,start}=await gateway(t)
  const login=async()=>cookies(await call('/api/session',{key:ownerKey})).join('; ')
  let cookie=await login()
  const read=async()=>(await call('/api/workspace',null,cookie)).json()
  const workspace=(await read()).offlineScope
  assert.ok(workspace)
  const create={title:'离线任务',offline:{workspace,id:crypto.randomUUID()}}
  const send=(op,data)=>call('/api/tasks/'+op,data,cookie)
  const {task}=await (await send('create',create)).json()
  assert.ok(task.id)
  await start()
  cookie=await login()
  assert.equal((await read()).offlineScope,workspace)
  const again=await (await send('create',create)).json()
  assert.equal(again.replayed,true)
  assert.equal(again.task.id,task.id)
  assert.equal((await send('create',{...create,title:'更改载荷'})).status,409)
  assert.equal((await send('create',{...create,offline:{workspace:'different',id:crypto.randomUUID()}})).status,409)
  const progress={id:task.id,expectedRevision:task.revision,text:'进展只写一次',offline:{workspace,id:crypto.randomUUID()}}
  assert.equal((await send('progress',progress)).status,200)
  const before=await read()
  assert.equal((await (await send('progress',progress)).json()).replayed,true)
  const after=await read()
  assert.equal(after.tasks.length,1)
  assert.equal(after.tasks[0].revision,before.tasks[0].revision)
  assert.deepEqual(after.taskActivities,before.taskActivities)
  assert.equal((await send('update',{id:task.id,expectedRevision:0,patch:{notes:'旧版'},offline:{workspace,id:crypto.randomUUID()}})).ok,false)
})
