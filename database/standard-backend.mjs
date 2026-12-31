// Private child of the menu-bar app. No terminal, control socket or browser ticket on the command line.
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {watchFile,unwatchFile} from 'node:fs';
import {prepareOnlineRollback} from './standard-retention.mjs';
import {praxisHome} from './praxis-credential.mjs';
import {localDesktopRelease} from './desktop-local-release.mjs';
import {createOnlineUpdate} from './online-update.mjs';
import {startDesktopCandidate} from './rc-desktop-entry.mjs';
import {generationPattern} from './update-install.mjs';

async function main(){
  process.umask(0o077);
  const generation=process.env.NIUMA_LOCAL_GENERATION;
  if(!process.send||!generationPattern.test(generation)||generation.split('-')[0]!==localDesktopRelease.version)throw Error('version');
  process.env.NIUMA_STANDARD_APP='1';
  const support=praxisHome();
  // The installed shell may predate the new backend. It switches the pointer
  // only after the stability check, including on updates without a UI session.
  if(process.argv.includes('--background')){
    try{
      const pending=await prepareOnlineRollback(support,generation);
      if(pending){
        const file=join(support,'standard/active-release');
        process.once('exit',pending.cancel);
        const changed=()=>{
          unwatchFile(file,changed);
          process.off('exit',pending.cancel);
          if(!process.connected)return pending.cancel();
          pending.commit().catch(()=>console.warn('未能完成回退包轮换，请核对保留的版本。'));
        };
        watchFile(file,{persistent:false,interval:1000},changed);
      }
    }catch{console.warn('未能准备回退包，已保留原版本。');}
  }
  let app,closing=false;
  const updates=createOnlineUpdate({
    root:join(support,'standard'),generation,standard:true,restartable:true,
    async activate(upgrade,resumeDigest){
      closing=true;
      await app.close();
      process.send({upgrade,resumeDigest},()=>process.disconnect());
    }
  });
  app=await startDesktopCandidate({workspace:join(support,'workspace'),key:randomBytes(24).toString('hex'),
    localRelease:true,routed:true,updates});
  async function quit(){
    if(closing)return;
    closing=true;
    await app.close();
    if(process.connected)process.disconnect();
  }
  for(const signal of ['SIGTERM','SIGINT','disconnect'])process.once(signal,quit);
  if(!process.connected)return quit();
  process.on('message',m=>{
    if(closing)return;
    if(m?.committed===generation&&m.resumeDigest)app.resumeDesktopSession(m.resumeDigest);
    if(m?.command==='OPEN')console.log('NIUMA_OPEN '+app.issueDesktopLaunch());
    if(m?.command==='WAKE')app.wake();
  });
  process.send({ready:generation});
}
main().catch(error=>{
  console.error(error.code==='EADDRINUSE'?'端口 '+localDesktopRelease.port+' 已被占用':'无法启动标准版服务');
  process.exitCode=1;
  if(process.connected)process.disconnect();
});
