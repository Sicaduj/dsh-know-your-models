/**
 * Pure, testable adoption state machine for Settings > Models rows.
 * No React imports: callers pass explicit state objects and originals.
 */

import { isPlainObject, isPositiveInt } from '../shared/base.js'
import { toDshModalities } from '../shared/listing.js'
import { refilterReasoningEfforts } from '../shared/reasoning.js'

export const MAX_SNAPSHOTS = 16
export const SNAPSHOT_TTL_MS = 30 * 60 * 1000
export const PI_AI_NS = 'llm-pi-ai'
export const DEEPSEEK_NS = 'llm-deepseek'

export function isDeepSeekRow(row) {
  return isPlainObject(row)
    && ('inputModalities' in row || 'systemPromptUpdate' in row || 'toolUpdate' in row)
}

function looksLikeDeepSeekProfile(profile) {
  if (!isPlainObject(profile)) return false
  return ['thinking', 'reasoningEffort', 'streamIdleTimeoutMs', 'maxRequestFilesBytes', 'imageOffloadByteQuantum', 'fileUploadConcurrency'].some(k => k in profile)
}

export function normalizeBaseURL(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/\/+$/, '')
  return trimmed.length > 0 ? trimmed : undefined
}

export function deepEqual(a, b) {
  if (Object.is(a, b)) return true
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false
    }
    return true
  }
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || !deepEqual(a[key], b[key])) return false
  }
  return true
}

/**
 * Default picker-open detector. Client wraps only Update-list setPath calls while picker is open.
 * Stock ModelListEditor mounts <Modal className={...fetchDialog}> on document.body while open.
 * Never touches document at module top-level; safe false in Node/SSR or on errors.
 */
export function defaultIsPickerOpen() {
  try {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false
    if (document.querySelector('div[role="dialog"][class*="fetchDialog"]')) return true
    return false
  } catch {
    return false
  }
}

export function createAdoptionState(options) {
  const opts = options && typeof options === 'object' ? options : {}
  return {
    snapshots: [],
    callSeq: 0,
    isPickerOpen: typeof opts.isPickerOpen === 'function' ? opts.isPickerOpen : defaultIsPickerOpen,
  }
}

function isSnapshotUsableAt(s, now) {
  return s !== null
    && typeof s === 'object'
    && typeof s.seq === 'number'
    && typeof s.createdAt === 'number'
    && now - s.createdAt <= SNAPSHOT_TTL_MS
    && s.byId !== null
    && typeof s.byId === 'object'
    && typeof s.byId.has === 'function'
    && typeof s.byId.get === 'function'
}

/** Pure filter/sort helper: non-expired snapshots, newest initiation seq first, capped. */
export function pruneSnapshots(snapshots, now = Date.now(), maxCount = MAX_SNAPSHOTS) {
  if (!Array.isArray(snapshots)) return []
  return snapshots
    .filter(s => isSnapshotUsableAt(s, now))
    .sort((a, b) => b.seq - a.seq)
    .slice(0, maxCount)
}

/** Insert one snapshot and bound retained snapshots by initiation seq and age. */
export function addSnapshot(state, snapshot, now = Date.now()) {
  if (!snapshot || typeof snapshot !== 'object') return
  if (!snapshot.adoptedIds || typeof snapshot.adoptedIds.has !== 'function' || typeof snapshot.adoptedIds.add !== 'function') {
    snapshot.adoptedIds = new Set()
  }
  state.snapshots = pruneSnapshots([...(Array.isArray(state.snapshots) ? state.snapshots : []), snapshot], now, MAX_SNAPSHOTS)
}

function contextProviderFromPath(path) {
  if (!Array.isArray(path)) return undefined
  let last = -1
  for (let i = 0; i < path.length; i++) {
    if (path[i] === 'providers') last = i
  }
  if (last >= 0 && last + 1 < path.length) {
    const segment = path[last + 1]
    if (typeof segment === 'string' && segment.length > 0) return segment
  }
  return undefined
}

function hasPiAiProfileMarkers(profile) {
  return isPlainObject(profile)
    && ('defaultInput' in profile || 'modelOverrides' in profile || 'compat' in profile || 'api' in profile)
}

