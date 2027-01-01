/**
 * Shared pi-ai catalog protocol resolution without declaring package dependencies.
 * Reads catalogModels(provider) (Map<string, Model> with Model.api) via lazy external import,
 * falling back to installation-anchored createRequire lookup for linked plugin realpaths.
 */

const OPENAI_LISTING_FAMILY = new Set(['openai-completions', 'openai-responses'])
const CATALOG_PACKAGE = '@deepseek-ai/dsh-llm-pi-ai'

/**
 * Infer a shared listing protocol from catalog model entries' `.api` values:
 * - single distinct protocol -> that protocol
 * - mix of OpenAI-family protocols ('openai-completions', 'openai-responses') -> 'openai-completions'
 * - mixed non-OpenAI protocols or empty/invalid map -> undefined
 */
export function sharedCatalogApi(modelsMap) {
  if (modelsMap === null || typeof modelsMap !== 'object' || typeof modelsMap.values !== 'function') return undefined
  const apis = new Set()
  try {
    for (const model of modelsMap.values()) {
      if (model !== null && typeof model === 'object' && typeof model.api === 'string' && model.api.trim().length > 0) {
        apis.add(model.api.trim())
      }
    }
  } catch {
    return undefined
  }
  if (apis.size === 0) return undefined
  if (apis.size === 1) return [...apis][0]
  for (const api of apis) {
    if (!OPENAI_LISTING_FAMILY.has(api)) return undefined
  }
  return 'openai-completions'
}

/** Last-resort endpoint host hint used ONLY when shared catalog protocol is unavailable. */
export function hostHintFromBaseUrl(baseURL) {
  try {
    const url = new URL(baseURL)
    const host = url.hostname.toLowerCase()
    if (host === 'api.anthropic.com') return 'anthropic-messages'
    if (host === 'generativelanguage.googleapis.com') return 'google-generative-ai'
  } catch { /* ignore invalid URL */ }
  return undefined
}

function hasCatalogModelsExport(mod) {
  return mod !== null && typeof mod === 'object' && typeof mod.catalogModels === 'function'
}

/**
 * Create a lazy, once-per-plugin-instance cached resolver returning (provider) => Map.
 * Never rejects and never throws to callers: on any failure resolves to an empty Map.
 */
export function createCatalogModelsGetter(options = {}) {
  const installAnchorDir = typeof options.installAnchorDir === 'string' && options.installAnchorDir.length > 0
    ? options.installAnchorDir
    : undefined
  let loaderPromise = null

  const loadCatalogModelsFn = async () => {
    // Strategy 1: bare external subpath resolved by DSH's package resolution layer.
    try {
      const mod = await import('@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts')
      if (hasCatalogModelsExport(mod)) {
        const fn = mod.catalogModels
        return (provider) => fn(provider)
      }
    } catch { /* fall through to installation-anchored resolution */ }

    // Strategy 2: resolve package manifest from installation anchors via createRequire, then import by file URL.
    try {
      const { createRequire } = await import('node:module')
      const { pathToFileURL } = await import('node:url')
      const path = await import('node:path')
      const fs = await import('node:fs')
      const anchors = []
      if (installAnchorDir !== undefined) anchors.push(path.join(installAnchorDir, 'package.json'))
      if (typeof process !== 'undefined' && process.env && typeof process.env.DSH_INSTALL_DIR === 'string' && process.env.DSH_INSTALL_DIR.length > 0) {
        anchors.push(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
      }
      if (typeof process !== 'undefined' && Array.isArray(process.argv) && typeof process.argv[1] === 'string' && path.isAbsolute(process.argv[1])) {
        anchors.push(process.argv[1])
      }
      for (const anchor of anchors) {
        let pkgDir
        try {
          const req = createRequire(anchor)
          const manifestPath = req.resolve(CATALOG_PACKAGE + '/package.json')
          pkgDir = path.dirname(manifestPath)
        } catch { continue }
        for (const rel of ['src/catalog.ts', 'lib/catalog.js']) {
          try {
            const filePath = path.join(pkgDir, rel)
            if (!fs.existsSync(filePath)) continue
            const mod = await import(pathToFileURL(filePath).href)
            if (hasCatalogModelsExport(mod)) {
              const fn = mod.catalogModels
              return (provider) => fn(provider)
            }
          } catch { /* try next candidate file */ }
        }
      }
    } catch { /* fall through to empty result */ }
    return undefined
  }

  return async function getCatalogModels(provider) {
    if (typeof provider !== 'string' || provider.length === 0) return new Map()
    try {
      if (loaderPromise === null) {
        loaderPromise = loadCatalogModelsFn().then((fn) => fn, () => undefined)
      }
      const fn = await loaderPromise
      if (typeof fn !== 'function') return new Map()
      const models = await fn(provider)
      return models !== null && typeof models === 'object' && typeof models.values === 'function' ? models : new Map()
    } catch {
      return new Map()
    }
  }
}
