// Built-in PDF CMaps are looked up by their original names, not by hashed Vite URLs.
// Keep the binary tables with the local build so text extraction needs no external font service.
import {copyFileSync,readdirSync} from 'node:fs'

const source=new URL('../cmaps/',import.meta.resolve('pdfjs-dist'))
const target=new URL('../build/assets/',import.meta.url)
const maps=readdirSync(source).filter(name=>/^[-\w.]+\.bcmap$/.test(name))
if(!maps.includes('GB-EUC-H.bcmap')||!maps.includes('Adobe-GB1-UCS2.bcmap'))throw Error('缺少中文 PDF 字符映射表')
for(const name of maps)copyFileSync(new URL(name,source),new URL(name,target))
console.log('Local PDF character maps:',maps.length)
