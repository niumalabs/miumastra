import {inTransaction} from './sqlite.mjs';
import {allow,str} from './sales-fields.mjs';
import {fail} from './workspace-request.mjs';

// Derived, per-device text. Never a second authority for an attachment or a
// source of raw file paths. A new digest invalidates the entire previous index.
const eligible=/\.(docx|xlsx|pptx|pdf|txt|md|csv)$/i;
export function createDocumentIndex(db,{attachmentService}={}){
  const exists=()=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='document_text_v1'").get();
  function ensure(){
    db.exec('CREATE TABLE IF NOT EXISTS document_text_v1(attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE, content_hash TEXT NOT NULL, parts TEXT NOT NULL CHECK(json_valid(parts))) STRICT');
  }
  const available=db.prepare('SELECT a.id,a.name,a.digest,a.byte_length size,t.project_id projectId,t.id taskId FROM attachments a JOIN tasks t ON a.task_id=t.id AND t.deleted_at IS NULL WHERE a.id=?');
  function get(id,projectId=''){
    const file=available.get(str(id,240,true));
    if(!file||projectId&&projectId!==file.projectId)fail(404,'该项目中找不到此附件');
    return file;
  }
  function list({projectId='',taskId=''}={}){
    const has=exists();
    const files=db.prepare('SELECT a.id,a.name,a.digest,a.byte_length size,t.project_id projectId,t.id taskId,n.number,'+
      (has?'COALESCE(json_array_length(d.parts),0)':'0')+' count FROM attachments a JOIN tasks t ON t.id=a.task_id AND t.deleted_at IS NULL JOIN task_numbers n ON n.task_id=t.id '+
      (has?'LEFT JOIN document_text_v1 d ON d.attachment_id=a.id AND d.content_hash=a.digest ':'')+
      "WHERE ($project='' OR t.project_id=$project) AND ($task='' OR t.id=$task) ORDER BY t.updated_at DESC,a.name,a.id")
      .all({project:str(projectId),task:str(taskId)});
    return files.map(f=>({...f,supported:eligible.test(f.name)}));
  }
  function index(input){
    allow(input,['id','digest','parts','projectId']);
    if(!attachmentService)fail(409,'当前工作区未启用附件');
    const {id,digest,parts,projectId}=input;
    if(!Array.isArray(parts)||!parts.length||parts.length>12000)fail(400,'没有可索引文字或段落过多');
    let length=0;
    const normalized=parts.map((part,i)=>{
      allow(part,['location','text']);
      const location=str(part.location,160,true),text=str(part.text,12000,true);
      length+=location.length+text.length;
      if(length>2000000)fail(413,'正文过长，请拆分文件后重试');
      return {location,text,position:i};
    });
    return inTransaction(db,()=>{
      const file=get(id,str(projectId));
      if(!eligible.test(file.name)||file.digest!==digest)fail(409,'附件版本或类型已变化，请重新选择');
      attachmentService.download(id); // reverify immutable blob hash and private storage
      ensure();
      db.prepare('INSERT OR REPLACE INTO document_text_v1 VALUES(?,?,?)').run(id,digest,JSON.stringify(normalized));
      return {id,count:normalized.length};
    });
  }
  function remove({id,digest,projectId}){
    const file=get(id,str(projectId));
    if(file.digest!==digest)fail(409,'附件已变化');
    if(exists())db.prepare('DELETE FROM document_text_v1 WHERE attachment_id=? AND content_hash=?').run(id,digest);
    return {id,count:0};
  }
  function parts(id,digest){
    if(!exists())return [];
    const row=db.prepare('SELECT d.parts FROM document_text_v1 d JOIN attachments a ON a.id=d.attachment_id AND a.digest=d.content_hash JOIN tasks t ON t.id=a.task_id WHERE t.deleted_at IS NULL AND a.id=? AND a.digest=?').get(id,digest);
    return row?JSON.parse(row.parts):[];
  }
  function read({id,projectId='',digest,q='',page=1}){
    const file=get(id,str(projectId));
    if(!Number.isSafeInteger(page)||page<1)fail(400,'页码无效');
    if(file.digest!==digest)fail(409,'附件已变化');
    const terms=str(q).toLowerCase().split(/\s+/);
    const matches=parts(id,digest).filter(p=>terms.every(t=>p.text.toLowerCase().includes(t)||p.location.toLowerCase().includes(t)));
    return {items:matches.slice(20*(page-1),20*page),total:matches.length,page,pages:Math.ceil(matches.length/20)};
  }
  return {list,index,remove,read,parts,get};
}
