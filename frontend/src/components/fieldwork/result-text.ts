// Keep model responses inert. Only recognize simple text formatting, never HTML or remote media.
function tokenize(text:string){
  let code=false
  return text.replace(/\r\n?/g,'\n').split('\n').flatMap(line=>{
    if(/^\s*```/.test(line)){code=!code;return []}
    const marker=code?undefined:/^\s*(#{1,6}|[-*+]|>)\s+/.exec(line)
    const kind=code?'code':!marker?'line':marker[1][0]==='#'?'heading':marker[1]==='>'?'quote':'bullet'
    const raw=line.slice(marker?.[0].length||0)
    const spans=code?[raw]:raw.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    const parts=spans.map((s,i)=>i%2?(s[0]==='*'?{tag:'strong',value:s.slice(2,-2)}:
      {tag:'code',value:s.slice(1,-1)}):{tag:'span',value:s})
    return [{kind,parts}]
  })
}
type Line=ReturnType<typeof tokenize>[number]
type Table={kind:'table';rows:string[][]}
function cells(line:Line|undefined){
  if(line?.kind!=='line')return
  const raw=line.parts.map(p=>p.value).join('').trim()
  if(!raw.includes('|')||raw.includes('\\|'))return
  const values=raw.replace(/^\||\|$/g,'').split('|').map(v=>v.trim())
  if(values.length>=2&&values.length<=12)return values
}
export function resultLines(text:string){
  const lines=tokenize(text),blocks:(Line|Table)[]=[]
  for(let i=0;i<lines.length;i++){
    const header=cells(lines[i]),separator=header&&cells(lines[i+1])
    if(header&&separator?.length===header.length&&separator.every(v=>/^:?-{3,}:?$/.test(v))){
      const rows=[header]
      i++
      while(i+1<lines.length){
        const row=cells(lines[i+1])
        if(row?.length!==header.length)break
        rows.push(row)
        i++
      }
      blocks.push({kind:'table',rows})
    }else blocks.push(lines[i])
  }
  return blocks
}
export function wordBody(title:string,text:string){
  const body=resultLines(text).map(l=>'rows' in l?l.rows.map(row=>row.join('  ｜  ')).join('\n'):(l.kind==='bullet'?'• ':'')+l.parts.map(p=>p.value).join('')).join('\n')
  return body.startsWith(title+'\n')?body:title+'\n'+body
}
