import * as THREE from 'three'
import { MORPHOLOGY_PARAMS, type ScenePreset } from '../recipe/presets.ts'
import type {
  ResolvedDecorationsConfig,
  ResolvedLightingConfig,
  ResolvedTreeConfig,
  TopperStyle,
} from '../recipe/types.ts'
import { envelopeRadiusAtY, treeApexY } from '../layout/tree-envelope.ts'
import { createSoftShadowTexture } from './atmosphere.ts'
import { compileProceduralModel, MAX_TREE_TRIANGLES } from '../models/procedural.ts'
import { loadEmbeddedGlbModel } from '../models/glb-loader.ts'

export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (1664525 * s + 1013904223) >>> 0
    return s / 4294967296
  }
}

export interface BuiltTree {
  group: THREE.Group
  topper: THREE.Object3D
  topGlow: THREE.Mesh
  fairyGlow: THREE.Points | null
  bulbMesh: THREE.InstancedMesh | null
  baseLightColors: THREE.Color[]
  apexY: number
  centerY: number
  update: (time: number, cameraQuat: THREE.Quaternion, reducedMotion: boolean) => void
  dispose: () => void
}

function buildTopperGeometry(style: TopperStyle, colorHex: string): THREE.Group {
  const group = new THREE.Group()
  const baseColor = new THREE.Color(colorHex)
  const mainMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: style === 'crystal' ? 0.16 : 0.32,
    metalness: style === 'crystal' ? 0.15 : 0.65,
    emissive: baseColor.clone().multiplyScalar(0.85),
    emissiveIntensity: 0.28,
  })

  if (style === 'star') {
    const shape = new THREE.Shape()
    const outer = 0.48
    const inner = 0.21
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 - (i * Math.PI) / 5
      const r = i % 2 ? inner : outer
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      if (i === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    }
    shape.closePath()
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.13,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.025,
      bevelThickness: 0.025,
    })
    geo.translate(0, 0, -0.065)
    group.add(new THREE.Mesh(geo, mainMat))
  } else if (style === 'snowflake') {
    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.88, 0.065), mainMat)
      arm.rotation.z = (i * Math.PI) / 3
      group.add(arm)
      for (const dir of [-1, 1]) {
        const twig = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.26, 0.045), mainMat)
        twig.position.set(Math.sin((i * Math.PI) / 3) * 0.24 * dir, Math.cos((i * Math.PI) / 3) * 0.24 * dir, 0)
        twig.rotation.z = (i * Math.PI) / 3 + 0.65 * dir
        group.add(twig)
      }
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), mainMat)
    group.add(core)
  } else if (style === 'crescent') {
    const shape = new THREE.Shape()
    const outerR = 0.42
    const innerOffset = 0.17
    const innerR = 0.36
    const startA = -Math.PI * 0.56
    const endA = Math.PI * 0.56
    shape.absarc(0, 0, outerR, startA, endA, false)
    const tipTopX = Math.cos(endA) * outerR
    const tipTopY = Math.sin(endA) * outerR
    const tipBotX = Math.cos(startA) * outerR
    const tipBotY = Math.sin(startA) * outerR
    shape.quadraticCurveTo(innerOffset - innerR * 0.35, 0, tipBotX, tipBotY)
    shape.closePath()
    void tipTopX
    void tipTopY
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.02,
      bevelThickness: 0.02,
    })
    geo.translate(-0.08, 0, -0.05)
    group.add(new THREE.Mesh(geo, mainMat))
    const littleStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), mainMat)
    littleStar.position.set(-0.18, 0.08, 0)
    group.add(littleStar)
  } else if (style === 'crystal') {
    const mainShard = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), mainMat)
    mainShard.scale.set(0.72, 1.45, 0.72)
    group.add(mainShard)
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4
      const sub = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), mainMat)
      sub.scale.set(0.65, 1.35, 0.65)
      sub.position.set(Math.cos(a) * 0.19, -0.08, Math.sin(a) * 0.19)
      sub.rotation.z = -Math.cos(a) * 0.35
      sub.rotation.x = Math.sin(a) * 0.35
      group.add(sub)
    }
  } else {
    // Sculpted festive ribbon bow topper
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = []
      for (let j = 0; j <= 20; j++) {
        const a = (j / 20) * Math.PI * 2
        pts.push(new THREE.Vector3(side * (0.14 + 0.19 * Math.cos(a)), 0.05 + 0.14 * Math.sin(a), 0.07 * Math.sin(a)))
      }
      const curve = new THREE.CatmullRomCurve3(pts, true)
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.048, 8, true), mainMat))
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.03), mainMat)
      tail.position.set(side * 0.12, -0.22, 0.02)
      tail.rotation.z = side * 0.24
      group.add(tail)
    }
    group.add(new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), mainMat))
  }

  return group
}

