import {createSalesRecords,codeFor,receiptCodes} from './sales-records.mjs';
import {createSalesSources} from './sales-sources.mjs';
import {createSalesBrief} from './sales-brief.mjs';
import {hashOf,str} from './sales-fields.mjs';
import {inTransaction} from './sqlite.mjs';
import {fail,readBody} from './workspace-request.mjs';

export function createSalesService(db,services){
  const {assistant,documents}=services;
  const sources=createSalesSources(assistant);
  const records=createSalesRecords(db,{...services,sources});
  const brief=createSalesBrief(db,{...services,sources,records});
  function matchReceipt({text,projectId}){
    const codes=receiptCodes(str(text,8000,true));
    const matches=records.all(projectId?records.project(projectId).id:'').filter(r=>r.kind==='assignment'&&r.data.target==='person'&&!r.archived&&codes.includes(codeFor(r.id)));
    if(codes.length!==1||matches.length!==1)fail(409,'请核对回执中的单个协作编号和原项目');
    return {projectId:matches[0].projectId,id:matches[0].id,code:codes[0],title:matches[0].title,version:matches[0].version};
  }
  function clauses({id,digest,projectId,page=1,q=''}){
    records.project(projectId);
    const file=documents.get(id,projectId);
    if(file.digest!==digest)fail(409,'文件版本已变化，请重新选择');
    if(!Number.isSafeInteger(page)||page<1)fail(400,'请核对页码');
    const needle=str(q).toLowerCase(),items=[];
    const imported=new Set(records.all(projectId).filter(r=>r.kind==='bid'&&!r.archived).map(r=>hashOf([r.data.origin,r.data.clause])));
    for(const part of documents.parts(id,digest)){
      const lines=part.text.split(/[\n；]|(?<=。)(?=[★▲\d])/u);
      for(const raw of lines){
        const clause=raw.trim();
        if(clause.length<3||!clause.toLowerCase().includes(needle))continue;
        const level=/[★*]|必须|务必|不得|实质性|否决|废标|无效投标|强制|资格要求/u.test(clause)?'mandatory':
          /▲|加分|评分|得分|分值|\d+\s*分/u.test(clause)?'scored':'general';
        if(!needle&&level==='general'&&!/应|提供|需|支持|要求|具备|满足|不[低少高超过]|至少|≥|≤/u.test(clause))continue;
        const origin=(file.name+' · '+part.location).slice(0,400);
        items.push({clause,level,origin,position:part.position,imported:imported.has(hashOf([origin,clause])),
          key:hashOf([id,digest,part.position,clause])});
      }
    }
    return {items:items.slice(20*(page-1),20*page),total:items.length,page,pages:Math.ceil(items.length/20)};
  }
  function importClauses(input){
    if(!Array.isArray(input.keys)||!input.keys.length||input.keys.length>20||new Set(input.keys).size!==input.keys.length)fail(400,'请勾选本页的条款');
    return inTransaction(db,()=>{
      const {items}=clauses(input);
      const ids=[];
      for(const key of input.keys){
        const row=items.find(r=>r.key===key);
        if(!row||row.clause.length>5000)fail(409,'原文过长或已变化，请重新选择');
        if(row.imported)continue;
        const attachment=sources.lookup({id:input.id,projectId:input.projectId,kind:'attachment',position:row.position}).items[0];
        if(!attachment)fail(409,'请核对文件与项目');
        const {record}=records.write({kind:'bid',requestId:hashOf(['clause',input.projectId,key,input.requestId]),projectId:input.projectId,
          title:row.clause.slice(0,90),data:{clause:row.clause,origin:row.origin,level:row.level,deviation:'unanswered'},
          refs:[{kind:'attachment',id:input.id,fingerprint:attachment.fingerprint,position:row.position,quote:row.clause.slice(0,600)}]});
        ids.push(record.id);
      }
      return {ids};
    });
  }
  function saveWeek({kind,day,body,expectedRevision,selection}){
    if(kind!=='weekly'||!Array.isArray(selection)||selection.length>400||new Set(selection).size!==selection.length)fail(400,'请核对周报引用范围');
    return inTransaction(db,()=>{
      const draft=services.reports.getReport(kind,day);
      const snapshots=new Map((draft?.items??[]).map(r=>[r.itemKey,r]));
      const current=brief.weekly({date:day});
      const chosen=new Set(selection);
      for(const s of current.sections){
        s.origins.forEach((origin,i)=>{
          if(!chosen.delete(origin.token))return;
          const itemKey='sales-weekly:'+origin.token;
          snapshots.set(itemKey,{itemKey,taskId:origin.taskId||null,snapshot:{origin,section:s.title,text:s.lines[i]}});
        });
      }
      if(chosen.size)fail(409,'售前来源已更新，请刷新并核对周报素材。');
      return services.reports.saveReport({kind,day,body,expectedRevision,items:[...snapshots.values()]});
    });
  }
  return {records,sources,...brief,matchReceipt,clauses,importClauses,saveWeek};
}

export function registerSalesRoutes(routes,{sales,documents},sessions,employees){
  const commands={
    workspace:input=>{
      const view=sales.workspace(input);
      for(const r of view.items)if(r.kind==='assignment')r.execution=employees?.state(r);
      return view;
    },focus:sales.focus,weekly:sales.weekly,suggest:sales.records.suggest,history:sales.records.history,
    purge:sales.records.purge,
    write:input=>{
      const result=sales.records.write(input);
      if(input.action==='delete'&&!result.replayed)employees?.cancel(input.id,input.expectedVersion);
      return result;
    },'brief-page':sales.briefPage,sources:sales.sources.lookup,'match-receipt':sales.matchReceipt,
    'documents/list':documents.list,'documents/read':documents.read,'documents/index':documents.index,'documents/remove':documents.remove,
    'documents/clauses':sales.clauses,'documents/import':sales.importClauses
  };
  for(const [name,command] of Object.entries(commands)){
    routes.set('/api/sales/'+name,async({req,send,token,searchParams})=>{
      if(req.method!=='POST'||searchParams.size)fail(400,'请通过工作台提交');
      const data=await readBody(req,name==='documents/index'?10*1024*1024:128*1024);
      if(!sessions.active(token))fail(401,'请重新打开工作台');
      return send(200,command(data));
    });
  }
}
