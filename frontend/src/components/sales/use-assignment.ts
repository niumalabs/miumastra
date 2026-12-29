import {computed,ref} from 'vue'
import {choices,type Choices} from '../../api/fieldwork'
import type {Data} from '../../api/sales'
import {errorText} from './model'

const blankRecipient=():Data=>({owner:'',instruction:'',role:'',channel:'',mode:''})

export function useAssignment(data:Data,enabled:boolean){
  const routing=ref<Choices>(),role=ref(''),channel=ref('')
  const loading=ref(false),loadError=ref('')
  const agent=computed(()=>enabled&&data.target==='agent')
  const editingAgent=agent.value
  const ready=computed(()=>!agent.value||!!(routing.value&&role.value&&channel.value))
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
    Object.assign(data,{mode:c.mode,channel:c.name,owner:c.agent||c.id})
  }
  function selectRole(id:string){
    const r=routing.value?.roles.find(x=>x.id===id)
    if(!r)return
    const old=routing.value?.roles.find(x=>x.id===role.value)
    if(!data.instruction||old?.instruction===data.instruction)data.instruction=r.instruction
    role.value=id
    data.role=r.name
    if(!editingAgent)routeTo(r.defaultChannel)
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
    if(!ready.value)return '请重新选择可用的岗位和渠道。'
    if(data.mode==='mcp')return '保存后，对应的已授权 MCP 客户端可读取委派和所选摘录。'
    if(data.mode==='model')return '保存后可在协作单中点「生成成果」，确认后再调用模型。'
    return '手动转交协作单，收到回复后登记成果。'
  })
  return {agent,routing,role,channel,loading,loadError,ready,handoff,switchTarget,loadRouting,selectRole,routeTo}
}
