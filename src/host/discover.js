/**
 * Host-side live GET /models discovery with offline catalog field fallback
 * and stock discovery fallback. Uses only bound/injected functions (never ctx proxies).
 */

import { getPath, isPlainObject, isPositiveInt } from '../shared/base.js'
import { parseModelListing, toDshModalities } from '../shared/listing.js'
import { sanitizeErrorMessage, stripUrlUserinfo } from '../shared/redact.js'
import { DEFAULT_SETTINGS_NS, clampTimeoutMs } from './config.js'
import { hostHintFromBaseUrl, sharedCatalogApi } from './catalog-protocol.js'

const LEGAL_API_KEY = /^[\x21-\x7E]+$/
const ANTHROPIC_VERSION = '2023-06-01'
const GEMINI_PAGE_SIZE = 1000
const ANTHROPIC_LIMIT = 1000

export function isValidHttpUrl(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return false
  try {
    const url = new URL(raw.trim())
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0
  } catch {
    return false
  }
}

export function buildListingUrl(baseURL, api) {
  const base = baseURL.trim().replace(/\/+$/, '')
  if (api === 'google-generative-ai') return base + '/models?pageSize=' + String(GEMINI_PAGE_SIZE)
  if (api === 'anthropic-messages') {
    const root = base.endsWith('/v1') ? base.slice(0, -3) : base
    return root + '/v1/models?limit=' + String(ANTHROPIC_LIMIT)
  }
  return base + '/models'
}

async function readBoundedText(response, maxBytes, safeUrl) {
  const oversized = () => new Error(safeUrl + ' answered with more than ' + String(maxBytes) + ' bytes')
  const declaredRaw = response.headers && typeof response.headers.get === 'function'
    ? response.headers.get('content-length')
    : null
  const declared = Number(declaredRaw ?? Number.NaN)
  if (declaredRaw !== null && declaredRaw !== '' && Number.isFinite(declared) && declared > maxBytes) {
    try { await response.body?.cancel() } catch { /* best-effort cancel */ }
    throw oversized()
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = typeof response.text === 'function' ? await response.text() : ''
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw oversized()
    return text
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value && value.byteLength) {
        total += value.byteLength
        if (total > maxBytes) throw oversized()
        chunks.push(value)
      }
    }
  } finally {
    try { await reader.cancel() } catch { /* cleanup never masks result */ }
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

function cleanStoredHeaders(headers) {
  if (!isPlainObject(headers)) return {}
  return Object.fromEntries(Object.entries(headers).filter(([k, v]) => k.length > 0 && typeof v === 'string'))
}

function addHeaderSecretsToRedaction(headerValues, secrets) {
  for (const value of Object.values(headerValues)) {
    if (typeof value !== 'string') continue
    secrets.push(value, value.trim())
    for (const token of value.split(/[\s,;:]+/)) {
      if (token.length >= 4) secrets.push(token)
    }
  }
}

function cleanStockModels(items) {
  const seen = new Set()
  const out = []
  for (const item of Array.isArray(items) ? items : []) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || item.id.length === 0 || seen.has(item.id)) continue
    seen.add(item.id)
    const row = { id: item.id }
    if (typeof item.name === 'string' && item.name.length > 0) row.name = item.name
    if (isPositiveInt(item.contextWindow)) row.contextWindow = item.contextWindow
    if (isPositiveInt(item.maxTokens)) row.maxTokens = item.maxTokens
    const input = toDshModalities(item.inputModalities)
    if (input !== undefined) row.inputModalities = input
    if ('reasoningEfforts' in item && (item.reasoningEfforts === false || isPlainObject(item.reasoningEfforts))) {
      row.reasoningEfforts = item.reasoningEfforts
      if (Array.isArray(item.reasoningLevels)) row.reasoningLevels = [...item.reasoningLevels]
    }
    out.push(row)
  }
  return out
}

