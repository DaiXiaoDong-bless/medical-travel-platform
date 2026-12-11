/** 前后端共享的医保计算参数。 */
export interface ReimbursementInput {
  region: string
  insuranceType: string
  medicalType: string
  hospitalLevel: string
  diseaseName?: string
  totalCost: number
}

/** 服务端返回的政策明细。 */
export interface InsurancePolicy {
  id: string
  regionCode: string
  regionName: string
  insuranceType: string
  medicalType: string
  hospitalLevel: string
  deductible: number
  reimbursementRatio: number
  ceiling: number
  referralReductionPoints: number
  nonReferralReductionPoints: number
  longTermReductionPoints: number
  directSettlementAvailable: boolean
  sourceUrl: string
  effectiveDate: string
  expiryDate: string
  lastUpdated: string
  notes: string
}

export interface ReimbursementResult {
  reimbursement: {
    min: number
    max: number
  }
  personalPay: {
    min: number
    max: number
  }
  policy: InsurancePolicy
  crossProvinceSettlement: boolean | null
}

export interface HospitalRecommendation {
  id: string
  name: string
  level: string
  departments: string[]
  location: [number, number]
  branchCount: number
  locationNote: string
}

export interface DiseaseLookup {
  id: string
  departmentCode: string
  department: string
  name: string
  canCrossProvince: boolean | null
}

export interface Accommodation {
  id: string
  hospitalId: string
  hospitalName: string
  name: string
  category: string
  type: string
  district: string
  address: string
  location: [number, number]
  distanceMeters: number | null
  homestayDailyPrice: number | null
  singleRoomDailyPrice: number | null
  doubleRoomDailyPrice: number | null
  priceConfidence: string
  amenities: Record<string, number>
}

export interface SpatialResource {
  id: string
  name: string
  category: string
  keyword?: string
  district?: string
  address: string
  location: [number, number]
  distanceMeters: number
}

export interface SpatialNearbyData {
  accommodations: Accommodation[]
  amenities: SpatialResource[]
  transportHubs: SpatialResource[]
  careResources: SpatialResource[]
}

export interface SpatialNearbyResponse {
  hospital: HospitalRecommendation
  radiusMeters: number
  notices: {
    coordinateNote: string
    priceSourceNote: string
  }
  data: SpatialNearbyData
  counts: Record<keyof SpatialNearbyData, number>
}

export interface InsuranceOptions {
  regions: string[]
  insuranceTypes: string[]
  medicalTypes: string[]
  hospitalLevels: string[]
  departments: string[]
  diseases: DiseaseLookup[]
}

export interface PolicySearchResponse {
  data: InsurancePolicy[]
}

export interface HospitalResponse {
  data: HospitalRecommendation[]
}
