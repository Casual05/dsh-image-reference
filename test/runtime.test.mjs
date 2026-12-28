import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { occurrenceKey } from '../lib/projection.js'
import { installImageReference } from '../lib/runtime.js'

const WRAPPER = Symbol.for('dsh-image-reference.wrapper')
const IMAGE = { attachmentId: 'original', mediaType: 'image/png', bytes: 256, width: 640, height: 360 }
const THUMB = { attachmentId: 'thumbnail', mediaType: 'image/png', bytes: 24, width: 320, height: 180 }
const MESSAGES = [{ role: 'user', id: 'image-message', content: [{ type: 'image', attachment: IMAGE }] }]
const FOLLOW_UP = [{ ...MESSAGES[0] }, { role: 'user', id: 'follow-up', content: [{ type: 'text', text: 'continue' }] }]
const FINISH = { type: 'finish', reason: { kind: 'stop' } }
const DELTA = { type: 'text-delta', text: 'fixture caption', index: 0 }

class Assembler {
  content = []
  push(chunk) {
    if (chunk.type === 'text-delta') this.content.push({ type: 'text', text: chunk.text })
  }
  blocks() {
    return this.content
  }
}

function fixture(t, settings = {}, options = {}) {
  const dir = options.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-image-reference-runtime-'))
  const file = path.join(dir, 'state.json')
  if (options.savedState !== undefined) fs.writeFileSync(file, JSON.stringify(options.savedState))
  const imagePath = (ref) => path.join(dir, ref.attachmentId)
  fs.writeFileSync(imagePath(IMAGE), Buffer.alloc(IMAGE.bytes))
  const seen = []
  const disposers = []
  const events = new Map()
  const warnings = []
  const info = []
  const entries = []
  let probeCalls = 0
  const original = {
    async prepareCall() {
      return { model: { inputModalities: ['text', 'image'] }, stream: (request) => original.stream(request) }
    },
    async *stream(request) {
      seen.push(request)
      if (request.behavior !== undefined) {
        yield* request.behavior()
        return
      }
      if (request.purpose) yield DELTA
      yield FINISH
    },
  }
  const adapters = new Map([['p', { adapter: original }], ['alias', { adapter: original }]])
  const cfg = {
    log: settings.log ?? 'off',
    features: { caption: false, thumbnail: false, keepRecentTurns: 0, ...settings.features },
    state: { persist: true, path: file, ...settings.state },
    caption: { retries: 0, ...settings.caption },
    thumbnail: { ...settings.thumbnail },
  }
  const attachments = {
    imageHostPath: imagePath,
    async readImageRequest() { return { data: Buffer.alloc(THUMB.bytes), mediaType: THUMB.mediaType } },
    async saveImage(input) {
      fs.writeFileSync(imagePath(THUMB), input.data)
      return THUMB
    },
    ...options.attachments,
  }
  const llm = {
    adapters,
    async prepareCall(route, signal) {
      probeCalls += 1
      if (options.prepareCall !== undefined) return options.prepareCall(route, signal)
      return { config: route, inputModalities: ['image'], stream: (request) => original.stream(request) }
    },
  }
  const rpcHandlers = new Map()
  const httpRoutes = []
  installImageReference({
    llm, attachments, logger: {
      info(message) { info.push(message) },
      warn(message) { warnings.push(message) },
    },
    get(key) {
      if (key === 'fs') return { processPathFromHostPath: (hostPath) => hostPath }
      if (key === 'loader') return { entries: () => entries }
      if (key === 'agents') return options.agents
      if (key === 'connection') {
        return {
          rpc: {
            handle: (channel, handler) => {
              rpcHandlers.set(channel, handler)
              return () => rpcHandlers.delete(channel)
            },
          },
        }
      }
      if (key === 'webServer') {
        return {
          register: (route) => {
            httpRoutes.push(route)
            return () => {}
          },
        }
      }
    },
    on: (event, handler) => events.set(event, handler),
    effect: (apply) => disposers.push(apply()),
  }, cfg, {
    BlockAssembler: Assembler,
    createUserMessage: (input) => ({ role: 'user', ...input }),
    resolveImageAttachmentAccess: (store, map, ref) => ({ readonlyPath: map(store.imageHostPath(ref)) }),
  })
  let closed
  const close = () => closed ??= Promise.all(disposers.map((dispose) => dispose()))
  t.after(async () => {
    await close()
    if (options.dir === undefined) fs.rmSync(dir, { recursive: true, force: true })
  })

  async function request(extra = {}, prepared = false) {
    const adapter = adapters.get('p').adapter
    const req = { provider: 'p', model: 'm', sessionId: 's', messages: MESSAGES, ...extra }
    const call = prepared ? await adapter.prepareCall(req.provider, req.model) : adapter
    for await (const _chunk of call.stream(req)) {}
    return seen.filter((item) => !item.purpose).at(-1)
  }
  return { adapters, cfg, close, dir, entries, events, file, httpRoutes, imagePath, info, original, rpcHandlers, seen, warnings, request, probeCalls: () => probeCalls }
}

