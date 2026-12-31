import assert from 'node:assert/strict'
import {checkAssistantControls,checkControls,checkRouteControls} from './control-alignment.mjs'
import {checkDirectQuestions} from './assistant-direct.mjs'
import {checkTaskContext,checkListNavigation,seedListNavigation} from './scoped-tasks.mjs'
import {checkRouteExperience,checkBoardBounds,checkIntakeSelection,checkDeletedToolbar} from './route-experience.mjs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {localDesktopRelease} from '../../database/desktop-local-release.mjs'
import {createOnlineUpdate} from '../../database/online-update.mjs'
import {openDatabase} from '../../database/sqlite.mjs'
import {createPreviewServer} from '../../database/preview-server.mjs'
const {startDesktopCandidate}=await import(process.env.NIUMA_CHECK_WORKBENCH
  ? pathToFileURL(join(process.env.NIUMA_CHECK_WORKBENCH,'database/rc-desktop-entry.mjs')).href
  : '../../database/rc-desktop-entry.mjs')

const root=await mkdtemp(join(tmpdir(),'niuma-router-check-'))
const key='synthetic-router-browser-credential'
const settingsCheck=process.env.NIUMA_SETTINGS_CHECK==='1'
const acceptance=process.env.NIUMA_ROUTER_ACCEPTANCE==='1'
const tryout=process.env.NIUMA_ROUTER_TRYOUT==='1'
const formal=tryout||acceptance||process.env.NIUMA_ROUTER_FORMAL==='1'
const workspaceDirectory=join(root,'workspace')
const db=formal?null:openDatabase(':memory:')
const updateNotes=['工作台可从菜单栏打开。','开物可按项目查任务。','切换到菜单栏模式前，请先保存工作并退出终端服务。']
let employeeFixture,desktop,server,address,offerUpdate=false,activated=false
if(formal){
  if(process.env.NIUMA_FIELD_CHECK==='1'){
    // Synthetic container IDs. Exercise the real queue against a loopback model only.
    const {migrateLegacy}=await import('../../database/legacy-import.mjs')
    migrateLegacy({browser:{tasks:[],lists:[]},output:workspaceDirectory})
    const {employeeServer}=await import('./fieldwork-browser.mjs')
    const receiptDb=openDatabase(join(workspaceDirectory,'workspace.sqlite'))
    try{
      receiptDb.prepare("INSERT INTO notifications VALUES('test-brief','weixin','fixture','brief:2026-12-29','failed',1,?,NULL,'WECHAT_REJECTED')").run(Date.now())
    }finally{receiptDb.close()}
    employeeFixture=await employeeServer(workspaceDirectory)
    await writeFile(join(workspaceDirectory,'employee-runners.json'),JSON.stringify({version:1,image:'sha256:'+'b'.repeat(64)}),{mode:0o600})
    const containers=Object.fromEntries(['follow','design','tender','test','review'].map((id,i)=>[id,String(i+1).repeat(64)]))
    await writeFile(join(workspaceDirectory,'hermes-local.json'),JSON.stringify({version:1,image:'sha256:'+'a'.repeat(64),containers}),{mode:0o600})
  }
  const originalHome=process.env.HOME
  process.env.HOME=root
  assert.equal(homedir(),root)
  const generation=localDesktopRelease.version+'-abcdef123456'
  if(settingsCheck)await mkdir(join(root,'Library/Mobile Documents/com~apple~CloudDocs'),{recursive:true})
  if(settingsCheck||process.env.NIUMA_UPDATE_CHECK==='1')await writeFile(join(root,'active-release'),generation+'\n')
  const updates=(settingsCheck||process.env.NIUMA_UPDATE_CHECK==='1')?createOnlineUpdate({root,generation,standard:true,restartable:true,
    feed:async()=>({notes:offerUpdate?updateNotes:['可在设置中回看更新说明。'],version:offerUpdate?'9.1.0':localDesktopRelease.version,sha256:'abc123456789'.repeat(5)}),
    stage:async()=>'9.1.0-abc123456789',
    async activate(id,digest){
      const port=Number(new URL(desktop.origin).port)
      await desktop.close()
      process.env.HOME=root
      try{
        const next=createOnlineUpdate({root,generation:id,feed:async()=>({version:'9.1.0'})})
        desktop=await startDesktopCandidate({workspace:workspaceDirectory,key,localRelease:true,routed:true,port,updates:next})
        desktop.resumeDesktopSession(digest)
        activated=true
      }finally{if(originalHome===undefined)delete process.env.HOME;else process.env.HOME=originalHome}
    }}):undefined
  desktop=await startDesktopCandidate({workspace:workspaceDirectory,key,localRelease:true,routed:true,acceptance,tryout,port:0,updates})
  if(originalHome===undefined)delete process.env.HOME
  else process.env.HOME=originalHome
  address=desktop.origin
}else{
  await mkdir(workspaceDirectory,{mode:0o700})
  server=createPreviewServer({db,key,workspaceDirectory,frontendDirectory:fileURLToPath(new URL('../build/',import.meta.url))})
  server.listen(0,'127.0.0.1');await once(server,'listening');address='http://127.0.0.1:'+server.address().port
}
const chrome=process.env.CHROME_BIN||(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome')
const child=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+root,'about:blank'],{stdio:'ignore'})
let startupError,socket
child.on('error',e=>startupError=e)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function waitFor(fn,label='condition'){
  // Recheck the DOM after a Mac wakes even if the wall clock jumped during sleep.
  const until=performance.now()+8000
  for(;;){
    if(startupError||child.exitCode!==null||child.signalCode!==null)throw Error('Chrome 启动失败：'+(startupError?.message??child.exitCode??child.signalCode))
    const value=await Promise.resolve().then(fn).catch(()=>null)
    if(value)return value
    if(performance.now()>=until)break
    await sleep(80)
  }
  throw Error('Timed out: '+label)
}
try{
  const endpoint=(await waitFor(()=>readFile(join(root,'DevToolsActivePort'),'utf8'),'CDP startup')).split('\n')[0]
  const [target]=await (await fetch('http://127.0.0.1:'+endpoint+'/json/list')).json()
  socket=new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  let id=0
  const pending=new Map()
  socket.addEventListener('message',e=>{const message=JSON.parse(e.data);pending.get(message.id)?.(message)})
  async function command(method,params={}){
    const next=++id
    let timer
    try{
      const response=await new Promise((resolve,reject)=>{
        pending.set(next,resolve)
        timer=setTimeout(()=>reject(Error(method+' timed out')),5000)
        socket.send(JSON.stringify({id:next,method,params}))
      })
      if(response.error)throw Error(JSON.stringify(response.error))
      return response.result
    }catch(cause){
      // Keep the failing test's call site without logging its expression or session token.
      throw new Error('Browser command '+method+' failed',{cause})
    }finally{clearTimeout(timer);pending.delete(next)}
  }
  async function evaluate(expression){
    const result=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text)
    return result.result.value
  }
  const click=(selector)=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click();true`)
  const textClick=(label,selector='button')=>waitFor(()=>evaluate(
    `(()=>{const button=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>!e.disabled&&e.textContent.trim()===${JSON.stringify(label)});if(!button)return false;button.click();return true})()`
  ),'enabled button '+label)
  const fill=(selector,value)=>evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
  const waitText=(selector,value)=>waitFor(()=>evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(value)})`),value)
  await command('Page.navigate',{url:formal?address+'/#niuma-open='+desktop.issueDesktopLaunch():address})
  if(!formal){
    await waitFor(()=>evaluate("document.querySelector('input[type=password]')!==null"),'login')
    await fill('input[type=password]',key)
    await click('form button[type=submit]')
  }
  await waitFor(()=>evaluate("document.querySelector('.classic-nav-link')!==null"),'workspace')
  await waitText('.home h2','今日重点')
  if(process.env.NIUMA_VOLUME_CHECK==='1'){
    assert.ok(formal)
    const {checkVolume}=await import('./volume-browser.mjs')
    const sample=openDatabase(join(workspaceDirectory,'workspace.sqlite'))
    try{await checkVolume({sample,command,evaluate,click,fill,waitFor,waitText,textClick})}
    finally{sample.close()}
  }else if(settingsCheck){
    const {checkSettings}=await import('./settings-design.mjs')
    await checkSettings({command,click,waitText,waitFor,textClick,fill,evaluate,formal})
  }else if(process.env.NIUMA_UPDATE_CHECK==='1'){
    await click('.classic-profile')
    await waitText('dialog[open] h1','个人设置')
    await click('#classic-setting-about')
    await waitText('.about h2','v'+localDesktopRelease.version)
    assert.ok(await evaluate("!document.querySelector('.about').textContent.match(/使用提示|下方的微信|GitHub Releases/)"))
    await waitText('.updater .runtime','标准版')
    await waitText('.updater','检查更新')
    await textClick('检查更新','.updater button')
    await waitText('.updater','已是最新版本')
    await click('.updater summary')
    await waitText('.updater details[open]','可在设置中回看更新说明。')
    await click('.updater .toggle')
    await waitText('.updater','已关闭自动更新')
    await click('.updater .toggle')
    await waitText('.updater','已是最新版本')
    offerUpdate=true
    await click('.updater .toggle')
    await waitText('.updater','已关闭自动更新')
    await click('.updater .toggle')
    await waitText('.updater','重启并更新')
    await waitText('.updater .release-notes','本次更新')
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.updater .release-notes li')].map(el=>el.textContent)"),updateNotes)
    await textClick('重启并更新','.updater button')
    await waitText('.restart-dialog[open]','9.1.0')
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.restart-dialog .release-notes li')].map(el=>el.textContent)"),updateNotes)
    await textClick('稍后','.restart-dialog button')
    const shots=process.env.NIUMA_UPDATE_SHOTS
    if(shots)await mkdir(shots,{recursive:true})
    for(const width of [1366,768,390,320]){
      await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false})
      await evaluate('new Promise(resolve=>setTimeout(()=>resolve(true),220))')
      assert.ok(await evaluate("['.settings-pane','.updater','.update-row','.updater .release-notes','.about-brand'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1})"),'更新区横向布局 '+width)
      if(shots){
        const {data}=await command('Page.captureScreenshot',{format:'png'})
        await writeFile(join(shots,'update-'+width+'.png'),Buffer.from(data,'base64'))
      }
    }
    await click('dialog.is-settings button[aria-label="关闭"]')
    await waitText('.update-ready','更新就绪')
    await click('.update-ready')
    await waitText('.restart-dialog[open]','9.1.0')
    assert.ok(await evaluate("document.querySelector('.restart-dialog').scrollWidth<=document.querySelector('.restart-dialog').clientWidth+1"))
    if(shots){
      const {data}=await command('Page.captureScreenshot',{format:'png'})
      await writeFile(join(shots,'confirm.png'),Buffer.from(data,'base64'))
    }
    await evaluate('window.restartProbe=true')
    await textClick('重启并更新','.restart-dialog button')
    await waitFor(()=>activated,'重启服务')
    await waitFor(()=>evaluate("!window.restartProbe && !!document.querySelector('.classic-nav-link')"),'重启后原页自动刷新并接续会话')
    console.log('更新提示、稍后、四档布局、服务重启、同页接续通过')
  }else if(process.env.NIUMA_LIBRARY_CHECK==='1'){
    const {checkLibrary}=await import('./library-browser.mjs')
    await checkLibrary({root,command,click,waitText,waitFor,textClick,evaluate,formal})
  }else if(process.env.NIUMA_HOME_CHECK==='1'){
    const {checkHome}=await import('./home-browser.mjs')
    await checkHome({evaluate,command,waitFor,click,waitText,workspaceDirectory,formal})
  }else if(process.env.NIUMA_CATALOG_CHECK==='1'){
    const {checkCatalog}=await import('./catalog-browser.mjs')
    const demo=db??openDatabase(join(workspaceDirectory,'workspace.sqlite'))
    try {
      demo.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,?,?,?,?,?)')
        .run('catalog-ui','weixin','demo','catalog-ui',Date.now(),'周五和云帆智造确认方案评审时间','review')
    } finally { if(!db)demo.close() }
    await checkCatalog({evaluate,command,waitFor,click,fill,waitText,textClick,formal})
  }else if(process.env.NIUMA_FIELD_CHECK==='1'){
    const {checkFieldwork}=await import('./fieldwork-browser.mjs')
    await checkFieldwork({employeeFixture,evaluate,command,waitFor,fill,textClick,click,waitText,formal})
  }else if(process.env.NIUMA_SALES_CHECK==='1'){
    const {checkSales}=await import('./sales-browser.mjs')
    await checkSales({workspaceDirectory,evaluate,command,waitFor,fill,textClick,click,waitText,formal})
  }else await checkWorkbench()
  async function checkWorkbench(){
  if(formal){
    await click('.home .assistant .source-toggle')
    await waitText('.assistant','条记录')
    for(const width of [320,375,641,768,1080,1440]){
      await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false})
      await checkAssistantControls(evaluate,width)
    }
    await command('Emulation.clearDeviceMetricsOverride')
    await fill('.assistant input[type=search]','隔离关键词')
    await textClick('检索','.assistant button')
    await waitText('.assistant','0 条记录')
    await textClick('新建任务','.assistant button')
    await waitText('.assistant .editor','确认任务')
    await textClick('取消','.assistant .editor button')
    await click('.home .assistant .source-toggle')
    await click('.home .work-plan summary')
    await checkControls(evaluate,'.rule-form','.picker-trigger,.ui-button',4)
    await click('.rule-form>:nth-child(2) .picker-trigger')
    await textClick('长期无进展','[role=option]')
    await checkControls(evaluate,'.rule-form','.picker-trigger,.ui-button',5)
    await textClick('添加规则','.work-plan button')
    await waitText('.work-plan','移除')
    await textClick('移除','.work-plan button')
    await click('.home .work-plan summary')
  }
  await click('.home .layout summary')
  await click('.layout-panel .setting input')
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.home .stack article')).display"),'none')
  await click('.layout-panel .setting button[aria-label="下移今日重点"]')
  assert.equal(await evaluate("document.querySelector('.home .stack article').style.order"),'1')
  await textClick('恢复默认','.layout-panel button')
  await click('.home .layout summary')
  await click('.home .brief summary')
  assert.equal(await evaluate("document.querySelector('.home .brief').open"),true)
  await click('.home .brief summary')
  await click('.stats button')
  await waitText('.home h2','今日待办')
  await click('.home .add')
  await waitFor(()=>evaluate("!!document.querySelector('dialog[open] .task-editor')"),'home new task')
  await textClick('取消','dialog[open] button')
  await click('.task-tabs a:nth-child(3)')
  await waitFor(()=>evaluate("location.hash==='#/tasks'"),'all tasks tab')
  await click('[data-nav=home]')
  await waitText('.home h2','今日重点')
  if(formal){
    assert.equal(await evaluate("location.hash.includes('niuma-open')"),false)
    assert.equal(await evaluate("!!document.querySelector('input[type=password]')"),false)
    await click('.classic-profile')
    await waitText('dialog[open] h1','个人设置')
    await click('#classic-setting-agents')
    await waitText('.agent-settings','当前授权（0）')
    assert.equal(await evaluate("[...document.querySelectorAll('.agent-settings input[type=checkbox]')].every(e=>e.offsetWidth===16&&e.offsetHeight===16)"),true)
    await command('Emulation.setDeviceMetricsOverride',{width:375,height:600,deviceScaleFactor:1,mobile:false})
    const selectedTabVisible=()=>evaluate(`(()=>{
      const nav=document.querySelector('.settings-nav'),box=nav.getBoundingClientRect()
      const tab=nav.querySelector('[aria-selected=true]').getBoundingClientRect()
      return tab.left>=box.left-1&&tab.right<=box.left+nav.clientWidth+1&&tab.top>=box.top-1&&tab.bottom<=box.top+nav.clientHeight+1
    })()`)
    await waitFor(selectedTabVisible,'窄窗口应露出当前设置分类')
    assert(await evaluate(`(()=>{
      const pane=document.querySelector('.settings-pane'),tab=document.querySelector('.settings-nav')
      const top=tab.getBoundingClientRect().top
      pane.scrollTop=pane.scrollHeight
      return pane.scrollTop>0&&top===tab.getBoundingClientRect().top&&document.querySelector('.settings-footer').getBoundingClientRect().bottom<=innerHeight
    })()`))
    await command('Emulation.clearDeviceMetricsOverride')
    await waitFor(selectedTabVisible,'恢复宽窗口时应露出当前设置分类')
    await fill('.agent-settings input[placeholder]','browser-test')
    await textClick('生成临时凭证','.agent-settings button')
    await textClick('确认','.ui-confirm button')
    await waitText('.agent-settings','当前授权（1）')
    assert.equal(await evaluate("document.querySelector('.agent-settings input[readonly]').value.length"),43)
    await textClick('隐藏凭证','.agent-settings button')
    await textClick('撤销授权','.agent-settings button')
    await textClick('确认','.ui-confirm button')
    await waitText('.agent-settings','当前授权（0）')
    await mkdir(join(root,'Library/Mobile Documents/com~apple~CloudDocs'),{recursive:true})
    await click('#classic-setting-backup')
    await waitText('.cloud-panel','iCloud 同步')
    await click('.backup-advanced summary')
    await waitText('.backup-settings','恢复备份')
    await waitText('.backup-picker','最大 70 MB')
    assert.equal(await evaluate("document.querySelector('.backup-settings input[type=file]').offsetWidth"),0)
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.backup-picker button')).minHeight"),'36px')
    await evaluate("document.querySelector('.backup-settings input[type=file]').addEventListener('click',e=>{e.preventDefault();e.target.dataset.opened='yes'},{once:true});true")
    await click('.backup-picker button')
    assert(await evaluate("!!document.querySelector('.backup-settings input[data-opened=yes]')"))
    await evaluate("(()=>{const input=document.querySelector('.backup-settings input[type=file]');const dt=new DataTransfer();dt.items.add(new File([JSON.stringify({tasks:[],lists:[]})],'synthetic.json',{type:'application/json'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
    await waitText('.backup-preview','旧版 JSON 备份')
    await waitText('.backup-preview','synthetic.json')
    await textClick('取消','.backup-preview button')
    await waitFor(()=>evaluate("!document.querySelector('.backup-preview')"),'backup cancelled')
    await click('dialog.is-settings button[aria-label="关闭"]')
    await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'settings closed')
  }
  // The desktop shell keeps one settings shortcut and a status-only footer.
  assert.equal(await evaluate("document.querySelectorAll('.classic-brand a[aria-label=个人设置]').length"),1)
  assert.equal(await evaluate("document.querySelectorAll('.classic-side-foot a,.classic-side-foot button').length"),0)
  const version=await evaluate("document.querySelector('.classic-connection .version-label')?.textContent")
  assert.ok(version?.startsWith('v'))
  if(tryout)assert.equal(version,'v1.6.0-dev')
  if(formal&&!tryout&&!acceptance){
    const {localDesktopRelease}=await import('../../database/desktop-local-release.mjs')
    assert.equal(version,'v'+localDesktopRelease.version)
  }
  if(acceptance){
    const {acceptanceRelease}=await import('../../database/acceptance-release.mjs')
    assert.equal(version,'v'+acceptanceRelease.version)
  }
  await click('.classic-top-actions a[aria-label=提醒中心]')
  await waitText('main h1','提醒与运行')
  // Synthetic inbound message in the isolated test workspace only.
  const inboxDb=db??openDatabase(join(workspaceDirectory,'workspace.sqlite'))
  try {
    inboxDb.exec("INSERT INTO projects(id,name,status) VALUES('iot-ui','中移物联网','active')")
    inboxDb.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,?,?,?,?,?)')
      .run('archive-ui','weixin','demo','archive-ui',Date.now(),'物联网归档删除验证','review')
  } finally { if(!db)inboxDb.close() }
  await evaluate("location.hash='#/messages?group=pending';true")
  await waitText('.inbox-project','中移物联网')
  await evaluate("window.beforeInboxReload=true")
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("!window.beforeInboxReload"),"new inbox document")
  await waitText('.inbox-project','中移物联网')
  await checkControls(evaluate,'.inbox-search','input[type=search],.ui-button,.picker-trigger',4)
  const inboxPosition=()=>evaluate("document.querySelector('.inbox-actions').getBoundingClientRect().top")
  const beforeConvert=await inboxPosition()
  await textClick('转成任务')
  await waitText('dialog:modal .task-editor','中移物联网')
  assert.equal(await inboxPosition(),beforeConvert)
  await textClick('取消','.task-editor button')
  await waitFor(()=>evaluate("!document.querySelector('.task-editor')"),'closed conversion dialog')
  assert.equal(await inboxPosition(),beforeConvert)
  if(formal&&!acceptance&&!tryout){
    await waitText('.inbox-heading','接入管理')
    assert.equal(await evaluate("document.querySelectorAll('.channel-status a,.channel-strip').length"),0)
    await evaluate(`(()=>{
      window.originalFetch=window.fetch
      window.fetch=(url,opts)=>new URL(url,location.href).pathname==='/api/settings/connections'
        ?Promise.resolve(Response.json({mode:'local',wechat:{state:'connected',outbound:'ready'},dingtalk:{dingtalk:'unconfigured'},unavailable:[]}))
        :window.originalFetch(url,opts)
      return true
    })()`)
    await click('.inbox-refresh')
    await waitText('.channel-status','微信已连接')
    assert.equal(await evaluate("document.querySelectorAll('.channel-status a').length"),1)
    await waitText('.inbox-heading','发到微信')
    await evaluate("window.fetch=(url,opts)=>new URL(url,location.href).pathname==='/api/settings/connections'?Promise.resolve(Response.json({mode:'local',wechat:{state:'expired'},dingtalk:{dingtalk:'disconnected'},unavailable:[]})):window.originalFetch(url,opts);true")
    await textClick('刷新','.inbox-refresh')
    await waitText('.channel-status','钉钉已断开')
    await waitText('.channel-status','微信授权失效')
    await command('Emulation.setDeviceMetricsOverride',{width:375,height:650,deviceScaleFactor:1,mobile:false})
    assert.ok(await evaluate("document.querySelector('.inbox-heading').getBoundingClientRect().right<=innerWidth+1"))
    await command('Emulation.clearDeviceMetricsOverride')
    await evaluate("window.fetch=window.originalFetch;delete window.originalFetch;true")
    await textClick('刷新','.inbox-refresh')
    await waitFor(()=>evaluate("!document.querySelector('.channel-status')"),'hidden unconfigured channels')
  }
  assert.equal(await evaluate("!!document.querySelector('.delete-message')"),false)
  await textClick('归档消息')
  await waitText('.inbox-empty','暂时没有待确认消息')
  await click('.inbox-tabs button:last-child')
  await waitText('.inbox-detail','恢复消息')
  await click('.inbox-rows .intake-row')
  await waitFor(()=>evaluate("location.hash.includes('id=archive-ui')"),'selected archived message')
  await textClick('删除消息')
  await waitText('.ui-confirm','归档删除验证')
  await textClick('取消','.ui-confirm button')
  await waitText('.inbox-detail','归档删除验证')
  await textClick('删除消息')
  await textClick('永久删除','.ui-confirm button')
  await waitText('.inbox-empty','还没有归档消息')
  await waitFor(()=>evaluate("!location.hash.includes('id=archive-ui')"),'cleared deleted selection')
  const routes=['home','today','upcoming','inbox','quadrants','board','week-plan','templates','ideas','tasks','projects','lists','reports','messages','meetings','calendar','reviews','operations']
  async function checkPages(width){
    await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false})
    for(const route of routes){
      await evaluate("location.hash='#/"+route+"';true")
      await waitFor(()=>evaluate(`document.querySelector('main[data-page="${route}"] h1')?.textContent`),route)
      await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
      await checkRouteControls(evaluate,route)
      if(width<=390&&route==='calendar'){
        assert(await evaluate("document.querySelector('.month-frame').scrollHeight<=340&&document.querySelector('.month-frame').scrollWidth<=document.querySelector('.month-frame').clientWidth"))
      }
      if(!await evaluate('document.documentElement.scrollWidth<=innerWidth+1')){
        const overflow=await evaluate("Array.from(document.querySelectorAll('main *')).filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(e=>[e.tagName,e.className,e.getBoundingClientRect().right])")
        assert.fail(route+' overflow at '+width+' '+JSON.stringify(overflow))
      }
      await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',windowsVirtualKeyCode:9})
      await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',windowsVirtualKeyCode:9})
    }
  }
  await checkPages(320)
  await checkPages(390)
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("document.readyState==='complete' && document.querySelector('main[data-page=operations] h1')?.textContent"),'reload')
  // All data is synthetic; seed through the same authenticated HTTP API.
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const seed=await evaluate(`(async()=>{const result=await fetch('/api/tasks/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'合成川航工作',dueDate:${JSON.stringify(day)},tags:'合规'})});return result.status})()`)
  assert.equal(seed,201)
  await checkPages(800)
  await checkPages(1440)
  const resize=async(width,height)=>{
    await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
  }
  const inView=selector=>evaluate(`(()=>{
    const el=document.querySelector(${JSON.stringify(selector)})
    if(!el)return false
    const b=el.getBoundingClientRect()
    return b.width>0&&b.height>0&&b.left>=0&&b.right<=innerWidth+1&&b.top>=0&&b.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))
  })()`)
  await checkRouteExperience({evaluate,command,waitFor,resize,click,inView})
  await resize(1280,800)
  await evaluate("location.hash='#/templates';true")
  await textClick('新建模板','main button')
  await waitFor(()=>inView('.template-editor .form-footer .ui-button--primary'),'desktop template save above fold')
  await textClick('取消','.template-editor button')
  await resize(375,680)
  await evaluate("location.hash='#/projects';true")
  await click('.project-toolbar .late-toggle')
  await waitText('.legacy-project-late','收起明细')
  await click('.project-toolbar .late-toggle')
  await textClick('＋ 新建项目','main button')
  await waitFor(()=>inView('.project-editor-actions button'),'project save visible')
  await click('.project-editor [aria-haspopup=dialog]')
  await waitFor(()=>inView('.project-editor [data-calendar-apply]'),'calendar footer visible')
  await click('.project-editor [data-picker-close]')
  await fill('.project-editor input[required]','   ')
  await evaluate("document.querySelector('.project-editor input[required]').focus();document.querySelector('.project-editor input[required]').blur();true")
  await waitText('.project-editor [role=alert]','请输入项目名称')
  await click('.project-editor [aria-label=取消]')
  await waitText('.ui-confirm','未保存')
  await textClick('确认','.ui-confirm button')
  for(const [route,label] of [['templates','新建模板'],['ideas','新建记录']]){
    await evaluate("location.hash='#/"+route+"';true")
    await textClick(label,'main button')
    await waitFor(()=>evaluate("!!document.querySelector('main form.editor-panel .picker-trigger')"),route+' shared picker')
    await evaluate("document.querySelector('main form.editor-panel .picker-trigger').scrollIntoView({block:'center'});true")
    await click('main form.editor-panel .picker-trigger')
    await waitFor(()=>inView('[role=option][aria-selected=true]'),route+' selected option')
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',windowsVirtualKeyCode:40})
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
    await waitFor(()=>evaluate("document.activeElement.matches('.picker-trigger[aria-expanded=false]')"),route+' focus restored')
    await textClick('取消','form.editor-panel button')
  }
  await textClick('管理分类','main button')
  await waitFor(()=>inView('.idea-manager[open] .new-category'),'category manager visible')
  await click('.new-category')
  await waitFor(()=>evaluate("document.activeElement.matches('.category-form input')"),'category name focused')
  await textClick('取消','.category-form button')
  await click('.idea-manager .section-heading button')
  await waitFor(()=>evaluate("!document.querySelector('.idea-manager[open]')"),'category manager closed')
  await resize(1440,850)
  await evaluate("location.hash='#/tasks?filters=1';true")
  await waitText('h1','筛选器')
  assert(await evaluate("document.querySelector('.filter-manager .picker-trigger').offsetWidth<=320"))
  await textClick('＋ 新建筛选器')
  await waitFor(()=>evaluate("document.querySelector('dialog[open] #custom-filter-form')!==null"),'filter form')
  assert.equal(await evaluate("document.querySelectorAll('#custom-filter-form label .ui-field').length"),0)
  await fill('#custom-filter-form input[name=name]','合成筛选')
  await fill('#custom-filter-form input[name=query]','川航')
  await textClick('保存筛选器','#custom-filter-form button')
  await waitFor(()=>evaluate("location.hash.includes('filter=saved')||location.hash.includes('filter=saved%3A')"),'saved selection')
  await waitText('.legacy-task-list','合成川航工作')
  await textClick('编辑规则')
  await fill('#custom-filter-form input[name=name]','改名筛选')
  await textClick('保存筛选器','#custom-filter-form button')
  await waitText('.filter-manager','改名筛选')
  await evaluate("location.hash='#/calendar';true")
  await waitText('h1','日历月视图')
  await click('.planner-secondary [aria-haspopup=listbox]')
  await textClick('改名筛选','[role=option]')
  await waitFor(()=>evaluate("location.hash.includes('filter=saved')"),'calendar filter')
  await evaluate("location.hash='#/reports?kind=daily&day="+day+"';true")
  await waitText('h1','工作汇报')
  await waitFor(()=>evaluate("!!document.querySelector('details.materials-list')"),'report materials')
  await click('.report-item .pencil')
  await waitText('dialog[open]','报告中的措辞')
  await textClick('取消','dialog[open] button')
  await textClick('添加补充','#report-materials button')
  await fill('dialog[open] textarea','合成校对补充')
  await textClick('保存补充','dialog[open] button')
  await waitText('.materials-list','合成校对补充')
  await click('.materials-list summary')
  assert.equal(await evaluate("document.querySelector('.materials-list').open"),false)
  await click('.materials-list summary')
  await textClick('专注编辑')
  await waitFor(()=>evaluate("document.activeElement.matches('#report-write textarea')&&!document.querySelector('#report-materials').offsetWidth"),'focus writing')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
  await waitFor(()=>evaluate("!!document.querySelector('#report-materials').offsetWidth"),'restore materials')
  await textClick('更新正文')
  if(formal){await waitFor(()=>evaluate("document.querySelector('.comparison')!==null"),'report preparation');await textClick('按素材生成','.comparison button')}
  await waitFor(()=>evaluate("document.querySelector('[aria-label=报告正文]')?.value.includes('合成川航工作')"),'generated report')
  assert(await evaluate("document.querySelector('[aria-label=报告正文]').value.includes('合成校对补充')"))
  await textClick('撤销更新')
  await waitFor(()=>evaluate("document.querySelector('[aria-label=报告正文]')?.value===''"),'undone draft')
  await textClick('专注编辑')
  await waitFor(()=>evaluate("document.activeElement.matches('#report-write textarea:not([readonly])')"),'focus draft after undo')
  await fill('#report-write textarea','快捷保存测试')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'s',modifiers:4,windowsVirtualKeyCode:83})
  await waitFor(()=>evaluate("document.activeElement.matches('#report-write textarea:not([readonly])')&&document.querySelector('.draft-state').textContent==='已保存'"),'save without losing focus')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
  await waitFor(()=>evaluate("!!document.querySelector('#report-materials').offsetWidth"),'exit focus after shortcut')
  assert.equal(await evaluate("document.querySelector('#report-write textarea').value"),'快捷保存测试')
  for(const width of [1440,800,390]){
    await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false})
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'page overflow at '+width)
  }
  await evaluate("location.hash='#/tasks?filters=1';true")
  await waitText('h1','筛选器')
  await click('.filter-manager [aria-haspopup=listbox]')
  await textClick('改名筛选','[role=option]')
  await textClick('编辑规则')
  await click('#delete-custom-filter')
  await textClick('取消','.ui-confirm button')
  await click('#delete-custom-filter')
  await textClick('确认','.ui-confirm button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')&&!location.hash.includes('filter=saved')"),'filter removed')
  const state=await evaluate("(async()=>{const r=await fetch('/api/filters');return await r.json()})()")
  assert.equal(state.filters.length,0)
  await evaluate("location.hash='#/tasks';true")
  await waitText('h1','全部任务')
  await click('.legacy-task-metric')
  await waitFor(()=>evaluate("location.hash.includes('status=open')"),'select metric')
  await click('.legacy-task-metric')
  await waitFor(()=>evaluate("!location.hash.includes('status=')"),'clear metric')
  await fill('.legacy-quick-task input','保留快速录入标题')
  await click('.detailed-create')
  await waitFor(()=>evaluate("document.querySelector('.task-editor-fields input[required]')?.value==='保留快速录入标题'"),'quick title in editor')
  await textClick('取消','dialog[open] button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'cancel detailed creation')
  assert.equal(await evaluate("document.querySelector('.legacy-quick-task input').value"),'保留快速录入标题')
  await fill('.legacy-quick-task input','')
  await click('.legacy-task-more button')
  await waitFor(()=>inView('.task-action-menu button'),'task actions visible')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
  await waitFor(()=>evaluate("document.activeElement.matches('.legacy-task-more button')"),'task menu focus')
  await click('.legacy-task-open')
  await waitFor(()=>evaluate("document.querySelector('dialog[open] .task-editor-fields')!==null"),'task editor')
  await waitFor(()=>evaluate("document.activeElement.matches('.task-editor-fields input[required]')"),'task title focused')
  await resize(1280,800)
  assert(await evaluate("document.querySelector('.task-column + .task-column').getBoundingClientRect().left >= document.querySelector('.task-column').getBoundingClientRect().right"))
  await textClick('时间安排','dialog[open] summary')
  await waitFor(()=>evaluate("document.querySelector('.task-schedule').closest('details').open===false&&!document.querySelector('.task-schedule').checkVisibility()"),'schedule collapsed')
  await textClick('时间安排','dialog[open] summary')
  await resize(375,680)
  assert(await evaluate("document.querySelector('.task-column + .task-column').getBoundingClientRect().top >= document.querySelector('.task-column').getBoundingClientRect().bottom"))
  await evaluate("document.querySelector('dialog[open]').scrollTop=320;true")
  await waitFor(()=>inView('dialog[open] .editor-panel > .form-footer button'),'sticky task save')
  assert(await inView('dialog[open] .editor-panel > .section-heading button'))
  await evaluate("document.querySelector('dialog[open]').scrollTop=0;true")
  await resize(1440,850)
  await fill('input[placeholder="输入标签，逗号分隔"]','合规,回归')
  await textClick('＋ 添加子任务','dialog[open] button')
  await fill('input[aria-label="子任务名称 1"]','确认要求')
  await evaluate("(()=>{const input=document.querySelector('dialog[open] input[type=file]');const transfer=new DataTransfer();transfer.items.add(new File(['synthetic bytes'],'synthetic.txt',{type:'text/plain'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
  await waitText('.task-files','待保存')
  await textClick('保存任务','dialog[open] button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'task saved')
  await waitFor(()=>inView('.classic-notice button'),'save notice')
  await click('.classic-notice button')
  assert.equal(await evaluate("!!document.querySelector('.classic-notice')"),false)
  const savedTask=await evaluate("(async()=>{const r=await fetch('/api/workspace');return (await r.json()).tasks.find(t=>t.title==='合成川航工作')})()")
  assert.equal(savedTask.tags,'合规,回归')
  assert.equal(savedTask.steps[0].title,'确认要求')
  assert.equal(savedTask.steps[0].alert,undefined)
  assert(await evaluate(`(()=>{
    const trigger=document.querySelector('.legacy-task-main button.checklist')
    const meta=trigger.closest('.legacy-task-meta')
    return meta.offsetHeight<30 && trigger.getBoundingClientRect().right<=meta.getBoundingClientRect().right+1
  })()`),'collapsed subtasks share the metadata line')
  await click('.legacy-task-main button.checklist')
  for(const width of [1440,375]){
    await resize(width,850)
    assert(await evaluate(`(()=>{
      const row=document.querySelector('.legacy-task-main .checklist label')
      const box=row.querySelector('input').getBoundingClientRect()
      const title=row.querySelector('span').getBoundingClientRect()
      return box.width===15 && Math.abs(box.top+box.height/2-title.top-title.height/2)<1 &&
        row.getBoundingClientRect().right<=innerWidth
    })()`),'subtask checkbox and title alignment '+width)
  }
  await resize(1440,850)
  const moveMouse=(x,y)=>command('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
  const stepOpacity=()=>evaluate("getComputedStyle(document.querySelector('.checklist input')).opacity")
  const hoverOnly=await evaluate("matchMedia('(hover:hover) and (pointer:fine) and (not (any-pointer:coarse))').matches")
  await moveMouse(1,1)
  const stepPoint=await evaluate(`(()=>{
    document.activeElement.blur()
    const label=document.querySelector('.checklist label')
    label.scrollIntoView({block:'center',behavior:'instant'})
    const rect=label.getBoundingClientRect()
    return [rect.right-12,rect.top+rect.height/2]
  })()`)
  const taskLayout=()=>evaluate(`(()=>{
    const row=document.querySelector('.checklist input').closest('.legacy-task-row')
    const title=row.querySelector('.task-title strong').getBoundingClientRect()
    const number=row.querySelector('.task-number')
    return {x:title.left,y:title.top,meta:row.querySelector('.legacy-task-meta').firstElementChild.getBoundingClientRect().left,
      number:getComputedStyle(number).opacity,box:getComputedStyle(row.querySelector('.legacy-task-complete')).opacity}
  })()`)
  const resting=await taskLayout()
  assert.equal(resting.number,'1')
  assert.equal(resting.box,hoverOnly?'0':'1')
  if(hoverOnly)assert(Math.abs(resting.x-resting.meta)<1,'task title and metadata aligned')
  assert.equal(await stepOpacity(),hoverOnly?'0':'1')
  await moveMouse(...stepPoint)
  await waitFor(async()=> (await taskLayout()).box==='1','row hover shows checkbox')
  assert.deepEqual(await taskLayout(),{...resting,number:hoverOnly?'0':'1',box:'1'})
  console.log('Task hover mode:',hoverOnly)
  await waitFor(async()=>await stepOpacity()==='1','hover shows subtask checkbox')
  await moveMouse(1,1)
  await evaluate("document.querySelector('.checklist input').focus();true")
  assert.equal(await stepOpacity(),'1')
  await evaluate("document.activeElement.blur();true")
  await click('.checklist label span')
  await waitText('button.checklist.finished','1/1')
  await waitFor(()=>evaluate("!!document.querySelector('.checklist input:enabled:checked + .complete')"),'completed subtask')
  assert.equal(await stepOpacity(),'1')
  await click('.checklist input')
  await waitText('button.checklist','0/1')
  await waitFor(()=>evaluate("!!document.querySelector('.checklist input:enabled:not(:checked)')"),'reopened subtask')
  await click('button.checklist')
  const attachment=await evaluate("(async()=>{const r=await fetch('/api/workspace');return (await r.json()).taskAttachments.find(a=>a.name==='synthetic.txt')})()")
  assert.ok(attachment?.id)
  assert.equal(await evaluate("(async()=>{const r=await fetch('/api/attachments/download?id="+encodeURIComponent(attachment.id)+"');return r.text()})()"),'synthetic bytes')
  await click('.legacy-task-open')
  await waitText('.task-history','任务动态')
  await click('dialog[open] button[aria-label="移除 synthetic.txt"]')
  await textClick('保存任务','dialog[open] button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'attachment removed')
  assert.equal(await evaluate("(async()=>{const r=await fetch('/api/attachments/download?id="+encodeURIComponent(attachment.id)+"');return r.status})()"),404)
  await click('.legacy-task-open')
  await waitFor(()=>evaluate("!!document.querySelector('dialog[open] .task-editor-fields')"),'conflict editor')
  await fill('input[placeholder="输入标签，逗号分隔"]','保留输入')
  assert.equal(await evaluate(`(async()=>{
    const task=(await (await fetch('/api/workspace')).json()).tasks[0]
    return (await fetch('/api/tasks/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:task.id,expectedRevision:task.revision,text:'并发进度'})})).status
  })()`),200)
  await textClick('保存任务','dialog[open] button')
  await waitText('dialog[open] [role=alert]','保留当前输入')
  assert.equal(await evaluate(`document.querySelector('input[placeholder="输入标签，逗号分隔"]').value`),'保留输入')
  await textClick('取消','dialog[open] button')
  await waitText('.ui-confirm','未保存')
  await textClick('取消','.ui-confirm button')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
  await waitText('.ui-confirm','未保存')
  await textClick('确认','.ui-confirm button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'editor cancelled')
  await click('.classic-profile')
  await waitText('dialog[open] h1','个人设置')
  await waitText('.overview','每日任务简报')
  await fill('.find input','截止')
  assert.equal(await evaluate("document.querySelectorAll('.settings-nav button').length"),1)
  await click('#classic-setting-notify')
  await waitFor(()=>evaluate("document.querySelector('.notice-form input[type=number]')!==null"),'notification plans')
  await fill('.notice-form input[type=number]',1)
  await waitText('.notice-form','首次提醒')
  assert.ok(await evaluate("document.querySelector('#settings-actions [type=submit]').disabled"))
  await textClick('取消修改','#settings-actions button')
  await fill('.notice-form input[type=number]',36)
  await textClick('保存计划','dialog[open] button')
  await waitText('.notice-settings','计划已保存')
  const rules=await evaluate("(async()=>{const r=await fetch('/api/settings/notifications');return (await r.json()).settings})()")
  assert.equal(rules.first,36)
  await click('#classic-setting-reports')
  await waitText('.notice-form','日报模板')
  assert.equal(await evaluate("document.querySelectorAll('.notice-form details:not([open])').length"),2)
  await click('.notice-form summary')
  await waitFor(()=>evaluate("document.querySelector('.notice-form textarea').offsetWidth > document.querySelector('.reports.notice-card').clientWidth * 0.75"),'full width template')
  await fill('.notice-form textarea','一、合成工作进展')
  await textClick('保存计划','dialog[open] button')
  await waitText('.notice-settings','计划已保存')
  assert.equal(await evaluate("(async()=>{const r=await fetch('/api/settings/notifications');return (await r.json()).reports.dailyTemplate})()"),'一、合成工作进展')
  await click('#classic-setting-connections')
  if(formal){
    await waitFor(()=>evaluate("document.querySelectorAll('.connection-settings .connection-card').length===3"),'formal channel settings')
    if(tryout){
      await waitText('.connection-settings','未启用真实接入')
      assert.equal(await evaluate("[...document.querySelectorAll('.connection-settings button')].some(b=>/扫码连接|配置机器人/.test(b.textContent))"),false)
    }else await waitText('.connection-settings','仅接收本人单聊')
    await waitText('.connection-settings','暂无外部导入回执')
    // Never bind, generate credentials or send real messages during the test.
  }else{
    await waitText('.connection-settings','不启用真实渠道')
    assert.ok(await evaluate("document.querySelectorAll('.connection-settings .connection-card').length===3"))
    assert.equal(await evaluate("[...document.querySelectorAll('.connection-settings button')].some(b=>/扫码连接|保存并连接|生成接收凭证|发送测试/.test(b.textContent))"),false)
  }
  await click('#classic-setting-ai')
  await waitText('.model-settings','尚未配置模型接口')
  await textClick('新增接口','dialog[open] button')
  await fill('.model-settings input[placeholder="例如：硅基流动"]','合成接口')
  await fill('.model-settings input[placeholder="https://example.com/v1"]','https://example.com/v1')
  await fill('.model-settings input[type=password]','synthetic-credential')
  await fill('.model-settings textarea','synthetic-model')
  if(formal&&!tryout){
    await click('#classic-setting-routes')
    await evaluate("const defaultPicker=[...document.querySelectorAll('.model-settings .ui-field')].find(e=>e.firstElementChild.textContent==='默认模型').querySelector('button');defaultPicker.scrollIntoView({block:'center'});defaultPicker.click();true")
    await waitFor(()=>evaluate(`(()=>{const option=[...document.querySelectorAll('[role=option]')].find(o=>o.textContent.includes('synthetic-model'));if(!option)return false;option.click();return true})()`),'choose synthetic model')
  }
  await textClick('保存模型设置','dialog[open] button')
  await waitText('.model-settings','未发送模型请求')
  const model=await evaluate("(async()=>{const r=await fetch('/api/settings/ai-models');return await r.json()})()")
  assert.equal(model.providers[0].hasKey,true)
  if(formal&&!tryout){
    assert.deepEqual(model.automation.map(row=>row.enabled),[false,false,false])
    await click('#classic-setting-automation')
    await waitText('.model-settings','任务分类')
    const modes='.mode-options button'
    for(const index of [2,3,1]){
      // The selection changes before store.write finishes refreshing the workspace.
      const option=modes+':nth-child('+index+'):enabled'
      await waitFor(()=>evaluate("!!document.querySelector("+JSON.stringify(option)+")"),'classification ready '+index)
      await click(option)
      await textClick('确认','.ui-confirm button')
      await waitFor(()=>evaluate("document.querySelectorAll('.mode-options [aria-pressed=true]').length===1&&document.querySelector('.mode-options button:nth-child("+index+")').ariaPressed==='true'"),'exclusive classification mode '+index)
    }
    await textClick('授权自动处理','.model-settings button')
    await textClick('确认','.ui-confirm button')
    await textClick('停止自动处理','.model-settings button')
    await textClick('确认','.ui-confirm button')
    await waitFor(()=>evaluate("!document.querySelector('.model-settings').textContent.includes('停止自动处理')"),'revoke permission')
  }else assert.equal(model.automation,undefined)
  assert.doesNotMatch(JSON.stringify(model),/synthetic-credential/)
  // The grant response updates the label before the workspace refresh unlocks Close.
  await waitFor(()=>evaluate(`!!document.querySelector('dialog.is-settings button[aria-label="关闭"]:enabled')`),'model settings saved')
  await click('dialog.is-settings button[aria-label="关闭"]')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'close model settings')
  for(let start=0;start<200;start+=20){
    assert.ok(await evaluate(`(async()=>{
      for(let n=${start};n<${start+20};n++){
        const r=await fetch('/api/tasks/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'批量任务'+n+'长标题'.repeat(40),dueDate:'${day}'})})
        if(r.status!==201)return false
      }
      return true
    })()`))
  }
  // Bulk inserts bypass the UI store. Wait for the full snapshot before paging.
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("document.readyState==='complete' && document.querySelector('main[data-page=tasks] .legacy-task-toolbar small')?.textContent.includes('201')"),'all seeded tasks')
  await checkPages(390)
  await evaluate("location.hash='#/tasks';true")
  await waitFor(()=>evaluate("!!document.querySelector('.legacy-show-more')"),'long task list')
  const visible=()=>evaluate("document.querySelectorAll('.legacy-task-row').length")
  const initialCount=await visible()
  await click('.legacy-show-more')
  assert.equal(await visible(),initialCount+20)
  const press=(key,code,modifiers=0)=>command('Input.dispatchKeyEvent',{type:'keyDown',key,windowsVirtualKeyCode:code,modifiers,...(key==='Enter'?{text:'\r'}:{})})
  await press('k',75,2)
  await waitFor(()=>evaluate("document.activeElement.matches('.task-search input')"),'search shortcut')
  await fill('.task-search input','确认要求')
  await waitText('#task-hits','合成川航工作')
  await fill('.task-search input','＃１')
  await waitFor(()=>evaluate("document.querySelectorAll('#task-hits [role=option]').length===1"),'exact normalized number')
  await fill('.task-search input','批量任务')
  await waitText('.task-search .summary','找到 200 项任务')
  await press('ArrowUp',38)
  await waitFor(()=>inView('#task-hits [role=option]:last-child[aria-selected=true]'),'last search result in view')
  await press('ArrowDown',40)
  await waitFor(()=>inView('#task-hits [role=option]:first-child[aria-selected=true]'),'first search result in view')
  const selectedNumber=await evaluate("document.querySelector('#task-hits [aria-selected=true] .task-number').textContent")
  const searchOrigin=await evaluate('location.hash')
  const countBefore=await visible()
  await press('Enter',13)
  await waitText('dialog[open] .task-editor h2',selectedNumber)
  assert.equal(await evaluate('location.hash'),searchOrigin)
  await press('Escape',27)
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'search result dismissed')
  assert.equal(await visible(),countBefore)
  await press('k',75,2)
  await fill('.task-search input','不应存在的任务名称')
  await waitText('.task-search .summary','没有匹配')
  await press('Escape',27)
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'search dismissed')
  await press('k',75,2)
  await fill('.task-search input','批量任务')
  await click('.task-search footer button')
  await waitFor(()=>evaluate("!!document.querySelector('.legacy-show-more')"),'all search results')
  // Reopening a long menu must bring the current selection into view without scrolling the page.
  assert(await evaluate(`(async()=>{
    for(let i=0;i<12;i++){
      const r=await fetch('/api/projects/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'项目'+i+'长名称'.repeat(12)})})
      if(r.status!==201)return false
    }
    return true
  })()`))
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("document.readyState==='complete' && document.querySelectorAll('.legacy-task-row').length>0 && !document.querySelector('.legacy-task-row:nth-child(21)')"),'fresh project snapshot')
  await evaluate("location.hash='#/board';true")
  await waitFor(()=>inView('.board-filter button'),'board filter visible')
  await click('.board-filter button')
  await waitFor(()=>evaluate("document.querySelectorAll('[role=option]').length>=14"),'long project list')
  await waitFor(()=>evaluate("document.activeElement.matches('.picker-search input')"),'focus search')
  await fill('.picker-search input','不存在的项目')
  await waitText('.picker-panel','没有匹配项')
  await fill('.picker-search input','长名称')
  await waitFor(()=>evaluate("document.querySelectorAll('[role=option]').length>0&&[...document.querySelectorAll('[role=option]')].every(b=>b.innerText.includes('长名称'))"),'filtered options')
  await evaluate("document.querySelector('[role=option]').focus();true")
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'End',windowsVirtualKeyCode:35})
  const projectMenu="document.getElementById(document.querySelector('.board-filter button').getAttribute('aria-controls'))"
  assert(await evaluate(projectMenu+".clientWidth>document.querySelector('.board-filter button').offsetWidth"))
  await waitFor(()=>inView('[role=option]:last-child'),'keyboard last option')
  await click('[role=option]:last-child')
  await waitFor(()=>evaluate("document.querySelector('.board-filter button')?.textContent.includes('长名称')"),'selected long project')
  await click('.board-filter button')
  await waitFor(()=>inView('[role=option][aria-selected=true]'),'selected project visible')
  assert(await evaluate(`(()=>{const menu=${projectMenu};return document.documentElement.scrollWidth<=innerWidth+1&&menu.scrollWidth<=menu.clientWidth+1})()`))
  const meetingDb=db??openDatabase(join(workspaceDirectory,'workspace.sqlite'))
  try {
    const {createTaskService}=await import('../../database/task-service.mjs')
    const tasks=createTaskService(meetingDb)
    meetingDb.prepare('INSERT INTO meetings(id,source_key,title,recorded_at,summary) VALUES(?,?,?,?,?)')
      .run('reading','reading-key','听记回链验证','2026-12-01T00:00:00Z','## 讨论要点\n🕒 14:12 – 14:20\n> 核对迁移\n> - **范围**清单\n1. 需求目标\n- 核对设备\n## 巡检报告：从全量展示改为结论优先\n- 核对报告')
    for(let i=0;i<4;i++)tasks.create({title:JSON.stringify({mark:[],value:'演示事项'+i}),source:{kind:'hearing',scope:'test',id:i?'reading':'reading-key',itemKey:String(i)}})
  } finally { if(!db)meetingDb.close() }
  await resize(1440,900)
  await evaluate("location.hash='#/meetings?id=reading';true")
  await command('Page.reload',{ignoreCache:true})
  await waitText('.hearing-minutes .point-heading','需求目标')
  await waitText('.hearing-minutes blockquote strong','范围')
  await waitText('.meeting-summary','核对迁移')
  if(formal){
    await click('.hearing-archive .assistant .source-toggle')
    await waitText('.assistant .timeline','听记回链验证')
    for(const width of [320,375,1440]){
      await resize(width,900)
      await checkAssistantControls(evaluate,width,true)
      await checkControls(evaluate,'.hearing-assistant-panel .assistant-question','input,.ui-button',2,true)
    }
    await click('.hearing-archive .assistant .source-toggle')
  }
  await click('.summary-jump')
  await waitText('.meeting-summary','本地摘录')
  await click('.reading-toggle')
  await waitFor(()=>evaluate("document.querySelector('.focused .hearing-followup')?.getBoundingClientRect().top>=document.querySelector('.hearing-minutes').getBoundingClientRect().bottom"),'reading mode keeps tasks after the minutes')
  await click('.reading-toggle')
  await click('.assistant-actions button:nth-child(2)')
  await waitText('.hearing-assistant-panel ul','核对迁移')
  assert(await evaluate(`(() => {
    const button = document.querySelector('.meeting-actions .picker-trigger')
    const arrow = button.querySelector('svg.picker-chevron').getBoundingClientRect()
    const label = button.querySelector('.picker-value').getBoundingClientRect()
    return Math.abs(arrow.top + arrow.height / 2 - label.top - label.height / 2) < 1
  })()`), '更多菜单箭头与文字居中对齐')
  await click('.meeting-actions .picker-trigger')
  await waitText('.picker-panel','删除纪要')
  await click('.meeting-actions .picker-trigger')
  await waitText('.outline-list','讨论要点')
  assert.equal(await evaluate("document.querySelector('.outline-list button span').textContent"),'讨论要点')
  await click('.outline-list button:nth-child(2)')
  await waitFor(()=>evaluate("document.querySelector('.outline-list button:nth-child(2)')?.getAttribute('aria-current')==='location'"),'selected chapter')
  const readingTop=await evaluate("document.querySelector('.hearing-document').offsetTop")
  await evaluate("document.querySelector('.records-toggle').scrollIntoView({block:'center',behavior:'instant'});true")
  await waitFor(()=>inView('.records-toggle'),'meeting picker above document')
  await click('.records-toggle')
  assert.equal(await evaluate("document.querySelector('.hearing-document').offsetTop"),readingTop)
  assert(await evaluate("document.querySelector('#meeting-records').offsetWidth<=380"))
  assert(await evaluate("Math.abs(document.querySelector('#meeting-records').getBoundingClientRect().right-document.querySelector('.records-toggle').getBoundingClientRect().right)<1"))
  await waitText('.record-date','12月')
  await waitFor(()=>inView('.hearing-records .intake-row.active'),'meeting item receives pointer events')
  await evaluate("document.querySelector('.records-toggle').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));true")
  await waitFor(()=>evaluate("document.activeElement.matches('.hearing-records .intake-row.active')"),'focus current meeting')
  await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true")
  await waitFor(()=>evaluate("!document.querySelector('#meeting-records').offsetWidth && document.activeElement.matches('.records-toggle')"),'dismiss meeting picker')
  await click('.records-toggle')
  assert(await evaluate("document.querySelector('.hearing-nav .outline').offsetWidth>0 && document.querySelector('#meeting-records').offsetWidth>0"))
  await click('.hearing-records .intake-row.active')
  await waitFor(()=>evaluate("!document.querySelector('#meeting-records').offsetWidth"),'collapse records after choosing a meeting')
  await waitText('.source-tasks','演示事项0')
  assert.equal(await evaluate("document.querySelector('.source-tasks').innerText.includes('mark')"),false)
  async function checkInlineSource(){
    const origin=await evaluate('location.hash')
    const href=await evaluate("document.querySelector('.source-task-row a').hash")
    const num=await evaluate("document.querySelector('.source-task-row .task-number').textContent")
    await click('.source-task-row a')
    await waitText('dialog[open] .task-editor h2',num)
    assert.equal(await evaluate('location.hash'),origin)
    await press('Escape',27)
    await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'close inline task')
    assert.equal(await evaluate('location.hash'),origin)
    // Explicitly following the link in another tab still supports the scoped list.
    await evaluate('location.hash='+JSON.stringify(href)+';true')
  }
  await checkInlineSource()
  await waitText('.meeting-scope','听记回链验证')
  await checkTaskContext(evaluate,'听记关联任务')
  await waitFor(()=>evaluate("document.querySelectorAll('.legacy-task-row').length===4"),'all four meeting tasks')
  for(const width of [320,390,1440]){
    await resize(width,900)
    assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
  }
  await click('.from-meeting .legacy-task-open')
  await waitText('.task-hearing','听记回链验证')
  assert.match(await evaluate("document.querySelector('.task-editor input[required]').value"),/^演示事项\d$/)
  await resize(390,850)
  await waitFor(()=>inView('.task-hearing'),'source in mobile editor')
  await click('.task-hearing')
  await waitText('.hearing-document-head','听记回链验证')
  await fill('.hearing-heading input[type=search]','演示事项1')
  await click('.hearing-search button[type=submit]')
  await waitText('.hearing-heading','找到 1 条听记')
  await waitText('.hearing-records','听记回链验证')
  await fill('.hearing-heading input[type=search]','回链验证')
  await click('.hearing-search button[type=submit]')
  await waitFor(()=>evaluate("!!document.querySelector('.hearing-records .intake-row.active')?.offsetWidth && location.hash.includes('q=')"),'meeting search opens records')
  await click('.hearing-search button:not([type=submit])')
  await waitFor(()=>evaluate("!![...document.querySelectorAll('[role=option]')].find(o=>o.textContent.includes('2026年12月'))"),'meeting month')
  await evaluate("[...document.querySelectorAll('[role=option]')].find(o=>o.textContent.includes('2026年12月')).click();true")
  await waitFor(()=>evaluate("location.hash.includes('month=2026-12') && location.hash.includes('q=')"),'combined meeting filters')
  await waitText('.hearing-heading','找到 1 条听记')
  assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
  await click('.hearing-search .text-link')
  await waitFor(()=>evaluate("!location.hash.includes('month=')&&!location.hash.includes('q=')"),'clear meeting filters')
  // Project drill-downs must preserve the active-list scope, even for completed tasks.
  const metricsDb=db??openDatabase(join(workspaceDirectory,'workspace.sqlite'))
  try{
    const {createCatalogService}=await import('../../database/catalog-service.mjs')
    const {createTaskService}=await import('../../database/task-service.mjs')
    const catalog=createCatalogService(metricsDb)
    const service=createTaskService(metricsDb)
    const {id:projectId}=catalog.createProject({id:'metric-check',name:'统计联动验证'})
    seedListNavigation(catalog,service,day)
    const list=catalog.createList({name:'已归档的统计样本'})
    for(const listId of [null,list.id]){
      const row=service.create({projectId,listId,title:listId?'历史已完成':'当前已完成'})
      service.transition(row.id,'complete',{expectedRevision:row.revision})
    }
    catalog.archiveList(list.id)
    service.create({projectId,title:'普通待办'})
    service.create({projectId,title:'仅一条逾期',dueDate:'2020-01-01',dueTime:'14:30',status:'waiting'})
    for(let i=0;i<8;i++)service.create({projectId,title:'跟进样本'+i,status:'waiting'})
  }finally{if(!db)metricsDb.close()}
  await resize(1366,900)
  const openMetrics=async()=>{
    await evaluate("location.hash='#/projects?project=metric-check';true")
    await waitText('.detail-stats','逾期任务')
  }
  await evaluate("location.hash='#/projects?project=metric-check';true")
  await command('Page.reload',{ignoreCache:true})
  await waitText('.detail-stats','逾期任务')
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.stat-card strong')].map(n=>n.textContent)"),['10','1','1','0/0'])
  for(const [selector,expected,title] of [
    ['.detail-stats a:nth-child(2)',1,'当前已完成'],
    ['.detail-stats a:nth-child(3)',1,'仅一条逾期'],
    ['.detail-panels .card-link',9,'跟进样本7']
  ]){
    await openMetrics()
    await click(selector)
    await waitText('.legacy-task-list',title)
    await checkTaskContext(evaluate,'统计联动验证')
    assert.equal(await evaluate("document.querySelectorAll('.legacy-task-row').length"),expected)
  }
  await evaluate("location.hash='#/board?project=metric-check';true")
  await waitText('.board-task-card .is-overdue','14:30')
  assert.equal(await evaluate("document.querySelectorAll('.board-task-card .is-overdue').length"),1)
  await checkBoardBounds({resize,evaluate})
  // External writes must update an already open page through SSE, without reload.
  await openMetrics()
  const writer=db??openDatabase(join(workspaceDirectory,'workspace.sqlite'))
  try{
    const {createTaskService}=await import('../../database/task-service.mjs')
    const service=createTaskService(writer)
    const stats=(open,done)=>waitFor(()=>evaluate(`[...document.querySelectorAll('.stat-card strong')].slice(0,2).map(n=>n.textContent).join(',')==='${open},${done}'`),'live totals '+open+'/'+done)
    await stats(10,1)
    const id='live-message'
    writer.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,?,?,?,?,?)')
      .run(id,'dingtalk','demo',id,Date.now(),'消息回链验证','ready')
    const add=itemKey=>service.create({title:'联动任务'+itemKey,projectId:'metric-check',source:{kind:'dingtalk',scope:'demo',id,itemKey}})
    let current=add('甲')
    add('乙')
    await stats(12,1)
    for(const [action,open,done] of [['complete',11,2],['reopen',12,1],['close',11,1],['reopen',12,1],['delete',11,1],['restore',12,1]]){
      current=service.transition(current.id,action,{expectedRevision:current.revision})
      await stats(open,done)
    }
    await evaluate("location.hash='#/messages?group=task&id=live-message';true")
    await waitText('.source-tasks','联动任务乙')
    await checkInlineSource()
    await waitText('.meeting-scope','返回消息收件箱')
    await checkTaskContext(evaluate,'消息关联任务')
    await waitFor(()=>evaluate("document.querySelectorAll('.legacy-task-row').length===2"),'both message tasks')
    await click('.from-meeting .legacy-task-open')
    await waitText('.task-message','钉钉')
    await click('.task-message')
    await waitText('.message-original','消息回链验证')
    await fill('.inbox-search-box input','联动任务乙')
    await click('.inbox-search-box button')
    await waitText('.inbox-search-status','已找到 1 条')
    await waitText('.inbox-row-copy strong','联动任务乙')
    await waitText('.message-original','消息回链验证')
    await waitText('.source-tasks','联动任务甲')
    await evaluate("location.hash='#/tasks?q='+encodeURIComponent('联动任务');true")
    await waitFor(async()=>await visible()===2,'source tasks before deletion')
    await click('.legacy-task-more button')
    await click('.task-action-menu .delete-task')
    await textClick('取消','.ui-confirm button')
    assert.equal(await visible(),2)
    await click('.legacy-task-open')
    await waitText('.task-message','钉钉')
    assert(await evaluate("document.querySelector('.task-message').offsetWidth<document.querySelector('.task-editor').clientWidth"))
    await fill('.task-editor input[required]','尚未保存的标题')
    await click('.editor-delete')
    await waitText('.ui-confirm','未保存的修改')
    await textClick('取消','.ui-confirm button')
    assert.equal(await evaluate("document.querySelector('.task-editor input[required]').value"),'尚未保存的标题')
    await click('.editor-delete')
    await textClick('删除任务','.ui-confirm button')
    await waitFor(()=>evaluate("!document.querySelector('.task-editor')"),'closed after deletion')
    assert.equal(writer.prepare('SELECT body FROM messages WHERE id=?').get(id).body,'消息回链验证')
    await waitFor(async()=>await visible()===1,'one task deleted')
    await click('.show-deleted')
    await waitText('.deleted-list','联动任务')
    await click('.deleted-list article button')
    await waitFor(async()=>await visible()===2,'restored original task')
    await textClick('批量处理','.task-list-title button')
    await checkControls(evaluate,'.batch','.picker-trigger,.ui-button',4)
    for(const action of ['修改截止日期','添加标签']){
      await click('.batch .picker-trigger')
      await textClick(action,'[role=option]')
      await checkControls(evaluate,'.batch','.picker-trigger,input:not([type=checkbox]),.ui-button',4)
    }
    await click('.batch input[type=checkbox]')
    await click('.batch .picker-trigger')
    await textClick('删除任务','[role=option]')
    await textClick('删除所选','.batch button')
    await waitText('.ui-confirm','2 项任务')
    await textClick('删除任务','.ui-confirm button')
    await waitFor(async()=>await visible()===0,'both removed')
    await click('.show-deleted')
    await waitText('.deleted-list','联动任务甲')
    await waitText('.deleted-list','联动任务乙')
    await checkDeletedToolbar({resize,evaluate,click,waitFor})
    await checkListNavigation({command,evaluate,resize,click,fill,textClick,waitText,waitFor,day})
    const addPending=writer.prepare("INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,'weixin','demo',?,?,?,'review')")
    addPending.run('next-ui','next-ui',Date.now()-1000,'弹窗验证下一条')
    addPending.run('save-ui','save-ui',Date.now(),'弹窗验证第一条')
    await evaluate("location.hash='#/messages?group=pending&id=save-ui';true")
    await waitText('.inbox-detail','弹窗验证第一条')
    await checkIntakeSelection({evaluate,waitFor,waitText,click})
    const beforeSave=await inboxPosition()
    await textClick('转成任务')
    await waitText('dialog:modal .task-editor','确认任务')
    await textClick('创建任务','.task-editor button')
    await waitText('.inbox-detail','弹窗验证下一条')
    assert.equal(await evaluate("!!document.querySelector('.task-editor')"),false)
    assert.equal(await inboxPosition(),beforeSave)
  }finally{if(!db)writer.close()}
  if(formal&&!tryout&&!acceptance){
    await command('Page.navigate',{url:address+'/#niuma-open='+desktop.issueDesktopLaunch()})
    await waitFor(()=>evaluate("!!document.querySelector('.classic-profile')"),'profile')
    await click('.classic-profile')
    await waitText('dialog[open] h1','个人设置')
    await click('#classic-setting-backup')
    await waitText('.cloud-panel','未开启')
    await click('.cloud-panel .switch')
    await waitText('.cloud-panel','等待另一台 Mac')
    assert.equal(await evaluate("!!document.querySelector('.cloud-panel input')"),false)
    await click('.cloud-panel .switch')
    await waitText('.cloud-panel','已暂停')
    await click('.cloud-panel .switch')
    await waitText('.cloud-panel','等待另一台 Mac')
    // Simulate an expired tab, then a fresh desktop launch in the same browser profile.
    await command('Network.deleteCookies',{name:'niuma_desktop_local',url:address+'/api/workspace'})
    await command('Page.navigate',{url:address+'/?wake-test'})
    await waitText('.auth-card','从菜单栏选择「打开工作台」')
    assert.equal(await evaluate(`fetch('/api/desktop-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:'${desktop.issueDesktopLaunch()}'})}).then(r=>r.status)`),200)
    await evaluate("window.dispatchEvent(new Event('focus'))")
    await waitFor(()=>evaluate("!!document.querySelector('.classic-side')"),'resume authenticated desktop tab')
    await click('[data-nav=home]')
    await waitText('.home h2','今日重点')
    await click('.home .assistant .source-toggle')
    await waitText('.assistant','条记录')
    await textClick('新建任务','.assistant button')
    await fill('.assistant .editor input[aria-label="待确认内容"]','隔离助理核验任务')
    await textClick('确认保存','.assistant .editor button')
    await textClick('确认','.ui-confirm button')
    await waitText('.assistant .timeline','隔离助理核验任务')
    await fill('.assistant input[type=search]','隔离助理核验任务')
    await textClick('检索','.assistant button')
    await waitText('.assistant','1 条记录')
    await textClick('写进展','.assistant button')
    await fill('.assistant .editor input[aria-label="待确认内容"]','已检查配置')
    await textClick('确认保存','.assistant .editor button')
    await textClick('确认','.ui-confirm button')
    await waitText('.assistant .timeline','已检查配置')
    const number=await evaluate("document.querySelector('.assistant .timeline a').textContent.match(/#[0-9]+/)[0]")
    await textClick('重置范围','.assistant .source-summary button')
    await checkDirectQuestions({evaluate,command,waitFor,fill,textClick,click,waitText},number+' 进展怎么样？')
  }
  console.log((tryout?'Tryout Router':acceptance?'Acceptance Router':formal?'Formal Router':'Preview Router')+' workbench: filters, reports, task extras, attachments/history, notification plans, isolated channel controls, offline model settings and responsive layout passed.')
  }
}finally{
  employeeFixture?.close()
  socket?.close()
  if(child.exitCode===null&&child.signalCode===null){child.kill();await Promise.race([once(child,'exit').catch(()=>{}),sleep(2000)])}
  if(desktop)await desktop.close()
  else{server.closeEventStreams();server.closeAllConnections();await new Promise(r=>server.close(r));db.close()}
  await rm(root,{recursive:true,force:true})
}
