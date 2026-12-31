import {mergeTasks,taskMap} from './private-edits.js';
const el=id=>document.getElementById(id);
let cursor,head,device,identity,copy,editing,preview,timer,working=false,limit=12;
async function api(path,body){
  const result=await fetch('/api/collab/private/'+path,{cache:'no-store',redirect:'error',
    ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const value=await result.json();
  if(!result.ok)throw Error(value.error||'同步服务暂不可用');
  return value;
}
async function run(action){
  if(working)return;
  working=true;
  const buttons=document.querySelectorAll('button:enabled, #automatic:enabled');
  buttons.forEach(button=>button.disabled=true);
  el('info').textContent='正在处理…';
  try{el('info').textContent=await action()||'';}
  catch(error){el('info').textContent=error instanceof TypeError?'暂时无法连接，已保留本机修改。':error.message;}
  finally{buttons.forEach(button=>button.disabled=false);working=false;}
}
function row(label,text,action){
  const div=document.createElement('div'),button=document.createElement('button');
  div.className='row';button.textContent=text;button.onclick=()=>run(action);
  div.append(label,button);return div;
}
async function hash(bytes){
  const buffer=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('');
}
async function bytes(key){
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('同步记录无效');
  const result=await fetch('/api/collab/private/blob/'+key,{cache:'no-store',redirect:'error'});
  const data=await result.arrayBuffer();
  if(!result.ok||await hash(data)!==key)throw Error('同步文件不完整，已停止导出。');
  return data;
}
async function download(id){
  const revision=await api('revision?id='+encodeURIComponent(id)),data=Object.create(null);
  for(const [name,key] of revision.fields)data[name]=JSON.parse(new TextDecoder().decode(await bytes(key)));
  data.attachmentFiles=[];
  for(const [id,key] of revision.files){
    const body=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;
      bytes(key).then(data=>reader.readAsDataURL(new Blob([data])),reject);
    });
    data.attachmentFiles.push({id,body});
  }
  const link=document.createElement('a');
  link.download='牛马罗盘-同步版本-'+id+'.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  return '已请求下载，请妥善保存包含附件的备份。';
}
async function historyPage(more=false){
  const page=await api('history'+(more?'?before='+encodeURIComponent(cursor):''));
  if(!more){el('rows').replaceChildren();head=page.versions[0]?.id??null;}
  for(const item of page.versions){
    const line=row(new Date(item.created).toLocaleString()+' · '+item.device,'下载备份',()=>download(item.id));
    if(item.id!==head){
      const restore=document.createElement('button');
      restore.textContent='恢复此版';
      restore.onclick=()=>run(()=>restoreVersion(item.id));
      line.append(restore);
    }
    el('rows').append(line);
  }
  cursor=page.next;el('more').hidden=!cursor;
  el('initialize').hidden=!!head||identity!=='owner';
  if(!head)el('rows').textContent='暂无同步版本';
}
async function refresh(){
  const access=await api('access');
  device=access.device?.name||'浏览器';
  el('join').hidden=access.role!=='none';el('owner').hidden=access.role!=='owner';
  el('history').hidden=el('save').hidden=access.role==='none';
  identity=access.role==='owner'?'owner':access.device?.id;
  el('private-copy').hidden=!identity;
  const stored=await local('read');
  if(stored&&stored.owner!==identity){
    if(!stored.locked){copy=stored;await local('write',{...stored,locked:true});}
    copy=undefined;clearTimeout(timer);renderCopy();
    if(identity)throw Error('此浏览器保留了另一设备的副本。请使用原身份处理，或使用其他浏览器。');
    return;
  }
  if(!identity){copy=undefined;renderCopy();return;}
  copy=stored?.owner===identity?stored:undefined;
  if(copy?.locked)await persist({...copy,locked:false});
  renderCopy();
  if(access.role==='owner'){
    const {devices}=await api('devices');
    el('devices').replaceChildren(...devices.map(d=>row(d.name,'撤销',async()=>{
      if(confirm('撤销此设备的同步权限？')){await api('device/revoke',{id:d.id});await refresh();}
    })));
    if(!devices.length)el('devices').textContent='暂无已配对设备';
  }
  await historyPage();
  schedule(1000);
}
el('refresh').onclick=()=>run(async()=>{
  if(editing)throw Error('请先保存或取消当前编辑。');
  preview=undefined;
  await refresh();
});
el('more').onclick=()=>run(()=>historyPage(true));
el('pair').onclick=()=>run(async()=>{
  const {code}=await api('pair/create',{});
  el('proof').textContent=code+' · 10 分钟内有效';
});
el('join').onsubmit=e=>{e.preventDefault();run(async()=>{
  await api('pair/redeem',{name:el('device').value,code:el('code').value});el('code').value='';await refresh();
});};
el('save').onsubmit=e=>{e.preventDefault();run(async()=>{
  if(copy?.dirty||editing)throw Error('请先同步或处理本机修改。');
  const file=el('file').files[0];
  const data=JSON.parse(await file.text());
  if(!Array.isArray(data.tasks)||!Array.isArray(data.lists)||data.format)throw Error('请选择旧浏览器工作台导出的 JSON。');
  if(!confirm('将此备份作为最新同步版本？旧设备同步时会收到该版本。'))return;
  return upload(data);
});};
el('initialize').onclick=()=>run(async()=>{
  if(head||identity!=='owner'||copy||editing)return;
  if(!confirm('建立一个空的私有同步版本？当前工作台的资料不会复制到配对设备。'))return;
  return upload({tasks:[],lists:[],settings:{}});
});
async function upload(data){
  taskMap(data.tasks);
  const chunks=new Map(),fields=[],files=[],attached=new Map(data.tasks.flatMap(t=>(t.attachments||[]).map(a=>[a.id,a.size])));
  for(const {id,body} of data.attachmentFiles||[]){
    const bytes=Uint8Array.from(atob(body),c=>c.charCodeAt(0));
    if(attached.get(id)!==bytes.length)throw Error('附件与记录不一致');
    attached.delete(id);
    const key=await hash(bytes);files.push([id,key]);chunks.set(key,bytes);
  }
  if(attached.size)throw Error('备份中缺少附件');
  delete data.attachmentFiles;
  for(const name of Object.keys(data).sort()){
    const bytes=new TextEncoder().encode(JSON.stringify(data[name]));
    const key=await hash(bytes);fields.push([name,key]);chunks.set(key,bytes);
  }
  const {hashes}=await api('missing',{hashes:[...chunks.keys()]});
  for(const key of hashes){
    const res=await fetch('/api/collab/private/blob/'+key,{method:'PUT',body:chunks.get(key),headers:{'Content-Type':'application/octet-stream'},redirect:'error'});
    if(!res.ok)throw Error('上传失败，未提交同步版本。');
  }
  await api('commit',{baseVersion:head,device,fields,files});
  el('file').value='';await historyPage();if(copy)await syncCopy();return '同步版本已保存。';
}

