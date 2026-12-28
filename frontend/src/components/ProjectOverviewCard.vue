<script setup lang="ts">
import { useId } from 'vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import type { CatalogEntry } from '../api/types'

defineProps<{
  project: CatalogEntry & { completed:number; total:number; pending:number; ratio:number; late:number }
  statusLabel: string
}>()
defineEmits<{ open: [] }>()
const id = useId()
</script>

<template>
  <article class="project-card" :data-status="project.status || 'active'">
    <svg class="bearings" viewBox="0 0 136 54" stroke="currentColor" fill="none" aria-hidden="true">
      <circle cx="114" cy="86" r="74"/>
      <circle cx="114" cy="86" r="64" stroke-width="8" stroke-dasharray="1 6.45"/>
      <circle cx="114" cy="86" r="54"/>
      <path d="M114 7v22M34 86h22m1-57 16 16M83 12l8 20"/>
    </svg>
    <header>
      <svg class="folder" viewBox="0 0 40 36" fill="none" aria-hidden="true">
        <defs>
          <path :id="id+'-cover'" d="M2.5 18a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3l-2 11a4.8 4.8 0 0 1-5 4H7.8a4 4 0 0 1-4-4Z"/>
          <linearGradient :id="id" x1=".2" x2=".6" y2="1">
            <stop stop-color="#fff" stop-opacity=".74"/>
            <stop offset=".52" stop-color="#fff" stop-opacity=".1"/>
            <stop offset="1" stop-color="#322269" stop-opacity=".17"/>
          </linearGradient>
        </defs>
        <path fill="currentColor" d="M2 8a4 4 0 0 1 4-4h9l5 4h12a4 4 0 0 1 4 4v16a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5Z" opacity=".75"/>
        <rect x="5" y="10" width="28" height="15" rx="2.5" fill="currentColor"/>
        <rect x="6" y="12" width="28" height="15" rx="2.5" fill="white" opacity=".9"/>
        <use :href="'#'+id+'-cover'" fill="currentColor"/>
        <use :href="'#'+id+'-cover'" :fill="'url(#'+id+')'"/>
        <path stroke="white" stroke-linecap="round" stroke-width="2.5" d="M25 27h6" opacity=".8"/>
      </svg>
      <h2><button type="button" class="project-name" @click="$emit('open')">{{ project.name }}</button></h2>
      <span class="state">{{ statusLabel }}</span>
    </header>
    <div class="completion">
      <span v-if="project.total">已完成 {{ project.completed }} / {{ project.total }} 项任务</span>
      <span v-else>暂无任务</span>
      <strong v-if="project.total">{{ project.ratio }}%</strong>
    </div>
    <div class="track" aria-hidden="true"><span :style="{width:project.ratio+'%'}"></span></div>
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
  --tone: var(--accent);
  padding: 16px 18px 15px;
}
.project-card[data-status=planned] { --tone: var(--blue); }
.project-card[data-status=paused] { --tone: var(--amber); }
.project-card[data-status=completed] { --tone: var(--green); }
.bearings {
  position: absolute;
  z-index: -1;
  bottom: 0;
  right: 0;
  width: min(46%,136px);
  height: auto;
  pointer-events: none;
  border-radius: 0 0 var(--radius) 0;
  color: var(--tone);
  opacity: .21;
  mask-image: linear-gradient(150deg,transparent 32%,#000 84%);
}
header,footer,.completion,footer span,.state { display: flex; align-items: center; }
header { gap: 10px; margin-bottom: 18px; }
.folder { width: 34px; height: 32px; flex: none; color: var(--tone); }
h2 { min-width: 0; font-size: 16px; line-height: 1.4; }
.project-name {
  background: none;
  border: 0;
  color: inherit;
  font: inherit;
  padding: 0;
  text-align: left;
  overflow-wrap: anywhere;
}
.project-name::after { content: ''; position: absolute; inset: 0; border-radius: var(--radius); }
.project-name:focus-visible { outline: none; }
.project-name:focus-visible::after { outline: 2px solid var(--focus); outline-offset: 2px; }
.state {
  margin-left: auto;
  flex: none;
  color: var(--tone);
  font-size: 12px;
  gap: 6px;
  border-radius: 6px;
  padding: 4px 8px;
  background: color-mix(in srgb,currentColor 10%,transparent);
}
.state::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.completion,footer { color: var(--muted); font-size: 12px; }
.completion { min-height: 20px; margin: auto 0 8px; justify-content: space-between; gap: 6px; }
strong { color: var(--tone); font-size: 15px; }
.track { border-radius: 4px; height: 6px; background: var(--line); }
.track span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg,color-mix(in srgb,var(--tone) 75%,#454273),var(--tone));
}
footer { margin-top: 16px; gap: 6px 14px; flex-wrap: wrap; }
footer span { gap: 5px; }
footer svg { width: 14px; height: 14px; }
.finished { color: var(--green); }
.late { color: var(--red); }
.arrow {
  pointer-events: none;
  margin: -5px -5px -5px auto;
  width: 24px;
  height: 24px;
  padding: 4px;
  border-radius: 50%;
  color: var(--text);
  background: var(--panel);
}
.project-card:is(:hover,:focus-within) .arrow { color: var(--tone); }
@media (prefers-reduced-motion:no-preference) {
  .arrow { transition: transform var(--motion-fast); }
  .project-card:is(:hover,:focus-within) .arrow { transform: translateX(3px); }
}
</style>
