import { getConfig } from '../../src/config.js';
import { resolveApiKey } from '../../src/llm.js';
import { getCharacter, characterModel } from '../../src/characters.js';

const ID = 'qq-stream-reply';
const TOOL_WORDS = /撤回|秒发|下载|画图|画个|生成图|搜图|搜索|查一下|天气|翻译|总结|点歌|听歌|放歌|语音|视频|图片|链接|JM|禁漫|暂停|继续|删除|提醒|闹钟|订阅|榜单|接龙|教程|代码|脚本|帮我写|推荐几个|对比一下/i;
const URL_RE = /https?:\/\//i;

let apiRef = null;
let log = () => {};
let warn = () => {};

function normalize(raw = {}) {
  const n = (v, d, min, max) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.floor(x))) : d;
  };
  return {
    enabled: raw.enabled !== false,
    mode: raw.mode === 'atMe' ? 'atMe' : 'all',
    maxChars: n(raw.maxChars, 80, 1, 500),
    segmentChars: n(raw.segmentChars, 12, 4, 80),
    minSegmentChars: n(raw.minSegmentChars, 3, 1, 40),
    maxTokens: n(raw.maxTokens, 96, 32, 512),
    temperature: Number.isFinite(Number(raw.temperature)) ? Number(raw.temperature) : 0.8,
    thinking: ['auto', 'off', 'low'].includes(String(raw.thinking)) ? String(raw.thinking) : 'off',
    providerId: String(raw.providerId || '').trim(),
    model: String(raw.model || '').trim(),
    systemPrompt: String(raw.systemPrompt || '你在 QQ 群里自然聊天。只输出准备发给对方的话，不解释过程，不写思考，不要小作文。根据语气自然回应，短句优先，像真人聊天。').trim()
  };
}

function isSelf(e, ctx) {
  return e?.self === true || String(e?.senderId ?? '') === String(ctx?.selfId ?? '');
}

function pickEntry(config, ctx) {
  const entries = Array.isArray(ctx?.triggerEntries) ? ctx.triggerEntries : [];
  const candidates = entries.filter((e) => e && !isSelf(e, ctx));
  if (!candidates.length) return null;
  const selected = config.mode === 'atMe' ? candidates.filter((e) => e.atMe === true) : candidates;
  if (!selected.length) return null;
  const speakers = new Set(selected.map((e) => String(e.senderId ?? '')));
  if (speakers.size !== 1) return null;
  const e = selected[selected.length - 1];
  const text = String(e.text ?? '').replace(/@\S+\s*/g, '').trim();
  if (!text || text.length > config.maxChars || URL_RE.test(text) || TOOL_WORDS.test(text)) return null;
  if (e.media?.length || e.reply || e.replyId || e.reply_id) return null;
  return { senderName: String(e.senderName ?? ''), text };
}

function endpoint(config, charModel = null) {
  const cfg = getConfig();
  const api = cfg.api || {};
  // 多角色：插件没单独指定模型时，跟随本轮出场角色指定的模型（见 src/characters.js）
  const useChar = !config.model && !config.providerId && charModel?.model;
  const providerId = useChar ? (charModel.provider || api.provider) : (config.providerId || api.provider);
  const provider = (cfg.providers || []).find((p) => p.id === providerId);
  const providerApi = provider ? { ...api, provider: provider.id } : api;
  return {
    baseUrl: String(provider?.baseURL || provider?.baseUrl || api.baseUrl || '').replace(/\/+$/, ''),
    apiKey: resolveApiKey({ ...cfg, api: providerApi }),
    model: useChar ? charModel.model : (config.model || api.model || provider?.model || '')
  };
}

/** 多角色：不是默认角色出场时，把角色人设放在快速回复的系统提示前面，否则说话的永远是通用口吻。 */
function systemPromptFor(config, ctx) {
  const ch = ctx?.character ? getCharacter(ctx.character) : null;
  if (!ch || ch.usesGlobalPersona) return config.systemPrompt;
  const p = ctx.persona || {};
  return [`你是「${p.botName || ch.name}」。`, String(p.roleText || '').trim(), config.systemPrompt].filter(Boolean).join('\n\n');
}

function thinkingBody(config, api) {
  if (config.thinking === 'off') {
    if (/glm-(?!5\.3)/i.test(api.model)) return { thinking: { type: 'disabled' } };
    return {};
  }
  // 常见 OpenAI-compatible 网关：只在显式 low 时发 effort，auto 不强塞厂商私有字段。
  if (config.thinking === 'low') {
    if (/deepseek|reason|thinking|glm/i.test(api.model)) return { thinking: { type: 'enabled', budget_tokens: 256 } };
  }
  return {};
}

