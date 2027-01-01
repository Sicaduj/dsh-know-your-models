import test from 'node:test'
import assert from 'node:assert/strict'
import { isPlainObject } from '../src/shared/base.js'
import {
  THINKING_LEVELS, GEMINI_LEVELS, DEFAULT_REASONING_LEVELS,
  buildReasoningEfforts, refilterReasoningEfforts, isValidWire, normalizeLevelToken,
} from '../src/shared/reasoning.js'
import {
  CONTEXT_WINDOW_PATHS, MAX_TOKENS_PATHS, INPUT_MODALITY_ARRAY_PATHS,
  REASONING_LEVEL_ARRAY_PATHS, REASONING_NEGATIVE_FLAG_PATHS, REASONING_POSITIVE_FLAG_PATHS,
  extractContextWindow, extractMaxTokens, extractInputModalities, toDshModalities,
  readModelReasoning, parseModelListing,
} from '../src/shared/listing.js'
import { redactSecrets, sanitizeErrorMessage, stripUrlUserinfo } from '../src/shared/redact.js'
function setAtPath(root, path, value) {
  const copy = { ...root }
  let cur = copy
  for (let i = 0; i < path.length - 1; i++) {
    cur[path[i]] = { ...(cur[path[i]] && typeof cur[path[i]] === 'object' ? cur[path[i]] : {}) }
    cur = cur[path[i]]
  }
  cur[path[path.length - 1]] = value
  return copy
}
function assertValidEffortsOrFalse(value, api) {
  if (value === false) return
  assert.ok(isPlainObject(value), 'expected plain object or false, got ' + String(value))
  const keys = Object.keys(value)
  assert.ok(keys.length >= 1, 'non-empty map required')
  for (const key of keys) {
    assert.ok(THINKING_LEVELS.includes(key), 'key in THINKING_LEVELS: ' + key)
    assert.ok(isValidWire(key, value[key]), 'valid wire for ' + key)
  }
  assert.ok(keys.some(k => k !== 'off'), 'at least one non-off key')
  if (api === 'google-generative-ai') {
    for (const key of keys) {
      assert.ok(GEMINI_LEVELS.includes(key), 'Gemini allowed key ' + key)
      assert.equal(value[key], key, 'Gemini levelsOnly value === key')
    }
    assert.ok(!keys.includes('off'), 'Gemini never offers off')
  }
}
test('level token normalization covers documented aliases and rejects garbage', () => {
  assert.deepEqual(normalizeLevelToken(' OFF '), { key: 'off', preferredWire: null })
  assert.deepEqual(normalizeLevelToken('Disabled'), { key: 'off', preferredWire: null })
  assert.deepEqual(normalizeLevelToken('none'), { key: 'off', preferredWire: 'none' })
  assert.deepEqual(normalizeLevelToken('MIN'), { key: 'minimal', preferredWire: 'minimal' })
  assert.deepEqual(normalizeLevelToken('med'), { key: 'medium', preferredWire: 'medium' })
  for (const alias of ['xhigh', 'x-high', 'x_high', 'extra-high', 'extrahigh']) {
    assert.equal(normalizeLevelToken(alias).key, 'xhigh')
  }
  for (const alias of ['max', 'maximum']) assert.equal(normalizeLevelToken(alias).key, 'max')
  assert.equal(normalizeLevelToken('turbo'), null)
  assert.equal(normalizeLevelToken(''), null)
  assert.equal(normalizeLevelToken(42), null)
})
test('buildReasoningEfforts levels ordering, dedupe, wires, and non-off requirement', () => {
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'levels', entries: ['high', 'off', 'low', 'minimal'] }, 'openai-completions'),
    { off: null, minimal: 'minimal', low: 'low', high: 'high' },
  )
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'levels', entries: ['none', 'off', 'low'] }, 'openai-completions'),
    { off: 'none', low: 'low' },
  )
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'levels', entries: ['off', 'none', 'medium'] }, 'openai-completions'),
    { off: null, medium: 'medium' },
  )
  assert.equal(buildReasoningEfforts({ kind: 'levels', entries: [] }, 'openai-completions'), false)
  assert.equal(buildReasoningEfforts({ kind: 'levels', entries: [] }, 'google-generative-ai'), false)
  assert.equal(buildReasoningEfforts({ kind: 'levels', entries: ['off', 'none'] }, 'openai-completions'), false)
  assert.equal(buildReasoningEfforts({ kind: 'levels', entries: ['bogus'] }, 'openai-completions'), false)
  assert.equal(buildReasoningEfforts({ kind: 'levels', entries: 'high' }, 'openai-completions'), undefined)
  assert.equal(buildReasoningEfforts(null, 'openai-completions'), undefined)
  assert.equal(buildReasoningEfforts(undefined, 'openai-completions'), undefined)
  assert.equal(buildReasoningEfforts({ kind: 'unknown' }, 'openai-completions'), undefined)
})
test('buildReasoningEfforts Gemini rules: levelsOnly, no off, no null, explicit false', () => {
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'levels', entries: ['off', 'max', 'low', 'high', 'minimal'] }, 'google-generative-ai'),
    { minimal: 'minimal', low: 'low', high: 'high' },
  )
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'levels', entries: ['off', 'max'] }, 'google-generative-ai'),
    { low: 'low', medium: 'medium', high: 'high' },
  )
  assert.equal(buildReasoningEfforts({ kind: 'levels', entries: ['off', 'none'] }, 'google-generative-ai'), false)
  assert.equal(buildReasoningEfforts({ kind: 'boolean', positive: false }, 'google-generative-ai'), false)
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'boolean', positive: true }, 'google-generative-ai', ['off', 'high', 'max']),
    { high: 'high' },
  )
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'boolean', positive: true }, 'google-generative-ai', ['off']),
    { low: 'low', medium: 'medium', high: 'high' },
  )
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'map', map: { off: null, low: 'custom-wire', max: 'max' } }, 'google-generative-ai'),
    { low: 'low' },
  )
})
test('buildReasoningEfforts map and boolean kinds', () => {
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'map', map: { high: 'HIGH_WIRE', off: null, low: 42 } }, 'openai-completions'),
    { off: null, low: 'low', high: 'HIGH_WIRE' },
  )
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'map', map: { off: 'none', xhigh: 'x' } }, 'openai-completions'),
    { off: 'none', xhigh: 'x' },
  )
  assert.equal(buildReasoningEfforts({ kind: 'map', map: { off: null } }, 'openai-completions'), false)
  assert.equal(buildReasoningEfforts({ kind: 'map', map: {} }, 'openai-completions'), false)
  assert.equal(buildReasoningEfforts({ kind: 'boolean', positive: false }, 'openai-completions'), false)
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'boolean', positive: true }, 'openai-completions', ['max', 'minimal']),
    { minimal: 'minimal', max: 'max' },
  )
  assert.deepEqual(
    buildReasoningEfforts({ kind: 'boolean', positive: true }, 'openai-completions'),
    { low: 'low', medium: 'medium', high: 'high' },
  )
  assert.deepEqual(DEFAULT_REASONING_LEVELS, ['low', 'medium', 'high'])
})
test('refilterReasoningEfforts contract and property sweep never emits invalid maps', () => {
  assert.equal(refilterReasoningEfforts(undefined, 'openai-completions'), undefined)
  assert.equal(refilterReasoningEfforts(false, 'google-generative-ai'), false)
  assert.deepEqual(
    refilterReasoningEfforts({ off: null, low: 'custom-low', bogus: 'x', high: '' }, 'openai-completions'),
    { off: null, low: 'custom-low' },
  )
  assert.deepEqual(
    refilterReasoningEfforts({ high: 'custom-high', minimal: 'minimal' }, 'google-generative-ai'),
    { minimal: 'minimal', high: 'high' },
  )
  assert.equal(refilterReasoningEfforts({ off: null }, 'openai-completions'), false)
  assert.deepEqual(refilterReasoningEfforts({ off: 'none', high: 'x' }, 'google-generative-ai'), { high: 'high' })
  assert.equal(refilterReasoningEfforts({ off: 'none' }, 'google-generative-ai'), false)
  const pool = ['off', 'none', 'disabled', 'low', 'medium', 'high', 'xhigh', 'max', 'minimal', 'garbage', '', null, 1]
  const apis = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']
  let seed = 123456789
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000 }
  for (let iter = 0; iter < 600; iter++) {
    const api = apis[iter % apis.length]
    const entries = Array.from({ length: Math.floor(rand() * 8) }, () => pool[Math.floor(rand() * pool.length)])
    const map = Object.fromEntries(entries.map(e => [String(e), pool[Math.floor(rand() * pool.length)]]))
    for (const source of [
      { kind: 'levels', entries },
      { kind: 'map', map },
      { kind: 'boolean', positive: rand() > 0.5 },
      undefined,
    ]) {
      const built = buildReasoningEfforts(source, api)
      if (built !== undefined) assertValidEffortsOrFalse(built, api)
      for (const ref of [refilterReasoningEfforts(built, api), refilterReasoningEfforts(map, api)]) {
        if (ref !== undefined) assertValidEffortsOrFalse(ref, api)
      }
    }
  }
})
test('contextWindow and maxTokens all paths and positive integer boundaries', () => {
  for (const path of CONTEXT_WINDOW_PATHS) {
    const entry = setAtPath({}, path, 128000)
    assert.equal(extractContextWindow(entry), 128000, path.join('.'))
  }
  for (const path of MAX_TOKENS_PATHS) {
    const entry = setAtPath({}, path, 8192)
    assert.equal(extractMaxTokens(entry), 8192, path.join('.'))
  }
  for (const bad of [0, -1, -100, 1.5, '8192', NaN, Infinity, true, null, undefined]) {
    assert.equal(extractContextWindow({ contextWindow: bad }), undefined, 'cw rejects ' + String(bad))
    assert.equal(extractMaxTokens({ maxTokens: bad }), undefined, 'mt rejects ' + String(bad))
  }
  assert.equal(extractContextWindow({ contextWindow: 0, context_length: 64000, limit: { context: 99999 } }), 64000)
  assert.equal(extractMaxTokens({ maxOutputTokens: 'x', limit: { output: 4096 }, max_tokens: 2048 }), 2048)
  assert.equal(extractMaxTokens({ maxOutputTokens: 'x', max_tokens: 0, limit: { output: 4096 } }), 4096)
})
test('inputModalities extraction arrays, flags, features, and modality strings', () => {
  assert.deepEqual(extractInputModalities({ input_modalities: ['text', 'image'] }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ inputModalities: ['IMAGE'] }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ modalities: { input: ['txt'] } }), ['text'])
  assert.deepEqual(extractInputModalities({ modalities: ['audio', 'image'] }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ input_modalities: ['audio'], supports_vision: true }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ input_modalities: ['pdf'], supportsVision: false }), ['text'])
  assert.deepEqual(extractInputModalities({ features: ['Vision'] }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ features: ['image_input'] }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ capabilities: { image_input: true } }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ capabilities: { vision: false } }), ['text'])
  assert.deepEqual(extractInputModalities({ modality: 'Vision' }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ modality: 'multimodal' }), ['text', 'image'])
  assert.deepEqual(extractInputModalities({ modality: 'text' }), ['text'])
  assert.equal(extractInputModalities({ input_modalities: [] }), undefined)
  assert.equal(extractInputModalities({ inputModalities: ['audio', 'video'] }), undefined)
  assert.equal(extractInputModalities({}), undefined)
  assert.deepEqual(toDshModalities(['image']), ['text', 'image'])
  assert.deepEqual(toDshModalities(['text', 'text']), ['text'])
  assert.equal(toDshModalities([]), undefined)
  assert.equal(toDshModalities(['audio']), undefined)
  for (const path of INPUT_MODALITY_ARRAY_PATHS) {
    const entry = setAtPath({}, path, ['text'])
    assert.deepEqual(extractInputModalities(entry), ['text'], path.join('.'))
  }
})
test('readModelReasoning precedence, empty list, non-array skip, maps, flags', () => {
  for (const path of REASONING_LEVEL_ARRAY_PATHS) {
    const entry = setAtPath({}, path, ['low', 'high'])
    assert.deepEqual(readModelReasoning(entry, 'openai-completions'), { low: 'low', high: 'high' }, path.join('.'))
  }
  assert.equal(readModelReasoning({ reasoning_levels: [], reasoning: true }, 'openai-completions'), false)
  assert.deepEqual(
    readModelReasoning({ reasoning_levels: 'not-an-array', reasoning: true }, 'openai-completions'),
    { low: 'low', medium: 'medium', high: 'high' },
  )
  assert.equal(readModelReasoning({ reasoningEfforts: false }, 'openai-completions'), false)
  assert.equal(readModelReasoning({ reasoning_efforts: false }, 'openai-completions'), false)
  assert.deepEqual(readModelReasoning({ reasoning_efforts: { low: 'l1' } }, 'openai-completions'), { low: 'l1' })
  assert.deepEqual(readModelReasoning({ reasoningEfforts: { high: 'h' } }, 'openai-completions'), { high: 'h' })
  for (const path of REASONING_NEGATIVE_FLAG_PATHS) {
    const entry = setAtPath({}, path, false)
    entry.features = ['reasoning']
    entry.supports_reasoning = entry.supports_reasoning === undefined ? true : entry.supports_reasoning
    assert.equal(readModelReasoning(entry, 'openai-completions'), false, path.join('.'))
  }
  for (const path of REASONING_POSITIVE_FLAG_PATHS) {
    const entry = setAtPath({}, path, true)
    assert.deepEqual(readModelReasoning(entry, 'openai-completions'), { low: 'low', medium: 'medium', high: 'high' }, path.join('.'))
  }
  for (const params of [['reasoning'], ['REASONING_EFFORT'], ['include_reasoning'], ['tools', 'Reasoning']]) {
    assert.deepEqual(readModelReasoning({ supported_parameters: params }, 'openai-completions'), { low: 'low', medium: 'medium', high: 'high' })
  }
  assert.deepEqual(readModelReasoning({ features: ['Thinking'] }, 'openai-completions'), { low: 'low', medium: 'medium', high: 'high' })
  assert.deepEqual(readModelReasoning({ reasoning: {} }, 'openai-completions'), { low: 'low', medium: 'medium', high: 'high' })
  assert.deepEqual(readModelReasoning({ reasoning: { enabled: true } }, 'openai-completions'), { low: 'low', medium: 'medium', high: 'high' })
  assert.equal(readModelReasoning({ reasoning: { enabled: false } }, 'openai-completions'), undefined)
  assert.equal(readModelReasoning({ reasoning: { supported: false } }, 'openai-completions'), undefined)
  assert.equal(readModelReasoning({}, 'openai-completions'), undefined)
  assert.deepEqual(readModelReasoning({ thinking: true }, 'google-generative-ai'), { low: 'low', medium: 'medium', high: 'high' })
})
test('parseModelListing handles data array, models array, models map, and Gemini rules', () => {
  const openaiBody = {
    data: [
      { id: 'm1', name: 'Model One', context_window: 32000, max_tokens: 4096, input_modalities: ['text', 'image'], reasoning_levels: ['low', 'high'] },
      { id: 'm1', name: 'Duplicate Ignored', contextWindow: 99999 },
      { name: 'NoIdSkipped' },
      null,
      ['not-object'],
      { id: 'm2', display_name: 'Two' },
    ],
  }
  const parsed = parseModelListing(openaiBody, 'openai-completions')
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].id, 'm1')
  assert.equal(parsed[0].name, 'Model One')
  assert.equal(parsed[0].contextWindow, 32000)
  assert.equal(parsed[0].maxTokens, 4096)
  assert.deepEqual(parsed[0].inputModalities, ['text', 'image'])
  assert.deepEqual(parsed[0].reasoningEfforts, { low: 'low', high: 'high' })
  assert.deepEqual(parsed[0].reasoningLevels, ['low', 'high'])
  assert.equal(parsed[1].id, 'm2')
  assert.equal(parsed[1].name, 'Two')
  assert.equal('contextWindow' in parsed[1], false)
  assert.equal('reasoningEfforts' in parsed[1], false)
  assert.equal('reasoningLevels' in parsed[1], false)
  const generic = parseModelListing({ models: [{ id: 'g1', displayName: 'G1', thinking: false }] }, 'openai-completions')
  assert.equal(generic.length, 1)
  assert.equal(generic[0].id, 'g1')
  assert.equal(generic[0].name, 'G1')
  assert.equal(generic[0].reasoningEfforts, false)
  assert.equal('reasoningLevels' in generic[0], false)
  const mapBody = parseModelListing({
    models: {
      aliasA: { id: 'inner-id', contextWindow: 8000, name: 'Alias A' },
      nullEntry: null,
      arrEntry: [1, 2],
      primitive: 'str',
      aliasB: { context_length: 16000 },
    },
  }, 'openai-completions')
  assert.deepEqual(mapBody.map(m => m.id), ['aliasA', 'aliasB'])
  assert.equal(mapBody[0].name, 'Alias A')
  assert.equal(mapBody[1].name, undefined) // merged to id on Host
  assert.equal(mapBody[1].contextWindow, 16000)
  const gemini = parseModelListing({
    models: [
      { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', inputTokenLimit: 1048576, outputTokenLimit: 65536, supportedGenerationMethods: ['generateContent'], reasoning_levels: ['minimal', 'low', 'medium', 'high', 'xhigh'] },
      { name: 'models/embed-1', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/empty-methods', supportedGenerationMethods: [] },
      { name: 'models/no-methods', inputTokenLimit: 1000, thinking: true },
      { name: 'models/' },
    ],
  }, 'google-generative-ai')
  assert.deepEqual(gemini.map(m => m.id), ['gemini-2.5-pro', 'no-methods'])
  assert.equal(gemini[0].name, 'Gemini 2.5 Pro')
  assert.equal(gemini[0].contextWindow, 1048576)
  assert.equal(gemini[0].maxTokens, 65536)
  assert.deepEqual(gemini[0].reasoningEfforts, { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' })
  assert.deepEqual(gemini[1].reasoningEfforts, { low: 'low', medium: 'medium', high: 'high' })
  assert.deepEqual(parseModelListing({ data: [] }, 'openai-completions'), [])
  assert.deepEqual(parseModelListing({ models: [] }, 'google-generative-ai'), [])
  for (const bad of [null, undefined, [], 42, 'str', {}, { data: 'x' }, { models: 123 }, { models: null }]) {
    assert.throws(() => parseModelListing(bad, 'openai-completions'), /model listing/)
  }
})
test('redaction strips URL userinfo, redacts secrets >= 4 chars, bounds and cleans messages', () => {
  assert.equal(
    stripUrlUserinfo('GET https://alice:s3cret%40pw@example.com:8443/v1/models failed'),
    'GET https://example.com:8443/v1/models failed',
  )
  assert.equal(redactSecrets('key=abc and abc', ['abc']), 'key=abc and abc')
  assert.equal(redactSecrets('key=abcd and abcd', ['abcd']), 'key=*** and ***')
  const secret = 'sk-live-99887766'
  const msg = sanitizeErrorMessage(
    new Error('401 from https://bob:' + secret + '@host.example/v1/models?k=' + secret + ' key=' + secret),
    [secret],
  )
  assert.ok(!msg.includes(secret))
  assert.ok(!msg.includes('bob'))
  assert.ok(msg.includes('https://host.example'))
  assert.ok(msg.includes('***'))
  const multiline = sanitizeErrorMessage('line1\n\rline2\u0000tail')
  assert.ok(!multiline.includes('\n') && !multiline.includes('\r'))
  assert.ok(sanitizeErrorMessage(new Error('x'.repeat(5000))).length <= 2000)
  assert.equal(sanitizeErrorMessage(null, [], 'fallback msg'), 'fallback msg')
})
