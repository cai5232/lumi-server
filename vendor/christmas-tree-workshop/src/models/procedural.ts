import * as THREE from 'three'
import type { ModelNode, ProceduralModelSpec, Vec2 } from '../recipe/types.ts'
import { buildMaterial } from './material.ts'

export const MAX_MODEL_TRIANGLES = 32000
export const MAX_TREE_TRIANGLES = 120000

export interface CompiledModel {
  root: THREE.Group
  triangleCount: number
  meshCount: number
}

export interface CompileOptions {
  targetExtent?: number
  targetHeight?: number
  maxTriangles?: number
}

function applyTransform(obj: THREE.Object3D, node: ModelNode) {
  if (node.name) obj.name = node.name
  if (node.position) obj.position.set(node.position[0], node.position[1], node.position[2])
  if (node.rotation) obj.rotation.set(node.rotation[0], node.rotation[1], node.rotation[2])
  if (node.scale !== undefined) {
    if (typeof node.scale === 'number') obj.scale.setScalar(node.scale)
    else obj.scale.set(node.scale[0], node.scale[1], node.scale[2])
  }
}

function buildGeometry(
  node: Exclude<ModelNode, { type: 'group' } | { type: 'radialArray' } | { type: 'spiralArray' }>,
): THREE.BufferGeometry {
  switch (node.type) {
    case 'box':
      return new THREE.BoxGeometry(
        node.width,
        node.height,
        node.depth,
        node.widthSegments ?? 1,
        node.heightSegments ?? 1,
        node.depthSegments ?? 1,
      )
    case 'sphere':
      return new THREE.SphereGeometry(
        node.radius,
        node.widthSegments ?? 20,
        node.heightSegments ?? 14,
        node.phiStart ?? 0,
        node.phiLength ?? Math.PI * 2,
        node.thetaStart ?? 0,
        node.thetaLength ?? Math.PI,
      )
    case 'ellipsoid': {
      const seg = node.segments ?? 18
      const geo = new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.7)))
      geo.scale(node.rx, node.ry, node.rz)
      return geo
    }
    case 'cylinder':
      return new THREE.CylinderGeometry(
        node.radiusTop,
        node.radiusBottom,
        node.height,
        node.radialSegments ?? 18,
        1,
        node.openEnded ?? false,
      )
    case 'cone':
      return new THREE.ConeGeometry(node.radius, node.height, node.radialSegments ?? 18, 1, node.openEnded ?? false)
    case 'capsule':
      return new THREE.CapsuleGeometry(node.radius, node.length, node.capSegments ?? 6, node.radialSegments ?? 14)
    case 'torus':
      return new THREE.TorusGeometry(
        node.radius,
        node.tube,
        node.radialSegments ?? 12,
        node.tubularSegments ?? 28,
        node.arc ?? Math.PI * 2,
      )
    case 'torusKnot':
      return new THREE.TorusKnotGeometry(
        node.radius,
        node.tube,
        node.tubularSegments ?? 48,
        node.radialSegments ?? 10,
        node.p ?? 2,
        node.q ?? 3,
      )
    case 'polyhedron': {
      const d = node.detail ?? 0
      if (node.shape === 'icosahedron') return new THREE.IcosahedronGeometry(node.radius, d)
      if (node.shape === 'dodecahedron') return new THREE.DodecahedronGeometry(node.radius, d)
      if (node.shape === 'octahedron') return new THREE.OctahedronGeometry(node.radius, d)
      return new THREE.TetrahedronGeometry(node.radius, d)
    }
    case 'lathe': {
      const pts = node.points.map(([r, y]) => new THREE.Vector2(r, y))
      return new THREE.LatheGeometry(pts, node.segments ?? 24, node.phiStart ?? 0, node.phiLength ?? Math.PI * 2)
    }
    case 'extrude': {
      const shape = new THREE.Shape()
      node.outline.forEach(([x, y], idx) => {
        if (idx === 0) shape.moveTo(x, y)
        else shape.lineTo(x, y)
      })
      shape.closePath()
      if (node.holes) {
        for (const holePts of node.holes) {
          const path = new THREE.Path()
          holePts.forEach(([x, y], idx) => {
            if (idx === 0) path.moveTo(x, y)
            else path.lineTo(x, y)
          })
          path.closePath()
          shape.holes.push(path)
        }
      }
      const bevelEnabled = node.bevel?.enabled ?? true
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: node.depth,
        bevelEnabled,
        bevelThickness: node.bevel?.thickness ?? Math.min(0.02, node.depth * 0.25),
        bevelSize: node.bevel?.size ?? Math.min(0.015, node.depth * 0.2),
        bevelSegments: node.bevel?.segments ?? 2,
        curveSegments: node.curveSegments ?? 12,
      })
      geo.translate(0, 0, -node.depth / 2)
      return geo
    }
    case 'tube': {
      const curvePts = node.points.map(([x, y, z]) => new THREE.Vector3(x, y, z))
      const curve = new THREE.CatmullRomCurve3(curvePts, node.closed ?? false)
      return new THREE.TubeGeometry(curve, node.tubularSegments ?? 28, node.radius, node.radialSegments ?? 10, node.closed ?? false)
    }
    case 'mesh': {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(node.vertices, 3))
      if (node.indices) {
        geo.setIndex(node.indices)
      }
      if (node.normals) {
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(node.normals, 3))
      } else {
        geo.computeVertexNormals()
      }
      if (node.colors) {
        geo.setAttribute('color', new THREE.Float32BufferAttribute(node.colors, 3))
      }
      geo.computeBoundingBox()
      geo.computeBoundingSphere()
      return geo
    }
  }
}

