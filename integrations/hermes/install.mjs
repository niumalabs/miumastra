// Local opt-in only. Never run this during app startup, update, sync or package creation.
import {execFileSync} from 'node:child_process';
import {lstatSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {hermesRoles,validateContainer} from '../../database/hermes-local.mjs';

const root=process.argv[2];
if(!root||!lstatSync(root).isDirectory())throw Error('请指定现有本机工作区目录');
const docker=(...args)=>execFileSync('/usr/local/bin/docker',['--context','orbstack',...args],
  {encoding:'utf8',timeout:180000}).trim();
const base='nousresearch/hermes-agent:stable';
const digest='sha256:9f8dd7b15c93167a77a9fc0b72eca822d1ff35c322f5cdd0381c3bb18ca3d312';
const [upstream]=JSON.parse(docker('image','inspect',base));
if(upstream.Architecture!=='arm64'||!upstream.RepoDigests.some(r=>r.endsWith('@'+digest)))throw Error('请核对上游 ARM64 镜像版本');
const image=docker('build','--network=none','--pull=false','-q','--build-arg','BASE='+base,
  '-t','niuma-hermes:local',fileURLToPath(new URL('./image/',import.meta.url)));
if(!/^sha256:[a-f0-9]{64}$/.test(image))throw Error('构建镜像失败');
const containers={};
const names=docker('ps','-a','--format','{{.Names}}').split('\n');
const volumes=docker('volume','ls','-q').split('\n');
for(const id of Object.keys(hermesRoles)){
  const name='niuma-hermes-'+id,volume=name+'-home',label='com.niuma.hermes.role='+id;
  if(!volumes.includes(volume))docker('volume','create','--label',label,volume);
  const [info]=JSON.parse(docker('volume','inspect',volume));
  if(info.Labels?.['com.niuma.hermes.role']!==id||info.Driver!=='local'||Object.keys(info.Options||{}).length)throw Error('同名存储卷不属于此岗位');
  if(!names.includes(name)){
    if(docker('ps','-aq','--filter','volume='+volume))throw Error('岗位卷已被占用');
    const mount='type=volume,source='+volume+',target=/opt/data,volume-nocopy';
    docker('run','--rm','--user','0:0','--network','none','--read-only','--mount',mount,
      '--entrypoint','/bin/sh',image,'-ec','chown 10000:10000 /opt/data; chmod 700 /opt/data');
    docker('create','--name',name,'--hostname',name,'--init','--restart','unless-stopped','--network','none',
      '--cap-drop','ALL','--security-opt','no-new-privileges','--read-only','--pids-limit','160',
      '--cpus','1','--memory','1024m','--memory-swap','1024m','--tmpfs','/tmp:rw,nosuid,nodev,size=160m',
      '--label',label,'--env','NIUMA_ROLE='+id,'--mount',mount,image);
  }
  const [c]=JSON.parse(docker('inspect',name));
  if(!validateContainer(c,id,image))throw Error('已有实例的镜像或隔离设置不符，未替换 '+name);
  if(!c.State.Running)docker('start',c.Id);
  docker('exec',c.Id,'/bin/sh','-ec','test -x /opt/hermes/.venv/bin/python; mkdir -p /opt/data/workspace');
  containers[id]=c.Id;
  console.log(hermesRoles[id],name,c.Id.slice(0,12));
}
const file=join(root,'hermes-local.json');
const next=file+'.'+process.pid;
writeFileSync(next,JSON.stringify({version:1,image,containers})+'\n',{flag:'wx',mode:0o600});
renameSync(next,file);
