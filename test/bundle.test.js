import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { PLUGIN_PACKAGE_NAME, PLUGIN_VERSION, ROUTE_PREFIX } from '../src/host/config.js'
import { DISCOVER_PATH } from '../src/client/discovery.js'
import { fileURLToPath } from 'node:url'

import * as hostBundle from '../index.js'
import {
  CONTEXT_WINDOW_PATHS, MAX_TOKENS_PATHS, INPUT_MODALITY_ARRAY_PATHS,
  POSITIVE_VISION_FLAG_PATHS, NEGATIVE_VISION_FLAG_PATHS, MODALITY_STRING_PATHS,
  REASONING_LEVEL_ARRAY_PATHS, REASONING_NEGATIVE_FLAG_PATHS, REASONING_POSITIVE_FLAG_PATHS,
} from '../src/shared/listing.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const pkg = JSON.parse(read('package.json'))

function loadClientFactory() {
  let registration
  const sandbox = {
    window: { __ModuleLoader__: { load(reg) { registration = reg } } },
    fetch,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    URL,
    AbortController,
    AbortSignal,
  }
  vm.runInNewContext(read('client.js'), sandbox, { filename: 'client.js' })
  assert.ok(registration, '__ModuleLoader__.load must be called')
  assert.equal(registration.id, 'dsh-know-your-models')
  assert.equal(typeof registration.factory, 'function')
  return registration
}

function cordisUnwrapExports(exports) {
  if (exports === null || exports === undefined) return exports
  let e = exports.default ?? exports
  if (!e.__esModule) return e
  return e.default ?? e
}

function makeStubReact() {
  let hookSlots = []
  let cursor = 0
  return {
    beginRender() { cursor = 0 },
    createElement(type, props) { return { type, props } },
    useMemo(fn, deps) {
      const i = cursor++
      const prev = hookSlots[i]
      if (prev && deps && prev.deps && prev.deps.length === deps.length && deps.every((d, idx) => Object.is(d, prev.deps[idx]))) {
        return prev.value
      }
      const value = fn()
      hookSlots[i] = { value, deps: deps ? [...deps] : undefined }
      return value
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const i = cursor++
      hookSlots[i] = { subscribe, getSnapshot }
      return getSnapshot()
    },
  }
}

function createSlotsMock(initialEntries = [], withCore = false) {
  const subs = []
  const injectCbs = []
  const state = { entries: initialEntries, subs, injectCbs, unsubCount: 0, injectDisposeCount: 0, dirtyKeys: [] }
  const slots = {
    entriesOfSlot(key) { return key === 'settings.section' ? state.entries : [] },
    entries(key) { return key === 'settings.section' ? state.entries : [] },
    subscribe(key, fn) {
      if (key === 'settings.section') subs.push(fn)
      return () => { state.unsubCount += 1; const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1) }
    },
    inject(key, cb) {
      if (key === 'settings.section') injectCbs.push(cb)
      return () => { state.injectDisposeCount += 1 }
    },
  }
  if (withCore) {
    const rec = { version: 0 }
    slots._core = {
      records: new Map([['settings.section', rec]]),
      markDirty(key, r) { state.dirtyKeys.push(key); r.version += 1 },
    }
  }
  return { slots, state, triggerSub() { for (const fn of [...subs]) fn() } }
}

