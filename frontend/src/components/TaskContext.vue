<script setup lang="ts">
defineProps<{project?:string; list?:string}>()
</script>

<template>
  <span v-if="project || list" class="task-context">
    <span v-if="project" :title="project">{{ project }}</span>
    <span v-if="list && list!==project" :title="list">{{ list }}</span>
  </span>
</template>

<style scoped>
.task-context{display:inline-grid;grid-auto-flow:column;grid-auto-columns:minmax(0,auto);justify-content:start;align-items:center;min-width:0;max-width:100%;gap:.75em}
.task-context span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.task-context span:first-child:not(:only-child){color:color-mix(in srgb,currentColor 70%,var(--text))}
.task-context span+span::before{content:"/";color:var(--muted);margin-right:.75em}
</style>