const firstBlock = (request) => request.messages[0].content[0]
const tick = () => new Promise(setImmediate)

test('流错误、空流、中断均不记账，重试继续发送图片', async (t) => {
  const fx = fixture(t)
  const modes = [
    async function* () { yield { type: 'finish', reason: { kind: 'error' } } },
    async function* () { yield DELTA; yield { type: 'finish', reason: { kind: 'error' } } },
    async function* () { yield DELTA; yield { type: 'finish', reason: { kind: 'aborted' } } },
    async function* () {},
  ]
  for (const [index, behavior] of modes.entries()) {
    const sessionId = String(index)
    await fx.request({ sessionId, behavior })
    assert.equal(firstBlock(await fx.request({ sessionId })).type, 'image')
    assert.equal(firstBlock(await fx.request({ sessionId })).type, 'text')
  }
  await assert.rejects(fx.request({
    sessionId: 'late-throw',
    async *behavior() { yield DELTA; throw new Error('connection lost') },
  }), /connection lost/u)
  assert.equal(firstBlock(await fx.request({ sessionId: 'late-throw' })).type, 'image')
  const cancellation = fx.adapters.get('p').adapter.stream({
    provider: 'p', model: 'm', sessionId: 'consumer-break', messages: MESSAGES,
    async *behavior() { yield DELTA; yield FINISH },
  })
  for await (const _chunk of cancellation) break
  assert.equal(firstBlock(await fx.request({ sessionId: 'consumer-break' })).type, 'image')
})

test('成功才落盘，重启后使用引用，当前轮保留原图', async (t) => {
  const fx = fixture(t, { features: { keepRecentTurns: 1 } })
  assert.equal(firstBlock(await fx.request()).type, 'image')
  assert.equal(firstBlock(await fx.request()).type, 'image')
  await fx.close()
  const resumed = fixture(t, { features: { keepRecentTurns: 1 } }, { dir: fx.dir })
  assert.equal(firstBlock(await resumed.request({ messages: FOLLOW_UP })).type, 'text')
  await resumed.close()
})

test('已准备的模型能力直接复用，未知探测永久挂起也不挡主流', async (t) => {
  const fx = fixture(t, { features: { thumbnail: true } }, { prepareCall: () => new Promise(() => {}) })
  await fx.request({}, true)
  assert.equal(fx.probeCalls(), 0)
  const result = await Promise.race([
    fx.request({ model: 'unknown', sessionId: 'unknown-session' }),
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('等待能力探测阻塞了主流')), 500)
      timer.unref()
    }),
  ])
  assert.equal(firstBlock(result).type, 'image')
  assert.equal(fx.probeCalls(), 1)
})

test('包裹器跨 provider 别名保持身份，冲突时恢复，卸载时不覆盖第三方重挂', async (t) => {
  const fx = fixture(t)
  const wrapper = fx.adapters.get('p').adapter
  assert.equal(wrapper, fx.adapters.get('alias').adapter)
  assert.equal(wrapper[WRAPPER], true)
  fx.entries.push({ options: { name: 'dsh-image-once' } })
  fx.events.get('loader/config-update')()
  assert.equal(fx.adapters.get('p').adapter, fx.original)
  assert.ok(fx.warnings.some((warning) => warning.includes('dsh-image-once')))
  fx.entries.length = 0
  fx.events.get('loader/config-update')()
  assert.equal(fx.adapters.get('p').adapter, wrapper)
  const newer = { async *stream() { yield FINISH } }
  fx.adapters.set('p', { adapter: newer })
  await fx.close()
  assert.equal(fx.adapters.get('p').adapter, newer)
  assert.equal(fx.adapters.get('alias').adapter, fx.original)
})

test('描述设置变化后会补生成，描述请求不会触发插件递归', async (t) => {
  const fx = fixture(t)
  await fx.request({}, true)
  fx.cfg.features.caption = true
  assert.equal(firstBlock(await fx.request({}, true)).type, 'image')
  await tick()
  const withCaption = await fx.request({}, true)
  assert.match(firstBlock(withCaption).text, /fixture caption/u)
  const captionRequest = fx.seen.find((request) => request.purpose === 'image-reference-caption')
  assert.equal(captionRequest.messages[0].content[1].type, 'image')
  fx.cfg.caption.provider = 'ocr'
  fx.cfg.caption.model = 'vision'
  assert.equal(firstBlock(await fx.request({}, true)).type, 'image')
  await tick()
  assert.match(firstBlock(await fx.request({}, true)).text, /fixture caption/u)
  assert.equal(fx.seen.filter((request) => request.purpose).length, 2)
})

