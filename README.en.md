<div align="center">

# dsh-image-reference

**Reduce time to first token (TTFT) in image-heavy DeepSeek Harness (DSH) chats with lightweight references for older images.**

[![npm version](https://img.shields.io/npm/v/dsh-image-reference?color=cb3837&logo=npm)](https://www.npmjs.com/package/dsh-image-reference)
[![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x%20%7C%200.4.x-4D6BFE?logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.19.0-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/Casual05/dsh-image-reference?style=flat&logo=github)](https://github.com/Casual05/dsh-image-reference/stargazers)

[简体中文](README.md) | **English**

</div>

> If this plugin saves you waiting time in image-heavy DSH chats, feel free to star the repo or share feedback on [GitHub](https://github.com/Casual05/dsh-image-reference).

As a chat with screenshots grows, follow-up turns can repeatedly re-upload earlier full-resolution images, slowing down transfer and gateway ingestion. `dsh-image-reference` keeps recent images intact and replaces eligible older images with a read-only attachment path, a structured text description, and an optional small thumbnail. Whenever exact text, error codes, or coordinates matter, the model can still inspect DSH's saved attachment copy via `read_image` when the attachment path is accessible, the tool is available, and the active model supports vision.

## Features

- **Keep recent images, lighten older ones**: Retains full images for the latest user turn and its tool outputs by default, replacing older eligible images once the request reaches the threshold.
- **Non-blocking background preparation**: Descriptions and thumbnails are generated asynchronously in the background. First-time images follow the normal DSH path, and failed or interrupted turns are never marked as sent so retries keep full images.
- Built-in `auto`, `standard`, `error-screenshot`, and `ui-layout` presets capture image details. You can also set a custom `caption.prompt`.
- **Visual stats dashboard**: Inspect payload savings, TTFT changes, `read_image` re-reads, and cached image descriptions from the session **Image Ref** tab or the right sidebar pane. Stats persist to disk and automatically roll up subagent sessions into the parent session view.
- **Native DSH settings UI**: Configure toggles, presets, routing, and cache controls under **Settings → Image Ref** or **Settings → Plugins → dsh-image-reference → Configure**—most options take effect immediately without editing YAML.
- **Graceful fallback & disk persistence**: Falls back cleanly to available references or original images if a background task fails, and persists the ledger and cache to disk across restarts.

## Installation

- **DSH Desktop**: Install directly in the app via **Plugins → Add plugin** (enter `dsh-image-reference`, a local `.tgz` path, or the source archive URL below), or use the plugin market / built-in Discover.
- **DSH Web / CLI**: Use the CLI commands below (shown with the `web` profile; replace it if you use another CLI profile).

### Install from npm (Recommended)

```bash
dsh plugin --profile web add dsh-image-reference
```

### Install from Plugin Market / DSH Discover

- **Community plugin market**: Search for `dsh-image-reference` in `dsh-market` and click **Install**, or view the [awesome-dsh-plugin catalog entry](https://awesome-dsh-plugin.com/p/Casual05/dsh-image-reference/).
- **DSH built-in Discover (0.2.1+)**: Add the shared catalog index `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json` under **Plugins → Discover → Index sources**, then search and install directly.

### Install from GitHub Release

Download the `.tgz` package for the desired version from [GitHub Releases](https://github.com/Casual05/dsh-image-reference/releases) (using `0.3.0` as an example), then add it via **Plugins → Add plugin** in Desktop or run:

```bash
dsh plugin --profile web add ./dsh-image-reference-0.3.0.tgz
```

### Install from source

Install directly from the `main` branch source archive:

```bash
dsh plugin --profile web add https://codeload.github.com/Casual05/dsh-image-reference/tar.gz/refs/heads/main
```

Or clone the repository and install from your local directory:

```bash
git clone https://github.com/Casual05/dsh-image-reference.git
cd dsh-image-reference

# Bash / Zsh
dsh plugin --profile web add "$(pwd)"

# Windows PowerShell
dsh plugin --profile web add (Get-Location).Path
```

> [!IMPORTANT]
> - **Restart DSH** after installing or updating the plugin, then customize it under **Settings → Image Ref** (or **Settings → Plugins → dsh-image-reference → Configure**) and inspect live stats in the session **Image Ref** tab or the right sidebar.
> - Both `dsh-image-reference` and `dsh-image-once` wrap provider adapter requests—enable **only one** of them per profile.

## How It Works

1. **First appearance passes through normally**: New images follow DSH's normal pipeline. An image is recorded in the ledger only after a stream completes successfully on a vision-capable route, so failed or aborted requests still retry with the original image.
2. **Recent turns stay full-resolution**: By default, the latest user turn and any subsequent tool images keep their full payloads. Earlier images enter replacement only when a readable local attachment exists and the number of non-offloaded images in the request meets the takeover threshold.
3. **Background reference generation**: Descriptions and thumbnails are prepared asynchronously. The first replacement typically waits until a replacement artifact is ready; if background generation fails, eligible images fall back to a cached thumbnail or read-only path and upgrade once a description succeeds.
4. **Offload compatibility and safety fallback**: Images already offloaded by DSH use text references. If a thumbnail object is missing, the plugin prefers an existing description or retains the sendable original image when needed.

> [!NOTE]
> Text descriptions may omit or misread fine details, and thumbnails are intended only for overall layout. The read-only path points to DSH's normalized local copy (which may have been resized or re-encoded). Re-inspecting an image requires the path to be accessible in the execution environment, the `read_image` tool to be available, and a vision-capable route.

## Description Presets

| Preset | Config Value | Best For & Extracted Details |
|---|---|---|
| **Auto** (default) | `auto` | Classifies the image and extracts fields in a single background call: error outputs, build/test failures, stack traces, and editor diagnostics use `error-screenshot`; UI layouts, styling views, mockups, and diagrams use `ui-layout`; other images use `standard`. |
| **Standard** | `standard` | General screenshots, data tables, and terminal views—prioritizes visible text with exact labels, units, and list order, followed by a brief summary and uncertain details. |
| **Error screenshot** | `error-screenshot` | Terminal errors, stack traces, and IDE diagnostics—prioritizes exact error text, file path, line/column numbers, and relevant code lines. Only readable line numbers are recorded; exact fields exceeding the character budget are omitted whole rather than truncated mid-line. |
| **UI layout / diagram** | `ui-layout` | Web/app UIs, page styling, wireframes, architecture diagrams, and flowcharts—captures regions, hierarchy, alignment, visual style, and key labels; supports attaching a small thumbnail when thumbnails are enabled. |

- Each image's extracted details are cached with a default budget of `4,000` characters. Follow-up requests include up to `400` characters of description by default. Raising `maxChars` reformats entries saved in the new cache format.
- Setting a custom `caption.prompt` switches to a custom description workflow.
- After an upgrade, compatible cached descriptions stay active seamlessly until newer descriptions are ready.

## Configuration

### Web Settings Card

Open **Settings → Image Ref** or **Settings → Plugins → dsh-image-reference → Configure** (all options except persistence and storage location apply immediately):

| Setting | Default | Description |
|---|---|---|
| Text description | On | Generate descriptions with a vision model. Follows the active route by default, or set a dedicated provider and model ID. |
| Description preset | Detect automatically | Choose between `Detect automatically`, `Standard`, `Error screenshot`, and `UI layout / diagram`. |
| Description style / language | Structured / English | Switch between structured, one-sentence summary, or OCR-first; supports English (fewest tokens), Chinese, or matching the image language. |
| Small thumbnail | Off | Off by default to minimize TTFT; when enabled, generates a thumbnail up to `320 px` on the long edge and `64 KiB` max (used only when smaller than the source). |
| Thumbnail scope | UI layout / diagrams only | Applies when thumbnails are enabled: defaults to attaching thumbnails only for `ui-layout` images (explicit or auto-classified), or switch to all images. |
| Apply in subagent chats | On | Turn off to skip detected subagent sessions. When session metadata is unavailable, relayed agent messages are used as a signal. |
| Take over from image # | `1` | Replaces eligible older images once the request contains at least this many non-offloaded images. |
| Recent user turns that keep full images | `1` | Set to `0` to replace eligible images as early as possible after a successful first send. |
| Save memory to disk | On | Persists the ledger and cache across restarts. Persistence and location changes take effect after restarting DSH. |
| Clear and rebuild descriptions on demand | — | Clears cached descriptions and failure cooldowns; previously replaced images fall back to a readable path or thumbnail until rebuilt on demand. |
| Clear memory | — | Clears all sent records and cached references and cancels in-flight background jobs. |

### Advanced `cordis.patch.yml` Configuration

For queue limits, concurrency, retries, provider allowlists, or custom prompts, configure the plugin in your profile's `cordis.patch.yml`:

```yaml
- id: image-reference
  config:
    features:
      caption: true
      thumbnail: false      # Off by default; paired with thumbnail.scope below
      subagents: true       # Apply in subagent sessions
      minImages: 1
      keepRecentTurns: 1
    caption:
      preset: auto          # auto | standard | error-screenshot | ui-layout
      style: structured     # structured | brief | ocr
      language: en          # en | zh | auto
      maxChars: 400         # Compact description budget sent per request
      maxStoredChars: 4000  # Full extraction budget stored locally per image
      maxTokens: 0          # 0 = auto-derived from maxStoredChars (capped at 2048)
      maxQueue: 200
    thumbnail:
      scope: ui-layout      # ui-layout (UI/diagrams only) | all
      longEdge: 320
      maxBytes: 65536
      maxQueue: 200
      cooldownMs: 600000
    state:
      persist: true
      scope: profile        # profile | home
```

## Performance & Privacy

- **Additional vision calls**: Generating a description generally requires one extra background vision call per attachment and description configuration. Routing descriptions to a separate provider sends the image to that provider. Thumbnails also consume vision tokens.
- **Dashboard metrics** count completed, successful requests. Re-reads are session-specific. Images already offloaded by DSH contribute no replacements or byte savings. Starting in 0.3.1, the cumulative TTFT estimate includes slowdowns. Existing samples remain available while the net estimate starts fresh. The dashboard shows it after three steady requests with a full-image baseline on the same route.
- **Latency & prompt caching**: Switching an earlier image from an inline payload to a reference may invalidate the provider's prompt cache after that point. End-to-end TTFT gains depend on upload bandwidth, cache hit rate, model speed, and whether follow-up `read_image` calls are needed.
- **Plaintext local storage**: By default, state is stored at `~/.dsh/profiles/<profile>/image-reference/state.json`, which contains OCR text and descriptions in plaintext. To wipe existing cached data before switching to memory-only mode, click **Clear memory** first, then disable **Save memory to disk** and restart DSH.

## Compatibility & Testing

- The plugin declares support for DSH `>=0.2.0 <0.5.0-0`, covering `0.2.x`, `0.3.x`, and `0.4.x` (including the `0.3.0` / `0.4.0` alpha / rc prereleases); it has been tested with `0.2.2-rc.5`, `0.3.0-alpha.1`, `0.3.0-rc.1`, `0.3.0-rc.2`, and `0.4.0-rc.1`.
- The plugin requires Node.js `>=22.19.0`. Your runtime must also satisfy the Node.js requirement of your DSH version. For example, DSH `0.4.0` requires Node.js `^24.22.3 || >=26.13.1`.
- **Tests**: Run `npm test` to execute the standalone test suite.
- **Design document**: See the [Design Document (DESIGN.en.md)](DESIGN.en.md) for architectural details and trade-offs.

## License

Released under the [MIT License](LICENSE).