// IndexedDB holds the active, explicitly opted-in device copy. A compare and
// swap protects edits made by a second tab while network requests are in flight.
async function local(op,value){
  const db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('niuma-private-tasks',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('copies');
    r.onerror=()=>reject(Error('浏览器未允许保存设备副本'));
    r.onsuccess=()=>resolve(r.result);
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('copies',op==='read'?'readonly':'readwrite');
      const store=tx.objectStore('copies'),read=store.get('active');
      let result;
      read.onsuccess=()=>{
        result=read.result;
        if(op==='read')return;
        if(result?.stamp!==copy?.stamp){tx.abort();return;}
        if(!value){store.delete('active');result=undefined;return;}
        result={...value,stamp:crypto.randomUUID()};
        store.put(result,'active');
      };
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(Error('保存失败，请检查存储空间或刷新其他标签页的修改。'));
    });
  }finally{db.close();}
}
async function persist(value){
  copy=await local('write',value);
  preview=undefined;
  renderCopy();
}
async function readVersion(id){
  const revision=await api('revision?id='+encodeURIComponent(id));
  const key=revision.fields.find(([name])=>name==='tasks')?.[1];
  const tasks=JSON.parse(new TextDecoder().decode(await bytes(key)));
  taskMap(tasks);
  return {revision,tasks};
}
async function restoreVersion(id){
  if(copy?.dirty||editing)throw Error('请先同步或处理本机修改。');
  if(!confirm('将此版本恢复为私有存储最新版本？配对设备同步后将看到它。原有历史会保留。'))return;
  const {revision}=await readVersion(id);
  for(const key of new Set([...revision.fields,...revision.files].map(([,key])=>key)))await bytes(key);
  await api('commit',{baseVersion:head,device,fields:revision.fields,files:revision.files});
  await historyPage();
  if(copy)await syncCopy();
  return '已恢复选定版本。';
}
function schedule(delay=1800){
  clearTimeout(timer);
  if(copy?.auto&&!editing&&!preview)timer=setTimeout(()=>{
    if(document.hidden||!navigator.onLine)return schedule(30000);
    if(working)return schedule(1000);
    void run(syncCopy).finally(()=>schedule(60000));
  },delay);
}
async function syncCopy(){
  if(editing)throw Error('请先保存或取消当前编辑。');
  if(!copy)return;
  const stored=await local('read');
  if(stored?.stamp!==copy.stamp)throw Error('另一标签页已更新，请刷新后核对。');
  const access=await api('access');
  if((access.role==='owner'?'owner':access.device?.id)!==copy.owner){
    clearTimeout(timer);
    el('private-copy').hidden=true;
    await local('write',{...copy,locked:true});
    copy=undefined;preview=undefined;
    el('tasks').replaceChildren();el('conflicts').replaceChildren();
    throw Error('当前设备授权已失效，请重新配对。');
  }
  // A page reopened offline has no in-memory session or device name.
  if(!identity){
    await refresh();
    if(!copy)throw Error('授权或本机副本已变化，请重新核对。');
  }
  const id=(await api('head')).version?.id;
  if(!id)throw Error('远端版本已不存在，未覆盖本机数据。');
  if(!copy.dirty&&id===copy.base)return '已是最新版本。';
  const {revision,tasks}=await readVersion(id);
  let next=tasks,base=id;
  if(copy.dirty){
    const original=copy.base===id?tasks:(await readVersion(copy.base)).tasks;
    const choices=preview?.id===id?preview.choices:new Map();
    const merged=mergeTasks(original,copy.tasks,tasks,choices);
    if(merged.conflicts.length){
      preview={id,choices,conflicts:merged.conflicts};
      renderCopy();
      return '请核对冲突。做出选择后点击「立即同步」。';
    }
    next=merged.tasks;
    if(JSON.stringify(next)!==JSON.stringify(tasks)){
      const block=new TextEncoder().encode(JSON.stringify(next)),key=await hash(block);
      const response=await fetch('/api/collab/private/blob/'+key,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:block,redirect:'error'});
      if(!response.ok)throw Error('任务块上传失败，本机修改已保留。');
      if((await local('read'))?.stamp!==copy.stamp)throw Error('本机已有更新，未提交。');
      const fields=revision.fields.map(([name,value])=>[name,name==='tasks'?key:value]);
      const result=await api('commit',{baseVersion:id,fields,files:revision.files,device});
      base=result.version.id;
    }
  }
  await persist({...copy,tasks:next,base,dirty:false});
  await historyPage();
  return '已同步，历史版本仍可查阅。';
}
function renderCopy(){
  el('copy-tools').hidden=!copy;
  el('enable-copy').textContent=copy?'关闭并清除':'开启离线编辑';
  if(!copy){el('sync-state').textContent='开启后，当前私有版本的任务会保存在此浏览器。请只在可信设备使用。';return;}
  el('automatic').checked=copy.auto;
  el('sync-state').textContent=(preview?'需要处理冲突':copy.dirty?'有修改待同步':'已保存设备副本')+' · '+copy.tasks.length+' 项任务';
  const conflicts=el('conflicts');conflicts.replaceChildren();
  for(const conflict of preview?.conflicts||[]){
    const {mine,theirs,id,keys,deleted}=conflict;
    const box=document.createElement('article');
    const text=document.createElement('strong');
    text.textContent=deleted?'一端删除或任务标识重复，请先导出需要保留的版本。':'两端同时修改了「'+(mine?.title||theirs?.title)+'」';
    box.append(text);
    for(const [label,source,choice] of [['本机',mine,'local'],['另一端',theirs,'remote']]){
      const btn=document.createElement('button');
      btn.textContent=label+'　'+(source?keys.map(k=>(k==='title'?'标题　':'备注　')+(source[k]||'（空）')).join('\n'):'已删除');
      if(deleted&&choice==='local')btn.disabled=true;
      btn.setAttribute('aria-pressed',String(preview.choices.get(id)===choice));
      btn.onclick=()=>{
        if(working)return;
        preview.choices.set(id,choice);
        for(const b of box.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===btn));
      };
      box.append(btn);
    }
    conflicts.append(box);
  }
  const q=el('filter').value.trim().toLowerCase();
  const rows=copy.tasks.filter(t=>[t.title,t.notes].join(' ').toLowerCase().includes(q));
  el('tasks').replaceChildren(...rows.slice(0,limit).map(t=>row(t.title,'编辑',()=>editTask(t))));
  if(!rows.length)el('tasks').textContent=q?'没有匹配的任务。':'还没有任务。';
  el('next').hidden=limit>=rows.length;
}
function editTask(task){
  if(editing)throw Error('请先保存或取消当前编辑。');
  if(preview)throw Error('请先核对冲突。');
  editing=task??{id:crypto.randomUUID(),created:Date.now(),done:false,priority:'normal',list:'',date:'',time:'',tags:'',notes:'',title:'',steps:[],attachments:[]};
  el('edit').hidden=false;
  el('title').value=editing.title;
  el('notes').value=editing.notes||'';
  el('title').focus();
}
function closeEdit(){editing=undefined;el('edit').hidden=true;schedule()}
el('cancel').onclick=closeEdit;
el('new-task').onclick=()=>run(()=>editTask());
el('edit').onsubmit=e=>{
  e.preventDefault();
  run(async()=>{
    const title=el('title').value.trim();
    if(!title)throw Error('请填写任务名称。');
    const tasks=taskMap(copy.tasks);
    tasks.set(editing.id,{...editing,title,notes:el('notes').value});
    await persist({...copy,tasks:[...tasks.values()],dirty:true});
    closeEdit();
    return copy.auto?'已保存，联网后自动同步。':'已保存在本机，点击「立即同步」提交。';
  });
};
el('sync').onclick=()=>run(syncCopy).finally(()=>schedule(60000));
el('filter').oninput=()=>{limit=12;renderCopy()};
el('next').onclick=()=>{limit+=24;renderCopy()};
el('enable-copy').onclick=()=>run(async()=>{
  if(editing||copy?.dirty)throw Error('请先保存并同步修改。');
  if(copy){
    if(!confirm('清除此设备上的私有任务副本？远端版本会保留。'))return;
    await persist(undefined);
    clearTimeout(timer);return;
  }
  if(!head)throw Error('请先建立空版本或上传旧浏览器备份。');
  if(!confirm('在本浏览器保存当前版本的任务并自动同步？请仅使用可信设备。'))return;
  const {tasks}=await readVersion(head);
  await persist({owner:identity,base:head,tasks,auto:true,dirty:false});
  schedule();
});
el('automatic').onchange=()=>run(async()=>{
  if(preview||editing){el('automatic').checked=copy.auto;throw Error('请先完成编辑或处理冲突。');}
  await persist({...copy,auto:el('automatic').checked});schedule();
});
el('export-copy').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({tasks:copy.tasks})],{type:'application/json'}));
  a.download='私有任务副本.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
window.addEventListener('online',()=>schedule(300));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(300)});
window.addEventListener('beforeunload',event=>{if(editing){event.preventDefault();event.returnValue=''}});
if('serviceWorker' in navigator)void navigator.serviceWorker.register('/offline.js',{updateViaCache:'none'}).catch(()=>{});
run(async()=>{
  try{await refresh()}
  catch(error){
    if(error instanceof TypeError&&!identity){
      copy=await local('read');
      if(copy&&!copy.locked){el('private-copy').hidden=false;renderCopy();schedule(800);return '当前离线，修改会保存在此浏览器。';}
    }
    throw error;
  }
});
