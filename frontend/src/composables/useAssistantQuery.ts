import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { assistant, type Answer, type Result, type Source } from '../api/assistant'
import { ApiError } from '../api/transport'
import { useWorkspace } from '../stores/workspace'
import { parseDay, shiftDay } from './dates'

type Review = {
  target:string; destination:string; question:string; sources:Source[]; total:number
}
export function useAssistantQuery(scope:{projectId?:string;meetingId?:string}){
  const store=useWorkspace()
  const mode=ref('问答'),question=ref(''),q=ref(''),kind=ref(''),project=ref(scope.projectId||''),range=ref('')
  const result=shallowRef<Result>(),selected=ref<number[]>([]),page=ref(1),isOpen=ref(false)
  const review=shallowRef<Review>(),answers=shallowRef<Answer[]>([]),lastQuestion=ref('')
  const error=ref(''),needsModel=ref(false),reading=ref(false),pending=ref(false)
  const busy=computed(()=>pending.value||reading.value||!!review.value)
  const sources=computed(()=>result.value?.items.filter((_,i)=>selected.value.includes(i))??[])
  const previous=computed(()=>answers.value.length?
    (lastQuestion.value+'\n'+answers.value.map(a=>a.text).join('\n')).slice(0,2400):'')
  const filtered=computed(()=>!!(q.value.trim()||range.value||kind.value||project.value!== (scope.projectId||'')))
  const dates=computed(()=>{
    const today=store.minute.slice(0,10)
    if(!range.value)return {}
    const monday=shiftDay(today,-((parseDay(today).getUTCDay()+6)%7))
    return {from:range.value==='今天'?today:range.value==='本周'?monday:range.value==='上周'?shiftDay(monday,-7):shiftDay(today,-29),
      until:range.value==='上周'?shiftDay(monday,-1):today}
  })
  let filter:Record<string,unknown>={}
  const matched=ref('')
  let controller:AbortController|undefined
  function stop(){
    controller?.abort()
    review.value=undefined
    pending.value=reading.value=false
  }
  onBeforeUnmount(stop)
  function resetConversation(){answers.value=[];lastQuestion.value=''}
  function clear(){
    stop()
    resetConversation()
    error.value='';needsModel.value=false
    selected.value=[];result.value=undefined;page.value=1;matched.value=''
  }
  function reset(){
    resetSources()
    question.value=''
    mode.value='问答'
  }
  function showError(e:unknown){error.value=e instanceof Error?e.message:'暂时无法完成，请重试'}
  // Manual filtering and automatic retrieval share the same bounded endpoint.
  // Changing a filter invalidates both in-flight responses and earlier citations.
  async function search(n=1,input=''){
    clear()
    const {signal}=controller=new AbortController()
    reading.value=true
    try{
      filter={q:q.value.trim(),projectId:project.value,meetingId:scope.meetingId,kind:kind.value,
        ...dates.value,page:n,question:input}
      const data=await assistant.search(filter,signal)
      if(signal.aborted)return
      page.value=n
      matched.value=input
      result.value=data
      return data
    }catch(e){if(!signal.aborted)showError(e)}
    finally{if(!signal.aborted)reading.value=false}
  }
  function toggle(){
    isOpen.value=!isOpen.value
    if(isOpen.value&&!result.value?.items.length)void search()
  }
  function resetSources(){
    q.value=range.value=kind.value=''
    project.value=scope.projectId||''
    clear()
    isOpen.value=false
  }
  watch([kind,range,project],()=>{if(isOpen.value)void search();else clear()})
  watch(q,clear)
  watch(question,()=>{
    error.value='';needsModel.value=false
    if(matched.value&&!selected.value.length)clear()
  })
  watch(mode,(value,old)=>{
    resetConversation()
    if(value==='日报')range.value='今天'
    if(value==='周报')range.value='本周'
    if((old==='日报'&&range.value==='今天')||(old==='周报'&&range.value==='本周'))range.value=''
  })
  function select(indices:number[]){
    selected.value=indices
    resetConversation()
  }
  // An automatic match remains a suggestion until the user reviews it.
  // After a successful question, follow-ups reuse exactly the approved rows.
  async function prepare(){
    const input=question.value.trim()
    if(busy.value||(!input&&mode.value==='问答'))return
    const chosen=sources.value
    const data=chosen.length?result.value:await search(1,input)
    if(!data)return
    if(!data.items.length){
      error.value='没有找到相关资料，换个说法或点「选资料」调整范围。'
      return
    }
    const {signal}=controller=new AbortController()
    error.value='';needsModel.value=false;pending.value=true
    try{
      const route=await assistant.target(signal)
      if(signal.aborted)return
      if(!route.target){needsModel.value=true;isOpen.value=true;return}
      review.value={question:input,target:route.target,destination:route.label+'（'+route.host+'）',
        sources:chosen.length?chosen:data.items,total:chosen.length||data.total}
    }catch(e){if(!signal.aborted)showError(e)}
    finally{if(!signal.aborted)pending.value=false}
  }
  async function send(approved:Source[]){
    const request=review.value
    if(!request||pending.value||!approved.length||!result.value)return
    const {signal}=controller=new AbortController()
    pending.value=true
    review.value=undefined
    const refs=approved.map(({id,kind,text,revision})=>({id,kind,text,revision}))
    const indices=result.value.items.flatMap((r,i)=>approved.includes(r)?[i]:[])
    try{
      const response=await assistant.ask({mode:mode.value,question:request.question,
        previous:approved.length===request.sources.length?previous.value:'',
        filter,refs,target:request.target},signal)
      if(signal.aborted)return
      selected.value=indices
      answers.value=response
      lastQuestion.value=request.question||mode.value
      question.value=''
      isOpen.value=false
    }catch(e){
      if(signal.aborted)return
      // Stale evidence/route must not be silently reused on the next Enter.
      if(e instanceof ApiError&&e.status===409)clear()
      showError(e)
    }
    finally{if(!signal.aborted)pending.value=false}
  }
  return {q,question,kind,project,range,mode,isOpen,result,page,selected,sources,review,answers,
    previous,lastQuestion,error,needsModel,busy,reading,pending,filtered,matched,stop,select,search,prepare,send,reset,resetSources,toggle}
}
