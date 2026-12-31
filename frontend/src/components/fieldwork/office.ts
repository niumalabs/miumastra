import {strToU8,zipSync} from 'fflate'
import type {Report} from '../../api/fieldwork'
type Format='docx'|'xlsx'|'pptx'
const ns='http://schemas.openxmlformats.org/'
const rel=ns+'officeDocument/2006/relationships'
const mime='application/vnd.openxmlformats-officedocument.'
const xml=(v:string)=>v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
const chunk=(s:string,n:number)=>Array.from(s).reduce((out,ch,i)=>{
  if(i&&i%n===0)out.push('')
  out[out.length-1]+=ch
  return out
},[''])
function relationships(...pairs:string[][]){
  return '<Relationships xmlns="'+ns+'package/2006/relationships">'+pairs.map(([type,target],i)=>
    '<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>'
}

// Only the edited body is exported. No internal links, grants, speaker notes or raw evidence.
export function office(body:string,type:Format){
  const files:Record<string,Uint8Array>={}
  let overrides=''
  const add=(name:string,s:string,part?:string)=>{
    files[name]=strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s)
    if(part)overrides+='<Override PartName="/'+name+'" ContentType="'+mime+part+'+xml"/>'
  }
  const main={docx:'word/document.xml',xlsx:'xl/workbook.xml',pptx:'ppt/presentation.xml'}[type]
  add('_rels/.rels',relationships(['officeDocument',main]))
  const lines=body.replace(/\r\n?/g,'\n').split('\n')
  if(type==='docx'){
    const paragraphs=lines.map((s,i)=>'<w:p><w:pPr><w:spacing w:after="140" w:line="355"/></w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="PingFang SC"/>'+
      (i===0?'<w:b/><w:color w:val="34316B"/><w:sz w:val="36"/>':'<w:sz w:val="23"/>')+
      '</w:rPr><w:t xml:space="preserve">'+xml(s)+'</w:t></w:r></w:p>').join('')
    add(main,'<w:document xmlns:w="'+ns+'wordprocessingml/2006/main"><w:body>'+paragraphs+'</w:body></w:document>','wordprocessingml.document.main')
  }else if(type==='xlsx'){
    const sheet=ns+'spreadsheetml/2006/main'
    add(main,'<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets><sheet name="工作汇报" sheetId="1" r:id="rId1"/></sheets></workbook>','spreadsheetml.sheet.main')
    add('xl/_rels/workbook.xml.rels',relationships(['worksheet','worksheets/sheet1.xml']))
    const rows=lines.flatMap(s=>chunk(s,56)).map((s,i)=>{
      const a=s.match(/^• (\d{4}-\d\d-\d\d) (.*)$/)
      const cells=[a?.[1]??'',a?.[2]??s].map((v,j)=>'<c r="'+(j?'B':'A')+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>')
      return '<row r="'+(i+1)+'" ht="23" customHeight="1">'+cells.join('')+'</row>'
    })
    add('xl/worksheets/sheet1.xml','<worksheet xmlns="'+sheet+'"><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="120" customWidth="1"/></cols><sheetData>'+rows.join('')+'</sheetData></worksheet>','spreadsheetml.worksheet')
  }else{
    const attrs=' xmlns:p="'+ns+'presentationml/2006/main" xmlns:r="'+rel+'" xmlns:a="'+ns+'drawingml/2006/main"'
    const pres='presentationml.'
    const tree='<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
    const content=lines.filter(s=>s.trim()).flatMap(s=>chunk(s,36))
    const slides=Array.from({length:Math.max(1,Math.ceil(content.length/9))},(_,i)=>content.slice(9*i,9*i+9))
    add(main,'<p:presentation'+attrs+'><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+
      slides.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(2+i)+'"/>').join('')+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',pres+'presentation.main')
    add('ppt/_rels/presentation.xml.rels',relationships(['slideMaster','slideMasters/slideMaster1.xml'],...slides.map((_,i)=>['slide','slides/slide'+(i+1)+'.xml'])))
    add('ppt/slideMasters/slideMaster1.xml','<p:sldMaster'+attrs+'><p:cSld>'+tree+'</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>',pres+'slideMaster')
    add('ppt/slideMasters/_rels/slideMaster1.xml.rels',relationships(['slideLayout','../slideLayouts/slideLayout1.xml'],['theme','../theme/theme1.xml']))
    add('ppt/slideLayouts/slideLayout1.xml','<p:sldLayout'+attrs+' type="blank"><p:cSld name="空白">'+tree+'</p:spTree></p:cSld></p:sldLayout>',pres+'slideLayout')
    add('ppt/slideLayouts/_rels/slideLayout1.xml.rels',relationships(['slideMaster','../slideMasters/slideMaster1.xml']))
    const colors=Object.entries({dk1:'121326',lt1:'FFFFFF',dk2:'272947',lt2:'DDDDFF',accent1:'978BEE',accent2:'81DEC5',accent3:'EEBB78',accent4:'77AADD',accent5:'CCEEFF',accent6:'FFBBBB',hlink:'4444CC',folHlink:'6633AA'})
      .map(([k,v])=>'<a:'+k+'><a:srgbClr val="'+v+'"/></a:'+k+'>').join('')
    const fonts=['majorFont','minorFont'].map(k=>'<a:'+k+'><a:latin typeface="Arial"/><a:ea typeface="PingFang SC"/><a:cs typeface="Arial"/></a:'+k+'>').join('')
    const fill='<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    add('ppt/theme/theme1.xml','<a:theme'+attrs+' name="Compass"><a:themeElements><a:clrScheme name="Dusk">'+colors+'</a:clrScheme><a:fontScheme name="Sans">'+fonts+'</a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>'+fill.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+('<a:ln>'+fill+'</a:ln>').repeat(3)+'</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+'</a:effectStyleLst><a:bgFillStyleLst>'+fill.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>','theme')
    slides.forEach((page,i)=>{
      const filename='slide'+(i+1)+'.xml'
      const shapes=['工作汇报     /     '+(i+1)+'  ·  '+slides.length,...page].map((s,j)=>
        '<p:sp><p:nvSpPr><p:cNvPr id="'+(j+2)+'" name="Line '+j+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="600000" y="'+(290000+j*625000)+'"/><a:ext cx="11000000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="none"/><a:p><a:r><a:rPr lang="zh-CN" sz="'+(j?1850:1450)+'"><a:solidFill><a:srgbClr val="'+(j?'F0F0FF':'81DEC5')+'"/></a:solidFill><a:ea typeface="PingFang SC"/></a:rPr><a:t>'+xml(s)+'</a:t></a:r></a:p></p:txBody></p:sp>').join('')
      add('ppt/slides/'+filename,'<p:sld'+attrs+'><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="1A1B32"/></a:solidFill></p:bgPr></p:bg>'+tree+shapes+'</p:spTree></p:cSld></p:sld>',pres+'slide')
      add('ppt/slides/_rels/'+filename+'.rels',relationships(['slideLayout','../slideLayouts/slideLayout1.xml']))
    })
  }
  add('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+overrides+'</Types>')
  return zipSync(files)
}
export function download(report:Pick<Report,'title'|'body'>,type:Format){
  const url=URL.createObjectURL(new Blob([new Uint8Array(office(report.body,type))]))
  const a=document.createElement('a')
  a.download=report.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,80)+'.'+type
  a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
