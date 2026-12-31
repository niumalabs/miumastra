import {usesModel,runnerNames} from './employee-contract.mjs';
import {hermesRoles} from './hermes-local.mjs';
import {inTransaction} from './sqlite.mjs';
import {praxisAgent} from './praxis-credential.mjs';
import {allow,day,hashOf,str} from './sales-fields.mjs';
import {fail} from './workspace-request.mjs';

const progress=['进展','风险','下一步','需协调'];
const sections=keys=>keys.map(k=>k+'\n{'+k+'}').join('\n\n');
const layouts={
  owner:'{统计}\n\n'+sections(progress),
  lead:'{统计}\n\n'+sections(['需协调','风险','进展','下一步']),
  team:'{统计}\n\n项目分布\n{项目分布}\n\n'+sections(progress),
  client:'已验收事项\n{已验收事项}',
  custom:'本期工作\n{进展}\n\n需要支持\n{需协调}\n\n风险和应对\n{风险}\n\n后续安排\n{下一步}'
};
function layoutFor(audience){
  if(typeof audience!=='string'||!Object.hasOwn(layouts,audience))fail(400,'请选择汇报对象');
  return {defaultTemplate:layouts[audience],tokens:audience==='client'?['已验收事项']:[...progress,'统计','项目分布']};
}
export function validateLayout(audience,value){
  const {tokens}=layoutFor(audience);
  const template=str(value,2000,true).replace(/\r\n?/g,'\n');
  const used=new Set();
  const rest=template.replace(/\{([^{}]+)\}/g,(_,key)=>{
    if(!tokens.includes(key))fail(400,'请使用当前汇报对象允许的栏目');
    if(used.has(key))fail(400,'每个栏目只需插入一次');
    used.add(key);
    return '';
  });
  if(/[{}]/.test(rest)||!used.size)fail(400,'请插入至少一个完整的栏目，保留两侧的花括号');
  return template;
}

const channels=[
  {id:'manual',name:'手动交接',mode:'manual',agent:''},
  {id:'model',name:'罗盘内置模型',mode:'model',agent:''},
  {id:'praxis',name:'开物',mode:'mcp',agent:praxisAgent}
];
const roles=[
  ['follow','售前助理','提炼需求、未决事项和下一次拜访问题'],
  ['design','方案工程师','梳理方案架构、实施步骤、约束和待确认参数'],
  ['tender','投标助手','逐条核查应答偏差、证据缺口和风险'],
  ['test','技术验证助手','整理测试环境、指标、实测结果及缺失证据'],
  ['review','汇报助手','整理进展、风险、需协调事项和下一步']
].map(([id,name,instruction])=>({id,name,instruction}));
const stages=['线索','需求确认','方案交流','技术验证','投标','商务','成交','暂停','失单'];
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
function words(s){
  const text=normalize(s);
  return new Set([...Array.from(text.matchAll(/[a-z0-9]+/g),m=>m[0]),...Array.from(text.matchAll(/(?=(..))/gu),m=>m[1])]);
}
export function rankCards(rows,query){
  if(!query)return rows;
  const terms=words(query),exact=normalize(query);
  if(!exact)return [];
  return rows.map(r=>{
    const text=normalize([r.title,r.tags,r.body].join(' ')),index=words(text);
    const score=Number(text.includes(exact))*20+[...terms].filter(x=>index.has(x)).length;
    return {...r,score};
  }).filter(r=>r.score).sort((a,b)=>b.score-a.score);
}

