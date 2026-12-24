import * as THREE from 'three'
import type { GiftMountMode, IdleAnimation, PlacedGift, WrapPattern } from '../recipe/types.ts'
import { compileProceduralModel, disposeObject3D } from '../models/procedural.ts'
import { loadEmbeddedGlbModel } from '../models/glb-loader.ts'

export interface GiftBoxActor {
  gift: PlacedGift
  group: THREE.Group
  lid: THREE.Group
  tokenPivot: THREE.Group
  hitTarget: THREE.Mesh
  sparklePoints: THREE.Points
  sparklePositions: Float32Array
  sparkleDirs: THREE.Vector3[]
  idleAnimation: IdleAnimation
  openAmount: number
  targetOpen: number
  sparkleBurst: number
  modelReady: boolean
  inspectableModel: THREE.Group | null
  update: (dt: number, time: number, reducedMotion: boolean) => void
  dispose: () => void
}

function createWrappingTexture(boxHex: string, ribbonHex: string, pattern: WrapPattern): THREE.CanvasTexture | null {
  if (pattern === 'solid') return null
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = boxHex
  ctx.fillRect(0, 0, size, size)

  const accent = new THREE.Color(ribbonHex)
  const lighter = new THREE.Color(boxHex).lerp(new THREE.Color('#ffffff'), 0.22)
  const darker = new THREE.Color(boxHex).lerp(new THREE.Color('#000000'), 0.18)

  if (pattern === 'striped') {
    ctx.fillStyle = `#${lighter.getHexString()}`
    for (let x = 0; x < size; x += 24) {
      ctx.fillRect(x, 0, 8, size)
    }
    ctx.fillStyle = `rgba(${Math.round(accent.r * 255)},${Math.round(accent.g * 255)},${Math.round(accent.b * 255)},0.22)`
    for (let x = 12; x < size; x += 24) {
      ctx.fillRect(x, 0, 3, size)
    }
  } else if (pattern === 'polka') {
    ctx.fillStyle = `rgba(${Math.round(accent.r * 255)},${Math.round(accent.g * 255)},${Math.round(accent.b * 255)},0.38)`
    for (let y = 12; y < size; y += 28) {
      const offset = ((y - 12) / 28) % 2 === 0 ? 0 : 14
      for (let x = 12 + offset; x < size + 16; x += 28) {
        ctx.beginPath()
        ctx.arc(x % size, y, 4.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  } else if (pattern === 'plaid') {
    ctx.fillStyle = `#${darker.getHexString()}`
    ctx.globalAlpha = 0.35
    for (let i = 0; i < size; i += 32) {
      ctx.fillRect(i, 0, 12, size)
      ctx.fillRect(0, i, size, 12)
    }
    ctx.fillStyle = `#${accent.getHexString()}`
    ctx.globalAlpha = 0.26
    for (let i = 16; i < size; i += 32) {
      ctx.fillRect(i, 0, 3, size)
      ctx.fillRect(0, i, size, 3)
    }
    ctx.globalAlpha = 1
  } else if (pattern === 'foil') {
    // Subtle diamond metallic sheen pattern
    ctx.strokeStyle = `rgba(${Math.round(accent.r * 255)},${Math.round(accent.g * 255)},${Math.round(accent.b * 255)},0.28)`
    ctx.lineWidth = 1.5
    for (let y = -size; y < size * 2; y += 24) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(size, y + size)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(size, y)
      ctx.lineTo(0, y + size)
      ctx.stroke()
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

function addBowLoop(parent: THREE.Object3D, material: THREE.Material, side: number, width: number, y: number, z: number): void {
  const pts: THREE.Vector3[] = []
  for (let j = 0; j <= 20; j++) {
    const a = (j / 20) * Math.PI * 2
    pts.push(
      new THREE.Vector3(
        side * (0.075 + 0.08 * Math.cos(a)) * (width / 0.5),
        y + 0.075 + 0.052 * Math.sin(a),
        z + 0.054 * Math.sin(a),
      ),
    )
  }
  const curve = new THREE.CatmullRomCurve3(pts, true)
  const loopMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 22, 0.02, 6, true), material)
  parent.add(loopMesh)
}

export function createGiftBoxActor(
  gift: PlacedGift,
  haloTexture: THREE.Texture,
  onModelLoaded?: (actor: GiftBoxActor) => void,
  mountMode: GiftMountMode = 'hanging',
): GiftBoxActor {
  const s = gift.wrapping.size
  const h = s * 0.82
  const depth = s * 0.82
  const wall = 0.042

  const group = new THREE.Group()
  group.position.set(gift.placement.x, gift.placement.y, gift.placement.z)
  group.rotation.y = gift.placement.angle

  const wrapTex = createWrappingTexture(gift.wrapping.boxColor, gift.wrapping.ribbonColor, gift.wrapping.pattern)
  const isFoil = gift.wrapping.pattern === 'foil'
  const wrapMat = new THREE.MeshStandardMaterial({
    color: wrapTex ? 0xffffff : gift.wrapping.boxColor,
    map: wrapTex,
    roughness: isFoil ? 0.34 : 0.66,
    metalness: isFoil ? 0.42 : 0.06,
  })
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: gift.wrapping.ribbonColor,
    roughness: 0.32,
    metalness: 0.25,
  })
  const cordMat = new THREE.MeshStandardMaterial({
    color: '#e5be68',
    roughness: 0.35,
    metalness: 0.68,
  })

  const addBox = (w: number, bh: number, bd: number, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, bh, bd), mat)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }

  // Hollow box walls
  addBox(s, wall, depth, wrapMat, group, 0, -h / 2 + wall / 2, 0)
  addBox(s, h, wall, wrapMat, group, 0, 0, -depth / 2 + wall / 2)
  addBox(s, h, wall, wrapMat, group, 0, 0, depth / 2 - wall / 2)
  addBox(wall, h, depth - wall * 2, wrapMat, group, -s / 2 + wall / 2, 0, 0)
  addBox(wall, h, depth - wall * 2, wrapMat, group, s / 2 - wall / 2, 0, 0)

  // Warm glowing interior cushion
  const insideMat = new THREE.MeshStandardMaterial({
    color: '#ffe5a8',
    roughness: 0.72,
    emissive: new THREE.Color('#ffbe55'),
    emissiveIntensity: 0.42,
  })
  addBox(s - wall * 2, 0.025, depth - wall * 2, insideMat, group, 0, -h / 2 + wall + 0.013, 0)

  // Exterior ribbons
  for (const side of [-1, 1]) {
    addBox(s * 0.2, h + 0.008, 0.014, ribbonMat, group, 0, 0, side * (depth / 2 + 0.007))
    addBox(0.014, h + 0.008, depth * 0.2, ribbonMat, group, side * (s / 2 + 0.007), 0, 0)
  }

  // Hinged lid at back edge
  const lid = new THREE.Group()
  lid.position.set(0, h / 2, -depth / 2)
  group.add(lid)

  addBox(s * 1.09, 0.086, depth * 1.09, wrapMat, lid, 0, 0.043, depth / 2)
  addBox(s * 0.2, 0.014, depth * 1.09, ribbonMat, lid, 0, 0.092, depth / 2)
  addBox(s * 1.09, 0.014, depth * 0.2, ribbonMat, lid, 0, 0.094, depth / 2)
  addBowLoop(lid, ribbonMat, -1, s, 0.098, depth / 2)
  addBowLoop(lid, ribbonMat, 1, s, 0.098, depth / 2)
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), ribbonMat)
  knot.position.set(0, 0.165, depth / 2)
  lid.add(knot)

  // Hanging golden cord (only for hanging mode)
  if (mountMode === 'hanging') {
    const cordPts = [
      new THREE.Vector3(0, h / 2 + 0.18, -depth * 0.04),
      new THREE.Vector3(-0.045, h / 2 + 0.36, -depth * 0.16),
      new THREE.Vector3(0, h / 2 + 0.43, -depth * 0.24),
      new THREE.Vector3(0.045, h / 2 + 0.36, -depth * 0.16),
      new THREE.Vector3(0, h / 2 + 0.18, -depth * 0.04),
    ]
    const cord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cordPts), 16, 0.009, 5, false), cordMat)
    group.add(cord)
  } else if (mountMode === 'orbiting') {
    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(s * 0.62, 0.009, 8, 32),
      new THREE.MeshStandardMaterial({
        color: gift.wrapping.ribbonColor,
        roughness: 0.25,
        metalness: 0.72,
        emissive: new THREE.Color(gift.wrapping.ribbonColor),
        emissiveIntensity: 0.25,
      }),
    )
    orbitRing.rotation.x = Math.PI / 2
    orbitRing.position.set(0, -h / 2 - 0.06, 0)
    group.add(orbitRing)
  }

  // Real 3D gift model container emerging from box
  const tokenPivot = new THREE.Group()
  tokenPivot.position.set(0, h * 0.35, 0)
  tokenPivot.scale.setScalar(0.001)
  tokenPivot.visible = false
  group.add(tokenPivot)

  // Celebration sparkles burst on unwrap
  const sparkleCount = 18
  const sparklePositions = new Float32Array(sparkleCount * 3)
  const sparkleDirs: THREE.Vector3[] = []
  for (let i = 0; i < sparkleCount; i++) {
    const a = (i / sparkleCount) * Math.PI * 2 + (i % 3) * 0.2
    const spread = 0.28 + (i % 4) * 0.11
    sparkleDirs.push(new THREE.Vector3(Math.cos(a) * spread, 0.55 + (i % 5) * 0.14, Math.sin(a) * spread))
  }
  const sparkleGeo = new THREE.BufferGeometry()
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sparklePositions, 3))
  const sparkleMat = new THREE.PointsMaterial({
    color: '#ffe599',
    size: 0.11,
    map: haloTexture,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const sparklePoints = new THREE.Points(sparkleGeo, sparkleMat)
  sparklePoints.position.set(0, h * 0.45, 0)
  group.add(sparklePoints)

  // Generous invisible raycast hit box for effortless mobile & desktop clicks
  const hitTarget = new THREE.Mesh(
    new THREE.BoxGeometry(s * 1.45, h * 1.48, depth * 1.75),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  )
  hitTarget.userData.giftIndex = gift.index
  group.add(hitTarget)

  const actor: GiftBoxActor = {
    gift,
    group,
    lid,
    tokenPivot,
    hitTarget,
    sparklePoints,
    sparklePositions,
    sparkleDirs,
    idleAnimation: gift.model.idleAnimation ?? 'spin',
    openAmount: 0,
    targetOpen: 0,
    sparkleBurst: 0,
    modelReady: false,
    inspectableModel: null,
    update(dt: number, time: number, reducedMotion: boolean) {
      const prevOpen = this.openAmount
      if (reducedMotion) {
        this.openAmount = this.targetOpen
      } else {
        this.openAmount += (this.targetOpen - this.openAmount) * Math.min(1, dt * 6.2)
        if (Math.abs(this.targetOpen - this.openAmount) < 0.001) this.openAmount = this.targetOpen
      }

      if (prevOpen < 0.15 && this.openAmount >= 0.15 && !reducedMotion) {
        this.sparkleBurst = 1.0
      }

      // Hinged lid swing
      this.lid.rotation.x = -1.45 * this.openAmount

      // Miniature 3D gift emergence & idle animation
      const a = this.openAmount
      this.tokenPivot.visible = a > 0.1
      const targetModelScale = Math.max(0.001, a * (s * 1.32))
      this.tokenPivot.scale.setScalar(
        this.idleAnimation === 'pulse' && !reducedMotion
          ? targetModelScale * (1 + Math.sin(time * 2.8 + gift.index) * 0.05)
          : targetModelScale,
      )
      const bob = reducedMotion ? 0 : Math.sin(time * 2.1 + gift.placement.angle) * 0.03 * a
      this.tokenPivot.position.y = h * 0.25 + (h * 0.56 + 0.14) * a + bob

      if (!reducedMotion) {
        if (this.idleAnimation === 'spin') {
          this.tokenPivot.rotation.y = time * 0.62
        } else if (this.idleAnimation === 'sway') {
          this.tokenPivot.rotation.y = Math.sin(time * 0.9 + gift.index) * 0.48
          this.tokenPivot.rotation.z = Math.sin(time * 1.4 + gift.index) * 0.08
        } else if (this.idleAnimation === 'bob') {
          this.tokenPivot.rotation.y = Math.sin(time * 0.4 + gift.index) * 0.25
        }
      }

      // Gentle hanging sway or weightless float depending on mount mode
      if (!reducedMotion) {
        if (mountMode === 'hanging') {
          this.group.rotation.z = Math.sin(time * 0.92 + gift.placement.angle) * 0.015
        } else if (mountMode === 'orbiting') {
          this.group.position.y = gift.placement.y + Math.sin(time * 1.15 + gift.index * 1.4) * 0.055
          this.group.rotation.z = Math.sin(time * 0.75 + gift.index) * 0.02
        }
      }

      // Sparkle burst decay
      if (this.sparkleBurst > 0) {
        this.sparkleBurst = Math.max(0, this.sparkleBurst - dt * 1.15)
        const progress = 1 - this.sparkleBurst
        const mat = this.sparklePoints.material as THREE.PointsMaterial
        mat.opacity = this.sparkleBurst * 0.9
        for (let i = 0; i < this.sparkleDirs.length; i++) {
          const d = this.sparkleDirs[i]
          this.sparklePositions[i * 3] = d.x * progress
          this.sparklePositions[i * 3 + 1] = d.y * progress - 0.12 * progress * progress
          this.sparklePositions[i * 3 + 2] = d.z * progress
        }
        this.sparklePoints.geometry.attributes.position.needsUpdate = true
      } else {
        ;(this.sparklePoints.material as THREE.PointsMaterial).opacity = 0
      }
    },
    dispose() {
      wrapTex?.dispose()
      if (this.inspectableModel) {
        disposeObject3D(this.inspectableModel)
        this.inspectableModel = null
      }
      disposeObject3D(group)
    },
  }

  // Compile procedural or load embedded GLB model
  if (gift.model.kind === 'procedural') {
    const compiled = compileProceduralModel(gift.model, 0.72)
    tokenPivot.add(compiled.root)
    actor.inspectableModel = compileProceduralModel(gift.model, 1.55).root
    actor.modelReady = true
    onModelLoaded?.(actor)
  } else {
    loadEmbeddedGlbModel(gift.model, 0.72)
      .then(loaded => {
        tokenPivot.add(loaded)
        return loadEmbeddedGlbModel(gift.model as Extract<PlacedGift['model'], { kind: 'glb' }>, 1.55)
      })
      .then(inspectCopy => {
        actor.inspectableModel = inspectCopy
        actor.modelReady = true
        onModelLoaded?.(actor)
      })
      .catch(err => {
        console.error(`Failed to load GLB model for gift "${gift.id}":`, err)
      })
  }

  return actor
}
