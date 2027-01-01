// src/host/index.js
import { dirname } from "node:path";

// src/shared/base.js
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.prototype.toString.call(value) === "[object Object]";
}
function isPositiveInt(value) {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
function getPath(source, path) {
  let current = source;
  for (const key of path) {
    if (current === null || typeof current !== "object" || Array.isArray(current)) return void 0;
    current = current[key];
  }
  return current;
}
function firstNonEmptyString(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }
  return void 0;
}

// src/shared/reasoning.js
var THINKING_LEVELS = Object.freeze(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
var GEMINI_LEVELS = Object.freeze(["minimal", "low", "medium", "high", "xhigh"]);
var DEFAULT_REASONING_LEVELS = Object.freeze(["low", "medium", "high"]);
var GEMINI_API = "google-generative-ai";
var LEVEL_ALIASES = new Map([
  ["off", { key: "off", preferredWire: null }],
  ["disabled", { key: "off", preferredWire: null }],
  ["none", { key: "off", preferredWire: "none" }],
  ["minimal", { key: "minimal", preferredWire: "minimal" }],
  ["min", { key: "minimal", preferredWire: "minimal" }],
  ["low", { key: "low", preferredWire: "low" }],
  ["medium", { key: "medium", preferredWire: "medium" }],
  ["med", { key: "medium", preferredWire: "medium" }],
  ["high", "high"],
  ["xhigh", "xhigh"],
  ["x-high", "xhigh"],
  ["x_high", "xhigh"],
  ["extra-high", "xhigh"],
  ["extrahigh", "xhigh"],
  ["max", "max"],
  ["maximum", "max"]
].map((entry) => {
  const [name2, val] = entry;
  return [name2, typeof val === "string" ? { key: val, preferredWire: val } : val];
}));
function normalizeLevelToken(raw) {
  if (typeof raw !== "string") return null;
  return LEVEL_ALIASES.get(raw.trim().toLowerCase()) ?? null;
}
function isValidWire(level, wire) {
  if (level === "off") return wire === null || typeof wire === "string" && wire.length > 0;
  return typeof wire === "string" && wire.length > 0;
}
function defaultWireFor(key) {
  return key === "off" ? null : key;
}
function orderedObject(pairs) {
  const byKey = /* @__PURE__ */ new Map();
  for (const [key, wire] of pairs) {
    if (!byKey.has(key)) byKey.set(key, wire);
  }
  const out = {};
  for (const level of THINKING_LEVELS) {
    if (byKey.has(level)) out[level] = byKey.get(level);
  }
  return out;
}
function hasNonOff(map) {
  for (const level of THINKING_LEVELS) {
    if (level !== "off" && Object.hasOwn(map, level)) return true;
  }
  return false;
}
function hasGeminiKey(map) {
  return GEMINI_LEVELS.some((level) => Object.hasOwn(map, level));
}
function normalizedDefaultLevels(api, defaultLevels) {
  const raw = Array.isArray(defaultLevels) && defaultLevels.length > 0 ? defaultLevels : DEFAULT_REASONING_LEVELS;
  const levels = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of raw) {
    const token = normalizeLevelToken(item);
    if (token === null || seen.has(token.key)) continue;
    seen.add(token.key);
    levels.push(token);
  }
  const order = api === GEMINI_API ? GEMINI_LEVELS : THINKING_LEVELS;
  levels.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  if (api === GEMINI_API) {
    const geminiKeys = levels.filter((t) => GEMINI_LEVELS.includes(t.key)).map((t) => t.key);
    const chosen = geminiKeys.length > 0 ? geminiKeys : [...DEFAULT_REASONING_LEVELS];
    const out2 = {};
    for (const key of GEMINI_LEVELS) {
      if (chosen.includes(key)) out2[key] = key;
    }
    return out2;
  }
  let pairs = levels.map((t) => [t.key, t.preferredWire]);
  let out = orderedObject(pairs);
  if (!hasNonOff(out)) {
    out = {};
    for (const key of DEFAULT_REASONING_LEVELS) out[key] = key;
  }
  return out;
}
function buildFromMap(map, api) {
  if (!isPlainObject(map)) return void 0;
  if (api === GEMINI_API) {
    const allowed = /* @__PURE__ */ new Set();
    for (const rawKey of Object.keys(map)) {
      const token = normalizeLevelToken(rawKey);
      if (token !== null && GEMINI_LEVELS.includes(token.key)) allowed.add(token.key);
    }
    const out2 = {};
    for (const level of GEMINI_LEVELS) {
      if (allowed.has(level)) out2[level] = level;
    }
    return hasGeminiKey(out2) ? out2 : false;
  }
  const pairs = [];
  for (const [rawKey, rawVal] of Object.entries(map)) {
    const token = normalizeLevelToken(rawKey);
    if (token === null) continue;
    const wire = isValidWire(token.key, rawVal) ? rawVal : defaultWireFor(token.key);
    pairs.push([token.key, wire]);
  }
  const out = orderedObject(pairs);
  return hasNonOff(out) ? out : false;
}
function buildFromLevels(entries, api, defaultLevels) {
  if (!Array.isArray(entries)) return void 0;
  if (entries.length === 0) return false;
  const seen = /* @__PURE__ */ new Set();
  const tokens = [];
  for (const item of entries) {
    const token = normalizeLevelToken(item);
    if (token === null || seen.has(token.key)) continue;
    seen.add(token.key);
    tokens.push(token);
  }
  if (api === GEMINI_API) {
    const allowed = new Set(tokens.filter((t) => GEMINI_LEVELS.includes(t.key)).map((t) => t.key));
    const out2 = {};
    for (const level of GEMINI_LEVELS) {
      if (allowed.has(level)) out2[level] = level;
    }
    if (hasGeminiKey(out2)) return out2;
    const positiveIndicated = tokens.some((t) => t.key !== "off");
    return positiveIndicated ? normalizedDefaultLevels(api, defaultLevels) : false;
  }
  const order = THINKING_LEVELS;
  const sorted = [...tokens].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const out = orderedObject(sorted.map((t) => [t.key, t.preferredWire]));
  return hasNonOff(out) ? out : false;
}
function buildReasoningEfforts(source, api, defaultLevels) {
  if (source === void 0 || source === null || !isPlainObject(source)) return void 0;
  const protocol = typeof api === "string" ? api : "";
  const defaults = Array.isArray(defaultLevels) && defaultLevels.length > 0 ? defaultLevels : DEFAULT_REASONING_LEVELS;
  switch (source.kind) {
    case "levels":
      return Array.isArray(source.entries) ? buildFromLevels(source.entries, protocol, defaults) : void 0;
    case "map":
      return isPlainObject(source.map) ? buildFromMap(source.map, protocol) : void 0;
    case "boolean":
      return source.positive === false ? false : source.positive === true ? normalizedDefaultLevels(protocol, defaults) : void 0;
    default:
      return void 0;
  }
}

