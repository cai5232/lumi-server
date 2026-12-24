import test from 'node:test'
import assert from 'node:assert/strict'
import { validateAndResolveRecipe } from '../src/recipe/validate.ts'
import { TREE_MORPHOLOGIES } from '../src/recipe/presets.ts'
import { giftBoundingRadius } from '../src/layout/placement.ts'
import { treeSurfaceRadius } from '../src/layout/tree-envelope.ts'

function makeDummyGift(i, placement) {
  return {
    id: `gift-${i + 1}`,
    title: `Gift ${i + 1}`,
    note: `A warm winter note #${i + 1}.`,
    ...(placement ? { placement } : {}),
    model: {
      kind: 'procedural',
      parts: [{ type: 'sphere', radius: 0.2, material: { color: '#e8c770' } }],
    },
  }
}

test('automatic gift placement avoids overlaps and stays clear of tree branches for 1..16 gifts across all morphologies', () => {
  for (const morphology of TREE_MORPHOLOGIES) {
    for (const count of [1, 4, 7, 12, 16]) {
      const resolved = validateAndResolveRecipe({
        meta: { title: 'Test Tree', sender: 'Tester' },
        tree: { morphology },
        gifts: Array.from({ length: count }, (_, i) => makeDummyGift(i)),
      })

      assert.equal(resolved.gifts.length, count)
      assert.ok(
        resolved.diagnostics.minBranchClearance >= 0.14,
        `${morphology} (${count} gifts): branch clearance too tight (${resolved.diagnostics.minBranchClearance})`,
      )
      assert.ok(
        resolved.diagnostics.minPairClearance >= -0.02,
        `${morphology} (${count} gifts): overlapping gifts detected (${resolved.diagnostics.minPairClearance})`,
      )

      // Independently verify every gift sits outside the foliage envelope at its height
      for (const g of resolved.gifts) {
        const surfaceR = treeSurfaceRadius(resolved.tree.tierSpecs, g.placement.y)
        const backR = g.placement.radius - g.wrapping.size * 0.42
        assert.ok(backR > surfaceR, `Gift ${g.id} clipped into foliage (backR=${backR}, surfaceR=${surfaceR})`)
      }
    }
  }
})

test('repulsion solver separates conflicting unpinned hints while preserving pinned coordinates', () => {
  const resolved = validateAndResolveRecipe({
    meta: { title: 'Collision Test', sender: 'Tester' },
    gifts: [
      makeDummyGift(0, { angle: 0.2, y: 2.5, pinned: true }),
      makeDummyGift(1, { angle: 0.21, y: 2.51, pinned: false }),
      makeDummyGift(2, { angle: 0.19, y: 2.49, pinned: false }),
    ],
  })

  assert.equal(resolved.gifts[0].placement.angle, 0.2)
  assert.equal(resolved.gifts[0].placement.y, 2.5)
  assert.ok(resolved.diagnostics.overlapsResolved > 0)
  for (let i = 0; i < resolved.gifts.length; i++) {
    for (let j = i + 1; j < resolved.gifts.length; j++) {
      const a = resolved.gifts[i]
      const b = resolved.gifts[j]
      const dist = Math.hypot(
        b.placement.x - a.placement.x,
        b.placement.y - a.placement.y,
        b.placement.z - a.placement.z,
      )
      const minAllowed = giftBoundingRadius(a.wrapping.size) + giftBoundingRadius(b.wrapping.size)
      assert.ok(dist >= minAllowed - 0.02, `Boxes ${i} and ${j} still overlapping (dist=${dist}, min=${minAllowed})`)
    }
  }
})

test('custom sculpted tree.body auto-samples real 3D envelope and supports orbiting & base-ring gift mounts', () => {
  const customBody = {
    kind: 'procedural',
    parts: [
      {
        type: 'spiralArray',
        count: 18,
        turns: 3.0,
        radiusBottom: 1.8,
        radiusTop: 0.2,
        height: 4.8,
        children: [{ type: 'polyhedron', shape: 'octahedron', radius: 0.25, material: { color: '#5eead4' } }],
      },
    ],
  }

  for (const giftMount of ['hanging', 'orbiting', 'base-ring']) {
    const resolved = validateAndResolveRecipe({
      meta: { title: 'Custom Sculpture Tree', sender: 'Tester' },
      tree: { height: 6.0, giftMount, body: customBody },
      gifts: Array.from({ length: 5 }, (_, i) => makeDummyGift(i)),
    })

    assert.ok(Array.isArray(resolved.tree.envelopeProfile) && resolved.tree.envelopeProfile.length >= 6)
    assert.equal(resolved.tree.giftMount, giftMount)
    assert.ok(resolved.diagnostics.minPairClearance >= 0, `${giftMount}: pair overlap detected`)
    assert.ok(resolved.diagnostics.minBranchClearance > 0.14, `${giftMount}: clipped custom tree body`)

    if (giftMount === 'base-ring') {
      for (const g of resolved.gifts) {
        assert.ok(g.placement.y < 0.7, `base-ring gift should sit near plinth, got y=${g.placement.y}`)
      }
    }
  }
})
