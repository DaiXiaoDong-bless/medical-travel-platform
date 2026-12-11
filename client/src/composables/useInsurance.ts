import { computed, reactive, ref } from 'vue'
import type {
  InsuranceOptions,
  InsurancePolicy,
  ReimbursementResult
} from '@medical-travel/shared'
import { insuranceApi } from '../services/insuranceApi'
import type { Hospital, InsuranceFormState } from '../types/insurance'

const createEmptyForm = (): InsuranceFormState => ({
  region: '',
  insuranceType: '',
  medicalType: '',
  hospitalLevel: '',
  department: '',
  diseaseName: '',
  totalCost: ''
})

export function useInsurance() {
  const form = reactive<InsuranceFormState>(createEmptyForm())
  const options = ref<InsuranceOptions>({
    regions: [],
    insuranceTypes: [],
    medicalTypes: [],
    hospitalLevels: [],
    departments: [],
    diseases: []
  })
  const hospitals = ref<Hospital[]>([])
  const result = ref<ReimbursementResult | null>(null)
  const isLoading = ref(false)
  const pageError = ref('')
  const canCalculate = computed(() =>
    Boolean(
      form.region &&
      form.insuranceType &&
      form.medicalType &&
      form.hospitalLevel &&
      Number.isFinite(Number(form.totalCost)) &&
      Number(form.totalCost) > 0
    )
  )

  async function loadInitialData() {
    pageError.value = ''
    try {
      const [loadedOptions, loadedHospitals] = await Promise.all([
        insuranceApi.getOptions(),
        insuranceApi.getHospitals()
      ])
      options.value = loadedOptions
      hospitals.value = loadedHospitals.data
    } catch (error) {
      pageError.value = error instanceof Error ? error.message : '页面初始化失败'
    }
  }

  async function loadHospitals() {
    try {
      const response = await insuranceApi.getHospitals(form.department)
      hospitals.value = response.data
    } catch (error) {
      pageError.value = error instanceof Error ? error.message : '医院数据加载失败'
    }
  }

  async function calculate() {
    pageError.value = ''
    result.value = null

    if (!canCalculate.value) {
      pageError.value = '请填写参保地区、医保类型、医疗类型、医院等级和大于 0 的医疗费用'
      return
    }

    isLoading.value = true
    try {
      result.value = await insuranceApi.calculate({
        region: form.region,
        insuranceType: form.insuranceType,
        medicalType: form.medicalType,
        hospitalLevel: form.hospitalLevel,
        diseaseName: form.diseaseName || undefined,
        totalCost: Number(form.totalCost)
      })
    } catch (error) {
      pageError.value = error instanceof Error ? error.message : '报销计算失败'
    } finally {
      isLoading.value = false
    }
  }

  function reset() {
    Object.assign(form, createEmptyForm())
    result.value = null
    pageError.value = ''
    void loadHospitals()
  }

  function selectPolicy(policy: InsurancePolicy) {
    form.region = policy.regionName
    form.insuranceType = policy.insuranceType
    form.medicalType = policy.medicalType
    form.hospitalLevel = policy.hospitalLevel
    result.value = null
  }

  return {
    form,
    options,
    hospitals,
    result,
    isLoading,
    pageError,
    canCalculate,
    loadInitialData,
    loadHospitals,
    calculate,
    reset,
    selectPolicy
  }
}
