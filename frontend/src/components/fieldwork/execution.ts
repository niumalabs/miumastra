import {watch} from 'vue'
import {isRunner,runnerScope,choices,field,selectedModel,pendingPhase} from '../../api/fieldwork'
import {salesApi,type Execution,type SalesItem} from '../../api/sales'

export {localOrder} from '../../api/fieldwork'
export const pending=(state?:Execution)=>state==='queued'||state==='running'||state==='syncing'||state==='returning'
const status:Record<Execution,string>={
  queued:'排队中',syncing:'等待执行',returning:'待回传',running:'执行中',idle:'尚未执行',remote:'等待首选 Mac',offline:'环境不可用',limit:'已达执行上限',invalidFiles:'文件未通过检查',failed:'执行失败',interrupted:'执行中断',unfiled:'草稿未登记'
}
export const stateName=(r:{execution?:Execution;label:string})=>r.execution?status[r.execution]:r.label

// One timer per visible view. Only rearm after the previous request has settled.
export function useProgress(read:()=>{execution?:Execution;external:boolean}[]|undefined,refresh:()=>void){
  watch(read,(rows,_,cleanup)=>{
    const delay=rows?.some(r=>pending(r.execution))?1500:rows?.some(r=>r.external)?6000:0
    if(!delay)return
    function update(){
      if(document.hidden)timer=window.setTimeout(update,delay)
      else refresh()
    }
    let timer=window.setTimeout(update,delay)
    cleanup(()=>window.clearTimeout(timer))
  },{immediate:true})
}
export const externalPending=(mode:string,phase:string)=>mode==='mcp'&&pendingPhase(phase)

export async function dispatchExisting(item:SalesItem,confirm:(message:string,label?:string)=>Promise<boolean>,write?:object){
  const config=await choices(),model=selectedModel(config,item.data.modelKey)
  const reason=!config.canRun?config.runBlockedReason||'请在首选 Mac 上执行。':
    isRunner(item.data.mode)&&!config.channels.some(c=>c.mode===item.data.mode)?'当前 Mac 未部署该执行环境。':
    item.data.mode==='hermes'&&!config.channels.some(c=>c.mode==='hermes')?'本机未部署 Hermes，请在已部署的首选 Mac 上执行。':
    !model?.target?'数字员工模型已失效，请重新配置岗位模型。':''
  if(reason||!model?.target){
    if(!write)throw Error(reason)
    if(!await confirm(reason+' 现在可以先退回并保存意见，保留上版成果。不会自动执行，请在条件恢复后打开协作单，点击「开始重做」。','仅退回并保存意见'))return
    const {record}=await salesApi.write(write)
    return {record,deferred:true}
  }
  if(!await confirm((isRunner(item.data.mode)?runnerScope+(item.files?.length?'重做时会读取本单上版交付文件。':''):'')+'将「'+item.data.role+'」的委派要求、上版成果、补充意见'+(item.data.handoff?'、上一单成果摘录':'')+
    '和 '+item.refs.length+' 段选定原文通过「'+item.data.channel+'」交给 '+model.label+'（'+model.host+'）执行并交回成果？'))return
  return field<{record:SalesItem;deferred?:false}>('delegate',{...(write?{write}:{id:item.id,version:item.version}),confirmed:true,target:model.target})
}
