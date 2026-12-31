// Only for installation-local settings. Callers own their root policy and schema.
import {lstatSync,mkdirSync} from 'node:fs';
import {atomic,statIfPresent} from './private-files.mjs';
import {dirname} from 'node:path';
import {fail} from './workspace-values.mjs';

export {statIfPresent};
export const privateMode=s=>s&&!(s.mode&0o077);
export const owned=s=>privateMode(s)&&(!process.getuid||s.uid===process.getuid());

export function checkConfig(file,create,{limit,folderError,fileError,secure=privateMode}){
  const dir=dirname(file);
  let folder=statIfPresent(dir);
  if(!folder&&create){
    mkdirSync(dir,{mode:0o700});
    folder=lstatSync(dir);
  }
  // lstat does not follow links. A link never satisfies isDirectory or isFile.
  if(folder&&(!folder.isDirectory()||!secure(folder)))fail(409,folderError);
  const item=statIfPresent(file);
  if(item&&(!item.isFile()||!secure(item)||item.nlink!==1||item.size>limit))fail(409,fileError);
  return item;
}

export function writePrivateJson(file,value){
  atomic(file,JSON.stringify(value));
}
