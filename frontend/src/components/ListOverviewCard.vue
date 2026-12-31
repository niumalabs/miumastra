<script setup lang="ts">
import WorkspaceEmblem from './WorkspaceEmblem.vue'
import { listTint } from '../workbench/catalog/name-mark'
import type { CatalogEntry } from '../api/types'
import CatalogProgress from './CatalogProgress.vue'
import UiButton from './UiButton.vue'

defineProps<{
  list: CatalogEntry & { completed: number; total: number; pending: number; ratio: number }
  disabled: boolean
}>()
defineEmits<{ edit: []; archive: [] }>()
</script>

<template>
  <article class="catalog-card" :style="{ '--list-tint':listTint(list.name,list.color) }">
    <header>
      <WorkspaceEmblem class="list-mark" kind="list" :icon="list.icon" :name="list.name"/>
      <h2 class="catalog-name">{{ list.name }}</h2>
    </header>
    <CatalogProgress :item="list"/>
    <footer class="list-footer">
      <RouterLink class="card-link" :to="{ name:'tasks',query:{list:list.id} }" :title="list.name" :aria-label="'查看任务 · '+list.name">
        查看任务
      </RouterLink>
      <UiButton :disabled="disabled" :aria-label="'编辑清单 · '+list.name" @click="$emit('edit')">编辑</UiButton>
      <UiButton :disabled="disabled" :aria-label="(list.archivedAt?'恢复使用':'归档')+' · '+list.name" @click="$emit('archive')">
        {{ list.archivedAt?'恢复使用':'归档' }}
      </UiButton>
    </footer>
  </article>
</template>

<style scoped>
.catalog-card {
  --light-at: right top;
  --tone: color-mix(in srgb,var(--list-tint) 36%,white);
  gap: 13px;
  padding: 16px 17px 12px;
}
/* A dark swatch still needs a legible progress bar and link. */
@supports (color: oklch(from red l c h)) {
  .catalog-card { --tone: oklch(from var(--list-tint) max(.78,l) c h); }
}
header,.list-footer { display: flex; align-items: center; }
header { gap: 10px; min-height: 40px; }
.list-mark { --emblem-size: 34px; color: var(--tone); }
h2 { font-size: 16px; }
.list-footer { gap: 5px; padding-top: 10px; border-top: 1px solid var(--line); flex-wrap: wrap; }
.list-footer .card-link {
  align-items: center;
  border: none;
  padding: 0;
  margin: 0 auto 0 0;
  min-height: 32px;
  gap: 4px;
  color: var(--tone);
  font-weight: 550;
}
.card-link::after { content: ''; position: absolute; inset: 0; border-radius: var(--radius); }
.card-link:focus-visible { outline: none; }
.card-link:focus-visible::after { outline: 2px solid var(--focus); outline-offset: 2px; }
.list-footer .ui-button {
  position: relative;
  z-index: 1;
  min-height: 32px;
  padding: 4px 7px;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
  border-color: transparent;
  background: transparent;
}
.list-footer .ui-button:is(:hover,:focus-visible):not(:disabled) { color: var(--text); background: var(--surface-raised); }
@media (pointer:coarse) {
  .list-footer .card-link,.list-footer .ui-button { min-height: 40px; }
}
</style>
