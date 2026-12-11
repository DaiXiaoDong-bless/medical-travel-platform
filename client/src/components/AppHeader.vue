<script setup lang="ts">
export type AppSection = 'insurance' | 'hospitals' | 'map' | 'three'

defineProps<{
  activeTab: AppSection
}>()

const emit = defineEmits<{
  changeTab: [tab: AppSection]
}>()

const tabs: { id: AppSection; label: string }[] = [
  { id: 'insurance', label: '医保计算' },
  { id: 'hospitals', label: '医院推荐' },
  { id: 'map', label: '医院与房源地图' },
  { id: 'three', label: '3D 场景 Demo' }
]
</script>

<template>
  <header class="app-header">
    <a class="brand" href="#" @click.prevent="emit('changeTab', 'insurance')">
      <span class="brand-mark" aria-hidden="true">医</span>
      <span class="brand-copy">
        <strong>医居优选</strong>
        <small>异地就医 · 居住与医保服务</small>
      </span>
    </a>
    <nav class="main-nav" aria-label="主导航">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        :class="{ active: activeTab === tab.id }"
        :aria-current="activeTab === tab.id ? 'page' : undefined"
        @click="emit('changeTab', tab.id)"
      >
        {{ tab.label }}
      </button>
    </nav>
    <div class="header-status">
      <span class="status-dot"></span>
      本地数据 · 仅供学习
    </div>
  </header>
</template>
