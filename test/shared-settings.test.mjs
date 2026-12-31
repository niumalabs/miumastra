import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,linkSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkConfig,writePrivateJson} from '../database/private-config.mjs';
import {validDay,validSettingsPatch} from '../database/workspace-values.mjs';
import {hearingRecord,validHearingTask} from '../database/hearing-input.mjs';

test('配置保留原件，拒绝链接、过宽权限、超限文件，写入失败清理临时文件',t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-setting-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'config'),file=join(dir,'item.json');
  const check=(limit=32)=>checkConfig(file,true,{limit,folderError:'folder',fileError:'file'});
  assert.equal(check(),undefined);
  writePrivateJson(file,{enabled:true});
  assert.equal(statSync(file).mode&0o777,0o600);
  assert.ok(check());
  assert.throws(()=>check(3),/file/);
  assert.throws(()=>writePrivateJson(file,{invalid:1n}));
  assert.deepEqual(readdirSync(dir),['item.json']);
  assert.deepEqual(JSON.parse(readFileSync(file)),{enabled:true});
  chmodSync(dir,0o755);
  assert.throws(()=>check(),/folder/);
  chmodSync(dir,0o700);
  const linked=join(root,'copy');
  linkSync(file,linked);
  assert.throws(()=>check(),/file/);
  rmSync(file);
  symlinkSync(linked,file);
  assert.throws(()=>check(),/file/);
});

test('计划、日期和听记兼容两种回执，保留各入口链接规则',()=>{
  assert.ok(validSettingsPatch({enabled:false,expectedRevision:0},['enabled']));
  for(const patch of [{enabled:true},{enabled:true,expectedRevision:-1},{enabled:true,expectedRevision:1,other:true}]){
    assert.ok(!validSettingsPatch(patch,['enabled']));
  }
  assert.ok(validDay('2028-02-29'));
  assert.ok(!validDay('2027-02-29'));
  assert.ok(validHearingTask({confirmed:true,dueDate:null}));
  assert.ok(!validHearingTask({confirmed:true,recordId:null}));
  const record={title:' A ',summary:' B ',recordedAt:'2028-02-29T08:00+08:00',sourceUrl:' https://EXAMPLE.org '};
  const read=canonical=>hearingRecord(record,v=>v.trim(),{canonical,invalid:'date',invalidUrl:'link'});
  assert.equal(read(false).sourceUrl,'https://EXAMPLE.org');
  assert.equal(read(true).sourceUrl,'https://example.org/');
  assert.equal(read(true).recordedAt,'2028-02-29T00:00:00.000Z');
  record.sourceUrl='https://user@example.org';
  assert.throws(()=>read(true),/link/);
  record.recordedAt='2027-02-29T07:00Z';
  assert.throws(()=>read(false),/date/);
});
