<div align="center">

# dsh-image-reference Design Document

**Architecture and implementation notes for reducing image-heavy context overhead in DeepSeek Harness (DSH).**

[简体中文](DESIGN.zh.md) | **English** · [Back to README](README.en.md)

</div>

---

## 1. Goals & Non-Goals

### Goals

1. **Reduce repeated image overhead in long chats**: Prevent older screenshots from being re-uploaded inline on every follow-up turn, improving time to first token (TTFT) and lowering vision token usage.
2. **Preserve visual context**: Go beyond bare file-path placeholders by pairing a read-only local path with a structured text description and an optional small thumbnail, cutting down unnecessary `read_image` round trips.
3. **Independent, fine-grained controls**: Allow `caption` and `thumbnail` to be toggled independently, with configurable recent-turn protection (`keepRecentTurns`), takeover threshold (`minImages`), description presets, and dedicated routing.
4. **Fail-open reliability**: If a route lacks vision support, an attachment path is unreadable, a background job fails, or an unexpected plugin error occurs, fall back safely to an available reference or the original image without breaking the chat.
5. **Persistent memory**: Persist the sent ledger, descriptions, and thumbnail references to disk so restarting DSH does not force re-uploading older images or regenerating descriptions.

### Non-Goals

- Do not patch DSH source code or build artifacts.
- Do not mutate persisted conversation logs (only rewrite the per-request message copy).
- Do not register new provider routes (preserving replay state and native routing).
- Do not replace DSH's built-in `dsh-compaction-image-offload` budget mechanism.
- Do not bundle a standalone OCR engine; reuse vision models for text and structured extraction.

---

## 2. Comparison with `dsh-image-once`

| Aspect | `dsh-image-once` | `dsh-image-reference` |
|---|---|---|
| Older image representation | Marks `offloaded: true` so the adapter emits a fixed path placeholder | Replaces the block with structured text (path + description) and an optional small thumbnail |
| Descriptions & presets | None | Built-in `auto` / `standard` / `error-screenshot` / `ui-layout` presets plus custom `caption.prompt` |
| Additional model calls | None | One background vision call per attachment & description config when `caption` is enabled |
| Thumbnails | None | Optional scaled-down thumbnail (default ≤ 320 px long edge, ≤ 64 KiB, used only if smaller than source) |
| Recent-turn retention | None | Keeps full images for the latest user turn and its tool results by default |
| Persistence | In-memory only (re-sends on restart) | Optional disk persistence for `sent`, `captions`, and `thumbs` |

> [!IMPORTANT]
> Both plugins wrap `ctx.llm.adapters` and **must not be enabled together** in the same profile. On startup and adapter updates, `dsh-image-reference` checks for the `dsh-image-once` wrapper symbol (`Symbol.for('dsh-image-once.wrapper')`); if detected, it logs a warning and backs off (fail-open).

---

## 3. Core Behavior Specification

### 3.1 Image Occurrence Key (`occurrenceKey`)

Each image appearance in a conversation is uniquely identified by:

```text
occurrenceKey = `${sessionId}\0${messageId}\0${path}\0${attachmentId}`
```

- `path`: Position of the image block in the message content tree (e.g. `"3"` at top level, `"3.1"` inside a `tool-result`).
- `messageId`: Persistent `message.id`; ephemeral messages without a persistent ID do not reuse historical sent records.
- The same image (`attachmentId`) appearing in different messages or positions counts as distinct occurrences for ledger tracking, while `caption` and `thumbnail` caches are shared by `attachmentId` + config dimensions to avoid redundant work.

### 3.2 Lifecycle & Accounting

1. **First appearance**: Images not yet in `sent` pass through DSH unchanged and are collected into the request's `pending` list.
2. **Commit only on success**: `pending` entries are recorded in `sent`—and queued for background caption/thumbnail generation—only after the stream finishes cleanly (`stop`, `tool-calls`, or `max-tokens`) on a route confirmed to accept images. Errors, empty streams, and aborts do not mark images as sent, so retries keep the original image.
3. **Recent-turn protection**: Full images in the most recent `keepRecentTurns` user turns (default `1`) and their subsequent tool outputs are preserved as-is.
4. **Threshold & eligibility**: Once the number of non-offloaded images in the request reaches `features.minImages`, earlier images outside the retention window that are already in `sent` and have a readable local copy enter replacement.
5. **Re-inspecting via `read_image`**: Tool results carry a new `message.id` and path, so they are treated as a new occurrence and sent inline once; background caches still hit by `attachmentId`.
6. **Native `offloaded: true` compatibility**: Blocks already offloaded by DSH skip `pending` and render directly as text references (including any cached description).

