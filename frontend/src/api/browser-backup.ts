// Only the browser that owns the old origin can read these records. No network
// or local writes here. Check / apply use the same guarded import as JSON files.
const storageKey='presales-compass-v1'
export function hasBrowserBackup(){
  try{return localStorage.getItem(storageKey)!==null}catch{return false}
}
function openFiles(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const db=indexedDB.open('presales-compass-files')
    db.onupgradeneeded=()=>db.transaction?.abort()
    db.onerror=()=>reject(Error('未找到原浏览器的附件库，请检查浏览器和访问地址。'))
    db.onblocked=()=>reject(Error('请先关闭其他正在使用附件的标签页。'))
    db.onsuccess=()=>resolve(db.result)
  })
}
async function readFile(db:IDBDatabase,id:string,size:number){
  const blob=await new Promise<Blob>((resolve,reject)=>{
    const read=db.transaction('files','readonly').objectStore('files').get(id)
    read.onsuccess=()=>resolve(read.result)
    read.onerror=()=>reject(Error('无法读取旧附件。'))
  })
  if(!(blob instanceof Blob)||blob.size!==size)throw Error('旧附件缺失或大小已改变，请从完整备份恢复。')
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result).split(',')[1])
    reader.onerror=()=>reject(Error('无法读取旧附件。'))
    reader.readAsDataURL(blob)
  })
}
export async function browserBackup(limit:number){
  const text=localStorage.getItem(storageKey)
  if(!text)throw Error('未找到旧浏览器记录。')
  const data=JSON.parse(text)
  if(!Array.isArray(data.tasks)||!Array.isArray(data.lists))throw Error('旧数据格式不完整，已保留原始记录。')
  const files=new Map<string,number>()
  for(const task of data.tasks)for(const item of task.attachments??[])files.set(item.id,item.size)
  if(files.size){
    if([...files.values()].reduce((total,n)=>total+Math.ceil(n/3)*4,0)>limit)throw Error('附件超出工作区导入限制，请保留原数据。')
    const db=await openFiles()
    try{
      data.attachmentFiles=[]
      for(const [id,size] of files)data.attachmentFiles.push({id,body:await readFile(db,id,size)})
    }finally{db.close()}
  }
  if(localStorage.getItem(storageKey)!==text)throw Error('读取期间原工作区有更新，请重试。')
  return new File([JSON.stringify(data)],'原浏览器工作台.json',{type:'application/json'})
}
