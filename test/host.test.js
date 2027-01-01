import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'

import { apply, name as pluginName } from '../src/host/index.js'
import { runDiscovery } from '../src/host/discover.js'
import { normalizeConfig } from '../src/host/config.js'

function listen(server) {
  return new Promise((resolve, reject) => {
    const onErr = (err) => reject(err)
    server.once('error', onErr)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onErr)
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
  const timers = new Set()
  const server = http.createServer((req, res) => {
    const wrappedRes = res
    handler(req, wrappedRes, {
      setTimer(fn, ms) {
        const id = setTimeout(() => { timers.delete(id); fn() }, ms)
        timers.add(id)
        return id
      },
      clearTimer(id) { clearTimeout(id); timers.delete(id) },
    })
  })
  const url = await listen(server)
  t.after(async () => {
    for (const id of timers) clearTimeout(id)
    timers.clear()
    await closeServer(server)
  })
  return { server, url }
}

function createMockHarness({ providerFetch = async () => [], dirEntries = [], describeList = [], resolveCred, config, scopedShape } = {}) {
  const registered = []
  const effectDisposers = []
  const injectCalls = []
  let disposedFlag = false
  const stockCalls = []
  const llm = {
    discoverModels: async (settingsNs, request) => {
      stockCalls.push({ settingsNs, request })
      return providerFetch(settingsNs, request)
    },
    listConfigurableProviders: () => dirEntries,
  }
  const settings = { describe: () => describeList }
  const credentials = { resolve: resolveCred || (async () => undefined) }
  let routeDisposeCount = 0
  const webServer = {
    register(opts) {
      const record = { ...opts, disposed: false }
      registered.push(record)
      return () => {
        routeDisposeCount += 1
        record.disposed = true
      }
    },
  }
  const services = { llm, settings, credentials, webServer }
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') {
        effectDisposers.push(cleanup)
        return () => {
          if (cleanup._done) return
          cleanup._done = true
          cleanup()
        }
      }
      return () => {}
    },
    get(serviceName) { return services[serviceName] },
    inject(names, cb) {
      injectCalls.push(names)
      const scoped = scopedShape ? scopedShape(services) : {
        get: (n) => services[n],
        llm: services.llm,
        webServer: services.webServer,
      }
      cb(scoped)
    },
  }
  return { ctx, services, registered, effectDisposers, injectCalls, stockCalls, getRouteDisposeCount: () => routeDisposeCount, markDisposed: () => { disposedFlag = true } }
}

async function startPluginHost(t, harness, config) {
  const before = harness.effectDisposers.length
  apply(harness.ctx, config)
  assert.equal(harness.injectCalls.length, 1)
  assert.deepEqual(harness.injectCalls[0], ['webServer', 'llm'])
  assert.equal(harness.registered.length, 1)
  const route = harness.registered[0]
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, '/dsh-model-discovery')
  assert.equal(route.auth, 'required')
  const server = http.createServer((req, res) => {
    Promise.resolve(route.handler(req, res)).catch((err) => {
      if (!res.writableEnded) { res.writeHead(500); res.end(String(err)) }
    })
  })
  const baseUrl = await listen(server)
  t.after(async () => {
    await closeServer(server)
    for (const d of harness.effectDisposers.slice(before).reverse()) {
      try { d() } catch { /* cleanup */ }
    }
  })
  return { baseUrl, route, server }
}

async function postDiscover(baseUrl, payload, rawBody) {
  const res = await fetch(baseUrl + '/dsh-model-discovery/discover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: rawBody !== undefined ? rawBody : JSON.stringify(payload),
  })
  const json = await res.json()
  assertHeaderHygiene(res)
  return { status: res.status, body: json }
}

function assertHeaderHygiene(res) {
  assert.match(res.headers.get('content-type') || '', /^application\/json/)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
}
test('plugin name and plain config defaults/clamps', () => {
  assert.equal(pluginName, 'dsh-model-discovery-metadata')
  const def = normalizeConfig(undefined)
  assert.equal(def.timeoutMs, 20000)
  assert.equal(def.maxResponseBytes, 4194304)
  assert.deepEqual(def.defaultReasoningLevels, ['low', 'medium', 'high'])
  assert.equal(def.userAgent, 'deepseek-harness/0.4.1-alpha.1')
  assert.equal(normalizeConfig({ timeoutMs: 50 }).timeoutMs, 1000)
  assert.equal(normalizeConfig({ timeoutMs: 999999 }).timeoutMs, 120000)
  assert.equal(normalizeConfig({ timeoutMs: 3000.7 }).timeoutMs, 3000)
})

