import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { SCENE_IDS, SCENE_PRESETS } from '../src/recipe/presets.ts'
import { validateAndResolveRecipe } from '../src/recipe/validate.ts'
import { compileProceduralModel, disposeObject3D, MAX_TREE_TRIANGLES } from '../src/models/procedural.ts'
import { validateGlbBuffer } from '../src/models/glb-loader.ts'
import { treeApexY } from '../src/layout/tree-envelope.ts'

const MAX_RECIPE_BYTES = 8 * 1024 * 1024
const MAX_GLB_BYTES = 4 * 1024 * 1024

export function parseCraftArgs(argv) {
  let file = ''
  let out = ''
  let scene = ''
  let previewSvg = false
  let svgPath = ''
  let dryRun = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--scene') {
      scene = argv[++i] ?? ''
      if (!scene || scene.startsWith('-')) {
        throw new Error('--scene requires a scene name: ' + SCENE_IDS.join(' / '))
      }
    } else if (arg === '--out' || arg === '-o') {
      out = argv[++i] ?? ''
      if (!out) throw new Error('--out requires an output directory or .html file path')
    } else if (arg === '--preview-svg') {
      previewSvg = true
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
        svgPath = argv[++i]
      }
    } else if (arg === '--dry-run' || arg === '--inspect') {
      dryRun = true
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag "${arg}" (supported: --scene, --out, --preview-svg, --dry-run)`)
    } else if (!file) {
      file = arg
    } else {
      throw new Error('Only one recipe JSON file may be provided at a time: ' + arg)
    }
  }

  return { file, out, scene, previewSvg, svgPath, dryRun }
}

async function resolveSingleGlb(model, recipeDir, label) {
  if (!model || model.kind !== 'glb') return
  if (model.dataBase64) {
    const buf = Buffer.from(model.dataBase64, 'base64')
    validateGlbBuffer(buf)
    return
  }
  if (typeof model.src === 'string') {
    const target = resolve(recipeDir, model.src)
    const rel = relative(recipeDir, target)
    if (rel.startsWith('..') || rel.includes('..\\') || rel.includes('../')) {
      throw new Error(`${label}.src must stay inside the recipe directory (blocked traversal: "${model.src}")`)
    }
    const info = await stat(target)
    if (!info.isFile()) throw new Error(`${label}.src is not a file: ${model.src}`)
    if (info.size > MAX_GLB_BYTES) {
      throw new Error(`${label}.src exceeds 4 MiB offline budget (${info.size} bytes)`)
    }
    const bytes = await readFile(target)
    validateGlbBuffer(bytes)
    model.dataBase64 = bytes.toString('base64')
    delete model.src
  }
}

async function resolveExternalGlbs(rawRecipe, recipeFilePath) {
  if (!rawRecipe || typeof rawRecipe !== 'object') return rawRecipe
  const recipeDir = dirname(resolve(recipeFilePath))

  if (rawRecipe.tree && typeof rawRecipe.tree === 'object') {
    await resolveSingleGlb(rawRecipe.tree.body, recipeDir, 'tree.body')
    await resolveSingleGlb(rawRecipe.tree.topperModel, recipeDir, 'tree.topperModel')
    await resolveSingleGlb(rawRecipe.tree.plinthModel, recipeDir, 'tree.plinthModel')
  }

  if (Array.isArray(rawRecipe.gifts)) {
    for (let i = 0; i < rawRecipe.gifts.length; i++) {
      await resolveSingleGlb(rawRecipe.gifts[i]?.model, recipeDir, `gifts[${i}].model`)
    }
  }
  return rawRecipe
}

export function renderLayoutPreviewSvg(recipe) {
  const preset = SCENE_PRESETS[recipe.scene]
  const apex = treeApexY(recipe.tree.tierSpecs, recipe.tree.envelopeProfile, recipe.tree.height + 0.25)
  const maxR = recipe.tree.envelopeProfile
    ? Math.max(...recipe.tree.envelopeProfile.map(([, r]) => r), 1.8)
    : Math.max(...recipe.tree.tierSpecs.map(t => t.r), 2.2)

  // Left: Elevation view (0..420), Right: Top-down view (420..820)
  const W = 820
  const H = 440
  const elevCx = 210
  const elevBaseY = 390
  const elevScale = 310 / Math.max(5.5, apex + 0.6)

  const topCx = 620
  const topCy = 225
  const topScale = 145 / (maxR + 1.0)

  const tierPolys = recipe.tree.envelopeProfile
    ? (() => {
        const leftPts = recipe.tree.envelopeProfile.map(([y, r]) => `${(elevCx - r * elevScale).toFixed(1)},${(elevBaseY - y * elevScale).toFixed(1)}`)
        const rightPts = [...recipe.tree.envelopeProfile]
          .reverse()
          .map(([y, r]) => `${(elevCx + r * elevScale).toFixed(1)},${(elevBaseY - y * elevScale).toFixed(1)}`)
        return `<polygon points="${[...leftPts, ...rightPts].join(' ')}" fill="${recipe.tree.foliageColors[0]}" fill-opacity="0.58" stroke="#85d5c8" stroke-width="1.2"/>`
      })()
    : recipe.tree.tierSpecs
        .map(t => {
          const yBot = elevBaseY - t.y * elevScale
          const yTop = elevBaseY - (t.y + t.h) * elevScale
          const halfW = t.r * elevScale
          return `<polygon points="${elevCx - halfW},${yBot.toFixed(1)} ${elevCx + halfW},${yBot.toFixed(1)} ${elevCx},${yTop.toFixed(1)}" fill="${recipe.tree.foliageColors[0]}" fill-opacity="0.65" stroke="#85b59d" stroke-width="0.9"/>`
        })
        .join('\n  ')

  const elevGifts = recipe.gifts
    .map(g => {
      const px = elevCx + g.placement.x * elevScale
      const py = elevBaseY - g.placement.y * elevScale
      const bw = g.wrapping.size * elevScale
      const bh = bw * 0.82
      const front = g.placement.z >= 0 ? 1 : 0.45
      return `<g opacity="${front}"><rect x="${(px - bw / 2).toFixed(1)}" y="${(py - bh / 2).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${g.wrapping.boxColor}" stroke="${g.wrapping.ribbonColor}" stroke-width="2"/><text x="${px.toFixed(1)}" y="${(py + 4).toFixed(1)}" text-anchor="middle" fill="#fff" font-size="10" font-family="sans-serif">${g.index + 1}</text></g>`
    })
    .join('\n  ')

  const topGifts = recipe.gifts
    .map(g => {
      const px = topCx + g.placement.x * topScale
      const py = topCy + g.placement.z * topScale
      const r = (g.wrapping.size * 0.72) * topScale
      return `<g><circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r.toFixed(1)}" fill="${g.wrapping.boxColor}" fill-opacity="0.88" stroke="${g.wrapping.ribbonColor}" stroke-width="2"/><text x="${px.toFixed(1)}" y="${(py + 4).toFixed(1)}" text-anchor="middle" fill="#fff" font-size="10" font-family="sans-serif">${g.index + 1}</text></g>`
    })
    .join('\n  ')

  const safeTitle = recipe.meta.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="${preset.themeColor}"/>
  <text x="24" y="30" fill="#fff5d7" font-size="16" font-family="Georgia, serif">${safeTitle} — Layout Proof (${recipe.scene})</text>
  <text x="24" y="49" fill="#9fbec2" font-size="11" font-family="sans-serif">Gifts: ${recipe.diagnostics.giftCount} · Min pair clearance: ${recipe.diagnostics.minPairClearance} · Min branch clearance: ${recipe.diagnostics.minBranchClearance}</text>
  <text x="${elevCx}" y="76" text-anchor="middle" fill="#d9e5df" font-size="12" font-family="sans-serif">Front Elevation (faded = rear)</text>
  <line x1="60" y1="${elevBaseY}" x2="360" y2="${elevBaseY}" stroke="#7f9ca3" stroke-width="1.5"/>
  ${tierPolys}
  ${elevGifts}
  <text x="${topCx}" y="76" text-anchor="middle" fill="#d9e5df" font-size="12" font-family="sans-serif">Top-Down Footprint</text>
  <circle cx="${topCx}" cy="${topCy}" r="${(maxR * topScale).toFixed(1)}" fill="${recipe.tree.foliageColors[0]}" fill-opacity="0.38" stroke="#85b59d" stroke-dasharray="4 4"/>
  <circle cx="${topCx}" cy="${topCy}" r="${(maxR * 0.55 * topScale).toFixed(1)}" fill="none" stroke="#85b59d" stroke-opacity="0.45" stroke-dasharray="2 4"/>
  ${topGifts}
