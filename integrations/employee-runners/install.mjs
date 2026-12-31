import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,copyFileSync,mkdirSync,rmSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const [workspace,cache]=process.argv.slice(2);
if(!workspace||!lstatSync(workspace).isDirectory())throw Error('指定本机工作区目录');
const docker=(...a)=>execFileSync('/usr/local/bin/docker',['--context','orbstack',...a],{encoding:'utf8',timeout:240000}).trim();
const [base]=JSON.parse(docker('image','inspect','niuma-hermes:local'));
const prior=JSON.parse(readFileSync(join(workspace,'hermes-local.json'),'utf8'));
if(base.Architecture!=='arm64'||prior.image!==base.Id)throw Error('请先完成 Hermes 岗位环境验证');
const versions={
  'deepseek_harness_sdk-0.3.0rc2-py3-none-any.whl':'26539a9fdadfe8bd1335c660603f4f87714dac985fb54ae31fe5bff335138310',
  'deepseek_harness_runtime_bin-0.3.0rc2-py3-none-manylinux_2_28_aarch64.whl':'b6225ac93026a9ca7099cf0b16a14334d1204f22bf60c51b7424cf880d118361'
};
const dir=mkdtempSync(join(tmpdir(),'niuma-worker-'));
try{
  mkdirSync(join(dir,'wheels'));
  for(const [name,digest] of Object.entries(versions)){
    let data;
    if(cache)data=readFileSync(join(cache,name));
    else{
      const project=name.startsWith('deepseek_harness_sdk')?'deepseek-harness-sdk':'deepseek-harness-runtime-bin';
      const meta=await fetch('https://pypi.org/pypi/'+project+'/0.3.0rc2/json',{signal:AbortSignal.timeout(20000)}).then(r=>r.json());
      const url=new URL(meta.urls.find(item=>item.filename===name).url);
      if(url.origin!=='https://files.pythonhosted.org')throw Error('来源不符');
      data=Buffer.from(await fetch(url,{signal:AbortSignal.timeout(240000),redirect:'error'}).then(r=>r.arrayBuffer()));
    }
    if(createHash('sha256').update(data).digest('hex')!==digest)throw Error('SDK 校验失败');
    writeFileSync(join(dir,'wheels',name),data);
  }
  for(const name of ['Dockerfile','worker.py','office.py'])copyFileSync(new URL(name,import.meta.url),join(dir,name));
  const image=docker('build','--network=none','--pull=false','-q',dir);
  if(!/^sha256:[a-f0-9]{64}$/.test(image))throw Error('构建失败');
  const file=join(workspace,'employee-runners.json');
  writeFileSync(file,JSON.stringify({version:1,image})+'\n',{mode:0o600,flag:'wx'});
  console.log(image);
}finally{rmSync(dir,{recursive:true,force:true});}
