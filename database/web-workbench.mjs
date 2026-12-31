// The HTTPS gateway owns transport and login. No desktop tickets, local agents,
// cloud mounts, background runners or second channel consumers on the web.
import {readFileSync,lstatSync,existsSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {inTransaction} from './sqlite.mjs';
import {fail} from './workspace-request.mjs';
import {migrateLegacy} from './legacy-import.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {openPreviewWorkspace} from './preview-mcp.mjs';
import {createWorkspaceHttpServer,workspaceAssets} from './workspace-http.mjs';
import {createReportDeliverySettings} from './report-delivery-settings.mjs';
import {createReportBodyUpdate} from './report-body-update.mjs';
import {localDesktopRelease} from './desktop-local-release.mjs';

const frontendDirectory=fileURLToPath(new URL('../frontend/build/',import.meta.url));
const resource=name=>readFileSync(new URL('../dist/'+name,import.meta.url),'utf8');
// The id distinguishes different workspaces served at the same origin. Neither
// a cookie nor the owner's password is persisted in the browser's offline copy.
function offlineStore(db,directory){
  const path=resolve(directory,'offline-id');
  if(!existsSync(path))writeFileSync(path,randomUUID(),{flag:'wx',mode:0o600});
  if(!lstatSync(path).isFile())throw Error('离线标识无效');
  const scope=readFileSync(path,'utf8');
  if(!/^[a-f0-9-]{36}$/.test(scope))throw Error('离线标识无效');
  const allowed=new Set(['tasks/create','tasks/update','tasks/progress','tasks/checklist','tasks/transition','board/tasks','board/stage']);
  return {scope,run(path,body,execute,tasks){
    const {id,workspace}=body.offline??{};
    if(workspace!==scope)fail(409,'工作区已切换，请保留离线副本。');
    if(!allowed.has(path)||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||'attachments' in body)
      fail(400,'此操作需要联网');
    const key='web-offline:'+id;
    const fingerprint=createHash('sha256').update(JSON.stringify([path,body])).digest('hex');
    // The write and its receipt commit together, including a create whose
    // response was lost. Only the digest and the resulting id are stored.
    return inTransaction(db,()=>{
      const row=db.prepare("SELECT entity_id,detail_json FROM audit_logs WHERE id=?").get(key);
      if(row){
        if(JSON.parse(row.detail_json).fingerprint!==fingerprint)fail(409,'离线操作标识重复');
        return {task:tasks.get(row.entity_id),appliedId:row.entity_id,replayed:true};
      }
      const result=execute();
      db.prepare("INSERT INTO audit_logs VALUES(?,'web_offline_v1','task',?,?,?)")
        .run(key,result.task.id,Date.now(),JSON.stringify({fingerprint}));
      return result;
    });
  }};
}
function open(workspaceDirectory,key,web){
  if(!existsSync(workspaceDirectory))migrateLegacy({browser:{tasks:[],lists:[]},output:workspaceDirectory});
  if(!lstatSync(workspaceDirectory).isDirectory())throw Error('工作区目录无效');
  const db=openPreviewWorkspace(workspaceDirectory,{writable:true});
  try{
    web.offline=offlineStore(db,workspaceDirectory);
    const http=createWorkspaceHttpServer({db,key,clock:Date.now,workspaceDirectory,frontendDirectory,web},
      (_,shared)=>({reportSettings:createReportDeliverySettings(db,{clock:Date.now}),reportBody:createReportBodyUpdate(db,shared.reports)}));
    const adapters=createWorkspaceAdapters(db);
    return {accept:state=>adapters.acceptLegacyState(state,{scope:'web-receiver'}),handle:(req,res)=>http.emit('request',req,res),close(){http.closeEventStreams();http.emit('close');db.close();}};
  }catch(e){db.close();throw e;}
}

export function webWorkbench({dir,base,ownerKey,localHearing,loopbackReview,readLegacy,authorizeOwner}){
  let instance,assets;
  const directory=resolve(dir,'workspace-v2');
  // Snapshot only the historical records used by legacy-import. Session, owner
  // and channel credentials never enter the migration plan or its fingerprint.
  function history(){
    const state=readLegacy();
    const keys=['taskNumberRegistry','imIntake','imDeleted','hearingRecords','hearing',
      'weixinTaskUpdates','wechatReminderReceipts','wechatDailyLast','wechatWeeklyLast',
      'weixinSends','wechatReminderSnapshot','wechatReminder'];
    return Object.fromEntries(keys.filter(k=>Object.hasOwn(state,k)).map(k=>[k,state[k]]));
  }
  function workspace(){
    return instance??=open(directory,ownerKey,{base,authorizeOwner,history});
  }
  // Receivers retain their original durable receipts. Project only new inbound
  // identities through the same deduplicating adapters used by the workbench.
  // No replay of historical commands, outgoing messages, or employee jobs.
  function acceptChanges(previous,next){
    const delta={};
    for(const name of ['imIntake','hearing','hearingRecords']){
      const before=previous[name]??[],after=next[name]??[];
      if(!after.length)continue;
      const seen=new Map(before.map(row=>[row.key,row.status]));
      const changes=after.filter(row=>!seen.has(row.key)||row.status==='ready'&&seen.get(row.key)==='review');
      if(changes.length)delta[name]=changes;
    }
    if(!Object.keys(delta).length)return;
    try{workspace().accept({...delta,imDeleted:next.imDeleted});}
    catch{console.warn('新消息已保存到接收记录，请核对工作台收件箱。');}
  }
  function serve(req,res,path,syncOnly){
    function send(content,mime='text/html'){
      res.writeHead(200,{'Content-Type':mime+(mime==='application/octet-stream'?'':'; charset=utf-8')});
      res.end(content);
    }
    const missing=()=>{res.writeHead(404,{});res.end();};
    if(!syncOnly&&path.startsWith('/api/')){
      if(req.headers.host!==base.host||req.headers.origin&&req.headers.origin!==base.origin||
        (req.method!=='GET'&&req.headers.origin!==base.origin)){
        res.writeHead(403);return res.end();
      }
      if(!instance&&path!=='/api/session'){
        res.writeHead(401,{'Content-Type':'application/json'});return res.end(JSON.stringify({error:'请先登录工作台'}));
      }
      return workspace().handle(req,res);
    }
    if(req.method!=='GET')return missing();
    const syncAssets=['/transfer.css','/transfer.js','/private-edits.js'];
    if(path==='/offline.js'){
      const files=syncOnly?['/',...syncAssets]:[...((assets??=workspaceAssets(frontendDirectory)).keys()),'/transfer.html',...syncAssets].filter(p=>!p.endsWith('.bcmap'));
      const hash=createHash('sha256').update(JSON.stringify(files)+syncAssets.map(p=>resource(p.slice(1))).join('')+resource('transfer.html')).digest('hex').slice(0,16);
      return send('const shell='+JSON.stringify(files)+',cacheName="niuma-shell-v'+localDesktopRelease.version+'-'+hash+'";\n'+resource('offline.js'),'text/javascript');
    }
    if(path==='/private-edits.js')return send(resource('private-edits.js'),'text/javascript');
    if(path==='/transfer.css')return send(resource('transfer.css'),'text/css');
    if(path==='/transfer.js')return send(resource('transfer.js'),'text/javascript');
    if(syncOnly||path==='/transfer.html')return path==='/'||path==='/transfer.html'?send(resource('transfer.html')):missing();
    if(!localHearing&&path==='/collaborate.html')return send(resource('collaborate.html'));
    if(!localHearing&&path==='/guest.js')return send(resource('guest.js'),'text/javascript');
    assets??=workspaceAssets(frontendDirectory);
    if(localHearing&&path==='/hearing-workbench')path='/';
    const asset=assets.get(path);
    if(!asset)return missing();
    if(path!=='/')return send(asset.content,asset.mime);
    const flags=(localHearing?' data-hearing-personal="true"':'')+(loopbackReview?' data-workbench-review="true"':'');
    send(asset.content.replace(/data-niuma-version="[^"]+"/,'data-niuma-version="v'+localDesktopRelease.version+'" data-niuma-web="true"'+flags)
      .replace(/<title>.*?<\/title>/,'<title>牛马罗盘</title>'));
  }
  return {serve,acceptChanges,close:()=>instance?.close()};
}
