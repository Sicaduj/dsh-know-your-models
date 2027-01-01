import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { runDiscovery } from '../src/host/discover.js'
import { createRouteHandler } from '../src/host/http.js'
import { normalizeConfig } from '../src/host/config.js'
import { sharedCatalogApi, hostHintFromBaseUrl, createCatalogModelsGetter } from '../src/host/catalog-protocol.js'
import { createDiscoverModels } from '../src/client/discovery.js'
import { createClientRuntime } from '../src/client/runtime.js'
import { applySetPath } from '../src/client/adopt.js'
import { wrapModelsTranslate } from '../src/client/translate.js'

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolve('http://127.0.0.1:' + server.address().port)
    })
  })
}

async function closeServer(server) {
  if (!server.listening) return
  await new Promise((resolve) => {
    server.close(() => resolve())
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
  })
}

async function startUpstream(t, handler) {
  const server = http.createServer((req, res) => handler(req, res))
  const url = await listen(server)
  t.after(async () => { await closeServer(server) })
  return { server, url }
}

async function startDiscoveryRoute(t, deps) {
  const handler = createRouteHandler((payload) => runDiscovery(payload, deps))
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(() => {
      if (!res.writableEnded) { res.writeHead(500); res.end() }
    })
  })
  const url = await listen(server)
  t.after(async () => { await closeServer(server) })
  return { server, url }
}

function isPositiveInt(v) {
  return typeof v === 'number' && Number.isInteger(v) && v > 0
}

function assertGeminiEffortsValid(efforts) {
  assert.ok(efforts && typeof efforts === 'object' && !Array.isArray(efforts))
  const keys = Object.keys(efforts)
  assert.ok(keys.length >= 1)
  assert.ok(!keys.includes('off'))
  for (const k of keys) {
    assert.ok(['minimal', 'low', 'medium', 'high', 'xhigh'].includes(k), 'Gemini key allowed: ' + k)
    assert.equal(efforts[k], k, 'Gemini wire equals level key')
  }
}

test('RTV-001 sharedCatalogApi and hostHintFromBaseUrl pure protocol resolution rules', () => {
  assert.equal(sharedCatalogApi(new Map([['a', { api: 'anthropic-messages' }], ['b', { api: 'anthropic-messages' }]])), 'anthropic-messages')
  assert.equal(sharedCatalogApi(new Map([['a', { api: 'google-generative-ai' }]])), 'google-generative-ai')
  assert.equal(sharedCatalogApi(new Map([['a', { api: 'openai-responses' }], ['b', { api: 'openai-responses' }]])), 'openai-responses')
  assert.equal(sharedCatalogApi(new Map([['a', { api: 'openai-completions' }], ['b', { api: 'openai-responses' }]])), 'openai-completions')
  assert.equal(sharedCatalogApi(new Map([['a', { api: 'anthropic-messages' }], ['b', { api: 'google-generative-ai' }]])), undefined)
  assert.equal(sharedCatalogApi(new Map([['a', { api: 'anthropic-messages' }], ['b', { api: 'openai-completions' }]])), undefined)
  assert.equal(sharedCatalogApi(new Map()), undefined)
  assert.equal(sharedCatalogApi(null), undefined)
  assert.equal(sharedCatalogApi({}), undefined)
  assert.equal(sharedCatalogApi(new Map([['a', { api: '' }], ['b', {}]])), undefined)
  assert.equal(hostHintFromBaseUrl('https://api.anthropic.com/v1'), 'anthropic-messages')
  assert.equal(hostHintFromBaseUrl('https://api.anthropic.com:8443'), 'anthropic-messages')
  assert.equal(hostHintFromBaseUrl('https://generativelanguage.googleapis.com/v1beta'), 'google-generative-ai')
  assert.equal(hostHintFromBaseUrl('http://127.0.0.1:8080/v1'), undefined)
  assert.equal(hostHintFromBaseUrl('not-a-url'), undefined)
})

