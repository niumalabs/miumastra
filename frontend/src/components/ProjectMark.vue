<script lang="ts">
// Illustration only. Project identity, assignment and progress come from the workspace.
const subjects = [
  [/物联网|通信|电信|联通|\bIoT\b/iu, 'network'],
  [/航空|机场|\bairlines?\b/iu, 'plane'],
  [/能源|电力|电网|光伏/u, 'power'],
  [/智造|制造|工业/u, 'factory'],
  [/物流|货运|仓储/u, 'parcel'],
  [/科技|算力|半导体|芯片|\b(?:AI|GPU)\b/iu, 'chip'],
] as const
const graphemes = typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):null

// Use the complete name, not its first letter, sort position or current status.
// Keep lightness constant so the dark symbol stays legible on both facets.
function projectColors(name:string){
  let seed=2166136261
  for(const char of name)seed=Math.imul(seed^char.codePointAt(0)!,16777619)>>>0
  const hue=(seed>>>8)%360
  const offset=(seed&32?1:-1)*(36+(seed&31))
  return {
    color:`oklch(81% .115 ${hue})`,
    tint:`oklch(81% .115 ${hue+offset})`,
    angle:(seed>>>16)%360,
    fold:.59+(seed%15)/100,
  }
}
</script>

<script setup lang="ts">
import { computed } from 'vue'
const props=defineProps<{name:string;finish:string}>()
const mark=computed(()=>{
  const name=props.name.normalize('NFKC').trim()
  const subject=subjects.find(([matches])=>matches.test(name))?.[1] ?? 'initial'
  const first=name.replace(/^[\p{P}\p{Z}]+/u,'') || name
  const initial=graphemes?.segment(first).containing(0)?.segment ?? Array.from(first)[0] ?? '·'
  return { subject, ...projectColors(name), initial:/^[a-z]$/.test(initial)?initial.toUpperCase():initial }
})
</script>

<template>
  <g :data-project-mark="mark.subject" :color="mark.color">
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
      <g v-if="mark.subject==='network'">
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
      <text v-else x="20" y="18.8" text-anchor="middle" dominant-baseline="central" font-size="20" font-weight="750">{{ mark.initial }}</text>
    </g>
  </g>
</template>
