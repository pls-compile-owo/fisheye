# Agent 接入指南（任何 agent 通用）

> 给 agent 读的安装与配置流程。人类用户请看 [../新手教程.md](../新手教程.md)。
> 不依赖任何特定 agent 平台——Claude Code、Cursor、DSH、自写循环都能按本文操作。

---

## 0. 判断这份文档是否该读

读它，当且仅当：

- 用户第一次安装 fisheye，或
- 调用 fisheye 失败（CLI 找不到 / ffmpeg 缺失 / 凭证缺失），或
- 用户问「怎么配置 fisheye」「fisheye 怎么用」

日常看视频**不需要**读本文，直接调用命令即可。

---

## 1. 定位 CLI

```bash
# 任一命中即可
fisheye --version
node <项目>/fisheye.mjs selftest
```

找不到时，按优先级尝试：

1. `npm i -g @pls-compile-owo/fisheye` 后用 `fisheye`
2. 项目内 `node fisheye.mjs`
3. 环境变量 `FISHEYE_CLI` 指向 `fisheye.mjs` 的绝对路径

---

## 2. 环境体检

```bash
fisheye selftest
```

输出里每行形如 `[OK]` / `[!!]` / `[--]`：

| 标记 | 含义 | 要不要处理 |
|---|---|---|
| `[OK]` | 通过 | 否 |
| `[!!]` | 失败 | **要**，否则功能残缺 |
| `[--]` | 跳过（缺可选能力） | 看场景，不是错误 |

---

## 3. 逐项修复

### ffmpeg（必需）

三选一，按用户环境挑最简单的：

1. 装到 PATH
2. `export FFMPEG=/absolute/path/to/ffmpeg`（Windows: `set FFMPEG=...`）
3. 写进 `~/.config/fisheye/config.json`：
   ```json
   { "ffmpeg": "C:/path/to/ffmpeg.exe" }
   ```

### B站凭证（看 B站 时必需）

创建 `~/.config/fisheye/credentials.json`：

```json
{ "sessdata": "...", "bili_jct": "...", "buvid3": "..." }
```

**这需要用户自己登录 B站 后从浏览器 Cookie 复制，agent 不要代填。**

也可以 `FISHEYE_HOME=<目录>` 把数据目录挪到别处，凭证放 `<目录>/credentials.json`。

### 可选能力（缺了不阻断）

| 能力 | 缺了会怎样 | 装法 |
|---|---|---|
| 音频转写（whisper.cpp） | 无字幕视频少了转写这一路证据 | 见 `docs/CONFIG.md` |
| OCR（tesseract） | 不能识别画面文字 | 见 `docs/CONFIG.md` |
| yt-dlp | 不能看非 B站 链接 | `pip install yt-dlp` |
| 语义 embedding | 降级为纯 JS 词法切分 | 见 `docs/CONFIG.md` |

---

## 4. 验证

修复后重跑 `fisheye selftest`，确认关键项转 `[OK]`。

可选：跑一次最小任务确认端到端通：

```bash
fisheye auto <BV> --budget 2000
```

只确认「产出 manifest」，不需要读结果。

---

## 5. 交付教程给用户（必须）

配置完成后，**必须**把教程路径交给用户：

```bash
fisheye docs        # 输出教程的绝对路径
```

然后以两种形式给用户（链接 + 纯路径）：

```
入门教程（5 分钟）：[打开](file:///<路径>)
路径：<路径>
```

**只给路径，不要把教程全文贴进对话**（会占用户上下文）。

若 `fisheye docs` 不可用（旧版本），回退为：
1. 找到 CLI 所在目录
2. 拼 `<CLI目录>/新手教程.md`

---

## 6. 配置项速查

| 想调什么 | 手段 |
|---|---|
| token 单价 | 环境变量 `FISHEYE_TOKENS_PER_GRID` / `_SUBS` / `_FINE`（默认 1024） |
| 模型系数 | `FISHEYE_TOKEN_MODEL=gpt` / `qwen` / `gemini` / `claude` |
| 视觉授权 | `FISHEYE_VISUAL_TRACK=on` / `ask`（默认）/ `off` |
| 转写繁→简 | `--simplify` / `--no-simplify`（默认自动判断） |
| 术语纠错 | `FISHEYE_TERM_FIX=<词表.json>`（只替换 ≥3 字词） |
| 配置文件 | `~/.config/fisheye/config.json` |

完整列表见 [CONFIG.md](./CONFIG.md)。

---

## 7. 接入新平台（直接把活交给 AI）

fisheye 内置 bilibili / local / url 三个适配器。要接新平台（YouTube、抖音、网盘等），
**没有「外部插件机制」，也不需要**——直接改代码就行，这是 AI 该干的活。

给用户的可复制指令：

```text
帮我接一个 <平台名> 到 fisheye。

做法：
1. 先读 lib/platforms/_template/index.mjs 和 lib/platforms/bilibili/index.mjs，搞清适配器契约
   （kind / id / meta / media / subtitles / danmaku / adDetector）
2. 在 lib/platforms/ 下新建一个目录，照 bilibili 的样子写适配器
3. 注册进 lib/platforms/index.mjs（数组里加一行 import）
4. 用 node fisheye.mjs probe <样例输入> 验证匹配和取数
5. 改完告诉我改了哪些文件、怎么回滚
```

**前提**：说明清楚「这是改 fisheye 本体」，不是给个配置文件就行。用户升级 fisheye 时这些改动会冲突，要自己维护 fork 或提 PR。

**已知坑**（新平台几乎都会踩）：

| 坑 | 说明 |
|---|---|
| 字幕接口要签名 | B站 是 WBI；别的平台各有各的（token / referer / 加密） |
| 分P 要按 cid 取 | 不是只按 BV 号 |
| 字幕常需登录态 | 匿名拿不到 |
| 多轨时选中文 | B站 会给每个视频塞全套外文轨 |
| 下载要有超时和重试 | 否则挂死 |

**更省事的替代**（先试这个再写代码）：

1. `fisheye url <链接>` + yt-dlp —— 覆盖大量站点，零改动
2. 先手动下载，再 `fisheye local <文件>`

---

## 8. 常见误判

| 现象 | 别急着下结论 |
|---|---|
| 字幕为空 | 可能是请求失败（`coverage.subtitles: 'err'`），不等于「没有字幕」 |
| 转写为空 | 看 `coverage.transcript` 是 `none`（没跑）还是 `failed`（跑了没成）还是 `degenerate`（幻觉） |
| `[--]` 项多 | 那是可选能力跳过，不是装失败 |
| 一条视频失败 | 先 `selftest`，再单独重跑；不要立刻判定环境坏了 |