test('RTV-001 Anthropic catalog route without request.api or profile.api queries Anthropic listing URL and x-api-key', async (t) => {
  const seen = []
  const upstream = await startUpstream(t, (req, res) => {
    seen.push({ method: req.method, url: req.url, headers: req.headers })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      data: [
        { id: 'claude-test-1', display_name: 'Claude Test 1', context_window: 200000, max_tokens: 64000, input_modalities: ['text', 'image'], reasoning_levels: ['off', 'low', 'medium', 'high'] },
        { id: 'claude-test-2', display_name: 'Claude Test 2' },
      ],
    }))
  })
  let catalogCalls = 0
  const catalogMap = new Map([['claude-test-1', { id: 'claude-test-1', api: 'anthropic-messages' }]])
  const deps = {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'anthropic', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'anthropic'] }],
    settingsDescribe: async () => [{
      ns: 'llm-pi-ai',
      value: { providers: { anthropic: { baseURL: upstream.url, apiKeyEnv: 'ANTHROPIC_STORED_ENV_REF' } } },
    }],
    credentialsResolve: async (ref) => { assert.equal(ref, 'ANTHROPIC_STORED_ENV_REF'); return { value: 'sk-ant-api03-secret-12345' } },
    getCatalogModels: async (provider) => { catalogCalls += 1; assert.equal(provider, 'anthropic'); return catalogMap },
    llmStockNeverCalledGuard: true,
    llmDiscoverModels: async (ns, request) => {
      // Offline catalog lookup uses only { provider }; stock fallback must never run for a healthy listing.
      if (request && request.baseURL === undefined && Object.keys(request).length === 1) return []
      throw new Error('unexpected stock fallback')
    },
  }
  const result = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'anthropic' }, deps)
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal(result.body.source, 'listing')
  assert.equal(result.body.api, 'anthropic-messages')
  assert.equal(seen.length, 1)
  const u = new URL('http://localhost' + seen[0].url)
  assert.equal(u.pathname, '/v1/models')
  assert.equal(u.searchParams.get('limit'), '1000')
  assert.equal(seen[0].method, 'GET')
  assert.equal(seen[0].headers['x-api-key'], 'sk-ant-api03-secret-12345')
  assert.equal(seen[0].headers['anthropic-version'], '2023-06-01')
  assert.equal(seen[0].headers.authorization, undefined)
  assert.equal(catalogCalls, 1)
  assert.equal(result.body.models.length, 2)
  const m0 = result.body.models[0]
  assert.equal(m0.id, 'claude-test-1')
  assert.equal(m0.name, 'Claude Test 1')
  assert.equal(m0.contextWindow, 200000)
  assert.equal(m0.maxTokens, 64000)
  assert.deepEqual(m0.inputModalities, ['text', 'image'])
  assert.deepEqual(m0.reasoningEfforts, { off: null, low: 'low', medium: 'medium', high: 'high' })
  assert.ok(isPositiveInt(m0.contextWindow) && isPositiveInt(m0.maxTokens))

  // Draft request.api overrides both profile and catalog inference.
  seen.length = 0
  const draftOverride = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'anthropic', baseURL: upstream.url + '/v1', api: 'openai-completions' }, {
    ...deps,
    getCatalogModels: async () => { throw new Error('catalog should not be consulted when draft api given') },
  })
  assert.equal(draftOverride.body.ok, true)
  assert.equal(draftOverride.body.api, 'openai-completions')
  assert.equal(new URL('http://localhost' + seen[0].url).pathname, '/v1/models')
  assert.equal(seen[0].headers.authorization, 'Bearer sk-ant-api03-secret-12345')
})

