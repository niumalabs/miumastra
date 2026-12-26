<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Task, TaskStep } from '../api/types'

const props = defineProps<{ task: Task; disabled?: boolean }>()
const emit = defineEmits<{ toggle: [stepId: string, done: boolean] }>()
const expanded = ref(false)
const steps = computed(() => props.task.steps ?? [])
const completeCount = computed(() => steps.value.filter(step => step.done).length)
function toggle(event: Event, step: TaskStep) {
  const input = event.currentTarget as HTMLInputElement
  const done = input.checked
  input.checked = step.done
  emit('toggle', step.id, done)
}
</script>

<template>
  <template v-if="steps.length">
    <button type="button" class="checklist" :aria-expanded="expanded" @click="expanded=!expanded" :class="{ finished: completeCount === steps.length }">子任务 <small>{{ completeCount }}/{{ steps.length }}</small></button>
    <ul v-if="expanded" class="checklist">
      <li v-for="step in steps" :key="step.id">
        <label>
          <input type="checkbox" :checked="step.done" :disabled="disabled || task.status === 'done' || task.status === 'closed'"
            @change="toggle($event, step)">
          <span :class="{ complete: step.done }">{{ step.title }}</span>
        </label>
      </li>
    </ul>
  </template>
</template>

<style scoped>

button {
  display: flex; align-items: center; gap: 6px; width: fit-content; min-height: 21px; padding: 0 2px; background: transparent; border: 0; white-space: nowrap;
  color: var(--muted); cursor: pointer; font-size: 11px; font-weight: 500;
}

button::before {
  content: ''; width: 6px; height: 6px; margin: 0 4px 0 2px;
  border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg);
}
button[aria-expanded="true"]::before { transform: translateY(-2px) rotate(45deg); }
button:hover, button small { color: var(--accent); }
button small { font-size: 11px; font-variant-numeric: tabular-nums; }
button.finished small { color: var(--green); }
ul { flex: 1 0 100%; min-width: 0; color: var(--text, #e6e3ee); list-style: none; margin: 0; padding: 0 0 0 7px; border-left: 1px solid var(--line); }
label {
  display: flex; align-items: flex-start; gap: 8px; width: fit-content; max-width: 100%;
  padding: 5px 8px; border-radius: 6px; font-size: 13px; line-height: 20px;
}
label:has(:enabled) { cursor: pointer; }
label:has(:enabled):hover { background: color-mix(in srgb,var(--accent) 9%,transparent); }
.checklist input[type="checkbox"] {
  appearance: none; display: grid; place-items: center; flex: none; box-sizing: border-box;
  width: 15px; min-width: 0; height: 15px; min-height: 0; margin: 2.5px 0 0; padding: 0;
  border: 1.5px solid var(--muted); border-radius: 4px; background: transparent; cursor: inherit;
}
label:hover input:enabled:not(:checked) { border-color: var(--accent); }
.checklist input:checked { background: var(--green); border-color: var(--green); }
input:checked::after {
  content: ''; width: 4px; height: 8px; border: solid #142a25; border-width: 0 2px 2px 0;
  transform: translateY(-1px) rotate(45deg);
}
input:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
span { min-width: 0; overflow-wrap: anywhere; }
.complete { text-decoration: line-through; color: var(--muted); }
@media (hover:hover) and (pointer:fine) and (not (any-pointer:coarse)) {
  li:not(:hover):not(:focus-within) input:enabled:not(:checked) { opacity: 0; }
}
@media (pointer: coarse) { label { min-height: 36px; } button { min-height: 28px; } label { padding-block: 8px; } }
</style>
