import {createServer,connect} from 'node:tls';
import {hkdfSync} from 'node:crypto';
import {isIPv4} from 'node:net';
import {networkInterfaces} from 'node:os';
import {lookup} from 'node:dns/promises';

// There is no HTTP or general-purpose file service here. Only the two bound
// devices can speak this protocol. Do not allow certificate-only negotiation.
const suite='DHE-PSK-AES256-GCM-SHA384';
const tls={ciphers:suite,minVersion:'TLSv1.2',maxVersion:'TLSv1.2'};
const maxFrame=12*1024*1024;
const privateIp=ip=>isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const ipNumber=ip=>ip.split('.').reduce((v,p)=>(v<<8)+Number(p),0);
export function sameLan(nic,ip){
  if(!privateIp(ip)||!privateIp(nic.address)||!isIPv4(nic.netmask))return false;
  const mask=ipNumber(nic.netmask),host=ipNumber(ip)&~mask;
  return mask!==0&&host!==0&&host!==~mask&&((ipNumber(nic.address)^ipNumber(ip))&mask)===0;
}
export function lanInterfaces(){
  return Object.entries(networkInterfaces()).filter(([name])=>/^(en|eth|wl)\w+/.test(name))
    .flatMap(([,ips])=>ips).filter(n=>!n.internal&&sameLan(n,n.address));
}
async function localAddresses(name){
  if(!/^[a-z0-9][a-z0-9-]{0,62}$/i.test(name))return [];
  return (await lookup(name+'.local',{family:4,all:true})).map(n=>n.address);
}
const valid=n=>Number.isSafeInteger(n)&&n>=0;