test('RTV-001 Gemini catalog route queries pageSize with x-goog-api-key, parses non-empty models, and propagates response.api to client snapshot and Gemini refilter', async (t) => {
  const seen = []
  const upstream = await startUpstream(t, (req, res) => {
    seen.push({ url: req.url, headers: req.headers })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      models: [
        { name: 'models/gemini-x', displayName: 'Gemini X', inputTokenLimit: 1048576, outputTokenLimit: 65536, supportedGenerationMethods: ['generateContent'], thinking: true },
        { name: 'models/gemini-y', displayName: 'Gemini Y', supportedGenerationMethods: ['generateContent'], reasoning_levels: ['minimal', 'medium', 'off'] },
        { name: 'models/embed-x', supportedGenerationMethods: ['embedContent'] },
      ],
    }))
  })
  const deps = {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'google', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'google'], defaultBaseURL: 'https://generativelanguage.googleapis.com/v1beta' }],
    settingsDescribe: async () => [{
      ns: 'llm-pi-ai',
      value: { providers: { google: { baseURL: upstream.url + '/v1beta', apiKeyEnv: 'GOOGLE_GEMINI_REF' } } },
    }],
    credentialsResolve: async () => ({ value: 'gem-key-secure-99999' }),
    getCatalogModels: async () => new Map([['gemini-x', { id: 'gemini-x', api: 'google-generative-ai' }]]),
    llmDiscoverModels: async () => { throw new Error('stock fallback should not be used') },
  }

  // Direct Host runDiscovery verification.
  const direct = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'google' }, deps)
  assert.equal(direct.body.ok, true)
  assert.equal(direct.body.source, 'listing')
  assert.equal(direct.body.api, 'google-generative-ai')
  assert.equal(direct.body.models.length, 2)
  assert.deepEqual(direct.body.models.map(m => m.id), ['gemini-x', 'gemini-y'])
  assertGeminiEffortsValid(direct.body.models[0].reasoningEfforts)
  assertGeminiEffortsValid(direct.body.models[1].reasoningEfforts)
  assert.equal(direct.body.models[0].contextWindow, 1048576)
  assert.equal(direct.body.models[0].maxTokens, 65536)
  const firstUrl = new URL('http://localhost' + seen[0].url)
  assert.equal(firstUrl.pathname, '/v1beta/models')
  assert.equal(firstUrl.searchParams.get('pageSize'), '1000')
  assert.equal(seen[0].headers['x-goog-api-key'], 'gem-key-secure-99999')
  assert.equal(seen[0].headers.authorization, undefined)

  // End-to-end real HTTP round trip through Host route handler and real client createDiscoverModels.
  const beforeHits = seen.length
  const host = await startDiscoveryRoute(t, deps)
  const state = { snapshots: [], callSeq: 0 }
  const origCalls = []
  const discover = createDiscoverModels({
    originalOperations: { discoverModels: async (...args) => { origCalls.push(args); return { kind: 'found', models: [] } } },
    state,
    endpoint: host.url + '/dsh-know-your-models/discover',
  })
  // User gesture so { provider }-only request is treated as a Fetch click, not a mount probe.
  const userDiscover = createDiscoverModels({
    originalOperations: { discoverModels: async () => ({ kind: 'found', models: [] }) },
    state,
    isUserGesture: () => true,
    endpoint: host.url + '/dsh-know-your-models/discover',
  })
  void discover
  const answer = await userDiscover('llm-pi-ai', { provider: 'google' })
  assert.equal(answer.kind, 'found')
  assert.equal(seen.length, beforeHits + 1, 'client user fetch hit live provider GET /models via Host')
  assert.equal(origCalls.length, 0)
  assert.equal(state.snapshots.length, 1)
  const snap = state.snapshots[0]
  const snap2 = snap
  assert.equal(snap2.api, 'google-generative-ai')
  assert.equal(snap2.settingsNs, 'llm-pi-ai')
  assert.equal('apiKey' in snap2, false)

  // Adoption with NO obj.api and NO snapshot request.api: uses snapshot.api from Host data.api -> Gemini levelsOnly.
  const originalSchema = {
    getPath: (o, p) => o[p[0]],
    setPath: (o, p, v) => ({ ...o, [p[0]]: v }),
  }
  const adopted = applySetPath(originalSchema, state, { models: [] }, ['models'], [{ id: 'gemini-x' }], { isPickerOpen: () => true })
  assert.ok(adopted.models[0].reasoningEfforts && typeof adopted.models[0].reasoningEfforts === 'object')
  assertGeminiEffortsValid(adopted.models[0].reasoningEfforts)
})


