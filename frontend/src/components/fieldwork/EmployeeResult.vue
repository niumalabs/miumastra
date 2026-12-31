<script setup lang="ts">
import {computed,nextTick,ref,watch,watchEffect} from 'vue'
import DeliveryFiles from './DeliveryFiles.vue'
import type {Execution,RunnerDelivery} from '../../api/sales'
import ResultText from './ResultText.vue'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import {copy} from '../sales/model'
import {pending,stateName} from './execution'
import {resultLines,wordBody} from './result-text'

const props=defineProps<{
  item:RunnerDelivery & {id:string;title:string;phase:string;label:string;delivery?:string;execution?:Execution}
  version?:number;channel?:string;compact?:boolean
}>()
const live=computed(()=>pending(props.item.execution))
const stage=computed(()=>({submitted:2,approved:3,accepted:1}[props.item.phase]??(props.item.execution==='running'||props.item.execution==='returning'?1:0)))
const previous=computed(()=>!!props.item.delivery&&stage.value<2)
const blocked=computed(()=>!!props.item.execution&&!live.value&&props.item.execution!=='idle')
const hint=computed(()=>{
  switch(props.item.execution){
    case 'queued':return '等待可用的执行环境，可先离开页面。'
    case 'syncing':return '正在等待首选 Mac 同步和模型就绪，暂未调用模型。'
    case 'returning':return '成果已生成，正在等待同步恢复，请保持罗盘运行。回传不会再次调用模型。'
    case 'running':return '正在整理成果，完成后会自动显示在这里。'
    case 'idle':return props.item.phase==='rework'?'退回意见已保存，请在协作单中开始重做。':props.compact?'旧单未自动执行，可打开协作单确认派工。':'旧单未自动执行，确认派工后将交给岗位模型。'
    case 'remote':return props.item.phase==='rework'?'已退回，请在首选 Mac 同步后检查重做进度。':'请在首选 Mac 查看执行进度，已交回的成果将在同步后显示。'
    case 'unfiled':return '旧版草稿未登记。可在协作单补录已有成果，或核对后重新派工。'
    case 'limit':return '12 轮模型请求已用完，未收到完整成果。可拆分交付内容后重新派工。'
    case 'invalidFiles':return '文件格式、大小或数量不符合要求，或缺少指定文件。每单最多 5 个文件，合计 1 MiB。请核对后重新派工。'
    case 'offline':return '请检查 OrbStack 和岗位容器，再通过「补充或改派」重新派工。'
    case 'interrupted':return '派工已中断。请核对首选 Mac 和委派内容，再重新派工。'
    case 'failed':return '未收到有效成果。请检查模型和资料，通过「补充或改派」重试。'
  }
  if(props.item.phase==='offered'||props.item.phase==='rework')return '等待授权客户端领取协作单。'
  if(props.item.phase==='accepted')return '已接单，等待交回成果。'
  return ''
})
const hasWord=computed(()=>props.item.files?.some(f=>f.name.toLowerCase().endsWith('.docx')))
const lines=computed(()=>resultLines(props.item.delivery||''))
const message=ref(''),expanded=ref(false),overflow=ref(false),preview=ref<HTMLElement>()
const reader=ref<HTMLDialogElement>(),fullText=ref<HTMLElement>(),trigger=ref<HTMLButtonElement>()
async function openReader(){
  expanded.value=true
  await nextTick()
  if(!reader.value||!expanded.value)return
  reader.value.showModal()
  fullText.value?.focus({preventScroll:true})
}
function closeReader(){
  reader.value?.close()
  expanded.value=false
  trigger.value?.focus({preventScroll:true})
}
watchEffect(cleanup=>{
  const node=preview.value
  if(!node)return
  const size=new ResizeObserver(()=>{overflow.value=node.scrollHeight>node.clientHeight+2})
  size.observe(node)
  cleanup(()=>size.disconnect())
})
async function copyResult(){message.value=await copy(props.item.delivery||'')}
watch(()=>props.item.delivery,()=>{message.value='';if(expanded.value)closeReader()})
async function exportWord(){
  try{
    const {download}=await import('./office')
    const {title,delivery}=props.item
    download({title:title+'-成果v'+(props.version||1),body:wordBody(title,delivery||'')},'docx')
    message.value='已生成 Word 文档'
  }catch{message.value='导出失败，请复制成果或重试。'}
}
</script>
<template>
  <section class="employee-result" :class="{compact,blocked,live,ready:stage>=2}" aria-label="数字员工进度与成果">
    <div v-if="!compact" class="headline">
      <span class="icon"><WorkspaceIcon :name="stage>=2?'checkcircle':live?'pulse':'robot'"/></span>
      <strong role="status">{{stateName(item)}}</strong><span class="channel">{{channel}}</span>
      <slot/>
    </div>
    <ol v-if="!blocked&&item.execution!=='idle'&&!['declined','cancelled'].includes(item.phase)" class="track" aria-label="执行进度">
      <li v-for="(step,index) in ['已派工',stage>1||item.execution==='returning'?'已执行':'执行中',stage>2?'已审阅':'待审阅','已采纳']" :key="step"
        :class="{reached:index<=stage}" :aria-current="index===stage?'step':undefined">
        <i aria-hidden="true"/>{{step}}
      </li>
    </ol>
    <div v-if="hint" class="hint" role="status">{{hint}}</div>
    <template v-if="item.delivery">
      <div class="tools">
        <strong>{{previous?'上版成果':'交付成果'}} · 第 {{version||1}} 版</strong>
        <button type="button" @click="copyResult"><WorkspaceIcon name="copy"/>复制成果</button>
        <button v-if="!hasWord" type="button" @click="exportWord"><WorkspaceIcon name="download"/>导出 Word</button>
        <button v-if="overflow" ref="trigger" type="button" class="expand" aria-haspopup="dialog" :aria-expanded="expanded" @click="openReader">展开全文</button>
      </div>
      <DeliveryFiles v-if="item.run" :key="item.id+':'+version" :item="item" :id="item.id" :version="version"/>
      <div v-if="message" class="feedback" role="status">{{message}}</div>
      <article ref="preview" class="preview" tabindex="0" aria-label="成果正文">
        <ResultText :lines="lines"/>
      </article>
      <dialog v-if="expanded" ref="reader" class="result-reader" aria-label="成果全文" @cancel.prevent="closeReader">
        <div class="reader-bar">
          <div class="reader-title"><small>{{previous?'上版成果':'交付成果'}} · 第 {{version||1}} 版</small><strong :title="item.title">{{item.title}}</strong></div>
          <div class="reader-actions">
            <button type="button" @click="copyResult"><WorkspaceIcon name="copy"/>复制成果</button>
            <button v-if="!hasWord" type="button" @click="exportWord"><WorkspaceIcon name="download"/>导出 Word</button>
            <button type="button" class="expand" @click="closeReader"><WorkspaceIcon name="close"/>收起正文</button>
          </div>
          <span v-if="message" class="feedback" role="status">{{message}}</span>
        </div>
        <article ref="fullText" class="preview expanded" tabindex="0" aria-label="成果全文正文">
          <ResultText :lines="lines"/>
        </article>
      </dialog>
    </template>
  </section>
