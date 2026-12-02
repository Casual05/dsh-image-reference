import assert from 'node:assert/strict'
import test from 'node:test'

import { captionSystemPrompt } from '../lib/caption.js'
import { readSettings } from '../lib/config.js'
import { parsePresetCaption, renderCachedCaption } from '../lib/presets.js'

function options(caption = {}) {
  return readSettings({ caption }).caption
}

test('自动识别在同一个提示中提供全部预设，手动选择只提供指定预设', () => {
  const automatic = captionSystemPrompt(options())
  assert.match(automatic, /Choose "error-screenshot"/u)
  assert.match(automatic, /Choose "ui-layout"/u)
  assert.match(automatic, /"visibleText"/u)
  assert.match(automatic, /"errorMessage"/u)
  assert.match(automatic, /"layout"/u)
  const standard = captionSystemPrompt(options({ preset: 'standard' }))
  assert.match(standard, /Set preset to "standard"/u)
  assert.doesNotMatch(standard, /"errorMessage"/u)
  const error = captionSystemPrompt(options({ preset: 'error-screenshot' }))
  assert.match(error, /Set preset to "error-screenshot"/u)
  assert.doesNotMatch(error, /"visibleText"/u)
  const ui = captionSystemPrompt(options({ preset: 'ui-layout' }))
  assert.match(ui, /Set preset to "ui-layout"/u)
  assert.match(ui, /"layout"/u)
  assert.doesNotMatch(ui, /"errorMessage"/u)
})

test('UI 布局预设保存布局结构与视觉样式', () => {
  const result = parsePresetCaption(JSON.stringify({
    preset: 'ui-layout', imageType: '流程图', layout: '上中下三层架构，左输入右输出',
    style: '蓝白配色，虚线箭头表示异步调用', visibleText: 'Client -> Gateway -> Worker',
    summary: '服务请求流转示意图',
  }), options({ language: 'zh', preset: 'ui-layout' }))
  assert.equal(result.data.preset, 'ui-layout')
  assert.equal(result.data.layout, '上中下三层架构，左输入右输出')
  assert.equal(result.data.style, '蓝白配色，虚线箭头表示异步调用')
  assert.match(result.text, /布局结构: 上中下三层架构/u)
  assert.match(result.text, /视觉样式: 蓝白配色/u)
})

test('标准预设把类型、概况和可见文字分别保存', () => {
  const result = parsePresetCaption(JSON.stringify({
    preset: 'standard', imageType: '仪表盘', summary: '显示队列情况', visibleText: 'Pending 23',
    uncertain: '右下角数字太小',
  }), options({ language: 'zh' }))
  assert.deepEqual(result.data, {
    version: 1, preset: 'standard', imageType: '仪表盘', summary: '显示队列情况', visibleText: 'Pending 23',
    uncertain: '右下角数字太小',
  })
  assert.match(result.text, /可见文字: Pending 23/u)
})

test('报错预设保存错误原文、位置和代码，优先显示报错行', () => {
  const screenshot = JSON.stringify({
    preset: 'error-screenshot', errorMessage: 'TypeError: Cannot read properties of undefined',
    file: 'src/list.ts', line: 17, column: 4,
    code: [{ line: 16, text: 'const result = []' }, { line: 17, text: '  items.map(renderItem)' }],
    uncertain: 'Line 18 is cropped.',
  })
  const result = parsePresetCaption('\n```json\n' + screenshot + '\n```\n', options())
  assert.equal(result.data.errorMessage, 'TypeError: Cannot read properties of undefined')
  assert.equal(result.data.file, 'src/list.ts')
  assert.equal(result.data.line, 17)
  assert.equal(result.data.column, 4)
  assert.deepEqual(result.data.code[0], { line: 17, text: '  items.map(renderItem)' })
  assert.match(result.text, /Code 17 \| {3}items\.map\(renderItem\)/u)
  assert.ok(result.text.indexOf('Code 17') < result.text.indexOf('Code 16'))
})

