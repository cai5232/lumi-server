import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  compileProceduralModel,
  disposeObject3D,
  MAX_MODEL_TRIANGLES,
  MAX_TREE_TRIANGLES,
  sampleRadialEnvelope,
} from '../src/models/procedural.ts'
import { validateGlbBuffer } from '../src/models/glb-loader.ts'
import { createSampleCrystalGlb } from '../tools/generate-sample-glb.mjs'

test('compiles all procedural node types (primitives, lathe, extrude, tube, group, custom vertex mesh) and normalizes bounds', () => {
  const compiled = compileProceduralModel(
    {
      kind: 'procedural',
      parts: [
        { type: 'box', width: 0.4, height: 0.2, depth: 0.4, material: { color: '#7a4e33' } },
        { type: 'sphere', radius: 0.15, position: [0, 0.3, 0], material: { color: '#f2e8d8', clearcoat: 0.8 } },
        { type: 'ellipsoid', rx: 0.2, ry: 0.1, rz: 0.15, position: [0.3, 0.1, 0], material: { color: '#4c7a62' } },
        { type: 'cylinder', radiusTop: 0.1, radiusBottom: 0.12, height: 0.3, position: [-0.3, 0.15, 0], material: { color: '#d8ae58', metalness: 0.8 } },
        { type: 'cone', radius: 0.12, height: 0.25, position: [0, 0.55, 0], material: { color: '#2b5e49', flatShading: true } },
        { type: 'capsule', radius: 0.05, length: 0.1, position: [0.2, 0.4, 0.1], material: { color: '#ffffff' } },
        { type: 'torus', radius: 0.14, tube: 0.025, position: [0, 0.2, 0.2], material: { color: '#e5c16c', metalness: 0.8 } },
        { type: 'torusKnot', radius: 0.08, tube: 0.02, position: [-0.2, 0.4, -0.1], material: { color: '#c95668' } },
        { type: 'polyhedron', shape: 'dodecahedron', radius: 0.1, position: [0.25, 0.4, -0.2], material: { color: '#8ac9e8' } },
        {
          type: 'lathe',
          points: [[0, 0], [0.12, 0], [0.16, 0.15], [0.08, 0.25]],
          position: [0, 0, -0.35],
          material: { color: '#e8d8c0' },
        },
        {
          type: 'extrude',
          outline: [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]],
          holes: [[[-0.04, -0.04], [0.04, -0.04], [0.04, 0.04], [-0.04, 0.04]]],
          depth: 0.05,
          position: [-0.35, 0.3, 0.2],
          material: { color: '#d9a44e' },
        },
        {
          type: 'tube',
          points: [[0, 0, 0], [0.1, 0.2, 0.1], [0.2, 0.3, 0]],
          radius: 0.02,
          material: { color: '#b83848' },
        },
        {
          type: 'group',
          position: [0, 0.1, 0],
          rotation: [0, 0.5, 0],
          children: [
            {
              type: 'mesh',
              name: 'vertex-tetra',
              vertices: [0, 0, 0, 0.2, 0, 0, 0.1, 0, 0.2, 0.1, 0.25, 0.1],
              indices: [0, 1, 2, 0, 1, 3, 1, 2, 3, 2, 0, 3],
              colors: [1, 0.9, 0.8, 0.9, 0.8, 0.7, 0.8, 0.9, 1, 1, 1, 1],
              material: { color: '#ffffff', flatShading: true },
            },
          ],
        },
      ],
    },
    1.0,
  )

  assert.equal(compiled.meshCount, 13)
  assert.ok(compiled.triangleCount > 200 && compiled.triangleCount < MAX_MODEL_TRIANGLES)

  // Normalized bounding box should sit at y ~= 0 with max dimension ~= 1.0
  const box = new THREE.Box3().setFromObject(compiled.root)
  const size = new THREE.Vector3()
  box.getSize(size)
  assert.ok(Math.abs(box.min.y) < 0.01, `Expected base at y=0, got ${box.min.y}`)
  assert.ok(Math.abs(Math.max(size.x, size.y, size.z) - 1.0) < 0.02, `Expected max extent ~1.0, got ${size.toArray()}`)
  disposeObject3D(compiled.root)
})

test('generated sample crystal GLB passes strict binary glTF 2.0 validation', () => {
  const glb = createSampleCrystalGlb()
  const info = validateGlbBuffer(glb)
  assert.equal(info.version, 2)
  assert.equal(info.byteLength, glb.length)
  assert.throws(() => validateGlbBuffer(Buffer.from('not-a-glb-file-at-all')), /Invalid GLB header/)
})

test('compiles radialArray & spiralArray sculptures and samples conical 3D radial envelope', () => {
  const compiled = compileProceduralModel(
    {
      kind: 'procedural',
      parts: [
        {
          type: 'radialArray',
          count: 8,
          radius: 1.5,
          children: [{ type: 'box', width: 0.2, height: 0.2, depth: 0.2, material: { color: '#5eead4' } }],
        },
        {
          type: 'spiralArray',
          count: 20,
          turns: 3.0,
          radiusBottom: 1.6,
          radiusTop: 0.15,
          height: 5.0,
          children: [{ type: 'polyhedron', shape: 'octahedron', radius: 0.2, material: { color: '#fde047' } }],
        },
      ],
    },
    { targetHeight: 5.6, maxTriangles: MAX_TREE_TRIANGLES },
  )

  assert.equal(compiled.meshCount, 28)
  assert.ok(compiled.triangleCount > 100 && compiled.triangleCount < MAX_TREE_TRIANGLES)

  const profile = sampleRadialEnvelope(compiled.root, 0.3, 14)
  assert.ok(profile.length >= 10)
  // Bottom should be wider than top for a conical spiral
  assert.ok(profile[1][1] > profile[profile.length - 1][1], `Expected conical taper, got ${JSON.stringify(profile)}`)
  disposeObject3D(compiled.root)
})
