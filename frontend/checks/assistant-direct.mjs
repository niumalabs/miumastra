import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {createServer} from 'node:http'

// Only used in the disposable formal browser workspace. Never depend on a
// developer's model configuration, credentials or a live model response.
export async function checkDirectQuestions({evaluate,command,waitFor,fill,textClick,click,waitText},
  question,inspect=async()=>{}){
  const requests=[]
  const model=createServer(async(req,res)=>{
    let raw=''
    for await(const part of req)raw+=part
    const input=JSON.parse(JSON.parse(raw).messages.at(-1).content)
    requests.push(input)
    if(input.question==='暂停测试')return
    const quote=input.sources[0].text
    const content=JSON.stringify([{ref:'1',evidence:quote.slice(0,36),text:'模拟结果，已找到这条工作记录。'}])
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content}}]}))
  })
  model.listen(0,'127.0.0.1')
  await once(model,'listening')
  const field='.home .assistant .question',review='.assistant-review[open]'
  const draft=()=>evaluate("document.querySelector('.assistant .question').value")
  const enter=async()=>{
    await evaluate("document.querySelector('.assistant .question').focus({preventScroll:true})")
    for(const type of ['keyDown','keyUp'])
      await command('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
  }
  try{
    const route={providerId:'isolated',model:'fixture-only'}
    const config={providers:[{id:route.providerId,name:'本机模拟模型',format:'openai',
      baseUrl:'http://127.0.0.1:'+model.address().port+'/v1',apiKey:'',noKey:true,models:[route.model]}],
      defaultRoute:route,routes:{}}
    const save=await evaluate("fetch('/api/settings/ai-models',{method:'POST',headers:{'Content-Type':'application/json'},body:"+
      JSON.stringify(JSON.stringify(config))+"}).then(async r=>[r.status,(await r.json()).error])")
    assert.equal(save[0],200,JSON.stringify(save))
    assert(await evaluate("document.querySelector('.home .question')?.offsetWidth>0&&!document.querySelector('.home .assistant .sources')"))
    await fill(field,'zqxnoresults000 的最新信息？')
    await enter()
    await waitText('.assistant [role=alert]','没有找到相关资料')
    assert.equal(await draft(),'zqxnoresults000 的最新信息？')
    await fill(field,question)
    await evaluate("document.querySelector('.assistant .question').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))")
    assert(await evaluate("!document.querySelector('.assistant-review,.assistant [role=status],.assistant [role=alert],.assistant .question:disabled')"))
    await inspect('question')
    await enter()
    await waitText(review,'127.0.0.1')
    await textClick('取消',review+' button')
    assert.equal(await draft(),question)
    await click('.assistant .ask-submit')
    await waitText(review,'127.0.0.1')
    assert.equal(requests.length,0)
    const texts=await evaluate("Array.from(document.querySelectorAll('.assistant-review .candidate p'),e=>e.textContent)")
    assert(texts.length>=2&&texts.length<=16,'review should include linked evidence')
    await textClick('取消全选',review+' button')
    assert(await evaluate("document.querySelector('.assistant-review .form-footer button:last-child').disabled"))
    const idx=texts.findIndex(text=>text.startsWith('任务'))
    assert(idx>=0)
    await evaluate("document.querySelectorAll('.assistant-review .candidate input')["+idx+"].click()")
    await inspect('review')
    await textClick('确认提问',review+' button')
    await waitText('.assistant .answers','模拟结果')
    assert.equal(requests.length,1)
    assert.equal(requests[0].question,question)
    assert.equal(requests[0].previous,'')
    assert.deepEqual(requests[0].sources,[{ref:'1',text:texts[idx]}])
    assert.equal(await draft(),'')
    await inspect('answer')
    await fill(field,'还有什么需要跟进？')
    await enter()
    await waitText(review,'上轮问答')
    await textClick('确认提问',review+' button')
    await waitText('.assistant .answers','还有什么需要跟进？')
    assert.equal(requests.length,2)
    assert(requests[1].previous.includes(question))
    assert.deepEqual(requests[1].sources,requests[0].sources)
    await fill(field,'暂停测试')
    await click('.assistant .ask-submit')
    await waitText(review,'127.0.0.1')
    await textClick('确认提问',review+' button')
    await waitFor(()=>requests.length===3,'local model received query')
    await textClick('停止','.assistant .ask-row button')
    assert.equal(await draft(),'暂停测试')
    await textClick('新问题','.assistant .answers button')
    assert.equal(await draft(),'')
    assert(await evaluate("!document.querySelector('.assistant .answers,.assistant .sources')"))
    await fill(field,question)
    await enter()
    await waitText(review,'127.0.0.1')
    assert(!await evaluate("document.querySelector('.assistant-review').textContent.includes('上轮问答')"))
    await textClick('确认提问',review+' button')
    await waitText('.assistant .answers','模拟结果')
    assert.equal(requests[3].sources.length,texts.length)
    await fill(field,'只看这条任务')
    await enter()
    await waitText(review,'上轮问答')
    await textClick('取消全选',review+' button')
    await evaluate("document.querySelectorAll('.assistant-review .candidate input')["+idx+"].click()")
    await waitText(review,'本次不发送上轮问答')
    await textClick('确认提问',review+' button')
    await waitText('.assistant .answers','只看这条任务')
    assert.equal(requests.length,5)
    assert.equal(requests[4].previous,'')
    assert.deepEqual(requests[4].sources,requests[0].sources)
    await click('.assistant .answers a')
    await waitFor(()=>evaluate("document.querySelector('.task-editor input[required]')?.value"),'citation opens task')
    assert(texts[idx].includes(await evaluate("document.querySelector('.task-editor input[required]').value")))
    await textClick('取消','.task-editor button')
    await click('[data-nav=home]')
    await waitText('.home h2','今日重点')
  }finally{
    model.closeAllConnections()
    await new Promise(resolve=>model.close(resolve))
  }
}
