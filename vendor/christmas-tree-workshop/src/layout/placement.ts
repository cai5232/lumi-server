import type {
  GiftModelSpec,
  LayoutDiagnostics,
  PlacedGift,
  ResolvedTreeConfig,
  WrapPattern,
} from '../recipe/types.ts'
import { envelopeRadiusAtY, treeApexY } from './tree-envelope.ts'

export interface PlacementCandidate {
  id: string
  title: string
  note: string
  wrapping: {
    boxColor: string
    ribbonColor: string
    pattern: WrapPattern
    size: number
  }
  placement?: {
    angle?: number
    y?: number
    pinned?: boolean
  }
  model: GiftModelSpec
}

interface WorkingSlot {
  candidate: PlacementCandidate
  index: number
  angle: number
  y: number
  size: number
  pinned: boolean
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)) // ~2.39996 rad

function normalizeAngle(a: number): number {
  let out = a % (Math.PI * 2)
  if (out > Math.PI) out -= Math.PI * 2
  if (out < -Math.PI) out += Math.PI * 2
  return out
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}

/**
 * Compute radial distance from the tree axis so the back face of the
 * gift box clears the tree's real 3D silhouette (pine or original sculpture).
 */
export function computeGiftRadius(tree: ResolvedTreeConfig, y: number, boxSize: number): number {
  const depth = boxSize * 0.84
  const halfH = boxSize * 0.42
  const envR = Math.max(
    envelopeRadiusAtY(tree, y),
    envelopeRadiusAtY(tree, y - halfH * 0.75),
    envelopeRadiusAtY(tree, y + halfH * 0.55),
  )
  const clearance = tree.giftMount === 'orbiting' ? 0.34 : tree.giftMount === 'base-ring' ? 0.28 : 0.19
  return envR + depth * 0.55 + clearance
}

/**
 * Effective bounding radius of a gift box (including lid & bow swing envelope)
 * used for 3D pairwise non-overlap enforcement.
 */
export function giftBoundingRadius(boxSize: number): number {
  return boxSize * 0.78
}

function slotPosition(tree: ResolvedTreeConfig, slot: WorkingSlot) {
  const r = computeGiftRadius(tree, slot.y, slot.size)
  return {
    r,
    x: Math.sin(slot.angle) * r,
    y: slot.y,
    z: Math.cos(slot.angle) * r,
  }
}

/**
 * Automatically arranges gift boxes around ANY 3D tree (preset pine or original
 * custom sculpture) using either:
 * - 'hanging' / 'orbiting': area-weighted golden-angle spiral + 3D repulsion
 * - 'base-ring': evenly spaced festive ring resting around the plinth foot
 */