/**
 * Choose the best non-expired snapshot for a target row list and context.
 * Pure: never mutates snapshots, adoptedIds, or adoption state.
 *
 * Hard compatibility gates:
 *  - non-empty rows list with at least one enrichable (non-DeepSeek, string-id) row
 *  - never llm-deepseek namespace, DeepSeek rows, or DeepSeek profile markers
 *  - never conflicting baseURLs (when both context and snapshot name one) or provider route paths
 *  - namespace mismatch allowed only for pi-ai adapter vs a pi-ai side namespace with corroborating context
 * Overlap gate:
 *  - overlap (distinct target row ids present in snapshot.byId) must be >= 1
 *  - in setPath mode, when n distinct newly introduced row ids are present (ids not in priorRows),
 *    the number k of those new ids found in snapshot.byId must satisfy k >= max(1, floor(0.5 * n))
 *    (single new id -> k >= 1).
 * Ranking: weighted context match (provider path > baseURL > namespace) then overlapNew/overlap,
 * then highest initiation seq (never resolution completion order).
 */
export function selectSnapshot(snapshots, rows, context = {}, now = Date.now()) {
  if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(snapshots)) return null
  const ctxNs = typeof context.ns === 'string' && context.ns.length > 0 ? context.ns : undefined
  if (ctxNs === DEEPSEEK_NS) return null
  const profile = isPlainObject(context.profile) ? context.profile : undefined
  if (looksLikeDeepSeekProfile(profile)) return null

  const ctxBaseURL = profile ? normalizeBaseURL(profile.baseURL) : undefined
  const path = Array.isArray(context.path) ? context.path : undefined
  const pathHasProviders = Array.isArray(path) && path.includes('providers')
  const ctxProvider = contextProviderFromPath(path)
  const hasPriorRows = Array.isArray(context.priorRows)
  const priorIds = new Set()
  if (hasPriorRows) {
    for (const p of context.priorRows) {
      if (isPlainObject(p) && typeof p.id === 'string' && p.id.length > 0) priorIds.add(p.id)
    }
  }

  const rowIds = []
  const seenRowIds = new Set()
  for (const r of rows) {
    if (!isPlainObject(r) || isDeepSeekRow(r)) continue
    if (typeof r.id !== 'string' || r.id.length === 0 || seenRowIds.has(r.id)) continue
    seenRowIds.add(r.id)
    rowIds.push(r.id)
  }
  if (rowIds.length === 0) return null
  const newIds = hasPriorRows ? rowIds.filter(id => !priorIds.has(id)) : []

  let best = null
  let bestScore = -1
  for (const s of snapshots) {
    if (!isSnapshotUsableAt(s, now) || s.byId.size === 0) continue
    const snapNs = typeof s.settingsNs === 'string' ? s.settingsNs : undefined
    if (snapNs === DEEPSEEK_NS) continue

    const snapBase = normalizeBaseURL(s.baseURL)
    const baseURLMatch = ctxBaseURL !== undefined && snapBase !== undefined && ctxBaseURL === snapBase
    const baseURLConflict = ctxBaseURL !== undefined && snapBase !== undefined && ctxBaseURL !== snapBase
    if (baseURLConflict) continue

    const snapProvider = typeof s.provider === 'string' && s.provider.length > 0 ? s.provider : undefined
    if (snapProvider !== undefined && ctxProvider !== undefined && snapProvider !== ctxProvider) continue
    const providerMatch = snapProvider !== undefined && ctxProvider !== undefined && snapProvider === ctxProvider
    const nsMatch = ctxNs !== undefined && snapNs !== undefined && ctxNs === snapNs

    if (ctxNs !== undefined && snapNs !== undefined && ctxNs !== snapNs) {
      if (ctxNs !== PI_AI_NS && snapNs !== PI_AI_NS) continue
      if (ctxNs === PI_AI_NS && snapNs !== PI_AI_NS) continue
      const corroborated = pathHasProviders || providerMatch || baseURLMatch
        || (snapProvider !== undefined && snapProvider === ctxNs) || hasPiAiProfileMarkers(profile)
      if (!corroborated) continue
    }

    let overlap = 0
    for (const id of rowIds) if (s.byId.has(id)) overlap += 1
    if (overlap === 0) continue

    let overlapNew = 0
    if (hasPriorRows) {
      for (const id of newIds) if (s.byId.has(id)) overlapNew += 1
      if (newIds.length > 0) {
        const required = Math.max(1, Math.floor(0.5 * newIds.length))
        if (overlapNew < required) continue
      }
    } else {
      overlapNew = overlap
    }

    const score = (providerMatch ? 100000 : 0)
      + (baseURLMatch ? 20000 : 0)
      + (nsMatch ? 5000 : 0)
      + overlapNew * 200
      + overlap * 10
    if (best === null || score > bestScore || (score === bestScore && s.seq > best.seq)) {
      best = s
      bestScore = score
    }
  }
  return best
}

