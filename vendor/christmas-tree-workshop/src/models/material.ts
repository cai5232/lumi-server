import * as THREE from 'three'
import type { MaterialSpec } from '../recipe/types.ts'

export function buildMaterial(spec: MaterialSpec): THREE.Material {
  const transparent = (spec.opacity !== undefined && spec.opacity < 1) || (spec.transmission !== undefined && spec.transmission > 0)
  const usePhysical =
    (spec.transmission !== undefined && spec.transmission > 0) ||
    (spec.clearcoat !== undefined && spec.clearcoat > 0)

  const common = {
    color: new THREE.Color(spec.color),
    roughness: spec.roughness ?? 0.55,
    metalness: spec.metalness ?? 0.08,
    emissive: spec.emissive ? new THREE.Color(spec.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: spec.emissive ? (spec.emissiveIntensity ?? 0.45) : 0,
    opacity: spec.opacity ?? 1,
    transparent,
    flatShading: spec.flatShading ?? false,
    side: spec.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: spec.vertexColors ?? false,
  }

  if (usePhysical) {
    return new THREE.MeshPhysicalMaterial({
      ...common,
      transmission: spec.transmission ?? 0,
      ior: spec.ior ?? 1.45,
      thickness: spec.transmission ? 0.35 : 0,
      clearcoat: spec.clearcoat ?? 0,
      clearcoatRoughness: 0.16,
    })
  }

  return new THREE.MeshStandardMaterial(common)
}
