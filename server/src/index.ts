import Fastify from 'fastify'
import cors from '@fastify/cors'
import fastifyStatic from '@fastify/static'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import {
  accommodations,
  amenities,
  careResources,
  dataMetadata,
  departments,
  diseases,
  hospitals,
  insurancePolicies,
  transportHubs
} from './data.js'
import { calculateReimbursement } from './services/reimbursement.js'

const app = Fastify({ logger: true })

if (process.env.NODE_ENV === 'production' && process.env.SERVE_CLIENT === 'true') {
  await app.register(fastifyStatic, {
    root: fileURLToPath(new URL('../../client/dist/', import.meta.url)),
    prefix: '/'
  })
} else {
  const allowedOrigins = process.env.CORS_ORIGIN
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  await app.register(cors, {
    origin: process.env.NODE_ENV === 'production'
      ? allowedOrigins ?? false
      : true
  })
}

const reimbursementSchema = z.object({
  region: z.string().min(1),
  insuranceType: z.string().min(1),
  medicalType: z.string().min(1),
  hospitalLevel: z.string().min(1),
  diseaseName: z.string().trim().max(100).optional(),
  totalCost: z.number().finite().positive()
})

const nearbyQuerySchema = z.object({
  hospitalId: z.string().trim().min(1).max(64),
  radiusMeters: z.coerce.number().int().min(100).max(5000).default(1000),
  limit: z.coerce.number().int().min(1).max(500).default(300)
})

const activePolicies = insurancePolicies.filter((policy) => {
  const today = new Date().toISOString().slice(0, 10)
  return policy.effectiveDate <= today && policy.expiryDate >= today
})

function distanceMeters(first: [number, number], second: [number, number]) {
  const toRadians = (degrees: number) => degrees * Math.PI / 180
  const latitudeDelta = toRadians(second[1] - first[1])
  const longitudeDelta = toRadians(second[0] - first[0])
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(first[1])) *
    Math.cos(toRadians(second[1])) *
    Math.sin(longitudeDelta / 2) ** 2
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
}

function nearestWithinRadius<T extends { location: [number, number] }>(
  features: T[],
  center: [number, number],
  radiusMeters: number
) {
  return features
    .map((feature) => ({ feature, distanceMeters: distanceMeters(center, feature.location) }))
    .filter((item) => item.distanceMeters <= radiusMeters)
    .sort((first, second) => first.distanceMeters - second.distanceMeters)
}

app.get('/health', async () => ({ status: 'ok' }))

app.get('/api/options', async () => ({
  regions: [...new Set(activePolicies.map((policy) => policy.regionName))],
  departments,
  diseases,
  insuranceTypes: [...new Set(activePolicies.map((policy) => policy.insuranceType))],
  medicalTypes: [...new Set(activePolicies.map((policy) => policy.medicalType))],
  hospitalLevels: [...new Set(activePolicies.map((policy) => policy.hospitalLevel))]
}))

app.get('/api/policies', async (request, reply) => {
  const parsedQuery = z.object({
    keyword: z.string().trim().max(100).default('')
  }).safeParse(request.query)

  if (!parsedQuery.success) {
    return reply.code(400).send({ message: '搜索关键词不合法' })
  }

  const keywords = parsedQuery.data.keyword.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const data = activePolicies.filter((policy) => {
    const searchableText = [
      policy.regionName,
      policy.insuranceType,
      policy.medicalType,
      policy.hospitalLevel,
      policy.notes
    ].join(' ').toLocaleLowerCase()

    return keywords.every((keyword) => searchableText.includes(keyword))
  })

  return { data }
})

app.get('/api/hospitals', async (request, reply) => {
  const parsedQuery = z.object({
    department: z.string().trim().max(100).optional()
  }).safeParse(request.query)
  if (!parsedQuery.success) {
    return reply.code(400).send({ message: '科室筛选条件不合法' })
  }

  const department = parsedQuery.data.department
  const normalizedDepartment = department?.replace(/\s/g, '').toLocaleLowerCase()
  return {
    data: department
      ? hospitals.filter((hospital) => hospital.departments.some((item) => {
          const specialty = item.replace(/\s/g, '').toLocaleLowerCase()
          return specialty.includes(normalizedDepartment!) || normalizedDepartment!.includes(specialty)
        }))
      : hospitals
  }
})

