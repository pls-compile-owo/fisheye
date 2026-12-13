// lib/auto-text.mjs — fast 文本模式（2.0 默认：只产文本证据，不渲染）
//
// 设计 00 §2.3/2.4：auto 默认只产「段卡片 + 字幕骨架 + 弹幕高光 + manifest + report.html」，
// 跳过全片场景检测（changeRate=null），不生成任何 jpg。画面只在第 2 批 render --plan 时按需渲染。
//
// 产出：
//   out/<id>-manifest.json  agent 看（schemaVersion 2，含 segments + evidence + quote）
//   out/<id>-plan.json      每段计划（段卡片 + 帧成本，供第 2 批 render --plan 用）
//   out/<id>-report.html    人类自检（设计 08 §11.2）
import fs from 'node:fs'
import path from 'node:path'
import { OUT, WS } from './env.mjs'
import { fmt, humanReportName } from './util.mjs'
import { collectSignals } from './collect.mjs'
import { makeSegments } from './segments.mjs'
import { AD_KEYWORD, adKeywordHits } from './signals/index.mjs'

// 0.5 重定后的报价（官方 Flash 上限；text 锚点不变）
export const PER_IMAGE = 1024
export const TEXT_ANCHOR = 2000

/**
 * 报价单（fast / standard 共用，B3 统一 schemaversion 的一部分）。
 * text 用实测值（B11：旧版写死 TEXT_ANCHOR，与实测差 20~30%），图片按单价估算。
 */
export function buildQuote(textTokens, segmentCount) {
  const text = Number(textTokens) || 0
  const rel = Number((PER_IMAGE / Math.max(text, 1)).toFixed(2))
  return {
    imageModel: 'flash',
    confidence: 'high',
    text,
    textEstimate: TEXT_ANCHOR,
    perImage: PER_IMAGE,
    coarse: { rel },
    fine: { rel, per: '段' },
    adaptive: { rel, per: '张' },
    lowconf: { rel, per: '张' },
    segmentCount,
    allIn: text + PER_IMAGE + PER_IMAGE * segmentCount,
    note: 'text 为实测值；图片单价为估算（每张 1024，与尺寸无关）',
    cached: false,
  }
}

/**
 * 字幕降级链（文本三级，设计 02 §3.1）：① 中文翻译轨 → ② 官方原文轨 → ③ whisper 转写台词 → ④ 都无 null。
 * 字幕带（burned-in band）是「图」不是「文本」，不在此函数内，由 buildEvidence 单独标 source='band'。
 * @param {object|null} official getOfficialSubs 返回（含 body + translated.body）
 * @param {Array<{from:number,content:string}>|null} transcriptLines whisper 转写台词
 * @param {string} [audioLang='zh'] 转写语言（--lang）
 * @returns {null | {lines: Array<{from,content}>, source: string, lang: string}}
 */
export function selectSubsLines(official, transcriptLines, audioLang = 'zh') {
  // S6：主轨已经「中文优先」（pickSubtitleTracks），直接用它。
  // 旧版这里优先 official.translated（中文翻译轨），在中文原声视频上会把中文退到翻译轨、
  // 主轨留英文；现在统一以 official.body 为准。
  if (official?.body?.length) {
    return { lines: official.body, source: 'official', lang: official.lan ?? 'unknown' }
  }
  if (transcriptLines?.length) {
    return { lines: transcriptLines, source: 'transcript', lang: audioLang ?? 'zh' }
  }
  return null
}

// 证据可用性（设计 01 §3.2：null ≠ 0，缺失给 confidence）
export function buildEvidence(ctx, subsSel) {
  const danmaku = ctx.danmaku ?? []
  const danmakuConf = danmaku.length < 20 ? 'low' : (danmaku.length / Math.max(1, ctx.duration)) < 0.05 ? 'low' : 'ok'
  return {
    subs: subsSel
      ? {
          source: subsSel.source,
          lang: subsSel.lang,
          chars: subsSel.lines.reduce((a, l) => a + String(l?.content ?? '').length, 0),
          confidence: 'ok',
          // S6：外文原文轨的语种（主轨是中文时才有）。null = 没有外文轨 / 主轨本身是外文
          originalLang: ctx.official?.original?.lan ?? null,
        }
      : ctx.hasSubs
        ? { source: 'band', confidence: 'ok', bandRatio: ctx.bandResult?.bandRatio ?? null }
        : { source: 'none', confidence: 'none' },
    danmaku: danmaku.length ? {
      available: true, count: danmaku.length,
      perMin: Number((danmaku.length / Math.max(1, ctx.duration) * 60).toFixed(1)),
      confidence: danmakuConf,
    } : { available: false, confidence: 'none' },
    frames: {
      coarse: { cost: PER_IMAGE },
      adaptive: { cost: PER_IMAGE, enabled: false },
      fine: { cost: PER_IMAGE },
    },
  }
}

