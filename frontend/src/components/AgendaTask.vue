<script setup lang="ts">
import type {Task} from '../api/types'
import StatusBadge from './StatusBadge.vue'
import TaskLink from './TaskLink.vue'

defineProps<{task:Task}>()
</script>

<template>
  <article class="source-task-row agenda-task">
    <TaskLink :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}" :title="task.title">
      <strong>{{ task.title }}</strong>
      <span class="schedule"><slot/></span>
      <StatusBadge :status="task.status"/>
    </TaskLink>
  </article>
</template>

<style scoped>
.source-task-row.agenda-task{margin:0;padding:0}
.agenda-task a{
  display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto;gap:3px 12px;
  width:100%;min-width:0;padding:10px var(--agenda-inset,8px);border-radius:7px;color:var(--text)
}
.agenda-task a:is(:hover,:focus-visible){background:var(--active);color:var(--focus)}
.agenda-task a:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
.agenda-task strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.5}
.schedule{grid-column:1;display:flex;gap:4px 14px;flex-wrap:wrap;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.agenda-task .status-badge{grid-area:1/2/3/3}
@media(max-width:600px){.agenda-task strong{-webkit-line-clamp:3}}
</style>
