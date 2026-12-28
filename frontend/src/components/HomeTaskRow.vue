<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import type { CatalogEntry,Task } from '../api/types'
import { statusLabels } from '../stores/workspace'
import { listTint } from '../workbench/catalog/name-mark'
import WorkspaceEmblem from './WorkspaceEmblem.vue'
import Icon from './WorkspaceIcon.vue'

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
  <RouterLink class="line" :to="to" :class="{highlight}">
    <WorkspaceEmblem v-if="list" kind="list" :name="list.name" :icon="list.icon" :style="{'--list-tint':listTint(list.name,list.color)}"/>
    <WorkspaceEmblem v-else-if="project" kind="project" :name="project.name" :icon="project.icon"/>
    <span v-else class="inbox"><Icon name="inbox"/></span>
    <span class="copy">
      <b :title="task.title">{{task.title}}</b>
      <small>
        <span v-if="!reason">#{{task.number}}</span>
        <span v-if="project" :title="project.name">{{project.name}}</span>
        <span v-if="!project || project.name!==list?.name" :title="list?.name">{{list?.name||'待分类'}}</span>
        <span v-if="task.status==='done'">{{task.completedDate}}</span>
        <span v-else-if="task.dueDate">截止 {{task.dueDate.slice(5)}} {{task.dueTime}}</span>
        <span v-if="age && age>=7">{{age}} 天未记进展</span>
      </small>
    </span>
    <span class="state" :class="{late,waiting:task.status==='waiting',done:task.status==='done'}">{{reason||(late?'已逾期':statusLabels[task.status])}}</span>
  </RouterLink>
</template>

<style scoped>
.line{display:flex;gap:11px;align-items:center;min-width:0;padding:11px 6px;margin-inline:-6px;color:var(--text);text-decoration:none;--emblem-size:32px}
.line+.line{border-top:1px solid #ffffff10}
.line.highlight{box-shadow:inset 2px 0 var(--amber);background:#ffb65208;border-radius:6px}
.line:hover,.line:focus-visible{background:#a69eff10;border-radius:9px}
.inbox{display:grid;place-items:center;background:#ada1ff1f;border-radius:9px;color:var(--focus);width:32px;height:30px;flex:none}
.inbox svg{width:18px}
.copy{min-width:0;flex:1}
b{font-size:14px;font-weight:600;line-height:1.5;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
small{display:flex;flex-wrap:wrap;gap:3px 10px;font-size:12px;color:#b0b6cf;margin-top:4px;line-height:1.4}
small span{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.state{color:#c1b5ff;white-space:nowrap;font-size:12px;font-weight:550;padding:4px 8px;border-radius:6px;background:color-mix(in srgb,currentColor 11%,transparent)}
.waiting{color:var(--amber)}.done{color:var(--green)}.late{color:#ff9caa}
@container(max-width:430px){
 .line{gap:7px;--emblem-size:26px;align-items:flex-start}
 .state{font-size:11px;padding:3px 5px}
 small{font-size:11px}
 b{font-size:13px}
}
</style>
