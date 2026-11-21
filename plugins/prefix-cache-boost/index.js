// 缓存稳定优化（确定性型 / plugins/）
//
// 目标：拉长两次运行之间「字节完全一致」的提示词前缀，让支持前缀缓存的
// 厂商（DeepSeek / Qwen / GLM 等）把大头按缓存价计费。
//
// 核心 prompt.js 已把【记忆】+【已读信息】做成跨轮锚点。本插件只做钩子侧补强：
//   ① 用户提示：把易变的【可用表情包】挪到锚点之后（未读之前），避免表情轮换
//      在前缀很靠前的位置打断缓存；【记忆】绝不挪动（挪了会毁锚点）。
//   ② 表情包段短时冻结：同一会话在冻结窗口内复用上一次发出的表情包清单字节。
//   ③ 系统提示：把「视频/抽帧」类技能段统一成固定文案并钉在末尾，去掉中段抖动。
//
// 钩子约定：before-llm-messages 拿到的是同一数组引用，允许原地改；5 秒超时；
// 出错只记日志，绝不拖垮对话。

const DEFAULTS = {
  enabled: true,
  moveStickers: true,
  freezeStickers: true,
  stickerFreezeMin: 60,
  stabilizeVideo: true
};

const VIDEO_RULE = [
  '▸ 视频理解',
  '你看到的视频画面是抽帧截图，不是连续视频：帧与帧之间发生的事你看不到。描述时用「看起来」「某一帧里」这类措辞，不要断言中间的连续过程。GIF 动图若带帧序号/秒数，可结合多帧描述动作，但仍不要编造没抽到的细节。'
].join('\n');

/** 匹配【可用技能】里视频/抽帧相关的 ▸ 段（整段到下一个 ▸ 或【…】或文末）。 */
const VIDEO_SECTION_RE = /(?:^|\n)▸[^\n]*(?:视频理解|抽帧|逐帧侦探|视频画面)[^\n]*\n[\s\S]*?(?=(?:\n▸ |\n【|$))/g;

let api = null;
/** chatKey → { text, until }：冻结期内复用同一份表情包清单字节。 */
const stickerFreeze = new Map();

function cfg() {
  const raw = (api && typeof api.config === 'function' ? api.config() : null) || {};
  return { ...DEFAULTS, ...raw };
}

function headingAt(text, label) {
  let i = text.indexOf(label);
  while (i >= 0 && i > 0 && text[i - 1] !== '\n') {
    i = text.indexOf(label, i + label.length);
  }
  return i;
}

/** 下一个以【…】开头的段起点；找不到则返回 text.length。 */
function nextSectionAt(text, from) {
  const re = /\n【[^】]+】/g;
  re.lastIndex = Math.max(0, from);
  const m = re.exec(text);
  return m ? m.index + 1 : text.length; // +1 跳过前导 \n，指向【
}

/**
 * 抽出「从 label 起至下一段【…】之前」的整段，返回 { block, rest, at }。
 * 找不到 label → null。
 */
export function extractSection(text, label) {
  const at = headingAt(text, label);
  if (at < 0) return null;
  const end = nextSectionAt(text, at + label.length);
  let block = text.slice(at, end);
  // 去掉段尾多余空行，拼回去时统一用 \n\n
  block = block.replace(/\s+$/, '');
  const before = text.slice(0, at).replace(/\s+$/, '');
  const after = text.slice(end).replace(/^\s+/, '');
  const rest = before && after ? `${before}\n\n${after}` : (before || after);
  return { block, rest, at };
}

/**
 * 把【可用表情包】挪到锚点稳定区之后、【未读信息】之前。
 * 插入点优先：【未读信息】前；否则【新加入成员】/【当前时间】前；否则文末。
 * ⚠️ 不碰【记忆】——记忆必须留在【已读信息】之前，否则核心锚点失效。
 */
export function reorderUser(text, s = cfg()) {
  if (typeof text !== 'string' || !text || s.moveStickers === false) return text;
  if (headingAt(text, '【已读信息】') < 0) return text;

  const extracted = extractSection(text, '【可用表情包】');
  if (!extracted) return text;

  let { block, rest } = extracted;
  // 已在未读之后？仍统一插到未读前，保证跨轮位置稳定
  const unreadAt = headingAt(rest, '【未读信息】');
  const newReadAt = headingAt(rest, '【新已读信息】');
  // 锚点区终点 = 新已读段末 或 已读段末
  let anchorEnd;
  if (newReadAt >= 0) {
    anchorEnd = nextSectionAt(rest, newReadAt + '【新已读信息】'.length);
  } else {
    const readAt = headingAt(rest, '【已读信息】');
    anchorEnd = readAt >= 0 ? nextSectionAt(rest, readAt + '【已读信息】'.length) : -1;
  }
  if (anchorEnd < 0) return text;

  // 理想插入点：未读之前（且不早于锚点区终点）
  let insertAt = unreadAt >= 0 ? unreadAt : anchorEnd;
  if (insertAt < anchorEnd) insertAt = anchorEnd;

  // 若表情包已紧贴在插入点前，无需再搬
  const beforeInsert = rest.slice(0, insertAt).replace(/\s+$/, '');
  if (beforeInsert.endsWith(block)) return text;

  const head = rest.slice(0, insertAt).replace(/\s+$/, '');
  const tail = rest.slice(insertAt).replace(/^\s+/, '');
  return [head, block, tail].filter(Boolean).join('\n\n');
}

