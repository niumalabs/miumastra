// One reviewed file is both the Release body and the source of the signed notes.
import {readFileSync} from 'node:fs';
import {validateNotes} from '../../database/update-feed.mjs';

export function releaseNotes(version) {
  if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('版本号无效');
  const file=new URL('./release-notes/'+version+'.md',import.meta.url);
  const body=readFileSync(file,'utf8').replaceAll('\r\n','\n').replace(/\n$/,'');
  const notes=body.split('\n').map(line=>line.startsWith('- ')?line.slice(2):'');
  try{return validateNotes(notes);}
  catch{throw Error('请填写 '+version+' 更新说明，每行以「- 」开头，共 1 至 5 条纯文本，每条不超过 100 字。');}
}
