<script setup lang="ts">
import PageHeading from '../workbench/core/PageHeading.vue'
import WorkspaceEmblem, { type EmblemKind } from './WorkspaceEmblem.vue'

defineProps<{
  title: string
  summary?: string
  date?: string
  kind: EmblemKind
  projectStatus?: string
}>()
</script>

<template>
  <PageHeading class="workspace-banner" :class="{'long-name':title.length>10}" :title="title" :summary="summary" :date="date"
    :data-banner="kind" :data-project-status="projectStatus">
    <template #mark><WorkspaceEmblem class="visual-mark" :kind="kind"/></template>
    <template v-if="$slots.summary" #summary><slot name="summary"/></template>
    <template #decoration>
      <slot name="decoration">
        <svg class="bearing-route" viewBox="46 0 520 88" aria-hidden="true" fill="none"
          stroke="currentColor" preserveAspectRatio="xMidYMid slice">
          <g opacity=".2">
            <circle cx="306" cy="90" r="81"/>
            <circle cx="306" cy="90" r="71" stroke-width="7" stroke-dasharray="1 5.2"/>
            <circle cx="306" cy="90" r="60"/>
            <path d="M306 1v21m-61 7 13 13m109-13-13 13m-77-28 5 13m53-13-5 13"/>
          </g>
          <g opacity=".15">
            <path v-for="n in 6" :key="n" :transform="'translate(0 '+(n*5)+')'"
              d="M-24 38C126-34 176 107 338 50S458 25 588-4"/>
          </g>
          <path d="M-8 48C109-1 169 108 284 50" stroke-width="1.35" stroke-dasharray="3 5" stroke-linecap="round" opacity=".72"/>
          <circle cx="145" cy="49" r="6" opacity=".32"/>
          <g fill="currentColor" stroke="none">
            <circle cx="145" cy="49" r="2.5"/>
            <path d="M195 16q.8 5.2 6 6-5.2.8-6 6-.8-5.2-6-6 5.2-.8 6-6M403 34q.7 4.3 5 5-4.3.7-5 5-.7-4.3-5-5 4.3-.7 5-5" opacity=".68"/>
            <path d="m290 44 35-13-14 31-7-12Z" opacity=".75"/>
            <path d="m290 44 35-13-21 19Z" fill="white" opacity=".62"/>
            <path d="m304 50 21-19-17 22 3 9Z" fill="#201b42" opacity=".55"/>
          </g>
        </svg>
      </slot>
    </template>
    <template v-if="$slots.default" #default><slot/></template>
  </PageHeading>
</template>

<style scoped>
.workspace-banner {
  --banner-color: var(--project-tint,var(--blue));
  --page-title-size: 26px;
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: minmax(0,max-content) minmax(0,1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 88px;
  margin: 0;
  padding: 13px 18px;
  border: 1px solid color-mix(in srgb,var(--banner-color) 16%,var(--line));
  border-radius: var(--radius);
  background:
    radial-gradient(ellipse at left top,color-mix(in srgb,var(--banner-color) 13%,transparent),transparent 68%),
    linear-gradient(115deg,var(--panel),var(--surface-subtle));
}
[data-banner="list"] { --banner-color: var(--list-tint,var(--accent)); }
[data-banner="messages"],[data-banner="done"] { --banner-color: var(--green); }
[data-banner="meetings"],[data-banner="ideas"],[data-banner="today"] { --banner-color: var(--amber); }
[data-banner="tasks"],[data-banner="filters"],[data-banner="reports"] { --banner-color: var(--accent); }
[data-banner="quadrants"],[data-banner="reviews"] { --banner-color: var(--orchid); }
[data-banner="inbox"] { --banner-color: var(--aqua); }
.workspace-banner :deep(.page-heading-identity) { align-items: center; grid-column: 1; }
.workspace-banner :deep(.page-heading-copy p) { margin-top: 3px; text-wrap: balance; }
.workspace-banner .visual-mark {
  color: var(--banner-color);
  filter: drop-shadow(0 3px 6px color-mix(in srgb,var(--banner-color) 18%,transparent));
}
.workspace-banner :deep(.page-heading-actions) { grid-column: 3; }
.bearing-route {
  position: absolute;
  /* Bound both sides so the illustration never extends under a button. */
  grid-column: 2 / 3;
  z-index: -1;
  inset: 0;
  width: min(100%,540px);
  height: 100%;
  margin: auto;
  color: var(--banner-color);
  opacity: .76;
  mask-image: linear-gradient(90deg,transparent,#000 24%,#000 76%,transparent);
  pointer-events: none;
}
.long-name { grid-template-columns: minmax(0,1fr) auto; }
.long-name :deep(.page-heading-actions) { grid-column: 2; }
.long-name :deep(h1) { font-size: clamp(17px,2.35cqi,22px); text-wrap: balance; line-height: 1.35; }
.long-name .bearing-route { display: none; }
@container (max-width: 655px) {
  .bearing-route { display: none; }
  .workspace-banner { --emblem-size: 36px; --page-title-size: 22px; --page-title-gap: 9px; padding: 12px; gap: 8px; min-height: 76px; }
  .workspace-banner:not(.long-name) :deep(h1) { font-size: var(--page-title-size); }
  .workspace-banner.task-intro { grid-template-columns: minmax(0,1fr); }
  .workspace-banner.task-intro :deep(.page-heading-actions) { grid-column: 1; justify-content: flex-start; }
}
@container (max-width: 435px) {
  .workspace-banner:not(.task-intro,[data-banner="board"],[data-banner="operations"]) { grid-template-columns: minmax(0,1fr); }
  .workspace-banner:not(.task-intro,[data-banner="board"],[data-banner="operations"]) :deep(.page-heading-actions) {
    grid-column: 1; justify-content: flex-start;
  }
}
</style>
