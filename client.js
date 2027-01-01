window.__ModuleLoader__.load({ id: 'dsh-model-discovery-metadata', factory: function(require) { var module = { exports: {} }; var exports = module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.js
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);
var import_react = require("react");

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

// src/shared/base.js
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.prototype.toString.call(value) === "[object Object]";
}
function isPositiveInt(value) {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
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
function isValidWire(level, wire) {
  if (level === "off") return wire === null || typeof wire === "string" && wire.length > 0;
  return typeof wire === "string" && wire.length > 0;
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
function refilterReasoningEfforts(existingEfforts, api) {
  if (existingEfforts === void 0) return void 0;
  if (existingEfforts === false) return false;
  if (!isPlainObject(existingEfforts)) return false;
  if (api === GEMINI_API) {
    const out2 = {};
    for (const level of GEMINI_LEVELS) {
      if (Object.hasOwn(existingEfforts, level)) out2[level] = level;
    }
    return hasGeminiKey(out2) ? out2 : false;
  }
  const out = {};
  for (const level of THINKING_LEVELS) {
    if (!Object.hasOwn(existingEfforts, level)) continue;
    const wire = existingEfforts[level];
    if (isValidWire(level, wire)) out[level] = wire;
  }
  return hasNonOff(out) ? out : false;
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

// src/client/adopt.js
var MAX_SNAPSHOTS = 16;
var SNAPSHOT_TTL_MS = 30 * 60 * 1e3;
var PI_AI_NS = "llm-pi-ai";
var DEEPSEEK_NS = "llm-deepseek";
function isDeepSeekRow(row) {
  return isPlainObject(row) && ("inputModalities" in row || "systemPromptUpdate" in row || "toolUpdate" in row);
}
function looksLikeDeepSeekProfile(profile) {
  if (!isPlainObject(profile)) return false;
  return ["thinking", "reasoningEffort", "streamIdleTimeoutMs", "maxRequestFilesBytes", "imageOffloadByteQuantum", "fileUploadConcurrency"].some((k) => k in profile);
}
function normalizeBaseURL(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : void 0;
}
function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || !deepEqual(a[key], b[key])) return false;
  }
  return true;
}
function defaultIsPickerOpen() {
  try {
    if (typeof document === "undefined" || typeof document.querySelector !== "function") return false;
    if (document.querySelector('div[role="dialog"][class*="fetchDialog"]')) return true;
    return false;
  } catch {
    return false;
  }
}
function createAdoptionState(options) {
  const opts = options && typeof options === "object" ? options : {};
  return {
    snapshots: [],
    callSeq: 0,
    isPickerOpen: typeof opts.isPickerOpen === "function" ? opts.isPickerOpen : defaultIsPickerOpen
  };
}
function isSnapshotUsableAt(s, now) {
  return s !== null && typeof s === "object" && typeof s.seq === "number" && typeof s.createdAt === "number" && now - s.createdAt <= SNAPSHOT_TTL_MS && s.byId !== null && typeof s.byId === "object" && typeof s.byId.has === "function" && typeof s.byId.get === "function";
}
function pruneSnapshots(snapshots, now = Date.now(), maxCount = MAX_SNAPSHOTS) {
  if (!Array.isArray(snapshots)) return [];
  return snapshots.filter((s) => isSnapshotUsableAt(s, now)).sort((a, b) => b.seq - a.seq).slice(0, maxCount);
}
function addSnapshot(state, snapshot, now = Date.now()) {
  if (!snapshot || typeof snapshot !== "object") return;
  if (!snapshot.adoptedIds || typeof snapshot.adoptedIds.has !== "function" || typeof snapshot.adoptedIds.add !== "function") {
    snapshot.adoptedIds = /* @__PURE__ */ new Set();
  }
  state.snapshots = pruneSnapshots([...Array.isArray(state.snapshots) ? state.snapshots : [], snapshot], now, MAX_SNAPSHOTS);
}
function contextProviderFromPath(path) {
  if (!Array.isArray(path)) return void 0;
  let last = -1;
  for (let i = 0; i < path.length; i++) {
    if (path[i] === "providers") last = i;
  }
  if (last >= 0 && last + 1 < path.length) {
    const segment = path[last + 1];
    if (typeof segment === "string" && segment.length > 0) return segment;
  }
  return void 0;
}
function hasPiAiProfileMarkers(profile) {
  return isPlainObject(profile) && ("defaultInput" in profile || "modelOverrides" in profile || "compat" in profile || "api" in profile);
}
function selectSnapshot(snapshots, rows, context = {}, now = Date.now()) {
  if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(snapshots)) return null;
  const ctxNs = typeof context.ns === "string" && context.ns.length > 0 ? context.ns : void 0;
  if (ctxNs === DEEPSEEK_NS) return null;
  const profile = isPlainObject(context.profile) ? context.profile : void 0;
  if (looksLikeDeepSeekProfile(profile)) return null;
  const ctxBaseURL = profile ? normalizeBaseURL(profile.baseURL) : void 0;
  const path = Array.isArray(context.path) ? context.path : void 0;
  const pathHasProviders = Array.isArray(path) && path.includes("providers");
  const ctxProvider = contextProviderFromPath(path);
  const hasPriorRows = Array.isArray(context.priorRows);
  const priorIds = /* @__PURE__ */ new Set();
  if (hasPriorRows) {
    for (const p of context.priorRows) {
      if (isPlainObject(p) && typeof p.id === "string" && p.id.length > 0) priorIds.add(p.id);
    }
  }
  const rowIds = [];
  const seenRowIds = /* @__PURE__ */ new Set();
  for (const r of rows) {
    if (!isPlainObject(r) || isDeepSeekRow(r)) continue;
    if (typeof r.id !== "string" || r.id.length === 0 || seenRowIds.has(r.id)) continue;
    seenRowIds.add(r.id);
    rowIds.push(r.id);
  }
  if (rowIds.length === 0) return null;
  const newIds = hasPriorRows ? rowIds.filter((id) => !priorIds.has(id)) : [];
  let best = null;
  let bestScore = -1;
  for (const s of snapshots) {
    if (!isSnapshotUsableAt(s, now) || s.byId.size === 0) continue;
    const snapNs = typeof s.settingsNs === "string" ? s.settingsNs : void 0;
    if (snapNs === DEEPSEEK_NS) continue;
    const snapBase = normalizeBaseURL(s.baseURL);
    const baseURLMatch = ctxBaseURL !== void 0 && snapBase !== void 0 && ctxBaseURL === snapBase;
    const baseURLConflict = ctxBaseURL !== void 0 && snapBase !== void 0 && ctxBaseURL !== snapBase;
    if (baseURLConflict) continue;
    const snapProvider = typeof s.provider === "string" && s.provider.length > 0 ? s.provider : void 0;
    if (snapProvider !== void 0 && ctxProvider !== void 0 && snapProvider !== ctxProvider) continue;
    const providerMatch = snapProvider !== void 0 && ctxProvider !== void 0 && snapProvider === ctxProvider;
    const nsMatch = ctxNs !== void 0 && snapNs !== void 0 && ctxNs === snapNs;
    if (ctxNs !== void 0 && snapNs !== void 0 && ctxNs !== snapNs) {
      if (ctxNs !== PI_AI_NS && snapNs !== PI_AI_NS) continue;
      if (ctxNs === PI_AI_NS && snapNs !== PI_AI_NS) continue;
      const corroborated = pathHasProviders || providerMatch || baseURLMatch || snapProvider !== void 0 && snapProvider === ctxNs || hasPiAiProfileMarkers(profile);
      if (!corroborated) continue;
    }
    let overlap = 0;
    for (const id of rowIds) if (s.byId.has(id)) overlap += 1;
    if (overlap === 0) continue;
    let overlapNew = 0;
    if (hasPriorRows) {
      for (const id of newIds) if (s.byId.has(id)) overlapNew += 1;
      if (newIds.length > 0) {
        const required = Math.max(1, Math.floor(0.5 * newIds.length));
        if (overlapNew < required) continue;
      }
    } else {
      overlapNew = overlap;
    }
    const score = (providerMatch ? 1e5 : 0) + (baseURLMatch ? 2e4 : 0) + (nsMatch ? 5e3 : 0) + overlapNew * 200 + overlap * 10;
    if (best === null || score > bestScore || score === bestScore && s.seq > best.seq) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}
function enrichRowFromCandidate(row, candidate, api) {
  if (!isPlainObject(row) || isDeepSeekRow(row) || !isPlainObject(candidate)) return row;
  const out = { ...row };
  if (isPositiveInt(candidate.contextWindow)) out.contextWindow = candidate.contextWindow;
  if (isPositiveInt(candidate.maxTokens)) out.maxTokens = candidate.maxTokens;
  if (Array.isArray(candidate.inputModalities) && candidate.inputModalities.length > 0) {
    const input = toDshModalities(candidate.inputModalities);
    if (input !== void 0) out.input = input;
  }
  if ("reasoningEfforts" in candidate) {
    const efforts = refilterReasoningEfforts(candidate.reasoningEfforts, api);
    if (efforts === false || isPlainObject(efforts) && Object.keys(efforts).length > 0) {
      out.reasoningEfforts = efforts;
    }
  }
  const changed = Object.keys(out).length !== Object.keys(row).length || ["contextWindow", "maxTokens", "input", "reasoningEfforts"].some((key) => !deepEqual(out[key], row[key]));
  return changed ? out : row;
}
function targetApiFor(profile, snapshot) {
  return profile && typeof profile.api === "string" && profile.api.trim().length > 0 ? profile.api.trim() : typeof snapshot.api === "string" && snapshot.api.trim().length > 0 ? snapshot.api.trim() : "openai-completions";
}
function computeSetPathRows(rows, snapshot, profileObj, priorRows = []) {
  if (!Array.isArray(rows) || snapshot === null || typeof snapshot !== "object") return rows;
  const api = targetApiFor(profileObj, snapshot);
  const priorIds = /* @__PURE__ */ new Set();
  if (Array.isArray(priorRows)) {
    for (const p of priorRows) {
      if (isPlainObject(p) && typeof p.id === "string" && p.id.length > 0) priorIds.add(p.id);
    }
  }
  return rows.map((r) => {
    if (!isPlainObject(r) || typeof r.id !== "string" || r.id.length === 0) return r;
    if (isDeepSeekRow(r) || !snapshot.byId.has(r.id)) return r;
    const candidate = snapshot.byId.get(r.id);
    if (priorIds.has(r.id)) return enrichKeptRowFields(r, candidate, api);
    return enrichRowFromCandidate(r, candidate, api);
  });
}
function enrichKeptRowFields(row, candidate, api) {
  if (!isPlainObject(candidate)) return row;
  const out = { ...row };
  if (Array.isArray(candidate.inputModalities) && candidate.inputModalities.length > 0) {
    const input = toDshModalities(candidate.inputModalities);
    if (input !== void 0) out.input = input;
  }
  if ("reasoningEfforts" in candidate) {
    const efforts = refilterReasoningEfforts(candidate.reasoningEfforts, api);
    if (efforts === false || isPlainObject(efforts) && Object.keys(efforts).length > 0) {
      out.reasoningEfforts = efforts;
    }
  }
  const changed = Object.keys(out).length !== Object.keys(row).length || !deepEqual(out.input, row.input) || !deepEqual(out.reasoningEfforts, row.reasoningEfforts);
  return changed ? out : row;
}
function checkPickerOpen(state, options) {
  try {
    if (options && typeof options.isPickerOpen === "function") return Boolean(options.isPickerOpen());
    if (state && typeof state.isPickerOpen === "function") return Boolean(state.isPickerOpen());
    return Boolean(defaultIsPickerOpen());
  } catch {
    return false;
  }
}
function applySetPath(originalSchema, state, obj, path, value, options) {
  if (!(Array.isArray(path) && path.length === 1 && path[0] === "models" && Array.isArray(value))) {
    return originalSchema.setPath(obj, path, value);
  }
  if (!checkPickerOpen(state, options)) return originalSchema.setPath(obj, path, value);
  const priorRaw = typeof originalSchema.getPath === "function" ? safeGetModels(originalSchema, obj) : obj && obj.models;
  const priorRows = Array.isArray(priorRaw) ? priorRaw : [];
  const snapshot = selectSnapshot(state.snapshots, value, { profile: obj, path, priorRows }, Date.now());
  if (snapshot === null) return originalSchema.setPath(obj, path, value);
  const outRows = computeSetPathRows(value, snapshot, obj, priorRows);
  return originalSchema.setPath(obj, path, outRows);
}
function safeGetModels(originalSchema, obj) {
  try {
    return originalSchema.getPath(obj, ["models"]);
  } catch {
    return isPlainObject(obj) ? obj.models : void 0;
  }
}
function enrichCreateRows(state, ns, path, rows, profile) {
  const snapshot = selectSnapshot(state.snapshots, rows, { ns, path, profile }, Date.now());
  if (snapshot === null) return rows;
  const api = targetApiFor(profile, snapshot);
  let changed = false;
  const outRows = rows.map((r) => {
    if (!isPlainObject(r) || typeof r.id !== "string" || r.id.length === 0) return r;
    if (isDeepSeekRow(r) || !snapshot.byId.has(r.id)) return r;
    if (snapshot.adoptedIds.has(r.id)) return r;
    const candidate = snapshot.byId.get(r.id);
    snapshot.adoptedIds.add(r.id);
    if (!isPlainObject(candidate) || !("reasoningEfforts" in candidate)) return r;
    if (Object.prototype.hasOwnProperty.call(r, "reasoningEfforts")) return r;
    const efforts = refilterReasoningEfforts(candidate.reasoningEfforts, api);
    if (efforts === false || isPlainObject(efforts) && Object.keys(efforts).length > 0) {
      changed = true;
      return { ...r, reasoningEfforts: efforts };
    }
    return r;
  });
  return changed ? outRows : rows;
}
function applyWriteSettingsOps(state, ns, ops) {
  if (!Array.isArray(ops) || ns === DEEPSEEK_NS) return ops;
  let anyChanged = false;
  const nextOps = ops.map((op) => {
    if (!isPlainObject(op) || op.op !== "set") return op;
    const isProfileTarget = isPlainObject(op.value) && Array.isArray(op.value.models) && !looksLikeDeepSeekProfile(op.value) && (ns === PI_AI_NS || Array.isArray(op.path) && op.path.includes("providers"));
    if (isProfileTarget) {
      const newModels = enrichCreateRows(state, ns, op.path, op.value.models, op.value);
      if (newModels === op.value.models) return op;
      anyChanged = true;
      return { ...op, value: { ...op.value, models: newModels } };
    }
    return op;
  });
  return anyChanged ? nextOps : ops;
}
function getOrCreateCached(cache, key, factory) {
  const cacheable = typeof key === "object" && key !== null || typeof key === "function";
  if (!cacheable) return factory(key);
  let value = cache.get(key);
  if (value === void 0) {
    value = factory(key);
    cache.set(key, value);
  }
  return value;
}

// src/client/discovery.js
var DISCOVER_PATH = "dsh-model-discovery/discover";
var DEFAULT_PROTOCOL = "openai-completions";
function isMountInitProbeRequest(request) {
  return isPlainObject(request) && request.provider !== void 0 && request.provider !== null && request.baseURL === void 0 && request.api === void 0 && request.apiKey === void 0;
}
function defaultDiscoverEndpoint() {
  try {
    const base = typeof document !== "undefined" && typeof document.baseURI === "string" ? document.baseURI : "http://127.0.0.1:3080/";
    return new URL(DISCOVER_PATH, base).href;
  } catch {
    return "/dsh-model-discovery/discover";
  }
}
function cleanCandidate(item) {
  if (!isPlainObject(item) || typeof item.id !== "string" || item.id.length === 0) return null;
  const out = { id: item.id };
  if (typeof item.name === "string" && item.name.length > 0) out.name = item.name;
  if (isPositiveInt(item.contextWindow)) out.contextWindow = item.contextWindow;
  if (isPositiveInt(item.maxTokens)) out.maxTokens = item.maxTokens;
  if (Array.isArray(item.inputModalities)) {
    const input = toDshModalities(item.inputModalities);
    if (input !== void 0) out.inputModalities = input;
  }
  if ("reasoningEfforts" in item && (item.reasoningEfforts === false || isPlainObject(item.reasoningEfforts))) {
    out.reasoningEfforts = item.reasoningEfforts;
    if (isPlainObject(item.reasoningEfforts)) {
      out.reasoningLevels = Array.isArray(item.reasoningLevels) ? item.reasoningLevels.filter((l) => typeof l === "string") : Object.keys(item.reasoningEfforts);
    }
  }
  return out;
}
function readUserActivationIsActive(isUserGesture) {
  try {
    if (typeof isUserGesture === "function") {
      const value = isUserGesture();
      return typeof value === "boolean" ? value : void 0;
    }
    const nav = typeof globalThis !== "undefined" ? globalThis.navigator : void 0;
    const ua = nav && nav.userActivation ? nav.userActivation : void 0;
    if (ua && typeof ua.isActive === "boolean") return ua.isActive;
  } catch {
  }
  return void 0;
}
function createDiscoverModels({ originalOperations, state, seenInitProbes, fetchImpl, endpoint, isUserGesture }) {
  const seen = seenInitProbes || /* @__PURE__ */ new Set();
  return async function discoverModels(settingsNs, request) {
    const apiKeyForRedact = request && typeof request.apiKey === "string" ? request.apiKey : void 0;
    const probeKey = String(settingsNs) + "\0" + String(request && request.provider);
    if (isMountInitProbeRequest(request)) {
      const uaIsActive = readUserActivationIsActive(isUserGesture);
      const treatAsMountProbe = typeof uaIsActive === "boolean" ? !uaIsActive : !seen.has(probeKey);
      seen.add(probeKey);
      if (treatAsMountProbe) {
        try {
          return await originalOperations.discoverModels(settingsNs, request);
        } catch (error) {
          return { kind: "refused", message: sanitizeErrorMessage(error, [apiKeyForRedact], "model discovery failed") };
        }
      }
    }
    const seq = ++state.callSeq;
    const createdAt = Date.now();
    const req = isPlainObject(request) ? request : {};
    const cleanFields = {};
    for (const field of ["provider", "baseURL", "api", "apiKey"]) {
      if (typeof req[field] === "string" && (field !== "baseURL" || req[field].trim().length > 0)) {
        cleanFields[field] = req[field];
      }
    }
    const payload = {
      ...typeof settingsNs === "string" && settingsNs.length > 0 ? { settingsNs } : {},
      ...cleanFields
    };
    let answer;
    let answerApi;
    try {
      const url = typeof endpoint === "string" && endpoint.length > 0 ? endpoint : defaultDiscoverEndpoint();
      const doFetch = typeof fetchImpl === "function" ? fetchImpl : (u, init) => fetch(u, init);
      const response = await doFetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (data && data.ok === true && Array.isArray(data.models)) {
        const models = [];
        const ids = /* @__PURE__ */ new Set();
        for (const raw of data.models) {
          const c = cleanCandidate(raw);
          if (c === null || ids.has(c.id)) continue;
          ids.add(c.id);
          models.push(c);
        }
        answer = { kind: "found", models };
        if (typeof data.api === "string" && data.api.trim().length > 0) answerApi = data.api.trim();
      } else if (data && typeof data.error === "string") {
        answer = { kind: "refused", message: redactSecrets(data.error, [apiKeyForRedact]) || "model discovery was refused" };
      } else {
        const status = response && typeof response.status === "number" ? response.status : 0;
        answer = { kind: "refused", message: "Model discovery request failed (HTTP " + String(status) + ")." };
      }
    } catch (error) {
      answer = { kind: "refused", message: sanitizeErrorMessage(error, [apiKeyForRedact], "Model discovery request failed.") };
    }
    if (answer.kind === "found" && answer.models.length > 0) {
      const byId = /* @__PURE__ */ new Map();
      for (const m of answer.models) {
        if (!byId.has(m.id)) byId.set(m.id, m);
      }
      const api = answerApi !== void 0 ? answerApi : typeof req.api === "string" && req.api.trim().length > 0 ? req.api.trim() : DEFAULT_PROTOCOL;
      const baseURL = typeof req.baseURL === "string" && req.baseURL.trim().length > 0 ? req.baseURL.trim() : void 0;
      const provider = typeof req.provider === "string" && req.provider.length > 0 ? req.provider : void 0;
      addSnapshot(state, {
        settingsNs: typeof settingsNs === "string" ? settingsNs : "",
        api,
        ...baseURL !== void 0 ? { baseURL } : {},
        ...provider !== void 0 ? { provider } : {},
        byId,
        seq,
        createdAt,
        adoptedIds: /* @__PURE__ */ new Set()
      }, Date.now());
    }
    return answer;
  };
}

// src/client/runtime.js
function createClientRuntime(options = {}) {
  const state = createAdoptionState(options);
  const opsCache = /* @__PURE__ */ new WeakMap();
  const schemaCache = /* @__PURE__ */ new WeakMap();
  const versionBox = { value: 0 };
  const listeners = /* @__PURE__ */ new Set();
  const versionSource = {
    getSnapshot() {
      return versionBox.value;
    },
    subscribe(listener) {
      if (typeof listener !== "function") return () => {
      };
      listeners.add(listener);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        listeners.delete(listener);
      };
    }
  };
  const bumpVersion = () => {
    versionBox.value += 1;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  };
  const getWrappedOps = (originalOperations) => getOrCreateCached(opsCache, originalOperations, (orig) => {
    const target = orig !== null && (typeof orig === "object" || typeof orig === "function") ? orig : {};
    const seenInitProbes = /* @__PURE__ */ new Set();
    return {
      ...target,
      discoverModels: createDiscoverModels({
        originalOperations: target,
        state,
        seenInitProbes,
        fetchImpl: options.fetchImpl,
        endpoint: options.endpoint,
        isUserGesture: options.isUserGesture
      }),
      writeSettings: async (ns, ops, expectedRevision) => {
        try {
          const nextOps = applyWriteSettingsOps(state, ns, ops);
          if (typeof target.writeSettings !== "function") return { kind: "refused", message: "settings writer is unavailable" };
          return await target.writeSettings(ns, nextOps, expectedRevision);
        } catch (error) {
          return { kind: "refused", message: sanitizeErrorMessage(error, [], "settings write failed") };
        }
      }
    };
  });
  const getWrappedSchema = (originalSchema) => getOrCreateCached(schemaCache, originalSchema, (orig) => {
    const target = orig !== null && (typeof orig === "object" || typeof orig === "function") ? orig : {};
    return {
      ...target,
      setPath: (obj, path, value) => applySetPath(target, state, obj, path, value)
    };
  });
  return { state, opsCache, schemaCache, versionSource, bumpVersion, getWrappedOps, getWrappedSchema };
}

