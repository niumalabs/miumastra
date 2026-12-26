import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const limit = 1024 * 1024;

function check(event) {
  if (!event || ![event.id, event.device, event.record].every(x => typeof x === 'string' && uuid.test(x))
    || !Array.isArray(event.parents) || event.parents.some(x => typeof x !== 'string' || !uuid.test(x) || x === event.id)
    || new Set(event.parents).size !== event.parents.length
    || !(event.value === null || (typeof event.value === 'object' && !Array.isArray(event.value)))) {
    throw new Error('同步记录格式错误');
  }
}

// The workspace key is generated once by the caller and never written to Drive.
function cipherFor(key, workspace, id, nonce, decrypt = false) {
  const cipher = (decrypt ? createDecipheriv : createCipheriv)('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from('niuma/v1/' + workspace + '/' + id));
  return cipher;
}

function seal(key, workspace, id, json) {
  const nonce = randomBytes(12);
  const cipher = cipherFor(key, workspace, id, nonce);
  return Buffer.concat([nonce, cipher.update(json), cipher.final(), cipher.getAuthTag()]);
}

function open(key, workspace, id, path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > limit + 28 || stat.size < 28) throw new Error('无效的同步文件');
  const raw = readFileSync(path);
  const cipher = cipherFor(key, workspace, id, raw.subarray(0, 12), true);
  cipher.setAuthTag(raw.subarray(-16));
  const json = Buffer.concat([cipher.update(raw.subarray(12, -16)), cipher.final()]).toString();
  const event = JSON.parse(json);
  check(event);
  if (event.id !== id) throw new Error('同步文件编号不符');
  return json;
}

// Keep this journal in local SQLite. Only immutable encrypted events cross devices.
// null is a tombstone. Concurrent branches stay visible until explicitly merged.
export function createCloudJournal({ db, root, workspace, device, key }) {
  if (!uuid.test(workspace) || !uuid.test(device) || !Buffer.isBuffer(key) || key.length !== 32)
    throw new Error('同步配置无效');
  const dir = join(root, workspace);
  db.exec(`CREATE TABLE IF NOT EXISTS cloud_events (
    workspace TEXT NOT NULL, id TEXT NOT NULL, record TEXT NOT NULL,
    json TEXT NOT NULL, pending INTEGER NOT NULL,
    PRIMARY KEY(workspace,id));
    CREATE INDEX IF NOT EXISTS cloud_records ON cloud_events(workspace,record);`);
  const get = id => db.prepare('SELECT json FROM cloud_events WHERE workspace=? AND id=?').get(workspace,id);
  const insert = (event,json,pending) => db.prepare('INSERT INTO cloud_events VALUES(?,?,?,?,?)')
    .run(workspace,event.id,event.record,json,pending);

  function heads(record) {
    return db.prepare(`SELECT e.json FROM cloud_events e WHERE e.workspace=? AND e.record=?
      AND NOT EXISTS (SELECT 1 FROM cloud_events c, json_each(c.json,'$.parents') p
        WHERE c.workspace=e.workspace AND c.record=e.record AND p.value=e.id)
      ORDER BY e.id`).all(workspace,record).map(row => JSON.parse(row.json));
  }

  // Pass the exact versions the editor saw. Never silently resolve stale edits.
  function commit(record, value, parents = []) {
    const event = { id:randomUUID(), device, record, parents, value };
    const json = JSON.stringify(event);
    check(JSON.parse(json));
    if (Buffer.byteLength(json) > limit) throw new Error('同步记录过大');
    db.exec('SAVEPOINT cloud_commit');
    try {
      const current = heads(record);
      if (current.length !== parents.length || current.some(x => !parents.includes(x.id)))
        throw new Error('版本已变化，请先核对冲突');
      insert(event,json,1);
      db.exec('RELEASE cloud_commit');
      return event.id;
    } catch (err) {
      db.exec('ROLLBACK TO cloud_commit; RELEASE cloud_commit');
      throw err;
    }
  }

  function sync() {
    if (!lstatSync(root).isDirectory()) throw new Error('同步目录不可用');
    mkdirSync(dir,{recursive:true,mode:0o700});
    if (!lstatSync(dir).isDirectory()) throw new Error('同步目录无效');
    const waiting = new Map();
    const failed = [];
    const changed = new Set();
    let published = 0;
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.icloud')) { failed.push(name); continue; }
      if (!name.endsWith('.nm1')) continue;
      const id = name.slice(0,-4);
      if (!uuid.test(id)) { failed.push(name); continue; }
      if (get(id)) continue;
      try {
        const json = open(key,workspace,id,join(dir,name));
        waiting.set(id,{event:JSON.parse(json),json});
      } catch (err) {
        if(['EPERM','EACCES','EIO','ETIMEDOUT'].includes(err.code))throw err;
        failed.push(name);
      }
    }
    // Cloud files can arrive in any order. A missing parent must not resurrect a deletion.
    let progress;
    do {
      progress = false;
      for (const [id,{event,json}] of waiting) {
        if (!event.parents.every(p => {
          const row = get(p);
          return row && JSON.parse(row.json).record === event.record;
        })) continue;
        insert(event,json,0);
        changed.add(event.record);
        waiting.delete(id);
        progress = true;
      }
    } while (progress && waiting.size);
    if (!failed.length && !waiting.size) {
      for (const {id,json} of db.prepare('SELECT id,json FROM cloud_events WHERE workspace=? AND pending=1').all(workspace)) {
        const path = join(dir,id+'.nm1');
        try {
          if (open(key,workspace,id,path) !== json) throw new Error('同步记录不一致');
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
          const temp = join(dir,'.'+randomUUID()+'.tmp');
          writeFileSync(temp,seal(key,workspace,id,json),{mode:0o600,flag:'wx',flush:true});
          renameSync(temp,path);
        }
        db.prepare('UPDATE cloud_events SET pending=0 WHERE workspace=? AND id=?').run(workspace,id);
        published++;
      }
    }
    // Published means handed to the local File Provider, not confirmed by the other Mac.
    return {published,changed:[...changed],failed,waiting:waiting.size};
  }

  function start(onStatus, interval = 60000) {
    function tick() {
      let result;
      try { result = sync(); } catch (error) { result = {error}; }
      onStatus(result);
    }
    const timer = setInterval(tick,interval);
    timer.unref();
    tick();
    return () => clearInterval(timer);
  }
  return {commit,heads,sync,start};
}
