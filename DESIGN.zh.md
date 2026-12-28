<div align="center">

# dsh-image-reference 设计文档

**DeepSeek Harness 带图长会话上下文减负插件的架构设计与实现说明。**

**简体中文** | [English](DESIGN.en.md) · [返回 README](README.md)

</div>

---

## 1. 设计目标与非目标

### 核心目标

1. **降低长会话带图开销**：避免历史截图在每轮追问中重复以原图内联上传，缩短请求传输与网关处理耗时（TTFT），同时降低视觉 token 消耗。
2. **保留语义上下文**：相比仅留下一条路径占位符，通过「本地只读路径 + 结构化文字描述 + 可选小缩略图」让模型在后续轮次依然能理解历史图片内容，减少不必要的 `read_image` 往返。
3. **精细可控与独立开关**：文字描述（`caption`）与小缩略图（`thumbnail`）相互独立，支持保留近期轮次原图（`keepRecentTurns`）、接管阈值（`minImages`）、预设模式与自定义路由。
4. **全链路安全降级（Fail-Open）**：模型不支持图像、附件路径不可读、后台生成失败或插件内部异常时，自动回退到可用引用或原图发送，绝不阻断正常对话。
5. **可持久化记忆**：发送账本、描述缓存与缩略图缓存可落盘保存，重启 DSH 后无需重新上传历史原图或重复生成描述。

### 非目标

- 不修改 DSH 源码或构建产物。
- 不将改写结果写回会话持久化日志（仅改写单次请求的消息副本）。
- 不注册新的 Provider 路由（避免破坏 replay state 与原有路由行为）。
- 不替代 DSH 原生的 `dsh-compaction-image-offload` 预算卸载机制。
- 不内置独立 OCR 引擎，直接复用视觉模型完成文字与结构化信息提取。

---

## 2. 与 `dsh-image-once` 的定位差异

| 维度 | `dsh-image-once` | `dsh-image-reference` |
|---|---|---|
| 历史图表达方式 | 标记 `offloaded: true`，由适配器输出固定路径占位文本 | 替换为结构化文本块（路径 + 描述），并可选附带小缩略图 |
| 描述与提示词 | 无 | 内置 `auto` / `standard` / `error-screenshot` / `ui-layout` 预设，支持自定义 `caption.prompt` |
| 额外模型调用 | 无 | 开启 `caption` 时，每张新附件按配置维度触发一次后台视觉调用 |
| 缩略图支持 | 无 | 可选生成等比压缩小图（默认长边 ≤ 320 px、≤ 64 KiB，且仅在小于原图时启用） |
| 近期原图保护 | 无 | 默认保留最近 1 轮用户消息及其工具结果中的原图 |
| 状态持久化 | 仅内存（重启后历史图重发） | 可选落盘保存 `sent` / `captions` / `thumbs` 缓存 |

> [!IMPORTANT]
> 两款插件都会包裹 `ctx.llm.adapters`，在同一个 profile 下**不可同时启用**。本插件在启动和扫描适配器时会检测 `dsh-image-once` 的包装标记（`Symbol.for('dsh-image-once.wrapper')`），如发现冲突则记录告警并自动退让（fail-open）。

---

## 3. 核心行为规格

### 3.1 图片出现键（`occurrenceKey`）

每次图片出现按以下组合唯一标识：

```text
occurrenceKey = `${sessionId}\0${messageId}\0${path}\0${attachmentId}`
```

- `path`：图片块在消息内容树中的位置索引（顶层块为 `"3"`，嵌套在 `tool-result` 内为 `"3.1"`）。
- `messageId`：取持久化消息的 `message.id`；无持久 ID 的临时消息不复用历史发送账本。
- 同一张图（同一 `attachmentId`）出现在不同消息或位置时视作不同「出现」，各自记账；而 `caption` 与 `thumbnail` 缓存按 `attachmentId` + 配置维度共享，不会重复生成。

### 3.2 生命周期与记账时机

1. **首次出现**：不在 `sent` 账本中的图片按 DSH 原生链路发送，并进入本次请求的 `pending` 集合。
2. **成功结束才记账**：仅当目标路由确认支持图像输入，且响应流以正常状态结束（`stop`、`tool-calls` 或 `max-tokens`）时，才将 `pending` 写入 `sent` 并触发后台描述/缩略图入队。流出错、空流或中途取消均不记账，确保重试时继续携带原图。
3. **近期轮次保护**：默认保留最近 `keepRecentTurns`（默认 `1`）轮用户消息及随后的工具结果中的原图，不提前替换。
4. **阈值与替换条件**：统计当前请求内未被 DSH 原生卸载的图片数，达到 `features.minImages` 后，对超出保留窗口、已成功记账且本地附件可读的历史图执行替换。
5. **`read_image` 重看**：工具返回的结果具有新的 `message.id` 与路径，视为新的图片出现，因此会再次内联原图；后台缓存仍按 `attachmentId` 复用。
6. **原生 `offloaded: true` 兼容**：已被 DSH 原生卸载的图片块不进入 `pending`，直接输出文本引用（有可用描述时一并附带）。

