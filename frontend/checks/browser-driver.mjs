import {once} from 'node:events'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
export async function openTestBrowser(root,run,poll){
  const profile=join(root,'chrome');
  const chrome=process.env.CHROME_BIN??(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome');
  const program=run(chrome,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
    '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{env:process.env});
  const endpoint=(await poll(()=>readFile(join(profile,'DevToolsActivePort'),'utf8'),program,'Chrome 未启动')).split('\n')[0];
  const [target]=await (await fetch('http://127.0.0.1:'+endpoint+'/json/list')).json();
  const ws=new WebSocket(target.webSocketDebuggerUrl);await once(ws,'open');
  let id=0;
  const command=(method,params)=>new Promise((resolve,reject)=>{
    const target=++id;
    const timer=setTimeout(()=>{ws.removeEventListener('message',read);reject(Error('Chrome '+method+' 超时'));},4000);
    function read(event){
      const data=JSON.parse(event.data);if(data.id!==target)return;
      ws.removeEventListener('message',read);clearTimeout(timer);
      if(data.error)reject(Error(JSON.stringify(data.error)));else resolve(data.result);
    }
    ws.addEventListener('message',read);ws.send(JSON.stringify({id:target,method,params}));
  });
  return {program,command,close:()=>ws.close(),navigate:url=>command('Page.navigate',{url}),evaluate:async(expression)=>{
    const out=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description??out.exceptionDetails.text);
    return out.result.value;
  }};
}
