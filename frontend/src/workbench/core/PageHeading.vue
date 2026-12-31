<script setup lang="ts">
import CoreIcon from './CoreIcon.vue'
import { iconPaths as icons } from '../../components/icon-paths'

withDefaults(defineProps<{
  title: string
  summary?: string
  glyph?: string
  tone?: string
  date?: string
}>(), { summary: '', glyph: 'layers', tone: 'neutral', date: '' })
</script>

<template>
  <header class="page-heading workbench-page-heading">
    <div class="page-heading-identity">
      <slot name="mark">
        <span class="visual-mark visual-mark-module" :data-visual-tone="tone" aria-hidden="true">
          <CoreIcon :name="Object.hasOwn(icons,glyph) ? glyph : 'layers'"/>
        </span>
      </slot>
      <div class="page-heading-copy">
        <h1>{{ title }}</h1>
        <div v-if="date" class="hero-date"><CoreIcon name="calendar"/>{{ date }}</div>
        <slot name="summary"><p v-if="summary">{{ summary }}</p></slot>
      </div>
    </div>
    <slot name="decoration"/>
    <div v-if="$slots.default" class="page-heading-actions"><slot/></div>
  </header>
</template>
