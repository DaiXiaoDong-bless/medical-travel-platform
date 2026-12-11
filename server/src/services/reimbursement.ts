import type { InsurancePolicy, ReimbursementInput, ReimbursementResult } from '@medical-travel/shared'

/** 将金额统一保留两位小数，避免浮点误差直接出现在接口响应中。 */
const money = (value: number) => Math.round(value * 100) / 100

export function calculateReimbursement(
  input: ReimbursementInput,
  policy: InsurancePolicy,
  crossProvinceSettlement: boolean | null
): ReimbursementResult {
  const eligibleCost = Math.max(0, input.totalCost - policy.deductible)
  const referralRate = Math.max(
    0,
    policy.reimbursementRatio - policy.referralReductionPoints
  )
  const nonReferralRate = Math.max(
    0,
    policy.reimbursementRatio - policy.nonReferralReductionPoints
  )
  const maxReimbursement = Math.min(
    eligibleCost * (Math.max(referralRate, nonReferralRate) / 100),
    policy.ceiling
  )
  const minReimbursement = Math.min(
    eligibleCost * (Math.min(referralRate, nonReferralRate) / 100),
    policy.ceiling
  )

  return {
    reimbursement: {
      min: money(minReimbursement),
      max: money(maxReimbursement)
    },
    personalPay: {
      min: money(input.totalCost - maxReimbursement),
      max: money(input.totalCost - minReimbursement)
    },
    policy,
    crossProvinceSettlement
  }
}
