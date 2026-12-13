// bili 模块单测：官方字幕选轨（纯函数，不联网）
// S6（2.1.0）：B站给每个视频都附全套外文 AI 轨（实测中文原声的地理课也有 ai-zh + 7 条外文）。
// 旧实现 main 选第一条外文轨 → 中文原声视频的 official-subs.txt 变成英文。
// 现在「中文优先」：main = 中文轨，alt = 外文原文轨（另存 -original.txt）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { pickSubtitleTracks, clean, keyOf, UA, MIXIN_TAB } from '../lib/bili.mjs'

const en = { lan: 'en-US', lan_doc: '英语', subtitle_url: '//aisubtitle.hdslb.com/en.json' }
const zh = { lan: 'zh-CN', lan_doc: '中文翻译', subtitle_url: '//aisubtitle.hdslb.com/zh.json' }

test('pickSubtitleTracks：中文优先当主轨，外文作 alt（S6）', () => {
  const t = pickSubtitleTracks([en, zh])
  assert.equal(t.main.lan, 'zh-CN')
  assert.equal(t.alt.lan, 'en-US')
})

test('pickSubtitleTracks：只有中文轨 → 主轨中文、alt null', () => {
  const zhOnly = { lan: 'ai-zh', lan_doc: '中文（AI）', subtitle_url: '//x/zh.json' }
  const t = pickSubtitleTracks([zhOnly])
  assert.equal(t.main.lan, 'ai-zh')
  assert.equal(t.alt, null)
})

test('pickSubtitleTracks：空数组 → null', () => {
  assert.equal(pickSubtitleTracks([]), null)
})

test('pickSubtitleTracks：外文无中文翻译 → 主轨外文、alt null', () => {
  const ja = { lan: 'ja-JP', lan_doc: '日语', subtitle_url: '//x/ja.json' }
  const t = pickSubtitleTracks([ja])
  assert.equal(t.main.lan, 'ja-JP')
  assert.equal(t.alt, null)
})

test('pickSubtitleTracks：多条中文轨仍只取一条（ai-zh 优先）', () => {
  const t = pickSubtitleTracks([en, { lan: 'zh-Hans', lan_doc: '简体中文' }, { lan: 'ai-zh', lan_doc: '中文（AI）' }])
  assert.equal(t.main.lan, 'ai-zh')
  assert.equal(t.alt.lan, 'en-US')
})

test('pickSubtitleTracks：preferZh=false → 外文当主轨、无 alt', () => {
  const t = pickSubtitleTracks([en, zh], false)
  assert.equal(t.main.lan, 'en-US')
  assert.equal(t.alt, null)
})

test('pickSubtitleTracks：中文原声 + 7 条外文轨（实测结构）→ 主轨仍是中文（S6 回归）', () => {
  // BV1qCa26GEXy 真实结构：中文原声地理课，但 B站 附了 7 条外文 AI 轨
  const subs = [
    { lan: 'ai-zh', lan_doc: '中文', subtitle_url: '//x/zh.json' },
    { lan: 'ai-en', lan_doc: 'English', subtitle_url: '//x/en.json' },
    { lan: 'ai-ja', lan_doc: '日本語', subtitle_url: '//x/ja.json' },
    { lan: 'ai-es', lan_doc: 'Español', subtitle_url: '//x/es.json' },
    { lan: 'ai-ar', lan_doc: 'العربية', subtitle_url: '//x/ar.json' },
    { lan: 'ai-pt', lan_doc: 'Português', subtitle_url: '//x/pt.json' },
    { lan: 'ai-th', lan_doc: 'ภาษาไทย', subtitle_url: '//x/th.json' },
    { lan: 'ai-id', lan_doc: 'Bahasa Indonesia', subtitle_url: '//x/id.json' },
  ]
  const t = pickSubtitleTracks(subs)
  assert.equal(t.main.lan, 'ai-zh', '中文原声视频的主轨必须还是中文，不能变成英文')
  assert.equal(t.alt.lan, 'ai-en', '外文轨降级为 alt（另存原文）')
})

test('pickSubtitleTracks：忽略无 lan 的脏项；全脏 → null', () => {
  const t = pickSubtitleTracks([{ subtitle_url: '//x' }, null, en, zh])
  assert.equal(t.main.lan, 'zh-CN')
  assert.equal(t.alt.lan, 'en-US')
  assert.equal(pickSubtitleTracks([{ subtitle_url: '//x' }, null]), null)
})

// —— 既有纯函数测试（0.5.0 起）——
test('clean：去除 WBI 禁止字符', () => {
  assert.equal(clean("a!b'c(d)e*f"), 'abcdef')
  assert.equal(clean('plain123'), 'plain123')
})

test('keyOf：从 URL 提取文件名（去扩展名）', () => {
  assert.equal(keyOf('https://example.com/path/file.txt'), 'file')
  assert.equal(keyOf('https://a.b/c/d/e.f.js'), 'e.f')
})

test('UA 与 MIXIN_TAB 常量存在', () => {
  assert.equal(typeof UA, 'string')
  assert.ok(UA.includes('Mozilla'))
  assert.ok(Array.isArray(MIXIN_TAB))
  assert.equal(MIXIN_TAB.length, 64)
})
