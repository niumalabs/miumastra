<script setup lang="ts">
import WorkspaceEmblem from './WorkspaceEmblem.vue'
import CatalogProgress from './CatalogProgress.vue'
import type { CatalogEntry } from '../api/types'

defineProps<{
  project: CatalogEntry & { completed:number; total:number; pending:number; ratio:number; late:number }
  statusLabel: string
}>()
defineEmits<{ open: [] }>()
</script>

<template>
  <article class="project-card" :data-project-status="project.status || 'active'">
    <header>
      <WorkspaceEmblem class="project-mark" kind="project" :icon="project.icon" :name="project.name"/>
      <h2><button type="button" class="project-name" :title="project.name" @click="$emit('open')"><span class="catalog-name">{{ project.name }}</span></button></h2>
      <span class="project-status">{{ statusLabel }}</span>
    </header>
    <CatalogProgress :item="project"/>
  </article>
</template>

<style scoped>
.project-card {
  --light-at: left top;
  --tone: var(--project-tint);
  padding: 16px 18px 15px;
}
header { display: flex; align-items: center; }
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
</style>
