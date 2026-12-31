// Inspect only the five registered IDs. Never read user files or change customer data.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {hermesRoles,validateContainer} from '../../database/hermes-local.mjs';

const docker=(...args)=>execFileSync('/usr/local/bin/docker',['--context','orbstack',...args],{encoding:'utf8',timeout:15000}).trim();
const {containers,image}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const workers=Object.keys(hermesRoles);
const marker='/opt/data/workspace/.probe-'+randomUUID();
const created=[];
try{
  for(const role of workers){
    const id=containers[role];
    assert.match(id,/^[a-f0-9]{64}$/);
    const [c]=JSON.parse(docker('inspect',id));
    assert.ok(c.State.Running&&c.Id===id&&validateContainer(c,role,image));
    assert.equal(c.HostConfig.RestartPolicy.Name,'unless-stopped');
    assert.equal(c.HostConfig.Memory,1024**3);
    assert.equal(c.HostConfig.NanoCpus,1e9);
    assert.equal(docker('ps','-aq','--no-trunc','--filter','volume='+c.Mounts[0].Name),id);
    docker('exec',id,'/bin/sh','-ec',
      'test "$(id -u)" = 10000; test ! -e /var/run/docker.sock; test ! -e "$1"; set -C; printf %s "$NIUMA_ROLE" > "$1"','verify',marker);
    created.push(id);
  }
  // Only restart when explicitly requested during initial staging.
  if(process.argv.includes('--restart-stage'))docker('restart','--time','2',...created);
  for(const role of workers){
    const id=containers[role];
    const check=docker('exec',id,'/bin/sh','-ec',
      'test "$(ls /sys/class/net)" = lo; test ! -w /opt/niuma/worker.py; cat "$1"','verify',marker);
    assert.equal(check,role);
    console.log(hermesRoles[role],id.slice(0,12),'独占卷、无外网、非特权用户、同路径读写隔离通过');
  }
}finally{
  for(const id of created)docker('exec',id,'/usr/bin/unlink',marker);
}
