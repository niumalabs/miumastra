import {unzipSync} from 'fflate'
import {requestWorkspaceFile} from '../../api/transport'
import {attachmentDownloadPath} from '../../api/attachment-commands'
import type {Doc,Part} from '../../api/sales'

const limit='附件内容过多，请拆分后再建索引。'
const noText='未提取到文字。扫描版文件请先做文字识别（OCR）。'
function collector(){
  const parts:Part[]=[]
  let total=0
  function push(location:string,raw:string){
    const text=raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' ').replace(/[ \t]+/g,' ').trim()
    for(let i=0;i<text.length;i+=8000){
      const slice=text.slice(i,i+8000).trim()
      if(!slice)continue
      total+=location.length+slice.length
      if(total>1950000||parts.length>=12000)throw Error(limit)
      parts.push({text:slice,location:location.slice(0,140)+(i?' · 续 '+(1+i/8000):'')})
    }
  }
  return {push,parts}
}
type Push=ReturnType<typeof collector>['push']
function decode(bytes:Uint8Array){
  const bom=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8'
  try{return new TextDecoder(bom,{fatal:true}).decode(bytes)}
  catch{return new TextDecoder('gb18030',{fatal:true}).decode(bytes)}
}
function xml(bytes:Uint8Array){
  const raw=decode(bytes)
  if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(raw))throw Error('文件包含不支持的 XML 声明。')
  const doc=new DOMParser().parseFromString(raw,'application/xml')
  if(doc.querySelector('parsererror'))throw Error('文档内容损坏，无法解析。')
  return doc
}
const children=(node:Document|Element,name:string)=>Array.from(node.getElementsByTagNameNS('*',name))
const runText=(node:Element)=>children(node,'t').map(t=>t.textContent||'').join('')
const natural=(a:string,b:string)=>a.localeCompare(b,'en',{numeric:true})
function office(bytes:Uint8Array,ext:string,push:Push,signal:AbortSignal){
  let total=0,count=0
  const pattern=ext==='docx'?/^word\/document\.xml$/:ext==='pptx'?/^ppt\/(?:slides\/slide\d+\.xml|presentation\.xml|_rels\/presentation\.xml\.rels)$/:
    /^xl\/(?:(?:worksheets\/sheet\d+|sharedStrings|workbook)\.xml|_rels\/workbook\.xml\.rels)$/
  const files=unzipSync(bytes,{filter:f=>{
    if(++count>20000)throw Error(limit)
    if(!pattern.test(f.name))return false
    total+=f.originalSize
    if(f.originalSize>16*1024*1024||total>40*1024*1024)throw Error(limit)
    return true
  }})
  signal.throwIfAborted()
  const names=Object.keys(files).sort(natural)
  if(ext==='docx'){
    if(!files['word/document.xml'])throw Error('找不到 Word 正文。')
    children(xml(files['word/document.xml']),'p').forEach((p,i)=>push('第 '+(i+1)+' 段',runText(p)))
  }else if(ext==='pptx'){
    // Office can reorder slides without renaming slideN.xml. Follow the presentation.
    const manifest=files['ppt/presentation.xml'],rels=files['ppt/_rels/presentation.xml.rels']
    const slides=names.filter(name=>name.startsWith('ppt/slides/'))
    const paths=new Map<string,string>()
    if(rels)for(const link of children(xml(rels),'Relationship')){
      const path=link.getAttribute('Target')?.replace(/^\/?ppt\//,'')
      if(path&&/^slides\/slide\d+\.xml$/.test(path))paths.set(link.getAttribute('Id')||'','ppt/'+path)
    }
    const order=manifest&&rels?children(xml(manifest),'sldId').map(slide=>{
      const id=Array.from(slide.attributes).find(a=>a.localName==='id'&&a.namespaceURI)?.value
      return paths.get(id||'')
    }):slides
    if(order.length>12000)throw Error(limit)
    const parsed=new Map<string,string>()
    for(const [i,name] of order.entries()){
      if(!name||!files[name])throw Error('找不到幻灯片原文，请核对文件。')
      if(!parsed.has(name))parsed.set(name,children(xml(files[name]),'p').map(runText).filter(Boolean).join('\n'))
      push('幻灯片 '+(i+1),parsed.get(name)!)
    }
  }else{
    const strings=files['xl/sharedStrings.xml']?children(xml(files['xl/sharedStrings.xml']),'si').map(runText):[]
    const sheets=new Map<string,string>(),targets=new Map<string,string>()
    if(files['xl/_rels/workbook.xml.rels'])for(const link of children(xml(files['xl/_rels/workbook.xml.rels']),'Relationship')){
      const path=link.getAttribute('Target')?.replace(/^\/?xl\//,'')
      if(path&&/^worksheets\/sheet\d+\.xml$/.test(path))targets.set(link.getAttribute('Id')||'','xl/'+path)
    }
    if(files['xl/workbook.xml'])for(const [index,sheet] of children(xml(files['xl/workbook.xml']),'sheet').entries()){
      const id=Array.from(sheet.attributes).find(a=>a.localName==='id')?.value
      const path=(id&&targets.get(id))||'xl/worksheets/sheet'+(index+1)+'.xml'
      sheets.set(path,sheet.getAttribute('name')||'')
    }
    for(const name of names.filter(n=>n.startsWith('xl/worksheets/'))){
      const sheet=sheets.get(name)||name.split('/').pop()!.replace('.xml','')
      for(const [index,row] of children(xml(files[name]),'row').entries()){
        let length=0
        const cells=children(row,'c').map(c=>{
          const type=c.getAttribute('t'),value=children(c,'v')[0]?.textContent||''
          const raw=type==='s'&&value?strings[Number(value)]||'':type==='inlineStr'?runText(c):value
          length+=raw.length+3
          if(length>2000000)throw Error(limit)
          return raw
        })
        push(sheet+' · 第 '+(row.getAttribute('r')||index+1)+' 行',cells.join(' | '))
      }
    }
  }
}
async function pdf(bytes:Uint8Array,push:Push,signal:AbortSignal){
  const [{getDocument,GlobalWorkerOptions},{default:worker}]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  signal.throwIfAborted()
  GlobalWorkerOptions.workerSrc=worker
  const job=getDocument({data:bytes,cMapUrl:new URL('/assets/',window.location.origin).href,cMapPacked:true,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,useWasm:false,
    disableAutoFetch:true,disableStream:true,disableRange:true,enableXfa:false})
  const abort=()=>{void job.destroy()}
  signal.addEventListener('abort',abort,{once:true})
  try{
    const doc=await job.promise
    if(doc.numPages>1000)throw Error(limit)
    for(let n=1;n<=doc.numPages;n++){
      signal.throwIfAborted()
      const page=await doc.getPage(n)
      const content=await page.getTextContent()
      const text=content.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':''):'').join('')
      push('第 '+n+' 页',text)
      page.cleanup()
    }
  }catch(e){
    if(e instanceof Error&&e.name==='PasswordException')throw Error('PDF 有密码，请先在本机解锁副本。')
    throw e
  }finally{signal.removeEventListener('abort',abort);if(!signal.aborted)await job.destroy()}
}
export async function extractDocument(doc:Doc,signal:AbortSignal):Promise<Part[]>{
  const bytes=new Uint8Array(await requestWorkspaceFile(attachmentDownloadPath(doc.id),{signal}))
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==doc.digest)throw Error('附件已更新，请刷新文件列表。')
  signal.throwIfAborted()
  const {parts,push}=collector(),ext=doc.name.split('.').at(-1)?.toLowerCase()||''
  try{
    if(ext==='pdf')await pdf(bytes,push,signal)
    else if(['pptx','xlsx','docx'].includes(ext))office(bytes,ext,push,signal)
    else if(['txt','md','csv'].includes(ext)){
      if(bytes.length>8000000)throw Error(limit)
      decode(bytes).split(/\r?\n/).forEach((line,i)=>push('第 '+(i+1)+' 行',line))
    }
  }catch(e){
    if(signal.aborted)throw signal.reason
    if(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message))throw e
    throw Error('文档加密、损坏或格式不支持，请核对原件。')
  }
  if(!parts.length)throw Error(noText)
  return parts
}
