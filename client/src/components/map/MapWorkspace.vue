<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type {
  Accommodation,
  HospitalRecommendation,
  SpatialNearbyResponse,
  SpatialResource
} from '@medical-travel/shared'
import { insuranceApi } from '../../services/insuranceApi'

type SpatialKind = 'hospital' | 'accommodation' | 'amenity' | 'transport' | 'care'

interface MapPoint {
  id: string
  kind: SpatialKind
  name: string
  category: string
  location: [number, number]
  distanceMeters?: number
  address?: string
  district?: string
  accommodation?: Accommodation
}

const facilityDimensions = [
  { key: 'restaurants', label: '餐饮', weight: 0.15, reference: 250 },
  { key: 'pharmacies', label: '药店', weight: 0.15, reference: 15 },
  { key: 'convenienceStores', label: '便利店', weight: 0.1, reference: 150 },
  { key: 'busStops', label: '公交站', weight: 0.15, reference: 40 },
  { key: 'metroStations', label: '地铁站', weight: 0.3, reference: 6 },
  { key: 'parks', label: '公园', weight: 0.15, reference: 5 }
] as const

const hospitals = ref<HospitalRecommendation[]>([])
const selectedHospitalId = ref('')
const radiusMeters = ref(1000)
const nearby = ref<SpatialNearbyResponse | null>(null)
const selectedPointId = ref('')
const loading = ref(false)
const errorMessage = ref('')
const visibleLayers = ref({
  accommodation: true,
  amenity: true,
  transport: true,
  care: true
})

const selectedHospital = computed(() =>
  hospitals.value.find((hospital) => hospital.id === selectedHospitalId.value) ?? null
)

const counts = computed(() => nearby.value?.counts ?? {
  accommodations: 0,
  amenities: 0,
  transportHubs: 0,
  careResources: 0
})

const mapPoints = computed<MapPoint[]>(() => {
  if (!selectedHospital.value) return []

  const points: MapPoint[] = [{
    id: selectedHospital.value.id,
    kind: 'hospital',
    name: selectedHospital.value.name,
    category: selectedHospital.value.level,
    location: selectedHospital.value.location,
    address: selectedHospital.value.locationNote
  }]

  if (visibleLayers.value.accommodation) {
    points.push(...(nearby.value?.data.accommodations ?? []).map((item) => ({
      id: item.id,
      kind: 'accommodation' as const,
      name: item.name,
      category: item.category,
      location: item.location,
      distanceMeters: item.distanceMeters ?? undefined,
      address: item.address,
      district: item.district,
      accommodation: item
    })))
  }
  if (visibleLayers.value.amenity) {
    points.push(...(nearby.value?.data.amenities ?? []).map((item) => mapResource(item, 'amenity')))
  }
  if (visibleLayers.value.transport) {
    points.push(...(nearby.value?.data.transportHubs ?? []).map((item) => mapResource(item, 'transport')))
  }
  if (visibleLayers.value.care) {
    points.push(...(nearby.value?.data.careResources ?? []).map((item) => mapResource(item, 'care')))
  }
  return points
})

const projectedPoints = computed(() => {
  const center = selectedHospital.value?.location
  if (!center) return []
  const latitudeScale = Math.cos(center[1] * Math.PI / 180)
  return mapPoints.value.map((point) => ({
    point,
    x: (point.location[0] - center[0]) * 111_320 * latitudeScale,
    y: (point.location[1] - center[1]) * 111_320
  }))
})