app.get('/api/spatial/nearby', async (request, reply) => {
  const parsedQuery = nearbyQuerySchema.safeParse(request.query)
  if (!parsedQuery.success) {
    return reply.code(400).send({ message: '周边空间查询参数不合法' })
  }

  const { hospitalId, radiusMeters, limit } = parsedQuery.data
  const hospital = hospitals.find((item) => item.id === hospitalId)
  if (!hospital) {
    return reply.code(404).send({ message: '未找到对应医院' })
  }

  const nearbyAccommodations = accommodations
    .filter((item) => item.hospitalId === hospitalId)
    .map((item) => ({
      feature: item,
      distanceMeters: distanceMeters(hospital.location, item.location)
    }))
    .filter((item) => item.distanceMeters <= radiusMeters)
    .sort((first, second) => first.distanceMeters - second.distanceMeters)

  const nearbyAmenities = nearestWithinRadius(amenities, hospital.location, radiusMeters)
  const nearbyTransport = nearestWithinRadius(transportHubs, hospital.location, radiusMeters)
  const nearbyCare = nearestWithinRadius(careResources, hospital.location, radiusMeters)

  return {
    hospital,
    radiusMeters,
    notices: {
      coordinateNote: dataMetadata.coordinateNote,
      priceSourceNote: dataMetadata.priceSourceNote
    },
    data: {
      accommodations: nearbyAccommodations.slice(0, limit).map(({ feature, distanceMeters }) => ({
        ...feature,
        distanceMeters
      })),
      amenities: nearbyAmenities.slice(0, limit).map(({ feature, distanceMeters }) => ({
        ...feature,
        distanceMeters
      })),
      transportHubs: nearbyTransport.slice(0, limit).map(({ feature, distanceMeters }) => ({
        ...feature,
        distanceMeters
      })),
      careResources: nearbyCare.slice(0, limit).map(({ feature, distanceMeters }) => ({
        ...feature,
        distanceMeters
      }))
    },
    counts: {
      accommodations: nearbyAccommodations.length,
      amenities: nearbyAmenities.length,
      transportHubs: nearbyTransport.length,
      careResources: nearbyCare.length
    }
  }
})

app.post('/api/reimbursement/calculate', async (request, reply) => {
  const parsed = reimbursementSchema.safeParse(request.body)
  if (!parsed.success) {
    return reply.code(400).send({
      message: '请求参数不合法',
      issues: parsed.error.flatten()
    })
  }

  const input = parsed.data
  const policy = activePolicies.find((item) =>
    item.regionName === input.region &&
    item.insuranceType === input.insuranceType &&
    item.medicalType === input.medicalType &&
    item.hospitalLevel === input.hospitalLevel
  )

  if (!policy) {
    return reply.code(404).send({ message: '当前数据中没有匹配的有效医保政策' })
  }

  const matchedDisease = diseases.find((item) =>
    item.name === input.diseaseName || item.id === input.diseaseName
  )
  return calculateReimbursement(
    input,
    policy,
    matchedDisease?.canCrossProvince ?? null
  )
})

app.setNotFoundHandler((request, reply) => {
  const acceptsHtml = request.headers.accept?.includes('text/html')
  if (
    process.env.NODE_ENV === 'production' &&
    request.method === 'GET' &&
    acceptsHtml &&
    !request.url.startsWith('/api/') &&
    request.url !== '/health'
  ) {
    return reply.type('text/html').sendFile('index.html')
  }

  return reply.code(404).send({ message: 'Not Found' })
})

app.setErrorHandler((error, _request, reply) => {
  app.log.error(error)
  return reply.code(500).send({ message: '服务器内部错误' })
})

const port = Number(process.env.PORT ?? 3000)
await app.listen({ port, host: '0.0.0.0' })
