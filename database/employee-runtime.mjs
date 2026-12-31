import {spawn} from 'node:child_process';
import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

export const docker='/usr/local/bin/docker',context=Object.freeze(['--context','orbstack']);
export function readRuntime(workspace,name,limit){
  const path=join(workspace,name);
  try{
    const st=lstatSync(path);
    if(!st.isFile()||st.nlink!==1||st.uid!==process.getuid()||st.size>limit||(st.mode&0o077))return;
    const settings=JSON.parse(readFileSync(path,'utf8'));
    if(settings.version===1&&typeof settings.image==='string'&&/^sha256:[a-f0-9]{64}$/.test(settings.image))return settings;
  }catch{return;}
}

// Both protocols are UTF-8 JSON lines. The caller still validates events, roles and results.
export async function* workerFrames(stdout,limit,invalid){
  stdout.setEncoding('utf8');
  let pending='';
  for await(const chunk of stdout){
    pending+=chunk;
    if(pending.length>limit)invalid();
    let size;
    while((size=pending.indexOf('\n'))>=0){
      let msg;
      try{msg=JSON.parse(pending.slice(0,size));}catch{invalid();}
      pending=pending.slice(size+1);
      if(!msg)invalid();
      yield {msg,size};
    }
  }
  if(pending)invalid();
}

export function startWorker(args,signal){
  const child=spawn(docker,[...context,...args],{signal,stdio:['pipe','pipe','ignore']});
  child.stdin.on('error',()=>{});
  const closed=new Promise(resolve=>{
    child.on('error',()=>resolve(false));
    child.on('close',code=>resolve(code===0));
  });
  function dispose(container){
    child.stdin.destroy();
    if(child.exitCode!==null)return;
    child.kill();
    if(container)spawn(docker,[...context,'stop','--time','1',container],{stdio:'ignore',timeout:8000}).on('error',()=>{});
  }
  return {stdin:child.stdin,stdout:child.stdout,closed,dispose};
}
