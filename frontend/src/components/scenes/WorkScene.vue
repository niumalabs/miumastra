<script setup lang="ts">
import type { SceneProps } from './scene'

defineProps<SceneProps>()

// Decorative shapes are fixed. They never encode or request recording or report data.
const wave = [3,6,12,6,10,5,4,8,18,11,22,14,7,13,26,19,7,12,18,10,5,9,3,6,11,8,5,3,6,4,3,5]
</script>

<template>
  <g v-if="scene==='messages'">
    <path d="M-302-14H-177Q-157-14-147-4T-120 9H-58M44-15H135Q149-15 163-1T187 14H295" stroke="currentColor" opacity=".34" stroke-dasharray="3 5"/>
    <g v-for="(x,i) in [-180,-113,103,172]" :key="x" :transform="'translate('+x+' '+(i%2?12:-9)+') rotate('+(i%2?7:-9)+')'" :opacity="Math.abs(x) > 130 ? .35 : .68">
      <rect x="-16" y="-11" width="32" height="22" rx="4" fill="#273940" stroke="currentColor" stroke-width="1.6"/>
      <path d="M-14-8-3 0Q0 3 3 0L14-8M-14 8-5 0M14 8 5 0" stroke="currentColor" stroke-width="1.6"/>
    </g>
    <g transform="translate(19 6) rotate(5)">
      <path d="M-21-19H21Q33-19 33-7V6Q33 16 22 16L27 27 7 16H-21Q-33 16-33 4V-7Q-33-19-21-19Z" fill="#558c91" stroke="currentColor" stroke-width="1.5"/>
      <path d="M5-1 10 4 20-7M-2 1 1 4 10-7" stroke="#ceffeb" stroke-width="2.9"/>
    </g>
    <g transform="translate(-21 -8) rotate(-5)">
      <path d="M-19-20H19Q32-20 32-7V6Q32 19 19 19H-8L-26 30-22 18Q-32 16-32 5V-7Q-32-20-19-20Z" fill="var(--enamel)"/>
      <circle v-for="i in [-1,0,1]" :key="i" :cx="i*12" r="3.6" fill="#245156"/>
    </g>
    <use :href="'#'+prefix+'spark'" x="56" y="-19"/>
  </g>

  <g v-else-if="scene==='meetings'">
    <path d="M-280 0H280" stroke="currentColor" stroke-dasharray="1 4" opacity=".44"/>
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <path v-for="(h,i) in wave" :key="i" :d="'M'+(i*6+23)+' '+(-h)+'v'+(h*2)"
        stroke="currentColor" :stroke-width="i<14?3.2:2.4" :opacity=".95-i*.019"/>
    </g>
    <g transform="translate(42 0) rotate(8)">
      <use :href="'#'+prefix+'sheet'" transform="scale(1.12)"/>
      <path d="M5 21 10 26 22 13" stroke="#513d49" stroke-width="7"/>
      <path d="M5 21 10 26 22 13" stroke="var(--green)" stroke-width="4.5"/>
    </g>
    <g transform="translate(-19 0)">
      <rect x="-25" y="-28" width="50" height="46" rx="24" fill="#292634"/>
      <path d="M-21-5A21 21 0 0 0 21-5M0 17V30M-10 30H10" stroke="var(--enamel)" stroke-width="4.8"/>
      <rect x="-14" y="-33" width="28" height="43" rx="14" fill="var(--enamel)"/>
      <path d="M-14-18H-7M-14-11H-7M-14-4H-7M7-18H14M7-11H14M7-4H14" stroke="#65404a" stroke-width="3" opacity=".83"/>
    </g>
    <use :href="'#'+prefix+'spark'" x="-65" y="-22"/>
  </g>

  <g v-else-if="scene==='ideas'">
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <path d="M31 26Q87-40 183-4T318-15" stroke="currentColor" stroke-dasharray="3 6" opacity=".41"/>
      <use :href="'#'+prefix+'sheet'" transform="translate(115 -8) rotate(12) scale(.63)" opacity=".45"/>
      <use :href="'#'+prefix+'spark'" x="75" y="11"/>
      <use :href="'#'+prefix+'spark'" transform="translate(168 15) scale(.7)" opacity=".7"/>
      <path d="M0 29Q19 17 49 21L55 26Q20 24 0 34Z" fill="currentColor"/>
      <path d="M0 29Q17 17 49 21L39 5Q17 5 0 21Z" fill="var(--paper)"/>
      <path d="M13 20Q22 14 37 13" stroke="#9e724b" opacity=".56" stroke-width="2"/>
    </g>
    <path d="M-7 11Q-23-1-46 3L-43-3Q-20-6-7 11M14 9Q28-4 45 0L42-5Q26-7 14 9" fill="var(--enamel)"/>
    <path d="M-15 8Q-3-4-11-7T-21-4Q-20 2-4-4L5-8" stroke="currentColor" stroke-width="2"/>
    <use :href="'#'+prefix+'pencil'" transform="translate(21 -14) rotate(46) scale(1.1)"/>
    <use :href="'#'+prefix+'spark'" transform="translate(-22 -23) scale(1.6)"/>
    <use :href="'#'+prefix+'spark'" transform="translate(-39 -12) scale(.7)" opacity=".8"/>
    <use :href="'#'+prefix+'spark'" transform="translate(0 -32) scale(.65)" opacity=".66"/>
  </g>

  <g v-else-if="scene==='reports'||scene==='weekly'">
    <path d="M-270 17H-175L-150-9-114 7-82-13-43 5H49L85 9 127-16 165-4 208-15 248-12" stroke="currentColor" opacity=".4" stroke-width="1.7"/>
    <circle v-for="([x,y],i) in [[-150,-9],[-114,7],[-82,-13],[85,9],[127,-16],[165,-4]]" :key="i" :cx="x" :cy="y" r="3" fill="currentColor"/>
    <g v-if="scene==='weekly'">
      <rect v-for="i in 2" :key="i" :x="-41+i*7" :y="-38+i*3" rx="5" width="51" height="57" fill="currentColor" :opacity=".25*i"/>
    </g>
    <g transform="translate(-10 0) rotate(-4)">
      <path d="M-20-30H12L26-16V25Q26 31 20 31H-20Q-26 31-26 25V-24Q-26-30-20-30Z" fill="var(--paper)"/>
      <path d="M12-30V-19Q12-16 15-16H26Z" fill="#7664b4"/>
      <path d="M-16-17H3M-16-10H11" stroke="#635594" stroke-width="3.3"/>
      <g v-if="scene==='weekly'">
        <rect v-for="(h,i) in [9,15,10,21,14,17,24]" :key="i" :x="i*5-17" :y="21-h" width="3.7" :height="h" rx="1.8" fill="#5a4c99"/>
      </g>
      <g v-else>
        <rect v-for="(h,i) in [10,16,13,23]" :key="i" :x="i*9-17" :y="21-h" width="6" :height="h" rx="2.2" fill="#5a4c99"/>
      </g>
    </g>
    <g transform="translate(32 8)">
      <circle r="20" fill="#39355b" stroke="currentColor" stroke-width="2"/>
      <path d="M0 0V-16A16 16 0 0 1 16 0Z" fill="var(--amber)"/>
      <path d="M-2 2H16A16 16 0 1 1-2-16Z" fill="var(--enamel)"/>
    </g>
    <use :href="'#'+prefix+'pencil'" transform="translate(49 -12) rotate(44) scale(.9)"/>
  </g>

  <g v-else-if="scene==='history'">
    <path d="M-280 0H280" stroke="currentColor" opacity=".34" stroke-dasharray="2 5"/>
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <use :href="'#'+prefix+'sheet'" transform="translate(79 0) scale(.86)" opacity=".62"/>
      <use :href="'#'+prefix+'sheet'" transform="translate(134 0) scale(.68)" opacity=".46"/>
      <use :href="'#'+prefix+'sheet'" transform="translate(185 0) scale(.52)" opacity=".34"/>
    </g>
    <path d="M-29-9A29 29 0 1 1-24 17M-30-24V-8L-15-11" stroke="var(--enamel)" stroke-width="4.5"/>
    <use :href="'#'+prefix+'clock'" transform="scale(1.19)"/>
  </g>

  <g v-else-if="scene==='reviews'||scene==='project-review'">
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <use :href="'#'+prefix+'ticket'" x="101" y="1" opacity=".58"/>
      <path d="M132 1H250M145 9H185" stroke="currentColor" opacity=".32" stroke-width="2"/>
    </g>
    <g transform="translate(-13 0) rotate(-7)">
      <rect x="-34" y="-27" width="57" height="56" rx="6" fill="var(--paper)"/>
      <path d="M-25-14H-2M-25-6H5M-25 2H-9M-25 10H-13" stroke="#684179" stroke-width="3.7" opacity=".82"/>
    </g>
    <path d="M29 13 52 32" stroke="#29263b" stroke-width="14"/>
    <path d="M29 13 51 31" stroke="var(--enamel)" stroke-width="9.4"/>
    <circle cx="16" cy="-2" r="24" fill="#353054" stroke="var(--enamel)" stroke-width="5"/>
    <path d="M0-11Q5-19 15-19" stroke="white" stroke-width="2.7" opacity=".55"/>
    <path v-if="scene==='project-review'" d="M10 10V-11M11-10Q16-14 20-10T29-10V1Q24 4 20 1T11 2Z" fill="var(--amber)" stroke="var(--amber)" stroke-width="2"/>
    <path v-else d="M3 5 12-4 18 1 29-10M21-10H29V-2" stroke="var(--green)" stroke-width="3.4"/>
  </g>
</template>
