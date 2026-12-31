<script setup lang="ts">
import {computed,inject} from 'vue'
import {RouterLink,type RouteLocationRaw} from 'vue-router'
import {showTaskKey} from '../composables/task-details'

defineOptions({inheritAttrs:false})
const props=defineProps<{to:RouteLocationRaw}>()
const showTask=inject(showTaskKey,null)
// Mixed source lists may also link to meetings, messages and projects.
const target=computed(()=>{
  const to=props.to
  if(typeof to==='string')return
  if('name' in to?to.name!=='tasks':to.path!=='/tasks')return
  const id=to.state?.homeTask
  if(typeof id==='string'&&id!=='new')return id
  const q=to.query
  const number=q?.focus??String(q?.q??'').match(/^#(\d+)$/)?.[1]
  if(number&&Number.isInteger(Number(number)))return Number(number)
})
function visit(event:MouseEvent){
  if(!showTask||target.value===undefined||event.defaultPrevented||event.button!==0||
    event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return
  event.preventDefault()
  showTask(target.value)
}
</script>
<template>
  <RouterLink :to="to" custom v-slot="{href,navigate}">
    <a v-bind="$attrs" :href="href" :aria-haspopup="target!==undefined?'dialog':undefined" @click="visit($event);navigate($event)"><slot/></a>
  </RouterLink>
</template>
