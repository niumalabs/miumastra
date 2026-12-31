import assert from 'node:assert/strict'

// Only the temporary desktop service is used. Never read a real grant or issue a credential.
export async function checkAgentSettings({command,click,evaluate,waitFor,waitText,textClick,resize,capture,fill,bounds}){
  const inspect=async (name,widths,focus='')=>{
    for(const width of widths){
      await resize(width)
      if(focus)await evaluate('document.querySelector('+JSON.stringify(focus)+').scrollIntoView({block:"center"});true')
      else await evaluate('document.querySelector(".settings-pane").scrollTop=0;true')
      await bounds(name+width)
      if(width===1280||width===390)await capture(name+width)
    }
  }
  await evaluate('('+function(){
    const original=window.fetch
    const at=Date.now(),agent='praxis-mac'
    const approved={command:'"isolated example/connector"',active:true,revision:'approved',expiresAt:null,
      sales:{projectId:'',materials:true,assignments:'submit',tasks:true,extended:true},write:true,reminders:true,reports:true,drafts:true}
    window.agentState='active'
    window.fetch=async(url,init)=>{
      if(new URL(url,location.origin).pathname!=='/api/settings/agents')return original(url,init)
      if(init.method==='POST')throw Error('Unexpected agent write')
      if(window.agentState==='error')return Response.json({error:'授权读取失败'},{status:503})
      const writes=[
        {at,agent,action:'create_task',number:51},
        {at:at-86400000,agent,action:'save_report_draft'},
        {at:at-86440000,agent:'project-helper',action:'submit_assignment'},
        {at:at-88640000,agent:'a'.repeat(40),action:'record_progress',number:123456}
      ]
      const states={active:approved,invalid:{invalid:true,revision:'bad'},expired:{...approved,active:false,expiresAt:at-5000,expired:true,revision:'expired'},empty:{active:false,command:'isolated'}}
      return Response.json({praxis:states[window.agentState],grants:[],writes:window.agentState==='empty'?[]:writes})
    }
  }.toString()+')();true')
  await fill('.find input','执行渠道')
  await waitFor(()=>evaluate("!!document.querySelector('#classic-setting-agents')"),'搜索执行渠道')
  await click('#classic-setting-agents')
  await waitText('.praxis-state','全局托管')
  await waitText('.agent-activity .client','开物')
  await waitText('.scope-summary','长期有效')
  await waitText('.agent-activity','新建任务')
  await inspect('agent-main-',[1280,980,780,670,640,390,320])
  await click('.agent-activity button')
  await waitText('.agent-activity','123456')
  await inspect('agent-history-',[390,320],'.agent-activity')
  await click('.agent-activity button')
  await click('.praxis-tools summary')
  await inspect('agent-connect-',[1280,320],'.praxis-tools')
  await click('.praxis-tools summary')
  await evaluate("document.querySelector('.routing-options>summary').focus();true")
  assert.ok(await evaluate("document.activeElement.matches('.routing-options>summary')"))
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'})
  await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  await waitFor(()=>evaluate("document.querySelector('.routing-options').open"),'键盘展开渠道')
  await click('.routes summary')
  await inspect('agent-routing-',[1280,390,320])
  await click('.routing-options>summary')
  await click('.temporary-toggle')
  await inspect('agent-temp-',[1280,390,320],'#temporary-agent')
  await fill('#temporary-agent input[placeholder]','temp-client')
  await click('#temporary-agent .temp-permissions label:nth-child(4) input')
  await click('#temporary-agent .temp-permissions label:nth-child(5) input')
  await click('#temporary-agent .temp-permissions label:nth-child(4) input')
  await click('#temporary-agent .temp-permissions label:nth-child(4) input')
  assert.ok(!await evaluate("document.querySelector('#temporary-agent .temp-permissions label:nth-child(5) input').checked"))
  await click('#temp-delegate')
  await waitText('#temporary-agent','同标识')
  assert.ok(!await evaluate("!!document.querySelector('.temp-permissions')"))
  await textClick('生成临时凭证','#temporary-agent button')
  await waitText('.ui-confirm','允许交回成果')
  assert.ok(!await evaluate("document.querySelector('.ui-confirm').innerText.includes('读取报告')"))
  await textClick('取消','.ui-confirm button')
  await click('.temporary-toggle')
  for(const [state,text] of [['expired','已到期'],['invalid','授权异常'],['empty','未授权'],['error','授权读取失败'],['active','全局托管']]){
    await evaluate('window.agentState='+JSON.stringify(state))
    await textClick('刷新授权','.agent-settings button')
    await waitText(state==='error'?'.agent-error':'.praxis-state',text)
    await inspect('agent-'+state+'-',[1280,320])
    if(state==='empty')await waitText('.agent-activity','暂无操作')
  }
  assert.ok(!await evaluate("!!document.querySelector('.agent-error')"))
  console.log('Agent 接入 · 授权范围、有效期、空状态、异常恢复、展开、长标识与键盘通过')
}