test('报错完整存储、按请求裁剪，调大发送预算不重新读图', async (t) => {
  let captionCalls = 0
  const errorMessage = `TypeError: ${'invalid response data '.repeat(23).trimEnd()}`
  const fx = fixture(t, { features: { caption: true }, caption: { preset: 'auto' } }, {
    prepareCall: async (route) => ({
      config: route, inputModalities: ['image'],
      async *stream(request) {
        captionCalls += 1
        assert.equal(route.maxTokens, 2048)
        assert.match(request.system, /Choose "error-screenshot"/u)
        assert.match(request.system, /under 4000 characters/u)
        yield { ...DELTA, text: JSON.stringify({
          preset: 'error-screenshot', errorMessage, file: 'app.ts', line: 17,
          code: [{ line: 17, text: 'items.map(renderItem)' }],
        }) }
        yield FINISH
      },
    }),
  })
  assert.equal(firstBlock(await fx.request({}, true)).type, 'image')
  await tick()
  const history = firstBlock(await fx.request({ messages: FOLLOW_UP }, true))
  assert.equal(history.type, 'text')
  assert.match(history.text, /Code 17 \| items\.map\(renderItem\)/u)
  assert.ok(!history.text.includes(errorMessage))
  fx.cfg.caption.maxChars = 800
  const expanded = firstBlock(await fx.request({ messages: FOLLOW_UP }, true))
  assert.ok(expanded.text.includes(errorMessage))
  await tick()
  assert.equal(captionCalls, 1)
  await fx.close()
  const snapshot = JSON.parse(fs.readFileSync(fx.file, 'utf8'))
  const [cached] = Object.values(snapshot.captions)
  assert.equal(cached.data.preset, 'error-screenshot')
  assert.equal(cached.data.errorMessage, errorMessage)
  assert.deepEqual(cached.data.code, [{ line: 17, text: 'items.map(renderItem)' }])
  const resumed = fixture(t, { features: { caption: true }, caption: { maxChars: 800 } }, { dir: fx.dir })
  const afterRestart = firstBlock(await resumed.request({ messages: FOLLOW_UP }, true))
  assert.ok(afterRestart.text.includes(errorMessage))
  assert.equal(resumed.probeCalls(), 0)
})

test('升级时沿用旧描述，后台完成后再换成新描述', async (t) => {
  const oldKeys = [['builtin-v2'], ['builtin-v3', 'auto']]
  for (const suffix of oldKeys) {
    await t.test(suffix[0], async (subtest) => {
      const key = occurrenceKey('s', MESSAGES[0], '0', MESSAGES[0].content[0])
      const legacy = JSON.stringify([IMAGE.attachmentId, 'p', 'm', 'structured', 'en', 400, 800, ...suffix])
      const fx = fixture(subtest, { features: { caption: true } }, {
        savedState: { version: 1, sent: { [key]: 1 }, captions: { [legacy]: { text: 'old caption' } } },
        prepareCall: async (route) => ({
          config: route, inputModalities: ['image'],
          async *stream() {
            yield { ...DELTA, text: '{"preset":"standard","summary":"new structured caption"}' }
            yield FINISH
          },
        }),
      })
      const before = firstBlock(await fx.request({}, true))
      assert.equal(before.type, 'text')
      assert.match(before.text, /old caption/u)
      await tick()
      const after = firstBlock(await fx.request({}, true))
      assert.match(after.text, /Summary: new structured caption/u)
    })
  }
})

test('失效缩略图退回描述，原生已卸载图片始终为文本', async (t) => {
  const fx = fixture(t, { features: { caption: true, thumbnail: true }, thumbnail: { scope: 'all' } })
  await fx.request({}, true)
  await tick()
  const withThumb = await fx.request({}, true)
  assert.equal(firstBlock(withThumb).attachment.attachmentId, THUMB.attachmentId)
  const offloaded = [{ ...MESSAGES[0], content: [{ ...MESSAGES[0].content[0], offloaded: true }] }]
  const omitted = await fx.request({ messages: offloaded }, true)
  assert.deepEqual(omitted.messages[0].content.map(({ type }) => type), ['text'])
  fs.unlinkSync(fx.imagePath(THUMB))
  const result = await fx.request({}, true)
  assert.equal(firstBlock(result).type, 'text')
  assert.match(firstBlock(result).text, /fixture caption/u)
})

test('描述先就绪并成功发送后，后到缩略图不会改写前缀', async (t) => {
  let releaseThumbnail
  const delayed = new Promise((resolve) => { releaseThumbnail = resolve })
  const fx = fixture(t, { features: { caption: true, thumbnail: true } }, {
    attachments: { async readImageRequest() { return delayed } },
  })
  await fx.request({}, true)
  await tick()
  const description = firstBlock(await fx.request({}, true))
  assert.match(description.text, /fixture caption/u)
  releaseThumbnail({ data: Buffer.alloc(THUMB.bytes), mediaType: THUMB.mediaType })
  await tick()
  assert.deepEqual(firstBlock(await fx.request({}, true)), description)
})

test('描述和缩略图失败后使用路径，持续故障不重发原图且日志去重', async (t) => {
  let captionCalls = 0
  const fx = fixture(t, { log: 'summary', features: { caption: true, thumbnail: true } }, {
    attachments: { async readImageRequest() { throw new Error('cannot resize') } },
    prepareCall: async (route) => {
      captionCalls += 1
      return {
        config: route, inputModalities: ['image'],
        async *stream() { yield { type: 'finish', reason: { kind: 'error', failure: { message: 'provider unavailable' } } } },
      }
    },
  })
  assert.equal(firstBlock(await fx.request({}, true)).type, 'image')
  await tick()
  for (let n = 0; n < 2; n += 1) {
    const block = firstBlock(await fx.request({}, true))
    assert.equal(block.type, 'text')
    assert.match(block.text, /Read-only local copy/u)
    assert.doesNotMatch(block.text, /Auto-generated/u)
  }
  assert.equal(captionCalls, 1)
  assert.equal(fx.info.filter((message) => message.includes('1 张使用本地路径引用')).length, 1)
})

