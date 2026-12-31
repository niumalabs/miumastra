import {fail,jsonDigest} from './workspace-values.mjs';
import {createChannelOwner} from './channel-owner.mjs';
// Independent user-controlled session. Boot restores only the locally enabled
// receiver. Only the provider transport can supply inbound envelopes.
import {readFileSync} from 'node:fs';
import {writePrivateJson,checkConfig,statIfPresent} from './private-config.mjs';
import {join} from 'node:path';
import {createWeixin} from '../weixin.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {createIntakeAutomation} from './intake-automation.mjs';
import {channelScope,createTrustedChannelIntake} from './trusted-channel-intake.mjs';

export function createWorkbenchWeixin(db,{workspace,receiver,primary=()=>true,clock=Date.now,fetcher=fetch}={}) {
  const directory=join(workspace,'bound-channel');
  const file=join(directory,'weixin.json');
  let current={},activeFrom=0,pairing=null;
  function verify(create=false){
    const root=statIfPresent(workspace);
    if(!root?.isDirectory()||root.mode&0o077)fail(409,'渠道需要权限受限的独立工作区');
    return checkConfig(file,create,{limit:512*1024,folderError:'独立渠道配置目录不安全',fileError:'独立渠道配置文件不安全'});
  }
  if(verify()){
    try{current=JSON.parse(readFileSync(file,'utf8'));if(!current||typeof current!=='object'||Array.isArray(current))throw Error();}
    catch{fail(409,'无法读取独立渠道配置，未启动接收');}
  }
  const owner=createChannelOwner();
  function requirePrimary(){
    if(primary())return;
    if(pairing)stop();
    fail(409,'请在主设备设置微信接收');
  }
  const identity=account=>({channel:'weixin',account:account.user,bot:account.bot});
  const store={
    read:()=>structuredClone(current),
    write(fn){
      verify(true);
      const next=structuredClone(current);
      fn(next);
      if(next.weixin&&!current.weixin){
        // The device may have lost its role while waiting for phone confirmation.
        requirePrimary();
        next.enabledFrom=activeFrom;next.receiveEnabled=true;
      }
      if(!next.weixin){delete next.enabledFrom;delete next.receiveEnabled;}
      const persist=()=>{
        writePrivateJson(file,next);
        current=next;
      };
      if(next.weixin&&!current.weixin)owner.claim(identity(next.weixin),persist);
      else persist();
    }
  };
  const intake=receiver??createIntakeAutomation(db,{clock}),commands=createWorkspaceAdapters(db,{clock});
  let outgoing=Promise.resolve();
  const provider=createWeixin({store,fetcher,async receiveBatch(account,messages,signal){
    // Returning normally commits the provider cursor for the entire batch.
    // Retry from the previous cursor if the lease expires between two messages.
    // The intake ledger deduplicates any prefix that was already committed.
    const checkOwner=()=>{
      signal.throwIfAborted();
      if(!activeFrom||!primary())fail(409,'主设备状态发生变化，等待恢复后继续接收');
    };
    checkOwner();
    const replies=[];
    const expected=deliveryBinding()?.ref;
    const ingest=createTrustedChannelIntake({binding:identity(account),enabledFrom:activeFrom,
      async receive(event){
        const result=await owner.receive(intake.receive,event);
        if(result.state==='command'&&!result.command.suppressDelivery&&expected)replies.push(event);
        return result;
      },clock});
    let added=0;const context=[];
    for(const message of messages){
      checkOwner();
      const result=await ingest(message);
      if(result.state!=='ignored')context.push(message);
      if(['created','review','command'].includes(result.state))added++;
    }
    return {added,context,replies,expected};
  },async afterReceive({replies,expected},signal){
    for(const event of replies??[]){
      if(signal.aborted||deliveryBinding()?.ref!==expected||!deliveryBinding()?.ready)break;
      await commands.deliverWechatReceipt(event,{send:body=>sendQueued(body,expected,signal)});
    }
  }});
  const status=()=>activeFrom?provider.status():current.weixin?{state:'paused',outbound:'unbound',...(owner.issue()?{issue:owner.issue()}:{})}:{state:'unbound',outbound:'unbound'};
  function deliveryBinding(){
    const account=current.weixin;
    if(!account||typeof account.user!=='string'||typeof account.bot!=='string')return null;
    const ref=jsonDigest([account.bot,account.user]);
    return {ref,ready:Boolean(primary()&&activeFrom&&current.receiveEnabled===true&&status().outbound==='ready')};
  }
  function sendQueued(body,expected,signal,requireReady=true){
    const promise=outgoing.then(()=>{
      const live=deliveryBinding();
      if(signal?.aborted||!primary()||!activeFrom||!live||live.ref!==expected||requireReady&&!live.ready)fail(409,'微信回复连接未就绪');
      return provider.sendToSelf(body);
    });
    outgoing=promise.catch(()=>{});
    return promise;
  }
  const confirm=body=>{
    if(body?.handoffConfirmed!==true||Object.keys(body).some(key=>key!=='handoffConfirmed'))fail(409,'请先确认连接操作');
  };
  function stop(){pairing=null;activeFrom=0;provider.stop();owner.release();}
  function pause(){
    if(current.weixin&&current.receiveEnabled!==false)store.write(next=>{next.receiveEnabled=false;});
    stop();return status();
  }
  function activate(){
    if(!primary())fail(409,'请在主设备启用接收');
    owner.claim(identity(current.weixin),()=>{
      if(current.receiveEnabled!==true)store.write(next=>{next.receiveEnabled=true;});
    });
    activeFrom=current.enabledFrom;
    provider.start();
  }
  function boot(){
    if(!activeFrom&&current.weixin&&current.receiveEnabled===true&&Number.isSafeInteger(current.enabledFrom)&&current.enabledFrom>0){
      try{activate();}catch(error){if(!error.channelIssue)throw error;}
    }
    return status();
  }
  return {
    status,pause,boot,stop,deliveryBinding,
    dispatchBindingSince:()=>current.enabledFrom,
    dispatchBinding(){
      if(!primary()||!activeFrom||!current.weixin||current.receiveEnabled!==true)return null;
      return channelScope(identity(current.weixin));
    },
    sendScheduled(body,expected,signal){
      const target=deliveryBinding();
      if(target?.ref!==expected||!target?.ready)fail(409,'微信推送连接未就绪');
      return sendQueued(body,expected,signal);
    },
    async begin(body){
      requirePrimary();
      confirm(body);
      if(current.weixin)fail(409,'已有绑定，请继续接收或先在本工作台断开');
      if(pairing?.starting)fail(409,'正在申请二维码，请稍后再试');
      const attempt=pairing={starting:true,id:null};
      activeFrom=clock();
      try{
        const result=await provider.begin();
        if(pairing!==attempt)fail(409,'扫码请求已取消');
        requirePrimary();
        attempt.starting=false;attempt.id=result.id;
        return result;
      }catch(e){if(pairing===attempt)stop();throw e;}
    },
    async resume(body){
      requirePrimary();
      confirm(body);
      if(!current.weixin)fail(409,'请先扫码绑定');
      if(!Number.isSafeInteger(current.enabledFrom)||current.enabledFrom<=0)fail(409,'无法证明此绑定的启用时间，请重新确认独立绑定');
      if(!activeFrom)activate();
      return status();
    },
    async poll(body){
      requirePrimary();
      if(!activeFrom)fail(409,'尚未确认单端接入');
      if(!body||Object.keys(body).some(key=>!['id','pin'].includes(key)))fail(400,'无效扫码状态请求');
      const attempt=pairing;
      if(!attempt||!attempt.id||body.id!==attempt.id)return {status:'expired'};
      let result;
      try{result=await provider.poll(body);}
      catch(error){if(error.channelIssue&&pairing===attempt)stop();throw error;}
      if(pairing===attempt)requirePrimary();
      if(pairing===attempt&& !['wait','scanned','pin'].includes(result.status)){
        pairing=null;
        if(result.status!=='confirmed'&&!current.weixin)stop();
      }
      return result;
    },
    cancel(body){
      if(pairing?.id&&body?.id===pairing.id){provider.cancel(body.id);pairing=null;if(!current.weixin)stop();}
      return {ok:true};
    },
    disconnect(){const state=provider.disconnect();stop();return state;},
    send(body){if(!activeFrom)fail(409,'请先手动开启接收');return sendQueued(body,deliveryBinding()?.ref,undefined,false);}
  };
}
