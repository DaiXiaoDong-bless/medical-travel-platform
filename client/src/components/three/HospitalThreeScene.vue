<script setup lang="ts">
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { HospitalRecommendation } from '@medical-travel/shared'
import { insuranceApi } from '../../services/insuranceApi'

type PlaceKind = 'hospital' | 'residence'

interface ScenePlace {
  id: string
  name: string
  kind: PlaceKind
  category: string
  price?: number
  priceUnit?: string
  location: [number, number]
  position: [number, number, number]
  distance: number
  color: string
}

const canvasHost = ref<HTMLDivElement | null>(null)
const availableHospitals = ref<HospitalRecommendation[]>([])
const selectedHospitalId = ref('')
const radiusMeters = ref(1000)
const scenePlaces = ref<ScenePlace[]>([])
const selectedPlaceId = ref('')
const sceneError = ref('')
const sceneReady = ref(false)
const sceneLoading = ref(false)
const modelName = ref('')
const modelError = ref('')
const modelLoading = ref(false)
const selectedHospital = computed(() =>
  availableHospitals.value.find((hospital) => hospital.id === selectedHospitalId.value) ?? null
)
const selectedPlace = computed(() =>
  scenePlaces.value.find((place) => place.id === selectedPlaceId.value) ?? null
)
const residences = computed(() => scenePlaces.value.filter((place) => place.kind === 'residence'))

let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let renderer: THREE.WebGLRenderer | null = null
let controls: OrbitControls | null = null
let resizeObserver: ResizeObserver | null = null
let animationFrame = 0
let routeLine: THREE.Line | null = null
let readonlyRaycaster: THREE.Raycaster | null = null
let interactiveMeshes: THREE.Object3D[] = []
let placeGroups: THREE.Group[] = []
let hospitalPrimitiveGroup: THREE.Group | null = null
let importedHospitalModel: THREE.Group | null = null

const placeColors = ['#70a58a', '#d3a65b', '#7695ae', '#9b83a8', '#8eaa78']

function toScenePosition(location: [number, number], origin: [number, number]): [number, number, number] {
  const metersPerDegree = 111_320
  const longitudeScale = Math.cos(origin[1] * Math.PI / 180)
  const x = (location[0] - origin[0]) * metersPerDegree * longitudeScale
  const z = -(location[1] - origin[1]) * metersPerDegree
  const sceneScale = 0.05
  return [x * sceneScale, 0, z * sceneScale]
}

async function loadScenePlaces(rebuildScene = true) {
  if (!selectedHospital.value) return
  sceneLoading.value = true
  sceneError.value = ''

  try {
    const response = await insuranceApi.getNearby(
      selectedHospital.value.id,
      radiusMeters.value,
      100
    )
    const origin = selectedHospital.value.location
    const nearbyPlaces: ScenePlace[] = response.data.accommodations
      .slice(0, 35)
      .map((item, index) => {
        const price = item.singleRoomDailyPrice ??
          item.homestayDailyPrice ??
          item.doubleRoomDailyPrice ??
          undefined
        return {
          id: item.id,
          name: item.name,
          kind: 'residence',
          category: item.category,
          price: price ?? undefined,
          priceUnit: '元/日',
          location: item.location,
          position: toScenePosition(item.location, origin),
          distance: Math.round(item.distanceMeters ?? 0),
          color: placeColors[index % placeColors.length]
        }
      })

    scenePlaces.value = [{
      id: selectedHospital.value.id,
      name: selectedHospital.value.name,
      kind: 'hospital',
      category: selectedHospital.value.level,
      location: origin,
      position: [0, 0, 0],
      distance: 0,
      color: '#b65e50'
    }, ...nearbyPlaces]
    selectedPlaceId.value = selectedHospital.value.id

    if (rebuildScene) {
      if (scene) {
        removePlaceGroups()
        createBuildings()
        showRoute(selectedPlace.value)
        resetCamera()
        if (importedHospitalModel) {
          importedHospitalModel.traverse((object) => {
            object.userData.placeId = selectedHospital.value?.id
          })
        }
      } else {
        createScene()
      }
    }
  } catch (error) {
    sceneError.value = error instanceof Error
      ? `周边数据加载失败：${error.message}`
      : '周边数据加载失败。'
    if (!scenePlaces.value.length) throw error
  } finally {
    sceneLoading.value = false
  }
}

