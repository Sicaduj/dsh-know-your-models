# dsh-model-discovery-metadata v1.0.0

First public release of **dsh-model-discovery-metadata**, a zero-runtime-dependency DeepSeek Harness (DSH) plugin that makes **Settings > Models > Fetch available models** adopt per-model context windows, output caps, accepted input types, and reasoning levels from a provider's live `GET /models` response.

## Highlights

- **Reads what providers actually advertise.** Parses `contextWindow`, `maxTokens`, accepted input types, and reasoning levels from each entry of `GET /models`, instead of stopping at model ids/names or returning offline catalog rows alone — including for catalog routes with a custom or default `baseURL`.
- **Adopts into model rows cleanly.** Confirming **Update list** fills context window, max output, input types, and `reasoningEfforts` (when disclosed) on **newly added** rows, and updates input types and `reasoningEfforts` on **already-listed kept** rows while leaving kept rows' `contextWindow`, `maxTokens`, and `name` unchanged (kept-capacity rule keeps stock capacity `<input>` display and saved values identical). Custom display names on rows are preserved.
- **Never tramples manual edits.** On existing-provider Edit cards, manual changes made after Update list (unchecking `image`, changing context size, turning reasoning off, or editing wire values) survive later draft updates and **Apply** verbatim. On the custom provider Create form, Create keeps values already on a row (`contextWindow`, `maxTokens`, `input`, and any own `reasoningEfforts` map/`false`) and fills candidate `reasoningEfforts` only when the row lacks that key; Create retries after a failed Create never clobber previous rows. (Pre-Create reasoning ON-then-OFF key-absence nuance is documented under Limitations.)
- **Protocol-valid reasoning for pi-ai and Gemini.** Emits only `THINKING_LEVELS` keys with valid wire values (`null` only for `off`, at least one non-`off` key), `false` for explicitly non-reasoning models, and Gemini `levelsOnly` maps (`minimal`/`low`/`medium`/`high`/`xhigh` with value equal to key and no `off`). When reasoning is undisclosed, omits `reasoningEfforts` so pi-ai keeps its catalog reasoning inheritance.
- **Graceful fallbacks and strict security defaults.** Per-field offline catalog fallback for undisclosed metadata; stock `llm.discoverModels` fallback if live listing fails; DSH session-authenticated Host route (`auth: 'required'`); Host-side credential resolution; 4 MiB upstream body cap, 64 KiB POST cap, timeouts, URL scheme checks, URL userinfo stripping, and API key redaction.
- **Prebuilt and self-contained.** Root `index.js` (Host ESM) and `client.js` (browser classic script via `window.__ModuleLoader__.load`) are shipped ready to run. No `prepare`/`install`/`postinstall` scripts, no build step needed at install time, and zero runtime npm dependencies.

- **Catalog-aware listing protocol and bounded stock fallback.** Catalog routes without draft/profile `api` infer listing protocol from pi-ai catalog model `api` values via lazy `import('@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts')` (external, with installation-anchored fallback) and return effective `api` to the client so Gemini `levelsOnly` reasoning filtering applies even when request `api` is omitted. Stock fallback `llm.discoverModels` receives a third-argument `AbortSignal.timeout` (`timeoutMs` **per attempt** for both primary and fallback, default 20000 ms clamped 1000–120000) so a hung endpoint cannot leave Fetch stuck forever.
- **Deterministic Update-list adoption (WYSIWYG draft and save).** Metadata adoption into `setPath` runs ONLY while the model picker Modal is open (`isPickerOpen()`, i.e. Update-list confirmation) and distinguishes kept rows (ids in pre-update `priorRows`) from newly added rows: **newly added rows** receive all four disclosed fields (`contextWindow`, `maxTokens`, `input`, `reasoningEfforts`), while **kept listed rows** update **only `input` and `reasoningEfforts`** and keep `contextWindow`/`maxTokens`/`name` verbatim. Keeping kept capacities unchanged aligns with stock kept-capacity behavior and prevents stock `useModelRows` capacity `<input>` `editing`-text cache from showing an old typed value (e.g. `999`) on screen while saving a new draft value; `input` and `reasoningEfforts` have no `editing` cache and display immediately. `writeSettings` **never** rewrites ProviderEditor `models` ops on **Apply**, so post-Update-list manual edits (including reasoning switched off or capacities typed on any row) are saved **exactly as shown on screen**. Custom-provider `writeSettings` on Create never rewrites row `contextWindow`/`maxTokens`/`input` (already placed by stock `adopt()`); it fills protocol-valid `reasoningEfforts` only on rows lacking an own `reasoningEfforts` property and records processed ids in `adoptedIds` so failed-Create retries never clobber manual tweaks.
- **Localized picker description clarification (F-06).** The section Wrapper memoizes a wrapped `t` (`wrapModelsTranslate`) that modifies only `fetchDescription` (all other keys and `...rest` arguments pass through untouched, non-function `t` is left untouched and omitted from props if undefined) and appends a localized sentence explaining that **Update list** applies fetched context window and max output to newly added rows and updates input types and reasoning levels on all checked listed rows in the draft (existing row capacities stay as set), saving only on **Apply** or **Create provider**. Language is chosen dynamically per call via `t('fetchModels') === '获取可用模型'` (English and Chinese supported, English fallback for other locales; labels resolved via `t('fetchAdopt')`, `t('apply')`, `t('create')`), and all four Wrapper hooks stay unconditional before any early return. Picker modal structure, DOM, and CSS remain 100% stock.


