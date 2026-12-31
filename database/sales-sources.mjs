import {allow,str} from './sales-fields.mjs';
import {fail} from './workspace-request.mjs';

const key=r=>r.kind+':'+r.id;
const address=r=>JSON.stringify([r.kind,r.id,r.position??null]);
const types=['meeting','message','task','project','progress','attachment'];
export function createSalesSources(assistant){
  function lookup({projectId='',q='',kind='',page=1,from='',until='',id='',position,unlinked=false,originalProgress=false},strict=false,includeSales=false,includeTasks=true,window){
    if(kind&&!(types.includes(kind)||includeSales&&['log','promise'].includes(kind))||id&&!kind||position!=null&&(!Number.isSafeInteger(position)||position<0||!id||kind!=='attachment'))
      fail(400,'请核对资料类型和段落编号');
    const manual=!strict&&unlinked&&['meeting','message'].includes(kind);
    const {items,...stats}=assistant.search({q,projectId:manual?'':projectId,kind,from,until,page},
      {source:true,window,includeSales,includeTasks,originalProgress,strict:strict||!manual,manualProject:manual?projectId:'',raw:true,ids:id?new Set([kind+':'+str(id,240,true)]):null,
        positions:position!=null?new Map([[id,position]]):null});
    const list=items.map(r=>{
      const body=r.body||r.title,term=q.trim().toLowerCase().split(/\s+/).find(t=>body.toLowerCase().includes(t));
      const start=term?Math.max(0,body.toLowerCase().indexOf(term)-60):0;
      return {id:r.id,kind:r.kind,title:r.title,date:r.date,...(window?{at:r.at}:{}),excerpt:body.slice(start,start+600),numbers:r.numbers,
        location:r.location||'',position:r.position,group:r.group,page:r.page,fingerprint:r.fingerprint,unlinked:!r.projects.length};
    });
    return {...stats,items:list};
  }
  // Resolve live bodies once per read, including different passages in the same file.
  // This cache is deliberately request-local so deleted sources never survive a refresh.
  function prepare(refs){
    const ids=new Set(),positions=new Map();
    if(!refs.length)return new Map();
    for(const r of refs){
      ids.add(key(r));
      if(r.kind==='attachment'){
        if(!positions.has(r.id))positions.set(r.id,new Set());
        positions.get(r.id).add(r.position);
      }
    }
    const rows=assistant.search({},{ids,positions,source:true,raw:true,all:true}).items;
    return new Map(rows.map(row=>[address(row),row]));
  }
  // Store a range and fingerprint, never a hidden second copy of inbox or meeting content.
  function resolve(projectId,refs,save=false,prepared,{withTime=false}={}){
    if(!Array.isArray(refs)||refs.length>8)fail(400,'每条记录最多选择 8 份资料');
    if(!refs.length)return [];
    const seen=new Set();
    for(const r of refs){
      if(save)allow(r,['kind','id','position','fingerprint','quote']);
      if(!types.includes(r?.kind)||!str(r.id,240,true)||seen.has(address(r))||
        r.position!=null&&(r.kind!=='attachment'||!Number.isSafeInteger(r.position)||r.position<0))fail(400,'请核对来源，同一段只选择一次');
      seen.add(address(r));
    }
    const rows=prepared??prepare(refs);
    return refs.map(r=>{
      const row=rows.get(address(r));
      const valid=row&&row.fingerprint===r.fingerprint&&row.position===r.position&&
        (row.projects.length?row.projects.every(p=>p===projectId)&&!row.mixed:!r.linked&&['meeting','message'].includes(row.kind));
      if(!valid){
        if(save)fail(409,'来源已变更、未建索引或不属于当前项目，请重新选择');
        return {kind:r.kind,id:r.id,stale:true};
      }
      const body=row.body||row.title;
      if(save){
        const quote=str(r.quote,700,true),start=body.indexOf(quote);
        if(start<0)fail(409,'引用必须是来源中的连续原文');
        return {kind:r.kind,id:r.id,position:r.position,fingerprint:r.fingerprint,linked:row.projects.length>0,start,length:quote.length};
      }
      if(!Number.isSafeInteger(r.start)||!Number.isSafeInteger(r.length)||r.length>700||r.start<0||r.length<=0||r.start+r.length>body.length)
        return {kind:r.kind,id:r.id,stale:true};
      return {kind:r.kind,id:r.id,position:r.position,fingerprint:r.fingerprint,quote:body.slice(r.start,r.start+r.length),
        location:row.location||'',title:row.title,date:row.date,...(withTime?{at:row.at}:{}),group:row.group,page:row.page,unlinked:!row.projects.length,stale:false};
    });
  }
  function meetingMinutes(projectId,id){
    const [meeting]=assistant.search({kind:'meeting',projectId},
      {source:true,strict:true,raw:true,ids:new Set(['meeting:'+id])}).items;
    if(!meeting)fail(404,'当前范围内找不到这份纪要');
    return meeting;
  }
  // A trusted slice for the local brief only. Public lookup always uses normal pagination.
  function briefWindow(projectId,until,kind,start,end){
    return lookup({projectId,kind,until,originalProgress:true},true,false,true,{start,end});
  }
  return {lookup,resolve,prepare,meetingMinutes,briefWindow};
}