</template>
<style scoped>
.employee-result{--tone:var(--accent);container-type:inline-size;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;
  border:1px solid color-mix(in srgb,var(--tone) 28%,var(--line));border-radius:13px;padding:16px;
  background:linear-gradient(120deg,color-mix(in srgb,var(--tone) 7%,transparent),transparent 80%),var(--panel);
  font-size:13px;line-height:1.55;color:var(--text);overflow-wrap:anywhere}
.compact{padding:12px;gap:9px;border-radius:0 0 9px 9px;border-top:0}
.blocked{--tone:var(--amber)}.ready{--tone:var(--green)}
.headline,.tools,.track,.track li,button{display:flex;align-items:center;gap:8px}
.headline,.tools{flex-wrap:wrap}
.icon{display:grid;place-items:center;background:color-mix(in srgb,var(--tone) 13%,transparent);width:28px;height:28px;border-radius:8px}
svg{width:15px;height:15px;flex:none}
.icon svg{width:18px;height:18px}
.headline strong,.icon,.feedback,.blocked .hint{color:var(--tone)}
.headline strong{font-size:15px}
.channel,.hint{color:var(--muted);font-size:12px}
.channel{margin-right:auto}
.track{margin:0;padding:3px 0;list-style:none;gap:0;color:var(--muted);font-size:12px}
.track li{white-space:nowrap;gap:6px}
.track li+li{flex:1}
.track li+li::before{content:"";flex:1;height:1px;margin:0 4px 0 10px;background:var(--line)}
.track li.reached::before{background:var(--tone);opacity:.5}
.track i{width:7px;height:7px;border-radius:50%;border:1px solid currentColor}
.reached{color:var(--tone)}
.reached i{background:currentColor}
[aria-current=step]{font-weight:650}
[aria-current=step] i{box-shadow:0 0 0 4px color-mix(in srgb,var(--tone) 16%,transparent)}
@media(prefers-reduced-motion:no-preference){.live [aria-current=step] i{animation:breathe 1.6s ease-in-out infinite}}
@keyframes breathe{50%{opacity:.5}}
.tools{padding-top:10px;border-top:1px solid var(--line);gap:6px}
.tools strong{margin-right:auto}
button{gap:5px;padding:5px 8px;color:var(--accent);border-radius:7px;border:1px solid var(--line);background:var(--surface);font-size:12px;cursor:pointer}
button:hover{background:var(--active);border-color:var(--accent)}
button:focus-visible,.preview:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.preview{max-height:min(42vh,380px);overflow:auto;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent;line-height:1.85;white-space:pre-wrap;user-select:text;
  background:var(--surface);padding:14px 16px;border-radius:9px;border:1px solid var(--line);font-size:14px}
