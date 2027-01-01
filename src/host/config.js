/** Plain plugin configuration normalization (no schemastery dependency). */

import { DEFAULT_REASONING_LEVELS } from '../shared/reasoning.js'

export const DEFAULT_TIMEOUT_MS = 20000
export const MIN_TIMEOUT_MS = 1000
export const MAX_TIMEOUT_MS = 120000
export const DEFAULT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024
export const DEFAULT_USER_AGENT = 'deepseek-harness/0.4.1-alpha.1'
export const DEFAULT_SETTINGS_NS = 'llm-pi-ai'
export const MAX_POST_BODY_BYTES = 64 * 1024
export const PLUGIN_VERSION = '1.0.0'
export const PLUGIN_PACKAGE_NAME = 'dsh-model-discovery-metadata'
export const ROUTE_PREFIX = '/dsh-model-discovery'

/** Shared timeout normalization: non-finite/non-number falls back to default; numbers clamp to 1000..120000. */
export function clampTimeoutMs(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(value)))
    : DEFAULT_TIMEOUT_MS
}

export function normalizeConfig(raw) {
  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const timeoutMs = clampTimeoutMs(source.timeoutMs)
  let defaultReasoningLevels = [...DEFAULT_REASONING_LEVELS]
  if (Array.isArray(source.defaultReasoningLevels)) {
    const cleaned = []
    for (const item of source.defaultReasoningLevels) {
      if (typeof item === 'string' && item.trim().length > 0) cleaned.push(item.trim())
    }
    if (cleaned.length > 0) defaultReasoningLevels = cleaned
  }
  const maxResponseBytes = Number.isInteger(source.maxResponseBytes) && source.maxResponseBytes > 0
    ? source.maxResponseBytes
    : DEFAULT_MAX_RESPONSE_BYTES
  const userAgent = typeof source.userAgent === 'string'
    && source.userAgent.trim().length > 0
    && /^[\x20-\x7E]+$/.test(source.userAgent.trim())
    ? source.userAgent.trim()
    : DEFAULT_USER_AGENT
  return Object.freeze({ timeoutMs, defaultReasoningLevels, maxResponseBytes, userAgent })
}
