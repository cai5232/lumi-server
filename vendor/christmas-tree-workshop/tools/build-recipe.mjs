import { build } from 'vite'
import { workshopBuild } from '../vite.config.ts'
import { runCraft } from './craft.mjs'

runCraft(process.argv.slice(2), async (recipe, outDir, fileName) => {
  await build({
    ...workshopBuild(recipe, outDir, fileName),
    configFile: false,
    logLevel: 'warn',
  })
}).catch(err => {
  console.error('Christmas Tree Workshop: ' + (err instanceof Error ? err.message : String(err)))
  process.exitCode = 1
})