// src/client/translate.js
function wrapModelsTranslate(t) {
  if (typeof t !== "function") return t;
  return function modelsDiscoveryTranslate(key, ...rest) {
    const base = t(key, ...rest);
    if (key !== "fetchDescription") return base;
    if (typeof base !== "string" || base.length === 0) return base;
    const isZh = t("fetchModels") === "\u83B7\u53D6\u53EF\u7528\u6A21\u578B";
    const adoptLabel = t("fetchAdopt");
    const applyLabel = t("apply");
    const createLabel = t("create");
    const suffix = isZh ? " \u4F7F\u7528\u672C\u63D2\u4EF6\u540E\uFF0C" + adoptLabel + "\u4F1A\u5C06\u672C\u6B21\u83B7\u53D6\u7684\u4E0A\u4E0B\u6587\u7A97\u53E3\u4E0E\u6700\u5927\u8F93\u51FA\u5199\u5165\u65B0\u589E\u884C\uFF0C\u5E76\u66F4\u65B0\u6240\u6709\u52FE\u9009\u6A21\u578B\u884C\u7684\u8F93\u5165\u7C7B\u578B\u4E0E\u63A8\u7406\u7B49\u7EA7\uFF08\u5DF2\u5B58\u5728\u884C\u7684\u5BB9\u91CF\u4FDD\u6301\u4E0D\u53D8\uFF0C\u4EC5\u4FEE\u6539\u8349\u7A3F\uFF09\u3002\u5C55\u5F00\u884C\u53EF\u67E5\u770B\u6216\u8C03\u6574\uFF0C\u518D\u901A\u8FC7" + applyLabel + "\u6216" + createLabel + "\u5199\u5165\u8BBE\u7F6E\u3002" : " " + adoptLabel + " applies fetched context window and max output to newly added rows, and updates input types and reasoning levels on all checked listed rows, in the draft (existing row capacities stay as set). Expand rows to review or edit before " + applyLabel + " or " + createLabel + " saves.";
    return base + suffix;
  };
}

