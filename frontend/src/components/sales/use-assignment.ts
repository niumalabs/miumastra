import {computed,ref,watch} from 'vue'
import {isRunner,runnerScope,usesModel,choices,selectedModel,type Choices} from '../../api/fieldwork'
import type {Data} from '../../api/sales'
import {errorText} from './model'

const blankRecipient=():Data=>({owner:'',instruction:'',role:'',channel:'',mode:'',modelKey:''})

export function useAssignment(data:Data,enabled:boolean,title:()=>string){
  const routing=ref<Choices>(),role=ref(''),channel=ref('')
  const loading=ref(false),loadError=ref('')
  const agent=computed(()=>enabled&&data.target==='agent')
  const editingAgent=agent.value
  const model=computed(()=>routing.value&&usesModel(data.mode)?selectedModel(routing.value,data.modelKey):null)
  const ready=computed(()=>!agent.value||!!(routing.value&&role.value&&channel.value&&(!usesModel(data.mode)||model.value)))
  let suggested=''
  function suggest(){
    if(data.output&&data.output!==suggested)return
    suggested=title().trim()
    data.output=suggested
  }
  watch(title,()=>{if(agent.value&&role.value&&suggested===data.output)suggest()})
  const personDraft=blankRecipient(),agentDraft=blankRecipient()
  if(enabled){
    if(!editingAgent)Object.assign(data,{role:'',channel:'',mode:''})
    else void loadRouting()
  }

  // Only the active recipient is part of the form submitted to the service.
  function switchTarget(target:string){
    if(target===data.target)return
    const previous=agent.value?agentDraft:personDraft
    for(const key of Object.keys(previous))previous[key]=data[key]||''
    Object.assign(data,target==='agent'?agentDraft:personDraft,{target})
    if(agent.value&&!routing.value)void loadRouting()
  }

  function routeTo(id:string){
    const c=routing.value?.channels.find(x=>x.id===id)
    if(!c)return
    channel.value=c.id
    const employee=routing.value?.roles.find(x=>x.id===role.value)
    Object.assign(data,{mode:c.mode,channel:c.name,owner:c.agent||c.id,modelKey:usesModel(c.mode)?employee?.modelKey||'':''})
  }
  function selectRole(id:string){
    const r=routing.value?.roles.find(x=>x.id===id)
    if(!r)return
    const old=routing.value?.roles.find(x=>x.id===role.value)
    if(!data.instruction||old?.instruction===data.instruction)data.instruction='直接交付本次要求的成品，缺少必要依据时列明需补充的材料。'
    suggest()
    role.value=id
    data.role=r.name
    routeTo(r.defaultChannel)
  }
  async function loadRouting(){
    if(loading.value)return
    loading.value=true
    loadError.value=''
    try{
      const config=await choices()
      if(!agent.value)return
      routing.value=config
      if(!editingAgent){
        if(config.roles.length)selectRole(config.roles[0].id)
        return
      }
      // Never silently redirect an existing assignment if a channel was retired.
      channel.value=config.channels.find(c=>c.mode===(data.mode||'mcp')&&(c.agent||c.id)===data.owner)?.id||''
      role.value=config.roles.find(r=>r.name===data.role)?.id||''
    }catch(e){loadError.value=errorText(e)}
    finally{loading.value=false}
  }
  const handoff=computed(()=>{
    if(!agent.value)return '保存后可复制协作单发给同事。'
    if(!routing.value)return ''
    if(usesModel(data.mode)&&!model.value)return '请在「模型接口」配置可用模型，或更换执行渠道。'
    if(!ready.value)return '请重新选择可用的岗位和渠道。'
    const client=routing.value.channels.find(c=>c.id===channel.value)
    if(client?.mode==='mcp')return '保存后，已授权的「'+client.name+'」可领取委派并读取所选摘录。'
    if(isRunner(data.mode)&&routing.value.canRun)return runnerScope+' 成果由你审核。'
    if(data.mode==='hermes'&&routing.value.canRun)return '在本机独立容器中处理本单，罗盘将委派内容和所选摘录交给所选模型。成果由你审核。'
    if(usesModel(data.mode))return routing.value.canRun?'仅发送本单内容和选定摘录，交回后由你采纳。':routing.value.runBlockedReason||'请在首选 Mac 上派工，或更换执行渠道。'
    return '保存后，复制协作单发给对方，收到回复后登记成果。'
  })
  return {agent,model,routing,role,channel,loading,loadError,ready,handoff,switchTarget,loadRouting,selectRole,routeTo}
}