test('超出发送预算的报错原文仍保存，冲突行号和非法坐标仍丢弃', () => {
  const errorMessage = 'LONG_ERROR_'.repeat(30)
  const result = parsePresetCaption(JSON.stringify({
    preset: 'error-screenshot', errorMessage, line: 17, column: -3,
    code: [
      { line: 17, text: 'items.map(renderItem)' }, { line: 18, text: 'first' },
      { line: 18, text: 'conflicting' }, { line: 19, text: 'multi\nline' }, { line: null, text: 'return items' },
    ],
  }), options({ maxChars: 120 }))
  assert.ok(result.text.length <= 120)
  assert.equal(result.data.errorMessage, errorMessage)
  assert.equal(result.data.column, undefined)
  assert.deepEqual(result.data.code, [
    { line: 17, text: 'items.map(renderItem)' }, { line: null, text: 'return items' },
  ])
  assert.doesNotMatch(result.text, /LONG_ERROR|Code 18|Code 19/u)
  assert.ok(renderCachedCaption(result, options({ maxChars: 800 })).includes(errorMessage))
})

test('本地保存预算有上限，标准预设优先保留可见文字', () => {
  const visibleText = 'Total 93.1 GB\nRate 7.4 MB/s\nItem A | 281.8 KB | 08:05'
  const result = parsePresetCaption(JSON.stringify({
    preset: 'standard', summary: 'A lengthy layout description. '.repeat(30), visibleText,
  }), options({ maxChars: 80, maxStoredChars: 180 }))
  assert.equal(result.data.visibleText, visibleText)
  assert.equal(result.data.truncated, true)
  assert.ok(result.data.summary.length < 180)
  assert.ok(result.text.includes(visibleText))
  assert.ok(result.text.length <= 80)
})

test('非结构化回复可作说明，残缺 JSON 或预设不匹配不会存成有效结构', () => {
  assert.deepEqual(parsePresetCaption('A plain description', options()), { text: 'A plain description' })
  assert.throws(() => parsePresetCaption('{"preset":"error-screenshot"', options()), /invalid structured/u)
  assert.throws(() => parsePresetCaption('{"preset":"other"}', options()), /unexpected/u)
  assert.throws(() => parsePresetCaption('{"preset":"standard"}', options({ preset: 'error-screenshot' })), /unexpected/u)
})

test('字段返回数组时正常拼接保留，字段全空时降级保存原文而非报空', () => {
  const withArray = parsePresetCaption(JSON.stringify({
    preset: 'ui-layout',
    imageType: '游戏库页面',
    layout: ['<sidebar-left> Games(19)', '<main> Play | 3.4 hrs'],
    visibleText: ['Hollow Knight', 'Celeste', 'Hades'],
  }), options({ language: 'zh', preset: 'ui-layout' }))
  assert.match(withArray.data.visibleText, /Hollow Knight \/ Celeste \/ Hades/u)
  assert.match(withArray.text, /<sidebar-left> Games\(19\)/u)

  const emptyFields = parsePresetCaption(JSON.stringify({
    preset: 'ui-layout',
    extraNote: '模型用了未约定字段名',
  }), options({ language: 'zh', preset: 'ui-layout' }))
  assert.match(emptyFields.text, /extraNote/u)
})

test('ui-layout 精简发送时优先保住可见文字，不会被超长 layout 吃光预算', () => {
  const result = parsePresetCaption(JSON.stringify({
    preset: 'ui-layout',
    imageType: '游戏库页面',
    layout: '<sidebar-left> ' + '区域描述内容 '.repeat(90),
    style: '深蓝底色，绿色主按钮',
    visibleText: 'Grand Theft Auto V 增强版 / 69.2 小时 / 成就 17/77',
  }), options({ language: 'zh', preset: 'ui-layout', maxChars: 400 }))
  assert.ok(result.text.length <= 400)
  assert.match(result.text, /Grand Theft Auto V 增强版/u)
  assert.match(result.text, /69\.2 小时/u)
  assert.match(result.text, /布局结构: <sidebar-left>/u)
  assert.ok(result.data.layout.length > 400)
})
