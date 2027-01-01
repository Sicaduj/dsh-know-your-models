import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createAdoptionState, addSnapshot, pruneSnapshots, selectSnapshot, deepEqual,
  applySetPath, applyWriteSettingsOps, computeSetPathRows, enrichRowFromCandidate,
  getOrCreateCached, MAX_SNAPSHOTS, SNAPSHOT_TTL_MS,
} from '../src/client/adopt.js'
import { isMountInitProbeRequest } from '../src/client/discovery.js'
import { createClientRuntime } from '../src/client/runtime.js'

function getPath(obj, path) {
  let cur = obj
  for (const k of path) { if (cur == null || typeof cur !== 'object') return undefined; cur = cur[k] }
  return cur
}

function makeOriginalSchema() {
  const calls = []
  return {
    calls,
    getPath(o, p) { return getPath(o, p) },
    setPath(obj, path, value) {
      calls.push({ obj, path, value })
      let result = { ...obj }
      let cur = result
      for (let i = 0; i < path.length - 1; i++) {
        const next = { ...(cur[path[i]] && typeof cur[path[i]] === 'object' ? cur[path[i]] : {}) }
        cur[path[i]] = next
        cur = next
      }
      cur[path[path.length - 1]] = value
      return result
    },
    hasPath(obj, path) { return getPath(obj, path) !== undefined },
    deletePath(obj, path) { const c = { ...obj }; delete c[path[0]]; return c }
  }
}
function seed(state, { models = [], settingsNs = 'llm-pi-ai', api = 'openai-completions', baseURL, provider, seq, createdAt = Date.now() } = {}) {
  const byId = new Map()
  for (const m of models) if (!byId.has(m.id)) byId.set(m.id, m)
  const snap = {
    settingsNs, api,
    ...(baseURL !== undefined ? { baseURL } : {}),
    ...(provider !== undefined ? { provider } : {}),
    byId, seq, createdAt, adoptedIds: new Set(),
  }
  addSnapshot(state, snap, createdAt)
  return snap
}

test('deepEqual handles primitives, arrays, nested objects, nulls', () => {
  assert.ok(deepEqual({ a: [1, { b: 'x' }], c: null }, { a: [1, { b: 'x' }], c: null }))
  assert.ok(!deepEqual({ a: 1 }, { a: 2 }))
  assert.ok(!deepEqual([1, 2], [2, 1]))
  assert.ok(!deepEqual(null, {}))
  assert.ok(deepEqual(NaN, NaN))
})

test('setPath Update list: kept rows update input/reasoning only (capacities/name kept), new rows get all four, skips unknown and DeepSeek', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const schema = makeOriginalSchema()
  const snapshot = seed(state, {
    baseURL: 'https://api.example.com/v1', provider: 'prov-a', seq: 1,
    models: [
      { id: 'kept-1', name: 'Candidate Name Do Not Overwrite', contextWindow: 64000, maxTokens: 4096, inputModalities: ['image'], reasoningEfforts: { low: 'low', high: 'high' } },
      { id: 'new-1', contextWindow: 128000, maxTokens: 8192, inputModalities: ['text', 'image', 'text'], reasoningEfforts: { minimal: 'minimal', low: 'low' } },
      { id: 'ds-im' }, { id: 'ds-sp' }, { id: 'ds-tu' },
    ],
  })
  const priorKept = { id: 'kept-1', name: 'Custom Kept Name', contextWindow: 8000, maxTokens: 2222, extra: { keep: true } }
  const obj = { baseURL: 'https://api.example.com/v1/', models: [priorKept] }
  const unknownRow = { id: 'unknown-row', name: 'Unknown' }
  const dsRows = [
    { id: 'ds-im', inputModalities: ['text'] },
    { id: 'ds-sp', systemPromptUpdate: 'in-history' },
    { id: 'ds-tu', toolUpdate: 'leading-only' },
  ]
  const value = [{ ...priorKept }, { id: 'new-1' }, unknownRow, ...dsRows]
  const result = applySetPath(schema, state, obj, ['models'], value)
  assert.notEqual(result, obj)
  assert.notEqual(result.models, value)
  const out = result.models
  assert.equal(out[0].contextWindow, 8000, 'kept row contextWindow stays prior value (matches screen editing text)')
  assert.equal(out[0].maxTokens, 2222, 'kept row maxTokens stays prior value (not overwritten from candidate)')
  assert.deepEqual(out[0].input, ['text', 'image'])
  assert.deepEqual(out[0].reasoningEfforts, { low: 'low', high: 'high' })
  assert.equal(out[0].name, 'Custom Kept Name')
  assert.deepEqual(out[0].extra, { keep: true })

  assert.equal(out[1].contextWindow, 128000)
  assert.equal(out[1].maxTokens, 8192)
  assert.deepEqual(out[1].input, ['text', 'image'])
  assert.deepEqual(out[1].reasoningEfforts, { minimal: 'minimal', low: 'low' })

  assert.equal(out[2], unknownRow)
  assert.equal('contextWindow' in out[2], false)
  for (let i = 0; i < dsRows.length; i++) {
    assert.equal(out[3 + i], dsRows[i])
    assert.equal('input' in out[3 + i], false)
    assert.equal('reasoningEfforts' in out[3 + i], false)
  }
  assert.equal('managed' in state, false)
  assert.equal(state.snapshots[0].adoptedIds.size, 0)
  assert.ok(snapshot.byId.has('kept-1'))
})

test('setPath forwards non-models paths and non-array values unchanged', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const schema = makeOriginalSchema()
  const obj = { models: [{ id: 'a' }] }
  applySetPath(schema, state, obj, ['baseURL'], 'http://x')
  applySetPath(schema, state, obj, ['models', 0], { id: 'b' })
  applySetPath(schema, state, obj, ['models'], 'not-array')
  applySetPath(schema, state, obj, ['models', '0', 'models'], [{ id: 'x' }])
  assert.equal(schema.calls.length, 4)
  assert.equal(schema.calls[0].value, 'http://x')
  assert.equal(schema.calls[2].value, 'not-array')
})

