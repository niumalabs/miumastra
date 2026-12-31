import {ref, shallowRef, watch} from 'vue'
import {requestWorkspaceJson} from '../../api/transport'
import {errorMessage,type Desk,type ReportRules} from '../../api/fieldwork'
import {useWorkspace} from '../../stores/workspace'
import './fieldwork.css'

import type {Execution,RunnerDelivery} from '../../api/sales'

type Views={
  task:{assignments:(RunnerDelivery & {id:string;title:string;phase:string;label:string;due:string;recipient:string;agent:boolean;version:number;mode:string;channel:string;delivery:string;execution?:Execution})[]}
  project:Pick<Desk,'clients'|'pipeline'>
  routing:Pick<Desk,'roles'|'channels'>
  library:Pick<Desk,'today'|'cards'|'expired'|'recommended'|'reusable'> & {pipeline:{projectId:string;name:string}[]}
  reports:Pick<Desk,'reports'> & {rules:ReportRules;pipeline:{projectId:string;name:string}[]}
  board:{assignments:(Pick<Desk['assignments'][number],'id'|'projectId'|'taskId'|'title'|'phase'>&{hasDelivery:boolean;mode:string;execution?:Execution})[]}
}
export function useContext<K extends keyof Views>(scope:K,filter:()=>object=()=>({})){
  const store=useWorkspace(),data=shallowRef<Views[K]>(),error=ref(''),version=ref(0)
  function reload(){version.value++}
  watch(()=>[version.value,store.generation,filter()],async(_,__,clean)=>{
    const ctl=new AbortController()
    clean(()=>ctl.abort())
    error.value=''
    try{
      const next=await requestWorkspaceJson<Views[K]>('/api/fieldwork/overview',{scope,...filter()},{signal:ctl.signal})
      if(!ctl.signal.aborted)data.value=next
    }catch(e){if(!ctl.signal.aborted)error.value=errorMessage(e)}
  },{immediate:true})
  return {data,error,reload}
}
