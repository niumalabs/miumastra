import {watch} from 'node:fs';

// Watch only incoming changes. Our own heartbeat must never start a feedback loop.
// The SQLite stamp also covers writes from background jobs and other connections.
export function cloudSchedule({cycle,changed,retrying,clock}){
  let running=false,watcher,interval,due=0,last=0;
  function unwatch(){watcher?.close();watcher=undefined;}
  function observe(dir,other){
    if(!running||watcher)return;
    try{
      watcher=watch(dir,{persistent:false},(_,file)=>{
        if(!file||file.includes('heartbeat-'+other+'.nm2')||file.startsWith(other+'-')||
          file.includes('models-'+other+'.nm2')||file.includes('grant.json'))due=clock();
      });
      watcher.on('error',unwatch);
    }catch{/* Fall back to periodic scans on volumes without watch support. */}
  }
  function poll(){
    const now=clock();
    let dirty=false;
    try{dirty=changed();}catch{dirty=true;}
    if(!due&&!dirty&&now>=last&&now-last<(retrying()?4000:15000))return;
    due=0;last=now;
    cycle();
  }
  return {observe,unwatch,
    start(){
      if(running)return;
      running=true;last=clock();cycle();
      interval=setInterval(poll,1000);interval.unref();
    },
    stop(){running=false;clearInterval(interval);unwatch();}
  };
}
