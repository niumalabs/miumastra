<script setup lang="ts">
import { workspaceNav } from '../workspace-navigation'
const taskTabs = ['today','upcoming','tasks','inbox','done','filters'].map(id =>
  workspaceNav.tasks.links.find(link=>link.id===id)!)
defineProps<{selected:string}>()
</script>

<template>
  <nav class="task-tabs" aria-label="任务视图">
    <RouterLink v-for="item in taskTabs" :key="item.id" :to="item.to" custom v-slot="{href,navigate}">
      <a :class="{chosen:item.id===selected}" :aria-current="item.id===selected?'page':undefined"
         :href="href" @click="navigate">{{ item.id==='inbox'?'待分类':item.label }}</a>
    </RouterLink>
  </nav>
</template>

<style scoped>
.task-tabs{
  grid-column:1/-1;display:flex;gap:4px;min-width:0;
  border-bottom:1px solid var(--line);padding-bottom:7px;
}
.task-tabs a{
  display:grid;place-items:center;position:relative;min-height:34px;padding:0 14px;
  font-size:13px;font-weight:550;line-height:1.4;white-space:nowrap;color:var(--muted);border-radius:var(--nav-control-radius)
}
.task-tabs a:not(.chosen):hover{background:var(--surface-raised);color:var(--text)}
.task-tabs a.chosen{color:var(--focus);background:var(--active)}
.task-tabs a.chosen::after{
  content:"";position:absolute;bottom:-8px;inset-inline:12px;
  height:2px;border-radius:2px;background:currentColor
}
@media(max-width:790px){.task-tabs a{padding-inline:9px}}
@media(max-width:705px) and (min-width:641px),(max-width:480px){
  .task-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
  .task-tabs a{min-height:36px;padding:0 4px}
  .task-tabs a.chosen::after{bottom:0;inset-inline:32%}
}
</style>
