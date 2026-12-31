<script setup lang="ts">
import WorkspaceIcon from '../../components/WorkspaceIcon.vue'
defineProps<{ name: string }>()
</script>
<template><WorkspaceIcon :name="name" weight="1.7" /></template>