function createMaterial(color: string, roughness = 0.78) {
  return new THREE.MeshStandardMaterial({ color, roughness })
}

function addBox(
  parent: THREE.Object3D,
  size: [number, number, number],
  position: [number, number, number],
  material: THREE.Material,
  placeId?: string
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.position.set(...position)
  mesh.castShadow = true
  mesh.receiveShadow = true

  if (placeId) {
    mesh.userData.placeId = placeId
    interactiveMeshes.push(mesh)
  }

  parent.add(mesh)
  return mesh
}

function addTree(x: number, z: number) {
  if (!scene) return

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.2, 1.2, 7),
    createMaterial('#8b7257')
  )
  trunk.position.set(x, 0.6, z)
  trunk.castShadow = true
  scene.add(trunk)

  const crown = new THREE.Mesh(
    new THREE.ConeGeometry(0.85, 2.2, 8),
    createMaterial('#68947a')
  )
  crown.position.set(x, 2.1, z)
  crown.castShadow = true
  scene.add(crown)
}

function createGroundAndStreets() {
  if (!scene) return

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    createMaterial('#e6eee8')
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  const roadMaterial = createMaterial('#c9d2cf')
  const roadAcross = new THREE.Mesh(new THREE.BoxGeometry(240, 0.08, 4), roadMaterial)
  roadAcross.position.set(0, 0.04, -42)
  roadAcross.receiveShadow = true
  scene.add(roadAcross)

  const roadSide = new THREE.Mesh(new THREE.BoxGeometry(4, 0.08, 240), roadMaterial)
  roadSide.position.set(42, 0.05, 0)
  roadSide.receiveShadow = true
  scene.add(roadSide)

  const centerLineMaterial = new THREE.MeshBasicMaterial({ color: '#f6f7f1' })
  for (let x = -108; x <= 108; x += 9) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.025, 0.12), centerLineMaterial)
    dash.position.set(x, 0.1, -42)
    scene.add(dash)
  }

  ;[
    [-52, -28], [-52, -10], [-52, 10],
    [53, -28], [53, -10], [53, 10],
    [-28, -52], [-10, -52], [10, -52], [28, -52],
    [-28, 53], [-10, 53], [10, 53], [28, 53]
  ].forEach(([x, z]) => addTree(x, z))
}

function createBuildings() {
  if (!scene) return

  for (const place of scenePlaces.value) {
    if (place.kind === 'hospital' && importedHospitalModel) continue
    const group = new THREE.Group()
    group.position.set(place.position[0], 0, place.position[2])

    const isHospital = place.kind === 'hospital'
    const width = isHospital ? 12 : 2.8
    const depth = isHospital ? 10 : 2.8
    const height = isHospital ? 10 : 2.8 + (place.id.charCodeAt(place.id.length - 1) % 3) * 0.45
    const bodyMaterial = createMaterial(place.color)

    addBox(
      group,
      [width, height, depth],
      [0, height / 2, 0],
      bodyMaterial,
      place.id
    )

    addBox(
      group,
      [width + 0.45, 0.45, depth + 0.45],
      [0, height + 0.22, 0],
      createMaterial(isHospital ? '#e5c27e' : '#f0eee3'),
      place.id
    )

    if (isHospital) {
      hospitalPrimitiveGroup = group
      const windows = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.8, 1.05, 0.08),
        createMaterial('#d8e6e2', 0.32),
        16
      )
      const transform = new THREE.Object3D()
      let index = 0
      for (let floor = 1; floor <= 4; floor += 1) {
        for (let column = -1; column <= 2; column += 1) {
          transform.position.set(column * 2.1, floor * 1.65, depth / 2 + 0.06)
          transform.updateMatrix()
          windows.setMatrixAt(index, transform.matrix)
          index += 1
        }
      }
      windows.castShadow = true
      group.add(windows)
    }

    scene.add(group)
    placeGroups.push(group)
  }
}

function removePlaceGroups() {
  if (!scene) return
  const removedMeshes = new Set<THREE.Object3D>()
  for (const group of placeGroups) {
    group.traverse((object) => removedMeshes.add(object))
    scene.remove(group)
    disposeObjectResources(group)
  }
  interactiveMeshes = interactiveMeshes.filter((object) => !removedMeshes.has(object))
  placeGroups = []
  hospitalPrimitiveGroup = null
}