test('RTV-001 pure openai-responses catalog resolves to OpenAI listing and profile.api takes precedence over catalog', async (t) => {
  const seen = []
  const upstream = await startUpstream(t, (req, res) => {
    seen.push({ url: req.url, headers: req.headers })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'model-x', name: 'Model X' }] }))
  })
  let catalogCalls = 0
  const deps = {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'openai', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'openai'] }],
    settingsDescribe: async () => [{
      ns: 'llm-pi-ai',
      value: { providers: { openai: { baseURL: upstream.url, apiKeyEnv: 'OPENAI_STORED_REF' } } },
    }],
    credentialsResolve: async () => ({ value: 'sk-openai-secret-555' }),
    getCatalogModels: async () => {
      catalogCalls += 1
      return new Map([['model-x', { id: 'model-x', api: 'openai-responses' }]])
    },
    llmDiscoverModels: async (ns, request) => {
      if (request && Object.keys(request).length === 1 && request.provider) return []
      throw new Error('stock fallback must not run')
    },
  }
  const res1 = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'openai' }, deps)
  assert.equal(res1.body.ok, true)
  assert.equal(res1.body.source, 'listing')
  assert.equal(res1.body.api, 'openai-responses')
  assert.equal(catalogCalls, 1)
  assert.equal(seen[0].url, '/models')
  assert.equal(seen[0].headers.authorization, 'Bearer sk-openai-secret-555')
  assert.equal(res1.body.models[0].id, 'model-x')

  // profile.api set (hand-declared or explicit profile protocol) wins over catalog; catalog getter not queried.
  const anthDeps = {
    ...deps,
    listConfigurableProviders: async () => [{ provider: 'p-explicit', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p-explicit'] }],
    settingsDescribe: async () => [{
      ns: 'llm-pi-ai',
      value: { providers: { 'p-explicit': { baseURL: upstream.url, api: 'anthropic-messages', apiKeyEnv: 'KEY_REF_2' } } },
    }],
    getCatalogModels: async () => { catalogCalls += 100; return new Map() },
  }
  const beforeCatalogCalls = catalogCalls
  const res2 = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'p-explicit' }, anthDeps)
  assert.equal(res2.body.ok, true)
  assert.equal(res2.body.api, 'anthropic-messages')
  assert.equal(catalogCalls, beforeCatalogCalls)
  const lastSeen = new URL('http://localhost' + seen[seen.length - 1].url)
  assert.equal(lastSeen.pathname, '/v1/models')
  assert.equal(lastSeen.searchParams.get('limit'), '1000')
})

