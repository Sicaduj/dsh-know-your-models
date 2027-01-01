# dsh-model-discovery-metadata

English | [简体中文](README.zh-CN.md)

A zero-runtime-dependency DeepSeek Harness (DSH) plugin that makes **Settings > Models > Fetch available models** read per-model **context window**, **output cap**, **accepted input types**, and **reasoning levels** from a provider's live `GET /models` reply and adopt them into the provider's model rows.

## Overview

Stock DSH model discovery (`llm-pi-ai`) either answers from its offline catalog or lists model ids/names and a few capacity fields. It ignores per-model input modality and reasoning-level fields in listing replies, and it never queries a catalog route's live `/models` endpoint for new metadata.

This plugin keeps the stock picker, stock stores, child slots, locale behavior, and settings schema validation intact, and changes only what happens during discovery and adoption:

1. **Live listing with metadata parsing.** A user-triggered fetch asks a Host endpoint registered by this plugin. The Host sends `GET /models` (or the protocol's equivalent listing path) using the form's draft `baseURL`, `api`, and `apiKey` when supplied, or stored profile settings, headers, and credentials otherwise. Even for catalog routes, the live listing is queried first.
2. **Per-field catalog fallback, then stock fallback.** Fields a model entry omits in the live listing are filled per id from the offline pi-ai catalog (except `reasoningEfforts`, which is never fabricated from the catalog). If the live listing fails, stock `llm.discoverModels` discovery runs as a fallback. If both fail, the plugin returns a clean, redacted refusal so the UI shows its normal error message.
3. **Adoption into editor rows without clobbering manual edits or desyncing capacities.** Confirming **Update list** writes all four disclosed fields (`contextWindow`, `maxTokens`, `input` from input modalities, and `reasoningEfforts` when disclosed) into **newly added** rows, and updates only `input` and `reasoningEfforts` on **already-listed kept** rows. Kept rows keep their existing `contextWindow`, `maxTokens`, and `name` unchanged (matching stock kept-capacity behavior so stock capacity `<input>` editing text and draft model values never diverge — a pre-typed `999` stays `999` on screen and on Apply). Manual edits made after **Update list** are preserved verbatim on **Apply**. On the custom model API **Create provider** form, Create preserves values already on each row and fills `reasoningEfforts` only when a row does not set it (see CustomProviderCard notes for the reasoning ON-then-OFF nuance).

## Requirements

- **DSH version:** `^0.4.1-alpha.1` (`engines.dsh`; prerelease-aware range per DSH rules — tested against DSH `0.4.1-alpha.1`).
- **Profile services / UI:** a profile with the web server (`webServer`), LLM service (`llm`), and Settings > Models UI (`@deepseek-ai/dsh-client-ui-settings-models`) — for example the standard `web` profile. The Host plugin injects `webServer` and `llm` dynamically and uses `settings` and `credentials` services when available. The Client bundle activates after `ui-settings` and `ui-settings-models`.
- **Node.js for development only:** `>=22.19.0` (`engines.node`). Installing a prebuilt checkout, package tarball, or GitHub repository does **not** run Node builds or npm install scripts.

## Installation

Built artifacts (`index.js` for Host, `client.js` for browser) are included at the package root. There are **zero runtime npm dependencies**, **no install/prepare/postinstall scripts**, and **no build step required at install time**.

### Option A: DSH Settings UI

1. Open **Settings > Plugins** (Chinese: **设置 > 插件**).
2. Click **Add plugin** (Chinese: **添加插件**), then **Install a third-party plugin** (Chinese: **安装第三方插件**) — it supports npm packages, Git repositories, and local directories.
3. Enter one of:
   - A local directory path containing this package (for example `Z:/path/to/dsh-model-discovery-metadata` on Windows or `/path/to/dsh-model-discovery-metadata` on POSIX).
   - The GitHub repository `github:Sicaduj/dsh-model-discovery-metadata` (or `https://github.com/Sicaduj/dsh-model-discovery-metadata`). Our package ships prebuilt `index.js` and `client.js` in the repository, declares zero `dependencies` and zero `peerDependencies`, and has no `prepare`, `preinstall`, `install`, or `postinstall` scripts in `package.json`, so building our package is never required. Git-source installs still follow the profile's pnpm build-script (`allowBuilds`) policy (DSH's plugin manager reports `pendingBuilds` and can offer **Allow these scripts and retry** or `approvedBuilds` when pnpm blocks scripts).

