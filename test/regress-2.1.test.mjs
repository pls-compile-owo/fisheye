// test/regress-2.1.test.mjs — 2.1.0 问题清单回归测试（B1/B2/B3/B4/B5/B11/B12/B14/S1/S5）
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { artId, safeRm, writeJsonAtomic } from '../lib/util.mjs'
import { transcriptText, assessTranscript } from '../lib/audio.mjs'
import { buildTextManifest, buildQuote, PER_IMAGE } from '../lib/auto-text.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fisheye-reg-'))

// ── B1：分P 产物 id ────────────────────────────────────────────────
test('artId：P1 不加后缀，P2+ 加 -pN（B1）', () => {
  assert.equal(artId('BV1xx', 1), 'BV1xx')
  assert.equal(artId('BV1xx', 1), 'BV1xx')
  assert.equal(artId('BV1xx', 25), 'BV1xx-p25')
  assert.equal(artId('BV1xx', 198), 'BV1xx-p198')
})

test('artId：不同分P 得到不同产物 id（不再互相覆盖）', () => {
  assert.notEqual(artId('BV1xx', 25), artId('BV1xx', 28))
})

// ── B2：删除守卫不中断主流程 ────────────────────────────────────────
test('safeRm：删除不存在的路径不抛错', () => {
  assert.equal(safeRm(path.join(os.tmpdir(), 'no-such-file-' + Date.now())), true)
})

test('safeRm：正常删除目录', () => {
  const d = tmp()
  fs.writeFileSync(path.join(d, 'a.txt'), 'x')
  assert.equal(safeRm(d), true)
  assert.equal(fs.existsSync(d), false)
})

test('safeRm：删除失败只告警、不抛错（模拟删除守卫）', () => {
  const orig = fs.rmSync
  fs.rmSync = () => { const e = new Error('SAFE_DELETE_BULK_CONFIRM_REQUIRED'); e.code = 'SAFE_DELETE'; throw e }
  try {
    assert.doesNotThrow(() => safeRm('/whatever/tmp'))
    assert.equal(safeRm('/whatever/tmp'), false, '失败应返回 false 而不是抛错')
  } finally {
    fs.rmSync = orig
  }
})

// ── S1：manifest 原子写 ────────────────────────────────────────────
test('writeJsonAtomic：正常写入且内容正确（S1）', () => {
  const d = tmp()
  const f = path.join(d, 'm.json')
  writeJsonAtomic(f, { schemaVersion: 2, a: 1 })
  assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { schemaVersion: 2, a: 1 })
})

test('writeJsonAtomic：不残留 .tmp 文件（S1）', () => {
  const d = tmp()
  writeJsonAtomic(path.join(d, 'm.json'), { ok: true })
  const leftovers = fs.readdirSync(d).filter((n) => n.endsWith('.tmp'))
  assert.deepEqual(leftovers, [], '临时文件应被 rename 掉，不能残留')
})

test('writeJsonAtomic：目录不存在时自动创建', () => {
  const d = path.join(tmp(), 'deep', 'nested')
  const f = path.join(d, 'm.json')
  writeJsonAtomic(f, { ok: 1 })
  assert.ok(fs.existsSync(f))
})

// ── B4：转写带时间戳落盘 ───────────────────────────────────────────
test('transcriptText：有 segments 时输出 [mm:ss] 行（B4）', () => {
  const r = transcriptText({
    text: '你好\n世界',
    segments: [{ start: 0, text: '你好' }, { start: 65, text: '世界' }],
  })
  assert.match(r.timed, /^\[00:00\] 你好/)
  assert.match(r.timed, /\[01:05\] 世界/)
  assert.equal(r.plain, '你好\n世界')
})

test('transcriptText：无 segments 时 timed=null（回退纯文本）', () => {
  const r = transcriptText({ text: '只有文本' })
  assert.equal(r.timed, null)
  assert.equal(r.plain, '只有文本')
})

test('transcriptText：跳过空行', () => {
  const r = transcriptText({ segments: [{ start: 0, text: '  ' }, { start: 3, text: 'ok' }] })
  assert.equal(r.timed, '[00:03] ok')
})

// ── B12：whisper 幻觉/退化检测 ──────────────────────────────────────
test('assessTranscript：正常转写判 ok', () => {
  const lines = Array.from({ length: 20 }, (_, i) => `第${i}句不同的话`)
  const r = assessTranscript({ text: lines.join('\n') }, 600)
  assert.equal(r.status, 'ok')
})

test('assessTranscript：单一重复行 >30% 判 degenerate（B12 幻觉循环）', () => {
  const lines = [...Array.from({ length: 10 }, () => '(字幕:薛宇)'), ...Array.from({ length: 10 }, (_, i) => `第${i}句正常内容`)].map(String)
  const r = assessTranscript({ text: lines.join('\n') }, 900)
  assert.equal(r.status, 'degenerate')
  assert.ok(r.topShare > 0.3)
  assert.match(r.reason, /重复行/)
})

test('assessTranscript：字数/时长过低判 degenerate', () => {
  const r = assessTranscript({ text: '嗯' }, 1800) // 30 分钟只有 1 字
  assert.equal(r.status, 'degenerate')
  assert.match(r.reason, /字数过低|字\/分钟/)
})

// ── B11：quote 用实测 textTokens ───────────────────────────────────
test('buildQuote：text 用实测值而非写死 2000（B11）', () => {
  const q = buildQuote(1414, 3)
  assert.equal(q.text, 1414)
  assert.equal(q.textEstimate, 2000, '估算基准保留，便于对比')
  assert.equal(q.allIn, 1414 + PER_IMAGE + PER_IMAGE * 3)
})

test('buildTextManifest：带 artId / page / warnings / 实测 quote（B1+B5+B11）', () => {
  const m = buildTextManifest('BV1xx', { title: 't', duration: 100, pageNo: 25 }, [], {}, 888, null, {
    artId: 'BV1xx-p25',
    warnings: ['转写失败'],
  })
  assert.equal(m.schemaVersion, 2)
  assert.equal(m.artId, 'BV1xx-p25')
  assert.equal(m.page, 25)
  assert.deepEqual(m.warnings, ['转写失败'])
  assert.equal(m.quote.text, 888)
})

// ── B14：时间戳单调钳制（collect 层逻辑，这里验证等价算法）───────
test('时间戳回跳应被钳制为单调（B14）', () => {
  const raw = [{ start: 974 }, { start: 811 }, { start: 1200 }] // 16:14 之后回跳到 13:31
  let prev = 0
  const clamped = raw.map((s) => {
    const from = Math.max(Number(s.start) || 0, prev)
    prev = from
    return from
  })
  assert.deepEqual(clamped, [974, 974, 1200])
  for (let i = 1; i < clamped.length; i++) assert.ok(clamped[i] >= clamped[i - 1], '必须单调不减')
})