function countGeometryTriangles(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3)
  const pos = geo.getAttribute('position')
  return pos ? Math.floor(pos.count / 3) : 0
}

function compileNode(node: ModelNode, stats: { triangles: number; meshes: number; maxTriangles: number }): THREE.Object3D {
  if (node.type === 'group') {
    const group = new THREE.Group()
    applyTransform(group, node)
    for (const child of node.children) {
      group.add(compileNode(child, stats))
    }
    return group
  }

  if (node.type === 'radialArray') {
    const group = new THREE.Group()
    applyTransform(group, node)
    const start = node.startAngle ?? 0
    const arc = node.arc ?? Math.PI * 2
    const faceOutward = node.faceOutward ?? true
    const tilt = node.tilt ?? 0
    const yStep = node.yStep ?? 0
    const denom = Math.abs(arc - Math.PI * 2) < 0.01 ? node.count : Math.max(1, node.count - 1)

    for (let i = 0; i < node.count; i++) {
      const angle = start + (i / denom) * arc
      const item = new THREE.Group()
      item.position.set(Math.sin(angle) * node.radius, i * yStep, Math.cos(angle) * node.radius)
      if (faceOutward) item.rotation.y = angle
      if (tilt !== 0) item.rotation.x = tilt
      for (const child of node.children) {
        item.add(compileNode(child, stats))
      }
      group.add(item)
    }
    return group
  }

  if (node.type === 'spiralArray') {
    const group = new THREE.Group()
    applyTransform(group, node)
    const start = node.startAngle ?? 0
    const scaleStart = node.scaleStart ?? 1
    const scaleEnd = node.scaleEnd ?? 0.35
    const tiltOutward = node.tiltOutward ?? 0
    const faceOutward = node.faceOutward ?? true

    for (let i = 0; i < node.count; i++) {
      const t = node.count <= 1 ? 0 : i / (node.count - 1)
      const angle = start + t * node.turns * Math.PI * 2
      const r = node.radiusBottom + (node.radiusTop - node.radiusBottom) * t
      const y = t * node.height
      const sc = scaleStart + (scaleEnd - scaleStart) * t
      const item = new THREE.Group()
      item.position.set(Math.sin(angle) * r, y, Math.cos(angle) * r)
      if (faceOutward) item.rotation.y = angle
      if (tiltOutward !== 0) item.rotation.x = tiltOutward
      item.scale.setScalar(Math.max(0.02, sc))
      for (const child of node.children) {
        item.add(compileNode(child, stats))
      }
      group.add(item)
    }
    return group
  }

  const geo = buildGeometry(node)
  const tris = countGeometryTriangles(geo)
  if (tris <= 0) {
    geo.dispose()
    throw new Error(`Node "${node.name ?? node.type}" produced zero triangles`)
  }
  stats.triangles += tris
  stats.meshes += 1
  if (stats.triangles > stats.maxTriangles) {
    geo.dispose()
    throw new Error(`Procedural model exceeds triangle budget (${stats.maxTriangles})`)
  }

  const matSpec =
    node.type === 'mesh' && node.colors && node.material.vertexColors === undefined
      ? { ...node.material, vertexColors: true }
      : node.material
  const mat = buildMaterial(matSpec)
  const mesh = new THREE.Mesh(geo, mat)
  applyTransform(mesh, node)
  return mesh
}

