import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const clientPath = fileURLToPath(new URL('../lib/client.js', import.meta.url))
const source = fs.readFileSync(clientPath, 'utf8')

/** image-once 的客户端 token 白名单；新增 token 前先确认它由 DSH theme 定义。 */
const TOKEN_ALLOWLIST = new Set([
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-label-tertiary',
  '--dsw-alias-border-l2',
  '--dsw-alias-border-l3',
  '--dsw-alias-border-l4',
  '--dsw-alias-bg-layer-3',
  '--dsw-alias-bg-module-platform',
  '--dsw-alias-interactive-bg-hover',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-business-primary',
  '--dsw-alias-brand-primary',
  '--dsw-alias-switch-thumb',
  '--dsw-alias-label-primary-foreground',
  '--dsw-radius-sm',
  '--dsw-radius-md',
  '--dsw-focus-ring-width',
  '--dsw-focus-ring-color',
  '--ds-font-family-code',
])

test('bundle 使用平台闭包工厂与正确的注册 key', () => {
  assert.match(source, /window\.__ModuleLoader__\.load\(/u)
  assert.match(source, /dsh-image-reference#image-reference/u)
  assert.match(source, /plugins\.row\.config/u)
})

test('CSS 只使用白名单 token，且没有颜色字面量', () => {
  const cssStart = source.indexOf('const CSS = [')
  const cssEnd = source.indexOf("].join('')", cssStart)
  assert.ok(cssStart >= 0 && cssEnd > cssStart, '找不到 CSS 块')
  const css = source.slice(cssStart, cssEnd)

  const tokens = [...css.matchAll(/var\((--[a-zA-Z0-9-]+)/gu)].map((match) => match[1])
  for (const token of tokens) {
    assert.equal(TOKEN_ALLOWLIST.has(token), true, `未登记的 CSS token: ${token}`)
  }

  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u, 'CSS 不应出现十六进制颜色')
  assert.doesNotMatch(css, /\brgba?\(/u, 'CSS 不应出现 rgb()/rgba()')
  assert.doesNotMatch(css, /\bhsla?\(/u, 'CSS 不应出现 hsl()/hsla()')
})

test('zh / en 字典键对齐', () => {
  const zhStart = source.indexOf('const zh = {')
  const enStart = source.indexOf('const en = {')
  const zhEnd = source.indexOf('\n    }', zhStart)
  const enEnd = source.indexOf('\n    }', enStart)
  assert.ok(zhStart >= 0 && enStart > zhStart && zhEnd > zhStart && enEnd > enStart)

  const keysOf = (block) => [...block.matchAll(/^\s{6}([A-Za-z0-9_]+):/gmu)].map((match) => match[1]).sort()
  const zhKeys = keysOf(source.slice(zhStart, zhEnd))
  const enKeys = keysOf(source.slice(enStart, enEnd))

  assert.ok(zhKeys.length > 10, 'zh 字典键太少')
  assert.deepEqual(zhKeys, enKeys)
})

test('bundle 能在最小 React / 窗口环境下加载并注册卡片', () => {
  let definition
  const context = {
    window: {
      __ModuleLoader__: {
        load: (value) => { definition = value },
      },
    },
    console,
    Symbol,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Math,
    Date,
    JSON,
    Promise,
    Error,
    RegExp,
    Map,
    Set,
    setTimeout,
    clearTimeout,
  }
  vm.createContext(context)
  vm.runInContext(source, context)

  assert.ok(definition, 'bundle 没有调用 __ModuleLoader__.load')
  assert.equal(definition.id, 'dsh-image-reference')

  const fakeReact = {
    // 函数组件立即调用，让断言能走到表单内部；宿主元素保留 { args } 形态。
    createElement: (kind, props, ...children) => (typeof kind === 'function'
      ? kind({ ...props, children })
      : { args: [kind, props, ...children] }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
  }
  const api = definition.factory((id) => {
    if (id === 'react') return fakeReact
    throw new Error(`unexpected require: ${id}`)
  })

  assert.equal(api.name, 'dsh-image-reference')
  assert.deepEqual([...api.inject], ['slots', 'locale', 'remote', 'remote.llm'])
  assert.equal(typeof api.apply, 'function')

  const slots = []
  const tabTypes = []
  const injected = []
  const fakeCtx = {
    effect: (fn) => fn(),
    locale: { register: () => {} },
    inject: (deps, callback) => { injected.push({ deps, callback }); return () => {} },
    sidebarRightTabs: { register: (definition) => { tabTypes.push(definition); return () => {} } },
    slots: {
      inject: (_name, fn) => fn(),
      register: (options, component) => { slots.push({ options, component }) },
    },
    remote: {},
    configForms: {
      describe: () => ({
        getSnapshot: () => ({
          status: 'ready',
          view: { namespaces: [{ ns: 'image-reference' }], writable: true, hasDocument: true },
          error: null,
        }),
        subscribe: () => () => {},
        ensure: () => Promise.resolve(),
      }),
      get: () => ({
        getSnapshot: () => ({ status: 'ready', value: {}, base: {}, user: {}, revision: 3, writable: true }),
        subscribe: () => () => {},
        mutate: () => Promise.resolve(true),
      }),
    },
  }
  api.apply(fakeCtx)

  // settings.section 走条件注入：configForms 到达之后才注册。
  const configInject = injected.find((entry) => entry.deps[0] === 'configForms')
  assert.ok(configInject, '没有请求 configForms 条件注入')
  configInject.callback({ configForms: fakeCtx.configForms, slots: fakeCtx.slots, effect: (fn) => fn() })

  const slot = slots.find((entry) => entry.options.name === 'plugins.row.config')
  const tabSlot = slots.find((entry) => entry.options.name === 'conversation.view')
  const sectionSlot = slots.find((entry) => entry.options.name === 'settings.section')
  assert.ok(slot, '没有注册 plugins.row.config 槽')
  assert.equal(slot.options.key, 'dsh-image-reference#image-reference')
  assert.equal(slot.options.locale, 'dsh-image-reference')
  assert.equal(typeof slot.component, 'function')

  assert.ok(tabSlot, '没有注册 conversation.view 槽')
  assert.equal(tabSlot.options.id, 'image-reference')
  assert.equal(tabSlot.options.locale, 'dsh-image-reference')
  assert.equal(typeof tabSlot.component, 'function')
  assert.equal(tabSlot.options.label((k) => k), 'tabLabel')
  const dashTree = tabSlot.component({ sessionId: 's1', t: (key) => key })
  assert.ok(dashTree !== undefined)

  const initialState = fakeReact.useState
  const ttft = { fullAvgMs: 100, steadyAvgMs: 300, estimateCount: 3, estimatedSavedMs: -600, deltaMs: -200, reductionPct: -200 }
  fakeReact.useState = (value) => {
    fakeReact.useState = initialState
    return [{ session: { ttft, images: [], replaced: 3 } }, () => {}]
  }
  const slower = tabSlot.component({ sessionId: 's1', t: (key, args) => key + (args?.time ?? args?.delta ?? '') })
  assert.match(JSON.stringify(slower), /dashTtftAdded600 ms/u)
  assert.match(JSON.stringify(slower), /dashTtftSlower200 ms/u)

  assert.ok(sectionSlot, '没有注册 settings.section 槽')
  assert.equal(sectionSlot.options.id, 'image-reference')
  assert.equal(sectionSlot.options.order, 32)
  assert.equal(sectionSlot.options.locale, 'dsh-image-reference')
  assert.equal(typeof sectionSlot.component, 'function')
  assert.equal(sectionSlot.options.label((k) => k), 'sectionNav')
  assert.ok(sectionSlot.component({ t: (key) => key }) !== undefined)

  // 渲染 summary 视图（不涉及 hooks 的组件只在 props 齐全时使用。
  // React hooks 在这里是假的，只验证组件函数能返回元素）。
  const element = slot.component({ view: 'summary', t: (key) => key })
  assert.ok(element !== undefined)

  const writes = []
  const edit = slot.component({
    view: 'config',
    t: (key) => key,
    form: {
      state: { writable: true, revision: 19, value: {} },
      mutate: (ops, rev) => { writes.push({ rev, ops: JSON.parse(JSON.stringify(ops)) }); return true },
    },
  })
  function* elements(node) {
    if (Array.isArray(node)) {
      for (const child of node) yield* elements(child)
    } else if (node?.args !== undefined) {
      yield node.args
      yield* elements(node.args.slice(2))
    }
  }
  const actions = [...elements(edit)]
  const persist = actions.find(([kind, props]) => kind === 'button' && props['aria-label'] === 'persist')
  const rebuild = actions.find(([kind, _props, label]) => kind === 'button' && label === 'clearCaptions')
  const preset = actions.find(([kind, _props, ...choices]) => kind === 'select'
    && choices.some((choice) => choice?.args?.[2] === 'presetErrorScreenshot'))
  assert.equal(preset[1].value, 'auto')
  assert.equal(persist[1]['aria-checked'], 'true')
  persist[1].onClick()
  rebuild[1].onClick()
  preset[1].onChange({ target: { value: 'error-screenshot' } })
  assert.deepEqual(writes[0], { rev: 19, ops: [{ op: 'set', path: ['state', 'persist'], value: false }] })
  assert.deepEqual(writes[1].ops[0].path, ['state', 'clearCaptionsToken'])
  assert.equal(typeof writes[1].ops[0].value, 'number')
  assert.deepEqual(writes[2].ops, [{ op: 'set', path: ['caption', 'preset'], value: 'error-screenshot' }])

  // 设置栏：拿得到 namespace 时应渲染同一份配置表单（不是等待提示）。
  const sectionTree = [...elements(sectionSlot.component({ t: (key) => key }))]
  const sectionPersist = sectionTree.find(([kind, props]) => kind === 'button' && props?.['aria-label'] === 'persist')
  assert.ok(sectionPersist, '设置栏没有渲染配置表单')
  assert.equal(sectionPersist[1]['aria-checked'], 'true')
  const sectionPreset = sectionTree.find(([kind, _props, ...choices]) => kind === 'select'
    && choices.some((choice) => choice?.args?.[0] === 'option' && choice?.args?.[2] === 'presetAuto'))
  assert.ok(sectionPreset, '设置栏没有渲染描述预设下拉框')

  // 宿主还没提供 namespace 时，给出等待提示而不是空白。
  const emptyCtx = {
    ...fakeCtx,
    configForms: {
      describe: () => ({
        getSnapshot: () => ({ status: 'ready', view: { namespaces: [], writable: true, hasDocument: true }, error: null }),
        subscribe: () => () => {},
        ensure: () => Promise.resolve(),
      }),
      get: fakeCtx.configForms.get,
    },
  }
  const emptySlots = []
  const emptyCtxWithSlots = {
    ...emptyCtx,
    slots: {
      inject: (_name, fn) => fn(),
      register: (options, component) => { emptySlots.push({ options, component }) },
    },
  }
  const injectCountBefore = injected.length
  api.apply(emptyCtxWithSlots)
  const emptyInject = injected.slice(injectCountBefore).find((entry) => entry.deps[0] === 'configForms')
  assert.ok(emptyInject, '空 namespace 环境下没有请求 configForms 注入')
  emptyInject.callback({ configForms: emptyCtx.configForms, slots: emptyCtxWithSlots.slots, effect: (fn) => fn() })
  const emptySection = emptySlots.find((entry) => entry.options.name === 'settings.section')
  assert.ok(emptySection, '空 namespace 环境下没有注册 settings.section')
  const waitingTree = [...elements(emptySection.component({ t: (key) => key }))]
  const waitingNote = waitingTree.find(([kind, props]) => kind === 'div' && props?.className === 'dir-note')
  assert.ok(waitingNote, '没有渲染等待提示')
  assert.equal(waitingNote[2], 'sectionWaiting')

  // 右侧边栏：注入 sidebarRightTabs 后才登记 tab 类型，缺失时不影响本体。
  const sidebarInject = injected.find((entry) => entry.deps[0] === 'sidebarRightTabs')
  assert.ok(sidebarInject, '没有请求 sidebarRightTabs 注入')
  sidebarInject.callback({
    sidebarRightTabs: fakeCtx.sidebarRightTabs,
    effect: (fn) => fn(),
    slots: fakeCtx.slots,
  })
  assert.equal(tabTypes.length, 1, '没有登记侧边栏 tab 类型')
  assert.equal(tabTypes[0].id, 'dsh-image-reference')
  assert.equal(tabTypes[0].kind, 'dsh-image-reference')
  assert.equal(tabTypes[0].title(), '图片引用')
  assert.equal(tabTypes[0].guide[0].title(), '图片引用')
  assert.equal(tabTypes[0].guide[0].description(), 'TTFT 统计与图片引用明细')
  assert.equal(typeof tabTypes[0].guide[0].icon, 'function', '引导入口缺少图标')
  const iconTree = [...elements(tabTypes[0].guide[0].icon({ size: 16 }))]
  assert.equal(iconTree[0][0], 'svg')
  assert.equal(iconTree[0][1].width, 16)
  const paneSlot = slots.find((entry) => entry.options.name === 'sidebar.right.pane.tab')
  assert.ok(paneSlot, '没有注册 sidebar.right.pane.tab 槽')
  assert.equal(paneSlot.options.key, 'dsh-image-reference')
  const paneInjected = typeof paneSlot.options.inject === 'function' ? paneSlot.options.inject() : {}
  assert.equal(paneInjected.host, 'sidebar')
  assert.ok(paneSlot.component({ sessionId: 's1', t: (key) => key, host: 'sidebar' }) !== undefined)

  // 审查点 1：没有 configForms 服务时，原有入口必须照常注册（不能因为设置页的依赖卡住 apply）。
  const bareSlots = []
  const bareCtx = {
    effect: (fn) => fn(),
    locale: { register: () => {} },
    inject: () => () => {},
    slots: {
      inject: (_name, fn) => fn(),
      register: (options, component) => { bareSlots.push({ options, component }) },
    },
    remote: {},
  }
  api.apply(bareCtx)
  assert.ok(bareSlots.some((entry) => entry.options.name === 'plugins.row.config'), '缺 configForms 时丢了配置卡')
  assert.ok(bareSlots.some((entry) => entry.options.name === 'conversation.view'), '缺 configForms 时丢了会话看板')
  assert.equal(bareSlots.some((entry) => entry.options.name === 'settings.section'), false, '缺 configForms 时不应注册设置页')

  // 审查点 2：命名空间解析必须精确优先；多个同后缀候选时拒绝绑定。
  function mountSection(namespaces) {
    const localSlots = []
    const bound = []
    const forms = {
      describe: () => ({
        getSnapshot: () => ({
          status: 'ready',
          view: { namespaces: namespaces.map((ns) => ({ ns })), writable: true, hasDocument: true },
          error: null,
        }),
        subscribe: () => () => {},
        ensure: () => Promise.resolve(),
      }),
      get: (ns) => {
        bound.push(ns)
        return {
          getSnapshot: () => ({ status: 'ready', value: {}, base: {}, user: {}, revision: 5, writable: true }),
          subscribe: () => () => {},
          mutate: () => Promise.resolve(true),
        }
      },
    }
    const ctx = {
      effect: (fn) => fn(),
      locale: { register: () => {} },
      inject: (deps, callback) => {
        if (deps[0] === 'configForms') callback({ configForms: forms, slots: ctx.slots, effect: (fn) => fn() })
        return () => {}
      },
      slots: {
        inject: (_name, fn) => fn(),
        register: (options, component) => { localSlots.push({ options, component }) },
      },
      remote: {},
    }
    api.apply(ctx)
    return { section: localSlots.find((entry) => entry.options.name === 'settings.section'), bound }
  }
  const hasForm = (tree) => tree.some(([kind, props]) => kind === 'button' && props?.['aria-label'] === 'persist')

  const exactFirst = mountSection(['other#image-reference', 'image-reference'])
  const exactTree = [...elements(exactFirst.section.component({ t: (key) => key }))]
  assert.ok(hasForm(exactTree), '精确匹配的命名空间没渲染出表单')
  assert.deepEqual(exactFirst.bound, ['image-reference'], '同后缀候选排在前面时绑错了命名空间')

  const ambiguous = mountSection(['a#image-reference', 'b#image-reference'])
  const ambiguousTree = [...elements(ambiguous.section.component({ t: (key) => key }))]
  const ambiguousNote = ambiguousTree.find(([kind, props]) => kind === 'div' && props?.className === 'dir-note')
  assert.ok(ambiguousNote, '歧义时没有渲染提示')
  assert.equal(ambiguousNote[2], 'sectionAmbiguous')
  assert.deepEqual(ambiguous.bound, [], '歧义时不应绑定任何命名空间')

  const prefixed = mountSection(['dsh-image-reference#image-reference'])
  const prefixedTree = [...elements(prefixed.section.component({ t: (key) => key }))]
  assert.ok(hasForm(prefixedTree), '唯一带前缀命名空间没渲染出表单')
  assert.deepEqual(prefixed.bound, ['dsh-image-reference#image-reference'])
})
