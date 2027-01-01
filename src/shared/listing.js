/**
 * Pure, browser-safe per-model listing field extraction and listing body readers.
 * Supports OpenAI/Anthropic data arrays, generic/Gemini models arrays, and models maps.
 */

import { firstNonEmptyString, getPath, isPlainObject, isPositiveInt } from './base.js'
import { buildReasoningEfforts, GEMINI_API } from './reasoning.js'

export { isPositiveInt } from './base.js'

export const CONTEXT_WINDOW_PATHS = Object.freeze([
  ['contextWindow'],
  ['context_window'],
  ['context_length'],
  ['contextLength'],
  ['context_size'],
  ['max_input_tokens'],
  ['maxInputTokens'],
  ['limit', 'context'],
  ['limits', 'contextWindow'],
  ['limits', 'context_window'],
  ['limits', 'context'],
  ['inputTokenLimit'],
  ['architecture', 'context_length'],
].map(path => Object.freeze(path)))

export const MAX_TOKENS_PATHS = Object.freeze([
  ['maxOutputTokens'],
  ['max_output_tokens'],
  ['maxTokens'],
  ['max_tokens'],
  ['max_completion_tokens'],
  ['limit', 'output'],
  ['limits', 'max_output_tokens'],
  ['limits', 'max_tokens'],
  ['limits', 'output'],
  ['top_provider', 'max_completion_tokens'],
  ['outputTokenLimit'],
  ['output_limit'],
].map(path => Object.freeze(path)))

export const INPUT_MODALITY_ARRAY_PATHS = Object.freeze([
  ['input_modalities'],
  ['inputModalities'],
  ['input_types'],
  ['inputTypes'],
  ['accepted_input_types'],
  ['acceptedInputTypes'],
  ['architecture', 'input_modalities'],
  ['modalities', 'input'],
  ['modalities'],
  ['capabilities', 'input_modalities'],
  ['capabilities', 'input'],
  ['capabilities', 'modalities'],
  ['inputs'],
].map(path => Object.freeze(path)))

export const POSITIVE_VISION_FLAG_PATHS = Object.freeze([
  ['supports_vision'],
  ['supportsVision'],
  ['vision'],
  ['is_vision'],
  ['vision_capable'],
  ['supports_images'],
  ['multimodal'],
  ['capabilities', 'vision'],
  ['capabilities', 'supports_vision'],
  ['capabilities', 'image_input'],
].map(path => Object.freeze(path)))

export const NEGATIVE_VISION_FLAG_PATHS = Object.freeze([
  ['supports_vision'],
  ['supportsVision'],
  ['vision'],
  ['multimodal'],
  ['capabilities', 'vision'],
].map(path => Object.freeze(path)))

export const MODALITY_STRING_PATHS = Object.freeze([
  ['modality'],
  ['modality_type'],
  ['modalityType'],
].map(path => Object.freeze(path)))

export const REASONING_LEVEL_ARRAY_PATHS = Object.freeze([
  ['reasoning_efforts'],
  ['reasoning_levels'],
  ['reasoningLevels'],
  ['supported_reasoning_efforts'],
  ['supportedReasoningEfforts'],
  ['thinking_levels'],
  ['thinkingLevels'],
  ['thinking_efforts'],
  ['thinkingEfforts'],
  ['supported_thinking_levels'],
  ['reasoning', 'efforts'],
  ['reasoning', 'levels'],
  ['reasoning', 'supported_levels'],
  ['reasoning', 'supported_efforts'],
  ['thinking', 'levels'],
  ['thinking', 'efforts'],
  ['capabilities', 'reasoning_levels'],
  ['capabilities', 'thinking_levels'],
  ['capabilities', 'reasoning_efforts'],
  ['capabilities', 'reasoning', 'levels'],
  ['capabilities', 'reasoning', 'efforts'],
].map(path => Object.freeze(path)))

export const REASONING_NEGATIVE_FLAG_PATHS = Object.freeze([
  ['reasoning'],
  ['supports_reasoning'],
  ['supportsReasoning'],
  ['is_reasoning'],
  ['thinking'],
  ['supports_thinking'],
  ['supportsThinking'],
  ['capabilities', 'reasoning'],
  ['capabilities', 'thinking'],
].map(path => Object.freeze(path)))