test('manual edits after setPath adoption are NEVER overwritten by subsequent setPath or writeSettings passes', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const schema = makeOriginalSchema()
  seed(state, {
    baseURL: 'https://api.example.com/v1', provider: 'prov-a', seq: 1,
    models: [{
      id: 'm1', contextWindow: 100000, maxTokens: 8000, inputModalities: ['text', 'image'],
      reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' },
    }],
  })
  const initialDraft = { baseURL: 'https://api.example.com/v1', models: [] }
  const adopted = applySetPath(schema, state, initialDraft, ['models'], [{ id: 'm1' }])
  assert.equal(adopted.models[0].contextWindow, 100000)
  assert.deepEqual(adopted.models[0].input, ['text', 'image'])
  assert.deepEqual(adopted.models[0].reasoningEfforts, { low: 'low', medium: 'medium', high: 'high' })

  // Picker closes after Update list commit: subsequent manual edits see isPickerOpen() === false.
  state.isPickerOpen = () => false
  // Edit 1: uncheck image (React setDraft(current => setPath(current, ['models'], next)))
  let draft = applySetPath(schema, state, adopted, ['models'], [{ ...adopted.models[0], input: ['text'] }])
  assert.deepEqual(draft.models[0].input, ['text'])

  // Edit 2: change contextWindow
  draft = applySetPath(schema, state, draft, ['models'], [{ ...draft.models[0], contextWindow: 77777 }])
  assert.equal(draft.models[0].contextWindow, 77777)

  // Edit 3: toggle reasoning off (ModelReasoningEfforts deletes reasoningEfforts key)
  const noReason = { ...draft.models[0] }
  delete noReason.reasoningEfforts
  draft = applySetPath(schema, state, draft, ['models'], [noReason])
  assert.equal('reasoningEfforts' in draft.models[0], false)

  // Apply/writeSettings afterwards must not re-add reasoningEfforts, image, or old contextWindow.
  // Stock pathOps passes the draft.models array elements directly (no per-row clone).
  const ops = [{ op: 'set', path: ['providers', 'prov-a', 'models'], value: [...draft.models] }]
  const nextOps = applyWriteSettingsOps(state, 'llm-pi-ai', ops)
  assert.equal(nextOps, ops, 'Target A writeSettings never touches ProviderEditor ops')
  assert.equal('reasoningEfforts' in nextOps[0].value[0], false)
  assert.equal(nextOps[0].value[0].contextWindow, 77777)
  assert.deepEqual(nextOps[0].value[0].input, ['text'])

  // Also test explicit reasoningEfforts:false and custom level wire edits
  const editedLevels = { ...draft.models[0], reasoningEfforts: { low: 'my-wire-value', high: 'high' } }
  const afterLevels = applySetPath(schema, state, draft, ['models'], [editedLevels])
  assert.deepEqual(afterLevels.models[0].reasoningEfforts, { low: 'my-wire-value', high: 'high' })
})

test('StrictMode double-invoke of setPath computes deep-equal results both times', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const schema = makeOriginalSchema()
  seed(state, {
    baseURL: 'http://local.test/v1', seq: 1,
    models: [{ id: 'a', contextWindow: 12345, maxTokens: 678, inputModalities: ['text', 'image'], reasoningEfforts: { low: 'low' } }],
  })
  const current = { baseURL: 'http://local.test/v1', models: [{ id: 'existing-keep' }] }
  const value = [{ id: 'a' }, { id: 'existing-keep' }]
  const first = applySetPath(schema, state, current, ['models'], value)
  const second = applySetPath(schema, state, current, ['models'], value)
  assert.ok(deepEqual(first, second))
  assert.ok(deepEqual(first.models, second.models))
  assert.equal('managed' in state, false)
  assert.equal(state.snapshots[0].adoptedIds.size, 0)
})

test('Gemini protocol refiltering uses obj.api when set else snapshot.api; never emits empty map', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const schema = makeOriginalSchema()
  seed(state, {
    api: 'openai-completions', baseURL: 'http://gem.test/v1', seq: 1,
    models: [
      { id: 'g1', reasoningEfforts: { off: null, minimal: 'min-wire', low: 'low', high: 'custom-hi' } },
      { id: 'g2', reasoningEfforts: { off: null } },
    ],
  })
  // obj.api selects Gemini over snapshot.api (openai-completions)
  const rGemini = applySetPath(schema, state, { baseURL: 'http://gem.test/v1', api: 'google-generative-ai' }, ['models'], [{ id: 'g1' }])
  assert.deepEqual(rGemini.models[0].reasoningEfforts, { minimal: 'minimal', low: 'low', high: 'high' })

  // Non-Gemini refilter of { off: null } -> only-off map -> false (never {})
  const rNonGemini = applySetPath(schema, state, { baseURL: 'http://gem.test/v1', api: 'openai-completions' }, ['models'], [{ id: 'g1', contextWindow: undefined }])
  void rNonGemini
  const state2 = createAdoptionState({ isPickerOpen: () => true })
  seed(state2, { api: 'openai-completions', baseURL: 'http://off.test/v1', seq: 1, models: [{ id: 'only-off', reasoningEfforts: { off: null } }] })
  const rOff = applySetPath(schema, state2, { baseURL: 'http://off.test/v1' }, ['models'], [{ id: 'only-off' }])
  assert.equal(rOff.models[0].reasoningEfforts, false)
  assert.deepEqual(Object.keys(rOff.models[0]).sort(), ['id', 'reasoningEfforts'])

  // snapshot.api Gemini used when obj.api absent
  const state3 = createAdoptionState({ isPickerOpen: () => true })
  seed(state3, { api: 'google-generative-ai', baseURL: 'http://gem3.test/v1', seq: 1, models: [{ id: 'gm', reasoningEfforts: false }] })
  const r3 = applySetPath(schema, state3, { baseURL: 'http://gem3.test/v1' }, ['models'], [{ id: 'gm' }])
  assert.equal(r3.models[0].reasoningEfforts, false)
})
test('CustomProviderCard writeSettings enriches profile models once; retry after failed Create does not clobber tweaks', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const snap = seed(state, {
    baseURL: 'https://gateway.example/v1', api: 'openai-completions', seq: 1,
    models: [{
      id: 'custom-m1', name: 'Custom One', contextWindow: 200000, maxTokens: 8192,
      inputModalities: ['text', 'image'], reasoningEfforts: { low: 'low', medium: 'medium' },
    }],
  })
  const modelsState = [{ id: 'custom-m1', name: 'Custom One', contextWindow: 200000, maxTokens: 8192, input: ['text', 'image'] }]
  const profile = { api: 'openai-completions', baseURL: 'https://gateway.example/v3'.replace('v3', 'v1'), models: modelsState.map(m => ({ ...m })) }
  const ops = [{ op: 'set', path: ['providers', 'my-custom-route'], value: profile }]

  const next1 = applyWriteSettingsOps(state, 'llm-pi-ai', ops)
  assert.notEqual(next1, ops)
  assert.notEqual(next1[0], ops[0])
  assert.notEqual(next1[0].value, ops[0].value)
  assert.equal(ops[0].value.models[0].reasoningEfforts, undefined, 'original profile object not mutated')
  assert.deepEqual(next1[0].value.models[0].reasoningEfforts, { low: 'low', medium: 'medium' })
  assert.ok(snap.adoptedIds.has('custom-m1'))

  // Simulate user tweaking rows in CustomProviderCard after failed Create, then retrying.
  const tweakedRow = { ...next1[0].value.models[0], contextWindow: 55555, input: ['text'] }
  delete tweakedRow.reasoningEfforts
  const retryProfile = { ...profile, models: [{ ...tweakedRow }] }
  const retryOps = [{ op: 'set', path: ['providers', 'my-custom-route'], value: retryProfile }]
  const next2 = applyWriteSettingsOps(state, 'llm-pi-ai', retryOps)
  assert.equal(next2, retryOps, 'retry leaves tweaked rows untouched')
  assert.equal(next2[0].value.models[0].contextWindow, 55555)
  assert.deepEqual(next2[0].value.models[0].input, ['text'])
  assert.equal('reasoningEfforts' in next2[0].value.models[0], false)
})