test('OpenAI GET /models reads context, maxTokens, input types, reasoning; credential via credentials.resolve and stored headers', async (t) => {
  const seen = []
  const upstream = await startUpstream(t, (req, res) => {
    seen.push({ url: req.url, headers: req.headers })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      data: [
        { id: 'model-a', name: 'Model A', context_window: 128000, max_output_tokens: 4096, input_modalities: ['text', 'image'], reasoning_levels: ['off', 'low', 'medium', 'high'] },
        { id: 'model-b' },
        { id: 'model-c', supportsReasoning: false },
      ],
    }))
  })
  const credRefs = []
  const h = createMockHarness({
    dirEntries: [{ provider: 'my-route', displayName: 'My Route', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'my-route'] }],
    describeList: [{
      ns: 'llm-pi-ai',
      value: { providers: { 'my-route': {
        baseURL: upstream.url + '/v1/',
        headers: { 'x-custom-header': 'custom-val', authorization: 'Bearer stale-header' },
        apiKeyEnv: 'MY_STORED_KEY',
      } } },
    }],
    resolveCred: async (ref) => { credRefs.push(ref); return { value: '  stored-secret-key-123  ' } },
  })
  const host = await startPluginHost(t, h)
  const { status, body } = await postDiscover(host.baseUrl, { settingsNs: 'llm-pi-ai', provider: 'my-route' })
  assert.equal(status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.source, 'listing')
  assert.equal(seen.length, 1)
  assert.equal(seen[0].url, '/v1/models')
  assert.equal(seen[0].headers.authorization, 'Bearer stored-secret-key-123')
  assert.equal(seen[0].headers['x-custom-header'], 'custom-val')
  assert.equal(seen[0].headers['user-agent'], 'deepseek-harness/0.4.1-alpha.1')
  assert.equal(seen[0].headers.accept, 'application/json')
  assert.deepEqual(credRefs, ['MY_STORED_KEY'])

  assert.equal(body.models.length, 3)
  const [a, b, c] = body.models
  assert.deepEqual(a, {
    id: 'model-a', name: 'Model A', contextWindow: 128000, maxTokens: 4096,
    inputModalities: ['text', 'image'],
    reasoningEfforts: { off: null, low: 'low', medium: 'medium', high: 'high' },
    reasoningLevels: ['off', 'low', 'medium', 'high'],
  })
  assert.equal(b.name, 'model-b')
  assert.equal('reasoningEfforts' in b, false)
  assert.equal('contextWindow' in b, false)
  assert.equal(c.reasoningEfforts, false)
  assert.equal('reasoningLevels' in c, false)
})

test('draft apiKey overrides stored credential lazily and trims; custom userAgent and defaultReasoningLevels config', async (t) => {
  let receivedAuth
  const upstream = await startUpstream(t, (req, res) => {
    receivedAuth = req.headers.authorization
    assert.equal(req.headers['user-agent'], 'custom-agent/9.9')
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'r1', reasoning: true }] }))
  })
  let credCalled = false
  const h = createMockHarness({
    dirEntries: [{ provider: 'p', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p'] }],
    describeList: [{ ns: 'llm-pi-ai', value: { providers: { p: { baseURL: upstream.url, apiKeyEnv: 'STORED' } } } }],
    resolveCred: async () => { credCalled = true; throw new Error('should not resolve when draft key given') },
  })
  const host = await startPluginHost(t, h, { userAgent: 'custom-agent/9.9', defaultReasoningLevels: ['minimal', 'medium', 'bogus'] })
  const { body } = await postDiscover(host.baseUrl, { settingsNs: 'llm-pi-ai', provider: 'p', apiKey: '  draft-key-xyz  ' })
  assert.equal(body.ok, true)
  assert.equal(receivedAuth, 'Bearer draft-key-xyz')
  assert.equal(credCalled, false)
  assert.deepEqual(body.models[0].reasoningEfforts, { minimal: 'minimal', medium: 'medium' })
})

