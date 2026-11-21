// 打断复读（确定性型 / plugins/）
//
// 群里连续出现相同短文本，或一连串 +1 / ＋1 / 加一 时，自动发一句打断。
// 判据写死、漏一次就坏事 → 必须走插件，不交给模型。
//
// 实现与语录/日报同构：核心没有「每条消息必进」的钩子，所以用短间隔定时器
// 扫 data/messages/group_*.json；钩子 before-context 只做自愈（保证定时器在跑）
// 并在本轮被唤醒时额外快扫一次当前群。发送走 OneBot HTTP（主动发，不经 LLM）。

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getConfig } from '../../src/config.js';

const DEFAULTS = {
  enabled: true,
  groups: '',
  threshold: 3,
  cooldownSec: 30,
  checkIntervalSec: 3,
  maxTextLen: 40,
  breakPlusOne: true,
  breakExact: true,
  breakTexts: '打断复读！\n不许复读\n+1 到此为止\n复读机罢工了\n别跟了，散了吧'
};

const DEFAULT_BREAKS = ['打断复读！', '不许复读', '+1 到此为止', '复读机罢工了', '别跟了，散了吧'];
const PLUS_ONE_RE = /^(?:\+1|＋1|加一|➕1|＋１|\+１)$/u;
const MESSAGES_DIR = path.join(DATA_DIR, 'messages');
const STATE_FILE = path.join(DATA_DIR, 'anti-repeat-state.json');

let api = null;
let timer = null;
let ticking = false;
const warnedGroups = new Set();

function settings() {
  const raw = (api && typeof api.config === 'function' ? api.config() : null) || {};
  const out = { ...DEFAULTS };
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function loadState() {
  const s = readJson(STATE_FILE, null);
  return {
    groups: {},
    totalBreaks: 0,
    lastBreakAt: 0,
    ...(s && typeof s === 'object' ? s : {})
  };
}

function saveState(state) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 1), 'utf8');
    fs.renameSync(tmp, STATE_FILE);
  } catch (error) {
    api?.warn?.('状态写入失败：', error?.message ?? error);
  }
}

