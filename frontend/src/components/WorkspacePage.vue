<script setup lang="ts">
import { onMounted, onUnmounted, provide, ref, shallowReactive, watch } from 'vue'
import { RouterView, routeLocationKey, type RouteLocationNormalizedLoaded } from 'vue-router'
import { workspacePageKey } from '../workspace-navigation'

const props=defineProps<{route:RouteLocationNormalizedLoaded}>()
// RouterView's route prop chooses the component, but useRoute() in its children
// would still read /settings. Keep the visible page and its filters together.
const page=shallowReactive({...props.route})
provide(routeLocationKey,page)
watch(()=>props.route,route=>{
  if(route.fullPath!==page.fullPath) Object.assign(page,route)
},{flush:'sync'})

const content=ref<HTMLElement>()
let reveal:Animation|undefined
function showPage(){
  reveal?.cancel()
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
  // Never delay interaction or animate the fixed navigation, dialogs or pickers.
  reveal=content.value?.animate([{opacity:.84},{opacity:1}],{duration:120,easing:'ease-out'})
}
onMounted(showPage)
watch(()=>workspacePageKey(props.route),showPage,{flush:'post'})
onUnmounted(()=>reveal?.cancel())
</script>

<template>
  <div ref="content" class="workspace-page"><RouterView :route="route"/></div>
</template>
