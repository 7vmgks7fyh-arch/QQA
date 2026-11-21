// 角色朋友圈（2026-10-31）：几位角色自己发动态、互相评论；主人可以点赞、评论、自己发。
//
// · 只存在本地 data/moments.json，不发到 QQ 空间。
// · 每条动态 / 评论都由对应角色用自己的人设和模型来写（见 src/characters.js）。
// · 素材：人设 + 最近的朋友圈（避免重复）+ 可选的最近群聊摘录（moments.useChats）。
// · 省钱闸门：每天最多调用 moments.dailyBudget 次模型，用完当天停；深夜不发；机器人暂停时不发。
// · 定时器每分钟跑一次：先处理到点的评论队列，再按「今天还差几条 / 今天还剩多少分钟」的概率决定要不要发帖。
//   这样每个角色一天的条数会落在 perDayMin~perDayMax 之间，时间点又是随机的。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, getConfig } from './config.js';
import { chatCompletionWithRetry } from './llm.js';
import { enabledCharacters, getCharacter, characterName, characterModel, personaForCharacter } from './characters.js';
import { skillManager } from './skills/manager.js';

// 配图（2026-11-04）：自动发帖时有这么大概率她先拍一张所在的地方（her-world 插件的「her-world.photo」能力：
// 在小屋页里按她此刻的位置、真实天色天气节日渲染），文字照着照片写。拍不成就照常发纯文字。
const PHOTO_CHANCE = 0.4;
async function takePhoto(ch) {
  for (const p of skillManager.getCapabilityProviders('her-world.photo', {})) {
    try { const r = await p.fn({ character: ch.id }); if (r?.url) return r; } catch { /* 拍不成就算了 */ }
  }
  return null;
}

const FILE = path.join(DATA_DIR, 'moments.json');
const MAX_POSTS = 300;
const MAX_TEXT = 500;
const MAX_REPLY_DEPTH = 3;   // 一条楼里角色之间最多来回几轮
const rand = (a, b) => a + Math.random() * (b - a);
const minutes = (n) => n * 60000;
const newId = () => crypto.randomBytes(6).toString('hex');

export const MOMENTS_DEFAULTS = Object.freeze({
  enabled: true,
  perDayMin: 3,
  perDayMax: 4,
  useChats: true,
  dailyBudget: 50,
  quietStart: 1,     // 1:00 ~ 8:00 不自动发帖、不自动评论（主人评论的回复照常）
  quietEnd: 8,
  commentChance: 0.6
});

