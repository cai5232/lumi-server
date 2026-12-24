import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { ScenePreset } from '../recipe/presets.ts'

export function createHaloTexture(size = 64): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half)
  grad.addColorStop(0, 'rgba(255,255,255,0.95)')
  grad.addColorStop(0.2, 'rgba(255,255,255,0.62)')
  grad.addColorStop(0.55, 'rgba(255,255,255,0.14)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createSoftShadowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half)
  grad.addColorStop(0, 'rgba(3,10,16,0.72)')
  grad.addColorStop(0.55, 'rgba(3,10,16,0.38)')
  grad.addColorStop(1, 'rgba(3,10,16,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

export function setupStudioEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): () => void {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTex
  return () => {
    scene.environment = null
    envTex.dispose()
    pmrem.dispose()
  }
}

export interface SceneLightsRig {
  group: THREE.Group
  applyPreset: (preset: ScenePreset) => void
}

export function createSceneLights(preset: ScenePreset): SceneLightsRig {
  const group = new THREE.Group()
  const hemi = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiIntensity)
  const key = new THREE.DirectionalLight(preset.keyColor, preset.keyIntensity)
  key.position.set(-5.5, 8.5, 6.2)
  const rim = new THREE.DirectionalLight(preset.rimColor, preset.rimIntensity)
  rim.position.set(5.4, 5.2, -5.4)
  const low = new THREE.PointLight(preset.lowColor, preset.lowIntensity, 13)
  low.position.set(0, 1.2, 5.2)

  group.add(hemi, key, rim, low)

  return {
    group,
    applyPreset(next: ScenePreset) {
      hemi.color.set(next.hemiSky)
      hemi.groundColor.set(next.hemiGround)
      hemi.intensity = next.hemiIntensity
      key.color.set(next.keyColor)
      key.intensity = next.keyIntensity
      rim.color.set(next.rimColor)
      rim.intensity = next.rimIntensity
      low.color.set(next.lowColor)
      low.intensity = next.lowIntensity
    },
  }
}

export interface SnowSystem {
  points: THREE.Points
  update: (dt: number, time: number, reducedMotion: boolean) => void
  dispose: () => void
}

export function createSnowfall(
  density: number,
  colorHex: string,
  haloTexture: THREE.Texture,
  rng: () => number,
): SnowSystem {
  const count = Math.max(0, density)
  const positions = new Float32Array(Math.max(1, count) * 3)
  const flakes: Array<{ x: number; y: number; z: number; speed: number; phase: number; sway: number }> = []

  for (let i = 0; i < count; i++) {
    const x = -6 + rng() * 12
    const y = -0.5 + rng() * 10
    const z = -5.5 + rng() * 11
    flakes.push({
      x,
      y,
      z,
      speed: 0.16 + rng() * 0.34,
      phase: rng() * Math.PI * 2,
      sway: 0.18 + rng() * 0.22,
    })
    positions[i * 3] = x
    positions[i * 3 + 1] = y
    positions[i * 3 + 2] = z
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const mat = new THREE.PointsMaterial({
    color: new THREE.Color(colorHex),
    size: 0.068,
    map: haloTexture,
    transparent: true,
    opacity: count > 0 ? 0.74 : 0,
    depthWrite: false,
  })

  const points = new THREE.Points(geo, mat)
  points.visible = count > 0

  return {
    points,
    update(dt: number, time: number, reducedMotion: boolean) {
      if (count === 0 || !points.visible) return
      for (let i = 0; i < count; i++) {
        const f = flakes[i]
        if (!reducedMotion) {
          f.y -= f.speed * dt
          if (f.y < -0.4) f.y = 9.5
        }
        positions[i * 3] = f.x + (reducedMotion ? 0 : Math.sin(time * 0.45 + f.phase) * f.sway)
        positions[i * 3 + 1] = f.y
        positions[i * 3 + 2] = f.z
      }
      geo.attributes.position.needsUpdate = true
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}
