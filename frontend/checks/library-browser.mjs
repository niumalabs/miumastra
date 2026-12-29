import assert from 'node:assert/strict'
import {join,dirname,basename} from 'node:path'
import {mkdir,writeFile,rename,unlink} from 'node:fs/promises'
import {createICloudLibrary} from '../../database/icloud-library.mjs'
import {createWorkbenchModelSettings} from '../../database/workbench-model-settings.mjs'
import {createCloudWorkspace} from '../../database/cloud-workspace.mjs'
import {openDatabase} from '../../database/sqlite.mjs'
import {createTaskService} from '../../database/task-service.mjs'

export async function checkLibrary({root,command,click,waitText,waitFor,textClick,fill,evaluate,formal}){
  assert.ok(formal)
  const drive=join(root,'Library/Mobile Documents/com~apple~CloudDocs')
  const local=join(root,'old-mac'),shots=process.env.NIUMA_LIBRARY_SHOTS
  await mkdir(drive,{recursive:true})
  await mkdir(join(local,'blobs'),{recursive:true})
  if(shots)await mkdir(shots,{recursive:true})
  let file,placeholder
  const db=openDatabase(':memory:')
  try{
    createTaskService(db).create({title:'换机演示'})
    const source=createICloudLibrary({db,local,drive,verify:()=>true})
    source.command({action:'save'})
    createTaskService(db).create({title:'第二条'})
    const {last}=source.command({action:'save'})
    file=join(drive,'牛马罗盘','资料库',last.name)
    placeholder=join(dirname(file),'.'+basename(file)+'.icloud')
    await rename(file,file+'.waiting')
    await writeFile(placeholder,'synthetic')
  }finally{db.close()}
  async function view(width,stage){
    await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false})
    await evaluate('new Promise(resolve=>setTimeout(()=>resolve(true),180))')
    assert.ok(await evaluate(`['.settings-pane','.library','.cloud-panel','.backup-advanced'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1})`),'资料库横向布局 '+stage+' '+width)
    assert.ok(await evaluate(`['.library header','.cloud-panel header'].every(s=>{
      const header=document.querySelector(s)
      return [...header.children].filter(e=>e.offsetWidth).every(e=>Math.abs(e.getBoundingClientRect().top+e.offsetHeight/2-header.getBoundingClientRect().top-header.offsetHeight/2)<2)
    })`),'状态和开关对齐 '+stage+' '+width)
    if(shots){
      const {data}=await command('Page.captureScreenshot',{format:'png'})
      await writeFile(join(shots,stage+'-'+width+'.png'),Buffer.from(data,'base64'))
    }
  }
  const act=label=>textClick(label,'.library button')
  await click('.classic-profile')
  await waitText('dialog[open] h1','个人设置')
  await click('#classic-setting-backup')
  await waitText('.cloud-panel','未开启')
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.sync-state')).color===getComputedStyle(document.querySelector('.cloud-panel p')).color"),'未开启应为中性色')
  assert.ok(await evaluate("!document.querySelector('.cloud-trial,#classic-setting-cloud,.backup-advanced[open]')"))
  await waitText('.library','历史备份')
  await waitText('.library','最近备份')
  await act('校验与恢复')
  await waitText('.library','完成后自动校验')
  assert.ok(await evaluate("!document.querySelector('.library').innerText.includes('确认恢复')"))
  await act('返回')
  await waitText('.library','待下载')
  await act('校验与恢复')
  await waitText('.library','完成后自动校验')
  await rename(file+'.waiting',file)
  await unlink(placeholder)
  await waitText('.library','确认恢复')
  await waitText('.library','其他 Mac')
  for(const w of [320,390,1366])await view(w,'restore')
  assert.equal(await evaluate("document.querySelector('.library dd').textContent"),'2')
  await click('.library .picker-trigger')
  await click('.picker-panel [role=option]:last-child')
  await waitText('.library','确认恢复')
  assert.equal(await evaluate("document.querySelector('.library dd').textContent"),'1')
  await act('确认恢复')
  await waitText('.library','已恢复 1 条任务')
  await act('立即备份')
  await waitText('.library','备份已写入并通过校验')
  assert.ok(await evaluate("!document.querySelector('.library input')&&!document.querySelector('.library').innerText.includes('恢复码')"))
  for(const state of ['true','false']){
    await click('.library .switch')
    await waitFor(()=>evaluate("document.querySelector('.library .switch').getAttribute('aria-checked')==='"+state+"'"),'自动保存 '+state)
  }
  for(const w of [1366,390,320])await view(w,'saved')
  await act('校验与恢复')
  await waitText('.library','已有数据')
  await waitText('.library','本机 · 手动')
  assert.ok(await evaluate("!document.querySelector('.library').innerText.includes('确认恢复')"))
  await act('返回')
  await waitText('.library','立即备份')
  await click('.cloud-panel .switch')
  await waitText('.cloud-panel','等待另一台 Mac')
  const other=openDatabase(join(local,'workspace.sqlite'))
  try{
    const peer=createCloudWorkspace({db:other,local,drive,models:createWorkbenchModelSettings(local),deviceName:'Mac mini',verify:()=>true})
    const {space}=peer.command({action:'inspect'})
    const joinRequest=peer.command({action:'enable',group:space.group})
    await textClick('立即同步','.cloud-panel button')
    await waitText('.cloud-panel',joinRequest.fingerprint)
    await view(390,'request')
    await textClick('同意接入','.cloud-panel button')
    await waitText('.cloud-panel','已同意接入')
    peer.cycle()
    assert.equal(peer.status().error,'')
    await textClick('立即同步','.cloud-panel button')
    await waitText('.cloud-panel','自动切换主设备')
    await waitText('.cloud-panel','Mac mini')
    await click('.cloud-panel .model-sync .switch')
    await waitText('.cloud-panel','等待另一台 Mac 接收配置')
    peer.cycle()
    assert.equal(peer.status().modelState,'synced')
    await textClick('立即同步','.cloud-panel button')
    await waitText('.cloud-panel','两端模型配置一致')
    await waitText('.cloud-panel','已请求更新')
    for(const w of [320,390,1366])await view(w,'devices')
    await click('.cloud-panel .request .switch')
    await waitText('.cloud-panel','仅首选 Mac')
    peer.cycle()
    assert.equal(peer.status().allowTakeover,false)
  }finally{other.close()}
  console.log('资料库验证通过，含换机恢复、保存、开关、非空保护和窄屏布局')
}
