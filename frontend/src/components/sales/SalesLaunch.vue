<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import {useRouter} from 'vue-router'
import type {SourceTask,Task} from '../../api/types'
import {salesApi} from '../../api/sales'
import {useWorkspace} from '../../stores/workspace'
import {errorText} from './model'
import SalesEditor from './SalesEditor.vue'
import UiButton from '../UiButton.vue'
import Capture from '../fieldwork/Capture.vue'
const capturing=ref(false),manualText=ref('')
const props=defineProps<{projectId?:string;source?:{kind:'message'|'meeting';id:string};text?:string;task?:Task;linked?:SourceTask[];disabled?:boolean}>()
const emit=defineEmits<{saved:[]}>()
const store=useWorkspace(),router=useRouter(),show=ref(false),busy=ref(false)
const project=computed(()=>{
  const set=new Set(props.linked?.map(t=>t.projectId||'').filter(Boolean))
  return props.projectId||props.task?.projectId||(set.size===1?[...set][0]:'')
})
const reply=computed(()=>props.source?.kind==='message'&&/LP-[0-9a-f]{12}/i.test(props.text||''))
async function open(){
  if(!reply.value){if(props.task)show.value=true;else capturing.value=true;return}
  busy.value=true
  try{
    const entry=await salesApi.match(project.value,props.text||'')
    await router.push({name:'projects',query:{project:entry.projectId,section:'follow',entry:entry.id,reply:props.source?.id}})
  }catch(e){store.tell(errorText(e),true)}
  finally{busy.value=false}
}
async function saved(){
  show.value=false
  await nextTick()
  emit('saved')
}
</script>
<template>
  <UiButton v-if="store.data?.projects.length" :disabled="disabled||busy||store.busy||(!task&&store.editing)" @click="open">
    {{reply?'核对协作回执':task?'记录到项目':'记工作'}}
  </UiButton>
  <Capture v-if="capturing" :project-id="project" :source="source" manual @manual="v=>{manualText=v;capturing=false;show=true}" @cancel="capturing=false" @saved="capturing=false;saved()"/>
  <SalesEditor v-if="show" kind="log" :project-id="project" :source="source" :task-id="task?.id"
    :initial-title="manualText||text" @saved="saved" @cancel="show=false"/>
</template>
