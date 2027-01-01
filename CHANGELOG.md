# Changelog

All notable changes to `dsh-know-your-models` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2027-01-01

### Changed

- Renamed package and GitHub repository from `dsh-model-discovery-metadata` to `dsh-know-your-models`, bundle patch row id from `model-discovery-metadata` to `know-your-models` (with row package name `dsh-know-your-models`), Host route prefix from `/dsh-model-discovery` to `/dsh-know-your-models` (`POST /dsh-know-your-models/discover` and `GET /dsh-know-your-models/health`), and client `DISCOVER_PATH` to `dsh-know-your-models/discover`.
- Renamed plugin display title (`meta.title`) from "Model discovery metadata" / "模型发现元数据" to **"Know your models"** (English) and **"认识你的模型"** (Simplified Chinese), client `__ModuleLoader__.load` registration id and plugin `name` export to `dsh-know-your-models`, and internal wrapper tag to `__knowYourModels`; bumped `version` and `PLUGIN_VERSION` to `1.1.0` and updated `repository`/`homepage`/`bugs` URLs to `https://github.com/Sicaduj/dsh-know-your-models`.

### Docs

- Added concise GitHub About blurb: "Know your models: fetch context window, output limits, input types, and reasoning levels from a provider's GET /models into Settings > Models rows in DeepSeek Harness." Updated English and Chinese READMEs, release notes, and security policy to the new package name, row id, tarball name (`dsh-know-your-models-1.1.0.tgz`), and routes, and removed a duplicated bullet in `README.zh-CN.md`.

### Behavior

- Model discovery, catalog protocol inference, fallback bounds/timeouts, reasoning refiltering, localized picker description clarification, and new-row vs kept-row Update-list and CustomProviderCard Create adoption behavior are unchanged from 1.0.0.

## [1.0.0] - 2027-01-01

### Added

- Initial release: DSH bundle (`engines.dsh: "^0.4.1-alpha.1"`) with prebuilt Host ESM (`index.js`) and browser Client (`client.js`) bundles, zero runtime dependencies, and no build or install scripts.
- Host `POST /dsh-model-discovery/discover` endpoint (`auth: 'required'`, disposed via `ctx.effect`) performing live `GET /models` interrogation for OpenAI-compatible, Anthropic Messages, and Gemini protocols (plus OpenAI-style fallback for other protocols), using draft `baseURL`/`api`/`apiKey` or stored profile settings, headers, `credentials.resolve` credential refs, and `nativeAuth.env` fallback.
- Per-model extraction of context window, max output tokens, input modalities (`text`/`image` subset), and protocol-valid `reasoningEfforts` (including Gemini `levelsOnly` rules and explicit `false` for non-reasoning models), with omitted reasoning when undisclosed.
- Per-field offline catalog fallback (via `{ provider }`-only stock discovery) for undisclosed capacities/input types/name, and stock `llm.discoverModels` fallback on primary listing failure.
- Hardened bounds and secret hygiene: 4 MiB bounded body read (header and streamed byte checks with reader cancellation), 64 KiB POST cap (413), 20s default timeout (1000–120000 ms clamp), HTTP/HTTPS URL validation, URL userinfo stripping, API key redaction in error messages, and no API key/Authorization/request-body logging.
- Browser Client wrapping the existing `models` `settings.section` entry in place (preserving child slots, store, locale, and stock picker structure), with WeakMap-cached stable `operations` and `schema` wrappers, mount-probe passthrough tracking, initiation-ordered bounded snapshot cache (16 snapshots, 30-minute TTL), overlap and context-aware cross-card isolation, picker-open Modal gating (`isPickerOpen()`) for `setPath` Update-list adoption (new rows receive all four fields; already-listed kept rows update only `input` and `reasoningEfforts` and keep `contextWindow`/`maxTokens`/`name`), WYSIWYG Apply `writeSettings` passthrough for ProviderEditor `models` ops, `adoptedIds` tracking for CustomProviderCard Create-time fill of missing `reasoningEfforts`, and a localized `fetchDescription` clarification appended through a memoized `t` wrapper.
- Original 36×36 transparent SVG icon, English (`en`) and Simplified Chinese (`zh`) Plugin Manager metadata (`meta.title`/`meta.description` with README detail fallback), English and Chinese READMEs, MIT license, security policy, and an automated Node test suite.

### Fixed

- Resolve catalog route listing protocol from installed pi-ai catalog model `api` values when neither draft nor profile `api` is set, with OpenAI-family normalization, baseURL host hint fallback, and top-level `api` in discovery responses so Gemini client refiltering receives `snapshot.api`.
- Bound stock discovery fallback with `AbortSignal.timeout` as third argument to `llm.discoverModels` so hung endpoints cannot leave Fetch available models busy indefinitely (per-attempt `timeoutMs` budget).
- Distinguish `{ provider }`-only mount `useEffect` probes from user Fetch clicks via `navigator.userActivation.isActive` (with `seenInitProbes` fallback when unavailable), so remount probes stay offline and `{ provider }`-only button clicks interrogate the live Host listing.
- Sanitize stored-header `Headers` construction errors with static messages and redact stored header values from error paths.
- Make Update-list adoption deterministic and WYSIWYG: enrich listed rows in the editor draft only while the picker Modal is open (`isPickerOpen()`), preserve post-Update-list manual edits verbatim on **Apply**, and append a localized English/Chinese clarification to `fetchDescription` explaining that Update list applies context window/max output to newly added rows and updates input types/reasoning levels on all checked listed rows while existing row capacities stay as set.
- Preserve CustomProviderCard pre-Create manual row edits at first Create (RTV-007): `writeSettings` never rewrites `contextWindow`, `maxTokens`, `input`, or existing row `reasoningEfforts` and fills candidate `reasoningEfforts` only when a row has no own `reasoningEfforts` property, marking processed ids in `adoptedIds` so failed-Create retries never clobber manual tweaks (documenting the pre-Create reasoning ON-then-OFF key-absence nuance on the custom form).
- Prevent capacity display desync on already-listed kept rows during Update list: stock `useModelRows` keeps `editing` text on kept rows' capacity `<input>` elements, so overwriting kept `model.contextWindow`/`model.maxTokens` in draft could show `999` on screen while saving a refreshed value. Kept rows now keep their existing `contextWindow`, `maxTokens`, and `name` while updating `input` and `reasoningEfforts` from the listing; newly added rows (fresh empty `editing` map) receive all four fields.

[1.1.0]: https://github.com/Sicaduj/dsh-know-your-models/releases/tag/v1.1.0
[1.0.0]: https://github.com/Sicaduj/dsh-know-your-models/releases/tag/v1.0.0