export function buildChristmasTree(
  treeCfg: ResolvedTreeConfig,
  lightCfg: ResolvedLightingConfig,
  decoCfg: ResolvedDecorationsConfig,
  preset: ScenePreset,
  haloTexture: THREE.Texture,
): BuiltTree {
  const group = new THREE.Group()
  const rng = createSeededRng(treeCfg.seed)
  const rand = (a: number, b: number) => a + (b - a) * rng()
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]

  const dummy = new THREE.Object3D()
  const tiers = treeCfg.tierSpecs
  const baseRadius = treeCfg.envelopeProfile
    ? Math.max(...treeCfg.envelopeProfile.map(([, r]) => r), 1.6)
    : (tiers[0]?.r ?? 2.2)
  const apexY = treeApexY(tiers, treeCfg.envelopeProfile, treeCfg.height + 0.22)
  const morph = MORPHOLOGY_PARAMS[treeCfg.morphology]
  const hasCustomBody = Boolean(treeCfg.body)

  // 1. Plinth / Base (either AI-sculpted custom plinthModel or default snowy plinth)
  const plinthRadius = Math.max(2.35, baseRadius + 0.56)
  const snowMat = new THREE.MeshStandardMaterial({ color: preset.snowColor, roughness: 0.96 })

  if (treeCfg.plinthModel) {
    const plinthAnchor = new THREE.Group()
    plinthAnchor.position.set(0, -0.02, 0)
    group.add(plinthAnchor)
    if (treeCfg.plinthModel.kind === 'procedural') {
      const compiledPlinth = compileProceduralModel(treeCfg.plinthModel, {
        targetExtent: plinthRadius * 2.15,
        maxTriangles: MAX_TREE_TRIANGLES,
      })
      plinthAnchor.add(compiledPlinth.root)
    } else {
      loadEmbeddedGlbModel(treeCfg.plinthModel, plinthRadius * 2.15)
        .then(loaded => plinthAnchor.add(loaded))
        .catch(err => console.error('Failed to load custom plinthModel GLB:', err))
    }
  } else {
    const plinthEdgeMat = new THREE.MeshStandardMaterial({ color: preset.plinthEdge, roughness: 0.48, metalness: 0.18 })
    const plinthTopMat = new THREE.MeshStandardMaterial({ color: preset.plinthTop, roughness: 0.84 })
    const plinthEdge = new THREE.Mesh(new THREE.CylinderGeometry(plinthRadius, plinthRadius + 0.06, 0.22, 72), plinthEdgeMat)
    plinthEdge.position.set(0, 0.04, 0)
    const plinthTop = new THREE.Mesh(new THREE.CylinderGeometry(plinthRadius + 0.01, plinthRadius, 0.16, 72), plinthTopMat)
    plinthTop.position.set(0, 0.2, 0)
    group.add(plinthEdge, plinthTop)

    const moundCount = Math.round(36 + treeCfg.snowDusting * 60)
    if (moundCount > 0) {
      const snowMounds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 9, 6), snowMat, moundCount)
      for (let j = 0; j < moundCount; j++) {
        const a = rand(0, Math.PI * 2)
        const r = rand(plinthRadius * 0.62, plinthRadius * 0.94)
        dummy.position.set(Math.sin(a) * r, 0.29, Math.cos(a) * r)
        dummy.scale.set(rand(0.16, 0.39), rand(0.025, 0.072), rand(0.17, 0.36))
        dummy.rotation.set(0, a, 0)
        dummy.updateMatrix()
        snowMounds.setMatrixAt(j, dummy.matrix)
      }
      group.add(snowMounds)
    }
  }

  const shadowTex = createSoftShadowTexture(128)
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(plinthRadius * 3.1, plinthRadius * 3.1),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0, -0.08, 0)
  group.add(shadow)

  // 2. Tree Body: Either AI's original 3D sculpture (tree.body) OR the built-in pine helper
  let customBodyPivot: THREE.Group | null = null
  if (hasCustomBody && treeCfg.body) {
    customBodyPivot = new THREE.Group()
    customBodyPivot.position.set(0, 0.3, 0)
    group.add(customBodyPivot)
    if (treeCfg.body.kind === 'procedural') {
      const compiledBody = compileProceduralModel(treeCfg.body, {
        targetHeight: treeCfg.height - 0.15,
        maxTriangles: MAX_TREE_TRIANGLES,
      })
      customBodyPivot.add(compiledBody.root)
    } else {
      loadEmbeddedGlbModel(treeCfg.body, treeCfg.height, treeCfg.height - 0.15)
        .then(loaded => customBodyPivot?.add(loaded))
        .catch(err => console.error('Failed to load custom tree.body GLB:', err))
    }
  } else {
    const trunkMat = new THREE.MeshStandardMaterial({ color: treeCfg.trunkColor, roughness: 0.96 })
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.29, 1.3, 12), trunkMat)
    trunk.position.set(0, 0.68, 0)
    group.add(trunk)

    // Faceted scalloped foliage skirts
    const foliageColors = treeCfg.foliageColors.map(hex => new THREE.Color(hex))
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0,
      vertexColors: true,
      side: THREE.DoubleSide,
      flatShading: true,
    })

    for (let q = 0; q < tiers.length; q++) {
      const v = tiers[q]
      const N = 36
      const positions: number[] = []
      const colors: number[] = []
      const indices: number[] = []
      const offset = q * 0.37
      const rings = [
        { h: 0, r: 0.87 },
        { h: 0.12, r: 1.0 },
        { h: 0.37, r: 0.73 },
        { h: 0.68, r: 0.38 },
        { h: 1.0, r: 0.025 },
      ]

      for (let k = 0; k < rings.length; k++) {
        const rg = rings[k]
        for (let j = 0; j < N; j++) {
          const a = (j / N) * Math.PI * 2 + offset
          const scallop = 1 + 0.055 * Math.sin(a * (7 + (q % 2)) + q) + rand(-0.04, 0.04)
          const r = v.r * rg.r * scallop
          const yy = v.y + rg.h * v.h + (k === 0 ? rand(-0.09, 0.025) : rand(-0.02, 0.02))
          positions.push(Math.sin(a) * r, yy, Math.cos(a) * r)
          const c = pick(foliageColors).clone().multiplyScalar(0.92 + rg.h * 0.11)
          colors.push(c.r, c.g, c.b)
        }
      }

      for (let k = 0; k < rings.length - 1; k++) {
        for (let j = 0; j < N; j++) {
          const a = k * N + j
          const b = k * N + ((j + 1) % N)
          const c = (k + 1) * N + j
          const d = (k + 1) * N + ((j + 1) % N)
          indices.push(a, b, c, b, d, c)
        }
      }

      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
      geo.setIndex(indices)
      geo.computeVertexNormals()
      group.add(new THREE.Mesh(geo, skirtMat))
    }

    // Instanced bough tips & snow dusting
    const branchList: Array<{ pos: THREE.Vector3; q: THREE.Quaternion; scale: THREE.Vector3; color: THREE.Color }> = []
    const snowList: Array<{ x: number; y: number; z: number; a: number; width: number }> = []
    const up = new THREE.Vector3(0, 1, 0)

    for (let q = 0; q < tiers.length; q++) {
      const v = tiers[q]
      const n = Math.max(8, Math.ceil(17 * v.r))
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2 + q * 0.6 + rand(-0.09, 0.09)
        const r = v.r * rand(0.64, 0.88)
        const y = v.y + rand(0.12, 0.36)
        const tip = new THREE.Vector3(Math.sin(a) * 0.93, morph.boughDroop, Math.cos(a) * 0.93).normalize()
        const len = rand(0.32, 0.62) * Math.min(1, v.r + 0.25)
        const width = rand(0.19, 0.32) * Math.min(1, v.r + 0.4)
        branchList.push({
          pos: new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r),
          q: new THREE.Quaternion().setFromUnitVectors(up, tip),
          scale: new THREE.Vector3(width, len, width * 0.72),
          color: pick(foliageColors),
        })
        if (rng() < treeCfg.snowDusting && q < tiers.length - 1) {
          snowList.push({ x: Math.sin(a) * (r - 0.03), y: y + 0.13, z: Math.cos(a) * (r - 0.03), a, width })
        }
      }
    }

    const branchGeo = new THREE.ConeGeometry(1, 1.68, 7, 1)
    const branchMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, flatShading: true })
    const branches = new THREE.InstancedMesh(branchGeo, branchMat, branchList.length)
    branchList.forEach((b, idx) => {
      dummy.position.copy(b.pos)
      dummy.quaternion.copy(b.q)
      dummy.scale.copy(b.scale)
      dummy.updateMatrix()
      branches.setMatrixAt(idx, dummy.matrix)
      branches.setColorAt(idx, b.color)
    })
    group.add(branches)

    if (snowList.length > 0) {
      const frosting = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), snowMat, snowList.length)
      snowList.forEach((s, idx) => {
        dummy.position.set(s.x, s.y, s.z)
        dummy.rotation.set(0, s.a, 0)
        dummy.scale.set(s.width * 0.72, 0.045, s.width * 1.1)
        dummy.updateMatrix()
        frosting.setMatrixAt(idx, dummy.matrix)
      })
      group.add(frosting)
    }
  }

  // 4. Draped beaded garland & fairy lights (hugs real tree silhouette!)
  const garlandPts: THREE.Vector3[] = []
  const lightPositions: number[] = []
  const lightColorsArr: number[] = []
  const baseLightColors: THREE.Color[] = []
  const lightPalette = lightCfg.lightColors.map(hex => new THREE.Color(hex))

  const startY = hasCustomBody ? Math.max(0.65, (treeCfg.envelopeProfile?.[0]?.[0] ?? 0.65) + 0.2) : tiers[0].y + 0.22
  const endY = apexY - 0.42
  const spiralSteps = 340
  const turns = 4.6 + (treeCfg.height - 5.0) * 0.35

  for (let j = 0; j <= spiralSteps; j++) {
    const f = j / spiralSteps
    const a = f * Math.PI * 2 * turns + 0.3
    const y = startY + (endY - startY) * f + 0.058 * Math.sin(a * 2.02)
    const r = envelopeRadiusAtY(treeCfg, y) + 0.16
    garlandPts.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r))
    if (j % 3 === 0) {
      lightPositions.push(Math.sin(a) * (r + 0.025), y, Math.cos(a) * (r + 0.025))
      const c = pick(lightPalette)
      baseLightColors.push(c.clone())
      lightColorsArr.push(c.r, c.g, c.b)
    }
  }

  if (lightCfg.garland) {
    const beadMat = new THREE.MeshStandardMaterial({ color: lightCfg.garlandColor, roughness: 0.42, metalness: 0.55 })
    const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.018, 6, 4), beadMat, garlandPts.length)
    garlandPts.forEach((p, idx) => {
      dummy.position.copy(p)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      beads.setMatrixAt(idx, dummy.matrix)
    })
    group.add(beads)
  }

  let fairyGlow: THREE.Points | null = null
  let bulbMesh: THREE.InstancedMesh | null = null
  if (lightCfg.fairyLights && baseLightColors.length > 0) {
    bulbMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.04, 7, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      baseLightColors.length,
    )
    for (let j = 0; j < baseLightColors.length; j++) {
      dummy.position.fromArray(lightPositions, j * 3)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      bulbMesh.setMatrixAt(j, dummy.matrix)
      bulbMesh.setColorAt(j, baseLightColors[j])
    }
    group.add(bulbMesh)

    const glowGeo = new THREE.BufferGeometry()
    glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(lightPositions, 3))
    glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(lightColorsArr, 3))
    fairyGlow = new THREE.Points(
      glowGeo,
      new THREE.PointsMaterial({
        size: 0.25,
        map: haloTexture,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.85,
      }),
    )
    group.add(fairyGlow)
  }

  // 5. Ornaments with brass caps (respects ornamentCount = 0 for purely sculptural trees)
  if (decoCfg.ornamentCount > 0) {
    const finishParams = {
      vintage: { roughness: 0.28, metalness: 0.45 },
      glossy: { roughness: 0.12, metalness: 0.65 },
      matte: { roughness: 0.78, metalness: 0.08 },
      frosted: { roughness: 0.52, metalness: 0.22 },
    }[decoCfg.ornamentFinish]
    const ornMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: finishParams.roughness,
      metalness: finishParams.metalness,
    })
    const capMat = new THREE.MeshStandardMaterial({ color: '#e3ba66', roughness: 0.34, metalness: 0.7 })
    const ornMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), ornMat, decoCfg.ornamentCount)
    const capMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 10), capMat, decoCfg.ornamentCount)
    const ornPalette = decoCfg.ornamentColors.map(hex => new THREE.Color(hex))

    for (let j = 0; j < decoCfg.ornamentCount; j++) {
      const y = rand(startY + 0.08, endY - 0.18)
      const a = rand(0, Math.PI * 2)
      const r = envelopeRadiusAtY(treeCfg, y) + rand(0.05, 0.13)
      const s = rand(0.078, 0.142) * (1 - 0.12 * (y / Math.max(4, treeCfg.height)))
      dummy.position.set(Math.sin(a) * r, y, Math.cos(a) * r)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(s, s * 1.07, s)
      dummy.updateMatrix()
      ornMesh.setMatrixAt(j, dummy.matrix)
      ornMesh.setColorAt(j, pick(ornPalette))

      dummy.position.y += s * 1.12
      dummy.scale.set(s * 0.32, s * 0.3, s * 0.32)
      dummy.updateMatrix()
      capMesh.setMatrixAt(j, dummy.matrix)
    }
    group.add(ornMesh, capMesh)
  }

  // 6. Tree Topper (either AI-sculpted custom topperModel or preset topper)
  let topper: THREE.Group
  if (treeCfg.topperModel) {
    topper = new THREE.Group()
    topper.position.set(0, apexY - 0.05, 0)
    group.add(topper)
    if (treeCfg.topperModel.kind === 'procedural') {
      const compiledTopper = compileProceduralModel(treeCfg.topperModel, 0.92)
      topper.add(compiledTopper.root)
    } else {
      loadEmbeddedGlbModel(treeCfg.topperModel, 0.92)
        .then(loaded => topper.add(loaded))
        .catch(err => console.error('Failed to load custom topperModel GLB:', err))
    }
  } else {
    const stemMat = new THREE.MeshStandardMaterial({ color: '#e5be6a', roughness: 0.35, metalness: 0.65 })
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.058, 0.36, 10), stemMat)
    stem.position.set(0, apexY - 0.16, 0)
    group.add(stem)

    topper = buildTopperGeometry(treeCfg.topper, treeCfg.topperColor)
    topper.position.set(0, apexY + 0.18, 0)
    group.add(topper)
  }

  const topGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 2.0),
    new THREE.MeshBasicMaterial({
      map: haloTexture,
      color: new THREE.Color(treeCfg.topperColor),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  topGlow.position.set(0, apexY + 0.22, 0)
  group.add(topGlow)

  const centerY = Math.round((apexY + 0.45) * 0.49 * 100) / 100
  const twinkleSpeed = lightCfg.twinkleSpeed
  const tmpColor = new THREE.Color()
  const bodyAnim = treeCfg.body?.idleAnimation ?? 'none'

  return {
    group,
    topper,
    topGlow,
    fairyGlow,
    bulbMesh,
    baseLightColors,
    apexY,
    centerY,
    update(time: number, cameraQuat: THREE.Quaternion, reducedMotion: boolean) {
      topper.rotation.y = reducedMotion ? 0 : Math.sin(time * 0.5) * 0.28
      topGlow.quaternion.copy(cameraQuat)

      if (customBodyPivot && !reducedMotion) {
        if (bodyAnim === 'spin') customBodyPivot.rotation.y = time * 0.12
        else if (bodyAnim === 'sway') customBodyPivot.rotation.y = Math.sin(time * 0.35) * 0.12
        else if (bodyAnim === 'bob') customBodyPivot.position.y = 0.3 + Math.sin(time * 0.9) * 0.04
      }

      if (fairyGlow && bulbMesh && !reducedMotion && twinkleSpeed > 0) {
        const glowMat = fairyGlow.material as THREE.PointsMaterial
        glowMat.opacity = 0.78 + 0.16 * Math.sin(time * 2.2 * twinkleSpeed)
        const colorAttr = fairyGlow.geometry.getAttribute('color') as THREE.BufferAttribute
        for (let i = 0; i < baseLightColors.length; i++) {
          const wave = 0.72 + 0.28 * Math.sin(time * 2.8 * twinkleSpeed + i * 1.37)
          tmpColor.copy(baseLightColors[i]).multiplyScalar(wave)
          colorAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b)
          bulbMesh.setColorAt(i, tmpColor)
        }
        colorAttr.needsUpdate = true
        if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true
      }
    },
    dispose() {
      shadowTex.dispose()
      group.traverse(child => {
        if (child instanceof THREE.Mesh || child instanceof THREE.InstancedMesh || child instanceof THREE.Points) {
          child.geometry.dispose()
          if (Array.isArray(child.material)) child.material.forEach(m => m.dispose())
          else child.material.dispose()
        }
      })
    },
  }
}