test('stored authorization header preserved when no apiKey is available; nativeAuth env used only when apiKeyEnv undefined', async (t) => {
  const auths = []
  const upstream = await startUpstream(t, (req, res) => {
    auths.push(req.headers.authorization)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'm' }] }))
  })
  const h = createMockHarness({
    dirEntries: [{
      provider: 'p', settingsNs: 'llm-pi-ai', settingsPath: [],
      nativeAuth: { env: ['DSH_PLUGIN_TEST_UNSET_ENV_AAA', 'DSH_PLUGIN_TEST_NATIVE_ENV_BBB'], oauth: false },
    }],
    describeList: [{ ns: 'llm-pi-ai', value: { baseURL: upstream.url, headers: { Authorization: 'Bearer stored-custom-auth' } } }],
  })
  const host = await startPluginHost(t, h)
  await postDiscover(host.baseUrl, { settingsNs: 'llm-pi-ai', provider: 'p' })
  assert.equal(auths[0], 'Bearer stored-custom-auth')

  process.env.DSH_PLUGIN_TEST_NATIVE_ENV_BBB = 'native-env-key-777'
  t.after(() => { delete process.env.DSH_PLUGIN_TEST_NATIVE_ENV_BBB })
  const upstream2 = await startUpstream(t, (req, res) => {
    auths.push(req.headers.authorization)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'm2' }] }))
  })
  const h2 = createMockHarness({
    dirEntries: [{ provider: 'p2', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p2'], nativeAuth: { env: ['DSH_PLUGIN_TEST_UNSET_ENV_AAA', 'DSH_PLUGIN_TEST_NATIVE_ENV_BBB'] } }],
    describeList: [{ ns: 'llm-pi-ai', value: { providers: { p2: { baseURL: upstream2.url } } } }],
  })
  const host2 = await startPluginHost(t, h2)
  await postDiscover(host2.baseUrl, { settingsNs: 'llm-pi-ai', provider: 'p2' })
  assert.equal(auths[1], 'Bearer native-env-key-777')
})
test('Anthropic URL and headers with bare host, /v1 baseURL, and custom prefix', async (t) => {
  const paths = []
  const upstream = await startUpstream(t, (req, res) => {
    paths.push({ url: req.url, anthropicVersion: req.headers['anthropic-version'], key: req.headers['x-api-key'], auth: req.headers.authorization })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'claude-x', display_name: 'Claude X', context_window: 200000, max_tokens: 8000 }] }))
  })
  for (const [baseSuffix, expectedPath] of [
    ['', '/v1/models?limit=1000'],
    ['/v1', '/v1/models?limit=1000'],
    ['/v1/', '/v1/models?limit=1000'],
    ['/proxy/anthropic', '/proxy/anthropic/v1/models?limit=1000'],
  ]) {
    const h = createMockHarness()
    const host = await startPluginHost(t, h)
    const { body } = await postDiscover(host.baseUrl, {
      settingsNs: 'llm-pi-ai', baseURL: upstream.url + baseSuffix, api: 'anthropic-messages', apiKey: 'ant-key-1',
    })
    assert.equal(body.ok, true)
    assert.equal(body.models[0].id, 'claude-x')
    assert.equal(paths.at(-1).url, expectedPath)
    assert.equal(paths.at(-1).anthropicVersion, '2023-06-01')
    assert.equal(paths.at(-1).key, 'ant-key-1')
  }
})

test('Gemini URL, x-goog-api-key, generateContent filter, models/ strip, levelsOnly efforts and defaults', async (t) => {
  let seen
  const upstream = await startUpstream(t, (req, res) => {
    seen = { url: req.url, headers: req.headers }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      models: [
        { name: 'models/gemini-a', displayName: 'Gemini A', inputTokenLimit: 1048576, outputTokenLimit: 8192, supportedGenerationMethods: ['generateContent'], reasoning_levels: ['off', 'minimal', 'high', 'max'] },
        { name: 'models/gemini-b', supportedGenerationMethods: ['generateContent'], thinking: true },
        { name: 'models/embed-a', supportedGenerationMethods: ['embedContent'] },
      ],
    }))
  })
  const h = createMockHarness()
  const host = await startPluginHost(t, h)
  const { body } = await postDiscover(host.baseUrl, {
    settingsNs: 'llm-pi-ai', baseURL: upstream.url + '/v1beta/', api: 'google-generative-ai', apiKey: 'gem-key-123',
  })
  assert.equal(body.ok, true)
  assert.equal(seen.url, '/v1beta/models?pageSize=1000')
  assert.equal(seen.headers['x-goog-api-key'], 'gem-key-123')
  assert.equal(seen.headers.authorization, undefined)
  assert.equal(seen.headers.accept, 'application/json')
  assert.equal(body.models.length, 2)
  assert.equal(body.models[0].id, 'gemini-a')
  assert.deepEqual(body.models[0].reasoningEfforts, { minimal: 'minimal', high: 'high' })
  assert.deepEqual(body.models[0].inputModalities, undefined) // not disclosed -> omitted unless catalog
  assert.deepEqual(body.models[1].reasoningEfforts, { low: 'low', medium: 'medium', high: 'high' })
})

test('custom prefix like /compatible-mode/v1 is preserved for OpenAI listings', async (t) => {
  let seenPath
  const upstream = await startUpstream(t, (req, res) => {
    seenPath = req.url
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'x' }] }))
  })
  const h = createMockHarness()
  const host = await startPluginHost(t, h)
  await postDiscover(host.baseUrl, { baseURL: upstream.url + '/compatible-mode/v1', api: 'openai-completions' })
  assert.equal(seenPath, '/compatible-mode/v1/models')
})