function disposeObjectResources(root: THREE.Object3D) {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return

    object.geometry.dispose()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose()
      }
      material.dispose()
    }
  })
}

async function loadHospitalModel(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return

  const file = input.files?.[0]
  if (!file) return

  modelError.value = ''
  if (!file.name.toLowerCase().endsWith('.glb')) {
    modelError.value = '请选择单文件 GLB 模型；带外部贴图的 glTF 文件暂不支持。'
    input.value = ''
    return
  }
  if (file.size > 20 * 1024 * 1024) {
    modelError.value = '模型文件超过 20 MB，请先压缩网格或贴图后再导入。'
    input.value = ''
    return
  }

  modelLoading.value = true
  try {
    const hospitalId = selectedHospital.value?.id
    if (!hospitalId) throw new Error('请先加载医院数据')
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const loader = new GLTFLoader()
    const gltf = await loader.parseAsync(await file.arrayBuffer(), '')
    const model = gltf.scene
    model.updateMatrixWorld(true)

    const sourceBounds = new THREE.Box3().setFromObject(model)
    const sourceSize = sourceBounds.getSize(new THREE.Vector3())
    const largestDimension = Math.max(sourceSize.x, sourceSize.y, sourceSize.z)
    if (!Number.isFinite(largestDimension) || largestDimension <= 0) {
      throw new Error('模型没有有效的可见几何体')
    }

    model.scale.setScalar(11 / largestDimension)
    model.updateMatrixWorld(true)
    const fittedBounds = new THREE.Box3().setFromObject(model)
    const center = fittedBounds.getCenter(new THREE.Vector3())
    model.position.set(-center.x, -fittedBounds.min.y, -center.z)
    const modelMeshes: THREE.Object3D[] = []
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      object.castShadow = true
      object.receiveShadow = true
      object.userData.placeId = hospitalId
      modelMeshes.push(object)
    })

    if (!scene) throw new Error('3D 场景尚未初始化')
    if (importedHospitalModel) {
      scene.remove(importedHospitalModel)
      disposeObjectResources(importedHospitalModel)
    }
    if (hospitalPrimitiveGroup) {
      const removedMeshes = new Set<THREE.Object3D>()
      hospitalPrimitiveGroup.traverse((object) => removedMeshes.add(object))
      scene.remove(hospitalPrimitiveGroup)
      disposeObjectResources(hospitalPrimitiveGroup)
      interactiveMeshes = interactiveMeshes.filter((object) => !removedMeshes.has(object))
      placeGroups = placeGroups.filter((group) => group !== hospitalPrimitiveGroup)
      hospitalPrimitiveGroup = null
    }

    interactiveMeshes = interactiveMeshes.filter(
      (object) => object.userData.placeId !== hospitalId
    )
    interactiveMeshes.push(...modelMeshes)
    importedHospitalModel = model
    scene.add(model)
    modelName.value = file.name
  } catch (error) {
    modelError.value = error instanceof Error
      ? `模型加载失败：${error.message}`
      : '模型加载失败，请检查 GLB 文件。'
  } finally {
    modelLoading.value = false
    input.value = ''
  }
}

function createScene() {
  const host = canvasHost.value
  if (!host) return

  scene = new THREE.Scene()
  scene.background = new THREE.Color('#edf3ef')
  scene.fog = new THREE.Fog('#edf3ef', 115, 245)

  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400)
  camera.position.set(68, 58, 78)
  camera.lookAt(0, 0, 0)

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setSize(host.clientWidth, host.clientHeight, false)
  host.appendChild(renderer.domElement)

  scene.add(new THREE.HemisphereLight('#f7fbff', '#a8b7ac', 2.1))
  const sunlight = new THREE.DirectionalLight('#fff1d2', 2.3)
  sunlight.position.set(-18, 34, 20)
  sunlight.castShadow = true
  sunlight.shadow.mapSize.set(1024, 1024)
  scene.add(sunlight)

  createGroundAndStreets()
  createBuildings()

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 2, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.06
  controls.minDistance = 18
  controls.maxDistance = 210
  controls.maxPolarAngle = Math.PI / 2.04

  readonlyRaycaster = new THREE.Raycaster()
  resizeObserver = new ResizeObserver(resizeScene)
  resizeObserver.observe(host)
  renderer.domElement.addEventListener('pointerdown', handleCanvasClick)

  sceneReady.value = true
  animate()
}

