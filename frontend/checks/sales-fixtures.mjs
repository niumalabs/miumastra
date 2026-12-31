import {zipSync,strToU8} from 'fflate'

// Minimal, generated fixtures. No private Office files or external readers required.
function pdf(){
  // The second line is GB2312 "并发验证". It intentionally has no ToUnicode map.
  const stream='BT /F1 16 Tf 70 720 Td (VALIDATION-A42) Tj ET\nBT /F2 16 Tf 70 680 Td <b2a2b7a2d1e9d6a4> Tj ET'
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R /F2 6 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
    '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /GB-EUC-H /DescendantFonts [7 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor 8 0 R /DW 1000 >>',
    '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] /Ascent 880 /Descent -120 /CapHeight 700 /ItalicAngle 0 /StemV 80 >>'
  ]
  let out='%PDF-1.4\n',rows='0000000000 65535 f \n'
  objects.forEach((obj,i)=>{
    rows+=String(out.length).padStart(10,'0')+' 00000 n \n'
    out+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'
  })
  const size=objects.length+1
  return Buffer.from(out+'xref\n0 '+size+'\n'+rows+'trailer\n<< /Size '+size+' /Root 1 0 R >>\nstartxref\n'+out.length+'\n%%EOF\n')
}
const zip=input=>Buffer.from(zipSync(Object.fromEntries(Object.entries(input).map(([key,text])=>[key,strToU8(text)]))))
export function documents(){
  const slide=t=>'<p:sld xmlns:p="urn:p" xmlns:a="urn:a"><a:p><a:r><a:t>'+t+'</a:t></a:r></a:p></p:sld>'
  return [
    ['采购需求.docx',zip({'word/document.xml':'<w:document xmlns:w="urn:w"><w:body><w:p><w:r><w:t>★必须提供</w:t></w:r><w:r><w:t>延迟测试报告</w:t></w:r></w:p><w:p><w:r><w:t>▲支持回滚加 2 分</w:t></w:r></w:p></w:body></w:document>'})],
    ['配置清单.xlsx',zip({
      'xl/sharedStrings.xml':'<sst><si><t>并发规模</t></si></sst>',
      'xl/workbook.xml':'<workbook xmlns:r="urn:r"><sheets><sheet name="实测" r:id="r1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet4.xml"/></Relationships>',
      'xl/worksheets/sheet4.xml':'<worksheet><sheetData><row r="8"><c t="s"><v>0</v></c><c><v>200</v></c></row></sheetData></worksheet>'
    })],
    ['架构方案.pptx',zip({
      'ppt/presentation.xml':'<p:presentation xmlns:p="urn:p" xmlns:r="urn:r"><p:sldIdLst><p:sldId id="50" r:id="r2"/><p:sldId id="25" r:id="r1"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels':'<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>',
      'ppt/slides/slide1.xml':slide('数据清理与验收'),
      'ppt/slides/slide2.xml':slide('离线推理架构')
    })],
    ['验收报告.pdf',pdf()]
  ].map(([name,bytes])=>[name,bytes.toString('base64')])
}

export async function seed(files){
  async function api(path,body){
    const binary=body instanceof Uint8Array
    const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':binary?'application/octet-stream':'application/json'},
      body:binary?body:JSON.stringify(body)})
    if(!res.ok)throw Error(path+' '+res.status+' '+await res.text())
    return res.json()
  }
  const today=new Date(Date.now()+28800000).toISOString().slice(0,10)
  const {project}=await api('projects/create',{name:'云帆制造',summary:'产线质检模型本地部署验证',aliases:['云帆工厂']})
  const projectId=project.id
  const add=[]
  for(const [name,encoding] of files){
    const bytes=Uint8Array.from(atob(encoding),c=>c.charCodeAt(0))
    const result=await api('attachments/stage?name='+encodeURIComponent(name)+'&mime=application/octet-stream',bytes)
    add.push(result.token)
  }
  const {task}=await api('tasks/create',{title:'核对推理集群部署方案',projectId,attachments:{keep:[],add},dueDate:today})
  for(let i=0;i<16;i++)await api('tasks/progress',{id:task.id,expectedRevision:task.revision+i,text:'进度记录 '+i})
  // A timestamp tie sorts by id. Keep this newest progress entry in a later frame.
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  await api('tasks/progress',{id:task.id,expectedRevision:task.revision+16,text:'已核对两条产线的部署条件，等待客户提供夜间样本。'})
  const put=async(kind,title,data)=>(await api('sales/write',{kind,title,projectId,data,requestId:crypto.randomUUID()})).record
  await put('profile','项目档案',{background:'将视觉质检部署到两条试点产线，先核验弱网环境下的可用性。',contacts:'生产负责人协调现场测试，信息中心组织技术验收。',direction:'边缘推理与增量升级',decisions:'以现场实测记录为准。'})
  for(const [topic,title] of [['need','单路推理延迟需控制在 80 毫秒以内'],['decision','首轮使用脱敏样本，在隔离环境完成验证'],['risk','现场样本覆盖不足，需补齐低照度数据']]){
    await put('log',title,{topic,when:today})
  }
  const promise=await put('promise','提供首轮对比测试报告',{party:'ours',due:today,owner:'售前负责人',check:today})
  await put('promise','确认第二批测试样本与验收口径',{party:'theirs',due:today,owner:'项目接口人'})
  const assign=await put('assignment','复核验证结果与指标口径',{target:'person',owner:'方案同事',due:today,output:'核对两条产线的基线、样本数与采集时段',promiseId:promise.id})
  await put('assignment','整理会前提问清单',{target:'agent',owner:'praxis-mac',due:today,output:'引用选定材料，列出待核实项。'})
  const poc=await put('poc','单路推理时延测试',{goal:'验证离线运行效果',environment:'边缘计算节点',version:'测试版 1',inputs:'脱敏图像',metric:'P95 / 毫秒',target:'不超过 80',actual:'76',evidence:'验收报告第 1 页'})
  await put('retro','试点复盘',{outcome:'paused',when:today,reason:'等待第二批样本',lesson:'提前约定数据清单',reusable:'核对样本清单再开始验证。',recipient:'后续责任人',handover:'测试配置及结果'})
  return {today,projectId,taskId:task.id,number:task.number,promise:promise.id,assign:assign.id,poc:poc.id}
}
