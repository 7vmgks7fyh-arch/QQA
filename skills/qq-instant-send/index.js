const splitList = (value) => new Set(
  String(value ?? '')
    .split(/[\s,;，、]+/u)
    .map((x) => x.trim())
    .filter(Boolean),
);

function normalize(config = {}) {
  const maxLength = Number(config.maxLength);
  return {
    enabled: config.enabled !== false,
    command: String(config.command || '秒发').trim() || '秒发',
    allowSenderQQs: splitList(config.allowSenderQQs),
    allowGroupIds: splitList(config.allowGroupIds),
    allowPrivate: config.allowPrivate !== false,
    maxLength: Number.isFinite(maxLength) && maxLength > 0 ? Math.min(Math.trunc(maxLength), 10000) : 2000,
    rejectUnauthorized: config.rejectUnauthorized === true,
    errorReply: String(config.errorReply ?? '').trim(),
  };
}

function commandPattern(command) {
  const escaped = String(command).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}[\\t ]+([\\s\\S]*?)\\s*$`, 'u');
}

function senderIdOf(entry) {
  return String(entry?.senderId ?? entry?.userId ?? entry?.senderQQ ?? '').trim();
}

function isBotEntry(entry, ctx) {
  if (entry?.self === true || entry?.isBot === true) return true;
  const selfId = String(ctx?.selfId ?? '').trim();
  return Boolean(selfId && senderIdOf(entry) === selfId);
}

let apiRef = null;

function consume(skillId, reason) {
  return { handled: true, skipLLM: true, stopPropagation: true, skillId, reason };
}

async function sendDirect(ctx, text) {
  const onebot = ctx?.onebot;
  const chatKey = String(ctx?.chatKey || '');
  const [kind, id] = chatKey.split(':', 2);
  if (!onebot?.sendSegments || !id || (kind !== 'group' && kind !== 'private')) {
    throw new Error('当前会话没有可用的 QQ 发送通道');
  }
  await onebot.sendSegments(kind, id, [{ type: 'text', data: { text } }]);
}

export const hooks = {
  async 'before-context'(ctx = {}) {
    const api = apiRef;
    const config = normalize(api?.config?.() || {});
    const skillId = 'qq-instant-send';
    if (!config.enabled) return undefined;

    const entries = Array.isArray(ctx.triggerEntries) ? ctx.triggerEntries : [];
    const match = commandPattern(config.command);
    for (const entry of entries) {
      if (!entry || isBotEntry(entry, ctx)) continue;
      const raw = String(entry.text ?? entry.rawText ?? '').trim();
      const hit = raw.match(match);
      if (!hit) continue;

      const senderId = senderIdOf(entry);
      const [kind, chatId] = String(ctx.chatKey || '').split(':', 2);
      const senderAllowed = !config.allowSenderQQs.size || config.allowSenderQQs.has(senderId);
      const groupAllowed = kind !== 'group' || !config.allowGroupIds.size || config.allowGroupIds.has(String(chatId || ''));
      const privateAllowed = kind !== 'private' || config.allowPrivate;
      const text = String(hit[1] || '').trim();

      if (!senderAllowed || !groupAllowed || !privateAllowed || !text || text.length > config.maxLength) {
        if (config.rejectUnauthorized && (!senderAllowed || !groupAllowed || !privateAllowed)) {
          try {
            if (config.errorReply) await sendDirect(ctx, config.errorReply);
          } catch (error) {
            api?.warn?.('未授权提示发送失败：', error?.message ?? error);
          }
        }
        return consume(skillId, 'rejected');
      }

      const started = Date.now();
      try {
        await sendDirect(ctx, text);
        // 直发绕过 sender 队列后，手动补一条会话留痕；否则编排器会把本轮
        // 标成 noreply，UI/历史记录看起来像“没回复”，尽管 QQ 已经收到消息。
        try {
          ctx.session?.sent?.push({
            type: 'text',
            text,
            at: new Date().toLocaleTimeString('zh-CN', { hour12: false })
          });
          ctx.emit?.('session-update', ctx.session?.id);
        } catch { /* 留痕失败不影响 QQ 已发送 */ }
        api?.log?.(`秒发成功：${ctx.chatKey} / ${senderId || 'unknown'} / ${text.length} 字 / ${Date.now() - started}ms`);
      } catch (error) {
        api?.error?.('秒发失败：', error?.message ?? error);
        if (config.errorReply) {
          try { await sendDirect(ctx, config.errorReply); } catch { /* ignore secondary failure */ }
        }
      }
      return consume(skillId, 'instant-send');
    }
    return undefined;
  },
};

export function setup(api) {
  // Hooks normally receive only the runtime context. The loader injects the API
  // reference through this function so config/logging remain available.
  apiRef = api;
  api.log?.('QQ秒发已加载：命中“秒发 内容”后绕过模型直发。');
}

export function dispose() {
  apiRef = null;
}