**Private GitHub repository note:** when installing from `github:Sicaduj/dsh-model-discovery-metadata` (or a git URL) of a **private** repository, the installing machine must have Git read credentials for that private repository (a working `git` credential helper, `gh` authentication usable by `git`, or SSH keys with a matching SSH git URL). Local directory installation (Settings > Plugins or `plugin_manager` `install_bundle` on a local directory) and installing a downloaded release tarball `.tgz` (`dsh plugin --profile <name> add ./dsh-model-discovery-metadata-1.0.0.tgz` — tarball specs are supported by DSH's installer and documented in `docs/user/develop/basic/publish.md`) need **no git credentials** for the repository.
4. Confirm installation. Plugin Manager applies the bundle layer and loads both halves (with HMR this takes effect live; if Plugin Manager reports `restart-required` or a restart notice for your profile, restart DSH as instructed).

### Option B: DSH CLI

`dsh plugin` forwards to pnpm in the target profile directory and adds bundles that declare `dsh.bundle` to `dsh.profile.bundles` automatically. Do not hand-edit the profile's `package.json`.

```sh
# Local checkout (prebuilt artifacts must be present — they are in this repo):
dsh plugin --profile web add ./dsh-model-discovery-metadata

# GitHub repository:
dsh plugin --profile web add github:Sicaduj/dsh-model-discovery-metadata

# Or a packed tarball (npm pack):
dsh plugin --profile web add ./dsh-model-discovery-metadata-1.0.0.tgz
```

Verify the composed configuration with `dsh --profile web --dump-config` (a `# == dsh-model-discovery-metadata` layer should appear, inserting plugin row id `model-discovery-metadata` with package name `dsh-model-discovery-metadata`).

## Usage

### Existing provider (ProviderEditor — catalog or hand-declared route)

1. Open **Settings > Models**.
2. Click **Edit** on a provider (or **Add** and choose a catalog provider).
3. Optionally adjust the draft **Base URL** or **API key** first — the draft values are used for this fetch. If Base URL is left blank on a catalog route, the stored profile baseURL or the adapter's `defaultBaseURL` is used on the Host.
4. Click **Fetch available models** (Chinese: **获取可用模型**). The plugin calls its Host route, which interrogates the live endpoint. The stock **Choose models** picker opens with the returned candidates (or shows the stock fetchEmpty message if the valid listing was empty).
5. Check or uncheck models as desired and click **Update list** (Chinese: **更新列表**).
   - **Newly added rows** (ids not in the draft's pre-update `models` array) receive all four disclosed fields from the fetch snapshot: `contextWindow`, `maxTokens`, `input` (input types), and `reasoningEfforts` (when disclosed).
   - **Already-listed kept rows** (ids already present in the draft before Update list) whose id is in the fetch snapshot update **only `input` (input types) and `reasoningEfforts` (when disclosed)** from the listing. Their `contextWindow`, `maxTokens`, and `name` are left unchanged, so on-screen capacity input text and saved model values always match (a pre-typed `999` stays `999` and saves as `999`).
   - Rows not present in the fetch snapshot, rows with an empty id, and DeepSeek-shaped rows are left untouched. Rows you do not check in the picker follow stock picker selection.
   - Everything lands in the editor draft only and is saved when you click **Apply**. Manual row edits you make AFTER Update list (with the picker closed) are never overwritten by this plugin on later saves.
6. Inspect the populated fields on each row: context window and max output inputs (filled from the listing on new rows; unchanged on kept rows), input-type checkboxes (`text` / `image`), and the reasoning switch (ON with selectable level rows when reasoning levels were disclosed).
7. Click **Apply** (Chinese: **保存**) to save. Nothing is written to settings before **Apply**. Closing or cancelling the card discards draft changes.

### Adding a custom model API (CustomProviderCard)

1. Open **Settings > Models** and click **Add model provider** (Chinese: **添加模型提供商**).
2. Choose the **Custom model API** mode (custom name/protocol/URL form; the alternative mode is **Third-party model provider**).
3. Fill **Provider ID**, **API protocol**, **Base URL**, and optional API key.
4. Click **Fetch available models**, pick models, and click **Update list**.
   - Stock `adopt()` immediately fills `contextWindow`, `maxTokens`, and `input` on added rows. The plugin's live candidates also enrich `inheritedCatalog` input defaults on the card.
   - Stock `adopt()` already placed `contextWindow`, `maxTokens`, and `input` on the rows during Update list. On **Create provider** (Chinese: **创建提供商**), our wrapped `writeSettings` does **not** rewrite those fields: it fills protocol-valid `reasoningEfforts` from the matching listing candidate **only** when a row has no own `reasoningEfforts` property. Values you set on a row — edited `contextWindow`/`maxTokens` (including cleared fields), unchecked input types, custom reasoning level wires, reasoning switched ON even when the candidate had `reasoningEfforts: false`, or an explicit `reasoningEfforts: false` — are preserved verbatim. After creation, reopen **Edit** to view saved rows.
   - **Small pre-Create nuance on this form only:** stock create-form state stores reasoning OFF by deleting the `reasoningEfforts` key. Toggling reasoning ON and then back OFF on an adopted row before first Create leaves the key absent, so Create fills the candidate's disclosed `reasoningEfforts` (avoid by toggling after Create, or by editing a level value instead of switching off). On existing-provider **Edit** cards, reasoning switched OFF after Update list is 100% preserved on **Apply** because Edit uses picker-open `setPath` plus WYSIWYG `writeSettings`.
5. Click **Create provider**. If Create fails (for example, a credential or network conflict) and you tweak model rows manually before retrying Create, the retry is **not** re-overwritten by the earlier candidate snapshot.

### Behavior boundaries (stock UI preserved)

- The picker dialog structure and controls are completely stock: same search box, checkbox defaults, Select all / Deselect all, keep-one-checked guard, Cancel, and **Update list** button, with no custom DOM, no CSS, and no extra columns inside the modal. Metadata values land on the model rows when you click **Update list**.
- The only text change inside the picker is an appended clarification on the stock description paragraph: the plugin wraps ModelsSection's translation function `t` (memoized via `useMemo`) and touches only the `fetchDescription` key, leaving every other key and argument list untouched. That appended sentence (in English and Chinese, chosen dynamically per call by `t('fetchModels') === '获取可用模型'`, with English fallback for all other locales and button labels read live from `t('fetchAdopt')`, `t('apply')`, and `t('create')`) explains that **Update list** applies the fetched context window and max output to **newly added rows** and updates **input types and reasoning levels** on **all checked listed rows** in the draft while existing row capacities stay as set, and that rows can be reviewed or edited before **Apply** (existing provider) or **Create provider** (custom model API) saves them.
- `settings.models.provider-card` and `settings.models.footer` child slots keep their original registration, authorization, and rendering because the existing `settings.section` entry object is mutated in place (only `entry.component` is wrapped), never replaced.
- Locale switching, store refresh, model add/remove/reset buttons, schema validation, and `pathOps` minimal path writes remain stock.

## How it works

### Host half (`index.js`)

- `apply(ctx, config)` calls `ctx.inject(['webServer', 'llm'], scoped => ...)` dynamically (no static `inject` gate, so optional `settings`/`credentials` absence never disables the whole plugin).
- While the fiber is active, it captures and binds `service.discoverModels`, `listConfigurableProviders`, `settingsService.describe`, and `credentialsService.resolve` plus `webServer`. The HTTP handler closes over only those bound functions and plain config values — never `ctx.llm` or other service proxies — because HTTP callbacks execute outside the registration fiber.
- Route registration runs inside `ctx.effect` with `webServer.register({ kind: 'prefix', path: '/dsh-model-discovery', auth: 'required', handler })` (on the captured `webServer` reference) and disposes via the effect cleanup, so unload/HMR removes the prefix cleanly before re-registration.

### Browser half (`client.js`)

- Registers `window.__ModuleLoader__.load({ id: 'dsh-model-discovery-metadata', factory(require) { ... } })` and returns CommonJS exports `{ name, inject: ['slots'], apply }`, matching Cordis client loader `unwrapExports` and `registry.use` contracts.
- Finds the winning `settings.section` entry whose `options.id === 'models'` via `ctx.slots.entriesOfSlot('settings.section')` (falling back to `ctx.slots.entries`) and replaces `entry.component` in place with a wrapper component. The wrapper is tagged with `__modelDiscoveryMetadata` and `__originalComponent`.
- The wrapper calls `useSyncExternalStore` on a per-apply version source and memoizes wrapped `operations` and `schema` with `useMemo`, backed by `WeakMap` caches keyed by the original objects. Identical input objects therefore always map to the exact same wrapper objects — preventing infinite effect re-runs in `ModelListEditor` and preserving mount-probe tracking state across remounts.
- Reconciliation is driven by an immediate `ensureWrapped()`, `ctx.slots.inject('settings.section', ...)`, and `ctx.slots.subscribe('settings.section', ensureWrapped)` inside `ctx.effect`. `markDirty` on the slot record and version-source notifications trigger re-render only when the wrapped component actually changes. On effect cleanup, subscriptions and slot injections are disposed, `entry.component` is restored to the original component only for entries still pointing to our wrapper, and a re-render is triggered.

## Listing URLs, authentication headers, and credentials

### Listing URL conventions (mirrors llm-pi-ai stock conventions)

Let `base` be the effective baseURL trimmed and with trailing slashes removed.

| Protocol (`api`) | Listing URL |
|---|---|
| `google-generative-ai` | `${base}/models?pageSize=1000` |
| `anthropic-messages` | `${root}/v1/models?limit=1000` where `root = base.endsWith('/v1') ? base.slice(0, -3) : base` |
| `openai-completions`, `openai-responses`, or any other protocol | `${base}/models` (custom path prefixes such as `/compatible-mode/v1` are preserved) |

### Effective request fields

- **Effective baseURL:** non-empty trimmed `request.baseURL` → profile `baseURL` → matched directory entry `defaultBaseURL`. Must parse as `http:` or `https:` with a non-empty hostname.
- **Effective listing protocol (`api`):** non-empty `request.api` → non-empty `profile.api` → shared catalog protocol inferred from installed pi-ai catalog model `.api` values when `request.provider` is a catalog route with catalog models (all catalog models sharing one protocol → that protocol; OpenAI-family mix of `openai-completions`/`openai-responses` → `openai-completions`), obtained via lazy `import('@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts')` kept external in esbuild and loaded inside `try/catch` (cached once per plugin instance; falls back to installation-anchored module lookup from `profileContext.installAnchor` for linked plugin realpaths) → hostname hint only when catalog protocol is unavailable (`api.anthropic.com` → `anthropic-messages`, `generativelanguage.googleapis.com` → `google-generative-ai`) → `"openai-completions"`. Host success bodies include top-level `api` set to this effective protocol (both `source: "listing"` and `source: "fallback"`), and the browser wrapper stores `data.api` into the adoption snapshot (falling back to `request.api` then `"openai-completions"` if absent) so client `reasoningEfforts` filtering applies Gemini `levelsOnly` rules on Gemini catalog routes even when `request.api` was omitted.
- **Stored profile lookup:** uses `settings.describe()` descriptors (`ns` and effective `value`) and `llm.listConfigurableProviders()` directory entries matched by `request.provider` (preferring `entry.settingsNs === request.settingsNs` when multiple entries share the route). Resolves `profile` via `entry.settingsPath` inside the descriptor with `d.ns === entry.settingsNs` (empty `settingsPath` means `descriptor.value` itself is the profile), with fallback to the descriptor with `d.ns === request.settingsNs`.

### Credential and header order

1. Start from stored `profile.headers` (plain string-to-string entries only). Set `accept: application/json` and `user-agent` (config `userAgent`).
2. Draft `request.apiKey` if non-empty after trim (wins over everything and does not touch stored credential resolution). Otherwise, if `profile.apiKeyEnv` is set, resolve it via Host `credentials.resolve(ref)` and use its `.value`. Only when `profile.apiKeyEnv` is **undefined** are environment variables from directory entry `nativeAuth.env` checked (first non-empty `process.env` value wins).
3. If `profile.apiKeyEnv` is named but the credential is missing or unresolvable, the plugin **does not** fall back to unrelated environment variables; it goes to the stock fallback discovery path (which resolves the same reference and produces its native diagnostic).
4. Apply protocol auth headers on top of stored headers:
   - `google-generative-ai`: `x-goog-api-key: <key>` when a key is available.
   - `anthropic-messages`: `anthropic-version: 2023-06-01`, plus `x-api-key: <key>` when a key is available.
   - Other protocols: `authorization: Bearer <key>` when a key is available (overriding a stored Authorization header); when no key is available, any stored `authorization` header from `profile.headers` is preserved.

All API keys are trimmed and validated as printable non-space ASCII (`0x21`–`0x7E`) before header construction.

## Accepted listing JSON shapes

| Shape | Root key | Model id rule |
|---|---|---|
| OpenAI / Anthropic array | `data: [...]` | Non-empty `entry.id` (entries without a valid id are skipped; missing id never falls back to `name`) |
| Generic `models` array | `models: [...]` | Non-Gemini: non-empty `entry.id`. Gemini: `entry.name` with leading `models/` stripped (fallback `entry.id`). |
| `models` object map | `models: { "<id>": {...} }` | The map **key** is the model id (fallback `entry.id` if key empty; on Gemini key, then stripped `entry.name`, then `entry.id`). Only non-array object values are read. |

- Each entry must be a non-array plain object. Entries are **deduplicated by id preserving first-in-endpoint order**.
- Display name before merge: non-Gemini reads `name` → `display_name` → `displayName`; Gemini reads `displayName` → `display_name` (so a `models/...` resource string is never shown as the display name).
- For `api === 'google-generative-ai'`, entries whose `supportedGenerationMethods` is an array that lacks `'generateContent'` (including `[]`) are skipped. Entries with no `supportedGenerationMethods` array are kept.
- A valid empty listing such as `{ "data": [] }` or `{ "models": [] }` is a **successful listing** and returns `{ "ok": true, "source": "listing", "models": [] }`; stock `ModelListEditor` then shows its standard fetchEmpty notice instead of opening the picker.
- Any JSON body that is not an object with a `data` array, a `models` array, or a `models` object map (for example `{}`, `[]`, `null`, or `{ "error": "..." }` with HTTP 200) is rejected as an unrecognized listing and triggers stock fallback.

## Supported field paths (exact table from implementation constants)

The tables below list every candidate path read by `src/shared/listing.js` in priority order. "First wins" means the first candidate path producing a valid value stops the search for that field.

### Context window → candidate `contextWindow`

Only positive integers (`typeof v === 'number' && Number.isInteger(v) && v > 0`) are accepted; zero, negatives, floats, numeric strings, booleans, `NaN`, and `Infinity` are rejected.

| Path | Rule |
|---|---|
| `contextWindow` | Positive integer (first match wins) |
| `context_window` | Positive integer (first match wins) |
| `context_length` | Positive integer (first match wins) |
| `contextLength` | Positive integer (first match wins) |
| `context_size` | Positive integer (first match wins) |
| `max_input_tokens` | Positive integer (first match wins) |
| `maxInputTokens` | Positive integer (first match wins) |
| `limit.context` | Positive integer (first match wins) |
| `limits.contextWindow` | Positive integer (first match wins) |
| `limits.context_window` | Positive integer (first match wins) |
| `limits.context` | Positive integer (first match wins) |
| `inputTokenLimit` | Positive integer (first match wins) |
| `architecture.context_length` | Positive integer (first match wins) |

### Output cap / max tokens → candidate `maxTokens`

| Path | Rule |
|---|---|
| `maxOutputTokens` | Positive integer (first match wins) |
| `max_output_tokens` | Positive integer (first match wins) |
| `maxTokens` | Positive integer (first match wins) |
| `max_tokens` | Positive integer (first match wins) |
| `max_completion_tokens` | Positive integer (first match wins) |
| `limit.output` | Positive integer (first match wins) |
| `limits.max_output_tokens` | Positive integer (first match wins) |
| `limits.max_tokens` | Positive integer (first match wins) |
| `limits.output` | Positive integer (first match wins) |
| `top_provider.max_completion_tokens` | Positive integer (first match wins) |
| `outputTokenLimit` | Positive integer (first match wins) |
| `output_limit` | Positive integer (first match wins) |

### Accepted input types → candidate `inputModalities` → row `input`

1. **Array paths (in this exact priority order):** the first array that yields at least one recognized token wins.

| Priority | Array path (must hold an array) |
|---|---|
| 1 | `input_modalities` |
| 2 | `inputModalities` |
| 3 | `input_types` |
| 4 | `inputTypes` |
| 5 | `accepted_input_types` |
| 6 | `acceptedInputTypes` |
| 7 | `architecture.input_modalities` |
| 8 | `modalities.input` |
| 9 | `modalities` |
| 10 | `capabilities.input_modalities` |
| 11 | `capabilities.input` |
| 12 | `capabilities.modalities` |
| 13 | `inputs` |

   Recognized string tokens (trimmed, case-insensitive):
   - Image tokens: `image`, `images`, `vision`, `image_input`, `image-input`.
   - Text tokens: `text`, `txt`.
   - Ignored tokens: everything else (`audio`, `video`, `pdf`, `file`, etc.).
   - Result mapping: if an image token is present → `["text", "image"]`; otherwise (text tokens present) → `["text"]`. `"text"` is always included and ordered first.
   - **Documented fall-through choice:** if an array is present but contains **no recognized tokens** (for example `["audio"]` or `[]`), the extractor **continues searching** subsequent array paths and then boolean flags rather than guessing text-only from an audio-only array.

2. **Positive vision flags and feature tags (only if no array matched):**
   - `=== true` flags: `supports_vision`, `supportsVision`, `vision`, `is_vision`, `vision_capable`, `supports_images`, `multimodal`, `capabilities.vision`, `capabilities.supports_vision`, `capabilities.image_input`
   - Or `features` array containing (case-insensitive trimmed string match) `vision`, `image`, or `image_input` → `["text", "image"]`.

3. **Explicit negative vision flags (only if positive flags did not match):**
   - `=== false` flags: `supports_vision`, `supportsVision`, `vision`, `multimodal`, `capabilities.vision` → `["text"]`.

4. **Scalar modality string field:**
   - Paths: `modality`, `modality_type`, `modalityType`
   - Value (trimmed, lowercased) `vision` or `multimodal` → `["text", "image"]`; `text` → `["text"]`.

5. Otherwise `inputModalities` is omitted from the candidate, and the offline catalog's `inputModalities` for the same id (if valid and non-empty) supplies it during Host merge.

### Reasoning levels → candidate `reasoningEfforts` (and informational `reasoningLevels`)

Reasoning is extracted by **fixed precedence** — once a rule produces an answer (including `false`), later rules are not consulted:

1. **Explicit level arrays (first path holding an Array wins — including an empty array `[]` which yields `reasoningEfforts: false`):**

| Priority | Array path (must hold an array) |
|---|---|
| 1 | `reasoning_efforts` |
| 2 | `reasoning_levels` |
| 3 | `reasoningLevels` |
| 4 | `supported_reasoning_efforts` |
| 5 | `supportedReasoningEfforts` |
| 6 | `thinking_levels` |
| 7 | `thinkingLevels` |
| 8 | `thinking_efforts` |
| 9 | `thinkingEfforts` |
| 10 | `supported_thinking_levels` |
| 11 | `reasoning.efforts` |
| 12 | `reasoning.levels` |
| 13 | `reasoning.supported_levels` |
| 14 | `reasoning.supported_efforts` |
| 15 | `thinking.levels` |
| 16 | `thinking.efforts` |
| 17 | `capabilities.reasoning_levels` |
| 18 | `capabilities.thinking_levels` |
| 19 | `capabilities.reasoning_efforts` |
| 20 | `capabilities.reasoning.levels` |
| 21 | `capabilities.reasoning.efforts` |

   Non-array values at these paths (for example a string `"high"` or `null`) are **not** treated as empty arrays; extraction continues to later paths and later steps.

2. **Map or boolean false fields (checked in order `entry.reasoningEfforts`, then `entry.reasoning_efforts`):**
   - Value `=== false` → `false` (explicit non-reasoning).
   - Plain non-array object → treated as a level→wire map.

3. **Explicit negative boolean flags (`=== false`):**
   - Paths: `reasoning`, `supports_reasoning`, `supportsReasoning`, `is_reasoning`, `thinking`, `supports_thinking`, `supportsThinking`, `capabilities.reasoning`, `capabilities.thinking`
   - Any match → `reasoningEfforts: false`.

4. **Positive indicators:**
   - `=== true` flags at these paths: `reasoning`, `thinking`, `supports_reasoning`, `supportsReasoning`, `is_reasoning`, `supports_thinking`, `supportsThinking`, `capabilities.reasoning`, `capabilities.thinking`, `capabilities.supports_reasoning`
   - `entry.reasoning` is a plain non-array object with `enabled !== false` and `supported !== false` (and without a level array, which step 1 would already have consumed).
   - `supported_parameters` array containing (case-insensitive trimmed token match) `reasoning`, `reasoning_effort`, or `include_reasoning`.
   - `features` array containing (case-insensitive trimmed token match) `reasoning` or `thinking`.
   - Any positive indicator builds efforts from `defaultReasoningLevels` (default `low`, `medium`, `high`) filtered and ordered by the protocol rules.

5. **Undisclosed:** `reasoningEfforts` is **omitted entirely** from the candidate (`"reasoningEfforts" in candidate` is the client's disclosure test). Undisclosed reasoning is **not** copied from the offline catalog either — omitting the field lets pi-ai inherit installed catalog reasoning (`resolveModelReasoning`).

When `reasoningEfforts` is an object map, the candidate also carries informational `reasoningLevels` (its keys in canonical escalation order). `reasoningLevels` is not written onto model rows.

#### Level token normalization

Level names in disclosed lists are trimmed and lowercased:

- `off` / `disabled` → key `off` (default wire `null`)
- `none` → key `off` with preferred wire `"none"`
- `minimal` / `min` → `minimal`; `low` → `low`; `medium` / `med` → `medium`; `high` → `high`
- `xhigh` / `x-high` / `x_high` / `extra-high` / `extrahigh` → `xhigh`
- `max` / `maximum` → `max`
- Unrecognized tokens are ignored.

Output keys are deduplicated (first occurrence wins, including first wire spelling) and ordered by `THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"]`.

#### Protocol validation rules (`llm-pi-ai` schema + pi-ai `resolveModelReasoning` + Gemini `levelsOnly`)

- **Non-Gemini protocols:**
  - Non-`off` levels must map to a non-empty string wire value; `off` may map to `null` or a non-empty string (such as `"none"`). At least one non-`off` key is required — otherwise the result is `false` (never an invalid `{ off: ... }`-only object or `{}`).
  - For `levels` kind: each normalized token maps to its preferred wire (`null` for `off`, `"none"` for `none`, level name for thinking levels).
  - For `map` kind: valid non-empty string wire values (and `null` for `off`) are **preserved** as given; missing or invalid wire values default to the level key (`null` for `off`); keys outside `THINKING_LEVELS` (after alias normalization) are dropped.
  - During client adoption into rows, an existing candidate map is re-filtered for the target protocol (`refilterReasoningEfforts`): invalid wire values and non-`THINKING_LEVELS` keys are dropped, and a result with no non-`off` key becomes `false`.
- **`google-generative-ai` (Gemini) `levelsOnly` rules:**
  - Allowed keys are **only** `GEMINI_LEVELS = ["minimal", "low", "medium", "high", "xhigh"]` — **no `off`**.
  - Every value is the level key itself (`value === key`, never `null` or a custom wire string). Explicit `false` (non-reasoning) is still allowed and preserved.
  - Positive boolean with no level list uses `defaultReasoningLevels` filtered to `GEMINI_LEVELS` (falling back to `low/medium/high` if that filter empties).
  - A non-empty level list that yields no Gemini keys after filtering falls back to the filtered `defaultReasoningLevels` only when the list disclosed a non-`off` thinking token (e.g. `max`); otherwise it returns `false`. An explicit empty level list `[]` returns `false`.
  - For `map` kind on Gemini, only `GEMINI_LEVELS` keys are kept as `key: key` (returning `false` if none remain).
- **Default levels when reasoning support is positive but levels are not listed:** `["low", "medium", "high"]`, overridable via Host config `defaultReasoningLevels` (validated, normalized, deduplicated, and protocol-filtered through the same builder).

## Per-field merge precedence and fallback behavior

1. **Candidates come from the live listing** (never expanded with catalog-only ids that the endpoint did not advertise). Deduplicated endpoint order is preserved.
2. Per candidate id, against the offline catalog entry of the same id:
   - `inputModalities`: **live listing explicit input types win** → else offline catalog `inputModalities` (normalized to `["text"]` or `["text", "image"]`) → else omitted.
   - `contextWindow` / `maxTokens`: live listing positive integer wins → else catalog positive integer → else omitted.
   - `name`: listing name → catalog name → model id.
   - `reasoningEfforts`: **only** when the live listing disclosed reasoning. Never fabricated from catalog or defaults when the listing is silent.
3. **Offline catalog source:** obtained by calling bound `llm.discoverModels(settingsNs, { provider })` with **only** `provider` defined. Stock `llm-pi-ai` discovery answers that shape from its installed catalog offline and throws missing-baseURL without network I/O for unknown routes; the call is wrapped in `try/catch`.
4. **Stock fallback on primary failure:** on network error, timeout, non-2xx response (401/403 appends check-API-key hint), response over the byte cap, invalid JSON, unrecognized listing shape, invalid credential header characters, or missing named stored credential, the Host calls bound stock `llm.discoverModels(settingsNs, stockRequest, signal)` (passing an explicit third-argument `AbortSignal.timeout(timeoutMs)`) with the draft request fields and returns `{ ok: true, source: "fallback", api: effectiveApi, models: [...] }` on success (passing through stock fields cleanly: `id`, `name?`, `contextWindow?`, `maxTokens?`, `inputModalities?`, and `reasoningEfforts`/`reasoningLevels` only if already present on stock items).
5. **Both fail:** returns HTTP 200 `{ "ok": false, "error": "<sanitized message>" }`. The browser wrapper maps that to `{ kind: "refused", message }`, and stock `ModelListEditor` renders the message in its normal error area without throwing unhandled promise rejections.

## Client adoption state machine, manual-edit protection, and snapshot matching

### Interception points

- `wrappedSchema.setPath(obj, path, value)` (ProviderEditor): only intercepts when BOTH hold: (a) `path` is exactly `['models']` with array `value` and a matching non-expired user-fetch snapshot is found, AND (b) `isPickerOpen()` returns true (the model picker Modal is currently mounted/open). When either fails (picker closed, Cancel, non-models path, or no matching snapshot), it calls `originalSchema.setPath(obj, path, value)` directly and returns its result unchanged, with no per-row marker or Set bookkeeping.
  - `isPickerOpen` is injectable on adoption state / options and defaults to `defaultIsPickerOpen()`: a safe, try/catch-wrapped `document.querySelector` check for `div[role="dialog"][class*="fetchDialog"]` (stock `ModelListEditor` renders `<Modal className={styles['fetchDialog']} ...>` which mounts a `div[role="dialog"]` portal only while open and returns null when closed — verified in stock `Modal.tsx`). Never touches `document` at module top-level; returns false in Node/SSR.
  - Why this is deterministic and StrictMode-safe: `adoptPicked` in stock calls `onChange` and `closePicker()` in one batched event. React runs `setDraft(current => schema.setPath(current, ['models'], next))` during render before commit removes the Modal, so `isPickerOpen()` is true in BOTH StrictMode double invocations. After commit the Modal unmounts; every later manual row edit sees `isPickerOpen() === false` and is never touched.
  - While the Modal is open, the overlay/focus trap prevents background row edits; Cancel/Escape/backdrop only close the picker and never call `onChange`. The only picker action calling `onChange` is **Update list** (`adoptPicked`).
  - Enrichment is a pure function of `(value, snapshot, obj, priorRows)` where `priorRows` is the pre-update `obj.models` array (`priorIds` = set of non-empty string `p.id` from plain-object entries of `priorRows`; `computeSetPathRows` defaults `priorRows` to `[]` for direct callers). For each non-DeepSeek row in `value` whose id is in `snapshot.byId`: if `priorIds.has(r.id)` (**kept** row) only `input` (normalized via `toDshModalities` when candidate `inputModalities` is a non-empty valid array) and `reasoningEfforts` (re-filtered via shared `refilterReasoningEfforts` for non-empty `obj.api` else `snapshot.api` else `openai-completions`, written only when `false` or a non-empty plain object) are updated; otherwise (**newly added** row, `!priorIds.has(r.id)`) full `enrichRowFromCandidate` sets positive-int `contextWindow`, positive-int `maxTokens`, normalized `input`, and refiltered `reasoningEfforts` (when disclosed). `contextWindow`, `maxTokens`, and `name` are never written on kept rows. Rows not in the snapshot and rows with `inputModalities`, `systemPromptUpdate`, or `toolUpdate` keys are returned unchanged. No Set state is mutated.

### Update-list adoption policy (new vs kept rows) and what-you-see-is-what-saves

- **Why kept capacities are not overwritten (capacity display consistency):** stock `ModelListEditor` renders each capacity `<input>` value as `rowState.rows[index]?.editing.get(field) ?? capacitySpelling(...)`. The per-row `editing` text `Map` in stock `useModelRows` is **not** cleared on kept rows during Update list (`forget` runs only for removed row indices, and `ModelListEditor` has no onBlur `edit(undefined)` like `DeepSeekModelsEditor`). Overwriting `model.contextWindow`/`model.maxTokens` on kept rows in the draft would leave previously typed text (e.g. `999`) on screen while **Apply** saved a different number (e.g. `131072`). Keeping kept `contextWindow`/`maxTokens` unchanged guarantees screen and saved values are always identical. Newly added rows (`addedRows` at indices `>= keptRows.length`) get fresh `RowState` from `createRow` with an **empty** `editing` map, so their listed capacities display accurately. Input checkboxes and reasoning switch/levels have no `editing` text cache and display listing updates immediately on kept rows (verified in GUI).
- Stock `ModelListEditor` already leaves kept rows' capacities untouched in `adoptPicked`. This policy aligns with that stock kept-capacity rule and additionally refreshes `input` and `reasoningEfforts` from the listing on kept listed rows so already-configured providers gain input types and reasoning levels. It writes ONLY to the editor draft; nothing is saved until you click **Apply**.
- Workflow tip: after **Update list**, adjust any row field you like (context/output capacity, input checkboxes, reasoning switch or level wires) BEFORE clicking **Apply** (or click **Cancel** to discard the whole draft). To set a specific capacity on a kept row, type it into that row's capacity input — your typed value is what saves. Manual edits made after Update list on an existing-provider Edit card are never overwritten by this plugin on Apply.
- `wrappedOperations.writeSettings(ns, ops, expectedRevision)`: **never** modifies `models` array set-ops (`op.value` an array with path ending in `models`). Those are the exact draft rows shown on screen from `ProviderEditor.applyOnce`, so **Apply** writes exactly what you see (including reasoning turned off after Update list — reasoning is never re-added on save).
- `writeSettings` touches ONLY the whole-profile create op from `CustomProviderCard` (`op.op === 'set'`, plain-object `op.value` with array `op.value.models`, and `ns === 'llm-pi-ai'` or `op.path` includes `providers`; never `llm-deepseek`, DeepSeek-keyed rows, or DeepSeek profile markers). Stock `adopt()` has already written `contextWindow`, `maxTokens`, and `input` into the card rows during **Update list**, so Create **never** writes `contextWindow`, `maxTokens`, `input`, or `name` (cleared fields stay absent, manual edits stay as edited). For each row whose `id` is in `snapshot.byId`: if `snapshot.adoptedIds.has(r.id)` it returns `r` unchanged; otherwise it adds `r.id` to `snapshot.adoptedIds` and fills `reasoningEfforts` **only** when `'reasoningEfforts' in candidate` AND `!Object.prototype.hasOwnProperty.call(r, 'reasoningEfforts')`, using `refilterReasoningEfforts(candidate.reasoningEfforts, targetApi)` (targetApi is non-empty `profile.api` else `snapshot.api` else `openai-completions`) and setting it when the result is `false` or a non-empty plain object (omitting when `undefined`). Any own `reasoningEfforts` on the row (custom wire map or explicit `false`) is preserved verbatim. Because processed ids are recorded in `adoptedIds` on the first Create attempt, a retry after failed Create never touches previously processed rows (manual tweaks or reasoning deletions on retry are preserved verbatim).
- Residual edge on pre-first-Create custom card only: stock create-form state represents reasoning OFF by deleting the `reasoningEfforts` key. If you toggle reasoning ON and then back OFF on a candidate row before first Create, the row has no own `reasoningEfforts` key, so Create treats it as unset and fills the candidate's disclosed `reasoningEfforts` (workaround: toggle after Create, or edit a level value instead of switching off). On existing-provider **Edit** cards, turning reasoning OFF after Update list deletes the key and **Apply** never re-adds it — 100% preserved.
- Clones the `op` and profile objects (and `models` array) ONLY when rows actually changed; returns the original `ops` array reference when nothing changed. No per-row marker or WeakMap row state is used for adoption tracking.

### Mount init probe vs user fetch detection

`ModelListEditor` runs a mount `useEffect` calling `operations.discoverModels(probe.settingsNs, { provider: catalogProvider })` (only `provider` defined) to load inherited catalog input defaults, whereas clicking **Fetch available models** calls `operations.discoverModels` synchronously inside the click event before any `await` (verified in stock `ModelListEditor.tsx` `fetchModels`). When `request` has `provider` defined and **no defined** `baseURL`, `api`, or `apiKey` (even `''` counts as defined for `baseURL`/`api`/`apiKey`):

- When `navigator.userActivation` with a boolean `isActive` is available (Chromium/Helium): the call is a **mount init probe** when `navigator.userActivation.isActive === false` (mount effects run outside user event dispatch) and a **user fetch** when `isActive === true` (Fetch button clicks run inside user activation). Its key `settingsNs + "\u0000" + request.provider` is recorded in `seenInitProbes` in both cases.
- When `navigator.userActivation` (or boolean `isActive`) is unavailable: fallback classification uses `probeKey` (`String(settingsNs)` + a NUL character + `String(request && request.provider)`, i.e. the `settingsNs + provider` pair key) in this wrapped-operations cache entry's `seen` set: the first unseen `probeKey` is treated as a mount init probe and subsequent calls with the same `probeKey` are treated as user fetches (`seen` updated in both cases).

Mount init probes are forwarded directly to `originalOperations.discoverModels(settingsNs, request)` (offline catalog, no extra `GET /models` network, stock loading/`inheritedCatalog` behavior, **no** adoption snapshot) — including on close-and-reopen remounts in browsers with `userActivation`. User fetches call our Host route and cache an adoption snapshot on success with non-empty candidates. `CustomProviderCard` never sends a `{ provider }`-only probe (`catalogProvider` is undefined) and its Fetch clicks carry user activation, so all of its calls are user fetches. Note that browser transient user activation persists briefly after a click; if a mount effect flushes inside that window, a `{ provider }`-only call could be treated as a user fetch (in stock `ModelListEditor` the mount `.then` callback only updates `inheritedCatalog` and failure text and never opens the picker modal).

### Snapshot structure, bounds, and initiation ordering

Each user-fetch snapshot stores only:
`{ settingsNs, api (Host response api, else request.api, else 'openai-completions'), baseURL (request.baseURL, if any), provider (request.provider, if any), byId: Map<id, candidate>, seq, createdAt, adoptedIds: Set }`.

- **`apiKey` is never stored in snapshots or candidates.** Candidates themselves are re-built from an explicit allowlist of fields (`id`, `name`, `contextWindow`, `maxTokens`, `inputModalities`, `reasoningEfforts`, `reasoningLevels`).
- **`seq` and `createdAt` are assigned synchronously at call initiation before awaiting Host.** A slow earlier fetch resolving after a newer fetch therefore never gets a newer `seq`.
- **Retention bounds:** at most **16** snapshots (the highest initiation `seq` values are kept, sorted by `seq`), and snapshots older than **30 minutes** are pruned (and skipped during selection).

### Snapshot selection rule (overlap, context compatibility, and scoring)

This rule prevents Card A's fetch from polluting Card B (for example, hidden mounted add panels or multiple provider cards) while still supporting adoption of many new models alongside pre-existing custom rows.

Given target rows and context (`ns` and `path` for `writeSettings`; draft `profile` and `priorRows` for `setPath`), a snapshot is eligible only if **all** hard gates pass:

1. **Non-empty target and enrichable rows:** target row list is non-empty and has at least one plain-object, non-DeepSeek row with a non-empty string `id`.
2. **DeepSeek exclusions:** never `llm-deepseek` namespace, never DeepSeek-keyed rows, never profiles with DeepSeek-specific top-level markers (`thinking`, `reasoningEffort`, `streamIdleTimeoutMs`, `maxRequestFilesBytes`, `imageOffloadByteQuantum`, `fileUploadConcurrency`).
3. **Namespace compatibility:**
   - Equal `ctxNs` and `snapshot.settingsNs` → compatible.
   - If both are known and differ: two non-`'llm-pi-ai'` namespaces never mix; `'llm-pi-ai'` vs a different non-DeepSeek namespace is allowed only with corroborating context (path includes `'providers'`, matching provider, matching baseURL, snapshot provider equals `ctxNs`, or pi-ai profile markers present).
4. **Provider path conflict:** if `snapshot.provider` and the provider segment after the last `'providers'` in `op.path` are both present and differ → rejected.
5. **BaseURL conflict:** compare baseURLs trimmed with trailing slashes stripped. If both context profile `baseURL` and `snapshot.baseURL` are present and differ → rejected.
6. **Meaningful overlap gate:**
   - Let `overlap` be the count of distinct eligible target row ids present in `snapshot.byId`. Require `overlap >= 1`.
   - In `setPath` mode, also compute newly introduced row ids (target row ids not present among `priorRows` ids). Let `n` be the number of distinct newly introduced ids and `k` how many of those `n` ids are in `snapshot.byId`. When `n > 0`, require:
     `k >= max(1, floor(0.5 * n))`
     (for a single new id `n = 1`, `k >= 1`; for `n = 4` new ids, at least `2` must come from the snapshot). This guarantees Card A's Update-list of newly fetched candidates cannot match a Card B snapshot that lacks those new rows.

Among eligible snapshots, highest score wins:

`score = (providerMatch ? 100000 : 0) + (baseURLMatch ? 20000 : 0) + (nsMatch ? 5000 : 0) + overlapNew * 200 + overlap * 10`

where `overlapNew` in non-`priorRows` (`writeSettings`) mode equals `overlap`. Ties break by **highest initiation `seq`** (never completion order).

If no snapshot is eligible, `setPath` and `writeSettings` pass the caller's original values through unchanged.

## Privacy, security, and bounds

- **Route authentication:** registered with `auth: 'required'` on `webServer`. DSH authenticates the browser session (cookie) before invoking the handler, for local and LAN users alike (the plugin deliberately does **not** restrict to loopback addresses).
- **Credentials stay on Host:** stored `apiKeyEnv` credentials are resolved on the Host via `credentials.resolve(ref)`. Draft `apiKey` typed into the form travels from the browser to the same-origin Host route over the authenticated DSH HTTP connection, exactly like stock discovery credentials, and is never written to settings or disk by the plugin. The Host never stores draft keys.
- **Secret hygiene:**
  - API keys and Authorization headers are **never logged** anywhere by this plugin, and request bodies are never logged.
  - Keys must match `[\x21-\x7E]+` after trimming; illegal characters produce a clean diagnostic without echoing the key (or naming only the credential reference `ref` for stored credentials).
  - Outgoing error strings strip URL userinfo (`scheme://user:pass@...` → `scheme://...`), replace every occurrence of known key strings of length `>= 4` (raw, trimmed, and URL-encoded forms) with `***` (longest first), collapse control characters, and cap length at 2000 characters.
  - Snapshots never contain `apiKey`.
- **Response bounds (GET /models):**
  - Byte cap `maxResponseBytes` (default **4194304** = 4 MiB): `Content-Length` checked first (body cancelled immediately on oversize), then accumulated streamed bytes via `response.body.getReader()` (reader cancelled in `finally` on overflow or completion, so under-declared or chunked bodies cannot exceed the cap). Non-2xx responses are refused with the status in the message; 401/403 include `; check the API key`.
  - Timeout `timeoutMs` via `AbortSignal.timeout` (default 20000 ms, clamped 1000–120000 ms) applies **per attempt** to BOTH the live `GET /models` request **and separately** to the stock fallback discovery call (which receives an explicit `AbortSignal.timeout` as the third argument to `llm.discoverModels`). When primary times out and stock fallback also times out, total discovery settles within roughly `2 * timeoutMs` plus overhead (~40 s default; ~2–3 s with `timeoutMs: 1000`) rather than leaving Fetch stuck on its busy label indefinitely. Non-network offline catalog metadata lookup passes only `{ provider }` and is never network I/O.
  - Effective/draft baseURL must be `http:` or `https:` with a valid hostname; `file:`, `ftp:`, `data:`, `javascript:`, and invalid hosts are refused with `{ ok: false, error }` before any fetch.
- **Inbound POST bounds:** request body cap **64 KiB (65536 bytes)** on `/dsh-model-discovery/discover` → HTTP **413** `{ ok: false, error }` (both declared `Content-Length` and streamed/chunked bodies). Invalid JSON or non-object JSON body → HTTP **400**. Wrong method on `/discover` or `/health` → **405**. Any other subpath → **404**.
- **Response headers:** every handler response is JSON (`Content-Type: application/json; charset=utf-8`) with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

## HTTP endpoints

| Method | Path | Response |
|---|---|---|
| POST | `/dsh-model-discovery/discover` | Body: flat `{ settingsNs?, provider?, baseURL?, api?, apiKey? }` (or nested `{ settingsNs, request: { provider?, baseURL?, api?, apiKey? } }`). Returns `200 { ok: true, source: 'listing' \| 'fallback', api: "<protocol>", models: [...] }` or `200 { ok: false, error }` on discovery refusal. |
| GET | `/dsh-model-discovery/health` | `200 { ok: true, plugin: 'dsh-model-discovery-metadata', version: '1.0.0' }` |

## Optional Host configuration

Configure on the plugin row with id `model-discovery-metadata` (inserted by the bundle's `cordis.patch.yml`). Plain defaults are applied in `apply`; no schemastery runtime dependency is used.

| Key | Type | Default | Behavior |
|---|---|---|---|
| `timeoutMs` | number | `20000` | Per-attempt timeout (ms) via `AbortSignal.timeout` for BOTH live listing and stock fallback discovery (separate budget per attempt); non-finite/non-number falls back to 20000, finite numbers floored and clamped to **1000–120000**. |
| `defaultReasoningLevels` | string[] | `["low", "medium", "high"]` | Default thinking levels used when reasoning support is positively flagged without an explicit level list. Normalized (aliases accepted), deduplicated, ordered, and filtered through the same protocol builder (Gemini filter for `google-generative-ai`). Invalid/empty override falls back to `["low", "medium", "high"]`. |
| `maxResponseBytes` | integer | `4194304` | Maximum accepted GET listing response size in bytes (positive integers accepted; otherwise default 4 MiB). |
| `userAgent` | string | `"deepseek-harness/0.4.1-alpha.1"` | `User-Agent` header sent on the provider GET listing request (must be printable ASCII without control characters). |

Example override in a profile's `cordis.patch.yml`:

```yaml
- id: model-discovery-metadata
  config:
    timeoutMs: 30000
    defaultReasoningLevels: [low, medium, high]
    maxResponseBytes: 4194304
    userAgent: deepseek-harness/0.4.1-alpha.1
```

**Note on patch semantics:** DSH's loader replaces a matched row's entire `config` object (it does not deep-merge patch layers). This plugin's `apply` fills defaults for any omitted keys itself, so partial overrides above still behave predictably — but restating the full set of keys you care about is recommended so future defaults never surprise you.

## Disabling and uninstalling

- **Disable temporarily:** toggle the bundle/row off in **Settings > Plugins** (or `plugin_manager` `set_plugin`/`set_bundle` by an operator).
  - Host effect cleanup disposes the `/dsh-model-discovery` route so it can never conflict on re-enable.
  - Client effect cleanup unsubscribes slot listeners, disposes its slot injections, restores the original `ModelsSection` component on wrapped entries still pointing to our wrapper, and triggers re-render.
  - **Saved model fields are never deleted.** Disabling the plugin stops the enhancement; model rows already saved to provider profiles remain valid pi-ai configuration (contextWindow, maxTokens, input, reasoningEfforts).
- **Uninstall:** click **Uninstall** in **Settings > Plugins**, or run `dsh plugin --profile web remove dsh-model-discovery-metadata`.

## Development

```sh
npm install
npm run build     # bundles src/host/index.js -> index.js (ESM, node) and src/client/index.js -> client.js (CJS wrapped in __ModuleLoader__.load)
npm run check     # node --check index.js && node --check client.js
npm test          # pretest builds, then node --test runs test/*.test.js (all tests bind 127.0.0.1 port 0 and close cleanly)
npm pack --dry-run # verifies published file list (locale JSONs, docs, built bundles, icon, patch, LICENSE)
```

Source layout:

- `src/shared/` — pure browser-safe ESM helpers (`base.js`, `reasoning.js`, `listing.js`, `redact.js`) shared by Host and Client bundles.
- `src/host/` — Host config, live listing + catalog/stock fallback orchestration, HTTP routing, Cordis `apply` and service capture.
- `src/client/` — adoption state machine and snapshot matching (`adopt.js`), Host fetch + mount probe classifier (`discovery.js`), WeakMap-cached runtime (`runtime.js`), localized picker-description wrapper (`translate.js`), and slot-entry wrapper (`index.js`).
- `scripts/build.mjs` — esbuild (pinned devDependency `0.28.2`) producing prebuilt root `index.js` (ESM bundle with all plugin code inlined; it statically imports only `node:path` and otherwise dynamically imports only Node `node:` builtins plus the lazy external DSH-shipped `@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts` catalog module — zero external npm package imports) and `client.js` (browser bundle requiring only `react` from DSH's module table).
- `test/` — unit, local HTTP integration, state machine, built-bundle VM smoke, and packaging tests.

## Compatibility statement

- Declares `engines.dsh: "^0.4.1-alpha.1"`. Per DSH prerelease SemVer rules this accepts `0.4.1-alpha.1`, later `0.4.1` prereleases, `0.4.1` stable, and `0.4.x` releases, but not `0.5.0` or `0.3.x`.
- Developed and verified against DSH checkout version `0.4.1-alpha.1` (`llm` `LlmRuntime.discoverModels`, `llm-pi-ai` discovery/config/catalog, `ui-settings-models` `ModelListEditor`/`ProviderEditor`/`CustomProviderCard`, `ui-settings` schema operations, and `ui-slots`/`ui-renderer` internals).
- Never touches `llm-deepseek` model rows or profiles (guards `llm-deepseek` namespace, `inputModalities`/`systemPromptUpdate`/`toolUpdate` row keys, and DeepSeek profile markers, and never writes `reasoningEfforts` to DeepSeek profiles).

## Limitations

- DSH model rows and pi-ai `MODALITIES` only define **`text` and `image`**. Other modalities (audio, video, PDF, files) are not representable in DSH model rows and are ignored.
- Providers that disclose only a boolean reasoning capability cannot describe custom wire mappings or exact level sets in their listing; they receive the default levels (`low`, `medium`, `high` unless overridden). Review level rows after Update list if a provider's effort spelling differs from level names — edit the wire values in the row before saving, or provide explicit `reasoningEfforts` maps in listing replies.
- Candidate picker rows are stock (ids, display names in tooltips, checkboxes; only the stock description paragraph receives the appended localized clarification sentence). On Update list, already-listed kept rows keep their existing `contextWindow`/`maxTokens` (because stock capacity `<input>` editing text is not cleared for kept rows, refreshing draft capacities on kept rows would desync display from saved values); only input types and reasoning levels update from the listing on kept rows. Type a capacity manually on a kept row before **Apply** if you want to change it.
- On the custom provider creation card, `contextWindow`, `maxTokens`, and `input` come from stock `adopt()` on Update list, and our wrapped `writeSettings` fills missing `reasoningEfforts` on **Create provider** (visible in **Edit** after creation). Create never overwrites capacities, input, or any own `reasoningEfforts` already on a row, with one documented key-absence edge: toggling reasoning ON then back OFF before first Create deletes `reasoningEfforts` from the row, so Create fills the candidate's `reasoningEfforts` (avoid by toggling after Create or editing a level value). On existing-provider Edit cards, post-Update-list reasoning OFF is 100% preserved on Apply.
- Mount probes and Fetch clicks on catalog routes without a draft `baseURL` send the same `{ provider }`-only argument shape; in browsers with `navigator.userActivation`, they are separated by transient user activation (`isActive` false for mount effects, true for button clicks), including close-and-reopen remounts. When `userActivation` is unavailable, first-seen-per-`settingsNs + provider` tracking is used: on a remount with the same cached `operations` object, a `{ provider }`-only mount effect call is treated as a user fetch against the Host route (in stock `ModelListEditor` that mount callback only updates `inheritedCatalog` and failure text and does **not** open the picker modal; stock fallback still returns offline catalog models for known catalog routes on failure).
