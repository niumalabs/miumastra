import {watch} from 'node:fs';
import {join} from 'node:path';

// Changes wake the service. The watchdog also covers sleeping Macs, dropped
// filesystem events and volumes which don't support directory notifications.
export function cloudSchedule({cycle,changed,retrying,local}){
  let running=false,timer,queued,force=false,delay=5000;
  const watches=new Map();
  function unwatch(){
    for(const watcher of watches.values())watcher.close();
    watches.clear();
    clearTimeout(queued);queued=undefined;force=false;
  }
  function arm(){
    clearTimeout(timer);
    if(!running)return;
    const retry=retrying();
    timer=setTimeout(run,retry?delay:30000);
    timer.unref();
    delay=retry?Math.min(30000,delay*2):5000;
  }
  function run(){
    if(!running)return;
    cycle();arm();
  }
  function request(incoming=true){
    if(!running)return;
    force||=incoming;
    if(queued)return;
    queued=setTimeout(()=>{
      queued=undefined;
      let dirty=force;force=false;
      if(!dirty)try{dirty=changed();}catch{dirty=true;}
      if(dirty)run();
    },150);
    queued.unref();
  }
  function add(dir,match,incoming){
    if(!running||watches.has(dir))return;
    try{
      const watcher=watch(dir,{persistent:false},(_,file)=>{
        if(!file||match(file))request(incoming);
      });
      watches.set(dir,watcher);
      watcher.on('error',()=>{watcher.close();watches.delete(dir);});
    }catch{/* Watchdog remains active. */}
  }
  function observe(dir,other){
    add(dir,f=>f.includes('heartbeat-'+other+'.nm2')||f.startsWith(other+'-')||
      f.includes('models-'+other+'.nm2')||f==='grant.json',true);
    add(local,f=>/^workspace\.sqlite(?:-wal|-journal)?$/.test(f)||f==='model-settings',false);
    add(join(local,'model-settings'),()=>true,false);
  }
  return {observe,request,unwatch,
    start(){
      if(running)return;
      running=true;run();
    },
    stop(){running=false;clearTimeout(timer);unwatch();}
  };
}
