<script setup lang="ts">
import type { Hospital } from '../../types/insurance'

defineProps<{
  department: string
  hospitals: Hospital[]
}>()

function normalized(value: string) {
  return value.replace(/[（(].*[）)]/g, '').replace(/\/.*/, '').replace(/\s/g, '')
}

function isRecommended(hospital: Hospital, department: string) {
  if (!department) return false
  const selected = normalized(department)
  return hospital.departments.some((item) => {
    const candidate = normalized(item)
    return candidate.includes(selected) || selected.includes(candidate)
  })
}
</script>

<template>
  <section class="surface hospital-panel">
    <div class="section-heading">
      <div>
        <p class="eyebrow">HOSPITAL DIRECTORY</p>
        <h2>医院优势科室推荐</h2>
      </div>
      <span class="section-icon" aria-hidden="true">⌖</span>
    </div>
    <p class="section-description">
      {{ department ? `根据“${department}”筛选导入的医院优势科室。` : '医院与优势科室来自本地数据文件。' }}
    </p>
    <div v-if="!hospitals.length" class="empty-state">没有符合条件的医院。</div>
    <div v-else class="hospital-list">
      <article
        v-for="hospital in hospitals"
        :key="hospital.name"
        class="hospital-item"
        :class="{ recommended: isRecommended(hospital, department) }"
      >
        <div class="hospital-avatar" aria-hidden="true">医</div>
        <div class="hospital-main">
          <div class="hospital-title">
            <h3>{{ hospital.name }}</h3>
            <span class="level-badge">{{ hospital.level }}</span>
            <span v-if="isRecommended(hospital, department)" class="match-badge">科室匹配</span>
          </div>
          <p class="department-tags">
            <span v-for="item in hospital.departments" :key="item">{{ item }}</span>
          </p>
          <small class="hospital-location-note">
            {{ hospital.branchCount }} 个医院POI · {{ hospital.locationNote }}
          </small>
        </div>
        <div class="hospital-rating">{{ hospital.level }}</div>
      </article>
    </div>
  </section>
</template>