test('writeSettings skips unrelated ops by reference, clones only changed ops, respects DeepSeek ns and rows', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  seed(state, { baseURL: 'http://b.test/v1', provider: 'prov-x', seq: 1, models: [{ id: 'm1', contextWindow: 9999, maxTokens: 100, reasoningEfforts: { low: 'low' } }] })
  const unrelated = [
    { op: 'unset', path: ['models'] },
    { op: 'set', path: ['baseURL'], value: 'http://x' },
    { op: 'set', path: ['models', '0', 'models'], value: 'str' },
    { op: 'set', path: ['providers', 'p', 'modelsExtra'], value: [{ id: 'm1' }] },
    { op: 'set', path: ['providers', 'prov-x', 'models'], value: [{ id: 'm1' }] },
  ]
  assert.equal(applyWriteSettingsOps(state, 'llm-pi-ai', unrelated), unrelated)
  assert.equal(applyWriteSettingsOps(state, 'llm-pi-ai', 'not-array'), 'not-array')

  const dsOps = [{ op: 'set', path: ['models'], value: [{ id: 'm1' }] }]
  assert.equal(applyWriteSettingsOps(state, 'llm-deepseek', dsOps), dsOps)

  const mixed = [unrelated[0], { op: 'set', path: ['providers', 'prov-x'], value: { baseURL: 'http://b.test/v1', models: [{ id: 'm1' }, { id: 'other' }] } }, unrelated[1]]
  const out = applyWriteSettingsOps(state, 'llm-pi-ai', mixed)
  assert.notEqual(out, mixed)
  assert.equal(out[0], mixed[0])
  assert.equal(out[2], mixed[2])
  assert.deepEqual(out[1].value.models[0].reasoningEfforts, { low: 'low' })
  assert.equal('contextWindow' in out[1].value.models[0], false, 'Create never writes contextWindow onto rows')
  assert.equal(out[1].value.models[1], mixed[1].value.models[1])
})

test('isMountInitProbeRequest shape and mount probe detection via runtime operations', async () => {
  assert.equal(isMountInitProbeRequest({ provider: 'p' }), true)
  assert.equal(isMountInitProbeRequest({ provider: 'p', baseURL: undefined, api: undefined, apiKey: undefined }), true)
  assert.equal(isMountInitProbeRequest({ provider: 'p', baseURL: '' }), false) // defined baseURL
  assert.equal(isMountInitProbeRequest({ provider: 'p', api: 'openai-completions' }), false)
  assert.equal(isMountInitProbeRequest({ provider: 'p', apiKey: '' }), false)
  assert.equal(isMountInitProbeRequest({}), false)
  assert.equal(isMountInitProbeRequest(null), false)

  const hostCalls = []
  const fakeFetch = async (url, init) => {
    hostCalls.push({ url, init, body: JSON.parse(init.body) })
    return { ok: true, status: 200, json: async () => ({ ok: true, source: 'listing', models: [{ id: 'from-live', contextWindow: 1000, reasoningEfforts: { low: 'low' } }] }) }
  }
  const origCalls = []
  const originalOps = {
    marker: 'keep-me',
    storeCredential: async () => undefined,
    writeSettings: async (ns, ops, rev) => ({ kind: 'written', ns, ops, rev }),
    discoverModels: async (ns, req) => { origCalls.push({ ns, req }); return { kind: 'found', models: [{ id: 'stock-catalog-m' }] } }
  }
  const runtime = createClientRuntime({ fetchImpl: fakeFetch, endpoint: 'http://host.local/dsh-know-your-models/discover' })
  const wrapped = runtime.getWrappedOps(originalOps)

  // 1. First {provider}-only per settingsNs+provider -> mount probe to original operations, zero host calls, no snapshot
  const probeReq = { provider: 'openai' }
  const mountAns = await wrapped.discoverModels('llm-pi-ai', probeReq)
  assert.deepEqual(mountAns, { kind: 'found', models: [{ id: 'stock-catalog-m' }] })
  assert.equal(origCalls.length, 1)
  assert.equal(origCalls[0].ns, 'llm-pi-ai')
  assert.equal(origCalls[0].req, probeReq)
  assert.equal(hostCalls.length, 0)
  assert.equal(runtime.state.snapshots.length, 0)

  // 2. Second {provider}-only for same settingsNs+provider -> user fetch to Host route and snapshot cached
  const userAns = await wrapped.discoverModels('llm-pi-ai', { provider: 'openai' })
  assert.equal(userAns.kind, 'found')
  assert.equal(userAns.models[0].id, 'from-live')
  assert.equal(hostCalls.length, 1)
  assert.equal(origCalls.length, 1, 'user fetch does not call stock operations.discoverModels')
  assert.equal(hostCalls[0].init.method, 'POST')
  assert.equal(hostCalls[0].init.credentials, 'same-origin')
  assert.equal(hostCalls[0].init.headers['content-type'], 'application/json')
  assert.deepEqual(hostCalls[0].body, { settingsNs: 'llm-pi-ai', provider: 'openai' })
  assert.equal(runtime.state.snapshots.length, 1)
  const snap = runtime.state.snapshots[0]
  assert.equal(snap.settingsNs, 'llm-pi-ai')
  assert.equal(snap.api, 'openai-completions')
  assert.equal(snap.seq, 1)
  assert.ok(snap.byId instanceof Map)
  assert.ok(snap.adoptedIds instanceof Set)
  assert.equal('apiKey' in snap, false)

  // 3. Different settingsNs + same provider key -> own first probe forwarded to original
  await wrapped.discoverModels('other-ns', { provider: 'openai' })
  assert.equal(origCalls.length, 2)
  assert.equal(hostCalls.length, 1)

  // 4. First call with baseURL / api / apiKey is immediately a user fetch (never mount probe)
  await wrapped.discoverModels('llm-pi-ai', { provider: 'custom-1', baseURL: 'http://custom/v1', apiKey: 'secret-key-99999' })
  assert.equal(origCalls.length, 2)
  assert.equal(hostCalls.length, 2)
  await wrapped.discoverModels('llm-pi-ai', { provider: 'api-only-p', api: 'anthropic-messages' })
  assert.equal(hostCalls.length, 3)
  await wrapped.discoverModels('llm-pi-ai', { provider: 'key-only-p', apiKey: 'another-secret-55555' })
  assert.equal(hostCalls.length, 4)
  for (const s of runtime.state.snapshots) {
    assert.equal('apiKey' in s, false)
    for (const c of s.byId.values()) assert.equal('apiKey' in c, false)
  }
  assert.ok(!JSON.stringify(runtime.state.snapshots.map(s => [...s.byId.values()])).includes('secret'))

  // Preserves non-wrapped operations and forwards writeSettings
  assert.equal(wrapped.marker, 'keep-me')
  assert.equal(typeof wrapped.storeCredential, 'function')
  const wOut = await wrapped.writeSettings('llm-pi-ai', [], undefined)
  assert.equal(wOut.kind, 'written')
})

