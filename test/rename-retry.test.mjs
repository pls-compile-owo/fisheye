// test/rename-retry.test.mjs — P0-1：Windows 瞬锁 EPERM 的 rename 退避重试
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renameWithRetry, sleepSync, writeJsonAtomic } from '../lib/util.mjs'

test('renameWithRetry：第一次就成功（不重试）', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fish-rr-'))
  const a = path.join(d, 'a.txt')
  const b = path.join(d, 'b.txt')
  fs.writeFileSync(a, 'x')
  assert.equal(renameWithRetry(a, b), true)
  assert.ok(fs.existsSync(b))
  fs.rmSync(d, { recursive: true, force: true })
})

test('renameWithRetry：EPERM 两次后成功（模拟杀软瞬锁）', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fish-rr-'))
  const a = path.join(d, 'a.txt')
  const b = path.join(d, 'b.txt')
  fs.writeFileSync(a, 'x')

  const orig = fs.renameSync
  let calls = 0
  fs.renameSync = (from, to) => {
    calls++
    if (calls <= 2) { const e = new Error('EPERM: operation not permitted'); e.code = 'EPERM'; throw e }
    return orig(from, to)
  }
  try {
    const ok = renameWithRetry(a, b, { delays: [1, 1, 1] })
    assert.equal(ok, true)
    assert.equal(calls, 3, '应在第 3 次成功')
    assert.ok(fs.existsSync(b))
  } finally {
    fs.renameSync = orig
    fs.rmSync(d, { recursive: true, force: true })
  }
})

test('renameWithRetry：EBUSY / EACCES 也重试', () => {
  for (const code of ['EBUSY', 'EACCES']) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fish-rr-'))
    const a = path.join(d, 'a.txt')
    const b = path.join(d, 'b.txt')
    fs.writeFileSync(a, 'x')
    const orig = fs.renameSync
    let calls = 0
    fs.renameSync = (from, to) => {
      calls++
      if (calls === 1) { const e = new Error(code); e.code = code; throw e }
      return orig(from, to)
    }
    try { assert.equal(renameWithRetry(a, b, { delays: [1] }), true, `${code} 应重试`) }
    finally { fs.renameSync = orig; fs.rmSync(d, { recursive: true, force: true }) }
  }
})

test('renameWithRetry：非瞬锁错误（ENOENT）立即抛出，不浪费重试', () => {
  const orig = fs.renameSync
  let calls = 0
  fs.renameSync = () => { calls++; const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e }
  try {
    assert.throws(() => renameWithRetry('a', 'b'), /ENOENT/)
    assert.equal(calls, 1, 'ENOENT 不应重试')
  } finally { fs.renameSync = orig }
})

test('renameWithRetry：重试耗尽后抛出最后的错误', () => {
  const orig = fs.renameSync
  let calls = 0
  fs.renameSync = () => { calls++; const e = new Error('EPERM'); e.code = 'EPERM'; throw e }
  try {
    assert.throws(() => renameWithRetry('a', 'b', { retries: 2, delays: [1, 1] }), /EPERM/)
    assert.equal(calls, 3, '1 次初始 + 2 次重试')
  } finally { fs.renameSync = orig }
})

test('sleepSync：不抛错且至少消耗一段时间', () => {
  const t0 = Date.now()
  sleepSync(20)
  assert.ok(Date.now() - t0 >= 10, '应至少睡 10ms')
})

test('sleepSync：0 / 负数不阻塞', () => {
  const t0 = Date.now()
  sleepSync(0)
  sleepSync(-5)
  assert.ok(Date.now() - t0 < 50)
})

test('writeJsonAtomic：走 renameWithRetry（EPERM 时能自愈）', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fish-rr-'))
  const f = path.join(d, 'm.json')
  const orig = fs.renameSync
  let calls = 0
  fs.renameSync = (from, to) => {
    calls++
    if (calls === 1) { const e = new Error('EPERM'); e.code = 'EPERM'; throw e }
    return orig(from, to)
  }
  try {
    writeJsonAtomic(f, { ok: 1 })
    assert.equal(calls, 2, '第一次 EPERM 后应重试成功')
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { ok: 1 })
  } finally {
    fs.renameSync = orig
    fs.rmSync(d, { recursive: true, force: true })
  }
})