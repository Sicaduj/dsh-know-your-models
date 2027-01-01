# dsh-know-your-models v1.1.0

**Know your models** (`dsh-know-your-models`) is the renamed 1.1.0 release of the DeepSeek Harness (DSH) plugin formerly published as `dsh-model-discovery-metadata` (v1.0.0). This release renames the package, bundle row id, routes, and display title so the name reflects what the plugin shows you about each model. Model discovery and adoption behavior are unchanged from the hardened v1.0.0 baseline.

- Plugin display title: **Know your models** (English) / **认识你的模型** (简体中文).
- Concise GitHub About blurb: *Know your models: fetch context window, output limits, input types, and reasoning levels from a provider's GET /models into Settings > Models rows in DeepSeek Harness.*
- Zero runtime `dependencies` and zero `peerDependencies`; prebuilt `index.js` and `client.js` are committed and packed ready to run.

## Highlights (behavior unchanged from 1.0.0)

- **Reads what providers actually advertise.** Interrogates the live `GET /models` endpoint and parses per-model context window, max output tokens, accepted input types, and reasoning levels (with per-field offline catalog fallback and stock `llm.discoverModels` fallback when live listing fails).
- **Catalog-aware protocol inference and bounded stock fallback.** Catalog routes infer listing protocol (`openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai`) from installed pi-ai catalog model `api` values (returning effective `api` to the client for Gemini `levelsOnly` reasoning refiltering). Stock fallback receives `AbortSignal.timeout` as third argument so hung endpoints settle within `timeoutMs` per attempt (default 20000 ms, clamped 1000–120000).
- **Exact WYSIWYG adoption on Update list (picker-open Modal gated).** Adoption runs in `schema.setPath` only while the stock picker Modal is open and a matching user-fetch snapshot exists. **Newly added rows** receive all four disclosed fields (`contextWindow`, `maxTokens`, `input`, `reasoningEfforts`); **already-listed kept rows** update **only `input` and `reasoningEfforts`** and keep `contextWindow`/`maxTokens`/`name` unchanged. Keeping kept capacities unchanged avoids desyncing stock `useModelRows` capacity `<input>` `editing` text from draft values (a pre-typed `999` stays `999` on screen and on **Apply**).
- **Manual edits survive Apply; Create never clobbers row values.** `writeSettings` never rewrites ProviderEditor `models` array ops, so manual edits made after Update list (including reasoning switched off or capacities typed by hand) save exactly as shown on screen. On CustomProviderCard first **Create provider**, row values are preserved verbatim and missing `reasoningEfforts` is filled once from candidate data (guarded by `adoptedIds` so failed-Create retries never clobber tweaks).
- **Localized picker description hint.** Wraps `t` (`fetchDescription` only, memoized with all four Wrapper hooks unconditional) to append an English or Chinese clarification that Update list writes context/max output to newly added rows, updates input types and reasoning levels on all checked listed rows (existing capacities stay as set), and saves only on **Apply** or **Create provider**. Stock picker DOM, controls, and CSS are untouched.
- **Strict security and secret hygiene.** Host route prefix `/dsh-know-your-models` registered with `auth: 'required'` and disposed via `ctx.effect`; Host-side `credentials.resolve` handling; 4 MiB upstream listing cap (`maxResponseBytes`); 64 KiB POST cap (HTTP 413); URL scheme checks and userinfo stripping; printable header token validation; API key and stored-header value redaction in all error paths.

## Rename summary (what changed from 1.0.0)

| Identifier | Old value (1.0.0) | New value (1.1.0) |
|---|---|---|
| npm package name & GitHub repository | `dsh-model-discovery-metadata` (`Sicaduj/dsh-model-discovery-metadata`) | `dsh-know-your-models` (`Sicaduj/dsh-know-your-models`) |
| `cordis.patch.yml` insert row | `id: model-discovery-metadata`, `name: dsh-model-discovery-metadata` | `id: know-your-models`, `name: dsh-know-your-models` |
| Host route prefix | `/dsh-model-discovery` (`/dsh-model-discovery/discover`, `/dsh-model-discovery/health`) | `/dsh-know-your-models` (`/dsh-know-your-models/discover`, `/dsh-know-your-models/health`) |
| Browser `DISCOVER_PATH` | `dsh-model-discovery/discover` | `dsh-know-your-models/discover` |
| Client module loader `id` and `name` export | `dsh-model-discovery-metadata` | `dsh-know-your-models` |
| Plugin display title (`meta.title`) | `Model discovery metadata` / `模型发现元数据` | `Know your models` / `认识你的模型` |
| Release tarball filename | `dsh-model-discovery-metadata-1.0.0.tgz` | `dsh-know-your-models-1.1.0.tgz` |

