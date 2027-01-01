/** Client-side discoverModels wrapper: mount probe passthrough vs live Host GET /models discovery. */

import { isPlainObject, isPositiveInt } from '../shared/base.js'
import { toDshModalities } from '../shared/listing.js'
import { redactSecrets, sanitizeErrorMessage } from '../shared/redact.js'
import { addSnapshot } from './adopt.js'

export const DISCOVER_PATH = 'dsh-know-your-models/discover'
export const DEFAULT_PROTOCOL = 'openai-completions'

/** Exact probe shape: 'provider' defined and NO defined baseURL, api, or apiKey. */
export function isMountInitProbeRequest(request) {
  return isPlainObject(request)
    && request.provider !== undefined
    && request.provider !== null
    && request.baseURL === undefined
    && request.api === undefined
    && request.apiKey === undefined
}

export function defaultDiscoverEndpoint() {
  try {
    const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
      ? document.baseURI
      : 'http://127.0.0.1:3080/'
    return new URL(DISCOVER_PATH, base).href
  } catch {
    return '/dsh-know-your-models/discover'
  }
}

function cleanCandidate(item) {
  if (!isPlainObject(item) || typeof item.id !== 'string' || item.id.length === 0) return null
  const out = { id: item.id }
  if (typeof item.name === 'string' && item.name.length > 0) out.name = item.name
  if (isPositiveInt(item.contextWindow)) out.contextWindow = item.contextWindow
  if (isPositiveInt(item.maxTokens)) out.maxTokens = item.maxTokens
  if (Array.isArray(item.inputModalities)) {
    const input = toDshModalities(item.inputModalities)
    if (input !== undefined) out.inputModalities = input
  }
  if ('reasoningEfforts' in item && (item.reasoningEfforts === false || isPlainObject(item.reasoningEfforts))) {
    out.reasoningEfforts = item.reasoningEfforts
    if (isPlainObject(item.reasoningEfforts)) {
      out.reasoningLevels = Array.isArray(item.reasoningLevels)
        ? item.reasoningLevels.filter(l => typeof l === 'string')
        : Object.keys(item.reasoningEfforts)
    }
  }
  return out
}

/**
 * Read current user activation dynamically per call (never cached at factory time):
 * returns boolean when userActivation.isActive (or injected isUserGesture) is available, else undefined.
 */
function readUserActivationIsActive(isUserGesture) {
  try {
    if (typeof isUserGesture === 'function') {
      const value = isUserGesture()
      return typeof value === 'boolean' ? value : undefined
    }
    const nav = typeof globalThis !== 'undefined' ? globalThis.navigator : undefined
    const ua = nav && nav.userActivation ? nav.userActivation : undefined
    if (ua && typeof ua.isActive === 'boolean') return ua.isActive
  } catch { /* treat as unavailable */ }
  return undefined
}

export function createDiscoverModels({ originalOperations, state, seenInitProbes, fetchImpl, endpoint, isUserGesture }) {
  const seen = seenInitProbes || new Set()
  return async function discoverModels(settingsNs, request) {
    const apiKeyForRedact = request && typeof request.apiKey === 'string' ? request.apiKey : undefined
    const probeKey = String(settingsNs) + '\u0000' + String(request && request.provider)
    if (isMountInitProbeRequest(request)) {
      const uaIsActive = readUserActivationIsActive(isUserGesture)
      const treatAsMountProbe = typeof uaIsActive === 'boolean' ? !uaIsActive : !seen.has(probeKey)
      seen.add(probeKey)
      if (treatAsMountProbe) {
        try {
          return await originalOperations.discoverModels(settingsNs, request)
        } catch (error) {
          return { kind: 'refused', message: sanitizeErrorMessage(error, [apiKeyForRedact], 'model discovery failed') }
        }
      }
    }

    // Assign initiation sequence synchronously BEFORE awaiting the Host response.
    const seq = ++state.callSeq
    const createdAt = Date.now()
    const req = isPlainObject(request) ? request : {}
    const cleanFields = {}
    for (const field of ['provider', 'baseURL', 'api', 'apiKey']) {
      if (typeof req[field] === 'string' && (field !== 'baseURL' || req[field].trim().length > 0)) {
        cleanFields[field] = req[field]
      }
    }
    const payload = {
      ...(typeof settingsNs === 'string' && settingsNs.length > 0 ? { settingsNs } : {}),
      ...cleanFields,
    }

    let answer
    let answerApi
    try {
      const url = typeof endpoint === 'string' && endpoint.length > 0 ? endpoint : defaultDiscoverEndpoint()
      const doFetch = typeof fetchImpl === 'function' ? fetchImpl : (u, init) => fetch(u, init)
      const response = await doFetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      let data = null
      try { data = await response.json() } catch { data = null }
      if (data && data.ok === true && Array.isArray(data.models)) {
        const models = []
        const ids = new Set()
        for (const raw of data.models) {
          const c = cleanCandidate(raw)
          if (c === null || ids.has(c.id)) continue
          ids.add(c.id)
          models.push(c)
        }
        answer = { kind: 'found', models }
        if (typeof data.api === 'string' && data.api.trim().length > 0) answerApi = data.api.trim()
      } else if (data && typeof data.error === 'string') {
        answer = { kind: 'refused', message: redactSecrets(data.error, [apiKeyForRedact]) || 'model discovery was refused' }
      } else {
        const status = response && typeof response.status === 'number' ? response.status : 0
        answer = { kind: 'refused', message: 'Model discovery request failed (HTTP ' + String(status) + ').' }
      }
    } catch (error) {
      answer = { kind: 'refused', message: sanitizeErrorMessage(error, [apiKeyForRedact], 'Model discovery request failed.') }
    }

    if (answer.kind === 'found' && answer.models.length > 0) {
      const byId = new Map()
      for (const m of answer.models) { if (!byId.has(m.id)) byId.set(m.id, m) }
      const api = answerApi !== undefined
        ? answerApi
        : (typeof req.api === 'string' && req.api.trim().length > 0 ? req.api.trim() : DEFAULT_PROTOCOL)
      const baseURL = typeof req.baseURL === 'string' && req.baseURL.trim().length > 0 ? req.baseURL.trim() : undefined
      const provider = typeof req.provider === 'string' && req.provider.length > 0 ? req.provider : undefined
      // Deliberately never store request.apiKey in snapshots.
      addSnapshot(state, {
        settingsNs: typeof settingsNs === 'string' ? settingsNs : '',
        api,
        ...(baseURL !== undefined ? { baseURL } : {}),
        ...(provider !== undefined ? { provider } : {}),
        byId,
        seq,
        createdAt,
        adoptedIds: new Set(),
      }, Date.now())
    }
    return answer
  }
}
