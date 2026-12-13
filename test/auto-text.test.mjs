// test/auto-text.test.mjs — 字幕降级链（四级：主轨 → 转写 → 字幕带）单测
// S6（2.1.0）：主轨已「中文优先」（pickSubtitleTracks），selectSubsLines 不再有
// 「translated 优先」分支——它正是中文原声视频退回英文的根因。
import test from 'node:test'
import assert from 'node:assert/strict'
import { selectSubsLines, buildEvidence, PER_IMAGE } from '../lib/auto-text.mjs'

// ── selectSubsLines：文本降级链 ─────────────────────────────────────
test('selectSubsLines：有官方主轨 → official / lan（中文优先时就是中文）', () => {
  const official = { lan: 'ai-zh', body: [{ from: 0, content: '你好' }], original: { lan: 'ai-en', body: [] } }
  const r = selectSubsLines(official, null)
  assert.equal(r.source, 'official')
  assert.equal(r.lang, 'ai-zh')
  assert.equal(r.lines, official.body)
})

test('selectSubsLines：即便存在 old-style translated 字段，也用主轨（S6 回归）', () => {
  // 旧实现会优先 official.translated（中文翻译轨），导致中文原声视频主轨变英文
  const official = { lan: 'ai-en', body: [{ from: 0, content: 'english' }], translated: { body: [{ from: 0, content: '中文' }] } }
  const r = selectSubsLines(official, null)
  assert.equal(r.source, 'official')
  assert.equal(r.lines, official.body, '必须用主轨，不能退回 translated')
})

test('selectSubsLines：无官方有转写 → transcript / audioLang', () => {
  const lines = [{ from: 0, content: '转写台词' }]
  const r = selectSubsLines(null, lines, 'zh')
  assert.equal(r.source, 'transcript')
  assert.equal(r.lang, 'zh')
  assert.equal(r.lines, lines)
})

test('selectSubsLines：全无 → null', () => {
  assert.equal(selectSubsLines(null, null), null)
  assert.equal(selectSubsLines(null, []), null)
})

// ── buildEvidence：第四级（字幕带）闭合 ─────────────────────────────
test('buildEvidence：文本字幕（official）→ source=official', () => {
  const ctx = { danmaku: [], duration: 100, hasSubs: false }
  const sel = { lines: [{ from: 0, content: '你好' }], source: 'official', lang: 'zh' }
  const ev = buildEvidence(ctx, sel)
  assert.equal(ev.subs.source, 'official')
  assert.equal(ev.subs.lang, 'zh')
})

test('buildEvidence：有外文原文轨 → originalLang 记录（S6，供类型判定）', () => {
  const ctx = { danmaku: [], duration: 100, hasSubs: false, official: { original: { lan: 'ai-en' } } }
  const sel = { lines: [{ from: 0, content: '中文' }], source: 'official', lang: 'ai-zh' }
  const ev = buildEvidence(ctx, sel)
  assert.equal(ev.subs.originalLang, 'ai-en')
})

test('buildEvidence：无外文轨 → originalLang null', () => {
  const ctx = { danmaku: [], duration: 100, hasSubs: false }
  const sel = { lines: [{ from: 0, content: '中文' }], source: 'official', lang: 'ai-zh' }
  const ev = buildEvidence(ctx, sel)
  assert.equal(ev.subs.originalLang, null)
})

test('buildEvidence：无文本字幕 + 有字幕带（hasSubs）→ source=band（P 回归）', () => {
  const ctx = { danmaku: [], duration: 100, hasSubs: true, bandResult: { bandRatio: 0.05 } }
  const ev = buildEvidence(ctx, null)
  assert.equal(ev.subs.source, 'band')
  assert.equal(ev.subs.confidence, 'ok')
  assert.equal(ev.subs.bandRatio, 0.05)
})

test('buildEvidence：无文本无字幕带 → source=none', () => {
  const ctx = { danmaku: [], duration: 100, hasSubs: false }
  const ev = buildEvidence(ctx, null)
  assert.equal(ev.subs.source, 'none')
  assert.equal(ev.subs.confidence, 'none')
})

test('buildEvidence：frames 成本用 PER_IMAGE（1024）', () => {
  const ctx = { danmaku: [], duration: 100, hasSubs: false }
  const ev = buildEvidence(ctx, null)
  assert.equal(ev.frames.coarse.cost, PER_IMAGE)
  assert.equal(ev.frames.fine.cost, 1024)
})
