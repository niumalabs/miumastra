import {allow,str} from './sales-fields.mjs';
import {fail} from './workspace-request.mjs';

const key=r=>r.kind+':'+r.id;
const types=['meeting','message','task','project','progress','attachment'];
export function createSalesSources(assistant){
  function lookup({projectId='',q='',kind='',page=1,from='',until='',id='',position,unlinked=false},strict=false){
    if(kind&&!types.includes(kind)||id&&!kind||position!=null&&(!Number.isSafeInteger(position)||position<0||!id||kind!=='attachment'))
      fail(400,'请核对资料类型和段落编号');
    const manual=!strict&&unlinked&&['meeting','message'].includes(kind);
    const {items,...stats}=assistant.search({q,projectId:manual?'':projectId,kind,from,until,page},
      {source:true,strict:strict||!manual,raw:true,ids:id?new Set([kind+':'+str(id,240,true)]):null,
        positions:position!=null?new Map([[id,position]]):null});
    const list=items.filter(r=>!manual||!r.projects.length||r.projects.every(p=>p===projectId)).map(r=>{
      const body=r.body||r.title,term=q.trim().toLowerCase().split(/\s+/).find(t=>body.toLowerCase().includes(t));
      const start=term?Math.max(0,body.toLowerCase().indexOf(term)-60):0;
      return {id:r.id,kind:r.kind,title:r.title,date:r.date,excerpt:body.slice(start,start+600),numbers:r.numbers,
        location:r.location||'',position:r.position,fingerprint:r.fingerprint,unlinked:!r.projects.length};
    });
    return {...stats,items:list};
  }
  // Store a range and fingerprint, never a hidden second copy of inbox or meeting content.
  function resolve(projectId,refs,save=false){
    if(!Array.isArray(refs)||refs.length>8)fail(400,'每条记录最多选择 8 份资料');
    if(!refs.length)return [];
    const ids=new Set(),positions=new Map();
    for(const r of refs){
      if(save)allow(r,['kind','id','position','fingerprint','quote']);
      if(!types.includes(r?.kind)||!str(r.id,240,true)||ids.has(key(r))||
        r.position!=null&&(r.kind!=='attachment'||!Number.isSafeInteger(r.position)||r.position<0))fail(400,'请核对来源，每份资料只选择一次');
      ids.add(key(r));
      if(r.position!=null)positions.set(r.id,r.position);
    }
    const rows=assistant.search({},{ids,positions,source:true,raw:true,all:true}).items;
    return refs.map(r=>{
      const row=rows.find(x=>key(x)===key(r));
      const valid=row&&row.fingerprint===r.fingerprint&&row.position===r.position&&
        (row.projects.length?row.projects.every(p=>p===projectId):['meeting','message'].includes(row.kind));
      if(!valid){
        if(save)fail(409,'来源已变更、未建索引或不属于当前项目，请重新选择');
        return {kind:r.kind,id:r.id,stale:true};
      }
      const body=row.body||row.title;
      if(save){
        const quote=str(r.quote,700,true),start=body.indexOf(quote);
        if(start<0)fail(409,'引用必须是来源中的连续原文');
        return {kind:r.kind,id:r.id,position:r.position,fingerprint:r.fingerprint,start,length:quote.length};
      }
      if(!Number.isSafeInteger(r.start)||!Number.isSafeInteger(r.length)||r.length>700||r.start<0||r.length<=0||r.start+r.length>body.length)
        return {kind:r.kind,id:r.id,stale:true};
      return {kind:r.kind,id:r.id,position:r.position,fingerprint:r.fingerprint,quote:body.slice(r.start,r.start+r.length),
        location:row.location||'',title:row.title,date:row.date,unlinked:!row.projects.length,stale:false};
    });
  }
  return {lookup,resolve};
}