## Comparison with stock DSH behavior

| Capability on Settings > Models | Stock `llm-pi-ai` discovery | With this plugin |
|---|---|---|
| Catalog route Fetch | Returns offline installed catalog without calling live endpoint | Interrogates live `GET /models` first; fills per-field gaps from offline catalog |
| Input types from listing (`input_modalities`, `architecture.input_modalities`, vision flags, etc.) | Not read from listing | Read, normalized to `['text']` or `['text', 'image']`, adopted into row `input` |
| Reasoning levels from listing (`reasoning_levels`, `reasoningEfforts` map, flags, `supported_parameters`, etc.) | Not read; catalog reasoning inherited implicitly | Built into protocol-valid `reasoningEfforts` maps (or `false`); undisclosed reasoning still omitted so catalog inheritance stays intact |
| Kept existing rows on Update list | Kept with their existing `contextWindow`/`maxTokens` (`editing` capacity text cache kept) | Kept rows matching the fetch snapshot update `input` and `reasoningEfforts` only; `contextWindow`/`maxTokens`/`name` stay unchanged so screen and saved values never diverge |
| Newly added rows on Update list | Stock `adopt()` fills `contextWindow`/`maxTokens`/`input` on `addedRows` (fresh empty `editing` map) | Added rows receive all four disclosed fields: `contextWindow`, `maxTokens`, `input`, and `reasoningEfforts` |
| Custom provider Create profile | Writes rows produced by stock `adopt()` only | Stock `adopt()` sets `contextWindow`/`maxTokens`/`input` on Update list; wrapped `writeSettings` fills missing `reasoningEfforts` on Create (leaving all row values verbatim) and `adoptedIds` protects retries |
| Model picker UI, child slots, locale, DeepSeek editor | Stock | Unchanged (DeepSeek adapter models explicitly protected) |

## Installation

Requires DSH `^0.4.1-alpha.1` on a profile with `webServer`, `llm`, and the Models settings UI (such as the standard `web` profile).

### From the DSH Web UI

1. Open **Settings > Plugins** (**设置 > 插件**).
2. Click **Add plugin** (**添加插件**) → **Install a third-party plugin** (**安装第三方插件**).
3. Enter the local directory path of this package or `github:Sicaduj/dsh-model-discovery-metadata`, and confirm.

### From the CLI

```sh
# Local prebuilt directory
dsh plugin --profile web add ./dsh-model-discovery-metadata

# Directly from GitHub (prebuilt bundles committed; no build of this package needed — subject to pnpm policy and git auth below)
dsh plugin --profile web add github:Sicaduj/dsh-model-discovery-metadata

# From the packed release tarball attached below
dsh plugin --profile web add ./dsh-model-discovery-metadata-1.0.0.tgz
```

### Git credentials and build-script policy

- Our package ships prebuilt `index.js` and `client.js`, declares zero `dependencies` and zero `peerDependencies`, and has no `prepare`/`preinstall`/`install`/`postinstall` scripts, so no build of this package is needed. Local directory installs link the prebuilt package without building our code. Git-source installs follow the profile's pnpm build-script (`allowBuilds`) policy (Plugin Manager surfaces `pendingBuilds` and **Allow these scripts and retry** when pnpm blocks scripts).
- Installing from a **private** GitHub repository (`github:Sicaduj/dsh-model-discovery-metadata` or a git URL) requires Git read credentials for that repository on the machine running the install (git credential helper / `gh` login usable by git, or SSH keys with an SSH git URL). Installing from a local directory or from a downloaded release `.tgz` archive (`dsh plugin --profile web add ./dsh-model-discovery-metadata-1.0.0.tgz`) needs no git credentials for the repo.


## Quick start

- **Existing provider:** **Settings > Models** → **Edit** → **Fetch available models** → choose models → **Update list** → inspect populated row fields (expand a row if collapsed; new rows get listed capacities, kept rows keep current capacities and gain listed input types/reasoning levels) → adjust any row before saving → **Apply**.
- **Custom model API:** **Settings > Models** → **Add model provider** → **Custom model API** → fill route, protocol, and **Base URL** → **Fetch available models** → **Update list** → **Create provider**. On this card, stock `adopt()` places `contextWindow`, `maxTokens`, and `input` on rows at Update list; on Create our `writeSettings` fills missing `reasoningEfforts` only (values already on rows are preserved verbatim, and `reasoningEfforts` is visible when you reopen **Edit**).

## Configuration

Optional Host settings on plugin row id `model-discovery-metadata` (defaults are filled in by the plugin even if a patch override replaces `config` wholesale):

