import {computed} from 'vue'
import {useContext} from './useContext'
import {externalPending,useProgress} from './execution'

// Lists need the availability of a result only. Load the text when a task is opened.
export function useTaskOrders(){
  const {data,error,reload}=useContext('board')
  useProgress(()=>error.value?undefined:data.value?.assignments.filter(r=>r.taskId).map(r=>({
    execution:r.execution,external:r.execution==='remote'||externalPending(r.mode,r.phase)
  })),reload)
  const delivered=computed(()=>new Set(data.value?.assignments.filter(r=>r.hasDelivery).map(r=>r.taskId)))
  return {delivered,collaboration:data}
}
