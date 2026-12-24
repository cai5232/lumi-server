// End-to-end verification of the standalone ZIP distribution package
// across both Node 18+ (craft.cjs) and pure Python 3.8+ stdlib (craft.py without node on PATH).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { unzipSync } from 'three/addons/libs/fflate.module.js'

const archivePath = resolve('dist/christmas-tree-workshop-standalone.zip')
const zipBytes = await readFile(archivePath)
await mkdir('work', { recursive: true })
const tmpRoot = await mkdtemp(resolve('work', 'standalone-test-'))

try {
  const kitDir = join(tmpRoot, 'christmas-tree-workshop')
  const unzipped = unzipSync(zipBytes)
  const paths = Object.keys(unzipped)
  assert.ok(paths.includes('christmas-tree-workshop/SKILL.md'))
  assert.ok(paths.includes('christmas-tree-workshop/craft.cjs'))
  assert.ok(paths.includes('christmas-tree-workshop/craft.py'))
  assert.ok(paths.includes('christmas-tree-workshop/LICENSE'))
  assert.ok(paths.includes('christmas-tree-workshop/NOTICE'))
  assert.ok(paths.includes('christmas-tree-workshop/workshop/template.html'))
  assert.ok(paths.includes('christmas-tree-workshop/references/model-guide.md'))
  assert.ok(paths.includes('christmas-tree-workshop/references/recipe-schema.json'))

  for (const [entryPath, bytes] of Object.entries(unzipped)) {
    const dest = join(tmpRoot, entryPath)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, bytes)
  }

  // Test both procedural + local GLB showcase recipe inside the unpacked standalone kit
  const sampleRecipe = join(kitDir, 'examples', 'glb-showcase.json')

  // 1. Node craft.cjs path
  const nodeOut = join(tmpRoot, 'out-node', 'Tree-Node.html')
  const nodeSvg = join(tmpRoot, 'out-node', 'preview.svg')
  const nodeRes = spawnSync(
    process.execPath,
    [join(kitDir, 'craft.cjs'), sampleRecipe, '--out', nodeOut, '--preview-svg', nodeSvg],
    { cwd: kitDir, encoding: 'utf8', timeout: 60000 },
  )
  assert.equal(nodeRes.status, 0, `craft.cjs failed: ${nodeRes.stderr}`)
  const nodeHtml = await readFile(nodeOut, 'utf8')
  assert.ok(nodeHtml.includes('id="workshop-recipe"'))
  assert.ok(nodeHtml.includes('id="workshop-license"'))
  assert.ok(nodeHtml.includes('id="third-party-notices"'))
  assert.ok(!/<script[^>]+src=/i.test(nodeHtml))
  const nodePayload = JSON.parse(nodeHtml.match(/<script id="workshop-recipe" type="application\/json">(.*?)<\/script>/s)[1])
  assert.equal(nodePayload.gifts[0].model.kind, 'glb')
  assert.ok(nodePayload.gifts[0].model.dataBase64.length > 100, 'GLB must be embedded as base64')
  assert.equal(nodePayload.gifts[0].model.src, undefined, 'Local src path must be stripped after embedding')
  assert.match(await readFile(nodeSvg, 'utf8'), /<svg /)

  // 2. Pure Python 3 stdlib path (resolve executable first, then strip PATH so node cannot be found)
  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3'
  const probe = spawnSync(pythonCmd, ['-I', '-S', '-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' })
  assert.equal(probe.status, 0, probe.stderr || 'Python 3.8+ required')
  const pyExec = probe.stdout.trim()

  const pyOut = join(tmpRoot, 'out-py', 'Tree-Py.html')
  const pyRes = spawnSync(
    pyExec,
    ['-I', '-S', join(kitDir, 'craft.py'), '--python-only', sampleRecipe, '--out', pyOut],
    {
      cwd: kitDir,
      env: { PATH: tmpRoot },
      encoding: 'utf8',
      timeout: 60000,
    },
  )
  assert.equal(pyRes.status, 0, `craft.py failed: ${pyRes.stderr || pyRes.error}`)
  const pyHtml = await readFile(pyOut, 'utf8')
  assert.ok(pyHtml.includes('id="workshop-recipe"'))
  assert.ok(!/<script[^>]+src=/i.test(pyHtml))
  const pyPayload = JSON.parse(pyHtml.match(/<script id="workshop-recipe" type="application\/json">(.*?)<\/script>/s)[1])
  assert.equal(pyPayload.gifts.length, nodePayload.gifts.length)
  assert.equal(pyPayload.gifts[0].model.dataBase64, nodePayload.gifts[0].model.dataBase64)

  // 3. Verify invalid recipe is cleanly rejected by both Node & Python
  const badRecipe = join(tmpRoot, 'bad.json')
  await writeFile(badRecipe, JSON.stringify({ meta: { title: 'Bad', sender: 'X' }, scene: '../escape', gifts: [] }))
  const badNode = spawnSync(process.execPath, [join(kitDir, 'craft.cjs'), badRecipe], { cwd: kitDir, encoding: 'utf8' })
  assert.notEqual(badNode.status, 0)
  const badPy = spawnSync(pyExec, ['-I', '-S', join(kitDir, 'craft.py'), '--python-only', badRecipe], {
    cwd: kitDir,
    env: { PATH: tmpRoot },
    encoding: 'utf8',
  })
  assert.notEqual(badPy.status, 0)

  console.log(
    `Standalone ZIP verified: Node HTML=${Buffer.byteLength(nodeHtml)} bytes, Python HTML=${Buffer.byteLength(pyHtml)} bytes`,
  )
} finally {
  await rm(tmpRoot, { recursive: true, force: true })
}
