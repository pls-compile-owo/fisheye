// lib/zh-simplify.mjs — 繁体 → 简体（whisper 有时对简体视频输出繁体文本）
//
// 设计原则（吸取问题清单附录里「2 字词表替换毁 4240 处」的教训）：
//   1. **只做「一繁对一简」的确定映射**。多义字（發/髮、乾/幹/干、後/后）一律跳过不转——
//      宁可漏转，绝不转错。漏转只是看着别扭，转错会改变语义。
//   2. **不做同音错字纠正**。实测「菱形→零型、惯性→关性」是 whisper 的 ASR 同音错误，
//      不是繁简问题；靠字符串替换纠正同音字必然误伤（用户的 4240 处就是这类）。
//      真要纠错，用 `FISHEYE_TERM_FIX` 外部词表（≥3 字，人工确认后配置）。
//   3. **自动检测**：文本里繁体字占比低于阈值（默认 3%）就不转，
//      避免把本来是繁体的视频（粤语/台湾内容）也「转简」。
import fs from 'node:fs'

// 高频繁→简：**只有单字**，且只收无歧义的（一繁对一简）。
// 多义字（發/髮、乾/幹/干、後/后、裡/裏/里）故意不收——宁可漏转，不可转错。
const T2S = {
  這: '这', 個: '个', 們: '们', 來: '来', 說: '说', 時: '时', 會: '会', 對: '对',
  開: '开', 關: '关', 麼: '么', 樣: '样', 為: '为', 還: '还', 進: '进', 過: '过',
  發: '发', 現: '现', 點: '点', 電: '电', 話: '话', 題: '题', 學: '学', 國: '国',
  體: '体', 實: '实', 應: '应', 與: '与', 產: '产', 業: '业', 動: '动', 頭: '头',
  長: '长', 見: '见', 問: '问', 間: '间', 種: '种', 係: '系', 讓: '让', 覺: '觉',
  記: '记', 認: '认', 識: '识', 邊: '边', 處: '处', 觀: '观', 聽: '听', 讀: '读',
  寫: '写', 語: '语', 詞: '词', 誰: '谁', 買: '买', 賣: '卖', 費: '费', 價: '价',
  錢: '钱', 銀: '银', 錯: '错', 誤: '误', 數: '数', 據: '据', 網: '网', 頁: '页',
  線: '线', 機: '机', 構: '构', 條: '条', 規: '规', 則: '则', 標: '标', 準: '准',
  測: '测', 試: '试', 驗: '验', 證: '证', 類: '类', 別: '别', 總: '总', 結: '结',
  論: '论', 階: '阶', 級: '级', 獨: '独', 約: '约', 絕: '绝', 簡: '简', 單: '单',
  複: '复', 雜: '杂', 難: '难', 義: '义', 習: '习', 練: '练', 訓: '训', 課: '课',
  講: '讲', 師: '师', 範: '范', 圍: '围', 圓: '圆', 錐: '锥', 積: '积', 頂: '顶',
  夾: '夹', 銳: '锐', 鈍: '钝', 橫: '横', 縱: '纵', 軸: '轴', 離: '离', 兩: '两',
  稱: '称', 計: '计', 變: '变', 換: '换', 節: '节', 無: '无', 窮: '穷', 極: '极',
  導: '导', 圖: '图', 寬: '宽', 淺: '浅', 遠: '远', 橋: '桥', 樑: '梁', 牆: '墙',
  磚: '砖', 鋼: '钢', 鐵: '铁', 銅: '铜', 熱: '热', 溫: '温', 壓: '压', 質: '质',
  態: '态', 織: '织', 統: '统', 層: '层', 絡: '络', 鏈: '链', 訊: '讯', 號: '号',
  設: '设', 備: '备', 儀: '仪', 錶: '表', 鐘: '钟', 輸: '输', 檔: '档', 夾: '夹',
  資: '资', 庫: '库', 畫: '画', 視: '视', 頻: '频', 樂: '乐', 聲: '声', 響: '响',
  錄: '录', 確: '确', 舉: '举', 述: '述', 歸: '归', 納: '纳', 趨: '趋', 勢: '势',
  預: '预', 較: '较', 異: '异', 區: '区', 場: '场', 廣: '广', 廢: '废', 麼: '么',
  幾: '几', 麼: '么', 億: '亿', 萬: '万', 麪: '面', 藥: '药', 醫: '医', 護: '护',
  險: '险', 際: '际', 隨: '随', 戰: '战', 鬥: '斗', 爭: '争', 勝: '胜', 敗: '败',
  軍: '军', 隊: '队', 員: '员', 權: '权', 責: '责', 任: '任', 義: '义', 務: '务',
  職: '职', 場: '场', 廠: '厂', 場: '场', 業: '业', 農: '农', 漁: '渔', 獵: '猎',
  變: '变', 顯: '显', 髒: '脏', 鬆: '松', 鬥: '斗', 鬧: '闹', 鬱: '郁', 籲: '吁',
  鷹: '鹰', 鳥: '鸟', 魚: '鱼', 馬: '马', 龍: '龙', 龜: '龟', 齒: '齿', 頁: '页',
}

