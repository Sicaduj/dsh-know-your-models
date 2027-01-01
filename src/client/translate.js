/**
 * Localized Models translation passthrough that clarifies Update-list adoption in the
 * stock picker description ('fetchDescription') only. Pure stock UI text via `t` — no DOM/CSS.
 * Non-fetchDescription keys (and non-string/empty descriptions) pass through unchanged.
 */

export function wrapModelsTranslate(t) {
  if (typeof t !== 'function') return t
  return function modelsDiscoveryTranslate(key, ...rest) {
    const base = t(key, ...rest)
    if (key !== 'fetchDescription') return base
    if (typeof base !== 'string' || base.length === 0) return base
    const isZh = t('fetchModels') === '获取可用模型'
    const adoptLabel = t('fetchAdopt')
    const applyLabel = t('apply')
    const createLabel = t('create')
    const suffix = isZh
      ? ' ' + '使用本插件后，' + adoptLabel + '会将本次获取的上下文窗口与最大输出写入新增行，并更新所有勾选模型行的输入类型与推理等级（已存在行的容量保持不变，仅修改草稿）。展开行可查看或调整，再通过' + applyLabel + '或' + createLabel + '写入设置。'
      : ' ' + adoptLabel + ' applies fetched context window and max output to newly added rows, and updates input types and reasoning levels on all checked listed rows, in the draft (existing row capacities stay as set). Expand rows to review or edit before ' + applyLabel + ' or ' + createLabel + ' saves.'
    return base + suffix
  }
}