async function resolveStoredContext(provider, settingsNs, deps) {
  let directory = []
  if (typeof deps.listConfigurableProviders === 'function') {
    try {
      const value = await deps.listConfigurableProviders()
      if (Array.isArray(value)) directory = value
    } catch { directory = [] }
  }
  let directoryEntry
  if (provider !== undefined) {
    const matches = directory.filter(e => isPlainObject(e) && e.provider === provider)
    directoryEntry = matches.find(e => e.settingsNs === settingsNs) || matches[0]
  }
  let descriptors = []
  if (typeof deps.settingsDescribe === 'function') {
    try {
      const value = await deps.settingsDescribe()
      if (Array.isArray(value)) descriptors = value
    } catch { descriptors = [] }
  }
  let profile
  if (directoryEntry !== undefined) {
    const sp = Array.isArray(directoryEntry.settingsPath) ? directoryEntry.settingsPath : []
    const d1 = descriptors.find(d => isPlainObject(d) && d.ns === directoryEntry.settingsNs)
    if (d1 !== undefined) {
      const candidate = sp.length === 0 ? d1.value : getPath(d1.value, sp)
      if (isPlainObject(candidate)) profile = candidate
    }
    if (profile === undefined) {
      const d2 = descriptors.find(d => isPlainObject(d) && d.ns === settingsNs)
      if (d2 !== undefined) {
        const atPath = sp.length > 0 ? getPath(d2.value, sp) : undefined
        const candidate = sp.length > 0 && atPath !== undefined ? atPath : d2.value
        if (isPlainObject(candidate)) profile = candidate
      }
    }
  }
  return { directoryEntry, profile: profile || {} }
}

function mergeWithCatalog(parsed, catalogById) {
  const merged = []
  for (const m of parsed) {
    const cat = catalogById.get(m.id)
    const out = { id: m.id }
    const catalogName = cat && typeof cat.name === 'string' && cat.name.length > 0 ? cat.name : undefined
    out.name = m.name !== undefined ? m.name : (catalogName !== undefined ? catalogName : m.id)
    const cw = m.contextWindow !== undefined
      ? m.contextWindow
      : (cat && isPositiveInt(cat.contextWindow) ? cat.contextWindow : undefined)
    if (cw !== undefined) out.contextWindow = cw
    const mt = m.maxTokens !== undefined
      ? m.maxTokens
      : (cat && isPositiveInt(cat.maxTokens) ? cat.maxTokens : undefined)
    if (mt !== undefined) out.maxTokens = mt
    const input = m.inputModalities !== undefined
      ? m.inputModalities
      : (cat ? toDshModalities(cat.inputModalities) : undefined)
    if (input !== undefined) out.inputModalities = input
    if ('reasoningEfforts' in m) {
      out.reasoningEfforts = m.reasoningEfforts
      if (isPlainObject(m.reasoningEfforts)) {
        out.reasoningLevels = Array.isArray(m.reasoningLevels) ? [...m.reasoningLevels] : Object.keys(m.reasoningEfforts)
      }
    }
    merged.push(out)
  }
  return merged
}

async function loadOfflineCatalog(provider, settingsNs, llmDiscoverModels) {
  const map = new Map()
  if (provider === undefined || typeof llmDiscoverModels !== 'function') return map
  try {
    // ONLY { provider } is passed so stock discovery answers 100% offline from its catalog.
    const rows = await llmDiscoverModels(settingsNs, { provider })
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (isPlainObject(row) && typeof row.id === 'string' && row.id.length > 0 && !map.has(row.id)) map.set(row.id, row)
      }
    }
  } catch { /* catalog absent or namespace unregistered -> empty fallback map */ }
  return map
}

async function resolveSharedCatalogApi(provider, deps) {
  if (provider === undefined || typeof deps.getCatalogModels !== 'function') return undefined
  try {
    const models = await deps.getCatalogModels(provider)
    return sharedCatalogApi(models)
  } catch {
    return undefined
  }
}