test('catalog offline fallback merge precedence per field; listing input wins; reasoning never fabricated; models not in listing omitted', async (t) => {
  const upstream = await startUpstream(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      data: [
        { id: 'cat-1', name: 'Listing Name', contextWindow: 111000, inputModalities: ['image'] },
        { id: 'cat-2', contextWindow: 0, maxTokens: -5 },
        { id: 'plain' },
      ],
    }))
  })
  const stockCalls = []
  const h = createMockHarness({
    providerFetch: async (settingsNs, request) => {
      stockCalls.push({ settingsNs, request })
      assert.deepEqual(Object.keys(request), ['provider'])
      return [
        { id: 'cat-1', name: 'Catalog One', contextWindow: 200000, maxTokens: 16000, inputModalities: ['text'] },
        { id: 'cat-2', name: 'Catalog Two', contextWindow: 64000, maxTokens: 2048, inputModalities: ['text', 'image'] },
        { id: 'only-catalog', name: 'Only Catalog', contextWindow: 5000, maxTokens: 100, inputModalities: ['text'] },
      ]
    },
  })
  const host = await startPluginHost(t, h)
  const { body } = await postDiscover(host.baseUrl, {
    settingsNs: 'llm-pi-ai', provider: 'catalog-route', baseURL: upstream.url,
  })
  assert.equal(body.ok, true)
  assert.equal(body.source, 'listing')
  assert.equal(body.models.length, 3)
  const [c1, c2, plain] = body.models
  assert.equal(c1.contextWindow, 111000)
  assert.equal(c1.maxTokens, 16000)
  assert.deepEqual(c1.inputModalities, ['text', 'image'])
  assert.equal(c1.name, 'Listing Name')
  assert.equal('reasoningEfforts' in c1, false)

  assert.equal(c2.contextWindow, 64000)
  assert.equal(c2.maxTokens, 2048)
  assert.equal(c2.name, 'Catalog Two')
  assert.deepEqual(c2.inputModalities, ['text', 'image'])
  assert.equal('reasoningEfforts' in c2, false)

  assert.equal(plain.name, 'plain')
  assert.equal('contextWindow' in plain, false)
  assert.equal('inputModalities' in plain, false)
  assert.ok(stockCalls.every(call => Object.keys(call.request).length === 1 && call.request.provider === 'catalog-route'))
})

test('valid empty listing returns ok listing with empty models and does not run stock draft fallback', async (t) => {
  const upstream = await startUpstream(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [] }))
  })
  const h = createMockHarness({ providerFetch: async () => [{ id: 'should-not-be-used' }] })
  const host = await startPluginHost(t, h)
  const { status, body } = await postDiscover(host.baseUrl, { provider: 'empty-p', baseURL: upstream.url })
  assert.equal(status, 200)
  assert.deepEqual(body, { ok: true, source: 'listing', api: 'openai-completions', models: [] })
  // Only the offline catalog { provider } lookup is allowed, never a stock draft fallback call.
  assert.ok(h.stockCalls.every(c => Object.keys(c.request).length === 1 && c.request.provider === 'empty-p'))
})
test('primary failures (401/500/refused/non-JSON/bad shape/missing named credential) fall back to stock with source fallback', async (t) => {
  const closedServer = http.createServer()
  const deadUrl = await listen(closedServer)
  await closeServer(closedServer)

  const modeBodies = {
    '/s401': [401, { error: 'unauthorized' }],
    '/s500': [500, { error: 'boom' }],
    '/html': [200, 'RAW_HTML'],
    '/shape': [200, { hello: 'world' }],
  }
  let hits = 0
  const upstream = await startUpstream(t, (req, res) => {
    hits += 1
    const found = modeBodies[req.url]
    if (!found) { res.writeHead(404); res.end(); return }
    if (found[1] === 'RAW_HTML') {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html>nope</html>')
      return
    }
    res.writeHead(found[0], { 'content-type': 'application/json' })
    res.end(JSON.stringify(found[1]))
  })

  const scenarios = [
    { baseURL: upstream.url + '/s401', provider: 'p' },
    { baseURL: upstream.url + '/s500', provider: 'p' },
    { baseURL: deadUrl, provider: 'p' },
    { baseURL: upstream.url + '/html', provider: 'p' },
    { baseURL: upstream.url + '/shape', provider: 'p' },
    { baseURL: upstream.url + '/s401', provider: 'missing-cred-route' },
  ]
  for (const scenario of scenarios) {
    const isMissingCred = scenario.provider === 'missing-cred-route'
    const h = createMockHarness({
      dirEntries: [{
        provider: scenario.provider, settingsNs: 'llm-pi-ai', settingsPath: ['providers', scenario.provider],
        nativeAuth: { env: ['DSH_PLUGIN_TEST_SHOULD_NOT_USE_NATIVE'] },
      }],
      describeList: [{ ns: 'llm-pi-ai', value: { providers: {
        [scenario.provider]: {
          baseURL: scenario.baseURL,
          ...(isMissingCred ? { apiKeyEnv: 'MISSING_NAMED_REF_XYZ' } : {}),
        },
      } } }],
      resolveCred: async (ref) => isMissingCred ? undefined : undefined,
      providerFetch: async () => [
        { id: 'fb1', name: 'Fallback Model', contextWindow: 4096, maxTokens: 512, inputModalities: ['text'], reasoningEfforts: { low: 'low' } },
        { id: 'fb1', name: 'Duplicate Stock Ignored' },
        { id: 'fb2' },
      ],
    })
    if (isMissingCred) {
      process.env.DSH_PLUGIN_TEST_SHOULD_NOT_USE_NATIVE = 'unrelated-native-secret-123'
    }
    const host = await startPluginHost(t, h)
    const beforeHits = hits
    const { status, body } = await postDiscover(host.baseUrl, {
      settingsNs: 'llm-pi-ai', provider: scenario.provider, baseURL: scenario.baseURL,
      ...(isMissingCred ? {} : { apiKey: 'draft-fb-key-123' }),
    })
    assert.equal(status, 200)
    assert.equal(body.ok, true)
    assert.equal(body.source, 'fallback')
    assert.deepEqual(body.models, [
      { id: 'fb1', name: 'Fallback Model', contextWindow: 4096, maxTokens: 512, inputModalities: ['text'], reasoningEfforts: { low: 'low' } },
      { id: 'fb2' },
    ])
    assert.equal(h.stockCalls.length, 1)
    assert.equal(h.stockCalls[0].settingsNs, 'llm-pi-ai')
    assert.equal(h.stockCalls[0].request.baseURL, scenario.baseURL)
    if (isMissingCred) {
      // Named apiKeyEnv was missing -> primary did NOT fetch unauthenticated with unrelated native env var.
      delete process.env.DSH_PLUGIN_TEST_SHOULD_NOT_USE_NATIVE
      assert.equal(hits, beforeHits)
    }
  }
})

