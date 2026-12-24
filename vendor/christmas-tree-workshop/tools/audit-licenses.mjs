/**
 * Audits all third-party dependencies in package.json against an allowlist of
 * permissive open-source licenses and checks LICENSE / NOTICE presence.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const ALLOWED_LICENSES = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Unlicense',
  'CC0-1.0',
])

const pkg = JSON.parse(await readFile(resolve('package.json'), 'utf8'))
const notice = await readFile(resolve('NOTICE'), 'utf8')
const projectLicense = await readFile(resolve('LICENSE'), 'utf8')

if (!projectLicense.includes('MIT License')) {
  throw new Error('Root LICENSE must contain MIT License')
}

const allDeps = [
  ...Object.keys(pkg.dependencies ?? {}).map(name => ({ name, scope: 'runtime' })),
  ...Object.keys(pkg.devDependencies ?? {}).map(name => ({ name, scope: 'dev' })),
]

let failed = false
console.log('Third-Party License Audit — Christmas Tree Workshop\n')
for (const { name, scope } of allDeps) {
  const depPkgPath = resolve('node_modules', name, 'package.json')
  const depPkg = JSON.parse(await readFile(depPkgPath, 'utf8'))
  const lic = typeof depPkg.license === 'string' ? depPkg.license : depPkg.license?.type ?? 'UNKNOWN'
  const ok = ALLOWED_LICENSES.has(lic)
  const inNotice = scope === 'runtime' ? notice.includes(name) : true
  console.log(`  [${ok && inNotice ? 'OK' : 'FAIL'}] (${scope.padEnd(7)}) ${name}@${depPkg.version} — ${lic}`)
  if (!ok) {
    console.error(`    -> Disallowed or unknown license: ${lic}`)
    failed = true
  }
  if (!inNotice) {
    console.error(`    -> Runtime dependency "${name}" missing from NOTICE`)
    failed = true
  }
}

if (failed) {
  process.exitCode = 1
} else {
  console.log('\nAll dependency licenses are permissive and properly attributed.')
}