### 3.3 替换形态与安全回退

`features.caption` 控制描述，`features.thumbnail` 控制小图。小图默认关闭，开启时还受 `thumbnail.scope` 和视觉能力限制。可用内容对应以下形态。

| `caption` | `thumbnail` | 实际输出形态 |
|---|---|---|
| `false` | `false` | 仅路径文本（`path`） |
| `true` | `false` | 路径 + 描述文本（`caption`） |
| `false` | `true` | 小缩略图 + 路径文本（`thumbnail`） |
| `true` | `true` | 小缩略图 + 路径 + 描述文本（`both`） |

**回退原则**：

- 后台任务不阻塞主对话请求；首次替换通常等待至少一种替代内容就绪，避免在刚发送完就立即降级为裸路径。
- 当描述或缩略图处于失败冷却期，或被用户触发「清除并按需重算描述」时，已替换过的历史图会平滑回退到仍可用的缩略图或只读路径，待描述恢复后自动升级。
- 若缩略图对象在磁盘上丢失或不可读，优先使用已有文字描述，必要时保留可发送的原图。
- 仅对 UI 布局使用小图时，描述先就绪可以先发送文字。随后生成的小图可补齐这条引用。

---

## 4. 描述预设与结构化提取

内置四种预设（`caption.preset`）：

- **`auto`（默认）**在单次后台调用中完成分类与字段提取。报错与诊断使用 `error-screenshot`，以视觉结构为重点的界面或示意图使用 `ui-layout`，其余使用 `standard`。
- **`standard`**：提取图片类型（`imageType`）、画面概况（`summary`）、可见文字（`visibleText`）及待核对细节（`uncertain`）。
- **`error-screenshot`**：提取原始报错信息（`errorMessage`）、文件路径（`file`）、行号（`line`）、列号（`column`）、相关代码行（`code`）与待核对区域（`uncertain`）。仅在图中清晰可辨时记录行号；超出 `maxChars` 字符预算时整项省略过长的精确字段，避免截断成半行导致误导。
- **`ui-layout`** 提取区域、层级、视觉样式和关键文案。

插件按 `maxStoredChars` 保存校验后的字段或清洗后的纯文本，并按 `maxChars` 生成请求使用的精简描述。发送预算放不下的精确字段，只要符合保存预算，仍完整留在缓存里。改变发送预算时可以用已保存的内容重新排版。配置自定义 `caption.prompt` 时直接走自定义提示词流程，保存和发送仍使用各自的预算。

---

## 5. 配置模型

配置 schema 定义在 [lib/schema.js](lib/schema.js)，全部顶层区块均标记 `.volatile()`，支持在设置页修改后即时生效（持久化开关与存储路径除外，需重启 DSH 生效）。

```yaml
- id: image-reference
  config:
    features:
      caption: true
      thumbnail: false       # 默认关闭；开启后默认仅用于 ui-layout 预设
      subagents: true        # 子代理会话是否沿用本插件
      minImages: 1           # 请求内未卸载图片达到该数量才开始接管
      keepRecentTurns: 1     # 保留原图的最近用户轮数（0 = 尽早接管）
    providers: {}            # 空 = 所有 provider 生效；可按 provider/models 精细限定
    caption:
      provider: ""           # 与 model 同时填写才生效；留空 = 跟随当前请求
      model: ""
      preset: auto           # auto | standard | error-screenshot | ui-layout
      style: structured      # structured | brief | ocr
      language: en           # en | zh | auto
      maxChars: 400          # 每张图随请求发送的描述字数
      maxStoredChars: 4000   # 每张图本地保存的提取结果预算
      maxTokens: 0           # 0 = 按 maxStoredChars 自动推算，最多 2048
      concurrency: 2
      timeoutMs: 60000
      retries: 1
      cooldownMs: 600000     # 失败冷却时间（默认 10 分钟）
      maxQueue: 200
      prompt: ""             # 非空时完全替代内置 system prompt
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
      path: ""               # 非空时直接覆盖推导路径
      clearToken: 0          # 设置页「清空记忆」触发器
      clearCaptionsToken: 0  # 设置页「清除并按需重算描述」触发器
      maxOccurrences: 20000
      maxEntries: 10000
    log: summary             # off | summary | verbose
```

