<script setup lang="ts">
import { ref } from 'vue'
import type { InsurancePolicy } from '@medical-travel/shared'
import { insuranceApi } from '../../services/insuranceApi'

const emit = defineEmits<{
  select: [policy: InsurancePolicy]
}>()

const keyword = ref('')
const policies = ref<InsurancePolicy[]>([])
const searched = ref(false)
const loading = ref(false)
const errorMessage = ref('')

async function search() {
  searched.value = true
  errorMessage.value = ''
  loading.value = true

  try {
    const response = await insuranceApi.searchPolicies(keyword.value.trim())
    policies.value = response.data
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '医保政策搜索失败'
    policies.value = []
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="surface policy-search">
    <div class="section-heading">
      <div>
        <p class="eyebrow">POLICY LOOKUP</p>
        <h2>医保政策搜索</h2>
      </div>
      <span class="section-icon" aria-hidden="true">⌕</span>
    </div>
    <form class="search-row" @submit.prevent="search">
      <label class="sr-only" for="policy-keyword">按地区、医保类型、医疗类型或医院等级搜索</label>
      <input
        id="policy-keyword"
        v-model="keyword"
        placeholder="例如：深圳 职工医保 住院"
        autocomplete="off"
      />
      <button class="button button-primary" type="submit" :disabled="loading">
        {{ loading ? '搜索中…' : '搜索政策' }}
      </button>
    </form>
    <p class="helper-text">多个关键词用空格分隔，结果需要与所有关键词匹配。</p>

    <p v-if="errorMessage" class="inline-error" role="alert">{{ errorMessage }}</p>
    <div v-else-if="loading" class="empty-state">正在查找匹配政策…</div>
    <div v-else-if="searched && policies.length === 0" class="empty-state">
      没有找到匹配政策，请调整关键词。
    </div>
    <div v-else-if="policies.length" class="policy-results">
      <p class="result-count">找到 {{ policies.length }} 条数据源政策</p>
      <button
        v-for="policy in policies"
        :key="[policy.regionName, policy.insuranceType, policy.medicalType, policy.hospitalLevel].join('|')"
        class="policy-result"
        type="button"
        @click="emit('select', policy)"
      >
        <span class="policy-result-title">
          {{ policy.regionName }} · {{ policy.insuranceType }} · {{ policy.medicalType }}
        </span>
        <span class="policy-result-meta">
          {{ policy.hospitalLevel }}医院　起付线 {{ policy.deductible }} 元　基础报销比例 {{ policy.reimbursementRatio }}%
        </span>
        <span class="policy-result-meta">
          转诊降幅 {{ policy.referralReductionPoints }} 个百分点 · 自行就医降幅 {{ policy.nonReferralReductionPoints }} 个百分点
        </span>
        <span class="policy-result-meta">有效期至 {{ policy.expiryDate }} · 数据更新于 {{ policy.lastUpdated }}</span>
        <span class="policy-use">带入表单 →</span>
      </button>
    </div>
    <div v-else class="empty-state">输入关键词查找已导入的政策数据。</div>
  </section>
</template>