test('RTV-001 catalog lookup failure falls back to host hint and openai-completions cleanly', async (t) => {
  const fetchedUrls = []
  const fakeFetch = async (url, init) => {
    fetchedUrls.push({ url, headers: init.headers })
    return new Response(JSON.stringify({ data: [{ id: 'hint-model' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const r1 = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'anthropic', apiKey: 'k-anth-hint-12345' }, {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'anthropic', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'anthropic'] }],
    settingsDescribe: async () => [{ ns: 'llm-pi-ai', value: { providers: { anthropic: { baseURL: 'https://api.anthropic.com/v1' } } } }],
    getCatalogModels: async () => { throw new Error('simulated module import failure') },
    fetchImpl: fakeFetch,
  })
  assert.equal(r1.body.ok, true)
  assert.equal(r1.body.api, 'anthropic-messages')
  assert.equal(fetchedUrls[0].url, 'https://api.anthropic.com/v1/models?limit=1000')
  assert.equal(fetchedUrls[0].headers.get('x-api-key'), 'k-anth-hint-12345')
  assert.equal(fetchedUrls[0].headers.get('anthropic-version'), '2023-06-01')
  assert.equal(fetchedUrls[0].headers.get('authorization'), null)

  fetchedUrls.length = 0
  const rGem = await runDiscovery({ baseURL: 'https://generativelanguage.googleapis.com/v1beta', apiKey: 'k-gem-12345' }, {
    config: normalizeConfig({}),
    getCatalogModels: async () => Promise.reject(new Error('async catalog reject')),
    fetchImpl: async (url, init) => {
      fetchedUrls.push({ url, headers: init.headers })
      return new Response(JSON.stringify({ models: [{ name: 'models/gem-h' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })
  assert.equal(rGem.body.ok, true)
  assert.equal(rGem.body.api, 'google-generative-ai')
  assert.equal(fetchedUrls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000')
  assert.equal(fetchedUrls[0].headers.get('x-goog-api-key'), 'k-gem-12345')

  const upstream = await startUpstream(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'openai-fallback-default' }] }))
  })
  const rOpen = await runDiscovery({ baseURL: upstream.url, provider: 'custom-missing-cat' }, {
    config: normalizeConfig({}),
    getCatalogModels: async () => { throw new Error('catalog unavailable') },
  })
  assert.equal(rOpen.body.ok, true)
  assert.equal(rOpen.body.source, 'listing')
  assert.equal(rOpen.body.api, 'openai-completions')
  assert.equal(rOpen.body.models[0].id, 'openai-fallback-default')
})

test('RTV-001 createCatalogModelsGetter resolves real catalog via install anchor and never rejects on invalid anchor', async (t) => {
  const realAnchor = 'Z:/DeepSeek-Data/deepseek-harness/apps/cli'
  const getter = createCatalogModelsGetter({ installAnchorDir: realAnchor })
  if (fs.existsSync(realAnchor + '/package.json')) {
    const mapA = await getter('anthropic')
    assert.ok(mapA && typeof mapA.values === 'function')
    assert.ok(mapA.size > 0)
    assert.equal(sharedCatalogApi(mapA), 'anthropic-messages')
    const mapG = await getter('google')
    assert.equal(sharedCatalogApi(mapG), 'google-generative-ai')
  } else {
    t.skip('local DSH checkout installation anchor not present')
  }
  const badGetter = createCatalogModelsGetter({ installAnchorDir: '/definitely/nonexistent/install-anchor-xyz' })
  const results = await Promise.all([badGetter('anthropic'), badGetter('openai')])
  for (const m of results) assert.ok(m !== null && typeof m.values === 'function')
})


let realStockDiscovery = null
try {
  const stockMod = await import(pathToFileURL('Z:/DeepSeek-Data/deepseek-harness/packages/llm/llm-pi-ai/src/discovery.ts').href)
  if (stockMod && typeof stockMod.discoverModels === 'function') realStockDiscovery = stockMod.discoverModels
} catch { /* fallback to fetch replica below */ }

test('RTV-002 stock fallback receives bounded AbortSignal and settles on hung endpoint without force-closing sockets', async (t) => {
  // Uses REAL stock llm-pi-ai discoverModels when checkout import succeeded above; otherwise faithful fetch with request.signal.
  const usedRealStock = realStockDiscovery !== null
  t.diagnostic('stock implementation used: ' + (usedRealStock ? 'real llm-pi-ai discovery.ts' : 'faithful fetch replica'))
  const stockImpl = realStockDiscovery || (async (req) => {
    const base = String(req.baseURL).replace(/\/+$/, '')
    const response = await fetch(base + '/models', {
      method: 'GET',
      headers: { accept: 'application/json' },
      ...(req.signal === undefined ? {} : { signal: req.signal }),
    })
    if (!response.ok) throw new Error('answered ' + response.status)
    const body = await response.json()
    return Array.isArray(body.data) ? body.data : []
  })

  const sockets = new Set()
  let incompleteClosed = 0
  const server = http.createServer((req, res) => {
    // Intentionally never write or end the response: hold until client aborts.
    res.on('close', () => { if (!res.writableEnded) incompleteClosed += 1 })
    req.resume()
  })
  server.on('connection', (sock) => {
    sockets.add(sock)
    sock.on('close', () => { sockets.delete(sock) })
  })
  const baseUrl = await listen(server)

  // Extra raw TCP socket kept open across the whole run to prove sockets were not force-closed to unblock.
  const keepSocket = net.connect(server.address().port, '127.0.0.1')
  await new Promise((resolve, reject) => {
    keepSocket.once('connect', resolve)
    keepSocket.once('error', reject)
  })

  t.after(async () => {
    try { keepSocket.destroy() } catch {}
    for (const s of sockets) { try { s.destroy() } catch {} }
    await closeServer(server)
  })

  const signalsSeen = []
  const llmDiscoverModelsBridge = (settingsNs, request, sig) => {
    void settingsNs
    // Exact LlmRuntime.discoverModels signal forwarding logic (llm/src/index.ts L605-607).
    signalsSeen.push(sig)
    const registered = (req, signal) => stockImpl({ ...req, ...(signal === undefined ? {} : { signal }) })
    return Promise.resolve(sig === undefined ? registered(request, undefined) : registered(request, sig))
  }

  const started = Date.now()
  let sentinelId
  const sentinel = new Promise((resolve) => {
    sentinelId = setTimeout(() => resolve({ timedOutSentinel: true }), 4000)
  })
  const runPromise = runDiscovery({ baseURL: baseUrl }, {
    config: normalizeConfig({ timeoutMs: 1000 }),
    llmDiscoverModels: llmDiscoverModelsBridge,
  }).then((value) => ({ finished: true, value }))
  const outcome = await Promise.race([runPromise, sentinel]).finally(() => clearTimeout(sentinelId))
  const elapsedMs = Date.now() - started

  assert.equal(outcome.finished, true, 'runDiscovery hung past 4000ms sentinel (missing fallback timeout)')
  assert.ok(elapsedMs < 5000, 'settled within bounded time; elapsed=' + elapsedMs)
  assert.equal(outcome.value.status, 200)
  assert.equal(outcome.value.body.ok, false)
  assert.equal(signalsSeen.length, 1)
  assert.ok(signalsSeen[0] && typeof signalsSeen[0].aborted === 'boolean', '3rd-arg AbortSignal passed to stock fallback')
  assert.ok(signalsSeen[0].aborted === true, 'fallback AbortSignal fired to abort the hung fallback request')
  for (let i = 0; i < 25 && incompleteClosed < 2; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  assert.ok(incompleteClosed >= 2, 'server observed primary and fallback client aborts before response (' + incompleteClosed + ')')
  assert.equal(keepSocket.destroyed, false, 'sockets were still open until test cleanup after assertions')
})

test('RTV-002 synchronous throw from stock fallback is caught and secret-redacted without unhandled rejection', async () => {
  const secretKey = 'sk-sync-throw-123456789'
  const result = await runDiscovery({ baseURL: 'http://127.0.0.1:9', apiKey: secretKey }, {
    config: normalizeConfig({ timeoutMs: 1000 }),
    fetchImpl: async () => { throw new Error('network unreachable primary') },
    llmDiscoverModels: () => { throw new Error('synchronous stock failure using ' + secretKey) },
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, false)
  assert.ok(!JSON.stringify(result.body).includes(secretKey))
  assert.ok(result.body.error.includes('synchronous stock failure'))
})

test('RTV-003 injected user activation true vs false vs undefined', async () => {
  const calls = { host: 0, stock: 0 }
  const state = { snapshots: [], callSeq: 0 }
  const orig = { discoverModels: async () => { calls.stock += 1; return { kind: 'found', models: [{ id: 's' }] } } }
  const fakeFetch = async () => { calls.host += 1; return { json: async () => ({ ok: true, api: 'anthropic-messages', models: [{ id: 'h1' }] }) } }
  const runWith = async (gesture, count) => {
    const fn = createDiscoverModels({ originalOperations: orig, state, fetchImpl: fakeFetch, endpoint: 'http://h.test/discover', isUserGesture: gesture })
    for (let i = 0; i < count; i++) await fn('llm-pi-ai', { provider: 'some-cat' })
  }
  await runWith(() => true, 1)
  assert.equal(calls.host, 1)
  assert.equal(calls.stock, 0)
  assert.equal(state.snapshots.length, 1)
  assert.equal(state.snapshots[0].api, 'anthropic-messages')
  calls.host = 0
  state.snapshots.length = 0
  await runWith(() => false, 2)
  assert.equal(calls.host, 0)
  assert.equal(calls.stock, 2)
  assert.equal(state.snapshots.length, 0)
  await runWith(() => undefined, 2)
  assert.equal(calls.stock, 3)
  assert.equal(calls.host, 1)
})
test('RTV-003 runtime forwards isUserGesture and dynamic globalThis.navigator.userActivation is honored', async () => {
  const rt = createClientRuntime({
    fetchImpl: async () => ({ json: async () => ({ ok: true, models: [{ id: 'rt' }] }) }),
    isUserGesture: () => true,
    endpoint: 'http://rt.local/discover',
  })
  const w = rt.getWrappedOps({ discoverModels: async () => ({ kind: 'found', models: [] }) })
  await w.discoverModels('llm-pi-ai', { provider: 'rt-p' })
  assert.equal(rt.state.snapshots.length, 1)

  const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userActivation: { isActive: false } } })
    let stockN = 0, hostN = 0
    const st = { snapshots: [], callSeq: 0 }
    const fn = createDiscoverModels({
      originalOperations: { discoverModels: async () => { stockN += 1; return { kind: 'found', models: [{ id: 'x' }] } } },
      state: st,
      fetchImpl: async () => { hostN += 1; return { json: async () => ({ ok: true, models: [{ id: 'y' }] }) } },
    })
    await fn('llm-pi-ai', { provider: 'nav-p' })
    await fn('llm-pi-ai', { provider: 'nav-p' })
    assert.equal(stockN, 2)
    assert.equal(hostN, 0)
    globalThis.navigator.userActivation.isActive = true
    await fn('llm-pi-ai', { provider: 'nav-p' })
    assert.equal(stockN, 2)
    assert.equal(hostN, 1)
  } finally {
    if (origDesc) Object.defineProperty(globalThis, 'navigator', origDesc)
    else delete globalThis.navigator
  }
})
test('RTV-005 invalid stored header value never leaks in fallback-success JSON responses', async (t) => {
  const badHeader = 'Bearer sk-secret12345\nbad'
  const depsOk = {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'p-hdr', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p-hdr'] }],
    settingsDescribe: async () => [{ ns: 'llm-pi-ai', value: { providers: { 'p-hdr': { headers: { authorization: badHeader } } } } }],
    llmDiscoverModels: async (ns, req, sig) => {
      assert.ok(sig && typeof sig.aborted === 'boolean', 'stock fallback receives 3rd arg AbortSignal')
      return [{ id: 'stock-model-safe' }]
    },
  }
  const host = await startDiscoveryRoute(t, depsOk)
  const res = await fetch(host.url + '/dsh-know-your-models/discover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ settingsNs: 'llm-pi-ai', provider: 'p-hdr', baseURL: 'http://127.0.0.1:9/v1' }),
  })
  const text = await res.text()
  assert.equal(res.status, 200)
  assert.ok(!text.includes('sk-secret12345'))
  assert.ok(!text.includes('bad'))
  const parsed = JSON.parse(text)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.source, 'fallback')
})

