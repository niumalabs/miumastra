<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {useRoute} from 'vue-router'
import {api} from '../api/client'
import type {TaskDialog,TaskTarget} from '../composables/task-details'
import TaskProgress from './TaskProgress.vue'
import type {TaskInput} from '../api/types'
import type {AttachmentDraft} from '../api/attachment-commands'
import {useWorkspace} from '../stores/workspace'
import TaskEditor from './TaskEditor.vue'

const store=useWorkspace(),route=useRoute()
const dialog=ref<HTMLDialogElement>(),editor=ref<InstanceType<typeof TaskEditor>>()
const current=shallowRef<TaskDialog>()
const editorProps=computed(()=>{
  const request=current.value
  if(request?.mode==='create')return {initial:request.initial,projectId:request.projectId,listId:request.listId}
  if(request?.mode==='edit')return {task:request.task}
})
function open(target:TaskTarget){
  if(store.busy||store.editing||current.value){store.tell('请先完成当前操作。',true);return}
  if(typeof target!=='object'){
    const task=store.data?.tasks.find(t=>typeof target==='number'?t.number===target:t.id===target)
    if(!task||task.deletedAt){store.tell('任务已删除或不可用。',true);return}
    target={mode:'edit',task}
  }
  store.editing=true
  store.tell('')
  current.value=target
  void nextTick(()=>{
    if(!current.value)return
    dialog.value?.showModal()
    dialog.value?.querySelector<HTMLElement>('input[required], textarea')?.focus({preventScroll:true})
  })
}
function close(){
  if(!current.value)return
  dialog.value?.close()
  current.value=undefined
  store.editing=false
}
// Escape should dismiss only this layer, even when the browser groups
// two consecutive showModal() calls into a single close request.
function escape(event:KeyboardEvent){
  if(event.defaultPrevented||event.isComposing||(event.target as Element).closest('dialog')!==dialog.value)return
  event.preventDefault()
  event.stopPropagation()
  requestCancel()
}
function requestCancel(){
  if(editor.value)void editor.value.requestCancel()
  else cancel()
}
function cancel(){
  if(store.busy)return
  close()
  void store.refresh(true,true)
}
async function save(input:TaskInput,attachments?:AttachmentDraft){
  const request=current.value
  if(!request)return
  if(request.mode==='create'){
    await store.saveTask(undefined,input,attachments,()=>{request.onCreated?.();close()})
  }else if(request.mode==='edit')await store.saveTask(request.task,input,attachments,close)
}
async function saveProgress(text:string){
  const request=current.value
  if(!request||request.mode==='create'||request.mode==='edit')return
  const {mode,task}=request
  if(mode==='progress')await store.write(()=>api.progress(task,text),'进展已记录。',close)
  else await store.write(()=>api.transition(task,mode,text),mode==='complete'?'任务已完成。':'任务已关闭。',close)
}
watch(()=>route.fullPath,close)
onBeforeUnmount(close)
defineExpose({open})
</script>
<template>
  <dialog v-if="current" ref="dialog" class="classic-dialog legacy-task-dialog" aria-label="任务详情" @keydown.esc="escape" @cancel.prevent="requestCancel">
    <p v-if="store.error" role="alert" class="workspace-notice is-error">{{ store.notice }}</p>
    <TaskEditor v-if="current.mode==='create'||current.mode==='edit'" ref="editor"
      v-bind="editorProps"
      @deleted="close" @save="save" @cancel="cancel"/>
    <TaskProgress v-else :task="current.task" :mode="current.mode" @save="saveProgress" @cancel="cancel"/>
  </dialog>
</template>