test('mount probe forwarding never rejects even if original discoverModels throws; user fetch maps ok:false to refused', async () => {
  const runtime = createClientRuntime({ fetchImpl: async () => ({ status: 200, json: async () => ({ ok: false, error: 'Provider said no; key sk-secret-123456' }) }) })
  const originalOps = { discoverModels: async () => { throw new Error('offline catalog boom') }, writeSettings: async () => ({ kind: 'written' }) }
  const wrapped = runtime.getWrappedOps(originalOps)
  const probe = await wrapped.discoverModels('llm-pi-ai', { provider: 'p' })
  assert.equal(probe.kind, 'refused')
  assert.match(probe.message, /offline catalog boom/)
  const user = await wrapped.discoverModels('llm-pi-ai', { provider: 'p', apiKey: 'sk-secret-123456' })
  assert.equal(user.kind, 'refused')
  assert.ok(!user.message.includes('sk-secret-123456'))
  assert.ok(user.message.includes('Provider said no'))
})
test('cross-card isolation: no overlap, provider conflict, baseURL conflict, and new-id threshold block foreign snapshots', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const schema = makeOriginalSchema()
  const sA = seed(state, {
    baseURL: 'http://card-a.test/v1', provider: 'provider-a', seq: 1,
    models: [
      { id: 'a-model-1', contextWindow: 111111 }, { id: 'a-model-2', contextWindow: 111112 },
    ],
  })
  // Card B rows with zero overlap -> never enriched by SA
  const bDraft = { baseURL: 'http://card-b.test/v1', models: [] }
  const bRes = applySetPath(schema, state, bDraft, ['models'], [{ id: 'b-only-1' }, { id: 'b-only-2' }])
  assert.equal('contextWindow' in bRes.models[0], false)
  assert.equal('contextWindow' in bRes.models[1], false)

  // Card B has one coincidental old id + three genuinely new ids -> overlapNew 0 fails threshold
  const bMixedDraft = { models: [{ id: 'a-model-1' }] }
  const bMixed = applySetPath(schema, state, bMixedDraft, ['models'], [{ id: 'a-model-1' }, { id: 'b-new-1' }, { id: 'b-new-2' }, { id: 'b-new-3' }])
  assert.ok(bMixed.models.every(r => !('contextWindow' in r)), 'foreign snapshot does not pollute mixed new rows')

  // writeSettings namespace/provider/baseURL context protection
  const opsB = [{ op: 'set', path: ['providers', 'provider-b'], value: { models: [{ id: 'a-model-1' }] } }]
  const outB = applyWriteSettingsOps(state, 'llm-pi-ai', opsB)
  assert.equal(outB, opsB, 'writeSettings on provider-b never matches snapshot from provider-a')

  const opsNsB = [{ op: 'set', path: ['models'], value: [{ id: 'a-model-1' }] }]
  assert.equal(applyWriteSettingsOps(state, 'unrelated-namespace', opsNsB), opsNsB)

  // baseURL mismatch blocks matching snapshot in setPath
  const sC = seed(state, { baseURL: 'http://card-c.test/v1', seq: 2, models: [{ id: 'only-c' }] })
  assert.ok(sC && sA)
  const cDraftWrongBase = { baseURL: 'http://different-endpoint.test/v1' }
  const rWrongBase = applySetPath(schema, state, cDraftWrongBase, ['models'], [{ id: 'only-c' }])
  assert.equal('contextWindow' in rWrongBase.models[0], false)

  // Correct card B context selects SB even when SA also present
  seed(state, { baseURL: 'http://card-b.test/v1', provider: 'provider-b', seq: 3, models: [{ id: 'b-1', contextWindow: 222222 }] })
  const cardBRows = applySetPath(schema, state, { baseURL: 'http://card-b.test/v1', models: [] }, ['models'], [{ id: 'b-1' }])
  assert.equal(cardBRows.models[0].contextWindow, 222222)
})

test('writeSettings does not match snapshot from unrelated ns A with better overlap unless context compatibility holds', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  // Snapshot from ns A with non-pi-ai settingsNs and specific baseURL
  seed(state, { settingsNs: 'custom-ns-a', baseURL: 'http://ns-a.test/v1', seq: 1, models: [{ id: 'shared', contextWindow: 1234, reasoningEfforts: { low: 'low' } }, { id: 'a2' }] })
  // Write on unrelated ns B with no shared baseURL and no providers path
  const rowsB = [{ id: 'shared' }, { id: 'a2' }]
  const opsB = [{ op: 'set', path: ['providers', 'p-a'], value: { baseURL: 'http://ns-a.test/v1', models: rowsB } }]
  assert.equal(applyWriteSettingsOps(state, 'custom-ns-b', opsB), opsB, 'ns B never matches unrelated ns A snapshot')

  // Same ns with matching rows fills only missing reasoningEfforts and keeps row contextWindow
  const opsA = [{ op: 'set', path: ['providers', 'p-a'], value: { baseURL: 'http://ns-a.test/v1', models: [{ id: 'shared', contextWindow: 4321 }] } }]
  const outA = applyWriteSettingsOps(state, 'custom-ns-a', opsA)
  assert.notEqual(outA, opsA)
  assert.equal(outA[0].value.models[0].contextWindow, 4321)
  assert.deepEqual(outA[0].value.models[0].reasoningEfforts, { low: 'low' })
})

test('out-of-order fetch resolution uses initiation seq so slow earlier fetch never masquerades as newer', async () => {
  const deferreds = []
  const fakeFetch = () => new Promise((resolve) => { deferreds.push(resolve) })
  const originalOps = { discoverModels: async () => ({ kind: 'found', models: [] }), writeSettings: async () => ({ kind: 'written' }) }
  const runtime = createClientRuntime({ fetchImpl: fakeFetch, endpoint: 'http://host.test/discover' })
  const wrapped = runtime.getWrappedOps(originalOps)

  const p1 = wrapped.discoverModels('llm-pi-ai', { provider: 'same-p', baseURL: 'http://same.test/v1', apiKey: 'k1' })
  assert.equal(runtime.state.callSeq, 1, 'seq assigned synchronously at call 1 initiation')
  const p2 = wrapped.discoverModels('llm-pi-ai', { provider: 'same-p', baseURL: 'http://same.test/v1', apiKey: 'k2' })
  assert.equal(runtime.state.callSeq, 2, 'seq assigned synchronously at call 2 initiation')

  // Resolve NEWER fetch 2 FIRST
  deferreds[1]({ status: 200, json: async () => ({ ok: true, models: [{ id: 'newer-fetch-model', contextWindow: 200 }] }) })
  await p2
  // Resolve OLDER fetch 1 LAST (later wall-clock completion)
  await new Promise(r => setTimeout(r, 5))
  deferreds[0]({ status: 200, json: async () => ({ ok: true, models: [{ id: 'older-fetch-model', contextWindow: 100 }] }) })
  await p1

  assert.equal(runtime.state.snapshots.length, 2)
  const snapNewer = runtime.state.snapshots.find(s => s.byId.has('newer-fetch-model'))
  const snapOlder = runtime.state.snapshots.find(s => s.byId.has('older-fetch-model'))
  assert.equal(snapNewer.seq, 2)
  assert.equal(snapOlder.seq, 1)
  assert.ok(snapNewer.createdAt <= snapOlder.createdAt + 5) // creation timestamp assigned at initiation, not resolution
})

