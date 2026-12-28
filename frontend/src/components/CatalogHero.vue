<script setup lang="ts">
import { useId } from 'vue'
import type { CatalogKind } from '../api/types'
import PageHeading from '../workbench/core/PageHeading.vue'
// The desktop asset server only serves bundled JS, CSS and PDF maps.
import lists from '../assets/catalog-lists.svg?inline'
import summit from '../assets/catalog-summit.svg?inline'

defineProps<{ kind: CatalogKind; count: number }>()
const id = useId()
</script>

<template>
  <div class="catalog-hero" :class="kind">
    <img class="scene" :src="kind==='lists'?lists:summit" alt="" draggable="false">
    <PageHeading :title="kind==='lists'?'清单管理':'项目总览'" :summary="'共 '+count+(kind==='lists'?' 个清单':' 个项目')">
      <template #mark>
        <svg class="emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient v-if="kind==='lists'" :id="id" x1=".15" x2=".8" y2="1">
              <stop stop-color="#fff"/>
              <stop offset=".48" stop-color="#d4bdff"/>
              <stop offset="1" stop-color="#9374ff"/>
            </linearGradient>
            <linearGradient v-else :id="id" x1=".25" x2=".54" y2="1">
              <stop stop-color="#64ccff"/>
              <stop offset=".49" stop-color="#3a77eb"/>
              <stop offset="1" stop-color="#4c50ca"/>
            </linearGradient>
          </defs>
          <g v-if="kind==='lists'" stroke-linejoin="round">
            <path d="M5 39 32 53 59 39v4Q59 45 57 46L35 58Q32 59.5 29 58L7 46Q5 45 5 43Z" fill="#9170fc"/>
            <path d="M5 31 32 45 59 31v3Q59 36 57 37L35 49Q32 50.5 29 49L7 37Q5 36 5 34Z" fill="#c3a7ff"/>
            <g class="top-sheet">
              <path d="M6.6 20 29.2 7.5Q32 6 34.8 7.5L57.4 20Q61 22 57.4 24L34.8 36.5Q32 38 29.2 36.5L6.6 24Q3 22 6.6 20Z" :fill="'url(#'+id+')'" stroke="#efeaff" stroke-width="1.3"/>
              <path d="m21 22 8 4.6 14-8" stroke="#5b42bb" stroke-width="4" stroke-linecap="round"/>
            </g>
          </g>
          <g v-else stroke-linejoin="round">
            <path d="M4 16a7 7 0 0 1 7-7h11q3 0 5.5 2.5L31 15h21a7 7 0 0 1 7 7v24H4Z" fill="#5178e5" stroke="#98caff" stroke-width="1.5"/>
            <g class="project-files">
              <rect x="11" y="16" width="41" height="26" rx="4" fill="#ace9ff" transform="rotate(-8 32 30)"/>
              <rect x="10" y="19" width="44" height="25" rx="4" fill="#f4fcff"/>
            </g>
            <path d="M5 49h54v2q-.8 7-7 7H12q-6.2 0-7-7Z" fill="#3557bd"/>
            <path d="M7 24h50a5 5 0 0 1 5 5l-3 21q-.8 6-7 6H12q-6.2 0-7-6L2 29a5 5 0 0 1 5-5Z"
              :fill="'url(#'+id+')'" stroke="#ecfbff" stroke-opacity=".7" stroke-width="1.2"/>
            <g stroke="white" stroke-linecap="round">
              <path d="M24 32v8h11v8" opacity=".5" stroke-width="2"/>
              <path d="M15 32h13m-4 8h16m-5 8h5" stroke-width="4.6"/>
            </g>
            <path d="M49 43.6 53.4 48 49 52.4 44.6 48Z" fill="#ffcb74" stroke="#fff0c2" stroke-width=".7"/>
          </g>
        </svg>
      </template>
      <slot/>
    </PageHeading>
  </div>
</template>

<style scoped>
.catalog-hero {
  --sky: #282342;
  --edge: #1f1d36;
  --glow: #b295ff;
  position: relative;
  isolation: isolate;
  container-type: inline-size;
  min-width: 0;
  border-radius: 16px;
  background: linear-gradient(115deg, var(--sky), var(--edge) 80%);
}
.projects { --sky: #1d2845; --edge: #192139; --glow: #89ceff; }
.catalog-hero::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
  border: 1px solid color-mix(in srgb,var(--glow) 20%,transparent);
}
.scene {
  z-index: -1;
  position: absolute;
  inset: 0 0 0 auto;
  height: 100%;
  width: min(90%, 1050px);
  object-fit: cover;
  object-position: 52% top;
  border-radius: inherit;
  mask-image: linear-gradient(to right,transparent,#000 27%,#000 83%,#0005);
  pointer-events: none;
  user-select: none;
}
.workbench-page-heading {
  padding: 20px clamp(16px, 2.5cqw, 32px);
  min-height: clamp(108px, 12.4cqw, 145px);
  align-items: center;
  flex-wrap: nowrap;
  --page-title-size: 28px;
}
.catalog-hero :deep(.page-heading-identity) { align-items: center; flex: 0 1 auto; }
.catalog-hero :deep(.page-heading-copy p) { color: color-mix(in srgb,var(--glow) 52%,var(--text)); }
.catalog-hero :deep(.page-heading-actions) { flex: none; }
.catalog-hero :deep(.ui-button) { box-shadow: 0 3px 14px #0f0f2833; }
.emblem {
  flex: none;
  width: 56px;
  height: 56px;
  filter: drop-shadow(0 2px 9px color-mix(in srgb,var(--glow) 24%,transparent));
}
@media (prefers-reduced-motion:no-preference) and (hover:hover) {
  .top-sheet, .project-files { transition: transform .38s ease-out; }
  .catalog-hero:hover :is(.top-sheet, .project-files) { transform: translateY(-3px); }
}
@container (max-width: 740px) {
  .scene { width: 100%; object-position: 43% center; mask-image: linear-gradient(to right,transparent 16%,#000 50%,#000 75%,#0006); }
  .workbench-page-heading { --page-title-size: 24px; }
  .emblem { width: 45px; height: 45px; }
}
@container (max-width: 510px) {
  .workbench-page-heading { padding: 13px 14px 36px; --page-title-gap: 8px; min-height: 102px; }
  .emblem { width: 36px; height: 36px; }
  .scene {
    width: 100%; height: 66px; top: auto; object-position: 63% top;
    mask-image: linear-gradient(transparent,#000 32%), radial-gradient(ellipse 144px 45px at 58px 2px,transparent 44%,#000 96%);
    mask-composite: intersect;
  }
  .catalog-hero :deep(.page-heading-copy) { text-shadow: 0 1px 6px var(--edge); }
  .catalog-hero :deep(.page-heading-copy h1) { font-size: 21px; }
  .catalog-hero :deep(.page-heading-copy p) { margin-top: 1px; }
  .catalog-hero :deep(.ui-button) { padding-inline: 9px; }
}
</style>