// The existing backup and merge engines replicate audit_logs. Grants and API credentials never go here.
export function fieldStore(db,{catalog,modelSettings,clock=Date.now}){
  const rows=db.prepare("SELECT detail_json FROM audit_logs WHERE entity_type='fieldwork' AND operation=? ORDER BY occurred_at DESC,id");
  const read=db.prepare("SELECT detail_json FROM audit_logs WHERE entity_type='fieldwork' AND id=?");
  const save=db.prepare("INSERT INTO audit_logs VALUES(?,?,'fieldwork',?,?,?) ON CONFLICT(id) DO UPDATE SET occurred_at=excluded.occurred_at,detail_json=excluded.detail_json WHERE audit_logs.entity_type='fieldwork' AND audit_logs.operation=excluded.operation");
  const key=(kind,id)=>'field:'+kind+':'+id;
  const get=(kind,id)=>JSON.parse(read.get(key(kind,id))?.detail_json||'null');
  const list=kind=>rows.all('field_'+kind+'_v1').map(r=>JSON.parse(r.detail_json));
  function write(kind,id,data){
    const value={...data,id,updatedAt:clock(),version:hashOf([id,clock(),data,get(kind,id)?.version])};
    if(!save.run(key(kind,id),'field_'+kind+'_v1',id,value.updatedAt,JSON.stringify(value)).changes)fail(409,'编号冲突');
    return value;
  }
  function reportRules({audience}){
    const layout=layoutFor(audience),row=get('report_layout',audience);
    return {...layout,audience,version:row?.version||'',customized:!!row?.template,template:row?.template||layout.defaultTemplate};
  }
  function saveReportRules({audience,template,expectedVersion}){
    return inTransaction(db,()=>{
      const current=reportRules({audience});
      if(expectedVersion!==current.version)fail(409,'要求已更新，请复制修改内容后重新打开编辑');
      const next=validateLayout(audience,template);
      if(next!==current.template)write('report_layout',audience,{template:next===current.defaultTemplate?'':next});
      return reportRules({audience});
    });
  }
  const local=modelSettings?.assistHermes?[{id:'hermes',name:'Hermes · 本机',mode:'hermes',agent:'',roleIds:Object.keys(hermesRoles)}]:[];
  if(modelSettings?.assistRunner)for(const [id,name] of runnerNames)local.push({id,name,mode:id,agent:''});
  const channelList=()=>[...channels,...local,...list('channel').filter(r=>!r.archived)];
  const roleList=()=>{
    const active=new Set(channelList().map(c=>c.id));
    return [...roles,...list('role').filter(r=>!r.archived)].map(r=>{
      const pref=get('route',r.id);
      return {...r,modelKey:usesModel(pref?.channelId)?pref.modelKey||'':'',routeVersion:pref?.version||'',defaultChannel:active.has(pref?.channelId)?pref.channelId:'manual'};
    });
  };
  // Routing is only a default for new work. It never changes existing assignments or grants.
  function route({roleId,channelId,expectedVersion,modelKey=''}){
    return inTransaction(db,()=>{
      const role=roleList().find(r=>r.id===roleId);
      if(!role||!channelList().some(c=>c.id===channelId))fail(400,'岗位或渠道已停用');
      if(role.routeVersion!==expectedVersion)fail(409,'默认渠道已变化，请刷新后重试');
      if(channelId==='hermes'&&hermesRoles[roleId]!==role.name)fail(409,'此岗位未部署 Hermes 容器');
      if(modelKey&&(!usesModel(channelId)||!modelSettings?.employeeChoices?.().some(m=>m.key===modelKey)))fail(409,'模型不可用，请重新选择');
      return write('route',roleId,{channelId,modelKey});
    });
  }
  const activeCards=at=>list('card').filter(r=>!r.archived&&(!r.expiry||r.expiry>=at));
  function edit({kind,id,expectedVersion,requestId,archive=false,data}){
    if(!['client','deal','role','card','channel','report'].includes(kind)||!/^[-\w]{12,100}$/.test(str(requestId,100,true)))fail(400,'请核对操作');
    return inTransaction(db,()=>{
      const prev=id?get(kind,str(id,64,true)):null;
      if(id&&(!prev||prev.version!==expectedVersion))fail(409,'数据已变化，刷新后再编辑');
      if(prev&&archive===true)return write(kind,id,{...prev,archived:true});
      const name=()=>str(data.name,80,true);
      if(!data||typeof data!=='object')fail(400,'请填写内容');
      const duplicate=(k,field,value)=>list(k).some(r=>r.id!==id&&!r.archived&&normalize(r[field])===normalize(value));
      let row;
      if(kind==='client'){
        if(duplicate(kind,'name',name()))fail(409,'客户名称已存在');
        row={name:name(),contacts:str(data.contacts,2000),decisions:str(data.decisions,2000),industry:str(data.industry,120)};
      }else if(kind==='deal'){
        const projectId=str(data.projectId,240,true),clientId=str(data.clientId,64,true);
        if(!catalog.listProjects().some(p=>p.id===projectId)||!list('client').some(c=>c.id===clientId&&!c.archived))fail(400,'请选择客户和有效项目');
        if(!stages.includes(data.stage)||!/^\d{1,12}(\.\d{1,2})?$/.test(str(data.amount)||'0'))fail(400,'请核对阶段和预计金额');
        if(list(kind).some(r=>!r.archived&&r.id!==id&&r.projectId===projectId))fail(409,'项目已关联商机，请编辑原商机');
        row={projectId,clientId,amount:str(data.amount),stage:data.stage,competitors:str(data.competitors,1000),next:str(data.next,1000),due:day(data.due,true)};
      }else if(kind==='channel'){
        const agent=str(data.agent,40);
        if(!['manual','mcp'].includes(data.mode)||data.mode==='mcp'&&!/^[a-z][a-z0-9_-]{1,39}$/.test(agent))fail(400,'请填写有效的 MCP 客户端标识');
        if(channelList().some(c=>c.id!==id&&(c.name===name()||agent&&c.agent===agent)))fail(409,'渠道名称或标识已存在');
        row={name:name(),mode:data.mode,agent:data.mode==='manual'?'':agent};
      }else if(kind==='role'){
        if(roleList().some(c=>c.id!==id&&c.name===name()))fail(409,'岗位名称已存在');
        row={name:name(),instruction:str(data.instruction,1200,true)};
      }else if(kind==='card'){
        if(data.reviewed!==true)fail(400,'保存前请核对脱敏内容');
        const body=str(data.body,6000,true);
        if(duplicate(kind,'body',body))fail(409,'已存在相同内容，请直接复用');
        row={title:str(data.title,160,true),body,tags:str(data.tags,180),expiry:day(data.expiry,true),category:str(data.category,32,true),reviewed:true};
      }else{
        allow(data,['title','body','period','audience','sources','periodKey','audienceKey','projectId']);
        if(!Array.isArray(data.sources)||data.sources.length>500)fail(400,'请缩小汇报范围');
        row={title:str(data.title,160,true),body:str(data.body,70000,true),period:str(data.period,80),audience:str(data.audience,32),
          periodKey:str(data.periodKey,16),audienceKey:str(data.audienceKey,16),projectId:str(data.projectId,240),
          sources:data.sources.map(s=>({id:str(s.id,240,true),projectId:str(s.projectId,240),kind:str(s.kind,32),version:str(s.version,80),date:day(s.date),title:str(s.title,360)}))};
      }
      const target=id||hashOf([kind,requestId]).slice(0,32);
      if(!id&&get(kind,target))fail(409,'该次保存已处理，请刷新');
      return write(kind,target,row);
    });
  }
  return {edit,route,reportRules,saveReportRules,get,list,write,roleList,channelList,activeCards};
}