test('RTV-005 static header error message when stock unavailable and redaction when stock echoes header', async () => {
  const badHeader = 'Bearer sk-secret12345\nbad'
  const baseDeps = {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'p-hdr', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p-hdr'] }],
    settingsDescribe: async () => [{ ns: 'llm-pi-ai', value: { providers: { 'p-hdr': { headers: { authorization: badHeader } } } } }],
  }
  const rStatic = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'p-hdr', baseURL: 'http://127.0.0.1:9/v1' }, { ...baseDeps, llmDiscoverModels: undefined })
  assert.equal(rStatic.status, 200)
  assert.equal(rStatic.body.ok, false)
  assert.equal(rStatic.body.error, 'stored provider headers contain an invalid header name or value')
  assert.ok(!JSON.stringify(rStatic.body).includes('sk-secret12345'))
  assert.ok(!JSON.stringify(rStatic.body).includes('bad'))

  const rEcho = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'p-hdr', baseURL: 'http://127.0.0.1:9/v1' }, {
    ...baseDeps,
    llmDiscoverModels: async () => { throw new Error('upstream threw value ' + badHeader + ' key sk-secret12345') },
  })
  assert.equal(rEcho.status, 200)
  assert.equal(rEcho.body.ok, false)
  assert.ok(!JSON.stringify(rEcho.body).includes('sk-secret12345'))
  assert.ok(!JSON.stringify(rEcho.body).includes(badHeader))
})

