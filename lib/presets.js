import { cleanCaption, truncateCaption } from './text.js'

const PRESETS = ['standard', 'error-screenshot', 'ui-layout']

const STANDARD_FIELDS = [
  'For standard use imageType for a short category, summary for the subject and layout, visibleText for readable text, and uncertain for any important unreadable detail. In visibleText preserve exact labels, values, units, and the order and grouping of list rows.',
  'Shape: {"preset":"standard","imageType":"...","summary":"...","visibleText":"...","uncertain":"..."}',
]
const ERROR_FIELDS = [
  'For error-screenshot copy the primary error verbatim in errorMessage, and record its file, line, and column only when visible and actually associated with the error.',
  'Use code for complete, readable code lines relevant to the error, prioritizing the reported line. Each entry is one line. Use null as its line number when the number is not visible. Preserve case, punctuation, and indentation. Do not reconstruct partly obscured lines; describe the missing area in uncertain.',
  'Shape: {"preset":"error-screenshot","errorMessage":"...","file":"...","line":null,"column":null,"code":[{"line":null,"text":"..."}],"uncertain":"...","summary":"..."}',
]
const UI_LAYOUT_FIELDS = [
  'For ui-layout use imageType for a short category (webpage UI, mobile screen, mockup, diagram, flowchart), layout as a compact semantic region tree using short tags like <header>, <sidebar-left>, <main>, <card>, or <footer/> to preserve hierarchy, alignment, and grouped items, style for notable colors, spacing, typography, states, or visual issues, visibleText for key headings, labels, list items, or node text, uncertain for unreadable details, and summary for a brief overview.',
  'Shape: {"preset":"ui-layout","imageType":"...","layout":"<sidebar-left> ...\\n<main> ...","style":"...","visibleText":"...","uncertain":"...","summary":"..."}',
]

export function presetPrompt(cfg) {
  if (cfg.preset === 'standard') return ['Set preset to "standard".', ...STANDARD_FIELDS]
  if (cfg.preset === 'error-screenshot') return ['Set preset to "error-screenshot".', ...ERROR_FIELDS]
  if (cfg.preset === 'ui-layout') return ['Set preset to "ui-layout".', ...UI_LAYOUT_FIELDS]
  return [
    'Choose "error-screenshot" when the image visibly shows a software error, failed test/build, stack trace, or editor diagnostic. Choose "ui-layout" when the image is primarily a UI layout, webpage/app styling view, mockup, wireframe, or diagram/flowchart where visual structure matters. Choose "standard" for other images, including code screenshots with no visible error or when the classification is unclear.',
    ...STANDARD_FIELDS,
    ...ERROR_FIELDS,
    ...UI_LAYOUT_FIELDS,
  ]
}

const LABELS = {
  en: {
    imageType: 'Image type', layout: 'Layout', style: 'Style', summary: 'Summary', visibleText: 'Visible text', errorMessage: 'Error',
    file: 'File', line: 'Error line', column: 'Error column', code: 'Code', uncertain: 'Unclear',
    omitted: 'Some fields omitted. Inspect the image for details.',
  },
  zh: {
    imageType: '图片类型', layout: '布局结构', style: '视觉样式', summary: '画面概况', visibleText: '可见文字', errorMessage: '错误原文',
    file: '文件', line: '报错行号', column: '报错列号', code: '可见代码', uncertain: '待核对',
    omitted: '部分字段已省略，细节请核对图片。',
  },
}

/** 验证并保存提取结果，再生成请求使用的精简文本。 */
export function parsePresetCaption(raw, cfg) {
  const content = cleanCaption(raw, 0)
  if (!content.startsWith('{')) return plainCaption(content, cfg)

  let value
  try {
    value = JSON.parse(content)
  } catch {
    throw new Error('invalid structured image description')
  }
  if (!PRESETS.includes(value.preset) || (cfg.preset !== 'auto' && value.preset !== cfg.preset)) {
    throw new Error('unexpected image description preset')
  }

  const { data, omitted } = formatPreset(value, cfg.language, cfg.maxStoredChars, false, false)
  if (omitted) data.truncated = true
  const text = renderCachedCaption({ data }, cfg) ?? ''
  if (text.length === 0) return plainCaption(content, cfg)
  return { data, text }
}

export function parsePlainCaption(raw, cfg) {
  return plainCaption(cleanCaption(raw, 0), cfg)
}

function plainCaption(content, cfg) {
  const sourceText = truncateCaption(content, cfg.maxStoredChars)
  const text = truncateCaption(sourceText, cfg.maxChars)
  return sourceText === text ? { text } : { text, sourceText }
}

