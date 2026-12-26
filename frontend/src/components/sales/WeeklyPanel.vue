<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {useWorkspace} from '../../stores/workspace'
import {salesApi,type WeeklyChange} from '../../api/sales'
import UiButton from '../UiButton.vue'
import UiSelect from '../UiSelect.vue'
import {errorText} from './model'
const props=defineProps<{body:string;disabled:boolean;selection:string[]}>()
const emit=defineEmits<{append:[text:string,selection:string[]];detach:[]}>()
const store=useWorkspace(),project=ref(''),selected=ref<string[]>([]),data=ref<WeeklyChange>()
const visible=ref(false),busy=ref(false),error=ref(''),message=ref('')
const options=computed(()=>[{value:'',label:'全部项目'},...(store.data?.projects||[]).map(p=>({label:p.name,value:p.id}))])
const saved=computed(()=>(store.data?.report.draft?.items||[]).filter(x=>x.itemKey.startsWith('sales-weekly:')&&x.snapshot?.origin))
const lines=computed(()=>data.value?.sections.flatMap(s=>s.origins.map((source,index)=>({source,text:s.lines[index]})))||[])
const inserted=(text:string)=>props.body.includes('- '+text)
const usable=computed(()=>lines.value.filter(r=>!inserted(r.text)))
let sequence=0
async function load(){
  const ticket=++sequence
  busy.value=true;error.value='';message.value=''
  try{
    const result=await salesApi.weekly(store.day,project.value)
    if(ticket!==sequence)return
    data.value=result
    selected.value=usable.value.slice(0,100).map(item=>item.source.token)
  }catch(e){if(ticket===sequence)error.value=errorText(e)}
  finally{if(ticket===sequence)busy.value=false}
}
watch([visible,project,()=>store.day],()=>{data.value=undefined;if(visible.value)void load()})
async function append(){
  if(!data.value||props.disabled||busy.value)return
  const original=data.value,ids=selected.value
  busy.value=true;error.value=''
  try{
    const fresh=await salesApi.weekly(store.day,project.value)
    const valid=new Set(fresh.sections.flatMap(s=>s.origins.map(o=>o.token)))
    if(ids.some(token=>!valid.has(token))){error.value='选中的资料已发生变化，请刷新后重新核对。';return}
    const parts:string[]=[],tokens:string[]=[]
    for(const s of original.sections){
      const lines=s.lines.filter((line,i)=>{
        const token=s.origins[i].token
        if(!ids.includes(token)||inserted(line))return false
        tokens.push(token)
        return true
      })
      if(lines.length)parts.push('## '+s.title+'\n'+lines.map(x=>'- '+x).join('\n'))
    }
    if(!tokens.length)return
    const text=parts.join('\n\n')
    if(new Set([...props.selection,...tokens]).size>400||props.body.length+text.length+2>300000){error.value='已选素材过多，请分批整理。';return}
    emit('append',text,tokens)
    selected.value=[]
    message.value='已追加 '+tokens.length+' 条，保存草稿后保留引用。'
  }catch(e){error.value=errorText(e)}
  finally{busy.value=false}
}
</script>
<template>
  <details class="weekly-panel" @toggle="visible=($event.target as HTMLDetailsElement).open">
    <summary>周报对照 <small>上周计划 · 本周进展 · 下周安排</small></summary>
    <div v-if="visible" class="sheet">
      <div class="row">
        <UiSelect v-model="project" label="报告项目" compact :options="options" :disabled="busy"/>
        <UiButton :disabled="busy" @click="load">刷新</UiButton>
      </div>
      <p v-if="data" class="muted">截至 {{data.asOf}}。{{data.previousRevision?'对照上周已保存的第 '+data.previousRevision+' 版。':'上周没有已保存的周报，仅列已记录的计划。'}}</p>
      <p v-if="busy" role="status">正在核对资料…</p>
      <p v-else-if="error" role="alert">{{error}}</p>
      <template v-if="data">
        <div v-if="lines.length" class="scroll">
          <template v-for="s in data.sections" :key="s.key">
            <section v-if="s.lines.length"><h3>{{s.title}} <small>{{s.lines.length}}</small></h3>
              <label v-for="(text,i) in s.lines" :key="s.origins[i].token">
                <input v-model="selected" type="checkbox" :value="s.origins[i].token" :disabled="busy||inserted(text)">
                <span>{{text}} <small v-if="inserted(text)">已在草稿</small></span>
              </label>
            </section>
          </template>
        </div>
        <p v-else class="muted">这个周期还没有可对照的工作记录。</p>
        <div v-if="usable.length" class="row">
          <button class="text-link" :disabled="busy" @click="selected=selected.length?[]:usable.slice(0,400).map(x=>x.source.token)">{{selected.length?'取消选择':usable.length>400?'选前 400 项':'全选'}}</button>
          <UiButton variant="primary" :disabled="busy||disabled||!selected.length" @click="append">追加到草稿 · {{selected.length}}</UiButton>
        </div>
        <p v-if="message" role="status">{{message}}</p>
        <button v-if="selection.length" class="text-link" @click="emit('detach')">移除本次 {{selection.length}} 条引用，保留正文</button>
        <details v-if="saved.length">
          <summary>已保存的来源快照 · {{saved.length}}</summary>
          <p v-for="item in saved" :key="item.itemKey">{{item.snapshot.section}} · 第 {{item.snapshot.origin.revision}} 版<br>{{item.snapshot.text}}</p>
        </details>
      </template>
    </div>
  </details>
</template>
<style scoped>
.weekly-panel{container-type:inline-size;margin-bottom:16px;border:1px solid var(--line);border-radius:10px;font-size:13px;line-height:1.65;overflow-wrap:anywhere}
summary{cursor:pointer;padding:10px 12px;color:var(--accent);font-weight:600}
summary small{margin-left:6px}
.sheet{padding:0 12px 12px;display:grid;gap:10px}
.sheet>*{min-width:0}
.sheet p{margin:0;font-size:12px}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.row :deep(.ui-field){max-width:65%;flex:1;min-width:80px}
.row :deep(.picker-trigger){height:36px}
.scroll{max-height:42vh;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
h3{font-size:13px;margin:8px 0}
small{color:var(--muted);font-size:11px;font-weight:500}
label{display:flex;gap:8px;cursor:pointer;align-items:flex-start;white-space:pre-wrap;padding:4px 0}
input{flex:none;margin-top:3px}
.text-link{margin:0;padding:4px 0;border:none;color:var(--accent);background:none;cursor:pointer;min-height:32px}
.text-link:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.sheet [role=alert]{color:var(--red)}
.sheet [role=status]{color:var(--green)}
</style>
