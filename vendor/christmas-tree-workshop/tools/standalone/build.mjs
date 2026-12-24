import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build as esbuild } from 'esbuild'
import { build as viteBuild } from 'vite'
import { zipSync } from 'three/addons/libs/fflate.module.js'
import { workshopTemplate } from '../../vite.config.ts'
import {
  MORPHOLOGY_PARAMS,
  ORNAMENT_FINISHES,
  SCENE_IDS,
  SCENE_PRESETS,
  TOPPER_STYLES,
  TREE_MORPHOLOGIES,
  WRAP_PATTERNS,
} from '../../src/recipe/presets.ts'

const archivePath = 'dist/christmas-tree-workshop-standalone.zip'
const files = {}

function include(relPath, content) {
  files['christmas-tree-workshop/' + relPath] = Buffer.from(content)
}

// Explicit file allowlist so local work/ recipes or private files can never enter the ZIP.
include('SKILL.md', await readFile('skills/christmas-tree-workshop/SKILL.md', 'utf8'))
include('references/model-guide.md', await readFile('docs/MODEL_GUIDE.md', 'utf8'))
include('references/recipe-schema.json', await readFile('schema/recipe.schema.json', 'utf8'))
include('schema/recipe.schema.json', await readFile('schema/recipe.schema.json', 'utf8'))
include('examples/starlight-atelier.json', await readFile('examples/starlight-atelier.json', 'utf8'))
include('examples/fireside-cottage.json', await readFile('examples/fireside-cottage.json', 'utf8'))
include('examples/diatom-microscope-tree.json', await readFile('examples/diatom-microscope-tree.json', 'utf8'))
include('examples/glb-showcase.json', await readFile('examples/glb-showcase.json', 'utf8'))
include('examples/assets/crystal-prism.glb', await readFile('examples/assets/crystal-prism.glb'))
include('craft.py', await readFile('tools/standalone/craft.py', 'utf8'))
include('LICENSE', await readFile('LICENSE', 'utf8'))

const fullNotice = [
  await readFile('NOTICE', 'utf8'),
  '--- three (MIT License) ---\n' + (await readFile('node_modules/three/LICENSE', 'utf8')),
].join('\n\n')
include('NOTICE', fullNotice)

include(
  'workshop/catalog.json',
  JSON.stringify(
    {
      scenes: SCENE_IDS,
      morphologies: TREE_MORPHOLOGIES,
      toppers: TOPPER_STYLES,
      patterns: WRAP_PATTERNS,
      ornamentFinishes: ORNAMENT_FINISHES,
      morphologyParams: MORPHOLOGY_PARAMS,
      scenePresets: SCENE_PRESETS,
    },
    null,
    2,
  ),
)

// Bundle zero-dependency craft.cjs for Node 18+
const bundled = await esbuild({
  entryPoints: ['tools/standalone/crafter.mjs'],
  write: false,
  metafile: true,
  bundle: true,
  minify: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
})
const externalImports = Object.values(bundled.metafile.outputs).flatMap(o => o.imports)
if (externalImports.some(imp => !imp.path.startsWith('node:'))) {
  throw new Error('craft.cjs has unexpected external runtime dependency')
}
include('craft.cjs', bundled.outputFiles[0].text)

// Build the reusable offline single-file HTML template via Vite
const tplCfg = workshopTemplate()
const viteRes = await viteBuild({
  ...tplCfg,
  configFile: false,
  logLevel: 'error',
  build: { ...tplCfg.build, write: false },
})
const outputs = Array.isArray(viteRes) ? viteRes[0].output : viteRes.output
const htmlAsset = outputs.find(o => o.fileName === 'workshop.template.html')
if (!htmlAsset || typeof htmlAsset.source !== 'string') {
  throw new Error('Failed to generate workshop.template.html')
}
const tplHtml = htmlAsset.source
if (tplHtml.split('<!--WORKSHOP_RECIPE-->').length !== 2 || !tplHtml.includes('__WORKSHOP_TITLE__')) {
  throw new Error('Template HTML is missing expected placeholders')
}
include('workshop/template.html', tplHtml)

const zipBytes = zipSync(files, { mtime: new Date(2026, 0, 1) })
await mkdir('dist', { recursive: true })
await writeFile(archivePath, zipBytes)
const sha = createHash('sha256').update(zipBytes).digest('hex')
console.log(`${archivePath} · ${zipBytes.length} bytes · SHA-256 ${sha}`)