### 3.3 Replacement Modes & Fallback

`features.caption` controls descriptions. `features.thumbnail` is off by default and, when enabled, respects `thumbnail.scope` and the active model's vision support. The available content determines the replacement mode.

| `caption` | `thumbnail` | Effective Output |
|---|---|---|
| `false` | `false` | Path text only (`path`) |
| `true` | `false` | Path + description text (`caption`) |
| `false` | `true` | Thumbnail image + path text (`thumbnail`) |
| `true` | `true` | Thumbnail image + path + description text (`both`) |

**Fallback rules**:

- Background tasks never block the main chat stream. Initial replacement generally waits until a replacement artifact is ready rather than immediately degrading to a bare path.
- If description generation is in failure cooldown—or after the user triggers **Clear and rebuild descriptions on demand**—previously replaced images gracefully fall back to a cached thumbnail or readable path and upgrade automatically once a new description succeeds.
- If a cached thumbnail object is missing on disk, the plugin prefers an existing text description or retains the sendable original image when needed.
- With thumbnails scoped to UI layouts, a description can be used immediately and gain a thumbnail when it is ready.

---

## 4. Description Presets & Structured Extraction

Four presets are available through `caption.preset`.

- **`auto` (default)** classifies and extracts in a single background call. Errors and diagnostics use `error-screenshot`, layouts and diagrams with relevant visual structure use `ui-layout`, and other images use `standard`.
- **`standard`**: Captures `imageType`, `summary`, `visibleText`, and `uncertain` details.
- **`error-screenshot`**: Captures verbatim `errorMessage`, `file`, `line`, `column`, relevant `code` lines, and `uncertain` areas. Line numbers are recorded only when visibly legible; exact fields that exceed `maxChars` are omitted whole rather than truncated mid-line.
- **`ui-layout`** captures regions, hierarchy, visual style, and key labels.

The plugin retains validated fields or cleaned plain text within `maxStoredChars` and renders the compact request description within `maxChars`. Exact fields that exceed the request budget remain intact in the cache when they fit the storage budget. The request description can be rendered again from the cache after a budget change. Custom prompts use the same two budgets.

---

## 5. Configuration Model

The configuration schema lives in [lib/schema.js](lib/schema.js). Every top-level section is marked `.volatile()`, allowing live updates from the settings card (except persistence and storage location, which require restarting DSH).

```yaml
- id: image-reference
  config:
    features:
      caption: true
      thumbnail: false       # Off by default; scoped to ui-layout when enabled
      subagents: true        # Apply in subagent sessions
      minImages: 1           # Minimum non-offloaded images before taking over
      keepRecentTurns: 1     # Recent user turns that keep full images (0 = earliest)
    providers: {}            # Empty = all providers; restrict per provider/models
    caption:
      provider: ""           # Both provider and model are required; empty = follow active route
      model: ""
      preset: auto           # auto | standard | error-screenshot | ui-layout
      style: structured      # structured | brief | ocr
      language: en           # en | zh | auto
      maxChars: 400          # Description characters sent per image
      maxStoredChars: 4000   # Local extraction budget per image
      maxTokens: 0           # 0 = derived from maxStoredChars, capped at 2048
      concurrency: 2
      timeoutMs: 60000
      retries: 1
      cooldownMs: 600000     # Failure cooldown (default 10 minutes)
      maxQueue: 200
      prompt: ""             # Replaces built-in system prompt when non-empty
    thumbnail:
      scope: ui-layout       # ui-layout | all
      longEdge: 320
      maxBytes: 65536
      concurrency: 1
      maxQueue: 200
      cooldownMs: 600000
    state:
      persist: true
      scope: profile         # profile | home
      path: ""               # Explicit file path override when non-empty
      clearToken: 0          # Triggered by "Clear memory" in settings
      clearCaptionsToken: 0  # Triggered by "Clear and rebuild descriptions" in settings
      maxOccurrences: 20000
      maxEntries: 10000
    log: summary             # off | summary | verbose
```

