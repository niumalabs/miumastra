// Read-only protocol fixture. The pre-unification client lives in Git, never in
// the application, installer or Docker image. An exported tree also works in CI.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const source='43e916573eb414a454fb1ed2ee5209054991ad90'
const cache=new Map()
export function historicalClient(name){
  if(!/^[a-z-]+\.(js|html)$/.test(name))throw Error('Unknown client fixture')
  if(!cache.has(name)){
    const dir=process.env.NIUMA_TEST_LEGACY_SOURCE
    const text=dir?readFileSync(resolve(dir,'dist',name),'utf8'):
      execFileSync('git',['show',source+':dist/'+name],{encoding:'utf8',cwd:fileURLToPath(new URL('../../',import.meta.url)),maxBuffer:4*1024*1024})
    cache.set(name,text)
  }
  return cache.get(name)
}