export function renderCachedCaption(entry, cfg) {
  if (entry === undefined) return undefined
  const preview = typeof entry.text === 'string' ? entry.text : ''
  if (entry.textMaxChars === cfg.maxChars && preview) return preview
  if (PRESETS.includes(entry.data?.preset)) {
    const { text } = formatPreset(entry.data, cfg.language, cfg.maxChars, entry.data.truncated === true, true)
    if (text) return text
  }
  const source = typeof entry.sourceText === 'string' ? entry.sourceText : preview
  return truncateCaption(source, cfg.maxChars) || undefined
}

function formatPreset(value, language, maxChars, alreadyTruncated = false, compact = false) {
  const labels = language === 'zh' ? LABELS.zh : LABELS.en
  const data = { version: 1, preset: value.preset }
  const lines = []
  let usedChars = 0
  let omitted = alreadyTruncated
  const separator = () => lines.length > 0 ? 1 : 0
  const remaining = () => maxChars - usedChars - separator()
  function append(line) {
    if (remaining() < line.length) {
      omitted = true
      return false
    }
    usedChars += line.length + separator()
    lines.push(line)
    return true
  }
  function addField(key, field, abbreviate = false, cap = Infinity) {
    if (field === undefined) return
    const label = `${labels[key]}: `
    const room = Math.min(remaining() - label.length, cap)
    if (abbreviate && room > 1 && field.length > room) {
      field = field.slice(0, room - 1).trimEnd() + '…'
      omitted = true
    }
    if (append(label + field)) data[key] = field
  }

  if (value.preset === 'error-screenshot') {
    addField('errorMessage', readable(value.errorMessage))
    addField('file', readable(value.file))
    const line = positiveNumber(value.line)
    addField('line', line)
    addField('column', positiveNumber(value.column))
    const code = []
    for (const entry of readableCode(value.code, line)) {
      const label = entry.line === null ? labels.code : `${labels.code} ${entry.line}`
      if (append(`${label} | ${entry.text}`)) code.push(entry)
    }
    if (code.length > 0) data.code = code
    addField('uncertain', readable(value.uncertain), true)
    addField('summary', readable(value.summary), true)
  } else if (value.preset === 'ui-layout') {
    const visibleText = readable(value.visibleText)
    const layout = readable(value.layout)
    const style = readable(value.style)
    addField('imageType', readable(value.imageType))
    // 精简发送时优先保住可见文字与数值，同时给 layout 留出约 35% 预算避免互相挤掉。
    const textCap = compact && layout !== undefined ? Math.max(80, Math.floor(maxChars * 0.55)) : Infinity
    const layoutCap = compact && style !== undefined ? Math.max(60, Math.floor(maxChars * 0.35)) : Infinity
    addField('visibleText', visibleText, true, textCap)
    addField('layout', layout, true, layoutCap)
    addField('style', style, true)
    addField('uncertain', readable(value.uncertain), true)
    addField('summary', readable(value.summary), true)
  } else {
    addField('imageType', readable(value.imageType))
    addField('visibleText', readable(value.visibleText), true)
    addField('uncertain', readable(value.uncertain), true)
    addField('summary', readable(value.summary), true)
  }

  if (omitted && remaining() >= labels.omitted.length) append(labels.omitted)
  return { text: lines.join('\n'), data, omitted }
}

function readable(value) {
  if (typeof value === 'string') return value.trim().length > 0 ? value : undefined
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (Array.isArray(value)) {
    const items = value
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        if (typeof item === 'number' && Number.isFinite(item)) return String(item)
        if (item !== null && typeof item === 'object') {
          const parts = Object.entries(item)
            .map(([k, v]) => {
              const text = readable(v)
              return text === undefined ? '' : `${k}: ${text}`
            })
            .filter(Boolean)
          return parts.join(', ')
        }
        return ''
      })
      .filter(Boolean)
    return items.length > 0 ? items.join(' / ') : undefined
  }
  return undefined
}

function positiveNumber(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function readableCode(code, errorLine) {
  if (!Array.isArray(code)) return []
  const missingNumber = []
  const numbered = new Map()
  for (const entry of code) {
    const text = readable(entry?.text)
    if (text === undefined || /[\r\n]/u.test(text)) continue
    if (entry.line === null) {
      missingNumber.push({ line: null, text })
      continue
    }
    const line = positiveNumber(entry.line)
    if (line === undefined) continue
    // 同一个行号出现冲突的转录时，无法确认哪一条可以引用。
    if (!numbered.has(line)) numbered.set(line, text)
    else if (numbered.get(line) !== text) numbered.set(line, undefined)
  }
  const exact = [...numbered]
    .filter(([, text]) => text !== undefined)
    .map(([line, text]) => ({ line, text }))
    .sort((a, b) => Number(b.line === errorLine) - Number(a.line === errorLine) || a.line - b.line)
  return [...exact, ...missingNumber]
}
