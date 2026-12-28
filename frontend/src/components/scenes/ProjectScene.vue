<script setup lang="ts">
import type { SceneProps } from './scene'

defineProps<SceneProps>()
const lanes = ['var(--red)','var(--amber)','var(--blue)','var(--green)']
</script>

<template>
  <g v-if="scene==='board'">
    <path d="M-277-14H-159Q-140-14-126 0T-78 14M74-14H129Q145-14 162 1T195 16H301" stroke="currentColor" opacity=".42" stroke-dasharray="3 5"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(-125 6) rotate(-9)" opacity=".68"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(131 -9) rotate(7)" opacity=".58"/>
    <g v-for="(tone,i) in lanes" :key="tone" :color="tone" :transform="'translate('+(i*36-54)+' 0)'">
      <rect x="-16" y="-29" width="32" height="58" rx="5" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-opacity=".52"/>
      <rect x="-13.5" y="-26" width="27" height="6" rx="2.3" fill="currentColor"/>
      <g v-for="n in [3,1,2,1][i]" :key="n" :transform="'translate(0 '+(n*14-24)+')'">
        <rect x="-12.5" y="-5.5" width="25" height="11" rx="2.6" fill="currentColor" opacity=".75"/>
        <path d="M-8-1.5H6M-8 2H0" stroke="#232039" opacity=".68" stroke-width="1.6"/>
      </g>
    </g>
    <g transform="translate(-3 11) rotate(-12)">
      <rect x="-17" y="-8" width="34" height="17" rx="3.5" fill="var(--paper)" stroke="#343057" stroke-width="2"/>
      <path d="M-11-2H10M-11 3H1" stroke="#564678" stroke-width="2.5"/>
      <path d="M4 4 19 11 13 13 16 19 12 21 9 15 5 19Z" fill="#f4f2ff" stroke="#35305c" stroke-width="1.5"/>
    </g>
  </g>

  <g v-else-if="scene==='project'">
    <path d="M-296 25H-152L-114-4H-65M54 19H128L166-5H280" stroke="currentColor" opacity=".52" stroke-dasharray="3 5"/>
    <circle cx="-114" cy="-4" r="3.6" fill="currentColor"/>
    <circle cx="128" cy="19" r="3.6" fill="currentColor"/>
    <rect x="-69" y="-30" width="114" height="60" rx="7" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-opacity=".72"/>
    <path d="M-53-22V22M-33-22V22M-13-22V22M7-22V22M27-22V22" stroke="currentColor" opacity=".19"/>
    <path d="M-39-17H-29V-1M0-1H10V16H59" stroke="currentColor" stroke-width="1.6"/>
    <path d="M-56-17H-31M-29-1H9M10 16H31" stroke="var(--enamel)" stroke-width="8"/>
    <path d="M59 19V-26" stroke="var(--paper)" stroke-width="3"/>
    <path d="M59-26C69-35 75-18 88-27L83-9C74-3 67-17 59-9Z" fill="var(--amber)"/>
    <path d="M59 8 67 16 59 24 51 16Z" fill="var(--amber)"/>
  </g>

  <g v-else-if="scene==='brief'">
    <path d="M-282 9H-200C-178 9-168-15-138-15S-110 9-81 9H-44M26 24H81C120 24 113-21 161-21H280" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 5"/>
    <circle cx="-138" cy="-15" r="3.8" fill="currentColor"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(111 -6) rotate(-7)" opacity=".78"/>
    <g transform="rotate(-6)">
      <rect x="-45" y="-27" width="61" height="56" rx="5" fill="var(--paper)"/>
      <rect x="-30" y="-32" width="32" height="11" rx="3" fill="var(--enamel)" stroke="#44426b" stroke-width="1.6"/>
      <circle cx="-29" cy="-7" r="5" fill="#474372"/>
      <path d="M-37 5Q-36-3-29-3T-21 5Z" fill="#474372"/>
      <path d="M-14-7H5M-14 1H-3M-36 15H4" stroke="#474372" stroke-width="3.8" opacity=".77"/>
    </g>
    <ellipse cx="36" cy="24" rx="17" ry="5" stroke="currentColor" opacity=".7"/>
    <path d="M36 21Q18 4 18-8A18 18 0 1 1 54-8Q54 5 36 21" fill="var(--amber)"/>
    <circle cx="36" cy="-8" r="7" fill="#322d49"/>
  </g>

  <g v-else-if="scene==='follow'">
    <path d="M-260-10H-138Q-117-10-109 4T-57 17M57 17H118L151-14H249" stroke="currentColor" stroke-dasharray="2 4" opacity=".56"/>
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <circle cx="43" cy="-3" r="12" :fill="side===1?'var(--amber)':'var(--paper)'"/>
      <path d="M22 27Q22 12 43 12T64 27Z" :fill="side===1?'var(--amber)':'var(--enamel)'"/>
      <use :href="'#'+prefix+'ticket'" x="115" y="-7" opacity=".62"/>
    </g>
    <path d="M-12-30H12Q23-30 23-19V-11Q23-2 12-2H4L-4 5V-2H-12Q-23-2-23-11V-19Q-23-30-12-30Z" fill="var(--enamel)"/>
    <path d="M-10-15H10" stroke="#2c2949" stroke-width="4.5" stroke-dasharray=".1 9.9"/>
    <path d="M-14 14H12L7 9M14 23H-12L-7 28" stroke="currentColor" stroke-width="2.8"/>
  </g>

  <g v-else-if="scene==='technical'">
    <path d="M-275 9H-160L-146-5H-121L-106 9H-41M45-9H115L132 9H181L200-10H260" stroke="currentColor" opacity=".48"/>
    <circle v-for="x in [-146,-121,115,200]" :key="x" :cx="x" :cy="x<0?-5:-9" r="3.5" fill="currentColor"/>
    <use :href="'#'+prefix+'sheet'" transform="translate(-18 0) rotate(-7) scale(1.37)"/>
    <path d="M22-27Q33-19 46-17V-1Q46 16 22 30-2 16-2-1V-17Q10-19 22-27Z" fill="#292841" stroke="var(--enamel)" stroke-width="3.5"/>
    <path d="M10-2 19 7 34-9" stroke="var(--green)" stroke-width="5.5"/>
  </g>

  <g v-else-if="scene==='documents'||scene==='profile'">
    <path d="M-284-10H-107Q-82-10-81 2T-37 14H82Q104 14 111-10H268" stroke="currentColor" stroke-dasharray="3 6" opacity=".56"/>
    <use v-for="(x,i) in [-144,-99,96,143]" :key="x" :href="'#'+prefix+'sheet'"
      :transform="'translate('+x+' '+(i%2?-11:8)+') rotate('+(i%2?7:-7)+') scale(.64)'" opacity=".55"/>
    <path d="M-43 23V-18Q-43-23-38-23H-14L-7-16H33V25H-43Z" fill="currentColor" opacity=".8"/>
    <use :href="'#'+prefix+'sheet'" transform="translate(-9 -9) rotate(-10)"/>
    <use :href="'#'+prefix+'sheet'" transform="translate(9 -6) rotate(6)"/>
    <path d="M-44 24-37-3Q-36-9-30-9H40L33 22Q32 28 25 28H-38Q-46 28-44 24Z" fill="var(--enamel)" stroke="#383658" stroke-opacity=".6"/>
    <path d="M-25 4H-2M-27 11H-12" stroke="#474368" stroke-width="3.8" opacity=".86"/>
    <use v-if="scene==='profile'" :href="'#'+prefix+'clock'" transform="translate(33 13) scale(1.32)"/>
  </g>
</template>
