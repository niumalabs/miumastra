import {reactive,toRaw} from 'vue'
import type {Task,Workspace} from './types'
import type {TaskCommand} from './task-commands'
import {prepare,project,rebase,keepOtherVersion,type Copy,type Edit} from './offline-edits'
import {ApiError,requestWorkspaceJson} from './transport'

export const webClient=typeof document!=='undefined'&&document.body.dataset.niumaWeb==='true'
export const syncState=reactive({enabled:false,pending:0,offline:false,syncing:false,message:'',conflicts:[] as {edit:Edit;remote?:Task}[]})
const name='niuma-workspace-v2'
let db:Promise<IDBDatabase>|undefined,shown:Workspace|undefined
function storage(){
  return db??=new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open(name,1)
    open.onupgradeneeded=()=>open.result.createObjectStore('data')
    open.onerror=()=>reject(Error('浏览器无法使用离线存储'))
    open.onsuccess=()=>resolve(open.result)
  })
}
async function access(mode:'read'|'save'|'clear',value?:Copy){
  const database=await storage()
  return new Promise<Copy|undefined>((resolve,reject)=>{
    const tx=database.transaction('data',mode==='read'?'readonly':'readwrite')
    const table=tx.objectStore('data')
    const action=mode==='read'?table.get('copy'):mode==='clear'?table.delete('copy'):table.put(value,'copy')
    tx.oncomplete=()=>resolve(mode==='read'?action.result:value)
    tx.onabort=()=>reject(Error('设备空间不足或浏览器禁止保存，离线修改未写入。'))
  })
}
const locked=<T>(action:()=>Promise<T>)=>navigator.locks.request(name,action)
function indicate(copy?:Copy){
  const edits=copy?.edits??[]
  syncState.enabled=!!copy
  syncState.pending=edits.length
  syncState.conflicts=edits.filter(e=>e.problem).map(edit=>({edit,remote:copy?.data.tasks.find(t=>t.id===edit.taskId)}))
}
async function save(copy?:Copy){
  await access(copy?'save':'clear',copy)
  indicate(copy)
}
export async function enableOffline(enable:boolean,data:Workspace){
  if(!navigator.locks||!globalThis.indexedDB||!data.offlineScope)throw Error('需用 HTTPS 或本机地址打开，且允许浏览器保存数据。')
  await locked(async()=>{
    if((await access('read'))?.edits.length)throw Error('请先同步或处理待提交的修改。')
    const plain=JSON.parse(JSON.stringify(data))
    await save(enable?{scope:data.offlineScope!,data:plain,edits:[]}:undefined)
    syncState.message=''
  })
}
const submit=(edit:Edit,scope:string)=>requestWorkspaceJson<{task:Task;appliedId?:string}>(edit.path,{...edit.attempt,offline:{id:edit.id,workspace:scope}})
function accept(copy:Copy,edit:Edit,result:{task:Task;appliedId?:string}){
  const task=result.task
  const actual=result.appliedId??task.id
  copy.edits=copy.edits.filter(e=>e.id!==edit.id)
  copy.data.tasks=copy.data.tasks.filter(t=>t.id!==actual)
  if(task&&!task.deletedAt)copy.data.tasks.push(task)
  for(const later of copy.edits)if(later.taskId===edit.taskId&&later.taskId!==actual){
    later.taskId=actual
    later.body.id=actual
    if(later.base)later.base.id=actual
  }
}
async function flush(copy:Copy){
  const blocked=new Set<string>()
  for(const edit of [...copy.edits]){
    if(blocked.has(edit.taskId))continue
    if(!edit.problem){
      const body=edit.attempt??rebase(edit,copy.data.tasks.find(t=>t.id===edit.taskId))
      if(typeof body==='string')edit.problem=body
      else{
        // Persist the exact attempt before sending. If the response is lost,
        // replay it unchanged so the server can return its original receipt.
        edit.attempt=body
        await save(copy)
        try{accept(copy,edit,await submit(edit,copy.scope))}
        catch(e){
          if(!(e instanceof ApiError)||e.status<400||e.status===401||e.status>=500)throw e
          edit.problem=e.message
        }
      }
    }
    if(edit.problem)blocked.add(edit.taskId)
    await save(copy)
  }
}
// The store may reject a refresh if the user started typing while it was in flight.
export function rememberDisplayed(value:Workspace){
  if(webClient)shown=value
}
export async function loadWorkspace(load:()=>Promise<Workspace>){
  if(!webClient||!navigator.locks||!globalThis.indexedDB)return load()
  return locked(async()=>{
    let copy:Copy|undefined
    try{copy=await access('read')}catch{return load()}
    try{
      const next=await load()
      syncState.offline=false
      if(!copy){indicate();return next}
      if(next.offlineScope!==copy.scope){
        syncState.message='服务工作区已更换，旧副本已隔离。请回到原服务处理。'
        copy.locked=true
        await save(copy)
        indicate()
        return next
      }
      syncState.message=''
      copy.locked=false
      copy.data=next
      if(copy.edits.length){
        syncState.syncing=true
        const before=copy.edits.length
        await flush(copy)
        if(before!==copy.edits.length)copy.data=await load()
      }
      await save(copy)
      return project(copy)
    }catch(e){
      if(e instanceof ApiError&&e.status===401&&copy){
        copy.locked=true
        await save(copy)
        shown=undefined
        indicate()
      }
      const unavailable=e instanceof TypeError||e instanceof ApiError&&(e.status<400||e.status>=500)
      if(!unavailable||!copy||copy.locked)throw e
      syncState.offline=true
      indicate(copy)
      return project(copy)
    }finally{syncState.syncing=false}
  })
}
export async function sendEdit<T>(command:TaskCommand):Promise<T>{
  const direct=()=>requestWorkspaceJson<T>(command.path,command.body)
  if(command.path==='/api/tasks/transition'&&'action' in command.body&&command.body.action==='restore')return direct()
  if(!webClient||!syncState.enabled||!shown||!/^\/api\/(tasks\/(create|update|transition|progress|checklist)|board\/(tasks|stage))$/.test(command.path))return direct()
  if('attachments' in command.body){
    if(syncState.offline||!navigator.onLine||syncState.pending)throw Error('请联网并完成同步后再改动附件，表单已保留。')
    return direct()
  }
  const source=shown
  return locked(async()=>{
    const copy=await access('read')
    if(!copy||copy.locked||copy.scope!==source.offlineScope)throw Error('离线设置有变化，请刷新工作台。')
    const edit=prepare(source,command)
    const prior=project(copy).tasks.find(t=>t.id===edit.taskId)
    if(edit.base&&JSON.stringify(prior)!==JSON.stringify(edit.base))throw Error('另一个窗口已修改此任务，请刷新后重试。')
    if(copy.edits.some(e=>e.taskId===edit.taskId&&e.problem))throw Error('请先处理这项任务的同步冲突。')
    const immediate=!syncState.offline&&navigator.onLine&&!copy.edits.length
    if(immediate)edit.attempt=edit.body
    copy.edits.push(edit)
    await save(copy)
    if(immediate){
      let result
      try{result=await submit(edit,copy.scope)}
      catch(e){
        if(e instanceof ApiError&&e.status>=400&&e.status<500){
          copy.edits.pop()
          if(e.status===401){copy.locked=true;shown=undefined}
          await save(copy)
          throw e
        }
      }
      if(result){
        accept(copy,edit,result)
        await save(copy)
        return result as T
      }
    }
    syncState.offline=true
    return {task:project(copy).tasks.find(t=>t.id===edit.taskId)} as T
  })
}
export async function resolveEdit(id:string,mode:'remote'|'local',remote?:Task){
  await locked(async()=>{
    const copy=await access('read')
    const edit=copy?.edits.find(e=>e.id===id)
    if(!copy||copy.locked||!edit?.problem||copy.scope!==shown?.offlineScope)throw Error('冲突已变化，请刷新。')
    const actual=copy.data.tasks.find(t=>t.id===edit.taskId)
    if(JSON.stringify(actual)!==JSON.stringify(toRaw(remote)))throw Error('另一端又有改动，请重新核对。')
    const writable=actual&&!['closed','done'].includes(actual.status)
    if(mode==='local'&&(!writable||!edit.body.patch))throw Error('此修改无法直接覆盖，请复制内容后重新编辑。')
    if(mode==='remote'&&writable)edit.body.patch=keepOtherVersion(edit,actual)
    if(writable&&edit.body.patch){
      edit.id=crypto.randomUUID()
      edit.base=actual
      edit.body.expectedRevision=actual.revision
      edit.attempt=undefined
      edit.problem=undefined
    }else copy.edits=copy.edits.filter(e=>actual?e.id!==id:e.taskId!==edit.taskId)
    await save(copy)
  })
}
