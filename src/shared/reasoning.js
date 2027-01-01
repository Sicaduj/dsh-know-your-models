/**
 * Pure, browser-safe reasoningEfforts builders and protocol rules matching
 * llm-pi-ai's THINKING_LEVELS, config schema, and Gemini levelsOnly rules.
 */

import { isPlainObject } from './base.js'

export const THINKING_LEVELS = Object.freeze(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
export const GEMINI_LEVELS = Object.freeze(['minimal', 'low', 'medium', 'high', 'xhigh'])
export const DEFAULT_REASONING_LEVELS = Object.freeze(['low', 'medium', 'high'])
export const GEMINI_API = 'google-generative-ai'

const LEVEL_ALIASES = new Map([
  ['off', { key: 'off', preferredWire: null }],
  ['disabled', { key: 'off', preferredWire: null }],
  ['none', { key: 'off', preferredWire: 'none' }],
  ['minimal', { key: 'minimal', preferredWire: 'minimal' }],
  ['min', { key: 'minimal', preferredWire: 'minimal' }],
  ['low', { key: 'low', preferredWire: 'low' }],
  ['medium', { key: 'medium', preferredWire: 'medium' }],
  ['med', { key: 'medium', preferredWire: 'medium' }],
  ['high', 'high'],
  ['xhigh', 'xhigh'],
  ['x-high', 'xhigh'],
  ['x_high', 'xhigh'],
  ['extra-high', 'xhigh'],
  ['extrahigh', 'xhigh'],
  ['max', 'max'],
  ['maximum', 'max'],
].map((entry) => {
  const [name, val] = entry
  return [name, typeof val === 'string' ? { key: val, preferredWire: val } : val]
}))

/** Normalize one level token (trim, lowercase) to { key, preferredWire } or null. */
export function normalizeLevelToken(raw) {
  if (typeof raw !== 'string') return null
  return LEVEL_ALIASES.get(raw.trim().toLowerCase()) ?? null
}

/** pi-ai wire rule: null only for 'off', non-empty string otherwise. */
export function isValidWire(level, wire) {
  if (level === 'off') return wire === null || (typeof wire === 'string' && wire.length > 0)
  return typeof wire === 'string' && wire.length > 0
}

function defaultWireFor(key) {
  return key === 'off' ? null : key
}

function orderedObject(pairs) {
  const byKey = new Map()
  for (const [key, wire] of pairs) {
    if (!byKey.has(key)) byKey.set(key, wire)
  }
  const out = {}
  for (const level of THINKING_LEVELS) {
    if (byKey.has(level)) out[level] = byKey.get(level)
  }
  return out
}

function hasNonOff(map) {
  for (const level of THINKING_LEVELS) {
    if (level !== 'off' && Object.hasOwn(map, level)) return true
  }
  return false
}

function hasGeminiKey(map) {
  return GEMINI_LEVELS.some(level => Object.hasOwn(map, level))
}

/** Normalize and protocol-filter defaultLevels for positive boolean/fallback use. */
function normalizedDefaultLevels(api, defaultLevels) {
  const raw = Array.isArray(defaultLevels) && defaultLevels.length > 0
    ? defaultLevels
    : DEFAULT_REASONING_LEVELS
  const levels = []
  const seen = new Set()
  for (const item of raw) {
    const token = normalizeLevelToken(item)
    if (token === null || seen.has(token.key)) continue
    seen.add(token.key)
    levels.push(token)
  }
  const order = api === GEMINI_API ? GEMINI_LEVELS : THINKING_LEVELS
  levels.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  if (api === GEMINI_API) {
    const geminiKeys = levels.filter(t => GEMINI_LEVELS.includes(t.key)).map(t => t.key)
    const chosen = geminiKeys.length > 0 ? geminiKeys : [...DEFAULT_REASONING_LEVELS]
    const out = {}
    for (const key of GEMINI_LEVELS) {
      if (chosen.includes(key)) out[key] = key
    }
    return out
  }
  let pairs = levels.map(t => [t.key, t.preferredWire])
  let out = orderedObject(pairs)
  if (!hasNonOff(out)) {
    out = {}
    for (const key of DEFAULT_REASONING_LEVELS) out[key] = key
  }
  return out
}

function buildFromMap(map, api) {
  if (!isPlainObject(map)) return undefined
  if (api === GEMINI_API) {
    const allowed = new Set()
    for (const rawKey of Object.keys(map)) {
      const token = normalizeLevelToken(rawKey)
      if (token !== null && GEMINI_LEVELS.includes(token.key)) allowed.add(token.key)
    }
    const out = {}
    for (const level of GEMINI_LEVELS) {
      if (allowed.has(level)) out[level] = level
    }
    return hasGeminiKey(out) ? out : false
  }
  const pairs = []
  for (const [rawKey, rawVal] of Object.entries(map)) {
    const token = normalizeLevelToken(rawKey)
    if (token === null) continue
    const wire = isValidWire(token.key, rawVal) ? rawVal : defaultWireFor(token.key)
    pairs.push([token.key, wire])
  }
  const out = orderedObject(pairs)
  return hasNonOff(out) ? out : false
}

function buildFromLevels(entries, api, defaultLevels) {
  if (!Array.isArray(entries)) return undefined
  if (entries.length === 0) return false
  const seen = new Set()
  const tokens = []
  for (const item of entries) {
    const token = normalizeLevelToken(item)
    if (token === null || seen.has(token.key)) continue
    seen.add(token.key)
    tokens.push(token)
  }
  if (api === GEMINI_API) {
    const allowed = new Set(tokens.filter(t => GEMINI_LEVELS.includes(t.key)).map(t => t.key))
    const out = {}
    for (const level of GEMINI_LEVELS) {
      if (allowed.has(level)) out[level] = level
    }
    if (hasGeminiKey(out)) return out
    const positiveIndicated = tokens.some(t => t.key !== 'off')
    return positiveIndicated ? normalizedDefaultLevels(api, defaultLevels) : false
  }
  const order = THINKING_LEVELS
  const sorted = [...tokens].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  const out = orderedObject(sorted.map(t => [t.key, t.preferredWire]))
  return hasNonOff(out) ? out : false
}

/**
 * Build a schema-valid pi-ai reasoningEfforts value from a disclosed source.
 * Returns undefined when undisclosed, false for explicit non-reasoning, or a
 * protocol-valid non-empty map with at least one non-'off' level.
 */
export function buildReasoningEfforts(source, api, defaultLevels) {
  if (source === undefined || source === null || !isPlainObject(source)) return undefined
  const protocol = typeof api === 'string' ? api : ''
  const defaults = Array.isArray(defaultLevels) && defaultLevels.length > 0
    ? defaultLevels
    : DEFAULT_REASONING_LEVELS
  switch (source.kind) {
    case 'levels':
      return Array.isArray(source.entries)
        ? buildFromLevels(source.entries, protocol, defaults)
        : undefined
    case 'map':
      return isPlainObject(source.map) ? buildFromMap(source.map, protocol) : undefined
    case 'boolean':
      return source.positive === false
        ? false
        : source.positive === true
          ? normalizedDefaultLevels(protocol, defaults)
          : undefined
    default:
      return undefined
  }
}

/**
 * Re-filter an already-built candidate reasoningEfforts map for a target protocol.
 * Preserves valid non-Gemini wire strings; enforces Gemini levelsOnly key->key values.
 * Returns undefined ONLY when existingEfforts is undefined; otherwise false or a valid map.
 */
export function refilterReasoningEfforts(existingEfforts, api) {
  if (existingEfforts === undefined) return undefined
  if (existingEfforts === false) return false
  if (!isPlainObject(existingEfforts)) return false
  if (api === GEMINI_API) {
    const out = {}
    for (const level of GEMINI_LEVELS) {
      if (Object.hasOwn(existingEfforts, level)) out[level] = level
    }
    return hasGeminiKey(out) ? out : false
  }
  const out = {}
  for (const level of THINKING_LEVELS) {
    if (!Object.hasOwn(existingEfforts, level)) continue
    const wire = existingEfforts[level]
    if (isValidWire(level, wire)) out[level] = wire
  }
  return hasNonOff(out) ? out : false
}