test('snapshot pruning keeps top 16 by initiation seq and drops snapshots older than 30 minutes', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const now = Date.now()
  // Insert in shuffled resolution order
  const order = [7, 3, 19, 1, 12, 20, 2, 15, 8, 6, 11, 4, 18, 9, 14, 5, 16, 10, 17, 13]
  for (const s of order) {
    seed(state, { seq: s, createdAt: now, models: [{ id: 'm-' + s }] })
  }
  assert.equal(state.snapshots.length, MAX_SNAPSHOTS)
  const seqs = state.snapshots.map(s => s.seq).sort((a, b) => b - a)
  assert.deepEqual(seqs, [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5])

  const oldCreated = now - SNAPSHOT_TTL_MS - 1000
  const pruned = pruneSnapshots([
    { seq: 100, createdAt: oldCreated, byId: new Map([['x', { id: 'x' }]]) },
    { seq: 50, createdAt: now, byId: new Map([['y', { id: 'y' }]]) },
  ], now)
  assert.deepEqual(pruned.map(s => s.seq), [50])
  assert.equal(selectSnapshot(pruned, [{ id: 'x' }], {}, now), null)
  assert.notEqual(selectSnapshot(pruned, [{ id: 'y' }], {}, now), null)
})

test('WeakMap caches and getOrCreateCached return identical object identity for same input', () => {
  const runtime = createClientRuntime({ fetchImpl: async () => ({ json: async () => ({ ok: true, models: [] }) }) })
  const o1 = { discoverModels: async () => ({ kind: 'found', models: [] }), writeSettings: async () => ({}) }
  const o2 = { discoverModels: async () => ({ kind: 'found', models: [] }), writeSettings: async () => ({}) }
  assert.equal(runtime.getWrappedOps(o1), runtime.getWrappedOps(o1))
  assert.notEqual(runtime.getWrappedOps(o1), runtime.getWrappedOps(o2))
  const s1 = { getPath, setPath: (o, p, v) => ({ ...o, [p[0]]: v }) }
  const s2 = { getPath, setPath: (o, p, v) => ({ ...o, [p[0]]: v }) }
  assert.equal(runtime.getWrappedSchema(s1), runtime.getWrappedSchema(s1))
  assert.notEqual(runtime.getWrappedSchema(s1), runtime.getWrappedSchema(s2))
  assert.equal(typeof runtime.getWrappedSchema(s1).rehydrate, 'undefined')

  const cache = new WeakMap()
  const key = {}
  const v1 = getOrCreateCached(cache, key, () => ({}))
  const v2 = getOrCreateCached(cache, key, () => ({}))
  assert.equal(v1, v2)
})

test('enrichRowFromCandidate preserves extra fields and skips candidate reasoning when undisclosed', () => {
  const row = { id: 'm', name: 'Keep Name', custom: [1, 2], reasoningEfforts: { medium: 'med' } }
  const out = enrichRowFromCandidate(row, { id: 'm', contextWindow: 64000 }, 'openai-completions')
  assert.equal(out.contextWindow, 64000)
  assert.equal(out.name, 'Keep Name')
  assert.deepEqual(out.custom, [1, 2])
  assert.deepEqual(out.reasoningEfforts, { medium: 'med' }, 'existing row reasoningEfforts untouched when candidate undisclosed')
  const unchanged = enrichRowFromCandidate({ id: 'x' }, { id: 'x' }, 'openai-completions')
  assert.deepEqual(unchanged, { id: 'x' })
})

test('computeSetPathRows is pure (no Set/state mutation, defaults priorRows to [] and honors priorRows when given)', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const snap = seed(state, { seq: 1, models: [{ id: 'a', contextWindow: 100 }] })
  const beforeAdopted = snap.adoptedIds.size
  const rows = computeSetPathRows([{ id: 'a', contextWindow: 1 }], snap, {})
  assert.equal(rows[0].contextWindow, 100)
  const keptRows = computeSetPathRows([{ id: 'a', contextWindow: 1 }], snap, {}, [{ id: 'a', contextWindow: 1 }])
  assert.equal(keptRows[0].contextWindow, 1, 'explicit priorRows marks row kept -> capacity unchanged')
  assert.equal(snap.adoptedIds.size, beforeAdopted)
  assert.equal('managed' in state, false)
})

test('pre-fetch manual capacity edits stay on kept rows while input/reasoning update from listing and new rows get all four', () => {
  let pickerOpen = false
  const state = createAdoptionState({ isPickerOpen: () => pickerOpen })
  const schema = makeOriginalSchema()
  const startDraft = {
    baseURL: 'http://pre.example/v1',
    models: [{ id: 'm1', name: 'Custom M1 Name', contextWindow: 20000, input: ['text', 'image'] }],
  }
  const beforeFetchEdit = applySetPath(schema, state, startDraft, ['models'], [{ id: 'm1', name: 'Custom M1 Name', contextWindow: 33333, input: ['text'] }])
  assert.equal(beforeFetchEdit.models[0].contextWindow, 33333)
  const afterFetchNoAdopt = seed(state, {
    baseURL: 'http://pre.example/v1', provider: 'prov-a', seq: 1,
    models: [
      { id: 'm1', contextWindow: 64000, maxTokens: 4096, inputModalities: ['text', 'image'], reasoningEfforts: { low: 'low', high: 'high' } },
      { id: 'm2', contextWindow: 32000, maxTokens: 2048, inputModalities: ['text'], reasoningEfforts: false },
    ],
  })
  void afterFetchNoAdopt
  const postFetchClosedEdit = applySetPath(schema, state, beforeFetchEdit, ['models'], [{ id: 'm1', name: 'Custom M1 Name', contextWindow: 44444, maxTokens: 1111, input: ['text'], reasoningEfforts: false }])
  assert.equal(postFetchClosedEdit.models[0].contextWindow, 44444)
  assert.equal(postFetchClosedEdit.models[0].reasoningEfforts, false)
  pickerOpen = true
  const confirmed = applySetPath(schema, state, postFetchClosedEdit, ['models'], [...postFetchClosedEdit.models, { id: 'm2' }])
  assert.equal(confirmed.models[0].contextWindow, 44444, 'kept row contextWindow keeps pre-typed value')
  assert.equal(confirmed.models[0].maxTokens, 1111, 'kept row maxTokens keeps pre-typed value')
  assert.deepEqual(confirmed.models[0].input, ['text', 'image'])
  assert.deepEqual(confirmed.models[0].reasoningEfforts, { low: 'low', high: 'high' })
  assert.equal(confirmed.models[0].name, 'Custom M1 Name')
  assert.equal(confirmed.models[1].contextWindow, 32000)
  assert.equal(confirmed.models[1].reasoningEfforts, false)
  assert.equal(confirmed.models[1].maxTokens, 2048)
  assert.deepEqual(confirmed.models[1].input, ['text'])
})