test('RTV-004 all non-node_modules text files contain zero mojibake and CHANGELOG has proper UTF-8 symbols', () => {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const markers = ['\u00e2\u20ac', '\u00c3\u2014', '\u00c3\u00a9', '\u00c3\u00a8', '\u00c3\u00a4', '\u00c3\u00b6', '\u00c3\u00bc', '\u00c2\u00a9', '\u00c2\u00ae', '\u00c2\u00b7', '\u00c3\u2013', '\u00e2\u201a', '\ufffd', '\uFEFF']
  const exts = new Set(['.md', '.json', '.yml', '.yaml', '.js', '.mjs', '.cjs', '.svg'])
  const hits = []
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = path.join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (exts.has(path.extname(entry.name))) {
        const text = fs.readFileSync(full, 'utf8')
        for (const m of markers) if (text.includes(m)) hits.push(path.relative(projectRoot, full))
      }
    }
  }
  walk(projectRoot)
  assert.deepEqual(hits, [])
  const ch = fs.readFileSync(path.join(projectRoot, 'CHANGELOG.md'), 'utf8')
  assert.ok(ch.includes('1000\u2013120000'), 'CHANGELOG has proper en dash')
  assert.ok(ch.includes('36\u00d736'), 'CHANGELOG has proper multiplication sign')
})


