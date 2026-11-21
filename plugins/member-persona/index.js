import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../../src/config.js';

const MESSAGES_DIR = path.join(DATA_DIR, 'messages');
const PERSONA_DIR = path.join(DATA_DIR, 'member-personas');
const DEFAULTS = { enabled: true, allowedUserIds: '', maxMessages: 2000, minMessageLength: 2 };
let apiRef = null;
let log = () => {};

function settings() {
  const raw = apiRef?.config?.() || {};
  return { ...DEFAULTS, ...raw };
}

function safeId(value) {
  const s = String(value ?? '').trim();
  return /^\d{5,15}$/.test(s) ? s : '';
}

function authorizedRequester(ctx, s) {
  if (String(ctx?.kind || '') !== 'private' || !String(ctx?.chatKey || '').startsWith('private:')) {
    return { ok: false, reason: '此功能仅允许通过私聊机器人使用。' };
  }
  const configured = String(s.allowedUserIds || '').split(/[,，、;；\s]+/).map((x) => x.trim()).filter(Boolean);
  if (!configured.length) return { ok: false, reason: '插件尚未配置允许使用的 QQ 号，请管理员先在插件设置的“允许使用者 QQ 号”中填写。' };
  const trigger = ctx?.session?.trigger ?? ctx?.session?.triggerEntries ?? [];
  const last = [...(Array.isArray(trigger) ? trigger : [])].reverse().find((entry) => entry && !entry.self);
  const requester = safeId(last?.senderId || String(ctx.chatKey).slice('private:'.length));
  if (!requester || !configured.includes(requester)) return { ok: false, reason: '你的 QQ 号未获准使用群友人设分析。' };
  return { ok: true, requester };
}

function groupFile(groupId) {
  const id = safeId(groupId);
  if (!id) throw new Error('群号必须是 5-15 位数字');
  return path.join(MESSAGES_DIR, `group_${id}.json`);
}

function readGroup(groupId) {
  const file = groupFile(groupId);
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { throw new Error(`找不到群 ${groupId} 的本地消息归档；机器人需要先在该群正常收过消息`); }
  if (!Array.isArray(data?.messages)) throw new Error('群消息归档格式异常');
  return data.messages;
}

function readableText(message) {
  let text = String(message?.text || '').replace(/\s+/g, ' ').trim();
  if (!text || /^\[(?:图片|表情|语音|视频|文件|戳一戳|引用消息)[^\]]*\]$/.test(text)) return '';
  return text.slice(0, 700);
}

function recentAuthors(messages) {
  const byId = new Map();
  for (const m of messages) {
    if (!m || m.self) continue;
    const id = safeId(m.senderId);
    if (!id) continue;
    const row = byId.get(id) || { userId: id, name: '', count: 0, lastAt: 0 };
    row.name = String(m.senderName || row.name || id).slice(0, 80);
    row.count++;
    row.lastAt = Math.max(row.lastAt, Number(m.ts) || 0);
    byId.set(id, row);
  }
  return [...byId.values()].sort((a, b) => b.lastAt - a.lastAt);
}

function targetMessages(messages, userId, maxMessages, minLength) {
  const found = messages
    .filter((m) => !m?.self && String(m?.senderId || '') === userId)
    .map((m) => ({ ts: Number(m.ts) || 0, text: readableText(m) }))
    .filter((m) => m.text.length >= minLength)
    .sort((a, b) => a.ts - b.ts);
  const limit = Math.max(1, Math.min(2000, Number(maxMessages) || 2000));
  return found.length <= limit ? found : found.slice(-limit);
}

function personaPath(groupId, userId) {
  return path.join(PERSONA_DIR, `group_${safeId(groupId)}_user_${safeId(userId)}.json`);
}