| Key | Default | Meaning |
|---|---|---|
| `timeoutMs` | `20000` | Upstream listing request timeout in ms (clamped 1000–120000). |
| `defaultReasoningLevels` | `["low", "medium", "high"]` | Levels used when a model is flagged as reasoning-capable without listing levels; validated and protocol-filtered. |
| `maxResponseBytes` | `4194304` | Maximum listing response byte count (4 MiB default). |
| `userAgent` | `"deepseek-harness/0.4.1-alpha.1"` | `User-Agent` header sent on the provider listing request. |

Example profile `cordis.patch.yml` override:

```yaml
- id: model-discovery-metadata
  config:
    timeoutMs: 30000
    defaultReasoningLevels: [low, medium, high]
    maxResponseBytes: 4194304
    userAgent: deepseek-harness/0.4.1-alpha.1
```

## Compatibility

- `engines.dsh`: `^0.4.1-alpha.1` (accepts `0.4.1-alpha.1` and compatible `0.4.x` releases per DSH prerelease SemVer matching).
- Built and tested against DSH checkout `0.4.1-alpha.1`.
- Zero `dependencies` and zero `peerDependencies`; `esbuild` (`0.28.2`) and `react` (`^19.3.1`) are `devDependencies` only, used for building and local smoke tests. In the browser, `react` comes from DSH's module table.
- See `README.md` (and `README.zh-CN.md`) for exact supported JSON field paths, merge precedence, snapshot selection rules, and HTTP endpoint contracts.

## Verification summary

Automated checks included in this repository (run locally on Node on Windows against DSH `0.4.1-alpha.1` reference sources):

- `npm run build` and `npm run check` (`node --check` on both prebuilt bundles; syntax valid; Host ESM bundle inlines all plugin code and imports only `node:` builtins plus the lazy external DSH-shipped `@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts` module — zero external npm package imports; client bundle requires only `react` from the module table).
- `npm test` (`node --test` suites) covering:
  - pure field, reasoning (including Gemini rules and random property sweeps), and secret-redaction unit tests;
  - local real `node:http` mock-provider integration tests on `127.0.0.1` ephemeral ports: auth headers, stored/draft/native-auth credential precedence, Anthropic/Gemini URL rules, catalog fallback merge, stock fallback on errors/timeouts/oversize bodies, both-fail secret redaction, 4 MiB body enforcement (header, chunked stream, and lying `Content-Length`), invalid URL schemes, 405/404/413/400 routing, health endpoint, `auth: 'required'` registration, Cordis `ctx.effect` cleanup, and post-activation proxy safety;
  - adoption state machine tests: new-row all-four enrichment vs kept-row input/reasoning-only enrichment (capacity display consistency regression: pre-typed 999 stays 999 on Apply), manual-edit preservation across `setPath` and `writeSettings`, StrictMode double-invoke equality, Gemini refiltering, mount-probe classification, cross-card isolation, initiation-ordered out-of-order resolution, TTL/16-snapshot pruning, and WeakMap identity caching;
  - built-artifact VM smoke tests of `client.js` (factory exports, `apply`, mount wrapping, cleanup restore, no `_core` fallback) and `index.js` exports, plus manifest, `cordis.patch.yml`, icon SVG, locale, docs-consistency, and no-CI checks.
- `npm pack --dry-run` inspection confirming only intended runtime bundles, locale JSON files, icon, patch, license, and documentation files are packed (no `node_modules`, no tests or build sources required at runtime).

Live profile installation into a real DSH profile, GUI end-to-end verification, and independent security review are performed as separate release/integration steps and are not claimed by unit tests alone.

## Limitations

- Mount probes `{ provider }`-only pass through offline stock discovery when `navigator.userActivation.isActive` is `false` (including card remounts); Fetch clicks have `isActive` `true` and run live discovery. When `userActivation` is unavailable, first-seen-per-`settingsNs + provider` tracking is the fallback.
- Only `text` and `image` input modalities exist in DSH `ModelModality` and pi-ai `MODALITIES`; audio/video/PDF/file types are ignored.
- Boolean-only reasoning disclosures default to `low`/`medium`/`high` (configurable) rather than inferring a provider-specific custom mapping.
- The model picker modal structure, rows, and controls are stock; only a localized clarification sentence is appended to its stock description text. On Update list, already-listed kept rows keep their existing `contextWindow`/`maxTokens` (only input types and reasoning levels refresh from listing on kept rows) so stock capacity `<input>` text and saved values stay identical; type a kept row's capacity manually before Apply if you want to change it.
- Pre-first-Create nuance on the custom provider form only: stock create-form state stores reasoning OFF by deleting the `reasoningEfforts` key. Toggling reasoning ON and back OFF on an adopted row before first Create leaves the key absent, so Create fills the candidate's disclosed `reasoningEfforts` (toggle after Create, or edit a level value instead, to avoid). On existing-provider Edit cards, post-Update-list reasoning OFF is 100% preserved on **Apply**.
- Changes are written to settings only when the user confirms **Apply** (existing provider cards) or **Create provider** (custom model API card). Turning the plugin off stops the enhancement without deleting saved model fields.

## Changelog

Full changelog: [`CHANGELOG.md`](https://github.com/Sicaduj/dsh-model-discovery-metadata/blob/main/CHANGELOG.md).
