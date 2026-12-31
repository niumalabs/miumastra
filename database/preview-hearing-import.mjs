import {hearingRecord,validHearingKey as key,validHearingTask} from './hearing-input.mjs';
import {fail} from './workspace-values.mjs';
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {hearingTaskTitle} from './task-service.mjs';
import {inTransaction} from './sqlite.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const digest=value=>hash(JSON.stringify(value));
const required=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max;
const tokenPattern=/^preview_[A-Za-z0-9_-]{32,128}$/;
export const hearingImportRoutes=new Map([['/api/collab/hearing/records','record'],['/api/collab/hearing/tasks','task']]);

export function createPreviewHearingImport(db,{token,ownerKey,clock=Date.now,scoped=false,verifyLocalToken}={}) {
  const local=typeof verifyLocalToken==='function';
  if(token===undefined&&!local) return null;
  if(!local&&(typeof token!=='string'||!tokenPattern.test(token)||token===ownerKey)) throw Error('听记预览需要独立的 NIUMA_PREVIEW_HEARING_TOKEN（preview_ 前缀加 32–128 位随机字符）');
  const proof=local?null:Buffer.from(hash(token),'hex');
  const adapter=createWorkspaceAdapters(db,{clock});
  const getMeeting=db.prepare('SELECT id,deleted_at FROM meetings WHERE id=?');
  const getTask=db.prepare('SELECT id,status,deleted_at,updated_at FROM tasks WHERE id=?');
  const scope=local?'desktop-hearing-import-v1':'preview-hearing-import-v1';
  const receiptOperation=local?'desktop_hearing_import_v1':'preview_hearing_import_v1';
  const getReceipt=db.prepare('SELECT entity_id,detail_json FROM audit_logs WHERE id=? AND operation=?');
  const putReceipt=db.prepare('INSERT INTO audit_logs(id,operation,entity_type,entity_id,occurred_at,detail_json) VALUES(?,?,?,?,?,?)');
  const findEntityReceipt=db.prepare('SELECT detail_json FROM audit_logs WHERE operation=? AND entity_type=? AND entity_id=? LIMIT 1');
  const findRecordSource=db.prepare(`SELECT entity_id FROM audit_logs WHERE operation=? AND entity_type='meeting'
    AND json_extract(detail_json,'$.originalSource')=? LIMIT 1`);
  const findTaskPayload=db.prepare(`SELECT DISTINCT entity_id FROM audit_logs WHERE operation=? AND entity_type='task'
    AND json_extract(detail_json,'$.recordId')=? AND json_extract(detail_json,'$.payload')=? LIMIT 2`);
  const guard=(req,port)=>{
    if([64034,64035,4177].includes(port)||req.headers.origin!==undefined||req.headers.cookie!==undefined||
      Object.keys(req.headers).some(name=>name.startsWith('sec-fetch-'))) fail(403,local?'仅允许本机服务接收听记':'仅允许独立预览中的服务端导入');
    if(local){
      const supplied=req.headers.authorization?.match(/^Bearer (hearing_[A-Za-z0-9_-]{43})$/u)?.[1];
      if(!verifyLocalToken(supplied))fail(401,'听记接收授权无效');
      return;
    }
    const supplied=req.headers.authorization?.match(/^Bearer (preview_[A-Za-z0-9_-]{32,128})$/)?.[1];
    if(!supplied||!timingSafeEqual(proof,Buffer.from(hash(supplied),'hex'))) fail(401,'听记预览导入授权无效');
  };
  function normalized(kind,b) {
    if(!key(b.idempotencyKey)||!required(kind==='task'?hearingTaskTitle(b.title):b.title,120)) fail(400,'无效的导入键或任务标题');
    if(kind==='record')return hearingRecord(b,required,{canonical:true,invalid:'无效的听记记录',invalidUrl:'原始听记链接无效'});
    const dueDate=b.dueDate??'';
    if(!validHearingTask(b)||scoped&&!key(b.recordId))fail(400,'仅接受已确认且内容有效的听记待办');
    return {title:b.title.trim(),recordId:b.recordId?.trim()??'',assignee:b.assignee?.trim()??'',notes:b.notes?.trim()??'',
      sourceRef:b.sourceRef?.trim()??'',projectName:b.projectName?.trim()??'',listName:b.listName?.trim()??'',dueDate};
  }
  function result(kind,id,httpStatus) {
    const row=(kind==='record'?getMeeting:getTask).get(id);
    if(!row||row.deleted_at!==null) fail(410,'来源或任务已删除，停止同步');
    if(kind==='record') return {httpStatus,body:{id}};
    const status=row.status==='done'?'completed':row.status==='closed'?'cancelled':'imported';
    return {httpStatus,body:{id,status,updated:new Date(row.updated_at).toISOString(),taskCreated:true}};
  }
  function write(kind,b) {
    const input=normalized(kind,b), payload=digest(input);
    const receiptId=(local?'desktop-hearing:':'preview-hearing:')+digest([kind,b.idempotencyKey]);
    return inTransaction(db,()=>{
      if(kind==='task'&&input.recordId) {
        const meeting=getMeeting.get(input.recordId);
        if(!meeting||scoped&&!findEntityReceipt.get(receiptOperation,'meeting',input.recordId)) fail(400,'听记记录不存在');
        if(meeting.deleted_at!==null) fail(410,'会议纪要已删除，停止同步');
      }
      const receipt=getReceipt.get(receiptId,receiptOperation);
      if(receipt) {
        if(JSON.parse(receipt.detail_json).payload!==payload) fail(409,'同一导入键已用于不同内容');
        return result(kind,receipt.entity_id,200);
      }
      let imported;
      const originalSource=kind==='record'&&input.sourceUrl?hash(input.sourceUrl):null;
      if(kind==='record') {
        // A user can replace the display link without losing the import identity.
        const prior=originalSource&&findRecordSource.get(receiptOperation,originalSource);
        imported=prior?{state:'duplicate',recordId:prior.entity_id}:adapter.acceptMeetingRecord({id:randomUUID(),key:b.idempotencyKey,...input});
      }
      else {
        // A new key for the same confirmed item must survive a local rename or deletion.
        const prior=input.recordId?findTaskPayload.all(receiptOperation,input.recordId,payload):[];
        if(prior.length>1)fail(409,'同一听记待办有多条历史记录，请核对');
        const notes=[input.assignee&&'负责人：'+input.assignee,input.sourceRef&&'听记来源：'+input.sourceRef,input.notes].filter(Boolean).join('\n');
        imported=prior.length?{state:'duplicate',task:{id:prior[0].entity_id}}:adapter.acceptDraft({kind:'hearing',scope,id:input.recordId||receiptId,recordId:input.recordId||undefined,
          itemKey:b.idempotencyKey,idempotencyKey:b.idempotencyKey,confirmed:true,draft:{title:input.title,notes,
            dueDate:input.dueDate,projectName:input.projectName,listName:input.listName}});
        if(!prior.length&&input.recordId&&imported.state==='duplicate'&&findEntityReceipt.get(receiptOperation,'task',imported.task.id))
          fail(409,'同名听记待办的来源或内容不同，请核对');
      }
      if(imported.state==='deleted') fail(410,'来源或任务已删除，停止同步');
      const id=kind==='record'?imported.recordId:imported.task?.id;
      if(!id||!['created','duplicate'].includes(imported.state)) fail(409,'来源需要对账，未创建记录');
      if(scoped&&imported.state==='duplicate'&&!findEntityReceipt.get(receiptOperation,kind==='record'?'meeting':'task',id)) fail(409,'来源需要对账，未接管已有记录');
      putReceipt.run(receiptId,receiptOperation,kind==='record'?'meeting':'task',id,clock(),JSON.stringify({payload,recordId:input.recordId||null,originalSource}));
      return result(kind,id,imported.state==='created'?201:200);
    });
  }
  function readTask(id) {
    if(!key(id)) fail(400,'请提供有效待办编号');
    const receipt=findEntityReceipt.get(receiptOperation,'task',id);
    if(!receipt) fail(404,'听记待办不存在');
    const recordId=JSON.parse(receipt.detail_json).recordId;
    if(recordId&&getMeeting.get(recordId)?.deleted_at!==null) fail(410,'会议纪要已删除，停止同步');
    return result('task',id,200);
  }
  return {guard,write,readTask};
}