test('冷却时先用小图，描述恢复后自动升级并保持稳定', async (t) => {
  let fail = true
  let captionCalls = 0
  const fx = fixture(t, { features: { caption: true, thumbnail: true }, thumbnail: { scope: 'all' } }, {
    prepareCall: async (route) => {
      captionCalls += 1
      return {
        config: route, inputModalities: ['image'],
        async *stream() {
          if (fail) yield { type: 'finish', reason: { kind: 'error', failure: { message: 'provider unavailable' } } }
          else { yield DELTA; yield FINISH }
        },
      }
    },
  })
  await fx.request({}, true)
  await tick()
  const thumbnail = await fx.request({}, true)
  assert.equal(firstBlock(thumbnail).attachment.attachmentId, THUMB.attachmentId)
  assert.doesNotMatch(thumbnail.messages[0].content[1].text, /fixture caption/u)
  fail = false
  fx.cfg.caption.cooldownMs = 0
  await fx.request({}, true)
  await tick()
  const upgraded = await fx.request({}, true)
  assert.match(upgraded.messages[0].content[1].text, /fixture caption/u)
  assert.deepEqual((await fx.request({}, true)).messages, upgraded.messages)
  assert.equal(captionCalls, 2)
  await fx.close()
  const disk = JSON.parse(fs.readFileSync(fx.file, 'utf8'))
  assert.deepEqual(Object.values(disk.forms).map(({ form }) => form), ['both'])
})

test('只清描述后沿用路径，多个历史图无需一起重发原图', async (t) => {
  const fx = fixture(t, { features: { caption: true, thumbnail: false } })
  const images = [MESSAGES[0], { ...MESSAGES[0], id: 'second-appearance' }]
  await fx.request({ messages: images }, true)
  await tick()
  const before = await fx.request({ messages: images }, true)
  assert.ok(before.messages.every((msg) => /fixture caption/u.test(msg.content[0].text)))
  fx.cfg.state.clearCaptionsToken = 1
  await fx.events.get('loader/volatile-update')()
  const rebuilding = await fx.request({ messages: images }, true)
  for (const { content: [block] } of rebuilding.messages) {
    assert.equal(block.type, 'text')
    assert.match(block.text, /Read-only local copy/u)
    assert.doesNotMatch(block.text, /fixture caption/u)
  }
  await tick()
  const after = await fx.request({ messages: images }, true)
  assert.ok(after.messages.every((msg) => /fixture caption/u.test(msg.content[0].text)))
})

test('能力未知的请求成功也不记账，切到确认支持读图的路由才记账', async (t) => {
  const fx = fixture(t, {}, { prepareCall: async () => ({}) })
  assert.equal(firstBlock(await fx.request()).type, 'image')
  await tick()
  assert.equal(firstBlock(await fx.request()).type, 'image')
  assert.equal(fs.existsSync(fx.file), false)
  const vision = { model: 'explicit-vision' }
  assert.equal(firstBlock(await fx.request(vision, true)).type, 'image')
  assert.equal(firstBlock(await fx.request(vision, true)).type, 'text')
  await fx.close()
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(fx.file, 'utf8')).sent).length, 1)
})

test('清空操作取消在飞描述，忽略无视取消信号的晚到结果', async (t) => {
  let releaseCaption
  const delayed = new Promise((resolve) => { releaseCaption = resolve })
  let captionSignal
  const fx = fixture(t, { features: { caption: true } }, {
    prepareCall: async (route) => ({
      config: route, inputModalities: ['image'],
      async *stream(options) {
        captionSignal = options.signal
        await delayed
        yield DELTA
        yield FINISH
      },
    }),
  })
  await fx.request({}, true)
  await tick()
  assert.equal(captionSignal.aborted, false)
  fx.cfg.state.clearToken = 1
  await fx.events.get('loader/volatile-update')()
  assert.equal(captionSignal.aborted, true)
  releaseCaption()
  await tick()
  await fx.close()
  const disk = JSON.parse(fs.readFileSync(fx.file, 'utf8'))
  assert.deepEqual(disk.sent, {})
  assert.deepEqual(disk.captions, {})
})

test('子代理会话默认沿用插件，关闭 subagents 后原样放行', async (t) => {
  const fx = fixture(t, { features: { caption: false, thumbnail: false, keepRecentTurns: 1, subagents: true } })
  const turn1 = { ...MESSAGES[0], id: 'sub-1', source: { kind: 'agent-message' } }
  const turn2 = { role: 'user', id: 'sub-2', source: { kind: 'agent-message' }, content: [{ type: 'text', text: 'task 2' }] }
  assert.equal(firstBlock(await fx.request({ messages: [turn1] }, true)).type, 'image')
  const second = await fx.request({ messages: [turn1, turn2] }, true)
  assert.equal(firstBlock(second).type, 'text')
  fx.cfg.features.subagents = false
  const skipped = await fx.request({ messages: [turn1, turn2] }, true)
  assert.equal(firstBlock(skipped).type, 'image')
})

