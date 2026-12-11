import type {
  HospitalRecommendation,
  InsuranceOptions,
  InsurancePolicy,
  ReimbursementResult
} from '@medical-travel/shared'

export type { HospitalRecommendation, InsuranceOptions, InsurancePolicy, ReimbursementResult }

export interface InsuranceFormState {
  region: string
  insuranceType: string
  medicalType: string
  hospitalLevel: string
  department: string
  diseaseName: string
  totalCost: string
}

export type CalculationResult = ReimbursementResult
export type Hospital = HospitalRecommendation
