/** Browser plugin entrypoint: wraps the existing 'models' settings.section entry in place. */

import { createElement, useMemo, useSyncExternalStore } from 'react'
import { createClientRuntime } from './runtime.js'
import { wrapModelsTranslate } from './translate.js'

export const name = 'dsh-model-discovery-metadata'
export const inject = ['slots']

function unwrapTaggedComponent(component) {
  let current = component
  for (let depth = 0; depth < 16; depth++) {
    if (!current || current.__modelDiscoveryMetadata !== true) return current
    const next = current.__originalComponent
    if (typeof next !== 'function' || next === current) return current
    current = next
  }
  return current
}

function makeWrapperComponent(baseComponent, runtime) {
  function ModelDiscoverySectionWrapper(props) {
    useSyncExternalStore(runtime.versionSource.subscribe, runtime.versionSource.getSnapshot, runtime.versionSource.getSnapshot)
    const safeProps = props || {}
    const wrappedOps = useMemo(() => runtime.getWrappedOps(safeProps.operations), [safeProps.operations])
    const wrappedSchema = useMemo(() => runtime.getWrappedSchema(safeProps.schema), [safeProps.schema])
    const wrappedT = useMemo(() => wrapModelsTranslate(safeProps.t), [safeProps.t])
    if (typeof baseComponent !== 'function') return null
    const nextProps = typeof safeProps.t === 'function'
      ? { ...safeProps, operations: wrappedOps, schema: wrappedSchema, t: wrappedT }
      : { ...safeProps, operations: wrappedOps, schema: wrappedSchema }
    return createElement(baseComponent, nextProps)
  }
  ModelDiscoverySectionWrapper.__modelDiscoveryMetadata = true
  ModelDiscoverySectionWrapper.__originalComponent = baseComponent
  return ModelDiscoverySectionWrapper
}

export function apply(ctx, config) {
  void config
  const slots = ctx && ctx.slots ? ctx.slots : undefined
  if (!slots || typeof ctx.effect !== 'function') return

  const runtime = createClientRuntime()
  const wrappedEntries = new Map()
  let disposed = false

  const slotsEntriesOfSlot = typeof slots.entriesOfSlot === 'function' ? slots.entriesOfSlot.bind(slots) : undefined
  const slotsEntries = typeof slots.entries === 'function' ? slots.entries.bind(slots) : undefined
  const slotsSubscribe = typeof slots.subscribe === 'function' ? slots.subscribe.bind(slots) : undefined
  const slotsInject = typeof slots.inject === 'function' ? slots.inject.bind(slots) : undefined

  const findModelsEntry = () => {
    if (slotsEntriesOfSlot) {
      try {
        const winners = slotsEntriesOfSlot('settings.section')
        if (Array.isArray(winners)) {
          const found = winners.find(e => e && e.options && e.options.id === 'models')
          if (found) return found
        }
      } catch { /* fall back to entries() */ }
    }
    if (slotsEntries) {
      try {
        const all = slotsEntries('settings.section')
        if (Array.isArray(all)) return all.find(e => e && e.options && e.options.id === 'models')
      } catch { /* missing slot is non-fatal */ }
    }
    return undefined
  }

  const notifyChanged = () => {
    try {
      const core = slots._core
      const rec = core && core.records && typeof core.records.get === 'function'
        ? core.records.get('settings.section')
        : undefined
      if (core && rec && typeof core.markDirty === 'function') core.markDirty('settings.section', rec)
    } catch { /* internal _core is optional; versionSource still notifies */ }
    runtime.bumpVersion()
  }

  const ensureWrapped = () => {
    if (disposed) return
    try {
      const entry = findModelsEntry()
      if (!entry) return
      const current = entry.component
      if (current && current.__modelDiscoveryMetadata === true) {
        const ours = wrappedEntries.get(entry)
        if (ours && ours.wrapper === current) return
      }
      let base = current
      if (current && current.__modelDiscoveryMetadata === true) {
        base = unwrapTaggedComponent(current.__originalComponent || current)
      }
      if (typeof base !== 'function') return
      const wrapper = makeWrapperComponent(base, runtime)
      wrappedEntries.set(entry, { base, wrapper })
      entry.component = wrapper
      notifyChanged()
    } catch { /* never throw from reconciliation */ }
  }

  ctx.effect(() => {
    let unsubscribeSlots = () => {}
    let disposeInject
    // Wrap immediately when the entry is already present (the common immediate-tier case).
    ensureWrapped()
    if (slotsSubscribe) {
      try {
        const off = slotsSubscribe('settings.section', ensureWrapped)
        if (typeof off === 'function') unsubscribeSlots = off
      } catch { /* subscription optional */ }
    }
    if (slotsInject) {
      try {
        const dispose = slotsInject('settings.section', () => {
          ensureWrapped()
          return () => {}
        })
        if (typeof dispose === 'function') disposeInject = dispose
      } catch { /* inject seat optional in minimal hosts */ }
    }
    return () => {
      if (disposed) return
      disposed = true
      try { unsubscribeSlots() } catch { /* idempotent cleanup */ }
      try { if (disposeInject) disposeInject() } catch { /* idempotent cleanup */ }
      for (const [entry, info] of wrappedEntries) {
        try {
          if (entry.component === info.wrapper) entry.component = info.base
        } catch { /* entry removed by owner */ }
      }
      wrappedEntries.clear()
      notifyChanged()
    }
  }, 'dsh-model-discovery-metadata: wrap models settings section')
}