> [!NOTE]
> The bundled [cordis.patch.yml](cordis.patch.yml) already registers `id: image-reference`. Do not add a duplicate `insert:` entry in your profile's `cordis.patch.yml`.

---

## 6. Data Model & Persistence

By default, state is saved to `$DSH_PROFILE_DIR/image-reference/state.json` (typically `~/.dsh/profiles/<profile>/image-reference/state.json`), or `$DSH_HOME/image-reference/state.json` when `state.scope` is set to `home`.

### 6.1 Cache Keys & Write Strategy

- **`sent`**: Flat map of `occurrenceKey -> timestamp` (not grouped by `sessionId`), evicting the oldest entries once `maxOccurrences` is exceeded; `forms` entries whose keys are no longer in `sent` are cleaned up alongside.
- **`captions`** uses the attachment ID, description route, and extraction settings as its cache key. It stores reusable extraction results and compact descriptions. Entries over `maxEntries` are evicted in order of saved time.
- **`thumbs`**: Keyed by `attachmentId`, `longEdge`, and `maxBytes`; stores persistent attachment references returned by `attachments.saveImage`, evicting the oldest entries by saved timestamp at `maxEntries` (reads do not refresh timestamps).
- **`failures`**: Tracks failure timestamps and reasons to enforce `cooldownMs`, also evicting the oldest entries by timestamp at `maxEntries`.
- **Limits & clearing scope**: `maxOccurrences` and `maxEntries` cap the number of cached records in `state.json`. Clearing memory removes stored state records only and does not delete thumbnail attachment files already saved by DSH.
- **Atomic writes & recovery**: Loads synchronously at startup (backing up corrupt JSON to `state.json.bad-<ts>` and resetting cleanly), debounces runtime writes using temp-file + `rename`, and flushes on plugin dispose.

### 6.2 Privacy

`state.json` stores visible screenshot text and descriptions in **plaintext**. If you do not want screenshot text persisted on disk, click **Clear memory** in settings first, then disable **Save memory to disk** and restart DSH to run in memory-only mode.

---

### 6.3 Metrics and write confirmation

- After success, check re-reads against the session’s prior replacements. Parent views aggregate child sessions only for display. Each session keeps up to 256 recent re-read keys for deduplication.
- Each occurrence has one status. DSH-offloaded images can gain text references. Requests containing only those images do not enter TTFT comparisons.
- Estimate version 2 adds the route’s mean full-image latency minus each steady latency, including negative differences. Legacy averages and samples survive while the cumulative estimate starts fresh.
- With persistence enabled, manual clears report write failures and retain background retries. Shutdown checks for pending changes, allows two extra retries and waits up to five seconds.

## 7. Runtime Architecture & Modules

### 7.1 Request & Background Flow

```text
Agent Loop ── request ──▶ LlmRuntime (ctx.llm.adapters)
                                 │
                                 ▼  Proxy Wrapper (lib/runtime.js)
                     ┌───────────────────────────┐
                     │ 1. Skip purpose/disabled  │
                     │ 2. ensureCapabilities     │
                     │ 3. projectMessages (sync) │
                     │ 4. inner.stream(...)      │
                     │ 5. Commit on clean finish │
                     └──────┬──────────────┬─────┘
                            │              │
                 ┌──────────▼──┐    ┌──────▼──────────┐
                 │ StateStore  │    │ CaptionService  │
                 │ sent/cache  │    │ ThumbnailService│
                 │ state.json  │    │ (bounded queues)│
                 └─────────────┘    └─────────────────┘
```

### 7.2 Module Responsibilities

