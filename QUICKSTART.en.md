# fisheye for beginners (just follow along)

中文版：[新手教程.md](./新手教程.md)

---

## What this is for

Let an AI "watch" a video for you — reading only what matters, so it stays cheap.

> Think of a book: the AI doesn't read every word. It skims the table of contents and summary first, then jumps to the few pages it needs.
> A 40-minute video that used to burn tens of thousands of tokens now costs a few thousand.

**You don't need to understand any of the technical parts.** For every step below, just copy the box and paste it to your AI.

---

## Before you start

- An AI that can run tasks (DeepSeek Harness / Claude Code / Cursor all work)
- 5 minutes

---

## Step 1: Check it's installed

Copy this and send it to your AI:

```text
Help me check whether fisheye is installed correctly.
fisheye is an npm package named @pls-compile-owo/fisheye, command name: fisheye.

Please:
1. Run fisheye selftest
2. Tell me in plain language which items are fine and which have problems
3. For any problem, tell me exactly what I need to do (e.g. which site to copy something from)
```

**You'll see**: either "everything is fine", or "X is missing".

- All fine → skip to Step 3
- Something missing → Step 2

---

## Step 2: Fix what's missing

Paste the failing lines back to your AI:

```text
These items failed in fisheye's self-check:
(paste the failing lines here)

Please fix them. Whenever you need me to do something
(like copying cookies from a browser or downloading software),
walk me through it one step at a time — I'm a beginner.
```

**You'll see**: concrete steps. Follow them, then ask it to check again.

The two most common cases:

| Situation | What you'll probably do |
|---|---|
| Missing ffmpeg | Install a video tool (your AI gives you the download link) |
| Missing Bilibili login | Log in to Bilibili → copy three cookie values → save them to a file (your AI walks you through it) |

> If only "audio transcription", "OCR" or "yt-dlp" are missing — **ignore them**. They're optional and don't block basic use.

---

## Step 3: Watch your first video

Replace the BV id with the video you want (the `BV...` part in a Bilibili link):

```text
Use fisheye to look at this video: BV1ziWP6qENy

Read text only, don't read images (save tokens).
Tell me:
1. What the video is about overall
2. How it splits into segments, and the point of each
3. Which segment has the most information and is worth a closer look
```

**You'll see**: a summary plus "which segments are worth reading".

**What it costs**: roughly 1,000–2,000 tokens — dozens of times cheaper than letting it watch the video directly.

---

## Step 3.5: Read the run report

Every run drops a file into your data directory (your AI usually tells you the path):

```
<BV>-run-report.html
```

**Just double-click it.** It shows:

- how many tokens this run used (text / images / total)
- which evidence sources succeeded and which failed (`✓` got it / `✗` failed / `—` genuinely absent)
- what each segment said
- any warnings (e.g. transcription went haywire)

If your AI forgot to tell you, just ask:

```text
Where is the run report from that last run? Give me the full path.
```

> There is also an archived copy under `out/` (`<BV>-report.html`) for scripts — you can ignore it.

---

## Step 4: Only ask for images when you need them

If your AI says "I can't see the picture for this part":

```text
For that video, I want to see segment 3.
Use fisheye to render segment 3 as an image for me.
```

**You'll see**: one or a few images, then a description of what's in them.

**Note**: each image costs about 1,024 tokens. So **don't ask for the whole video's images at once** — ask per segment.

---

## Step 5: You have a pile of videos

Give your AI a batch and let it scout first:

```text
I want to watch these videos. Use fisheye to probe them first:
BV1xxx, BV2yyy, BV3zzz

Tell me which have subtitles, roughly how long each takes, and the total token cost.
Don't process them yet.
```

**You'll see**: a table showing which are fast (subtitled) and which are slow.

Then pick the important ones to actually process.

---

## Step 6: Tune the knobs

```text
fisheye currently counts 1,024 tokens per image. I want 900 — how do I change it?
Then recalculate what that video would cost.
```

**You'll see**: which setting to change, plus a before/after cost comparison.

Other things you can adjust:

```text
fisheye's transcript came out in Traditional Chinese — convert it to Simplified
fisheye's model pricing: I want to use the gpt factor — how do I set it
```

---

## FAQ

**Q: My AI says "fisheye not found"**
A: It isn't installed. Send this:

```text
Install fisheye for me: npm i -g @pls-compile-owo/fisheye
Then confirm the fisheye command works.
```

**Q: It's been running forever with no result**
A: Likely an environment issue. Send:

```text
fisheye has been running with no output. Diagnose it: run fisheye selftest first,
then check whether it's stuck on download or transcription.
```

**Q: It says the video has no subtitles, but I can see them**
A: Send:

```text
fisheye says there are no subtitles, but the video clearly has them. Check:
run fisheye probe <BV> and see if it's "request failed" rather than "genuinely none".
```

**Q: The transcript is full of repeated nonsense**
A: That's a hallucination loop from the transcription model. Send:

```text
fisheye's transcript looks hallucinated (the same line repeating).
Check whether coverage.transcript is degenerate and whether this episode should be skipped.
```

---

## The one rule to remember

**Ask for text first; buy images only when needed.** Text is cheap, images cost ~1,024 tokens each.

---

## Want more

- Full command list: `README.md`
- Detailed setup guide for your AI: `docs/AGENT-SETUP.md`
- All settings: `docs/CONFIG.md`

---

## Adding a new platform (YouTube, TikTok, a cloud drive)

Don't hunt for a config option — have your AI change the code:

```text
Add support for <platform> to fisheye.
First read lib/platforms/_template/ and lib/platforms/bilibili/ to learn the adapter contract;
then write one the same way, register it in lib/platforms/index.mjs,
and verify with node fisheye.mjs probe <sample input>.
Tell me which files you changed and how to revert.
```

It will read the code, write the adapter and test it. (This modifies fisheye itself, so upgrades may need re-merging.)