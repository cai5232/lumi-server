import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import type { GlbModelSpec } from '../recipe/types.ts'
import { normalizeModelObject } from './procedural.ts'

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

/**
 * Validates the 12-byte binary glTF 2.0 (GLB) header:
 * magic === 0x46546C67 ('glTF'), version === 2, length <= buffer.byteLength.
 */
export function validateGlbBuffer(buffer: ArrayBuffer | Uint8Array): { version: number; byteLength: number } {
  const view =
    buffer instanceof Uint8Array
      ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : new DataView(buffer)
  if (view.byteLength < 20) {
    throw new Error('GLB file is too small to be a valid binary glTF 2.0 asset')
  }
  const magic = view.getUint32(0, true)
  const version = view.getUint32(4, true)
  const totalLength = view.getUint32(8, true)
  if (magic !== 0x46546c67) {
    throw new Error('Invalid GLB header magic (expected "glTF")')
  }
  if (version !== 2) {
    throw new Error(`Unsupported GLB version ${version} (only glTF 2.0 is supported)`)
  }
  if (totalLength > view.byteLength) {
    throw new Error('Truncated GLB file: declared byte length exceeds actual file size')
  }
  return { version, byteLength: totalLength }
}

/**
 * Loads an embedded base64 GLB asset offline using Three.js GLTFLoader.parse
 * (zero network requests, safe for file:// single-file HTML).
 */
export function loadEmbeddedGlbModel(spec: GlbModelSpec, targetExtent = 0.72, targetHeight?: number): Promise<THREE.Group> {
  if (!spec.dataBase64) {
    return Promise.reject(new Error('GLB model is missing embedded dataBase64 payload'))
  }
  const buffer = base64ToArrayBuffer(spec.dataBase64)
  validateGlbBuffer(buffer)

  const loader = new GLTFLoader()
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      gltf => {
        const scene = gltf.scene || gltf.scenes[0]
        if (!scene) {
          reject(new Error('GLB asset contains no scene'))
          return
        }
        const root = normalizeModelObject(scene, targetExtent, spec.scale ?? 1, spec.rotation, targetHeight)
        resolve(root)
      },
      err => reject(err instanceof Error ? err : new Error(String(err))),
    )
  })
}

/**
 * Exports any Three.js Object3D (procedural, custom vertex mesh, or imported GLB)
 * to a binary glTF 2.0 (.glb) ArrayBuffer completely offline in the browser.
 */
export function exportObjectToGlb(object: THREE.Object3D): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter()
  const exportScene = new THREE.Scene()
  const clone = object.clone(true)
  exportScene.add(clone)

  return new Promise((resolve, reject) => {
    exporter.parse(
      exportScene,
      result => {
        if (result instanceof ArrayBuffer) {
          resolve(result)
        } else {
          reject(new Error('GLTFExporter returned JSON instead of binary GLB'))
        }
      },
      err => reject(err instanceof Error ? err : new Error(String(err))),
      { binary: true },
    )
  })
}

export function triggerGlbDownload(buffer: ArrayBuffer, filename: string): void {
  const safeName = filename.endsWith('.glb') ? filename : `${filename}.glb`
  const blob = new Blob([buffer], { type: 'model/gltf-binary' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = safeName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
