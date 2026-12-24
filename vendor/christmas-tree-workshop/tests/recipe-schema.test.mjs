import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import Ajv2020 from 'ajv/dist/2020.js'
import { validateAndResolveRecipe } from '../src/recipe/validate.ts'
import { compileProceduralModel, disposeObject3D } from '../src/models/procedural.ts'

const schema = JSON.parse(await readFile(new URL('../schema/recipe.schema.json', import.meta.url), 'utf8'))
const ajv = new Ajv2020({ allErrors: true, strict: false })
const validateSchema = ajv.compile(schema)

test('all example recipes conform to recipe.schema.json and validateAndResolveRecipe', async () => {
  for (const name of [
    'starlight-atelier.json',
    'fireside-cottage.json',
    'diatom-microscope-tree.json',
    'glb-showcase.json',
  ]) {
    const raw = JSON.parse(await readFile(new URL(`../examples/${name}`, import.meta.url), 'utf8'))
    const ok = validateSchema(raw)
    assert.equal(ok, true, `${name} schema errors: ${JSON.stringify(validateSchema.errors)}`)
    const resolved = validateAndResolveRecipe(raw)
    assert.equal(resolved.gifts.length, raw.gifts.length)
    if (resolved.tree.body) {
      assert.ok(Array.isArray(resolved.tree.envelopeProfile) && resolved.tree.envelopeProfile.length >= 4)
    }
    for (const g of resolved.gifts) {
      if (g.model.kind === 'procedural') {
        const compiled = compileProceduralModel(g.model)
        assert.ok(compiled.triangleCount > 0)
        disposeObject3D(compiled.root)
      }
    }
  }
})

test('inline JSON recipes inside SKILL.md are valid and compile cleanly', async () => {
  const skillMd = await readFile(new URL('../skills/christmas-tree-workshop/SKILL.md', import.meta.url), 'utf8')
  const blocks = [...skillMd.matchAll(/```json\r?\n([\s\S]*?)```/g)]
  assert.ok(blocks.length >= 1, 'Expected at least 1 inline recipe JSON block in SKILL.md')
  for (const [, block] of blocks) {
    const raw = JSON.parse(block)
    assert.equal(validateSchema(raw), true, JSON.stringify(validateSchema.errors))
    const resolved = validateAndResolveRecipe(raw)
    for (const g of resolved.gifts) {
      if (g.model.kind === 'procedural') {
        const c = compileProceduralModel(g.model)
        assert.ok(c.triangleCount > 0)
        disposeObject3D(c.root)
      }
    }
  }
})

test('rejects unknown fields, prototype pollution, BiDi/control chars, remote GLB URLs, and invalid colors', () => {
  const base = {
    meta: { title: 'Winter Tree', sender: 'Kai' },
    gifts: [
      {
        title: 'Star',
        note: 'Warm winter wishes.',
        model: {
          kind: 'procedural',
          parts: [{ type: 'box', width: 0.3, height: 0.3, depth: 0.3, material: { color: '#e8c770' } }],
        },
      },
    ],
  }

  const badPatches = [
    { unknownTop: true },
    { scene: '../escape' },
    { scene: 'constructor' },
    { meta: { title: 'A\u202EB', sender: 'Kai' } },
    { meta: { title: '   ', sender: 'Kai' } },
    { meta: { title: 'Ok', sender: 'Kai\u200B' } },
    { gifts: [] },
    { gifts: Array(17).fill(base.gifts[0]) },
    {
      gifts: [
        {
          title: 'Remote GLB',
          note: 'Blocked',
          model: { kind: 'glb', src: 'https://evil.example/a.glb' },
        },
      ],
    },
    {
      gifts: [
        {
          title: 'Bad Color',
          note: 'Invalid hex',
          wrapping: { boxColor: 'red' },
          model: base.gifts[0].model,
        },
      ],
    },
    {
      gifts: [
        {
          title: 'Bad Mesh Index',
          note: 'Out of bounds',
          model: {
            kind: 'procedural',
            parts: [
              {
                type: 'mesh',
                vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
                indices: [0, 1, 5],
                material: { color: '#ffffff' },
              },
            ],
          },
        },
      ],
    },
    JSON.parse('{"__proto__":{"scene":"snowy-dawn"}}'),
  ]

  for (const patch of badPatches) {
    assert.throws(() => validateAndResolveRecipe({ ...base, ...patch }), undefined, JSON.stringify(patch))
  }
})
