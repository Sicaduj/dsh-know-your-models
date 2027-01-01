/** HTTP handler for /dsh-know-your-models prefix routes. */

import { MAX_POST_BODY_BYTES, PLUGIN_PACKAGE_NAME, PLUGIN_VERSION, ROUTE_PREFIX } from './config.js'

const encoder = new TextEncoder()

export function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded || res.headersSent || res.destroyed) return
  const body = JSON.stringify(payload)
  const bytes = encoder.encode(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(bytes.byteLength),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve) => {
    let settled = false
    let total = 0
    const chunks = []
    const cleanup = () => {
      if (typeof req.off === 'function') {
        req.off('data', onData)
        req.off('end', onEnd)
        req.off('error', onError)
        req.off('aborted', onAborted)
      }
    }
    const finish = (value) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }
    const onData = (chunk) => {
      if (settled) return
      const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk
      const size = bytes.byteLength !== undefined ? bytes.byteLength : bytes.length
      total += size
      if (total > maxBytes) {
        finish({ tooLarge: true })
        if (typeof req.resume === 'function') req.resume()
        return
      }
      chunks.push(bytes)
    }
    const onEnd = () => {
      if (settled) return
      const all = new Uint8Array(total)
      let offset = 0
      for (const chunk of chunks) {
        const view = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk)
        all.set(view, offset)
        offset += view.byteLength
      }
      finish({ text: new TextDecoder().decode(all) })
    }
    const onError = (err) => finish({ error: err })
    const onAborted = () => finish({ error: new Error('request aborted') })

    const declared = Number(req.headers && req.headers['content-length'] !== undefined ? req.headers['content-length'] : NaN)
    if (Number.isFinite(declared) && declared > maxBytes) {
      finish({ tooLarge: true })
      if (typeof req.resume === 'function') req.resume()
      return
    }
    if (req.readableEnded) { onEnd(); return }
    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
    req.on('aborted', onAborted)
  })
}

export function createRouteHandler(runDiscover) {
  return async function handler(req, res) {
    try {
      let pathname = '/'
      try { pathname = new URL(req.url || '/', 'http://localhost').pathname } catch { pathname = '/' }
      const method = req.method || 'GET'

      if (pathname === ROUTE_PREFIX + '/health') {
        if (method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'health requires GET' }, { Allow: 'GET' })
          return
        }
        sendJson(res, 200, { ok: true, plugin: PLUGIN_PACKAGE_NAME, version: PLUGIN_VERSION })
        return
      }

      if (pathname === ROUTE_PREFIX + '/discover') {
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'discover requires POST' }, { Allow: 'POST' })
          return
        }
        const bodyResult = await readRequestBody(req, MAX_POST_BODY_BYTES)
        if (bodyResult.tooLarge) {
          sendJson(res, 413, { ok: false, error: 'request body exceeds 64 KiB limit' }, { Connection: 'close' })
          return
        }
        if (bodyResult.error) {
          sendJson(res, 400, { ok: false, error: 'could not read request body' })
          return
        }
        let parsed
        try {
          parsed = JSON.parse(bodyResult.text.trim().length === 0 ? '{}' : bodyResult.text)
        } catch {
          sendJson(res, 400, { ok: false, error: 'request body is not valid JSON' })
          return
        }
        const outcome = await runDiscover(parsed)
        sendJson(res, outcome && typeof outcome.status === 'number' ? outcome.status : 200, outcome && outcome.body !== undefined ? outcome.body : { ok: false, error: 'discovery failed' })
        return
      }

      sendJson(res, 404, { ok: false, error: 'not found' })
    } catch {
      try {
        sendJson(res, 500, { ok: false, error: 'internal server error' })
      } catch { /* response already closed */ }
    }
  }
}
