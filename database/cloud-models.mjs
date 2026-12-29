// Only the paired preferred Mac publishes. The heartbeat carries counters, never credentials.
import {validateModelSettings} from '../ai/model-settings.mjs';
import {digest} from './cloud-files.mjs';

const packetName='models-0';
const fingerprint=value=>digest(JSON.stringify(value));
const validVersion=n=>Number.isSafeInteger(n)&&n>0;

export function cloudModels(models,onChange){
  let state='off',version=0,conflict;
  function status(config){
    return {modelSharing:config.side?state!=='off'&&state!=='unsupported':!!config.shareModels,
      modelState:state,modelVersion:version};
  }
  function adopt(expected){
    if(!conflict||expected!==conflict.version)throw Error('配置已变化，请重新检查');
    return conflict;
  }
  function publish(files,config,remote,persist){
    const enabled=!!config.shareModels;
    if(!enabled&&!config.sentModels)return;
    if(enabled&&!remote){state='unsupported';return;}
    const data=enabled?validateModelSettings(models.snapshotForSync(),[],true):null;
    const hash=fingerprint(data);
    let sent=config.sentModels;
    // A missing file can be recreated without advancing the published version.
    if(sent?.hash===hash&&!files.present(packetName)){
      files.write(packetName,{owner:config.device,target:config.peer,version:sent.version,data});
    }else if(!sent||sent.hash!==hash){
      sent={version:(sent?.version||0)+1,hash,enabled};
      files.write(packetName,{owner:config.device,target:config.peer,version:sent.version,data});
      persist({sentModels:sent});
    }
    version=sent.version;
    if(enabled)state=remote.conflict?'remoteConflict':remote.ack===version&&remote.applied?'synced':'sending';
  }
  function receive(files,config,remote,persist,consent){
    const prior=config.receivedModels;
    if(!remote?.enabled){
      if(remote&&validVersion(remote.version)&&remote.version>(prior?.version||0))
        persist({receivedModels:{...prior,version:remote.version,disabled:true}});
      return;
    }
    version=remote.version;
    if(!validVersion(version)||prior&&(version<prior.version||version===prior.version&&prior.disabled))throw Error();
    const local=models.snapshotForSync(),hash=fingerprint(local);
    if(prior?.version===version&&prior.hash===hash){state='synced';return;}
    const packet=files.read(packetName);
    if(!packet||packet.version!==version){
      files.download(packetName);
      state='waiting';return;
    }
    if(packet.owner!==config.peer||packet.target!==config.device||!packet.data)throw Error();
    const data=validateModelSettings(packet.data,[],true),next=fingerprint(data);
    if(prior?.version===version&&prior.hash!==next)throw Error();
    if(hash!==next){
      const approved=consent?.version===version&&consent.local===hash&&consent.incoming===next;
      if(!approved&&(prior?.hash?prior.hash!==hash:local.providers.length)){
        state='conflict';conflict={version,local:hash,incoming:next};return;
      }
      models.save(data);
      onChange();
    }
    persist({receivedModels:{version,hash:next}});
    state='synced';
  }
  function exchange(files,config,peer,persist,consent){
    state='off';conflict=undefined;
    if(!models?.snapshotForSync)return;
    try{
      if(peer){
        if(config.side)receive(files,config,peer.models,persist,consent);
        else publish(files,config,peer.models,persist);
      }
    }catch{
      // Never propagate provider validation text or credentials into sync errors.
      state='error';
    }
    return config.side?{ack:config.receivedModels?.version||0,conflict:state==='conflict',applied:state==='synced'}:
      {version:config.sentModels?.version||0,enabled:!!config.sentModels?.enabled&&!!config.shareModels};
  }
  return {exchange,status,adopt,retrying:()=>['waiting','sending','error'].includes(state)};
}
