import type {
  HospitalResponse,
  InsuranceOptions,
  PolicySearchResponse,
  ReimbursementInput,
  ReimbursementResult,
  SpatialNearbyResponse
} from '@medical-travel/shared'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '') ?? ''

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body: unknown = await response.json()

  if (!response.ok) {
    const message =
      typeof body === 'object' &&
      body !== null &&
      'message' in body &&
      typeof body.message === 'string'
        ? body.message
        : `请求失败（${response.status}）`
    throw new Error(message)
  }

  return body as T
}

export const insuranceApi = {
  getOptions: () => requestJson<InsuranceOptions>(`${apiBaseUrl}/api/options`),

  getHospitals: (department = '') => {
    const query = department
      ? `?department=${encodeURIComponent(department)}`
      : ''
    return requestJson<HospitalResponse>(`${apiBaseUrl}/api/hospitals${query}`)
  },

  getNearby: (hospitalId: string, radiusMeters: number, limit = 300) => {
    const query = new URLSearchParams({
      hospitalId,
      radiusMeters: String(radiusMeters),
      limit: String(limit)
    })
    return requestJson<SpatialNearbyResponse>(`${apiBaseUrl}/api/spatial/nearby?${query}`)
  },

  searchPolicies: (keyword: string) => {
    const query = new URLSearchParams({ keyword })
    return requestJson<PolicySearchResponse>(`${apiBaseUrl}/api/policies?${query}`)
  },

  calculate: (input: ReimbursementInput) =>
    requestJson<ReimbursementResult>(`${apiBaseUrl}/api/reimbursement/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input)
    })
}
