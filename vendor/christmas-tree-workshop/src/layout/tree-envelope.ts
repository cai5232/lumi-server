import { MORPHOLOGY_PARAMS } from '../recipe/presets.ts'
import type { ResolvedTreeConfig, TreeMorphology, TreeTier, Vec2 } from '../recipe/types.ts'

export interface TreeShapeParams {
  morphology: TreeMorphology
  height: number
  tiers: number
  fullness: number
}

/**
 * Generates overlapping scalloped foliage tiers for the built-in pine tree helper.
 */
export function buildTreeTiers(params: TreeShapeParams): TreeTier[] {
  const morph = MORPHOLOGY_PARAMS[params.morphology]
  const baseY = 0.92
  const spanY = params.height - 0.52
  const baseRadius = params.height * morph.baseRadiusFactor * params.fullness
  const tiers: TreeTier[] = []

  for (let i = 0; i < params.tiers; i++) {
    const t = params.tiers === 1 ? 0 : i / (params.tiers - 1)
    const y = baseY + spanY * (t * 0.85)
    const radiusFactor = Math.pow(1 - t * 0.86, morph.taperPower)
    const r = Math.max(0.28, baseRadius * radiusFactor)
    const h = Math.max(0.78, (spanY / params.tiers) * (2.35 - t * 0.65))
    tiers.push({ y: round3(y), r: round3(r), h: round3(h) })
  }
  return tiers
}

/**
 * Computes the outer foliage envelope radius at vertical height y for preset pine tiers.
 */
export function treeSurfaceRadius(tiers: readonly TreeTier[], y: number): number {
  let maxR = 0
  for (const tier of tiers) {
    if (y >= tier.y - 0.09 && y < tier.y + tier.h) {
      const localFrac = Math.max(0, (y - tier.y) / tier.h)
      const coneR = tier.r * (1 - localFrac)
      if (coneR > maxR) maxR = coneR
    }
  }
  return Math.max(0.08, maxR)
}

/**
 * Linearly interpolates a sampled radial envelope profile [[y, r], ...].
 */
export function profileRadiusAtY(profile: readonly Vec2[], y: number): number {
  if (profile.length === 0) return 0.5
  if (y <= profile[0][0]) return Math.max(0.08, profile[0][1])
  const last = profile[profile.length - 1]
  if (y >= last[0]) return Math.max(0.08, last[1])

  for (let i = 0; i < profile.length - 1; i++) {
    const [y0, r0] = profile[i]
    const [y1, r1] = profile[i + 1]
    if (y >= y0 && y <= y1) {
      const t = y1 === y0 ? 0 : (y - y0) / (y1 - y0)
      return Math.max(0.08, r0 + (r1 - r0) * t)
    }
  }
  return Math.max(0.08, last[1])
}

/**
 * Unified tree surface radius query: uses the real sampled 3D envelope profile
 * when an original custom tree body is present, or the pine tier envelope otherwise.
 */
export function envelopeRadiusAtY(tree: Pick<ResolvedTreeConfig, 'tierSpecs' | 'envelopeProfile'>, y: number): number {
  if (tree.envelopeProfile && tree.envelopeProfile.length >= 2) {
    return profileRadiusAtY(tree.envelopeProfile, y)
  }
  return treeSurfaceRadius(tree.tierSpecs, y)
}

/**
 * Computes the topmost tree apex height (where the topper sits).
 */
export function treeApexY(tiers: readonly TreeTier[], customProfile?: readonly Vec2[], fallbackHeight?: number): number {
  if (customProfile && customProfile.length >= 2) {
    return round3(Math.max(customProfile[customProfile.length - 1][0] + 0.15, fallbackHeight ?? 5.5))
  }
  let apex = 5.5
  for (const tier of tiers) {
    if (tier.y + tier.h > apex) apex = tier.y + tier.h
  }
  return round3(apex)
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}