test('post-adoption manual edits and Cancel are never modified by writeSettings Target A', () => {
  let open = true
  const state = createAdoptionState({ isPickerOpen: () => open })
  const schema = makeOriginalSchema()
  seed(state, {
    baseURL: 'http://wiz.test/v1', provider: 'prov-wiz', seq: 1,
    models: [{ id: 'w1', contextWindow: 64000, maxTokens: 8000, inputModalities: ['text', 'image'], reasoningEfforts: { low: 'low', high: 'high' } }],
  })
  const adopted = applySetPath(schema, state, { baseURL: 'http://wiz.test/v1' }, ['models'], [{ id: 'w1' }])
  open = false
  let editedRow = { ...adopted.models[0], contextWindow: 12345, input: ['text'] }
  delete editedRow.reasoningEfforts
  const editedDraft = applySetPath(schema, state, adopted, ['models'], [editedRow])
  assert.equal(editedDraft.models[0].contextWindow, 12345)
  assert.deepEqual(editedDraft.models[0].input, ['text'])
  assert.equal('reasoningEfforts' in editedDraft.models[0], false)
  const opsA = [{ op: 'set', path: ['providers', 'prov-wiz', 'models'], value: [...editedDraft.models] }]
  const outOpsA = applyWriteSettingsOps(state, 'llm-pi-ai', opsA)
  assert.equal(outOpsA, opsA)
  assert.deepEqual(outOpsA[0].value[0], editedDraft.models[0])
  const explicitFalseRow = { ...adopted.models[0], contextWindow: 54321, input: ['text'], reasoningEfforts: false }
  const falseDraft = applySetPath(schema, state, adopted, ['models'], [explicitFalseRow])
  assert.equal(falseDraft.models[0].reasoningEfforts, false)

  // Cancel path: snapshot exists but picker closed -> setPath and writeSettings never adopt rows.
  const cancelState = createAdoptionState({ isPickerOpen: () => false })
  seed(cancelState, {
    baseURL: 'http://cancel.test/v1', seq: 1,
    models: [{ id: 'c1', contextWindow: 99999, maxTokens: 8888, inputModalities: ['image'], reasoningEfforts: { low: 'low' } }],
  })
  const draftCancel = { models: [{ id: 'c1' }] }
  const cancelRes = applySetPath(schema, cancelState, draftCancel, ['models'], draftCancel.models)
  assert.deepEqual(cancelRes.models, [{ id: 'c1' }])
  const cancelOps = [{ op: 'set', path: ['providers', 'p', 'models'], value: cancelRes.models }]
  assert.equal(applyWriteSettingsOps(cancelState, 'llm-pi-ai', cancelOps), cancelOps)
})

test('defaultIsPickerOpen safe without document, with dialog stub, and with throwing querySelector', async () => {
  const { defaultIsPickerOpen } = await import('../src/client/adopt.js')
  const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  try {
    Reflect.deleteProperty(globalThis, 'document')
    assert.equal(defaultIsPickerOpen(), false)
    const state = createAdoptionState()
    seed(state, { baseURL: 'http://dom.test/v1', seq: 1, models: [{ id: 'd1', contextWindow: 77777 }] })
    const schema = makeOriginalSchema()
    assert.equal(applySetPath(schema, state, {}, ['models'], [{ id: 'd1' }]).models[0].contextWindow, undefined, 'no document -> picker closed -> unchanged')
    const selectors = []
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        querySelector: (sel) => { selectors.push(sel); return sel === 'div[role="dialog"][class*="fetchDialog"]' ? { role: 'dialog' } : null },
      },
    })
    assert.equal(defaultIsPickerOpen(), true)
    const enriched = applySetPath(schema, state, {}, ['models'], [{ id: 'd1' }])
    assert.equal(enriched.models[0].contextWindow, 77777)
    assert.ok(selectors.includes('div[role="dialog"][class*="fetchDialog"]'))
    globalThis.document.querySelector = () => { throw new Error('dom access error') }
    assert.equal(defaultIsPickerOpen(), false)
  } finally {
    if (origDesc) Object.defineProperty(globalThis, 'document', origDesc)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})

function makeCreateRuntime(candidates, api = 'openai-completions') {
  const forwarded = []
  const stockCalls = []
  const fetchCalls = []
  let failFirstWrite = false
  const fetchImpl = async (url, init) => {
    fetchCalls.push({ url, init })
    return { ok: true, status: 200, json: async () => ({ ok: true, source: 'listing', api, models: candidates }) }
  }
  const originalOperations = {
    discoverModels: async (ns, req) => { stockCalls.push({ ns, req }); return { kind: 'found', models: [] } },
    writeSettings: async (ns, ops, expectedRevision) => {
      forwarded.push({ ns, ops, expectedRevision })
      if (failFirstWrite && forwarded.length === 1) return { kind: 'refused', message: 'simulated create conflict' }
      return { kind: 'saved', revision: expectedRevision }
    },
  }
  const runtime = createClientRuntime({
    fetchImpl,
    endpoint: 'http://127.0.0.1:3080/dsh-know-your-models/discover',
    isUserGesture: () => true,
  })
  return {
    runtime,
    wrappedOps: runtime.getWrappedOps(originalOperations),
    forwarded,
    stockCalls,
    fetchCalls,
    enableFirstWriteFailure() { failFirstWrite = true },
  }
}

function assertPiAiValidReasoning(efforts) {
  if (efforts === false) return
  assert.ok(efforts && typeof efforts === 'object' && !Array.isArray(efforts), 'reasoningEfforts is false or plain object')
  const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
  const keys = Object.keys(efforts)
  assert.ok(keys.length > 0, 'reasoningEfforts map non-empty')
  for (const k of keys) {
    assert.ok(levels.includes(k), 'valid THINKING_LEVELS key: ' + k)
    assert.ok(typeof efforts[k] === 'string' || efforts[k] === null, 'wire value string or null')
  }
  assert.ok(keys.some(k => k !== 'off'), 'at least one non-off level')
}