// One outstanding batch in either direction. A receipt is emitted only after
// the shared SQLite merge commits. Reconnects resume at the durable cursor.
export function cloudLan({config,read,apply,onChange,clock,interfaces=lanInterfaces,resolve=localAddresses}){
  const {side,secret,device,peer}=config;
  const pair=side?[peer,device]:[device,peer];
  const key=Buffer.from(hkdfSync('sha256',Buffer.from(secret,'base64url'),Buffer.from(pair.join('/')),'niuma/lan/1',34));
  const port=50000+key.readUInt16BE(32)%10000,psk=key.subarray(0,32);
  const identity='niuma-sync-v1';
  const listeners=new Map(),sockets=new Set();
  let live,dialing,closed=false,attempt=0,round=0,remote,waiting,seq=0,seen=0,confirmed=0,confirmedAt=0,ms;
  let fallback=false,peerName,advertised=[],reconnect;
  function status(){
    return {connected:!!live,confirmed,confirmedAt,ms,fallback};
  }
  function send(frame){
    if(!live)return;
    const bytes=Buffer.from(JSON.stringify(frame));
    if(bytes.length>maxFrame){fallback=true;return;}
    const header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);
    live.write(Buffer.concat([header,bytes]));
  }
  function publish(){
    if(!live||!remote||waiting||seq<=remote.seen)return;
    const next=remote.seen+1;
    let data;
    try{data=read(next);}catch{/* A placeholder or large attachment uses the normal cloud path. */}
    if(!data){fallback=true;return;}
    fallback=false;waiting={seq:next,start:performance.now()};
    send({batch:next,data});
    if(fallback)waiting=undefined;
  }
  const announce=()=>send({seq,seen});
  function receive(packet){
    if(packet.batch!==undefined){
      if(!remote||!valid(packet.batch)||packet.batch>seen+1||packet.batch>remote.seq)throw Error();
      if(packet.batch===seen+1){
        const state=apply(packet.batch,packet.data);
        seq=state.seq;seen=state.seen;
      }
      announce();publish();return;
    }
    if(!valid(packet.seq)||!valid(packet.seen)||packet.seen>seq||packet.seen<confirmed||
      remote&&packet.seq<remote.seq)throw Error();
    remote=packet;
    if(packet.seen>confirmed){
      confirmed=packet.seen;confirmedAt=clock();
      if(waiting&&confirmed>=waiting.seq){
        ms=Math.round(performance.now()-waiting.start);
        waiting=undefined;
      }
      fallback=false;
    }
    if(packet.request)announce();
    publish();
  }
  function track(socket){
    sockets.add(socket);
    socket.on('error',()=>socket.destroy());
    socket.once('close',()=>{
      sockets.delete(socket);
      if(dialing===socket)dialing=undefined;
      if(live===socket){
        live=remote=waiting=undefined;fallback=false;
        if(!closed){
          onChange();
          if(side){
            clearTimeout(reconnect);
            reconnect=setTimeout(refresh,2000);
            reconnect.unref();
          }
        }
      }
    });
    socket.unref();
  }
  function ready(socket){
    if(closed||live||side&&!socket.authorized||socket.getCipher().name!==suite)return socket.destroy();
    live=socket;dialing=undefined;
    socket.setNoDelay();socket.setKeepAlive(true,15000);
    socket.setTimeout(70000,()=>socket.destroy());
    let frame,offset=0;
    const header=Buffer.alloc(4);
    socket.on('data',chunk=>{
      try{
        while(chunk.length&&live===socket){
          const target=frame||header;
          const size=chunk.copy(target,offset);
          chunk=chunk.subarray(size);offset+=size;
          if(offset<target.length)continue;
          offset=0;
          if(!frame){
            const length=header.readUInt32BE();
            if(!length||length>maxFrame)throw Error();
            frame=Buffer.alloc(length);
          }else{
            frame=undefined;
            receive(JSON.parse(target.toString()));
          }
        }
      }catch{socket.destroy();}
    });
    announce();onChange();
  }
  function listen(nic){
    const server=createServer({...tls,dhparam:'auto',handshakeTimeout:4000,
      pskCallback:(s,id)=>id===identity&&sameLan(nic,s.remoteAddress)?psk:null},s=>{
      track(s);ready(s);
    });
    server.maxConnections=4;
    server.on('connection',s=>{if(!sameLan(nic,s.remoteAddress))s.destroy();});
    server.on('error',()=>{if(listeners.get(nic.address)===server)listeners.delete(nic.address);server.close();});
    listeners.set(nic.address,server);
    server.listen({host:nic.address,port,exclusive:true});server.unref();
  }
  async function dial(nics,id){
    let hosts=[];
    try{hosts=await resolve(peerName);}catch{/* mDNS unavailable, try the encrypted heartbeat hint. */}
    if(closed||id!==attempt||live||dialing)return;
    const candidates=[...new Set([...hosts,...advertised])].filter(ip=>nics.some(n=>sameLan(n,ip)));
    if(!candidates.length)return;
    const host=candidates[round++%candidates.length];
    // The peer identity is the paired PSK. TLS is pinned to one DHE-PSK suite.
    const s=connect({...tls,host,port,localAddress:nics.find(n=>sameLan(n,host)).address,
      checkServerIdentity:()=>undefined,pskCallback:()=>({psk,identity})},()=>ready(s));
    dialing=s;track(s);s.setTimeout(4500,()=>s.destroy());
  }
  function refresh(manual=false){
    if(closed)return;
    let nics;
    try{nics=interfaces();}catch{nics=[];}
    if(live&&!nics.some(n=>n.address===live.localAddress&&sameLan(n,live.remoteAddress)))live.destroy();
    if(!side){
      for(const [ip,s] of listeners)if(!nics.some(n=>n.address===ip)){s.close();listeners.delete(ip);}
      for(const n of nics)if(!listeners.has(n.address))listen(n);
    }else if(!live&&!dialing&&nics.length)void dial(nics,++attempt).catch(()=>{});
    if(live){
      if(waiting&&performance.now()-waiting.start>15000)return live.destroy();
      send({seq,seen,request:manual});publish();
    }
  }
  const timer=setInterval(refresh,30000);timer.unref();
  function update(state,other,manual=false){
    const first=!peerName,changed=state.seq!==seq||state.seen!==seen;
    peerName=other.name||'Mac';
    const ips=Array.isArray(other.lan)?other.lan.slice(0,8).filter(privateIp):[];
    const moved=ips.join()!==advertised.join();
    advertised=ips;
    seq=state.seq;seen=state.seen;
    if(first||manual||moved&&!live)refresh(manual);
    else if(changed){announce();publish();}
    return side?[]:[...listeners.keys()].slice(0,8);
  }
  function stop(){
    closed=true;clearInterval(timer);clearTimeout(reconnect);
    for(const s of listeners.values())s.close();
    for(const s of sockets)s.destroy();
    live=undefined;
  }
  return {update,stop,status};
}
