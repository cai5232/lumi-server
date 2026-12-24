import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'
import { workshopBuild } from '../vite.config.ts'
import { validateAndResolveRecipe } from '../src/recipe/validate.ts'

test('single-file HTML build is 100% offline, escapes XSS/script tags safely, and embeds full licenses', async () => {
  const xssNote = 'Warm wishes </ScRiPt><img src=x onerror=alert(1)> & hello\n\nSecond paragraph.'
  const resolved = validateAndResolveRecipe({
    meta: { title: 'Safe <Tree> & Friends', sender: 'Milo' },
    scene: 'nordic-night',
    gifts: [
      {
        id: 'safe-cube',
        title: 'Safe Cube </script>',
        note: xssNote,
        model: {
          kind: 'procedural',
          parts: [{ type: 'box', width: 0.4, height: 0.4, depth: 0.4, material: { color: '#e8c770' } }],
        },
      },
    ],
  })

  const cfg = workshopBuild(resolved, 'dist/tests', 'Safe-Tree.html')
  const res = await build({ ...cfg, configFile: false, logLevel: 'error', build: { ...cfg.build, write: false } })
  const outputs = Array.isArray(res) ? res[0].output : res.output
  assert.equal(outputs.length, 1, 'Expected a single self-contained HTML asset')
  const html = String(outputs[0].source)

  // No external scripts, stylesheets, or CDN URLs
  assert.ok(!/<script[^>]+src=/i.test(html), 'Found external <script src>')
  assert.ok(!/<link[^>]+rel="stylesheet"/i.test(html), 'Found external stylesheet')
  assert.ok(!/cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare/i.test(html), 'Found external CDN reference')

  // Inert JSON payload must escape </script> properly
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'), 'Unescaped HTML leaked into output')
  const match = html.match(/<script id="workshop-recipe" type="application\/json">(.*?)<\/script>/s)
  assert.ok(match, 'Missing embedded workshop-recipe JSON script')
  const embedded = JSON.parse(match[1])
  assert.equal(embedded.gifts[0].note, xssNote)
  assert.equal(embedded.gifts[0].title, 'Safe Cube </script>')

  // License & third-party notices must be embedded
  const licenseHtml = html.match(/<template id="workshop-license"><pre>(.*?)<\/pre><\/template>/s)
  const noticesHtml = html.match(/<template id="third-party-notices"><pre>(.*?)<\/pre><\/template>/s)
  assert.ok(licenseHtml && licenseHtml[1].includes('MIT License'), 'Missing embedded project MIT License')
  assert.ok(noticesHtml && noticesHtml[1].includes('three.js authors'), 'Missing embedded Three.js license notice')
})

test('repository contains zero private strings from the initial personal prototype', async () => {
  const forbiddenTerms = ['Lyla', 'SAPPORO', '千岁秋月寒', '西雅图的漂流瓶', '点点的午睡', '绿毛花的耳机', '猞猁的冬毛', '小chat']
  const scanDirs = ['src', 'tools', 'schema', 'examples', 'skills', 'docs']
  const filesToCheck = ['README.md', 'NOTICE', 'LICENSE', 'index.html', 'package.json', 'vite.config.ts']

  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
      } else if (/\.(ts|js|mjs|cjs|py|json|md|html|css)$/i.test(entry.name)) {
        filesToCheck.push(full)
      }
    }
  }

  for (const d of scanDirs) await walk(d)
  for (const file of filesToCheck) {
    const text = await readFile(file, 'utf8')
    for (const term of forbiddenTerms) {
      assert.ok(!text.includes(term), `Private prototype string "${term}" leaked into ${file}`)
    }
  }
})