/**
 * Compute enriched row copy from a candidate. Preserves id, name, and other fields.
 * Returns the original row reference when nothing changes (or row is guarded).
 */
export function enrichRowFromCandidate(row, candidate, api) {
  if (!isPlainObject(row) || isDeepSeekRow(row) || !isPlainObject(candidate)) return row
  const out = { ...row }
  if (isPositiveInt(candidate.contextWindow)) out.contextWindow = candidate.contextWindow
  if (isPositiveInt(candidate.maxTokens)) out.maxTokens = candidate.maxTokens
  if (Array.isArray(candidate.inputModalities) && candidate.inputModalities.length > 0) {
    const input = toDshModalities(candidate.inputModalities)
    if (input !== undefined) out.input = input
  }
  if ('reasoningEfforts' in candidate) {
    const efforts = refilterReasoningEfforts(candidate.reasoningEfforts, api)
    if (efforts === false || (isPlainObject(efforts) && Object.keys(efforts).length > 0)) {
      out.reasoningEfforts = efforts
    }
  }
  const changed = Object.keys(out).length !== Object.keys(row).length
    || ['contextWindow', 'maxTokens', 'input', 'reasoningEfforts'].some(key => !deepEqual(out[key], row[key]))
  return changed ? out : row
}

function targetApiFor(profile, snapshot) {
  return profile && typeof profile.api === 'string' && profile.api.trim().length > 0
    ? profile.api.trim()
    : (typeof snapshot.api === 'string' && snapshot.api.trim().length > 0 ? snapshot.api.trim() : 'openai-completions')
}


/**
 * Pure per-list transform for Update list confirmation while picker is open.
 * priorRows identifies kept listed rows (priorIds): kept rows update ONLY input and
 * reasoningEfforts so stock capacity <input> editing text and draft values never diverge.
 * Newly added rows (id not in priorIds) receive all four fields via enrichRowFromCandidate.
 * Enriches EVERY row whose id is in snapshot.byId (new and kept rows alike), preserves
 * id/name/other fields, skips unlisted and DeepSeek rows. No Set or priorRow state.
 */
export function computeSetPathRows(rows, snapshot, profileObj, priorRows = []) {
  if (!Array.isArray(rows) || snapshot === null || typeof snapshot !== 'object') return rows
  const api = targetApiFor(profileObj, snapshot)
  const priorIds = new Set()
  if (Array.isArray(priorRows)) {
    for (const p of priorRows) {
      if (isPlainObject(p) && typeof p.id === 'string' && p.id.length > 0) priorIds.add(p.id)
    }
  }
  return rows.map((r) => {
    if (!isPlainObject(r) || typeof r.id !== 'string' || r.id.length === 0) return r
    if (isDeepSeekRow(r) || !snapshot.byId.has(r.id)) return r
    const candidate = snapshot.byId.get(r.id)
    if (priorIds.has(r.id)) return enrichKeptRowFields(r, candidate, api)
    return enrichRowFromCandidate(r, candidate, api)
  })
}

/**
 * Kept-row Update-list transform: update ONLY input and reasoningEfforts from candidate.
 * contextWindow, maxTokens, and name are NEVER written on kept rows (aligns with stock kept-capacity
 * rule and avoids desyncing useModelRows capacity <input> editing text from model values).
 */
function enrichKeptRowFields(row, candidate, api) {
  if (!isPlainObject(candidate)) return row
  const out = { ...row }
  if (Array.isArray(candidate.inputModalities) && candidate.inputModalities.length > 0) {
    const input = toDshModalities(candidate.inputModalities)
    if (input !== undefined) out.input = input
  }
  if ('reasoningEfforts' in candidate) {
    const efforts = refilterReasoningEfforts(candidate.reasoningEfforts, api)
    if (efforts === false || (isPlainObject(efforts) && Object.keys(efforts).length > 0)) {
      out.reasoningEfforts = efforts
    }
  }
  const changed = Object.keys(out).length !== Object.keys(row).length
    || !deepEqual(out.input, row.input)
    || !deepEqual(out.reasoningEfforts, row.reasoningEfforts)
  return changed ? out : row
}


