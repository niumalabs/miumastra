<script setup lang="ts">
import TaskContext from './TaskContext.vue'
import TaskLink from './TaskLink.vue'
import type { RouteLocationRaw } from 'vue-router'
import type { CatalogEntry,Task } from '../api/types'
import { statusLabels } from '../stores/workspace'

defineProps<{
  task: Task
  project?: CatalogEntry
  list?: CatalogEntry
  to: RouteLocationRaw
  highlight?: boolean
  late: boolean
  reason?: string
  age?: number
}>()
</script>

<template>
  <TaskLink class="line" :to="to" :class="{highlight}">
    <b :title="task.title">{{task.title}}</b>
    <span class="state" :class="{late,waiting:task.status==='waiting',done:task.status==='done'}">{{reason||(late?'已逾期':statusLabels[task.status])}}</span>
    <small>
      <span v-if="!reason">#{{task.number}}</span>
      <TaskContext :project="project?.name" :list="list?.name||'待分类'"/>
      <span v-if="age && age>=7" class="age">{{age}} 天未记进展</span>
      <time v-if="task.status==='done'" :datetime="task.completedDate ?? undefined">{{task.completedDate}}</time>
      <time v-else-if="task.dueDate" :datetime="task.dueDate">截止 {{task.dueDate.slice(5)}} {{task.dueTime}}</time>
    </small>
  </TaskLink>
</template>

<style scoped>
.line{
  display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:4px 14px;
  padding:11px 8px;margin-inline:-8px;border-radius:8px;position:relative;
  color:var(--text);text-decoration:none;
}
.line+.line::before{content:"";position:absolute;inset:0 8px auto;border-top:1px solid #ffffff12}
.line.highlight{box-shadow:inset 2px 0 var(--amber);background:#ffb65208}
.line:is(:hover,:focus-visible){background:#a69eff12;outline-offset:0}
.line:is(:hover,:focus-visible) b{color:var(--focus)}
b{font-size:14px;font-weight:600;line-height:1.5;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
small{grid-column:1/-1;display:flex;align-items:center;gap:3px .75em;font-size:12px;color:#abb2cb;line-height:1.5;white-space:nowrap}
time{margin-left:auto;font-variant-numeric:tabular-nums}
.state{display:flex;align-items:center;gap:6px;color:var(--focus);font-size:12px;font-weight:550;line-height:21px}
.state::before{content:"";width:5px;height:5px;background:currentColor;border-radius:50%}
.waiting{color:var(--amber)}.done{color:var(--green)}.late{color:#ff9caa}
@container(max-width:430px){
 .line{column-gap:8px}
 .state,small{font-size:11px}
 small:has(.age):has(time){display:grid;grid-template-columns:minmax(0,1fr) auto}
 small:has(.age) time{grid-column:2;grid-row:1}
 .age{grid-column:1/-1}
 b{font-size:13px}
}
</style>