// 文本 manifest（schemaVersion 2）
export function buildTextManifest(sourceId, ctx, segments, evidence, textTokens, visualRequest = null, extra = {}) {
  const { artId, warnings } = extra
  return {
    schemaVersion: 2,
    bvid: sourceId,
    artId: artId ?? sourceId,          // 产物 id（多P 带 -pN）
    page: ctx.pageNo ?? 1,
    title: ctx.title,
    duration: Math.round(ctx.duration),
    mode: 'fast',
    changeRate: null, // fast 档：类型判定/低置信帧不可用（设计 00 §2.3）
    evidence,
    segments,
    visualRequest, // 两源低置信时标记（非阻塞，设计 01 §3.6）
    textTokens,
    // 降级事件（B5）：转写失败 / 字幕请求失败 / 幻觉等，agent 直接读这个就知道哪里缺了
    warnings: warnings ?? [],
    quote: buildQuote(textTokens, segments.length),
  }
}

// plan.json：每段计划（第 2 批 render --plan 消费）
export function buildPlan(segments) {
  return segments.map((s) => ({
    i: s.i, from: s.from, to: s.to, dur: s.dur,
    subs: s.subs ? { lang: s.subs.lang, chars: s.subs.chars, confidence: s.subs.confidence } : null,
    danmaku: s.danmaku?.emotion ? { value: s.danmaku.emotion.value, level: s.danmaku.emotion.level } : null,
    lowActivity: s.lowActivity,
    needsFrames: s.needsFrames,
    frames: s.frames,
  }))
}

// visualTrack 三档配置（设计 01 §3.6：on / ask / off，默认 ask）
export function visualTrackConfig() {
  const v = process.env.FISHEYE_VISUAL_TRACK
  return ['on', 'ask', 'off'].includes(v) ? v : 'ask'
}

// visualRequest（非阻塞，设计 01 §3.6：两源低置信时标记，不渲染，等 agent 决定）
// fast 档 changeRate=null → type 无法判定，建议 coarse 兜底；有 typeInfo 且 confidence≥0.7 才建议 adaptive。
export function buildVisualRequest(segments, typeInfo = null, visualTrack = 'ask', perImage = PER_IMAGE) {
  const needs = (Array.isArray(segments) ? segments : []).filter((s) => s.needsFrames)
  if (!needs.length) return null
  if (visualTrack === 'off') return null

  const hasType = typeInfo?.type && typeInfo.confidence >= 0.7
  const frames = hasType ? suggestedFramesFor(typeInfo.type, needs.length) : needs.length
  return {
    reason: 'no-subs-no-danmaku',
    type: hasType ? typeInfo.type : null,
    confidence: hasType ? typeInfo.confidence : 0,
    suggestedTrack: hasType ? 'adaptive' : 'coarse',
    suggestedFrames: frames,
    costEstimate: frames * perImage,
    segments: needs.map((s) => s.i),
  }
}

function suggestedFramesFor(type, segCount) {
  // 按类型密度粗估（PPT 每页 / MV 密抽 / 录屏稀疏）
  const per = type === 'music' ? 6 : type === 'slides' ? 4 : type === 'screen' ? 2 : 2
  return Math.max(1, per * segCount)
}

