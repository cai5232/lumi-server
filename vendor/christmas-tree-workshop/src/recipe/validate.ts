import {
  MORPHOLOGY_PARAMS,
  ORNAMENT_FINISHES,
  SCENE_IDS,
  SCENE_PRESETS,
  TOPPER_STYLES,
  TREE_MORPHOLOGIES,
  WRAP_PATTERNS,
} from './presets.ts'
import type {
  GiftModelSpec,
  IdleAnimation,
  MaterialSpec,
  ModelNode,
  PolyhedronKind,
  RecipeInput,
  ResolvedDecorationsConfig,
  ResolvedLightingConfig,
  ResolvedMetaConfig,
  ResolvedRecipe,
  ResolvedTreeConfig,
  SceneId,
  Vec2,
  Vec3,
} from './types.ts'
import { buildTreeTiers } from '../layout/tree-envelope.ts'
import { placeGifts } from '../layout/placement.ts'
import {
  compileProceduralModel,
  disposeObject3D,
  MAX_TREE_TRIANGLES,
  sampleRadialEnvelope,
} from '../models/procedural.ts'

export const MAX_GIFTS = 16
export const MAX_NODES_PER_MODEL = 180
export const MAX_NODE_DEPTH = 7
export const MAX_CUSTOM_VERTICES = 6000
export const MAX_CUSTOM_INDICES = 36000

const HEX_RE = /^#[0-9a-fA-F]{6}$/
const ID_RE = /^[a-zA-Z0-9_-]{1,40}$/
const BIDI_OR_INVISIBLE_RE = /[\u200b\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/
const IDLE_ANIMATIONS: readonly IdleAnimation[] = ['spin', 'bob', 'sway', 'pulse', 'none']
const POLYHEDRON_KINDS: readonly PolyhedronKind[] = ['icosahedron', 'dodecahedron', 'octahedron', 'tetrahedron']
const GIFT_MOUNT_MODES = ['hanging', 'orbiting', 'base-ring'] as const
const LANGUAGES = ['zh-Hans', 'en', 'ja'] as const

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

function assertAllowedKeys(obj: unknown, allowed: readonly string[], where: string): Record<string, unknown> {
  assert(isPlainObject(obj), `${where} must be a JSON object`)
  for (const key of Object.keys(obj)) {
    assert(key !== '__proto__' && key !== 'constructor' && key !== 'prototype', `${where} contains forbidden key: ${key}`)
    assert(allowed.includes(key), `${where} has unknown field "${key}"`)
  }
  return obj
}

function assertText(value: unknown, maxLen: number, where: string, multiline = false): string {
  assert(typeof value === 'string', `${where} must be a string`)
  const normalized = multiline ? value.replace(/\r\n?/g, '\n') : value
  assert(!BIDI_OR_INVISIBLE_RE.test(normalized), `${where} contains disallowed invisible/BiDi control characters`)
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i)
    if (multiline && code === 10) continue
    assert(code >= 32 && code !== 127 && code !== 0x2028 && code !== 0x2029, `${where} contains control characters`)
  }
  const trimmedVisible = normalized.replace(/[\s\u200d\ufe0e\ufe0f]/g, '')
  assert(trimmedVisible.length > 0 && normalized.length <= maxLen, `${where} must be 1–${maxLen} visible characters`)
  return normalized
}

function assertHex(value: unknown, where: string): string {
  assert(typeof value === 'string' && HEX_RE.test(value), `${where} must be a 6-digit hex color like #e8c770`)
  return value.toLowerCase()
}

function assertFiniteNumber(value: unknown, min: number, max: number, where: string, exclusiveMin = false): number {
  assert(typeof value === 'number' && Number.isFinite(value), `${where} must be a finite number`)
  if (exclusiveMin) {
    assert(value > min && value <= max, `${where} must be in (${min}, ${max}]`)
  } else {
    assert(value >= min && value <= max, `${where} must be in [${min}, ${max}]`)
  }
  return value
}

function assertInt(value: unknown, min: number, max: number, where: string): number {
  const n = assertFiniteNumber(value, min, max, where)
  assert(Number.isInteger(n), `${where} must be an integer`)
  return n
}

function assertChoice<T extends string>(value: unknown, options: readonly T[], where: string): T {
  assert(typeof value === 'string' && (options as readonly string[]).includes(value), `${where} must be one of: ${options.join(', ')}`)
  return value as T
}

function assertVec2(value: unknown, where: string): Vec2 {
  assert(Array.isArray(value) && value.length === 2, `${where} must be [x, y]`)
  return [
    assertFiniteNumber(value[0], -100, 100, `${where}[0]`),
    assertFiniteNumber(value[1], -100, 100, `${where}[1]`),
  ]
}

function assertVec3(value: unknown, where: string, min = -100, max = 100): Vec3 {
  assert(Array.isArray(value) && value.length === 3, `${where} must be [x, y, z]`)
  return [
    assertFiniteNumber(value[0], min, max, `${where}[0]`),
    assertFiniteNumber(value[1], min, max, `${where}[1]`),
    assertFiniteNumber(value[2], min, max, `${where}[2]`),
  ]
}

function assertScale(value: unknown, where: string): Vec3 | number {
  if (typeof value === 'number') {
    return assertFiniteNumber(value, 0, 20, where, true)
  }
  assert(Array.isArray(value) && value.length === 3, `${where} must be a positive number or [sx, sy, sz]`)
  return [
    assertFiniteNumber(value[0], 0, 20, `${where}[0]`, true),
    assertFiniteNumber(value[1], 0, 20, `${where}[1]`, true),
    assertFiniteNumber(value[2], 0, 20, `${where}[2]`, true),
  ]
}

