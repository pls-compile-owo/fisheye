---
name: fisheye-setup
description: 用户第一次安装 fisheye、配置环境（ffmpeg / B站凭证 / whisper 模型 / token 计费），或问「fisheye 怎么用 / 怎么配」时使用。完成配置后必须把入门教程的路径交给用户。
---

# fisheye 安装与首次配置

本技能负责「从装好到能用」，以及**把入门教程交付给用户**。
日常看视频请用 `fisheye` 技能，不要加载本技能。

## 何时加载

- 用户说「刚装了 fisheye」「怎么配置」「fisheye 怎么用」
- 首次调用 fisheye 失败：CLI 找不到 / 凭证缺失 / ffmpeg 缺失

## 1. 体检（只读，不下载任何视频）

```bash
node fisheye.mjs selftest
```

读输出，把所有 `[!!]`（失败项）记下来。`[--]` 是跳过，不是失败。

## 2. 逐项修复

按失败项给用户**具体可执行的命令**，不要泛泛而谈：

| 失败项 | 给用户的修法 |
|---|---|
| `ffmpeg` | 三选一：装到 PATH / 设 `FFMPEG=<完整路径>` / 写进 `~/.config/fisheye/config.json` 的 `ffmpeg` 字段 |
| `B站凭证` | 创建 `~/.config/fisheye/credentials.json`，内容 `{ "sessdata": "...", "bili_jct": "...", "buvid3": "..." }`；或设 `BILI_CRED=<路径>` |
| `Node` | 需要 ≥18；给出当前版本和升级建议 |
| `输出目录` | 目录不可写；建议设 `FISHEYE_HOME=<可写目录>` |
| `音频转写` | **可选**。没有 whisper 也能用（无字幕视频降级为字幕带/画面），告知用户权衡即可 |
| `OCR` | **可选**。只在需要识别画面文字时用 |
| `yt-dlp` | **可选**。只在看非 B 站链接时需要 |
| `语义切分` | 纯 JS 兜底恒可用；`--` 表示没有 embedding 增强，不影响使用 |

修复后**再跑一次** `selftest` 验证，确认关键项变成 `[OK]`。

## 3. 确认能用（可选但推荐）

如果用户给了 BV 号或视频，跑一次短验证：

```bash
node fisheye.mjs auto <BV> --budget 2000
```

只确认「能跑通、产出 manifest」，不需要读结果。

## 4. 【必须】交付入门教程

教程在主包里（不是本插件），用 CLI 一行拿绝对路径：

```bash
fisheye docs            # 中文教程（新手教程.md）
fisheye docs agent      # 给 agent 读的完整接入指南（AGENT-SETUP.md）
```

**必须做**：把教程的**绝对路径**以两种形式同时给用户（链接 + 纯路径）：

```
入门教程（5 分钟）：[打开新手教程.md](file:///<绝对路径>)
路径：<绝对路径>
```

- 先跑 `fisheye docs` 拿真实路径，**不要凭记忆拼**。
- 如果 `fisheye docs` 不可用（旧版本），回退为「CLI 所在目录/新手教程.md」。
- 如果两条路都拿不到，明确告诉用户「教程文件缺失」，不要编造路径。
- 教程**只给路径，不要把全文贴进对话**（会占用户上下文）。

> 需要完整安装细节（含可选能力装法、接入新平台的契约）时，读 `fisheye docs agent` 指向的 AGENT-SETUP.md。

## 5. 告诉用户下一步

一句话指引即可：

> 配好后直接说「帮我看看这条视频 BVxxxx」，我会用最省 token 的方式读。
> 想调整 token 单价 / 模型系数，改 `~/.config/fisheye/config.json` 或环境变量（教程第五节有列表）。

## 禁止

- 不要在体检通过后再重复体检三次以上
- 不要替用户填凭证内容（那需要用户自己登录 B站 获取）
- 不要因为可选能力（whisper / OCR / yt-dlp）缺失就判定「装失败」
- 不要在本技能里加载 `fisheye-reader`（那是读证据用的）