export function placeGifts(
  candidates: readonly PlacementCandidate[],
  tree: ResolvedTreeConfig,
): { placed: PlacedGift[]; diagnostics: LayoutDiagnostics } {
  const n = candidates.length
  const apex = treeApexY(tree.tierSpecs, tree.envelopeProfile, tree.height + 0.3)
  const isBaseRing = tree.giftMount === 'base-ring'
  const yMin = isBaseRing ? 0.52 : Math.max(1.25, (tree.envelopeProfile?.[0]?.[0] ?? tree.tierSpecs[0].y) + 0.38)
  const yMax = isBaseRing ? 0.62 : Math.max(yMin + 0.8, apex - 0.95)

  const heightRatio = clamp(tree.height / 6.0, 0.78, 1.2)
  const densityScale = n > 10 ? clamp(1 - (n - 10) * 0.032, 0.78, 1.0) : 1.0

  const slots: WorkingSlot[] = candidates.map((candidate, index) => {
    const pinned = Boolean(candidate.placement?.pinned)

    let defaultY: number
    let defaultAngle: number
    if (isBaseRing) {
      defaultY = 0.54
      defaultAngle = normalizeAngle((index / Math.max(1, n)) * Math.PI * 2 + 0.25)
    } else {
      const u = n === 1 ? 0.42 : (index + 0.5) / n
      const coneWeighted = 1 - Math.sqrt(1 - u * 0.92)
      defaultY = yMin + (yMax - yMin) * clamp(coneWeighted, 0.05, 0.95)
      defaultAngle = normalizeAngle(0.18 + index * GOLDEN_ANGLE)
    }

    const y = candidate.placement?.y !== undefined ? clamp(candidate.placement.y, yMin, yMax) : defaultY
    const angle = candidate.placement?.angle !== undefined ? normalizeAngle(candidate.placement.angle) : defaultAngle

    const heightFrac = isBaseRing ? 0 : (y - yMin) / Math.max(0.01, yMax - yMin)
    const taperMul = 1.04 - heightFrac * 0.16
    const size = clamp(candidate.wrapping.size * heightRatio * densityScale * taperMul, 0.34, 0.64)

    return { candidate, index, angle, y, size, pinned }
  })

  const minGap = 0.12
  let overlapsResolved = 0
  const maxIterations = 120

  for (let iter = 0; iter < maxIterations; iter++) {
    let anyOverlap = false
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = slots[i]
        const b = slots[j]
        const pa = slotPosition(tree, a)
        const pb = slotPosition(tree, b)
        const dx = pb.x - pa.x
        const dy = pb.y - pa.y
        const dz = pb.z - pa.z
        const dist = Math.hypot(dx, dy, dz)
        const required = giftBoundingRadius(a.size) + giftBoundingRadius(b.size) + minGap

        if (dist < required) {
          anyOverlap = true
          overlapsResolved++
          const deficit = required - dist

          let dAngle = normalizeAngle(b.angle - a.angle)
          if (Math.abs(dAngle) < 0.04) {
            dAngle = (i + j) % 2 === 0 ? 0.25 : -0.25
          }
          const avgR = Math.max(0.55, (pa.r + pb.r) * 0.5)
          const angleStep = Math.sign(dAngle) * ((deficit * 0.65) / avgR)

          let yDir = dy
          if (Math.abs(yDir) < 0.02) yDir = j > i ? 1 : -1
          const yStep = isBaseRing ? 0 : Math.sign(yDir) * deficit * 0.38

          if (!a.pinned && !b.pinned) {
            a.angle = normalizeAngle(a.angle - angleStep * 0.5)
            b.angle = normalizeAngle(b.angle + angleStep * 0.5)
            a.y = clamp(a.y - yStep * 0.5, yMin, yMax)
            b.y = clamp(b.y + yStep * 0.5, yMin, yMax)
          } else if (!a.pinned) {
            a.angle = normalizeAngle(a.angle - angleStep)
            a.y = clamp(a.y - yStep, yMin, yMax)
          } else if (!b.pinned) {
            b.angle = normalizeAngle(b.angle + angleStep)
            b.y = clamp(b.y + yStep, yMin, yMax)
          }
        }
      }
    }
    if (!anyOverlap) break
  }

  let minPairClearance = Infinity
  let minBranchClearance = Infinity
  const warnings: string[] = []

  const placed: PlacedGift[] = slots.map(slot => {
    const pos = slotPosition(tree, slot)
    const envR = envelopeRadiusAtY(tree, slot.y)
    const backFaceR = pos.r - slot.size * 0.42
    const branchClearance = backFaceR - envR
    if (branchClearance < minBranchClearance) minBranchClearance = branchClearance

    return {
      id: slot.candidate.id,
      index: slot.index,
      title: slot.candidate.title,
      note: slot.candidate.note,
      wrapping: {
        ...slot.candidate.wrapping,
        size: round4(slot.size),
      },
      placement: {
        angle: round4(slot.angle),
        y: round4(slot.y),
        radius: round4(pos.r),
        x: round4(pos.x),
        z: round4(pos.z),
        pinned: slot.pinned,
      },
      model: slot.candidate.model,
    }
  })

  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]
      const b = placed[j]
      const dist = Math.hypot(
        b.placement.x - a.placement.x,
        b.placement.y - a.placement.y,
        b.placement.z - a.placement.z,
      )
      const clearance = dist - (giftBoundingRadius(a.wrapping.size) + giftBoundingRadius(b.wrapping.size))
      if (clearance < minPairClearance) minPairClearance = clearance
    }
  }

  if (placed.length <= 1) minPairClearance = 1.0
  if (minPairClearance < 0) {
    warnings.push(
      `Some pinned gifts remain close together (clearance ${minPairClearance.toFixed(3)}); consider unpinning or adjusting placement.`,
    )
  }

  return {
    placed,
    diagnostics: {
      giftCount: placed.length,
      minPairClearance: round4(minPairClearance),
      minBranchClearance: round4(minBranchClearance),
      overlapsResolved,
      warnings,
    },
  }
}
