// esbuild bundles this entry into standalone craft.cjs (Node 18+, zero npm dependencies).
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SCENE_PRESETS } from '../../src/recipe/presets.ts'
import { runCraft } from '../craft.mjs'

function escapeForHtmlScript(json) {
  return json.replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}

function escapeTitle(str) {
  return str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

runCraft(process.argv.slice(2), async (recipe, outDir, fileName) => {
  const template = await readFile(join(__dirname, 'workshop', 'template.html'), 'utf8')
  const preset = SCENE_PRESETS[recipe.scene]
  const payload = `<script id="workshop-recipe" type="application/json">${escapeForHtmlScript(JSON.stringify(recipe))}</script>`
  const html = template
    .replace('__WORKSHOP_TITLE__', () => escapeTitle(recipe.meta.title))
    .replace(/<meta name="theme-color" content="[^"]*"\s*\/?>/, () => `<meta name="theme-color" content="${preset.themeColor}" />`)
    .replace('<!--WORKSHOP_RECIPE-->', () => payload)
  await mkdir(outDir, { recursive: true })
  await writeFile(join(outDir, fileName), html, 'utf8')
}).catch(err => {
  console.error('Christmas Tree Workshop: ' + (err instanceof Error ? err.message : String(err)))
  process.exitCode = 1
})
