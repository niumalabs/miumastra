import {fail} from './workspace-values.mjs';
// The optional bridge receives local, explicit uploads. It has no polling or provider client.
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,rmSync} from 'node:fs';
import {writePrivateJson,checkConfig,statIfPresent,owned} from './private-config.mjs';
import {join} from 'node:path';
import {createPreviewHearingImport} from './preview-hearing-import.mjs';

const hash=value=>createHash('sha256').update(value).digest();
const format=/^hearing_[A-Za-z0-9_-]{43}$/u;

export function createWorkbenchHearingReceiver(db,{workspace,clock=Date.now}={}){
  const dir=join(workspace,'hearing-receiver');
  const file=join(dir,'authorization.json');
  function check(create=false) {
    const root=statIfPresent(workspace);
    if(!owned(root)||!root.isDirectory())fail(409,'听记接收仅支持独立的本机工作区');
    return checkConfig(file,create,{limit:512,secure:owned,folderError:'独立听记设置目录不可用',fileError:'独立听记设置文件不可用'});
  }
  function grant(){
    if(!check())return null;
    let saved;
    try{saved=JSON.parse(readFileSync(file,'utf8'));}catch{}
    if(!saved||saved.version!==1||!(/^[a-f0-9]{64}$/u.test(saved.digest))||!Number.isSafeInteger(saved.changedAt))
      fail(409,'独立听记设置无法读取；未启用接收');
    return saved;
  }
  const verifyLocalToken=value=>{
    if(typeof value!=='string'||!format.test(value))return false;
    const saved=grant();
    return Boolean(saved&&timingSafeEqual(hash(value),Buffer.from(saved.digest,'hex')));
  };
  // Count imported entities, not retries or the number of keys for one source.
  // Historical receipts include deleted items, and survive credential rotation.
  const receipts=db.prepare(`SELECT
    COUNT(DISTINCT CASE WHEN entity_type='meeting' THEN entity_id END) AS meetings,
    COUNT(DISTINCT CASE WHEN entity_type='task' THEN entity_id END) AS tasks,
    MAX(occurred_at) AS lastReceiptAt
    FROM audit_logs WHERE operation='desktop_hearing_import_v1' AND entity_type IN ('meeting','task')`);
  const status=()=>{
    const saved=grant();
    return {enabled:Boolean(saved),changedAt:saved?.changedAt??null,automaticSync:false,source:'external-agent',receipts:receipts.get()};
  };
  function change({action,confirmed}={}){
    if(confirmed!==true||!['issue','revoke'].includes(action))fail(400,'请先确认听记接收设置变更');
    if(action==='revoke'){
      if(check())rmSync(file);
      return status();
    }
    check(true);
    const token='hearing_'+randomBytes(32).toString('base64url');
    writePrivateJson(file,{version:1,digest:hash(token).toString('hex'),changedAt:clock()});
    return {...status(),token};
  }
  return {status,change,receiver:createPreviewHearingImport(db,{verifyLocalToken,clock,scoped:true})};
}
