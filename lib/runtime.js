import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { appliesTo, captionKeyOf, legacyCaptionKeysOf, readSettings, resolveCaptionRoute, resolveStatePath, thumbKeyOf } from './config.js'
import { CapabilityCache } from './capabilities.js'
import { CaptionService } from './caption.js'
import { renderCachedCaption } from './presets.js'
import { hasAgentMessage, hasImageDeep, projectMessages } from './projection.js'
import { emptyTtft, MAX_REREAD_KEYS, StateStore } from './state.js'
import { isSmallerThumbnail, ThumbnailService } from './thumbnail.js'

const WRAPPER = Symbol.for('dsh-image-reference.wrapper')
const IMAGE_ONCE_WRAPPER = Symbol.for('dsh-image-once.wrapper')
const SUCCESS = new Set(['stop', 'tool-calls', 'max-tokens'])

/** 宿主装配。DSH API 由入口注入，便于测试真正的包装和卸载流程。 */
export function installImageReference(ctx, config, { BlockAssembler, createUserMessage, resolveImageAttachmentAccess }) {
  const logger = ctx.logger
  const log = {
    info: (message) => logger?.info?.(`[image-reference] ${message}`),
    warn: (message) => logger?.warn?.(`[image-reference] ${message}`),
  }
  const settingsOf = () => readSettings(config)
  const initial = settingsOf()
  const state = new StateStore({
    ...initial.state,
    file: resolveStatePath(initial, {
      homeDir: process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'),
      profileDir: process.env.DSH_PROFILE_DIR,
      profileName: process.env.DSH_PROFILE,
    }),
    logger,
  })
  state.load()
  checkDshVersion(log)

  const capabilities = new CapabilityCache({ llm: ctx.llm })
  const thumbs = new ThumbnailService({ attachments: ctx.attachments, settings: settingsOf, state, logger })
  const captions = new CaptionService({
    llm: ctx.llm, createUserMessage, BlockAssembler, settings: settingsOf, state, logger,
    onModalities: (route, modalities) => capabilities.observe(route.provider, route.model, modalities),
    onStored: ({ ref, entry, provider, model }) => {
      const settings = settingsOf()
      if (capabilities.known(provider, model) === true
        && thumbnailAllowedFor(settings, entry, false)
        && thumbnailWorthTrying(ref, settings.thumbnail)) {
        thumbs.enqueue({ ref })
      }
    },
    onFailed: ({ ref, provider, model }) => {
      const settings = settingsOf()
      if (capabilities.known(provider, model) === true
        && thumbnailAllowedFor(settings, undefined, true)
        && thumbnailWorthTrying(ref, settings.thumbnail)) {
        thumbs.enqueue({ ref })
      }
    },
  })
  const lastProjectionSummary = new Map()
  const sessionStats = new Map()
  const routeTtft = new Map()
  const persisted = state.getTelemetry()
  let globalTtft = { ...emptyTtft(), ...persisted.totals.ttft, samples: (persisted.totals.ttft?.samples ?? []).slice() }
  let totalReplaced = persisted.totals.replaced
  let totalRereads = persisted.totals.rereads
  let totalOriginalBytes = persisted.totals.originalBytes
  let totalSavedBytes = persisted.totals.savedBytes
  for (const [routeKey, route] of Object.entries(persisted.routes)) {
    routeTtft.set(routeKey, { ...route })
  }
  for (const [sid, saved] of Object.entries(persisted.sessions)) {
    const images = new Map()
    for (const [attId, img] of Object.entries(saved.images ?? {})) {
      images.set(attId, { ...img })
    }
    sessionStats.set(sid, {
      ...(saved.parentSession ? { parentSession: saved.parentSession } : {}),
      replaced: saved.replaced,
      rereads: saved.rereads,
      rereadKeys: new Set(saved.rereadKeys),
      originalBytes: saved.originalBytes,
      savedBytes: saved.savedBytes,
      lastUpdatedAt: saved.lastUpdatedAt,
      images,
      ttft: { ...emptyTtft(), ...saved.ttft, samples: (saved.ttft?.samples ?? []).slice() },
    })
  }
  let generation = 0
  let disposed = false
  let lastClear = initial.state.clearToken
  let lastClearCaptions = initial.state.clearCaptionsToken
  ctx.on('loader/volatile-update', async () => {
    const { clearToken, clearCaptionsToken } = settingsOf().state
    const clearAll = clearToken > 0 && clearToken !== lastClear
    const clearCaptions = clearCaptionsToken > 0 && clearCaptionsToken !== lastClearCaptions
    lastClear = clearToken
    lastClearCaptions = clearCaptionsToken
    if (disposed || (!clearAll && !clearCaptions)) return
    await clearMemory(clearAll)
  })

  async function clearMemory(clearAll) {
    generation += 1
    captions.reset()
    if (clearAll) {
      thumbs.reset()
      lastProjectionSummary.clear()
      sessionStats.clear()
      routeTtft.clear()
      globalTtft = emptyTtft()
      totalReplaced = 0
      totalRereads = 0
      totalOriginalBytes = 0
      totalSavedBytes = 0
      await state.clearAll()
    } else {
      await state.clearCaches(['captions'])
    }
  }

  const registry = () => {
    const adapters = ctx.llm?.adapters
    return adapters instanceof Map ? adapters : undefined
  }
  const wrappers = new WeakMap()
  const installed = new Map()
  let conflictReported = false

  function localFile(hostPath, expectedBytes) {
    if (typeof hostPath !== 'string') return false
    const stat = fs.statSync(hostPath, { throwIfNoEntry: false })
    return stat?.isFile() === true && (expectedBytes === undefined || stat.size === expectedBytes)
  }

  function pathFor(ref) {
    try {
      const access = resolveImageAttachmentAccess(ctx.attachments, (hostPath) => {
        const processPath = ctx.get('fs')?.processPathFromHostPath(hostPath)
        return processPath && localFile(hostPath, ref.bytes) ? processPath : undefined
      }, ref)
      return access?.readonlyPath
    } catch {
      return undefined
    }
  }

  function thumbFor(ref, cfg) {
    const key = thumbKeyOf(ref.attachmentId, cfg)
    const thumb = state.getThumb(key)
    if (!isSmallerThumbnail(thumb, ref, cfg)) return undefined
    try {
      const hostPath = ctx.attachments?.imageHostPath?.(thumb)
      if (localFile(hostPath, thumb.bytes)) return thumb
    } catch {
      // 路径失效或无法验证时本次不用该引用。
    }
    state.forgetThumb(key)
    return undefined
  }

  function thumbnailWorthTrying(ref, cfg) {
    return Math.max(ref.width, ref.height) > cfg.longEdge && ref.bytes > 0
  }

  function thumbnailAllowedFor(settings, captionEntry, captionFailed = false) {
    if (!settings.features.thumbnail) return false
    if (settings.thumbnail.scope === 'all') return true
    if (settings.caption.preset === 'ui-layout') return true
    if (settings.caption.preset !== 'auto') return false
    if (captionEntry?.data?.preset === 'ui-layout') return true
    // 降级解耦：未开启描述或描述失败导致无法分类时，允许缩略图兜底。
    return !settings.features.caption || captionFailed
  }

  function commit(planned, options, policy, supportsImage) {
    const settings = settingsOf()
    const confirmed = supportsImage === true ? planned.pending : []
    state.markSent(confirmed.map(({ key }) => key))
    for (const [key, form] of planned.forms) state.putForm(key, policy, form)

    const captionRoute = resolveCaptionRoute(settings, options.provider, options.model)
    const captionSupport = capabilities.known(captionRoute.provider, captionRoute.model)
    const refs = new Map(planned.seen)
    for (const { key, ref } of confirmed) refs.set(key, ref)
    const uniqueRefs = new Set()
    const imageAllowed = supportsImage ?? capabilities.known(options.provider, options.model)
    for (const ref of refs.values()) {
      if (!ref?.attachmentId || uniqueRefs.has(ref.attachmentId)) continue
      uniqueRefs.add(ref.attachmentId)
      if (settings.features.caption) {
        captions.enqueue({
          ref, provider: options.provider, model: options.model, sessionId: options.sessionId,
          supportsImage: captionSupport,
        })
      }
      const cKey = captionKeyOf(ref.attachmentId, settings.caption, captionRoute)
      const captionEntry = state.getCaption(cKey)
      if (thumbnailAllowedFor(settings, captionEntry, state.hasFailure(cKey)) && imageAllowed === true && thumbnailWorthTrying(ref, settings.thumbnail)) {
        thumbs.enqueue({ ref })
      }
    }
    if (settings.log === 'verbose') {
      log.info(`本次替换 ${planned.replaced} 个图片块，成功记账 ${confirmed.length} 个首次图片块`)
    }
  }

  function parentSessionOf(sessionId) {
    if (sessionId === undefined || sessionId === null) return undefined
    try {
      const header = ctx.get('agents')?.get?.(sessionId)?.session?.header
      const parent = header?.parentSession
      return typeof parent === 'string' && parent.length > 0 && parent !== String(sessionId) ? parent : undefined
    } catch {
      return undefined
    }
  }

  function serializeTotals() {
    return {
      replaced: totalReplaced,
      rereads: totalRereads,
      originalBytes: totalOriginalBytes,
      savedBytes: totalSavedBytes,
      ttft: { ...globalTtft, samples: globalTtft.samples.slice() },
    }
  }

  function serializeSessionBucket(bucket) {
    return {
      ...(bucket.parentSession ? { parentSession: bucket.parentSession } : {}),
      replaced: bucket.replaced,
      rereads: bucket.rereads,
      rereadKeys: [...bucket.rereadKeys],
      originalBytes: bucket.originalBytes,
      savedBytes: bucket.savedBytes,
      lastUpdatedAt: bucket.lastUpdatedAt,
      ttft: { ...bucket.ttft, samples: bucket.ttft.samples.slice() },
      images: Object.fromEntries(bucket.images),
    }
  }

  function recordTelemetry(planned, options, settings, firstTokenMs) {
    const details = planned.details ?? []
    if (details.length === 0) return
    const sid = options.sessionId === undefined ? '-' : String(options.sessionId)
    let bucket = sessionStats.get(sid)
    if (bucket !== undefined) {
      // LRU：活跃会话移至队尾，与落盘按 lastUpdatedAt 淘汰保持一致。
      sessionStats.delete(sid)
      sessionStats.set(sid, bucket)
    } else {
      if (sessionStats.size >= 48) {
        sessionStats.delete(sessionStats.keys().next().value)
      }
      bucket = { replaced: 0, rereads: 0, rereadKeys: new Set(), originalBytes: 0, savedBytes: 0, lastUpdatedAt: Date.now(), images: new Map(), ttft: emptyTtft() }
      sessionStats.set(sid, bucket)
    }
    const parentSession = parentSessionOf(options.sessionId)
    if (parentSession !== undefined) bucket.parentSession = parentSession
    const now = Date.now()
    bucket.lastUpdatedAt = now
    const captionRoute = resolveCaptionRoute(settings, options.provider, options.model)
    // 仅依据本轮开始前的记录。旧账本或面板图片被淘汰时，从本会话的 forms 恢复。
    const rereads = new Set()
    let priorForms
    for (const item of details) {
      if (options.sessionId == null || !item.fromTool || item.status !== 'first'
        || !item.ref?.attachmentId || bucket.rereadKeys.has(item.key)) continue
      const id = item.ref.attachmentId
      if (!bucket.images.get(id)?.replacedCount && !priorForms) {
        priorForms = new Set()
        for (const key of Object.keys(state.data.forms)) {
          if (key.startsWith(sid + '\u0000')) priorForms.add(key.split('\u0000').slice(3).join('\u0000'))
        }
      }
      if (bucket.images.get(id)?.replacedCount > 0 || priorForms?.has(id)) rereads.add(item.key)
    }
    for (const item of details) {
      const ref = item.ref
      if (!ref?.attachmentId) continue
      const isReplaced = item.status === 'caption' || item.status === 'both' || item.status === 'thumbnail' || item.status === 'path'
      const orig = Number(ref.bytes) || 0
      const saved = isReplaced ? Math.max(0, orig - item.thumbBytes - item.textBytes) : 0
      const prev = bucket.images.get(ref.attachmentId)
      if (isReplaced) {
        bucket.replaced += 1
        bucket.originalBytes += orig
        bucket.savedBytes += saved
        totalReplaced += 1
        totalOriginalBytes += orig
        totalSavedBytes += saved
      } else if (rereads.delete(item.key)) {
        bucket.rereadKeys.add(item.key)
        if (bucket.rereadKeys.size > MAX_REREAD_KEYS) bucket.rereadKeys.delete(bucket.rereadKeys.values().next().value)
        bucket.rereads += 1
        totalRereads += 1
      }
      const cKey = captionKeyOf(ref.attachmentId, settings.caption, captionRoute)
      bucket.images.set(ref.attachmentId, {
        attachmentId: ref.attachmentId,
        width: Number(ref.width) || 0,
        height: Number(ref.height) || 0,
        bytes: Number(ref.bytes) || 0,
        mediaType: ref.mediaType ?? '',
        status: item.status,
        captionKey: cKey,
        thumbBytes: item.thumbBytes || prev?.thumbBytes || 0,
        textBytes: item.textBytes || prev?.textBytes || 0,
        replacedCount: (prev?.replacedCount ?? 0) + (isReplaced ? 1 : 0),
        savedBytes: (prev?.savedBytes ?? 0) + saved,
        lastSeenAt: now,
      })
    }
    if (firstTokenMs !== null) recordTtft(planned, options, firstTokenMs, bucket)
    state.saveTelemetrySession(sid, serializeSessionBucket(bucket), serializeTotals())
  }

  function recordTtft(planned, options, ttftMs, bucket) {
    if (!Number.isFinite(ttftMs) || ttftMs < 0) return
    const details = planned.details ?? []
    const fullImages = details.filter((d) => d.status === 'first' || d.status === 'recent' || d.status === 'waiting' || d.status === 'original').length
    const replaced = planned.replaced ?? 0
    if (fullImages === 0 && replaced === 0) return
    const newlyReplaced = details.filter((d) => d.isFirstReplace === true).length
    const kind = fullImages > 0 ? 'full' : (newlyReplaced > 0 ? 'firstReplace' : 'steady')
    const routeKey = `${options.provider}/${options.model}`
    let route = routeTtft.get(routeKey)
    if (route === undefined) {
      route = { fullSum: 0, fullCount: 0, firstSum: 0, firstCount: 0, steadySum: 0, steadyCount: 0 }
      routeTtft.set(routeKey, route)
    }
    let savedMs
    if (kind === 'full') {
      route.fullSum += ttftMs
      route.fullCount += 1
    } else if (kind === 'firstReplace') {
      route.firstSum += ttftMs
      route.firstCount += 1
    } else {
      route.steadySum += ttftMs
      route.steadyCount += 1
      if (route.fullCount > 0) {
        savedMs = route.fullSum / route.fullCount - ttftMs
      }
    }
    const sample = { kind, ttftMs: Math.round(ttftMs), replaced, fullImages, at: Date.now() }
    const applyTo = (acc) => {
      if (kind === 'full') {
        acc.fullSum += ttftMs
        acc.fullCount += 1
      } else if (kind === 'firstReplace') {
        acc.firstSum += ttftMs
        acc.firstCount += 1
      } else {
        acc.steadySum += ttftMs
        acc.steadyCount += 1
        if (savedMs !== undefined) {
          acc.estimatedSavedMs += savedMs
          acc.estimateCount += 1
        }
      }
      acc.samples.push(sample)
      if (acc.samples.length > 16) acc.samples.shift()
    }
    applyTo(globalTtft)
    applyTo(bucket.ttft)
    state.saveTelemetryRoute(routeKey, { ...route })
  }

  function summarizeTtft(acc) {
    const fullAvgMs = acc.fullCount > 0 ? Math.round(acc.fullSum / acc.fullCount) : null
    const firstReplaceAvgMs = acc.firstCount > 0 ? Math.round(acc.firstSum / acc.firstCount) : null
    const steadyAvgMs = acc.steadyCount > 0 ? Math.round(acc.steadySum / acc.steadyCount) : null
    const deltaMs = fullAvgMs !== null && steadyAvgMs !== null ? fullAvgMs - steadyAvgMs : null
    const reductionPct = deltaMs !== null && fullAvgMs > 0 ? Math.round((deltaMs / fullAvgMs) * 1000) / 10 : null
    return {
      fullAvgMs,
      firstReplaceAvgMs,
      steadyAvgMs,
      fullCount: acc.fullCount,
      firstReplaceCount: acc.firstCount,
      steadyCount: acc.steadyCount,
      replacedCount: acc.firstCount + acc.steadyCount,
      deltaMs,
      reductionPct,
      estimateCount: acc.estimateCount,
      estimatedSavedMs: Math.round(acc.estimatedSavedMs),
      samples: acc.samples.slice(),
    }
  }

  function findCaptionForAttachment(attachmentId, preferredKey, settings) {
    const direct = preferredKey ? state.getCaption(preferredKey) : undefined
    if (direct !== undefined) return { entry: direct, key: preferredKey }
    for (const [key, entry] of Object.entries(state.data.captions)) {
      if (key.includes(JSON.stringify(attachmentId)) && entry && typeof entry === 'object') {
        return { entry, key }
      }
    }
    return { entry: undefined, key: preferredKey }
  }

  function formatCachedItem(item, settings) {
    const { entry, key } = findCaptionForAttachment(item.attachmentId, item.captionKey, settings)
    const sentPreview = entry ? (renderCachedCaption(entry, settings.caption) ?? entry.text ?? '') : ''
    const storedText = entry
      ? (renderCachedCaption(entry, { ...settings.caption, maxChars: settings.caption.maxStoredChars })
        ?? entry.sourceText
        ?? entry.text
        ?? '')
      : ''
    const fail = key ? state.data.failures[key] : undefined
    return {
      attachmentId: item.attachmentId,
      width: item.width,
      height: item.height,
      bytes: item.bytes,
      mediaType: item.mediaType,
      status: item.status,
      preset: entry?.data?.preset,
      model: entry?.model ?? '',
      replacedCount: item.replacedCount,
      savedBytes: item.savedBytes,
      thumbBytes: item.thumbBytes,
      textBytes: item.textBytes || (sentPreview ? Buffer.byteLength(sentPreview, 'utf8') : 0),
      sentPreview,
      storedText,
      failedReason: fail?.reason,
      lastSeenAt: item.lastSeenAt,
    }
  }

  function attachmentDiskBytes(attachmentId) {
    try {
      const hostPath = ctx.attachments?.imageHostPath?.({ attachmentId })
      if (typeof hostPath !== 'string' || hostPath.length === 0) return 0
      const stat = fs.statSync(hostPath, { throwIfNoEntry: false })
      return stat?.isFile() === true ? Math.max(0, Number(stat.size) || 0) : 0
    } catch {
      return 0
    }
  }

  function reconstructSessionFromState(sid, settings) {
    if (sid === undefined) return undefined
    const prefix = `${sid}\u0000`
    const images = new Map()
    let replaced = 0
    for (const [key, sentAt] of Object.entries(state.data.sent)) {
      if (!key.startsWith(prefix)) continue
      const parts = key.split('\u0000')
      if (parts.length < 4) continue
      const attachmentId = parts.slice(3).join('\u0000')
      if (!attachmentId) continue
      const formEntry = state.data.forms[key]
      const form = typeof formEntry?.form === 'string' ? formEntry.form : undefined
      if (form !== undefined) replaced += 1
      const at = Math.max(Number(sentAt) || 0, Number(formEntry?.at) || 0)
      const prev = images.get(attachmentId)
      images.set(attachmentId, {
        attachmentId,
        width: 0,
        height: 0,
        bytes: prev?.bytes ?? 0,
        mediaType: '',
        status: form ?? prev?.status ?? 'first',
        captionKey: '',
        thumbBytes: 0,
        textBytes: 0,
        replacedCount: (prev?.replacedCount ?? 0) + (form !== undefined ? 1 : 0),
        savedBytes: 0,
        lastSeenAt: Math.max(prev?.lastSeenAt ?? 0, at),
      })
    }
    if (images.size === 0) return undefined
    let originalBytes = 0
    let savedBytes = 0
    for (const item of images.values()) {
      const diskBytes = attachmentDiskBytes(item.attachmentId)
      if (diskBytes > 0) {
        item.bytes = diskBytes
        const { entry } = findCaptionForAttachment(item.attachmentId, '', settings)
        const preview = entry ? (renderCachedCaption(entry, settings.caption) ?? entry.text ?? '') : ''
        const textBytes = preview ? Buffer.byteLength(preview, 'utf8') : 0
        item.textBytes = textBytes
        if (item.replacedCount > 0) {
          const perSaved = Math.max(0, diskBytes - textBytes)
          item.savedBytes = perSaved * item.replacedCount
          originalBytes += diskBytes * item.replacedCount
          savedBytes += item.savedBytes
        }
      }
    }
    return {
      replaced,
      rereads: 0,
      originalBytes,
      savedBytes,
      lastUpdatedAt: 0,
      images,
      ttft: emptyTtft(),
    }
  }

  function isDescendantOf(candidateSid, rootSid) {
    let cursor = sessionStats.get(candidateSid)?.parentSession
    const visited = new Set([candidateSid])
    while (typeof cursor === 'string' && cursor.length > 0 && !visited.has(cursor)) {
      if (cursor === rootSid) return true
      visited.add(cursor)
      cursor = sessionStats.get(cursor)?.parentSession
    }
    return false
  }

  function mergeSessionBuckets(buckets) {
    if (buckets.length === 0) return undefined
    if (buckets.length === 1) return buckets[0]
    const merged = {
      replaced: 0,
      rereads: 0,
      originalBytes: 0,
      savedBytes: 0,
      lastUpdatedAt: 0,
      images: new Map(),
      ttft: emptyTtft(),
    }
    const allSamples = []
    for (const b of buckets) {
      merged.replaced += b.replaced
      merged.rereads += b.rereads
      merged.originalBytes += b.originalBytes
      merged.savedBytes += b.savedBytes
      merged.lastUpdatedAt = Math.max(merged.lastUpdatedAt, b.lastUpdatedAt || 0)
      merged.ttft.fullSum += b.ttft.fullSum
      merged.ttft.fullCount += b.ttft.fullCount
      merged.ttft.firstSum += b.ttft.firstSum
      merged.ttft.firstCount += b.ttft.firstCount
      merged.ttft.steadySum += b.ttft.steadySum
      merged.ttft.steadyCount += b.ttft.steadyCount
      merged.ttft.estimatedSavedMs += b.ttft.estimatedSavedMs
      merged.ttft.estimateCount += b.ttft.estimateCount
      allSamples.push(...(b.ttft.samples ?? []))
      for (const [attId, img] of b.images) {
        const prev = merged.images.get(attId)
        if (prev === undefined) {
          merged.images.set(attId, { ...img })
        } else {
          const newer = (img.lastSeenAt || 0) >= (prev.lastSeenAt || 0) ? img : prev
          merged.images.set(attId, {
            ...newer,
            width: newer.width || prev.width || img.width,
            height: newer.height || prev.height || img.height,
            bytes: newer.bytes || prev.bytes || img.bytes,
            replacedCount: (prev.replacedCount || 0) + (img.replacedCount || 0),
            savedBytes: (prev.savedBytes || 0) + (img.savedBytes || 0),
            lastSeenAt: Math.max(prev.lastSeenAt || 0, img.lastSeenAt || 0),
          })
        }
      }
    }
    allSamples.sort((a, b) => (a.at || 0) - (b.at || 0))
    merged.ttft.samples = allSamples.slice(-16)
    return merged
  }

  function resolveSessionBucket(sid, settings) {
    if (sid === undefined) return undefined
    const buckets = []
    const own = sessionStats.get(sid)
    if (own !== undefined) buckets.push(own)
    for (const [childSid, childBucket] of sessionStats) {
      if (childSid !== sid && isDescendantOf(childSid, sid)) {
        buckets.push(childBucket)
      }
    }
    if (buckets.length > 0) return mergeSessionBuckets(buckets)
    return reconstructSessionFromState(sid, settings)
  }

  function getDashboardSnapshot(sessionId) {
    const settings = settingsOf()
    const sid = sessionId === undefined || sessionId === null || sessionId === '' ? undefined : String(sessionId)
    const bucket = resolveSessionBucket(sid, settings)
    const sessionImages = bucket
      ? [...bucket.images.values()]
        .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
        .map((item) => formatCachedItem(item, settings))
      : []

    const seenGlobal = new Set()
    const allCachedImages = []
    for (const [key, entry] of Object.entries(state.data.captions)) {
      if (!entry || typeof entry !== 'object') continue
      let attachmentId = key
      try {
        const parsed = JSON.parse(key)
        if (Array.isArray(parsed) && typeof parsed[0] === 'string') attachmentId = parsed[0]
      } catch {
        // 兼容旧格式 key。
      }
      if (seenGlobal.has(attachmentId)) continue
      seenGlobal.add(attachmentId)
      const live = bucket?.images.get(attachmentId)
      allCachedImages.push(formatCachedItem(live ?? {
        attachmentId,
        width: 0,
        height: 0,
        bytes: 0,
        mediaType: '',
        status: 'caption',
        captionKey: key,
        thumbBytes: 0,
        textBytes: 0,
        replacedCount: 0,
        savedBytes: 0,
        lastSeenAt: Number(entry.createdAt) || 0,
      }, settings))
    }
    allCachedImages.sort((a, b) => b.lastSeenAt - a.lastSeenAt)

    const cStats = captions.stats()
    const tStats = thumbs.stats()
    const presetCounts = { 'ui-layout': 0, 'error-screenshot': 0, standard: 0, other: 0 }
    for (const item of allCachedImages) {
      if (item.preset === 'ui-layout') presetCounts['ui-layout'] += 1
      else if (item.preset === 'error-screenshot') presetCounts['error-screenshot'] += 1
      else if (item.preset === 'standard') presetCounts.standard += 1
      else presetCounts.other += 1
    }
    return {
      status: conflictReported ? 'conflict' : 'active',
      settings: {
        caption: settings.features.caption,
        thumbnail: settings.features.thumbnail,
        thumbnailScope: settings.thumbnail.scope,
        subagents: settings.features.subagents,
        keepRecentTurns: settings.features.keepRecentTurns,
        minImages: settings.features.minImages,
        preset: settings.caption.preset,
        language: settings.caption.language,
        maxChars: settings.caption.maxChars,
        maxStoredChars: settings.caption.maxStoredChars,
        persist: settings.state.persist,
      },
      totals: {
        replaced: totalReplaced,
        rereads: totalRereads,
        originalBytes: totalOriginalBytes,
        savedBytes: totalSavedBytes,
        sentCount: Object.keys(state.data.sent).length,
        captionCount: Object.keys(state.data.captions).length,
        thumbCount: Object.keys(state.data.thumbs).length,
        captionRunning: cStats.running,
        captionQueued: cStats.queued,
        thumbRunning: tStats.running,
        thumbQueued: tStats.queued,
        presetCounts,
        ttft: summarizeTtft(globalTtft),
      },
      session: {
        sessionId: sid ?? null,
        replaced: bucket?.replaced ?? 0,
        rereads: bucket?.rereads ?? 0,
        originalBytes: bucket?.originalBytes ?? 0,
        savedBytes: bucket?.savedBytes ?? 0,
        ttft: summarizeTtft(bucket?.ttft ?? emptyTtft()),
        images: sessionImages,
      },
      allCachedImages: allCachedImages.slice(0, 60),
    }
  }

  function reportProjection(options, level, { waiting, paths }) {
    if (level === 'off') return
    const key = JSON.stringify([String(options.sessionId), options.provider, options.model])
    if (waiting === 0 && paths === 0) {
      lastProjectionSummary.delete(key)
      return
    }
    const summary = `历史图片：${waiting} 张等待描述或缩略图而保留原图，${paths} 张使用本地路径引用`
    if (level !== 'verbose' && lastProjectionSummary.get(key) === summary) return
    if (!lastProjectionSummary.has(key) && lastProjectionSummary.size >= 128) {
      lastProjectionSummary.delete(lastProjectionSummary.keys().next().value)
    }
    lastProjectionSummary.set(key, summary)
    log.info(summary)
  }

  function dispatch(streamOf, options, preparedSupportsImage) {
    if (disposed || conflictReported || !options || options.purpose !== undefined) return streamOf(options)
    let settings
    let subagent
    try {
      settings = settingsOf()
      if (!appliesTo(settings, options.provider, options.model)) return streamOf(options)
      if (!Array.isArray(options.messages) || !options.messages.some((message) => hasImageDeep(message?.content))) {
        return streamOf(options)
      }
      const header = ctx.get('agents')?.get?.(options.sessionId)?.session?.header
      subagent = header ? header.origin === 'subagent' : hasAgentMessage(options.messages)
      if (!settings.features.subagents && subagent) return streamOf(options)
    } catch (error) {
      log.warn(`识别图片请求失败，按原样发送：${error?.message ?? error}`)
      return streamOf(options)
    }
    return dispatchWrapped(streamOf, options, settings, preparedSupportsImage, subagent)
  }

  async function* dispatchWrapped(streamOf, options, settings, preparedSupportsImage, subagent) {
    let planned
    let supportsImage
    let policy
    const startedIn = generation
    try {
      const { provider, model } = options
      supportsImage = preparedSupportsImage ?? capabilities.known(provider, model)
      const captionRoute = resolveCaptionRoute(settings, provider, model)
      const canDescribe = settings.features.caption && capabilities.known(captionRoute.provider, captionRoute.model) !== false
      const policyFields = (captionKey) => [
        provider, model, settings.features.caption, settings.features.thumbnail, captionKey, thumbKeyOf('', settings.thumbnail),
      ]
      policy = JSON.stringify([...policyFields(captionKeyOf('', settings.caption, captionRoute)), settings.thumbnail.scope])
      const legacyPolicies = legacyCaptionKeysOf('', settings.caption, captionRoute)
        .map((key) => JSON.stringify(policyFields(key)))
      const captionsForRequest = new Map()
      const captionEntries = new Map()
      const captionKeys = new Map()
      const thumbsForRequest = new Map()
      const pathsForRequest = new Map()
      const captionKey = (ref) => memoized(captionKeys, ref, () => captionKeyOf(ref.attachmentId, settings.caption, captionRoute))
      const captionEntry = (ref) => memoized(captionEntries, ref, () => state.getCaption(captionKey(ref)))
      planned = projectMessages(options.messages, {
        sessionId: options.sessionId,
        hasSent: (key) => state.isSent(key),
        minImages: settings.features.minImages,
        keepRecentTurns: settings.features.keepRecentTurns,
        agentTurns: subagent,
        features: settings.features,
        captionFor: (ref) => memoized(captionsForRequest, ref, () => {
          const caption = renderCachedCaption(captionEntry(ref), settings.caption)
          if (caption !== undefined) return caption
          for (const key of legacyCaptionKeysOf(ref.attachmentId, settings.caption, captionRoute)) {
            const previous = state.getCaptionText(key)
            if (previous !== undefined) return previous
          }
        }),
        thumbFor: (ref) => memoized(thumbsForRequest, ref, () => (
          thumbnailAllowedFor(settings, captionEntry(ref), state.hasFailure(captionKey(ref)))
            ? thumbFor(ref, settings.thumbnail)
            : undefined
        )),
        supportsImage: supportsImage === true,
        pathFor: (ref) => memoized(pathsForRequest, ref, () => pathFor(ref)),
        formFor: (key) => state.getForm(key, policy)
          ?? state.getForm(key, legacyPolicies[0])
          ?? (legacyPolicies[1] === undefined ? undefined : state.getForm(key, legacyPolicies[1])),
        waitForCaption: (ref) => canDescribe && !state.hasFailure(captionKey(ref)),
        waitForThumbnail: (ref) => thumbnailAllowedFor(settings, captionEntry(ref), state.hasFailure(captionKey(ref)))
          && supportsImage === true
          && thumbnailWorthTrying(ref, settings.thumbnail)
          && !state.hasFailure(`thumb:${thumbKeyOf(ref.attachmentId, settings.thumbnail)}`),
        allowLateThumbnail: settings.thumbnail.scope === 'ui-layout',
        language: settings.caption.language,
      })
      if (supportsImage === undefined && (planned.pending.length > 0 || settings.features.thumbnail)) {
        void capabilities.ensure(provider, model)
      }
      reportProjection(options, settings.log, planned)
    } catch (error) {
      log.warn(`请求投影失败，按原样发送：${error?.message ?? error}`)
      yield* streamOf(options)
      return
    }

    const projected = planned.messages === options.messages ? options : { ...options, messages: planned.messages }
    const startedAt = Date.now()
    let firstTokenMs = null
    let finish
    for await (const chunk of streamOf(projected)) {
      if (firstTokenMs === null && isFirstTokenChunk(chunk)) firstTokenMs = Date.now() - startedAt
      if (chunk?.type === 'finish') finish = chunk.reason
      yield chunk
    }
    if (disposed || conflictReported || startedIn !== generation || options.signal?.aborted || !SUCCESS.has(finish?.kind)) return
    try {
      recordTelemetry(planned, options, settings, firstTokenMs)
    } catch (error) {
      log.warn(`更新图片统计失败：${error?.message ?? error}`)
    }
    try {
      commit(planned, options, policy, supportsImage)
    } catch (error) {
      log.warn(`记账失败：${error?.message ?? error}`)
    }
  }

  function wrapAdapter(inner) {
    return new Proxy(inner, {
      get(target, property) {
        if (property === WRAPPER) return true
        if (property === 'stream' && typeof target.stream === 'function') {
          return (options) => dispatch((next) => target.stream(next), options)
        }
        if (property === 'prepareCall' && typeof target.prepareCall === 'function') {
          return async (provider, model, signal) => {
            const call = await target.prepareCall(provider, model, signal)
            const supportsImage = disposed ? undefined : capabilities.observe(provider, model, call.model?.inputModalities)
            return { ...call, stream: (options) => dispatch((next) => call.stream(next), options, supportsImage) }
          }
        }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  }

  function restoreAdapters(adapters) {
    for (const [provider, slot] of installed) {
      const registration = adapters?.get(provider)
      if (registration?.adapter === slot.wrapper) {
        adapters.set(provider, { ...registration, adapter: slot.original })
      }
    }
    installed.clear()
  }

  function imageOnceEnabled() {
    try {
      const entries = ctx.get('loader')?.entries?.() ?? []
      for (const entry of entries) {
        const name = entry.options?.name
        if (typeof name === 'string' && /(^|\/)dsh-image-once(\/|$)/u.test(name.replaceAll('\\', '/'))
          && entry.disabled !== true && entry.options.disabled !== true) return true
      }
    } catch (error) {
      log.warn(`无法检查插件冲突：${error?.message ?? error}`)
    }
    return false
  }

  function installAll() {
    if (disposed) return
    const adapters = registry()
    if (adapters === undefined) {
      log.warn('无法访问适配器注册表，图片请求按原样发送')
      return
    }
    if (imageOnceEnabled() || [...adapters.values()].some((entry) => entry?.adapter?.[IMAGE_ONCE_WRAPPER])) {
      restoreAdapters(adapters)
      if (!conflictReported) {
        generation += 1
        captions.reset()
        thumbs.reset()
        log.warn('检测到 dsh-image-once，暂停图片引用改写')
      }
      conflictReported = true
      return
    }
    conflictReported = false
    for (const provider of installed.keys()) {
      if (!adapters.has(provider)) installed.delete(provider)
    }
    for (const [provider, registration] of adapters) {
      const original = registration?.adapter
      if (!original || original[WRAPPER]) continue
      if (installed.has(provider)) {
        capabilities.clear()
        log.info(`检测到 provider "${provider}" 的 adapter 已重挂`)
      }
      let wrapper = wrappers.get(original)
      if (wrapper === undefined) {
        wrapper = wrapAdapter(original)
        wrappers.set(original, wrapper)
      }
      adapters.set(provider, { ...registration, adapter: wrapper })
      installed.set(provider, { original, wrapper })
    }
  }

  const refreshAdapters = () => {
    try {
      installAll()
    } catch (error) {
      log.warn(`包裹 adapter 失败：${error?.message ?? error}`)
    }
  }
  refreshAdapters()
  ctx.on('llm/adapters-updated', refreshAdapters)
  ctx.on('loader/config-update', refreshAdapters)

  async function handleDashboardRequest(payload = {}) {
    if (payload?.action === 'clearCaptions' || payload?.action === 'clearAll') {
      try {
        await clearMemory(payload.action === 'clearAll')
      } catch (error) {
        return { ok: false, error: { code: 'clear-failed', message: error.message, details: {} } }
      }
    }
    return { ok: true, value: getDashboardSnapshot(payload?.sessionId) }
  }

  const mountDashboardRpc = (scope) => {
    const rpc = scope?.connection?.rpc ?? scope?.get?.('connection')?.rpc
    if (typeof rpc?.handle !== 'function') return
    try {
      const dispose = rpc.handle('/dsh-image-reference', async (endpoint, payload = {}) => {
        if (endpoint !== 'dashboard') {
          return { ok: false, error: { code: 'not-found', message: `unknown endpoint: ${endpoint}`, details: {} } }
        }
        return handleDashboardRequest(payload)
      })
      scope.effect?.(() => () => { try { dispose?.() } catch {} }, 'dsh-image-reference: dashboard rpc')
    } catch {
      // 部分 DSH 版本 connection.rpc.handle 内部读 webServer 会抛错，交由下方 webServer 直挂路由兜底。
    }
  }

  const mountDashboardHttp = (scope) => {
    const webServer = scope?.webServer ?? scope?.get?.('webServer')
    if (typeof webServer?.register !== 'function') return
    try {
      const dispose = webServer.register({
        kind: 'exact',
        path: '/dsh-image-reference/dashboard',
        handler: async (req, res) => {
          if (req.method !== 'POST' && req.method !== 'GET') {
            res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: false, error: { code: 'method-not-allowed', message: 'Method Not Allowed', details: {} } }))
            return
          }
          try {
            let payload = {}
            if (req.method === 'POST') {
              const chunks = []
              for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
              const raw = Buffer.concat(chunks).toString('utf8').trim()
              if (raw.length > 0) payload = JSON.parse(raw)
            } else if (typeof req.url === 'string') {
              const url = new URL(req.url, 'http://127.0.0.1')
              const sid = url.searchParams.get('sessionId')
              if (sid) payload = { sessionId: sid }
            }
            const result = await handleDashboardRequest(payload)
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify(result))
          } catch (error) {
            res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: false, error: { code: 'internal', message: error?.message ?? String(error), details: {} } }))
          }
        },
      })
      scope.effect?.(() => () => { try { dispose?.() } catch {} }, 'dsh-image-reference: dashboard http')
    } catch (error) {
      log.warn(`挂载面板 HTTP 路由失败：${error?.message ?? error}`)
    }
  }

  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['connection'], mountDashboardRpc)
      ctx.inject(['webServer'], mountDashboardHttp)
    } else {
      mountDashboardRpc(ctx)
      mountDashboardHttp(ctx)
    }
  } catch {
    // 无 connection/webServer 的运行环境静默跳过，不影响核心改写。
  }

  ctx.effect(() => async () => {
    disposed = true
    capabilities.stop()
    captions.stop()
    thumbs.stop()
    try {
      restoreAdapters(registry())
    } finally {
      await state.close()
    }
  }, 'dsh-image-reference: adapter wrapper + background queues')

  if (initial.log !== 'off') log.info(`已启用，已包裹 ${installed.size} 个 provider`)
}

function isFirstTokenChunk(chunk) {
  const type = chunk?.type
  return type === 'text-delta'
    || type === 'reasoning-delta'
    || type === 'tool-call-start'
    || type === 'tool-call-delta'
    || type === 'tool-call'
}

function memoized(cache, ref, lookup) {
  if (!cache.has(ref.attachmentId)) cache.set(ref.attachmentId, lookup())
  return cache.get(ref.attachmentId)
}

function checkDshVersion(log) {
  try {
    const installDir = process.env.DSH_INSTALL_DIR
    if (installDir === undefined) return
    const { version } = JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8'))
    if (typeof version === 'string' && !/^0\.[234]\./u.test(version)) {
      log.warn(`当前 DSH 版本 ${version} 不在支持范围（0.2.x / 0.3.x / 0.4.x）`)
    }
  } catch {
    // 版本自检失败不影响会话。
  }
}
