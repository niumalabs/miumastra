<script setup lang="ts">
import { computed } from 'vue'
import { catalogIcons, nameMark, type CatalogIcon } from '../workbench/catalog/name-mark'

const props=defineProps<{ icon?:CatalogIcon|null; name:string; finish:string; kind:'list'|'project' }>()
const mark=computed(()=>nameMark(props.name,props.kind,props.icon))
const glyph=computed(()=>mark.value.subject==='initial' ? null : catalogIcons[mark.value.subject])
</script>

<template>
  <g :data-project-mark="kind==='project'?mark.subject:undefined"
    :data-list-mark="kind==='list'?mark.subject:undefined" :color="mark.color">
    <defs>
      <linearGradient :id="finish+'-field'" :gradientTransform="`rotate(${mark.angle} .5 .5)`">
        <stop stop-color="currentColor"/>
        <stop :offset="mark.fold" stop-color="currentColor"/>
        <stop :offset="mark.fold" :stop-color="'color-mix(in srgb, currentColor 42%, '+mark.tint+')'"/>
        <stop offset="1" :stop-color="mark.tint"/>
      </linearGradient>
    </defs>
    <rect x="2.5" y=".5" width="35" height="35" rx="10" :fill="'url(#'+finish+'-field)'"/>
    <rect x="2.5" y=".5" width="35" height="35" rx="10" :fill="'url(#'+finish+')'" stroke="#ffffff" stroke-opacity=".24"/>
    <g fill="#19213d" stroke="#19213d" stroke-width="0">
      <g v-if="mark.subject==='briefcase'">
        <rect x="15" y="7.5" width="10" height="8" rx="2.5" stroke-width="2.6" fill="none"/>
        <rect x="7" y="11" width="26" height="18" rx="4"/>
        <path d="M7 18q13 5 26 0m-13 1v4" stroke="currentColor" stroke-width="2.2" fill="none"/>
      </g>
      <g v-else-if="mark.subject==='bid'">
        <path d="M13 5h10l7 7v16a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z"/>
        <path d="M22 5v6a2 2 0 0 0 2 2h6Z" fill="currentColor" opacity=".78"/>
        <path d="m14.5 21 4 4 7-8" stroke="currentColor" stroke-width="2.8" fill="none"/>
      </g>
      <g v-else-if="mark.subject==='flask'">
        <path d="M14 6h12m-9 1v8L9.6 26a2 2 0 0 0 1.8 3h17.2a2 2 0 0 0 1.8-3L23 15V7" stroke-width="2.8" fill="none"/>
        <path d="M14 20q3 2 6 0t6 0l5 8H9Z"/>
        <circle cx="22.5" cy="24" r="1.6" fill="currentColor"/>
      </g>
      <g v-else-if="mark.subject==='report'">
        <rect x="8" y="18" width="6" height="11" rx="2"/>
        <rect x="17" y="12" width="6" height="17" rx="2"/>
        <rect x="26" y="6" width="6" height="23" rx="2"/>
      </g>
      <g v-else-if="mark.subject==='person'">
        <circle cx="20" cy="12" r="6.3"/>
        <path d="M9 28c.6-10 21.4-10 22 0q0 2-2 2H11q-2 0-2-2Z"/>
      </g>
      <g v-else-if="mark.subject==='book'">
        <path d="M6.5 8Q14 6 18.7 10v19Q13 25 6.5 27Zm27 0Q26 6 21.3 10v19Q27 25 33.5 27Z"/>
      </g>
      <g v-else-if="mark.subject==='meeting'">
        <path d="M7 15a8 8 0 0 1 8-8h10a8 8 0 0 1 8 8v3a8 8 0 0 1-8 8h-6l-8 5v-6a8 8 0 0 1-4-7Z"/>
        <path d="M14 16.5h.1m5.9 0h.1m5.9 0h.1" stroke="currentColor" stroke-width="3.2"/>
      </g>
      <g v-else-if="mark.subject==='calendar'">
        <rect x="8" y="8" width="24" height="22" rx="4"/>
        <path d="M14 6v5m12-5v5" stroke-width="3"/>
        <path d="M9 15h22m-17 5h.1m5.9 0h.1m5.9 0h.1m-12.1 5h.1m5.9 0h.1" stroke="currentColor" stroke-width="2.6"/>
      </g>
      <g v-else-if="mark.subject==='idea'">
        <path d="M15 25c0-4-5-5-5-11a10 10 0 0 1 20 0c0 6-5 7-5 11Z"/>
        <path d="M16.5 29h7" stroke-width="3"/>
        <path d="m16 14 4 4 4-4m-4 4v7" fill="none" stroke="currentColor" stroke-width="2.2"/>
      </g>
      <path v-else-if="mark.subject==='home'" d="m6 17 14-12 14 12h-4v12h-7v-9h-6v9h-7V17Z"/>
      <path v-else-if="mark.subject==='code'" d="m13 12-7 6 7 6m14-12 7 6-7 6M23 7l-6 22" fill="none" stroke-width="3.4"/>
      <g v-else-if="mark.subject==='network'">
        <path d="M10 23 20 8l10 15M10 23l10 4 10-4" stroke-width="1.8" fill="none" opacity=".58"/>
        <circle cx="20" cy="8.5" r="3.3"/><circle cx="10.5" cy="23" r="3.3"/><circle cx="29.5" cy="23" r="3.3"/>
        <circle cx="20" cy="19" r="2.6"/>
        <path d="M20 9v10l-10 4m10-4 10 4" stroke-width="1.9" fill="none"/>
      </g>
      <path v-else-if="mark.subject==='plane'" d="M31.8 6.7c-1.1-1.1-3.8-.1-5.2 1.3l-5.5 5.5-10.8-1.4-2.1 2.1 8.7 3.6-4.8 5.7-4-.2-1.6 1.6 5.2 2.1 2.1 5.2 1.6-1.6-.2-4 5.7-4.8 3.6 8.7 2.1-2.1-1.4-10.8 5.5-5.5c1.4-1.4 2.4-4.1 1.1-5.4Z" transform="translate(1 -1)"/>
      <g v-else-if="mark.subject==='power'">
        <circle cx="20" cy="18" r="10.5" stroke-width="1.7" opacity=".42" fill="none"/>
        <path d="M22 5 11.8 19.5h7.4L17 31l11.4-15.5h-8L23.1 5Z" stroke-width="1.2"/>
      </g>
      <g v-else-if="mark.subject==='factory'">
        <path d="M9 24V8h4l1 9-5 7Z" opacity=".65"/>
        <path d="M8.5 26V16h5l7-5v6l9-6v15z"/>
        <path d="M13 21h1m5 0h1m5 0h1" stroke="currentColor" stroke-width="2.6"/>
      </g>
      <g v-else-if="mark.subject==='parcel'">
        <path d="M9 12 20 6l11 6-11 6Z" opacity=".6"/>
        <path d="M9 14.5 19 20v10L9 24.5Z"/><path d="M31 14.5 21 20v10l10-5.5Z" opacity=".8"/>
        <path d="M14.5 9 25 15" stroke-width="2.3"/>
      </g>
      <g v-else-if="mark.subject==='chip'">
        <path d="M15 7v22M20 7v22M25 7v22M9 13h22M9 18h22M9 23h22" stroke-width="1.9"/>
        <rect x="11" y="9" width="18" height="18" rx="4"/>
        <rect x="15" y="13" width="10" height="10" rx="2" fill="currentColor"/>
        <rect x="17" y="15" width="6" height="6" rx="1"/>
      </g>
      <g v-else-if="glyph?.shape" transform="translate(8 6)">
        <path :d="glyph.shape" fill-rule="evenodd"/>
        <path v-if="glyph.detail" :d="glyph.detail" stroke="currentColor" stroke-width="2.4" fill="none"/>
      </g>
      <text v-else x="20" y="18.8" text-anchor="middle" dominant-baseline="central" font-size="20" font-weight="750">{{ mark.initial }}</text>
    </g>
  </g>
</template>

<style scoped>
/* Keep dark user swatches legible under the dark glyph, including at sidebar scale. */
[data-list-mark] { color: color-mix(in srgb,var(--list-tint) 36%,white); }
@supports (color: oklch(from red l c h)) {
  [data-list-mark] { color: oklch(from var(--list-tint) clamp(.78,l,.9) c h); }
}
</style>