> [!NOTE]
> 包内 [cordis.patch.yml](cordis.patch.yml) 已自动声明 `id: image-reference` 的宿主挂载行，请勿在 profile 的 `cordis.patch.yml` 中重复编写 `insert:`。

---

## 6. 数据模型与持久化

默认状态文件位于 `$DSH_PROFILE_DIR/image-reference/state.json`（常见为 `~/.dsh/profiles/<profile>/image-reference/state.json`）；当 `state.scope: home` 时位于 `$DSH_HOME/image-reference/state.json`。

### 6.1 核心缓存键与写入策略

- **`sent`**：平铺记录 `occurrenceKey -> timestamp`（不按 `sessionId` 分组），超出 `maxOccurrences` 按最旧时间戳淘汰；同时清理不再存在于 `sent` 中的 `forms` 记录。
- **`captions`** 按 `attachmentId`、描述路由和提取配置分键，缓存可复用的提取结果和精简文本。超过 `maxEntries` 时按保存时间淘汰最旧条目。
- **`thumbs`**：按 `attachmentId` + `longEdge` + `maxBytes` 分键缓存由 `attachments.saveImage` 返回的持久化引用；超出 `maxEntries` 按保存时间淘汰最旧条目（读取不刷新时间）。
- **`failures`**：记录描述与缩略图的失败时间与原因，在 `cooldownMs` 期间避免重复重试；超出 `maxEntries` 同样按记录时间淘汰最旧条目。
- **上限与清理边界**：`maxOccurrences` 与 `maxEntries` 仅控制 `state.json` 中的缓存记录数；执行清空记忆时只清除状态记录，不会顺带删除 DSH 已保存的缩略图附件文件。
- **原子写与自愈**：启动时同步加载，若 JSON 损坏则自动备份为 `state.json.bad-<ts>` 并重建空状态；运行期防抖合并写入，采用临时文件 + `rename` 原子替换；插件卸载时主动 flush。

### 6.2 隐私说明

`state.json` 以**明文**保存截图中的可见文字与描述内容。若不希望在磁盘保留历史截图文本，建议先在设置页执行**清空记忆**，再关闭**保存记忆到磁盘**并重启 DSH 进入仅内存模式。

---

### 6.3 统计与写入确认

- 成功完成请求后，按本轮开始前的会话记录判断回读。主会话仅在展示时汇总子会话。每个会话保存最近 256 个回读位置用于去重。
- 每个图片位置只记录一种状态。原生卸载仍可补充文本，单独的卸载图不贡献 TTFT 对照样本。
- 估算版本 2 按模型路由累计原图均值减去稳定引用耗时，允许负值。旧版均值和样本保留，旧累计值不参与新估算。
- 持久化开启时，手动清空需确认写入，失败会报错并保留后台重试。关闭时复查待写修改，最多额外重试两次，等待上限为 5 秒。

## 7. 运行时架构与模块划分

### 7.1 请求与后台数据流

```text
Agent Loop ── request ──▶ LlmRuntime (ctx.llm.adapters)
                                 │
                                 ▼  Proxy Wrapper (lib/runtime.js)
                     ┌───────────────────────────┐
                     │ 1. 过滤 purpose / 路由 / 无图 │
                     │ 2. ensureCapabilities     │
                     │ 3. projectMessages (同步)  │
                     │ 4. inner.stream(...)      │
                     │ 5. 流正常结束后 commit      │
                     └──────┬──────────────┬─────┘
                            │              │
                 ┌──────────▼──┐    ┌──────▼──────────┐
                 │ StateStore  │    │ CaptionService  │
                 │ sent/cache  │    │ ThumbnailService│
                 │ state.json  │    │ (后台有界队列)    │
                 └─────────────┘    └─────────────────┘
```

### 7.2 模块职责

