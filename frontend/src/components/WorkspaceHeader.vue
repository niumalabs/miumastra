<script setup lang="ts">
import type { CatalogIcon } from '../workbench/catalog/name-mark'
import WorkspaceScene from './scenes/WorkspaceScene.vue'
import type { SceneName } from './scenes/scene'
import PageHeading from '../workbench/core/PageHeading.vue'
import WorkspaceEmblem, { type EmblemKind } from './WorkspaceEmblem.vue'

defineProps<{
  icon?: CatalogIcon | null
  title: string
  summary?: string
  date?: string
  kind: EmblemKind
  scene?: SceneName
  projectStatus?: string
  projectName?: string
}>()
</script>

<template>
  <PageHeading class="workspace-banner" :class="{'long-name':title.length>10}" :title="title" :summary="summary" :date="date"
    :data-banner="kind" :data-project-status="projectStatus">
    <template #mark>
      <WorkspaceEmblem :icon="icon" class="visual-mark" :kind="kind" :name="kind==='list'||kind==='project'?title:projectName"/>
    </template>
    <template v-if="$slots.summary" #summary><slot name="summary"/></template>
    <template #decoration>
      <slot name="decoration">
        <WorkspaceScene v-if="kind!=='today'" :scene="scene ?? kind"/>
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
.workspace-banner :deep(.page-heading-actions:empty) { display: none; }
.long-name :deep(h1) { font-size: clamp(17px,2.35cqi,22px); text-wrap: balance; line-height: 1.35; }
@container (max-width: 655px) {
  .workspace-banner { --emblem-size: 36px; --page-title-size: 22px; --page-title-gap: 9px; padding: 12px; gap: 8px; min-height: 76px; }
  .workspace-banner:not(.long-name) :deep(h1) { font-size: var(--page-title-size); }
  .workspace-banner.day-cover { grid-template-columns: minmax(0,1fr); }
  .workspace-banner.task-intro:not(.day-cover,[data-banner="quadrants"]) {
    grid-template-columns: minmax(0,max-content) minmax(0,1fr);
  }
  .workspace-banner.task-intro:not([data-banner="quadrants"]) .workspace-scene { grid-row: 1 / 2; }
  .workspace-banner.task-intro :deep(.page-heading-actions) { grid-column: 1 / -1; justify-content: flex-start; }
}
@container (max-width: 419px) {
  .workspace-banner[data-banner="quadrants"] { grid-template-columns: minmax(0,1fr) clamp(88px,27cqi,112px); }
}
@container (max-width: 435px) {
  .workspace-banner:not(.task-intro,[data-banner="board"],[data-banner="operations"]) {
    grid-template-columns: minmax(0,max-content) minmax(0,1fr);
  }
  .workspace-banner:not(.task-intro,[data-banner="board"],[data-banner="operations"]) .workspace-scene { grid-row: 1 / 2; }
  .workspace-banner:not(.task-intro,[data-banner="board"],[data-banner="operations"]) :deep(.page-heading-actions) {
    grid-column: 1 / -1; justify-content: flex-start;
  }
}
</style>
