<script setup lang="ts">
import { useId } from 'vue'
import ProjectMark from './ProjectMark.vue'

export type EmblemKind = 'list' | 'project' | 'board' | 'messages' | 'meetings' | 'today' | 'calendar'
  | 'tasks' | 'inbox' | 'quadrants' | 'done' | 'filters' | 'operations' | 'ideas' | 'reviews' | 'reports' | 'templates'
defineProps<{ kind: EmblemKind; projectName?: string }>()
// Cards and the page header can appear together. Give each finish its own paint server.
const finish = useId()
const enamel = 'url(#'+finish+'-enamel)'
</script>

<template>
  <svg class="workspace-emblem" :data-emblem="kind" :viewBox="kind==='list'?'0 0 36 36':'0 0 40 36'"
    aria-hidden="true" focusable="false" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <defs>
      <linearGradient :id="finish+'-enamel'" x1=".22" x2=".47" y2="1">
        <stop stop-color="color-mix(in srgb,currentColor 24%,white)"/>
        <stop offset=".56" stop-color="currentColor"/>
        <stop offset="1" stop-color="color-mix(in srgb,currentColor 72%,#271e51)"/>
      </linearGradient>
      <linearGradient :id="finish" x1=".16" x2=".6" y2="1">
        <stop stop-color="#fff" stop-opacity=".82"/>
        <stop offset=".5" stop-color="#fff" stop-opacity=".1"/>
        <stop offset="1" stop-color="#22194c" stop-opacity=".2"/>
      </linearGradient>
    </defs>

    <g v-if="kind==='list'">
      <rect x="6" y="4" width="25" height="30" rx="5" fill="currentColor" opacity=".65"/>
      <rect x="7" y="4" width="23" height="28" rx="4" fill="white" opacity=".84"/>
      <rect x="6" y="2" width="25" height="28" rx="5" fill="var(--list-tint,var(--accent))" stroke="color-mix(in srgb,var(--list-tint,var(--accent)) 64%,white)"/>
      <rect x="6" y="2" width="25" height="28" rx="5" :fill="'url(#'+finish+')'"/>
      <path d="M3 10h6m-6 6h6m-6 6h6" stroke="#212037" stroke-opacity=".65" stroke-width="3"/>
      <path d="M3 9h6m-6 6h6m-6 6h6" stroke="#eeeafa" stroke-width="2.3"/>
      <path d="M15 12h10m-10 5h7" stroke="var(--book-ink,var(--ink))" stroke-width="2.2" opacity=".72"/>
    </g>

    <g v-else-if="kind==='messages'" fill="currentColor">
      <path fill="currentColor" opacity=".66" d="M19 9h10a9 9 0 0 1 9 9v3a9 9 0 0 1-4 7.5l1 5.5-7-4h-9a9 9 0 0 1-9-9v-3a9 9 0 0 1 9-9Z"/>
      <path :id="finish+'-face'" d="M12 3h10a10 10 0 0 1 10 10v3a10 10 0 0 1-10 10h-8l-7.5 5 1-6A10 10 0 0 1 2 16v-3A10 10 0 0 1 12 3Z"/>
      <use :href="'#'+finish+'-face'" :fill="'url(#'+finish+')'"/>
      <path d="M10.5 14.7h.1m6.3 0h.1m6.3 0h.1" stroke="#113e39" stroke-width="3.4"/>
    </g>

    <ProjectMark v-else-if="projectName && (kind==='project'||kind==='board')" :name="projectName" :finish="finish"/>
    <g v-else-if="kind==='project'||kind==='board'" fill="currentColor">
      <path fill="currentColor" d="M2 8a4 4 0 0 1 4-4h9l5 4h12a4 4 0 0 1 4 4v16a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5Z" opacity=".75"/>
      <rect x="5" y="10" width="28" height="15" rx="2.5" fill="currentColor"/>
      <rect x="6" y="12" width="28" height="15" rx="2.5" fill="white" opacity=".9"/>
      <path :id="finish+'-face'" d="M2.5 18a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3l-2 11a4.8 4.8 0 0 1-5 4H7.8a4 4 0 0 1-4-4Z"/>
      <use :href="'#'+finish+'-face'" :fill="'url(#'+finish+')'"/>
      <path v-if="kind==='board'" d="M13.5 21v6m6.5-6v3m6.5-3v5" stroke="#151837" opacity=".66" stroke-width="3.2"/>
      <path v-else stroke="white" stroke-width="2.5" d="M25 27h6" opacity=".8"/>
    </g>

    <g v-else-if="kind==='calendar'">
      <rect x="3" y="6" width="34" height="29" rx="6" fill="currentColor" opacity=".65"/>
      <rect x="3" y="4" width="34" height="28" rx="6" :fill="enamel"/>
      <path d="M4 13h32" stroke="#201a45" opacity=".4"/>
      <path d="M11 2v5m18-5v5" stroke="#f4f0ff" stroke-width="3.4"/>
      <path d="M11 19h1m7.5 0h1m7.5 0h1m-18 7h1m7.5 0h1" stroke="#232047" stroke-width="3.8" opacity=".72"/>
    </g>

    <g v-else-if="kind==='tasks'||kind==='reports'||kind==='templates'">
      <rect x="9" y="4" width="26" height="31" rx="5" fill="currentColor" opacity=".52" transform="rotate(7 22 22)"/>
      <rect x="5" y="2" width="27" height="31" rx="5" :fill="enamel"/>
      <g v-if="kind==='reports'">
        <path d="M11 9h11M11 14h6" stroke="#312452" stroke-width="2.3" opacity=".72"/>
        <path d="M12 26v-3m6 3v-6m6 6v-9" stroke="#312452" stroke-width="3.5" opacity=".72"/>
      </g>
      <g v-else-if="kind==='tasks'" stroke="#272147" opacity=".76" stroke-width="2">
        <path d="m10 11 2 2 3.5-4m-5.5 13 2 2 3.5-4M20 11h7m-7 11h7"/>
      </g>
      <g v-else fill="#201f47" opacity=".65">
        <rect x="10" y="8" width="17" height="5" rx="1.5"/>
        <rect x="10" y="16" width="6" height="10" rx="1.5"/>
        <rect x="19" y="16" width="8" height="10" rx="1.5"/>
      </g>
    </g>

    <g v-else-if="kind==='today'">
      <circle cx="20" cy="18" r="11" :fill="enamel"/>
      <path d="M20 1v2.5m0 29V35M3 18h2.5m29 0H37M8 6l2 2m20 20 2 2M8 30l2-2M30 8l2-2" stroke="currentColor" stroke-width="3"/>
    </g>

    <g v-else-if="kind==='meetings'">
      <path d="M6.5 16a13.5 13.5 0 0 0 27 0M20 30v4m-6 0h12" stroke="currentColor" stroke-width="3"/>
      <rect x="11.5" y="1" width="17" height="24" rx="8.5" :fill="enamel"/>
      <path d="M12 10h4m-4 5h4m8-5h4m-4 5h4" stroke="#55362b" opacity=".62" stroke-width="2"/>
    </g>

    <g v-else-if="kind==='inbox'">
      <path d="M3 19 9 7q1-2 4-2h14q3 0 4 2l6 12v10H3Z" fill="currentColor" opacity=".48"/>
      <rect x="11" y="2" width="18" height="24" rx="3" fill="#f4f1ff"/>
      <path d="M15 8h10m-10 5h7" stroke="#655a8c" stroke-width="2"/>
      <path d="M2 19h11c2 8 12 8 14 0h11v9q0 5-5 5H7q-5 0-5-5Z" :fill="enamel"/>
    </g>

    <g v-else-if="kind==='quadrants'" :fill="enamel">
      <rect x="3" y="1" width="15" height="15" rx="4"/>
      <rect x="22" y="1" width="15" height="15" rx="4" opacity=".72"/>
      <rect x="3" y="20" width="15" height="15" rx="4" opacity=".72"/>
      <rect x="22" y="20" width="15" height="15" rx="4"/>
    </g>

    <g v-else-if="kind==='done'||kind==='reviews'">
      <circle cx="20" cy="18" r="16.5" :fill="enamel"/>
      <g stroke="#1c2035" opacity=".8" stroke-width="3.2">
        <path v-if="kind==='done'" d="m12 18 5 5 11-11"/>
        <path v-else d="M12 14a9 9 0 1 1 0 8m-1-13v6h6m3-2v6l3 2" stroke-width="2.2"/>
      </g>
    </g>

    <g v-else-if="kind==='filters'" :fill="enamel">
      <rect x="2" y="4" width="36" height="6" rx="3"/>
      <rect x="7" y="15" width="26" height="6" rx="3"/>
      <rect x="13" y="26" width="14" height="6" rx="3"/>
    </g>

    <g v-else-if="kind==='ideas'">
      <path d="M14 25C14 21 8 20 8 13a12 12 0 0 1 24 0c0 7-6 8-6 12Z" :fill="enamel"/>
      <path d="M20 24v-7l-4-4m4 4 4-4" stroke="#592c31" stroke-width="2.2" opacity=".62"/>
      <path d="M15 29h10m-8 5h6" stroke="currentColor" stroke-width="3"/>
    </g>

    <g v-else-if="kind==='operations'">
      <circle cx="20" cy="29" r="6" fill="currentColor" opacity=".74"/>
      <path d="M17 5a3 3 0 1 1 6 0q9 2 9 13c0 5 5 6 4 9q-.3 2-4 2H8q-4 0-4-2c-1-3 4-4 4-9Q8 7 17 5Z" :fill="enamel"/>
      <path d="M14 15q0-3 3-4" stroke="white" opacity=".6" stroke-width="2.5"/>
    </g>
  </svg>
</template>

<style scoped>
.workspace-emblem {
  width: var(--emblem-size, 44px);
  height: var(--emblem-size, 44px);
  flex: none;
  pointer-events: none;
}
/* The cover keeps the chosen list color, even for a near-black swatch. */
@supports (color: oklch(from red l c h)) {
  [data-emblem="list"] {
    --book-ink: oklch(from var(--list-tint,var(--accent)) clamp(.16,calc((.67 - l) * 9),.96) 0 0);
  }
}
</style>