.compact .preview{font-size:13px;max-height:min(28dvh,184px);padding:10px 12px}
.expand{background:var(--active);border-color:color-mix(in srgb,var(--accent) 28%,transparent);font-weight:600}
.result-reader{width:min(880px,calc(100vw - 32px));height:min(940px,calc(100dvh - 44px));max-width:none;max-height:none;
  padding:0;color:var(--text);background:var(--surface);border:1px solid var(--line-strong);border-radius:16px;
  box-shadow:0 20px 70px #0005;overflow:hidden}
.result-reader[open]{display:grid;grid-template-rows:auto minmax(0,1fr);grid-template-columns:minmax(0,1fr)}
.result-reader::backdrop{background:#06060cb8}
.reader-bar,.reader-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.reader-bar{background:var(--panel);border-bottom:1px solid var(--line);padding:14px 22px}
.reader-title{min-width:0;flex:1 1 200px}
.reader-title small{font-size:12px;color:var(--muted)}
.reader-title strong{display:block;font-size:16px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.reader-actions{gap:6px}
.reader-actions button{min-height:32px}
.reader-bar .feedback{width:100%;font-size:12px}
.result-reader .preview.expanded{min-height:0;max-height:none;border:0;border-radius:0;overscroll-behavior:contain;overflow-y:auto;
  padding:clamp(16px,3vw,34px);font-size:15px;line-height:1.95;outline-offset:-3px;scrollbar-gutter:stable}
.result-reader .preview.expanded:focus-visible{outline:1px solid color-mix(in srgb,var(--accent) 42%,transparent)}
.result-reader .result-copy{max-width:48em;margin-inline:auto}
@media(max-width:600px){
  .result-reader{width:calc(100vw - 12px);height:calc(100dvh - 16px);border-radius:12px}
  .reader-bar{padding:10px 12px}
  .reader-title,.reader-actions{flex-basis:100%}
  .reader-actions button{padding-inline:6px}
  .reader-actions .expand{margin-left:auto}
  .reader-actions .expand svg{display:none}
  .result-reader .preview.expanded{padding:14px;font-size:14px}
}
@media(max-height:410px){.reader-title,.reader-title small{display:none}.reader-bar{padding-block:6px}}
@container(max-width:345px){
  .track li{flex-direction:column;flex:1;position:relative;gap:4px;font-size:11px}
  .track li+li::before{position:absolute;right:calc(50% + 10px);width:calc(100% - 20px);top:3px;margin:0}
  .tools strong{width:100%}
  .tools button{padding-inline:5px}
  .tools .expand{margin-left:auto}
}
</style>
