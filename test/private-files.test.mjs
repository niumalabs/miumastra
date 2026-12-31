import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync,mkdirSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {atomic,writeNewFile} from '../database/private-files.mjs';

test('private writes discard failed staging files without replacing existing blobs',t=>{
  const root=mkdtempSync(join(tmpdir(),'file-policy-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const blob=join(root,'blob'),dir=join(root,'dir');
  mkdirSync(dir);
  atomic(blob,'original',{exclusive:true});
  assert.equal(statSync(blob).mode&0o077,0);
  assert.throws(()=>atomic(blob,'other',{exclusive:true}),{code:'EEXIST'});
  assert.throws(()=>writeNewFile(blob,'other'),{code:'EEXIST'});
  assert.throws(()=>atomic(dir,'invalid'));
  assert.throws(()=>atomic(join(root,'bad'),{}));
  assert.deepEqual(readdirSync(root).sort(),['blob','dir']);
  assert.equal(readFileSync(blob,'utf8'),'original');
  atomic(blob,'updated');
  assert.equal(readFileSync(blob,'utf8'),'updated');
});