function validateMaterial(raw: unknown, where: string): MaterialSpec {
  const obj = assertAllowedKeys(
    raw,
    [
      'color',
      'roughness',
      'metalness',
      'emissive',
      'emissiveIntensity',
      'opacity',
      'transmission',
      'ior',
      'clearcoat',
      'flatShading',
      'doubleSided',
      'vertexColors',
    ],
    where,
  )
  const out: MaterialSpec = { color: assertHex(obj.color, `${where}.color`) }
  if (obj.roughness !== undefined) out.roughness = assertFiniteNumber(obj.roughness, 0, 1, `${where}.roughness`)
  if (obj.metalness !== undefined) out.metalness = assertFiniteNumber(obj.metalness, 0, 1, `${where}.metalness`)
  if (obj.emissive !== undefined) out.emissive = assertHex(obj.emissive, `${where}.emissive`)
  if (obj.emissiveIntensity !== undefined)
    out.emissiveIntensity = assertFiniteNumber(obj.emissiveIntensity, 0, 4, `${where}.emissiveIntensity`)
  if (obj.opacity !== undefined) out.opacity = assertFiniteNumber(obj.opacity, 0.05, 1, `${where}.opacity`)
  if (obj.transmission !== undefined) out.transmission = assertFiniteNumber(obj.transmission, 0, 1, `${where}.transmission`)
  if (obj.ior !== undefined) out.ior = assertFiniteNumber(obj.ior, 1, 2.33, `${where}.ior`)
  if (obj.clearcoat !== undefined) out.clearcoat = assertFiniteNumber(obj.clearcoat, 0, 1, `${where}.clearcoat`)
  if (obj.flatShading !== undefined) {
    assert(typeof obj.flatShading === 'boolean', `${where}.flatShading must be a boolean`)
    out.flatShading = obj.flatShading
  }
  if (obj.doubleSided !== undefined) {
    assert(typeof obj.doubleSided === 'boolean', `${where}.doubleSided must be a boolean`)
    out.doubleSided = obj.doubleSided
  }
  if (obj.vertexColors !== undefined) {
    assert(typeof obj.vertexColors === 'boolean', `${where}.vertexColors must be a boolean`)
    out.vertexColors = obj.vertexColors
  }
  return out
}

const COMMON_TRANSFORM_KEYS = ['type', 'name', 'position', 'rotation', 'scale'] as const

function extractTransform(obj: Record<string, unknown>, where: string) {
  const out: { name?: string; position?: Vec3; rotation?: Vec3; scale?: Vec3 | number } = {}
  if (obj.name !== undefined) out.name = assertText(obj.name, 48, `${where}.name`)
  if (obj.position !== undefined) out.position = assertVec3(obj.position, `${where}.position`)
  if (obj.rotation !== undefined) out.rotation = assertVec3(obj.rotation, `${where}.rotation`, -Math.PI * 4, Math.PI * 4)
  if (obj.scale !== undefined) out.scale = assertScale(obj.scale, `${where}.scale`)
  return out
}