// 运行报告（设计 08 §11.2：人类检查程序运行时用的唯一入口）
// 双位置输出：out/ 归档一份 + FISHEYE_HOME 根目录放一份中文名快捷入口（见 stageAutoText）
export function buildReport(input = {}) {
  const {
    artId, title, duration, mode = 'fast',
    segments = null,      // fast 模式
    chunks = null,        // standard 模式（拼图）
    evidence = null, coverage = null, warnings = [], transcriptStatus = null,
    textTokens = 0, quote = null, median = null,
  } = input
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const n = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'))

  // ── 成本 ────────────────────────────────────────────────────────
  const imgCount = mode === 'standard' && Array.isArray(chunks) ? chunks.length : 0
  const imgTokens = imgCount * PER_IMAGE
  const totalTokens = Number(textTokens || 0) + imgTokens

  // ── 产物完整性 ──────────────────────────────────────────────────
  const COV_LABEL = { subtitles: '字幕', danmaku: '弹幕', lowActivity: '低活跃', semantic: '语义', transcript: '转写', band: '字幕带' }
  const COV_MARK = { ok: '✓', noisy: '△', degenerate: '⚠', failed: '✗', err: '✗', skipped: '○', none: '—' }
  const covRows = coverage && typeof coverage === 'object'
    ? Object.entries(COV_LABEL).map(([k, label]) => {
      const c = coverage[k]
      const mark = COV_MARK[c?.s] ?? '—'
      const detail = c?.s === 'ok' && c.n != null ? `${c.n}` : (c?.reason ? esc(String(c.reason).slice(0, 60)) : '')
      return `<tr><td>${label}</td><td>${mark}</td><td>${detail}</td></tr>`
    }).join('\n')
    : ''

  // ── 降级警告 ────────────────────────────────────────────────────
  const warnBlock = (Array.isArray(warnings) && warnings.length)
    ? `<div class="warn"><b>⚠ 本次有 ${warnings.length} 条降级警告</b><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>`
    : ''

  // ── 内容表：fast 用段卡片，standard 用拼图清单 ───────────────
  let contentTitle = ''
  let contentTable = ''
  if (mode === 'standard' && Array.isArray(chunks)) {
    contentTitle = `拼图清单（${chunks.length} 张）`
    const rows = chunks.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(String(c.from ?? '') )}</td><td>${esc(String(c.to ?? ''))}</td><td>${esc(String(c.sheet ?? '').split(/[\\/]/).pop())}</td><td>${Array.isArray(c.cells) ? c.cells.length : '—'}</td></tr>`).join('\n')
    contentTable = `<table><tr><th>#</th><th>起</th><th>止</th><th>文件</th><th>帧数</th></tr>${rows}</table>`
  } else if (Array.isArray(segments)) {
    contentTitle = `段卡片（${segments.length} 段）`
    const rows = segments.map((s) => {
      const head = s.subs?.head?.text ?? '(无字幕)'
      const dm = s.danmaku?.emotion ? `${s.danmaku.emotion.value}(${s.danmaku.emotion.level})` : '—'
      const subEmo = s.subsEmotion ? `${s.subsEmotion.value}(${s.subsEmotion.level})` : '—'
      const flags = `${s.lowActivity ? '低活跃 ' : ''}${s.needsFrames ? '需读图' : ''}`.trim()
      return `<tr><td>${s.i + 1}</td><td>${fmt(s.from)}-${fmt(s.to)}</td><td>${esc(head)}</td><td>${esc((s.subs?.keywords ?? []).join('、'))}</td><td>${subEmo}</td><td>${dm}</td><td>${flags}</td></tr>`
    }).join('\n')
    contentTable = `<table><tr><th>#</th><th>时间</th><th>字幕骨架</th><th>关键词</th><th>字幕情绪</th><th>弹幕情绪</th><th>标记</th></tr>${rows}</table>`
  }

  // ── 下一步建议 ──────────────────────────────────────────────────
  const nextSteps = mode === 'standard'
    ? [
      `想看某段画面：<code>node fisheye.mjs render ${esc(artId ?? '')} --track algorithm --segments 1,3</code>`,
      '本报告与 out/ 里的 manifest.json 是同一份数据的两种视图',
    ]
    : [
      `需要画面：<code>node fisheye.mjs render ${esc(artId ?? '')} --track coarse</code>（全片 1~2 张）`,
      `只要某段：<code>node fisheye.mjs render ${esc(artId ?? '')} --track algorithm --segments 3,7</code>`,
      '完整结构化数据见同目录 manifest.json',
    ]

  const subsE = evidence?.subs ?? null
  const dmE = evidence?.danmaku ?? null

  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>${esc(title)} · 运行报告</title>
