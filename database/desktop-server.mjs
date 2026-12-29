import {createICloudLibrary} from './icloud-library.mjs';
import {createCloudWorkspace} from './cloud-workspace.mjs';
import {createAgentAccess} from './agent-access.mjs';
import {localPraxisAccess} from './praxis-access.mjs';
import {createWorkspaceRunner} from './workspace-runner.mjs';
import {createWorkspaceAi} from './workspace-ai.mjs';
import {createWorkbenchDingtalk} from './workbench-dingtalk.mjs';
import {createWorkbenchWeixin} from './workbench-weixin.mjs';
import {createHearingSummaryService} from './hearing-summary-service.mjs';
import {createReportDeliverySettings} from './report-delivery-settings.mjs';
import {createReportBodyUpdate} from './report-body-update.mjs';
import {createWorkbenchHearingReceiver} from './workbench-hearing-receiver.mjs';
import {createWorkbenchLiveNotifications,deliverWorkbenchWechat} from './workbench-live-notifications.mjs';
import {createWorkbenchReportAutomation} from './workbench-report-automation.mjs';
import {makeManualReportMaterial,manualDailyNotes,materialSignature,renderManualReport} from './manual-report-material.mjs';
import {createWorkbenchManualReport} from './workbench-manual-report.mjs';
import {createWorkspaceHttpServer} from './workspace-http.mjs';

// Desktop builds never load the CLI, simulated receivers or model fixtures.
export function createDesktopServer(options={}){
  const {db,key,updates,clock=Date.now,frontendDirectory,workbenchDirectory,workspaceDirectory,
    localRelease=false,acceptance=false,tryout=false,...unknown}=options;
  if(Object.keys(unknown).length)throw Error('本地版不得启用联调或模拟调度');
  if(!workspaceDirectory||!(frontendDirectory||workbenchDirectory))throw Error('桌面版需要工作区和前端目录');
  return createWorkspaceHttpServer({db,key,updates,clock,frontendDirectory,workbenchDirectory,
    workspaceDirectory,localRelease,acceptance,tryout},desktopServices);
}

function desktopServices(options,shared){
  const {db,clock,workspaceDirectory,localRelease}=options;
  const {modelSettings,reports,notificationSettings}=shared;
  const reportSettings=createReportDeliverySettings(db,{clock});
  if(!localRelease)return {reportSettings,reportBody:createReportBodyUpdate(db,reports)};
  const agents=createAgentAccess(db,shared,clock,localPraxisAccess(options));
  const hearingReceiver=createWorkbenchHearingReceiver(db,{workspace:workspaceDirectory,clock});
  const manualMaterial=(kind,day)=>makeManualReportMaterial(reports,kind,day,
    reportSettings.templateFor(kind==='daily'||kind==='day'?'daily':'weekly'),period=>manualDailyNotes(db,reports,period),true);
  const reportBody=createReportBodyUpdate(db,reports,
    {manual:{material:manualMaterial,signature:materialSignature,render:renderManualReport}});
  const manualReport=createWorkbenchManualReport({reports,body:reportBody,material:manualMaterial,models:modelSettings,
    templates:reportSettings,clock});
  // Trial sessions support local tools and uploads without starting real receivers or jobs.
  if(options.tryout)return {
    agents,hearingReceiver,hearingImport:hearingReceiver.receiver,allowHearingTaskRead:true,
    reportSettings,reportBody,manualReport,
    attach(server){server.once('close',agents.clear);}
  };
  const hearingTarget=()=>modelSettings.reportTarget('hearing');
  const hearingSummary=
    createHearingSummaryService(db,{clock,timeoutMs:68000,resolveTarget:hearingTarget,assist:(input,signal,{target,port})=>modelSettings.assistHearing(target,port,input,signal)});
  const library=options.acceptance?null:createICloudLibrary({db,local:workspaceDirectory,clock});
  const cloud=options.acceptance?null:createCloudWorkspace({db,local:workspaceDirectory,clock,models:modelSettings,
    onModelChange(){invalidateReportAuthorization();automation.reset();},
    onRole(active){
      for(const channel of [personalWechat,personalDingtalk]){
        if(active)channel.boot();else channel.stop();
      }
    }});
  const primary=()=>!cloud||cloud.active();
  const automation=createWorkspaceAi(db,{workspace:workspaceDirectory,models:modelSettings,board:shared.board,clock,primary});
  const personalWechat=createWorkbenchWeixin(db,{workspace:workspaceDirectory,clock,receiver:automation,primary});
  const personalDingtalk=createWorkbenchDingtalk(db,{workspace:workspaceDirectory,clock,receiver:automation,primary});
  const reportAutomation=createWorkbenchReportAutomation(db,{workspace:workspaceDirectory,settings:reportSettings,models:modelSettings,wechat:personalWechat,reports,clock,
    send:(event,ref,signal)=>deliverWorkbenchWechat(personalWechat,event,ref,signal)});
  const suppressBrief=()=>{const plan=reportSettings.read();return !!(reportAutomation.describe().enabled&&plan.daily&&notificationSettings.read().clock===plan.dailyClock);};
  const liveNotifications=createWorkbenchLiveNotifications(db,{workspace:workspaceDirectory,wechat:personalWechat,clock,
    readPolicy:()=>{const policy=notificationSettings.schedulerPolicy();return suppressBrief()?{...policy,dailyBriefTime:null}:policy;}});
  const invalidateReportAuthorization=()=>{try{reportAutomation.invalidate();}catch{/* An invalid authorization already fails closed. */}};
  const gated=lane=>({start:lane.start,stop:lane.stop,tick:()=>primary()?lane.tick():undefined});
  const runner=createWorkspaceRunner({reports:gated(reportAutomation),reminders:gated(liveNotifications),ai:gated(automation)},{clock});
  function attach(server){
    if(cloud){
      server.once('listening',library.start);
      server.once('close',library.stop);
      server.once('listening',cloud.start);
      server.once('close',cloud.stop);
    }else{
      server.once('listening',personalWechat.boot);
      server.once('listening',personalDingtalk.boot);
    }
    server.once('close',personalWechat.stop);
    server.once('close',personalDingtalk.stop);
    server.once('close',agents.clear);
    server.once('listening',runner.start);
    server.once('close',runner.stop);
    server.stopReportAutomation=runner.stop;
  }
  return {attach,cloud,library,runner,updateIdle:()=>!runner.busy()&&!modelSettings.busy(),automation,agents,hearingReceiver,hearingImport:hearingReceiver.receiver,allowHearingTaskRead:true,
    hearingTarget,hearingSummary,personalWechat,personalDingtalk,reportSettings,
    reportAutomation,suppressBrief,liveNotifications,invalidateReportAuthorization,reportBody,manualReport};
}