</svg>\n`
}

export async function runCraft(argv, emitHtml) {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 18) {
    throw new Error(`Node.js 18+ is required (current: v${process.versions.node})`)
  }
  const { file, out, scene, previewSvg, svgPath, dryRun } = parseCraftArgs(argv)
  if (!file || !/^[\p{L}\p{N}_.-]{1,80}\.json$/u.test(basename(file))) {
    throw new Error('Please supply a recipe JSON file, e.g. work/my-tree.json [--scene nordic-night] [--out path] [--preview-svg]')
  }
  const info = await stat(file)
  if (!info.isFile() || info.size > MAX_RECIPE_BYTES) {
    throw new Error('Recipe JSON file is missing or exceeds 8 MiB limit')
  }

  const rawText = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file)).replace(/^\uFEFF/, '')
  const rawRecipe = JSON.parse(rawText)
  if (scene && rawRecipe && typeof rawRecipe === 'object' && !Array.isArray(rawRecipe)) {
    rawRecipe.scene = scene
  }

  await resolveExternalGlbs(rawRecipe, file)
  const resolved = validateAndResolveRecipe(rawRecipe)

  // Compile every procedural / custom-mesh model right now to verify geometry integrity & triangle budget
  let totalTriangles = 0
  let proceduralCount = 0
  let glbCount = 0

  for (const [label, spec] of [
    ['tree.body', resolved.tree.body],
    ['tree.topperModel', resolved.tree.topperModel],
    ['tree.plinthModel', resolved.tree.plinthModel],
  ]) {
    if (!spec) continue
    if (spec.kind === 'procedural') {
      const compiled = compileProceduralModel(spec, { maxTriangles: MAX_TREE_TRIANGLES })
      totalTriangles += compiled.triangleCount
      disposeObject3D(compiled.root)
    } else {
      glbCount++
    }
  }

  for (const gift of resolved.gifts) {
    if (gift.model.kind === 'procedural') {
      proceduralCount++
      try {
        const compiled = compileProceduralModel(gift.model)
        totalTriangles += compiled.triangleCount
        disposeObject3D(compiled.root)
      } catch (err) {
        throw new Error(`Gift "${gift.title}" (${gift.id}) 3D model error: ${err instanceof Error ? err.message : String(err)}`)
      }
    } else {
      glbCount++
    }
  }

  const suffix = scene ? `-${resolved.scene}` : ''
  let outDir = resolve('dist', 'Gifts', `tree-${basename(file, '.json')}${suffix}`)
  let fileName = 'Christmas-Tree.html'
  if (out) {
    const target = resolve(out)
    if (extname(target).toLowerCase() === '.html') {
      outDir = dirname(target)
      fileName = basename(target)
    } else {
      outDir = target
    }
  }

  if (previewSvg) {
    const targetSvg = svgPath ? resolve(svgPath) : join(outDir, 'layout-preview.svg')
    await mkdir(dirname(targetSvg), { recursive: true })
    await writeFile(targetSvg, renderLayoutPreviewSvg(resolved), 'utf8')
    console.log(`Layout preview SVG: ${targetSvg}`)
  }

  console.log(
    `Scene: ${resolved.scene} · Tree: ${resolved.tree.morphology} (${resolved.tree.tiers} tiers, h=${resolved.tree.height})`,
  )
  console.log(
    `Gifts: ${resolved.gifts.length} (procedural/mesh: ${proceduralCount}, GLB: ${glbCount}) · Procedural triangles: ${totalTriangles}`,
  )
  console.log(
    `Placement: min pair clearance = ${resolved.diagnostics.minPairClearance}, min branch clearance = ${resolved.diagnostics.minBranchClearance}, overlaps resolved = ${resolved.diagnostics.overlapsResolved}`,
  )
  for (const w of resolved.diagnostics.warnings) {
    console.warn('Warning: ' + w)
  }

  if (dryRun) {
    console.log('Dry-run validation passed.')
    return resolved
  }

  await emitHtml(resolved, outDir, fileName)
  console.log(join(outDir, fileName))
  return resolved
}
