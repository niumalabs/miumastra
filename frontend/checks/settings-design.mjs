import assert from 'node:assert/strict'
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
      for(const el of document.querySelectorAll('dialog.is-settings,.classic-settings,.settings-top,.settings-pane,.settings-footer,.model-card,.notice-card,.connection-card,.backup-block,.updater,.services,.settings-row,.routing-options,.routes,.agent-activity,.agent-summary,.agent-settings li,.temp-permissions,.scope-summary,.praxis-head,.praxis-tools')){
        if(el.scrollWidth>el.clientWidth+1)issues.push(el.className+' 溢出 '+(el.scrollWidth-el.clientWidth))
      }
      for(const el of pane.querySelectorAll('button,summary,input:not([type=hidden]),textarea')){
        if(!el.offsetWidth)continue
        const r=box(el)
        if(r.right>box(pane).right+1||r.left<box(pane).left-1)issues.push(el.className+' 控件在区域外')
        if(el.matches('button[role=switch],.notice-toggle input,.settings-switch')&&(r.width!==36||r.height!==21))issues.push(el.className+' 开关尺寸')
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
  assert.equal(await evaluate("document.querySelectorAll('.settings-nav [role=tab]').length"),11)
  await fill('.find input','模型接口')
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
  await fill(base,'https://new.example.com/v1')
  assert.ok(await evaluate("!document.querySelector('.saved-key')&&document.querySelector('#provider-key').placeholder.includes('重新填写')"))
  await textClick('取消修改','#settings-actions button')
  await click('.key-toggle input')
  await waitText('.provider','保存时会清除')
  await textClick('取消修改','#settings-actions button')
  await textClick('新增接口','dialog[open] button')
  await fill(provider,'接口'.repeat(30))
  await resize(320,600)
  await bounds('长接口名')
  await textClick('取消修改','#settings-actions button')
  await evaluate("document.querySelector('#classic-setting-ai').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));true")
  await waitText('.model-settings','默认模型')
  const sections={home:'.schedules',workspace:'.workspace-name',connections:'.connection-card',notify:'.plan-row',reports:'.plan-row',ai:'.saved-key',routes:'.feature',automation:'.auth-list',backup:'.library .actions',agents:'#temporary-agent',about:'.updater'}
  for(const [name,selector] of Object.entries(sections)){
    await select(name)
    await waitFor(()=>evaluate('!!document.querySelector('+JSON.stringify(selector)+')'),name+' 界面加载')
    for(const width of [1280,980,780,670,640,390,320]){
      await resize(width)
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
  await checkAgentSettings({command,click,evaluate,waitFor,waitText,textClick,resize,capture,fill,bounds})
  await select('workspace')
  await click('#classic-preferences-form input[type=checkbox]')
  assert.ok(await evaluate("document.querySelector('.settings-footer')?.offsetHeight>0"))
  await textClick('取消','#settings-actions button')
  await click('dialog.is-settings button[aria-label="关闭"]')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'关闭个人设置')
  assert.deepEqual(problems,[])
  console.log('11 个设置页面、8 种窗口尺寸、键盘导航、模型密钥状态与未保存修改保护通过')
}