// src/host/config.js
var DEFAULT_TIMEOUT_MS = 2e4;
var MIN_TIMEOUT_MS = 1e3;
var MAX_TIMEOUT_MS = 12e4;
var DEFAULT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
var DEFAULT_USER_AGENT = "deepseek-harness/0.4.1-alpha.1";
var DEFAULT_SETTINGS_NS = "llm-pi-ai";
var MAX_POST_BODY_BYTES = 64 * 1024;
var PLUGIN_VERSION = "1.0.0";
var PLUGIN_PACKAGE_NAME = "dsh-model-discovery-metadata";
var ROUTE_PREFIX = "/dsh-model-discovery";
function clampTimeoutMs(value) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(value))) : DEFAULT_TIMEOUT_MS;
}
function normalizeConfig(raw) {
  const source = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const timeoutMs = clampTimeoutMs(source.timeoutMs);
  let defaultReasoningLevels = [...DEFAULT_REASONING_LEVELS];
  if (Array.isArray(source.defaultReasoningLevels)) {
    const cleaned = [];
    for (const item of source.defaultReasoningLevels) {
      if (typeof item === "string" && item.trim().length > 0) cleaned.push(item.trim());
    }
    if (cleaned.length > 0) defaultReasoningLevels = cleaned;
  }
  const maxResponseBytes = Number.isInteger(source.maxResponseBytes) && source.maxResponseBytes > 0 ? source.maxResponseBytes : DEFAULT_MAX_RESPONSE_BYTES;
  const userAgent = typeof source.userAgent === "string" && source.userAgent.trim().length > 0 && /^[\x20-\x7E]+$/.test(source.userAgent.trim()) ? source.userAgent.trim() : DEFAULT_USER_AGENT;
  return Object.freeze({ timeoutMs, defaultReasoningLevels, maxResponseBytes, userAgent });
}

