import { readFile } from 'node:fs/promises'
import type {
  Accommodation,
  DiseaseLookup,
  HospitalRecommendation,
  InsurancePolicy,
  SpatialResource
} from '@medical-travel/shared'
import { z } from 'zod'

const pointSchema = z.tuple([z.number(), z.number()])

const policySchema = z.object({
  id: z.string(),
  regionCode: z.string(),
  regionName: z.string(),
  insuranceType: z.string(),
  medicalType: z.string(),
  hospitalLevel: z.string(),
  deductible: z.number(),
  reimbursementRatio: z.number(),
  ceiling: z.number(),
  referralReductionPoints: z.number(),
  nonReferralReductionPoints: z.number(),
  longTermReductionPoints: z.number(),
  directSettlementAvailable: z.boolean(),
  sourceUrl: z.string(),
  effectiveDate: z.string(),
  expiryDate: z.string(),
  lastUpdated: z.string(),
  notes: z.string()
})

const hospitalSchema = z.object({
  id: z.string(),
  name: z.string(),
  level: z.string(),
  departments: z.array(z.string()),
  location: pointSchema,
  branchCount: z.number().int().nonnegative(),
  locationNote: z.string()
})

const diseaseSchema = z.object({
  id: z.string(),
  departmentCode: z.string(),
  department: z.string(),
  name: z.string(),
  canCrossProvince: z.boolean().nullable()
})

const accommodationSchema = z.object({
  id: z.string(),
  hospitalId: z.string(),
  hospitalName: z.string(),
  name: z.string(),
  category: z.string(),
  type: z.string(),
  district: z.string(),
  address: z.string(),
  location: pointSchema,
  distanceMeters: z.number().nullable(),
  homestayDailyPrice: z.number().nullable(),
  singleRoomDailyPrice: z.number().nullable(),
  doubleRoomDailyPrice: z.number().nullable(),
  priceConfidence: z.string(),
  amenities: z.record(z.string(), z.number())
})

const resourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  keyword: z.string().optional(),
  district: z.string().optional(),
  address: z.string(),
  location: pointSchema
})

const sourceDataSchema = z.object({
  metadata: z.object({
    description: z.string(),
    policySourceFile: z.string(),
    hospitalSourceFile: z.string(),
    hospitalSpecialtySourceFile: z.string(),
    lodgingSourceFile: z.string(),
    transportSourceFile: z.string(),
    careResourceSourceFile: z.string(),
    amenitySourceFile: z.string(),
    priceSourceNote: z.string(),
    coordinateNote: z.string(),
    excludedFields: z.array(z.string())
  }),
  policies: z.array(policySchema),
  diseases: z.array(diseaseSchema),
  hospitals: z.array(hospitalSchema),
  accommodations: z.array(accommodationSchema),
  transportHubs: z.array(resourceSchema),
  careResources: z.array(resourceSchema),
  amenities: z.array(resourceSchema.omit({ keyword: true, district: true }))
})

const sourceData = sourceDataSchema.parse(
  JSON.parse(await readFile(new URL('../data/source-data.json', import.meta.url), 'utf8'))
)

export const dataMetadata = sourceData.metadata
export const insurancePolicies: InsurancePolicy[] = sourceData.policies
export const diseases: DiseaseLookup[] = sourceData.diseases
export const hospitals: HospitalRecommendation[] = sourceData.hospitals
export const accommodations: Accommodation[] = sourceData.accommodations
export const transportHubs: Omit<SpatialResource, 'distanceMeters'>[] = sourceData.transportHubs
export const careResources: Omit<SpatialResource, 'distanceMeters'>[] = sourceData.careResources
export const amenities: Omit<SpatialResource, 'distanceMeters'>[] = sourceData.amenities
export const departments = [
  ...new Set(hospitals.flatMap((hospital) => hospital.departments))
].sort((first, second) => first.localeCompare(second, 'zh-CN'))
