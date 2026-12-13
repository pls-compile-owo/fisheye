// test/zh-simplify.test.mjs — 繁→简 / 术语纠错 / 转写后处理（B7）
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { traditionalRatio, toSimplified, fixTerms, loadTermMap, postprocessTranscript } from '../lib/zh-simplify.mjs'

test('toSimplified：高频繁体字转简体', () => {
  const r = toSimplified('這個問題我們來說明')
  assert.equal(r.text, '这个问题我们来说明')
  assert.ok(r.changed > 0)
})

test('toSimplified：简体文本原样返回（changed=0）', () => {
  const r = toSimplified('这个问题我们来说明')
  assert.equal(r.changed, 0)
  assert.equal(r.text, '这个问题我们来说明')
})

test('toSimplified：多义字故意不转（保留原字，宁可漏转不可转错）', () => {
  // 「後」是多义字（後/后合并）故意不收 → 保留；「來」确定 → 转
  const r = toSimplified('後來')
  assert.equal(r.text, '後来')
  assert.equal(r.changed, 1)
})

test('traditionalRatio：纯繁体占比高', () => {
  assert.ok(traditionalRatio('這個問題我們來說明') > 0.5)
})

test('traditionalRatio：纯简体占比 0', () => {
  assert.equal(traditionalRatio('这个问题我们来说明'), 0)
})

test('traditionalRatio：空文本/无中文 → 0', () => {
  assert.equal(traditionalRatio(''), 0)
  assert.equal(traditionalRatio('hello world'), 0)
})

test('fixTerms：≥3 字词才替换（2 字跳过，吸取 4240 处教训）', () => {
  const map = { 零型: '菱形', 关性: '惯性', 长荣: '长相' } // 全是 2 字
  const r = fixTerms('这种零型结构的关性', map)
  assert.equal(r.hits.length, 0, '2 字词一律不自动替换')
  assert.equal(r.text, '这种零型结构的关性')
})

test('fixTerms：3 字词正常替换并计数', () => {
  const r = fixTerms('这个是零型式的东西，零型式很重要', { 零型式: '菱形式' })
  assert.equal(r.hits.length, 1)
  assert.equal(r.hits[0].n, 2)
  assert.equal(r.text, '这个是菱形式的东西，菱形式很重要')
})

test('fixTerms：长词优先（避免短词吃掉长词）', () => {
  const r = fixTerms('惯性参考系', { 惯性参: 'X', 惯性参考系: 'Y' })
  assert.equal(r.text, 'Y', '长词应优先匹配')
})

test('fixTerms：空词表/无效输入不炸', () => {
  assert.doesNotThrow(() => fixTerms('abc', null))
  assert.equal(fixTerms('abc', null).text, 'abc')
  assert.equal(fixTerms('abc', {}).text, 'abc')
})

test('loadTermMap：无环境变量 → null', () => {
  assert.equal(loadTermMap(undefined), null)
})

test('loadTermMap：坏 JSON → null（不抛错）', () => {
  const f = path.join(os.tmpdir(), `bad-terms-${Date.now()}.json`)
  fs.writeFileSync(f, '{not json')
  try { assert.equal(loadTermMap(f), null) } finally { fs.rmSync(f, { force: true }) }
})

test('loadTermMap：正常 JSON → 对象', () => {
  const f = path.join(os.tmpdir(), `ok-terms-${Date.now()}.json`)
  fs.writeFileSync(f, JSON.stringify({ 零型式: '菱形式' }))
  try { assert.deepEqual(loadTermMap(f), { 零型式: '菱形式' }) } finally { fs.rmSync(f, { force: true }) }
})

test('postprocessTranscript：auto 模式下繁体占比高才转', () => {
  const r = postprocessTranscript('這個問題我們來說明')
  assert.equal(r.simplified, true)
  assert.equal(r.text, '这个问题我们来说明')
})

test('postprocessTranscript：auto 模式下简体不转', () => {
  const r = postprocessTranscript('这个问题我们来说明')
  assert.equal(r.simplified, false)
})

test('postprocessTranscript：simplify=false 强制不转', () => {
  const r = postprocessTranscript('這個問題', { simplify: false })
  assert.equal(r.simplified, false)
  assert.equal(r.text, '這個問題')
})

test('postprocessTranscript：simplify=true 强制转', () => {
  const r = postprocessTranscript('這個', { simplify: true })
  assert.equal(r.text, '这个')
})

test('postprocessTranscript：术语纠错与繁简可叠加', () => {
  const r = postprocessTranscript('這個零型式的問題', { termMap: { 零型式: '菱形式' } })
  assert.equal(r.text, '这个菱形式的问题')
  assert.equal(r.termHits.length, 1)
})