test('F-06 wrapModelsTranslate passthrough, English suffix, extra args, and non-string base handling', () => {
  const calls = []
  const dict = {
    models: 'Models',
    fetchModels: 'Fetch available models',
    fetchAdopt: 'Update list',
    apply: 'Apply',
    create: 'Create provider',
    fetchDescription: 'These are the models this provider has available. Checked models make up the list.',
  }
  const t = (key, ...rest) => {
    calls.push([key, ...rest])
    if (key === 'withArgs') return 'args:' + rest.join('|')
    return key in dict ? dict[key] : 'lookup:' + key
  }
  const wrapped = wrapModelsTranslate(t)
  assert.notEqual(wrapped, t)
  assert.equal(wrapped('models'), 'Models')
  assert.equal(wrapped('fetchModels'), 'Fetch available models')
  assert.equal(wrapped('withArgs', 7, 'x'), 'args:7|x')
  assert.deepEqual(calls[2], ['withArgs', 7, 'x'])
  const desc = wrapped('fetchDescription')
  assert.ok(desc.startsWith(dict.fetchDescription + ' Update list applies fetched context window and max output to newly added rows'))
  assert.ok(desc.includes('input types and reasoning levels on all checked listed rows'))
  assert.ok(desc.includes('existing row capacities stay as set'))
  assert.ok(desc.includes('Apply or Create provider saves.'))
  assert.ok(!desc.includes('also applies'))
  assert.equal(wrapped('fetchDescription'), wrapped('fetchDescription'))

  const tEmpty = (key) => (key === 'fetchDescription' ? '' : key === 'fetchModels' ? 'Fetch available models' : key)
  assert.equal(wrapModelsTranslate(tEmpty)('fetchDescription'), '')
  const tUndef = (key) => (key === 'fetchDescription' ? undefined : key)
  assert.equal(wrapModelsTranslate(tUndef)('fetchDescription'), undefined)
})

test('F-06 wrapModelsTranslate Chinese suffix and live language switching on one wrapper instance', () => {
  let lang = 'zh'
  const en = { fetchDescription: 'EN base.', fetchModels: 'Fetch available models', fetchAdopt: 'Update list', apply: 'Apply', create: 'Create provider' }
  const zh = { fetchDescription: '中文基础说明。', fetchModels: '获取可用模型', fetchAdopt: '更新列表', apply: '保存', create: '创建提供商' }
  const t = (key) => {
    const d = lang === 'zh' ? zh : en
    return key in d ? d[key] : key
  }
  const wrapped = wrapModelsTranslate(t)
  const zhDesc = wrapped('fetchDescription')
  assert.ok(zhDesc.startsWith('中文基础说明。 使用本插件后，更新列表会将本次获取的上下文窗口与最大输出写入新增行'))
  assert.ok(zhDesc.includes('输入类型与推理等级'))
  assert.ok(zhDesc.includes('已存在行的容量保持不变'))
  assert.ok(zhDesc.includes('保存或创建提供商写入设置。'))
  assert.ok(!zhDesc.includes('保存后保存'))
  assert.ok(!zhDesc.includes('undefined'))
  assert.equal(wrapped('fetchAdopt'), '更新列表')
  lang = 'en'
  const enDesc = wrapped('fetchDescription')
  assert.ok(enDesc.startsWith('EN base. Update list applies fetched context window and max output to newly added rows'))
  assert.ok(!enDesc.includes('使用本插件'))
})

test('F-06 wrapModelsTranslate returns non-function t unchanged', () => {
  for (const value of [undefined, null, 42, 'raw-string', { t: 1 }]) {
    assert.equal(wrapModelsTranslate(value), value)
  }
})
