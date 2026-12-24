import './engine/styles.css'
import { validateAndResolveRecipe } from './recipe/validate.ts'
import { mountWorkshopApp } from './engine/app.ts'
import type { ResolvedRecipe } from './recipe/types.ts'

function readEmbeddedRecipe(): ResolvedRecipe {
  const el = document.getElementById('workshop-recipe')
  if (!el || !el.textContent) {
    throw new Error('Missing embedded workshop-recipe JSON payload')
  }
  const parsed = JSON.parse(el.textContent)
  // If already resolved by CLI (has diagnostics & tierSpecs), use directly;
  // otherwise validate & resolve on the fly (e.g. dev mode).
  if (parsed && parsed.tree && Array.isArray(parsed.tree.tierSpecs) && parsed.diagnostics) {
    return parsed as ResolvedRecipe
  }
  return validateAndResolveRecipe(parsed)
}

try {
  const recipe = readEmbeddedRecipe()
  mountWorkshopApp(recipe)
} catch (err) {
  const notice = document.getElementById('notice')
  if (notice) {
    notice.textContent = '无法解析圣诞树礼物配方：' + (err instanceof Error ? err.message : String(err))
  }
  console.error(err)
}
