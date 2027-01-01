/** Pure, browser-safe URL userinfo stripping and secret redaction helpers. */

const URL_USERINFO_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi
export const MIN_REDACT_SECRET_LENGTH = 4
export const MAX_ERROR_MESSAGE_LENGTH = 2000

/** Remove username/password userinfo from any scheme://user:pass@ URL in text. */
export function stripUrlUserinfo(text) {
  if (typeof text !== 'string') return ''
  return text.replace(URL_USERINFO_PATTERN, '$1')
}

function collectSecrets(secrets) {
  const set = new Set()
  if (!Array.isArray(secrets)) return []
  for (const item of secrets) {
    if (typeof item !== 'string') continue
    for (const candidate of [item, item.trim()]) {
      if (candidate.length < MIN_REDACT_SECRET_LENGTH) continue
      set.add(candidate)
      try {
        const encoded = encodeURIComponent(candidate)
        if (encoded.length >= MIN_REDACT_SECRET_LENGTH && encoded !== candidate) set.add(encoded)
      } catch { /* ignore malformed surrogate strings */ }
    }
  }
  return [...set].sort((a, b) => b.length - a.length)
}

/** Replace every occurrence of each secret (length >= 4) with '***'. */
export function redactSecrets(text, secrets = []) {
  if (typeof text !== 'string') return ''
  let out = text
  for (const secret of collectSecrets(secrets)) {
    if (out.includes(secret)) out = out.split(secret).join('***')
  }
  return out
}

/** Produce a clean, bounded, userinfo-stripped, secret-redacted error message. */
export function sanitizeErrorMessage(error, secrets = [], fallbackMessage = 'model discovery failed') {
  let raw = ''
  try {
    if (typeof error === 'string') raw = error
    else if (error !== null && typeof error === 'object' && typeof error.message === 'string') raw = error.message
    else if (error !== undefined && error !== null) raw = String(error)
  } catch {
    raw = ''
  }
  const cleaned = redactSecrets(stripUrlUserinfo(raw), secrets)
    .replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, MAX_ERROR_MESSAGE_LENGTH)
  return cleaned.length > 0 ? cleaned : fallbackMessage
}