function createEffectCtx(slots) {
  const cleanups = []
  const ctx = {
    slots,
    effect(fn, label) {
      const dispose = fn()
      assert.equal(typeof dispose, 'function')
      cleanups.push(dispose)
      return dispose
    },
  }
  return { ctx, cleanups, runAllCleanups() { for (const fn of [...cleanups].reverse()) fn() } }
}
test('root index.js Host ESM bundle exports apply and name and allows only documented lazy llm-pi-ai external import', () => {
  assert.equal(typeof hostBundle.apply, 'function')
  assert.equal(hostBundle.name, 'dsh-know-your-models')
  const code = read('index.js')
  const specs = []
  for (const re of [/\bimport\s*(?:[^'"]*?\s+from\s*)?['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]/g, /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    let m
    while ((m = re.exec(code)) !== null) specs.push(m[1])
  }
  const nonNodeSpecs = specs.filter(s => !s.startsWith('node:'))
  for (const s of nonNodeSpecs) assert.equal(s, '@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts', 'unexpected external bare import: ' + s)
  assert.ok(nonNodeSpecs.includes('@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts'), 'lazy catalog subpath kept as external import')
  const staticImports = []
  for (const m of code.matchAll(/\bimport\s+[^'"]*?\s+from\s*['"]([^'"]+)['"]/g)) staticImports.push(m[1])
  for (const s of staticImports) assert.ok(s.startsWith('node:'), 'static external import must be node: builtin: ' + s)
  assert.ok(!staticImports.some(s => s.includes('deepseek-ai')), 'catalog module must never be statically imported at load time')
  const requireSpecs = []
  for (const m of code.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) requireSpecs.push(m[1])
  assert.deepEqual(requireSpecs, [], 'host bundle has zero require() calls')

  const clientCode = read('client.js')
  const reqSpecs = []
  for (const m of clientCode.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) reqSpecs.push(m[1])
  for (const s of reqSpecs) assert.ok(s === 'react' || s === 'react/jsx-runtime', 'client may only require react: ' + s)
})

test('client.js registers exact module id and factory returns object matching Cordis client contract with real and stub React', () => {
  const reg = loadClientFactory()
  const reqReal = createRequire(import.meta.url)
  const requiredSpecs = []
  const exportsObj = reg.factory((spec) => { requiredSpecs.push(spec); return reqReal(spec) })
  assert.ok(requiredSpecs.every(s => s === 'react' || s === 'react/jsx-runtime'))
  assert.equal(typeof exportsObj.apply, 'function')
  assert.deepEqual(Array.from(exportsObj.inject), ['slots'])
  const plugin = cordisUnwrapExports(exportsObj)
  assert.equal(typeof plugin.apply, 'function')
  assert.deepEqual(Array.from(plugin.inject), ['slots'])

  // apply runs cleanly with real React and mock ctx without _core
  const OriginalModels = function ModelsSection() {}
  const entry = {
    component: OriginalModels,
    options: { id: 'models', order: 10 },
    children: { 'settings.models.provider-card': { kind: 'keyed' }, 'settings.models.footer': { kind: 'list' } },
    inject: () => ({}),
    module: '@deepseek-ai/dsh-client-ui-settings-models',
  }
  const s = createSlotsMock([entry], false)
  assert.equal('_core' in s.slots, false)
  const c = createEffectCtx(s.slots)
  assert.doesNotThrow(() => plugin.apply(c.ctx))
  assert.notEqual(entry.component, OriginalModels)
  assert.equal(entry.component.__originalComponent, OriginalModels)
  c.runAllCleanups()
  assert.equal(entry.component, OriginalModels)
})

test('built client.js wrapper preserves child slots/props, stable WeakMap-wrapped ops/schema identity, and restores on cleanup without _core', () => {
  const reg = loadClientFactory()
  const ReactStub = makeStubReact()
  const exportsObj = reg.factory((spec) => { assert.equal(spec, 'react'); return ReactStub })
  const plugin = cordisUnwrapExports(exportsObj)

  const OriginalModels = function ModelsSection() {}
  const OtherComp = function OtherSection() {}
  const entry = {
    component: OriginalModels, options: { id: 'models' },
    children: { 'settings.models.provider-card': { kind: 'keyed' }, 'settings.models.footer': { kind: 'list' } },
    inject: () => ({ marker: 1 }), module: 'mod',
  }
  const other = { component: OtherComp, options: { id: 'general' } }
  const childrenRef = entry.children
  const injectRef = entry.inject

  const s = createSlotsMock([entry, other], false)
  assert.ok(!('_core' in s.slots))
  const c = createEffectCtx(s.slots)
  assert.doesNotThrow(() => plugin.apply(c.ctx))
  assert.equal(c.cleanups.length, 1)

  const firstWrapper = entry.component
  assert.notEqual(firstWrapper, OriginalModels)
  assert.equal(firstWrapper.__knowYourModels, true)
  assert.equal(firstWrapper.__originalComponent, OriginalModels)
  assert.equal(other.component, OtherComp)
  assert.equal(entry.children, childrenRef)
  assert.equal(entry.inject, injectRef)
  assert.deepEqual(entry.options, { id: 'models' })

  // Render wrapper with stubbed hooks: verify props forwarded and WeakMap identity across re-renders
  const mockOps = { discoverModels: async () => ({ kind: 'found', models: [] }), writeSettings: async () => ({}) }
  const mockSchema = { getPath: (o, p) => o[p[0]], setPath: (o, p, v) => ({ ...o, [p[0]]: v }) }
  const renderSlot = () => null
  const props = { operations: mockOps, schema: mockSchema, renderSlot, t: (k) => k, controller: { id: 1 } }
  ReactStub.beginRender()
  const el1 = firstWrapper(props)
  ReactStub.beginRender()
  const el2 = firstWrapper(props)
  assert.equal(el1.type, OriginalModels)
  assert.equal(el1.props.renderSlot, renderSlot)
  assert.equal(el1.props.controller, props.controller)
  assert.equal(typeof el1.props.t, 'function')
  assert.equal(el1.props.t('models'), 'models')
  assert.ok(el1.props.t('fetchDescription').startsWith('fetchDescription '))
  assert.notEqual(el1.props.operations, mockOps)
  assert.notEqual(el1.props.schema, mockSchema)
  assert.equal(el1.props.operations, el2.props.operations, 'wrapped operations stable across renders')
  assert.equal(el1.props.schema, el2.props.schema, 'wrapped schema stable across renders')
  assert.equal(typeof el1.props.operations.discoverModels, 'function')
  assert.equal(typeof el1.props.schema.setPath, 'function')

  // Repeated ensureWrapped triggers never double-wrap or reassign identity
  for (let i = 0; i < 5; i++) {
    s.triggerSub()
    for (const cb of s.state.injectCbs) { const d = cb(); assert.equal(typeof d, 'function') }
  }
  assert.equal(entry.component, firstWrapper)

  // Cleanup restores original and is idempotent and blocks stale listener re-wrapping
  c.runAllCleanups()
  c.runAllCleanups()
  assert.equal(entry.component, OriginalModels)
  assert.ok(s.state.unsubCount >= 1)
  assert.ok(s.state.injectDisposeCount >= 1)
  s.triggerSub()
  assert.equal(entry.component, OriginalModels, 'no re-wrap after plugin dispose')
})
test('built client.js handles missing models entry, late registration, foreign tagged wrappers, and _core markDirty', () => {
  const reg = loadClientFactory()
  const ReactStub = makeStubReact()
  const plugin = reg.factory((spec) => ReactStub)
  const s = createSlotsMock([], true)
  const c = createEffectCtx(s.slots)
  assert.doesNotThrow(() => plugin.apply(c.ctx))
  assert.deepEqual(s.state.dirtyKeys, [], 'no dirty marking when nothing wrapped yet')

  // Late registration of models entry triggers ensureWrapped via subscribe listener
  const Original = function ModelsSection() {}
  const entry = { component: Original, options: { id: 'models' } }
  s.state.entries.push(entry)
  s.triggerSub()
  assert.notEqual(entry.component, Original)
  assert.equal(entry.component.__originalComponent, Original)
  assert.ok(s.state.dirtyKeys.includes('settings.section'))
  const dirtyCountAfterWrap = s.state.dirtyKeys.length
  // Calling again is a no-op and does not markDirty repeatedly (no microtask loop)
  for (let i = 0; i < 10; i++) s.triggerSub()
  assert.equal(s.state.dirtyKeys.length, dirtyCountAfterWrap)

  // Foreign tagged wrapper from another generation gets unwrapped to its original before wrapping
  const foreign = function ForeignWrapper() {}
  foreign.__knowYourModels = true
  foreign.__originalComponent = Original
  entry.component = foreign
  s.triggerSub()
  assert.notEqual(entry.component, foreign)
  assert.equal(entry.component.__originalComponent, Original)

  // Missing settings.section entirely -> never throws even with _core present
  s.state.entries.length = 0
  assert.doesNotThrow(() => s.triggerSub())

  // Cleanup restores original for entries still pointing to our wrapper, marks dirty once
  entry.component = Original // user/someone replaced meanwhile -> cleanup leaves it alone
  c.runAllCleanups()
  assert.equal(entry.component, Original)
})
test('package.json manifest, exports, files, scripts, dependencies, and dsh blocks match contract', () => {
  assert.equal(pkg.name, 'dsh-know-your-models')
  assert.equal(pkg.version, '1.1.0')
  assert.equal(pkg.type, 'module')
  assert.ok(!pkg.private)
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.author, 'Sicaduj')
  assert.equal(pkg.main, './index.js')
  assert.equal(pkg.icon, 'icon.svg')
  assert.ok(String(pkg.repository).includes('github.com/Sicaduj/dsh-know-your-models'))
  assert.ok(String(pkg.homepage).includes('github.com/Sicaduj/dsh-know-your-models'))
  assert.ok(String(pkg.bugs).includes('github.com/Sicaduj/dsh-know-your-models'))
  assert.equal(pkg.engines.dsh, '^0.4.1-alpha.1')
  assert.equal(pkg.engines.node, '>=22.19.0')
  assert.deepEqual(pkg.exports, {
    '.': './index.js',
    './client': './client.js',
    './cordis.patch.yml': './cordis.patch.yml',
    './locale/*.json': './locale/*.json',
    './icon': './icon.svg',
    './package.json': './package.json',
  })
  assert.ok(Array.isArray(pkg.files))
  for (const entry of pkg.files) {
    assert.ok(fs.existsSync(path.join(root, entry)), 'files entry exists on disk: ' + entry)
  }
  assert.ok(pkg.files.includes('locale'))
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, 'no runtime dependencies')
  assert.ok(!pkg.peerDependencies || Object.keys(pkg.peerDependencies).length === 0, 'no peerDependencies')
  assert.ok(!pkg.optionalDependencies || Object.keys(pkg.optionalDependencies).length === 0, 'no optionalDependencies')
  assert.equal(pkg.devDependencies.esbuild, '0.28.2')
  assert.ok(pkg.devDependencies.react)
  for (const hook of ['prepare', 'preinstall', 'postinstall', 'install', 'prepack', 'postpack']) {
    assert.equal(pkg.scripts?.[hook], undefined, 'no install/pack lifecycle script: ' + hook)
  }
  assert.equal(pkg.scripts.build, 'node scripts/build.mjs')
  assert.equal(pkg.scripts.pretest, 'npm run build')
  assert.equal(pkg.scripts.test, 'node --test')
  assert.equal(pkg.scripts.check, 'node --check index.js && node --check client.js')
  assert.deepEqual(pkg.dsh.bundle, { patch: './cordis.patch.yml' })
  assert.deepEqual(pkg.dsh.client, {
    platform: 'web',
    immediately: true,
    inject: ['@deepseek-ai/dsh-client-ui-settings', '@deepseek-ai/dsh-client-ui-settings-models'],
  })
})

test('committed prebuilt artifacts, lockfile, gitignore rules, and no GitHub CI config', () => {
  for (const f of ['index.js', 'client.js', 'package-lock.json']) {
    assert.ok(fs.existsSync(path.join(root, f)), f + ' must be present in working tree')
  }
  assert.ok(!fs.existsSync(path.join(root, '.github')), 'no .github directory')
  assert.ok(!fs.existsSync(path.join(root, '.gitlab-ci.yml')))
  assert.ok(!fs.existsSync(path.join(root, '.circleci')))
  const gi = read('.gitignore')
  const lines = gi.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  assert.ok(lines.some(l => l === 'node_modules/' || l === 'node_modules'))
  for (const neverIgnored of ['index.js', 'client.js', 'package-lock.json']) {
    assert.ok(!lines.includes(neverIgnored) && !lines.includes('/' + neverIgnored), neverIgnored + ' must not be gitignored')
  }
})

test('cordis.patch.yml contains exact insert row id know-your-models and package name dsh-know-your-models', () => {
  const patch = read('cordis.patch.yml').split('\r\n').join('\n')
  assert.equal(patch, '- insert:\n    - id: know-your-models\n      name: dsh-know-your-models\n')
  assert.match(patch, /- insert:/)
  assert.match(patch, /id: know-your-models/)
  assert.match(patch, /name: dsh-know-your-models\b/)
  assert.ok(!patch.includes('disabled: true'))
})

test('icon.svg meets dimensions, viewBox, transparency, self-containment, and size constraints', () => {
  const svg = read('icon.svg')
  const size = Buffer.byteLength(svg, 'utf8')
  assert.ok(size <= 256 * 1024, 'icon <= 256 KiB')
  assert.match(svg, /width="36"/)
  assert.match(svg, /height="36"/)
  assert.match(svg, /viewBox="0 0 36 36"/)
  assert.ok(!/<(script|text|style|foreignObject|image|animate|set)\b/i.test(svg))
  assert.ok(!/\son[a-z]+\s*=/i.test(svg), 'no event handlers')
  assert.ok(!/<rect\b[^>]*\bwidth="36"/.test(svg) && !/<rect\b[^>]*\bheight="36"/.test(svg), 'no full-canvas background rect')
  assert.ok(svg.includes('fill-rule="evenodd"'), 'lens hole cut out so background is transparent')
})

test('locale en.json and zh.json have plain-text meta.title/description and omit meta.detail', () => {
  const en = JSON.parse(read('locale/en.json'))
  const zh = JSON.parse(read('locale/zh.json'))
  for (const data of [en, zh]) {
    assert.ok(data.meta && typeof data.meta === 'object')
    assert.equal(typeof data.meta.title, 'string')
    assert.ok(data.meta.title.trim().length > 0)
    assert.equal(typeof data.meta.description, 'string')
    assert.ok(data.meta.description.trim().length > 80)
    assert.equal(data.meta.detail, undefined)
    assert.ok(!('detail' in data.meta))
    assert.ok(!/https?:\/\//.test(data.meta.description), 'meta.description contains no URLs')
    assert.ok(!data.meta.description.includes('<') && !data.meta.description.includes('`') && !data.meta.description.includes('!['), 'meta.description contains no HTML/markdown markup')
  }
  assert.equal(en.meta.title, 'Know your models')
  assert.equal(zh.meta.title, '认识你的模型')
  for (const label of ['Settings > Models', 'Fetch available models', 'Update list', 'Apply', 'Create provider']) {
    assert.ok(en.meta.description.includes(label), 'en description mentions ' + label)
  }
  for (const label of ['设置 > 模型', '获取可用模型', '更新列表', '保存', '创建提供商']) {
    assert.ok(zh.meta.description.includes(label), 'zh description mentions ' + label)
  }
})

test('documentation, license, changelog, and security files exist and are substantial', () => {
  for (const [f, minBytes] of [
    ['README.md', 15000], ['README.zh-CN.md', 12000], ['CHANGELOG.md', 800], ['RELEASE_NOTES.md', 3000], ['LICENSE', 800], ['SECURITY.md', 1500],
  ]) {
    const size = Buffer.byteLength(read(f), 'utf8')
    assert.ok(size >= minBytes, f + ' size ' + size + ' >= ' + minBytes)
  }
  const ch = read('CHANGELOG.md')
  assert.ok(ch.includes('Keep a Changelog'))
  assert.match(ch, /^## \[1\.0\.0\] - \d{4}-\d{2}-\d{2}$/m)
  assert.ok(ch.includes('### Added'))
  assert.match(ch, /^\[1\.0\.0\]: https?:\/\/\S+/m)
  const curVerHead = ch.split('\n').find(l => l.startsWith('## [' + pkg.version + '] - '))
  assert.ok(curVerHead, 'CHANGELOG has heading for package.json version ' + pkg.version)
  assert.equal(curVerHead.slice(('## [' + pkg.version + '] - ').length).length, 10, 'CHANGELOG current version heading has YYYY-MM-DD date')
  assert.ok(ch.includes('[' + pkg.version + ']: https://github.com/Sicaduj/dsh-know-your-models/releases/tag/v' + pkg.version), 'CHANGELOG link definition matches current version and repo')
  assert.ok(ch.includes('[1.0.0]: https://github.com/Sicaduj/dsh-know-your-models/releases/tag/v1.0.0'), 'CHANGELOG 1.0.0 link points to renamed repo tag')
  assert.ok(read('LICENSE').includes('MIT License'))
  assert.ok(read('LICENSE').includes('Copyright (c) 2026 Sicaduj'))
  const security = read('SECURITY.md')
  assert.ok(security.includes('credentials.resolve') || security.includes('API key'))
  assert.ok(security.includes('Supported versions'))
})

test('README.md and README.zh-CN.md field path tables cover every supported path constant (no docs drift)', () => {
  const en = read('README.md')
  const zh = read('README.zh-CN.md')
  const groups = [
    CONTEXT_WINDOW_PATHS, MAX_TOKENS_PATHS, INPUT_MODALITY_ARRAY_PATHS,
    POSITIVE_VISION_FLAG_PATHS, NEGATIVE_VISION_FLAG_PATHS, MODALITY_STRING_PATHS,
    REASONING_LEVEL_ARRAY_PATHS, REASONING_NEGATIVE_FLAG_PATHS, REASONING_POSITIVE_FLAG_PATHS,
  ]
  for (const group of groups) {
    for (const pathArr of group) {
      const dotted = pathArr.join('.')
      assert.ok(en.includes(dotted), 'README.md missing path ' + dotted)
      assert.ok(zh.includes(dotted), 'README.zh-CN.md missing path ' + dotted)
    }
  }
  for (const key of ['timeoutMs', 'defaultReasoningLevels', 'maxResponseBytes', 'userAgent']) {
    assert.ok(en.includes('`' + key + '`'), 'README documents config key ' + key)
  }
  for (const route of ['/dsh-know-your-models/discover', '/dsh-know-your-models/health']) {
    assert.ok(en.includes(route))
  }
})

test('built client.js apply and cleanup run cleanly when settings.section is missing AND _core is absent', () => {
  const reg = loadClientFactory()
  const ReactStub = makeStubReact()
  const plugin = reg.factory((spec) => ReactStub)
  const s = createSlotsMock([], false)
  assert.ok(!('_core' in s.slots))
  const c = createEffectCtx(s.slots)
  assert.doesNotThrow(() => plugin.apply(c.ctx))
  assert.doesNotThrow(() => { s.triggerSub() })
  assert.doesNotThrow(() => c.runAllCleanups())
})


test('built client.js Wrapper calls all 4 hooks unconditionally and memoizes wrapped t (F-06)', () => {
  const ReactStub = makeStubReact()
  const origUseMemo = ReactStub.useMemo
  const origUseSyncExternalStore = ReactStub.useSyncExternalStore
  let hookCount = 0
  ReactStub.useMemo = (fn, deps) => { hookCount += 1; return origUseMemo(fn, deps) }
  ReactStub.useSyncExternalStore = (sub, getSnap) => { hookCount += 1; return origUseSyncExternalStore(sub, getSnap) }
  const reg = loadClientFactory()
  const plugin = cordisUnwrapExports(reg.factory((spec) => { assert.equal(spec, 'react'); return ReactStub }))
  const OriginalModels = function ModelsSection() {}
  const entry = { component: OriginalModels, options: { id: 'models' } }
  const s = createSlotsMock([entry], false)
  const c = createEffectCtx(s.slots)
  plugin.apply(c.ctx)
  try {
    assert.notEqual(entry.component, OriginalModels)
    const renderOnce = (props) => {
      ReactStub.beginRender()
      hookCount = 0
      const el = entry.component(props)
      assert.equal(hookCount, 4, 'useSyncExternalStore + 3 useMemo always run in fixed order')
      return el
    }
    const dict = {
      models: 'Models',
      fetchModels: 'Fetch available models',
      fetchAdopt: 'Update list',
      apply: 'Apply',
      create: 'Create provider',
      fetchDescription: 'Stock picker description.',
    }
    const tEn = (k) => (k in dict ? dict[k] : k)
    const mockOps = { discoverModels: async () => ({ kind: 'found', models: [] }), writeSettings: async () => ({}) }
    const mockSchema = { getPath: (o, p) => o[p[0]], setPath: (o, p, v) => ({ ...o, [p[0]]: v }) }
    const props = { operations: mockOps, schema: mockSchema, t: tEn }
    const el1 = renderOnce(props)
    const el2 = renderOnce(props)
    assert.equal(el1.type, OriginalModels)
    assert.equal(typeof el1.props.t, 'function')
    assert.notEqual(el1.props.t, tEn)
    assert.equal(el1.props.t('models'), 'Models')
    assert.equal(el1.props.t('fetchModels'), 'Fetch available models')
    assert.equal(el1.props.t('apply'), 'Apply')
    assert.ok(el1.props.t('fetchDescription').startsWith('Stock picker description. Update list applies fetched context window and max output to newly added rows'))
    assert.equal(el1.props.t, el2.props.t, 'wrapped t memoized when safeProps.t identity unchanged')
    assert.equal(el1.props.operations, el2.props.operations, 'wrapped operations memoized')
    assert.equal(el1.props.schema, el2.props.schema, 'wrapped schema memoized')

    const elOmitted = renderOnce({ operations: mockOps, schema: mockSchema })
    assert.equal('t' in elOmitted.props, false, 'omitted t stays omitted from props')
    const elUndef = renderOnce({ operations: mockOps, schema: mockSchema, t: undefined })
    assert.equal(elUndef.props.t, undefined, 'undefined t stays undefined (props spread as-is, no wrapper function injected)')
    const elRaw = renderOnce({ operations: mockOps, schema: mockSchema, t: 'raw-value' })
    assert.equal(elRaw.props.t, 'raw-value', 'non-function t passed through unchanged')
  } finally {
    c.runAllCleanups()
  }
})

test('cross-artifact identifier consistency: all live package, bundle, route, locale, and doc identifiers match dsh-know-your-models 1.1.0', () => {
  assert.equal(pkg.name, 'dsh-know-your-models')
  assert.equal(pkg.version, '1.1.0')
  assert.equal(pkg.repository, 'https://github.com/Sicaduj/dsh-know-your-models')
  assert.equal(pkg.homepage, 'https://github.com/Sicaduj/dsh-know-your-models#readme')
  assert.equal(pkg.bugs, 'https://github.com/Sicaduj/dsh-know-your-models/issues')
  assert.ok(pkg.description.startsWith('Know your models:'))
  assert.ok(!pkg.description.includes('<') && !pkg.description.includes(String.fromCharCode(96)) && !/https?:/.test(pkg.description))

  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.name, pkg.name)
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].name, pkg.name)
  assert.equal(lock.packages[''].version, pkg.version)
  assert.equal(lock.lockfileVersion, 3)
  assert.ok(!read('package-lock.json').includes('dsh-model-discovery-metadata'), 'lockfile has no old package name')

  assert.equal(PLUGIN_PACKAGE_NAME, pkg.name)
  assert.equal(PLUGIN_VERSION, pkg.version)
  assert.equal(ROUTE_PREFIX, '/dsh-know-your-models')
  assert.equal(hostBundle.name, pkg.name)
  assert.equal(DISCOVER_PATH, 'dsh-know-your-models/discover')
  assert.equal(ROUTE_PREFIX + '/discover', '/' + DISCOVER_PATH)
  assert.equal(ROUTE_PREFIX + '/health', '/dsh-know-your-models/health')

  const reg = loadClientFactory()
  assert.equal(reg.id, pkg.name)
  const stub = makeStubReact()
  const clientPlugin = cordisUnwrapExports(reg.factory(() => stub))
  assert.equal(clientPlugin.name, pkg.name)
  assert.ok(read('client.js').includes("id: 'dsh-know-your-models'"))

  assert.equal(PLUGIN_VERSION, '1.1.0')
  assert.equal(JSON.parse(read('locale/en.json')).meta.title, 'Know your models')
  assert.equal(JSON.parse(read('locale/zh.json')).meta.title, '认识你的模型')

  // Zero old identifiers in live source, scripts, manifest, patch, locales, security, READMEs, and built bundles.
  const liveCleanFiles = [
    'package.json', 'cordis.patch.yml', 'index.js', 'client.js', 'SECURITY.md', 'README.md', 'README.zh-CN.md',
    'locale/en.json', 'locale/zh.json', 'scripts/build.mjs',
  ]
  const srcFiles = []
  const collectSrc = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir + '/' + e.name
      if (e.isDirectory()) collectSrc(rel)
      else if (e.name.endsWith('.js')) srcFiles.push(rel)
    }
  }
  collectSrc('src')
  for (const rel of liveCleanFiles.concat(srcFiles)) {
    const txt = read(rel)
    assert.ok(!txt.includes('dsh-model-discovery'), 'old route/package prefix leaked in ' + rel)
    assert.ok(!txt.includes('model-discovery-metadata'), 'old row/package suffix leaked in ' + rel)
  }

  const enReadme = read('README.md')
  const zhReadme = read('README.zh-CN.md')
  for (const [label, doc] of [['README.md', enReadme], ['README.zh-CN.md', zhReadme]]) {
    assert.ok(doc.includes('github:Sicaduj/dsh-know-your-models'), label + ' uses new GitHub spec')
    assert.ok(doc.includes('/dsh-know-your-models/discover'), label + ' uses new discover route')
    assert.ok(doc.includes('dsh-know-your-models-1.1.0.tgz'), label + ' uses new tarball name')
    assert.ok(doc.includes('- id: know-your-models'), label + ' config override targets know-your-models row id')
  }

  const rn = read('RELEASE_NOTES.md')
  assert.ok(rn.startsWith('# dsh-know-your-models v1.1.0'))
  assert.ok(rn.includes('github:Sicaduj/dsh-know-your-models'))
  assert.ok(rn.includes('dsh-know-your-models-1.1.0.tgz'))
  assert.ok(rn.includes('- id: know-your-models'))
  assert.ok(!rn.includes('github:Sicaduj/dsh-model-discovery-metadata'), 'RELEASE_NOTES has no live install spec pointing to old repo')
  assert.ok(!rn.includes('https://github.com/Sicaduj/dsh-model-discovery-metadata'), 'RELEASE_NOTES has no live link to old repo URL')
  const rnLines = rn.split('\n')
  const sumStart = rnLines.findIndex(l => l.startsWith('## Rename summary'))
  const instStart = rnLines.findIndex(l => l.startsWith('## Installation'))
  const migStart = rnLines.findIndex(l => l.startsWith('## Migration from 1.0.0'))
  const quickStart = rnLines.findIndex(l => l.startsWith('## Quick start'))
  assert.ok(sumStart > 0 && instStart > sumStart && migStart > instStart && quickStart > migStart)
  for (let i = 0; i < rnLines.length; i++) {
    const l = rnLines[i]
    if (l.includes('dsh-model-discovery') || l.includes('model-discovery-metadata')) {
      const inIntro = i < sumStart && l.includes('formerly published as')
      const inRenameTable = i > sumStart && i < instStart
      const inMigration = i > migStart && i < quickStart
      assert.ok(inIntro || inRenameTable || inMigration, 'RELEASE_NOTES old name outside rename/migration context at line ' + (i + 1) + ': ' + l)
    }
  }
  assert.ok(!rn.includes('add ./dsh-model-discovery-metadata'), 'RELEASE_NOTES never installs old package path')
})