function animate() {
  if (!scene || !camera || !renderer) return

  animationFrame = window.requestAnimationFrame(animate)
  if (document.visibilityState === 'hidden') return

  controls?.update()
  renderer.render(scene, camera)
}

function resizeScene() {
  const host = canvasHost.value
  if (!host || !camera || !renderer) return

  const width = host.clientWidth
  const height = host.clientHeight
  if (!width || !height) return

  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderer.setSize(width, height, false)
}

function handleCanvasClick(event: PointerEvent) {
  const canvas = renderer?.domElement
  if (!canvas || !camera || !readonlyRaycaster) return

  const bounds = canvas.getBoundingClientRect()
  const pointer = new THREE.Vector2(
    ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
    -((event.clientY - bounds.top) / bounds.height) * 2 + 1
  )

  readonlyRaycaster.setFromCamera(pointer, camera)
  const hit = readonlyRaycaster.intersectObjects(interactiveMeshes, false)[0]
  const placeId = hit?.object.userData.placeId
  if (typeof placeId === 'string') selectPlace(placeId)
}

function showRoute(place: ScenePlace | null) {
  if (!scene) return

  if (routeLine) {
    scene.remove(routeLine)
    routeLine.geometry.dispose()
    ;(routeLine.material as THREE.Material).dispose()
    routeLine = null
  }

  if (!place || place.kind !== 'residence') return

  const points = [
    new THREE.Vector3(0, 0.42, 0),
    new THREE.Vector3(place.position[0], 0.42, place.position[2])
  ]
  routeLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineDashedMaterial({
      color: '#1b7259',
      dashSize: 1.1,
      gapSize: 0.6,
      linewidth: 2
    })
  )
  routeLine.computeLineDistances()
  scene.add(routeLine)
}

function selectPlace(placeId: string) {
  selectedPlaceId.value = placeId
  const place = scenePlaces.value.find((item) => item.id === placeId) ?? null
  showRoute(place)
}

function resetCamera() {
  if (!camera || !controls) return
  camera.position.set(68, 58, 78)
  controls.target.set(0, 2, 0)
  controls.update()
}

async function initializeScene() {
  try {
    const response = await insuranceApi.getHospitals()
    availableHospitals.value = response.data
    selectedHospitalId.value = response.data[0]?.id ?? ''
    if (!selectedHospitalId.value) throw new Error('服务端没有可用医院')
    await loadScenePlaces(false)
    createScene()
  } catch (error) {
    sceneError.value = error instanceof Error
      ? `3D 数据加载失败：${error.message}`
      : '3D 数据加载失败。'
    disposeScene()
  }
}

function disposeScene() {
  if (renderer) {
    renderer.domElement.removeEventListener('pointerdown', handleCanvasClick)
  }
  resizeObserver?.disconnect()
  controls?.dispose()

  if (scene) disposeObjectResources(scene)

  renderer?.dispose()
  renderer?.domElement.remove()
  scene = null
  camera = null
  renderer = null
  controls = null
  routeLine = null
  hospitalPrimitiveGroup = null
  importedHospitalModel = null
  interactiveMeshes = []
  placeGroups = []
  scenePlaces.value = []
}

onMounted(() => { void initializeScene() })

onBeforeUnmount(() => {
  window.cancelAnimationFrame(animationFrame)
  disposeScene()
})
</script>