## Installation

Requires DSH `^0.4.1-alpha.1` on a profile with `webServer`, `llm`, and the Models settings UI (such as the standard `web` profile).

### From the DSH Web UI

1. Open **Settings > Plugins** (**设置 > 插件**).
2. Click **Add plugin** (**添加插件**) → **Install a third-party plugin** (**安装第三方插件**).
3. Enter a local directory path of this package (for example `./dsh-know-your-models`) or `github:Sicaduj/dsh-know-your-models`, and confirm.

### From the CLI

```sh
# Local prebuilt directory
dsh plugin --profile web add ./dsh-know-your-models

# Directly from GitHub (prebuilt bundles committed; no build of this package needed — subject to pnpm policy and git auth below)
dsh plugin --profile web add github:Sicaduj/dsh-know-your-models

# From the packed release tarball attached to this release
dsh plugin --profile web add ./dsh-know-your-models-1.1.0.tgz
```

Verify with `dsh --profile web --dump-config` that the composed configuration contains the plugin row `id: know-your-models` with `name: dsh-know-your-models`.

### Git credentials and build-script policy

- This package ships prebuilt `index.js` and `client.js` and has no `prepare`/`preinstall`/`install`/`postinstall` scripts, so installing never needs to build this plugin's code. Local directory installs link the prebuilt package directly. Git-source installs follow the profile's pnpm build-script (`allowBuilds`) policy (Plugin Manager reports `pendingBuilds` and can offer **Allow these scripts and retry** / `approvedBuilds` when pnpm blocks scripts).
- Because `Sicaduj/dsh-know-your-models` is currently a **private** GitHub repository, installing from `github:Sicaduj/dsh-know-your-models` (or a git URL) requires Git read credentials for that repository on the installing machine (git credential helper, `gh` login usable by git, or SSH keys with an SSH git URL). Installing from a local directory or from the downloaded release tarball `./dsh-know-your-models-1.1.0.tgz` needs no git credentials.

## Migration from 1.0.0

If you installed 1.0.0 under the former package name `dsh-model-discovery-metadata` (row id `model-discovery-metadata`), remove or replace the old bundle when moving to 1.1.0 so two copies do not wrap **Settings > Models** at the same time:

1. **Remove the old 1.0.0 bundle** from your profile before or alongside installing the new one:
   - Via CLI: `dsh plugin --profile web remove dsh-model-discovery-metadata`
   - Or in **Settings > Plugins**: uninstall the old `dsh-model-discovery-metadata` plugin entry (or use `plugin_manager` `remove_bundle` on the old bundle entry).
2. **Install `dsh-know-your-models` v1.1.0** using one of the new installation specs above (local directory, `github:Sicaduj/dsh-know-your-models`, or `dsh-know-your-models-1.1.0.tgz`).
3. **Update any custom `cordis.patch.yml` overrides** that targeted the old row id: change `- id: model-discovery-metadata` to `- id: know-your-models` (row package name is `dsh-know-your-models`).

**Do not run both versions simultaneously.** The old `dsh-model-discovery-metadata` bundle registers `/dsh-model-discovery` and wraps the same `models` settings section entry as `dsh-know-your-models`. Running both is unnecessary and layers duplicate discovery/adoption wrappers. Your previously saved model fields in provider profiles are ordinary pi-ai model fields and are not deleted by removing or switching bundles.

## Quick start

- **Existing provider:** **Settings > Models** → **Edit** → **Fetch available models** → check models → **Update list**. Newly added rows get listed capacities, input types, and reasoning levels; kept listed rows keep their current capacities and update input types/reasoning levels. Expand rows to review or edit, then click **Apply** to save.
- **Custom model API:** **Settings > Models** → **Add model provider** → **Custom model API** → fill **Provider ID**, **API protocol**, **Base URL** → **Fetch available models** → **Update list** → **Create provider**. Stock `adopt()` sets `contextWindow`/`maxTokens`/`input` at Update list; on Create our `writeSettings` fills only missing `reasoningEfforts` (visible when reopening **Edit**).

## Configuration

