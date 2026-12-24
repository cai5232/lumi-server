import { readFile } from 'node:fs/promises'
import { defineConfig, type UserConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { SCENE_PRESETS } from './src/recipe/presets.ts'
import type { ResolvedRecipe } from './src/recipe/types.ts'
import { validateAndResolveRecipe } from './src/recipe/validate.ts'

function escapeForHtmlScript(json: string): string {
  return json.replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}

function escapeTemplateText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
}

async function readLicenseBundle(): Promise<{ projectLicense: string; thirdPartyNotices: string }> {
  const [projectLicense, notice, threeLicense] = await Promise.all([
    readFile(new URL('./LICENSE', import.meta.url), 'utf8'),
    readFile(new URL('./NOTICE', import.meta.url), 'utf8'),
    readFile(new URL('./node_modules/three/LICENSE', import.meta.url), 'utf8'),
  ])
  const thirdPartyNotices = [
    notice.trim(),
    '--- three (MIT License) ---\n' + threeLicense.trim(),
  ].join('\n\n')
  return { projectLicense: projectLicense.trim(), thirdPartyNotices }
}

function makeViewerConfig(
  outDir: string,
  outputFileName: string,
  recipe?: ResolvedRecipe,
): UserConfig {
  const title = recipe ? recipe.meta.title : '__WORKSHOP_TITLE__'
  const themeColor = recipe ? SCENE_PRESETS[recipe.scene].themeColor : '#071b28'
  const recipeTag = recipe
    ? `<script id="workshop-recipe" type="application/json">${escapeForHtmlScript(JSON.stringify(recipe))}</script>`
    : '<!--WORKSHOP_RECIPE-->'

  const plugins: UserConfig['plugins'] = [
    {
      name: 'workshop-inject-recipe-and-licenses',
      enforce: 'post',
      transformIndexHtml: {
        order: 'post',
        async handler(html) {
          const { projectLicense, thirdPartyNotices } = await readLicenseBundle()
          const safeTitle = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
          let out = html
            .replace(/<title>[^<]*<\/title>/, () => `<title>${safeTitle}</title>`)
            .replace(/<meta name="theme-color" content="[^"]*"\s*\/?>/, () => `<meta name="theme-color" content="${themeColor}" />`)
            .replace('</head>', () => `${recipeTag}\n</head>`)

          const noticesBlock =
            `<template id="workshop-license"><pre>${escapeTemplateText(projectLicense)}</pre></template>` +
            `<template id="third-party-notices"><pre>${escapeTemplateText(thirdPartyNotices)}</pre></template>`
          out = out.replace('</body>', () => `${noticesBlock}\n</body>`)
          return out
        },
      },
    },
    viteSingleFile(),
  ]

  if (outputFileName !== 'index.html') {
    plugins.push({
      name: 'workshop-rename-singlefile',
      enforce: 'post',
      generateBundle(_, bundle) {
        const entry = bundle['index.html']
        if (entry) {
          entry.fileName = outputFileName
          bundle[outputFileName] = entry
          delete bundle['index.html']
        }
      },
    })
  }

  return {
    plugins,
    publicDir: false,
    build: {
      outDir,
      emptyOutDir: false,
      target: 'es2022',
      modulePreload: false,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/[name].js',
        },
      },
    },
  }
}

export function workshopBuild(recipe: ResolvedRecipe, outDir: string, outputFileName = 'Christmas-Tree.html'): UserConfig {
  return makeViewerConfig(outDir, outputFileName, recipe)
}

export function workshopTemplate(): UserConfig {
  return makeViewerConfig('dist', 'workshop.template.html')
}

export default defineConfig(async () => {
  const raw = JSON.parse(await readFile(new URL('./examples/starlight-atelier.json', import.meta.url), 'utf8'))
  const recipe = validateAndResolveRecipe(raw)
  return workshopBuild(recipe, 'dist/Gifts/starlight-atelier', 'Christmas-Tree.html')
})
