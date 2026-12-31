<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import type {Task} from '../api/types'
import {api} from '../api/client'
import {tagsOf} from '../composables/task-focus'
import {useWorkspace,statusLabels} from '../stores/workspace'
import {useConfirm} from './use-confirm'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import UiSchedulePicker from './UiSchedulePicker.vue'

const props=defineProps<{available:Task[]}>()
const selected=defineModel<string[]>({required:true})
const emit=defineEmits<{close:[]}>()
const store=useWorkspace()
const confirm=useConfirm()
const action=ref('priority'),value=ref('')
const actions=[
  ['priority','调整优先级'],['status','修改状态'],['projectId','移动到项目'],['listId','移动到清单'],
  ['dueDate','修改截止日期'],['tags','添加标签'],['complete','标记完成'],['delete','删除任务']
].map(([value,label])=>({value,label}))
const options=computed(()=>{
  const field=action.value
  if(field==='projectId'||field==='listId'){
    const rows=store.data?.[field==='projectId'?'projects':'lists']||[]
    return [{value:'',label:field==='projectId'?'未分配项目':'收集箱'},...rows.filter(r=>!r.deletedAt&&!r.archivedAt).map(r=>({value:r.id,label:r.name}))]
  }
  const choices=field==='priority'?{high:'高',medium:'中',low:'低',none:'无优先级'}:{todo:statusLabels.todo,doing:statusLabels.doing,waiting:statusLabels.waiting}
  return Object.entries(choices).map(([value,label])=>({value,label}))
})
watch(action,()=>{value.value=['tags','dueDate','complete','delete'].includes(action.value)?'':options.value[0].value},{immediate:true})
const targets=computed(()=>props.available.filter(t=>selected.value.includes(t.id)))
const all=computed(()=>targets.value.length===props.available.length)
async function apply(){
  const field=action.value,v=value.value.trim()
  const items=targets.value.map(t=>{
    const ref={id:t.id,expectedRevision:t.revision}
    if(field==='complete'||field==='delete')return {...ref,action:field as 'complete'|'delete'}
    return {...ref,patch:{[field]:field==='tags'?[...new Set([...tagsOf(t),v])].join(', '):v}}
  })
  if(field==='tags'&&(!v||/[,，]/.test(v)||items.some(i=>'patch' in i && (i.patch.tags?.length??0)>100))){
    store.tell('请添加单个标签，合并后的标签不能超过 100 字。',true);return
  }
  if(field==='delete'){
    if(!await confirm('确定删除选中的 '+items.length+' 项任务？可在「全部任务 → 已删除」中恢复。','删除任务'))return
    await store.write(()=>api.batchTasks(items),'已删除 '+items.length+' 项任务。',()=>emit('close'))
    return
  }
  const target=['tags','dueDate'].includes(field)?v:field==='complete'?'':options.value.find(o=>o.value===v)?.label
  if(!await confirm('将 '+items.length+' 项任务「'+actions.find(a=>a.value===field)?.label+'」'+(target?' → '+target:'')+'？'))return
  await store.write(()=>api.batchTasks(items),'已处理 '+items.length+' 项任务',()=>emit('close'))
}
</script>
<template>
  <div class="batch control-line" role="group" aria-label="批量操作">
    <label><input type="checkbox" :checked="all" :disabled="!available.length" @change="selected=all?[]:available.map(t=>t.id)">全选当前显示 · 已选 {{ targets.length }}</label>
    <UiSelect compact label="批量操作类型" :options="actions" v-model="action"/>
    <UiSchedulePicker kind="date" v-if="action==='dueDate'" compact label="截止日期" v-model="value" :clearable="false"/>
    <input v-else-if="action==='tags'" v-model="value" placeholder="标签名称" aria-label="添加标签" maxlength="100">
    <UiSelect v-else-if="action!=='complete'&&action!=='delete'" compact label="目标值" :options="options" v-model="value"/>
    <div class="batch-actions">
      <UiButton :variant="action==='delete'?'danger':'primary'" :disabled="store.busy||store.editing||!targets.length||targets.length>500||(['tags','dueDate'].includes(action)&&!value.trim())" @click="apply">{{ action==='delete'?'删除所选':'应用' }}</UiButton>
      <UiButton @click="emit('close')">取消</UiButton>
    </div>
    <small v-if="targets.length>500">每次最多处理 500 项</small>
  </div>
</template>
<style scoped>
.batch{display:flex;gap:8px;flex-wrap:wrap;align-items:center;position:sticky;top:6px;z-index:5;margin-bottom:12px;padding:10px 12px;border-radius:11px;background:var(--panel);border:1px solid var(--accent);box-shadow:0 6px 18px #0002}
.batch label{font-size:13px;color:var(--focus);display:flex;gap:7px;align-items:center;margin-right:auto}
.batch input[type=checkbox]{width:16px;height:16px;accent-color:var(--accent)}
.batch>input,.batch :deep(.ui-popover){width:auto;max-width:min(200px,100%);min-width:0}
.batch-actions{display:flex;gap:8px}
@media(max-width:915px){
 .batch{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:9px}
 .batch label,.batch-actions,.batch small,.batch :deep(.ui-popover:has(+.batch-actions):nth-child(2)){grid-column:1/-1}
 .batch>input,.batch :deep(.ui-popover){max-width:none;width:100%}
 .batch :deep(.picker-trigger){gap:4px;padding-inline:7px}
 .batch-actions .ui-button{flex:1}
}
</style>