export function momentsConfig(cfg = getConfig()) {
  const m = { ...MOMENTS_DEFAULTS, ...(cfg.moments || {}) };
  const int = (v, d, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
  const perDayMin = int(m.perDayMin, 3, 0, 10);
  return {
    enabled: m.enabled !== false,
    perDayMin,
    perDayMax: Math.max(perDayMin, int(m.perDayMax, 4, 0, 10)),
    useChats: m.useChats !== false,
    dailyBudget: int(m.dailyBudget, 50, 0, 1000),
    quietStart: int(m.quietStart, 1, 0, 23),
    quietEnd: int(m.quietEnd, 8, 0, 23),
    commentChance: Math.min(1, Math.max(0, Number(m.commentChance) || 0))
  };
}

const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

function inQuiet(mc, t = Date.now()) {
  const h = new Date(t).getHours();
  if (mc.quietStart === mc.quietEnd) return false;
  return mc.quietStart < mc.quietEnd ? h >= mc.quietStart && h < mc.quietEnd : h >= mc.quietStart || h < mc.quietEnd;
}

/** 今天距离安静时段开始还剩多少「活跃分钟」（用来摊发帖概率）。 */
function activeMinutesLeft(mc, t = Date.now()) {
  let n = 0;
  for (let x = t; x < t + 24 * 3600000; x += 60000) {
    if (inQuiet(mc, x)) break;
    if (dayKey(x) !== dayKey(t)) break;
    n += 1;
  }
  return Math.max(1, n);
}

/** 模型输出清洗：去掉引号、「动态：」之类的前缀、思考标签，截断长度。 */
export function cleanText(raw) {
  let s = String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  s = s.replace(/^(朋友圈|动态|评论|回复|正文)[:：]\s*/, '');
  s = s.replace(/^[「“"'](.*)[」”"']$/s, '$1').trim();
  return s.slice(0, MAX_TEXT);
}

export function createMoments({ store, isPaused = () => false, log = console.log, chat = chatCompletionWithRetry } = {}) {
  let state = { version: 1, posts: [], queue: [], usage: { day: dayKey(), calls: 0 }, plan: { day: '', targets: {} } };
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^﻿/, ''));
    if (parsed?.version === 1 && Array.isArray(parsed.posts)) state = { ...state, ...parsed };
  } catch { /* 第一次用 */ }
  let timer = null;
  let busy = false;

  function save() {
    state.posts = state.posts.slice(-MAX_POSTS);
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, FILE);
  }

  function budgetLeft() {
    if (state.usage.day !== dayKey()) state.usage = { day: dayKey(), calls: 0 };
    return momentsConfig().dailyBudget - state.usage.calls;
  }

  const nameOf = (author) => (author === 'user' ? '主人' : characterName(getCharacter(author)) || author);
  const findPost = (id) => state.posts.find((p) => p.id === id);

  /** 最近群聊摘录：最活跃的两个群、最近 12 小时、别人说的话，最多 24 行。 */
  function chatDigest() {
    if (!store?.listChats) return '';
    const since = Date.now() - 12 * 3600000;
    const groups = store.listChats().filter((k) => String(k).startsWith('group:')).map((key) => {
      let msgs = [];
      try { msgs = store.recent(key, { limit: 60 }) || []; } catch { msgs = []; }
      msgs = msgs.filter((m) => !m.self && !m.recalled && !m.isPoke && Number(m.ts) >= since && String(m.text || '').trim());
      return { key, msgs };
    }).filter((g) => g.msgs.length >= 3).sort((a, b) => b.msgs.length - a.msgs.length).slice(0, 2);
    const lines = [];
    for (const g of groups) {
      for (const m of g.msgs.slice(-12)) {
        const text = String(m.text).replace(/\[CQ:[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
        if (text) lines.push(`${String(m.senderName || '群友').slice(0, 12)}：${text}`);
      }
    }
    return lines.slice(-24).join('\n');
  }

  function systemFor(ch) {
    const p = personaForCharacter(ch, '');
    const name = characterName(ch);
    const others = enabledCharacters().filter((c) => c.id !== ch.id).map((c) => characterName(c)).join('、');
    return [
      `你是「${name}」。下面是你的角色设定：`,
      String(p.roleText || '').trim(),
      '',
      `你和${others || '其他角色'}共用一个 QQ 号，你们还有一个只有自己人和主人能看到的朋友圈。`,
      '在朋友圈里你就是一个普通人在发动态、回评论：口语、简短、有情绪，不总结、不说教、不解释自己是 AI 模型。',
      '只输出要发出去的正文，不要加引号、标题、话题标签或任何说明。'
    ].join('\n');
  }

  async function ask(ch, user, { maxTokens = 400 } = {}) {
    if (budgetLeft() <= 0) throw Object.assign(new Error('今天的朋友圈模型调用次数用完了'), { budget: true });
    state.usage.calls += 1;
    const r = await chat({
      messages: [{ role: 'system', content: systemFor(ch) }, { role: 'user', content: user }],
      temperature: 0.95,
      maxTokens,
      skillContext: { thinkingMode: 'off', character: ch.id, purpose: 'moments' },
      primaryModel: characterModel(ch)
    });
    const content = r?.message?.content;
    return cleanText(typeof content === 'string' ? content : Array.isArray(content) ? content.map((x) => x?.text || '').join('') : '');
  }

  function recentPostsText(limit = 6) {
    return state.posts.slice(-limit).map((p) => `· ${nameOf(p.author)}（${new Date(p.at).toLocaleString('zh-CN', { hour12: false })}）：${p.text}`).join('\n') || '（还没有动态）';
  }

  function threadText(post) {
    return (post.comments || []).map((c) => `${nameOf(c.author)}${c.replyTo ? ` 回复 ${nameOf(c.replyTo)}` : ''}：${c.text}`).join('\n');
  }

  async function writePost(ch, opts = {}) {
    const mc = momentsConfig();
    const digest = mc.useChats ? chatDigest() : '';
    const now = new Date();
    const photo = opts.photo || (opts.photo === undefined && Math.random() < PHOTO_CHANCE ? await takePhoto(ch) : null);
    const prompt = [
      `现在是 ${now.toLocaleString('zh-CN', { hour12: false, weekday: 'long' })}。你想发一条朋友圈。`,
      '',
      '【最近的朋友圈】（别和这些重复，尤其别重复自己说过的）',
      recentPostsText(),
      digest ? `\n【最近群里在聊】（可以当素材吐槽或感慨，也可以完全不用；提到群友只用昵称）\n${digest}` : '',
      '',
      photo ? `\n【这条动态配一张你刚拍的照片】在「${photo.where}」拍的${photo.line ? '，' + photo.line : ''}${photo.title ? '；你当时在' + photo.title : ''}。文字要和这张照片对得上（可以说说眼前、天气、街上的样子），别写照片里没有的东西。` : '',
      '要求：1～4 句，像真人随手发的动态——可以是日常、心情、吐槽、碎碎念，或者对群里某件事的感想；可以带一个表情，也可以不带。别用「今天」开头。'
    ].filter((x) => x !== '').join('\n');
    const text = await ask(ch, prompt);
    if (!text) return null;
    const post = { id: newId(), author: ch.id, text, at: Date.now(), likes: [], comments: [] };
    if (photo?.url) post.photo = { url: photo.url, where: photo.where || '', line: photo.line || '' };
    state.posts.push(post);
    scheduleReactions(post, { fromUser: false });
    save();
    log(`[朋友圈] ${characterName(ch)} 发了一条动态`);
    return post;
  }

  /** 发帖后安排其他角色来点赞 / 评论（评论放进队列，分散在几分钟到半小时之后）。 */
  function scheduleReactions(post, { fromUser }) {
    const mc = momentsConfig();
    for (const c of enabledCharacters()) {
      if (c.id === post.author) continue;
      const chance = fromUser ? Math.max(0.7, mc.commentChance) : mc.commentChance;
      if (Math.random() < chance) {
        state.queue.push({ type: 'comment', postId: post.id, author: c.id, replyTo: null, due: Date.now() + minutes(fromUser ? rand(1, 15) : rand(2, 30)), depth: 0 });
      } else if (Math.random() < 0.4) {
        state.queue.push({ type: 'like', postId: post.id, author: c.id, due: Date.now() + minutes(rand(1, 40)) });
      }
    }
  }

  async function writeComment(job) {
    const post = findPost(job.postId);
    const ch = getCharacter(job.author);
    if (!post || !ch || ch.id !== job.author) return;
    const target = job.replyTo ? `「${nameOf(job.replyTo)}」在这条动态下的评论` : `「${nameOf(post.author)}」的这条动态`;
    const prompt = [
      `你在朋友圈看到${nameOf(post.author)}发的动态：`,
      post.text,
      post.photo ? `（配了一张照片：在「${post.photo.where}」拍的${post.photo.line ? '，' + post.photo.line : ''}）` : '',
      post.comments.length ? `\n已有评论：\n${threadText(post)}` : '',
      '',
      `请写一条回复${target}的评论：1 句为主，最多 2 句，符合你的性格和你们的关系。${job.replyTo === 'user' ? '这是主人在跟你说话，好好回。' : ''}`
    ].filter((x) => x !== '').join('\n');
    const text = await ask(ch, prompt, { maxTokens: 200 });
    if (!text) return;
    post.comments.push({ id: newId(), author: ch.id, text, at: Date.now(), replyTo: job.replyTo || null });
    if (ch.id !== post.author && !post.likes.includes(ch.id) && Math.random() < 0.6) post.likes.push(ch.id);
    // 被评论的一方可能回一句（楼层限深，防止两个角色无限对话烧钱）
    const replyTarget = job.replyTo && job.replyTo !== 'user' ? job.replyTo : post.author;
    if ((job.depth || 0) + 1 < MAX_REPLY_DEPTH && replyTarget !== ch.id && replyTarget !== 'user' && Math.random() < 0.45) {
      state.queue.push({ type: 'comment', postId: post.id, author: replyTarget, replyTo: ch.id, due: Date.now() + minutes(rand(2, 20)), depth: (job.depth || 0) + 1 });
    }
  }

  async function runJob(job) {
    if (job.type === 'like') {
      const post = findPost(job.postId);
      if (post && !post.likes.includes(job.author)) post.likes.push(job.author);
      return;
    }
    if (job.type === 'comment') await writeComment(job);
    if (job.type === 'post') { const ch = getCharacter(job.author); if (ch?.id === job.author) await writePost(ch); }
  }

  /** 今天每个角色的目标条数（每天随机一次，落在 perDayMin~perDayMax）。 */
  function todayTargets(mc) {
    if (state.plan.day !== dayKey()) state.plan = { day: dayKey(), targets: {} };
    for (const c of enabledCharacters()) {
      if (state.plan.targets[c.id] === undefined) state.plan.targets[c.id] = Math.round(rand(mc.perDayMin, mc.perDayMax));
    }
    return state.plan.targets;
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const mc = momentsConfig();
      const now = Date.now();
      const quiet = inQuiet(mc, now);
      // 1) 到点的队列：主人相关的随时处理；角色之间的在安静时段顺延
      const due = state.queue.filter((j) => j.due <= now && (!quiet || j.replyTo === 'user' || j.force));
      if (due.length) {
        state.queue = state.queue.filter((j) => !due.includes(j));
        for (const job of due) {
          if (budgetLeft() <= 0 && job.type !== 'like') continue;
          try { await runJob(job); } catch (e) { log(`[朋友圈] ${job.type} 失败：${e?.message ?? e}`); }
        }
        save();
      }
      // 2) 自动发帖
      if (!mc.enabled || quiet || isPaused() || budgetLeft() <= 0) return;
      const targets = todayTargets(mc);
      const today = dayKey(now);
      const left = activeMinutesLeft(mc, now);
      for (const c of enabledCharacters()) {
        const done = state.posts.filter((p) => p.author === c.id && dayKey(p.at) === today).length;
        const remain = (targets[c.id] || 0) - done;
        if (remain <= 0) continue;
        if (Math.random() < remain / left) {
          try { await writePost(c); } catch (e) { log(`[朋友圈] ${characterName(c)} 发帖失败：${e?.message ?? e}`); }
          break;   // 一分钟最多一条，免得几个人同时刷屏
        }
      }
      save();
    } finally {
      busy = false;
      kickSoon();
    }
  }

  // 主人刚评论 / 发帖：别等下一分钟的整点，按最近一条到点时间补跑一次
  let kickTimer = null;
  function kickSoon() {
    const next = Math.min(...state.queue.filter((j) => j.force).map((j) => j.due), Infinity);
    if (!Number.isFinite(next)) return;
    clearTimeout(kickTimer);
    kickTimer = setTimeout(() => { tick().catch(() => {}); }, Math.max(1000, next - Date.now() + 200));
    kickTimer.unref?.();
  }

  return {
    start() { if (!timer) { timer = setInterval(() => { tick().catch((e) => log(`[朋友圈] ${e?.message ?? e}`)); }, 60000); timer.unref?.(); } },
    stop() { clearInterval(timer); timer = null; try { save(); } catch { /* ignore */ } },
    tick,
    view({ limit = 60 } = {}) {
      const mc = momentsConfig();
      return {
        posts: state.posts.slice(-limit).reverse().map((p) => ({ ...p, authorName: nameOf(p.author), comments: p.comments.map((c) => ({ ...c, authorName: nameOf(c.author), replyToName: c.replyTo ? nameOf(c.replyTo) : '' })) })),
        pending: state.queue.filter((j) => j.type === 'comment').length,
        usage: { calls: state.usage.day === dayKey() ? state.usage.calls : 0, budget: mc.dailyBudget },
        settings: mc,
        quiet: inQuiet(mc)
      };
    },
    /** 让某个角色马上发一条（不受安静时段与每日条数限制，但受调用上限限制）。 */
    async postNow(characterId, opts = {}) {
      const ch = getCharacter(characterId);
      if (!ch || ch.id !== characterId) throw Object.assign(new Error('角色不存在或已停用'), { status: 400 });
      const post = await writePost(ch, opts);
      if (!post) throw Object.assign(new Error('模型没有写出内容，再试一次'), { status: 502 });
      return post;
    },
    userPost(text) {
      const clean = String(text ?? '').trim().slice(0, MAX_TEXT);
      if (!clean) throw Object.assign(new Error('写点什么再发吧'), { status: 400 });
      const post = { id: newId(), author: 'user', text: clean, at: Date.now(), likes: [], comments: [] };
      state.posts.push(post);
      scheduleReactions(post, { fromUser: true });
      for (const j of state.queue) if (j.postId === post.id) j.force = true;   // 主人发的，安静时段也照常来评论
      save();
      kickSoon();
      return post;
    },
    userComment(postId, text, replyTo = null) {
      const post = findPost(postId);
      if (!post) throw Object.assign(new Error('这条动态不在了'), { status: 404 });
      const clean = String(text ?? '').trim().slice(0, 300);
      if (!clean) throw Object.assign(new Error('评论不能为空'), { status: 400 });
      const target = replyTo && replyTo !== 'user' ? replyTo : post.author;
      post.comments.push({ id: newId(), author: 'user', text: clean, at: Date.now(), replyTo: replyTo && replyTo !== 'user' ? replyTo : null });
      // 被主人评论的角色一定回；楼主不是被回复的人时，楼主偶尔也插一句
      if (target !== 'user' && getCharacter(target)?.id === target) state.queue.push({ type: 'comment', postId, author: target, replyTo: 'user', due: Date.now() + minutes(rand(0.3, 2)), depth: 0, force: true });
      if (post.author !== 'user' && post.author !== target && Math.random() < 0.25) state.queue.push({ type: 'comment', postId, author: post.author, replyTo: 'user', due: Date.now() + minutes(rand(1, 5)), depth: 1, force: true });
      save();
      kickSoon();
      return post;
    },
    toggleLike(postId) {
      const post = findPost(postId);
      if (!post) throw Object.assign(new Error('这条动态不在了'), { status: 404 });
      const i = post.likes.indexOf('user');
      if (i >= 0) post.likes.splice(i, 1); else post.likes.push('user');
      save();
      return post;
    },
    remove(postId) {
      const before = state.posts.length;
      state.posts = state.posts.filter((p) => p.id !== postId);
      state.queue = state.queue.filter((j) => j.postId !== postId);
      save();
      return before !== state.posts.length;
    }
  };
}
