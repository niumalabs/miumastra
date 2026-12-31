import {createHash} from 'node:crypto';

// Preserve serialization order for existing jobs, receipts and material identities.
export const jsonDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const beijingDay=ms=>new Date(ms+28800000).toISOString().slice(0,10);
export const isTime=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function fail(status,message){throw Object.assign(Error(message),{status});}
export const validSettingsPatch=(input,keys)=>input&&typeof input==='object'&&!Array.isArray(input)&&
  Object.keys(input).length===keys.length+1&&keys.every(k=>Object.hasOwn(input,k))&&
  Number.isSafeInteger(input.expectedRevision)&&input.expectedRevision>=0;

export function validDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const ms=Date.parse(value);
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value;
}
