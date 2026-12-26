import assert from 'node:assert/strict'

// Compare the visible control edges, not the enclosing labels. Controls can
// wrap onto another line, but a half-line shift (e.g. label vs input) fails.
function measure(group,boxes){
  return [...document.querySelectorAll(group)].filter(el=>el.offsetWidth).map(el=>{
    const rect=el.getBoundingClientRect()
    const visible=[...el.querySelectorAll(boxes)].map(box=>{
      const {left,right,top,bottom,width,height}=box.getBoundingClientRect()
      if(!width||!height)return null
      return {name:(box.getAttribute('aria-label')||box.className||box.tagName).slice(0,60),
        x:left-rect.left,right:right-rect.left,y:top-rect.top,bottom:bottom-rect.top,height}
    }).filter(Boolean)
    return {width:rect.width,overflow:el.scrollWidth-el.clientWidth,visible}
  })
}
export async function checkControls(evaluate,group,boxes,count,oneLine=false){
  const lines=await evaluate('('+measure.toString()+')('+JSON.stringify(group)+','+JSON.stringify(boxes)+')')
  assert(lines.length,group+' should be visible')
  for(const {width,overflow,visible} of lines){
    const context=group+' ('+Math.round(width)+'px) '+JSON.stringify(visible)
    assert(visible.length>=count&&overflow<=1,context)
    for(const [i,a] of visible.entries()){
      assert(a.x>=-1&&a.right<=width+1,context)
      for(const b of visible.slice(i+1)){
        if(!oneLine&&Math.min(a.bottom,b.bottom)<=Math.max(a.y,b.y)+1)continue
        assert(Math.abs(a.height-b.height)<=1&&Math.abs(a.y-b.y)<=1&&Math.abs(a.bottom-b.bottom)<=1,context)
        assert(a.right<=b.x+1||b.right<=a.x+1,context)
      }
    }
  }
}
export async function checkAssistantControls(evaluate,width,scoped=false){
  await evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
  const desktop=width>=1080
  await checkControls(evaluate,'.assistant .ask-row','.question,.picker-trigger,.ui-button',4,desktop)
  await checkControls(evaluate,'.assistant .source-tools','input[type=search],.picker-trigger,.ui-button',scoped?4:5,desktop)
  assert(await evaluate("document.querySelector('.assistant').scrollWidth<=document.querySelector('.assistant').clientWidth+1"),'assistant overflow at '+width)
}
export async function checkRouteControls(evaluate,route){
  switch(route){
    case 'calendar':
      return checkControls(evaluate,'.planner-controls','.period-navigation,.planner-tabs,.picker-trigger',2)
    case 'board':
      return checkControls(evaluate,'.board-column .board-quick','input,button',2,true)
    case 'ideas':
      return checkControls(evaluate,'.idea-quick','input,button',2)
    case 'meetings':
      return checkControls(evaluate,'.hearing-search','input,.picker-trigger,button[type=submit]',3)
    case 'today':case 'tasks':case 'inbox':case 'upcoming':
      await checkControls(evaluate,'.legacy-task-filters','input,.picker-trigger',3)
      return checkControls(evaluate,'.legacy-task-toolbar','.task-list-title .ui-button,input[type=search],.picker-trigger',3)
  }
}
