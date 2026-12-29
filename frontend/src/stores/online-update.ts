import {computed,ref} from 'vue'
import {defineStore} from 'pinia'
import {ApiError,requestWorkspaceJson} from '../api/transport'

type Update={supported:boolean;standard?:boolean;version:string;restartable:boolean;enabled:boolean;phase:string;available:string;notes?:string[];percent:number;checked:number}
const endpoint='/api/settings/update'
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))

export const useOnlineUpdate=defineStore('online-update',()=>{
  const state=ref<Update>(),loading=ref(false),error=ref(false)
  const ready=computed(()=>state.value?.phase==='ready'&&!error.value)
  const confirming=ref(false),restarting=ref(false),problem=ref('')
  async function run(action='status'){
    if(loading.value||restarting.value)return
    loading.value=true
    try{
      state.value=await requestWorkspaceJson<Update>(endpoint,action==='status'?undefined:
        action==='auto'?{action,enabled:!state.value?.enabled}:{action},{signal:AbortSignal.timeout(8000)})
      error.value=false
    }catch{error.value=true}
    finally{loading.value=false}
  }
  function prompt(){
    if(!ready.value)return
    problem.value=''
    confirming.value=true
  }
  async function restart(disconnect:()=>void,reconnect:()=>void){
    const version=state.value?.available
    if(restarting.value||!version||!state.value?.restartable||!ready.value)return
    restarting.value=true
    problem.value=''
    disconnect()
    // Close only this tab's event stream. Other tabs still block the restart.
    await pause(180)
    try{
      const result=await requestWorkspaceJson<Update>(endpoint,{action:'restart',version},{signal:AbortSignal.timeout(8000)})
      if(result.phase!=='switching')throw new ApiError(409,'更新状态已变化，请重新检查。')
    }catch(e){
      if(e instanceof ApiError&&e.status!==503){
        restarting.value=false
        problem.value=e.message
        reconnect()
        return
      }
      // The server may have already exited. Never send a second restart request.
    }
    const deadline=Date.now()+65000
    while(Date.now()<deadline){
      await pause(900)
      try{
        const next=await requestWorkspaceJson<Update>(endpoint,undefined,{signal:AbortSignal.timeout(2500)})
        if(next.version===version){window.location.reload();return}
        if(next.phase==='switching')continue
        problem.value='未切换到新版，仍在使用当前版本。请重新检查更新。'
        break
      }catch{/* The supervisor is starting the new service or rolling back. */}
    }
    restarting.value=false
    if(!problem.value)problem.value='未能确认重启结果，请重新打开牛马罗盘。'
    reconnect()
  }
  return {state,loading,error,ready,confirming,restarting,problem,prompt,run,restart}
})