export const REASONING_POSITIVE_FLAG_PATHS = Object.freeze([
  ['reasoning'],
  ['thinking'],
  ['supports_reasoning'],
  ['supportsReasoning'],
  ['is_reasoning'],
  ['supports_thinking'],
  ['supportsThinking'],
  ['capabilities', 'reasoning'],
  ['capabilities', 'thinking'],
  ['capabilities', 'supports_reasoning'],
].map(path => Object.freeze(path)))

const IMAGE_TOKENS = new Set(['image', 'images', 'vision', 'image_input', 'image-input'])
const TEXT_TOKENS = new Set(['text', 'txt'])

function firstPositiveIntAt(entry, paths) {
  for (const path of paths) {
    const value = getPath(entry, path)
    if (isPositiveInt(value)) return value
  }
  return undefined
}

export function extractContextWindow(entry) {
  if (!isPlainObject(entry)) return undefined
  return firstPositiveIntAt(entry, CONTEXT_WINDOW_PATHS)
}

export function extractMaxTokens(entry) {
  if (!isPlainObject(entry)) return undefined
  return firstPositiveIntAt(entry, MAX_TOKENS_PATHS)
}

/** Normalize modality tokens into pi-ai's ['text'] or ['text','image'] subset, or undefined. */
export function toDshModalities(value) {
  if (!Array.isArray(value) || value.length === 0) return undefined
  let hasText = false
  let hasImage = false
  for (const item of value) {
    if (typeof item !== 'string') continue
    const token = item.trim().toLowerCase()
    if (IMAGE_TOKENS.has(token)) hasImage = true
    else if (TEXT_TOKENS.has(token)) hasText = true
  }
  if (hasImage) return ['text', 'image']
  if (hasText) return ['text']
  return undefined
}

function arrayIncludesToken(value, tokens) {
  if (!Array.isArray(value)) return false
  for (const item of value) {
    if (typeof item === 'string' && tokens.includes(item.trim().toLowerCase())) return true
  }
  return false
}

export function extractInputModalities(entry) {
  if (!isPlainObject(entry)) return undefined
  // 1. Explicit modality arrays: first array yielding a recognized token wins.
  // Arrays with only unrecognized tokens (for example ['audio']) fall through.
  for (const path of INPUT_MODALITY_ARRAY_PATHS) {
    const candidate = getPath(entry, path)
    if (!Array.isArray(candidate)) continue
    const modalities = toDshModalities(candidate)
    if (modalities !== undefined) return modalities
  }
  // 2. Positive vision flags and feature tags.
  for (const path of POSITIVE_VISION_FLAG_PATHS) {
    if (getPath(entry, path) === true) return ['text', 'image']
  }
  if (arrayIncludesToken(entry.features, ['vision', 'image', 'image_input'])) return ['text', 'image']
  // 3. Explicit negative vision flags.
  for (const path of NEGATIVE_VISION_FLAG_PATHS) {
    if (getPath(entry, path) === false) return ['text']
  }
  // 4. Scalar modality string fields.
  for (const path of MODALITY_STRING_PATHS) {
    const value = getPath(entry, path)
    if (typeof value !== 'string') continue
    const token = value.trim().toLowerCase()
    if (token === 'vision' || token === 'multimodal') return ['text', 'image']
    if (token === 'text') return ['text']
  }
  return undefined
}

