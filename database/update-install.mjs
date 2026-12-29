// Stage a separate immutable program directory. Never unpack into the active runtime or workspace.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {mkdir,mkdtemp,readFile,readdir,rename,rm,chmod,copyFile,lstat} from 'node:fs/promises';
import {download} from './update-feed.mjs';

const run=promisify(execFile);
const invoke=(cmd,args,extra={})=>run('/usr/bin/'+cmd,args,{timeout:90000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME,TMPDIR:process.env.TMPDIR},...extra});
export const generationPattern=/^\d+\.\d+\.\d+-[a-f0-9]{12}$/;
export async function currentRelease(root){
  const id=(await readFile(join(root,'active-release'),'utf8')).trim();
  if(!generationPattern.test(id))throw Error('active');
  return id;
}
async function unchangedSchema(oldDir,newDir){
  const paths=[oldDir,newDir].map(p=>join(p,'workbench/database/migrations'));
  const [a,b]=await Promise.all(paths.map(p=>readdir(p)));
  if(JSON.stringify(a.sort())!==JSON.stringify(b.sort()))throw Error('schema');
  for(const name of a){
    const [before,after]=await Promise.all(paths.map(p=>readFile(join(p,name))));
    if(!before.equals(after))throw Error('schema');
  }
}
export async function stageUpdate(root,previous,manifest,options={}){
  const releases=join(root,'releases');
  for(const path of [root,releases]){
    const info=await lstat(path);
    if(!info.isDirectory()||info.uid!==process.getuid()||info.mode&0o077)throw Error('permissions');
  }
  if(await currentRelease(root)!==previous)throw Error('changed');
  const tmp=await mkdtemp(join(root,'.update-'));
  const id=manifest.version+'-'+manifest.sha256.slice(0,12);
  try{
    const zip=join(tmp,'update.zip'),dir=join(tmp,'candidate'),unpacked=join(tmp,'unpacked');
    await download(manifest,zip,options);
    options.verifying?.();
    options.signal?.throwIfAborted();
    await invoke('ditto',['-x','-k',zip,unpacked]);
    const app=join(unpacked,'牛马罗盘本地版.app'),resources=join(app,'Contents/Resources');
    await invoke('codesign',['--verify','--deep','--strict',app]);
    const {stdout}=await run('/usr/libexec/PlistBuddy',['-c','Print NIUMAReleaseVersion',join(app,'Contents/Info.plist')]);
    if(stdout.trim()!==manifest.version)throw Error('version');
    await mkdir(dir,{mode:0o700});
    for(const file of ['node','NiumaCredential']){
      const dest=join(dir,file);
      await copyFile(join(app,'Contents/Helpers',file),dest);
      await chmod(dest,0o700);
      await invoke('codesign',['--verify','--strict',dest]);
    }
    await invoke('ditto',[join(resources,'workbench'),join(dir,'workbench')]);
    const bootstrap=join(dir,'workbench/database/update-supervisor.mjs');
    if(!(await lstat(bootstrap)).isFile())throw Error('invalid');
    await run(join(dir,'node'),['--check',bootstrap],{timeout:10000});
    for(const name of await readdir(resources))if(name.endsWith('-LICENSE.txt'))await copyFile(join(resources,name),join(dir,name));
    if(options.standard){
      // A desktop package must also contain a usable menu service and a bridge.
      for(const name of ['standard-backend.mjs','praxis-mcp.mjs']){
        const file=join(dir,'workbench/database',name);
        if(!(await lstat(file)).isFile())throw Error('invalid');
        await run(join(dir,'node'),['--check',file],{timeout:10000});
      }
    }
    await unchangedSchema(join(releases,previous),dir);
    options.signal?.throwIfAborted();
    await run(join(dir,'node'),[join(dir,'workbench/database/local-command-entry.mjs'),'--self-test'],
      {timeout:60000,env:{PATH:'/usr/bin:/bin',HOME:tmp,TMPDIR:'/private/tmp',NIUMA_LOCAL_GENERATION:id,NIUMA_UPDATE_TEST:'1'}});
    options.signal?.throwIfAborted();
    if(await currentRelease(root)!==previous)throw Error('changed');
    const dest=join(releases,id);
    try{await rename(dir,dest);}
    catch(e){
      if(!['EEXIST','ENOTEMPTY'].includes(e.code))throw e;
      await invoke('diff',['-rq',dir,dest]);
    }
    // Keep only the original signed archive for an offline restart. The extracted
    // directory by itself is never proof that a candidate is safe to launch.
    if(options.cache)await rename(zip,join(root,'pending-update.zip'));
    return id;
  }finally{await rm(tmp,{recursive:true,force:true});}
}