Optional Host settings live on plugin row id `know-your-models` (inserted with `name: dsh-know-your-models` by this package's `cordis.patch.yml`). Defaults are filled in by `apply` even when a patch override replaces `config` wholesale:

| Key | Default | Meaning |
|---|---|---|
| `timeoutMs` | `20000` | Per-attempt timeout (ms) for both live listing and stock fallback (`AbortSignal.timeout`, clamped 1000–120000). |
| `defaultReasoningLevels` | `["low", "medium", "high"]` | Levels used when reasoning support is flagged without explicit levels; validated and protocol-filtered. |
| `maxResponseBytes` | `4194304` | Maximum upstream listing response size in bytes (4 MiB default). |
| `userAgent` | `"deepseek-harness/0.4.1-alpha.1"` | `User-Agent` header on provider listing requests. |

Example profile `cordis.patch.yml` override:

```yaml
- id: know-your-models
  name: dsh-know-your-models
  config:
    timeoutMs: 30000
    defaultReasoningLevels: [low, medium, high]
    maxResponseBytes: 4194304
    userAgent: deepseek-harness/0.4.1-alpha.1
```

## Compatibility

- `engines.dsh`: `^0.4.1-alpha.1` (accepts `0.4.1-alpha.1` and compatible `0.4.x` prereleases/releases per DSH prerelease SemVer rules).
- Built and tested against DSH checkout `0.4.1-alpha.1` source references.
- Host `index.js` imports only Node `node:` builtins plus the lazy external DSH-shipped `@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts` module; browser `client.js` requires only `react` from DSH's module table.
- See `README.md` and `README.zh-CN.md` for full supported JSON field paths, protocol rules, snapshot matching, and API details.

## Verification summary

Automated repository checks executed on this tree (Windows Node, local `127.0.0.1` ephemeral-port HTTP mocks):

- `npm install --package-lock-only --ignore-scripts` (lockfile root `name`/`version` synced to `dsh-know-your-models`/`1.1.0`, `lockfileVersion` preserved).
- `npm run build` and `npm run check` (`node --check` on both prebuilt bundles).
- `npm test` (runs `npm run build` via `pretest`, then `node --test`) and direct `node --test`: 89 automated tests covering pure listing/reasoning/redaction units, real local HTTP integration, protocol inference and bounded fallback, adoption state machine and capacity-display consistency, built `client.js` VM loader/Wrapper behavior, and cross-artifact identifier consistency checks (`package.json`, lockfile, `cordis.patch.yml`, `config.js`, `DISCOVER_PATH`, built bundles, locales, docs).
- `npm pack --dry-run --json` verifying `dsh-know-your-models-1.1.0.tgz` with exactly the 13 intended package files.
- UTF-8/mojibake/BOM and legacy-identifier audit across non-`node_modules` text files (zero stray old package/row/route identifiers outside explicit historical rename notes and negative assertions).

Live profile installation (`plugin_manager` / `dsh plugin`), browser GUI end-to-end smoke checks, and independent release review are run by the release maintainer after this implementation pass and are verified separately from unit tests.

## Limitations

- DSH model rows and pi-ai `MODALITIES` define only `text` and `image`; other modalities (audio, video, PDF, files) are ignored.
- Boolean-only reasoning disclosures fall back to default levels (`low`, `medium`, `high` unless configured) rather than inferring provider-specific wire mappings. Undisclosed reasoning is omitted so catalog inheritance stays intact. Gemini routes use `levelsOnly` (`minimal`, `low`, `medium`, `high`, `xhigh`).
- On Update list, already-listed kept rows keep their existing `contextWindow`/`maxTokens` (stock capacity `<input>` `editing` text is not cleared on kept rows); only input types and reasoning levels refresh on kept rows. Type a capacity manually on a kept row before **Apply** if you want to change it.
- Pre-first-Create nuance on the custom provider form only: stock create-form state stores reasoning OFF by deleting `reasoningEfforts`. Toggling reasoning ON then back OFF before first Create leaves the key absent, so Create fills candidate `reasoningEfforts` (toggle after Create or edit a level value instead to avoid). On existing-provider Edit cards, post-Update-list reasoning OFF is 100% preserved on **Apply**.
- Without `navigator.userActivation`, `{ provider }`-only mount probes use first-seen `settingsNs + provider` (`probeKey`) tracking, so a remount probe on the same cached `operations` object may be treated as a user fetch against the Host route (stock still only updates `inheritedCatalog` and failure text).
- Changes persist to settings only on **Apply** (existing provider cards) or **Create provider** (custom model API card). Turning off or uninstalling this plugin stops the enhancement without deleting saved model fields.

## Changelog

See [`CHANGELOG.md`](https://github.com/Sicaduj/dsh-know-your-models/blob/main/CHANGELOG.md) for the full history.