function validateModelNode(raw: unknown, where: string, depth: number, counter: { count: number }): ModelNode {
  assert(depth <= MAX_NODE_DEPTH, `${where} exceeds maximum nesting depth (${MAX_NODE_DEPTH})`)
  counter.count++
  assert(counter.count <= MAX_NODES_PER_MODEL, `${where} exceeds maximum node count (${MAX_NODES_PER_MODEL})`)
  assert(isPlainObject(raw), `${where} must be an object`)
  const type = raw.type
  assert(typeof type === 'string', `${where}.type is required`)

  switch (type) {
    case 'group': {
      const obj = assertAllowedKeys(raw, [...COMMON_TRANSFORM_KEYS, 'children'], where)
      assert(Array.isArray(obj.children) && obj.children.length >= 1 && obj.children.length <= 48, `${where}.children must have 1–48 items`)
      return {
        type: 'group',
        ...extractTransform(obj, where),
        children: obj.children.map((c, idx) => validateModelNode(c, `${where}.children[${idx}]`, depth + 1, counter)),
      }
    }
    case 'radialArray': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'count', 'radius', 'startAngle', 'arc', 'faceOutward', 'tilt', 'yStep', 'children'],
        where,
      )
      assert(Array.isArray(obj.children) && obj.children.length >= 1 && obj.children.length <= 24, `${where}.children must have 1–24 items`)
      if (obj.faceOutward !== undefined) assert(typeof obj.faceOutward === 'boolean', `${where}.faceOutward must be boolean`)
      return {
        type: 'radialArray',
        ...extractTransform(obj, where),
        count: assertInt(obj.count, 2, 48, `${where}.count`),
        radius: assertFiniteNumber(obj.radius, 0, 10, `${where}.radius`),
        ...(obj.startAngle !== undefined ? { startAngle: assertFiniteNumber(obj.startAngle, -6.29, 6.29, `${where}.startAngle`) } : {}),
        ...(obj.arc !== undefined ? { arc: assertFiniteNumber(obj.arc, 0, 6.29, `${where}.arc`, true) } : {}),
        ...(obj.faceOutward !== undefined ? { faceOutward: obj.faceOutward } : {}),
        ...(obj.tilt !== undefined ? { tilt: assertFiniteNumber(obj.tilt, -3.15, 3.15, `${where}.tilt`) } : {}),
        ...(obj.yStep !== undefined ? { yStep: assertFiniteNumber(obj.yStep, -2, 2, `${where}.yStep`) } : {}),
        children: obj.children.map((c, idx) => validateModelNode(c, `${where}.children[${idx}]`, depth + 1, counter)),
      }
    }
    case 'spiralArray': {
      const obj = assertAllowedKeys(
        raw,
        [
          ...COMMON_TRANSFORM_KEYS,
          'count',
          'height',
          'radiusBottom',
          'radiusTop',
          'turns',
          'startAngle',
          'scaleStart',
          'scaleEnd',
          'tiltOutward',
          'faceOutward',
          'children',
        ],
        where,
      )
      assert(Array.isArray(obj.children) && obj.children.length >= 1 && obj.children.length <= 24, `${where}.children must have 1–24 items`)
      if (obj.faceOutward !== undefined) assert(typeof obj.faceOutward === 'boolean', `${where}.faceOutward must be boolean`)
      return {
        type: 'spiralArray',
        ...extractTransform(obj, where),
        count: assertInt(obj.count, 2, 120, `${where}.count`),
        height: assertFiniteNumber(obj.height, 0, 12, `${where}.height`, true),
        radiusBottom: assertFiniteNumber(obj.radiusBottom, 0, 8, `${where}.radiusBottom`),
        radiusTop: assertFiniteNumber(obj.radiusTop, 0, 8, `${where}.radiusTop`),
        turns: assertFiniteNumber(obj.turns, 0, 24, `${where}.turns`),
        ...(obj.startAngle !== undefined ? { startAngle: assertFiniteNumber(obj.startAngle, -6.29, 6.29, `${where}.startAngle`) } : {}),
        ...(obj.scaleStart !== undefined ? { scaleStart: assertFiniteNumber(obj.scaleStart, 0, 5, `${where}.scaleStart`, true) } : {}),
        ...(obj.scaleEnd !== undefined ? { scaleEnd: assertFiniteNumber(obj.scaleEnd, 0, 5, `${where}.scaleEnd`, true) } : {}),
        ...(obj.tiltOutward !== undefined ? { tiltOutward: assertFiniteNumber(obj.tiltOutward, -3.15, 3.15, `${where}.tiltOutward`) } : {}),
        ...(obj.faceOutward !== undefined ? { faceOutward: obj.faceOutward } : {}),
        children: obj.children.map((c, idx) => validateModelNode(c, `${where}.children[${idx}]`, depth + 1, counter)),
      }
    }
    case 'box': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'width', 'height', 'depth', 'widthSegments', 'heightSegments', 'depthSegments', 'material'],
        where,
      )
      return {
        type: 'box',
        ...extractTransform(obj, where),
        width: assertFiniteNumber(obj.width, 0, 10, `${where}.width`, true),
        height: assertFiniteNumber(obj.height, 0, 10, `${where}.height`, true),
        depth: assertFiniteNumber(obj.depth, 0, 10, `${where}.depth`, true),
        ...(obj.widthSegments !== undefined ? { widthSegments: assertInt(obj.widthSegments, 1, 16, `${where}.widthSegments`) } : {}),
        ...(obj.heightSegments !== undefined ? { heightSegments: assertInt(obj.heightSegments, 1, 16, `${where}.heightSegments`) } : {}),
        ...(obj.depthSegments !== undefined ? { depthSegments: assertInt(obj.depthSegments, 1, 16, `${where}.depthSegments`) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'sphere': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'radius', 'widthSegments', 'heightSegments', 'phiStart', 'phiLength', 'thetaStart', 'thetaLength', 'material'],
        where,
      )
      return {
        type: 'sphere',
        ...extractTransform(obj, where),
        radius: assertFiniteNumber(obj.radius, 0, 10, `${where}.radius`, true),
        ...(obj.widthSegments !== undefined ? { widthSegments: assertInt(obj.widthSegments, 4, 48, `${where}.widthSegments`) } : {}),
        ...(obj.heightSegments !== undefined ? { heightSegments: assertInt(obj.heightSegments, 3, 32, `${where}.heightSegments`) } : {}),
        ...(obj.phiStart !== undefined ? { phiStart: assertFiniteNumber(obj.phiStart, -6.29, 6.29, `${where}.phiStart`) } : {}),
        ...(obj.phiLength !== undefined ? { phiLength: assertFiniteNumber(obj.phiLength, 0, 6.29, `${where}.phiLength`, true) } : {}),
        ...(obj.thetaStart !== undefined ? { thetaStart: assertFiniteNumber(obj.thetaStart, 0, 3.15, `${where}.thetaStart`) } : {}),
        ...(obj.thetaLength !== undefined ? { thetaLength: assertFiniteNumber(obj.thetaLength, 0, 3.15, `${where}.thetaLength`, true) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'ellipsoid': {
      const obj = assertAllowedKeys(raw, [...COMMON_TRANSFORM_KEYS, 'rx', 'ry', 'rz', 'segments', 'material'], where)
      return {
        type: 'ellipsoid',
        ...extractTransform(obj, where),
        rx: assertFiniteNumber(obj.rx, 0, 10, `${where}.rx`, true),
        ry: assertFiniteNumber(obj.ry, 0, 10, `${where}.ry`, true),
        rz: assertFiniteNumber(obj.rz, 0, 10, `${where}.rz`, true),
        ...(obj.segments !== undefined ? { segments: assertInt(obj.segments, 6, 36, `${where}.segments`) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'cylinder': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'radiusTop', 'radiusBottom', 'height', 'radialSegments', 'openEnded', 'material'],
        where,
      )
      const rt = assertFiniteNumber(obj.radiusTop, 0, 10, `${where}.radiusTop`)
      const rb = assertFiniteNumber(obj.radiusBottom, 0, 10, `${where}.radiusBottom`)
      assert(rt > 0 || rb > 0, `${where}: radiusTop and radiusBottom cannot both be 0`)
      if (obj.openEnded !== undefined) assert(typeof obj.openEnded === 'boolean', `${where}.openEnded must be boolean`)
      return {
        type: 'cylinder',
        ...extractTransform(obj, where),
        radiusTop: rt,
        radiusBottom: rb,
        height: assertFiniteNumber(obj.height, 0, 10, `${where}.height`, true),
        ...(obj.radialSegments !== undefined ? { radialSegments: assertInt(obj.radialSegments, 3, 48, `${where}.radialSegments`) } : {}),
        ...(obj.openEnded !== undefined ? { openEnded: obj.openEnded } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'cone': {
      const obj = assertAllowedKeys(raw, [...COMMON_TRANSFORM_KEYS, 'radius', 'height', 'radialSegments', 'openEnded', 'material'], where)
      if (obj.openEnded !== undefined) assert(typeof obj.openEnded === 'boolean', `${where}.openEnded must be boolean`)
      return {
        type: 'cone',
        ...extractTransform(obj, where),
        radius: assertFiniteNumber(obj.radius, 0, 10, `${where}.radius`, true),
        height: assertFiniteNumber(obj.height, 0, 10, `${where}.height`, true),
        ...(obj.radialSegments !== undefined ? { radialSegments: assertInt(obj.radialSegments, 3, 48, `${where}.radialSegments`) } : {}),
        ...(obj.openEnded !== undefined ? { openEnded: obj.openEnded } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'capsule': {
      const obj = assertAllowedKeys(raw, [...COMMON_TRANSFORM_KEYS, 'radius', 'length', 'capSegments', 'radialSegments', 'material'], where)
      return {
        type: 'capsule',
        ...extractTransform(obj, where),
        radius: assertFiniteNumber(obj.radius, 0, 10, `${where}.radius`, true),
        length: assertFiniteNumber(obj.length, 0, 10, `${where}.length`),
        ...(obj.capSegments !== undefined ? { capSegments: assertInt(obj.capSegments, 2, 16, `${where}.capSegments`) } : {}),
        ...(obj.radialSegments !== undefined ? { radialSegments: assertInt(obj.radialSegments, 4, 32, `${where}.radialSegments`) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'torus': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'radius', 'tube', 'radialSegments', 'tubularSegments', 'arc', 'material'],
        where,
      )
      return {
        type: 'torus',
        ...extractTransform(obj, where),
        radius: assertFiniteNumber(obj.radius, 0, 10, `${where}.radius`, true),
        tube: assertFiniteNumber(obj.tube, 0, 5, `${where}.tube`, true),
        ...(obj.radialSegments !== undefined ? { radialSegments: assertInt(obj.radialSegments, 4, 32, `${where}.radialSegments`) } : {}),
        ...(obj.tubularSegments !== undefined ? { tubularSegments: assertInt(obj.tubularSegments, 6, 64, `${where}.tubularSegments`) } : {}),
        ...(obj.arc !== undefined ? { arc: assertFiniteNumber(obj.arc, 0, 6.29, `${where}.arc`, true) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'torusKnot': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'radius', 'tube', 'tubularSegments', 'radialSegments', 'p', 'q', 'material'],
        where,
      )
      return {
        type: 'torusKnot',
        ...extractTransform(obj, where),
        radius: assertFiniteNumber(obj.radius, 0, 10, `${where}.radius`, true),
        tube: assertFiniteNumber(obj.tube, 0, 5, `${where}.tube`, true),
        ...(obj.tubularSegments !== undefined ? { tubularSegments: assertInt(obj.tubularSegments, 12, 96, `${where}.tubularSegments`) } : {}),
        ...(obj.radialSegments !== undefined ? { radialSegments: assertInt(obj.radialSegments, 4, 24, `${where}.radialSegments`) } : {}),
        ...(obj.p !== undefined ? { p: assertInt(obj.p, 1, 8, `${where}.p`) } : {}),
        ...(obj.q !== undefined ? { q: assertInt(obj.q, 1, 8, `${where}.q`) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'polyhedron': {
      const obj = assertAllowedKeys(raw, [...COMMON_TRANSFORM_KEYS, 'shape', 'radius', 'detail', 'material'], where)
      return {
        type: 'polyhedron',
        ...extractTransform(obj, where),
        shape: assertChoice(obj.shape, POLYHEDRON_KINDS, `${where}.shape`),
        radius: assertFiniteNumber(obj.radius, 0, 10, `${where}.radius`, true),
        ...(obj.detail !== undefined ? { detail: assertInt(obj.detail, 0, 3, `${where}.detail`) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'lathe': {
      const obj = assertAllowedKeys(raw, [...COMMON_TRANSFORM_KEYS, 'points', 'segments', 'phiStart', 'phiLength', 'material'], where)
      assert(Array.isArray(obj.points) && obj.points.length >= 2 && obj.points.length <= 64, `${where}.points must have 2–64 [r, y] points`)
      const points: Vec2[] = obj.points.map((pt, idx) => {
        const pair = assertVec2(pt, `${where}.points[${idx}]`)
        assert(pair[0] >= 0, `${where}.points[${idx}][0] (radius) must be >= 0`)
        return pair
      })
      return {
        type: 'lathe',
        ...extractTransform(obj, where),
        points,
        ...(obj.segments !== undefined ? { segments: assertInt(obj.segments, 6, 48, `${where}.segments`) } : {}),
        ...(obj.phiStart !== undefined ? { phiStart: assertFiniteNumber(obj.phiStart, -6.29, 6.29, `${where}.phiStart`) } : {}),
        ...(obj.phiLength !== undefined ? { phiLength: assertFiniteNumber(obj.phiLength, 0, 6.29, `${where}.phiLength`, true) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'extrude': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'outline', 'holes', 'depth', 'bevel', 'curveSegments', 'material'],
        where,
      )
      assert(Array.isArray(obj.outline) && obj.outline.length >= 3 && obj.outline.length <= 128, `${where}.outline must have 3–128 [x, y] points`)
      const outline = obj.outline.map((pt, idx) => assertVec2(pt, `${where}.outline[${idx}]`))
      let holes: Vec2[][] | undefined
      if (obj.holes !== undefined) {
        assert(Array.isArray(obj.holes) && obj.holes.length <= 8, `${where}.holes may have at most 8 contours`)
        holes = obj.holes.map((h, hi) => {
          assert(Array.isArray(h) && h.length >= 3 && h.length <= 64, `${where}.holes[${hi}] must have 3–64 [x, y] points`)
          return h.map((pt, pi) => assertVec2(pt, `${where}.holes[${hi}][${pi}]`))
        })
      }
      let bevel: { enabled?: boolean; thickness?: number; size?: number; segments?: number } | undefined
      if (obj.bevel !== undefined) {
        const b = assertAllowedKeys(obj.bevel, ['enabled', 'thickness', 'size', 'segments'], `${where}.bevel`)
        bevel = {}
        if (b.enabled !== undefined) {
          assert(typeof b.enabled === 'boolean', `${where}.bevel.enabled must be boolean`)
          bevel.enabled = b.enabled
        }
        if (b.thickness !== undefined) bevel.thickness = assertFiniteNumber(b.thickness, 0, 2, `${where}.bevel.thickness`)
        if (b.size !== undefined) bevel.size = assertFiniteNumber(b.size, 0, 2, `${where}.bevel.size`)
        if (b.segments !== undefined) bevel.segments = assertInt(b.segments, 1, 6, `${where}.bevel.segments`)
      }
      return {
        type: 'extrude',
        ...extractTransform(obj, where),
        outline,
        ...(holes ? { holes } : {}),
        depth: assertFiniteNumber(obj.depth, 0, 10, `${where}.depth`, true),
        ...(bevel ? { bevel } : {}),
        ...(obj.curveSegments !== undefined ? { curveSegments: assertInt(obj.curveSegments, 4, 32, `${where}.curveSegments`) } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'tube': {
      const obj = assertAllowedKeys(
        raw,
        [...COMMON_TRANSFORM_KEYS, 'points', 'radius', 'tubularSegments', 'radialSegments', 'closed', 'material'],
        where,
      )
      assert(Array.isArray(obj.points) && obj.points.length >= 2 && obj.points.length <= 64, `${where}.points must have 2–64 [x, y, z] points`)
      if (obj.closed !== undefined) assert(typeof obj.closed === 'boolean', `${where}.closed must be boolean`)
      return {
        type: 'tube',
        ...extractTransform(obj, where),
        points: obj.points.map((pt, idx) => assertVec3(pt, `${where}.points[${idx}]`)),
        radius: assertFiniteNumber(obj.radius, 0, 2, `${where}.radius`, true),
        ...(obj.tubularSegments !== undefined ? { tubularSegments: assertInt(obj.tubularSegments, 4, 96, `${where}.tubularSegments`) } : {}),
        ...(obj.radialSegments !== undefined ? { radialSegments: assertInt(obj.radialSegments, 3, 24, `${where}.radialSegments`) } : {}),
        ...(obj.closed !== undefined ? { closed: obj.closed } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    case 'mesh': {
      const obj = assertAllowedKeys(raw, [...COMMON_TRANSFORM_KEYS, 'vertices', 'indices', 'normals', 'colors', 'material'], where)
      assert(
        Array.isArray(obj.vertices) &&
          obj.vertices.length >= 9 &&
          obj.vertices.length <= MAX_CUSTOM_VERTICES * 3 &&
          obj.vertices.length % 3 === 0,
        `${where}.vertices must be a flat array of 3D coordinates (multiple of 3, at least 3 vertices, max ${MAX_CUSTOM_VERTICES})`,
      )
      const vertices = obj.vertices.map((v, idx) => assertFiniteNumber(v, -100, 100, `${where}.vertices[${idx}]`))
      const vertexCount = vertices.length / 3
      let indices: number[] | undefined
      if (obj.indices !== undefined) {
        assert(
          Array.isArray(obj.indices) &&
            obj.indices.length >= 3 &&
            obj.indices.length <= MAX_CUSTOM_INDICES &&
            obj.indices.length % 3 === 0,
          `${where}.indices must be a multiple of 3 (triangles) with 3–${MAX_CUSTOM_INDICES} entries`,
        )
        indices = obj.indices.map((i, idx) => assertInt(i, 0, vertexCount - 1, `${where}.indices[${idx}]`))
      } else {
        assert(vertexCount % 3 === 0, `${where}.vertices without indices must contain complete triangles (vertex count multiple of 3)`)
      }
      let normals: number[] | undefined
      if (obj.normals !== undefined) {
        assert(Array.isArray(obj.normals) && obj.normals.length === vertices.length, `${where}.normals must match vertices length`)
        normals = obj.normals.map((v, idx) => assertFiniteNumber(v, -2, 2, `${where}.normals[${idx}]`))
      }
      let colors: number[] | undefined
      if (obj.colors !== undefined) {
        assert(Array.isArray(obj.colors) && obj.colors.length === vertices.length, `${where}.colors must match vertices length (RGB per vertex)`)
        colors = obj.colors.map((v, idx) => assertFiniteNumber(v, 0, 1, `${where}.colors[${idx}]`))
      }
      return {
        type: 'mesh',
        ...extractTransform(obj, where),
        vertices,
        ...(indices ? { indices } : {}),
        ...(normals ? { normals } : {}),
        ...(colors ? { colors } : {}),
        material: validateMaterial(obj.material, `${where}.material`),
      }
    }
    default:
      throw new Error(`${where}.type "${type}" is not supported`)
  }
}

function validateModel(raw: unknown, where: string): GiftModelSpec {
  assert(isPlainObject(raw), `${where} must be an object`)
  const kind = raw.kind
  assert(kind === 'procedural' || kind === 'glb', `${where}.kind must be "procedural" or "glb"`)

  if (kind === 'procedural') {
    const obj = assertAllowedKeys(raw, ['kind', 'parts', 'idleAnimation', 'scale', 'rotation'], where)
    assert(Array.isArray(obj.parts) && obj.parts.length >= 1 && obj.parts.length <= 64, `${where}.parts must have 1–64 nodes`)
    const counter = { count: 0 }
    return {
      kind: 'procedural',
      parts: obj.parts.map((p, idx) => validateModelNode(p, `${where}.parts[${idx}]`, 1, counter)),
      idleAnimation: obj.idleAnimation !== undefined ? assertChoice(obj.idleAnimation, IDLE_ANIMATIONS, `${where}.idleAnimation`) : 'spin',
      ...(obj.scale !== undefined ? { scale: assertFiniteNumber(obj.scale, 0, 4, `${where}.scale`, true) } : {}),
      ...(obj.rotation !== undefined ? { rotation: assertVec3(obj.rotation, `${where}.rotation`, -Math.PI * 4, Math.PI * 4) } : {}),
    }
  }

  const obj = assertAllowedKeys(raw, ['kind', 'src', 'dataBase64', 'idleAnimation', 'scale', 'rotation'], where)
  assert(obj.src !== undefined || obj.dataBase64 !== undefined, `${where} (glb) requires either "src" or "dataBase64"`)
  const out: GiftModelSpec = {
    kind: 'glb',
    idleAnimation: obj.idleAnimation !== undefined ? assertChoice(obj.idleAnimation, IDLE_ANIMATIONS, `${where}.idleAnimation`) : 'spin',
  }
  if (obj.src !== undefined) {
    const src = assertText(obj.src, 240, `${where}.src`)
    assert(!/^[a-zA-Z]+:\/\//.test(src) && !src.startsWith('//'), `${where}.src must be a local relative .glb path, never a remote URL`)
    assert(src.toLowerCase().endsWith('.glb'), `${where}.src must end with .glb`)
    out.src = src
  }
  if (obj.dataBase64 !== undefined) {
    assert(
      typeof obj.dataBase64 === 'string' &&
        obj.dataBase64.length >= 16 &&
        obj.dataBase64.length <= 6_000_000 &&
        /^[A-Za-z0-9+/=]+$/.test(obj.dataBase64),
      `${where}.dataBase64 must be valid base64`,
    )
    out.dataBase64 = obj.dataBase64
  }
  if (obj.scale !== undefined) out.scale = assertFiniteNumber(obj.scale, 0, 4, `${where}.scale`, true)
  if (obj.rotation !== undefined) out.rotation = assertVec3(obj.rotation, `${where}.rotation`, -Math.PI * 4, Math.PI * 4)
  return out
}

function slugifyId(title: string, index: number): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28)
  return ascii ? `${ascii}-${index + 1}` : `gift-${index + 1}`
}

export function validateAndResolveRecipe(raw: unknown): ResolvedRecipe {
  const root = assertAllowedKeys(
    raw,
    ['schemaVersion', 'meta', 'scene', 'tree', 'lighting', 'decorations', 'wrapping', 'gifts'],
    'recipe',
  )
  if (root.schemaVersion !== undefined) {
    assert(root.schemaVersion === '1.0', 'recipe.schemaVersion must be "1.0"')
  }

  const sceneId: SceneId = root.scene !== undefined ? assertChoice(root.scene, SCENE_IDS, 'recipe.scene') : 'nordic-night'
  const preset = SCENE_PRESETS[sceneId]

  const metaObj = assertAllowedKeys(
    root.meta,
    ['title', 'subtitle', 'recipient', 'sender', 'dateLabel', 'locationLabel', 'language', 'allowCustomize'],
    'recipe.meta',
  )
  if (metaObj.allowCustomize !== undefined) {
    assert(typeof metaObj.allowCustomize === 'boolean', 'recipe.meta.allowCustomize must be boolean')
  }
  const meta: ResolvedMetaConfig = {
    title: assertText(metaObj.title, 64, 'recipe.meta.title'),
    subtitle: metaObj.subtitle !== undefined ? assertText(metaObj.subtitle, 80, 'recipe.meta.subtitle') : 'Winter Keepsakes',
    recipient: metaObj.recipient !== undefined ? assertText(metaObj.recipient, 40, 'recipe.meta.recipient') : '',
    sender: assertText(metaObj.sender, 40, 'recipe.meta.sender'),
    dateLabel: metaObj.dateLabel !== undefined ? assertText(metaObj.dateLabel, 32, 'recipe.meta.dateLabel') : 'DEC 2026',
    locationLabel: metaObj.locationLabel !== undefined ? assertText(metaObj.locationLabel, 32, 'recipe.meta.locationLabel') : 'WORKSHOP',
    language: metaObj.language !== undefined ? assertChoice(metaObj.language, LANGUAGES, 'recipe.meta.language') : 'zh-Hans',
    allowCustomize: metaObj.allowCustomize !== undefined ? metaObj.allowCustomize : true,
  }

  const treeObj = root.tree !== undefined
    ? assertAllowedKeys(
        root.tree,
        [
          'morphology',
          'height',
          'tiers',
          'fullness',
          'snowDusting',
          'foliageColors',
          'trunkColor',
          'topper',
          'topperColor',
          'seed',
          'body',
          'topperModel',
          'plinthModel',
          'giftMount',
          'envelopeProfile',
        ],
        'recipe.tree',
      )
    : {}
  const morphology = treeObj.morphology !== undefined ? assertChoice(treeObj.morphology, TREE_MORPHOLOGIES, 'recipe.tree.morphology') : 'classic'
  const morphDefaults = MORPHOLOGY_PARAMS[morphology]
  const height = treeObj.height !== undefined ? assertFiniteNumber(treeObj.height, 4.2, 8.0, 'recipe.tree.height') : morphDefaults.defaultHeight
  const tiers = treeObj.tiers !== undefined ? assertInt(treeObj.tiers, 5, 12, 'recipe.tree.tiers') : morphDefaults.defaultTiers
  const fullness = treeObj.fullness !== undefined ? assertFiniteNumber(treeObj.fullness, 0.7, 1.35, 'recipe.tree.fullness') : 1.0
  const snowDusting =
    treeObj.snowDusting !== undefined ? assertFiniteNumber(treeObj.snowDusting, 0, 1, 'recipe.tree.snowDusting') : preset.snowDusting
  let foliageColors = [...preset.foliageColors]
  if (treeObj.foliageColors !== undefined) {
    assert(
      Array.isArray(treeObj.foliageColors) && treeObj.foliageColors.length >= 1 && treeObj.foliageColors.length <= 8,
      'recipe.tree.foliageColors must have 1–8 hex colors',
    )
    foliageColors = treeObj.foliageColors.map((c, idx) => assertHex(c, `recipe.tree.foliageColors[${idx}]`))
  }
  const trunkColor = treeObj.trunkColor !== undefined ? assertHex(treeObj.trunkColor, 'recipe.tree.trunkColor') : preset.trunkColor
  const topper = treeObj.topper !== undefined ? assertChoice(treeObj.topper, TOPPER_STYLES, 'recipe.tree.topper') : preset.topper
  const topperColor = treeObj.topperColor !== undefined ? assertHex(treeObj.topperColor, 'recipe.tree.topperColor') : preset.topperColor
  const seed = treeObj.seed !== undefined ? assertInt(treeObj.seed, 1, 2147483647, 'recipe.tree.seed') : 20261225
  const giftMount =
    treeObj.giftMount !== undefined ? assertChoice(treeObj.giftMount, GIFT_MOUNT_MODES, 'recipe.tree.giftMount') : 'hanging'
  const body = treeObj.body !== undefined ? validateModel(treeObj.body, 'recipe.tree.body') : undefined
  const topperModel = treeObj.topperModel !== undefined ? validateModel(treeObj.topperModel, 'recipe.tree.topperModel') : undefined
  const plinthModel = treeObj.plinthModel !== undefined ? validateModel(treeObj.plinthModel, 'recipe.tree.plinthModel') : undefined

  let envelopeProfile: Vec2[] | undefined
  if (treeObj.envelopeProfile !== undefined) {
    assert(
      Array.isArray(treeObj.envelopeProfile) && treeObj.envelopeProfile.length >= 2 && treeObj.envelopeProfile.length <= 48,
      'recipe.tree.envelopeProfile must have 2–48 [y, radius] pairs',
    )
    envelopeProfile = treeObj.envelopeProfile.map((pt, idx) => {
      const pair = assertVec2(pt, `recipe.tree.envelopeProfile[${idx}]`)
      assert(pair[0] >= 0 && pair[1] > 0, `recipe.tree.envelopeProfile[${idx}] requires y >= 0 and radius > 0`)
      return pair
    })
    envelopeProfile.sort((a, b) => a[0] - b[0])
  } else if (body && body.kind === 'procedural') {
    // Automatically sample the real 3D silhouette of the original tree sculpture!
    const compiledTree = compileProceduralModel(body, { targetHeight: height - 0.15, maxTriangles: MAX_TREE_TRIANGLES })
    envelopeProfile = sampleRadialEnvelope(compiledTree.root, 0.3, 20)
    disposeObject3D(compiledTree.root)
  }

  const tierSpecs = buildTreeTiers({ morphology, height, tiers, fullness })
  const tree: ResolvedTreeConfig = {
    morphology,
    height,
    tiers,
    fullness,
    snowDusting,
    foliageColors,
    trunkColor,
    topper,
    topperColor,
    seed,
    tierSpecs,
    giftMount,
    ...(body ? { body } : {}),
    ...(topperModel ? { topperModel } : {}),
    ...(plinthModel ? { plinthModel } : {}),
    ...(envelopeProfile ? { envelopeProfile } : {}),
  }

  const lightObj = root.lighting !== undefined
    ? assertAllowedKeys(root.lighting, ['fairyLights', 'lightColors', 'twinkleSpeed', 'garland', 'garlandColor', 'exposure'], 'recipe.lighting')
    : {}
  if (lightObj.fairyLights !== undefined) assert(typeof lightObj.fairyLights === 'boolean', 'recipe.lighting.fairyLights must be boolean')
  if (lightObj.garland !== undefined) assert(typeof lightObj.garland === 'boolean', 'recipe.lighting.garland must be boolean')
  let lightColors = [...preset.lightColors]
  if (lightObj.lightColors !== undefined) {
    assert(
      Array.isArray(lightObj.lightColors) && lightObj.lightColors.length >= 1 && lightObj.lightColors.length <= 8,
      'recipe.lighting.lightColors must have 1–8 hex colors',
    )
    lightColors = lightObj.lightColors.map((c, idx) => assertHex(c, `recipe.lighting.lightColors[${idx}]`))
  }
  const lighting: ResolvedLightingConfig = {
    fairyLights: lightObj.fairyLights !== undefined ? lightObj.fairyLights : true,
    lightColors,
    twinkleSpeed: lightObj.twinkleSpeed !== undefined ? assertFiniteNumber(lightObj.twinkleSpeed, 0, 4, 'recipe.lighting.twinkleSpeed') : 1.0,
    garland: lightObj.garland !== undefined ? lightObj.garland : true,
    garlandColor: lightObj.garlandColor !== undefined ? assertHex(lightObj.garlandColor, 'recipe.lighting.garlandColor') : preset.garlandColor,
    exposure: lightObj.exposure !== undefined ? assertFiniteNumber(lightObj.exposure, 0.7, 1.6, 'recipe.lighting.exposure') : preset.exposure,
  }

  const decoObj = root.decorations !== undefined
    ? assertAllowedKeys(root.decorations, ['ornamentCount', 'ornamentColors', 'ornamentFinish', 'snowfall', 'snowDensity'], 'recipe.decorations')
    : {}
  if (decoObj.snowfall !== undefined) assert(typeof decoObj.snowfall === 'boolean', 'recipe.decorations.snowfall must be boolean')
  let ornamentColors = [...preset.ornamentColors]
  if (decoObj.ornamentColors !== undefined) {
    assert(
      Array.isArray(decoObj.ornamentColors) && decoObj.ornamentColors.length >= 1 && decoObj.ornamentColors.length <= 10,
      'recipe.decorations.ornamentColors must have 1–10 hex colors',
    )
    ornamentColors = decoObj.ornamentColors.map((c, idx) => assertHex(c, `recipe.decorations.ornamentColors[${idx}]`))
  }
  const decorations: ResolvedDecorationsConfig = {
    ornamentCount: decoObj.ornamentCount !== undefined ? assertInt(decoObj.ornamentCount, 0, 120, 'recipe.decorations.ornamentCount') : 52,
    ornamentColors,
    ornamentFinish:
      decoObj.ornamentFinish !== undefined
        ? assertChoice(decoObj.ornamentFinish, ORNAMENT_FINISHES, 'recipe.decorations.ornamentFinish')
        : preset.ornamentFinish,
    snowfall: decoObj.snowfall !== undefined ? decoObj.snowfall : true,
    snowDensity: decoObj.snowDensity !== undefined ? assertInt(decoObj.snowDensity, 0, 300, 'recipe.decorations.snowDensity') : preset.snowDensity,
  }

  const wrapObj = root.wrapping !== undefined
    ? assertAllowedKeys(root.wrapping, ['defaultPattern', 'palette'], 'recipe.wrapping')
    : {}
  const defaultPattern =
    wrapObj.defaultPattern !== undefined ? assertChoice(wrapObj.defaultPattern, WRAP_PATTERNS, 'recipe.wrapping.defaultPattern') : undefined
  let wrappingPalette = preset.wrappingPalette.map(entry => ({
    boxColor: entry.boxColor,
    ribbonColor: entry.ribbonColor,
    pattern: defaultPattern ?? entry.pattern,
  }))
  if (wrapObj.palette !== undefined) {
    assert(Array.isArray(wrapObj.palette) && wrapObj.palette.length >= 1 && wrapObj.palette.length <= 12, 'recipe.wrapping.palette must have 1–12 entries')
    wrappingPalette = wrapObj.palette.map((entry, idx) => {
      const e = assertAllowedKeys(entry, ['boxColor', 'ribbonColor', 'pattern'], `recipe.wrapping.palette[${idx}]`)
      return {
        boxColor: assertHex(e.boxColor, `recipe.wrapping.palette[${idx}].boxColor`),
        ribbonColor: assertHex(e.ribbonColor, `recipe.wrapping.palette[${idx}].ribbonColor`),
        pattern:
          e.pattern !== undefined
            ? assertChoice(e.pattern, WRAP_PATTERNS, `recipe.wrapping.palette[${idx}].pattern`)
            : (defaultPattern ?? 'solid'),
      }
    })
  }

  assert(Array.isArray(root.gifts) && root.gifts.length >= 1 && root.gifts.length <= MAX_GIFTS, `recipe.gifts must contain 1–${MAX_GIFTS} gifts`)
  const rawGifts = root.gifts
  const seenIds = new Set<string>()
  const normalizedGifts: Array<{
    id: string
    title: string
    note: string
    wrapping: { boxColor: string; ribbonColor: string; pattern: (typeof WRAP_PATTERNS)[number]; size: number }
    placement?: { angle?: number; y?: number; pinned?: boolean }
    model: GiftModelSpec
  }> = rawGifts.map((rawGift, idx) => {
    const where = `recipe.gifts[${idx}]`
    const g = assertAllowedKeys(rawGift, ['id', 'title', 'note', 'wrapping', 'placement', 'model'], where)
    const title = assertText(g.title, 64, `${where}.title`)
    const note = assertText(g.note, 1800, `${where}.note`, true)
    let id: string
    if (g.id !== undefined) {
      assert(typeof g.id === 'string' && ID_RE.test(g.id), `${where}.id must match ^[a-zA-Z0-9_-]{1,40}$`)
      id = g.id
    } else {
      id = slugifyId(title, idx)
    }
    assert(!seenIds.has(id), `Duplicate gift id "${id}"`)
    seenIds.add(id)

    const fallbackWrap = wrappingPalette[idx % wrappingPalette.length]
    const wObj = g.wrapping !== undefined ? assertAllowedKeys(g.wrapping, ['boxColor', 'ribbonColor', 'pattern', 'size'], `${where}.wrapping`) : {}
    const defaultSize = Math.max(0.38, Math.min(0.55, 0.56 - rawGifts.length * 0.008))
    const wrapping = {
      boxColor: wObj.boxColor !== undefined ? assertHex(wObj.boxColor, `${where}.wrapping.boxColor`) : fallbackWrap.boxColor,
      ribbonColor: wObj.ribbonColor !== undefined ? assertHex(wObj.ribbonColor, `${where}.wrapping.ribbonColor`) : fallbackWrap.ribbonColor,
      pattern: wObj.pattern !== undefined ? assertChoice(wObj.pattern, WRAP_PATTERNS, `${where}.wrapping.pattern`) : fallbackWrap.pattern,
      size: wObj.size !== undefined ? assertFiniteNumber(wObj.size, 0.34, 0.66, `${where}.wrapping.size`) : defaultSize,
    }

    let placement: { angle?: number; y?: number; pinned?: boolean } | undefined
    if (g.placement !== undefined) {
      const pObj = assertAllowedKeys(g.placement, ['angle', 'y', 'pinned'], `${where}.placement`)
      if (pObj.pinned !== undefined) assert(typeof pObj.pinned === 'boolean', `${where}.placement.pinned must be boolean`)
      placement = {
        ...(pObj.angle !== undefined ? { angle: assertFiniteNumber(pObj.angle, -6.29, 6.29, `${where}.placement.angle`) } : {}),
        ...(pObj.y !== undefined ? { y: assertFiniteNumber(pObj.y, 1.1, 6.8, `${where}.placement.y`) } : {}),
        ...(pObj.pinned !== undefined ? { pinned: pObj.pinned } : {}),
      }
    }

    const model = validateModel(g.model, `${where}.model`)
    return { id, title, note, wrapping, placement, model }
  })

  const { placed, diagnostics } = placeGifts(normalizedGifts, tree)

  return {
    schemaVersion: '1.0',
    meta,
    scene: sceneId,
    tree,
    lighting,
    decorations,
    gifts: placed,
    diagnostics,
  }
}

export function isRecipeInput(v: unknown): v is RecipeInput {
  try {
    validateAndResolveRecipe(v)
    return true
  } catch {
    return false
  }
}