| 模块 | 职责 |
|---|---|
| `lib/index.js` | 插件入口，声明 `name`、`inject: ['llm', 'attachments']`，导出 `Config` 并装配运行时。 |
| `lib/schema.js` | `@deepseek-ai/schemastery` 配置 schema 定义（独立文件，避免单测强依赖运行时）。 |
| `lib/config.js` | 纯配置解析、volatile 解包、数值防呆、Provider 匹配、缓存键与状态路径推导。 |
| `lib/runtime.js` | 适配器 Proxy 包裹与卸载恢复、`dsh-image-once` 冲突检测、能力探测、请求投影与后台任务调度。 |
| `lib/projection.js` | 同步纯函数 `projectMessages`，负责阈值判定、近期轮次保护、递归 `tool-result` 替换与不丢块保证。 |
| `lib/presets.js` | `auto` / `standard` / `error-screenshot` 提示词构建、JSON 校验、预算内字段裁剪与文本渲染。 |
| `lib/text.js` | 占位文本模板拼装、提示词清洗与字符截断。 |
| `lib/caption.js` | 后台描述队列，处理并发控制、超时重试、失败冷却、同键去重与取消中止。 |
| `lib/thumbnail.js` | 后台缩略图队列，基于 `readImageRequest` / `saveImage` 生成并校验体积小于原图的小图。 |
| `lib/capabilities.js` | 按 `provider/model` 缓存视觉能力（`inputModalities`），支持主动探测与运行时观测。 |
| `lib/state.js` | `StateStore`，管理内存账本、按记录时间淘汰最旧条目、原子落盘与损坏备份恢复。 |
| `lib/client.js` | 无构建步骤的 Web 设置卡片（挂载于 `plugins.row.config`），严格使用 DSH 平台 `--dsw-*` 主题 token。 |

---

## 8. 风险、边界与缓解策略

| 风险 | 潜在影响 | 缓解措施 |
|---|---|---|
| 描述遗漏或误读 | 模型依赖不完整描述推理 | 占位文案明确提示可能不准确；当附件路径可访问、`read_image` 可用且当前模型支持视觉时，可回读 DSH 保存的附件副本（副本可能已缩放或重编码） |
| 额外模型开销 | 每张新图触发一次后台视觉调用 | 支持单独指定低成本视觉模型、按需关闭 `caption`、失败自动冷却 |
| 前缀缓存（Prompt Cache）失效 | 历史图从原图切换为引用时重建后续缓存 | 与原生 offload 代价相同；保留近期轮次减少频繁变动 |
| 隐私范围扩大 | 指定独立描述 Provider 时图片发往另一端 | 默认跟随当前对话 Provider；文档与设置页明示存储与传输风险 |
| 与 `dsh-image-once` 冲突 | 双重包裹导致行为异常 | 启动时检测包装标记并自动 fail-open，文档明确提示二选一 |
| 磁盘缓存持续增长 | `state.json` 与缩略图附件占用空间 | 通过 `maxOccurrences` / `maxEntries` 限制缓存记录数并提供设置页一键清空（仅清除缓存记录，不删除 DSH 已保存的缩略图附件文件） |
| 插件内部异常 | 影响主对话可用性 | 改写与探测段全链路 fail-open；适配器流本身错误原样透传不吞错 |
| DSH 大版本不兼容 | 内部接口变更 | 通过 `engines.dsh` 与 `peerDependencies` 限定 `>=0.2.0 <0.5.0-0`（含 `0.3.0` / `0.4.0` alpha / rc 预发布），运行时校验版本并提示 |

---

## 9. 兼容性与测试

- 插件面向 DSH `>=0.2.0 <0.5.0-0`，支持 `web`、`desktop` 等 profile，要求 Node.js `>=22.19.0`。运行时还需满足所用 DSH 版本的 Node.js 要求。
- **测试体系**：所有核心逻辑均拆分为无运行时强依赖的模块，通过 `node:test` 运行独立测试套件（`npm test`），覆盖配置解析、能力缓存、投影与递归 `tool-result`、预设校验、后台队列与取消、持久化原子写、适配器包装以及客户端卡片白名单门禁。

---

## 附录：占位文本形态示例

### 仅路径（`path`）

```text
[image omitted from this request to save size; attachment sha256:abcd1234 (1920x1080px, image/png). Read-only local copy: "/path/to/attachment". Use read_image on that path if exact pixels are needed.]
```

### 路径 + 描述（`caption`）

```text
[image omitted from this request to save size; attachment sha256:abcd1234 (1920x1080px, image/png). Read-only local copy: "/path/to/attachment".
Auto-generated description (may be inaccurate; use read_image for exact details):
<structured caption text>
]
```

### 小缩略图 + 描述（`both`）

先发送缩略图 `image` block，紧跟说明 `text` block：

```text
[thumbnail of attachment sha256:abcd1234 (1920x1080px, image/png); full-resolution read-only copy: "/path/to/attachment".
Auto-generated description (may be inaccurate):
<structured caption text>
]
```

> 中文模式下上述模板文案自动切换为中文，`attachmentId`、本地路径与工具名 `read_image` 保持原样。
