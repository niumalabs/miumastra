import {inflateRawSync,crc32} from 'node:zlib';
import {createHash} from 'node:crypto';
const invalid=()=>{throw Object.assign(Error('交付文件无效、不完整或超过限制'),{status:502,code:'INVALID_DELIVERY'});};
const office={docx:'word/document.xml',xlsx:'xl/workbook.xml',pptx:'ppt/presentation.xml'};
const formats={docx:/\b(?:docx|word)\b/i,xlsx:/\b(?:xlsx|excel)\b/i,pptx:/\b(?:pptx?|powerpoint)\b/i,
  md:/(?:导出|交付|生成|保存为|输出)\s*(?:为)?\s*(?:Markdown|\.?md)\b/i,txt:/(?:导出|交付|生成|保存为|输出)\s*(?:为)?\s*\.?txt\b/i};

export function verifyFiles(items,output=''){
  if(!Array.isArray(items)||items.length>5)invalid();
  const names=new Set(),types=new Set();
  let budget=1024*1024;
  const files=items.map(item=>{
    const {name,data}=item||{};
    if(typeof name!=='string'||!/^[\p{L}\p{N}（）() _-][\p{L}\p{N}（）() _·–—.-]{0,114}\.(docx|xlsx|pptx|md|txt)$/iu.test(name)||
       Buffer.byteLength(name)>240||names.has(name.toLowerCase())||typeof data!=='string'||data.length>1400000)invalid();
    const bytes=Buffer.from(data,'base64'),ext=name.split('.').at(-1).toLowerCase();
    budget-=bytes.length;
    if(budget<0||!bytes.length||bytes.toString('base64')!==data)invalid();
    try{
      if(Object.hasOwn(office,ext))checkOffice(bytes,ext);
      else if(!new TextDecoder('utf-8',{fatal:true}).decode(bytes).trim()||bytes.includes(0))invalid();
    }catch{invalid();}
    names.add(name.toLowerCase());types.add(ext);
    return {name,data,size:bytes.length,digest:createHash('sha256').update(bytes).digest('hex')};
  });
  for(const [ext,pattern] of Object.entries(formats))if(pattern.test(output)&&!types.has(ext))invalid();
  return files;
}

// Inspect the archive without extracting untrusted paths. Refuse active content,
// external targets, ZIP64, ambiguous entries and excessive decompression.
function checkOffice(buf,ext){
  const end=buf.length-22;
  if(end<30||buf.readUInt32LE(end)!==0x06054b50||buf.readUInt16LE(end+20))invalid();
  const count=buf.readUInt16LE(end+10),names=new Set();
  const boundary=buf.readUInt32LE(end+16);
  let offset=boundary,limit=12*1024*1024;
  if(!count||count>512||offset+buf.readUInt32LE(end+12)!==end)invalid();
  for(let i=0;i<count;i++){
    if(offset+46>end||buf.readUInt32LE(offset)!==0x02014b50)invalid();
    const method=buf.readUInt16LE(offset+10),size=buf.readUInt32LE(offset+24),packed=buf.readUInt32LE(offset+20);
    const start=buf.readUInt32LE(offset+42),length=buf.readUInt16LE(offset+28);
    const name=buf.toString('utf8',offset+46,offset+46+length);
    if((limit-=size)<0||names.has(name.toLowerCase())||!/^[a-z0-9._\[\]/-]+$/i.test(name)||
      /(^\/|\.\.|vba|activex|embeddings|externallinks|\.bin$|\.exe$)/i.test(name)||start+30>offset||
      buf.readUInt32LE(start)!==0x04034b50||buf.readUInt16LE(start+8)!==method||buf.readUInt16LE(start+26)!==length||
      buf.toString('utf8',start+30,start+30+length)!==name||![0,8].includes(method))invalid();
    const pos=start+30+length+buf.readUInt16LE(start+28);
    if(pos+packed>boundary||buf.readUInt16LE(offset+8)&1||buf.readUInt16LE(start+6)&1||
      buf.readUInt16LE(offset+8)!==buf.readUInt16LE(start+6))invalid();
    const data=buf.subarray(pos,pos+packed);
    const raw=method===8?inflateRawSync(data,{maxOutputLength:size||1}):data;
    if(raw.length!==size||crc32(raw)!==buf.readUInt32LE(offset+16))invalid();
    if(/\.(xml|rels)$/i.test(name)&&(/<!DOCTYPE|<!ENTITY|macroEnabled|(?:WEBSERVICE|HYPERLINK|RTD|DDE|CALL|REGISTER\.ID)\s*\(|TargetMode\s*=\s*["']External|\b(?:DDEAUTO|INCLUDETEXT|INCLUDEPICTURE)\b/i.test(raw.toString())||raw.includes(0)))invalid();
    names.add(name.toLowerCase());
    offset+=46+length+buf.readUInt16LE(offset+30)+buf.readUInt16LE(offset+32);
  }
  if(offset!==end||!names.has('[content_types].xml')||!names.has(office[ext]))invalid();
}
