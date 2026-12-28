<div align="center">

# dsh-image-reference

**为 DeepSeek Harness（DSH）带图长会话降低首字延迟（TTFT）的上下文减负插件。**

[![npm version](https://img.shields.io/npm/v/dsh-image-reference?color=cb3837&logo=npm)](https://www.npmjs.com/package/dsh-image-reference)
[![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x%20%7C%200.4.x-4D6BFE?logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.19.0-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/Casual05/dsh-image-reference?style=flat&logo=github)](https://github.com/Casual05/dsh-image-reference/stargazers)

**简体中文** | [English](README.en.md)

</div>

> 如果这个插件帮你在带图长会话里省下了不少等待时间，欢迎在 [GitHub](https://github.com/Casual05/dsh-image-reference) 点个 Star 或提交反馈。

在包含多张截图的长对话中，后续每轮追问往往都会把历史原图再次内联发送，拖慢请求传输与网关处理。`dsh-image-reference` 会保留近期原图，并将更早的历史图片自动替换为「只读附件路径 + 结构化文字描述 + 可选小缩略图」，在大幅缩减请求体积的同时尽量保住画面上下文；需要核对小字、错误码或精确坐标时，只要附件路径可访问、`read_image` 可用且当前模型支持视觉，模型仍可回读 DSH 保存的附件副本。

## 核心特性

- **保留近期原图，自动接管历史图**：默认保留最近一轮用户消息及其工具调用产生的图片，更早的历史图达到阈值后自动切换为轻量引用。
- **后台异步准备，不阻塞首轮对话**：文字描述与小缩略图在后台异步生成，首次发图完全走 DSH 原生链路；请求失败或中断不会提前记账，重试仍可正常发图。
- **智能描述预设**：内置自动识别（`auto`）、标准预设（`standard`）、报错截图（`error-screenshot`）和 UI 布局（`ui-layout`），也支持自定义提示词。
- **可视化统计看板**：在会话顶部「图片引用」页签与右侧栏看板中实时查看体积节省、首字延迟变化（TTFT）、重看原图次数与图片描述明细；统计数据自动持久化并在主会话中聚合子智能体记录，重启或事后回看同样有数。
- **原生风格配置界面**：支持在 **设置 → 图片引用**（独立设置栏）或 **设置 → 插件 → dsh-image-reference → 配置** 中可视化调整，大部分开关和参数修改后即时生效，无需手动改 YAML。
- **安全降级与持久化记忆**：描述或缩略图缺失时平滑回退到可用引用或原图；支持将账本与缓存持久化到本地磁盘，重启后无需重复计算。

## 安装

- **DSH 桌面端用户**：建议直接在应用内通过 **插件 → 添加插件**（填入 `dsh-image-reference`、本地 `.tgz` 安装包路径或下方源码归档链接）或插件市场完成安装。
- **DSH Web / CLI 用户**：可使用下方命令安装（以 `web` profile 为例，如使用其他 CLI profile 请替换对应名称）。

### 通过 npm 安装（推荐）

```bash
dsh plugin --profile web add dsh-image-reference
```

### 通过插件市场 / DSH Discover 安装

- **社区插件市场**：在 `dsh-market` 中搜索 `dsh-image-reference` 点击安装，或查看 [awesome-dsh-plugin 目录条目](https://awesome-dsh-plugin.com/p/Casual05/dsh-image-reference/)。
- **DSH 内置 Discover（0.2.1+）**：在 **插件 → Discover → 索引源** 中添加共享目录索引 `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`，即可直接搜索并安装。

### 通过 GitHub Release 安装包

前往 [GitHub Releases](https://github.com/Casual05/dsh-image-reference/releases) 下载对应版本的 `.tgz` 安装包（以 `0.3.0` 为例），桌面端可在 **插件 → 添加插件** 中选择该文件，CLI 可执行：

```bash
dsh plugin --profile web add ./dsh-image-reference-0.3.0.tgz
```

### 从源码安装

直接安装 `main` 分支源码归档：

```bash
dsh plugin --profile web add https://codeload.github.com/Casual05/dsh-image-reference/tar.gz/refs/heads/main
```

或克隆到本地目录后安装：

```bash
git clone https://github.com/Casual05/dsh-image-reference.git
cd dsh-image-reference

# Bash / Zsh
dsh plugin --profile web add "$(pwd)"

# Windows PowerShell
dsh plugin --profile web add (Get-Location).Path
```

> [!IMPORTANT]
> - 安装或更新插件后请**重启 DSH**，之后可在 **设置 → 图片引用**（或 **设置 → 插件 → dsh-image-reference → 配置**）中调整参数，并在会话顶部「图片引用」页签或右侧栏查看实时统计看板。
> - 本插件与 `dsh-image-once` 都会改写模型适配器请求，同一个 profile 下请**二选一**，不要同时启用。

## 工作原理

1. **首次发图原样放行**：图片第一次出现时交由 DSH 正常处理。只有当路由明确支持视觉输入且本次请求成功结束后，插件才会记入发送账本；失败或中途取消的请求不会记账，重试时仍会携带原图。
2. **保护近期轮次**：默认保留最近 1 轮用户消息及其后续工具返回的图片。更早的历史图需同时满足「存在可读本地附件副本」与「请求内未卸载图片数达到接管阈值」，才会进入替换流程。
3. **后台生成替代内容**：插件在后台为历史图生成文字描述与小缩略图。首次替换通常会等替代内容就绪；若后台生成失败，则先以已有缩略图或只读路径兜底，待描述恢复后自动补齐。
4. **原生卸载兼容与兜底**：已被 DSH 原生卸载的图片直接采用文本引用；若缩略图对象缺失，优先使用已有文字描述，必要时保留可发送的原图，确保请求不出错。

> [!NOTE]
> 文字描述可能存在漏读或误读，缩略图也仅用于把握整体布局。只读路径指向 DSH 保存的规范化副本（可能已经过缩放或重编码）；模型能否回看原图，取决于运行环境是否可访问该路径、是否提供 `read_image` 工具以及当前模型是否支持视觉输入。

## 描述预设

| 预设 | 配置值 | 适用场景与提取重点 |
|---|---|---|
| **自动识别**（默认） | `auto` | 在同一次后台调用中先判定图片类型再提取内容：明显的报错输出、构建/测试失败、堆栈或编辑器诊断走报错预设，界面布局/设计稿/示意图走 UI 布局预设，其余走标准预设。 |
| **标准预设** | `standard` | 通用截图、数据列表与终端界面，优先保留带标签和单位的可见文字、数值及列表顺序，再补充画面概况与待核对细节。 |
| **报错截图** | `error-screenshot` | 终端报错、堆栈与 IDE 诊断截图，优先保留清晰的错误原文、文件路径、行列号和相关代码行。仅记录清晰可辨的行号；超出字数预算时整项省略过长原文，避免截断成半行误导模型。 |
| **UI 布局 / 示意图** | `ui-layout` | 网页与 App 界面、组件样式、架构图与流程图，重点提取区域划分、层级对齐、配色样式与节点文案；开启小缩略图后可附带低体积小图辅助回忆画面结构。 |

- 插件默认用 `4000` 字符的预算为每张图保留已提取的内容，随请求发送的描述默认最多 `400` 字符。对于新版缓存，调大 `maxChars` 会直接用已存内容重新排版。
- 若配置了自定义 `caption.prompt`，则完全按自定义提示词流程生成描述。
- 版本升级后，旧缓存里兼容的描述会继续生效，不会突然失效，等后台生成新版后再无缝切换。

## 配置说明

### Web 设置页常用选项

进入 **设置 → 图片引用** 或 **设置 → 插件 → dsh-image-reference → 配置** 即可可视化调整（除持久化与保存位置外，均即时生效）：

| 选项 | 默认值 | 说明 |
|---|---|---|
| 文字描述 | 开启 | 由视觉模型生成结构化描述；默认跟随当前对话模型，也可单独指定 Provider 与模型 ID。 |
| 描述预设 | 自动识别 | 可选 `自动识别`、`标准预设`、`报错截图` 或 `UI 布局 / 示意图`。 |
| 描述风格 / 语言 | 结构化 / 英文 | 可在结构化、一句话概况、OCR 优先之间切换；语言支持英文（更省 token）、中文或跟随图片文字。 |
| 小缩略图 | 关闭 | 默认关闭以尽量压低 TTFT；开启后生成长边不超过 `320 px`、体积不超过 `64 KiB` 的缩略图（仅在小于原图时启用）。 |
| 缩略图适用范围 | 仅 UI 布局 / 示意图 | 开启小缩略图后生效：默认仅在 `ui-layout` 预设（或自动识别为 `ui-layout`）时附带小图，也可切换为所有图片。 |
| 子代理会话沿用 | 开启 | 关闭后，插件会跳过识别到的子代理会话。缺少会话元数据时，使用代理转发消息作为识别线索。 |
| 从第几张图开始接管 | `1` | 统计请求中未被 DSH 卸载的图片数，达到该阈值后才替换符合条件的历史图。 |
| 保留原图的最近用户轮数 | `1` | 设为 `0` 可在首次发送成功记账且满足条件后尽早替换。 |
| 保存记忆到磁盘 | 开启 | 控制是否持久化账本与缓存；与保存位置、自定义路径一样，修改后需重启 DSH 生效。 |
| 清除并按需重算描述 | — | 清除已有描述及失败冷却；已替换的历史图会先以路径或缩略图兜底，下次成功请求后按需重算。 |
| 清空记忆 | — | 清空全部发送账本与缓存，并取消正在进行的后台任务。 |

### `cordis.patch.yml` 进阶配置

如需调整并发、队列上限、超时重试、Provider 白名单或自定义提示词，可在对应 profile 的 `cordis.patch.yml` 中覆盖配置（以下为常用参数示例）：

```yaml
- id: image-reference
  config:
    features:
      caption: true
      thumbnail: false      # 默认关闭；开启后配合下方 thumbnail.scope 使用
      subagents: true       # 子代理会话是否沿用本插件
      minImages: 1
      keepRecentTurns: 1
    caption:
      preset: auto          # auto | standard | error-screenshot | ui-layout
      style: structured     # structured | brief | ocr
      language: en          # en | zh | auto（默认 en，按需可改为 zh）
      maxChars: 400         # 每次随请求发送的描述字数上限
      maxStoredChars: 4000  # 每张图本地缓存保留的提取字数上限
      maxTokens: 0          # 0 = 按保存上限自动推算（最高 2048）
      maxQueue: 200
    thumbnail:
      scope: ui-layout      # ui-layout（仅 UI 布局/示意图）| all（所有图片）
      longEdge: 320
      maxBytes: 65536
      maxQueue: 200
      cooldownMs: 600000
    state:
      persist: true
      scope: profile        # profile | home
```

## 性能与隐私

- **额外视觉调用**：每张新附件在每种描述配置下通常需要一次额外的后台视觉模型调用；若在设置中指定了独立的描述 Provider，图片也会发送至该 Provider。启用小缩略图时仍会消耗一定的视觉 token。
- **统计口径**：只统计成功完成的请求。回读按当前会话判定，DSH 已卸载的图片不计入替换次数和节省体积。自 0.3.1 起，累计首字延迟估算同时计入提速和变慢，保留旧样本并重新累计净差值。至少有 3 次可与同一路由原图基准比较的稳定引用后才显示估算。
- **首字延迟收益**：当历史图片由内联原图切换为轻量引用时，模型服务端可能需要重建该位置之后的前缀缓存（Prompt Cache）。实际 TTFT 改善幅度取决于网络传输、缓存命中率、模型推理速度以及后续是否需要调用 `read_image`。
- **本地明文存储**：默认状态文件位于 `~/.dsh/profiles/<profile>/image-reference/state.json`，其中包含截图 OCR 与文字描述的明文内容。如果不再需要本地持久化，建议先在设置页点击**清空记忆**，再关闭**保存记忆到磁盘**并重启进入仅内存模式。

## 兼容性与测试

- 插件版本声明为 DSH `>=0.2.0 <0.5.0-0`，覆盖 `0.2.x`、`0.3.x` 与 `0.4.x`（含 `0.3.0` / `0.4.0` 的 alpha / rc 预发布版本）；已在 `0.2.2-rc.5`、`0.3.0-alpha.1`、`0.3.0-rc.1`、`0.3.0-rc.2`、`0.4.0-rc.1` 验证。
- 插件要求 Node.js `>=22.19.0`。运行时还需满足所用 DSH 版本的 Node.js 要求。例如，DSH `0.4.0` 需要 Node.js `^24.22.3 || >=26.13.1`。
- **运行测试**：在项目根目录执行 `npm test` 即可运行独立单元测试。
- **设计文档**：关于插件的架构设计与工程取舍，请参阅 [设计文档（DESIGN.zh.md）](DESIGN.zh.md)。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
