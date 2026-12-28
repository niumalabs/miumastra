<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { catalogIcons, findIcons, iconGroups, type CatalogIcon, type IconGroup } from '../workbench/catalog/icon-library'
import { nameMark } from '../workbench/catalog/name-mark'
import WorkspaceEmblem from './WorkspaceEmblem.vue'

const props = defineProps<{ kind: 'list' | 'project'; name: string; disabled?: boolean }>()
const icon = defineModel<CatalogIcon | null>({ required: true })
const expanded = ref(false)
const trigger = ref<HTMLButtonElement>()
function reset() {
  icon.value = null
  trigger.value?.focus({ preventScroll: true })
}
const group = useId()
const category = ref<IconGroup>('办公')
const query = ref('')
const choices = computed(() => findIcons(category.value,query.value))
function browse(next: IconGroup) {
  query.value = ''
  category.value = next
}
function toggle() {
  if (!expanded.value) {
    const current = nameMark(props.name,props.kind,icon.value).subject
    browse(current === 'initial' ? '办公' : catalogIcons[current].group)
  }
  expanded.value = !expanded.value
}
function escapeSearch(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  if (query.value) query.value = ''
  else {
    expanded.value = false
    trigger.value?.focus({ preventScroll:true })
  }
}
</script>

<template>
  <div class="icon-picker">
    <div class="icon-row">
      <span>图标</span>
      <button v-if="icon" type="button" class="reset-icon" :disabled="disabled" @click="reset">恢复自动</button>
      <button ref="trigger" type="button" class="pick-icon" :aria-label="'选择图标，当前'+(icon ? catalogIcons[icon].label : '按名称自动')" :disabled="disabled" :aria-expanded="expanded" :aria-controls="expanded?group:undefined"
        @click="toggle">
        {{ icon ? catalogIcons[icon].label : '按名称自动' }}
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
    <div v-if="expanded" :id="group" class="icon-library">
      <div class="icon-search">
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <circle cx="6.5" cy="6.5" r="5"/><path d="m10 10 4.5 4.5"/>
        </svg>
        <input type="text" aria-label="搜索全部图标" placeholder="搜索全部图标，如合同、GPU" v-model="query"
          :disabled="disabled" autocomplete="off" @keydown.enter.stop="!$event.isComposing && $event.preventDefault()" @keydown.esc.stop="escapeSearch">
        <button v-if="query" type="button" aria-label="清空图标搜索" @click="query=''">×</button>
      </div>
      <div class="icon-tabs" role="group" aria-label="图标分类">
        <button v-for="tab in iconGroups" :key="tab" type="button" :disabled="disabled"
          :aria-pressed="!query.trim() && category===tab" @click="browse(tab)">{{ tab }}</button>
      </div>
      <div v-if="choices.length" :key="category+query" class="icon-grid" role="radiogroup" aria-label="选择图标">
        <label v-for="key in choices" :key="key">
          <input type="radio" :name="group" :aria-label="catalogIcons[key].label"
            :value="key" v-model="icon" :disabled="disabled">
          <span>
            <WorkspaceEmblem :kind="kind" :name="name" :icon="key"/>
            {{ catalogIcons[key].label }}
          </span>
        </label>
      </div>
      <div v-else class="no-icons" role="status">没有匹配的图标</div>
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
.icon-library{margin-top:8px;padding:8px;border:1px solid var(--line);border-radius:11px;background:var(--bg)}
.icon-search{position:relative;display:flex;align-items:center;color:var(--muted)}
.icon-search svg{position:absolute;left:10px;pointer-events:none}
.icon-search input{width:100%;min-width:0;height:32px;min-height:32px;padding:0 30px;font-size:12px;background:var(--panel);border:1px solid var(--line);border-radius:7px;color:var(--text)}
.icon-search button{position:absolute;right:0;border:0;background:none;color:var(--muted);font-size:17px}
.icon-tabs{display:grid;grid-template-columns:repeat(5,1fr);margin:7px 0;gap:3px}
.icon-tabs button{background:transparent;border:0;padding:0;color:var(--muted);font-size:12px;min-height:28px}
.icon-tabs button[aria-pressed=true]{background:var(--control-selected);color:var(--focus)}
.icon-grid,.no-icons{height:128px}
.no-icons{display:grid;place-items:center;color:var(--muted)}
.icon-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));grid-auto-rows:59px;gap:4px;padding:3px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;box-sizing:border-box}
.icon-grid label{position:relative;min-width:0}
.icon-grid input{position:absolute;inset:0;margin:0;width:100%;height:100%;min-height:0;opacity:0;cursor:pointer}
.icon-grid span{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;height:100%;border-radius:8px;--emblem-size:31px;font-size:11px;line-height:15px;white-space:nowrap;pointer-events:none}
.icon-grid input:enabled:hover+span{background:var(--surface)}
.icon-grid input:checked+span{background:var(--control-selected);color:var(--accent);box-shadow:inset 0 0 0 1.5px var(--accent)}
.icon-grid input:focus-visible+span,.icon-picker button:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
@media(max-width:380px){.icon-library{padding:5px}.icon-grid{column-gap:1px}.icon-grid span{--emblem-size:27px;font-size:10px}}
</style>
