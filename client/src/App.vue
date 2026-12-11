<script setup lang="ts">
import { defineAsyncComponent, onMounted, ref } from 'vue'
import AppHeader, { type AppSection } from './components/AppHeader.vue'
import HospitalRecommendations from './components/insurance/HospitalRecommendations.vue'
import InsuranceForm from './components/insurance/InsuranceForm.vue'
import PolicySearchPanel from './components/insurance/PolicySearchPanel.vue'
import ReimbursementResult from './components/insurance/ReimbursementResult.vue'
import { useInsurance } from './composables/useInsurance'

const MapWorkspace = defineAsyncComponent(() => import('./components/map/MapWorkspace.vue'))
const HospitalThreeScene = defineAsyncComponent(() => import('./components/three/HospitalThreeScene.vue'))
const activeTab = ref<AppSection>('insurance')

const {
  form,
  options,
  hospitals,
  result,
  isLoading,
  pageError,
  loadInitialData,
  loadHospitals,
  calculate,
  reset,
  selectPolicy
} = useInsurance()

onMounted(loadInitialData)
</script>

<template>
  <div class="app-shell">
    <AppHeader :active-tab="activeTab" @change-tab="activeTab = $event" />

    <main class="page-container">
      <div v-if="pageError" class="page-error" role="alert">
        <span>{{ pageError }}</span>
        <button type="button" aria-label="关闭错误提示" @click="pageError = ''">×</button>
      </div>

      <template v-if="activeTab === 'insurance'">
        <section class="page-intro">
          <div>
            <p class="eyebrow">MEDICAL TRAVEL ASSISTANT</p>
            <h1>让异地就医准备更清晰</h1>
            <p>查询本地政策表、估算费用范围，并了解医院及周边资源。</p>
          </div>
          <div class="intro-note">
            <span class="intro-note-icon" aria-hidden="true">i</span>
            <span>计算结果仅用于学习演示<br />请以医保经办机构核定为准</span>
          </div>
        </section>

        <div class="dashboard-grid">
          <aside class="left-column">
            <PolicySearchPanel @select="selectPolicy" />
            <InsuranceForm
              :form="form"
              :options="options"
              :loading="isLoading"
              @calculate="calculate"
              @reset="reset"
              @department-change="loadHospitals"
            />
          </aside>
          <div class="right-column">
            <ReimbursementResult :result="result" />
            <HospitalRecommendations
              :department="form.department"
              :hospitals="hospitals"
            />
          </div>
        </div>
      </template>

      <template v-else-if="activeTab === 'hospitals'">
        <section class="page-intro">
          <div>
            <p class="eyebrow">HOSPITAL DIRECTORY</p>
            <h1>医院与科室推荐</h1>
            <p>按医保计算表单中选择的科室筛选导入的医院优势科室。</p>
          </div>
          <label class="department-filter">
            <span>就诊科室</span>
            <select v-model="form.department" @change="loadHospitals">
              <option value="">全部科室</option>
              <option v-for="department in options.departments" :key="department" :value="department">
                {{ department }}
              </option>
            </select>
          </label>
        </section>
        <HospitalRecommendations :department="form.department" :hospitals="hospitals" />
      </template>

      <Suspense v-else-if="activeTab === 'map'">
        <MapWorkspace />
        <template #fallback>
          <div class="map-module-loading surface" role="status">正在加载地图模块…</div>
        </template>
      </Suspense>
      <Suspense v-else>
        <HospitalThreeScene />
        <template #fallback>
          <div class="map-module-loading surface" role="status">正在加载 Three.js 场景…</div>
        </template>
      </Suspense>
    </main>

    <footer class="app-footer">
      <span>医居优选 · Vue 3 + Fastify 学习项目</span>
      <span>导入数据需核验来源与时效，不构成医保办理依据</span>
    </footer>
  </div>
</template>
