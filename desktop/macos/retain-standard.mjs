// Final step of a verified local app swap. Never infer a rollback from its timestamp.
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {praxisHome} from '../../database/praxis-credential.mjs';
import {localDesktopRelease} from '../../database/desktop-local-release.mjs';
import {generationPattern} from '../../database/update-install.mjs';
import {installedApp,retainLocalUpgrade} from '../../database/standard-retention.mjs';

process.umask(0o077);
const [active,backup,...extra]=process.argv.slice(2),home=praxisHome();
if(!generationPattern.test(active)||!backup||extra.length)throw Error('需指定当前运行目录名和上一版完整回退包目录名');
const read=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:15000}).trim();
const pid=read('/usr/sbin/lsof',['-nP','-tiTCP:'+localDesktopRelease.port,'-sTCP:LISTEN']);
if(!/^\d+$/.test(pid)||read('/bin/ps',['-p',pid,'-o','comm='])!==join(home,'standard/releases',active,'node'))
  throw Error('当前运行的服务与预期版本不符');
read('/usr/bin/codesign',['--verify','--deep','--strict',installedApp]);
await retainLocalUpgrade(home,active,backup);
console.log('已核对当前版本',active,'与回退包',backup);
