<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref} from 'vue'
import {useWorkspace} from '../../stores/workspace'
import UiButton from '../UiButton.vue'
import {useConfirm} from '../use-confirm'
const props=defineProps<{title:string;subtitle?:string;busy?:boolean;dirty?:boolean;error?:string;primary?:string;disabled?:boolean}>()
const emit=defineEmits<{cancel:[];save:[]}>()
const store=useWorkspace(),confirm=useConfirm(),dialog=ref<HTMLDialogElement>()
let editing=false
onMounted(()=>{
  editing=store.editing
  store.editing=true
  dialog.value?.showModal()
  dialog.value?.querySelector<HTMLElement>('[data-focus]')?.focus({preventScroll:true})
})
onBeforeUnmount(()=>{dialog.value?.close();store.editing=editing})
async function cancel(){
  if(!props.busy&&(!props.dirty||await confirm('放弃未保存的修改？')))emit('cancel')
}
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialog" class="sales-dialog" :aria-label="title" @cancel.prevent="cancel">
      <header><div><h2>{{title}}</h2><p v-if="subtitle">{{subtitle}}</p></div><UiButton :disabled="busy" @click="cancel">{{primary?'取消':'关闭'}}</UiButton></header>
      <form @submit.prevent="emit('save')">
        <div class="sales-scroll" data-picker-scroll><slot/></div>
        <footer v-if="primary||error||$slots.footer">
          <span v-if="error" role="alert">{{error}}</span><slot v-else name="footer"/>
          <UiButton v-if="primary" variant="primary" type="submit" :loading="busy" :disabled="disabled">{{busy?'正在保存…':primary}}</UiButton>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>
<style scoped>
dialog.sales-dialog{display:none;width:min(680px,calc(100vw - 24px));max-width:none;height:fit-content;max-height:min(88dvh,930px);padding:0;overflow:hidden;border-radius:16px;border:1px solid var(--control-border);color:var(--text);background:var(--panel);box-shadow:0 24px 80px #0006;margin:auto}
dialog.sales-dialog[open]{display:flex;flex-direction:column}
.sales-dialog::backdrop{background:#050510a8;backdrop-filter:blur(3px)}
header,footer{display:flex;justify-content:space-between;gap:16px;align-items:center;flex:none;padding:14px 22px}
header{border-bottom:1px solid var(--line)}
h2{font-size:18px;letter-spacing:.01em;margin:0}
header p{margin:4px 0 0;color:var(--muted);font-size:12px;overflow-wrap:anywhere;line-height:1.6;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
form{display:flex;flex-direction:column;min-height:0;overflow:hidden}
.sales-scroll{min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:18px 22px;container-type:inline-size}
footer{border-top:1px solid var(--line);font-size:12px;color:var(--muted);line-height:1.6;overflow-wrap:anywhere}
footer :deep(.ui-button){margin-left:auto;flex:none}
.sales-scroll :deep(input[type="checkbox"]){width:16px;height:16px;flex:none;vertical-align:middle;margin:0 4px 0 0;accent-color:var(--accent);cursor:pointer}
.sales-scroll :deep(label:has(input[type="checkbox"])){cursor:pointer;line-height:1.6}
footer span[role=alert]{color:var(--red)}
@media(max-width:520px){header,footer,.sales-scroll{padding:12px 14px}footer{gap:8px;flex-wrap:wrap}footer>span{flex:1 1 0;min-width:0}}
</style>