/** Extract disclosed reasoning per fixed precedence; undefined when undisclosed. */
export function readModelReasoning(entry, api, defaultLevels) {
  if (!isPlainObject(entry)) return undefined
  // 1. First explicit level array (including an empty array, which means false).
  for (const path of REASONING_LEVEL_ARRAY_PATHS) {
    const candidate = getPath(entry, path)
    if (Array.isArray(candidate)) {
      return buildReasoningEfforts({ kind: 'levels', entries: candidate }, api, defaultLevels)
    }
  }
  // 2. Direct reasoningEfforts / reasoning_efforts map or boolean false.
  for (const value of [entry.reasoningEfforts, entry.reasoning_efforts]) {
    if (value === false) return buildReasoningEfforts({ kind: 'boolean', positive: false }, api, defaultLevels)
    if (isPlainObject(value)) return buildReasoningEfforts({ kind: 'map', map: value }, api, defaultLevels)
  }
  // 3. Explicit negative boolean flags.
  for (const path of REASONING_NEGATIVE_FLAG_PATHS) {
    if (getPath(entry, path) === false) return buildReasoningEfforts({ kind: 'boolean', positive: false }, api, defaultLevels)
  }
  // 4. Positive flags, reasoning config object, supported_parameters, or features.
  for (const path of REASONING_POSITIVE_FLAG_PATHS) {
    if (getPath(entry, path) === true) return buildReasoningEfforts({ kind: 'boolean', positive: true }, api, defaultLevels)
  }
  if (isPlainObject(entry.reasoning) && entry.reasoning.enabled !== false && entry.reasoning.supported !== false) {
    return buildReasoningEfforts({ kind: 'boolean', positive: true }, api, defaultLevels)
  }
  if (arrayIncludesToken(entry.supported_parameters, ['reasoning', 'reasoning_effort', 'include_reasoning'])) {
    return buildReasoningEfforts({ kind: 'boolean', positive: true }, api, defaultLevels)
  }
  if (arrayIncludesToken(entry.features, ['reasoning', 'thinking'])) {
    return buildReasoningEfforts({ kind: 'boolean', positive: true }, api, defaultLevels)
  }
  // 5. Undisclosed.
  return undefined
}

function listingEntriesOf(body) {
  if (!isPlainObject(body)) {
    throw new Error('the endpoint\'s model listing reply is not a JSON object')
  }
  if (Array.isArray(body.data)) {
    return { kind: 'data', items: body.data.map(raw => ({ key: undefined, value: raw })) }
  }
  if (Array.isArray(body.models)) {
    return { kind: 'models-array', items: body.models.map(raw => ({ key: undefined, value: raw })) }
  }
  if (body.models !== null && typeof body.models === 'object' && !Array.isArray(body.models)) {
    return { kind: 'models-map', items: Object.entries(body.models).map(([key, value]) => ({ key, value })) }
  }
  throw new Error('the endpoint\'s model listing has neither a "data" array nor a "models" array or object')
}

/**
 * Parse a GET /models JSON body into deduplicated endpoint candidates (no catalog merge).
 * Throws when the JSON body is not a recognized model listing shape.
 */
export function parseModelListing(body, api, defaultLevels) {
  const isGemini = api === GEMINI_API
  const { kind, items } = listingEntriesOf(body)
  const seen = new Set()
  const models = []
  for (const { key, value } of items) {
    if (!isPlainObject(value)) continue
    if (isGemini && Array.isArray(value.supportedGenerationMethods) && !value.supportedGenerationMethods.includes('generateContent')) {
      continue
    }
    let id
    if (kind === 'models-map') {
      id = isGemini ? firstNonEmptyString(key, value.name, value.id) : firstNonEmptyString(key, value.id)
    } else if (isGemini && kind === 'models-array') {
      id = firstNonEmptyString(value.name, value.id)
    } else {
      id = firstNonEmptyString(value.id)
    }
    if (typeof id === 'string' && isGemini) id = id.replace(/^models\//, '')
    if (typeof id !== 'string' || id.length === 0 || id.trim().length === 0 || seen.has(id)) continue
    seen.add(id)

    const model = { id }
    const name = isGemini
      ? firstNonEmptyString(value.displayName, value.display_name)
      : firstNonEmptyString(value.name, value.display_name, value.displayName)
    if (name !== undefined) model.name = name
    const contextWindow = extractContextWindow(value)
    if (contextWindow !== undefined) model.contextWindow = contextWindow
    const maxTokens = extractMaxTokens(value)
    if (maxTokens !== undefined) model.maxTokens = maxTokens
    const inputModalities = extractInputModalities(value)
    if (inputModalities !== undefined) model.inputModalities = inputModalities
    const reasoning = readModelReasoning(value, api, defaultLevels)
    if (reasoning !== undefined) {
      model.reasoningEfforts = reasoning
      if (isPlainObject(reasoning)) model.reasoningLevels = Object.keys(reasoning)
    }
    models.push(model)
  }
  return models
}
