// QQ快车道（确定性型 / plugins/）
//
// ── 为什么要这个插件 ──────────────────────────────────────────────
// 主流程每一轮都要把 16K 字符的系统提示词 + 6~7K 的用户提示词 + 几十个工具定义
// 发给模型（实测输入 15K tokens）。云端模型处理 15K tokens 的输入天生要 3~7 秒，
// 这跟模型快不快没关系，是"读的上下文太长"。
//
// 实测（glm-4-flash-250414）：
//   · 15K tokens 输入 → 2.1~3.9s（还只是拿到首字，工具回合更多）
//   · 90 tokens  输入 → 0.31~0.72s
// 同样是"骂回去"，后者快了近 10 倍。快车道就是把闲聊类短消息切到后者。
//
// ── 设计边界（重要）──────────────────────────────────────────────
// 快车道**只回答**，不调用任何工具：没有搜图、没有点歌、没有记忆、没有表情包。
// 所以只有"纯闲聊短句"才允许走这条路，其余一律放行给完整流程 —— 宁可慢一点，
// 也不能让群友发现"机器人变笨了"。判据有三层，任何一层不通过就放行：
//   1. 硬排除：撤回/秒发/下载/画图/搜索…（HARD_EXCLUDE，不可被设置改掉）
//   2. 软排除：设置里的 excludePattern（用户可编辑）
//   3. 形态排除：带图/带链接/带回复引用/太长/多个人同时说话
//
// 失败即让路：超时、报错、回复为空 → 一律 return undefined，由完整流程接手。
// 这条保证是"关掉这个插件 = 回到原行为"之外的第二重保险：插件坏了也不会吞消息。

const ID = 'qq-fastlane';

// 这些是"必须由专门的确定性插件/技能处理"的指令，永远不能走快车道。
// 刻意写死在代码里而不是只放在设置里：设置被清空/改错也不该让功能失效。
const HARD_EXCLUDE = /撤回|秒发|开启JM|关闭JM|开通JM|停用JM|禁漫|JM群|JM所有群|暂停下载|继续下载|删除JM|下载|存图|收图/i;

// 需要工具的意图。命中就放行给完整流程（有工具可调的那条路）。
const NEEDS_TOOLS = /画|图|搜|查|找|翻译|总结|点歌|歌|听|唱|天气|steam|视频|语音|提醒|闹钟|订阅|榜单|接龙|排行|帮我|教我|写一?[个份篇段]|代码|脚本|攻略|教程|怎么|为什么|如何|是什么|介绍|对比|推荐/i;

const URL_RE = /https?:\/\/|www\./i;

function normalize(config = {}) {
  const num = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(Math.max(n, lo), hi) : d;
  };
  return {
    enabled: config.enabled !== false,
    mode: ['atMe', 'all', 'off'].includes(String(config.mode)) ? String(config.mode) : 'atMe',
    provider: String(config.provider || '').trim(),
    model: String(config.model || '').trim(),
    maxChars: num(config.maxChars, 30, 1, 500),
    maxTokens: num(config.maxTokens, 60, 4, 2000),
    temperature: Number.isFinite(Number(config.temperature)) ? Number(config.temperature) : 0.85,
    timeoutMs: num(config.timeoutMs, 12000, 1000, 60000),
    keepReply: config.keepReply !== false,
    excludePattern: String(config.excludePattern ?? ''),
    systemPrompt: String(config.systemPrompt || '').trim(),
  };
}

let apiRef = null;

