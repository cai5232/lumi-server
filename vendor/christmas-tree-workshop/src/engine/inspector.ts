import * as THREE from 'three'
import { OrbitController } from './orbit-controller.ts'
import { setupStudioEnvironment } from './atmosphere.ts'
import { exportObjectToGlb, triggerGlbDownload } from '../models/glb-loader.ts'

export class GiftInspectorViewer {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly orbit: OrbitController
  private readonly modelAnchor: THREE.Group
  private readonly disposeEnv: () => void

  private activeModel: THREE.Object3D | null = null
  private currentSlug = 'gift'
  private autoSpin = true
  private active = false
  private rafId = 0
  private lastTime = 0
  private readonly reducedMotion: boolean

  constructor(container: HTMLElement) {
    this.container = container
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.15
    this.renderer.domElement.className = 'inspector-canvas'
    this.container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.disposeEnv = setupStudioEnvironment(this.renderer, this.scene)

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.08, 40)

    const hemi = new THREE.HemisphereLight(0xf2f6ff, 0x3b4d52, 1.15)
    const key = new THREE.DirectionalLight(0xffe8c8, 1.95)
    key.position.set(3.2, 4.6, 4.2)
    const fill = new THREE.DirectionalLight(0xa3d4f0, 0.95)
    fill.position.set(-3.5, 2.2, -3.2)
    const rim = new THREE.DirectionalLight(0xffcf88, 0.65)
    rim.position.set(0, -2.5, -3)
    this.scene.add(hemi, key, fill, rim)

    // Subtle studio turntable pedestal
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.04, 0.06, 48),
      new THREE.MeshStandardMaterial({ color: '#1b313d', roughness: 0.45, metalness: 0.35 }),
    )
    pedestal.position.set(0, -0.035, 0)
    const brassRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.96, 0.015, 10, 64),
      new THREE.MeshStandardMaterial({ color: '#e3be6d', roughness: 0.32, metalness: 0.72 }),
    )
    brassRing.rotation.x = Math.PI / 2
    brassRing.position.set(0, -0.004, 0)
    this.scene.add(pedestal, brassRing)

    this.modelAnchor = new THREE.Group()
    this.scene.add(this.modelAnchor)

    this.orbit = new OrbitController({
      element: this.renderer.domElement,
      initialAzimuth: 0.35,
      initialElevation: 0.24,
      initialZoom: 1,
      minElevation: -0.45,
      maxElevation: 1.15,
      minZoom: 0.48,
      maxZoom: 2.35,
      rotateSpeed: 0.0095,
      onInteract: () => {
        // Keep autoSpin off once the user manually inspects from a chosen angle
      },
    })

    window.addEventListener('resize', this.resize)
  }

  show(model: THREE.Object3D | null, slug: string): void {
    this.clearModel()
    this.currentSlug = slug || 'gift'
    if (model) {
      this.activeModel = model.clone(true)
      // Center vertically around studio focus height while resting cleanly on pedestal
      this.modelAnchor.add(this.activeModel)
    }
    this.orbit.reset()
    this.autoSpin = !this.reducedMotion
    this.active = true
    this.resize()
    this.lastTime = performance.now()
    cancelAnimationFrame(this.rafId)
    this.rafId = requestAnimationFrame(this.tick)
  }

  hide(): void {
    this.active = false
    cancelAnimationFrame(this.rafId)
  }

  toggleSpin(): boolean {
    this.autoSpin = !this.autoSpin
    return this.autoSpin
  }

  isSpinning(): boolean {
    return this.autoSpin
  }

  resetView(): void {
    this.orbit.reset()
  }

  async exportCurrentGlb(): Promise<void> {
    if (!this.activeModel) throw new Error('No 3D gift model is currently loaded')
    const buffer = await exportObjectToGlb(this.activeModel)
    triggerGlbDownload(buffer, `${this.currentSlug}.glb`)
  }

  resize = (): void => {
    if (!this.active) return
    const w = Math.max(120, this.container.clientWidth)
    const h = Math.max(120, this.container.clientHeight)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  dispose(): void {
    this.hide()
    window.removeEventListener('resize', this.resize)
    this.clearModel()
    this.orbit.dispose()
    this.disposeEnv()
    this.renderer.dispose()
  }

  private clearModel(): void {
    if (this.activeModel) {
      this.modelAnchor.remove(this.activeModel)
      this.activeModel = null
    }
  }

  private tick = (now: number): void => {
    if (!this.active) return
    this.rafId = requestAnimationFrame(this.tick)
    const dt = Math.min(0.05, (now - this.lastTime) / 1000)
    this.lastTime = now

    if (this.autoSpin && !this.reducedMotion) {
      this.orbit.targetAzimuth += dt * 0.42
    }
    this.orbit.update(dt)

    const baseDist = 3.55
    const d = baseDist * this.orbit.zoom
    const focusY = 0.64
    const az = this.orbit.azimuth
    const el = this.orbit.elevation
    this.camera.position.set(
      Math.sin(az) * Math.cos(el) * d,
      focusY + Math.sin(el) * d,
      Math.cos(az) * Math.cos(el) * d,
    )
    this.camera.lookAt(0, focusY, 0)
    this.renderer.render(this.scene, this.camera)
  }
}