test('会话元数据区分子代理首次任务和主会话收到的代理消息', async (t) => {
  const agents = new Map([
    ['parent', { session: { header: {} } }],
    ['child', { session: { header: { origin: 'subagent' } } }],
  ])
  const fx = fixture(t, { features: { keepRecentTurns: 1, subagents: false } }, { agents })
  const relay = { role: 'user', id: 'relay', source: { kind: 'agent-message' }, content: [{ type: 'text', text: 'progress' }] }

  await fx.request({ sessionId: 'child' }, true)
  assert.equal(firstBlock(await fx.request({ sessionId: 'child', messages: FOLLOW_UP }, true)).type, 'image')

  await fx.request({ sessionId: 'parent' }, true)
  const update = await fx.request({ sessionId: 'parent', messages: [MESSAGES[0], relay] }, true)
  assert.equal(firstBlock(update).type, 'image')
  const followUp = await fx.request({ sessionId: 'parent', messages: [MESSAGES[0], relay, FOLLOW_UP[1]] }, true)
  assert.equal(firstBlock(followUp).type, 'text')
})

test('旧的替换形态仍能在描述重建时避免重发原图', async (t) => {
  const occurrence = occurrenceKey('s', MESSAGES[0], '0', MESSAGES[0].content[0])
  const captionKey = JSON.stringify(['', 'p', 'm', 'structured', 'en', 400, 800, 'builtin-v3', 'auto'])
  const policy = JSON.stringify(['p', 'm', true, true, captionKey, '|320|65536'])
  const fx = fixture(t, { features: { caption: true, thumbnail: true }, thumbnail: { scope: 'all' } }, {
    savedState: { version: 1, sent: { [occurrence]: 1 }, forms: { [occurrence]: { policy, form: 'path', at: 1 } } },
  })
  assert.equal(firstBlock(await fx.request({}, true)).type, 'text')
})

test('按布局启用时，晚到的缩略图可以补齐已经发送的文字描述', async (t) => {
  let resolveThumbnail
  const thumbnail = new Promise((resolve) => { resolveThumbnail = resolve })
  const fx = fixture(t, { features: { caption: true, thumbnail: true } }, {
    attachments: { readImageRequest: () => thumbnail },
    prepareCall: async (route) => ({
      config: route, inputModalities: ['image'],
      async *stream() {
        yield { ...DELTA, text: '{"preset":"ui-layout","layout":"Two panels"}' }
        yield FINISH
      },
    }),
  })
  await fx.request({}, true)
  await tick()
  const first = firstBlock(await fx.request({}, true))
  assert.equal(first.type, 'text')
  assert.match(first.text, /Two panels/u)

  resolveThumbnail({ data: Buffer.alloc(THUMB.bytes), mediaType: THUMB.mediaType })
  await tick()
  for (let index = 0; index < 2; index += 1) {
    const block = firstBlock(await fx.request({}, true))
    assert.equal(block.attachment?.attachmentId, THUMB.attachmentId)
  }
  await fx.close()
  const disk = JSON.parse(fs.readFileSync(fx.file, 'utf8'))
  assert.deepEqual(Object.values(disk.forms).map(({ form }) => form), ['both'])
})

test('缩略图 scope=ui-layout 时仅在 UI 布局预设附带小图，报错截图保持纯文本', async (t) => {
  let reply = JSON.stringify({
    preset: 'ui-layout', imageType: '网页设置页', layout: '左侧导航 + 右侧两列卡片',
    style: '浅灰底色，蓝色主按钮', visibleText: '保存设置', summary: '设置页布局示意图',
  })
  const fx = fixture(t, { features: { caption: true, thumbnail: true }, thumbnail: { scope: 'ui-layout' } }, {
    prepareCall: async (route) => ({
      config: route, inputModalities: ['image'],
      async *stream() {
        yield { type: 'text-delta', text: reply, index: 0 }
        yield FINISH
      },
    }),
  })
  await fx.request({}, true)
  await tick()
  const uiResult = await fx.request({}, true)
  assert.equal(firstBlock(uiResult).type, 'image')
  assert.equal(firstBlock(uiResult).attachment.attachmentId, THUMB.attachmentId)
  assert.match(uiResult.messages[0].content[1].text, /Layout:/u)

  reply = JSON.stringify({
    preset: 'error-screenshot', errorMessage: 'ReferenceError: x is not defined', file: 'app.js', line: 9,
  })
  const errRef = { ...IMAGE, attachmentId: 'sha256:errimg' }
  fs.writeFileSync(fx.imagePath(errRef), Buffer.alloc(errRef.bytes))
  const errMsg = [{ role: 'user', id: 'm-err', content: [{ type: 'image', attachment: errRef }] }]
  await fx.request({ messages: errMsg }, true)
  await tick()
  const errResult = await fx.request({ messages: errMsg }, true)
  assert.equal(firstBlock(errResult).type, 'text')
  assert.match(firstBlock(errResult).text, /ReferenceError: x is not defined/u)
})