function decodeSseLine(line) {
  const s = String(line).trim();
  if (!s || s.startsWith(':') || !s.startsWith('data:')) return null;
  const raw = s.slice(5).trim();
  if (raw === '[DONE]') return { done: true };
  try { return JSON.parse(raw); } catch { return null; }
}

async function* streamText({ config, picked, signal, ctx }) {
  const ch = ctx?.character ? getCharacter(ctx.character) : null;
  const api = endpoint(config, characterModel(ch));
  if (!api.baseUrl || !api.apiKey || !api.model) throw new Error('主模型配置不完整');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('流式请求超时')), 90000);
  const onAbort = () => controller.abort(signal?.reason ?? new Error('aborted'));
  signal?.addEventListener?.('abort', onAbort, { once: true });
  try {
    const res = await fetch(`${api.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${api.apiKey}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({
        model: api.model,
        messages: [
          { role: 'system', content: systemPromptFor(config, ctx) },
          { role: 'user', content: picked.senderName ? `${picked.senderName}：${picked.text}` : picked.text }
        ],
        stream: true,
        max_tokens: config.maxTokens,
        temperature: config.temperature,
        ...thinkingBody(config, api)
      }),
      signal: controller.signal
    });
    if (!res.ok || !res.body) throw new Error(`流式 API HTTP ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) {
        const item = decodeSseLine(line);
        if (item?.done) return;
        const delta = item?.choices?.[0]?.delta;
        const content = typeof delta?.content === 'string' ? delta.content : '';
        if (content) yield content;
      }
      if (done) break;
    }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener?.('abort', onAbort);
  }
}

function splitReady(buffer, config, final = false) {
  const out = [];
  let rest = String(buffer || '');
  const punctuation = /[。！？!?；;\n]/u;
  while (rest.length >= config.minSegmentChars) {
    let cut = -1;
    for (let i = config.minSegmentChars - 1; i < Math.min(rest.length, config.segmentChars); i++) {
      if (punctuation.test(rest[i])) { cut = i + 1; break; }
    }
    if (cut < 0 && rest.length > config.segmentChars) cut = config.segmentChars;
    if (cut < 0) break;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trimStart();
  }
  if (final && rest.trim()) out.push(rest.trim());
  return { out: out.filter(Boolean), rest };
}

async function directSend(ctx, text) {
  const [kind, id] = String(ctx.chatKey || '').split(':', 2);
  if (!ctx.onebot?.sendSegments || !id || !['group', 'private'].includes(kind)) throw new Error('没有 QQ 发送通道');
  return ctx.onebot.sendSegments(kind, id, [{ type: 'text', data: { text } }]);
}

function consume(reason, elapsedMs = 0) {
  return { handled: true, skipLLM: true, stopPropagation: true, skillId: ID, reason, elapsedMs };
}

export const hooks = {
  async 'before-context'(ctx = {}) {
    const config = normalize(apiRef?.config?.() || {});
    if (!config.enabled) return;
    const picked = pickEntry(config, ctx);
    if (!picked) return;
    const started = Date.now();
    let buffer = '';
    let sent = 0;
    const parts = [];
    try {
      for await (const delta of streamText({ config, picked, signal: ctx.session?.abortSignal, ctx })) {
        buffer += delta;
        const ready = splitReady(buffer, config, false);
        buffer = ready.rest;
        for (const part of ready.out) {
          await directSend(ctx, part);
          parts.push(part);
          sent += 1;
        }
      }
      const last = splitReady(buffer, config, true);
      for (const part of last.out) { await directSend(ctx, part); parts.push(part); sent += 1; }
      if (!sent) throw new Error('流式响应没有正文');
      // 首页数字人要念的是模型真正说的话，不是「[流式回复 N 段]」这种占位符：
      // 把发出去的正文按顺序拼回来，作为可见回复落进 sent，后续 workspace-chat-reply 才有内容可读。
      const spoken = parts.join(' ').replace(/\s+/g, ' ').trim();
      try { ctx.session?.sent?.push({ type: 'text', text: spoken || `[流式回复 ${sent} 段]`, at: new Date().toLocaleTimeString('zh-CN', { hour12: false }), streamed: true }); } catch {}
      log(`流式回复完成：${ctx.chatKey} ${sent} 段 ${Date.now() - started}ms`);
      return consume('stream-reply', Date.now() - started);
    } catch (error) {
      warn(`流式回复失败，交回完整流程：${error?.message ?? error}`);
      // 只有还没发出任何片段时才回退，避免已经发半句后再让完整流程重复回复。
      if (sent === 0) return;
      return consume('stream-partial', Date.now() - started);
    }
  }
};

export function setup(api) { apiRef = api; log = api.log || (() => {}); warn = api.warn || (() => {}); log('QQ流式回复已加载：短闲聊走 SSE 分段发送，工具型消息交给完整流程。'); }
export function dispose() { apiRef = null; }
export { normalize, pickEntry, splitReady, decodeSseLine };