// src/shared/listing.js
var CONTEXT_WINDOW_PATHS = Object.freeze([
  ["contextWindow"],
  ["context_window"],
  ["context_length"],
  ["contextLength"],
  ["context_size"],
  ["max_input_tokens"],
  ["maxInputTokens"],
  ["limit", "context"],
  ["limits", "contextWindow"],
  ["limits", "context_window"],
  ["limits", "context"],
  ["inputTokenLimit"],
  ["architecture", "context_length"]
].map((path) => Object.freeze(path)));
var MAX_TOKENS_PATHS = Object.freeze([
  ["maxOutputTokens"],
  ["max_output_tokens"],
  ["maxTokens"],
  ["max_tokens"],
  ["max_completion_tokens"],
  ["limit", "output"],
  ["limits", "max_output_tokens"],
  ["limits", "max_tokens"],
  ["limits", "output"],
  ["top_provider", "max_completion_tokens"],
  ["outputTokenLimit"],
  ["output_limit"]
].map((path) => Object.freeze(path)));
var INPUT_MODALITY_ARRAY_PATHS = Object.freeze([
  ["input_modalities"],
  ["inputModalities"],
  ["input_types"],
  ["inputTypes"],
  ["accepted_input_types"],
  ["acceptedInputTypes"],
  ["architecture", "input_modalities"],
  ["modalities", "input"],
  ["modalities"],
  ["capabilities", "input_modalities"],
  ["capabilities", "input"],
  ["capabilities", "modalities"],
  ["inputs"]
].map((path) => Object.freeze(path)));
var POSITIVE_VISION_FLAG_PATHS = Object.freeze([
  ["supports_vision"],
  ["supportsVision"],
  ["vision"],
  ["is_vision"],
  ["vision_capable"],
  ["supports_images"],
  ["multimodal"],
  ["capabilities", "vision"],
  ["capabilities", "supports_vision"],
  ["capabilities", "image_input"]
].map((path) => Object.freeze(path)));
var NEGATIVE_VISION_FLAG_PATHS = Object.freeze([
  ["supports_vision"],
  ["supportsVision"],
  ["vision"],
  ["multimodal"],
  ["capabilities", "vision"]
].map((path) => Object.freeze(path)));
var MODALITY_STRING_PATHS = Object.freeze([
  ["modality"],
  ["modality_type"],
  ["modalityType"]
].map((path) => Object.freeze(path)));
var REASONING_LEVEL_ARRAY_PATHS = Object.freeze([
  ["reasoning_efforts"],
  ["reasoning_levels"],
  ["reasoningLevels"],
  ["supported_reasoning_efforts"],
  ["supportedReasoningEfforts"],
  ["thinking_levels"],
  ["thinkingLevels"],
  ["thinking_efforts"],
  ["thinkingEfforts"],
  ["supported_thinking_levels"],
  ["reasoning", "efforts"],
  ["reasoning", "levels"],
  ["reasoning", "supported_levels"],
  ["reasoning", "supported_efforts"],
  ["thinking", "levels"],
  ["thinking", "efforts"],
  ["capabilities", "reasoning_levels"],
  ["capabilities", "thinking_levels"],
  ["capabilities", "reasoning_efforts"],
  ["capabilities", "reasoning", "levels"],
  ["capabilities", "reasoning", "efforts"]
].map((path) => Object.freeze(path)));
var REASONING_NEGATIVE_FLAG_PATHS = Object.freeze([
  ["reasoning"],
  ["supports_reasoning"],
  ["supportsReasoning"],
  ["is_reasoning"],
  ["thinking"],
  ["supports_thinking"],
  ["supportsThinking"],
  ["capabilities", "reasoning"],
  ["capabilities", "thinking"]
].map((path) => Object.freeze(path)));
var REASONING_POSITIVE_FLAG_PATHS = Object.freeze([
  ["reasoning"],
  ["thinking"],
  ["supports_reasoning"],
  ["supportsReasoning"],
  ["is_reasoning"],
  ["supports_thinking"],
  ["supportsThinking"],
  ["capabilities", "reasoning"],
  ["capabilities", "thinking"],
  ["capabilities", "supports_reasoning"]
].map((path) => Object.freeze(path)));
var IMAGE_TOKENS = /* @__PURE__ */ new Set(["image", "images", "vision", "image_input", "image-input"]);
var TEXT_TOKENS = /* @__PURE__ */ new Set(["text", "txt"]);
function firstPositiveIntAt(entry, paths) {
  for (const path of paths) {
    const value = getPath(entry, path);
    if (isPositiveInt(value)) return value;
  }
  return void 0;
}
function extractContextWindow(entry) {
  if (!isPlainObject(entry)) return void 0;
  return firstPositiveIntAt(entry, CONTEXT_WINDOW_PATHS);
}
function extractMaxTokens(entry) {
  if (!isPlainObject(entry)) return void 0;
  return firstPositiveIntAt(entry, MAX_TOKENS_PATHS);
}
function toDshModalities(value) {
  if (!Array.isArray(value) || value.length === 0) return void 0;
  let hasText = false;
  let hasImage = false;
  for (const item of value) {
    if (typeof item !== "string") continue;
    const token = item.trim().toLowerCase();
    if (IMAGE_TOKENS.has(token)) hasImage = true;
    else if (TEXT_TOKENS.has(token)) hasText = true;
  }
  if (hasImage) return ["text", "image"];
  if (hasText) return ["text"];
  return void 0;
}
function arrayIncludesToken(value, tokens) {
  if (!Array.isArray(value)) return false;
  for (const item of value) {
    if (typeof item === "string" && tokens.includes(item.trim().toLowerCase())) return true;
  }
  return false;
}
function extractInputModalities(entry) {
  if (!isPlainObject(entry)) return void 0;
  for (const path of INPUT_MODALITY_ARRAY_PATHS) {
    const candidate = getPath(entry, path);
    if (!Array.isArray(candidate)) continue;
    const modalities = toDshModalities(candidate);
    if (modalities !== void 0) return modalities;
  }
  for (const path of POSITIVE_VISION_FLAG_PATHS) {
    if (getPath(entry, path) === true) return ["text", "image"];
  }
  if (arrayIncludesToken(entry.features, ["vision", "image", "image_input"])) return ["text", "image"];
  for (const path of NEGATIVE_VISION_FLAG_PATHS) {
    if (getPath(entry, path) === false) return ["text"];
  }
  for (const path of MODALITY_STRING_PATHS) {
    const value = getPath(entry, path);
    if (typeof value !== "string") continue;
    const token = value.trim().toLowerCase();
    if (token === "vision" || token === "multimodal") return ["text", "image"];
    if (token === "text") return ["text"];
  }
  return void 0;
}
function readModelReasoning(entry, api, defaultLevels) {
  if (!isPlainObject(entry)) return void 0;
  for (const path of REASONING_LEVEL_ARRAY_PATHS) {
    const candidate = getPath(entry, path);
    if (Array.isArray(candidate)) {
      return buildReasoningEfforts({ kind: "levels", entries: candidate }, api, defaultLevels);
    }
  }
  for (const value of [entry.reasoningEfforts, entry.reasoning_efforts]) {
    if (value === false) return buildReasoningEfforts({ kind: "boolean", positive: false }, api, defaultLevels);
    if (isPlainObject(value)) return buildReasoningEfforts({ kind: "map", map: value }, api, defaultLevels);
  }
  for (const path of REASONING_NEGATIVE_FLAG_PATHS) {
    if (getPath(entry, path) === false) return buildReasoningEfforts({ kind: "boolean", positive: false }, api, defaultLevels);
  }
  for (const path of REASONING_POSITIVE_FLAG_PATHS) {
    if (getPath(entry, path) === true) return buildReasoningEfforts({ kind: "boolean", positive: true }, api, defaultLevels);
  }
  if (isPlainObject(entry.reasoning) && entry.reasoning.enabled !== false && entry.reasoning.supported !== false) {
    return buildReasoningEfforts({ kind: "boolean", positive: true }, api, defaultLevels);
  }
  if (arrayIncludesToken(entry.supported_parameters, ["reasoning", "reasoning_effort", "include_reasoning"])) {
    return buildReasoningEfforts({ kind: "boolean", positive: true }, api, defaultLevels);
  }
  if (arrayIncludesToken(entry.features, ["reasoning", "thinking"])) {
    return buildReasoningEfforts({ kind: "boolean", positive: true }, api, defaultLevels);
  }
  return void 0;
}
function listingEntriesOf(body) {
  if (!isPlainObject(body)) {
    throw new Error("the endpoint's model listing reply is not a JSON object");
  }
  if (Array.isArray(body.data)) {
    return { kind: "data", items: body.data.map((raw) => ({ key: void 0, value: raw })) };
  }
  if (Array.isArray(body.models)) {
    return { kind: "models-array", items: body.models.map((raw) => ({ key: void 0, value: raw })) };
  }
  if (body.models !== null && typeof body.models === "object" && !Array.isArray(body.models)) {
    return { kind: "models-map", items: Object.entries(body.models).map(([key, value]) => ({ key, value })) };
  }
  throw new Error(`the endpoint's model listing has neither a "data" array nor a "models" array or object`);
}
function parseModelListing(body, api, defaultLevels) {
  const isGemini = api === GEMINI_API;
  const { kind, items } = listingEntriesOf(body);
  const seen = /* @__PURE__ */ new Set();
  const models = [];
  for (const { key, value } of items) {
    if (!isPlainObject(value)) continue;
    if (isGemini && Array.isArray(value.supportedGenerationMethods) && !value.supportedGenerationMethods.includes("generateContent")) {
      continue;
    }
    let id;
    if (kind === "models-map") {
      id = isGemini ? firstNonEmptyString(key, value.name, value.id) : firstNonEmptyString(key, value.id);
    } else if (isGemini && kind === "models-array") {
      id = firstNonEmptyString(value.name, value.id);
    } else {
      id = firstNonEmptyString(value.id);
    }
    if (typeof id === "string" && isGemini) id = id.replace(/^models\//, "");
    if (typeof id !== "string" || id.length === 0 || id.trim().length === 0 || seen.has(id)) continue;
    seen.add(id);
    const model = { id };
    const name2 = isGemini ? firstNonEmptyString(value.displayName, value.display_name) : firstNonEmptyString(value.name, value.display_name, value.displayName);
    if (name2 !== void 0) model.name = name2;
    const contextWindow = extractContextWindow(value);
    if (contextWindow !== void 0) model.contextWindow = contextWindow;
    const maxTokens = extractMaxTokens(value);
    if (maxTokens !== void 0) model.maxTokens = maxTokens;
    const inputModalities = extractInputModalities(value);
    if (inputModalities !== void 0) model.inputModalities = inputModalities;
    const reasoning = readModelReasoning(value, api, defaultLevels);
    if (reasoning !== void 0) {
      model.reasoningEfforts = reasoning;
      if (isPlainObject(reasoning)) model.reasoningLevels = Object.keys(reasoning);
    }
    models.push(model);
  }
  return models;
}

// src/shared/redact.js
var URL_USERINFO_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi;
var MIN_REDACT_SECRET_LENGTH = 4;
var MAX_ERROR_MESSAGE_LENGTH = 2e3;
function stripUrlUserinfo(text) {
  if (typeof text !== "string") return "";
  return text.replace(URL_USERINFO_PATTERN, "$1");
}
function collectSecrets(secrets) {
  const set = /* @__PURE__ */ new Set();
  if (!Array.isArray(secrets)) return [];
  for (const item of secrets) {
    if (typeof item !== "string") continue;
    for (const candidate of [item, item.trim()]) {
      if (candidate.length < MIN_REDACT_SECRET_LENGTH) continue;
      set.add(candidate);
      try {
        const encoded = encodeURIComponent(candidate);
        if (encoded.length >= MIN_REDACT_SECRET_LENGTH && encoded !== candidate) set.add(encoded);
      } catch {
      }
    }
  }
  return [...set].sort((a, b) => b.length - a.length);
}
function redactSecrets(text, secrets = []) {
  if (typeof text !== "string") return "";
  let out = text;
  for (const secret of collectSecrets(secrets)) {
    if (out.includes(secret)) out = out.split(secret).join("***");
  }
  return out;
}
function sanitizeErrorMessage(error, secrets = [], fallbackMessage = "model discovery failed") {
  let raw = "";
  try {
    if (typeof error === "string") raw = error;
    else if (error !== null && typeof error === "object" && typeof error.message === "string") raw = error.message;
    else if (error !== void 0 && error !== null) raw = String(error);
  } catch {
    raw = "";
  }
  const cleaned = redactSecrets(stripUrlUserinfo(raw), secrets).replace(/[\r\n\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_ERROR_MESSAGE_LENGTH);
  return cleaned.length > 0 ? cleaned : fallbackMessage;
}

// src/host/catalog-protocol.js
var OPENAI_LISTING_FAMILY = /* @__PURE__ */ new Set(["openai-completions", "openai-responses"]);
var CATALOG_PACKAGE = "@deepseek-ai/dsh-llm-pi-ai";
function sharedCatalogApi(modelsMap) {
  if (modelsMap === null || typeof modelsMap !== "object" || typeof modelsMap.values !== "function") return void 0;
  const apis = /* @__PURE__ */ new Set();
  try {
    for (const model of modelsMap.values()) {
      if (model !== null && typeof model === "object" && typeof model.api === "string" && model.api.trim().length > 0) {
        apis.add(model.api.trim());
      }
    }
  } catch {
    return void 0;
  }
  if (apis.size === 0) return void 0;
  if (apis.size === 1) return [...apis][0];
  for (const api of apis) {
    if (!OPENAI_LISTING_FAMILY.has(api)) return void 0;
  }
  return "openai-completions";
}
function hostHintFromBaseUrl(baseURL) {
  try {
    const url = new URL(baseURL);
    const host = url.hostname.toLowerCase();
    if (host === "api.anthropic.com") return "anthropic-messages";
    if (host === "generativelanguage.googleapis.com") return "google-generative-ai";
  } catch {
  }
  return void 0;
}
function hasCatalogModelsExport(mod) {
  return mod !== null && typeof mod === "object" && typeof mod.catalogModels === "function";
}
function createCatalogModelsGetter(options = {}) {
  const installAnchorDir = typeof options.installAnchorDir === "string" && options.installAnchorDir.length > 0 ? options.installAnchorDir : void 0;
  let loaderPromise = null;
  const loadCatalogModelsFn = async () => {
    try {
      const mod = await import("@deepseek-ai/dsh-llm-pi-ai/src/catalog.ts");
      if (hasCatalogModelsExport(mod)) {
        const fn = mod.catalogModels;
        return (provider) => fn(provider);
      }
    } catch {
    }
    try {
      const { createRequire } = await import("node:module");
      const { pathToFileURL } = await import("node:url");
      const path = await import("node:path");
      const fs = await import("node:fs");
      const anchors = [];
      if (installAnchorDir !== void 0) anchors.push(path.join(installAnchorDir, "package.json"));
      if (typeof process !== "undefined" && process.env && typeof process.env.DSH_INSTALL_DIR === "string" && process.env.DSH_INSTALL_DIR.length > 0) {
        anchors.push(path.join(process.env.DSH_INSTALL_DIR, "package.json"));
      }
      if (typeof process !== "undefined" && Array.isArray(process.argv) && typeof process.argv[1] === "string" && path.isAbsolute(process.argv[1])) {
        anchors.push(process.argv[1]);
      }
      for (const anchor of anchors) {
        let pkgDir;
        try {
          const req = createRequire(anchor);
          const manifestPath = req.resolve(CATALOG_PACKAGE + "/package.json");
          pkgDir = path.dirname(manifestPath);
        } catch {
          continue;
        }
        for (const rel of ["src/catalog.ts", "lib/catalog.js"]) {
          try {
            const filePath = path.join(pkgDir, rel);
            if (!fs.existsSync(filePath)) continue;
            const mod = await import(pathToFileURL(filePath).href);
            if (hasCatalogModelsExport(mod)) {
              const fn = mod.catalogModels;
              return (provider) => fn(provider);
            }
          } catch {
          }
        }
      }
    } catch {
    }
    return void 0;
  };
  return async function getCatalogModels(provider) {
    if (typeof provider !== "string" || provider.length === 0) return /* @__PURE__ */ new Map();
    try {
      if (loaderPromise === null) {
        loaderPromise = loadCatalogModelsFn().then((fn2) => fn2, () => void 0);
      }
      const fn = await loaderPromise;
      if (typeof fn !== "function") return /* @__PURE__ */ new Map();
      const models = await fn(provider);
      return models !== null && typeof models === "object" && typeof models.values === "function" ? models : /* @__PURE__ */ new Map();
    } catch {
      return /* @__PURE__ */ new Map();
    }
  };
}

// src/host/discover.js
var LEGAL_API_KEY = /^[\x21-\x7E]+$/;
var ANTHROPIC_VERSION = "2023-06-01";
var GEMINI_PAGE_SIZE = 1e3;
var ANTHROPIC_LIMIT = 1e3;
function isValidHttpUrl(raw) {
  if (typeof raw !== "string" || raw.trim().length === 0) return false;
  try {
    const url = new URL(raw.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}
function buildListingUrl(baseURL, api) {
  const base = baseURL.trim().replace(/\/+$/, "");
  if (api === "google-generative-ai") return base + "/models?pageSize=" + String(GEMINI_PAGE_SIZE);
  if (api === "anthropic-messages") {
    const root = base.endsWith("/v1") ? base.slice(0, -3) : base;
    return root + "/v1/models?limit=" + String(ANTHROPIC_LIMIT);
  }
  return base + "/models";
}
async function readBoundedText(response, maxBytes, safeUrl) {
  const oversized = () => new Error(safeUrl + " answered with more than " + String(maxBytes) + " bytes");
  const declaredRaw = response.headers && typeof response.headers.get === "function" ? response.headers.get("content-length") : null;
  const declared = Number(declaredRaw ?? Number.NaN);
  if (declaredRaw !== null && declaredRaw !== "" && Number.isFinite(declared) && declared > maxBytes) {
    try {
      await response.body?.cancel();
    } catch {
    }
    throw oversized();
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = typeof response.text === "function" ? await response.text() : "";
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw oversized();
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        total += value.byteLength;
        if (total > maxBytes) throw oversized();
        chunks.push(value);
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
function cleanStoredHeaders(headers) {
  if (!isPlainObject(headers)) return {};
  return Object.fromEntries(Object.entries(headers).filter(([k, v]) => k.length > 0 && typeof v === "string"));
}
function addHeaderSecretsToRedaction(headerValues, secrets) {
  for (const value of Object.values(headerValues)) {
    if (typeof value !== "string") continue;
    secrets.push(value, value.trim());
    for (const token of value.split(/[\s,;:]+/)) {
      if (token.length >= 4) secrets.push(token);
    }
  }
}
function cleanStockModels(items) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!isPlainObject(item) || typeof item.id !== "string" || item.id.length === 0 || seen.has(item.id)) continue;
    seen.add(item.id);
    const row = { id: item.id };
    if (typeof item.name === "string" && item.name.length > 0) row.name = item.name;
    if (isPositiveInt(item.contextWindow)) row.contextWindow = item.contextWindow;
    if (isPositiveInt(item.maxTokens)) row.maxTokens = item.maxTokens;
    const input = toDshModalities(item.inputModalities);
    if (input !== void 0) row.inputModalities = input;
    if ("reasoningEfforts" in item && (item.reasoningEfforts === false || isPlainObject(item.reasoningEfforts))) {
      row.reasoningEfforts = item.reasoningEfforts;
      if (Array.isArray(item.reasoningLevels)) row.reasoningLevels = [...item.reasoningLevels];
    }
    out.push(row);
  }
  return out;
}
async function resolveStoredContext(provider, settingsNs, deps) {
  let directory = [];
  if (typeof deps.listConfigurableProviders === "function") {
    try {
      const value = await deps.listConfigurableProviders();
      if (Array.isArray(value)) directory = value;
    } catch {
      directory = [];
    }
  }
  let directoryEntry;
  if (provider !== void 0) {
    const matches = directory.filter((e) => isPlainObject(e) && e.provider === provider);
    directoryEntry = matches.find((e) => e.settingsNs === settingsNs) || matches[0];
  }
  let descriptors = [];
  if (typeof deps.settingsDescribe === "function") {
    try {
      const value = await deps.settingsDescribe();
      if (Array.isArray(value)) descriptors = value;
    } catch {
      descriptors = [];
    }
  }
  let profile;
  if (directoryEntry !== void 0) {
    const sp = Array.isArray(directoryEntry.settingsPath) ? directoryEntry.settingsPath : [];
    const d1 = descriptors.find((d) => isPlainObject(d) && d.ns === directoryEntry.settingsNs);
    if (d1 !== void 0) {
      const candidate = sp.length === 0 ? d1.value : getPath(d1.value, sp);
      if (isPlainObject(candidate)) profile = candidate;
    }
    if (profile === void 0) {
      const d2 = descriptors.find((d) => isPlainObject(d) && d.ns === settingsNs);
      if (d2 !== void 0) {
        const atPath = sp.length > 0 ? getPath(d2.value, sp) : void 0;
        const candidate = sp.length > 0 && atPath !== void 0 ? atPath : d2.value;
        if (isPlainObject(candidate)) profile = candidate;
      }
    }
  }
  return { directoryEntry, profile: profile || {} };
}
function mergeWithCatalog(parsed, catalogById) {
  const merged = [];
  for (const m of parsed) {
    const cat = catalogById.get(m.id);
    const out = { id: m.id };
    const catalogName = cat && typeof cat.name === "string" && cat.name.length > 0 ? cat.name : void 0;
    out.name = m.name !== void 0 ? m.name : catalogName !== void 0 ? catalogName : m.id;
    const cw = m.contextWindow !== void 0 ? m.contextWindow : cat && isPositiveInt(cat.contextWindow) ? cat.contextWindow : void 0;
    if (cw !== void 0) out.contextWindow = cw;
    const mt = m.maxTokens !== void 0 ? m.maxTokens : cat && isPositiveInt(cat.maxTokens) ? cat.maxTokens : void 0;
    if (mt !== void 0) out.maxTokens = mt;
    const input = m.inputModalities !== void 0 ? m.inputModalities : cat ? toDshModalities(cat.inputModalities) : void 0;
    if (input !== void 0) out.inputModalities = input;
    if ("reasoningEfforts" in m) {
      out.reasoningEfforts = m.reasoningEfforts;
      if (isPlainObject(m.reasoningEfforts)) {
        out.reasoningLevels = Array.isArray(m.reasoningLevels) ? [...m.reasoningLevels] : Object.keys(m.reasoningEfforts);
      }
    }
    merged.push(out);
  }
  return merged;
}
async function loadOfflineCatalog(provider, settingsNs, llmDiscoverModels) {
  const map = /* @__PURE__ */ new Map();
  if (provider === void 0 || typeof llmDiscoverModels !== "function") return map;
  try {
    const rows = await llmDiscoverModels(settingsNs, { provider });
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (isPlainObject(row) && typeof row.id === "string" && row.id.length > 0 && !map.has(row.id)) map.set(row.id, row);
      }
    }
  } catch {
  }
  return map;
}
async function resolveSharedCatalogApi(provider, deps) {
  if (provider === void 0 || typeof deps.getCatalogModels !== "function") return void 0;
  try {
    const models = await deps.getCatalogModels(provider);
    return sharedCatalogApi(models);
  } catch {
    return void 0;
  }
}
async function runDiscovery(payload, deps) {
  const secrets = [];
  const fail = (message, status = 200) => ({
    status,
    body: { ok: false, error: sanitizeErrorMessage(message, secrets, "model discovery failed") }
  });
  try {
    if (!isPlainObject(payload)) return fail("request body must be a JSON object", 400);
    const rawReq = isPlainObject(payload.request) ? payload.request : payload;
    const settingsNsCandidate = typeof payload.settingsNs === "string" && payload.settingsNs.trim().length > 0 ? payload.settingsNs.trim() : typeof rawReq.settingsNs === "string" && rawReq.settingsNs.trim().length > 0 ? rawReq.settingsNs.trim() : DEFAULT_SETTINGS_NS;
    if (settingsNsCandidate.length > 256) return fail("settingsNs is too long", 400);
    const settingsNs = settingsNsCandidate;
    const provider = typeof rawReq.provider === "string" && rawReq.provider.trim().length > 0 ? rawReq.provider.trim() : void 0;
    const draftApi = typeof rawReq.api === "string" && rawReq.api.trim().length > 0 ? rawReq.api.trim() : void 0;
    const draftKeySupplied = typeof rawReq.apiKey === "string" && rawReq.apiKey.trim().length > 0;
    if (typeof rawReq.apiKey === "string") secrets.push(rawReq.apiKey);
    if (typeof rawReq.apiKey !== "undefined" && typeof rawReq.apiKey !== "string") {
      return fail("request.apiKey must be a string");
    }
    let draftBaseURL;
    if (rawReq.baseURL !== void 0 && rawReq.baseURL !== null) {
      if (typeof rawReq.baseURL !== "string") return fail("request.baseURL must be a string");
      if (rawReq.baseURL.trim().length > 0) {
        draftBaseURL = rawReq.baseURL.trim();
        if (!isValidHttpUrl(draftBaseURL)) {
          return fail("request.baseURL must be a valid http or https URL with a valid hostname: " + stripUrlUserinfo(draftBaseURL));
        }
      }
    }
    const stockRequest = {
      ...provider !== void 0 ? { provider } : {},
      ...draftBaseURL !== void 0 ? { baseURL: draftBaseURL } : {},
      ...draftApi !== void 0 ? { api: draftApi } : {},
      ...draftKeySupplied ? { apiKey: rawReq.apiKey.trim() } : {}
    };
    const { directoryEntry, profile } = await resolveStoredContext(provider, settingsNs, deps);
    const storedBaseURL = typeof profile.baseURL === "string" && profile.baseURL.trim().length > 0 ? profile.baseURL.trim() : void 0;
    const directoryBaseURL = directoryEntry && typeof directoryEntry.defaultBaseURL === "string" && directoryEntry.defaultBaseURL.trim().length > 0 ? directoryEntry.defaultBaseURL.trim() : void 0;
    const effectiveBaseURL = draftBaseURL ?? storedBaseURL ?? directoryBaseURL;
    const storedApi = typeof profile.api === "string" && profile.api.trim().length > 0 ? profile.api.trim() : void 0;
    const catalogApi = draftApi === void 0 && storedApi === void 0 && provider !== void 0 ? await resolveSharedCatalogApi(provider, deps) : void 0;
    const hostHint = draftApi === void 0 && storedApi === void 0 && catalogApi === void 0 && effectiveBaseURL !== void 0 ? hostHintFromBaseUrl(effectiveBaseURL) : void 0;
    const effectiveApi = draftApi ?? storedApi ?? catalogApi ?? hostHint ?? "openai-completions";
    const storedHeaders = cleanStoredHeaders(profile.headers);
    addHeaderSecretsToRedaction(storedHeaders, secrets);
    const apiKeyEnv = typeof profile.apiKeyEnv === "string" && profile.apiKeyEnv.trim().length > 0 ? profile.apiKeyEnv.trim() : void 0;
    const config = deps.config || {};
    const timeoutMs = clampTimeoutMs(config.timeoutMs);
    const maxBytes = typeof config.maxResponseBytes === "number" ? config.maxResponseBytes : 4194304;
    const userAgent = typeof config.userAgent === "string" ? config.userAgent : "deepseek-harness/0.4.1-alpha.1";
    const defaultLevels = config.defaultReasoningLevels;
    const doFetch = typeof deps.fetchImpl === "function" ? deps.fetchImpl : (url, init) => fetch(url, init);
    const runStockFallback = async (primaryError) => {
      const primaryMsg = sanitizeErrorMessage(primaryError, secrets, "");
      if (typeof deps.llmDiscoverModels !== "function") return fail(primaryMsg || "model discovery is unavailable");
      try {
        const fallbackItems = await deps.llmDiscoverModels(settingsNs, stockRequest, AbortSignal.timeout(timeoutMs));
        return { status: 200, body: { ok: true, source: "fallback", api: effectiveApi, models: cleanStockModels(fallbackItems) } };
      } catch (fallbackError) {
        const fallbackMsg = sanitizeErrorMessage(fallbackError, secrets, "");
        return fail(fallbackMsg || primaryMsg || "model discovery failed");
      }
    };
    if (effectiveBaseURL === void 0) {
      return runStockFallback(new Error("no baseURL supplied and none configured for this provider"));
    }
    if (!isValidHttpUrl(effectiveBaseURL)) {
      return fail("baseURL must be a valid http or https URL with a valid hostname: " + stripUrlUserinfo(effectiveBaseURL));
    }
    try {
      let apiKey;
      if (draftKeySupplied) {
        const key = rawReq.apiKey.trim();
        secrets.push(key);
        if (!LEGAL_API_KEY.test(key)) {
          throw new Error("API key contains characters no HTTP header can carry; paste the raw key only");
        }
        apiKey = key;
      } else if (apiKeyEnv !== void 0) {
        let credentialValue;
        if (typeof deps.credentialsResolve === "function") {
          try {
            const resolved = await deps.credentialsResolve(apiKeyEnv);
            credentialValue = resolved !== null && typeof resolved === "object" ? resolved.value : void 0;
          } catch {
            credentialValue = void 0;
          }
        }
        if (typeof credentialValue !== "string" || credentialValue.trim().length === 0) {
          throw new Error('named credential "' + apiKeyEnv + '" is not configured or could not be resolved');
        }
        const key = credentialValue.trim();
        secrets.push(credentialValue, key);
        if (!LEGAL_API_KEY.test(key)) {
          throw new Error('credential "' + apiKeyEnv + '" contains characters no HTTP header can carry');
        }
        apiKey = key;
      } else {
        const envNames = directoryEntry && isPlainObject(directoryEntry.nativeAuth) && Array.isArray(directoryEntry.nativeAuth.env) ? directoryEntry.nativeAuth.env : [];
        const env = typeof process !== "undefined" && process.env ? process.env : {};
        for (const envName of envNames) {
          if (typeof envName !== "string") continue;
          const rawEnv = env[envName];
          if (typeof rawEnv !== "string" || rawEnv.trim().length === 0) continue;
          const key = rawEnv.trim();
          secrets.push(key);
          if (!LEGAL_API_KEY.test(key)) {
            throw new Error("environment credential " + envName + " contains characters no HTTP header can carry");
          }
          apiKey = key;
          break;
        }
      }
      const listingUrl = buildListingUrl(effectiveBaseURL, effectiveApi);
      const safeUrl = stripUrlUserinfo(listingUrl);
      let headers;
      try {
        headers = new Headers(Object.entries(storedHeaders));
      } catch {
        throw new Error("stored provider headers contain an invalid header name or value");
      }
      try {
        headers.set("accept", "application/json");
        headers.set("user-agent", userAgent);
        if (effectiveApi === "google-generative-ai") {
          if (apiKey !== void 0) headers.set("x-goog-api-key", apiKey);
        } else if (effectiveApi === "anthropic-messages") {
          headers.set("anthropic-version", ANTHROPIC_VERSION);
          if (apiKey !== void 0) headers.set("x-api-key", apiKey);
        } else if (apiKey !== void 0) {
          headers.set("authorization", "Bearer " + apiKey);
        }
      } catch {
        throw new Error("model listing request headers could not be constructed safely");
      }
      let response;
      try {
        response = await doFetch(listingUrl, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (networkError) {
        const timedOut = networkError && (networkError.name === "TimeoutError" || networkError.name === "AbortError");
        throw new Error(timedOut ? "model listing request timed out after " + String(timeoutMs) + " ms: " + safeUrl : "could not reach " + safeUrl);
      }
      if (!response || response.ok !== true) {
        try {
          await response?.body?.cancel();
        } catch {
        }
        const status = response && typeof response.status === "number" ? response.status : 0;
        throw new Error(safeUrl + " answered " + String(status) + (status === 401 || status === 403 ? "; check the API key" : ""));
      }
      const text = await readBoundedText(response, maxBytes, safeUrl);
      let bodyJson;
      try {
        bodyJson = JSON.parse(text);
      } catch {
        throw new Error(safeUrl + " did not answer with JSON");
      }
      const parsed = parseModelListing(bodyJson, effectiveApi, defaultLevels);
      const catalogById = await loadOfflineCatalog(provider, settingsNs, deps.llmDiscoverModels);
      const models = mergeWithCatalog(parsed, catalogById);
      return { status: 200, body: { ok: true, source: "listing", api: effectiveApi, models } };
    } catch (primaryError) {
      return await runStockFallback(primaryError);
    }
  } catch (unexpected) {
    return fail(unexpected);
  }
}

// src/host/http.js
var encoder = new TextEncoder();
function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded || res.headersSent || res.destroyed) return;
  const body = JSON.stringify(payload);
  const bytes = encoder.encode(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(bytes.byteLength),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders
  });
  res.end(body);
}
function readRequestBody(req, maxBytes) {
  return new Promise((resolve) => {
    let settled = false;
    let total = 0;
    const chunks = [];
    const cleanup = () => {
      if (typeof req.off === "function") {
        req.off("data", onData);
        req.off("end", onEnd);
        req.off("error", onError);
        req.off("aborted", onAborted);
      }
    };
    const finish = (value) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const onData = (chunk) => {
      if (settled) return;
      const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
      const size = bytes.byteLength !== void 0 ? bytes.byteLength : bytes.length;
      total += size;
      if (total > maxBytes) {
        finish({ tooLarge: true });
        if (typeof req.resume === "function") req.resume();
        return;
      }
      chunks.push(bytes);
    };
    const onEnd = () => {
      if (settled) return;
      const all = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        const view = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
        all.set(view, offset);
        offset += view.byteLength;
      }
      finish({ text: new TextDecoder().decode(all) });
    };
    const onError = (err) => finish({ error: err });
    const onAborted = () => finish({ error: new Error("request aborted") });
    const declared = Number(req.headers && req.headers["content-length"] !== void 0 ? req.headers["content-length"] : NaN);
    if (Number.isFinite(declared) && declared > maxBytes) {
      finish({ tooLarge: true });
      if (typeof req.resume === "function") req.resume();
      return;
    }
    if (req.readableEnded) {
      onEnd();
      return;
    }
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  });
}
function createRouteHandler(runDiscover) {
  return async function handler(req, res) {
    try {
      let pathname = "/";
      try {
        pathname = new URL(req.url || "/", "http://localhost").pathname;
      } catch {
        pathname = "/";
      }
      const method = req.method || "GET";
      if (pathname === ROUTE_PREFIX + "/health") {
        if (method !== "GET") {
          sendJson(res, 405, { ok: false, error: "health requires GET" }, { Allow: "GET" });
          return;
        }
        sendJson(res, 200, { ok: true, plugin: PLUGIN_PACKAGE_NAME, version: PLUGIN_VERSION });
        return;
      }
      if (pathname === ROUTE_PREFIX + "/discover") {
        if (method !== "POST") {
          sendJson(res, 405, { ok: false, error: "discover requires POST" }, { Allow: "POST" });
          return;
        }
        const bodyResult = await readRequestBody(req, MAX_POST_BODY_BYTES);
        if (bodyResult.tooLarge) {
          sendJson(res, 413, { ok: false, error: "request body exceeds 64 KiB limit" }, { Connection: "close" });
          return;
        }
        if (bodyResult.error) {
          sendJson(res, 400, { ok: false, error: "could not read request body" });
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(bodyResult.text.trim().length === 0 ? "{}" : bodyResult.text);
        } catch {
          sendJson(res, 400, { ok: false, error: "request body is not valid JSON" });
          return;
        }
        const outcome = await runDiscover(parsed);
        sendJson(res, outcome && typeof outcome.status === "number" ? outcome.status : 200, outcome && outcome.body !== void 0 ? outcome.body : { ok: false, error: "discovery failed" });
        return;
      }
      sendJson(res, 404, { ok: false, error: "not found" });
    } catch {
      try {
        sendJson(res, 500, { ok: false, error: "internal server error" });
      } catch {
      }
    }
  };
}

