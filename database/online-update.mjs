import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {atomic} from './cloud-files.mjs';
import {latest,newer} from './update-feed.mjs';
import {stageUpdate,currentRelease} from './update-install.mjs';

const hour=3600000;
export function createOnlineUpdate({root,generation,clock=Date.now,feed=latest,stage=stageUpdate,activate}){
  const config=join(root,'online-update.json');
  const version=generation.split('-')[0];
  let enabled=true,checked=0,phase='idle',available='',percent=0,failures=0,next=0,lastAttempt;
  let controller,interval,pending,stopped=false,activating=false;
  try{
    const value=JSON.parse(readFileSync(config,'utf8'));
    enabled=value.enabled===true;
    checked=Number.isSafeInteger(value.checked)?value.checked:0;
  }catch(e){if(e.code!=='ENOENT'){enabled=false;phase='settings';}}
  const save=()=>atomic(config,JSON.stringify({enabled,checked}));
  const status=()=>({supported:true,version,enabled,phase,available,percent,checked});
  function failed(id){
    try{return readFileSync(join(root,'failed-update'),'utf8').trim()===id;}
    catch(e){if(e.code!=='ENOENT')throw e;return false;}
  }
  async function check(manual=false){
    if(stopped||controller||activating||pending||lastAttempt!==undefined&&clock()-lastAttempt<10000)return;
    lastAttempt=clock();
    const abort=new AbortController(),signal=abort.signal;
    controller=abort;phase='checking';percent=0;
    try{
      const m=await feed({signal});
      signal.throwIfAborted();
      checked=clock();save();
      available=newer(m.version,version)?m.version:'';
      next=clock()+4*hour;
      if(!available){phase='current';failures=0;return;}
      if(!enabled){phase='available';return;}
      if(!manual&&failed(m.version+'-'+m.sha256.slice(0,12))){phase='rollback';return;}
      phase='downloading';
      const candidate=await stage(root,generation,m,{signal,progress:n=>{percent=n;},verifying:()=>{phase='verifying';}});
      signal.throwIfAborted();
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
      await activate(pending);
    }catch{phase='invalid';pending=null;next=clock()+hour;}
    finally{activating=false;}
  }
  function command(body){
    if(body?.action==='check')void check(true);
    else if(body?.action==='auto'&&typeof body.enabled==='boolean'&&!activating){
      const old=enabled;
      enabled=body.enabled;
      try{save();}catch{enabled=old;phase='settings';return status();}
      if(!enabled){
        controller?.abort();pending=null;lastAttempt=undefined;phase='idle';
      }else{lastAttempt=undefined;next=0;void check();}
    }else if(body?.action!=='status')throw Object.assign(Error('更新操作无效'),{status:400});
    return status();
  }
  return {status,command,tick,check,
    start(idle){
      if(interval)return;
      interval=setInterval(()=>void tick(idle),5000);
      interval.unref();
    },
    stop(){stopped=true;clearInterval(interval);controller?.abort();}
  };
}