test('both primary and stock fallback failing returns HTTP 200 ok:false with apiKey and URL userinfo redacted', async (t) => {
  const upstream = await startUpstream(t, (req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'bad key' }))
  })
  const secretKey = 'sk-draft-SUPERSECRET-55512345'
  const storedKey = 'sk-stored-STOREDSECRET-88899'
  const makeHarness = (leakedKey) => createMockHarness({
    dirEntries: [{ provider: 'p', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p'] }],
    describeList: [{ ns: 'llm-pi-ai', value: { providers: { p: { apiKeyEnv: 'STORED_REF' } } } }],
    resolveCred: async () => ({ value: storedKey }),
    providerFetch: async () => {
      throw new Error('stock failed using ' + leakedKey + ' at https://alice:' + leakedKey + '@example.invalid/v1')
    },
  })
  const h = makeHarness(secretKey)
  const host = await startPluginHost(t, h)
  const draft = await postDiscover(host.baseUrl, { settingsNs: 'llm-pi-ai', provider: 'p', baseURL: upstream.url, apiKey: secretKey })
  assert.equal(draft.status, 200)
  assert.equal(draft.body.ok, false)
  assert.ok(!JSON.stringify(draft.body).includes(secretKey))
  assert.ok(!JSON.stringify(draft.body).includes(storedKey))
  assert.ok(!draft.body.error.includes('alice'))
  assert.ok(!draft.body.error.includes('@example'))

  // Stored credential used by primary; stock error still must not leak stored key.
  const hStored = makeHarness(storedKey)
  const hostStored = await startPluginHost(t, hStored)
  const storedOnly = await postDiscover(hostStored.baseUrl, { settingsNs: 'llm-pi-ai', provider: 'p', baseURL: upstream.url })
  assert.equal(storedOnly.status, 200)
  assert.equal(storedOnly.body.ok, false)
  assert.ok(!JSON.stringify(storedOnly.body).includes(storedKey))
})

test('primary listing >4 MiB content-length refused and falls back (does not return oversized listing)', async (t) => {
  const hugeName = 'x'.repeat(4 * 1024 * 1024 + 1024)
  const upstream = await startUpstream(t, (req, res) => {
    const body = JSON.stringify({ data: [{ id: 'huge-1', name: hugeName }] })
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) })
    res.end(body)
  })
  const h = createMockHarness({
    providerFetch: async () => [{ id: 'fallback-small' }],
  })
  const host = await startPluginHost(t, h)
  const { status, body } = await postDiscover(host.baseUrl, { baseURL: upstream.url })
  assert.equal(status, 200)
  assert.equal(body.source, 'fallback')
  assert.deepEqual(body.models, [{ id: 'fallback-small' }])
  assert.equal(h.stockCalls.length, 1)
})

