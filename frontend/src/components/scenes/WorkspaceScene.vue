<script setup lang="ts">
import { useId, type Component } from 'vue'
import type { SceneName } from './scene'
import TaskScene from './TaskScene.vue'
import PlanningScene from './PlanningScene.vue'
import WorkScene from './WorkScene.vue'
import ProjectScene from './ProjectScene.vue'

defineProps<{ scene: SceneName }>()
const illustrations = {
  tasks: TaskScene, quadrants: TaskScene, done: TaskScene, inbox: TaskScene, filters: TaskScene,
  list: TaskScene, templates: TaskScene,
  calendar: PlanningScene, timeline: PlanningScene, week: PlanningScene, upcoming: PlanningScene,
  operations: PlanningScene,
  messages: WorkScene, meetings: WorkScene, ideas: WorkScene, reports: WorkScene, weekly: WorkScene,
  reviews: WorkScene, history: WorkScene, 'project-review': WorkScene,
  project: ProjectScene, board: ProjectScene, brief: ProjectScene, follow: ProjectScene,
  technical: ProjectScene, documents: ProjectScene, profile: ProjectScene,
} satisfies Record<SceneName, Component>

// Each inline SVG owns its own paint and symbol IDs, including during a route transition.
const prefix = 'art-'+useId()+'-'
const paints = {
  '--enamel': 'url(#'+prefix+'enamel)',
  '--paper': 'url(#'+prefix+'paper)',
  '--glass': 'url(#'+prefix+'glass)',
}
</script>

<template>
  <div class="workspace-scene" :data-scene="scene" :style="paints" aria-hidden="true">
    <!-- The center 160 x 88 contains the subject. Side details extend into available space. -->
    <svg viewBox="-80 -44 160 88" focusable="false" fill="none" stroke-linejoin="round" stroke-linecap="round">
      <defs>
        <linearGradient :id="prefix+'enamel'" x1=".18" x2=".75" y2="1">
          <stop stop-color="color-mix(in srgb,currentColor 30%,white)"/>
          <stop offset=".49" stop-color="currentColor"/>
          <stop offset="1" stop-color="color-mix(in srgb,currentColor 59%,#30265f)"/>
        </linearGradient>
        <linearGradient :id="prefix+'paper'" x1=".28" x2=".82" y2="1">
          <stop stop-color="#fcfaff"/>
          <stop offset="1" stop-color="color-mix(in srgb,currentColor 62%,#dfdff1)"/>
        </linearGradient>
        <linearGradient :id="prefix+'glass'" x1=".3" x2=".75" y2="1">
          <stop stop-color="#fff" stop-opacity=".53"/>
          <stop offset=".48" stop-color="#fff" stop-opacity=".02"/>
          <stop offset="1" stop-color="#201e43" stop-opacity=".38"/>
        </linearGradient>
        <g :id="prefix+'ticket'">
          <rect x="-23" y="-9" width="46" height="18" rx="5" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-opacity=".6"/>
          <circle cx="-14" r="3" fill="currentColor"/>
          <path d="M-6-2H15M-6 3H7" stroke="currentColor" stroke-width="2" opacity=".85"/>
        </g>
        <g :id="prefix+'sheet'">
          <path d="M-14-21H8L18-11V17Q18 22 13 22H-13Q-18 22-18 17V-16Q-18-21-14-21Z" fill="var(--paper)"/>
          <path d="M8-21V-14Q8-11 11-11H18" fill="#3b3974" opacity=".46"/>
          <path d="M-10-9H1M-10-2H10M-10 4H10M-10 10H4" stroke="#333055" stroke-width="2.7" opacity=".58"/>
        </g>
        <g :id="prefix+'pencil'">
          <rect x="-4.5" y="-26" width="9" height="43" rx="1.8" fill="#f6b577"/>
          <rect x="-4.5" y="-26" width="9" height="43" rx="1.8" fill="var(--glass)"/>
          <path d="M-4.5-19H4.5M-4.5-16H4.5" stroke="#554264" stroke-width="1.8"/>
          <path d="M-4.5 16H4.5L0 26Z" fill="#fff1c9"/>
          <path d="M-1.7 22H1.7L0 26Z" fill="#52405b"/>
        </g>
        <g :id="prefix+'clock'">
          <circle r="15.5" fill="#282843" stroke="currentColor" stroke-width="2.5"/>
          <circle r="12.5" fill="var(--paper)"/>
          <path d="M0-8V0L6 3" stroke="#4b4367" stroke-width="2.6"/>
        </g>
        <path :id="prefix+'spark'" fill="currentColor" d="M0-7Q1-1 6 0Q1 1 0 7Q-1 1-6 0Q-1-1 0-7Z"/>
      </defs>
      <component :is="illustrations[scene]" :scene="scene" :prefix="prefix"/>
    </svg>
  </div>
</template>

<style scoped>
.workspace-scene {
  position: absolute;
  grid-column: 2 / 3;
  container: illustration / inline-size;
  z-index: -1;
  inset: 0;
  width: min(100%,640px);
  height: 100%;
  margin: auto;
  pointer-events: none;
  overflow: hidden;
  color: var(--banner-color);
  mask-image: linear-gradient(90deg,transparent,#000 min(16%,94px),#000 max(84%,100% - 94px),transparent);
}
.workspace-scene svg {
  width: 100%; height: 100%;
  overflow: visible; display: block;
  opacity: .88;
  background: radial-gradient(ellipse 46% 98% at center,color-mix(in srgb,currentColor 14%,transparent),transparent);
}
/* A long title or a large toolbar always takes precedence over the illustration. */
@container illustration (max-width: 82px) {
  .workspace-scene svg { display: none; }
}
.workspace-scene[data-scene="list"] { color: color-mix(in srgb,var(--banner-color) 74%,#f5f3ff); }
@supports (color: oklch(from red l c h)) {
  .workspace-scene[data-scene="list"] { color: oklch(from var(--banner-color) max(.72,l) c h); }
}
</style>