const bounds = computed(() => {
  if (!projectedPoints.value.length) return null
  const xs = projectedPoints.value.map((item) => item.x)
  const ys = projectedPoints.value.map((item) => item.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  return {
    minX,
    maxX,
    minY,
    maxY,
    spanX: Math.max(maxX - minX, 100),
    spanY: Math.max(maxY - minY, 100)
  }
})

const selectedPoint = computed(() =>
  mapPoints.value.find((point) => point.id === selectedPointId.value) ??
  mapPoints.value.find((point) => point.kind === 'hospital') ??
  null
)

const selectedAccommodation = computed(() => selectedPoint.value?.accommodation ?? null)

const nearbyPrices = computed(() =>
  (nearby.value?.data.accommodations ?? [])
    .map(dailyPrice)
    .filter((price): price is number => price !== null)
)

const dailyPriceSummary = computed(() => {
  if (!nearbyPrices.value.length) return null
  return {
    minimum: Math.min(...nearbyPrices.value),
    maximum: Math.max(...nearbyPrices.value),
    average: nearbyPrices.value.reduce((sum, price) => sum + price, 0) / nearbyPrices.value.length,
    count: nearbyPrices.value.length
  }
})

const priceHistogram = computed(() => {
  const prices = nearbyPrices.value
  if (!prices.length) return []

  const minimum = Math.min(...prices)
  const maximum = Math.max(...prices)
  if (minimum === maximum) {
    return [{ label: `${Math.round(minimum)}`, count: prices.length }]
  }

  const binCount = 5
  const interval = (maximum - minimum) / binCount
  const bins = Array.from({ length: binCount }, (_, index) => {
    const start = minimum + interval * index
    const end = index === binCount - 1 ? maximum : minimum + interval * (index + 1)
    return {
      label: `${Math.round(start)}–${Math.round(end)}`,
      count: 0
    }
  })

  for (const price of prices) {
    const index = Math.min(binCount - 1, Math.floor((price - minimum) / interval))
    bins[index].count += 1
  }
  return bins
})

const maxPriceBinCount = computed(() =>
  Math.max(1, ...priceHistogram.value.map((bin) => bin.count))
)

const scoredAccommodations = computed(() =>
  (nearby.value?.data.accommodations ?? [])
    .map((item) => ({ item, score: convenienceScore(item) }))
    .filter((entry): entry is { item: Accommodation; score: number } => entry.score !== null)
)

const convenienceSummary = computed(() => {
  const scored = scoredAccommodations.value
  const scores = scored.map((entry) => entry.score)
  const dimensions = facilityDimensions.map((dimension) => ({
    ...dimension,
    total: scored.reduce((sum, entry) => sum + entry.item.amenities[dimension.key], 0)
  }))

  if (!scores.length) {
    return {
      count: 0,
      average: null,
      minimum: null,
      maximum: null,
      highCount: 0,
      highThreshold: null,
      dimensions
    }
  }

  const sortedScores = [...scores].sort((first, second) => second - first)
  const highThreshold = sortedScores[Math.floor(scores.length * 0.25)] ?? sortedScores[0]
  return {
    count: scores.length,
    average: scores.reduce((sum, score) => sum + score, 0) / scores.length,
    minimum: Math.min(...scores),
    maximum: Math.max(...scores),
    highCount: scores.filter((score) => score >= highThreshold).length,
    highThreshold,
    dimensions
  }
})

const selectedConvenienceScore = computed(() =>
  selectedAccommodation.value ? convenienceScore(selectedAccommodation.value) : null
)

const radarVertices = computed(() => {
  const accommodation = selectedAccommodation.value
  if (!accommodation || selectedConvenienceScore.value === null) return []

  const compressedValues = facilityDimensions.map((dimension) =>
    compressFacility(accommodation.amenities[dimension.key], dimension.reference)
  )
  const maxValue = Math.max(...compressedValues, 0)
  const centerX = 130
  const centerY = 108
  const radius = 62

  return facilityDimensions.map((dimension, index) => {
    const angle = (index * Math.PI * 2) / facilityDimensions.length - Math.PI / 2
    const relativeValue = maxValue > 0 ? compressedValues[index] / maxValue : 0
    const labelRadius = radius + 24
    return {
      ...dimension,
      value: accommodation.amenities[dimension.key],
      x: centerX + radius * relativeValue * Math.cos(angle),
      y: centerY + radius * relativeValue * Math.sin(angle),
      axisX: centerX + radius * Math.cos(angle),
      axisY: centerY + radius * Math.sin(angle),
      labelX: centerX + labelRadius * Math.cos(angle),
      labelY: centerY + labelRadius * Math.sin(angle) + 3
    }
  })
})

const radarPoints = computed(() =>
  radarVertices.value.map((vertex) => `${vertex.x},${vertex.y}`).join(' ')
)

const nearbySampleNote = computed(() => {
  const returned = nearby.value?.data.accommodations.length ?? 0
  const total = counts.value.accommodations
  return total > returned
    ? `以下统计基于最近返回的 ${returned} 家，半径内共 ${total} 家。`
    : `统计范围内共 ${returned} 家住宿。`
})

function dailyPrice(item: Accommodation) {
  const price = item.singleRoomDailyPrice ?? item.homestayDailyPrice ?? item.doubleRoomDailyPrice
  return typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null
}

function compressFacility(count: number, reference: number) {
  return Math.log1p(Math.max(0, count)) / Math.log1p(reference)
}

function convenienceScore(item: Accommodation) {
  const values = facilityDimensions.map((dimension) => item.amenities[dimension.key])
  if (values.some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
    return null
  }

  const weightedScore = facilityDimensions.reduce((total, dimension) =>
    total + dimension.weight * compressFacility(item.amenities[dimension.key], dimension.reference), 0)
  return Math.round(Math.min(1, Math.max(0, weightedScore)) * 100)
}

function convenienceLevel(score: number) {
  if (score >= 75) return '极佳'
  if (score >= 55) return '良好'
  if (score >= 35) return '一般'
  return '偏低'
}

function convenienceTone(score: number) {
  if (score >= 75) return 'excellent'
  if (score >= 55) return 'good'
  if (score >= 35) return 'fair'
  return 'low'
}

function mapResource(resource: SpatialResource, kind: Exclude<SpatialKind, 'hospital' | 'accommodation'>): MapPoint {
  return {
    id: `${kind}-${resource.id}`,
    kind,
    name: resource.name,
    category: resource.category,
    location: resource.location,
    distanceMeters: resource.distanceMeters,
    address: resource.address,
    district: resource.district
  }
}

function pointX(point: MapPoint) {
  if (!bounds.value || !selectedHospital.value) return 500
  const x = (point.location[0] - selectedHospital.value.location[0]) *
    111_320 * Math.cos(selectedHospital.value.location[1] * Math.PI / 180)
  return 45 + ((x - bounds.value.minX) / bounds.value.spanX) * 910
}

function pointY(point: MapPoint) {
  if (!bounds.value || !selectedHospital.value) return 300
  const y = (point.location[1] - selectedHospital.value.location[1]) * 111_320
  return 45 + ((bounds.value.maxY - y) / bounds.value.spanY) * 510
}

function formatDistance(distance: number | undefined) {
  if (distance === undefined) return '距离待计算'
  return distance < 1000 ? `${Math.round(distance)} 米` : `${(distance / 1000).toFixed(1)} 公里`
}

function resourceLabel(kind: SpatialKind) {
  return {
    hospital: '医院',
    accommodation: '住宿',
    amenity: '便利店',
    transport: '交通枢纽',
    care: '陪护资源'
  }[kind]
}

function markerClass(kind: SpatialKind) {
  return `map-${kind}`
}

function priceLabel(item: Accommodation) {
  const price = item.singleRoomDailyPrice ?? item.homestayDailyPrice ?? item.doubleRoomDailyPrice
  return price === null ? '暂无估价' : `${Math.round(price).toLocaleString()} 元/日`
}

async function loadNearby() {
  if (!selectedHospitalId.value) return
  loading.value = true
  errorMessage.value = ''
  selectedPointId.value = ''
  try {
    nearby.value = await insuranceApi.getNearby(selectedHospitalId.value, radiusMeters.value, 200)
  } catch (error) {
    nearby.value = null
    errorMessage.value = error instanceof Error ? error.message : '周边数据加载失败'
  } finally {
    loading.value = false
  }
}

async function loadHospitals() {
  loading.value = true
  errorMessage.value = ''
  try {
    const response = await insuranceApi.getHospitals()
    hospitals.value = response.data
    selectedHospitalId.value = hospitals.value[0]?.id ?? ''
    await loadNearby()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '医院数据加载失败'
    loading.value = false
  }
}

onMounted(loadHospitals)
</script>

<template>
  <section class="map-workspace">
    <div class="map-heading">
      <div>
        <p class="eyebrow">SPATIAL EXPLORER</p>
        <h1>医院与周边真实数据</h1>
        <p>从 Fastify 接口查询医院、住宿、交通枢纽、便利店和陪护资源。</p>
      </div>
      <div class="map-counts">
        <span><b>{{ hospitals.length }}</b> 家医院</span>
        <span><b>{{ counts.accommodations }}</b> 条周边住宿</span>
      </div>
    </div>

    <div class="map-import map-query-controls surface">
      <label class="map-filter-control">
        <span>选择医院</span>
        <select v-model="selectedHospitalId" :disabled="loading" @change="loadNearby">
          <option v-for="hospital in hospitals" :key="hospital.id" :value="hospital.id">
            {{ hospital.name }}
          </option>
        </select>
      </label>
      <label class="map-filter-control">
        <span>周边范围</span>
        <select v-model.number="radiusMeters" :disabled="loading" @change="loadNearby">
          <option :value="500">500 米</option>
          <option :value="1000">1 公里</option>
          <option :value="1500">1.5 公里</option>
          <option :value="2000">2 公里</option>
          <option :value="3000">3 公里</option>
        </select>
      </label>
      <fieldset class="map-layer-options">
        <legend>地图图层</legend>
        <label><input v-model="visibleLayers.accommodation" type="checkbox" />住宿</label>
        <label><input v-model="visibleLayers.amenity" type="checkbox" />便利店</label>
        <label><input v-model="visibleLayers.transport" type="checkbox" />交通</label>
        <label><input v-model="visibleLayers.care" type="checkbox" />陪护</label>
      </fieldset>
      <p v-if="errorMessage" class="inline-error import-error" role="alert">{{ errorMessage }}</p>
    </div>

    <div class="map-dashboards">
      <section class="surface dashboard-panel">
        <div class="side-heading">
          <div><p class="eyebrow">PRICE DISTRIBUTION</p><h2>周边住宿价格分布</h2></div>
          <span class="count-pill">{{ dailyPriceSummary?.count ?? 0 }} 条价格</span>
        </div>
        <p class="dashboard-caption">{{ nearbySampleNote }} 价格为每日估算价。</p>
        <div v-if="priceHistogram.length" class="price-histogram" role="img" aria-label="周边住宿每日估价分布">
          <div v-for="(bin, index) in priceHistogram" :key="`${index}-${bin.label}`" class="price-bin">
            <span class="price-bin-count">{{ bin.count }}</span>
            <div class="price-bin-track">
              <span
                class="price-bin-fill"
                :style="{ height: `${bin.count ? Math.max(4, (bin.count / maxPriceBinCount) * 100) : 0}%` }"
              ></span>
            </div>
            <span class="price-bin-label">{{ bin.label }}</span>
          </div>
        </div>
        <p v-else class="empty-state">当前范围没有有效的住宿日估价。</p>
        <div v-if="dailyPriceSummary" class="price-stat-row">
          <span>范围 <b>{{ Math.round(dailyPriceSummary.minimum) }}–{{ Math.round(dailyPriceSummary.maximum) }} 元/日</b></span>
          <span>均价 <b>{{ Math.round(dailyPriceSummary.average) }} 元/日</b></span>
        </div>
      </section>

      <section class="surface dashboard-panel">
        <div class="side-heading">
          <div><p class="eyebrow">CONVENIENCE INDEX</p><h2>周边房源便利指数</h2></div>
          <span class="count-pill">{{ convenienceSummary.count }}/{{ nearby?.data.accommodations.length ?? 0 }}</span>
        </div>
        <p class="dashboard-caption">{{ nearbySampleNote }}</p>
        <template v-if="convenienceSummary.count">
          <div class="convenience-kpis">
            <div><span>平均指数</span><strong>{{ convenienceSummary.average?.toFixed(1) }}</strong></div>
            <div><span>最高 / 最低</span><strong>{{ convenienceSummary.maximum }} / {{ convenienceSummary.minimum }}</strong></div>
            <div><span>平均等级</span><strong>{{ convenienceSummary.average === null ? '—' : convenienceLevel(convenienceSummary.average) }}</strong></div>
            <div><span>高便利房源</span><strong>{{ convenienceSummary.highCount }} 家</strong></div>
          </div>
          <div class="facility-summary">
            <div v-for="dimension in convenienceSummary.dimensions" :key="dimension.key" class="facility-summary-row">
              <span>{{ dimension.label }}</span>
              <div><i :style="{ width: `${Math.min(100, (dimension.total / convenienceSummary.count / dimension.reference) * 100)}%` }"></i></div>
              <b>{{ dimension.total }}</b>
            </div>
          </div>
          <p class="dashboard-caption">高便利阈值为样本上四分位分数 {{ convenienceSummary.highThreshold }} 分。</p>
        </template>
        <p v-else class="data-unavailable">
          当前源数据缺少完整有效的六维计数（餐饮、药店、便利店、公交站、地铁站、公园），暂不计算指数；缺失值不会按 0 处理。
        </p>
        <p class="weight-note">权重：地铁 30% · 餐饮、药店、公交、公园各 15% · 便利店 10%</p>
      </section>
    </div>

    <div class="map-layout">
      <section class="map-canvas surface" aria-label="医院周边真实数据空间分布图">
        <div class="map-toolbar">
          <div class="map-legend">
            <span><i class="legend-dot hospital-dot"></i>医院</span>
            <span><i class="legend-dot house-dot"></i>住宿</span>
            <span><i class="legend-dot amenity-dot"></i>便利店</span>
            <span><i class="legend-dot transport-dot"></i>交通</span>
            <span><i class="legend-dot care-dot"></i>陪护</span>
          </div>
          <span v-if="selectedHospital" class="map-bounds">{{ selectedHospital.name }} · {{ radiusMeters }} 米</span>
        </div>

        <div v-if="loading && !nearby" class="map-empty" role="status">正在从服务端读取空间数据…</div>
        <div v-else-if="!selectedHospital" class="map-empty">
          <span class="map-empty-icon" aria-hidden="true">⌖</span>
          <h2>没有可显示的医院数据</h2>
        </div>
        <svg v-else class="spatial-svg" viewBox="0 0 1000 600" role="img" aria-label="医院周边空间点位图">
          <defs>
            <pattern id="map-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e6edf0" stroke-width="1" />
            </pattern>
          </defs>
          <rect width="1000" height="600" fill="#f3f7f5" />
          <rect width="1000" height="600" fill="url(#map-grid)" />
          <line
            v-if="selectedPoint?.kind === 'accommodation' && selectedHospital"
            :x1="pointX(selectedPoint)"
            :y1="pointY(selectedPoint)"
            :x2="pointX(mapPoints[0])"
            :y2="pointY(mapPoints[0])"
            class="route-line"
          />
          <g
            v-for="point in mapPoints"
            :key="`${point.kind}-${point.id}`"
            class="map-feature"
            :class="[markerClass(point.kind), { selected: selectedPoint?.id === point.id }]"
            role="button"
            tabindex="0"
            :aria-label="`${resourceLabel(point.kind)}：${point.name}`"
            @click="selectedPointId = point.id"
            @keydown.enter="selectedPointId = point.id"
          >
            <circle
              :cx="pointX(point)"
              :cy="pointY(point)"
              :r="point.kind === 'hospital' ? 13 : point.kind === 'accommodation' ? 7 : 5"
            />
            <text v-if="point.kind === 'hospital' || selectedPoint?.id === point.id" :x="pointX(point)" :y="pointY(point) + 22">
              {{ point.name }}
            </text>
          </g>
        </svg>
        <div v-if="selectedHospital" class="map-caption">本地图点位示意 · 距离为经纬度直线估算 · 非道路导航</div>
      </section>

      <aside class="map-side">
        <section class="surface nearby-panel">
          <div class="side-heading">
            <div><p class="eyebrow">NEARBY STAYS</p><h2>医院周边住宿</h2></div>
            <span class="count-pill">{{ counts.accommodations }}</span>
          </div>
          <p v-if="selectedHospital" class="selected-hospital">
            当前医院：<strong>{{ selectedHospital.name }}</strong>
          </p>
          <div v-if="dailyPriceSummary" class="price-summary">
            <span>单人间日估价 <b>{{ Math.round(dailyPriceSummary.minimum) }}–{{ Math.round(dailyPriceSummary.maximum) }} 元</b></span>
          </div>
          <div v-if="nearby?.data.accommodations.length" class="nearby-list">
            <button
              v-for="item in nearby.data.accommodations"
              :key="item.id"
              class="nearby-item"
              :class="{ active: selectedPoint?.id === item.id }"
              type="button"
              @click="selectedPointId = item.id"
            >
              <span class="nearby-item-icon">宿</span>
              <span class="nearby-item-copy">
                <strong>{{ item.name }}</strong>
                <small>{{ item.category }} · {{ formatDistance(item.distanceMeters ?? undefined) }}</small>
              </span>
              <b class="nearby-price">{{ priceLabel(item) }}</b>
            </button>
          </div>
          <p v-else class="empty-state">{{ loading ? '正在查询周边住宿…' : '此范围内没有匹配住宿。' }}</p>
          <p v-if="counts.accommodations > nearby?.data.accommodations.length" class="helper-text">
            地图和列表显示最近 {{ nearby?.data.accommodations.length }} 条，共 {{ counts.accommodations }} 条。
          </p>
        </section>

        <section class="surface nearby-panel">
          <div class="side-heading">
            <div><p class="eyebrow">LOCAL SERVICES</p><h2>交通、便利与陪护</h2></div>
          </div>
          <p class="resource-counts">
            便利店 {{ counts.amenities }} · 交通枢纽 {{ counts.transportHubs }} · 陪护资源 {{ counts.careResources }}
          </p>
          <div class="nearby-list resource-list">
            <button
              v-for="point in mapPoints.filter((item) => item.kind !== 'hospital' && item.kind !== 'accommodation').slice(0, 60)"
              :key="`${point.kind}-${point.id}`"
              class="nearby-item"
              :class="{ active: selectedPoint?.id === point.id }"
              type="button"
              @click="selectedPointId = point.id"
            >
              <span class="nearby-item-icon" :class="`resource-icon-${point.kind}`">{{ resourceLabel(point.kind).slice(0, 1) }}</span>
              <span class="nearby-item-copy">
                <strong>{{ point.name }}</strong>
                <small>{{ point.category }} · {{ formatDistance(point.distanceMeters) }}</small>
              </span>
            </button>
            <p v-if="!mapPoints.some((item) => item.kind !== 'hospital' && item.kind !== 'accommodation')" class="empty-state">
              当前半径内没有已导入的服务设施。
            </p>
          </div>
        </section>

        <section v-if="selectedPoint" class="surface house-detail">
          <div class="side-heading">
            <div><p class="eyebrow">{{ resourceLabel(selectedPoint.kind) }}</p><h2>{{ selectedPoint.name }}</h2></div>
          </div>
          <p class="detail-type">{{ selectedPoint.category }}{{ selectedPoint.district ? ` · ${selectedPoint.district}` : '' }}</p>
          <p v-if="selectedPoint.accommodation" class="detail-price">
            {{ priceLabel(selectedPoint.accommodation) }}
            <small>源表每日估算价</small>
          </p>
          <div v-if="selectedPoint.kind !== 'hospital'" class="route-estimate">
            <span>到所选医院的直线距离</span>
            <strong>{{ formatDistance(selectedPoint.distanceMeters) }}</strong>
            <small>没有道路网络数据，不表示实际步行或驾车距离。</small>
          </div>
          <p v-if="selectedPoint.accommodation?.priceConfidence" class="helper-text">
            价格说明：{{ selectedPoint.accommodation.priceConfidence }}
          </p>
          <section v-if="selectedAccommodation" class="detail-convenience">
            <div class="detail-convenience-heading">
              <strong>房源便利指数</strong>
              <span
                v-if="selectedConvenienceScore !== null"
                class="score-pill"
                :class="`score-${convenienceTone(selectedConvenienceScore)}`"
              >
                {{ selectedConvenienceScore }} 分 · {{ convenienceLevel(selectedConvenienceScore) }}
              </span>
            </div>
            <template v-if="selectedConvenienceScore !== null">
              <svg class="radar-chart" viewBox="0 0 260 220" role="img" :aria-label="`${selectedAccommodation.name}六维便利设施雷达图`">
                <circle v-for="level in 5" :key="level" cx="130" cy="108" :r="62 * level / 5" class="radar-grid"></circle>
                <line
                  v-for="vertex in radarVertices"
                  :key="`axis-${vertex.key}`"
                  x1="130"
                  y1="108"
                  :x2="vertex.axisX"
                  :y2="vertex.axisY"
                  class="radar-axis"
                ></line>
                <polygon :points="radarPoints" class="radar-area"></polygon>
                <circle v-for="vertex in radarVertices" :key="`point-${vertex.key}`" :cx="vertex.x" :cy="vertex.y" r="3" class="radar-point"></circle>
                <text
                  v-for="vertex in radarVertices"
                  :key="`label-${vertex.key}`"
                  :x="vertex.labelX"
                  :y="vertex.labelY"
                  class="radar-label"
                >{{ vertex.label }}</text>
              </svg>
              <div class="radar-legend">
                <span v-for="vertex in radarVertices" :key="`legend-${vertex.key}`">
                  {{ vertex.label }} {{ vertex.value }} · {{ Math.round(vertex.weight * 100) }}%
                </span>
              </div>
            </template>
            <p v-else class="data-unavailable">
              当前房源没有完整有效的六维设施数据，暂不展示雷达图或评分。
            </p>
          </section>
          <p v-if="selectedPoint.address" class="resource-address">{{ selectedPoint.address }}</p>
        </section>
      </aside>
    </div>

    <p v-if="nearby?.notices" class="data-notice">
      {{ nearby.notices.priceSourceNote }} {{ nearby.notices.coordinateNote }}
      联系电话与图片链接未对外返回。便民设施源文件字段尚未通过核验，当前暂不显示。
    </p>
  </section>
</template>
