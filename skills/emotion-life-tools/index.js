import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getConfig } from '../../src/config.js';

const STATE_FILE = path.join(DATA_DIR, 'emotion-life', 'state.json');
const KEYS = {
  positive: ['开心', '幸福', '兴奋', '安心', '满足', '期待', '害羞'],
  difficult: ['难过', '生气', '烦躁', '焦虑', '孤独', '失望', '委屈', '吵架后情绪'],
  body: ['精力', '压力', '睡意', '饥饿', '口渴', '舒适度', '健康感', '疼痛', '安全感', '亲密需求'],
  life: ['体温', '整洁度', '社交电量', '工作投入', '创作欲', '食欲', '心情稳定', '今日完成度']
};
let apiRef = null;
function settings() { return { enabled: true, allowUpdates: true, ...(apiRef?.config?.() || {}) }; }
function result(content, isError = false) { return { content: String(content), isError }; }
function keyFrom(ctx = {}) { return String(ctx.chatKey || ctx.session?.chatKey || (ctx.kind === 'private' ? `private:${ctx.userId || 'unknown'}` : ctx.kind === 'group' ? `group:${ctx.groupId || 'unknown'}` : 'legacy')); }
function readRoot() { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return { chats: {} }; } }
function stateFor(ctx) { const root = readRoot(); const key = keyFrom(ctx); return { root, key, state: root?.chats?.[key] || root?.chats?.legacy || null }; }
function avg(values, names) { const nums = names.map((k) => Number(values?.[k])).filter(Number.isFinite); return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 0; }
function mood(values = {}) { const p = avg(values, KEYS.positive); const d = avg(values, KEYS.difficult); return { label: p >= d + 12 ? '偏积极' : d >= p + 12 ? '需要关注' : '平稳', positive: p, difficult: d }; }
function authorized(ctx) { const configured = String(getConfig()?.skills?.['emotion-life']?.allowedUserIds || ''); if (!configured) return true; const ids = configured.split(/[,，、;；\s]+/).filter(Boolean); const entries = ctx?.session?.trigger ?? ctx?.session?.triggerEntries ?? []; const sender = [...(Array.isArray(entries) ? entries : [])].reverse().find((e) => e && !e.self); return ids.includes(String(sender?.senderId || ctx.userId || '')); }
function visibleValues(values = {}, ctx) { const out = { ...values }; const cfg = getConfig()?.skills?.['emotion-life'] || {}; if (!(String(ctx.kind || '') === 'private' && cfg.privateAdultState === true && cfg.adultStateEnabled === true)) delete out['性欲值']; return out; }
function summary(state, ctx) { if (!state) return '当前会话还没有可用的情绪状态。'; const values = visibleValues(state.values, ctx); return JSON.stringify({ mood: mood(values), values, daily: state.daily || {}, conversation: state.conversation || {} }, null, 2); }
function advice(state, ctx) { if (!state) return '没有状态数据，按用户本轮内容正常回复。'; const v = visibleValues(state.values, ctx); const m = mood(v); const rules = []; if (Number(v.难过) >= 60 || Number(v.孤独) >= 60) rules.push('先接住低落或孤独感，少用强行乐观的安慰，给一个具体而轻的陪伴回应。'); if (Number(v.焦虑) >= 60 || Number(v.压力) >= 70) rules.push('表达更稳定、简短，先给结论或下一步，不要堆太多选择。'); if (Number(v.疲惫) >= 65 || Number(v.睡意) >= 80) rules.push('降低回复长度和主动追问数量。'); if (Number(v.开心) >= 70 || Number(v.幸福) >= 70) rules.push('可以更温暖轻快，但不要凭空夸大或编造经历。'); if (!rules.length) rules.push('保持自然、直接、连贯，先回应用户的核心内容。'); return JSON.stringify({ currentMood: m, replyGuidance: rules, boundary: '情绪只影响语气和互动强度，不改变事实、计算、安全边界或用户明确意图。' }, null, 2); }
function saveRoot(root) { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); const tmp = `${STATE_FILE}.${process.pid}.assist.tmp`; fs.writeFileSync(tmp, JSON.stringify(root, null, 2), 'utf8'); fs.renameSync(tmp, STATE_FILE); }

export function setup(api) {
  apiRef = api;
  api.registerTool({
    id: 'emotion_life_assist', name: '情绪回复辅助', category: 'utility', icon: '🧭',
    description: '查询当前会话情绪、今日记录、最近变化，并在需要时生成自然回复建议。自动状态注入由 emotion-life 插件负责；只有用户明确要求更新时才调用 update。',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['status', 'today', 'history', 'advice', 'update'] }, changes: { type: 'string', description: 'action=update 时使用 JSON 对象，例如 {"开心":5,"压力":-3}' }, note: { type: 'string', description: '状态更新原因或备注' } }, required: ['action'] },
    async execute(ctx, args = {}) {
      const cfg = settings(); if (cfg.enabled === false) return result('情绪回复辅助当前已关闭。', true);
      const { root, key, state } = stateFor(ctx); const action = String(args.action || 'status');
      if (!state) return result('当前会话尚未建立情绪状态。');
      if (action === 'status') return result(`当前会话：${key}\n${summary(state, ctx)}`);
      if (action === 'today') return result(JSON.stringify(state.daily || {}, null, 2));
      if (action === 'history') return result(JSON.stringify((state.history || []).slice(-12), null, 2));
      if (action === 'advice') return result(advice(state, ctx));
      if (action === 'update') {
        if (cfg.allowUpdates === false || !authorized(ctx)) return result('当前使用者没有权限更新情绪状态。', true);
        let changes; try { changes = JSON.parse(String(args.changes || '{}')); } catch { return result('changes 必须是合法 JSON 对象。', true); }
        if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return result('changes 必须是 JSON 对象。', true);
        for (const [k, n] of Object.entries(changes)) { if (!Object.values(KEYS).flat().includes(k)) delete changes[k]; else changes[k] = Math.max(-100, Math.min(100, Number(n) || 0)); }
        state.history = Array.isArray(state.history) ? state.history : []; state.history.push({ at: Date.now(), delta: changes, reason: String(args.note || '回复辅助更新').slice(0, 120) }); state.history = state.history.slice(-100); state.updatedAt = new Date().toISOString();
        for (const [k, n] of Object.entries(changes)) state.values[k] = k === '体温' ? Math.max(34, Math.min(42, Number(state.values[k] || 36.6) + n)) : Math.max(0, Math.min(100, Number(state.values[k] || 0) + n));
        root.chats = root.chats || {}; root.chats[key] = state; saveRoot(root); return result(`已更新当前会话 ${key} 的状态。\n${summary(state, ctx)}`);
      }
      return result('action 只能是 status、today、history、advice 或 update。', true);
    }
  });
  api.log?.('情绪回复辅助 Skill 已加载。');
}
export function dispose() { apiRef = null; }
export const internals = { keyFrom, mood, visibleValues, advice };
