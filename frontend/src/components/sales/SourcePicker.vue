<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import {salesApi,reference,type Hit,type Page,type Reference} from '../../api/sales'
import {errorText} from './model'
import UiButton from '../UiButton.vue'
import UiSelect from '../UiSelect.vue'
import PaginationBar from '../PaginationBar.vue'
const props=defineProps<{projectId:string;receipt?:boolean;share?:boolean}>()
const model=defineModel<Reference[]>({required:true})
const q=ref(''),type=ref(props.receipt?'message':''),open=ref(false),unlinked=ref(!!props.receipt)
const loading=ref(false),result=ref<Page<Hit>>(),error=ref('')
const types=[{value:'',label:'项目资料'},{value:'meeting',label:'听记'},{value:'message',label:'消息'},
 {value:'attachment',label:'附件正文'},{value:'progress',label:'任务进展'},{value:'task',label:'任务'}]
const loose=computed(()=>['message','meeting'].includes(type.value))
const selected=(r:Hit)=>model.value.some(x=>x.id===r.id&&x.kind===r.kind&&r.position===x.position)
let abort:AbortController|undefined
async function load(page=1){
  abort?.abort()
  if(!open.value||!props.projectId)return
  const ctl=abort=new AbortController()
  loading.value=true;error.value='';result.value=undefined
  try{
    const hits=await salesApi.sources({kind:type.value,q:q.value,projectId:props.projectId,page,unlinked:loose.value&&unlinked.value},ctl.signal)
    if(!ctl.signal.aborted)result.value=hits
  }catch(e){if(!ctl.signal.aborted)error.value=errorText(e)}
  finally{if(!ctl.signal.aborted)loading.value=false}
}
watch([open,type,unlinked,()=>props.projectId],()=>void load())
onBeforeUnmount(()=>abort?.abort())
function choose(r:Hit){
  model.value=props.receipt?[reference(r)]:[...model.value,reference(r)]
  open.value=false
}
</script>
<template>
  <div class="source-picker">
    <div class="source-head">
      <strong>{{receipt?'原始回执':share?'授权摘录':'关联资料'}} <small v-if="model.length">{{model.length}}</small></strong>
      <UiButton :disabled="!projectId" :aria-expanded="open" @click="open=!open">{{open?'收起':receipt?'从消息选择':'＋ 选择资料'}}</UiButton>
    </div>
    <div v-for="(r,i) in model" :key="r.kind+r.id+String(r.position)" class="selected-source">
      <div><span>{{r.stale?'来源已经失效':r.title}} {{r.location}}</span>
        <button type="button" @click="model=model.filter((_,j)=>i!==j)">移除</button></div>
      <textarea v-if="!r.stale" v-model="r.quote" aria-label="选定原文" required rows="3" maxlength="700"/>
    </div>
    <p v-if="model.length&&!receipt">{{share?'协作对象可读下列原文。':'保留原文可追溯。'}}可删减到一段连续原文。</p>
    <div v-if="open" class="search-sources">
      <div class="query">
        <UiSelect v-if="!receipt" v-model="type" label="来源类型" :options="types" compact/>
        <input v-model.trim="q" type="search" maxlength="180" aria-label="搜索来源" placeholder="查找原文" @keydown.enter.prevent="load()">
        <UiButton @click="load()">查找</UiButton>
      </div>
      <label v-if="loose"><input v-model="unlinked" type="checkbox">包含未关联项目的{{type==='meeting'?'听记':'消息'}}</label>
      <p v-if="error" role="alert">{{error}}</p>
      <p v-if="loading">正在读取…</p>
      <p v-else-if="result&&!result.items.length">本页无匹配记录，请调整范围或翻页。</p>
      <div class="matches">
        <button v-for="r in result?.items" :key="r.kind+r.id" type="button" :disabled="selected(r)||(!receipt&&model.length>=8)" @click="choose(r)">
          <strong>{{r.title}} <small>{{r.location||r.date}} {{r.unlinked?'未关联':''}}</small></strong>
          <span>{{r.excerpt}}</span>
        </button>
      </div>
      <PaginationBar v-if="result" v-bind="result" @change="load"/>
    </div>
  </div>
</template>
<style scoped>
.source-picker{border-top:1px solid var(--line);padding-top:12px;display:grid;gap:10px;font-size:13px}
.source-head,.query,.selected-source>div{display:flex;align-items:center;gap:8px;justify-content:space-between;min-width:0}
.query input{flex:1;min-width:80px}.query{flex-wrap:wrap}
button{font:inherit;color:var(--accent);background:none;border:0;cursor:pointer}
.selected-source,.search-sources{min-width:0;display:grid;gap:8px}
.selected-source span{overflow-wrap:anywhere;color:var(--accent)}
.selected-source button{flex:none;color:var(--red)}
p,small,label{font-size:12px;margin:0;color:var(--muted)}
label{display:flex;align-items:center;gap:6px}
.matches{overflow-y:auto;max-height:226px;overscroll-behavior:contain}
.matches button{display:grid;gap:3px;width:100%;padding:10px;border-top:1px solid var(--line);text-align:left;line-height:1.6;color:var(--text);overflow-wrap:anywhere}
.matches button:hover{background:var(--control-hover)}
.matches button:disabled{opacity:.55;cursor:default}
.matches span{color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
</style>
