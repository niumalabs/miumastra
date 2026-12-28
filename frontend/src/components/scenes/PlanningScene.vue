<script setup lang="ts">
import type { SceneProps } from './scene'

defineProps<SceneProps>()
const weekBlocks = [
  [0,0,2], [0,2,1], [1,1,2], [2,0,2], [2,2,2], [3,1,1], [4,0,2], [4,1,1], [5,2,2], [6,1,1],
]
</script>

<template>
  <g v-if="scene==='upcoming'">
    <path d="M-290 13C-177 13-65-7 0-7S175 13 290 13" stroke="currentColor" opacity=".29" stroke-width="2"/>
    <g v-for="i in 7" :key="i" :transform="'translate('+((i-4)*24)+' '+((i-4)**2-5)+') rotate('+((i-4)*4)+')'">
      <rect x="-10" y="-14" width="20" height="30" rx="4" fill="var(--enamel)" :opacity="1-Math.abs(i-4)*.17"/>
      <path d="M-9-5H9M-5-15V-11M5-15V-11" stroke="#3e4265" stroke-width="2.4"/>
      <circle cy="5" r="3.5" fill="#35345a"/>
    </g>
    <path d="M-82 26Q0 13 82 26L75 20M82 26 74 30" stroke="currentColor" stroke-width="2.1"/>
    <g transform="translate(0 -6)">
      <rect x="-15" y="-21" width="30" height="41" rx="6" fill="var(--paper)" stroke="#34314c" stroke-width="2"/>
      <path d="M-7-22V-15M7-22V-15" stroke="currentColor" stroke-width="3"/>
      <path d="M-6-7H7L-2 11" stroke="#433a7c" stroke-width="4.8"/>
    </g>
    <path d="M-178-2H-116M-155 20H-104M107 19H171M112-3H156" stroke="currentColor" stroke-width="2" opacity=".34" stroke-dasharray="5 6"/>
  </g>

  <g v-else-if="scene==='week'">
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <path d="M54-22H208M54 2H260M54 26H230" stroke="currentColor" opacity=".18"/>
      <path d="M95-22H137M144 2H194M114 26H169" stroke="currentColor" stroke-width="6" opacity=".36"/>
    </g>
    <rect x="-70" y="-30" width="132" height="62" rx="8" fill="#272942" stroke="currentColor" stroke-width="1.6"/>
    <path d="M-62-30H54Q62-30 62-22V-13H-70V-22Q-70-30-62-30" fill="var(--enamel)"/>
    <g v-for="i in 7" :key="i" :transform="'translate('+(i*18-76)+' 0)'">
      <rect y="-9" width="15" height="37" rx="3" fill="currentColor" opacity=".12"/>
      <path d="M7-33V-25" stroke="#353355" stroke-width="4.4"/>
      <path d="M7-33V-26" stroke="var(--paper)" stroke-width="2.2"/>
      <path d="M4-18H10" stroke="#413c6a" stroke-width="2.8"/>
    </g>
    <rect v-for="([col,row,span],i) in weekBlocks" :key="i" :x="-58+18*col" :y="-6+row*12"
      :width="span*18-6" height="6.5" rx="2.5" :fill="['var(--blue)','var(--amber)','var(--green)'][row]"/>
    <use :href="'#'+prefix+'pencil'" transform="translate(63 4) rotate(29) scale(1.27)"/>
  </g>

  <g v-else-if="scene==='calendar'">
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <g v-for="index in 2" :key="index" :transform="'translate('+(index*44+49)+' 0)'" :opacity=".8-index*.24">
        <rect x="-18" y="-17" width="36" height="36" rx="4" fill="currentColor" fill-opacity=".12" stroke="currentColor"/>
        <path d="M-18-7H18M-10-20V-13M10-20V-13M-11 1H11M-11 9H7" stroke="currentColor" stroke-width="2"/>
      </g>
      <path d="M168-4L174 2 168 8M179-4L185 2 179 8" stroke="currentColor" stroke-width="2.4" opacity=".32"/>
    </g>
    <rect x="-48" y="-29" width="89" height="63" rx="8" fill="currentColor" opacity=".45"/>
    <rect x="-48" y="-30" width="89" height="61" rx="7.5" fill="var(--paper)"/>
    <path d="M-48-14V-23Q-48-30-40-30H33Q41-30 41-23V-14Z" fill="var(--enamel)"/>
    <path d="M-31-34V-24M24-34V-24" stroke="#353456" stroke-width="6"/>
    <path d="M-31-34V-26M24-34V-26" stroke="var(--paper)" stroke-width="3"/>
    <g v-for="i in 28" :key="i" :transform="'translate('+(-36+((i-1)%7)*11)+' '+(-6+Math.floor((i-1)/7)*9)+')'">
      <circle v-if="i===11" r="6" fill="#574f9d"/>
      <rect x="-2.5" y="-2.1" width="5" height="4.2" rx="1.6" :fill="i===11?'#fff':'#4e4973'" :opacity="i%7===0 || i%7===6 ? .4 : .9"/>
    </g>
    <use :href="'#'+prefix+'clock'" transform="translate(42 16) scale(1.16)"/>
  </g>

  <g v-else-if="scene==='timeline'">
    <path d="M-290 0H290" stroke="currentColor" stroke-width="1.5" opacity=".65"/>
    <path v-for="i in 47" :key="i" :d="'M'+((i-24)*10)+' 0v'+(i%6===0?12:4)" stroke="currentColor" opacity=".41"/>
    <g v-for="(x,i) in [-174,-116,-56,59,123,174]" :key="x" :transform="'translate('+x+' 0)'"
      :color="['var(--blue)','var(--green)','var(--amber)'][i%3]">
      <path :d="'M0 0V'+(i%2?-18:18)" stroke="currentColor"/>
      <circle r="4.2" fill="currentColor" stroke="#262143" stroke-width="1.5"/>
      <use :href="'#'+prefix+'ticket'" :y="i%2?-23:23"/>
    </g>
    <use :href="'#'+prefix+'clock'" transform="scale(1.68)"/>
  </g>

  <g v-else-if="scene==='operations'">
    <path d="M-320 6H-191L-184-2-174 14-163-18-153 24-144 6H-115L-106-5-98 6H-44M44 6H88L99-14 109 18 117 6H143L149 0 157 6H310"
      stroke="currentColor" stroke-width="2" opacity=".6"/>
    <circle v-for="x in [-214,-73,71,188]" :key="x" :cx="x" cy="6" r="3.5" fill="currentColor"/>
    <g transform="translate(-9 -1) rotate(-9)">
      <rect x="-4" y="-32" width="8" height="10" rx="4" fill="var(--amber)"/>
      <circle cy="22" r="7" fill="var(--amber)"/>
      <path d="M-28 14Q-21 8-21-5A21 21 0 0 1 21-5Q21 8 28 14Q31 19 24 19H-24Q-31 19-28 14Z" fill="var(--enamel)"/>
      <path d="M-14-4Q-14-14-7-17" stroke="white" stroke-width="3.5" opacity=".74"/>
      <path d="M-32-7Q-32-19-23-25M-40-9Q-40-24-27-32M32-7Q32-19 23-25M40-9Q40-24 27-32" stroke="currentColor" stroke-width="2.5"/>
    </g>
    <use :href="'#'+prefix+'clock'" transform="translate(22 13) scale(1.24)"/>
  </g>
</template>
