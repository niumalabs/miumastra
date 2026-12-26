<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { types, type Source } from '../api/assistant'
import UiButton from './UiButton.vue'

const props=defineProps<{
  destination:string; question:string; previous:string; mode:string
  sources:Source[]; total:number
}>()
const emit=defineEmits<{cancel:[];send:[sources:Source[]]}>()
const dialog=ref<HTMLDialogElement>()
const checked=ref(props.sources.map((_,i)=>i))
const chosen=computed(()=>props.sources.filter((_,i)=>checked.value.includes(i)))
onMounted(()=>dialog.value?.showModal())
onBeforeUnmount(()=>dialog.value?.close())
</script>

<template>
  <dialog ref="dialog" class="classic-dialog assistant-review" aria-label="核对提问资料" @cancel.prevent="emit('cancel')">
    <h2>核对{{mode==='问答'?'提问':'生成'}}资料</h2>
    <div class="preview">
      <p class="request">{{ question || mode }}</p>
      <p class="muted">确认后，向 {{ destination }} 发送{{mode==='问答'?'问题':'生成要求'}}、北京时间日期和勾选的摘要。不会上传附件文件。</p>
      <details v-if="previous&&chosen.length===sources.length"><summary>同时发送上轮问答摘要</summary><p>{{previous}}</p></details>
      <p class="muted" v-else-if="previous">已缩小引用范围，本次不发送上轮问答。</p>
      <div class="selection">
        <strong>已选 {{chosen.length}} / {{sources.length}} 条</strong>
        <button type="button" @click="checked=checked.length===sources.length?[]:sources.map((_,i)=>i)">
          {{checked.length===sources.length?'取消全选':'全部选中'}}
        </button>
      </div>
      <p v-if="total>sources.length" class="muted">共匹配 {{ total }} 条，列出前 {{sources.length}} 条。可取消并在「选资料」中调整范围。</p>
      <div v-for="(row,i) in sources" :key="row.kind+row.id" class="candidate">
        <input type="checkbox" v-model="checked" :value="i" :aria-label="'发送'+types[row.kind]+' '+row.title">
        <details>
          <summary><span>{{types[row.kind]}}{{row.date?' · '+row.date:''}}</span> {{row.title}}
            <small v-if="row.kind==='message'||row.kind==='progress'">{{row.excerpt}}</small>
          </summary>
          <p>{{row.text}}</p>
        </details>
      </div>
    </div>
    <div class="form-footer">
      <UiButton autofocus @click="emit('cancel')">取消</UiButton>
      <UiButton variant="primary" :disabled="!chosen.length" @click="emit('send',chosen)">{{mode==='问答'?'确认提问':'确认生成'}}</UiButton>
    </div>
  </dialog>
</template>

<style scoped>
.assistant-review[open]{display:flex;flex-direction:column;width:min(560px,calc(100vw - 24px));max-height:min(720px,calc(100dvh - 24px));overflow-wrap:anywhere}
.preview{margin-top:12px;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:2px 6px}
.request{font-size:15px;font-weight:600;line-height:1.6}
.muted,.preview>details{margin:7px 0}
.selection,.candidate{display:flex;gap:10px;font-size:13px;align-items:center}
.selection{justify-content:space-between;margin:12px 0 6px}
.selection button{background:none;color:var(--focus);border:none;padding:6px 0}
.candidate{border-top:1px solid var(--line);padding:10px 0;align-items:flex-start}
.candidate input{margin-top:3px}
.candidate details{flex:1;min-width:0}
.candidate:has(input:not(:checked)) summary:not(:hover){color:var(--muted)}
.candidate small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted);font-size:12px}
.candidate details[open] small{display:none}
summary{font-size:13px;line-height:1.7;cursor:pointer;list-style:none;padding-left:16px;position:relative}
summary::-webkit-details-marker{display:none}
summary::before{content:'';width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;position:absolute;top:7px;left:1px;transform:rotate(-45deg)}
details[open]>summary::before{transform:rotate(45deg)}
summary:hover{color:var(--focus)}
summary span{color:var(--focus);margin-right:6px;font-size:12px}
summary:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
details p{white-space:pre-wrap;font-size:13px;color:var(--text);background:var(--surface-raised);border-radius:7px;margin-top:6px;padding:9px 11px}
</style>