<template>
  <section class="three-demo">
    <header class="three-heading">
      <div>
        <p class="eyebrow">THREE.JS INTERACTIVE DEMO</p>
        <h1>医院周边 3D 导览</h1>
        <p>医院与住宿点位来自本地数据；拖动旋转、缩放并点击查看详情。</p>
      </div>
      <span class="demo-disclaimer">建筑与道路为3D示意，不是实测模型或路网</span>
    </header>

    <div class="three-data-controls surface">
      <label>
        选择医院
        <select v-model="selectedHospitalId" :disabled="sceneLoading" @change="loadScenePlaces()">
          <option v-for="hospital in availableHospitals" :key="hospital.id" :value="hospital.id">
            {{ hospital.name }}
          </option>
        </select>
      </label>
      <label>
        住宿搜索半径
        <select v-model.number="radiusMeters" :disabled="sceneLoading" @change="loadScenePlaces()">
          <option :value="500">500 米</option>
          <option :value="1000">1 公里</option>
          <option :value="1500">1.5 公里</option>
          <option :value="2000">2 公里</option>
        </select>
      </label>
      <span v-if="sceneLoading" role="status">正在加载空间数据…</span>
    </div>

    <div class="three-layout">
      <div class="three-viewport surface">
        <div v-if="!sceneReady && !sceneError" class="three-state" role="status">
          正在读取真实点位并初始化 WebGL 场景…
        </div>
        <div v-if="sceneError" class="three-state three-error" role="alert">
          {{ sceneError }}
        </div>
        <div ref="canvasHost" class="three-canvas-host"></div>
        <div class="three-controls-hint">
          <span>拖动旋转</span>
          <span>滚轮缩放</span>
          <span>点击建筑选择</span>
        </div>
        <button class="three-reset button button-quiet" type="button" @click="resetCamera">
          重置视角
        </button>
      </div>

      <aside class="three-sidebar">
        <section class="surface scene-object-panel">
          <div class="section-heading">
            <div>
              <p class="eyebrow">SCENE OBJECTS</p>
              <h2>场景对象</h2>
            </div>
            <span class="count-pill">{{ scenePlaces.length }}</span>
          </div>
          <p class="three-note">位置由经纬度转换为医院周边局部坐标；模型大小为示意比例。</p>
          <label class="glb-upload">
            <input
              type="file"
              accept=".glb,model/gltf-binary"
              :disabled="modelLoading"
              @change="loadHospitalModel"
            />
            <span>{{ modelLoading ? '正在解析模型…' : '导入 GLB 医院模型' }}</span>
          </label>
          <p v-if="modelName" class="model-loaded">当前医院模型：{{ modelName }}</p>
          <p v-if="modelError" class="inline-error model-error" role="alert">{{ modelError }}</p>
          <div class="scene-object-list">
            <button
              v-for="place in scenePlaces"
              :key="place.id"
              class="scene-object"
              :class="{ active: selectedPlaceId === place.id }"
              type="button"
              @click="selectPlace(place.id)"
            >
              <span class="scene-object-mark" :class="place.kind">
                {{ place.kind === 'hospital' ? '医' : '居' }}
              </span>
              <span class="scene-object-copy">
                <strong>{{ place.name }}</strong>
                <small>{{ place.kind === 'hospital' ? place.category : `${place.category} · 直线约 ${place.distance} 米` }}</small>
              </span>
              <span v-if="place.price" class="scene-object-price">{{ Math.round(place.price) }} {{ place.priceUnit }}</span>
            </button>
            <p v-if="!scenePlaces.length && !sceneError" class="empty-state">当前半径没有可显示的住宿点。</p>
          </div>
        </section>

        <section class="surface scene-detail-panel">
          <div class="section-heading">
            <div>
              <p class="eyebrow">OBJECT DETAILS</p>
              <h2>{{ selectedPlace ? selectedPlace.name : '选择一个场景对象' }}</h2>
            </div>
          </div>
          <template v-if="selectedPlace">
            <span class="detail-kind">
              {{ selectedPlace.kind === 'hospital' ? '就诊医院' : '周边住宿 POI' }}
            </span>
            <p class="scene-detail-description">
              {{ selectedPlace.kind === 'hospital'
                ? '医院点位来自导入数据；当前建筑几何体为程序生成的展示模型。'
                : '住宿名称、位置与价格来自导入数据；建筑几何体仅用于空间关系展示。' }}
            </p>
            <div v-if="selectedPlace.price" class="scene-detail-price">
              {{ Math.round(selectedPlace.price).toLocaleString() }} <small>{{ selectedPlace.priceUnit }}（源表估算）</small>
            </div>
            <div v-if="selectedPlace.kind === 'residence'" class="route-preview">
              <span>到所选医院的坐标直线距离</span>
              <strong>约 {{ selectedPlace.distance }} 米</strong>
              <small>场景中的虚线是直线示意，不是实际道路路线。</small>
            </div>
          </template>
          <p v-else class="empty-state">选中医院或房源后，详情会显示在这里。</p>
        </section>

        <section class="three-concepts surface">
          <p class="eyebrow">CORE CONCEPTS</p>
          <p><b>Scene</b> 场景 · <b>Camera</b> 相机 · <b>Renderer</b> 渲染器</p>
          <p><b>Mesh</b> = Geometry 几何体 + Material 材质</p>
        </section>
      </aside>
    </div>
  </section>
</template>