function onebotEndpoint() {
  let cfg = null;
  try { cfg = getConfig(); } catch { /* 配置没就绪就用默认本地口 */ }
  const httpUrl = String(cfg?.snowluma?.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const token = String(cfg?.snowluma?.httpAccessToken || cfg?.snowluma?.accessToken || '');
  return { httpUrl, token };
}

async function onebotCall(action, params = {}, timeoutMs = 10000) {
  const { httpUrl, token } = onebotEndpoint();
  const res = await fetch(`${httpUrl}/${action}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`OneBot ${action} HTTP ${res.status}`);
  const body = await res.json().catch(() => ({}));
  if (body.status !== 'ok' && body.retcode !== 0) {
    throw new Error(`OneBot ${action} 失败：retcode=${body.retcode ?? body.status} ${body.wording ?? ''}`);
  }
  return body.data;
}

function targetGroups() {
  const s = settings();
  let allow = [];
  try { allow = (getConfig()?.allow?.groups || []).map(String); } catch { /* 配置未就绪 */ }
  const want = String(s.groups || '')
    .split(/[,，\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!want.length) return allow;
  const allowSet = new Set(allow);
  const out = [];
  for (const g of want) {
    if (allowSet.has(g)) out.push(g);
    else if (!warnedGroups.has(g)) {
      warnedGroups.add(g);
      api?.warn?.(`群 ${g} 不在发送白名单里，已忽略（白名单：${allow.join(', ') || '空'}）`);
    }
  }
  return out;
}

function breakPool() {
  const lines = String(settings().breakTexts || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  return lines.length ? lines : DEFAULT_BREAKS;
}

function pickBreak() {
  const pool = breakPool();
  return pool[Math.floor(Math.random() * pool.length)] || '打断复读！';
}

/** 读群消息存档（含 self）。读不到返回 []。 */
function readGroupMessages(groupId) {
  const file = path.join(MESSAGES_DIR, `group_${groupId}.json`);
  const data = readJson(file, null);
  return Array.isArray(data?.messages) ? data.messages : [];
}

/**
 * 把一条消息归一成复读键。
 * 返回 null = 不参与复读判定（空内容、超长、已关闭对应模式）。
 */
export function repeatKey(msg, s = settings()) {
  if (!msg || msg.self) return null;
  const text = String(msg.text || '').trim();
  if (!text) return null;
  const maxLen = Math.max(1, Number(s.maxTextLen) || 40);
  if (text.length > maxLen) return null;
  if (PLUS_ONE_RE.test(text)) {
    return s.breakPlusOne !== false ? '__plus1__' : null;
  }
  if (s.breakExact === false) return null;
  return text;
}

/**
 * 从最新往回数，连续相同复读键的条数。
 * 只看非 self；中间夹了「不可判定」消息会打断链条。
 */
export function countStreak(messages, s = settings()) {
  if (!Array.isArray(messages) || !messages.length) return { key: null, count: 0, latestId: 0 };
  let key = null;
  let count = 0;
  let latestId = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m?.self) {
      // 机器人自己发过（含上次打断）→ 链条到此为止
      break;
    }
    const k = repeatKey(m, s);
    if (!k) {
      if (count === 0) continue; // 尾巴上的无效消息跳过
      break;
    }
    if (key === null) {
      key = k;
      latestId = Number(m.id) || 0;
      count = 1;
      continue;
    }
    if (k !== key) break;
    count += 1;
  }
  return { key, count, latestId };
}

async function sendBreak(groupId, text) {
  await onebotCall('send_group_msg', {
    group_id: Number(groupId),
    message: [{ type: 'text', data: { text } }]
  });
}

async function checkGroup(groupId, state, now, s) {
  const msgs = readGroupMessages(groupId);
  const gs = state.groups[groupId] || (state.groups[groupId] = {});
  if (!msgs.length) return false;

  const latestId = Number(msgs[msgs.length - 1]?.id) || 0;
  // 首次见到：只记位置，不拿历史复读当触发
  if (!gs.lastSeenId) {
    gs.lastSeenId = latestId;
    return false;
  }
  if (latestId <= gs.lastSeenId) return false;

  const { key, count, latestId: streakLatest } = countStreak(msgs, s);
  gs.lastSeenId = latestId;

  const threshold = Math.max(2, Math.min(50, Number(s.threshold) || 3));
  if (!key || count < threshold) return false;
  if (streakLatest && streakLatest <= (Number(gs.lastBrokeId) || 0)) return false;

  const cooldownMs = Math.max(0, Number(s.cooldownSec) || 0) * 1000;
  if (cooldownMs > 0 && now - (Number(gs.lastBreakAt) || 0) < cooldownMs) return false;

  const text = pickBreak();
  try {
    await sendBreak(groupId, text);
    gs.lastBreakAt = now;
    gs.lastBrokeId = streakLatest || latestId;
    gs.lastKey = key;
    gs.lastCount = count;
    state.totalBreaks = (Number(state.totalBreaks) || 0) + 1;
    state.lastBreakAt = now;
    api?.log?.(`群 ${groupId}：打断复读（${key === '__plus1__' ? '+1' : key} ×${count}）→ ${text}`);
    return true;
  } catch (error) {
    api?.warn?.(`群 ${groupId} 打断发送失败：`, error?.message ?? error);
    return false;
  }
}

async function tick(onlyGroupId = null) {
  if (ticking && !onlyGroupId) return;
  if (!onlyGroupId) ticking = true;
  try {
    const s = settings();
    if (s.enabled === false) return;
    const now = Date.now();
    const state = loadState();
    const groups = onlyGroupId
      ? (targetGroups().includes(String(onlyGroupId)) ? [String(onlyGroupId)] : [])
      : targetGroups();
    if (!groups.length) return;
    for (const g of groups) {
      try {
        await checkGroup(g, state, now, s);
      } catch (error) {
        api?.warn?.(`群 ${g} 检查出错（跳过）：`, error?.message ?? error);
      }
    }
    saveState(state);
  } catch (error) {
    api?.warn?.('打断复读检查出错：', error?.message ?? error);
  } finally {
    if (!onlyGroupId) ticking = false;
  }
}

function startLoop() {
  const s = settings();
  if (s.enabled === false) return;
  if (timer) return;
  const everySec = Math.max(1, Math.min(60, Number(s.checkIntervalSec) || 3));
  timer = setInterval(() => { tick().catch(() => {}); }, everySec * 1000);
  timer.unref?.();
  api?.log?.(`打断复读已启用：阈值 ${Math.max(2, Number(s.threshold) || 3)} · 冷却 ${Number(s.cooldownSec) || 30}s · 扫描 ${everySec}s`
    + ` · 相同内容 ${s.breakExact !== false ? '开' : '关'} · +1 ${s.breakPlusOne !== false ? '开' : '关'}`);
}

function stopLoop() {
  if (timer) { clearInterval(timer); timer = null; }
}

export function setup(a) {
  api = a;
}

export function activate() {
  const s = settings();
  if (s.enabled === false) {
    api?.log?.('打断复读：设置里是关闭状态，不启动定时器');
    return;
  }
  startLoop();
  // 启动后马上扫一轮，不必等第一个间隔
  tick().catch(() => {});
}

export function deactivate() {
  stopLoop();
}

export function available() {
  const s = settings();
  if (s.enabled === false) return { ok: false, reason: '设置里已关闭「启用打断复读」' };
  if (s.breakExact === false && s.breakPlusOne === false) {
    return { ok: false, reason: '「打断相同内容」和「打断 +1」都关了，没有可打断的对象' };
  }
  return true;
}

export const hooks = {
  // 钩子里不发消息：只保证定时器活着，并异步快扫当前被唤醒的群
  'before-context'(ctx = {}) {
    startLoop();
    const chatKey = String(ctx.chatKey || '');
    if (!chatKey.startsWith('group:')) return;
    const groupId = chatKey.slice('group:'.length);
    if (!groupId) return;
    setTimeout(() => { tick(groupId).catch(() => {}); }, 0);
  }
};

export const providers = {
  'status.anti-repeat': () => {
    const s = settings();
    const state = loadState();
    const groups = targetGroups();
    return {
      icon: '🛑',
      title: '打断复读',
      priority: 48,
      lines: [
        ['状态', s.enabled === false ? '已关闭' : (timer ? '运行中' : '未启动定时器')],
        ['目标群', groups.length ? `${groups.length} 个` : '无（白名单为空或未配置）'],
        ['阈值', `${Math.max(2, Number(s.threshold) || 3)} 条`],
        ['模式', [
          s.breakExact !== false ? '相同内容' : null,
          s.breakPlusOne !== false ? '+1' : null
        ].filter(Boolean).join(' + ') || '（全关）'],
        ['累计打断', String(Number(state.totalBreaks) || 0)],
        ['上次打断', state.lastBreakAt
          ? new Date(state.lastBreakAt).toLocaleString('zh-CN', { hour12: false })
          : '还没有']
      ]
    };
  }
};
