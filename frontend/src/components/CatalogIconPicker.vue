<script setup lang="ts">
import { ref, useId } from 'vue'
import { catalogIcons, type CatalogIcon } from '../workbench/catalog/name-mark'
import WorkspaceEmblem from './WorkspaceEmblem.vue'

defineProps<{ kind: 'list' | 'project'; name: string; disabled?: boolean }>()
const icon = defineModel<CatalogIcon | null>({ required: true })
const expanded = ref(false)
const trigger = ref<HTMLButtonElement>()
function reset() {
  icon.value = null
  trigger.value?.focus({ preventScroll: true })
}
const group = useId()
const choices = [null, ...Object.keys(catalogIcons) as CatalogIcon[]]
</script>

<template>
  <div class="icon-picker">
    <div class="icon-row">
      <span>图标</span>
      <button v-if="icon" type="button" class="reset-icon" :disabled="disabled" @click="reset">恢复自动</button>
      <button ref="trigger" type="button" class="pick-icon" :aria-label="'选择图标，当前'+(icon ? catalogIcons[icon] : '按名称自动')" :disabled="disabled" :aria-expanded="expanded" :aria-controls="expanded?group:undefined"
        @click="expanded=!expanded">
        {{ icon ? catalogIcons[icon] : '按名称自动' }}
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
    <div v-if="expanded" :id="group" class="icon-grid" role="radiogroup" aria-label="选择图标">
      <label v-for="key in choices" :key="key??'auto'" :title="key?catalogIcons[key]:'按名称自动生成'">
        <input type="radio" :name="group" :aria-label="key?catalogIcons[key]:'按名称自动生成'"
          :value="key" v-model="icon" :disabled="disabled">
        <span>
          <WorkspaceEmblem v-if="key" :kind="kind" :name="name" :icon="key"/>
          <template v-else>自动</template>
        </span>
      </label>
    </div>
  </div>
</template>

<style scoped>
.icon-picker{min-width:0;color:#c1bfce;font-size:13px;font-weight:550}
.icon-row,.pick-icon{display:flex;align-items:center;gap:6px}
.icon-row>span{margin-right:auto}
.icon-picker button{cursor:pointer;font:inherit;border-radius:8px;min-height:32px;padding:4px 9px}
.reset-icon{background:none;color:var(--accent);border:0}
.pick-icon{min-width:105px;justify-content:space-between;border:1px solid var(--line);background:var(--panel);color:var(--text)}
.pick-icon[aria-expanded=true] svg{transform:rotate(180deg)}
.icon-picker button:enabled:hover,.pick-icon[aria-expanded=true]{background:var(--control-selected);color:var(--accent)}
.icon-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;margin-top:8px;padding:8px;border:1px solid var(--line);border-radius:11px;background:var(--panel)}
.icon-grid label{position:relative;min-width:0}
.icon-grid input{position:absolute;inset:0;margin:0;width:100%;height:100%;min-height:0;opacity:0;cursor:pointer}
.icon-grid span{display:grid;place-items:center;height:41px;border-radius:8px;--emblem-size:31px;font-size:12px;pointer-events:none}
.icon-grid input:enabled:hover+span{background:var(--surface)}
.icon-grid input:checked+span{background:var(--control-selected);color:var(--accent);box-shadow:inset 0 0 0 1.5px var(--accent)}
.icon-grid input:focus-visible+span,.icon-picker button:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
@media(max-width:380px){.icon-grid{padding:5px;gap:3px}.icon-grid span{--emblem-size:27px;height:36px}}
</style>
