<script setup lang="ts">
import type { SceneProps } from './scene'

defineProps<SceneProps>()
// Same reading order and colors as the four task groups.
const matrix = [
  { key: 'urgent-important', color: 'var(--red)', x: -36, y: -17 },
  { key: 'important', color: 'var(--blue)', x: 36, y: -17 },
  { key: 'urgent', color: 'var(--amber)', x: -36, y: 17 },
  { key: 'later', color: 'var(--green)', x: 36, y: 17 },
]
</script>

<template>
  <g v-if="scene==='quadrants'">
    <path d="M-284 0H284M0-42V42" stroke="currentColor" stroke-dasharray="1 5" opacity=".29"/>
    <g v-for="cell in matrix" :key="cell.key" :data-cell="cell.key" :color="cell.color"
      :transform="'translate('+cell.x+' '+cell.y+')'">
      <g :transform="'scale('+Math.sign(cell.x)+' '+Math.sign(cell.y)+')'">
        <path d="M35 0H55C76 0 76 10 95 10H139C173 10 185-4 220-4H287" stroke="currentColor" opacity=".44"/>
        <path d="M38 6H48C65 6 77 19 94 19H178L236 7H284" stroke="currentColor" opacity=".13"/>
        <circle cx="57" r="2.2" fill="currentColor"/>
        <circle cx="97" cy="10" r="3" stroke="currentColor" opacity=".72"/>
        <circle cx="97" cy="10" r="1.4" fill="currentColor"/>
        <path d="M133 10H154" stroke="currentColor" stroke-width="4" opacity=".55"/>
      </g>
      <rect x="-32" y="-12" width="64" height="29" rx="6.5" fill="#141329" opacity=".66"/>
      <rect x="-32" y="-14.5" width="64" height="29" rx="6.5" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-opacity=".74"/>
      <rect x="-32" y="-14.5" width="64" height="29" rx="6.5" fill="var(--glass)" opacity=".35"/>
      <g transform="translate(-16 0)" stroke="currentColor" stroke-width="1.9">
        <path v-if="cell.key==='urgent-important'" d="M2-9-7 1H-1L-2 9 7-2H1Z" fill="currentColor" stroke-width="1"/>
        <g v-else-if="cell.key==='important'">
          <rect x="-7.5" y="-6" width="15" height="14" rx="2.5"/>
          <path d="M-4-8V-4M4-8V-4M-7-1H7M-3 3H0"/>
        </g>
        <g v-else-if="cell.key==='urgent'">
          <circle cx="-3" cy="-4" r="3"/><path d="M-9 6Q-9 1-3 1T3 6M3-7C7-7 7-2 3-1M5 1Q9 2 9 6"/>
        </g>
        <g v-else><circle r="7.6"/><path d="M0-4V0L3.5 2"/></g>
      </g>
      <path d="M0-3H22" stroke="currentColor" stroke-width="3.3" opacity=".85"/>
      <path d="M0 4H13" stroke="currentColor" stroke-width="2.7" opacity=".46"/>
    </g>
  </g>

  <g v-else-if="scene==='tasks'">
    <path d="M-295 19H-160Q-135 19-123 2T-82-14H70Q106-14 112 5T161 24H296" stroke="currentColor" opacity=".28" stroke-dasharray="3 5"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(-166 1) scale(.86)" opacity=".46"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(-93 12) rotate(-6)" opacity=".82"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(118 0) rotate(6)" opacity=".62"/>
    <use :href="'#'+prefix+'sheet'" transform="translate(-36 3) rotate(-14)" opacity=".47"/>
    <use :href="'#'+prefix+'sheet'" transform="translate(33 1) rotate(13)" opacity=".42"/>
    <g transform="rotate(-4)">
      <rect x="-30" y="-29" width="60" height="64" rx="8" fill="var(--enamel)"/>
      <rect x="-25" y="-24" width="50" height="53" rx="5" fill="var(--paper)"/>
      <rect x="-13" y="-33" width="26" height="11" rx="4" fill="#4f467b" stroke="currentColor" stroke-width="1.8"/>
      <path d="M-7-28H7" stroke="currentColor" stroke-width="2"/>
      <g v-for="i in 3" :key="i" :transform="'translate(-15 '+(i*13-23)+')'" stroke="#52478a" stroke-width="2">
        <rect x="-3" y="-3" width="6" height="6" rx="1.5" opacity=".66"/>
        <path v-if="i!==3" d="M-4-1 0 3 6-5"/>
        <path d="M11 0H30" stroke-width="3.2" opacity=".7"/>
      </g>
    </g>
    <use :href="'#'+prefix+'pencil'" transform="translate(33 5) rotate(35) scale(1.16)"/>
    <use :href="'#'+prefix+'spark'" x="-63" y="-20"/>
  </g>

  <g v-else-if="scene==='inbox'">
    <path d="M-280-10H-157C-116-10-119 20-66 20H88C164 20 114-22 267-22" stroke="currentColor" stroke-dasharray="4 5" opacity=".4"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(-102 -12) rotate(-12)" opacity=".58"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(97 0) rotate(8)" opacity=".66"/>
    <path d="M-46 10-32-11H32L46 10V25Q46 31 40 31H-40Q-46 31-46 25Z" fill="#26384d" stroke="currentColor" stroke-width="1.6"/>
    <use :href="'#'+prefix+'sheet'" transform="translate(-14 -3) rotate(-21)" opacity=".7"/>
    <use :href="'#'+prefix+'sheet'" transform="translate(14 -2) rotate(20)"/>
    <path d="M-46 8H-15Q-11 8-10 14H10Q11 8 15 8H46V25Q46 31 40 31H-40Q-46 31-46 25Z" fill="var(--enamel)"/>
    <path d="M-14 23H14" stroke="#243454" stroke-width="3" opacity=".7"/>
    <path d="M0-32V-8M-9-17 0-8 9-17" stroke="#25263c" stroke-width="10"/>
    <path d="M0-32V-8M-9-17 0-8 9-17" stroke="currentColor" stroke-width="5"/>
  </g>

  <g v-else-if="scene==='done'">
    <g v-for="side in [-1,1]" :key="side" :transform="'scale('+side+' 1)'">
      <path d="M40 0H284M66-8H125M67 8H125" stroke="currentColor" opacity=".18"/>
      <g v-for="i in 3" :key="i" :transform="'translate('+(i*57+18)+' 0)'" :opacity="1-i*.2">
        <circle r="11" stroke="currentColor" fill="#202e39"/>
        <path d="M-5 0-1 4 6-4" stroke="currentColor" stroke-width="2.3"/>
      </g>
      <path d="M32 19Q42 19 52 8M38 16Q35 7 39 5 44 11 38 16M45 14Q51 15 56 11 55 17 45 14" fill="currentColor" stroke="currentColor"/>
      <path d="M9 6 24 33 12 30 6 37 0 16Z" fill="var(--enamel)"/>
    </g>
    <circle cy="-6" r="27" fill="var(--enamel)"/>
    <circle cy="-6" r="22" stroke="#26635a" stroke-opacity=".62" stroke-width="1.8"/>
    <path d="M-12-6-3 3 12-14" stroke="#1d5054" stroke-width="6"/>
    <use :href="'#'+prefix+'spark'" x="42" y="-19"/>
    <use :href="'#'+prefix+'spark'" transform="translate(-48 -14) scale(.64)"/>
  </g>

  <g v-else-if="scene==='filters'">
    <g v-for="(color,i) in ['var(--blue)','var(--amber)','var(--green)']" :key="color" :color="color">
      <path :d="'M-248 '+(i*26-26)+'H-98Q-59 '+(i*26-26)+'-22-15'" stroke="currentColor" opacity=".28"/>
      <use :href="'#'+prefix+'ticket'" :transform="'translate('+(i===1?-124:-102)+' '+(i*25-25)+') scale(.9)'" opacity=".88"/>
    </g>
    <path d="M-45-20H25L-2 7V24L-18 31V7Z" fill="var(--enamel)" stroke="currentColor" stroke-width="1.6"/>
    <ellipse cx="-10" cy="-20" rx="35" ry="8" fill="#413a6c" stroke="var(--paper)" stroke-width="3"/>
    <path d="M-38-13-14 6V26" stroke="white" opacity=".43" stroke-width="2.2"/>
    <circle cx="-21" cy="-22" r="4" fill="var(--blue)"/>
    <circle cx="1" cy="-28" r="4" fill="var(--amber)"/>
    <circle cx="-10" cy="-17" r="3.5" fill="var(--green)"/>
    <path d="M-8 32C39 47 21 0 54 0H253" stroke="currentColor" opacity=".4" stroke-dasharray="3 5"/>
    <use :href="'#'+prefix+'ticket'" transform="translate(70 0) scale(1.32)" color="var(--green)"/>
    <path d="M111 0 117 6 128-6" stroke="var(--green)" stroke-width="3.2"/>
  </g>

  <g v-else-if="scene==='list'">
    <path d="M-275-18H-100L-73-1H80L114 20H270M-236-12H-108L-76 8H73L110 28H210" stroke="currentColor" opacity=".19"/>
    <use :href="'#'+prefix+'ticket'" x="-121" y="11" opacity=".5"/>
    <use :href="'#'+prefix+'ticket'" x="134" y="-7" opacity=".62"/>
    <g transform="rotate(-6)">
      <rect x="-39" y="-26" width="78" height="59" rx="7" fill="#544e72"/>
      <rect x="-39" y="-29" width="78" height="59" rx="6" fill="var(--enamel)"/>
      <rect x="-33" y="-23" width="67" height="54" rx="5" fill="var(--paper)"/>
      <rect x="-38" y="-29" width="36" height="58" rx="5" fill="var(--list-tint,var(--accent))"/>
      <rect x="-38" y="-29" width="36" height="58" rx="5" fill="var(--glass)"/>
      <path d="M-28-6H-12M-28 1H-18" stroke="#2a2848" stroke-width="3" opacity=".73"/>
      <path v-for="i in 5" :key="i" :d="'M-5 '+(i*10-30)+'h8'" stroke="#514d70" stroke-width="3.5"/>
      <path d="M10-11 13-8 17-13M10 1 13 4 17-1M21-10H28M21 2H28M11 14H27" stroke="#403a5b" stroke-width="2.1"/>
      <path d="M18 19H28V35L23 31 18 35Z" fill="currentColor"/>
    </g>
    <use :href="'#'+prefix+'pencil'" transform="translate(47 2) rotate(24)"/>
  </g>

  <g v-else-if="scene==='templates'">
    <path d="M-260 0H265" stroke="currentColor" opacity=".35" stroke-dasharray="3 5"/>
    <g v-for="(x,i) in [-130,-70,70,130]" :key="x" :transform="'translate('+x+' 0) scale('+(Math.abs(x) > 80 ? .76 : 1)+')'">
      <rect x="-16" y="-20" width="32" height="40" rx="4" stroke="currentColor" stroke-dasharray="3 4" fill="#27283d"/>
      <path d="M-9-10H9M-9-2H6M-9 7H0" stroke="currentColor" stroke-width="3" opacity=".45"/>
    </g>
    <rect v-for="i in 3" :key="i" :x="i*7-40" :y="i*5-39" width="50" height="55" rx="5" fill="var(--paper)" stroke="#474065" stroke-width="1.6"/>
    <rect x="-12" y="-16" width="36" height="9" rx="2" fill="#5b5798"/>
    <path d="M-10 1H9M-10 8H17M-10 15H6" stroke="#5b5798" stroke-width="3"/>
    <circle cx="29" cy="20" r="14" fill="var(--enamel)" stroke="#393454" stroke-width="2"/>
    <path d="M22 20H36M29 13V27" stroke="#30244f" stroke-width="3.5"/>
  </g>
</template>