test('streamed >4 MiB body without honest content-length refused by streamed byte count', async (t) => {
  const upstream = await startUpstream(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"data":[{"id":"big","name":"')
    const chunk = Buffer.alloc(256 * 1024, 120)
    for (let i = 0; i < 20; i++) {
      if (res.destroyed) return
      res.write(chunk)
    }
    res.end('"}]}')
  })
  const h = createMockHarness({ providerFetch: async () => [{ id: 'fb-stream' }] })
  const host = await startPluginHost(t, h)
  const { status, body } = await postDiscover(host.baseUrl, { baseURL: upstream.url })
  assert.equal(status, 200)
  assert.equal(body.source, 'fallback')
  assert.deepEqual(body.models, [{ id: 'fb-stream' }])
})

test('lying content-length header with oversized stream cancels reader (runDiscovery with fetchImpl)', async (t) => {
  let cancelled = false
  const chunk = new Uint8Array(1024 * 1024).fill(65)
  let pulls = 0
  const stream = new ReadableStream({
    pull(controller) {
      pulls += 1
      controller.enqueue(chunk)
      if (pulls >= 8) controller.close()
    },
    cancel() { cancelled = true },
  })
  const fakeResponse = new Response(stream, { status: 200, headers: { 'content-length': '128' } })
  const result = await runDiscovery({ baseURL: 'http://127.0.0.1:1/v1' }, {
    config: normalizeConfig({}),
    fetchImpl: async () => fakeResponse,
    llmDiscoverModels: async () => { throw new Error('stock also failed') },
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, false)
  assert.equal(cancelled, true, 'reader.cancel called on overflow')
  assert.ok(pulls <= 6, 'stopped reading promptly after exceeding 4 MiB cap')
})

test('invalid baseURL schemes refused without fetching or stock discovery; userinfo stripped', async (t) => {
  let fetched = 0
  const upstream = await startUpstream(t, (req, res) => { fetched += 1; res.end('{}') })
  const h = createMockHarness({ providerFetch: async () => [{ id: 'should-not-run' }] })
  const host = await startPluginHost(t, h)
  for (const bad of ['file:///etc/passwd', 'ftp://127.0.0.1/models', 'data:text/plain,hi', 'javascript:alert(1)', 'http://']) {
    const { status, body } = await postDiscover(host.baseUrl, { baseURL: bad, apiKey: 'key1234secret' })
    assert.equal(status, 200)
    assert.equal(body.ok, false)
    assert.ok(body.error.length > 0)
  }
  const credUrl = 'ftp://alice:secretpass@127.0.0.1/models'
  const { body } = await postDiscover(host.baseUrl, { baseURL: credUrl })
  assert.equal(body.ok, false)
  assert.ok(!body.error.includes('secretpass'))
  assert.ok(!body.error.includes('alice'))
  assert.equal(fetched, 0)
  assert.equal(h.stockCalls.length, 0)
  assert.ok(upstream.url)
})

test('HTTP route bounds: 405 on wrong methods, 404 on unknown paths, 413 on >64 KiB POST body, 400 on invalid JSON, health works', async (t) => {
  const h = createMockHarness()
  const host = await startPluginHost(t, h)

  const getDiscover = await fetch(host.baseUrl + '/dsh-model-discovery/discover')
  assert.equal(getDiscover.status, 405)
  assertHeaderHygiene(getDiscover)
  assert.equal((await getDiscover.json()).ok, false)

  const postHealth = await fetch(host.baseUrl + '/dsh-model-discovery/health', { method: 'POST' })
  assert.equal(postHealth.status, 405)
  assertHeaderHygiene(postHealth)
  await postHealth.json()

  const health = await fetch(host.baseUrl + '/dsh-model-discovery/health')
  assert.equal(health.status, 200)
  assertHeaderHygiene(health)
  assert.deepEqual(await health.json(), { ok: true, plugin: 'dsh-model-discovery-metadata', version: '1.0.0' })

  for (const p of ['/dsh-model-discovery/unknown', '/dsh-model-discovery', '/dsh-model-discovery/']) {
    const r = await fetch(host.baseUrl + p)
    assert.equal(r.status, 404)
    assertHeaderHygiene(r)
    assert.equal((await r.json()).ok, false)
  }

  // >64 KiB via honest content-length with fetch
  const bigBody = JSON.stringify({ pad: 'x'.repeat(70 * 1024) })
  const bigFetch = await postDiscover(host.baseUrl, null, bigBody)
  assert.equal(bigFetch.status, 413)
  assert.equal(bigFetch.body.ok, false)

  // >64 KiB chunked without content-length via raw http.request
  const chunkedStatus = await new Promise((resolve, reject) => {
    const u = new URL(host.baseUrl + '/dsh-model-discovery/discover')
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' } }, (res) => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        try {
          assert.equal(res.headers['cache-control'], 'no-store')
          assert.equal(res.headers['x-content-type-options'], 'nosniff')
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          assert.equal(parsed.ok, false)
          resolve(res.statusCode)
        } catch (e) { reject(e) }
      })
    })
    req.on('error', reject)
    const chunk = 'x'.repeat(16 * 1024)
    for (let i = 0; i < 6; i++) req.write(chunk)
    req.end()
  })
  assert.equal(chunkedStatus, 413)

  const invalidJson = await postDiscover(host.baseUrl, null, '{bad json')
  assert.equal(invalidJson.status, 400)
  assert.equal(invalidJson.body.ok, false)
})

