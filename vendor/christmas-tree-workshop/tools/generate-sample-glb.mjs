/**
 * Generates a lightweight, 100% original binary glTF 2.0 (.glb) sample model
 * (a faceted crystal star prism) for examples/assets/crystal-prism.glb.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

function buildFacetedCrystalBuffers() {
  const sides = 6
  const topY = 0.65
  const midY = 0.08
  const lowY = -0.22
  const botY = -0.58
  const midR = 0.34
  const lowR = 0.28

  const positions = []
  const normals = []

  function pushTri(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len; ny /= len; nz /= len
    positions.push(...a, ...b, ...c)
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz)
  }

  const top = [0, topY, 0]
  const bot = [0, botY, 0]
  const midRing = []
  const lowRing = []
  for (let i = 0; i < sides; i++) {
    const a1 = (i / sides) * Math.PI * 2
    const a2 = ((i + 0.5) / sides) * Math.PI * 2
    midRing.push([Math.cos(a1) * midR, midY, Math.sin(a1) * midR])
    lowRing.push([Math.cos(a2) * lowR, lowY, Math.sin(a2) * lowR])
  }

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides
    // Upper crown facets
    pushTri(top, midRing[next], midRing[i])
    // Middle diamond girdle facets
    pushTri(midRing[i], midRing[next], lowRing[i])
    pushTri(midRing[next], lowRing[next], lowRing[i])
    // Lower pavilion facets
    pushTri(lowRing[i], lowRing[next], bot)
  }

  const posArr = new Float32Array(positions)
  const normArr = new Float32Array(normals)

  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < posArr.length; i += 3) {
    minX = Math.min(minX, posArr[i])
    minY = Math.min(minY, posArr[i + 1])
    minZ = Math.min(minZ, posArr[i + 2])
    maxX = Math.max(maxX, posArr[i])
    maxY = Math.max(maxY, posArr[i + 1])
    maxZ = Math.max(maxZ, posArr[i + 2])
  }

  return {
    posBytes: Buffer.from(posArr.buffer),
    normBytes: Buffer.from(normArr.buffer),
    vertexCount: posArr.length / 3,
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  }
}

export function createSampleCrystalGlb() {
  const { posBytes, normBytes, vertexCount, min, max } = buildFacetedCrystalBuffers()
  const binRaw = Buffer.concat([posBytes, normBytes])
  const binPad = (4 - (binRaw.length % 4)) % 4
  const binChunk = Buffer.concat([binRaw, Buffer.alloc(binPad, 0)])

  const gltf = {
    asset: { version: '2.0', generator: 'christmas-tree-workshop' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'CrystalPrism' }],
    materials: [
      {
        name: 'WinterPrism',
        pbrMetallicRoughness: {
          baseColorFactor: [0.68, 0.91, 0.96, 1.0],
          metallicFactor: 0.25,
          roughnessFactor: 0.16,
        },
        emissiveFactor: [0.06, 0.14, 0.19],
      },
    ],
    meshes: [
      {
        name: 'CrystalPrismMesh',
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1 },
            material: 0,
          },
        ],
      },
    ],
    buffers: [{ byteLength: binChunk.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.length, target: 34962 },
      { buffer: 0, byteOffset: posBytes.length, byteLength: normBytes.length, target: 34962 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: vertexCount,
        type: 'VEC3',
        min,
        max,
      },
      {
        bufferView: 1,
        componentType: 5126,
        count: vertexCount,
        type: 'VEC3',
      },
    ],
  }

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8')
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4
  const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)])

  const totalLength = 12 + 8 + jsonChunk.length + 8 + binChunk.length
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0) // 'glTF'
  header.writeUInt32LE(2, 4)          // version 2
  header.writeUInt32LE(totalLength, 8)

  const jsonHeader = Buffer.alloc(8)
  jsonHeader.writeUInt32LE(jsonChunk.length, 0)
  jsonHeader.writeUInt32LE(0x4e4f534a, 4) // 'JSON'

  const binHeader = Buffer.alloc(8)
  binHeader.writeUInt32LE(binChunk.length, 0)
  binHeader.writeUInt32LE(0x004e4942, 4) // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binChunk])
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const outPath = resolve('examples/assets/crystal-prism.glb')
  await mkdir(dirname(outPath), { recursive: true })
  const buf = createSampleCrystalGlb()
  await writeFile(outPath, buf)
  console.log(`Generated ${outPath} (${buf.length} bytes)`)
}
