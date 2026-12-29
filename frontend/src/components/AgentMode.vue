<script setup lang="ts">
import WorkspaceIcon from './WorkspaceIcon.vue'
type Choice={id:string;icon:string;text:string}
defineProps<{name:string;label:string;options:[Choice,Choice];disabled:boolean}>()
const selected=defineModel<boolean>({required:true})
</script>
<template>
  <div class="ui-field">
    <span :id="name+'-label'">{{label}}</span>
    <div class="grant-mode" role="radiogroup" :aria-labelledby="name+'-label'">
      <label v-for="(choice,index) in options" :key="choice.id">
        <input type="radio" :name="name" :id="choice.id" :value="index===1" v-model="selected" :disabled="disabled">
        <span><WorkspaceIcon :name="choice.icon"/>{{choice.text}}</span>
      </label>
    </div>
  </div>
</template>
<style scoped>
.grant-mode{box-sizing:border-box;height:36px;display:flex;gap:3px;background:var(--bg);border:1px solid var(--control-border);border-radius:9px;padding:3px}
.grant-mode label{position:relative;flex:1;cursor:pointer}
.grant-mode input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0;cursor:inherit}
.grant-mode label span{height:100%;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:6px;color:var(--muted);font-weight:600}
.grant-mode svg{width:16px;height:16px;flex:none}
.grant-mode input:enabled:hover+span{background:var(--control-hover);color:var(--text)}
.grant-mode input:checked+span,.grant-mode input:checked:enabled:hover+span{color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 30%,transparent)}
.grant-mode input:focus-visible+span{outline:2px solid var(--focus);outline-offset:1px}
.grant-mode input:disabled+span{opacity:.65}
</style>
