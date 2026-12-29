<script setup lang="ts">
import {useId} from 'vue'
const screen=useId()
defineProps<{name:string;local?:boolean;preferred:boolean;active:boolean;state:string;laptop:boolean}>()
</script>
<template>
  <div class="device">
    <svg class="machine" viewBox="0 0 64 52" aria-hidden="true">
      <defs>
        <linearGradient :id="screen" x1="0" y1="1" x2=".95" y2="0">
          <stop stop-color="#6149ba"/><stop offset=".58" stop-color="#839cf9"/><stop offset="1" stop-color="#90e2e6"/>
        </linearGradient>
      </defs>
      <g :transform="laptop?'translate(3 5) scale(.91)':'translate(0 -2)'">
        <path v-if="!laptop" d="M28 37h8l1.5 8 5 1v2h-21v-2l5-1Z" fill="#9faac8"/>
        <rect x="3" y="4" width="58" height="37" rx="4.6" fill="#abb9db"/>
        <rect x="4" y="5" width="56" :height="laptop?35:32" rx="3.6" fill="#23263e"/>
        <rect x="6" y="7" width="52" height="28" rx="2" :fill="'url(#'+screen+')'"/>
        <path d="M6 30 24 16 37 26 48 20 58 26V35H6Z" fill="#5556b8"/>
        <path d="M6 29 19 23 32 29 51 17 58 22V35H6Z" fill="#343b86"/>
        <circle cx="40.5" cy="15" r="3.2" fill="#f3f3ff"/>
      </g>
      <path v-if="laptop" d="M1 40H25L27 42H37L39 40H63Q62 45 57 45H7Q2 45 1 40" fill="#ced7ef"/>
    </svg>
    <div class="identity">
      <b :title="name">{{name}}</b><span v-if="local" class="local">本机</span>
      <div class="meta">{{preferred?'首选':'备用'}}<span :class="{active}">{{state}}</span></div>
    </div>
  </div>
</template>
<style scoped>
.device{display:flex;align-items:center;gap:11px;min-width:0}
.machine{width:49px;height:42px;flex:none}
.identity{display:flex;flex-wrap:wrap;min-width:0;align-items:center;gap:5px 7px;line-height:1.5}
.identity b{font-size:13px;overflow-wrap:anywhere}
.local{background:#8abeff1a;color:#b9d9ff;border-radius:5px;padding:1px 6px;font-size:11px}
.meta{width:100%;font-size:12px;color:var(--muted);display:flex;align-items:center;gap:9px}
.meta span{display:flex;align-items:center;gap:9px}
.meta span::before{content:'';height:10px;width:1px;background:#ffffff35}
.active{color:var(--green)}
@container (max-width:340px){.machine{width:40px;height:34px}.device{gap:9px}}
</style>