test('RTV-007 Scenario A: pre-Create custom-card manual edits to context/input/reasoning wires and cleared maxTokens survive Create verbatim', async () => {
  const m1 = { id: 'm1', name: 'M1', contextWindow: 256000, maxTokens: 16384, inputModalities: ['text', 'image'], reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' } }
  const baseURL = 'https://create-a.test/v1'
  const h = makeCreateRuntime([m1])
  const fetched = await h.wrappedOps.discoverModels('llm-pi-ai', { baseURL, api: 'openai-completions' })
  assert.equal(fetched.kind, 'found')
  assert.equal(h.fetchCalls.length, 1)
  assert.equal(h.stockCalls.length, 0, 'fetch with draft baseURL never falls through to stock mount probe')
  assert.equal(h.runtime.state.snapshots.length, 1)

  const customWires = { low: 'custom-low-wire', high: 'custom-high-wire' }
  const models = [{ id: 'm1', name: 'M1', contextWindow: 32000, input: ['text'], reasoningEfforts: customWires }]
  const ops = [{ op: 'set', path: ['providers', 'custom-x'], value: { api: 'openai-completions', baseURL, models } }]
  const res = await h.wrappedOps.writeSettings('llm-pi-ai', ops, 1)
  assert.equal(res.kind, 'saved')
  assert.equal(h.forwarded.length, 1)
  assert.equal(h.forwarded[0].ns, 'llm-pi-ai')
  assert.equal(h.forwarded[0].expectedRevision, 1)
  assert.equal(h.forwarded[0].ops, ops, 'zero needed fills -> original ops array reference forwarded')
  const fRow = h.forwarded[0].ops[0].value.models[0]
  assert.equal(fRow.contextWindow, 32000)
  assert.deepEqual(fRow.input, ['text'])
  assert.deepEqual(fRow.reasoningEfforts, { low: 'custom-low-wire', high: 'custom-high-wire' })
  assert.equal(fRow.name, 'M1')
  assert.equal('maxTokens' in fRow, false, 'cleared maxTokens stays absent, never re-added from candidate')
  assertPiAiValidReasoning(fRow.reasoningEfforts)

  // Subcase A2: user cleared contextWindow and maxTokens and explicitly set reasoningEfforts: false on row.
  const h2 = makeCreateRuntime([m1])
  await h2.wrappedOps.discoverModels('llm-pi-ai', { baseURL, api: 'openai-completions' })
  const models2 = [{ id: 'm1', name: 'M1', input: ['text'], reasoningEfforts: false }, { id: 'manual-other', contextWindow: 1111, input: ['text'] }]
  const ops2 = [{ op: 'set', path: ['providers', 'custom-y'], value: { api: 'openai-completions', baseURL, models: models2 } }]
  await h2.wrappedOps.writeSettings('llm-pi-ai', ops2, 1)
  const fwd2 = h2.forwarded[0].ops[0].value.models
  assert.equal('contextWindow' in fwd2[0], false, 'cleared contextWindow stays absent')
  assert.equal('maxTokens' in fwd2[0], false, 'cleared maxTokens stays absent')
  assert.equal(fwd2[0].reasoningEfforts, false, 'explicit row reasoningEfforts:false preserved over candidate map')
  assert.equal(fwd2[1], models2[1], 'non-candidate manual row untouched by reference')
  assert.ok(h2.runtime.state.snapshots[0].adoptedIds.has('m1'))
})

test('RTV-007 Scenario B: candidate reasoningEfforts:false does not override row reasoning switched ON manually before Create', async () => {
  const cand = { id: 'm2', name: 'M2', contextWindow: 64000, maxTokens: 4096, inputModalities: ['text'], reasoningEfforts: false }
  const baseURL = 'https://create-b.test/v1'
  const h = makeCreateRuntime([cand])
  await h.wrappedOps.discoverModels('llm-pi-ai', { baseURL, api: 'openai-completions' })
  const manualMap = { low: 'low', medium: 'medium', high: 'high' }
  const models = [{ id: 'm2', name: 'M2', contextWindow: 64000, maxTokens: 4096, input: ['text'], reasoningEfforts: manualMap }]
  const ops = [{ op: 'set', path: ['providers', 'custom-b'], value: { api: 'openai-completions', baseURL, models } }]
  const res = await h.wrappedOps.writeSettings('llm-pi-ai', ops, 2)
  assert.equal(res.kind, 'saved')
  const fRow = h.forwarded[0].ops[0].value.models[0]
  assert.deepEqual(fRow.reasoningEfforts, manualMap)
  assert.notEqual(fRow.reasoningEfforts, false, 'candidate false never overwrites explicit row map')
  assert.equal(fRow.contextWindow, 64000)
  assert.deepEqual(fRow.input, ['text'])
  assert.ok(h.runtime.state.snapshots[0].adoptedIds.has('m2'), 'considered row recorded in adoptedIds')
})

test('RTV-007 Scenario C: untouched adopted rows gain protocol-valid reasoningEfforts only when absent; undisclosed candidate leaves row without it', async () => {
  const cands = [
    { id: 'c1', name: 'C1', contextWindow: 128000, maxTokens: 8192, inputModalities: ['text', 'image'], reasoningEfforts: { low: 'low', high: 'custom-high' } },
    { id: 'c2', contextWindow: 32000, inputModalities: ['text'], reasoningEfforts: false },
    { id: 'c3', contextWindow: 64000, inputModalities: ['text'] },
  ]
  const baseURL = 'https://create-c.test/v1'
  const h = makeCreateRuntime(cands)
  await h.wrappedOps.discoverModels('llm-pi-ai', { baseURL, api: 'openai-completions' })
  const models = [
    { id: 'c1', name: 'C1', contextWindow: 128000, maxTokens: 8192, input: ['text', 'image'] },
    { id: 'c2', contextWindow: 32000, input: ['text'] },
    { id: 'c3', contextWindow: 64000, input: ['text'] },
  ]
  const ops = [{ op: 'set', path: ['providers', 'custom-c'], value: { api: 'openai-completions', baseURL, models } }]
  await h.wrappedOps.writeSettings('llm-pi-ai', ops, 1)
  const fwd = h.forwarded[0].ops[0].value.models
  assert.deepEqual(fwd[0].reasoningEfforts, { low: 'low', high: 'custom-high' })
  assert.equal(fwd[0].contextWindow, 128000)
  assert.equal(fwd[0].maxTokens, 8192)
  assert.deepEqual(fwd[0].input, ['text', 'image'])
  assert.equal(fwd[1].reasoningEfforts, false, 'candidate false fills reasoningEfforts:false via refilter (pi-ai schema-valid)')
  assert.equal(fwd[1].contextWindow, 32000)
  assert.equal('reasoningEfforts' in fwd[2], false, 'undisclosed candidate reasoning never fabricated')
  assert.equal(fwd[2], models[2], 'undisclosed row object not cloned when nothing changes on it')
  assertPiAiValidReasoning(fwd[0].reasoningEfforts)
  assertPiAiValidReasoning(fwd[1].reasoningEfforts)
  const adopted = h.runtime.state.snapshots[0].adoptedIds
  assert.ok(adopted.has('c1') && adopted.has('c2') && adopted.has('c3'))
})

test('RTV-007 Scenario D: after failed Create, adoptedIds protects user reasoning edits and deletions on retry (and Gemini refilter works)', async () => {
  const baseURL = 'https://create-d.test/v1'
  const cands = [
    { id: 'gm', name: 'Gem', contextWindow: 90000, maxTokens: 5000, inputModalities: ['text'], reasoningEfforts: { off: null, minimal: 'min-w', low: 'l-w', high: 'h-w' } },
    { id: 'gm2', name: 'Gem2', contextWindow: 80000, maxTokens: 4000, inputModalities: ['text'], reasoningEfforts: { low: 'low', high: 'high' } },
  ]
  const h = makeCreateRuntime(cands, 'google-generative-ai')
  await h.wrappedOps.discoverModels('llm-pi-ai', { baseURL, api: 'google-generative-ai' })
  const models1 = [{ id: 'gm', name: 'Gem', contextWindow: 90000, maxTokens: 5000, input: ['text'] }, { id: 'gm2', name: 'Gem2', contextWindow: 80000, maxTokens: 4000, input: ['text'] }]
  const ops1 = [{ op: 'set', path: ['providers', 'custom-d'], value: { api: 'google-generative-ai', baseURL, models: models1 } }]
  h.enableFirstWriteFailure()
  const firstRes = await h.wrappedOps.writeSettings('llm-pi-ai', ops1, 3)
  assert.equal(firstRes.kind, 'refused')
  const firstRows = h.forwarded[0].ops[0].value.models
  assert.deepEqual(firstRows[0].reasoningEfforts, { minimal: 'minimal', low: 'low', high: 'high' }, 'Gemini levelsOnly refilter applied on Create fill')
  assert.deepEqual(firstRows[1].reasoningEfforts, { low: 'low', high: 'high' })

  // User edits wire value on gm and switches reasoning OFF (deletes key) on gm2 before retrying Create.
  const retryModels = [{ ...firstRows[0], reasoningEfforts: { high: 'user-wire-h' } }, { id: 'gm2', name: 'Gem2', contextWindow: 80000, maxTokens: 4000, input: ['text'] }]
  const ops2 = [{ op: 'set', path: ['providers', 'custom-d'], value: { api: 'google-generative-ai', baseURL, models: retryModels } }]
  const secondRes = await h.wrappedOps.writeSettings('llm-pi-ai', ops2, 3)
  assert.equal(secondRes.kind, 'saved')
  assert.equal(h.forwarded[1].ops, ops2, 'retry after failed Create forwards original ops reference unchanged for adoptedIds rows')
  const retryFwd = h.forwarded[1].ops[0].value.models
  assert.deepEqual(retryFwd[0].reasoningEfforts, { high: 'user-wire-h' })
  assert.equal('reasoningEfforts' in retryFwd[1], false, 'retry never re-adds reasoningEfforts to previously processed row')
})

test('RTV-007 residual edge pinned: pre-Create reasoning ON-then-OFF on custom card leaves key absent so Create fills candidate reasoningEfforts', async () => {
  const m1 = { id: 'edge1', contextWindow: 100000, maxTokens: 8000, inputModalities: ['text'], reasoningEfforts: { low: 'low', high: 'high' } }
  const baseURL = 'https://create-edge.test/v1'
  const h = makeCreateRuntime([m1])
  await h.wrappedOps.discoverModels('llm-pi-ai', { baseURL, api: 'openai-completions' })
  // Simulate stock create-form switch OFF: reasoningEfforts key deleted from row.
  const afterToggleOff = [{ id: 'edge1', contextWindow: 100000, maxTokens: 8000, input: ['text'] }]
  const ops = [{ op: 'set', path: ['providers', 'custom-edge'], value: { api: 'openai-completions', baseURL, models: afterToggleOff } }]
  await h.wrappedOps.writeSettings('llm-pi-ai', ops, 1)
  const fwd = h.forwarded[0].ops[0].value.models
  assert.deepEqual(fwd[0].reasoningEfforts, { low: 'low', high: 'high' })
  assert.equal(fwd[0].contextWindow, 100000)
  assert.equal(fwd[0].maxTokens, 8000)
})

test('capacity display consistency: pre-typed kept capacity is never changed at Update list while input/reasoning adopt from listing', async () => {
  const baseURL = 'http://desync.test/v1'
  const cands = [
    { id: 'beta', name: 'Cand Beta Name', contextWindow: 131072, maxTokens: 32768, inputModalities: ['text'], reasoningEfforts: { minimal: 'minimal', low: 'low', high: 'high' } },
    { id: 'alpha', name: 'Alpha New', contextWindow: 200000, maxTokens: 16000, inputModalities: ['text', 'image'], reasoningEfforts: { low: 'low', high: 'high' } },
  ]
  let pickerOpen = true
  const forwarded = []
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, source: 'listing', api: 'openai-completions', models: cands }) })
  const origOps = {
    discoverModels: async () => ({ kind: 'found', models: [] }),
    writeSettings: async (ns, ops) => { forwarded.push(ops); return { kind: 'saved' } },
  }
  const runtime = createClientRuntime({ fetchImpl, isUserGesture: () => true, isPickerOpen: () => pickerOpen })
  const wOps = runtime.getWrappedOps(origOps)
  await wOps.discoverModels('llm-pi-ai', { baseURL, api: 'openai-completions' })
  const schema = {
    getPath: (o, p) => (p[0] === 'models' ? o.models : undefined),
    setPath: (o, p, v) => ({ ...o, models: v }),
  }
  const wSchema = runtime.getWrappedSchema(schema)
  const priorRows = [{ id: 'beta', name: 'Beta Custom', contextWindow: 999, maxTokens: 5000, input: ['text', 'image'], reasoningEfforts: { low: 'low' } }]
  const draftObj = { baseURL, models: priorRows }
  const stockPicked = [{ ...priorRows[0] }, { id: 'alpha' }]

  const nextDraft = wSchema.setPath(draftObj, ['models'], stockPicked)
  // Screen capacity <input> shows editing.get(field) ("999" / "5000") — model values must equal those.
  assert.equal(nextDraft.models[0].contextWindow, 999)
  assert.equal(nextDraft.models[0].maxTokens, 5000)
  assert.equal(String(nextDraft.models[0].contextWindow), '999', 'on-screen editing text 999 and model.contextWindow 999 never diverge')
  assert.deepEqual(nextDraft.models[0].input, ['text'], 'kept row input updates from candidate inputModalities')
  assert.deepEqual(nextDraft.models[0].reasoningEfforts, { minimal: 'minimal', low: 'low', high: 'high' }, 'kept row reasoningEfforts updates from candidate')
  assert.equal(nextDraft.models[0].name, 'Beta Custom', 'kept row name never overwritten')

  // Newly added row alpha (not in priorRows) receives all four fields.
  assert.equal(nextDraft.models[1].contextWindow, 200000)
  assert.equal(nextDraft.models[1].maxTokens, 16000)
  assert.deepEqual(nextDraft.models[1].input, ['text', 'image'])
  assert.deepEqual(nextDraft.models[1].reasoningEfforts, { low: 'low', high: 'high' })

  // StrictMode purity: double invoke produces deep-equal result and never touches adoptedIds.
  const again = wSchema.setPath(draftObj, ['models'], stockPicked)
  assert.deepEqual(again, nextDraft)
  assert.equal(runtime.state.snapshots[0].adoptedIds.size, 0)

  // Picker closes; post-Update-list manual capacity tweak also preserved; Apply Target A saves exact screen values.
  pickerOpen = false
  const applyOps = [{ op: 'set', path: ['providers', 'beta-prov', 'models'], value: [...nextDraft.models] }]
  await wOps.writeSettings('llm-pi-ai', applyOps, 1)
  assert.equal(forwarded.length, 1)
  assert.deepEqual(forwarded[0][0].value, nextDraft.models)
  assert.equal(forwarded[0][0].value[0].contextWindow, 999, 'Apply saves 999, matching the 999 shown in input before Apply')
  assert.equal(forwarded[0][0].value[0].maxTokens, 5000)
})

test('computeSetPathRows handles null or malformed priorRows safely via pure priorIds filtering', () => {
  const state = createAdoptionState({ isPickerOpen: () => true })
  const snap = seed(state, { seq: 1, models: [{ id: 'x', contextWindow: 555, inputModalities: ['image'] }] })
  const rNull = computeSetPathRows([{ id: 'x' }], snap, {}, null)
  assert.equal(rNull[0].contextWindow, 555, 'null priorRows treated as [] -> new row full enrichment')
  const mixedPrior = [null, 'str', { id: '' }, { id: 'other' }, { id: 'x' }]
  const rMixed = computeSetPathRows([{ id: 'x', contextWindow: 7 }], snap, {}, mixedPrior)
  assert.equal(rMixed[0].contextWindow, 7, 'non-plain/empty/other entries ignored, plain {id:x} marks kept')
  assert.deepEqual(rMixed[0].input, ['text', 'image'])
})
