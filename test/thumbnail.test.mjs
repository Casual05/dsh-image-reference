import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'

import { readSettings, thumbKeyOf } from '../lib/config.js'
import { ThumbnailService, longEdgeDimensions } from '../lib/thumbnail.js'
import { StateStore } from '../lib/state.js'

const REF = { attachmentId: 'sha256:aaaa', mediaType: 'image/png', bytes: 10, width: 1920, height: 1080 }

function makeState() {
  const store = new StateStore({
    file: path.join(os.tmpdir(), `dsh-image-reference-thumb-${Date.now()}.json`),
    persist: false,
    logger: { warn() {} },
  })
  store.load()
  return store
}

function makeAttachments(options = {}) {
  const calls = { read: 0, save: 0, targets: [] }
  return {
    calls,
    async readImageRequest(ref, target) {
      calls.read += 1
      calls.targets.push(target)
      if (options.fail === true) throw new Error('read failed')
      return { data: new Uint8Array([1, 2, 3]), mediaType: ref.mediaType, width: target.width, height: target.height }
    },
    async saveImage(input) {
      calls.save += 1
      return {
        attachmentId: 'sha256:thumb',
        mediaType: input.mediaType,
        bytes: input.data.length,
        width: 320,
        height: 180,
      }
    },
  }
}

test('longEdgeDimensions 等比缩放、只缩不放', () => {
  assert.deepEqual(longEdgeDimensions(1920, 1080, 320), { width: 320, height: 180 })
  assert.deepEqual(longEdgeDimensions(1080, 1920, 320), { width: 180, height: 320 })
  assert.deepEqual(longEdgeDimensions(200, 100, 320), { width: 200, height: 100 })
  assert.deepEqual(longEdgeDimensions(1, 1, 320), { width: 1, height: 1 })
})

test('成功生成并缓存缩略图', async () => {
  const settings = readSettings({ features: { thumbnail: true } })
  const state = makeState()
  const attachments = makeAttachments()
  const service = new ThumbnailService({ attachments, settings: () => settings, state, logger: { info() {}, warn() {} } })
  service.enqueue({ ref: REF })
  await service.drain()
  const key = thumbKeyOf(REF.attachmentId, settings.thumbnail)
  assert.equal(state.getThumb(key).attachmentId, 'sha256:thumb')
  assert.equal(attachments.calls.read, 1)
  assert.equal(attachments.calls.save, 1)
  assert.equal(service.stats().ok, 1)
})

test('同一张图重复入队只生成一次', async () => {
  const settings = readSettings({ features: { thumbnail: true } })
  const state = makeState()
  const attachments = makeAttachments()
  const service = new ThumbnailService({ attachments, settings: () => settings, state, logger: { info() {}, warn() {} } })
  service.enqueue({ ref: REF })
  service.enqueue({ ref: { ...REF } })
  await service.drain()
  assert.equal(attachments.calls.read, 1)
})

test('失败后记冷却，重复入队被跳过', async () => {
  const settings = readSettings({ features: { thumbnail: true } })
  const state = makeState()
  const attachments = makeAttachments({ fail: true })
  const service = new ThumbnailService({ attachments, settings: () => settings, state, logger: { info() {}, warn() {} } })
  service.enqueue({ ref: REF })
  await service.drain()
  service.enqueue({ ref: REF })
  await service.drain()
  assert.equal(attachments.calls.read, 1)
  assert.equal(service.stats().skipped, 1)
})

test('缩略图请求同时携带 DSH 0.2.x 与 0.3.x 所需的字节上限字段', async () => {
  const settings = readSettings({ features: { thumbnail: true } })
  const state = makeState()
  const attachments = makeAttachments()
  const service = new ThumbnailService({ attachments, settings: () => settings, state, logger: { info() {}, warn() {} } })
  service.enqueue({ ref: REF })
  await service.drain()
  assert.equal(attachments.calls.targets.length, 1)
  const target = attachments.calls.targets[0]
  for (const field of ['width', 'height', 'maxBytes', 'maxImageBytes', 'imageTargetBytes']) {
    assert.ok(Number.isInteger(target[field]) && target[field] > 0, `${field} 必须是正整数`)
  }
  assert.equal(target.maxBytes, settings.thumbnail.maxBytes)
  assert.equal(target.maxImageBytes, settings.thumbnail.maxBytes)
  assert.equal(target.imageTargetBytes, settings.thumbnail.maxBytes)
  assert.ok(target.imageTargetBytes <= target.maxImageBytes)
})