/** 把消息文本里的 @ 段和 CQ 码清掉，只留人话。 */
function cleanText(raw) {
  return String(raw ?? '')
    .replace(/\[CQ:[^\]]*\]/g, '')
    .replace(/@\S+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSelf(entry, ctx) {
  if (entry?.self === true || entry?.isBot === true) return true;
  const selfId = String(ctx?.selfId ?? '').trim();
  const sid = String(entry?.senderId ?? '').trim();
  return Boolean(selfId && sid && sid === selfId);
}

/** 判断一条消息是否"内容不干净"（带图/带链接/带引用）——这些都要交给完整流程。 */
function hasRichContent(entry) {
  // ⚠️ 不能写 `if (e.media)`：ChatStore 的默认值是 media = []，而空数组在 JS 里
  // 是**真值** —— 那样每一条消息都会被判成"带图"，快车道永远不会命中。
  // 这个坑只有真去读 store.appendIncoming 的默认参数才发现得了。
  const media = entry?.media;
  if (Array.isArray(media) ? media.length > 0 : Boolean(media)) return true;

  const reply = entry?.reply;
  if (Array.isArray(reply) ? reply.length > 0 : Boolean(reply)) return true;

  // replyId / reply_id 是同一件事的别名（不同版本的 ingest 写过不同字段名），
  // 只要有一个就说明这条是引用回复 —— 引用意味着"在接上一句话"，语境不能丢。
  if (entry?.replyId || entry?.reply_id) return true;

  return false;
}

/** 收集本轮要走快车道的人话；返回 null 表示"这轮不该走快车道"。 */
function collect(config, ctx) {
  const entries = Array.isArray(ctx?.triggerEntries) ? ctx.triggerEntries : [];
  const others = entries.filter((e) => e && !isSelf(e, ctx));
  if (!others.length) return null;

  const target = config.mode === 'atMe' ? others.filter((e) => e.atMe === true) : others;
  if (!target.length) return null;

  // 一批里有多个不同的人同时说话 → 关系复杂（谁在跟谁说话），交给完整流程。
  const speakers = new Set(target.map((e) => String(e.senderId ?? '')));
  if (speakers.size > 1) return null;

  // 带图/带视频/带链接/带引用 → 需要工具或上下文，放行。
  for (const e of target) {
    if (hasRichContent(e)) return null;
    if (URL_RE.test(String(e.text ?? ''))) return null;
  }

  const texts = target.map((e) => cleanText(e.text ?? e.rawText)).filter(Boolean);
  if (!texts.length) return null;
  const text = texts.join(' ').trim();
  if (!text || text.length > config.maxChars) return null;
  if (HARD_EXCLUDE.test(text)) return null;
  if (NEEDS_TOOLS.test(text)) return null;
  if (config.excludePattern) {
    try {
      if (new RegExp(config.excludePattern, 'i').test(text)) return null;
    } catch { /* 正则写错不影响主流程，只是这一层失效 */ }
  }

  const speaker = target[0];
  return { text, senderId: String(speaker.senderId ?? ''), senderName: String(speaker.senderName ?? '') };
}

// 导出内部判定，供 selftest.mjs 驱动**真实代码**（而不是在测试里抄一份正则）。
// 插件契约只要求 hooks/setup/dispose，多导出几个纯函数不影响加载。
export { normalize, collect, cleanText, hasRichContent, resolveChannel, HARD_EXCLUDE, NEEDS_TOOLS };

const DEFAULT_SYSTEM = '你在 QQ 群里聊天，说话像嘴臭但脑子快的网友。只输出要发到群里的那句话，一句话，越短越好。';

/**
 * 解析快车道要用的渠道。
 *
 * 三种情况：
 *   1. provider 和 model 都没填 → 返回 null，完全走宿主主模型（最省事，也不越权）。
 *   2. 只填了 model        → 沿用主渠道的 baseUrl + Key，只换模型 id。
 *   3. 填了 provider       → 用那个渠道的 baseUrl 与它自己的 Key。
 *
 * 为什么值得把渠道做成可配：主模型可能是 claude-sonnet-5 这类"聪明但慢"的模型
 * （实测 3.6s/句），而 glm-4-flash 这类小模型只要 0.3s。让快车道单独挂一个便宜
 * 快模型，既不影响主流程的回答质量，也不用为了秒回把主模型降级。
 *
 * Key 的读取口径必须和宿主一致：密钥统一存在 cfg.dshProviderKeys[providerId]，
 * 顶层 api.apiKey 通常是空串（见 llm.js 里 resolveApiKey 的注释）。
 */
function resolveChannel(cfg, llm, config) {
  const api = cfg.api || {};
  const providers = Array.isArray(cfg.providers) ? cfg.providers : [];
  const keyOf = (p) => String((cfg.dshProviderKeys || {})[p.id] || p.apiKey || '').trim();

  if (!config.provider && !config.model) return null;

  if (config.provider) {
    const p = providers.find((x) => x.id === config.provider);
    if (p?.baseURL) {
      return {
        baseUrl: String(p.baseURL).trim(),
        apiKey: keyOf(p),
        model: config.model || api.model,
        timeoutMs: config.timeoutMs,
      };
    }
    apiRef?.warn?.(`快车道渠道 ${config.provider} 不存在或没有 baseURL，改用主渠道`);
  }

  const main = providers.find((x) => x.id === api.provider);
  const baseUrl = String(main?.baseURL || api.baseUrl || '').trim();
  if (!baseUrl) return null;
  return {
    baseUrl,
    apiKey: llm.resolveApiKey(cfg),
    model: config.model || api.model,
    timeoutMs: config.timeoutMs,
  };
}

/**
 * 组装极简 messages：只有短人设 + 这一句话。
 * 刻意不带历史、不带工具定义 —— 输入从 15K tokens 降到 200 左右，这是提速的全部来源。
 * 带上说话人名字（"冬：在吗"）比裸句子更自然，也让模型知道在对谁说话。
 */
function buildMessages(config, picked) {
  const sys = config.systemPrompt || DEFAULT_SYSTEM;
  const user = picked.senderName ? `${picked.senderName}：${picked.text}` : picked.text;
  return [
    { role: 'system', content: sys },
    { role: 'user', content: user },
  ];
}

/**
 * 直发到当前会话。
 * keepReply=true 时优先走宿主 sender：它带限频与留档（appendSelf），
 * 群友能在历史里看到这句、模型下一轮也知道自己说过，避免"失忆式复读"。
 * keepReply=false 或 sender 不可用时，退回 OneBot 裸发（更快但不留档）。
 */
async function sendBack(ctx, text, keepReply = true) {
  const chatKey = String(ctx?.chatKey || '');
  if (!chatKey || !text) return false;

  if (keepReply && ctx?.sender?.sendTextBatch) {
    try {
      const r = await ctx.sender.sendTextBatch(chatKey, [text]);
      const failed = Array.isArray(r?.failed) && r.failed.length > 0;
      if (!failed && r !== false) return true;
    } catch (error) {
      apiRef?.warn?.('sender 发送失败，改用 OneBot 兜底：', error?.message ?? error);
    }
  }

  const [kind, id] = chatKey.split(':', 2);
  if (ctx?.onebot?.sendSegments && (kind === 'group' || kind === 'private') && id) {
    try {
      await ctx.onebot.sendSegments(kind, id, [{ type: 'text', data: { text } }]);
      return true;
    } catch (error) {
      apiRef?.warn?.('OneBot 发送失败：', error?.message ?? error);
    }
  }
  return false;
}

export const hooks = {
  async 'before-context'(ctx = {}) {
    const config = normalize(apiRef?.config?.() || {});
    if (!config.enabled || config.mode === 'off') return undefined;

    const picked = collect(config, ctx);
    if (!picked) return undefined;

    const started = Date.now();
    let reply = '';
    try {
      // 动态 import（与 group-timeline 同款）：让宿主的热重载拿到最新模块，
      // 同时避免插件加载期就去碰宿主的模块图。
      const llm = await import(`../../src/llm.js?t=${Date.now()}`);
      let overrides = null;
      if (config.provider || config.model) {
        // 只有在用户显式配置了快车道渠道/模型时才自己解析 —— 否则完全交给宿主，
        // 少一处可能读错 key 的地方。解析失败就退回主渠道（见 resolveChannel）。
        try {
          const { getConfig } = await import(`../../src/config.js?t=${Date.now()}`);
          overrides = resolveChannel(getConfig(), llm, config);
        } catch (error) {
          apiRef?.warn?.('快车道渠道解析失败，改用主模型：', error?.message ?? error);
          overrides = null;
        }
      }

      const messages = buildMessages(config, picked);

      const res = await llm.chatCompletion({
        messages,
        tools: null,                 // 关键：不带工具定义，省掉一大截输入
        temperature: config.temperature,
        maxTokens: config.maxTokens,
        signal: AbortSignal.timeout(config.timeoutMs),
        overrides,
        skillContext: { ...ctx, fastlane: true },
      });

      const msg = res?.message ?? res?.choices?.[0]?.message ?? null;
      reply = String(msg?.content ?? '').trim();
      // 有些模型会带思考块或引号，清一下再发。
      reply = reply.replace(/^回复[：:]\s*/, '').replace(/^["“”']|["“”']$/g, '').trim();
    } catch (error) {
      // 超时/报错都让路：完整流程接住，群友最多多等几秒，但不会没有回复。
      apiRef?.warn?.(`快车道未完成（${Date.now() - started}ms），交回完整流程：`, error?.message ?? error);
      return undefined;
    }

    if (!reply) {
      apiRef?.warn?.('快车道回复为空，交回完整流程');
      return undefined;
    }

    const sent = await sendBack(ctx, reply, config.keepReply);
    const cost = Date.now() - started;
    if (!sent) {
      apiRef?.warn?.('快车道发送失败，交回完整流程');
      return undefined;
    }

    apiRef?.log?.(`快车道秒回 ${cost}ms｜${ctx.chatKey}｜${picked.senderName || picked.senderId}："${picked.text}" → "${reply}"`);
    return { handled: true, skillId: ID, reason: 'fastlane', elapsedMs: cost };
  },
};

export function setup(api) {
  apiRef = api;
  api.log('QQ快车道已加载：短闲聊走极简提示词直答，需要工具的消息自动交给完整流程。');
}

export function dispose() {
  apiRef = null;
}
