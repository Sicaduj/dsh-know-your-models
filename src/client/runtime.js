/** Shared per-apply client runtime: stable WeakMap-cached wrappers, snapshots, and version source. */

import { sanitizeErrorMessage } from '../shared/redact.js'
import { applySetPath, applyWriteSettingsOps, createAdoptionState, getOrCreateCached } from './adopt.js'
import { createDiscoverModels } from './discovery.js'

export function createClientRuntime(options = {}) {
  const state = createAdoptionState(options)
  const opsCache = new WeakMap()
  const schemaCache = new WeakMap()
  const versionBox = { value: 0 }
  const listeners = new Set()
  const versionSource = {
    getSnapshot() { return versionBox.value },
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {}
      listeners.add(listener)
      let active = true
      return () => {
        if (!active) return
        active = false
        listeners.delete(listener)
      }
    },
  }

  const bumpVersion = () => {
    versionBox.value += 1
    for (const listener of [...listeners]) {
      try { listener() } catch { /* one listener cannot block others */ }
    }
  }

  const getWrappedOps = (originalOperations) => getOrCreateCached(opsCache, originalOperations, (orig) => {
    const target = orig !== null && (typeof orig === 'object' || typeof orig === 'function') ? orig : {}
    const seenInitProbes = new Set()
    return {
      ...target,
      discoverModels: createDiscoverModels({
        originalOperations: target,
        state,
        seenInitProbes,
        fetchImpl: options.fetchImpl,
        endpoint: options.endpoint,
        isUserGesture: options.isUserGesture,
      }),
      writeSettings: async (ns, ops, expectedRevision) => {
        try {
          const nextOps = applyWriteSettingsOps(state, ns, ops)
          if (typeof target.writeSettings !== 'function') return { kind: 'refused', message: 'settings writer is unavailable' }
          return await target.writeSettings(ns, nextOps, expectedRevision)
        } catch (error) {
          return { kind: 'refused', message: sanitizeErrorMessage(error, [], 'settings write failed') }
        }
      },
    }
  })

  const getWrappedSchema = (originalSchema) => getOrCreateCached(schemaCache, originalSchema, (orig) => {
    const target = orig !== null && (typeof orig === 'object' || typeof orig === 'function') ? orig : {}
    return {
      ...target,
      setPath: (obj, path, value) => applySetPath(target, state, obj, path, value)
    }
  })

  return { state, opsCache, schemaCache, versionSource, bumpVersion, getWrappedOps, getWrappedSchema }
}