/**
 * 同一会话在冻结窗口内复用上一次的【可用表情包】字节。
 * 轮换/使用计数导致的清单抖动会被压住，前缀可延伸进表情包段。
 */
export function freezeStickerSection(text, chatKey, s = cfg(), now = Date.now()) {
  if (typeof text !== 'string' || !text || s.freezeStickers === false) return text;
  if (!chatKey) return text;
  const extracted = extractSection(text, '【可用表情包】');
  if (!extracted) return text;

  const freezeMs = Math.max(0, Number(s.stickerFreezeMin) || 0) * 60000;
  if (freezeMs <= 0) return text;

  const hit = stickerFreeze.get(String(chatKey));
  if (hit && hit.until > now && typeof hit.text === 'string' && hit.text.startsWith('【可用表情包】')) {
    // 用冻结文本替换当前段
    const at = headingAt(text, '【可用表情包】');
    const end = nextSectionAt(text, at + '【可用表情包】'.length);
    const head = text.slice(0, at).replace(/\s+$/, '');
    const tail = text.slice(end).replace(/^\s+/, '');
    return [head, hit.text, tail].filter(Boolean).join('\n\n');
  }

  stickerFreeze.set(String(chatKey), { text: extracted.block, until: now + freezeMs });
  return text;
}

/**
 * 系统提示：去掉抖动的视频/抽帧技能段，在末尾钉上固定文案。
 * 位置钉死在末尾 → 即使开关变化，也只影响后缀，不动核心规则前缀。
 */
export function stabilizeSystem(text, s = cfg()) {
  if (typeof text !== 'string' || !text || s.stabilizeVideo === false) return text;
  let out = text.replace(VIDEO_SECTION_RE, '\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  // 已有我们钉过的固定段则先剥掉再统一追加（热重载/重复钩子幂等）
  out = out.replace(/(?:^|\n)▸ 视频理解\n你看到的视频画面是抽帧截图[\s\S]*?(?=(?:\n▸ |\n【|$))/g, '').trimEnd();
  return `${out}\n\n${VIDEO_RULE}`;
}

/** 取出/写回 messages 里某条角色的文本 content（兼容 string 与 parts）。 */
function mapRoleText(messages, role, fn) {
  if (!Array.isArray(messages)) return;
  const msg = messages.find((m) => m?.role === role);
  if (!msg) return;
  if (typeof msg.content === 'string') {
    msg.content = fn(msg.content);
    return;
  }
  if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part && part.type === 'text' && typeof part.text === 'string') {
        part.text = fn(part.text);
        return; // 只改第一段文本，避免重复加工
      }
    }
  }
}

export function setup(a) {
  api = a;
}

export function available() {
  const s = cfg();
  if (s.enabled === false) return { ok: false, reason: '设置里已关闭' };
  return true;
}

export function deactivate() {
  stickerFreeze.clear();
}

export const hooks = {
  'before-llm-messages'(ctx = {}) {
    try {
      const s = cfg();
      if (s.enabled === false) return;
      const { messages, chatKey } = ctx;
      if (!Array.isArray(messages)) return;

      mapRoleText(messages, 'system', (t) => stabilizeSystem(t, s));
      mapRoleText(messages, 'user', (t) => {
        let out = reorderUser(t, s);
        out = freezeStickerSection(out, chatKey, s);
        return out;
      });
    } catch (error) {
      try { api?.warn?.('prefix-cache-boost 处理失败（已忽略）：', error?.message ?? error); } catch { /* ignore */ }
    }
  }
};

export const providers = {
  'status.prefix-cache-boost': () => {
    const s = cfg();
    const now = Date.now();
    let active = 0;
    for (const v of stickerFreeze.values()) if (v.until > now) active += 1;
    return {
      icon: '🧊',
      title: '缓存稳定',
      priority: 40,
      lines: [
        ['状态', s.enabled === false ? '已关闭' : '运行中'],
        ['表情包后置', s.moveStickers !== false ? '开' : '关'],
        ['表情包冻结', s.freezeStickers === false ? '关' : `${Number(s.stickerFreezeMin) || 60} 分钟`],
        ['冻结中会话', String(active)],
        ['视频段钉尾', s.stabilizeVideo !== false ? '开' : '关']
      ]
    };
  }
};

/** 测试用：清空冻结表。 */
export function _resetFreezeForTest() {
  stickerFreeze.clear();
}
