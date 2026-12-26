import {onUnmounted,watch} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {usePreferences} from '../stores/preferences'

export function useCloudPreferences(connected:()=>boolean){
  const prefs=usePreferences()
  let applying=false,pending=false,running=false,alive=true
  const snapshot=()=>JSON.parse(JSON.stringify(prefs.settings))
  async function check(){
    if(!connected()||running)return
    running=true
    try{
      const value=await requestWorkspaceJson<{enabled:boolean;paused:boolean;preferences?:typeof prefs.settings}>('/api/settings/cloud')
      if(!alive||!value.enabled||value.paused){pending=false;return}
      if(pending){
        const layout=snapshot()
        await requestWorkspaceJson('/api/settings/cloud',{action:'layout',layout})
        if(JSON.stringify(layout)===JSON.stringify(prefs.settings))pending=false
      }else if(value.preferences&&JSON.stringify(value.preferences)!==JSON.stringify(prefs.settings)){
        applying=true
        prefs.settings=value.preferences
      }
    }catch{/* Keep the local preferences. Connection errors appear in device settings. */}
    finally{applying=false;running=false}
  }
  watch(()=>prefs.settings,()=>{if(!applying&&connected())pending=true},{deep:true,flush:'sync'})
  watch(connected,()=>void check(),{immediate:true})
  const timer=setInterval(check,15000)
  onUnmounted(()=>{alive=false;clearInterval(timer)})
}