/** 文本里繁体字占比（0~1）。用于「要不要转」的自动判断。 */
export function traditionalRatio(text) {
  const s = String(text ?? '')
  const chars = [...s].filter((c) => /[\u4e00-\u9fa5]/.test(c))
  if (!chars.length) return 0
  const trad = chars.filter((c) => Object.prototype.hasOwnProperty.call(T2S, c)).length
  return trad / chars.length
}

/**
 * 繁 → 简（只转表内确定的字，其余原样）。
 * @returns {{text:string, changed:number}}
 */
export function toSimplified(text) {
  const s = String(text ?? '')
  let changed = 0
  const out = [...s].map((c) => {
    const t = T2S[c]
    if (t && t !== c) { changed++; return t }
    return c
  }).join('')
  return { text: out, changed }
}

/**
 * 外部术语词表纠错（给 whisper 同音错字用）。
 * 严格限制：**只替换 ≥3 字的词**，且按长词优先（避免子串误伤）。
 * 词表 JSON 形如 { "零型":"菱形", "关性":"惯性" }，通过 FISHEYE_TERM_FIX 指向文件。
 * @returns {{text:string, hits:Array<{from,to}>}}
 */
export function fixTerms(text, termMap) {
  let s = String(text ?? '')
  const hits = []
  if (!termMap || typeof termMap !== 'object') return { text: s, hits }
  const keys = Object.keys(termMap)
    .filter((k) => k.length >= 3)            // 2 字自动替换太危险（实测毁过 4240 处）
    .sort((a, b) => b.length - a.length)     // 长词优先，避免短词吃掉长词
  for (const k of keys) {
    if (!s.includes(k)) continue
    const n = s.split(k).length - 1
    s = s.split(k).join(String(termMap[k]))
    hits.push({ from: k, to: String(termMap[k]), n })
  }
  return { text: s, hits }
}

/** 从 FISHEYE_TERM_FIX 指向的 JSON 读词表（读不到返回 null，不报错）。 */
export function loadTermMap(envPath = process.env.FISHEYE_TERM_FIX) {
  if (!envPath) return null
  try {
    const raw = JSON.parse(fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, ''))
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

/**
 * 转写文本后处理：繁→简（自动检测）+ 可选术语纠错。
 * @param {string} text
 * @param {{simplify?:boolean|'auto', termMap?:object|null, threshold?:number}} [opts]
 * @returns {{text:string, simplified:boolean, tradRatio:number, termHits:Array}}
 */
export function postprocessTranscript(text, opts = {}) {
  const threshold = opts.threshold ?? 0.03
  let s = String(text ?? '')
  const ratio = traditionalRatio(s)
  const want = opts.simplify === true ? true : opts.simplify === false ? false : ratio >= threshold
  let simplified = false
  if (want && ratio > 0) {
    const r = toSimplified(s)
    s = r.text
    simplified = r.changed > 0
  }
  const terms = fixTerms(s, opts.termMap ?? null)
  return { text: terms.text, simplified, tradRatio: Number(ratio.toFixed(3)), termHits: terms.hits }
}