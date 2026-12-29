// The stable desktop parent keeps the old pointer until the new backend is listening.
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {atomic} from './cloud-files.mjs';
import {currentRelease,generationPattern} from './update-install.mjs';
import {newer} from './update-feed.mjs';

export async function supervise(root,timeout=45000,stability=5000,native){
  let generation=await currentRelease(root),previous,background=false,stopping=false,child;
  let launch;
  if(native?.pending&&generationPattern.test(native.pending)&&newer(native.pending.split('-')[0],generation.split('-')[0])){
    previous=generation;
    generation=native.pending;
    background=true;
  }
  const stop=()=>{stopping=true;child?.kill('SIGTERM');};
  const signals=['SIGINT','SIGHUP','SIGTERM'];
  signals.forEach(s=>process.on(s,stop));
  native?.signal?.addEventListener('abort',stop,{once:true});
  try{
    while(!stopping&&!native?.signal?.aborted){
      const dir=join(root,'releases',generation);
      const result=await new Promise(resolve=>{
        let requested,ready=false,expired=false,timer,settling;
        child=spawn(join(dir,'node'),[join(dir,'workbench/database',native?'standard-backend.mjs':'local-command-entry.mjs'),...background?['--background']:[]],{
          stdio:[native?'ignore':'inherit','inherit','inherit','ipc'],env:{HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,
            PATH:'/usr/bin:/bin',NIUMA_LOCAL_GENERATION:generation,NIUMA_RESTART:'1'}
        });
        const committed=()=>{
          ready=true;
          clearTimeout(timer);
          if(launch&&child.connected)child.send({...launch,committed:generation});
          launch=undefined;
          native?.ready(child);
        };
        if(previous)timer=setTimeout(()=>{expired=true;child.kill('SIGKILL');},timeout);
        child.on('message',message=>{
          if(stopping||expired)return;
          if(!ready&&!settling&&message?.ready===generation){
            if(!previous)committed();
            else settling=setTimeout(()=>{
              if(stopping||expired)return;
              try{
                if(readFileSync(join(root,'active-release'),'utf8').trim()!==previous)throw Error('changed');
                atomic(join(root,'active-release'),generation+'\n');
                committed();
              }catch{expired=true;child.kill('SIGTERM');}
            },stability);
          }
          if(ready&&typeof message?.upgrade==='string'&&generationPattern.test(message.upgrade)&&
             newer(message.upgrade.split('-')[0],generation.split('-')[0])){
            requested=message.upgrade;
            launch=message.reopen===true?{reopen:true}:typeof message.resumeDigest==='string'&&
              /^[0-9a-f]{64}$/.test(message.resumeDigest)?{resumeDigest:message.resumeDigest}:undefined;
          }
        });
        child.on('error',()=>{if(!child.pid){clearTimeout(timer);resolve({code:1});}});
        child.once('exit',code=>{clearTimeout(timer);clearTimeout(settling);resolve({code,ready,requested});});
      });
      native?.detached();
      child=undefined;
      if(stopping)return 0;
      if(previous&&!result.ready){
        if(await currentRelease(root)!==previous)return 0;
        atomic(join(root,'failed-update'),generation+'\n');
        console.error('新版启动失败，正在恢复上一版本。');
        generation=previous;previous=null;
        continue;
      }
      if(result.code!==0||!result.requested)return result.code??1;
      if(await currentRelease(root)!==generation)return 0;
      previous=generation;generation=result.requested;background=true;
    }
    return 0;
  }finally{native?.signal?.removeEventListener('abort',stop);signals.forEach(s=>process.off(s,stop));}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  supervise(join(homedir(),'Library/Application Support/牛马罗盘本地版/launcher'))
    .then(code=>{process.exitCode=code;}).catch(()=>{console.error('无法启动罗盘，请检查本机程序目录。');process.exitCode=1;});
}
