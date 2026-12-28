/**
 * dsh-image-reference —— 客户端设置卡片。
 *
 * 手写 bundle：平台闭包工厂形态 `window.__ModuleLoader__.load({ id, factory })`，
 * `factory(require) => exports`，不需要构建步骤。React 由平台 seed 提供。
 *
 * 挂载点：`plugins.row.config`，key = `dsh-image-reference#image-reference`。
 * 读写全部走 `props.form`（settings 服务），不自己开宿主路由、不直接碰 YAML。
 *
 * 配色契约：样式表只使用 DSH 自己的 `--dsw-*` / `--ds-font-family-code` token，
 * 不写任何颜色字面量。test/client.test.mjs 有一道白名单门禁。
 */

window.__ModuleLoader__.load({
  id: 'dsh-image-reference',
  factory: (require) => {
    const exports = {}
    const React = require('react')
    const h = React.createElement

    const NS = 'dsh-image-reference'
    const ROW_KEY = 'dsh-image-reference#image-reference'

    /** 卡片样式：只用平台 token，亮/暗主题各自成立。 */
    const CSS = [
      '.dir-card{display:flex;flex-direction:column;gap:12px;font-size:13px;color:var(--dsw-alias-label-primary)}',
      '.dir-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.dir-title{font-weight:600;font-size:14px}',
      '.dir-note{color:var(--dsw-alias-label-tertiary);line-height:1.5}',
      '.dir-error{color:var(--dsw-alias-state-error-primary);line-height:1.5}',
      '.dir-section{display:flex;flex-direction:column;gap:8px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);padding:10px}',
      '.dir-section-title{font-weight:600}',
      '.dir-row{display:flex;align-items:center;gap:10px;min-height:28px}',
      '.dir-label{color:var(--dsw-alias-label-secondary);min-width:120px}',
      '.dir-hint{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.45}',
      '.dir-spacer{flex:1}',
      '.dir-input,.dir-select{box-sizing:border-box;flex:1;min-width:0;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-sm);padding:4px 8px;font-size:12px}',
      '.dir-input:disabled,.dir-select:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}',
      '.dir-input:focus-visible,.dir-select:focus-visible,.dir-switch:focus-visible,.dir-btn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
      '.dir-switch{box-sizing:border-box;flex:none;width:36px;height:20px;padding:2px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3);cursor:pointer}',
      '.dir-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}',
      '.dir-switch:disabled{opacity:.5;cursor:default}',
      '.dir-knob{display:block;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-switch-thumb);transition:transform .12s ease}',
      '.dir-switch[aria-checked="true"] .dir-knob{background:var(--dsw-alias-label-primary-foreground);transform:translateX(16px)}',
      '.dir-btn{border:0.5px solid var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:var(--dsw-radius-sm);padding:3px 10px;font-size:12px;cursor:pointer}',
      '.dir-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dir-btn:disabled{opacity:.4;cursor:default}',
      '.dir-btn[data-danger="true"]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}',
      '.dir-dash{box-sizing:border-box;width:100%;max-width:1040px;margin:0 auto;padding:18px 22px 32px;display:flex;flex-direction:column;gap:14px;font-size:13px;color:var(--dsw-alias-label-primary)}',
      '.dir-dash-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.dir-dash--narrow{padding:12px 12px 22px;gap:10px}',
      '.dir-dash--narrow .dir-bento{grid-template-columns:1fr}',
      '.dir-dash--narrow .dir-dash-title{font-size:15px}',
      '.dir-dash-title{font-size:17px;font-weight:700;letter-spacing:-.02em}',
      '.dir-seg{display:inline-flex;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);overflow:hidden;background:var(--dsw-alias-bg-module-platform)}',
      '.dir-seg-btn{border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:4px 10px;font-size:12px;cursor:pointer;transition:background .15s ease,color .15s ease}',
      '.dir-seg-btn:hover{color:var(--dsw-alias-label-primary)}',
      '.dir-seg-btn[data-active="true"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,var(--dsw-alias-bg-layer-3));color:var(--dsw-alias-brand-primary);font-weight:600}',
      '.dir-pill{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:500;border:0.5px solid var(--dsw-alias-border-l3);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-3)}',
      '.dir-pill[data-tone="brand"]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent)}',
      '.dir-pill[data-tone="error"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}',
      '.dir-pill[data-tone="business"]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent)}',
      '.dir-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-brand-primary);flex:none}',
      '.dir-dot[data-pulse="true"]{animation:dir-pulse 1.8s ease-in-out infinite}',
      '.dir-pill[data-tone="error"] .dir-dot{background:var(--dsw-alias-state-error-primary)}',
      '.dir-bento{display:grid;grid-template-columns:minmax(290px,1.25fr) minmax(300px,1.5fr);gap:12px}',
      '@media (max-width:740px){.dir-bento{grid-template-columns:1fr}}',
      '.dir-hero{display:flex;flex-direction:column;justify-content:space-between;gap:12px;padding:16px 18px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:linear-gradient(145deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,var(--dsw-alias-bg-layer-3)),var(--dsw-alias-bg-module-platform))}',
      '.dir-hero-body{display:flex;align-items:center;gap:18px;flex-wrap:wrap}',
      '.dir-ring-wrap{position:relative;width:98px;height:98px;flex:none;display:flex;align-items:center;justify-content:center}',
      '.dir-ring-svg{width:98px;height:98px;transform:rotate(-90deg)}',
      '.dir-ring-track{fill:none;stroke:var(--dsw-alias-border-l2);stroke-width:9}',
      '.dir-ring-val{fill:none;stroke:var(--dsw-alias-brand-primary);stroke-width:9;stroke-linecap:round;transition:stroke-dashoffset .45s cubic-bezier(.22,1,.36,1)}',
      '.dir-ring-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}',
      '.dir-ring-pct{font-size:18px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}',
      '.dir-ring-cap{font-size:10px;color:var(--dsw-alias-label-tertiary);margin-top:2px}',
      '.dir-legend{flex:1;min-width:150px;display:flex;flex-direction:column;gap:7px}',
      '.dir-legend-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}',
      '.dir-legend-k{color:var(--dsw-alias-label-secondary)}',
      '.dir-legend-v{font-weight:600;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}',
      '.dir-legend-v[data-brand="true"]{color:var(--dsw-alias-brand-primary)}',
      '.dir-slim{display:flex;flex-direction:column;gap:5px}',
      '.dir-bar-track{width:100%;height:7px;border-radius:999px;background:var(--dsw-alias-border-l2);overflow:hidden;display:flex}',
      '.dir-bar-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .4s cubic-bezier(.22,1,.36,1)}',
      '.dir-bar-seg{height:100%;transition:width .4s cubic-bezier(.22,1,.36,1)}',
      '.dir-bar-seg[data-kind="ui"]{background:var(--dsw-alias-brand-primary)}',
      '.dir-bar-seg[data-kind="err"]{background:var(--dsw-alias-state-error-primary)}',
      '.dir-bar-seg[data-kind="std"]{background:var(--dsw-alias-state-business-primary)}',
      '.dir-bar-seg[data-kind="other"]{background:var(--dsw-alias-border-l4)}',
      '.dir-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
      '.dir-kpi{display:flex;flex-direction:column;justify-content:space-between;gap:6px;padding:12px 14px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-3);transition:border-color .15s ease}',
      '.dir-kpi:hover{border-color:var(--dsw-alias-border-l4)}',
      '.dir-kpi-label{font-size:11px;color:var(--dsw-alias-label-tertiary);display:flex;align-items:center;justify-content:space-between;gap:6px}',
      '.dir-kpi-val{font-size:20px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}',
      '.dir-kpi-sub{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dir-ttft{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:14px 16px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-3)}',
      '.dir-ttft-info{display:flex;flex-direction:column;gap:5px;min-width:220px;flex:1}',
      '.dir-ttft-row{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}',
      '.dir-ttft-big{font-size:22px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums;color:var(--dsw-alias-brand-primary)}',
      '.dir-ttft-chart{display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex:none}',
      '.dir-spark{display:flex;align-items:flex-end;gap:4px;height:46px;padding:2px 4px;border-bottom:0.5px solid var(--dsw-alias-border-l2)}',
      '.dir-spark-bar{width:10px;min-height:4px;border-radius:3px 3px 0 0;transition:height .35s cubic-bezier(.22,1,.36,1)}',
      '.dir-spark-bar[data-kind="full"]{background:var(--dsw-alias-state-error-primary)}',
      '.dir-spark-bar[data-kind="firstReplace"]{background:var(--dsw-alias-state-business-primary)}',
      '.dir-spark-bar[data-kind="steady"]{background:var(--dsw-alias-brand-primary)}',
      '.dir-spark-legend{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-tertiary)}',
      '.dir-spark-key{display:inline-flex;align-items:center;gap:4px}',
      '.dir-spark-sw{width:7px;height:7px;border-radius:2px;display:inline-block}',
      '.dir-spark-sw[data-kind="full"]{background:var(--dsw-alias-state-error-primary)}',
      '.dir-spark-sw[data-kind="firstReplace"]{background:var(--dsw-alias-state-business-primary)}',
      '.dir-spark-sw[data-kind="steady"]{background:var(--dsw-alias-brand-primary)}',
      '.dir-filter-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.dir-chip{border:0.5px solid var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:999px;padding:3px 10px;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all .15s ease}',
      '.dir-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dir-chip[data-active="true"]{border-color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-primary);font-weight:600}',
      '.dir-list{display:flex;flex-direction:column;gap:9px}',
      '.dir-item{display:flex;flex-direction:column;gap:9px;padding:13px 15px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);transition:border-color .15s ease,background .15s ease}',
      '.dir-item:hover{border-color:var(--dsw-alias-border-l4)}',
      '.dir-item-top{display:flex;align-items:flex-start;gap:11px}',
      '.dir-icon-box{width:34px;height:34px;border-radius:var(--dsw-radius-sm);border:0.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-secondary);display:flex;align-items:center;justify-content:center;flex:none}',
      '.dir-icon-box[data-tone="brand"]{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-layer-3))}',
      '.dir-icon-box[data-tone="error"]{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,var(--dsw-alias-bg-layer-3))}',
      '.dir-item-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}',
      '.dir-item-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}',
      '.dir-meta{font-size:12px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
      '.dir-mini-bar{display:flex;align-items:center;gap:8px}',
      '.dir-mini-track{flex:1;max-width:180px;height:5px;border-radius:999px;background:var(--dsw-alias-border-l2);overflow:hidden}',
      '.dir-mini-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary)}',
      '.dir-preview{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.5;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
      '.dir-detail{display:flex;flex-direction:column;gap:8px;padding-top:9px;border-top:0.5px solid var(--dsw-alias-border-l2)}',
      '.dir-pre{margin:0;padding:11px 13px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-3);border:0.5px solid var(--dsw-alias-border-l2);font-family:var(--ds-font-family-code);font-size:12px;line-height:1.58;white-space:pre-wrap;word-break:break-word;max-height:280px;overflow:auto;color:var(--dsw-alias-label-primary)}',
      '.dir-empty{padding:40px 20px;text-align:center;color:var(--dsw-alias-label-tertiary);border:0.5px dashed var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);line-height:1.65;background:var(--dsw-alias-bg-layer-3)}',
      '.dir-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:0.5px solid var(--dsw-alias-border-l2)}',
      '@keyframes dir-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.82)}}',
      '@media (prefers-reduced-motion:reduce){.dir-knob,.dir-ring-val,.dir-bar-fill,.dir-bar-seg,.dir-dot[data-pulse="true"]{transition:none;animation:none}}',
    ].join('')

    let cssInjected = false
    function injectCss() {
      if (cssInjected || typeof document === 'undefined') return
      cssInjected = true
      const style = document.createElement('style')
      style.setAttribute('data-dsh-image-reference', '')
      style.textContent = CSS
      document.head.appendChild(style)
    }

    const zh = {
      title: '图片引用',
      summary: '保留近期图片，为历史图片使用描述或缩略图',
      features: '功能开关',
      caption: '文字描述',
      thumbnail: '小缩略图',
      thumbnailScope: '缩略图适用范围',
      thumbScopeUiLayout: '仅 UI 布局 / 示意图',
      thumbScopeAll: '所有图片',
      subagents: '子代理会话沿用',
      subagentsHint: '关闭后，插件会跳过识别到的子代理会话。',
      minImages: '从第几张图开始接管',
      minImagesHint: '请求内未卸载的图片达到此数量时，开始替换符合条件的历史图。',
      keepRecentTurns: '保留原图的最近用户轮数',
      captionRoute: '描述模型',
      follow: '跟随当前模型',
      provider: 'Provider',
      model: '模型 id',
      modelHint: 'provider 与模型 id 都填才生效；留空 = 跟随当前请求。',
      preset: '描述预设',
      presetAuto: '自动识别',
      presetStandard: '标准预设',
      presetErrorScreenshot: '报错截图',
      presetUiLayout: 'UI 布局 / 示意图',
      style: '描述风格',
      styleStructured: '结构化（画面 / 文字 / 关键元素）',
      styleBrief: '一句话概况',
      styleOcr: 'OCR 优先（尽量转录可读文字）',
      language: '描述语言',
      langEn: '英文（更省 token）',
      langZh: '中文',
      langAuto: '跟随图片里的文字',
      stateSection: '记忆文件',
      persist: '保存记忆到磁盘',
      persistHint: '文件可能含截图文字。修改后重启 DSH 生效。如需清除现有记忆，请先执行清空。',
      stateScope: '保存位置',
      scopeProfile: '当前 profile 专属目录',
      scopeHome: '全局（所有 profile 共用）',
      statePath: '自定义路径',
      statePathHint: '留空 = 按上面的保存位置自动推导；改保存位置需要重启 DSH。',
      clear: '清空记忆',
      clearCaptions: '清除并按需重算描述',
      clearHint: '只重算描述时，已替换的历史图会先用仍可读的路径或缩略图。清空记忆会清除发送记录和全部缓存引用。',
      loading: '正在读取配置…',
      unavailable: '配置不可用（宿主未提供设置服务）。',
      readOnly: '当前部署只读，无法修改。',
      failed: '写入失败：{message}',
      notSupported: '当前 DSH 版本不受支持（本插件兼容 0.2.x / 0.3.x / 0.4.x）。',
      saved: '已保存',
      tabLabel: '图片引用',
      sectionNav: '图片引用',
      sectionWaiting: '正在等待宿主提供本插件的设置项（settings namespace: image-reference）…',
      sectionAmbiguous: '设置命名空间有歧义（多个候选同后缀），已跳过以免把保存写到别的配置上。',
      tabDescription: 'TTFT 统计与图片引用明细',
      dashActive: '生效中',
      dashConflict: '冲突暂停',
      dashScopeSession: '当前会话',
      dashScopeAll: '全部缓存',
      dashRefresh: '刷新',
      dashSavedTraffic: '预计少传流量',
      dashReplacedCount: '已替换图片',
      dashCaptionCache: '描述缓存',
      dashCurrentMode: '当前模式',
      dashModeTextOnly: '纯文字',
      dashModeThumbUi: 'UI 缩略图',
      dashModeThumbAll: '全量缩略图',
      dashRunning: '后台运行中 {n}',
      dashThumbCount: '缩略图 {n} 张',
      dashKeepTurns: '保留 {n} 轮 · {chars} 字',
      dashTimes: '{n} 次',
      dashNoImagesSession: '当前会话还没有记录到图片。发送带图消息后，这里会实时展示替换状态与生成的文字描述。',
      dashNoImagesAll: '本地缓存中还没有图片描述记录。',
      dashExpand: '展开详情',
      dashCollapse: '收起',
      dashViewSent: '发送版',
      dashViewStored: '本地完整缓存',
      dashNoCaption: '暂无文字描述',
      dashRpcUnavailable: '当前环境未开放面板数据通道，请重启 DSH 或升级到受支持的 DSH 版本。',
      dashFootSummary: '已记账 {sent} 条 · 缓存 {captions} 条描述',
      dashStCaption: '已转文字',
      dashStBoth: '缩略图 + 文字',
      dashStThumb: '仅缩略图',
      dashStPath: '仅路径',
      dashStRecent: '近期原图',
      dashStFirst: '首次原图',
      dashStWaiting: '生成中',
      dashStOffloaded: 'DSH 已卸载',
      dashClearFailed: '内存已清理，磁盘写入失败，旧数据可能仍在。请重试。',
      dashStOriginal: '保留原图',
      dashCompression: '体积减负率',
      dashOrigPayload: '原图理论体积',
      dashRefPayload: '替换后体积',
      dashNetSaved: '净节省上传',
      dashPresetDist: '预设分布',
      dashAutoRefresh: '自动刷新',
      dashFilterAll: '全部',
      dashFilterReplaced: '已替换',
      dashFilterFull: '保留原图',
      dashCopy: '复制描述',
      dashCopied: '已复制',
      dashCharsRatio: '{used} / {max} 字符',
      dashNoMatchFilter: '当前筛选条件下没有匹配的图片。',
      dashTtftTitle: '首字延迟变化',
      dashTtftAdded: '预计多等 {time}',
      dashTtftSlower: '慢了 {delta}',
      dashTtftSaved: '预计少等 {time}',
      dashTtftSampling: '统计中',
      dashTtftSamplingHint: '多聊几轮后自动展示延迟变化',
      dashTtftBuckets: '原图 {full} · 首次切换 {first} · 后续 {steady}',
      dashTtftFaster: '快了 {delta}',
      dashTtftLegendFull: '原图',
      dashTtftLegendFirst: '首次切换',
      dashTtftLegendSteady: '后续对话',
      dashRereads: '重看原图 {n} 次',
    }
    const en = {
      title: 'Image reference',
      summary: 'Keep recent images and use descriptions or thumbnails for older images',
      features: 'Features',
      caption: 'Text description',
      thumbnail: 'Small thumbnail',
      thumbnailScope: 'Thumbnail scope',
      thumbScopeUiLayout: 'UI layout / diagrams only',
      thumbScopeAll: 'All images',
      subagents: 'Apply in subagent chats',
      subagentsHint: 'When off, the plugin skips detected subagent sessions.',
      minImages: 'Take over from image #',
      minImagesHint: 'Replace eligible older images when the request contains at least this many retained images.',
      keepRecentTurns: 'Recent user turns that keep full images',
      captionRoute: 'Description model',
      follow: 'Follow current model',
      provider: 'Provider',
      model: 'Model id',
      modelHint: 'Both provider and model id are required; leave both empty to follow the current request.',
      preset: 'Description preset',
      presetAuto: 'Detect automatically',
      presetStandard: 'Standard',
      presetErrorScreenshot: 'Error screenshot',
      presetUiLayout: 'UI layout / diagram',
      style: 'Description style',
      styleStructured: 'Structured (scene / text / key elements)',
      styleBrief: 'One-sentence summary',
      styleOcr: 'OCR first (transcribe readable text)',
      language: 'Description language',
      langEn: 'English (fewest tokens)',
      langZh: 'Chinese',
      langAuto: 'Follow the language in the image',
      stateSection: 'Memory file',
      persist: 'Save memory to disk',
      persistHint: 'The file may contain screenshot text. Restart DSH to apply changes. Clear existing memory first if needed.',
      stateScope: 'Location',
      scopeProfile: 'This profile only',
      scopeHome: 'Global (shared by all profiles)',
      statePath: 'Custom path',
      statePathHint: 'Empty = derive from the location above; changing the location requires a DSH restart.',
      clear: 'Clear memory',
      clearCaptions: 'Clear and rebuild descriptions on demand',
      clearHint: 'While descriptions rebuild, previously replaced images use a readable path or an existing thumbnail. Clearing memory removes sent records and all cache references.',
      loading: 'Reading configuration…',
      unavailable: 'Configuration is unavailable (no settings service in this deployment).',
      readOnly: 'This deployment is read-only, so settings cannot be changed.',
      failed: 'Write failed: {message}',
      notSupported: 'This DSH version is not supported (the plugin supports DSH 0.2.x / 0.3.x / 0.4.x).',
      saved: 'Saved',
      tabLabel: 'Image Ref',
      sectionNav: 'Image Ref',
      sectionWaiting: 'Waiting for the Host to publish this plugin settings namespace (image-reference)…',
      sectionAmbiguous: 'Ambiguous settings namespace (several candidates share the suffix); skipped so writes cannot land on another entry.',
      tabDescription: 'TTFT stats and image reference details',
      dashActive: 'Active',
      dashConflict: 'Paused (conflict)',
      dashScopeSession: 'This session',
      dashScopeAll: 'All cached',
      dashRefresh: 'Refresh',
      dashSavedTraffic: 'Est. upload saved',
      dashReplacedCount: 'Replaced images',
      dashCaptionCache: 'Cached descriptions',
      dashCurrentMode: 'Active mode',
      dashModeTextOnly: 'Text only',
      dashModeThumbUi: 'UI thumbnails',
      dashModeThumbAll: 'All thumbnails',
      dashRunning: '{n} running in background',
      dashThumbCount: '{n} thumbnails',
      dashKeepTurns: 'Keep {n} turn(s) · {chars} chars',
      dashTimes: '{n}x',
      dashNoImagesSession: 'No images recorded in this session yet. Send a message with an image to inspect replacement status and generated descriptions here.',
      dashNoImagesAll: 'No cached image descriptions found.',
      dashExpand: 'Details',
      dashCollapse: 'Hide',
      dashViewSent: 'Sent summary',
      dashViewStored: 'Full local cache',
      dashNoCaption: 'No description yet',
      dashRpcUnavailable: 'Dashboard RPC channel is unavailable in this host environment. Restart DSH or upgrade to a supported DSH version.',
      dashFootSummary: '{sent} tracked · {captions} cached descriptions',
      dashStCaption: 'Text ref',
      dashStBoth: 'Thumb + Text',
      dashStThumb: 'Thumb only',
      dashStPath: 'Path only',
      dashStRecent: 'Recent full',
      dashStFirst: 'First full',
      dashStWaiting: 'Preparing',
      dashStOffloaded: 'Offloaded by DSH',
      dashClearFailed: 'Memory cleared, but the disk update failed. Old data may remain. Please retry.',
      dashStOriginal: 'Kept full',
      dashCompression: 'Size reduced',
      dashOrigPayload: 'Original payload',
      dashRefPayload: 'After replacement',
      dashNetSaved: 'Net saved',
      dashPresetDist: 'Preset mix',
      dashAutoRefresh: 'Auto refresh',
      dashFilterAll: 'All',
      dashFilterReplaced: 'Replaced',
      dashFilterFull: 'Full image',
      dashCopy: 'Copy',
      dashCopied: 'Copied',
      dashCharsRatio: '{used} / {max} chars',
      dashNoMatchFilter: 'No images match the current filter.',
      dashTtftTitle: 'TTFT change',
      dashTtftAdded: 'Est. added {time}',
      dashTtftSlower: '{delta} slower',
      dashTtftSaved: 'Est. saved {time}',
      dashTtftSampling: 'Collecting…',
      dashTtftSamplingHint: 'Latency change appears after a few follow-up turns',
      dashTtftBuckets: 'Full {full} · First switch {first} · Follow-up {steady}',
      dashTtftFaster: '{delta} faster',
      dashTtftLegendFull: 'Full image',
      dashTtftLegendFirst: 'First switch',
      dashTtftLegendSteady: 'Follow-up',
      dashRereads: '{n} image re-read(s)',
    }

    function objectOf(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    }

    /** 读取 form 快照里的纯数据配置。 */
    function snapshotOf(form) {
      const state = form?.state
      const value = objectOf(state?.value)
      return {
        state,
        writable: state?.writable === true && typeof state?.revision === 'number',
        features: objectOf(value.features),
        caption: objectOf(value.caption),
        thumbnail: objectOf(value.thumbnail),
        stateConfig: objectOf(value.state),
      }
    }

    /** 构建卡片组件。 */
    function makeCard(ctx) {
      return function ImageReferenceCard(props) {
        const t = typeof props.t === 'function' ? props.t : (key) => key
        const view = props.view
        const form = props.form
        const snap = snapshotOf(form)

        const [directory, setDirectory] = React.useState([])
        const [error, setError] = React.useState(null)
        const [busy, setBusy] = React.useState(false)
        const [minDraft, setMinDraft] = React.useState(null)
        const [modelDraft, setModelDraft] = React.useState(null)
        const [pathDraft, setPathDraft] = React.useState(null)

        React.useEffect(() => {
          let alive = true
          const llm = ctx?.remote?.llm
          if (llm === undefined || typeof llm.listProviders !== 'function') {
            setDirectory([])
            return () => { alive = false }
          }
          const declared = typeof llm.listConfigurableProviders === 'function'
            ? Promise.resolve(llm.listConfigurableProviders()).catch(() => ({ ok: false }))
            : Promise.resolve({ ok: false })
          Promise.all([Promise.resolve(llm.listProviders()).catch(() => ({ ok: false })), declared])
            .then(([registered, configurable]) => {
              if (!alive) return
              const rows = new Map()
              if (registered?.ok === true) {
                for (const entry of registered.value ?? []) {
                  const provider = String(entry.id)
                  rows.set(provider, { provider, label: entry.name || provider })
                }
              }
              if (configurable?.ok === true) {
                for (const entry of configurable.value ?? []) {
                  const provider = String(entry.provider)
                  if (!rows.has(provider)) rows.set(provider, { provider, label: entry.displayName || provider })
                }
              }
              setDirectory([...rows.values()])
            })
            .catch(() => { if (alive) setDirectory([]) })
          return () => { alive = false }
        }, [])

        if (view === 'summary') return h('span', { className: 'dir-note' }, t('summary'))
        if (snap.state === undefined) return h('div', { className: 'dir-card' }, h('div', { className: 'dir-note' }, t('unavailable')))
        if (snap.state.status === 'loading') return h('div', { className: 'dir-card' }, h('div', { className: 'dir-note' }, t('loading')))

        const { features, caption, thumbnail, stateConfig } = snap
        const writable = snap.writable

        const write = (ops) => {
          if (!writable || busy || ops.length === 0) return
          setBusy(true)
          setError(null)
          Promise.resolve(form.mutate(ops, snap.state.revision))
            .then((ok) => {
              if (ok === false) setError(t('failed', { message: 'rejected' }))
            })
            .catch((cause) => setError(t('failed', { message: cause?.message ?? String(cause) })))
            .then(() => setBusy(false))
        }
        const setField = (path, value) => write([{ op: 'set', path, value }])

        const switchRow = (path, label, value) => h(
          'div',
          { className: 'dir-row', key: path.join('.') },
          h('span', { className: 'dir-label' }, label),
          h('span', { className: 'dir-spacer' }),
          h(
            'button',
            {
              type: 'button',
              className: 'dir-switch',
              role: 'switch',
              'aria-checked': String(value === true),
              'aria-label': label,
              disabled: !writable || busy,
              onClick: () => setField(path, value !== true),
            },
            h('span', { className: 'dir-knob' }),
          ),
        )

        const minValue = minDraft ?? String(features.minImages ?? 1)
        const modelValue = modelDraft ?? String(caption.model ?? '')
        const pathValue = pathDraft ?? String(stateConfig.path ?? '')

        const providerOptions = [
          h('option', { key: '__follow', value: '' }, t('follow')),
          ...directory.map((row) => h('option', { key: row.provider, value: row.provider }, `${row.label}（${row.provider}）`)),
        ]
        const providerValue = String(caption.provider ?? '')
        if (providerValue.length > 0 && !directory.some((row) => row.provider === providerValue)) {
          providerOptions.push(h('option', { key: providerValue, value: providerValue }, providerValue))
        }

        return h(
          'div',
          { className: 'dir-card' },
          h('div', { className: 'dir-head' }, h('span', { className: 'dir-title' }, t('title')), h('span', { className: 'dir-spacer' }), error === null ? null : h('span', { className: 'dir-error' }, error)),
          writable ? null : h('div', { className: 'dir-note' }, t('readOnly')),

          h(
            'div',
            { className: 'dir-section' },
            h('div', { className: 'dir-section-title' }, t('features')),
            switchRow(['features', 'caption'], t('caption'), features.caption ?? true),
            switchRow(['features', 'thumbnail'], t('thumbnail'), features.thumbnail ?? false),
            h('label', { className: 'dir-row' },
              h('span', { className: 'dir-label' }, t('thumbnailScope')),
              h('select', {
                className: 'dir-select',
                value: String(thumbnail.scope ?? 'ui-layout'),
                disabled: !writable || busy || !(features.thumbnail ?? false),
                onChange: (event) => setField(['thumbnail', 'scope'], event.target.value),
              },
              h('option', { value: 'ui-layout' }, t('thumbScopeUiLayout')),
              h('option', { value: 'all' }, t('thumbScopeAll')),
              ),
            ),
            switchRow(['features', 'subagents'], t('subagents'), features.subagents ?? true),
            h('div', { className: 'dir-hint' }, t('subagentsHint')),
            h(
              'div',
              { className: 'dir-row' },
              h('span', { className: 'dir-label' }, t('minImages')),
              h('input', {
                className: 'dir-input',
                type: 'number',
                min: 1,
                max: 50,
                value: minValue,
                disabled: !writable || busy,
                onChange: (event) => setMinDraft(event.target.value),
                onBlur: () => {
                  const next = Number(minValue)
                  setMinDraft(null)
                  if (Number.isInteger(next) && next >= 1 && next <= 50 && next !== Number(features.minImages ?? 1)) {
                    setField(['features', 'minImages'], next)
                  }
                },
              }),
            ),
            h('div', { className: 'dir-hint' }, t('minImagesHint')),
            h('label', { className: 'dir-row' },
              h('span', { className: 'dir-label' }, t('keepRecentTurns')),
              h('select', {
                className: 'dir-select',
                value: String(features.keepRecentTurns ?? 1),
                disabled: !writable || busy,
                onChange: (event) => setField(['features', 'keepRecentTurns'], Number(event.target.value)),
              }, Array.from({ length: 11 }, (_, value) => h('option', { key: value, value }, String(value)))),
            ),
          ),

          h(
            'div',
            { className: 'dir-section' },
            h('div', { className: 'dir-section-title' }, t('captionRoute')),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-label' }, t('provider')), h('select', {
              className: 'dir-select',
              value: providerValue,
              disabled: !writable || busy,
              onChange: (event) => setField(['caption', 'provider'], event.target.value),
            }, providerOptions)),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-label' }, t('model')), h('input', {
              className: 'dir-input',
              type: 'text',
              value: modelValue,
              placeholder: 'deepseek-v4.1-flash',
              disabled: !writable || busy,
              onChange: (event) => setModelDraft(event.target.value),
              onBlur: () => {
                setModelDraft(null)
                if (modelValue !== String(caption.model ?? '')) setField(['caption', 'model'], modelValue)
              },
              onKeyDown: (event) => { if (event.key === 'Enter') event.currentTarget.blur() },
            })),
            h('div', { className: 'dir-hint' }, t('modelHint')),
            h('label', { className: 'dir-row' },
              h('span', { className: 'dir-label' }, t('preset')),
              h('select', {
                className: 'dir-select',
                value: String(caption.preset ?? 'auto'),
                disabled: !writable || busy,
                onChange: (event) => setField(['caption', 'preset'], event.target.value),
              },
              h('option', { value: 'auto' }, t('presetAuto')),
              h('option', { value: 'standard' }, t('presetStandard')),
              h('option', { value: 'error-screenshot' }, t('presetErrorScreenshot')),
              h('option', { value: 'ui-layout' }, t('presetUiLayout')),
              ),
            ),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-label' }, t('style')), h('select', {
              className: 'dir-select',
              value: String(caption.style ?? 'structured'),
              disabled: !writable || busy,
              onChange: (event) => setField(['caption', 'style'], event.target.value),
            },
            h('option', { value: 'structured' }, t('styleStructured')),
            h('option', { value: 'brief' }, t('styleBrief')),
            h('option', { value: 'ocr' }, t('styleOcr')),
            )),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-label' }, t('language')), h('select', {
              className: 'dir-select',
              value: String(caption.language ?? 'en'),
              disabled: !writable || busy,
              onChange: (event) => setField(['caption', 'language'], event.target.value),
            },
            h('option', { value: 'en' }, t('langEn')),
            h('option', { value: 'zh' }, t('langZh')),
            h('option', { value: 'auto' }, t('langAuto')),
            )),
          ),

          h(
            'div',
            { className: 'dir-section' },
            h('div', { className: 'dir-section-title' }, t('stateSection')),
            switchRow(['state', 'persist'], t('persist'), stateConfig.persist ?? true),
            h('div', { className: 'dir-hint' }, t('persistHint')),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-label' }, t('stateScope')), h('select', {
              className: 'dir-select',
              value: String(stateConfig.scope ?? 'profile'),
              disabled: !writable || busy,
              onChange: (event) => setField(['state', 'scope'], event.target.value),
            },
            h('option', { value: 'profile' }, t('scopeProfile')),
            h('option', { value: 'home' }, t('scopeHome')),
            )),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-label' }, t('statePath')), h('input', {
              className: 'dir-input',
              type: 'text',
              value: pathValue,
              placeholder: 'C:\\Users\\...\\image-reference\\state.json',
              disabled: !writable || busy,
              onChange: (event) => setPathDraft(event.target.value),
              onBlur: () => {
                setPathDraft(null)
                if (pathValue !== String(stateConfig.path ?? '')) setField(['state', 'path'], pathValue)
              },
              onKeyDown: (event) => { if (event.key === 'Enter') event.currentTarget.blur() },
            })),
            h('div', { className: 'dir-hint' }, t('statePathHint')),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-spacer' }), h('button', {
              type: 'button',
              className: 'dir-btn',
              'data-danger': 'true',
              disabled: !writable || busy,
              onClick: () => setField(['state', 'clearToken'], Date.now()),
            }, t('clear'))),
            h('div', { className: 'dir-row' }, h('span', { className: 'dir-spacer' }), h('button', {
              type: 'button',
              className: 'dir-btn',
              disabled: !writable || busy,
              onClick: () => setField(['state', 'clearCaptionsToken'], Date.now()),
            }, t('clearCaptions'))),
            h('div', { className: 'dir-hint' }, t('clearHint')),
          ),
        )
      }
    }

    function formatBytes(bytes) {
      const value = Number(bytes) || 0
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      return `${(value / (1024 * 1024)).toFixed(2)} MB`
    }

    function formatDuration(ms) {
      const value = Math.max(0, Number(ms) || 0)
      if (value < 1000) return `${Math.round(value)} ms`
      if (value < 60_000) return `${(value / 1000).toFixed(2)}s`
      const mins = Math.floor(value / 60_000)
      const secs = ((value % 60_000) / 1000).toFixed(1)
      return `${mins}m ${secs}s`
    }

    function shortId(id) {
      const raw = String(id ?? '')
      return raw.length <= 18 ? raw : `${raw.slice(0, 12)}…${raw.slice(-4)}`
    }

    function statusMeta(status, t) {
      if (status === 'caption') return { label: t('dashStCaption'), tone: 'brand' }
      if (status === 'both') return { label: t('dashStBoth'), tone: 'brand' }
      if (status === 'thumbnail') return { label: t('dashStThumb'), tone: 'brand' }
      if (status === 'path') return { label: t('dashStPath'), tone: 'neutral' }
      if (status === 'offloaded') return { label: t('dashStOffloaded'), tone: 'neutral' }
      if (status === 'waiting') return { label: t('dashStWaiting'), tone: 'neutral' }
      if (status === 'recent') return { label: t('dashStRecent'), tone: 'neutral' }
      if (status === 'first') return { label: t('dashStFirst'), tone: 'neutral' }
      return { label: t('dashStOriginal'), tone: 'neutral' }
    }

    function presetLabel(preset, t) {
      if (preset === 'error-screenshot') return t('presetErrorScreenshot')
      if (preset === 'ui-layout') return t('presetUiLayout')
      if (preset === 'standard') return t('presetStandard')
      return ''
    }

    function presetIcon(preset) {
      if (preset === 'error-screenshot') {
        return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' },
          h('path', { d: 'M8 2.2 14 13H2L8 2.2Z' }),
          h('path', { d: 'M8 6.2v3.1' }),
          h('circle', { cx: 8, cy: 11.2, r: 0.5, fill: 'currentColor' }),
        )
      }
      if (preset === 'ui-layout') {
        return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' },
          h('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.8 }),
          h('path', { d: 'M2 6h12M6 6v7.5' }),
        )
      }
      return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.8 }),
        h('circle', { cx: 5.5, cy: 6, r: 1.1 }),
        h('path', { d: 'M3.2 12 6.8 8.6l2.4 2.2 1.8-1.6 2 2.8' }),
      )
    }

    function isReplacedStatus(status) {
      return status === 'caption' || status === 'both' || status === 'thumbnail' || status === 'path'
    }

    /** 构建会话顶部可视化面板组件（conversation.view）。 */
    function makeDashboard(ctx) {
      return function ImageReferenceDashboard(props) {
        const t = typeof props?.t === 'function' ? props.t : (key) => key
        const sessionId = props?.sessionId ?? props?.session?.id ?? undefined
        const [data, setData] = React.useState(null)
        const [scope, setScope] = React.useState(() => (sessionId ? 'session' : 'all'))
        const [filter, setFilter] = React.useState('all')
        const [autoRefresh, setAutoRefresh] = React.useState(true)
        const [expanded, setExpanded] = React.useState({})
        const [viewMode, setViewMode] = React.useState({})
        const [copiedId, setCopiedId] = React.useState(null)
        const [loading, setLoading] = React.useState(false)
        const [err, setErr] = React.useState(null)

        const callDashboard = async (action) => {
          const payload = { sessionId, action }
          const unwrap = (result) => {
            if (result?.error?.code === 'clear-failed') throw new Error(t('dashClearFailed'))
            if (!result?.ok) throw new Error(result?.error?.message ?? 'dashboard request failed')
            return result.value ?? null
          }
          let fetchError = null
          let response
          if (typeof fetch === 'function') {
            try {
              const resp = await fetch('/dsh-image-reference/dashboard', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(payload),
              })
              if (resp.ok) response = await resp.json()
              else fetchError = new Error(`HTTP ${resp.status}`)
            } catch (error) {
              fetchError = error
            }
            // 业务错误直接展示，不通过 RPC 再执行一次清空。
            if (response) return unwrap(response)
          }
          const rpc = ctx?.get?.('connection')?.rpc ?? ctx?.connection?.rpc
          if (typeof rpc?.call === 'function') {
            const result = await rpc.call('/dsh-image-reference', 'dashboard', payload)
            return unwrap(result)
          }
          throw fetchError ?? new Error(t('dashRpcUnavailable'))
        }

        const fetchSnapshot = (action, silent = false) => {
          if (!silent) setLoading(true)
          if (!silent) setErr(null)
          callDashboard(action)
            .then((value) => { setData(value) })
            .catch((cause) => { setErr((prev) => silent && prev ? prev : cause?.message ?? String(cause)) })
            .then(() => { if (!silent) setLoading(false) })
        }

        React.useEffect(() => {
          if (!sessionId) setScope('all')
          fetchSnapshot()
        }, [sessionId])

        React.useEffect(() => {
          if (!autoRefresh) return undefined
          const timer = setInterval(() => { fetchSnapshot(undefined, true) }, 5000)
          return () => clearInterval(timer)
        }, [autoRefresh, sessionId])

        const totals = data?.totals ?? {
          replaced: 0, originalBytes: 0, savedBytes: 0, sentCount: 0, captionCount: 0, thumbCount: 0,
          captionRunning: 0, thumbRunning: 0, presetCounts: { 'ui-layout': 0, 'error-screenshot': 0, standard: 0, other: 0 },
        }
        const sessionData = data?.session ?? { replaced: 0, originalBytes: 0, savedBytes: 0, images: [] }
        const cfg = data?.settings ?? { thumbnail: false, thumbnailScope: 'ui-layout', keepRecentTurns: 1, maxChars: 400, maxStoredChars: 4000 }
        const allItems = scope === 'session' ? (sessionData.images ?? []) : (data?.allCachedImages ?? [])
        const shownReplaced = scope === 'session' ? sessionData.replaced : totals.replaced
        const shownRereads = scope === 'session' ? (sessionData.rereads ?? 0) : (totals.rereads ?? 0)
        const shownOrig = scope === 'session' ? (sessionData.originalBytes ?? 0) : (totals.originalBytes ?? 0)
        const shownSaved = scope === 'session' ? sessionData.savedBytes : totals.savedBytes
        const emptyTtftObj = {
          fullAvgMs: null, firstReplaceAvgMs: null, steadyAvgMs: null,
          fullCount: 0, firstReplaceCount: 0, steadyCount: 0,
          deltaMs: null, reductionPct: null, estimatedSavedMs: 0, samples: [],
        }
        const shownTtft = scope === 'session' ? (sessionData.ttft ?? emptyTtftObj) : (totals.ttft ?? emptyTtftObj)
        const ttftSamples = shownTtft.samples ?? []
        const ttftMaxMs = Math.max(1, ...ttftSamples.map((s) => Number(s.ttftMs) || 0))
        const hasEnoughSamples = shownTtft.fullAvgMs !== null && shownTtft.steadyAvgMs !== null && (shownTtft.estimateCount ?? 0) >= 3
        const fmtOpt = (ms) => (ms === null || ms === undefined ? '—' : formatDuration(ms))
        const shownRefBytes = Math.max(0, shownOrig - shownSaved)
        const savedPct = shownOrig > 0 ? Math.min(100, (shownSaved / shownOrig) * 100) : 0
        const ringRadius = 40
        const ringCirc = 2 * Math.PI * ringRadius
        const ringOffset = ringCirc * (1 - savedPct / 100)

        const modeText = !cfg.thumbnail
          ? t('dashModeTextOnly')
          : (cfg.thumbnailScope === 'all' ? t('dashModeThumbAll') : t('dashModeThumbUi'))
        const running = (totals.captionRunning ?? 0) + (totals.thumbRunning ?? 0)
        const isConflict = data?.status === 'conflict'

        const pCounts = totals.presetCounts ?? { 'ui-layout': 0, 'error-screenshot': 0, standard: 0, other: 0 }
        const pTotal = Math.max(1, (pCounts['ui-layout'] || 0) + (pCounts['error-screenshot'] || 0) + (pCounts.standard || 0) + (pCounts.other || 0))

        const replacedItems = allItems.filter((item) => isReplacedStatus(item.status))
        const fullItems = allItems.filter((item) => item.status !== 'offloaded' && !isReplacedStatus(item.status))
        const uiItems = allItems.filter((item) => item.preset === 'ui-layout')
        const errItems = allItems.filter((item) => item.preset === 'error-screenshot')
        const items = filter === 'replaced' ? replacedItems
          : filter === 'full' ? fullItems
            : filter === 'ui-layout' ? uiItems
              : filter === 'error-screenshot' ? errItems
                : allItems

        const toggleExpand = (id) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))
        const setItemView = (id, mode) => setViewMode((prev) => ({ ...prev, [id]: mode }))
        const copyText = (id, text) => {
          try {
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
              void navigator.clipboard.writeText(text)
              setCopiedId(id)
              setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500)
            }
          } catch {}
        }

        return h(
          'div',
          { className: props?.host === 'sidebar' ? 'dir-dash dir-dash--narrow' : 'dir-dash' },
          h(
            'div',
            { className: 'dir-dash-top' },
            h('span', { className: 'dir-dash-title' }, t('title')),
            h(
              'span',
              { className: 'dir-pill', 'data-tone': isConflict ? 'error' : 'brand' },
              h('span', { className: 'dir-dot', 'data-pulse': String(!isConflict && (running > 0 || autoRefresh)) }),
              isConflict ? t('dashConflict') : t('dashActive'),
            ),
            h('span', { className: 'dir-spacer' }),
            h('button', {
              type: 'button',
              className: 'dir-chip',
              'data-active': String(autoRefresh),
              onClick: () => setAutoRefresh((v) => !v),
            }, t('dashAutoRefresh')),
            h(
              'div',
              { className: 'dir-seg' },
              h('button', {
                type: 'button',
                className: 'dir-seg-btn',
                'data-active': String(scope === 'session'),
                onClick: () => { setScope('session'); setFilter('all') },
              }, t('dashScopeSession')),
              h('button', {
                type: 'button',
                className: 'dir-seg-btn',
                'data-active': String(scope === 'all'),
                onClick: () => { setScope('all'); setFilter('all') },
              }, t('dashScopeAll')),
            ),
            h('button', {
              type: 'button',
              className: 'dir-btn',
              disabled: loading,
              onClick: () => fetchSnapshot(),
            }, t('dashRefresh')),
          ),

          err === null ? null : h('div', { className: 'dir-error' }, err),

          h(
            'div',
            { className: 'dir-bento' },
            h(
              'div',
              { className: 'dir-hero' },
              h(
                'div',
                { className: 'dir-hero-body' },
                h(
                  'div',
                  { className: 'dir-ring-wrap' },
                  h(
                    'svg',
                    { className: 'dir-ring-svg', viewBox: '0 0 98 98' },
                    h('circle', { className: 'dir-ring-track', cx: 49, cy: 49, r: ringRadius }),
                    h('circle', {
                      className: 'dir-ring-val',
                      cx: 49,
                      cy: 49,
                      r: ringRadius,
                      strokeDasharray: ringCirc.toFixed(2),
                      strokeDashoffset: ringOffset.toFixed(2),
                    }),
                  ),
                  h(
                    'div',
                    { className: 'dir-ring-center' },
                    h('span', { className: 'dir-ring-pct' }, shownOrig > 0 ? `${savedPct.toFixed(1)}%` : '—'),
                    h('span', { className: 'dir-ring-cap' }, t('dashCompression')),
                  ),
                ),
                h(
                  'div',
                  { className: 'dir-legend' },
                  h('div', { className: 'dir-legend-row' }, h('span', { className: 'dir-legend-k' }, t('dashOrigPayload')), h('span', { className: 'dir-legend-v' }, shownReplaced > 0 && shownOrig === 0 ? '—' : formatBytes(shownOrig))),
                  h('div', { className: 'dir-legend-row' }, h('span', { className: 'dir-legend-k' }, t('dashRefPayload')), h('span', { className: 'dir-legend-v' }, shownReplaced > 0 && shownOrig === 0 ? '—' : formatBytes(shownRefBytes))),
                  h('div', { className: 'dir-legend-row' }, h('span', { className: 'dir-legend-k' }, t('dashNetSaved')), h('span', { className: 'dir-legend-v', 'data-brand': 'true' }, shownReplaced > 0 && shownOrig === 0 ? '—' : formatBytes(shownSaved))),
                ),
              ),
              h(
                'div',
                { className: 'dir-slim' },
                h('div', { className: 'dir-bar-track' }, h('div', { className: 'dir-bar-fill', style: { width: `${savedPct.toFixed(1)}%` } })),
              ),
            ),

            h(
              'div',
              { className: 'dir-kpis' },
              h(
                'div',
                { className: 'dir-kpi' },
                h('span', { className: 'dir-kpi-label' }, t('dashReplacedCount')),
                h('span', { className: 'dir-kpi-val' }, String(shownReplaced)),
                h('span', { className: 'dir-kpi-sub' }, t('dashRereads', { n: shownRereads })),
              ),
              h(
                'div',
                { className: 'dir-kpi' },
                h('span', { className: 'dir-kpi-label' }, t('dashCaptionCache')),
                h('span', { className: 'dir-kpi-val' }, String(totals.captionCount)),
                h('span', { className: 'dir-kpi-sub' }, running > 0 ? t('dashRunning', { n: running }) : t('dashThumbCount', { n: totals.thumbCount })),
              ),
              h(
                'div',
                { className: 'dir-kpi' },
                h('span', { className: 'dir-kpi-label' }, t('dashPresetDist')),
                h(
                  'div',
                  { className: 'dir-bar-track' },
                  h('div', { className: 'dir-bar-seg', 'data-kind': 'ui', style: { width: `${((pCounts['ui-layout'] || 0) / pTotal * 100).toFixed(1)}%` } }),
                  h('div', { className: 'dir-bar-seg', 'data-kind': 'err', style: { width: `${((pCounts['error-screenshot'] || 0) / pTotal * 100).toFixed(1)}%` } }),
                  h('div', { className: 'dir-bar-seg', 'data-kind': 'std', style: { width: `${((pCounts.standard || 0) / pTotal * 100).toFixed(1)}%` } }),
                  h('div', { className: 'dir-bar-seg', 'data-kind': 'other', style: { width: `${((pCounts.other || 0) / pTotal * 100).toFixed(1)}%` } }),
                ),
                h('span', { className: 'dir-kpi-sub' }, `UI ${pCounts['ui-layout'] || 0} · Err ${pCounts['error-screenshot'] || 0} · Std ${pCounts.standard || 0}`),
              ),
              h(
                'div',
                { className: 'dir-kpi' },
                h('span', { className: 'dir-kpi-label' }, t('dashCurrentMode')),
                h('span', { className: 'dir-kpi-val' }, modeText),
                h('span', { className: 'dir-kpi-sub' }, t('dashKeepTurns', { n: cfg.keepRecentTurns, chars: cfg.maxChars })),
              ),
            ),
          ),

          h(
            'div',
            { className: 'dir-ttft' },
            h(
              'div',
              { className: 'dir-ttft-info' },
              h('span', { className: 'dir-kpi-label' }, t('dashTtftTitle')),
              h(
                'div',
                { className: 'dir-ttft-row' },
                h(
                  'span',
                  { className: 'dir-ttft-big' },
                  hasEnoughSamples ? t(shownTtft.estimatedSavedMs < 0 ? 'dashTtftAdded' : 'dashTtftSaved', { time: formatDuration(Math.abs(shownTtft.estimatedSavedMs)) }) : t('dashTtftSampling'),
                ),
                hasEnoughSamples && shownTtft.deltaMs !== 0 ? h(
                  'span',
                  { className: 'dir-pill', 'data-tone': 'brand' },
                  t(shownTtft.deltaMs < 0 ? 'dashTtftSlower' : 'dashTtftFaster', { delta: formatDuration(Math.abs(shownTtft.deltaMs)) }),
                  shownTtft.reductionPct ? ` · ${shownTtft.reductionPct > 0 ? '↓' : '↑'} ${Math.abs(shownTtft.reductionPct)}%` : '',
                ) : null,
              ),
              h(
                'span',
                { className: 'dir-meta' },
                ttftSamples.length > 0
                  ? t('dashTtftBuckets', {
                    full: fmtOpt(shownTtft.fullAvgMs),
                    fc: shownTtft.fullCount ?? 0,
                    first: fmtOpt(shownTtft.firstReplaceAvgMs),
                    frc: shownTtft.firstReplaceCount ?? 0,
                    steady: fmtOpt(shownTtft.steadyAvgMs),
                    sc: shownTtft.steadyCount ?? 0,
                  })
                  : t('dashTtftSamplingHint'),
              ),
            ),
            ttftSamples.length > 0 ? h(
              'div',
              { className: 'dir-ttft-chart' },
              h(
                'div',
                { className: 'dir-spark' },
                ...ttftSamples.map((s, idx) => h('div', {
                  key: `${s.at}-${idx}`,
                  className: 'dir-spark-bar',
                  'data-kind': s.kind,
                  title: `${s.kind === 'full' ? t('dashTtftLegendFull') : (s.kind === 'firstReplace' ? t('dashTtftLegendFirst') : t('dashTtftLegendSteady'))}: ${formatDuration(s.ttftMs)}`,
                  style: { height: `${Math.max(10, Math.round((s.ttftMs / ttftMaxMs) * 100))}%` },
                })),
              ),
              h(
                'div',
                { className: 'dir-spark-legend' },
                h('span', { className: 'dir-spark-key' }, h('span', { className: 'dir-spark-sw', 'data-kind': 'full' }), `${t('dashTtftLegendFull')} (${shownTtft.fullCount ?? 0})`),
                h('span', { className: 'dir-spark-key' }, h('span', { className: 'dir-spark-sw', 'data-kind': 'firstReplace' }), `${t('dashTtftLegendFirst')} (${shownTtft.firstReplaceCount ?? 0})`),
                h('span', { className: 'dir-spark-key' }, h('span', { className: 'dir-spark-sw', 'data-kind': 'steady' }), `${t('dashTtftLegendSteady')} (${shownTtft.steadyCount ?? 0})`),
              ),
            ) : null,
          ),

          allItems.length > 0 ? h(
            'div',
            { className: 'dir-filter-bar' },
            h('button', { type: 'button', className: 'dir-chip', 'data-active': String(filter === 'all'), onClick: () => setFilter('all') }, `${t('dashFilterAll')} (${allItems.length})`),
            h('button', { type: 'button', className: 'dir-chip', 'data-active': String(filter === 'replaced'), onClick: () => setFilter('replaced') }, `${t('dashFilterReplaced')} (${replacedItems.length})`),
            fullItems.length > 0 ? h('button', { type: 'button', className: 'dir-chip', 'data-active': String(filter === 'full'), onClick: () => setFilter('full') }, `${t('dashFilterFull')} (${fullItems.length})`) : null,
            uiItems.length > 0 ? h('button', { type: 'button', className: 'dir-chip', 'data-active': String(filter === 'ui-layout'), onClick: () => setFilter('ui-layout') }, `${t('presetUiLayout')} (${uiItems.length})`) : null,
            errItems.length > 0 ? h('button', { type: 'button', className: 'dir-chip', 'data-active': String(filter === 'error-screenshot'), onClick: () => setFilter('error-screenshot') }, `${t('presetErrorScreenshot')} (${errItems.length})`) : null,
          ) : null,

          items.length === 0
            ? h('div', { className: 'dir-empty' }, allItems.length > 0 ? t('dashNoMatchFilter') : (scope === 'session' ? t('dashNoImagesSession') : t('dashNoImagesAll')))
            : h(
              'div',
              { className: 'dir-list' },
              ...items.map((item) => {
                const st = statusMeta(item.status, t)
                const pLabel = presetLabel(item.preset, t)
                const pTone = item.preset === 'error-screenshot' ? 'error' : (item.preset === 'ui-layout' ? 'brand' : 'business')
                const isOpen = expanded[item.attachmentId] === true
                const hasMore = item.storedText && item.storedText.length > (item.sentPreview?.length ?? 0)
                const currentView = viewMode[item.attachmentId] ?? 'sent'
                const displayText = currentView === 'stored' && hasMore ? item.storedText : (item.sentPreview || t('dashNoCaption'))
                const refBytes = (item.thumbBytes || 0) + (item.textBytes || 0)
                const itemPct = item.bytes > 0 && refBytes > 0 ? Math.max(0, Math.min(99.9, (1 - refBytes / item.bytes) * 100)) : 0
                const sizeText = item.bytes > 0
                  ? `${item.width}×${item.height} · ${formatBytes(item.bytes)}${refBytes > 0 ? ` → ${formatBytes(refBytes)}` : ''}`
                  : shortId(item.attachmentId)
                return h(
                  'div',
                  { className: 'dir-item', key: item.attachmentId },
                  h(
                    'div',
                    { className: 'dir-item-top' },
                    h('div', { className: 'dir-icon-box', 'data-tone': item.preset === 'error-screenshot' ? 'error' : (item.preset === 'ui-layout' ? 'brand' : 'neutral') }, presetIcon(item.preset)),
                    h(
                      'div',
                      { className: 'dir-item-main' },
                      h(
                        'div',
                        { className: 'dir-item-head' },
                        h('span', { className: 'dir-pill', 'data-tone': st.tone }, st.label),
                        pLabel ? h('span', { className: 'dir-pill', 'data-tone': pTone }, pLabel) : null,
                        h('span', { className: 'dir-meta' }, sizeText),
                        item.replacedCount > 0 ? h('span', { className: 'dir-meta' }, t('dashTimes', { n: item.replacedCount })) : null,
                        h('span', { className: 'dir-spacer' }),
                        h('button', {
                          type: 'button',
                          className: 'dir-btn',
                          onClick: () => toggleExpand(item.attachmentId),
                        }, isOpen ? t('dashCollapse') : t('dashExpand')),
                      ),
                      itemPct > 0 ? h(
                        'div',
                        { className: 'dir-mini-bar' },
                        h('div', { className: 'dir-mini-track' }, h('div', { className: 'dir-mini-fill', style: { width: `${itemPct.toFixed(1)}%` } })),
                        h('span', { className: 'dir-meta' }, `↓ ${itemPct.toFixed(1)}%`),
                      ) : null,
                      h('div', { className: 'dir-preview' }, item.sentPreview || t('dashNoCaption')),
                    ),
                  ),
                  isOpen ? h(
                    'div',
                    { className: 'dir-detail' },
                    h(
                      'div',
                      { className: 'dir-row' },
                      hasMore ? h(
                        'div',
                        { className: 'dir-seg' },
                        h('button', {
                          type: 'button',
                          className: 'dir-seg-btn',
                          'data-active': String(currentView === 'sent'),
                          onClick: () => setItemView(item.attachmentId, 'sent'),
                        }, t('dashViewSent')),
                        h('button', {
                          type: 'button',
                          className: 'dir-seg-btn',
                          'data-active': String(currentView === 'stored'),
                          onClick: () => setItemView(item.attachmentId, 'stored'),
                        }, t('dashViewStored')),
                      ) : null,
                      h('span', { className: 'dir-meta' }, t('dashCharsRatio', { used: displayText.length, max: currentView === 'stored' ? (cfg.maxStoredChars ?? 4000) : (cfg.maxChars ?? 400) })),
                      h('span', { className: 'dir-spacer' }),
                      h('button', {
                        type: 'button',
                        className: 'dir-btn',
                        onClick: () => copyText(item.attachmentId, displayText),
                      }, copiedId === item.attachmentId ? t('dashCopied') : t('dashCopy')),
                    ),
                    h('pre', { className: 'dir-pre' }, displayText),
                    h('div', { className: 'dir-meta' }, `${shortId(item.attachmentId)}${item.model ? ` · ${item.model}` : ''}${item.failedReason ? ` · ${item.failedReason}` : ''}`),
                  ) : null,
                )
              }),
            ),

          h(
            'div',
            { className: 'dir-foot' },
            h('span', { className: 'dir-meta' }, t('dashFootSummary', { sent: totals.sentCount, captions: totals.captionCount })),
            h('span', { className: 'dir-spacer' }),
            h('button', {
              type: 'button',
              className: 'dir-btn',
              disabled: loading,
              onClick: () => fetchSnapshot('clearCaptions'),
            }, t('clearCaptions')),
            h('button', {
              type: 'button',
              className: 'dir-btn',
              'data-danger': 'true',
              disabled: loading,
              onClick: () => fetchSnapshot('clearAll'),
            }, t('clear')),
          ),
        )
      }
    }

    /** 本插件行的 settings namespace：宿主用 bundle patch 里的行 id 命名。 */
    const SECTION_ROW_ID = 'image-reference'

    /**
     * 在宿主设置目录里认出本插件的 namespace。
     *
     * 宿主用配置行 id 作命名空间（`dsh-settings`：`ns: entry.options.id`），所以**精确匹配优先**。
     * 带前缀形态只在唯一命中时才接受：多个候选时宁可显示提示，也不把设置页绑到别人的表单上，
     * 否则后续保存会写进那份配置。
     * @returns `{ ns }` 命中、`{ conflict: true }` 有歧义、`undefined` 宿主还没发布。
     */
    function resolveNamespace(view) {
      const namespaces = Array.isArray(view?.namespaces) ? view.namespaces : []
      const names = namespaces.map((entry) => entry?.ns).filter((ns) => typeof ns === 'string')
      if (names.includes(SECTION_ROW_ID)) return { ns: SECTION_ROW_ID }
      const owned = [`${NS}#${SECTION_ROW_ID}`, `${NS}:${SECTION_ROW_ID}`, `${NS}/${SECTION_ROW_ID}`]
        .filter((candidate) => names.includes(candidate))
      if (owned.length === 1) return { ns: owned[0] }
      const suffixed = names.filter((ns) => ns.endsWith(`#${SECTION_ROW_ID}`)
        || ns.endsWith(`:${SECTION_ROW_ID}`)
        || ns.endsWith(`/${SECTION_ROW_ID}`))
      if (suffixed.length === 1) return { ns: suffixed[0] }
      if (suffixed.length > 1) return { conflict: true }
      return undefined
    }

    /** 订阅一个 namespace 的配置快照，交给既有卡片渲染。 */
    function makeSectionForm(ctx, Card) {
      return function ImageReferenceSectionForm(props) {
        const t = props.t
        const form = ctx?.configForms?.get?.(props.ns)
        const [snap, setSnap] = React.useState(() => (form ? form.getSnapshot() : null))
        React.useEffect(() => {
          if (!form) return undefined
          const publish = () => setSnap(form.getSnapshot())
          publish()
          return form.subscribe(publish)
        }, [form, props.ns])
        if (!form) return h('div', { className: 'dir-card' }, h('div', { className: 'dir-note' }, t('sectionWaiting')))
        const formProp = { state: snap, mutate: (ops, revision) => form.mutate(ops, revision) }
        return h(Card, { view: 'page', t, form: formProp })
      }
    }

    /**
     * 设置左侧导航里的「图片引用」一栏。
     *
     * `settings.section` 的 ownerProps 只有 `close`，不像 `plugins.row.config` 会注入
     * `form`；所以这里自己通过 `configForms.describe()` 找到本插件的 namespace，再用
     * `configForms.get(ns)` 取得同一份共享 form（与插件页里的卡片是同一个宿主条目）。
     */
    function makeSection(ctx, translate) {
      const Card = makeCard(ctx)
      const Form = makeSectionForm(ctx, Card)
      return function ImageReferenceSettings(props) {
        const t = typeof props.t === 'function'
          ? props.t
          : (key) => (translate === undefined ? (zh[key] ?? key) : translate(key))
        const forms = ctx?.configForms
        const mirror = forms !== undefined && typeof forms.describe === 'function' ? forms.describe() : undefined
        const [describe, setDescribe] = React.useState(() => (mirror === undefined ? null : mirror.getSnapshot()))
        React.useEffect(() => {
          if (mirror === undefined) return undefined
          const publish = () => setDescribe(mirror.getSnapshot())
          publish()
          if (typeof mirror.ensure === 'function') Promise.resolve().then(() => mirror.ensure()).catch(() => {})
          return mirror.subscribe(publish)
        }, [mirror])
        const mirrorSnapshot = describe !== null && typeof describe === 'object' ? describe : undefined
        const resolved = resolveNamespace(mirrorSnapshot?.view)
        if (resolved === undefined) return h('div', { className: 'dir-card' }, h('div', { className: 'dir-note' }, t('sectionWaiting')))
        if (resolved.conflict === true) return h('div', { className: 'dir-card' }, h('div', { className: 'dir-note' }, t('sectionAmbiguous')))
        return h(Form, { ns: resolved.ns, t })
      }
    }

    /**
     * 插件图标：左边是图片框，右边变成文字行——「图片被换成文字引用」。
     * 只用 currentColor，跟随主题；无文字、无外部资源。
     */
    function ImageReferenceIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 16
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
        },
        h('rect', { key: 'frame', x: 2.7, y: 4.1, width: 8.7, height: 11.8, rx: 2.2 }),
        h('circle', { key: 'sun', cx: 5.7, cy: 7.8, r: 1.15, fill: 'currentColor', stroke: 'none' }),
        h('path', { key: 'ridge', d: 'M4 14 L6.4 11.5 L8.2 13.2 L10 11.6' }),
        h('path', { key: 'line1', d: 'M14.5 6.5 H21.3' }),
        h('path', { key: 'line2', d: 'M14.5 11 H21.3' }),
        h('path', { key: 'line3', d: 'M14.5 15.5 H18.7' }),
      )
    }

    /**
     * 右侧侧边栏的「图片引用」页：先登记一个 tab 类型，再把该类型的正文挂到
     * `sidebar.right.pane.tab`（正文按类型的 `id` 分发），最后在引导页放一个入口。
     *
     * 没有 sidebar-right 服务时整体跳过：`ctx.inject` 的依赖缺失只会让回调不执行，
     * 不会拖住插件本体，所以其它界面照常工作。
     */
    function registerSidebarTab(ctx, translate, Dashboard) {
      if (typeof ctx.inject !== 'function') return
      ctx.inject(['sidebarRightTabs'], (scope) => {
        const registry = scope.sidebarRightTabs
        if (registry === undefined || typeof registry.register !== 'function') return
        const titleOf = () => (translate === undefined ? zh.tabLabel : translate('tabLabel'))
        const describeOf = () => (translate === undefined ? zh.tabDescription : translate('tabDescription'))
        scope.effect(() => registry.register({
          id: NS,
          kind: NS,
          title: () => titleOf(),
          guide: [{
            id: SECTION_ROW_ID,
            order: 40,
            title: () => titleOf(),
            description: () => describeOf(),
            icon: ImageReferenceIcon,
          }],
        }), 'dsh-image-reference: sidebar tab type')
        scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
          name: 'sidebar.right.pane.tab',
          key: NS,
          locale: NS,
          inject: () => ({ host: 'sidebar' }),
        }, Dashboard))
      })
    }

    const name = 'dsh-image-reference'
    // configForms 不在顶层 inject 里：它只服务设置页，声明成必需会拖住 apply()，
    // 让缺这个服务的部署连原有配置卡和会话看板都注册不上。见下方条件注入。
    const inject = ['slots', 'locale', 'remote', 'remote.llm']

    function apply(ctx) {
      injectCss()
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-image-reference: copy dictionaries')
      const Card = makeCard(ctx)
      ctx.slots.inject('plugins.row.config', () => ctx.slots.register({ name: 'plugins.row.config', key: ROW_KEY, locale: NS }, Card))
      const translate = typeof ctx.locale?.bind === 'function' ? ctx.locale.bind(NS) : undefined
      ctx.inject(['configForms'], (scope) => {
        const Settings = makeSection(scope, translate)
        scope.slots.inject('settings.section', () => scope.slots.register({
          name: 'settings.section',
          id: SECTION_ROW_ID,
          order: 32,
          locale: NS,
          label: (t) => (typeof t === 'function' ? t('sectionNav') : zh.sectionNav),
          inject: () => (translate === undefined ? {} : { t: translate }),
        }, Settings))
      })
      const Dashboard = makeDashboard(ctx)
      ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: 'image-reference',
        order: 35,
        locale: NS,
        label: (t) => (typeof t === 'function' ? t('tabLabel') : zh.tabLabel),
      }, Dashboard))
      registerSidebarTab(ctx, translate, Dashboard)
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = name
    return exports
  },
})