test('dashboard RPC 返回会话统计、图片描述预览并支持清空操作', async (t) => {
  const fx = fixture(t, { features: { caption: true, thumbnail: false } })
  const handler = fx.rpcHandlers.get('/dsh-image-reference')
  assert.equal(typeof handler, 'function')

  const unknown = await handler('unknown', {})
  assert.equal(unknown.ok, false)

  await fx.request({ sessionId: 's-dash' }, true)
  await tick()
  await fx.request({ sessionId: 's-dash' }, true)

  const res = await handler('dashboard', { sessionId: 's-dash' })
  assert.equal(res.ok, true)
  const snap = res.value
  assert.equal(snap.status, 'active')
  assert.equal(snap.session.replaced, 1)
  assert.equal(snap.session.images.length, 1)
  assert.equal(snap.session.images[0].status, 'caption')
  assert.match(snap.session.images[0].sentPreview, /fixture caption/u)
  assert.equal(snap.totals.captionCount, 1)

  const cleared = await handler('dashboard', { sessionId: 's-dash', action: 'clearAll' })
  assert.equal(cleared.ok, true)
  assert.equal(cleared.value.totals.captionCount, 0)
  assert.equal(cleared.value.totals.replaced, 0)
  assert.equal(cleared.value.session.images.length, 0)
})

test('dashboard RPC 实测三桶 TTFT（原图/首次替换/稳态）并精准统计工具回读次数', async (t) => {
  const fx = fixture(t, { features: { caption: false, thumbnail: false } })
  const handler = fx.rpcHandlers.get('/dsh-image-reference')
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  // 第 1 次：纯原图
  await fx.request({
    sessionId: 's-ttft',
    async *behavior() {
      await sleep(35)
      yield DELTA
      yield FINISH
    },
  }, true)

  // 第 2 次：首次替换（缓存重算桶）
  await fx.request({
    sessionId: 's-ttft',
    async *behavior() {
      await sleep(18)
      yield DELTA
      yield FINISH
    },
  }, true)

  // 第 3 次：稳态替换
  await fx.request({
    sessionId: 's-ttft',
    async *behavior() {
      await sleep(5)
      yield DELTA
      yield FINISH
    },
  }, true)

  // 模拟模型调用 read_image 回读同一 attachmentId（在 tool 消息里以新 message.id 出现）
  const rereadMsg = { role: 'tool', id: 'tool-reread-1', content: [{ type: 'image', attachment: IMAGE }] }
  await fx.request({ sessionId: 's-ttft', messages: [MESSAGES[0], rereadMsg] }, true)
  // 同一条回读结果留在历史里再次发送，不应重复计次
  await fx.request({ sessionId: 's-ttft', messages: [MESSAGES[0], rereadMsg] }, true)

  const res = await handler('dashboard', { sessionId: 's-ttft' })
  assert.equal(res.ok, true)
  const { ttft, rereads } = res.value.session
  assert.equal(ttft.fullCount, 1)
  assert.equal(ttft.firstReplaceCount, 1)
  assert.equal(ttft.steadyCount, 1)
  assert.ok(ttft.fullAvgMs >= 20)
  assert.ok(ttft.firstReplaceAvgMs !== null)
  assert.ok(ttft.steadyAvgMs !== null)
  assert.equal(rereads, 1)
  assert.deepEqual(ttft.samples.map((s) => s.kind), ['full', 'firstReplace', 'steady'])

  const route = fx.httpRoutes.find((r) => r.kind === 'exact' && r.path === '/dsh-image-reference/dashboard')
  assert.ok(route, '应注册 webServer 精确路由兜底')
  let status = 0
  let body = ''
  const req = {
    method: 'POST',
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ sessionId: 's-ttft' })) },
  }
  const httpRes = {
    writeHead(code) { status = code },
    end(chunk) { body += String(chunk ?? '') },
  }
  await route.handler(req, httpRes)
  assert.equal(status, 200)
  const parsed = JSON.parse(body)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.value.session.ttft.steadyCount, 1)
  assert.equal(parsed.value.session.rereads, 1)
})

test('scope=ui-layout 且自动识别描述失败时，自动降级生成并附带缩略图兜底', async (t) => {
  const fx = fixture(t, { features: { caption: true, thumbnail: true }, thumbnail: { scope: 'ui-layout' } }, {
    prepareCall: async (route) => ({
      config: route, inputModalities: ['image'],
      async *stream() {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'vision failed' } } }
      },
    }),
  })
  await fx.request({}, true)
  await tick()
  await tick()
  const fallback = await fx.request({}, true)
  assert.equal(firstBlock(fallback).type, 'image')
  assert.equal(firstBlock(fallback).attachment.attachmentId, THUMB.attachmentId)
})

