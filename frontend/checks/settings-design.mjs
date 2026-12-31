import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {checkAgentSettings} from './agent-settings.mjs'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

// Run only against the temporary desktop service created by router-workbench-browser.
export async function checkSettings({command,click,waitText,waitFor,textClick,fill,evaluate,formal}){
  assert.ok(formal)
  const shots=process.env.NIUMA_SETTINGS_SHOTS
  if(shots)await mkdir(shots,{recursive:true})
  const select=async name=>{
    await click('#classic-setting-'+name)
    await waitFor(()=>evaluate("document.querySelector('.settings-pane')?.dataset.area==='"+name+"'"),'选择 '+name)
  }
  const resize=async(width,height=820)=>{
    await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
  }
  const capture=async name=>{
    if(!shots)return
    await evaluate("new Promise(resolve=>setTimeout(()=>resolve(true),210))")
    const {data}=await command('Page.captureScreenshot',{format:'png'})
    await writeFile(join(shots,name+'.png'),Buffer.from(data,'base64'))
  }
  const problems=[]
  async function bounds(label){
    const errors=await evaluate(`(()=>{
      const find=s=>document.querySelector(s),box=el=>el.getBoundingClientRect()
      const nav=find('.settings-nav'),pane=find('.settings-pane'),selected=nav.querySelector('[aria-selected=true]')
      const issues=[]
      if(!selected||nav.querySelectorAll('[aria-selected=true]').length!==1)issues.push('选择状态')
      else if(box(selected).left<box(nav).left-1||box(selected).right>box(nav).right+1||
        box(selected).top<box(nav).top-1||box(selected).bottom>box(nav).bottom+1)issues.push('导航可见范围')
      if(nav.getAttribute('aria-orientation')==='horizontal'){
        for(const el of nav.querySelectorAll('[role=tab]')){
          const r=box(el)
          if(r.right>box(nav).left+9&&r.left<box(nav).right-9&&
            (el.scrollWidth>el.clientWidth+1||r.left<box(nav).left-1||r.right>box(nav).right+1))issues.push('分类文字不完整 '+el.textContent)
        }
      }
      for(const el of document.querySelectorAll('dialog.is-settings,.classic-settings,.settings-top,.settings-pane,.settings-footer,.model-card,.connection-test,.notice-card,.connection-card,.backup-block,.updater,.services,.settings-row,.routing-options,.routes,.roster,.employees,.config,.agent-activity,.agent-summary,.agent-settings li,.temp-permissions,.scope-summary,.praxis-head,.praxis-tools')){
        if(el.scrollWidth>el.clientWidth+1)issues.push(el.className+' 溢出 '+(el.scrollWidth-el.clientWidth))
      }
      for(const el of pane.querySelectorAll('button,summary,input:not([type=hidden]),textarea')){
        if(!el.offsetWidth)continue
        const r=box(el)
        if(r.right>box(pane).right+1||r.left<box(pane).left-1)issues.push(el.className+' 控件在区域外')
        if(el.matches('button[role=switch],.notice-toggle input,.settings-switch')&&(r.width!==36||r.height!==21))issues.push(el.className+' 开关尺寸')
      }
      for(const hint of pane.querySelectorAll('.roster details[open] .handoff')){
        const left=hint.previousElementSibling,trigger=box(left.querySelector('.picker-trigger'))
        const title=hint.firstElementChild,explanation=box(hint.querySelector('p'))
        if(Math.abs(trigger.left-explanation.left)<1){
          if(title.offsetWidth||explanation.top<trigger.bottom)issues.push('窄屏渠道说明错位')
        }else if(Math.abs(box(left.firstElementChild).top-box(title).top)>1||
                 Math.abs(trigger.top-explanation.top)>1||explanation.height<trigger.height)issues.push('渠道与执行方式未对齐')
      }
      if(box(find('dialog.is-settings')).bottom>innerHeight+1||box(find('.classic-settings')).bottom>innerHeight+1)issues.push('窗口被裁切')
      const f=find('.settings-footer')
      if(f?.offsetHeight&&box(f).bottom>innerHeight+1)issues.push('保存栏被裁切')
      return issues
    })()`)
    if(errors.length)problems.push([label,errors])
  }
  await resize(1280)
  await click('.classic-profile')
  await waitText('dialog[open] h1','个人设置')
  assert.equal(await evaluate("document.querySelectorAll('.settings-nav [role=tab]').length"),12)
  await fill('.find input','测试连接')
  await waitFor(()=>evaluate("document.querySelectorAll('.settings-nav button').length===1"))
  await evaluate("document.querySelector('.find input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));true")
  await waitText('.model-settings','尚未配置模型接口')
  await capture('empty')
  await textClick('新增接口','dialog[open] button')
  const provider='.model-settings input[placeholder="例如：硅基流动"]'
  const base='.model-settings input[placeholder="https://example.com/v1"]'
  await fill(provider,'DeepSeek')
  await fill(base,'https://example.com/v1')
  await fill('.model-settings input[type=password]','synthetic-credential')
  await fill('.model-settings textarea','deepseek-chat\ndeepseek-reasoner')
  await waitText('.provider-head','2 个模型')
  assert.ok(await evaluate("document.querySelector('.settings-top button').disabled&&document.querySelector('#classic-setting-about').disabled"))
  const requests=[]
  const server=createServer(async(req,res)=>{
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    const body=JSON.parse(Buffer.concat(chunks).toString())
    requests.push({url:req.url,key:req.headers.authorization,model:body.model,content:body.messages.at(-1).content})
    if(body.model==='slow-model')await new Promise(resolve=>setTimeout(resolve,700))
    if(body.model==='fail-model')return res.writeHead(401,{'content-type':'application/json'}).end('{}')
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({choices:[{message:{content:'OK'}}]}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    const endpoint='http://127.0.0.1:'+server.address().port+'/v1'
    await fill(base,endpoint)
    await click('.connection-test .picker-trigger')
    await textClick('deepseek-reasoner','.picker-panel [role=option]')
    const hintColor=await evaluate("getComputedStyle(document.querySelector('.connection-test .response.idle')).color")
    await click('.connection-test .test-button')
    await waitText('.connection-test .response.ok','连接成功')
    assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.connection-test .response.ok')).color"),hintColor)
    assert.deepEqual(requests,[{url:'/v1/chat/completions',key:'Bearer synthetic-credential',model:'deepseek-reasoner',content:'Reply OK.'}])
    assert.equal(await evaluate("fetch('/api/settings/ai-models').then(r=>r.json()).then(r=>r.providers.length)"),0)
    await capture('draft-multiple')
    await fill('.model-settings textarea','fail-model')
    await waitText('.connection-test .single','fail-model')
    assert.ok(await evaluate("!document.querySelector('.connection-test .ok,.connection-test .picker-trigger')"))
    await click('.connection-test .test-button')
    await waitText('.connection-test','重新测试')
    await waitText('.connection-test [role=alert]','检查 API Key')
    assert.ok(await evaluate(`(()=>{
      const el=document.querySelector('.connection-test .error'),tmp=document.createElement('i')
      tmp.style.color='var(--red)';el.append(tmp)
      const match=getComputedStyle(tmp).color===getComputedStyle(el).color;tmp.remove();return match
    })()`))
    await capture('draft-failed')
    await click('.key-toggle input')
    await fill('.model-settings textarea','single-model')
    await click('.connection-test .test-button')
    await waitText('.connection-test .response.ok','连接成功')
    assert.equal(requests.length,3)
    assert.equal(requests.at(-1).key,undefined)
    assert.equal(requests.at(-1).model,'single-model')
    for(const width of [1280,390,320]){
      await resize(width)
      await evaluate("document.querySelector('.connection-test').scrollIntoView({block:'center'});true")
      await bounds('测试单一模型 '+width)
      await capture('draft-single-'+width)
    }
    await resize(1280)
    await fill('.model-settings textarea','slow-model')
    await click('.connection-test .test-button')
    await waitText('.connection-test','正在连接')
    await waitFor(()=>requests.length===4,'试连已发出')
    await fill('.model-settings textarea','single-model')
    await new Promise(resolve=>setTimeout(resolve,800))
    assert.ok(await evaluate("document.querySelector('.connection-test .response.idle')!==null"))
    assert.equal(requests.length,4)
    await click('.key-toggle input')
    await fill(base,'https://example.com/v1')
    await fill('.model-settings textarea','deepseek-chat\ndeepseek-reasoner')
    assert.ok(await evaluate("!document.querySelector('.connection-test .ok')"))
  }finally{server.closeAllConnections();server.close()}
  await select('routes')
  await click('.default-model .picker-trigger')
  await textClick('DeepSeek · deepseek-chat','.picker-panel [role=option]')
  await click('.feature:last-child .picker-trigger')
  await textClick('DeepSeek · deepseek-reasoner','.picker-panel [role=option]')
  await capture('dirty')
  await textClick('保存模型设置','#settings-actions button')
  await waitText('.model-settings','未发送模型请求')
  await select('ai')
  await waitText('.provider','已保存')
  assert.ok(await evaluate("!document.querySelector('#provider-key').value&&!document.querySelector('.model-settings').textContent.includes('synthetic-credential')"))
  await fill(base,'http://172.16.0.8:8080/v1')
  await waitText('.address-hint','明文传输')
  assert.ok(await evaluate("!document.querySelector('.saved-key')&&!document.querySelector('#provider-key').value"))
  assert.ok(await evaluate("document.querySelector('.connection-test .test-button').disabled"))
  await capture('private-http')
  await fill(base,'https://new.example.com/v1')
  assert.ok(await evaluate("!document.querySelector('.saved-key')&&document.querySelector('#provider-key').placeholder.includes('重新填写')"))
  await textClick('取消修改','#settings-actions button')
  await click('.key-toggle input')
  await waitText('.provider','保存时会清除')
  await textClick('取消修改','#settings-actions button')
  await textClick('新增接口','dialog[open] button')
  await fill(provider,'接口'.repeat(30))
  await fill('.model-settings textarea','second-provider-model')
  await waitText('.connection-test .single','second-provider-model')
  assert.ok(await evaluate("!document.querySelector('.connection-test .picker-trigger')"))
  await click('.active-provider .picker-trigger')
  await textClick('DeepSeek','.picker-panel [role=option]')
  await waitText('.connection-test .picker-trigger','deepseek-chat')
  await click('.active-provider .picker-trigger')
  await textClick('接口'.repeat(30),'.picker-panel [role=option]')
  await waitText('.connection-test .single','second-provider-model')
  await resize(320,600)
  await bounds('长接口名')
  await textClick('取消修改','#settings-actions button')
  await evaluate("document.querySelector('#classic-setting-ai').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));true")
  await waitText('.model-settings','默认模型')
  const sections={home:'.schedules',workspace:'#classic-preferences-form .settings-row',connections:'.connection-card',notify:'.plan-row',reports:'.plan-row',ai:'.saved-key',routes:'.feature',employees:'.roster details',automation:'.auth-list',backup:'.library .actions',agents:'#temporary-agent',about:'.updater'}
  for(const [name,selector] of Object.entries(sections)){
    await select(name)
    if(name==='automation'){
      await waitText('.model-settings h2','后台授权')
      assert.ok(await evaluate("!document.querySelector('.connection-test')"))
    }
    if(name==='workspace')assert.equal(await evaluate("document.querySelector('#classic-preferences-form').textContent.includes('工作区名称')"),false)
    if(name==='employees'){
      assert.equal(await evaluate("document.querySelector('.employees').textContent.includes('默认执行模型')"),false)
      await waitText('.roster','售前助理')
      await click('.roster details:first-child summary')
      await click('.roster details[open] .picker-trigger')
      await textClick('罗盘内置模型','.picker-panel [role=option]')
      await waitText('.roster details[open]','岗位模型')
      await click('.roster details[open] .config>:nth-child(2) .picker-trigger')
      await textClick('DeepSeek · deepseek-chat · example.com','.picker-panel [role=option]')
      await waitText('.roster details:first-child .via','deepseek-chat')
      await select('agents')
      await select('employees')
      await click('.wx summary')
      await waitText('.wx .body','明天下午四点准备交流提纲')
      assert.equal(await evaluate("document.querySelector('.wx .periods input:checked').value"),'session')
      await click('.wx .periods input[value=persistent]')
      await waitText('.wx .policy','重启后自动恢复')
      for(const width of [1280,390,320]){
        await resize(width)
        await evaluate("document.querySelector('.wx').scrollIntoView({block:'center'});true")
        await capture('dispatch-'+width)
        await bounds('微信点名派工 '+width)
      }
      await resize(1280)
      await waitText('.roster details:first-child .via','deepseek-chat')
      await click('.roster details:first-child summary')
      await click('.wx summary')
      await click('.roster details:nth-child(2) summary')
      await click('.roster details:nth-child(2) .picker-trigger')
      await textClick('开物','.picker-panel [role=option]')
      await waitText('.roster details:nth-child(2) .handoff','由「开物」领取委派')
      assert.equal(await evaluate("document.querySelector('.roster details:nth-child(2) .saved').textContent"),'已保存')
      await click('.roster details:nth-child(3) summary')
      await waitText('.roster details:nth-child(3) .handoff','登记成果')
      assert.equal(await evaluate("document.querySelectorAll('.roster details[open] .picker-trigger').length"),4)
    }
    await waitFor(()=>evaluate('!!document.querySelector('+JSON.stringify(selector)+')'),name+' 界面加载')
    for(const width of [1280,980,780,670,640,390,320]){
      await resize(width)
      if(name==='employees'){
        await evaluate("document.querySelector('.roster details:nth-child(2)').scrollIntoView({block:'center'});true")
        if(width===390)assert.ok(await evaluate("!document.querySelector('.roster details[open] .via').offsetWidth&&document.querySelector('.roster details:not([open]) .via').offsetWidth>0"))
      }
      if(width===1280||width===390)await capture(name+'-'+width)
      await bounds(name+' '+width)
    }
    await resize(768,425)
    await bounds(name+' 横向窄窗')
    await resize(1280)
    if(name==='backup'){
      await click('.backup-advanced summary')
      await waitText('.backup-settings','选择备份文件')
      await evaluate("document.querySelector('.settings-pane').scrollTo(0,9999);true")
      await capture('local-backup')
      await bounds('本地备份')
    }
    if(name==='reports'){
      await click('.plan-row details summary')
      await resize(320)
      await bounds('报告模板')
    }
  }
  // Exercise device changes without pairing, authorizing or contacting a real account.
  await evaluate(`(()=>{
    const original=window.fetch
    const fixture=window.receiverFixture={role:'waiting',state:'unbound',begins:0,cancels:0}
    fixture.restore=()=>{window.fetch=original;delete window.receiverFixture}
    window.fetch=async(url,options)=>{
      const path=new URL(url,location.href).pathname
      if(path==='/api/settings/connections'){
        if(fixture.role==='offline')return Response.json({error:'offline'},{status:503})
        return Response.json({mode:'local',receiver:fixture.role,unavailable:[],
          wechat:{state:fixture.state,outbound:'unbound'},dingtalk:{dingtalk:'unconfigured'},hearing:{enabled:false}})
      }
      if(path.startsWith('/api/channels/')){
        if(path.endsWith('/begin')){
          fixture.begins++
          if(fixture.begins===1){
            fixture.role='peer'
            return Response.json({error:'请在主设备设置微信接收'},{status:409})
          }
          if(fixture.begins===2)return Response.json({error:'二维码获取失败，请重试。'},{status:502})
          return Response.json({id:'fixture',image:'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')})
        }
        if(path.endsWith('/poll'))return Response.json({status:'pin'})
        if(path.endsWith('/cancel')){fixture.cancels++;return Response.json({ok:true})}
        throw Error('Unexpected channel operation')
      }
      return original(url,options)
    }
    return true
  })()`)
  try{
    const change=role=>evaluate('window.receiverFixture.role='+JSON.stringify(role))
    const refresh=()=>textClick('刷新状态','.connection-settings button')
    const blocked=async()=>{
      assert.doesNotMatch(await evaluate("[...document.querySelectorAll('.connection-settings button')].map(b=>b.textContent).join()"),/扫码连接|重新获取二维码|取消扫码|继续接收|发送测试/)
      assert.equal(await evaluate("!!document.querySelector('.ui-confirm[open],.binding-panel,.binding-error')"),false)
    }
    const scan=async(label='扫码连接')=>{
      await textClick(label,'.connection-settings button')
      await waitText('.ui-confirm','其他工作台已停止接收')
    }
    const confirm=()=>textClick('确认','.ui-confirm button')
    await select('connections')
    await waitText('.receiver-state','正在等待主设备确认')
    await blocked()
    for(const width of [1280,390,320]){
      await resize(width)
      await bounds('等待主设备 '+width)
      if(width!==320)await capture('wechat-waiting-'+width)
    }
    await textClick('查看设备','.receiver-state button')
    await waitFor(()=>evaluate("document.querySelector('.settings-pane')?.dataset.area==='backup'"),'查看设备')
    await resize(1280)
    await select('connections')
    await waitText('.receiver-state','正在等待主设备确认')
    await change('local')
    await waitText('.receiver-state','本机负责自动接收')
    await change('peer')
    await textClick('扫码连接','.connection-settings button')
    await waitText('.receiver-state','另一台 Mac')
    await blocked()
    await change('local');await refresh();await scan()
    await change('paused');await confirm()
    await waitText('.receiver-state','同步已暂停')
    await blocked()
    assert.equal(await evaluate('window.receiverFixture.begins'),0)
    await change('local');await refresh();await scan();await confirm()
    await waitText('.receiver-state','另一台 Mac')
    await blocked()
    await change('local');await refresh();await scan();await confirm()
    await waitText('.binding-error [role=alert]','二维码获取失败')
    assert.doesNotMatch(await evaluate("document.querySelector('.connection-settings').textContent"),/取消扫码/)
    await resize(390);await bounds('扫码失败');await capture('wechat-retry-390')
    await scan('重新获取二维码');await confirm()
    await waitText('.binding-panel','微信验证码')
    await change('peer')
    await waitText('.receiver-state','另一台 Mac')
    await blocked()
    assert.equal(await evaluate('window.receiverFixture.cancels'),1)
    await evaluate("window.receiverFixture.state='paused'")
    await refresh()
    await waitText('.connection-card','无需断开连接')
    await blocked()
    await textClick('断开连接','.connection-card button')
    await waitText('.ui-confirm','再次连接需要扫码')
    await textClick('取消','.ui-confirm button')
    await textClick('配置机器人','.connection-card button')
    await waitText('.ding-form','保存配置')
    await textClick('取消','.ding-form button')
    await change('offline');await refresh()
    await waitText('.connection-settings [role=alert]','无法读取接入状态')
    await change('local');await refresh()
    await waitText('.connection-card','继续接收')
    await resize(1280)
    await select('about')
  }finally{await evaluate('window.receiverFixture.restore();true')}
  // A bound channel and a saved weekly plan, without a real WeChat connection.
  await evaluate(`(()=>{
    const original=window.fetch
    window.restoreNotifications=()=>{window.fetch=original;delete window.restoreNotifications}
    window.fetch=async(...args)=>{
      const response=await original(...args)
      if(!String(args[0]).endsWith('/api/settings/notifications'))return response
      const data=await response.json()
      data.reports.weekly=true
      data.livePush={enabled:true,bound:true,state:'live'}
      data.reportAuthorization={ready:true,enabled:false,signature:'synthetic',reports:[
        {kind:'weekly',time:data.reports.weeklyClock,weekday:data.reports.weeklyDay,destination:'本机接口 · 示例模型',host:'127.0.0.1:8080'}
      ]}
      return Response.json(data)
    }
    return true
  })()`)
  try{
    for(const [name,phrase] of [['notify','实时推送已开启'],['reports','待本人授权']]){
      await select(name)
      await waitText('.notice-settings .delivery',phrase)
      for(const width of [1280,760,390,320]){
        await resize(width)
        await bounds(name+' 已绑定 '+width)
        if(width===1280||width===390)await capture(name+'-bound-'+width)
      }
    }
  }finally{
    await evaluate('window.restoreNotifications();true')
    await resize(1280)
  }
  await checkAgentSettings({command,click,evaluate,waitFor,waitText,textClick,resize,capture,fill,bounds})
  await select('workspace')
  await click('#classic-preferences-form input[type=checkbox]')
  assert.ok(await evaluate("document.querySelector('.settings-footer')?.offsetHeight>0"))
  await textClick('取消','#settings-actions button')
  await click('dialog.is-settings button[aria-label="关闭"]')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'关闭个人设置')
  assert.deepEqual(problems,[])
  console.log('12 个设置页面、8 种窗口尺寸、键盘导航、保存前试连、多模型选择、错误重试、模型密钥状态与未保存修改保护通过')
}
