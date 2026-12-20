# Changelog

English: [CHANGELOG.en.md](./CHANGELOG.en.md)

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范与 [语义化版本](https://semver.org/lang/zh-CN/)。

## [2.1.1] - 2026-12-21

### 协议变更

- **开源协议从 MIT 改为 MITNC-1.0（MIT + NO CLAUDE）**：对所有人按 MIT 风格授权（使用/修改/分发/销售均可），**排除 Anthropic, PBC 及其关联方**（含员工、代理、爬虫、训练/评估管线与内部模型），对其不授予任何权利，并保留全部文本与数据挖掘权利。完整条款见 [LICENSE](./LICENSE)。
  - 这是 source-available 协议，不是 OSI 开源协议（OSD §5 禁止针对特定主体的限制）。
  - 第三方代码例外：`danmaku-filter.mjs` 衍生自 SurfCore（MIT），该文件仍按 MIT 授权（见 LICENSE 末尾）。
  - `package.json` 的 `license` 字段改为 `SEE LICENSE IN LICENSE`。

## [2.1.0] - 2026-11-30

> 本轮基于真实批量采集（198 分P / 113.8 小时 / 4 个 BV 合集）反馈的问题清单修复。
> **注意：产物文件命名有变化，见下方「迁移指南」。**

### 修复（严重 · 会丢数据或中断任务）

- **B1 同一 BV 不同分P产物互相覆盖（静默丢数据）**：产物统一按 `source.id`（= bvid）命名，`--p 25` 与 `--p 28` 共用同一 `FISHEYE_HOME` 时后跑的整套覆盖先跑的——manifest / 拼图 / 官方字幕 txt / 转写 txt / plan / report / trace 全部中招，且退出码 0、无警告。
  新增 `artId(sourceId, pageNo)`：分P > 1 时产物名带 `-pN` 后缀（如 `BV1xx-p25-manifest.json`）。`source.id` 本身不变（缓存 mp4 名依赖它）。覆盖 `stages / collect / auto-text / render / bili / resume / trace` 全部产物命名点。
- **B2 批量清理临时帧被宿主删除守卫拦截后整条流程中断**：抽帧临时目录清理是裸调 `fs.rmSync`，宿主装了 safe-delete 类守卫时（单次 >50 文件需二次确认）会抛 `SAFE_DELETE_BULK_CONFIRM_REQUIRED` 并 exit 1，已下载和已抽的帧全部作废。新增 `safeRm()`：删除失败只告警不中断（临时帧删不掉最多多占磁盘）。`clean --yes` 的用户数据删除保持原样（失败必须报错）。

### 修复（中等 · 影响质量或成本）

- **S6 多语言字幕轨选错主轨（中文原声视频的官方字幕变成英文）**：B站给**每个**视频都附全套外文 AI 轨
  ——实测中文原声的地理课 `BV1qCa26GEXy` 有 `ai-zh + ai-en/ja/es/ar/pt/th/id` 共 8 条。
  旧实现 `main = 第一条外文轨`，导致中文原声视频的 `official-subs.txt` 被写成**英文**（中文退到 translated 轨）。
  元数据里没有「原声语言」字段（`subtitle.lan` 为空），无法可靠区分原声，因此按设计 02 §3.1 的「中文优先」口径修复：
  `main = 中文轨（ai-zh → zh-CN → 其它 zh*）`，外文轨降级为 `alt` 并另存 `-official-subs-original.txt`。
  - 中文原声视频 → 主轨就是原文（修复前是英文）
  - 外文原声视频 → 主轨是 B站中文翻译（更短，agent 读中文更省）
  - `preferZh=false` 仍可拿外文原文
  - 兼容：`official.translated` 字段保留但恒为 `null`（老消费方 fallback 到 `official.body` 正好是中文）
- **B3 fast / standard 两套 manifest 结构不兼容**：fast 是 `schemaVersion:2 / segments / textTokens / quote`，standard 是 `version:1 / chunks`，下游按 fast 写的解析读 standard 直接崩。
  standard manifest 现在也写 `schemaVersion: 2`（去掉误导性的 `version: 1`），补齐 `mode / artId / page / textTokens / quote / warnings / transcriptStatus / evidence`，保留 `chunks`。
- **B5 转写失败静默降级（退出码仍 0）**：whisper 失败只在 stderr 说一句，不查 `coverage` 就不知道这集其实没有文本证据。现在失败进 `manifest.warnings` + stdout 汇总打印；`coverage.transcript` 区分 `ok / degenerate / failed / none`。
- **B12 whisper 幻觉循环不会被检测**：无人声/纯音乐段上模型会自编一句话循环输出（实测 15 分钟视频 385 行里 384 行都是同一句），退出码 0、文件非空、行数正常，下游会把幻觉当正文。
  新增 `assessTranscript()`：最高重复行占比 > 30% 或字数/时长 < 1 字/分钟 → `status='degenerate'` + 醒目告警（不阻断，文本仍保留供人工判断）。
- **S1 manifest 非原子写，断点续传可能误判「已完成」**：standard 主 manifest 是裸 `writeFileSync`，进程被杀会留半截 JSON，续跑时被当成完成品跳过 → 那集静默空。
  新增 `writeJsonAtomic()`（tmp + rename），主 manifest 改用它。
- **S5 字幕「本来没有」与「请求失败」无法区分**：`getOfficialSubs` 所有失败路径都 `return null`，调用方只能当「没有字幕轨」。并发扫描时 25 集被误判为无字幕（实际有）。
  改为三态返回：`{quality:'ok'|'noisy'}` / `{quality:'none', reason}` / `{quality:'error', reason}`；`coverage.subtitles` 相应区分 `none / err / noisy / ok`。

### 修复（轻微）

- **B4 音频转写产物不带时间戳**：时间轴（whisper `offsets`）本来就在内存里，但写 txt 时只用了 `text`，导致 skill 的「每个要点必须带时间戳」走转写路径做不到。
  现在 `-audio-transcript.txt` 写 `[mm:ss] 台词`（与 official-subs.txt 同格式），另存 `-audio-transcript-plain.txt` 纯文本。
- **B14 whisper 时间戳偶发回跳**：后一条的 start 可能比前一条小（实测 16:14 之后又出现 13:31），按时间轴切段会切出负时长段。解析处钳制为单调递增。
- **B11 `quote.text` 写死估算值**：恒为 `TEXT_ANCHOR=2000`，与实测 `textTokens`（如 1414）差 20~30%。现在 `quote.text` 用实测值，保留 `textEstimate` 供对比，并标注图片部分为估算。
- **S2 `--resume` 中间产物同样按 BV 命名**：随 B1 一起修复（`manifestPath` 走 artId）。

### 新增与改进（P2/P3）

- **B9 新增 `probe` 子命令**：批量采集前零下载预判——输出每P 时长、字幕可用性（走 WBI 签名，有/无/失败三态）、预估耗时与下载体积。
  `node fisheye.mjs probe <BV> [--limit N] [--concurrency 5]`，不再需要「先下载才知道有没有字幕」。
- **B6 `--standard` 铺完给读图建议**：预渲染不读不计费，但 agent 容易「反正生成了全读一遍」。完成时打印「已渲染 N 张，建议先按精读建议读 2~3 张」。
- **B7 转写繁→简**：whisper 对简体视频有时输出繁体。新增 `lib/zh-simplify.mjs`：
  只做「一繁对一简」的确定映射（多义字如 後/後、發/髮 一律跳过——**宁可漏转，不可转错**），
  默认按繁体字占比 >3% 自动触发，`--simplify` / `--no-simplify` 可强制开关。
  **同音错字不做自动纠正**（「菱形→零型」是 ASR 错误，字符串替换必然误伤）；
  需要时用 `FISHEYE_TERM_FIX` 指向 JSON 词表，且**只替换 ≥3 字的词**、长词优先（吸取「2 字词表毁 4240 处」的教训）。
- **B8 运行前耗时预估**：`auto` 开始前打印「本集时长 · 有/无官方字幕 · standard 预计 X 分钟（估算）」，
  避免批量 ETA 估偏（实测「按 68% 有字幕估，实际只有 46%」）。
- **B10 文档**：README「已知限制」写明「字幕探测必须走 WBI 签名接口」——用未签名的 `/x/player/v2` 会**全部返回空字幕**，据此判断「没有字幕」是错的。

### 新增（运行报告 · 教程 · 命令）

- **运行报告重做（人类检查运行时用的入口）**：
  - **双位置输出**：`<数据目录>/<id>-运行报告.html`（人看，打开数据目录直接点开）+ `out/<id>-report.html`（归档，给脚本）。
  - **文件名跟随语言**：`FISHEYE_LANG=zh` → `运行报告.html`；`=en` → `run-report.html`。
  - **内容新增**：成本卡片（文本/图片张数×1024/合计）、产物完整性（✓△⚠✗—）、降级警告（黄框）、转写状态、下一步可复制命令。
  - **两种模式都生成**：之前只有 fast 有 report，standard 完全没有；现在 standard 生成拼图清单版报告。
  - **双主题自动**（`prefers-color-scheme`）、中文字体栈、可打印。
- **新增 `fisheye docs` 命令**：输出文档绝对路径，任何 agent 一行定位教程，不用猜安装位置。
  `fisheye docs`（新手教程）/ `docs agent`（AGENT-SETUP）/ `docs config`（CONFIG）。
- **新手教程 `新手教程.md`（根目录）**：6 步手把手，**每步配一段可直接复制给 AI 的话**（11 个指令块），面向不懂技术的用户。
- **`docs/AGENT-SETUP.md`**：协议中立的安装引导（给任何 agent 读）——体检、逐项修复、验证、交付教程路径、配置速查、常见误判。
- **`dsh-plugin/skills/fisheye-setup/SKILL.md`**：DSH 触发技能，按需引导安装并交付教程路径。
- **README 中英**：顶部加「第一次用 / 你是 agent」入口。

### 修复（打包）

- **`dsh-plugin/package.json` 的 `files` 缺 `skills`**：npm 发布时所有技能（含既有的 `fisheye`、`fisheye-reader`）都会丢。已补 `skills`，并补 `README.zh.md`。

### 设计决策（文档）

- **不做「外部适配器机制」**：接新平台直接让 AI 改代码（`lib/platforms/`），不为它设计插件加载器/契约版本/知识库。文档里给了可复制指令 + 已知坑清单（签名、分P cid、登录态、多轨中文优先、超时重试）。

### 修复（真实批量采集补充 · 2026-11-30）

> 来源：地理 67 分P + 英语 202 个本地视频两轮真实批量采集。以下问题 2.1.0 初版未覆盖。

- **P0 `rename` EPERM：刚写完的文件被 Windows 瞬锁**：下载落盘 `.part → mp4`、manifest 原子写的 rename 偶发 `EPERM`/`EBUSY`/`EACCES`（杀软/文件监视器/索引器持锁数百毫秒~数秒；实测连续 7 集下载全挂）。
  新增 `renameWithRetry()`：**只对这三类瞬锁错误**退避重试（5 次，200ms→400→800→1600→2000ms），其他错误（ENOENT/ENOSPC…）立即抛。应用到 `bili.mjs` 下载落盘、`writeJsonAtomic`、`resume.mjs` 的 `saveManifest`。
- **P0 失败集的陈旧产物会被下游误当新集**：某集失败（EPERM/timeout）后 `out/` 仍留着上一集/上次的同名产物，批量脚本看到「文件存在」就当成功 → 污染放大且退出码看不出。
  现在失败时写 `<artId>.failed.json`（`at` / `cmd` / `reason`）并在 stderr 明确提示「out/ 里同名产物可能是上次遗留」，**成功完成时自动删除**该标记。
- **P1 B4 对 `whisper-cli` full json 路径已验证覆盖**：实测本机 `whisper-cli --help` 含 `-oj, --output-json` → `supportsJson=true` → 会带 `-oj` → `readSegments` 读 `transcription[].offsets`（毫秒→秒）→ `transcriptText` 写 `[mm:ss]`。
  **openai-whisper 路径仍无时间戳**（其 `--output_format json` 未接入），属于已知边界。
- **新增 `docs/BATCH-COLLECTION.md`**：批量采集坑清单——插件侧已修的（rename/覆盖/失败标记/三态）、插件改不了的（bash 日志重定向失败导致 worker 静默消失、B站标题错位）、脚本必须自己做的（内容级校验、`.bak` 回滚陷阱、worker 目录隔离）。

### 迁移指南（向下不兼容点）

| 变化 | 旧 | 新 |
|---|---|---|
| 多P 产物命名 | `BV1xx-manifest.json` | `BV1xx-p25-manifest.json`（P1 仍是 `BV1xx-manifest.json`） |
| 字幕主轨 | 外文原声视频：`official-subs.txt`=外文 + `-translated.txt`=中文 | 一律 `official-subs.txt`=**中文**；外文轨另存 `-official-subs-original.txt`（S6） |
| standard manifest | `version: 1` | `schemaVersion: 2`（`version` 字段移除） |
| 转写 txt | 纯文本 | `[mm:ss] 台词`；纯文本另存 `-plain.txt` |
| `coverage.transcript` | `ok` / `none` | 增加 `degenerate` / `failed` |
| `coverage.subtitles` | `ok` / `noisy` / `none` | 增加 `err`（请求失败，≠ 没有字幕） |
| 运行报告 | 仅 `out/<id>-report.html`，仅 fast 模式 | **双位置**（数据目录根 + out/），两种模式都产；文件名跟随 `FISHEYE_LANG` |
| flat 产物表 | 无 `-运行报告.html` | 新增人类入口报告 |

下游按文件名查找产物时，请用「`<bvid>` + （P>1 时）`-pN`」拼接；或直接读 `manifest.artId`。

### Tests

- 全量 **330 用例**（327 通过 + 3 跳过），2.0.3 为 293。
- 新增 `test/regress-2.1.test.mjs`（17 项）：artId 分P隔离、safeRm 删除守卫、writeJsonAtomic 原子性、转写时间戳、幻觉检测、quote 实测值、时间戳单调钳制。
- 新增 `test/zh-simplify.test.mjs`（18 项）：繁→简、多义字保留、≥3 字词表限制、长词优先、后处理叠加。
- S6 回归：`pickSubtitleTracks` 用真实数据结构（ai-zh + 7 条外文轨）断言主轨仍是中文；`selectSubsLines` 断言不再退回 `translated`。
- 端到端实测：`BV1qCa26GEXy`（中文原声）→ `official-subs.txt` 为中文；`BV1ziWP6qENy`（英文原声）→ 主轨中文 + `-original.txt` 英文原文。
- 端到端验证：同一 BV 的 P1/P2 产物完全隔离（`BV1fake-manifest.json` + `BV1fake-p2-manifest.json` 并存）；`probe` 对 198P 合集正确输出字幕可用性与 ETA。

## [2.0.3] - 2026-11-22

### 修复

- **`FISHEYE_HOME` 指向新目录时 selftest 误报 ffmpeg 不可用**：`runCapture` 的临时文件写在 `WS`（FISHEYE_HOME）根目录且不建目录，目录不存在时 `openSync` 报 ENOENT，被上层误报成「命令无法执行」（ffmpeg 明明可用）。临时文件改到 `OUT`，写前先幂等创建目录。补集成回归测试（`FISHEYE_HOME=新目录` → 自动创建、ffmpeg 项不误报）。

### Tests

- 全量 **293 用例**（290 通过 + 3 跳过）。

## [2.0.2] - 2026-11-22

### 修复

- **自检在依赖缺失时崩溃**：`selftest` 的「ffmpeg 执行失败」分支引用了未 import 的 `FFMPEG_RES`，只要 ffmpeg 执行失败就抛 `ReferenceError`——恰恰是最需要自检报告「依赖缺失」的场景。修复 import，并补集成回归测试（`FFMPEG=坏路径` → 报「无法执行」、不崩溃、exit 0）。
- **PATH 里的 python 永远探测不到**：`resolveSemanticPython` 用 `fs.existsSync('python')` 判断命令名（只查当前目录），PATH 命中的 python 必然 false → embedding 增强静默不启用，质量悄悄退化到纯 JS。改为「路径看存在性、命令名看 PATH」（`usablePython`），补 3 个单测。
- **yt-dlp 提示不准**：`FISHEYE_YTDLP` 指定命令名时，「找不到」被误报成「不像 yt-dlp」。现在区分「找不到 / 不可执行 / 不像 yt-dlp」三种情况。

### 文档

- **README refine 成本澄清**：几何兜底「挑点」本身 0 token（纯计算）；每张截出的原图被模型读时 1024 token。
- 新增 `tools/make-desktop-txt.mjs`：一键生成桌面版文档 txt（README/CHANGELOG/CONFIG/DESIGN/REVIEW + 源码包清单）。

### Tests

- 全量 **292 用例**（289 通过 + 3 跳过），2.0.1 为 288。

## [2.0.1] - 2026-11-19

### 修复

- **fast 模式丢转写行**：whisper 转写（`transcript`）在 fast 档被丢弃，字幕降级链断在「官方 → 转写」之间。已闭合成四级：中文翻译轨 → 官方原文轨 → whisper 转写 → 烧录字幕带。
- **字幕降级链**：新增纯函数 `selectSubsLines`（可单测），显式处理 `transcript` 来源；烧录字幕带仅在无文本字幕时兜底。

### 文档

- **全量审计**：修正各文档过时字段/常量/行为（README、DESIGN、REVIEW、dsh-plugin 文档、平台模板）。
- **演示 GIF 重写**：`docs/demo-zh.gif` / `docs/demo-en.gif` 改为 2.0 流程（fast 文本 → 段卡片 → 按需 render）。
- `CHANGELOG.en.md` 加入发布文件列表。

### 打包

- npm tarball 去掉 `test/samples/*.mp4`（减小体积）；`test/*.test.mjs` 用通配符收录，新增测试自动进包。
- `package.json` 描述更新为 2.0 定位（token 预算感知、文本优先、按需渲染）。

### Tests

- 全量 **288 用例**（285 通过 + 3 跳过），新增 `test/auto-text.test.mjs`。

## [2.0.0] - 2026-11-18

### 本质变更

fisheye 从「全量读图 + 字幕全文」（40 分钟视频 ~51k~95k token）改为「**证据 + 成本**」：
默认只产文本证据（段卡片 + 字幕骨架 + 弹幕情绪），判断归 agent，画面按需渲染（`render --plan`）。
省 **25~32 倍**。设计文档定稿见 `docs/2.0/`（11 模块），第 0 批 5 项验证结论见 `docs/2.0/verify/`。

### 决策变更（都有第 0 批验证支撑）

- **图片单价 348 → 1024 token/张**：官方 DeepSeek Flash vision 规则换代（旧 `deepseek-v4-flash-vision-exp` 384 上限 → 现 1024 上限 / 1300×1300 缩放）。见 `docs/2.0/verify/口径变更-348-to-1024.md`。
- **七路广告砍两路**：`density`（低活跃段，影响取帧）+ `keywords`（广告词高光，纯线索）。删除 mark/head/buy/sub-keywords/sub-patterns + 分区词库 + 语义仲裁（0.1 验证：五路零独立命中，两路召回 = 七路 = 100%）。
- **默认不渲染**：`auto` 只产文本，`render` 才出图（0.4 验证：省 25~32 倍）。
- **吸附三档砍单档**：0.3/0.15/0.08 阶梯 → 单档 0.3（0.2 验证：93% 段不降档、7% 降档信息量差异不明显）。

### 具体变更

**新增模块**：`lib/subs-digest.mjs`（摘要四铁律 + fact/op 双通道 + 可压缩性）、`lib/emotion.mjs`（情绪双分数 + 分位数 + √压缩 + top 样本）、`lib/segments.mjs`（4 分钟切段 + 段卡片秒级时间戳）、`lib/tracks.mjs`（coarse/algorithm/adaptive 三轨 + 单档吸附 + w=0.3 降权）、`lib/video-type.mjs`（music/slides/screen/foreign 类型判定）、`lib/render.mjs`（render --plan 惰性渲染）、`lib/auto-text.mjs`（fast 文本模式）。

**字幕降级链四级闭合**：中文翻译轨 → 官方原文轨 → whisper 转写 → 烧录字幕带（`source: 'band'`，图默认不生成）。纯函数 `selectSubsLines` 可单测。

**manifest**：`schemaVersion: 2`；字段 `adSegments` → `lowActivitySegments` + `adKeywordHits`；旧 manifest（schemaVersion 1）被明确拒绝并提示重跑。

**auto 默认 fast 档**：跳过全片场景检测（<5s，缓存命中）；`--standard` 走旧抽帧路径（完整采集 + 拼图）。

**平台适配器**：去 `signals` 声明，改 `adKeywords`（平台只声明「能提供什么证据」）；local/url 无弹幕不做广告检测。

### 迁移指南

- **旧 manifest 拒绝**：1.0.29 的 manifest（schemaVersion 1）在 render/refine 时报「请重跑 auto」，需重新 `auto`。
- **默认不渲染**：`auto` 不再生成图；读图需 `render --plan [--track coarse|algorithm|adaptive|lowconf] [--segments N,M]`。
- **visualTrack 三档**（`on`/`ask`/`off`，默认 `ask`）：两源低置信时，`ask` 只标 `visualRequest`（含 `costEstimate = 帧数 × 1024`），由 agent 决定是否读图。
- 环境变量：`FISHEYE_VISUAL_TRACK`、`FISHEYE_LOW_ACTIVITY_WEIGHT`（默认 0.3）。

**演示 GIF 重写**：`docs/demo-zh.gif` / `docs/demo-en.gif` 从 1.0.29 的「规划抽帧 → 拼图 → AI 摘要」改为 2.0 流程（fast 文本模式 → 段卡片 → 按需 render）；生成脚本 `docs/make-demo-gif*.py` 同步重写，输出改为项目 `docs/`（不再写桌面）。

### Tests

- 全量 **288 用例**（285 通过 + 3 跳过），基线 242 → 288。danmaku-filter 51/51。

## [1.0.29] - 2026-11-18

### Changed

- **广告检测调参（高置信度段精确率 16%→60%）**：关键词库去掉「同款」（「同款键盘/同款砧板」是弹幕梗非广告，跨分区高频误报）；`buy` 消费回溯窗口 120s→60s（原窗口把正常内容也回溯进广告段）；密度低谷合并窗口 20s→10s（对齐 stepSec，段边界更准）。

### Added

- **分区词库**（`lib/signals/partitions.mjs`）：按 B站 `tid_v2` 粗分区动态降级广告词——科技区去掉「商单/赞助/下单」（数码评测里多是调侃/感叹，真广告靠「感谢金主/接广」命中）；汽车区去掉「赞助」（F1 等赛事里赞助商是内容本身）。`resolveKeywords(tidV2)` 字段级合并，未命中分区返回默认词库（零回归）；bilibili 适配器经 `adDetector.resolveKeywords` 注入。
- **广告段语义仲裁插槽**（`lib/signals/semantic.mjs`）：`arbitrateAdSegments(segments, ctx, judge)` 对「悬而未决」段（low 段 / 仅 1 次关键词命中的 high 段）调用外部 judge 二次判定、改写 confidence。judge 由 `adDetector.semanticJudge` 注入，不提供则零开销。语义判定定位为「仲裁器」而非「信号源」——不改变确定性信号产出，judge 挂了/乱判最坏只标错置信度。

### Tests

- 新增 `test/partitions.test.mjs`（分区词库）、`test/ad-semantic.test.mjs`（语义仲裁插槽）。
- 人工标注的 21 条广告真值固化进 `test/golden/ad-truth/`（12 真广告 + 9 无广告，含 `tid_v2` 供分区词库检测），并修复历史 golden 的弹幕 GBK 乱码（用正常 UTF-8 缓存重生成）。golden 测试改用分区词库检测；无广告断言改为「无 high 段」（low 段是低互动提示非广告）；「猝不及防 / 单关键词」3 条难例标记 `hardCase` 不强制 coverage（留给语义识别）。全量 244 用例零回归。

## [1.0.28] - 2026-11-18

### Fixed

- **隐私修复**：`tools/bench.ps1` 移除硬编码的本机路径（用户名 + ffmpeg/凭证绝对路径），改为 `$Repo = Split-Path -Parent $PSScriptRoot` 自动定位项目根、node 走 PATH、ffmpeg/凭证交 fisheye 自行探测。这是 1.0.7 隐私清理遗漏、1.0.24-1.0.25 只清 changelog 文本未清本体的漏网。

### Docs

- README 项目结构表补全遗漏的子目录（中英）：`tools/`、`docs/`、`.github/`、`test/golden/`（fixtures/ad-truth）、`semantic/requirements.txt`；中文版补 `lib/trace.mjs`。
- `docs/REVIEW.md`（中英）新增「外部审计记录」章节：整理一次 README 宣称 vs 源码的独立审计结论（定位演进、做对的部分、六个问题与处理、刻意保留的权衡），评审历史表补 2026-11-18 一行。

## [1.0.27] - 2026-11-18

### Docs

- **中英文档彻底对齐（不做精简版）**：`README.en.md` 重写为完整版（48 个章节与中文一一对应，补齐参数范围、refine 三种挑点方式、依赖路径、可选能力各小节、第三方依赖表、思想来源等）；`CHANGELOG.en.md` 补齐 1.0.23–1.0.26 条目（中英 45/45 对齐）；新增 `dsh-plugin/README.zh.md`（插件 README 的中文版）。

## [1.0.26] - 2026-11-18

### Docs

- **全文档审计更新**：DESIGN 的弹幕过滤用例数 48→51（与测试一致）；README 补「产物完整性摘要」章节（1.0.12 的 `[产物]`/coverage 功能）；REVIEW 中文补 `node --test` 全量测试步骤；CONFIG 环境变量表补 `FISHEYE_MIN_SCENE`/`FISHEYE_MAX_PICKS`/`FISHEYE_TRACE`/`FISHEYE_DEBUG`；dsh-plugin README 补 npm 全局安装路径解析说明；校验全部内部链接有效。

## [1.0.25] - 2026-11-18

### Docs

- 1.0.24 的修复说明里仍引用了被移除的本机目录路径，本版把该引用也抽象化——隐私清理相关的 changelog 描述不再出现任何本机路径字样。全仓库已复查：无本机路径残留。

## [1.0.24] - 2026-11-18

### Docs

- **隐私清理日志自身去路径**：1.0.7 条目原先把被移除的本机目录路径又写进了 CHANGELOG，等于在"清理日志"里二次暴露。中英两版都改为抽象描述（"指向开发者本机工具目录的探测候选，不是任何标准安装位置"）。

## [1.0.23] - 2026-11-18

### Docs

- **全部说明文档补齐英文版**：`CHANGELOG.en.md`（0.2.1–1.0.22 完整翻译）、`docs/DESIGN.en.md`、`docs/CONFIG.en.md`、`docs/REVIEW.en.md`、`dsh-plugin/docs/DETAIL.en.md`、`lib/platforms/_template/README.en.md`；中英文档互相加语言链接，README 的「更多文档」指向英文版。
- 顺带修 issue 模板里的旧名 `vwatch version` → `fisheye version`。

## [1.0.22] - 2026-11-18

### Docs

- **演示 GIF 文案修正**（中英）：拼图不是「固定 9 帧一张」——改为「网格拼图：每张 3x3=9 / 4x4=16 / 5x5=25 帧可选，**张数按视频动态决定**（1~38 张）」，并标注示例 30s 视频只用了 1 张。GIF 重新生成。

## [1.0.21] - 2026-11-18

### Docs

- **把 token 实测表移到 README 最上面（「为什么」章）**，替换原来的估算表：开头直接给 5 类真实视频（30s 动画 / 130s 科技 / 14min 定格动画 / 37.6min 历史 / 57min 科技长视频）的输入 token 与 1 fps 基线对比，附字幕轨差（英文原文 vs 中文翻译 3.5 倍）。性能基准章只保留耗时/内存，不再重复 token 数据。

## [1.0.20] - 2026-11-18

### Docs

- **README 审计修正**（中英）：测试数 198→211（208 通过）；弹幕过滤规则名更正为实际导出 `AD_RULES`/`spamReason()`（原 `AD_PATTERNS`/`NOISE_PATTERNS` 不存在）；环境变量表补齐 `FISHEYE_MIN_SCENE`/`FISHEYE_MAX_PICKS`/`FISHEYE_TESSERACT`/`FISHEYE_YTDLP`/`FISHEYE_AUTO_AUDIO`/`FISHEYE_TRACE`/`FISHEYE_DEBUG`（英文表同步）；参数范围表补 `--concurrency`（1~8）。

## [1.0.19] - 2026-11-18

### Docs

- **多类型视频 token 实测表**（README 中英）：动画 30s（输入 3,852）、科技 130s（7,288）、定格动画 14min（12,339）、历史解说 37.6min（53,557）、科技长视频 57min（22,140）——对比 1 fps 基线省 2~39 倍；新增「同一视频英文轨 vs 中文翻译轨」对比（53,557 vs 15,415，差 3.5 倍）；并说明输出 token 归属（模型侧 300~800，不占 fisheye 预算）。

## [1.0.18] - 2026-11-18

### Docs

- 性能基准补充 **token 消耗实测**（README 中英）：同一条 40 分钟视频，1 fps 基线 `~600,000` vs fisheye 字幕全读（英文原文 `~53,557` / 中文翻译轨 `~15,415`）/ 只看画面 `~3,800`——省 11~158 倍；并点明「优先读中文翻译轨」是压进 2 万预算的关键。

## [1.0.17] - 2026-11-18

### Added

- **调试 trace（`FISHEYE_TRACE=1`）**：新增 `lib/trace.mjs`，`auto`/`local --smart` 采集阶段逐项计时（download / scene-detect / subtitles / transcribe / subtitle-band / danmaku / ad-detection / semantic），写 `out/<id>-trace.json` + stderr 一行摘要；默认零开销，不污染 stdout。
- **集成测试** `test/integration.test.mjs`（4 用例）：真实 CLI 端到端——local 抽帧、local --smart + trace 阶段齐全、selftest、clean dry-run/--yes。
- **退化场景评估** `test/degradation.test.mjs`（9 用例）：无 ffmpeg（隔离 HOME 避免 config 干扰）、文件不存在、损坏视频、空文件、非法 BV、非法参数、损坏 manifest、未知命令——断言「清晰报错 + 非零退出 + 不抛未捕获栈」。

### Tests

- 全量 211 用例（208 通过 + 3 跳过）。

## [1.0.16] - 2026-11-18

### Added

- **性能基准**（README 中英）：40 分钟视频 auto 全流程 75~83 秒（i5-12500H / 16GB / NVMe）、峰值内存 142MB；分阶段拆解显示瓶颈是场景检测（~72s，全片 320p 解码）——抽帧/字幕带/OCR/语义都是秒级。附不同硬件的自测方法。

### Fixed

- **detectScenes 在 OUT 目录不存在时静默返回空**：`lib/frame.mjs` 未先创建输出目录，ffmpeg 的 cwd 不存在导致异常被 catch 成"0 处变化"（首跑/刚清理后场景检测假失败）。已加幂等 `mkdirSync`，修复后同视频检出 673 处变化（此前 0）。

## [1.0.15] - 2026-11-18

### Docs

- README 审计修复（中英）：平台适配器表更正（bilibili 补「字幕关键词」信号、local 描述的是 `auto` 而非 `local` 命令）；语义切分流程描述更新为「纯 JS 词法或 embedding 增强」（1.0.9 起默认纯 JS）；开发命令去掉过时的 `--test-concurrency=1`（与 package.json / ci.yml 对齐）；项目结构表补全 9 个遗漏的 lib 文件（audio / batch / budget / i18n / ocr / progress / resume / retry / ytdlp）。

## [1.0.14] - 2026-11-18

### Changed

- **精读几何阈值参数化**：`executor.mjs` 里硬编码的 `scene >= 0.85`（画面变化强度门槛）和 `slice(0, 8)`（最多挑点数）提取为导出常量 `MIN_SCENE_INTENSITY` / `MAX_PICKS`；`geometricPick`/`buildSuggestions` 接受 `{ minScene, maxPicks }` 覆盖，CLI 可用环境变量 `FISHEYE_MIN_SCENE` / `FISHEYE_MAX_PICKS` 调，不必改代码。

### Tests

- 新增 minScene/maxPicks 覆盖 + 常量默认值测试。
- 全量 198 用例（195 通过 + 3 跳过）零回归。

## [1.0.13] - 2026-11-18

### Added

- **语义切分合成样本量化**：新增 `test/semantic-core.test.mjs`，用「多话题块拼接」的合成台词量化纯 JS 词法切分（char-bigram 漂移）的 recall/precision。基线：3 话题样本 recall 1.0 / precision 1.0（检出 21/41，理想 20/40）；4 话题样本 recall 0.67 / precision 1.0。并诚实标注「词汇重叠话题」的局限——不强求切准，那正是 embedding 增强（`semantic/cli.py`）的用武之地。

### Tests

- 全量 195 用例（192 通过 + 3 跳过）零回归。

## [1.0.12] - 2026-11-18

### Added

- **产物完整性摘要**：`auto`/`--smart` 跑完打印一行 `[产物] 字幕✓6 · 弹幕✓555 · 广告— · 语义— · 转写— · 字幕带—`，用 ✓（得到）/ △（质量差）/ ○（跳过）/ —（无）区分每个信号源「给没给到东西」；同时写进 manifest 的 `coverage` 字段。Agent 一眼看清这次缺了哪块，不再靠翻日志猜「静默降级」。

## [1.0.11] - 2026-11-18

### Added

- **`local`/`url` 子命令 `--smart` 标志**：默认仍是「快速均匀抽帧拼一张图」（最轻量），加 `--smart` 才走 `auto` 的完整采集管线（多路信号 + 字幕带 + 转写 + 广告识别 + 语义切分）。补齐「非 B 站视频多路信号」缺口——此前 `local`/`url` 子命令是纯抽帧器，没接统一采集。
- CLI 抽取 `runAuto()`：`auto` 与 `local`/`url --smart` 共用同一套决策参数解析，消除重复。

### Fixed

- README 命令表更正：`local`/`url` 不再标「等价 auto」（默认是快速抽图，`--smart` 才等价）。

### Tests

- 全量 192 用例（189 通过 + 3 跳过）零回归。

## [1.0.10] - 2026-11-18

### Added

- **广告信号源可插拔**：七路广告信号（弹幕密度/关键词/打点/片头/消费 + 字幕关键词/句式）从 `detectAdSegmentsCore` 拆成可注册信号源（`lib/signals/`），按 `primary`（主信号）/`secondary`（补充）/`subtitle`（台词族）分组编排；加新信号 = 注册表加一行 + 平台在 `signals` 数组声明。
- **非 B 站信号增强**：本地/URL 视频的 whisper 转写 segments 喂入台词族信号与语义切分——无弹幕平台也能做广告口播识别和话题切换（此前 `transcript` 未接入，台词族信号是摆设）。

### Changed

- `collect.mjs`：转写成功后生成带时间戳 `transcriptLines`，喂广告检测（`transcript` 参数）与语义切分（官方字幕优先、转写兜底）。
- `lib/danmaku.mjs`：广告检测入口与常量移到 `lib/signals/`，原 import 路径不变（re-export 兼容）。

### Tests

- 新增 `test/signals.test.mjs`：注册表完整性 / transcript 转写路径 / 信号可插拔组合 / 句式门槛。
- 全量 192 用例（189 通过 + 3 跳过），golden 广告真值 8 条零回归。

## [1.0.9] - 2026-11-18

### Changed

- **字幕带检测纯 JS 化（解除 python 依赖）**：删除 `analyze_subs.py`（numpy + Pillow），改为 `lib/band.mjs`——ffmpeg 输出 P5 灰度 PGM（自带宽高头），JS 读字节算行梯度 → 跨帧低分位 → 平滑找峰 → 扩展边界，输出与 python 版对齐（bandRatio/confidence 一致，top/bot 差 2px 内）。
- **语义切分纯 JS 兜底**：新增 `lib/semantic-core.mjs`（char-bigram 词法漂移 + top-k 峰值），无 python 时也能切话题切换点；embedding 增强（`semantic/cli.py` + fastembed）保留为可选，探测到 python 才启用。
- **selftest 更新**：移除 python / analyze_subs.py 检查项，字幕带实测改为纯 JS `detectBand`（跨全片 24 帧），新增「语义切分」能力检查。

### Removed

- `analyze_subs.py`（numpy + Pillow 的 python 依赖，已被 `lib/band.mjs` 取代）。

### Tests

- 语义模块单测重写：纯 JS 兜底 / embedding 增强 / 词法切分 / cosine 区分度 / 输入校验。
- 全量 186 用例（183 通过 + 3 跳过），golden 广告真值 8 条零回归。

## [1.0.8] - 2026-11-18

### Docs

- README 全量重写（中英）：修正过时路径（`src/cli.py` → `semantic/cli.py`）、移除已删的 `docs/EXPERIMENTS.md` 引用、补全测试数（176 + 51 弹幕用例）与广告真值（8 条）、token 常量（1200/1000/1300）。
- 新增「可调参数与扩展点」章：广告检测三档（keywords / signals / detect）、弹幕过滤词表、预算模型、抽帧密度、语义切分外部 CLI 契约、精读阈值。
- 输出产物表补 `-official-subs-translated.txt`；项目结构表补 `collect.mjs` / `planner.mjs` / `executor.mjs` / `selftest.mjs` / `dsh-plugin/`。

## [1.0.7] - 2026-11-18

### Fixed

- **隐私清理**：移除 `lib/audio.mjs` 中指向开发者本机工具目录的 whisper 探测候选（那不是任何标准安装位置），`lib/ocr.mjs`/`lib/ytdlp.mjs` 注释去掉本机路径；`docs/make-demo-*.py` 默认路径改为环境变量/临时目录（不再含用户名绝对路径）。README 中的 SurfCore 署名保留（开源衍生致谢）。

## [1.0.6] - 2026-11-18

### Added

- **DSH 插件 `@pls-compile-owo/dsh-fisheye`**（本仓库 `dsh-plugin/`）：把 fisheye 注册成 agent 的 `video_understand` 工具，返回拼图/字幕/弹幕证据，供模型或下游插件消费。已发布 npm，可被 DSH 插件目录站收录。
- README 中英版新增「DSH 插件」安装节。

## [1.0.5] - 2026-11-18

### Docs

- README 标题改为 `fisheye · tokencut`（搜索关键词），README.en 同步。
- GitHub About 描述与 Topics 更新（新增 tokencut / mcp / video-summary / whisper / danmaku / deepseek）。
- npm keywords 补充 tokencut / video-summary / mcp / danmaku / deepseek，让 npm 搜索可命中。

## [1.0.4] - 2026-11-17

### Docs

- 新增演示 GIF（`docs/demo-en.gif` 英文 / `docs/demo-zh.gif` 中文），展示「输入视频 → 规划抽帧 → 3x3 拼图 → AI 摘要」全流程；README 中英版顶部引用。
- 生成脚本随包：`docs/make-demo-gif-en.py` / `docs/make-demo-gif.py`。

## [1.0.3] - 2026-11-17

### Tests

- executor 补「字幕糊」分支测试（2 用例）：拼图里字幕低于 12px 且未被字幕覆盖时建议精读；字幕已覆盖（官方文本/转写）时不建议——锁定核心价值分支，防条件写反后静默失效。
- 全量 176 用例（173 通过 + 3 跳过）。

## [1.0.2] - 2026-11-17

### Changed（编排层解耦 + 测试）

- **抽 `lib/collect.mjs`（采集层）**：stageAuto 里的下载/元信息/场景/字幕(官方/转写/字幕带)/弹幕/广告/语义采集抽成 `collectSignals(source, opts)`，返回纯数据 ctx；stageAuto 只剩「采集 → planner 决策 → stageGrid 执行 → executor 建议 → 输出」。广告分发 `detectAds` 一并移入。
- **抽 `lib/selftest.mjs`**：stageSelftest（180 行）从 stages.mjs 独立；stages.mjs 保留 re-export 兼容。
- **新增编排层测试** `test/orchestration.test.mjs`（9 用例）：mock 平台 source + 临时假视频，覆盖 collectSignals 契约、官方字幕/质量差分支、range 校验、detectAds 分发——补上编排层此前零覆盖的短板。

### Tests

- 全量 174 用例（171 通过 + 3 跳过），0 失败。

## [1.0.1] - 2026-11-17

### Fixed（macOS 安装复盘）

- **A1 音频转写坏**：`lib/audio.mjs` 缺 `spawnSync` import（解耦重构漏移），转写时报 `spawnSync is not defined`。已补，实测转写通过。
- **A5 whisper 命名**：arm64 macOS 产物 `whisper-cpp-darwin-arm64` 不被识别——自动发现加 `whisper-cpp-*` 前缀通配。
- **A6 输出目录假象**：selftest 写可写性检查前先幂等 `mkdir -p out`，"目录不存在"不再被误报为不可写。
- **A3 解释器一致性**：selftest 的 python 检查改为对**实际调用的解释器**跑 `-c "import numpy, PIL"`；缺依赖显示 `[--]` 并说明降级，而不是"python 在"就 OK。
- **字幕带实测误报**：python 依赖不可用时标记跳过而非失败。

### Added（A2/C 自检端到端）

- `selftest --deep` 新增真实调用链样例：ffmpeg testsrc 1s 解码、OCR 识别随包样图、whisper 静音 3s 转写、语义 3 行台词切分（校验输出契约）。
- README 新增「macOS 安装」节（brew 依赖、Python 解释器要求、zip 反斜杠问题与 npm/tgz 建议）；英文 README 同步。

## [1.0.0] - 2026-11-17

### Added

- **平台解耦**：核心改为平台无关，B 站/本地/URL 通过「平台适配器」接入（静态注册 + 目录约定），`auto <BV|文件|URL>` 一个命令通吃。
- **平台适配器**：bilibili / local / url 三个内置适配器 + `_template` 模板（复制即接入新平台）+ `_probe` 时长探测 + 注册表。
- **广告识别平台化**：六路信号拆成可组合多信号源 + 关键词参数化 + 台词族（无弹幕增强）+ confidence 修复（台词族命中 → high）。
- **语义识别模块**（可选能力）：embedding + 变点检测识别话题切换点，零 token 纯 CPU；`semanticShifts` 写 manifest，语义切换点喂精读建议（`source:'semantic'`）。
- **manifest 版本校验**：`version` 字段 + `loadManifestState` 校验（旧产物兼容、过新报错）。
- **`lib/proc.mjs`**：三个可选能力（audio/ocr/ytdlp）共用进程探测工具抽取。

### Changed

- **selftest**：改为遍历平台适配器自检，不再硬编码 B 站。
- **广告台词族门槛**：句式 ≥2 命中、关键词 ≥3 命中或持续 ≥30s（避免正文吐槽误报）。
- **URL 规范化哈希**：去掉时间戳/分享参数再哈希，断点续跑稳定。
- **本地/URL 平台**：无弹幕走台词族广告识别，字幕走转写/字幕带兜底。

### Fixed

- 广告 confidence 只由弹幕关键词决定的缺陷（台词族命中不参与「广告不占帧」）。
- 止损线「召回≥60% 且 误报≤2/10min」联合通过线（修复召回<60% 不触发的漏洞）。

### Tests

- 全量 148 用例（147 通过 + 1 跳过），golden 广告真值 8 条保持零回归。

## [0.9.0] - 2026-11-14

### Added

- **广告段检测六路信号**（基于 8 条人工真值样本校准）：
  - 密度低谷（原有）
  - 关键词聚类（金主/恰饭/商单等弹幕按时间聚类）
  - 片头强信号（开头 90s 内接广类弹幕 → 0-60s 片头广告）
  - 消费信号回溯（已下单/买了 → 之前 120s 为广告口播）
  - **数字打点**（观众自发标记广告结束时间：1407 / 450 / 4:50 / 4.55 / 4；50 / 5分24 等格式）
  - 字幕关键词（口播广告字幕必含下单/链接/优惠等词，需官方字幕）
- 无广告视频防误报：稀疏弹幕守卫（<0.2 条/s 跳过）、片头片尾低置信度段截断、无广告样本断言。

### Changed

- 低置信度广告段最小长度 60s → 45s；边界向两侧扩 15s。

### Tests

- golden 真值样本扩充到 8 条（7 条有广告 + 5 条无广告，其中 3 条同时含字幕），全部命中/零误报。

## [0.8.5] - 2026-11-14

### Added

- **片头广告识别**：视频开头 90s 内出现「接广/金主/恰饭/商单/赞助」等强信号弹幕（哪怕 1 条）时，判定 0-60s 为片头广告段（high）。第四个人工真值样本 BV1j6G16dEBF（0-57s 片头广告）暴露的漏报。

## [0.8.4] - 2026-11-14

### Changed

- **广告段检测增强**（三条人工真值样本校准）：
  - 新增「关键词聚类」信号：广告口播段观众常刷「金主/恰饭/商单」，不依赖密度低谷（42s 短广告常被漏）。
  - 低置信度段最小长度 60s → 45s（覆盖 40-60s 短广告）。
  - 密度低谷段延伸进片头/片尾时改为**截断**（原逻辑整段丢弃会连带丢掉中间真实广告）。
  - 低置信度段向两侧各扩 15s（广告开始前观众还没反应，低密度段偏短）。
- golden 广告真值样本：BV1WhaA6hE7s / BV1LD421H7u4 / BV1qdb16eEF5（覆盖率分别 100%/90%/100%，0 误报）。

## [0.8.3] - 2026-11-14

### Fixed

- 广告段检测：片头/片尾 60s 内的低置信度段不再判为广告（片头低弹幕是正常现象，首次人工真值样本 BV1WhaA6hE7s 暴露的误报）。

### Added

- 广告段真值样本（`test/golden/ad-truth/`）：人工标注广告段 + golden 测试验证覆盖率 ≥80% 且无片头片尾误报。

## [0.8.2] - 2026-11-14

### Fixed

- **广告段检测在稀疏弹幕视频上误报**：弹幕密度低于 0.2 条/秒时密度统计不可靠（艺术短片《利马》127 条/856s 被误标 3 段「低互动段」），改为直接跳过检测（宁漏勿错）。
- golden fixture 补充人工真值标注（利马三段确认非广告）。

## [0.8.1] - 2026-11-14

### Added

- **golden case 验收集**（`test/golden/`）：4 条真实 B站 视频（含字幕/无字幕/高密度弹幕/利马定格片）的字幕与弹幕样本落盘为 fixture，离线验证字幕质量判定、广告段检测、取帧计划的输出与真实回放一致。
- 字幕质量判定提取为纯函数 `assessSubtitleQuality`（bili.mjs），供单测与 golden 用。

## [0.8.0] - 2026-11-14

### Changed

- **auto 默认策略**：无官方字幕时自动尝试 whisper 转写（比抽帧省 token），转写成功则跳过字幕带；用 `--no-audio` 或环境变量 `FISHEYE_AUTO_AUDIO=0` 关闭。`--audio` 保留为显式请求。

### Fixed

- 转写成功后不再多余生成烧录字幕带图。

## [0.7.3] - 2026-11-14

### Docs

纯文档同步版本（功能与 0.7.2 一致）。

- README 新增「自检」专节：selftest 检查项、输出标记（[OK]/[--]/[!!]）、--deep 说明。

## [0.7.2] - 2026-11-14

### Docs

纯文档同步版本（功能与 0.7.1 完全一致，无需重新安装）。

- README 补全：批量处理、字幕翻译、MCP server、OCR、任意平台视频、清理、断点续跑等 0.5～0.7 新增功能的文档。
- 第三方依赖致谢补充 whisper.cpp / Tesseract / yt-dlp。
- 英文 README 补充 More commands 段。

## [0.7.1] - 2026-11-14

### Added

- `auto --resume`：断点续跑完整版——manifest 与计划一致且拼图齐全时**跳过抽帧**，直接复用已有拼图继续后续阶段（`--force` 强制重跑）。

## [0.7.0] - 2026-11-14

### Added

- `batch <清单文件|条目...> [--concurrency N]` 子命令：一次处理多个 BV/本地文件/URL（`lib/batch.mjs`）。
- 字幕翻译：外文视频的官方字幕会同时读取 B站 翻译轨（`translated` 字段，落盘 `<BV>-official-subs-translated.txt`）。
- 断点续跑基础（`lib/resume.mjs`）：manifest 记录计划/阶段，重跑时提示可复用产物（`--force` 强重跑）。
- 进度辅助（`lib/progress.mjs`）：分段抽帧进度、阶段计时。
- MCP server 入包（`mcp-video-server.js`，可选组件，需自装 @modelcontextprotocol/sdk / zod）+ 中英 README + CONFIG 文档。

## [0.6.0] - 2026-11-14

### Added

- OCR 画面文字识别：`ocr <图片路径>` 子命令（tesseract，可选）；selftest 显示 OCR 可用性（`lib/ocr.mjs`）。
- 任意平台视频：`url <视频链接>` 子命令（yt-dlp，可选，下载后走本地视频流程）（`lib/ytdlp.mjs`）。
- `clean [--target cache|out|all] [--yes]` 子命令：清理缓存/产物（dry-run 默认，--yes 才删）。
- `auto --audio`：无官方字幕时自动用 whisper 转写台词，跳过烧录字幕带。

### Changed

- selftest 增加 OCR / yt-dlp 检查项。

## [0.5.0] - 2026-11-14

### Added

- `transcribe <BV> [--lang zh]` 子命令：用 whisper.cpp 转写音频，文本落 `out/<BV>-audio-transcript.txt`。
- `lib/audio.mjs` 自动探测 whisper.cpp 官方 Windows 包解压结构（`whisper/Release/`）。
- 单元测试覆盖扩展到全部模块：retry / budget / i18n / frame / env / audio / bili（共 46 个用例）。
- 外部自检脚本增加「模块导入冒烟」（10 个 lib 模块全部可加载）。

## [0.4.2] - 2026-11-14

### Fixed

- `lib/env.mjs` 缺少 `execFileSync` 导入：`onPath()` 失败导致 PATH 上的 ffmpeg/python 永远无法被识别（影响 `resolveTool` 的 PATH 兜底）。
- `selftest`：PATH 上的 python 无法执行（如 Windows 商店占位符）时降级为跳过而不是失败。

## [0.4.1] - 2026-11-14

### Added

- 音频转写能力探测（`lib/audio.mjs`）：检测 whisper.cpp，`selftest` 显示音频转写是否可用；不可用时优雅提示安装方式。
- README 环境变量表补充 `FISHEYE_WHISPER` / `FISHEYE_WHISPER_MODEL`。

### Fixed

- 首次运行（`out/`、`cache/` 目录不存在）时字幕缓存写入与视频下载不再报 ENOENT。

## [0.4.0] - 2026-11-14

### Added

- B站 API 请求自动重试：网络错误 / 超时 / 5xx / 429 自动重试，指数退避 + 抖动；4xx 不重试（`lib/retry.mjs`）。
- token 预算估算可配置：`FISHEYE_TOKENS_PER_GRID` / `FISHEYE_TOKENS_PER_SUBS` / `FISHEYE_TOKENS_PER_FINE` 覆盖单张成本，`FISHEYE_TOKEN_MODEL`（gpt / qwen / gemini / 数字）按模型 tokenizer 修正（`lib/budget.mjs`）。
- CLI 中英双语：`FISHEYE_LANG=en` 输出英文，默认中文（`lib/i18n.mjs`）。

### Changed

- `lib/bili.mjs` 的请求统一走 `fetchWithRetry`（函数签名与返回值不变）。
- `lib/stages.mjs` 的预算估算改用 `lib/budget.mjs`（默认值与旧 COST 一致）。

## [0.3.0] - 2026-11-14

### Changed

- 主程序拆分为模块：`lib/env.mjs`（路径/依赖解析）、`lib/util.mjs`（时间/参数工具）、`lib/bili.mjs`（B站 API）、`lib/frame.mjs`（抽帧与时间点）、`lib/danmaku.mjs`（弹幕分析）、`lib/stages.mjs`（六个子命令）；入口只保留 CLI 分发。
- `selftest`：缓存目录缺失时不再报错。

### Added

- 单元测试（`node --test`）：参数解析、弹幕分析。
- GitHub Actions CI：Node 18/20/22 语法检查 + 单元测试。

## [0.2.1] - 2026-11-14

首个公开发布版本。

### Added

- 六个子命令：`auto`（自动规划铺网）、`grid`（分段铺网）、`subs`（字幕带）、`refine`（关键帧精读）、`grab`（按时间点截帧）、`local`（本地视频）。
- 四层信息源优先级：官方字幕 → 烧录字幕带 → 弹幕热区 → 画面拼图。
- 字幕带自动定位（行梯度 + 跨帧分位 + 峰值检测）与官方字幕质量判断。
- 九宫格铺网：等间隔骨架 + 吸附画面变化点 + 阈值阶梯 + 去重。
- 关键帧精读：模型决策（--template / --decisions）与几何兜底两种模式。
- 弹幕过滤（刷屏 / 重复 / 引流 / 联系方式）。
- `selftest` 自检：依赖、凭证、API、磁盘。
