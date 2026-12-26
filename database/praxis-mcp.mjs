// Dedicated Mac stdio entry. No credentials in the MCP configuration, shell,
// environment, stderr or stdout. A revoked connection cannot pick up a new ID.
import {serve} from './mcp-stdio.mjs';
import {createPraxisClient} from './praxis-transport.mjs';
import {localDesktopRelease} from './desktop-local-release.mjs';
import {macCredential,matches,praxisHome,readPairing} from './praxis-credential.mjs';

async function main(){
  const home=praxisHome(),credential=macCredential(),record=readPairing(home);
  if(!credential||!record)throw Error('NO_APPROVAL');
  const secret=await credential('read',record.id);
  try{
    if(!matches(record,secret)||readPairing(home)?.id!==record.id)throw Error('NO_APPROVAL');
    const bridge=createPraxisClient(home,secret.toString('base64url'));
    return serve(bridge,{name:'niuma-workbench',version:localDesktopRelease.version});
  }finally{secret.fill(0);}
}
main().catch(()=>{
  console.error('未能读取开物长期授权。请在「牛马罗盘 → 个人设置 → Agent 接入」核对授权并解锁本机钥匙串。');
  process.exitCode=1;
});
