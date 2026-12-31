import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {createCollabServer} from '../../server.mjs'
import {openTestBrowser} from './browser-driver.mjs'

const root=await mkdtemp(join(tmpdir(),'niuma-web-test-'))
const gateway=createServer().listen(0,'127.0.0.1')
await once(gateway,'listening')
const origin='http://127.0.0.1:'+gateway.address().port, ownerKey='web-test-synthetic-owner-only'
const app=createCollabServer({dir:join(root,'data'),ownerKey,origin})
let uploads=0,tab,cut=false,dropCreate=false
gateway.on('request',(req,res)=>{
  if(cut&&req.headers['user-agent']?.includes('Chrome'))return req.socket.destroy()
  if(req.url.startsWith('/api/legacy-import'))uploads++
  if(dropCreate&&req.url==='/api/tasks/create'){
    // Drop only the acknowledgement after the server has committed the write.
    dropCreate=false
    res.end=()=>res.destroy()
  }
  app.emit('request',req,res)
})
async function poll(check,program,label){
  for(let i=0;i<90;i++){
    if(program.exitCode!==null)throw Error('Chrome exited')
    try{const result=await check();if(result)return result}catch{}
    await wait(100)
  }
  throw Error(label+' '+await tab?.evaluate('document.body.innerText.slice(-300)'))
}
async function viewport(width,name){
  await tab.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false})
  await wait(260)
  const dir=process.env.NIUMA_WEB_SHOTS
  if(dir)await writeFile(join(dir,name+'.png'),Buffer.from((await tab.command('Page.captureScreenshot',{format:'png'})).data,'base64'))
  assert.equal(await tab.evaluate('document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll("dialog[open],dialog[open] .scroll")].every(d=>d.scrollWidth<=d.clientWidth+1)'),true,name)
}
try{
  tab=await openTestBrowser(root,(bin,args,opts)=>spawn(bin,args,{...opts,stdio:'ignore'}),poll)
  const evaluate=tab.evaluate
  const until=expr=>poll(()=>evaluate(expr),tab.program,expr)
  async function reload(){
    await evaluate('window.__oldDocument=true')
    await tab.command('Page.reload')
    await until('!window.__oldDocument && document.readyState==="complete"')
  }
  const click=label=>evaluate(`[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(label)})?.click()`)
  await tab.navigate(origin)
  await until('!!document.querySelector(".auth-form input")')
  await evaluate(`new Promise((resolve,reject)=>{
    localStorage.setItem('presales-compass-v1',JSON.stringify({lists:[],tasks:[{id:'original',title:'原浏览器任务',done:false,created:1,attachments:[{id:'test-file',name:'测试.txt',size:5,type:'text/plain'}]}]}))
    const q=indexedDB.open('presales-compass-files',1)
    q.onupgradeneeded=()=>q.result.createObjectStore('files')
    q.onsuccess=()=>{const tx=q.result.transaction('files','readwrite');tx.objectStore('files').put(new Blob(['hello']),'test-file');tx.oncomplete=()=>{q.result.close();resolve(true)}}
    q.onerror=reject
  })`)
  await viewport(1200,'login')
  await evaluate(`(()=>{const field=document.querySelector('.auth-form input');field.value='${ownerKey}';field.dispatchEvent(new Event('input',{bubbles:true}));field.form.requestSubmit()})()`)
  await until('!!document.querySelector(".classic-side")')
  await evaluate('location.hash="#/settings?section=backup"')
  await until('document.body.innerText.includes("检查旧数据")')
  assert.equal(uploads,0)
  await viewport(1200,'backup')
  for(let n=0;n<2;n++){
    await evaluate(`(()=>{const input=document.querySelector('.backup-settings input[type=file]');const dt=new DataTransfer();dt.items.add(new File(['{"lists":[],"tasks":[]}'],'再次选择.json',{type:'application/json'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    await until('document.querySelector(".backup-preview")?.innerText.includes("再次选择.json")')
    await evaluate('document.querySelector(".backup-preview button").click()')
    await until('!document.querySelector(".backup-preview")')
  }
  assert.equal(uploads,2)
  console.log('PASS: local file preview, cancel and reselect')
  await click('检查旧数据')
  await until('!!document.querySelector(".backup-preview")')
  assert.equal(uploads,3)
  await click('确认恢复')
  await until('!document.querySelector(".backup-preview")')
  await until('fetch("/api/workspace").then(r=>r.json()).then(w=>w.tasks[0]?.title==="原浏览器任务")')
  assert.equal(uploads,4)
  assert.ok(await evaluate('localStorage.getItem("presales-compass-v1").includes("原浏览器任务")'))
  assert.equal(await evaluate('fetch("/api/attachments/download?id=test-file").then(r=>r.text())'),'hello')
  await evaluate('window.confirm=()=>true')
  await click('在此设备开启')
  await until('document.body.innerText.includes("关闭并清除")')
  await until('navigator.serviceWorker.ready.then(()=>true)')
  const snapshot=()=>fetch(origin+'/api/workspace',{headers:{cookie:owner}}).then(r=>r.json())
  const owner=(await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key:ownerKey})})).headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
  async function other(patch){
    const task=(await snapshot()).tasks.find(t=>t.id==='original')
    const r=await fetch(origin+'/api/tasks/update',{method:'POST',headers:{origin,cookie:owner,'content-type':'application/json'},body:JSON.stringify({id:task.id,expectedRevision:task.revision,patch})})
    assert.equal(r.status,200)
  }
  async function network(offline){
    cut=offline
    await tab.command('Network.enable')
    await tab.command('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    await evaluate('window.dispatchEvent(new Event("'+(offline?'offline':'online')+'"))')
  }
  async function edit(title){
    await until('!!document.querySelector(".legacy-task-open")')
    await evaluate('document.querySelector(".legacy-task-open").click()')
    await until('!!document.querySelector(".task-editor-fields input[required]")')
    await evaluate(`(()=>{const e=document.querySelector('.task-editor-fields input[required]');e.value=${JSON.stringify(title)};e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit()})()`)
    await until('!document.querySelector(".task-editor")')
  }
  await evaluate('location.hash="#/tasks"')
  await until('!document.querySelector("dialog[open]")')
  await network(true)
  await edit('离线编辑任务')
  await until('document.body.innerText.includes("待同步 1 项")')
  await other({notes:'另一台修改备注'})
  await reload()
  await until('document.body.innerText.includes("离线编辑任务") && !!document.querySelector(".offline-panel")')
  await viewport(390,'offline')
  await network(false)
  await until('!document.querySelector(".offline-panel")')
  let first=(await snapshot()).tasks.find(t=>t.id==='original')
  assert.equal(first.notes,'另一台修改备注')
  assert.equal(first.title,'离线编辑任务')
  await network(true)
  await edit('我的新标题')
  await other({title:'另一台新标题'})
  await network(false)
  await until('document.body.innerText.includes("处理冲突")')
  await click('处理冲突')
  await until('document.body.innerText.includes("另一台新标题")')
  await viewport(390,'conflict')
  await viewport(1200,'conflict-wide')
  await evaluate('window.confirm=()=>true')
  await click('保留本机修改')
  await until('!document.querySelector(".offline-panel")')
  first=(await snapshot()).tasks.find(t=>t.id==='original')
  assert.equal(first.title,'我的新标题')
  assert.equal((await snapshot()).taskAttachments.length,1)
  await network(true)
  await until('document.body.innerText.includes("离线编辑")')
  await evaluate(`(()=>{const e=document.querySelector('.legacy-quick-task input');e.value='断网新建待核对';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();e.blur()})()`)
  await until('document.body.innerText.includes("待同步 1 项")')
  await reload()
  await until('document.body.innerText.includes("断网新建待核对")')
  await evaluate(`[...document.querySelectorAll('.legacy-task-open')].find(b=>b.textContent.includes('断网新建待核对')).click()`)
  await until('!!document.querySelector(".task-editor-fields input[required]")')
  await evaluate(`(()=>{const e=document.querySelector('.task-editor-fields input[required]');e.value='重开后再改标题';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit()})()`)
  await until('document.body.innerText.includes("待同步 2 项")')
  await network(false)
  await until('!document.querySelector(".offline-panel")')
  const uploaded=await snapshot()
  assert.equal(uploaded.tasks.length,2)
  assert.equal(uploaded.tasks.filter(t=>t.title==='重开后再改标题'&&!t.id.startsWith('draft-')).length,1)
  dropCreate=true
  await evaluate(`(()=>{const e=document.querySelector('.legacy-quick-task input');e.value='已提交但回执丢失';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();e.blur()})()`)
  await until('document.body.innerText.includes("已提交但回执丢失")&&!document.querySelector(".offline-panel")')
  assert.equal(dropCreate,false)
  assert.equal((await snapshot()).tasks.filter(t=>t.title==='已提交但回执丢失').length,1)
  console.log('PASS: queued creation and edit converge on one persistent task after offline reload')
  console.log('PASS: offline reload, concurrent field merge, conflict review and attachment preservation')
  await evaluate('location.hash="#/tasks"')
  await until('!document.querySelector("dialog[open]")')
  await evaluate('document.querySelector("[aria-label=外部协作]").click()')
  await until('!!document.querySelector(".web-collab form")')
  await viewport(1200,'invite')
  await viewport(390,'invite-narrow')
  await evaluate(`(()=>{const form=document.querySelector('.web-collab form')
    for(const [selector,value] of [['select','original'],['input','合成访客'],['textarea','请确认测试结果']]){
      const field=form.querySelector(selector);field.value=value;field.dispatchEvent(new Event(selector==='select'?'change':'input',{bubbles:true}))
    }
    form.requestSubmit()})()`)
  await until('!!document.querySelector(".invite code")')
  const [url,proof]=await evaluate('[document.querySelector(".invite input").value,document.querySelector(".invite code").textContent]')
  // A separate private-only session can exchange versions, never read SQLite.
  const privateUrl=origin+'/api/collab/private/'
  const privateCall=async(path,body,session=owner)=>{
    const r=await fetch(privateUrl+path,{headers:{cookie:session,origin,'content-type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})})
    assert.ok(r.ok,path+' '+r.status)
    return r.json()
  }
  const pair=await privateCall('pair/create',{})
  const redeem=await fetch(privateUrl+'pair/redeem',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({code:pair.code,name:'隔离设备'})})
  const paired=redeem.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
  assert.equal((await privateCall('access',null,paired)).role,'device')
  assert.equal((await fetch(origin+'/api/workspace',{headers:{cookie:paired}})).status,401)
  async function push(rows,baseVersion=null){
    const fields=[]
    for(const [name,block] of Object.entries({tasks:rows,lists:[],settings:{theme:'dark'}})){
      const data=Buffer.from(JSON.stringify(block)),key=createHash('sha256').update(data).digest('hex')
      assert.ok((await fetch(privateUrl+'blob/'+key,{method:'PUT',headers:{cookie:paired,origin,'content-type':'application/octet-stream'},body:data})).ok)
      fields.push([name,key])
    }
    return (await privateCall('commit',{baseVersion,fields,files:[],device:'隔离设备'},paired)).version.id
  }
  const initial=[{id:'demo',title:'资料核验',notes:'初稿',done:false,created:1}]
  const v1=await push(initial)
  await tab.navigate(origin+'/transfer.html')
  await until('document.querySelector("#rows button")!=null')
  await evaluate('window.confirm=()=>true')
  await click('开启离线编辑')
  await until('!!document.querySelector("#tasks button")')
  const change=async title=>{
    await evaluate('document.querySelector("#tasks button").click()')
    await until('!document.querySelector("#edit").hidden')
    await evaluate(`document.querySelector('#title').value=${JSON.stringify(title)};document.querySelector('#edit').requestSubmit()`)
    await until('document.querySelector("#edit").hidden&&document.querySelector("#sync-state").innerText.includes("待同步")')
  }
  await network(true)
  await change('核验清单')
  const v2=await push([{...initial[0],notes:'远端已校对'}],v1)
  await reload()
  await until('document.querySelector("#tasks")?.innerText.includes("核验清单") && document.querySelector("#info").innerText.includes("当前离线")')
  await network(false)
  await until('document.querySelector("#sync-state").innerText.includes("已保存设备副本")')
  const latest=async()=>{
    const {version}=await privateCall('head',null,paired)
    const {fields}=await privateCall('revision?id='+version.id,null,paired)
    const key=fields.find(([k])=>k==='tasks')[1]
    return {id:version.id,rows:await (await fetch(privateUrl+'blob/'+key,{headers:{cookie:paired}})).json()}
  }
  const merged=await latest()
  assert.notEqual(merged.id,v2)
  assert.deepEqual(merged.rows,[{...initial[0],title:'核验清单',notes:'远端已校对'}])
  await network(true)
  await change('本机保留的清单')
  const concurrent=await push([{...merged.rows[0],title:'另一台改动的清单'}],merged.id)
  await network(false)
  await until('!!document.querySelector("#conflicts article button")')
  await viewport(390,'private-narrow')
  await viewport(1100,'private')
  assert.equal((await latest()).id,concurrent)
  await evaluate('document.querySelector("#conflicts article button").click()')
  await click('立即同步')
  await until('!document.querySelector("#conflicts article")')
  assert.equal((await latest()).rows[0].title,'本机保留的清单')
  await evaluate('window.confirm=()=>true')
  await until('!!document.querySelector("#rows button:not(:disabled)")')
  await evaluate(`[...document.querySelectorAll('#rows button')].find(b=>b.textContent==='恢复此版').click()`)
  await until('document.querySelector("#info").innerText.includes("已恢复选定版本")')
  assert.equal((await latest()).rows[0].title,'另一台改动的清单')
  assert.equal((await privateCall('history',null,paired)).versions.length,6)
  console.log('PASS: private-only peer, offline reload, automatic merge, manual decision, old versions retained')
  await click('关闭并清除')
  await until('document.querySelector("#copy-tools").hidden')
  await tab.command('Network.clearBrowserCookies')
  const [cookieName,cookieValue]=paired.split('; ')[0].split('=')
  await tab.command('Network.setCookie',{name:cookieName,value:cookieValue,url:origin,path:'/api/collab/private'})
  await reload()
  await until('document.querySelector("#owner")?.hidden&&!!document.querySelector("#rows button")')
  await evaluate('window.confirm=()=>true')
  await click('开启离线编辑')
  await until('!!document.querySelector("#tasks button")')
  const deviceId=(await privateCall('access',null,paired)).device.id
  await privateCall('device/revoke',{id:deviceId})
  await click('立即同步')
  await until('document.querySelector("#info").innerText.includes("授权已失效")')
  assert.equal((await fetch(privateUrl+'head',{headers:{cookie:paired}})).status,401)
  await network(true)
  await reload()
  await until('document.querySelector("#info")?.innerText.includes("暂时无法连接")')
  assert.equal(await evaluate('document.querySelector("#private-copy").hidden'),true)
  assert.equal(await evaluate('document.body.innerText.includes("另一台改动的清单")'),false)
  await network(false)
  console.log('PASS: revoked device cannot sync or reopen its observed revoked copy offline')
  await tab.command('Network.clearBrowserCookies')
  await tab.navigate(url)
  await until('!!document.querySelector("#invite-proof")')
  await evaluate(`(()=>{const i=document.querySelector('#invite-proof');i.value='${proof}';i.form.querySelector('button').click()})()`)
  await until('!!document.querySelector("#guest-requests textarea")')
  await viewport(390,'guest')
  await evaluate(`(()=>{const i=document.querySelector('#guest-requests textarea');i.value='合成验证通过';i.form.querySelector('button').click()})()`)
  await until('document.body.innerText.includes("已提交结果")')
  assert.equal(await evaluate('fetch("/api/workspace").then(r=>r.status)'),401)
  console.log('PASS: Vue web login, explicit import with IndexedDB attachment, narrow invitation and isolated guest response')
}finally{
  if(tab){tab.close();if(tab.program.exitCode===null){const exit=once(tab.program,'exit');tab.program.kill();await exit}}
  gateway.closeAllConnections();await new Promise(resolve=>gateway.close(resolve))
  app.emit('close')
  await rm(root,{recursive:true,force:true,maxRetries:3})
}
