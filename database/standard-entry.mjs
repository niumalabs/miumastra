// Native shell owns the lifetime of its child across upgrades. The bundled
// release is a first-run seed, never a reason to downgrade an updated Mac.
import {chmodSync,copyFileSync,cpSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {atomic,digest} from './cloud-files.mjs';
import {praxisHome,privateHome} from './praxis-credential.mjs';
import {localDesktopRelease} from './desktop-local-release.mjs';
import {currentRelease} from './update-install.mjs';
import {newer} from './update-feed.mjs';
import {supervise} from './update-supervisor.mjs';
import {createOnlineUpdate} from './online-update.mjs';

function ensure(path){
  if(!lstatSync(path,{throwIfNoEntry:false}))mkdirSync(path,{mode:0o700});
  privateHome(path);
}
function bridge(directory,script){
  const path=join(directory,'开物连接.zsh');
  const file=lstatSync(path,{throwIfNoEntry:false});
  if(file){
    if(!file.isFile()||file.uid!==process.getuid()||file.size>8192)return false;
    const previous=readFileSync(path,'utf8');
    if(!previous.includes('\n# NIUMA_MANAGED_PRAXIS=1\n'))return false;
    if(previous===script&&file.mode&0o100)return true;
  }
  atomic(path,script);
  chmodSync(path,0o700);
  return true;
}
export async function prepareStandard(support,contents){
  const root=join(support,'standard'),releases=join(root,'releases'),legacy=join(support,'launcher');
  for(const path of [support,root,releases])ensure(path);
  const workbench=join(contents,'Resources/workbench');
  const version=localDesktopRelease.version;
  const pointer=join(root,'active-release');
  let generation=existsSync(pointer)?await currentRelease(root):null;
  if(!generation||newer(version,generation.split('-')[0])){
    const id=version+'-'+digest(readFileSync(join(contents,'Info.plist'))).slice(0,12);
    const dest=join(releases,id);
    if(!existsSync(dest)){
      const tmp=mkdtempSync(join(root,'.seed-'));
      try{
        for(const file of ['node','NiumaCredential']){
          copyFileSync(join(contents,'Helpers',file),join(tmp,file));
          chmodSync(join(tmp,file),0o700);
        }
        cpSync(workbench,join(tmp,'workbench'),{recursive:true});
        renameSync(tmp,dest);
      }finally{rmSync(tmp,{recursive:true,force:true});}
    }
    privateHome(dest);
    atomic(pointer,id+'\n');
    generation=id;
  }
  privateHome(join(releases,generation));
  const script=readFileSync(join(workbench,'开物连接.zsh'),'utf8').replace('/牛马罗盘本地版/launcher"','/牛马罗盘本地版/standard"');
  if(!script.includes('/牛马罗盘本地版/standard"')||!bridge(root,script))throw Error('bridge');
  // Preserve a configured connector's old command path, not its terminal runtime.
  if(lstatSync(legacy,{throwIfNoEntry:false})){
    privateHome(legacy);
    if(existsSync(join(legacy,'开物连接.zsh')))bridge(legacy,script);
    const prefs=join(root,'online-update.json');
    if(!existsSync(prefs)&&existsSync(join(legacy,'online-update.json'))){
      let enabled=false;
      try{enabled=JSON.parse(readFileSync(join(legacy,'online-update.json'),'utf8')).enabled===true;}catch{}
      atomic(prefs,JSON.stringify({enabled}));
    }
  }
  return {root,generation};
}

async function main(){
  process.umask(0o077);
  const controls=createInterface({input:process.stdin,terminal:false});
  let current,announced=false,open=false;
  const abort=new AbortController();
  controls.on('close',()=>abort.abort());
  controls.on('line',command=>{
    if(command!=='OPEN'&&command!=='WAKE')return;
    if(current?.connected)current.send({command},()=>{});
    else if(command==='OPEN')open=true;
  });
  try{
    const contents=dirname(dirname(process.execPath));
    const {root,generation}=await prepareStandard(praxisHome(),contents);
    const pending=await createOnlineUpdate({root,generation,standard:true}).resume();
    return await supervise(root,45000,5000,{pending,signal:abort.signal,
      ready(child){
        current=child;
        if(!announced){announced=true;console.log('NIUMA_READY');}
        if(open){open=false;child.send({command:'OPEN'},()=>{});}
      },
      detached(){current=null;}
    });
  }finally{controls.close();process.stdin.pause();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().then(code=>{process.exitCode=code;}).catch(()=>{console.error('无法准备标准版程序目录');process.exitCode=1;});
}