<style>
:root{--fg:#1f2328;--dim:#656d76;--line:#d0d7de;--bg:#fff;--warnbg:#fff8e6;--warnline:#d4a72c;--ok:#1a7f37}
@media (prefers-color-scheme:dark){:root{--fg:#e6edf3;--dim:#8b949e;--line:#30363d;--bg:#0d1117;--warnbg:#2b2213;--warnline:#d4a72c;--ok:#3fb950}}
body{font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;margin:0;padding:2rem;max-width:1100px;margin:0 auto;background:var(--bg);color:var(--fg);line-height:1.6}
h1{font-size:1.35rem;margin:0 0 .3rem}
.meta{color:var(--dim);font-size:.9rem;margin-bottom:1.6rem}
.cost{display:flex;gap:1.2rem;flex-wrap:wrap;margin:1rem 0 1.6rem}
.cost div{flex:1;min-width:150px;border:1px solid var(--line);border-radius:8px;padding:.8rem 1rem}
.cost .k{color:var(--dim);font-size:.82rem}
.cost .v{font-size:1.5rem;font-weight:600;margin-top:.2rem}
.cost .v small{font-size:.8rem;font-weight:400;color:var(--dim)}
table{border-collapse:collapse;width:100%;margin:.6rem 0 1.6rem}
td,th{border:1px solid var(--line);padding:6px 10px;font-size:.88rem;text-align:left;vertical-align:top}
th{background:rgba(127,127,127,.08);font-weight:600}
.warn{background:var(--warnbg);border:1px solid var(--warnline);border-radius:8px;padding:.8rem 1rem;margin:1rem 0}
.warn ul{margin:.5rem 0 0;padding-left:1.3rem}
h2{font-size:1.05rem;margin:1.8rem 0 .4rem;padding-top:1rem;border-top:1px solid var(--line)}
code{background:rgba(127,127,127,.12);padding:.1rem .35rem;border-radius:4px;font-size:.85rem}
.next li{margin:.3rem 0}
</style></head><body>
<h1>${esc(title)}</h1>
<div class="meta">${esc(artId ?? '')} · 时长 ${fmt(duration ?? 0)} · 模式 ${mode === 'standard' ? '完整（含拼图）' : '纯文本'} · ${new Date().toLocaleString('zh-CN')}</div>

<div class="cost">
  <div><div class="k">文本证据</div><div class="v">${n(textTokens)}<small> token</small></div></div>
  <div><div class="k">图片</div><div class="v">${imgCount ? n(imgCount) : '0'}<small> 张${imgCount ? ` = ${n(imgTokens)} token` : ''}</small></div></div>
  <div><div class="k">本次合计</div><div class="v">${n(totalTokens)}<small> token</small></div></div>
</div>

${warnBlock}

<h2>产物完整性</h2>
${covRows ? `<table><tr><th>信号源</th><th></th><th>数量 / 说明</th></tr>${covRows}</table>` : '<p class="meta">（无 completeness 数据）</p>'}

<h2>证据可用性</h2>
<ul>
<li>字幕：${subsE ? (subsE.source === 'none' ? '无' : `${esc(subsE.source)}（${n(subsE.chars)} 字，${esc(subsE.lang)}）`) : '—'}${subsE ? `，置信度 ${esc(subsE.confidence)}` : ''}</li>
<li>弹幕：${dmE ? (dmE.available ? `${n(dmE.count)} 条（${dmE.perMin}/分钟）` : '无') : '—'}${dmE ? `，置信度 ${esc(dmE.confidence)}` : ''}</li>
<li>转写状态：${transcriptStatus ? `${esc(transcriptStatus.status)}${transcriptStatus.reason ? `（${esc(transcriptStatus.reason)}）` : ''}` : '—'}</li>
</ul>

<h2>${contentTitle || '内容'}</h2>
${contentTable || '<p class="meta">（本次无段/拼图数据）</p>'}

${median ? `<p class="meta">全片情绪中位数：字幕 ${median.subs} / 弹幕 ${median.danmaku}</p>` : ''}

<h2>下一步</h2>
<ul class="next">${nextSteps.map((s) => `<li>${s}</li>`).join('')}</ul>
</body></html>`
}

/**
 * fast 文本模式主入口。默认只产文本，不抽帧、不生成 jpg。
 */
export async function stageAutoText(source, opts = {}) {
  const ctx = await collectSignals(source, { ...opts, fast: true })
  const { fullDuration, duration, official, transcriptLines, danmaku, lowActivitySegs, adHits: ctxAdHits, semantic, artId, warnings } = ctx

  // 字幕降级链（文本三级，设计 02 §3.1）；字幕带（band）在 buildEvidence 里单独标 source
  const subsSel = selectSubsLines(official, transcriptLines, opts.audioLang)
  const subsLines = subsSel?.lines ?? null

  // 低活跃段 + 广告词命中（collectSignals 已产出，用平台的 adKeywords 词库）
  const lowSegs = lowActivitySegs ?? []
  const adHits = ctxAdHits ?? []
  const adKeyword = source?.adDetector?.adKeywords ?? AD_KEYWORD

  const { segments, median, textTokens } = makeSegments({
    duration, subsLines, danmaku, adKeywordHits: adHits,
    semanticShifts: semantic?.segments ?? null,
    lowActivitySegs: lowSegs,
    adKeyword,
  })

  const evidence = buildEvidence(ctx, subsSel)
  // fast 档 changeRate=null → typeInfo 传 null（类型判定留给 standard/render 阶段）
  const visualRequest = buildVisualRequest(segments, null, visualTrackConfig(), PER_IMAGE)
  const manifest = buildTextManifest(source.id, ctx, segments, evidence, textTokens, visualRequest, { artId, warnings })
  const plan = buildPlan(segments)
  const report = buildReport({
    artId: artId ?? source.id,
    title: ctx.title,
    duration,
    mode: 'fast',
    segments,
    evidence,
    coverage: ctx.coverage,
    warnings,
    transcriptStatus: ctx.transcriptStatus,
    textTokens,
    quote: manifest.quote,
    median,
  })

  const id = artId ?? source.id
  const base = path.join(OUT, `${id}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(`${base}-manifest.json`, JSON.stringify(manifest, null, 2), 'utf8')
  fs.writeFileSync(`${base}-plan.json`, JSON.stringify(plan, null, 2), 'utf8')
  // 报告双位置（设计 08：人类检查运行时用的入口）：
  //   · out/ 里归档一份（<id>-report.html，机器/脚本习惯读这里）
  //   · 数据目录根放一份中文名，打开 FISHEYE_HOME 就能直接点开
  const archiveReport = `${base}-report.html`
  const humanReport = path.join(WS, humanReportName(id))
  fs.writeFileSync(archiveReport, report, 'utf8')
  try { fs.writeFileSync(humanReport, report, 'utf8') } catch (e) {
    console.error(`[报告] 根目录副本写入失败（不影响 out/ 归档）：${String(e?.message ?? e).slice(0, 80)}`)
  }

  // 设计 08 §11.7：stdout 给 agent（重定向时只拿路径），人类提示走 stderr
  console.error(`\n=== 完成（fast 文本模式，未渲染任何画面）===`)
  console.error(`只读文本 ≈ ${textTokens} token（${segments.length} 段骨架）`)
  for (const s of segments.slice(0, 3)) {
    console.error(`  段 ${s.i + 1} ${fmt(s.from)}-${fmt(s.to)}  ${s.subs?.head?.text ?? '(无字幕)'}`)
  }
  if (segments.length > 3) console.error(`  … 共 ${segments.length} 段`)
  // B5：降级事件必须让人看见（不能只埋在 coverage 里）
  if (warnings?.length) {
    console.error(`\n[⚠ 本集有 ${warnings.length} 条降级警告]`)
    for (const w of warnings) console.error(`  · ${w}`)
  }
  // 成本一行给人看（stderr）
  console.error(`本次成本 ≈ ${textTokens} token（图片按需，未渲染）`)
  // 报告双位置：人类入口（根目录中文名）+ 归档
  console.error(`\n📄 运行报告（人看）：${humanReport}`)
  console.error(`   归档副本：${archiveReport}`)
  console.log(`MANIFEST: ${base}-manifest.json`)
  console.log(`PLAN: ${base}-plan.json`)
  console.log(`REPORT: ${archiveReport}`)
  console.log(`REPORT_HUMAN: ${humanReport}`)

  // 成功完成：清掉上次的失败标记（P0-2）——它只用于标识「本次失败、产物不可信」
  try { fs.unlinkSync(path.join(OUT, `${id}.failed.json`)) } catch {}

  return { segments, textTokens, manifest, plan, report, duration, humanReport }
}
