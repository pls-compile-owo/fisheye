# fisheye video reader

Registers a `video_understand` tool that reads a video through the [fisheye](https://github.com/pls-compile-owo/fisheye) CLI and returns the artifacts a vision model needs — grid images, subtitle/transcript notes and the run manifest.

> 中文版：[README.zh.md](./README.zh.md)

## First run

This plugin only wraps the CLI — **install the CLI first**:

```bash
npm i -g @pls-compile-owo/fisheye
```

Then either read the beginner guide (get its path with `fisheye docs`) or just tell the agent "configure fisheye" — it loads the `fisheye-setup` skill, runs an environment check, and hands back the tutorial path.

## Bundled skills

| Skill | Purpose |
|---|---|
| `fisheye` | How to read a video cheaply: text first, buy images only when needed |
| `fisheye-reader` | How a sub-agent reads the evidence and reports back |
| `fisheye-setup` | Install/config guidance: health check, per-item fixes, hand back the tutorial path |

## What it does

| Source | How it is read |
|---|---|
| Bilibili BV id | `fisheye auto <BV> --budget N` — official subtitles when available, otherwise adaptive keyframe grids |
| Local video file | `fisheye local <path>` — grid from the file, optional whisper transcription |
| Any http(s) URL | `fisheye url <url> --budget N` — yt-dlp |

The tool never decides what the video *means*; it only produces evidence (grid paths, subtitle text, danmaku highlights, low-activity segments) on a token budget. Summaries belong to the calling model or a downstream plugin.

## Configuration

| Key | Default | Meaning |
|---|---|---|
| `fisheyePath` | `fisheye.mjs` (plus `FISHEYE_CLI` env, PATH, and the npm global install) | Entry point of the fisheye CLI |

## Tool parameters

- `input` (required): BV id, absolute local path, or URL.
- `budget`: token budget, default 20000.
- `grid`: `3x3` / `4x4` / `5x5`.
- `range`: optional `from-to` segment (`1:30-5:00`).

## Limitations

- Requires the fisheye CLI installed on the same machine; without it the tool returns a clear error instead of failing mid-run.
- Adding a new platform is **not** a config option: have the agent edit `lib/platforms/` in the fisheye package instead.