test('面板统计持久化：未在对话中打开面板、重启后查看仍保留会话与全局数据', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-image-reference-persist-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const first = fixture(t, {}, { dir })
  await first.request({ sessionId: 'sess-1' }, true)
  await first.request({ sessionId: 'sess-1', messages: FOLLOW_UP }, true)
  await first.close()

  const second = fixture(t, {}, { dir })
  const handler = second.rpcHandlers.get('/dsh-image-reference')
  const res = await handler('dashboard', { sessionId: 'sess-1' })
  assert.equal(res.ok, true)
  assert.equal(res.value.session.sessionId, 'sess-1')
  assert.equal(res.value.session.replaced, 1)
  assert.equal(res.value.session.originalBytes, IMAGE.bytes)
  assert.equal(res.value.session.images.length, 1)
  assert.equal(res.value.session.images[0].attachmentId, IMAGE.attachmentId)
  assert.equal(res.value.totals.replaced, 1)
  assert.equal(res.value.totals.originalBytes, IMAGE.bytes)
})

test('兼容旧版 state.json：无 telemetry 字段时仍可从 sent/forms 回建历史会话图片', async (t) => {
  const occKey = occurrenceKey('legacy-sess', MESSAGES[0], '0', MESSAGES[0].content[0])
  const fx = fixture(t, {}, {
    savedState: {
      version: 1,
      updatedAt: 1000,
      sent: { [occKey]: 1000 },
      captions: {
        [JSON.stringify([IMAGE.attachmentId, 'structured', 'standard', 'zh', 400, 'p/m'])]: {
          text: '旧会话缓存描述',
          model: 'p/m',
          style: 'structured',
          language: 'zh',
          chars: 7,
          createdAt: 1000,
        },
      },
      thumbs: {},
      failures: {},
      forms: { [occKey]: { policy: 'p', form: 'caption', at: 1200 } },
    },
  })
  const handler = fx.rpcHandlers.get('/dsh-image-reference')
  const res = await handler('dashboard', { sessionId: 'legacy-sess' })
  assert.equal(res.ok, true)
  assert.equal(res.value.session.replaced, 1)
  assert.equal(res.value.session.originalBytes, IMAGE.bytes)
  assert.ok(res.value.session.savedBytes > 0)
  assert.equal(res.value.session.images.length, 1)
  assert.equal(res.value.session.images[0].attachmentId, IMAGE.attachmentId)
  assert.equal(res.value.session.images[0].bytes, IMAGE.bytes)
  assert.equal(res.value.session.images[0].status, 'caption')
  assert.equal(res.value.session.images[0].sentPreview, '旧会话缓存描述')
})

test('主会话面板自动聚合子智能体会话统计，且重启后仍保持父子聚合', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-image-reference-subagent-rollup-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const agents = {
    get: (sid) => (sid === 'child-1'
      ? { session: { header: { origin: 'subagent', parentSession: 'parent-1' } } }
      : undefined),
  }
  const first = fixture(t, {}, { dir, agents })
  await first.request({ sessionId: 'child-1' }, true)
  await first.request({ sessionId: 'child-1', messages: FOLLOW_UP }, true)
  const liveHandler = first.rpcHandlers.get('/dsh-image-reference')
  const liveRes = await liveHandler('dashboard', { sessionId: 'parent-1' })
  assert.equal(liveRes.ok, true)
  assert.equal(liveRes.value.session.replaced, 1)
  assert.equal(liveRes.value.session.originalBytes, IMAGE.bytes)
  assert.equal(liveRes.value.session.images.length, 1)
  assert.equal(liveRes.value.session.images[0].attachmentId, IMAGE.attachmentId)
  await first.close()

  const second = fixture(t, {}, { dir })
  const restoredHandler = second.rpcHandlers.get('/dsh-image-reference')
  const restoredRes = await restoredHandler('dashboard', { sessionId: 'parent-1' })
  assert.equal(restoredRes.ok, true)
  assert.equal(restoredRes.value.session.replaced, 1)
  assert.equal(restoredRes.value.session.originalBytes, IMAGE.bytes)
  assert.equal(restoredRes.value.session.images.length, 1)
})

test('运行时版本自检接受 DSH 0.2.x、0.3.x 与 0.4.x，仍对不支持的版本告警', (t) => {
  const previous = process.env.DSH_INSTALL_DIR
  const useVersion = (version) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-image-reference-version-'))
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    process.env.DSH_INSTALL_DIR = dir
  }
  const warns = (version) => {
    useVersion(version)
    return fixture(t).warnings.some((warning) => warning.includes('不在支持范围'))
  }
  try {
    assert.equal(warns('0.2.2-rc.5'), false, 'DSH 0.2.2-rc.5 不应触发版本告警')
    assert.equal(warns('0.3.0-rc.2'), false, 'DSH 0.3.0-rc.2 不应触发版本告警')
    assert.equal(warns('0.3.0'), false, 'DSH 0.3.0 不应触发版本告警')
    assert.equal(warns('0.4.0-rc.1'), false, 'DSH 0.4.0-rc.1 不应触发版本告警')
    assert.equal(warns('0.4.0'), false, 'DSH 0.4.0 不应触发版本告警')
    assert.equal(warns('0.5.0'), true, '不支持的 major.minor 仍应告警')
  } finally {
    if (previous === undefined) delete process.env.DSH_INSTALL_DIR
    else process.env.DSH_INSTALL_DIR = previous
  }
})