test('request timeout aborts hung upstream at configured timeoutMs and falls back promptly', async (t) => {
  const upstream = await startUpstream(t, (req, res, timers) => {
    const id = timers.setTimer(() => {
      if (!res.writableEnded && !res.destroyed) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: [{ id: 'too-late' }] }))
      }
    }, 4000)
    req.on('close', () => timers.clearTimer(id))
  })
  const h = createMockHarness({ providerFetch: async () => [{ id: 'timeout-fallback' }] })
  const host = await startPluginHost(t, h, { timeoutMs: 1000 })
  const started = Date.now()
  const { status, body } = await postDiscover(host.baseUrl, { baseURL: upstream.url })
  const elapsed = Date.now() - started
  assert.equal(status, 200)
  assert.equal(body.source, 'fallback')
  assert.deepEqual(body.models, [{ id: 'timeout-fallback' }])
  assert.ok(elapsed < 3000, 'timed out promptly at ~1000ms instead of waiting 4s, got ' + elapsed)
})

test('illegal apiKey characters and missing named credential never leak key text; illegal draft key redacted in refusal', async (t) => {
  let upstreamHits = 0
  const upstream = await startUpstream(t, (req, res) => { upstreamHits += 1; res.end('{}') })
  const badKey = 'bad key with spaces\nnewline-secret-123'
  const h = createMockHarness({
    providerFetch: async () => { throw new Error('stock rejected key ' + badKey) },
  })
  const host = await startPluginHost(t, h)
  const { status, body } = await postDiscover(host.baseUrl, { baseURL: upstream.url, apiKey: badKey })
  assert.equal(status, 200)
  assert.equal(body.ok, false)
  assert.ok(!JSON.stringify(body).includes(badKey))
  assert.ok(!JSON.stringify(body).includes('newline-secret-123'))
  assert.equal(upstreamHits, 0)
})

test('full apply captures and binds services while fiber active: HTTP callback never touches ctx proxies; cleanup idempotent', async (t) => {
  let activeFiber = true
  const h = createMockHarness({
    providerFetch: async () => [{ id: 'offline-fb' }],
  })
  const upstream = await startUpstream(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'live-model' }] }))
  })
  // Wrap ctx with throwing getters for llm/settings/credentials/webServer after apply returns.
  const baseCtx = h.ctx
  const guardedCtx = new Proxy(baseCtx, {
    get(target, prop, receiver) {
      if (!activeFiber && (prop === 'llm' || prop === 'settings' || prop === 'credentials' || prop === 'webServer')) {
        throw new Error('Cordis proxy touched outside active fiber: ' + String(prop))
      }
      if (prop === 'get') {
        return (name) => {
          if (!activeFiber) throw new Error('ctx.get touched outside active fiber: ' + String(name))
          return target.get(name)
        }
      }
      return Reflect.get(target, prop, receiver)
    },
  })
  apply(guardedCtx, undefined)
  activeFiber = false

  const route = h.registered[0]
  const server = http.createServer((req, res) => { void route.handler(req, res) })
  const baseUrl = await listen(server)
  t.after(() => closeServer(server))
  const { body } = await postDiscover(baseUrl, { baseURL: upstream.url })
  assert.equal(body.ok, true)
  assert.equal(body.models[0].id, 'live-model')

  // Direct disposer call check: call effect cleanup twice via harness disposer and route cleanup semantics.
  assert.equal(h.getRouteDisposeCount(), 0)
  for (const d of h.effectDisposers) { d(); d() }
  assert.equal(h.getRouteDisposeCount(), 1, 'route disposer invoked exactly once across repeated cleanups')
  assert.equal(h.registered[0].disposed, true)
})

