import {fail,validDay} from './workspace-values.mjs';

export const validHearingKey=value=>typeof value==='string'&&/^[A-Za-z0-9:_-]{8,120}$/.test(value);
const limits={recordId:36,assignee:80,notes:1800,sourceRef:240,projectName:80,listName:80};
export function validHearingTask(body){
  return body.confirmed===true&&Object.entries(limits).every(([field,max])=>
    body[field]===undefined||(typeof body[field]==='string'&&body[field].length<=max))&&
    (body.dueDate==null||body.dueDate===''||validDay(body.dueDate));
}

const timestamp=/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
// Legacy Web receipts use the trimmed input URL. SQLite receipts use the canonical URL.
export function hearingRecord({title,summary,recordedAt,sourceUrl=''},required,{canonical,invalid,invalidUrl}){
  if(!required(title,120)||!required(summary,12000)||typeof recordedAt!=='string'||!timestamp.test(recordedAt)||
    !validDay(recordedAt.slice(0,10))||!Number.isFinite(Date.parse(recordedAt))||
    typeof sourceUrl!=='string'||sourceUrl.length>2048)fail(400,invalid);
  let source=sourceUrl.trim();
  if(source){
    const url=URL.parse(source);
    if(!url||!['http:','https:'].includes(url.protocol)||url.username||url.password)fail(400,invalidUrl);
    if(canonical)source=url.href;
  }
  return {title:title.trim(),recordedAt:new Date(recordedAt).toISOString(),summary:summary.trim(),sourceUrl:source};
}