| Module | Responsibility |
|---|---|
| `lib/index.js` | Plugin entry point: declares `name`, `inject: ['llm', 'attachments']`, re-exports `Config`, and wires the runtime. |
| `lib/schema.js` | `@deepseek-ai/schemastery` configuration schema (kept separate from runtime imports). |
| `lib/config.js` | Pure config resolution, volatile unwrapping, numeric clamping, provider matching, cache keys, and state path derivation. |
| `lib/runtime.js` | Adapter Proxy wrapping/unwrapping, `dsh-image-once` conflict detection, capability checks, request projection, and background job dispatch. |
| `lib/projection.js` | Pure synchronous `projectMessages`: threshold check, recent-turn retention, recursive `tool-result` rewriting, and lossless block reconstruction. |
| `lib/presets.js` | Prompt builders, JSON validation, budget-aware field pruning, and compact text rendering for `auto` / `standard` / `error-screenshot`. |
| `lib/text.js` | Placeholder text templates, caption cleanup, and truncation. |
| `lib/caption.js` | Bounded background caption queue with concurrency limits, timeouts, retries, cooldowns, deduplication, and cancellation. |
| `lib/thumbnail.js` | Bounded background thumbnail queue using `readImageRequest` / `saveImage`, keeping thumbnails only when smaller than the source image. |
| `lib/capabilities.js` | Per-`provider/model` vision capability cache (`inputModalities`) supporting proactive probing and passive observation. |
| `lib/state.js` | `StateStore` managing in-memory ledgers, oldest-timestamp eviction, atomic disk persistence, and corrupt-file recovery. |
| `lib/client.js` | Zero-build Web settings card mounted at `plugins.row.config`, strictly adhering to DSH `--dsw-*` design tokens. |

---

## 8. Risks, Boundaries & Mitigations

| Risk | Potential Impact | Mitigation |
|---|---|---|
| Inaccurate or incomplete descriptions | Model reasons over imperfect text | Placeholder explicitly warns descriptions may be inaccurate; when the attachment path is accessible, `read_image` is available, and the active model supports vision, the model can inspect DSH's saved copy (which may have been resized or re-encoded) |
| Extra vision calls | One background call per new attachment | Supports routing to a cheaper vision model, disabling `caption`, and failure cooldowns |
| Prompt cache invalidation | Prefix cache rebuilds after an image switches to a reference | Same trade-off as native offload; recent-turn retention avoids unnecessary churn |
| Expanded privacy surface | Routing captions to another provider shares images there | Follows the active chat provider by default; storage and routing implications are documented |
| Conflict with `dsh-image-once` | Double-rewritten adapter requests | Detects wrapper symbol at runtime and fails open; README documents mutual exclusion |
| Disk growth | `state.json` and thumbnail objects accumulate | `maxOccurrences` / `maxEntries` cap cached record counts and settings provide one-click clear (clears cached records only; does not delete thumbnail attachment files already saved by DSH) |
| Plugin runtime error | Could disrupt active conversations | Fail-open around projection and probing; inner adapter stream errors pass through untouched |
| DSH major version changes | Internal API drift | Constrained to `>=0.2.0 <0.5.0-0` (including `0.3.0` / `0.4.0` alpha / rc prereleases) via `engines.dsh` and `peerDependencies`, with runtime version checks |

---

## 9. Compatibility & Testing

- The plugin targets DSH `>=0.2.0 <0.5.0-0` with support for `web`, `desktop`, and custom profiles. It requires Node.js `>=22.19.0`. The runtime must also satisfy the Node.js requirement of the DSH version in use.
- **Test suite**: Core modules are decoupled from the DSH host so `npm test` runs the standalone `node:test` suite covering config parsing, capability caching, message projection and nested `tool-result` handling, preset parsing, background queues and cancellation, atomic persistence, adapter wrapping, and client CSS token allowlists.

---

## Appendix: Replacement Text Formats

### Path only (`path`)

```text
[image omitted from this request to save size; attachment sha256:abcd1234 (1920x1080px, image/png). Read-only local copy: "/path/to/attachment". Use read_image on that path if exact pixels are needed.]
```

### Path + Description (`caption`)

```text
[image omitted from this request to save size; attachment sha256:abcd1234 (1920x1080px, image/png). Read-only local copy: "/path/to/attachment".
Auto-generated description (may be inaccurate; use read_image for exact details):
<structured caption text>
]
```

### Thumbnail + Description (`both`)

Emits the thumbnail `image` block followed immediately by a `text` block:

```text
[thumbnail of attachment sha256:abcd1234 (1920x1080px, image/png); full-resolution read-only copy: "/path/to/attachment".
Auto-generated description (may be inaccurate):
<structured caption text>
]
```

> When `caption.language` is `zh`, the surrounding template text switches to Chinese while keeping `attachmentId`, the local file path, and the `read_image` tool name unchanged.