// src/host/index.js
var name = PLUGIN_PACKAGE_NAME;
function lookupService(scoped, rootCtx, serviceName) {
  try {
    if (scoped && typeof scoped.get === "function") {
      const found = scoped.get(serviceName);
      if (found) return found;
    }
  } catch {
  }
  try {
    if (scoped && scoped[serviceName]) return scoped[serviceName];
  } catch {
  }
  try {
    if (rootCtx && typeof rootCtx.get === "function") {
      const found = rootCtx.get(serviceName);
      if (found) return found;
    }
  } catch {
  }
  return void 0;
}
function boundMethod(service, methodName) {
  try {
    return service && typeof service[methodName] === "function" ? service[methodName].bind(service) : void 0;
  } catch {
    return void 0;
  }
}
function apply(ctx, config) {
  const normalized = normalizeConfig(config);
  ctx.inject(["webServer", "llm"], (scoped) => {
    const webServer = lookupService(scoped, ctx, "webServer");
    const llmService = lookupService(scoped, ctx, "llm");
    const settingsService = lookupService(scoped, ctx, "settings");
    const credentialsService = lookupService(scoped, ctx, "credentials");
    if (!webServer || typeof webServer.register !== "function") return;
    const profileContext = lookupService(scoped, ctx, "profileContext");
    let installAnchorDir;
    try {
      if (profileContext && typeof profileContext.installAnchor === "string" && profileContext.installAnchor.length > 0) {
        installAnchorDir = dirname(profileContext.installAnchor);
      }
    } catch {
      installAnchorDir = void 0;
    }
    const deps = {
      llmDiscoverModels: boundMethod(llmService, "discoverModels"),
      listConfigurableProviders: boundMethod(llmService, "listConfigurableProviders"),
      settingsDescribe: boundMethod(settingsService, "describe"),
      credentialsResolve: boundMethod(credentialsService, "resolve"),
      getCatalogModels: createCatalogModelsGetter(installAnchorDir !== void 0 ? { installAnchorDir } : {}),
      config: normalized
    };
    const handler = createRouteHandler((payload) => runDiscovery(payload, deps));
    ctx.effect(() => {
      const disposeRoute = webServer.register({
        kind: "prefix",
        path: ROUTE_PREFIX,
        auth: "required",
        handler
      });
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (typeof disposeRoute === "function") disposeRoute();
      };
    }, "dsh-model-discovery-metadata: model discovery route");
  });
}
export {
  apply,
  name
};
