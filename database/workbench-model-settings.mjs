import {fail} from './workspace-values.mjs';
import {loadRunners} from './employee-runners.mjs';
// Configuration is independent of the stable workbench. Saving is offline;
// explicit connection tests send only the existing fixed model-test prompt.
import {checkConfig,statIfPresent} from './private-config.mjs';
import {localHermes} from './hermes-local.mjs';
import {join} from 'node:path';
import {createModelSettings} from '../ai/model-settings.mjs';
import {createModelGateway} from '../ai/model-gateway.mjs';

export function createWorkbenchModelSettings(workspace,{fetcher=fetch,record,clock,runnerDirectory=workspace}={}) {
  const dir=join(workspace,'model-settings');
  const path=join(dir,'report-ai.json');
  const hermes=localHermes(workspace),runners=loadRunners(runnerDirectory);
  const gateway=createModelGateway({fetcher,record,clock});
  let service,revision=0;
  function localConfig(create=false) {
    if(!statIfPresent(workspace)?.isDirectory())fail(409,'模型设置仅能用在独立工作区');
    checkConfig(path,create,{limit:1024*1024,folderError:'独立模型配置目录不安全',fileError:'独立模型配置文件不安全'});
    return service??=createModelSettings({dir,env:{},base:new URL('http://127.0.0.1'),fetcher:gateway.transport});
  }
  const status=()=>({...localConfig().status(true),isolatedSettings:true,automaticUse:false});
  const reportTarget=(kind,key)=>{
    const target=localConfig().explicit(kind,true,key);
    return target?{...target,target:revision+':'+target.target}:null;
  };
  const reportKind=kind=>['daily','weekly'].includes(kind);
  const automaticReportTarget=kind=>reportKind(kind)?localConfig().automaticTarget(kind):null;
  function invoke(kind,method,target,port,input,signal,automatic=false,key){
    const resolve=automatic?automaticReportTarget:reportTarget;
    const valid=()=>Boolean(target)&&resolve(kind,key)?.target===target;
    return gateway.run({feature:kind,port,signal,valid,status:!automatic&&reportKind(kind)?422:409},
      ()=>localConfig().service(kind,key)[method](input));
  }
  const assist=(kind,method)=>(target,port,input,signal)=>invoke(kind,method,target,port,input,signal);
  async function report(kind,method,target,port,input,signal,automatic=false){
    if(!reportKind(kind))fail(automatic?409:422,'报告类型无效');
    return invoke(kind,method,target,port,input,signal,automatic);
  }
  return {
    snapshotForSync:()=>localConfig().snapshotForSync(),revision:()=>revision,
    status,reportTarget,automaticReportTarget,busy:gateway.busy,
    automationTarget:kind=>['im','project'].includes(kind)?localConfig().automaticTarget(kind):null,
    assistMessage:assist('im','imTaskAssist'),
    assistHearing:assist('hearing','hearingEvidence'),
    employeeChoices:()=>localConfig().employeeChoices(),
    employeeDispatchTarget:key=>localConfig().automaticTarget('employee',key)?.target,
    runnerImage:runners?.image,
    assistRunner:runners&&((engine,target,port,input,signal,key,beforeSend)=>runners.execute(engine,input,signal,async(turn,stop)=>{
      await beforeSend(stop);
      return invoke('employee','agentTurn',target,port,turn,stop,false,key);
    })),
    assistHermes:hermes&&((target,port,input,signal,key,beforeSend)=>hermes(input,signal,async(prompt,stop)=>{
      await beforeSend(stop);
      return invoke('employee','hermesTurn',target,port,prompt,stop,false,key);
    })),
    assistEmployee:(target,port,input,signal,key)=>invoke('employee','fieldwork',target,port,input,signal,false,key),
    assistFieldwork:assist('daily','fieldwork'),
    assistWorkspace:assist('daily','workspaceAnswer'),
    assistBrief:assist('daily','workBrief'),
    assistAssignment:assist('project','directAssignment'),
    assistProject:assist('project','projectEvidence'),
    writeAutomaticReport:(kind,target,signal,input)=>report(kind,'writeWorkReport',target,65432,input,signal,true),
    writeManualReport:(kind,target,port,input,signal)=>report(kind,'writeWorkReport',target,port,input,signal),
    assistManualReport:(kind,target,port,input,signal)=>report(kind,'reportAssist',target,port,input,signal),
    save(payload){
      if(!payload||typeof payload!=='object'||Array.isArray(payload))fail(400,'模型设置无效');
      localConfig(true).save(payload,true);
      revision++;
      gateway.invalidate();
      return status();
    },
    async test(input,port,signal){
      if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.providerId!=='string'||typeof input.model!=='string')
        fail(400,'请选择要测试的模型');
      return gateway.run({feature:'test',port,signal},()=>localConfig().test(input));
    }
  };
}
