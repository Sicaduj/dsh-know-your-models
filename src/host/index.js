/**
 * Host plugin entrypoint for dsh-model-discovery-metadata.
 * Exposes POST /dsh-model-discovery/discover and GET /dsh-model-discovery/health
 * behind DSH session authentication (auth: 'required').
 *
 * Service methods are captured and bound while the injection fiber is active;
 * HTTP handlers close over only those bound functions and plain config values,
 * never touching ctx proxies inside asynchronous callbacks.
 */

import { dirname } from 'node:path'
import { normalizeConfig, PLUGIN_PACKAGE_NAME, ROUTE_PREFIX } from './config.js'
import { runDiscovery } from './discover.js'
import { createRouteHandler } from './http.js'
import { createCatalogModelsGetter } from './catalog-protocol.js'

export const name = PLUGIN_PACKAGE_NAME

function lookupService(scoped, rootCtx, serviceName) {
  try {
    if (scoped && typeof scoped.get === 'function') {
      const found = scoped.get(serviceName)
      if (found) return found
    }
  } catch { /* fall through */ }
  try {
    if (scoped && scoped[serviceName]) return scoped[serviceName]
  } catch { /* fall through */ }
  try {
    if (rootCtx && typeof rootCtx.get === 'function') {
      const found = rootCtx.get(serviceName)
      if (found) return found
    }
  } catch { /* fall through */ }
  return undefined
}

function boundMethod(service, methodName) {
  try {
    return service && typeof service[methodName] === 'function' ? service[methodName].bind(service) : undefined
  } catch {
    return undefined
  }
}

export function apply(ctx, config) {
  const normalized = normalizeConfig(config)
  ctx.inject(['webServer', 'llm'], (scoped) => {
    const webServer = lookupService(scoped, ctx, 'webServer')
    const llmService = lookupService(scoped, ctx, 'llm')
    const settingsService = lookupService(scoped, ctx, 'settings')
    const credentialsService = lookupService(scoped, ctx, 'credentials')
    if (!webServer || typeof webServer.register !== 'function') return

    const profileContext = lookupService(scoped, ctx, 'profileContext')
    let installAnchorDir
    try {
      if (profileContext && typeof profileContext.installAnchor === 'string' && profileContext.installAnchor.length > 0) {
        installAnchorDir = dirname(profileContext.installAnchor)
      }
    } catch { installAnchorDir = undefined }



    const deps = {
      llmDiscoverModels: boundMethod(llmService, 'discoverModels'),
      listConfigurableProviders: boundMethod(llmService, 'listConfigurableProviders'),
      settingsDescribe: boundMethod(settingsService, 'describe'),
      credentialsResolve: boundMethod(credentialsService, 'resolve'),
      getCatalogModels: createCatalogModelsGetter(installAnchorDir !== undefined ? { installAnchorDir } : {}),
      config: normalized,
    }
    const handler = createRouteHandler((payload) => runDiscovery(payload, deps))

    ctx.effect(() => {
      const disposeRoute = webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        auth: 'required',
        handler,
      })
      let disposed = false
      return () => {
        if (disposed) return
        disposed = true
        if (typeof disposeRoute === 'function') disposeRoute()
      }
    }, 'dsh-model-discovery-metadata: model discovery route')
  })
}
