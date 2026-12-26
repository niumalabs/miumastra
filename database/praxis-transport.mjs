import {createServer,request} from 'node:http';
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,rmdirSync,unlinkSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {privateHome} from './praxis-credential.mjs';
import {toolBridge} from './agent-client.mjs';

// A long-lived secret must never be sent to whoever happens to own the TCP
// port while the workbench is stopped. Keep this channel in a private folder.
function endpoint(home,create=false){
  privateHome(home);
  let dir=home;
  // Darwin has a 104-byte sun_path, including the terminator.
  if(Buffer.byteLength(join(home,'praxis.sock'))>102){
    const suffix=createHash('sha256').update(home).digest('hex').slice(0,24);
    dir=join('/tmp','niuma-'+process.getuid()+'-'+suffix);
    if(create)try{mkdirSync(dir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
    privateHome(dir);
  }
  const path=join(dir,'praxis.sock');
  let existing;
  try{existing=lstatSync(path);}catch(e){if(!create||e.code!=='ENOENT')throw e;}
  if(existing){
    if(!existing.isSocket()||existing.uid!==process.getuid())throw Error('UNSAFE_SOCKET');
    // Only the process holding the exclusive desktop port may clear a stale socket.
    if(create)unlinkSync(path);
  }
  return path;
}

export function praxisTransport(home){
  let active,starting;
  async function open(dispatch){
    if(active?.listening)return;
    if(starting)return starting;
    const path=endpoint(home,true);
    const server=createServer({requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
      res.setHeader('Content-Type','application/json');
      res.setHeader('Cache-Control','no-store');
      if(req.url!=='/tools'||req.headers.origin!==undefined){res.writeHead(403);res.end('{}');return;}
      try{res.end(JSON.stringify(await dispatch(req)));}
      catch(e){res.writeHead(e.status??500);res.end('{}');}
    });
    if(path!==join(home,'praxis.sock'))server.once('close',()=>{
      try{rmdirSync(dirname(path));}catch{/* Leave any non-empty directory alone. */}
    });
    active=server;
    starting=new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(path,resolve);
    });
    try{await starting;}finally{starting=null;}
  }
  function close(){
    active?.close();
    active?.closeAllConnections();
    active=null;
  }
  return {open,close};
}

export function createPraxisClient(home,token){
  return toolBridge(body=>new Promise((resolve,reject)=>{
    const req=request({socketPath:endpoint(home),path:'/tools',method:'POST',agent:false,
      headers:{'content-type':'application/json',authorization:'Bearer '+token},
      signal:AbortSignal.timeout(10000)},async res=>{
      try{
        if(res.statusCode!==200){
          res.resume();
          throw Error(res.statusCode===401?'AUTH_EXPIRED':'UNAVAILABLE');
        }
        const chunks=[];
        for await(const chunk of res)chunks.push(chunk);
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      }catch(error){reject(error);}
    });
    req.on('error',reject);
    req.end(JSON.stringify(body));
  }));
}