function checkPickerOpen(state, options) {
  try {
    if (options && typeof options.isPickerOpen === 'function') return Boolean(options.isPickerOpen())
    if (state && typeof state.isPickerOpen === 'function') return Boolean(state.isPickerOpen())
    return Boolean(defaultIsPickerOpen())
  } catch {
    return false
  }
}

/**
 * Intercept schema.setPath only for ['models'] array updates and picker Modal is open (adoptPicked).
 * When picker closed or snapshot missing, calls original schema.setPath unchanged without state mutation.
 */
export function applySetPath(originalSchema, state, obj, path, value, options) {
  if (!(Array.isArray(path) && path.length === 1 && path[0] === 'models' && Array.isArray(value))) {
    return originalSchema.setPath(obj, path, value)
  }
  if (!checkPickerOpen(state, options)) return originalSchema.setPath(obj, path, value)
  const priorRaw = typeof originalSchema.getPath === 'function' ? safeGetModels(originalSchema, obj) : (obj && obj.models)
  const priorRows = Array.isArray(priorRaw) ? priorRaw : []
  const snapshot = selectSnapshot(state.snapshots, value, { profile: obj, path, priorRows }, Date.now())
  if (snapshot === null) return originalSchema.setPath(obj, path, value)
  const outRows = computeSetPathRows(value, snapshot, obj, priorRows)
  return originalSchema.setPath(obj, path, outRows)
}

function safeGetModels(originalSchema, obj) {
  try { return originalSchema.getPath(obj, ['models']) } catch { return isPlainObject(obj) ? obj.models : undefined }
}

/**
 * CustomProviderCard first-Create fill: stock adopt() already placed contextWindow,
 * maxTokens, and input on Update list, so row capacities/input/name are NEVER rewritten here.
 * Fill candidate reasoningEfforts (protocol-refiltered) ONLY when row lacks own 'reasoningEfforts'.
 * Mark considered ids in adoptedIds so retries after a failed Create never touch them again.
 */
function enrichCreateRows(state, ns, path, rows, profile) {
  const snapshot = selectSnapshot(state.snapshots, rows, { ns, path, profile }, Date.now())
  if (snapshot === null) return rows
  const api = targetApiFor(profile, snapshot)
  let changed = false
  const outRows = rows.map((r) => {
    if (!isPlainObject(r) || typeof r.id !== 'string' || r.id.length === 0) return r
    if (isDeepSeekRow(r) || !snapshot.byId.has(r.id)) return r
    if (snapshot.adoptedIds.has(r.id)) return r
    const candidate = snapshot.byId.get(r.id)
    snapshot.adoptedIds.add(r.id)
    if (!isPlainObject(candidate) || !('reasoningEfforts' in candidate)) return r
    if (Object.prototype.hasOwnProperty.call(r, 'reasoningEfforts')) return r
    const efforts = refilterReasoningEfforts(candidate.reasoningEfforts, api)
    if (efforts === false || (isPlainObject(efforts) && Object.keys(efforts).length > 0)) {
      changed = true
      return { ...r, reasoningEfforts: efforts }
    }
    return r
  })
  return changed ? outRows : rows
}

/**
 * writeSettings enrichment ONLY for CustomProviderCard whole-profile create ops.
 * Target A ('models' array ops from ProviderEditor pathOps) are NEVER touched (WYSIWYG).
 */
export function applyWriteSettingsOps(state, ns, ops) {
  if (!Array.isArray(ops) || ns === DEEPSEEK_NS) return ops
  let anyChanged = false
  const nextOps = ops.map((op) => {
    if (!isPlainObject(op) || op.op !== 'set') return op
    const isProfileTarget = isPlainObject(op.value) && Array.isArray(op.value.models)
      && !looksLikeDeepSeekProfile(op.value)
      && (ns === PI_AI_NS || (Array.isArray(op.path) && op.path.includes('providers')))
    if (isProfileTarget) {
      const newModels = enrichCreateRows(state, ns, op.path, op.value.models, op.value)
      if (newModels === op.value.models) return op
      anyChanged = true
      return { ...op, value: { ...op.value, models: newModels } }
    }
    return op
  })
  return anyChanged ? nextOps : ops
}

/** WeakMap cache helper: stable wrapped identity per original object identity. */
export function getOrCreateCached(cache, key, factory) {
  const cacheable = (typeof key === 'object' && key !== null) || typeof key === 'function'
  if (!cacheable) return factory(key)
  let value = cache.get(key)
  if (value === undefined) {
    value = factory(key)
    cache.set(key, value)
  }
  return value
}
