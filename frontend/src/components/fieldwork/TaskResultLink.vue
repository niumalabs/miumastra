<script setup lang="ts">
import WorkspaceIcon from '../WorkspaceIcon.vue'
</script>
<template>
  <button type="button" class="order-result-link"><WorkspaceIcon name="checkcircle"/>查看成果</button>
</template>
<style scoped>
.order-result-link{position:relative;display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border:0;
  border-radius:5px;background:color-mix(in srgb,var(--green) 11%,transparent);color:var(--green);
  cursor:pointer;font-size:12px;font-weight:600;line-height:1.4;white-space:nowrap}
.order-result-link svg{width:13px;height:13px}
.order-result-link:hover{background:color-mix(in srgb,var(--green) 22%,transparent)}
.order-result-link:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
</style>