// src/client/index.js
var name = "dsh-model-discovery-metadata";
var inject = ["slots"];
function unwrapTaggedComponent(component) {
  let current = component;
  for (let depth = 0; depth < 16; depth++) {
    if (!current || current.__modelDiscoveryMetadata !== true) return current;
    const next = current.__originalComponent;
    if (typeof next !== "function" || next === current) return current;
    current = next;
  }
  return current;
}
function makeWrapperComponent(baseComponent, runtime) {
  function ModelDiscoverySectionWrapper(props) {
    (0, import_react.useSyncExternalStore)(runtime.versionSource.subscribe, runtime.versionSource.getSnapshot, runtime.versionSource.getSnapshot);
    const safeProps = props || {};
    const wrappedOps = (0, import_react.useMemo)(() => runtime.getWrappedOps(safeProps.operations), [safeProps.operations]);
    const wrappedSchema = (0, import_react.useMemo)(() => runtime.getWrappedSchema(safeProps.schema), [safeProps.schema]);
    const wrappedT = (0, import_react.useMemo)(() => wrapModelsTranslate(safeProps.t), [safeProps.t]);
    if (typeof baseComponent !== "function") return null;
    const nextProps = typeof safeProps.t === "function" ? { ...safeProps, operations: wrappedOps, schema: wrappedSchema, t: wrappedT } : { ...safeProps, operations: wrappedOps, schema: wrappedSchema };
    return (0, import_react.createElement)(baseComponent, nextProps);
  }
  ModelDiscoverySectionWrapper.__modelDiscoveryMetadata = true;
  ModelDiscoverySectionWrapper.__originalComponent = baseComponent;
  return ModelDiscoverySectionWrapper;
}
function apply(ctx, config) {
  void config;
  const slots = ctx && ctx.slots ? ctx.slots : void 0;
  if (!slots || typeof ctx.effect !== "function") return;
  const runtime = createClientRuntime();
  const wrappedEntries = /* @__PURE__ */ new Map();
  let disposed = false;
  const slotsEntriesOfSlot = typeof slots.entriesOfSlot === "function" ? slots.entriesOfSlot.bind(slots) : void 0;
  const slotsEntries = typeof slots.entries === "function" ? slots.entries.bind(slots) : void 0;
  const slotsSubscribe = typeof slots.subscribe === "function" ? slots.subscribe.bind(slots) : void 0;
  const slotsInject = typeof slots.inject === "function" ? slots.inject.bind(slots) : void 0;
  const findModelsEntry = () => {
    if (slotsEntriesOfSlot) {
      try {
        const winners = slotsEntriesOfSlot("settings.section");
        if (Array.isArray(winners)) {
          const found = winners.find((e) => e && e.options && e.options.id === "models");
          if (found) return found;
        }
      } catch {
      }
    }
    if (slotsEntries) {
      try {
        const all = slotsEntries("settings.section");
        if (Array.isArray(all)) return all.find((e) => e && e.options && e.options.id === "models");
      } catch {
      }
    }
    return void 0;
  };
  const notifyChanged = () => {
    try {
      const core = slots._core;
      const rec = core && core.records && typeof core.records.get === "function" ? core.records.get("settings.section") : void 0;
      if (core && rec && typeof core.markDirty === "function") core.markDirty("settings.section", rec);
    } catch {
    }
    runtime.bumpVersion();
  };
  const ensureWrapped = () => {
    if (disposed) return;
    try {
      const entry = findModelsEntry();
      if (!entry) return;
      const current = entry.component;
      if (current && current.__modelDiscoveryMetadata === true) {
        const ours = wrappedEntries.get(entry);
        if (ours && ours.wrapper === current) return;
      }
      let base = current;
      if (current && current.__modelDiscoveryMetadata === true) {
        base = unwrapTaggedComponent(current.__originalComponent || current);
      }
      if (typeof base !== "function") return;
      const wrapper = makeWrapperComponent(base, runtime);
      wrappedEntries.set(entry, { base, wrapper });
      entry.component = wrapper;
      notifyChanged();
    } catch {
    }
  };
  ctx.effect(() => {
    let unsubscribeSlots = () => {
    };
    let disposeInject;
    ensureWrapped();
    if (slotsSubscribe) {
      try {
        const off = slotsSubscribe("settings.section", ensureWrapped);
        if (typeof off === "function") unsubscribeSlots = off;
      } catch {
      }
    }
    if (slotsInject) {
      try {
        const dispose = slotsInject("settings.section", () => {
          ensureWrapped();
          return () => {
          };
        });
        if (typeof dispose === "function") disposeInject = dispose;
      } catch {
      }
    }
    return () => {
      if (disposed) return;
      disposed = true;
      try {
        unsubscribeSlots();
      } catch {
      }
      try {
        if (disposeInject) disposeInject();
      } catch {
      }
      for (const [entry, info] of wrappedEntries) {
        try {
          if (entry.component === info.wrapper) entry.component = info.base;
        } catch {
        }
      }
      wrappedEntries.clear();
      notifyChanged();
    };
  }, "dsh-model-discovery-metadata: wrap models settings section");
}
return module.exports; } });