function savePersona(groupId, userId, name, content, sampleCount) {
  fs.mkdirSync(PERSONA_DIR, { recursive: true });
  const file = personaPath(groupId, userId);
  const output = {
    groupId: safeId(groupId),
    userId: safeId(userId),
    name: String(name || userId).slice(0, 80),
    text: String(content || '').trim().slice(0, 20000),
    persona: String(content || '').trim().slice(0, 20000),
    sampleCount,
    updatedAt: new Date().toISOString()
  };
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(output, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return output;
}

function loadPersona(groupId, userId) {
  try { return JSON.parse(fs.readFileSync(personaPath(groupId, userId), 'utf8')); }
  catch { return null; }
}

function truncate(text, max = 1500000) {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}\n…（已截断）` : s;
}

function result(content, isError = false) { return { content, isError }; }

export function setup(api) {
  apiRef = api;
  log = api.log || (() => {});
  api.registerTool({
    id: 'member_persona',
    name: '群友人设分析',
    description: '仅允许插件设置中授权的 QQ 号通过私聊机器人使用。使用者直接私聊发送目标群号和群友 QQ 号即可（例如“群 123456789，QQ 23456789 的人设”），立即分析并把对应人设正文回复在私聊。最多读取最近 2000 条目标群友消息，不足时使用全部。模型必须调用 action=analyze，然后根据返回的样本生成人设，调用 action=save 保存，并在私聊回复完整人设；不要要求使用者先列群或列成员。',
    category: 'knowledge',
    icon: '🧩',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['analyze', 'save', 'view', 'delete', 'list_groups', 'list_members'], description: '常规使用直接 analyze 指定 groupId 和 userId；之后 save 保存人设。用户不必先调用 list_groups/list_members。' },
        groupId: { type: 'string', description: 'QQ 群号；不填时仅 list_groups 可用' },
        userId: { type: 'string', description: '目标群友 QQ 号；list_members 时可不填' },
        persona: { type: 'string', description: 'action=save 时传入模型已经生成的人设正文' },
        sampleCount: { type: 'number', description: '可选：人设生成时使用的样本消息条数' },
        name: { type: 'string', description: '可选目标显示名，用于确认对象；查询始终以 QQ 号为准' },
        send: { type: 'boolean', description: '已弃用；结果只应在发起请求的私聊中回复' }
      },
      required: ['action']
    },
    async execute(ctx, args = {}) {
      const s = settings();
      if (s.enabled === false) return result('群友人设分析插件当前已关闭。', true);
      const auth = authorizedRequester(ctx, s);
      if (!auth.ok) return result(auth.reason, true);
      const action = String(args.action || '');
      if (action === 'list_groups') {
        let files = [];
        try { files = fs.readdirSync(MESSAGES_DIR).filter((f) => /^group_\d+\.json$/.test(f)); } catch {}
        const groups = files.map((f) => {
          const groupId = f.match(/^group_(\d+)\.json$/)?.[1];
          let count = 0;
          try { count = JSON.parse(fs.readFileSync(path.join(MESSAGES_DIR, f), 'utf8')).messages?.length || 0; } catch {}
          return { groupId, count };
        }).filter((x) => x.groupId).sort((a, b) => b.count - a.count);
        if (!groups.length) return result('没有找到本地群聊归档。机器人需先在目标群收过消息。');
        return result(`可分析的群聊（按归档消息量排序）：\n${groups.slice(0, 80).map((g) => `- 群 ${g.groupId}（${g.count} 条归档消息）`).join('\n')}`);
      }
      const groupId = safeId(args.groupId);
      if (!groupId) return result('请先提供有效群号 groupId。', true);
      let messages;
      try { messages = readGroup(groupId); } catch (e) { return result(e.message, true); }
      if (action === 'list_members') {
        const authors = recentAuthors(messages);
        if (!authors.length) return result(`群 ${groupId} 的归档里暂时没有可识别的群友消息。`);
        return result(`群 ${groupId} 的群友（按最近发言排序）：\n${authors.slice(0, 120).map((a) => `- ${a.name}（QQ:${a.userId}，归档 ${a.count} 条，最近 ${a.lastAt ? new Date(a.lastAt).toLocaleString('zh-CN') : '未知'}）`).join('\n')}`);
      }
      const userId = safeId(args.userId);
      if (!userId) return result('请提供目标群友 QQ 号 userId；请从 list_members 结果中选择，避免同名误选。', true);
      const existing = loadPersona(groupId, userId);
      if (action === 'save') {
        const persona = String(args.persona || '').trim();
        if (!persona) return result('保存失败：缺少 persona 正文。请将刚生成的人设内容作为 persona 参数传入。', true);
        const name = String(args.name || messages.find((m) => String(m?.senderId || '') === userId)?.senderName || userId).slice(0, 80);
        const saved = savePersona(groupId, userId, name, persona, Number(args.sampleCount) || existing?.sampleCount || 0);
        return result(`已保存群 ${groupId} 的 ${saved.name}（QQ:${userId}）人设。`);
      }
      if (action === 'view') {
        if (!existing) return result(`群 ${groupId} 的 QQ:${userId} 还没有保存人设。`);
        return result(`人设卡：${existing.name}（群 ${groupId} / QQ:${userId}）\n样本消息数：${existing.sampleCount}\n更新时间：${existing.updatedAt}\n\n${existing.text || existing.persona}`);
      }
      if (action === 'delete') {
        if (!existing) return result('没有找到该群友已保存的人设。');
        fs.unlinkSync(personaPath(groupId, userId));
        return result(`已删除群 ${groupId} 的 QQ:${userId} 人设。`);
      }
      if (action !== 'analyze') return result('未知 action。请使用 list_groups、list_members、analyze、view 或 delete。', true);
      const maxMessages = Math.max(1, Math.min(2000, Number(s.maxMessages) || DEFAULTS.maxMessages));
      const minLength = Math.max(1, Math.min(30, Number(s.minMessageLength) || DEFAULTS.minMessageLength));
      const samples = targetMessages(messages, userId, maxMessages, minLength);
      if (!samples.length) return result(`群 ${groupId} 中 QQ:${userId} 没有符合条件的文字消息，无法生成分析。`);
      const name = String(args.name || messages.find((m) => String(m?.senderId || '') === userId)?.senderName || userId).slice(0, 80);
      const transcript = samples.map((m, i) => `${i + 1}. ${m.text}`).join('\n');
      return result(`【群友人设卡生成任务】\n请基于样本写一张能直接复用的中文角色卡，采用 Markdown，像 QQ Agent 自定义人设卡正文，而不是分析报告。只总结样本中观察到的表达与互动习惯；不诊断心理/人格障碍，不推断未明确表达的真实身份、年龄、性别、职业、住址或敏感属性。避免编造经历与关系。按以下结构输出：\n# 角色卡：${name}\n## 你是谁\n## 性格与相处感\n## 说话风格\n## 常用表达与语气\n## 群聊互动习惯\n## 常聊话题\n## 回应方式与边界\n## 对话示例（写 2-3 组，明确标注为风格示例，不伪装成真实原话）\n## 使用提醒\n卡片应以第二人称“你”编写，明确这是基于有限群聊样本的人设参考，不代表对真人完整人格的判断；证据不足的栏目写“样本不足，不推断”。\n\n目标：${name}（群 ${groupId}，QQ:${userId}）\n样本：${samples.length} 条文字消息\n\n【目标群友发言，仅供本次分析】\n${truncate(transcript)}\n【样本结束】\n\n分析完后，必须再调用本工具 action=save，传入相同 groupId/userId、name、sampleCount=${samples.length} 及完整 persona 正文；保存成功后再把人设正文返回私聊请求者。此次使用 ${samples.length} 条目标群友消息（上限 ${maxMessages}，不足上限时已取全部可用消息）。除非用户明确要求发送群聊，否则不要调用发送消息工具。`, false);
    }
  });
  log('群友人设分析插件已加载：可选群号与 QQ 号，从指定群聊归档抽取有限样本。');
}

export function dispose() { apiRef = null; }
export const internals = { safeId, authorizedRequester, groupFile, readableText, recentAuthors, targetMessages, savePersona, loadPersona };
