<script setup lang="ts">
import WorkspaceEmblem from './WorkspaceEmblem.vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import type { CatalogEntry } from '../api/types'

defineProps<{
  project: CatalogEntry & { completed:number; total:number; pending:number; ratio:number; late:number }
  statusLabel: string
}>()
defineEmits<{ open: [] }>()
</script>

<template>
  <article class="project-card" :data-project-status="project.status || 'active'">
    <svg class="bearings" viewBox="0 0 128 46" stroke="currentColor" fill="none" aria-hidden="true">
      <circle cx="103" cy="24" r="34"/>
      <circle cx="103" cy="24" r="26" stroke-width="5" stroke-dasharray="1 4.1"/>
      <circle cx="103" cy="24" r="18"/>
      <path d="M0 13C27 5 33 38 70 24" stroke-dasharray="2.5 4" stroke-linecap="round"/>
      <circle cx="70" cy="24" r="2" fill="currentColor"/>
    </svg>
    <header>
      <WorkspaceEmblem class="project-mark" kind="project" :icon="project.icon" :name="project.name"/>
      <h2><button type="button" class="project-name" :title="project.name" @click="$emit('open')"><span class="catalog-name">{{ project.name }}</span></button></h2>
      <span class="project-status">{{ statusLabel }}</span>
    </header>
    <div class="completion">
      <span v-if="project.total">已完成 {{ project.completed }} / {{ project.total }} 项任务</span>
      <span v-else>暂无任务</span>
      <strong v-if="project.total">{{ project.ratio }}%</strong>
    </div>
    <div class="track" role="progressbar" :aria-label="project.name+'任务进度'" :aria-valuenow="project.ratio"
      :aria-valuetext="project.total?project.ratio+'%':'暂无任务'"><span :style="{width:project.ratio+'%'}"></span></div>
    <footer>
      <span v-if="project.pending">待完成 {{ project.pending }} 项</span>
      <span v-else-if="project.total" class="finished"><CoreIcon name="checkcircle"/>任务已全部完成</span>
      <span v-else>进入项目添加任务</span>
      <span v-if="project.late" class="late"><CoreIcon name="clock"/>逾期 {{ project.late }} 项</span>
      <CoreIcon class="arrow" name="right"/>
    </footer>
  </article>
</template>

<style scoped>
.project-card {
  --light-at: left top;
  --tone: var(--project-tint);
  padding: 16px 18px 15px;
}
.bearings {
  position: absolute;
  z-index: -1;
  bottom: 0;
  right: 0;
  width: 128px;
  height: 46px;
  pointer-events: none;
  border-radius: 0 0 var(--radius) 0;
  color: var(--tone);
  opacity: .32;
  mask-image: linear-gradient(100deg,transparent 4%,#000 76%),linear-gradient(transparent,#000 30%);
  mask-composite: intersect;
}
header,footer,.completion,footer span { display: flex; align-items: center; }
header { gap: 10px; min-height: 40px; margin-bottom: 12px; }
.project-mark { --emblem-size: 34px; color: var(--tone); }
h2 { min-width: 0; font-size: 16px; line-height: 1.4; }
.project-name {
  display: block;
  max-width: 100%;
  background: none;
  border: 0;
  color: inherit;
  font: inherit;
  padding: 0;
  text-align: left;
}
.project-name::after { content: ''; position: absolute; inset: 0; border-radius: var(--radius); }
.project-name:focus-visible { outline: none; }
.project-name:focus-visible::after { outline: 2px solid var(--focus); outline-offset: 2px; }
.project-status { margin-left: auto; }
.completion,footer { color: var(--muted); font-size: 12px; }
.completion { min-height: 20px; margin: auto 0 8px; justify-content: space-between; gap: 6px; }
strong { color: var(--tone); font-size: 15px; }
.track { border-radius: 4px; height: 6px; background: var(--line); }
.track span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--project-progress);
}
footer { margin-top: 16px; gap: 6px 14px; flex-wrap: wrap; padding-inline-end: 38px; }
footer span { gap: 5px; }
footer svg { width: 14px; height: 14px; }
.finished { color: var(--green); }
.late { color: var(--red); }
.arrow {
  pointer-events: none;
  position: absolute;
  bottom: 10px;
  right: 13px;
  width: 24px;
  height: 24px;
  padding: 4px;
  border-radius: 50%;
  color: var(--tone);
  background: color-mix(in srgb,var(--tone) 10%,var(--panel));
}
.project-card:is(:hover,:focus-within) .arrow { color: var(--ink); background: var(--tone); }
@media (prefers-reduced-motion:no-preference) {
  .arrow { transition: background-color var(--motion-fast),color var(--motion-fast); }
}
</style>
