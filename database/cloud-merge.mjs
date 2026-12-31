import {randomUUID} from 'node:crypto';
import {setNumberLane} from './task-service.mjs';
import {digest} from './cloud-files.mjs';
import {inTransaction,migrations} from './sqlite.mjs';

// Explicit allowlist. Credentials, provider sessions, access grants and pairing keys stay local.
const tables=('projects lists task_numbers tasks task_activities messages meetings task_sources reports report_items reviews attachments automation_jobs ai_runs notifications audit_logs idea_categories ideas task_templates saved_filters notification_settings report_candidates report_body_history report_delivery_settings cloud_preferences').split(' ');
const unique={
  messages:['channel','source_scope','source_id'],meetings:['source_key'],reports:['kind','period_start'],
  report_candidates:['kind','period_start'],automation_jobs:['kind','idempotency_key'],
  notifications:['channel','binding_ref','schedule_key'],idea_categories:['name']
};
const refs={task_id:'tasks',report_id:'reports',category_id:'idea_categories',job_id:'automation_jobs'};
const hash=row=>digest(JSON.stringify(row));
const token=(table,ids)=>JSON.stringify([table,...ids]);
function purgedOrder(row){
  return row?.entity_type==='sales'&&row.operation==='sales_record_v1'&&row.id==='sales:'+row.entity_id&&
    JSON.parse(row.detail_json).purged===true;
}
// Merged tasks or messages can have different local IDs on each Mac.
// Only translate structural references, never re-write prose, evidence or revision stamps.
function alignSalesReferences(table,row,alias){
  if(!row)return;
  if(table==='audit_logs'&&row.entity_type==='sales'&&['sales_record_v1','sales_event_v1'].includes(row.operation)){
    const value=JSON.parse(row.detail_json);
    if(value.taskId)value.taskId=alias('tasks',value.taskId);
    for(const ref of [...(value.refs??[]),value.receipt]){
      const target={task:'tasks',meeting:'meetings',message:'messages',progress:'task_activities',attachment:'attachments'}[ref?.kind];
      if(target&&ref.id)ref.id=alias(target,ref.id);
    }
    row.detail_json=JSON.stringify(value);
  }else if(table==='audit_logs'&&row.entity_type==='fieldwork'&&row.operation==='field_report_v1'){
    const report=JSON.parse(row.detail_json);
    for(const ref of report.sources)if(ref.kind==='task')ref.id=alias('tasks',ref.id);
    row.detail_json=JSON.stringify(report);
  }else if(table==='report_items'&&row.item_key.startsWith('sales-weekly:')&&row.task_id){
    const snapshot=JSON.parse(row.snapshot_json);
    if(snapshot.origin?.taskId)snapshot.origin.taskId=alias('tasks',snapshot.origin.taskId);
    row.snapshot_json=JSON.stringify(snapshot);
  }
}
export function cloudMerge(db,group,side){
  db.exec(`CREATE TABLE IF NOT EXISTS cloud_preferences(id TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cloud_cursor(group_id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cloud_conflicts(id TEXT PRIMARY KEY,group_id TEXT,kind TEXT,created INTEGER,versions TEXT);`);
  setNumberLane(db,side);
  const schema=new Map(tables.map(table=>{
    const info=db.prepare('PRAGMA table_info('+table+')').all();
    const pk=info.filter(c=>c.pk).sort((a,b)=>a.pk-b.pk).map(c=>c.name);
    const cols=info.map(c=>c.name);
    const where=keys=>keys.map(k=>k+'=?').join(' AND ');
    return [table,{pk,cols,all:db.prepare('SELECT * FROM '+table),
      select:db.prepare('SELECT * FROM '+table+' WHERE '+where(pk)),
      other:unique[table]&&db.prepare('SELECT id FROM '+table+' WHERE '+where(unique[table])),
      remove:db.prepare('DELETE FROM '+table+' WHERE '+where(pk)),
      save:db.prepare('INSERT INTO '+table+' VALUES('+cols.map(()=>'?')+') ON CONFLICT('+pk.join(',')+') DO UPDATE SET '+
        cols.filter(k=>!pk.includes(k)).map(k=>k+'=excluded.'+k).join(','))}];
  }));
  const load=()=>JSON.parse(db.prepare('SELECT data FROM cloud_cursor WHERE group_id=?').get(group)?.data||
    '{"seq":0,"seen":0,"index":{},"aliases":{}}');
  const save=s=>db.prepare('INSERT OR REPLACE INTO cloud_cursor VALUES(?,?)').run(group,JSON.stringify(s));
  const changes=db.prepare('SELECT total_changes() AS n');
  const version=db.prepare('PRAGMA data_version');
  const stamp=()=>changes.get().n+':'+version.get().data_version;
  let cached,lastStamp;
  function capture(){
    return inTransaction(db,()=>{
      const s=load();
      if(s.outbox)return s;
      const changes=[],missing=new Set(Object.keys(s.index));
      function add(key,row){
        const value=hash(row);
        if(s.index[key]?.hash===value)return;
        s.index[key]={hash:value,own:s.seq+1};
        changes.push([key,row]);
      }
      for(const [table,meta] of schema){
        for(const row of meta.all.iterate()){
          if(table==='audit_logs'&&row.id==='migration:browser-extras'&&row.detail_json==='{}')continue;
          const key=token(table,meta.pk.map(k=>row[k]));
          missing.delete(key);
          add(key,row);
        }
      }
      for(const key of missing)add(key,null);
      const high=db.prepare('SELECT high_water FROM task_number_sequence').get().high_water;
      if(changes.length||!s.seq||high!==s.high){
        s.high=high;
        s.outbox={schema:migrations.length,side,seq:++s.seq,ack:s.seen,high,changes};
        save(s);
      }
      return s;
    });
  }
  function publish(files,minimum=0){
    const current=cached&&lastStamp===stamp()?cached:null;
    if(minimum&&(current||load()).seq<minimum)throw Error('版本回退，暂停同步以保护数据');
    if(current)return current;
    const s=capture();
    if(s.outbox){
      for(const [key,row] of s.outbox.changes)if(row&&JSON.parse(key)[0]==='attachments')files.blob(row,true);
      files.write(side+'-'+s.seq,s.outbox);
      delete s.outbox;
      save(s);
    }
    cached=s;
    lastStamp=stamp();
    return s;
  }
  function apply(packet,files,announced=packet?.seq,receivedAt=Date.now()){
    if(packet?.schema!==migrations.length||packet.side!==1-side||!Array.isArray(packet.changes))throw Error('请将两台 Mac 升级到相同版本');
    for(const [key,row] of packet.changes)if(row&&JSON.parse(key)[0]==='attachments')files.blob(row,false);
    return inTransaction(db,()=>{
      const s=load();
      if(packet.seq!==s.seen+1||packet.ack>s.seq||s.outbox)throw Error('同步顺序异常，暂停合并');
      db.exec('PRAGMA defer_foreign_keys=ON');
      const alias=(table,id)=>s.aliases[token(table,[id])]??id;
      const remember=(table,local,remote)=>{
        db.prepare('INSERT INTO cloud_conflicts VALUES(?,?,?,?,?)').run(randomUUID(),group,table,Date.now(),JSON.stringify({local,remote}));
      };
      // Match imported tasks by their durable source receipt before applying dependent rows.
      const source=schema.get('task_sources');
      for(const [key,value] of packet.changes){
        const [table,...ids]=JSON.parse(key);
        if(table!=='task_sources'||!value)continue;
        const linked=source.select.get(...ids);
        if(linked&&linked.task_id!==value.task_id&&!schema.get('tasks').select.get(value.task_id)){
          const k=token('tasks',[value.task_id]);
          if(s.aliases[k]&&s.aliases[k]!==linked.task_id)throw Error('来源关联冲突，已暂停合并');
          s.aliases[k]=linked.task_id;
        }
      }
      const entries=packet.changes.sort(([a,x],[b,y])=>{
        const rank=(k,r)=>(r?1:-1)*(tables.indexOf(JSON.parse(k)[0])+1);
        return rank(a,x)-rank(b,y);
      });
      for(const [wire,input] of entries){
        const [table,...ids]=JSON.parse(wire),meta=schema.get(table);
        if(!meta||ids.length!==meta.pk.length)throw Error('记录类型不兼容');
        if(input&&(!meta.cols.every(c=>Object.hasOwn(input,c))||meta.pk.some((k,i)=>input[k]!==ids[i])))throw Error('记录不完整');
        if(table==='audit_logs'&&ids[0]==='migration:browser-extras'&&!input)continue;
        if(meta.other&&input){
          const match=meta.other.get(...unique[table].map(k=>input[k]));
          if(match&&match.id!==input.id)s.aliases[wire]=match.id;
        }
        meta.pk.forEach((k,i)=>{ids[i]=alias(refs[k]||table,ids[i]);});
        const key=token(table,ids);
        const row=input&&Object.fromEntries(meta.cols.map(k=>[k,k==='id'?ids[0]:refs[k]?alias(refs[k],input[k]):input[k]]));
        alignSalesReferences(table,row,alias);
        const local=meta.select.get(...ids)??null;
        // A permanent deletion must win even over an offline restore on the preferred Mac.
        // Do not retain a second copy of the deleted content in the conflict list.
        const purge=table==='audit_logs'&&purgedOrder(row);
        if(table==='audit_logs'){
          if(purgedOrder(local)&&!purge)continue;
          if(purge)db.prepare("DELETE FROM audit_logs WHERE entity_type='sales' AND entity_id=? AND operation='sales_event_v1'").run(row.entity_id);
          if(row?.entity_type==='sales'&&row.operation==='sales_event_v1'&&purgedOrder(meta.select.get('sales:'+row.entity_id)))continue;
        }
        if(table==='task_numbers'){
          if(local||!row)continue;
          if(db.prepare('SELECT 1 FROM task_numbers WHERE number=?').get(row.number)){
            row.number=db.prepare('SELECT high_water+1 AS n FROM task_number_sequence').get().n;
          }
        }
        const prev=s.index[key];
        if(table==='notifications'&&['sent','unknown'].includes(local?.state)&&!['sent','unknown'].includes(row?.state))continue;
        // The standby can receive the identical WeChat envelope during takeover.
        // An unprocessed copy must not invalidate a verified import or create
        // a conflict which blocks the preferred Mac from returning its result.
        const duplicateInbox=prev?.own>packet.ack&&table==='messages'&&row?.channel==='weixin'&&row.deleted_at===null&&
          row.source_scope.startsWith('verified-provider:')&&local&&
          [local.state,row.state].sort().join(',')==='imported,review'&&hash({...local,state:row.state})===hash(row);
        if(duplicateInbox&&local.state==='imported')continue;
        if(!duplicateInbox&&!purge&&prev?.own>packet.ack&&hash(local)!==hash(row)){
          const seeded=x=>table==='idea_categories'&&x?.revision===1&&['idea','need','case','trend','memo'].includes(x.id);
          if(!seeded(local)&&!seeded(row)){
            remember(table,local,row);
            // Prefer a deletion over a concurrent edit; otherwise converge on the preferred Mac.
            const deleted=v=>!v||v.deleted_at!=null;
            const delivered=v=>table==='notifications'&&['sent','unknown'].includes(v?.state);
            if(!delivered(row)&&(deleted(local)!==deleted(row)?deleted(local):side===0))continue;
          }else if(seeded(row))continue;
        }
        if(hash(local)!==hash(row)){
          if(row)meta.save.run(...meta.cols.map(k=>row[k]));
          else meta.remove.run(...ids);
        }
        s.index[key]={hash:hash(row),own:0};
      }
      db.prepare('UPDATE task_number_sequence SET high_water=max(high_water,?) WHERE high_water<?').run(packet.high,packet.high);
      s.high=db.prepare('SELECT high_water FROM task_number_sequence').get().high_water;
      s.seen=packet.seq;
      s.receivedAt=receivedAt;
      // An authenticated immutable delta can arrive before the rotating heartbeat.
      s.announced=Math.min(s.seen,announced);
      save(s);
      return s;
    });
  }
  function conflicts(){
    return db.prepare('SELECT id,kind,created FROM cloud_conflicts WHERE group_id=? ORDER BY created DESC').all(group);
  }
  function versions(id){
    return JSON.parse(db.prepare('SELECT versions FROM cloud_conflicts WHERE group_id=? AND id=?').get(group,id)?.versions||'null');
  }
  function acknowledge(state,seq){
    const announced=Math.min(state.seen,seq);
    if(announced>(state.announced??state.seen)){
      state.announced=announced;
      save(state);
    }
  }
  return {publish,apply,conflicts,versions,load,acknowledge,changed:()=>!cached||lastStamp!==stamp()};
}
