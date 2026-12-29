import {createReadStream,readFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {atomic} from './cloud-files.mjs';
import {latest,newer,verifyManifest} from './update-feed.mjs';
import {stageUpdate,currentRelease} from './update-install.mjs';

const hour=3600000;
export function createOnlineUpdate({root,generation,clock=Date.now,feed=latest,stage=stageUpdate,activate,verify=verifyManifest,standard=false,restartable=false}){
  const config=join(root,'online-update.json');
  const archive=join(root,'pending-update.zip');
  let cached,notes;
  const version=generation.split('-')[0];
  let enabled=true,checked=0,phase='idle',available='',percent=0,failures=0,next=0,lastAttempt;
  let controller,interval,pending,stopped=false,activating=false;
  try{
    const value=JSON.parse(readFileSync(config,'utf8'));
    enabled=value.enabled===true;
    if(enabled&&value.source===generation)cached=value.envelope;
    checked=Number.isSafeInteger(value.checked)?value.checked:0;
  }catch(e){if(e.code!=='ENOENT'){enabled=false;phase='settings';}}
  const save=()=>atomic(config,JSON.stringify({enabled,checked,...cached&&{source:generation,envelope:cached}}));
  const status=()=>({supported:true,version,...standard&&{standard:true},restartable,enabled,phase,available,...notes&&{notes},percent,checked});
  function failed(id){
    try{return readFileSync(join(root,'failed-update'),'utf8').trim()===id;}
    catch(e){if(e.code!=='ENOENT')throw e;return false;}
  }
  function discard(){
    cached=undefined;
    try{unlinkSync(archive);}catch{/* a missing or locked archive cannot authorize an update */}
  }
  // Only called on a fresh desktop launch, before the workspace or browser opens.
  async function resume(){
    if(!cached||!enabled||stopped)return;
    try{
      const m=verify(cached);
      const id=m.version+'-'+m.sha256.slice(0,12);
      if(!newer(m.version,version)||failed(id)||await currentRelease(root)!==generation)return;
      const candidate=await stage(root,generation,m,{standard,fetcher:async()=>new Response(createReadStream(archive))});
      if(candidate===id&&enabled&&!stopped&&await currentRelease(root)===generation)return id;
    }catch{console.warn('待安装更新未通过复检，将启动当前版本。');}
    finally{discard();try{save();}catch{/* keep the previous working release */}}
  }
  async function check(manual=false){
    if(stopped||controller||activating||pending||lastAttempt!==undefined&&clock()-lastAttempt<10000)return;
    lastAttempt=clock();
    const abort=new AbortController(),signal=abort.signal;
    controller=abort;phase='checking';percent=0;available='';notes=undefined;
    try{
      let envelope;
      const m=await feed({signal,onVerified:value=>{envelope=value;}});
      signal.throwIfAborted();
      checked=clock();save();
      available=newer(m.version,version)?m.version:'';
      if(available||m.version===version)notes=m.notes;
      next=clock()+4*hour;
      if(!available){phase='current';failures=0;return;}
      if(!enabled){phase='available';return;}
      if(!manual&&failed(m.version+'-'+m.sha256.slice(0,12))){phase='rollback';return;}
      phase='downloading';
      const candidate=await stage(root,generation,m,{standard,signal,cache:!!envelope,progress:n=>{percent=n;},verifying:()=>{phase='verifying';}});
      signal.throwIfAborted();
      if(envelope){cached=envelope;save();}
      pending=candidate;phase='ready';failures=0;
    }catch(error){
      if(!signal.aborted){
        phase=error.message==='unpublished'?'unpublished':error.message==='schema'?'schema':error.message==='changed'?'changed':
          ['integrity','signature','origin','manifest','size','version'].includes(error.message)?'rejected':
          phase==='verifying'?'invalid':'offline';
        next=clock()+Math.min(4*hour,60000*2**Math.min(failures++,8));
      }
    }finally{controller=null;}
  }
  async function tick(idle){
    if(!enabled||stopped||activating||controller)return;
    if(!pending){if(clock()>=next)await check();return;}
    if(!idle())return;
    activating=true;
    try{
      if(await currentRelease(root)!==generation){phase='changed';pending=null;return;}
      if(stopped||!enabled||!idle())return;
      phase='switching';
      discard();
      await activate(pending);
    }catch{phase='invalid';pending=null;next=clock()+hour;}
    finally{activating=false;}
  }
  // The HTTP caller has disconnected its own event stream. Do not interrupt
  // other pages or an active write. Commit only after the response is flushed.
  async function restart(target,idle,response,digest){
    const conflict=message=>{throw Object.assign(Error(message),{status:409});};
    if(!restartable||!enabled||stopped||activating||phase!=='ready'||!pending||target!==available)
      conflict('更新状态已变化，请重新检查。');
    const id=pending;
    if(await currentRelease(root)!==generation||pending!==id||activating||stopped||response.destroyed)
      conflict('程序版本已变化，请重新打开工作台。');
    if(!idle())conflict('请关闭其他罗盘页面，等待后台任务完成后再试。');
    activating=true;phase='switching';
    response.once('close',async()=>{
      if(!response.writableFinished||stopped){activating=false;phase='ready';return;}
      discard();
      try{await activate(id,digest);}
      catch{phase='invalid';pending=null;next=clock()+hour;activating=false;}
    });
    return status();
  }
  function command(body){
    if(body?.action==='check')void check(true);
    else if(body?.action==='auto'&&typeof body.enabled==='boolean'&&!activating){
      const old=enabled;
      const previous=cached;
      enabled=body.enabled;
      if(!enabled)cached=undefined;
      try{save();}catch{cached=previous;enabled=old;phase='settings';return status();}
      if(!enabled){
        controller?.abort();discard();pending=null;lastAttempt=undefined;phase='idle';available='';notes=undefined;
      }else{lastAttempt=undefined;next=0;void check();}
    }else if(body?.action!=='status')throw Object.assign(Error('更新操作无效'),{status:400});
    return status();
  }
  return {status,command,tick,check,resume,restart,
    start(idle){
      if(interval)return;
      interval=setInterval(()=>void tick(idle),5000);
      interval.unref();
    },
    stop(){stopped=true;clearInterval(interval);controller?.abort();}
  };
}
