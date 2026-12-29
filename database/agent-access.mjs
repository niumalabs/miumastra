import {randomBytes,createHash} from 'node:crypto';
import {fail,readBody} from './workspace-request.mjs';
import {createAgentTools} from './agent-tools.mjs';
import {praxisAgent} from './praxis-credential.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const validId=value=>typeof value==='string'&&/^[a-z][a-z0-9_-]{1,39}$/.test(value);

const praxisActions=new Map([
  ['enable-praxis',['reports']], // v1.7.13 only, read-only, no scope changes.
  ['configure-praxis',['reports','write','drafts','reminders','durationMinutes','expectedRevision']],
  ['revoke-praxis',['expectedRevision']]
]);
// General MCP grants remain process-local. A Mac pairing is configured only
// through the authenticated settings route, never by an MCP tool call.
export function createAgentAccess(db,shared,clock,praxis=null){
  const tools=createAgentTools(db,shared,clock);
  const grants=new Map();
  const recent=db.prepare(`SELECT occurred_at AS at,json_extract(detail_json,'$.agent') agent,
    json_extract(detail_json,'$.name') action,json_extract(detail_json,'$.receipt.number') number
    FROM audit_logs WHERE operation='agent_write_v1' ORDER BY occurred_at DESC,rowid DESC LIMIT 10`);
  function prune(){
    for(const [key,g] of grants)if(g.expiresAt<=clock())grants.delete(key);
  }
  async function settings(body,stillActive=()=>true){
    prune();
    let token,warning;
    if(body){
      const {agent,action,confirmed,write,reports}=body;
      if(!validId(agent)||confirmed!==true)fail(400,'请确认 Agent 标识与授权范围');
      const prior=[...grants].find(([,g])=>g.agent===agent);
      if(praxisActions.has(action)){
        const fields=['agent','action','confirmed',...praxisActions.get(action)];
        if(action==='configure-praxis'&&Object.hasOwn(body,'sales')){
          fields.push('sales');
          if(body.sales?.projectId&&!shared.catalog?.listProjects().some(p=>p.id===body.sales.projectId))fail(400,'请选择有效项目。');
        }
        if(!praxis||agent!==praxisAgent||Object.keys(body).some(k=>!fields.includes(k)))
          fail(400,'请核对本机开物授权范围。');
        if(action!=='revoke-praxis'){
          if(action==='enable-praxis'){
            if(typeof reports!=='boolean')fail(400,'请确认报告读取范围。');
            await praxis.enable(reports,stillActive);
          }else{
            if(!fields.every(k=>Object.hasOwn(body,k)))fail(400,'请确认授权范围和有效期。');
            if(!await praxis.configure(body,stillActive))warning='授权已更新。钥匙串中的旧凭证未能删除，已无法使用。';
          }
          // Replacing a temporary grant must also retire its old write token.
          if(prior)grants.delete(prior[0]);
        }else if(!await praxis.revoke(body.expectedRevision)){
          warning='授权已撤销。钥匙串中的旧凭证未能删除，已无法使用。';
        }
      }else if(action==='revoke'){
        if(prior)grants.delete(prior[0]);
      }else if(action==='grant'&&typeof write==='boolean'&&typeof reports==='boolean'){
        if(agent===praxisAgent&&praxis?.reserved())fail(409,'请先撤销开物授权，或使用其他标识。');
        if(prior)fail(409,'已有同名授权，请先撤销');
        if(grants.size>=16)fail(409,'临时授权已满');
        token=randomBytes(32).toString('base64url');
        if(body.delegationOnly===true){
          if(agent===praxisAgent||write||reports||body.assign||body.drafts||body.reminders)fail(400,'请单独选择委派授权和独立标识');
          grants.set(digest(token),{agent,write:false,reports:false,delegationOnly:true,sales:{tasks:false,projectId:''},
            allowedReads:['list_assignments','list_collaboration_records'],allowedWrites:['submit_assignment'],expiresAt:clock()+3600000});
        }else grants.set(digest(token),{agent,write,reports,
          ...(body.assign===true?{assign:true}:{}),...(body.reminders===true?{reminders:true}:{}),
          ...(body.drafts===true&&reports?{drafts:true}:{}),expiresAt:clock()+3600000});
      }else fail(400,'无效的授权操作');
    }
    const writes=recent.all().filter(row=>validId(row.agent)&&(['submit_assignment','save_report_draft'].includes(row.action)||Number.isSafeInteger(row.number)&&
      ['create_task','record_progress','complete_task','close_task','assign_task'].includes(row.action)));
    return {writes,grants:[...grants.values()],...(token?{token}:{}),...(praxis?{praxis:praxis.status()}:{}),...(warning?{warning}:{})};
  }
  async function dispatch(req,paired=false){
    if(req.method!=='POST'||req.headers.cookie)fail(403,'仅支持独立工具授权');
    const match=/^Bearer ([\w-]{43})$/.exec(req.headers.authorization??'');
    if(!match)fail(401,'缺少 Agent 授权');
    const body=await readBody(req,65536);
    prune();
    const grant=paired?praxis?.authorize(match[1]):grants.get(digest(match[1]));
    if(!grant)fail(401,'Agent 授权已失效');
    if(body.method==='tools/list')return {tools:tools.tools(grant)};
    if(body.method==='tools/call')return tools.call(grant,body.name,body.arguments);
    fail(400,'无效的工具方法');
  }
  return {settings,dispatch,attach:server=>praxis?.attach(server,req=>dispatch(req,true)),
    clear:()=>grants.clear(),beforeRestore:()=>{void praxis?.revoke();}};
}