async function dashboard(fx, sessionId = 's') {
  return (await fx.rpcHandlers.get('/dsh-image-reference')('dashboard', { sessionId })).value
}

test('失败、空流与被中断的替换不计收益，重试只计一次', async (t) => {
  const fx = fixture(t)
  await fx.request({}, true)
  await assert.rejects(fx.request({ async *behavior() { yield DELTA; throw new Error('failed') } }, true))
  await fx.request({ async *behavior() {} }, true)
  await fx.request({ async *behavior() { yield DELTA; yield { type: 'finish', reason: { kind: 'aborted' } } } }, true)
  const snap = await dashboard(fx)
  assert.equal(snap.session.replaced, 0)
  assert.equal(snap.totals.originalBytes, 0)
  assert.deepEqual(snap.session.ttft.samples, [])
  await fx.request({}, true)
  assert.equal((await dashboard(fx)).totals.replaced, 1)
})

test('会话之间不共享回读判定，重启后同一工具结果不重复计数', async (t) => {
  const fx = fixture(t)
  await fx.request({}, true)
  await fx.request({}, true)
  const tool = { id: 'tool', role: 'tool', content: MESSAGES[0].content }
  await fx.request({ sessionId: 'other', messages: [tool] }, true)
  assert.equal((await dashboard(fx, 'other')).session.rereads, 0)
  await fx.close()
  const next = fixture(t, {}, { dir: fx.dir })
  await next.request({ messages: [tool] }, true)
  await next.request({ messages: [tool] }, true)
  assert.equal((await dashboard(next)).session.rereads, 1)
  assert.equal((await dashboard(next)).totals.rereads, 1)
  await next.close()
})

test('DSH 原生卸载保留文字，不计入替换、体积或 TTFT', async (t) => {
  const fx = fixture(t)
  const messages = [{ ...MESSAGES[0], content: [{ ...MESSAGES[0].content[0], offloaded: true }] }]
  const result = await fx.request({ messages, async *behavior() { yield DELTA; yield FINISH } }, true)
  assert.equal(firstBlock(result).type, 'text')
  const { session } = await dashboard(fx)
  assert.equal(session.replaced, 0)
  assert.equal(session.originalBytes, 0)
  assert.equal(session.savedBytes, 0)
  assert.equal(session.images[0].status, 'offloaded')
  assert.deepEqual(session.ttft.samples, [])
})

test('稳定引用比原图慢时负收益在重启后保留', async (t) => {
  const fx = fixture(t)
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  for (const ms of [100, 150, 300]) {
    await fx.request({ async *behavior() { t.mock.timers.tick(ms); yield DELTA; yield FINISH } }, true)
  }
  assert.equal((await dashboard(fx)).session.ttft.estimatedSavedMs, -200)
  await fx.close()
  const next = fixture(t, {}, { dir: fx.dir })
  const { totals, session } = await dashboard(next)
  assert.equal(totals.ttft.estimatedSavedMs, -200)
  assert.equal(session.ttft.estimatedSavedMs, -200)
  assert.equal(session.ttft.estimateCount, 1)
  await next.close()
})

test('首次替换与新工具图片在同一请求出现，不追溯认定为回读', async (t) => {
  const fx = fixture(t)
  await fx.request({}, true)
  const tool = { id: 'tool', role: 'tool', content: MESSAGES[0].content }
  await fx.request({ messages: [...MESSAGES, tool] }, true)
  assert.equal((await dashboard(fx)).session.rereads, 0)
})

test('面板清空遇到磁盘错误时返回失败，恢复后可以重试', async (t) => {
  const fx = fixture(t)
  const handler = fx.rpcHandlers.get('/dsh-image-reference')
  fs.mkdirSync(fx.file)
  try {
    for (const action of ['clearAll', 'clearCaptions']) {
      const result = await handler('dashboard', { action })
      assert.equal(result.ok, false)
      assert.equal(result.error.code, 'clear-failed')
      assert.ok(!result.error.message.includes(fx.dir))
    }
  } finally {
    fs.rmdirSync(fx.file)
  }
  assert.equal((await handler('dashboard', { action: 'clearAll' })).ok, true)
})

test('旧账本回读只匹配同会话的历史替换', async (t) => {
  const key = occurrenceKey('s', MESSAGES[0], '0', MESSAGES[0].content[0])
  const fx = fixture(t, {}, { savedState: {
    version: 1, sent: { [key]: 1 }, forms: { [key]: { policy: 'p', form: 'path', at: 2 } },
  } })
  const messages = [{ id: 'tool', role: 'tool', content: MESSAGES[0].content }]
  await fx.request({ messages, sessionId: 'other' }, true)
  await fx.request({ messages }, true)
  assert.equal((await dashboard(fx, 'other')).session.rereads, 0)
  assert.equal((await dashboard(fx)).session.rereads, 1)
})
