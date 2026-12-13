// 通用工具：时间格式化、参数解析、文件头探测
import fs from 'node:fs'
import path from 'node:path'
import { t, getLang } from './i18n.mjs'

// 时长格式化：超过 1 小时显示 01:05:30，否则 MM:SS

export const fmt = (s) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const mm = String(m).padStart(2, '0')
  const ss = String(sec).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}
// Windows 文件名不能带冒号，落盘用秒数

export const fsec = (s) => String(Math.round(s)).padStart(4, '0')

// 从 JPEG 头读尺寸（沙箱禁管道，不能用 ffprobe 捕获输出）

export function jpegSize(file) {
  try {
    const b = fs.readFileSync(file)
    let i = 2
    while (i < b.length - 8) {
      if (b[i] !== 0xFF) { i++; continue }
      const marker = b[i + 1]
      const len = (b[i + 2] << 8) | b[i + 3]
      if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] }
      }
      i += 2 + len
    }
  } catch {}
  return null
}

// 参数校验（在 CLI 分发处用；Number('')===0、Infinity、NaN 都要挡掉）

export const fail = (msg) => {
  console.error(`${t('err.argPrefix')}${msg}`)
  process.exit(2)
}

export const num = (v, name, { min, max } = {}) => {
  const n = Number(v)
  if (v === '' || !Number.isFinite(n)) fail(t('err.num.notNumber', { name, value: JSON.stringify(v) }))
  if (min !== undefined && n < min) fail(t('err.num.min', { name, min, n }))
  if (max !== undefined && n > max) fail(t('err.num.max', { name, max, n }))
  return n
}

export const gridStr = (v) => {
  const s = String(v ?? '3x3').toLowerCase()
  if (!/^[1-9]x[1-9]$/.test(s)) fail(t('err.grid.format', { value: JSON.stringify(v) }))
  return s
}
// 时间参数：支持 330（秒）/ 5:30 / 1:05:30

export const parseTime = (v, name) => {
  if (v === null || v === undefined || v === '') return null
  const s = String(v).trim()
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s)
  const parts = s.split(':')
  if (parts.length < 2 || parts.length > 3) fail(t('err.time.format', { name, value: JSON.stringify(v) }))
  const nums = parts.map(Number)
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) fail(t('err.time.invalid', { name, value: JSON.stringify(v) }))
  return parts.length === 2 ? nums[0] * 60 + nums[1] : nums[0] * 3600 + nums[1] * 60 + nums[2]
}

export const pageNum = (v) => {
  if (v === null || v === undefined || v === '') return 1
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1 || n > 200) fail(t('err.page.range', { value: JSON.stringify(v) }))
  return n
}

// 产物 id：多P 视频的产物名必须带 -pN，否则同一 BV 的不同分P会互相覆盖（静默丢数据）
// 注意：source.id 本身保持 bvid 不变（缓存 mp4 名 `${id}-p${pageNo}.mp4` 依赖它，不能再加后缀）
export const artId = (sourceId, pageNo) => (pageNo && Number(pageNo) > 1 ? `${sourceId}-p${Number(pageNo)}` : sourceId)

/** 人类运行报告的文件名：跟随 FISHEYE_LANG（中文环境用中文名，英文环境用英文名） */
export function humanReportName(id) {
  return getLang() === 'en' ? `${id}-run-report.html` : `${id}-运行报告.html`
}

/**
 * 安全删除：删除失败只告警，不中断主流程。
 * 只用于「临时产物清理」（抽帧临时目录等）——删不掉最多多占磁盘。
 * 用户数据删除（`clean --yes`）不要用这个：那种失败必须让用户看见并报错。
 * @returns {boolean} 是否删掉了
 */
export function safeRm(p, opts = {}) {
  try {
    fs.rmSync(p, { recursive: true, force: true, ...opts })
    return true
  } catch (e) {
    // 宿主环境可能装删除守卫（如 safe-delete：批量删除 >N 个文件要二次确认），
    // 抛错时不能让它终止整条采集流程——临时帧删不掉只是多占磁盘
    console.warn(`[警告] 临时文件删除失败（已忽略，不影响结果）：${String(p).slice(-60)} — ${String(e?.message ?? e).slice(0, 80)}`)
    return false
  }
}

/**
 * 同步 sleep（零依赖，不阻塞事件循环以外的任何东西——调用点都在同步写盘路径上）。
 */
export function sleepSync(ms) {
  if (!(ms > 0)) return
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    // 极少数环境不支持 SharedArrayBuffer：退化成忙等（最多几秒）
    const end = Date.now() + ms
    while (Date.now() < end) { /* spin */ }
  }
}

// Windows 上「刚写完的文件」会被杀软 / 文件监视器 / 索引器短暂持锁，
// rename 报 EPERM / EBUSY / EACCES（实测：连续 7 集下载全挂在 rename 上）。
// 这类错误几秒内会自己消失，退避重试即可；非瞬锁错误（ENOENT/ENOSPC…）直接抛。
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

/**
 * rename 带退避重试。
 * @param {string} from 源
 * @param {string} to 目标
 * @param {{retries?:number, delays?:number[]}} [opts]
 * @returns {boolean} 成功为 true（失败会抛最后一个错误）
 */
export function renameWithRetry(from, to, opts = {}) {
  const delays = opts.delays ?? [200, 400, 800, 1600, 2000]
  const retries = opts.retries ?? delays.length
  let lastErr
  for (let i = 0; i <= retries; i++) {
    try {
      fs.renameSync(from, to)
      return true
    } catch (e) {
      lastErr = e
      if (!TRANSIENT_RENAME_CODES.has(e?.code)) throw e
      if (i === retries) break
      sleepSync(delays[Math.min(i, delays.length - 1)])
    }
  }
  throw lastErr
}

/**
 * 原子写 JSON：同目录临时文件 → rename（rename 带 EPERM 退避重试）。
 * 进程在写 manifest 时被杀（磁盘满 / OOM / 手动 kill）不会留下半截 JSON——
 * 否则断点续跑会把半截文件当成「已完成」跳过，那一集就静默空了。
 */
export function writeJsonAtomic(file, obj) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`)
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8')
    renameWithRetry(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

// 统一取视频元信息（带超时 + code 校验；之前三处各自 fetch，有的没查 code）
