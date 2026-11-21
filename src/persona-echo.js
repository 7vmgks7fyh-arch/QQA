// 照搬人设台词的识别（纯函数，方便单测）。
//
// ── 背景（2026-11-10）──────────────────────────────────────────────────────
// 人设卡里带引号的示例台词（「你今天回来晚了十七分钟，我数着呢」这一类）是给模型
// 体会语气用的，但模型很容易把原句直接发出去，而且一发再发 —— 主人的禁用语清单里
// 那几十条「我数着呢」「这话我收下了」多半就是这么攒出来的。
// 在提示词里写"不要照搬"只能减轻；这里在发送前做一次确定性的比对。
//
// ── 判定 ──────────────────────────────────────────────────────────────────
//   · 只认人设卡里**引号内**的句子（「…」或“…”），那才是"示例台词"；
//     卡里的普通描述（爱吃什么、养了什么）她照着说是应该的，不拦
//   · 去掉标点和空白后比较：要发的话里连续 8 个字和某句台词相同，就算照搬；
//     台词本身不足 8 个字的，要整句都出现才算
//   · 太短的台词（不足 6 个字，如"哼，就这？"）不参与 —— 那是日常口头语，拦了会误伤

const MIN_SAMPLE = 6;   // 少于这么多字的台词不参与比对
const MIN_RUN = 8;      // 连续相同这么多字算照搬

/** 去掉标点、空白、省略号，只留字（比较用）。 */
export function normalizeForEcho(text) {
  return String(text ?? '').replace(/[^\p{L}\p{N}]/gu, '');
}

let cacheKey = null;
let cacheValue = [];

/**
 * 从人设文本里取出引号内的示例台词。
 * @returns {Array<{ raw: string, norm: string }>}
 */
export function extractSampleLines(roleText) {
  const text = String(roleText ?? '');
  if (text === cacheKey) return cacheValue;
  const out = [];
  const seen = new Set();
  const re = /「([^「」\n]{2,160})」|“([^“”\n]{2,160})”/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const raw = (m[1] ?? m[2] ?? '').trim();
    const norm = normalizeForEcho(raw);
    if (norm.length < MIN_SAMPLE || seen.has(norm)) continue;
    seen.add(norm);
    out.push({ raw, norm });
  }
  cacheKey = text;
  cacheValue = out;
  return out;
}

/**
 * 这条要发的话是不是照搬了某句示例台词。
 * @returns {string|null} 被照搬的那句台词原文；没有则 null
 */
export function findPersonaEcho(message, samples) {
  const msg = normalizeForEcho(message);
  if (!msg || !Array.isArray(samples) || !samples.length) return null;
  for (const s of samples) {
    if (!s?.norm) continue;
    if (s.norm.length <= MIN_RUN) {
      if (msg.includes(s.norm)) return s.raw;
      continue;
    }
    if (msg.length < MIN_RUN) continue;
    for (let i = 0; i + MIN_RUN <= s.norm.length; i++) {
      if (msg.includes(s.norm.slice(i, i + MIN_RUN))) return s.raw;
    }
  }
  return null;
}

/**
 * 把一批要发的话分成"能发的"和"照搬台词的"。
 * @returns {{ kept: string[], echoed: Array<{ message: string, sample: string }> }}
 */
export function splitPersonaEchoes(messages, roleText) {
  const list = Array.isArray(messages) ? messages : [];
  const samples = extractSampleLines(roleText);
  if (!samples.length) return { kept: list.slice(), echoed: [] };
  const kept = [];
  const echoed = [];
  for (const m of list) {
    const sample = findPersonaEcho(m, samples);
    if (sample) echoed.push({ message: String(m), sample });
    else kept.push(m);
  }
  return { kept, echoed };
}