/** Execute one discovery request; always resolves to { status, body } and never throws. */
export async function runDiscovery(payload, deps) {
  const secrets = []
  const fail = (message, status = 200) => ({
    status,
    body: { ok: false, error: sanitizeErrorMessage(message, secrets, 'model discovery failed') },
  })
  try {
    if (!isPlainObject(payload)) return fail('request body must be a JSON object', 400)
    const rawReq = isPlainObject(payload.request) ? payload.request : payload
    const settingsNsCandidate = typeof payload.settingsNs === 'string' && payload.settingsNs.trim().length > 0
      ? payload.settingsNs.trim()
      : (typeof rawReq.settingsNs === 'string' && rawReq.settingsNs.trim().length > 0 ? rawReq.settingsNs.trim() : DEFAULT_SETTINGS_NS)
    if (settingsNsCandidate.length > 256) return fail('settingsNs is too long', 400)
    const settingsNs = settingsNsCandidate

    const provider = typeof rawReq.provider === 'string' && rawReq.provider.trim().length > 0
      ? rawReq.provider.trim() : undefined
    const draftApi = typeof rawReq.api === 'string' && rawReq.api.trim().length > 0
      ? rawReq.api.trim() : undefined
    const draftKeySupplied = typeof rawReq.apiKey === 'string' && rawReq.apiKey.trim().length > 0
    if (typeof rawReq.apiKey === 'string') secrets.push(rawReq.apiKey)
    if (typeof rawReq.apiKey !== 'undefined' && typeof rawReq.apiKey !== 'string') {
      return fail('request.apiKey must be a string')
    }

    let draftBaseURL
    if (rawReq.baseURL !== undefined && rawReq.baseURL !== null) {
      if (typeof rawReq.baseURL !== 'string') return fail('request.baseURL must be a string')
      if (rawReq.baseURL.trim().length > 0) {
        draftBaseURL = rawReq.baseURL.trim()
        if (!isValidHttpUrl(draftBaseURL)) {
          return fail('request.baseURL must be a valid http or https URL with a valid hostname: ' + stripUrlUserinfo(draftBaseURL))
        }
      }
    }

    const stockRequest = {
      ...(provider !== undefined ? { provider } : {}),
      ...(draftBaseURL !== undefined ? { baseURL: draftBaseURL } : {}),
      ...(draftApi !== undefined ? { api: draftApi } : {}),
      ...(draftKeySupplied ? { apiKey: rawReq.apiKey.trim() } : {}),
    }

    const { directoryEntry, profile } = await resolveStoredContext(provider, settingsNs, deps)
    const storedBaseURL = typeof profile.baseURL === 'string' && profile.baseURL.trim().length > 0
      ? profile.baseURL.trim() : undefined
    const directoryBaseURL = directoryEntry && typeof directoryEntry.defaultBaseURL === 'string'
      && directoryEntry.defaultBaseURL.trim().length > 0
      ? directoryEntry.defaultBaseURL.trim() : undefined
    const effectiveBaseURL = draftBaseURL ?? storedBaseURL ?? directoryBaseURL

    const storedApi = typeof profile.api === 'string' && profile.api.trim().length > 0
      ? profile.api.trim() : undefined
    const catalogApi = draftApi === undefined && storedApi === undefined && provider !== undefined
      ? await resolveSharedCatalogApi(provider, deps)
      : undefined
    const hostHint = draftApi === undefined && storedApi === undefined && catalogApi === undefined && effectiveBaseURL !== undefined
      ? hostHintFromBaseUrl(effectiveBaseURL)
      : undefined
    const effectiveApi = draftApi ?? storedApi ?? catalogApi ?? hostHint ?? 'openai-completions'
    const storedHeaders = cleanStoredHeaders(profile.headers)
    addHeaderSecretsToRedaction(storedHeaders, secrets)
    const apiKeyEnv = typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.trim().length > 0
      ? profile.apiKeyEnv.trim() : undefined
    const config = deps.config || {}
    const timeoutMs = clampTimeoutMs(config.timeoutMs)
    const maxBytes = typeof config.maxResponseBytes === 'number' ? config.maxResponseBytes : 4194304
    const userAgent = typeof config.userAgent === 'string' ? config.userAgent : 'deepseek-harness/0.4.1-alpha.1'
    const defaultLevels = config.defaultReasoningLevels
    const doFetch = typeof deps.fetchImpl === 'function'
      ? deps.fetchImpl
      : (url, init) => fetch(url, init)

    // Each attempt (primary listing and stock fallback) gets its own bounded timeoutMs budget.
    const runStockFallback = async (primaryError) => {
      const primaryMsg = sanitizeErrorMessage(primaryError, secrets, '')
      if (typeof deps.llmDiscoverModels !== 'function') return fail(primaryMsg || 'model discovery is unavailable')
      try {
        const fallbackItems = await deps.llmDiscoverModels(settingsNs, stockRequest, AbortSignal.timeout(timeoutMs))
        return { status: 200, body: { ok: true, source: 'fallback', api: effectiveApi, models: cleanStockModels(fallbackItems) } }
      } catch (fallbackError) {
        const fallbackMsg = sanitizeErrorMessage(fallbackError, secrets, '')
        return fail(fallbackMsg || primaryMsg || 'model discovery failed')
      }
    }

    if (effectiveBaseURL === undefined) {
      return runStockFallback(new Error('no baseURL supplied and none configured for this provider'))
    }
    if (!isValidHttpUrl(effectiveBaseURL)) {
      return fail('baseURL must be a valid http or https URL with a valid hostname: ' + stripUrlUserinfo(effectiveBaseURL))
    }

    try {
      let apiKey
      if (draftKeySupplied) {
        const key = rawReq.apiKey.trim()
        secrets.push(key)
        if (!LEGAL_API_KEY.test(key)) {
          throw new Error('API key contains characters no HTTP header can carry; paste the raw key only')
        }
        apiKey = key
      } else if (apiKeyEnv !== undefined) {
        let credentialValue
        if (typeof deps.credentialsResolve === 'function') {
          try {
            const resolved = await deps.credentialsResolve(apiKeyEnv)
            credentialValue = resolved !== null && typeof resolved === 'object' ? resolved.value : undefined
          } catch { credentialValue = undefined }
        }
        if (typeof credentialValue !== 'string' || credentialValue.trim().length === 0) {
          throw new Error('named credential "' + apiKeyEnv + '" is not configured or could not be resolved')
        }
        const key = credentialValue.trim()
        secrets.push(credentialValue, key)
        if (!LEGAL_API_KEY.test(key)) {
          throw new Error('credential "' + apiKeyEnv + '" contains characters no HTTP header can carry')
        }
        apiKey = key
      } else {
        const envNames = directoryEntry && isPlainObject(directoryEntry.nativeAuth) && Array.isArray(directoryEntry.nativeAuth.env)
          ? directoryEntry.nativeAuth.env
          : []
        const env = typeof process !== 'undefined' && process.env ? process.env : {}
        for (const envName of envNames) {
          if (typeof envName !== 'string') continue
          const rawEnv = env[envName]
          if (typeof rawEnv !== 'string' || rawEnv.trim().length === 0) continue
          const key = rawEnv.trim()
          secrets.push(key)
          if (!LEGAL_API_KEY.test(key)) {
            throw new Error('environment credential ' + envName + ' contains characters no HTTP header can carry')
          }
          apiKey = key
          break
        }
      }

      const listingUrl = buildListingUrl(effectiveBaseURL, effectiveApi)
      const safeUrl = stripUrlUserinfo(listingUrl)
      let headers
      try {
        headers = new Headers(Object.entries(storedHeaders))
      } catch {
        throw new Error('stored provider headers contain an invalid header name or value')
      }
      try {
        headers.set('accept', 'application/json')
        headers.set('user-agent', userAgent)
        if (effectiveApi === 'google-generative-ai') {
          if (apiKey !== undefined) headers.set('x-goog-api-key', apiKey)
        } else if (effectiveApi === 'anthropic-messages') {
          headers.set('anthropic-version', ANTHROPIC_VERSION)
          if (apiKey !== undefined) headers.set('x-api-key', apiKey)
        } else if (apiKey !== undefined) {
          headers.set('authorization', 'Bearer ' + apiKey)
        }
      } catch {
        throw new Error('model listing request headers could not be constructed safely')
      }

      let response
      try {
        response = await doFetch(listingUrl, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (networkError) {
        const timedOut = networkError && (networkError.name === 'TimeoutError' || networkError.name === 'AbortError')
        throw new Error(timedOut
          ? 'model listing request timed out after ' + String(timeoutMs) + ' ms: ' + safeUrl
          : 'could not reach ' + safeUrl)
      }

      if (!response || response.ok !== true) {
        try { await response?.body?.cancel() } catch { /* ignore */ }
        const status = response && typeof response.status === 'number' ? response.status : 0
        throw new Error(safeUrl + ' answered ' + String(status) + (status === 401 || status === 403 ? '; check the API key' : ''))
      }

      const text = await readBoundedText(response, maxBytes, safeUrl)
      let bodyJson
      try {
        bodyJson = JSON.parse(text)
      } catch {
        throw new Error(safeUrl + ' did not answer with JSON')
      }
      const parsed = parseModelListing(bodyJson, effectiveApi, defaultLevels)
      const catalogById = await loadOfflineCatalog(provider, settingsNs, deps.llmDiscoverModels)
      const models = mergeWithCatalog(parsed, catalogById)
      return { status: 200, body: { ok: true, source: 'listing', api: effectiveApi, models } }
    } catch (primaryError) {
      return await runStockFallback(primaryError)
    }
  } catch (unexpected) {
    return fail(unexpected)
  }
}
