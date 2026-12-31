import {randomUUID} from 'node:crypto';
import {openSync,closeSync,fsyncSync,lstatSync,writeFileSync,renameSync,linkSync,rmSync} from 'node:fs';

export const statIfPresent=path=>lstatSync(path,{throwIfNoEntry:false});

// Never remove an existing destination on an exclusive-open failure.
export function writeNewFile(file,bytes){
  const fd=openSync(file,'wx',0o600);
  try{
    try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
  }catch(error){
    rmSync(file,{force:true});
    throw error;
  }
}

// Settings and sync snapshots replace atomically. Immutable blobs must win
// an exclusive link, even if another process created the destination meanwhile.
export function atomic(file,bytes,{exclusive=false}={}){
  const temp=file+'.'+randomUUID()+'.tmp';
  writeNewFile(temp,bytes);
  if(exclusive){
    try{linkSync(temp,file);}finally{rmSync(temp,{force:true});}
  }else{
    try{renameSync(temp,file);}catch(error){rmSync(temp,{force:true});throw error;}
  }
}
