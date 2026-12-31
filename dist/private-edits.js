// A private device edits only the tasks block. All other blocks and the file
// manifest always come from the exact remote revision used as the CAS base.
export const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// The caller has already established a local edit or a coupled field (e.g. a due time).
export const conflictsWith=(base,local,remote)=>!equal(base,remote)&&!equal(local,remote);
export function taskMap(tasks){
  if(!Array.isArray(tasks))throw Error('任务列表不完整，未合并。');
  const rows=new Map();
  for(const t of tasks){
    if(!t||typeof t.id!=='string'||!t.id||rows.has(t.id)||typeof t.title!=='string')throw Error('任务标识重复或格式无效，未合并。');
    rows.set(t.id,t);
  }
  return rows;
}
export function mergeTasks(base,local,remote,choices=new Map()){
  const a=taskMap(base),b=taskMap(local),c=taskMap(remote),tasks=[],conflicts=[];
  for(const id of new Set([...c.keys(),...b.keys(),...a.keys()])){
    const old=a.get(id),mine=b.get(id),theirs=c.get(id);
    if(equal(old,mine)||equal(mine,theirs)){if(theirs)tasks.push(theirs);continue;}
    if(equal(old,theirs)){if(mine)tasks.push(mine);continue;}
    // Keep concurrent remote metadata, including task numbers and attachments.
    // A local change never silently reintroduces a deleted task.
    if(!mine||!theirs||!old){
      if(choices.get(id)==='remote'){if(theirs)tasks.push(theirs);continue;}
      conflicts.push({id,mine,theirs,keys:['title','notes'],deleted:true});
      continue;
    }
    const next={...theirs},clash=[];
    for(const key of ['title','notes']){
      if(equal(mine[key],old[key]))continue;
      if(conflictsWith(old[key],mine[key],theirs[key])){
        if(!choices.has(id))clash.push(key);
        if(choices.get(id)!=='local')continue;
      }
      next[key]=mine[key];
    }
    if(clash.length)conflicts.push({id,mine,theirs,keys:clash});
    tasks.push(next);
  }
  return {tasks,conflicts};
}
