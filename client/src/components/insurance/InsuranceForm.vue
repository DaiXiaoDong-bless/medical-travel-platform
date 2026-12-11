<script setup lang="ts">
import type { InsuranceFormState } from '../../types/insurance'
import type { InsuranceOptions } from '@medical-travel/shared'

defineProps<{
  form: InsuranceFormState
  options: InsuranceOptions
  loading: boolean
}>()

const emit = defineEmits<{
  calculate: []
  reset: []
  departmentChange: []
}>()
</script>

<template>
  <section class="surface form-panel">
    <div class="section-heading">
      <div>
        <p class="eyebrow">REIMBURSEMENT ESTIMATOR</p>
        <h2>填写就医信息</h2>
      </div>
      <span class="section-icon" aria-hidden="true">＋</span>
    </div>

    <form class="insurance-form" @submit.prevent="emit('calculate')">
      <label class="field">
        <span>参保地区 <b>*</b></span>
        <select v-model="form.region" required>
          <option value="" disabled>请选择参保地区</option>
          <option v-for="item in options.regions" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>

      <label class="field">
        <span>医保类型 <b>*</b></span>
        <select v-model="form.insuranceType" required>
          <option value="" disabled>请选择医保类型</option>
          <option v-for="item in options.insuranceTypes" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>

      <label class="field">
        <span>医疗类型 <b>*</b></span>
        <select v-model="form.medicalType" required>
          <option value="" disabled>请选择医疗类型</option>
          <option v-for="item in options.medicalTypes" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>

      <label class="field">
        <span>医院等级 <b>*</b></span>
        <select v-model="form.hospitalLevel" required>
          <option value="" disabled>请选择医院等级</option>
          <option v-for="item in options.hospitalLevels" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>

      <label class="field">
        <span>就诊科室</span>
        <select v-model="form.department" @change="emit('departmentChange')">
          <option value="">选择科室（可选）</option>
          <option v-for="item in options.departments" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>

      <label class="field">
        <span>具体疾病</span>
        <input
          v-model.trim="form.diseaseName"
          list="disease-options"
          placeholder="可从数据目录选择或手动输入"
        />
        <datalist id="disease-options">
          <option v-for="disease in options.diseases" :key="disease.id" :value="disease.name">
            {{ disease.department }}
          </option>
        </datalist>
      </label>

      <label class="field field-wide">
        <span>医疗总费用（元） <b>*</b></span>
        <div class="money-input">
          <input
            v-model="form.totalCost"
            type="number"
            min="0.01"
            step="0.01"
            inputmode="decimal"
            placeholder="请输入预计医疗费用"
            required
          />
          <span>元</span>
        </div>
      </label>

      <div class="form-actions field-wide">
        <button class="button button-primary" type="submit" :disabled="loading">
          {{ loading ? '正在计算…' : '计算报销范围' }}
        </button>
        <button class="button button-quiet" type="button" @click="emit('reset')">重置</button>
      </div>
      <p class="disclaimer field-wide">政策以导入表格记录为准；计算为学习演示，办理前请核验参保地最新规定。</p>
    </form>
  </section>
</template>