/**
 * Normalizes a 3D model group so its largest dimension equals targetExtent
 * (or its vertical height equals targetHeight when specified), centered at
 * X = 0, Z = 0 with its base resting at Y = 0.
 */
export function normalizeModelObject(
  inner: THREE.Object3D,
  targetExtent = 0.72,
  userScale = 1,
  userRotation?: [number, number, number],
  targetHeight?: number,
): THREE.Group {
  const wrapper = new THREE.Group()
  const pivot = new THREE.Group()
  pivot.add(inner)

  if (userRotation) {
    pivot.rotation.set(userRotation[0], userRotation[1], userRotation[2])
  }
  pivot.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(pivot)
  if (!box.isEmpty()) {
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()
    box.getSize(size)
    box.getCenter(center)
    const refDim = targetHeight !== undefined ? Math.max(size.y, 1e-4) : Math.max(size.x, size.y, size.z, 1e-4)
    const desired = targetHeight !== undefined ? targetHeight : targetExtent
    const scaleFactor = (desired / refDim) * userScale
    pivot.scale.setScalar(scaleFactor)
    pivot.position.set(-center.x * scaleFactor, -box.min.y * scaleFactor, -center.z * scaleFactor)
  }

  wrapper.add(pivot)
  wrapper.updateMatrixWorld(true)
  return wrapper
}

export function compileProceduralModel(spec: ProceduralModelSpec, optsOrExtent: number | CompileOptions = 0.72): CompiledModel {
  const opts: CompileOptions = typeof optsOrExtent === 'number' ? { targetExtent: optsOrExtent } : optsOrExtent
  const stats = { triangles: 0, meshes: 0, maxTriangles: opts.maxTriangles ?? MAX_MODEL_TRIANGLES }
  const rawGroup = new THREE.Group()
  rawGroup.name = 'procedural-model'

  for (const part of spec.parts) {
    rawGroup.add(compileNode(part, stats))
  }

  const root = normalizeModelObject(
    rawGroup,
    opts.targetExtent ?? 0.72,
    spec.scale ?? 1,
    spec.rotation,
    opts.targetHeight,
  )
  return { root, triangleCount: stats.triangles, meshCount: stats.meshes }
}

/**
 * Samples the real compiled 3D tree geometry into horizontal height slices so
 * the gift placement solver wraps cleanly outside ANY original custom tree silhouette.
 */
export function sampleRadialEnvelope(object: THREE.Object3D, yOffset = 0.3, slices = 20): Vec2[] {
  object.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(object)
  if (box.isEmpty()) return [[0.5, 1.5], [5.5, 0.3]]

  const minY = box.min.y
  const maxY = Math.max(minY + 0.2, box.max.y)
  const span = maxY - minY
  const maxRadii = new Array<number>(slices).fill(0)
  const v = new THREE.Vector3()

  object.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return
    const pos = child.geometry.getAttribute('position')
    if (!pos) return
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld)
      const r = Math.hypot(v.x, v.z)
      const idx = Math.max(0, Math.min(slices - 1, Math.floor(((v.y - minY) / span) * slices)))
      if (r > maxRadii[idx]) maxRadii[idx] = r
    }
  })

  // Smoothly fill any empty slice from neighbors so floating gaps don't collapse radius to 0
  for (let i = 0; i < slices; i++) {
    if (maxRadii[i] <= 0.02) {
      const prev = i > 0 ? maxRadii[i - 1] : 0.35
      const next = i < slices - 1 ? maxRadii[i + 1] : 0.2
      maxRadii[i] = Math.max(0.18, (prev + next) * 0.5)
    }
  }

  const profile: Vec2[] = []
  for (let i = 0; i < slices; i++) {
    const y = Math.round((yOffset + minY + ((i + 0.5) / slices) * span) * 1000) / 1000
    const r = Math.round(Math.max(0.12, maxRadii[i]) * 1000) / 1000
    profile.push([y, r])
  }
  return profile
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose()
      if (Array.isArray(child.material)) {
        child.material.forEach(m => m.dispose())
      } else {
        child.material.dispose()
      }
    }
  })
}