test('POST body exact 64 KiB accepted while 65537 bytes returns 413', async (t) => {
  const h = createMockHarness()
  const host = await startPluginHost(t, h)
  // Build JSON string of exact byte length using ASCII padding
  const prefix = '{"padding":"'
  const suffix = '"}'
  const makeBody = (totalBytes) => prefix + 'x'.repeat(totalBytes - prefix.length - suffix.length) + suffix
  const b65536 = makeBody(65536)
  assert.equal(Buffer.byteLength(b65536), 65536)
  const okRes = await fetch(host.baseUrl + '/dsh-model-discovery/discover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b65536 })
  assert.equal(okRes.status, 200)
  const okJson = await okRes.json()
  assert.equal(okJson.ok, true, 'exact 64 KiB body accepted; default mock stock fallback answers ok:true')
  assert.equal(okJson.source, 'fallback')

  const b65537 = makeBody(65537)
  assert.equal(Buffer.byteLength(b65537), 65537)
  const tooBig = await postDiscover(host.baseUrl, null, b65537)
  assert.equal(tooBig.status, 413)
  assert.equal(tooBig.body.ok, false)
})

test('stored credential with illegal header characters names ref and never echoes key; directory defaultBaseURL used', async (t) => {
  const badStoredKey = 'bad stored key\twith\tchars-xyz'
  const h = createMockHarness({
    dirEntries: [{ provider: 'p', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p'], defaultBaseURL: 'http://127.0.0.1:1/v1' }],
    describeList: [{ ns: 'llm-pi-ai', value: { providers: { p: { apiKeyEnv: 'NAMED_BAD_CRED_REF' } } } }],
    resolveCred: async () => ({ value: badStoredKey }),
    providerFetch: async () => { throw new Error('stock also saw ' + badStoredKey) },
  })
  // Exercise via runDiscovery directly to see primary behavior + verify defaultBaseURL used via mock fetchImpl
  const fetchedUrls = []
  const result = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'p' }, {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'p', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p'], defaultBaseURL: 'http://127.0.0.1:9/v1' }],
    settingsDescribe: async () => [{ ns: 'llm-pi-ai', value: { providers: { p: { apiKeyEnv: 'NAMED_BAD_CRED_REF' } } } }],
    credentialsResolve: async () => ({ value: badStoredKey }),
    fetchImpl: async (url) => { fetchedUrls.push(url); return new Response(JSON.stringify({ data: [] }), { status: 200 }) },
    llmDiscoverModels: async () => { throw new Error('stock also saw ' + badStoredKey) },
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, false)
  assert.ok(!JSON.stringify(result.body).includes(badStoredKey))
  assert.ok(!JSON.stringify(result.body).includes('chars-xyz'))
  assert.equal(fetchedUrls.length, 0, 'invalid credential header chars never reach network')

  // Valid stored credential + directory defaultBaseURL (no profile/draft baseURL) -> fetches directory defaultBaseURL
  const goodUrls = []
  const result2 = await runDiscovery({ settingsNs: 'llm-pi-ai', provider: 'p' }, {
    config: normalizeConfig({}),
    listConfigurableProviders: async () => [{ provider: 'p', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'p'], defaultBaseURL: 'http://127.0.0.1:9/default-base/' }],
    settingsDescribe: async () => [{ ns: 'llm-pi-ai', value: { providers: { p: { apiKeyEnv: 'GOOD_REF' } } } }],
    credentialsResolve: async () => ({ value: 'good-credential-123' }),
    fetchImpl: async (url, init) => {
      goodUrls.push({ url, auth: init.headers.get('authorization') })
      return new Response(JSON.stringify({ data: [{ id: 'from-default' }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
    llmDiscoverModels: async () => [],
  })
  assert.equal(result2.body.ok, true)
  assert.equal(result2.body.source, 'listing')
  assert.deepEqual(goodUrls, [{ url: 'http://127.0.0.1:9/default-base/models', auth: 'Bearer good-credential-123' }])
  void h
})

test('scoped proxy never touched inside async HTTP callback even if scoped throws on all later access', async (t) => {
  const h = createMockHarness()
  let insideInject = false
  const services = h.services
  const scopedProxy = new Proxy({}, {
    get(_t, prop) {
      if (!insideInject) throw new Error('scoped proxy accessed outside registration fiber: ' + String(prop))
      if (prop === 'get') return (name) => { if (!insideInject) throw new Error('scoped.get outside fiber'); return services[name] }
      return services[prop]
    },
  })
  // Build fresh ctx whose inject passes scopedProxy and records effect
  let capturedHandler
  const cleanups = []
  const ctx = {
    effect(fn) { const c = fn(); cleanups.push(c); return c },
    get(name) { return services[name] },
    inject(names, cb) {
      insideInject = true
      try { cb(scopedProxy) } finally { insideInject = false }
    },
  }
  const ws = { register(opts) { capturedHandler = opts.handler; return () => {} } }
  services.webServer = ws
  services.llm = { discoverModels: async () => { throw new Error('no stock') }, listConfigurableProviders: () => [] }
  apply(ctx, undefined)
  assert.equal(typeof capturedHandler, 'function')
  const upstream = await startUpstream(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'safe' }] }))
  })
  const server = http.createServer((req, res) => { void capturedHandler(req, res) })
  const baseUrl = await listen(server)
  t.after(() => closeServer(server))
  const { body } = await postDiscover(baseUrl, { baseURL: upstream.url })
  assert.equal(body.ok, true)
  assert.equal(body.models[0].id, 'safe')
  for (const c of cleanups) c()
})
