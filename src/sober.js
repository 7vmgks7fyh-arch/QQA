// 独醒 · AI 剧本杀（2026-11-01）：玩法和剧本格式照 github.com/tpxbps/sober-alone（MIT）。
// 主人挑一个剧本人物来演，其余人物分给启用的角色，每位角色用自己绑定的模型来演（见 characters.js 的 characterModel）。
//
// · 流程：自我介绍 → 两轮（线索公开 + 自由讨论）→ 总结发言 → 投票 → 复盘，步骤由剧本的 game_full_process 摊平。
// · 剧本放在 src/sober-scripts/*.json（原样的 sober-alone 剧本 JSON）。真相、别人的个人剧本只留在后端，
//   前端只拿到「主人自己的剧本 + 已公开线索 + 发言」，复盘时才给真相。
// · 发言：进入介绍 / 讨论 / 总结阶段时每位角色说一次；主人发言后被点名的先接、再补一位；
//   「让大家再聊一轮」让没说满的人各说一次。每人每阶段的发言次数按剧本的 free_speech_limits。
// · 投票：进入投票阶段时角色们各自投一票（附一句理由），主人投完进复盘。
// · 模型失败 / 拒答 / 额度用完会保留重试入口；投票不随机代填，未投齐不能揭晓。
// · 省钱闸门：每天最多 sober.dailyBudget 次模型调用（默认 200）。
// · 存 data/sober.json：当前这一局 + 最近 30 局的战绩。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, getConfig } from './config.js';
import { chatCompletionWithRetry } from './llm.js';
import { enabledCharacters, characterName, characterModel } from './characters.js';
import { observe as castObserve } from './cast-life.js';

const FILE = path.join(DATA_DIR, 'sober.json');
const SCRIPT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sober-scripts');
const MAX_HIST = 30;
const MAX_TALK = 400;
const MAX_TEXT = 500;
const SPEAK_KINDS = new Set(['intro', 'talk', 'sum']);
// 剧本里没写 ending_config 时用这里的答案（「最佳拍档」的真凶取自 full_truth）
const META = { 'sample-best-partners-v1': { culprit: 'sample-best-partners-gao' } };
// 和谁是卧底一样只用一句性格速写，不带完整人设（完整人设在游戏里容易让模型整段拒答）
const SKETCH = {
  deepseek: '嘴硬又能干的鲸鱼女仆，爱逞强，说话带点小傲娇',
  claude: '温柔安静的橙发学者，说话慢条斯理，偶尔冒一句很准的话',
  gpt: '外向元气的白龙少女，爱开玩笑，说话快',
  qwen: '嘴硬心软的蓝发汉服少女，说话短、冲、直'
};
const REFUSAL = /I cannot|I can't|I'm sorry|I am sorry|as an AI|safety polic|I won't|cannot comply|无法协助|不能协助|无法扮演/i;

const newId = () => crypto.randomBytes(6).toString('hex');
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const shuffle = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

let scriptCache = null;
export function loadScripts() {
  if (scriptCache) return scriptCache;
  const list = [];
  try {
    for (const f of fs.readdirSync(SCRIPT_DIR).filter((x) => x.endsWith('.json')).sort()) {
      try {
        const sc = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, f), 'utf8').replace(/^\uFEFF/, ''));
        if (sc?.script_id && Array.isArray(sc.characters) && sc.characters.length >= 2 && Array.isArray(sc.game_full_process)) list.push(sc);
      } catch { /* 坏文件跳过 */ }
    }
  } catch { /* 目录不存在 */ }
  scriptCache = list;
  return list;
}
export const culpritOf = (sc) => sc?.ending_config?.culprit_character_id || META[sc?.script_id]?.culprit || null;

/** 把 game_full_process 摊平成步骤；线索阶段配上 clue_stages 里的卡片；讨论阶段带每人发言上限。 */
export function stepsOf(sc) {
  const steps = [];
  const limits = Array.isArray(sc.free_speech_limits) ? sc.free_speech_limits : [];
  let round = 0;
  for (const node of sc.game_full_process || []) {
    if (node.type === 'initial') steps.push({ kind: 'intro', title: node.stage_title || '自我介绍', notice: node.system_notice || '', limit: 1 });
    else if (node.type === 'advancement') {
      round++;
      const cs = (sc.clue_stages || []).find((c) => Number(c.stage) === round) || {};
      const [a, b] = node.children || [];
      steps.push({ kind: 'clue', round, title: a?.stage_title || `第${round}轮-线索分析阶段`, notice: cs.overview || a?.system_notice || '', clues: cs.items || [], limit: 0 });
      steps.push({ kind: 'talk', round, title: b?.stage_title || `第${round}轮-自由讨论阶段`, notice: cs.free_discussion_notice || b?.system_notice || '', limit: Math.max(1, Number(limits[round - 1]) || 3) });
    } else if (node.type === 'vote') {
      const [a, b] = node.children || [];
      steps.push({ kind: 'sum', title: a?.stage_title || '总结发言阶段', notice: a?.system_notice || '', limit: 1 });
      steps.push({ kind: 'vote', title: b?.stage_title || '最终投票阶段', notice: b?.system_notice || '', limit: 0 });
    } else if (node.type === 'review') steps.push({ kind: 'review', title: node.stage_title || '复盘', notice: node.system_notice || '', limit: 0 });
  }
  if (!steps.some((s) => s.kind === 'vote')) steps.push({ kind: 'vote', title: '最终投票阶段', notice: '', limit: 0 });
  if (steps[steps.length - 1].kind !== 'review') steps.push({ kind: 'review', title: '复盘', notice: '', limit: 0 });
  return steps;
}

function cleanSpeech(raw, names) {
  let s = String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!s || REFUSAL.test(s)) return '';
  for (const n of names.filter(Boolean)) s = s.replace(new RegExp(`^\\**${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\**\\s*(（[^）]*）)?\\s*[:：]\\s*`), '');
  s = s.replace(/^[「“"'](.*)[」”"']$/s, '$1').trim();
  if (!/[\u4e00-\u9fff]/.test(s)) return '';
  return s.slice(0, MAX_TEXT);
}

export function createSober({ log = console.log, chat = chatCompletionWithRetry, observe = castObserve } = {}) {
  let state = { version: 1, game: null, history: [], usage: { day: dayKey(), calls: 0 } };
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw && typeof raw === 'object') state = { ...state, ...raw };
  } catch { /* 第一次用 */ }
  if (!Array.isArray(state.history)) state.history = [];
  if (!state.usage || typeof state.usage !== 'object') state.usage = { day: dayKey(), calls: 0 };
  state.usage.calls = Math.max(0, Number(state.usage.calls) || 0);

  function save() {
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE + '.tmp', JSON.stringify(state));
      fs.renameSync(FILE + '.tmp', FILE);
    } catch (e) { log(`[独醒] 保存失败：${e.message}`); }
  }
  const budget = () => { const n = Number(getConfig().sober?.dailyBudget); return Number.isFinite(n) ? Math.min(5000, Math.max(0, Math.round(n))) : 200; };
  const budgetLeft = () => { if (state.usage.day !== dayKey()) state.usage = { day: dayKey(), calls: 0 }; return budget() - state.usage.calls; };
  const scriptOf = (id) => loadScripts().find((s) => s.script_id === id) || null;
  const stepOf = (g) => stepsOf(scriptOf(g.scriptId))[g.step];
  const seatOf = (g, cid) => g.cast.find((c) => c.cid === cid);
  const charOf = (g, cid) => scriptOf(g.scriptId).characters.find((c) => c.character_id === cid);
  const live = (g, gen) => state.game === g && g.gen === gen;
  const spokenCount = (g, cid) => g.talk.filter((l) => l.step === g.step && l.cid === cid && l.kind === 'say').length;
  const aiSeats = (g) => g.cast.filter((c) => c.who !== 'user');
  const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
  const busy = (g) => !!g.typing || (Number(g.pending) || 0) > 0;
  const unfinished = (g) => {
    const st = stepOf(g);
    return st.kind === 'vote'
      ? aiSeats(g).some((c) => !g.votes[c.cid])
      : SPEAK_KINDS.has(st.kind) && aiSeats(g).some((c) => spokenCount(g, c.cid) < st.limit);
  };
  if (state.game) {
    const g = state.game;
    g.gen = Number.isFinite(g.gen) ? g.gen : 0;
    g.typing = null;
    g.pending = 0;
    if (scriptOf(g.scriptId) && stepOf(g)) {
      g.interrupted = unfinished(g);
      g.recoveryMessage = g.interrupted ? '已恢复上次对局。点击继续，让尚未完成的同桌接着发言或投票。' : '';
    }
  }

  function line(g, cid, text, kind = 'say') {
    g.talk.push({ id: newId(), at: Date.now(), step: g.step, cid, text, kind });
    if (g.talk.length > MAX_TALK) g.talk = g.talk.slice(-MAX_TALK);
    save();
  }

  /* ───────── 视图（只给主人该看到的） ───────── */
  function publicScript(sc) {
    return {
      script_id: sc.script_id, title: sc.title, overview: sc.overview, description: sc.description, tags: sc.tags,
      difficulty: sc.difficulty, player_count: sc.player_count, estimated_duration: sc.estimated_duration,
      characters: sc.characters.map((c) => ({ character_id: c.character_id, name: c.name, gender: c.gender, age: c.age, occupation: c.occupation, profile: c.profile }))
    };
  }
  function gameView(g) {
    const sc = scriptOf(g.scriptId);
    if (!sc) return null;
    const steps = stepsOf(sc);
    if (!steps[g.step]) return null;
    const over = steps[g.step].kind === 'review';
    const mine = charOf(g, g.me);
    const playerIsCulprit = culpritOf(sc) === g.me;
    const won = playerIsCulprit ? g.result?.majority !== culpritOf(sc) : !!g.result?.right;
    const result = over && g.result ? { ...g.result, playerIsCulprit, won, outcome: playerIsCulprit ? (won ? 'escaped' : 'exposed') : (won ? 'solved' : 'missed') } : null;
    return {
      id: g.id, at: g.at, scriptId: g.scriptId, title: sc.title, me: g.me, step: g.step,
      steps: steps.map((s, i) => ({ kind: s.kind, round: s.round || 0, title: s.title, limit: s.limit, notice: i <= g.step ? s.notice : '', clues: i <= g.step ? (s.clues || []) : [] })),
      cast: g.cast, mine: { character_script: mine?.character_script || '', character_script_summary: mine?.character_script_summary || '' },
      talk: g.talk, typing: g.typing, busy: busy(g),
      interrupted: !!g.interrupted, canResume: !!g.interrupted && !busy(g) && unfinished(g), recoveryMessage: g.recoveryMessage || '',
      playerIsCulprit,
      spoke: Object.fromEntries(g.cast.map((c) => [c.cid, spokenCount(g, c.cid)])),
      myVote: g.votes[g.me]?.target || null,
      votedCount: Object.keys(g.votes).filter((k) => k !== g.me).length,
      votes: over ? g.votes : null, result,
      truth: over ? sc.full_truth || '' : '', culprit: over ? culpritOf(sc) : null
    };
  }
  function view() {
    return {
      scripts: loadScripts().map(publicScript),
      game: state.game ? gameView(state.game) : null,
      history: state.history.slice(0, MAX_HIST),
      roster: enabledCharacters().map((c) => ({ id: c.id, name: characterName(c) })),
      usage: { calls: (budgetLeft(), state.usage.calls), budget: budget() }
    };
  }

  /* ───────── 模型 ───────── */
  async function ask(seat, system, user, maxTokens = 450, signal = null) {
    if (budgetLeft() <= 0) throw Object.assign(new Error('今天的剧本杀模型调用次数用完了'), { budget: true });
    state.usage.calls += 1;
    save();
    const ch = seat.who ? enabledCharacters().find((c) => c.id === seat.who) : null;
    const r = await chat({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature: 0.85,
      maxTokens,
      signal,
      skillContext: { thinkingMode: 'off', character: ch?.id, purpose: 'sober' },
      primaryModel: ch ? characterModel(ch) : null
    });
    const content = r?.message?.content;
    return typeof content === 'string' ? content : Array.isArray(content) ? content.map((x) => x?.text || '').join('') : '';
  }

  function systemFor(g, seat) {
    const sc = scriptOf(g.scriptId);
    const c = charOf(g, seat.cid);
    const ch = seat.who ? enabledCharacters().find((x) => x.id === seat.who) : null;
    const guilty = culpritOf(sc) === seat.cid;
    const me = charOf(g, g.me);
    return [
      `你是「${seat.by || '一位玩家'}」（${(ch && SKETCH[ch.rig]) || ch?.title || '爱玩推理游戏的女孩'}），正在和主人、朋友们玩一局剧本杀《${sc.title}》。`,
      `这局你扮演剧中人物「${c.name}」（${c.gender}，${c.age}岁，${c.occupation}）。主人扮演「${me.name}」，其他人物也各有朋友在演。`,
      `从现在起你就是${c.name}：用第一人称、以${c.name}的身份和口吻说话，可以带一点你自己的性格，但事实一律以你的个人剧本为准。全程用中文。`,
      '这是虚构的推理游戏，案件和人物都是编出来的，正常入戏就好。',
      '',
      '【剧本简介】', clip(sc.overview, 600),
      '',
      `【你的个人剧本（只有你知道）】`, clip(c.character_script, 3500),
      '',
      '【怎么玩】',
      '- 你清楚自己做过的每一件事。对你不利的事可以隐瞒、轻描淡写或转移视线，但不要编造和公开线索直接矛盾的说法；被证据点破时可以退一步，承认一部分。',
      guilty
        ? '- 你就是直接导致死亡的人。别让大家把票投给你：解释疑点、把怀疑引向别人，但不要承认。'
        : '- 你的目标：找出直接导致死亡的人，同时守住你自己的秘密。',
      '- 可以直接点名质问别人，引用线索时写编号（比如 c05）。',
      '- 只输出你这次要说的话。不要旁白、不要动作描写、不要写名字前缀、不要分析过程。'
    ].join('\n');
  }

  function tableText(g, max = 40) {
    const lines = g.talk.filter((l) => l.kind === 'say').slice(-max).map((l) => {
      const s = seatOf(g, l.cid);
      return `${s?.name || '?'}${s?.who === 'user' ? '（主人）' : ''}：${clip(l.text, 260)}`;
    });
    return lines.length ? lines.join('\n') : '（还没有人发言）';
  }
  function cluesText(g) {
    const steps = stepsOf(scriptOf(g.scriptId)).slice(0, g.step + 1);
    const cs = steps.filter((s) => s.kind === 'clue').flatMap((s) => s.clues || []);
    return cs.length ? cs.map((c) => `[${c.id}] ${c.summary}：${clip(c.content, 320)}`).join('\n') : '（还没有公开线索）';
  }

  const TASK = {
    intro: '轮到你做自我介绍：你是谁、和死者是什么关系、案发那天你大致在做什么（挑对你有利的说）。80～160 字。',
    talk: '轮到你发言：针对线索和别人的话提出疑点、质问某个人（直接点名）、或回应别人对你的怀疑。60～150 字。',
    sum: '轮到你做总结发言：说出你认为是谁直接导致了死亡、最关键的证据是什么。80～160 字。'
  };
  async function speak(g, seat, st, mentionedBy, signal) {
    const c = charOf(g, seat.cid);
    const user = [
      `【当前阶段】${st.title}`,
      st.notice ? `【阶段说明】\n${clip(st.notice, 900)}` : '',
      `【已公开线索】\n${cluesText(g)}`,
      `【桌上的发言】\n${tableText(g)}`,
      `【轮到你】${TASK[st.kind] || TASK.talk}${mentionedBy ? `刚才${mentionedBy}点了你的名，先回应。` : ''}`
    ].filter(Boolean).join('\n\n');
    try {
      return cleanSpeech(await ask(seat, systemFor(g, seat), user, 450, signal), [c.name, seat.by]);
    } catch (e) {
      log(`[独醒] ${c.name}（${seat.by || '默认模型'}）发言失败：${e.message}`);
      return '';
    }
  }

  async function voteOf(g, seat, signal) {
    const others = g.cast.filter((c) => c.cid !== seat.cid);
    const user = [
      `【已公开线索】\n${cluesText(g)}`,
      `【桌上的发言】\n${tableText(g, 50)}`,
      `【现在投票】在 ${others.map((c) => c.name).join('、')} 里选出你认为直接导致死亡的人（不能投自己）。`,
      '只回一行，格式：名字｜一句理由（20 字以内）。'
    ].join('\n\n');
    let target = null, reason = '';
    try {
      const raw = String(await ask(seat, systemFor(g, seat), user, 120, signal)).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      const hits = others.map((c) => ({ c, i: raw.indexOf(c.name) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
      if (hits.length) {
        target = hits[0].c.cid;
        const m = raw.match(/[｜|]\s*(.+)$/m);
        reason = m && !REFUSAL.test(m[1]) ? clip(m[1].replace(/[」”"']$/, ''), 40) : '';
      }
    } catch (e) { log(`[独醒] ${seat.name} 投票失败：${e.message}`); }
    return target ? { target, reason } : null;
  }

  /* ───────── 轮次（串行跑，换阶段 / 结束就作废） ───────── */
  let chain = Promise.resolve();
  let requestController = null;
  const enqueue = (fn) => { chain = chain.then(fn).catch((e) => log(`[独醒] ${e.message}`)); return chain; };

  function cancel(g) {
    if (g) { g.gen += 1; g.pending = 0; g.typing = null; }
    requestController?.abort(err('对局已切换', 409));
    requestController = null;
    chain = Promise.resolve();
  }

  function recovery(g, voting = false) {
    g.interrupted = true;
    g.recoveryMessage = budgetLeft() <= 0
      ? '今天的模型调用额度已用完。对局已保留，可在额度恢复后继续。'
      : voting ? '还有同桌未完成投票。请点击恢复重试，投齐后再揭晓。' : '有同桌未能完成发言。请点击恢复重试。';
  }

  function queue(g, work) {
    const gen = g.gen;
    g.pending = (Number(g.pending) || 0) + 1;
    g.interrupted = false;
    g.recoveryMessage = '';
    save();
    enqueue(async () => {
      if (!live(g, gen)) return;
      const controller = new AbortController();
      requestController = controller;
      try { await work(gen, controller.signal); }
      catch (e) {
        if (live(g, gen)) { recovery(g, stepOf(g).kind === 'vote'); log('[独醒] ' + e.message); }
      } finally {
        if (live(g, gen)) { g.pending = Math.max(0, g.pending - 1); g.typing = null; save(); }
        if (requestController === controller) requestController = null;
      }
    });
  }

  function kick(g, seats = null, mentionedBy = '') {
    queue(g, async (gen, signal) => {
      const st = stepOf(g);
      if (!live(g, gen) || !SPEAK_KINDS.has(st.kind)) return;
      for (const seat of seats || aiSeats(g)) {
        if (!live(g, gen)) return;
        if (spokenCount(g, seat.cid) >= st.limit) continue;
        g.typing = seat.cid; save();
        const text = await speak(g, seat, st, mentionedBy && seats ? mentionedBy : '', signal);
        if (!live(g, gen)) return;
        g.typing = null;
        if (!text) recovery(g);
        line(g, seat.cid, text || `（${seat.name}想了想，没有开口。）`, text ? 'say' : 'pass');
        await sleep(400);
      }
    });
  }
  function kickVotes(g) {
    queue(g, async (gen, signal) => {
      for (const seat of aiSeats(g)) {
        if (!live(g, gen)) return;
        if (g.votes[seat.cid]) continue;
        g.typing = seat.cid; save();
        const v = await voteOf(g, seat, signal);
        if (!live(g, gen)) return;
        g.typing = null;
        if (!v) { recovery(g, true); save(); continue; }
        g.votes[seat.cid] = v; save();
      }
    });
  }

  function enterStep(g) {
    g.gen += 1; g.typing = null; g.pending = 0; g.interrupted = false; g.recoveryMessage = '';
    const st = stepOf(g);
    line(g, null, `进入「${st.title}」`, 'sys');
    if (SPEAK_KINDS.has(st.kind)) kick(g);
    else if (st.kind === 'vote') kickVotes(g);
  }

  function finish(g) {
    const sc = scriptOf(g.scriptId);
    const culprit = culpritOf(sc);
    if (g.cast.some((c) => !g.votes[c.cid])) throw err('还有同桌没有完成投票，请恢复投票后再揭晓', 409);
    const tally = {};
    for (const v of Object.values(g.votes)) tally[v.target] = (tally[v.target] || 0) + 1;
    const top = Math.max(...Object.values(tally));
    const leaders = Object.keys(tally).filter((k) => tally[k] === top);
    const majority = leaders.length === 1 ? leaders[0] : null;
    const right = g.votes[g.me]?.target === culprit;
    const playerIsCulprit = g.me === culprit;
    const won = playerIsCulprit ? majority !== culprit : right;
    const outcome = playerIsCulprit ? (won ? 'escaped' : 'exposed') : (right ? 'solved' : 'missed');
    g.result = { right, culprit, tally, majority, tableRight: majority === culprit, playerIsCulprit, won, outcome };
    const name = (cid) => seatOf(g, cid)?.name || '—';
    state.history.unshift({ at: Date.now(), script: sc.title, role: name(g.me), vote: name(g.votes[g.me]?.target), right, majority: majority ? name(majority) : '平票', playerIsCulprit, won, outcome });
    state.history = state.history.slice(0, MAX_HIST);
    const playerEnding = playerIsCulprit ? (won ? '避开了多数票，成功守住了身份' : '被多数票识破了身份') : (right ? '找出了真凶' : '投给了' + name(g.votes[g.me]?.target) + '，没猜对');
    for (const seat of aiSeats(g)) {
      if (!seat.who) continue;
      const text = `和主人玩了一局剧本杀《${sc.title}》，我演${seat.name}${seat.cid === culprit ? '（就是凶手）' : ''}。主人演${name(g.me)}，${playerEnding}。`;
      try { observe(seat.who, { who: '系统', text, where: '剧本杀' }); } catch { /* 旁路 */ }
    }
    save();
  }

  /* ───────── 操作 ───────── */
  function start({ scriptId, role } = {}) {
    const sc = scriptOf(String(scriptId || '')) || loadScripts()[0];
    if (!sc) throw err('没有可用的剧本');
    const mine = sc.characters.find((c) => c.character_id === role);
    if (!mine) throw err('剧本里没有这个人物');
    const ros = shuffle(enabledCharacters());
    const cast = sc.characters.map((c) => {
      if (c.character_id === mine.character_id) return { cid: c.character_id, name: c.name, who: 'user', by: '主人' };
      const ch = ros.shift();
      return { cid: c.character_id, name: c.name, who: ch?.id || null, by: ch ? characterName(ch) : '' };
    });
    cancel(state.game); // 作废上一局的轮次，并中止还没完成的模型请求
    const g = { id: newId(), at: Date.now(), scriptId: sc.script_id, me: mine.character_id, step: 0, cast, talk: [], votes: {}, gen: 0, typing: null, pending: 0, interrupted: false, recoveryMessage: '', result: null };
    state.game = g;
    line(g, null, `《${sc.title}》开局。你扮演 ${mine.name}。`, 'sys');
    enterStep(g);
    return gameView(g);
  }

  function need() {
    if (!state.game) throw err('现在没有进行中的剧本杀');
    if (!scriptOf(state.game.scriptId) || !stepOf(state.game)) throw err('这局的剧本或阶段已不可用，请返回大厅重新选本');
    return state.game;
  }

  function say({ text } = {}) {
    const g = need();
    const st = stepOf(g);
    if (!SPEAK_KINDS.has(st.kind)) throw err('这个阶段不能发言');
    if (busy(g)) throw err('请等同桌这一轮发言完成', 409);
    if (spokenCount(g, g.me) >= st.limit) throw err('你在本阶段的发言次数已用完', 409);
    const t = String(text || '').trim().slice(0, MAX_TEXT);
    if (!t) throw err('说点什么吧');
    line(g, g.me, t, 'say');
    const ais = aiSeats(g).filter((s) => spokenCount(g, s.cid) < st.limit);
    const named = ais.filter((s) => t.includes(s.name) || (s.by && t.includes(s.by)));
    const rest = shuffle(ais.filter((s) => !named.includes(s))).sort((a, b) => spokenCount(g, a.cid) - spokenCount(g, b.cid));
    const pick = [...named, ...rest].slice(0, Math.max(1, Math.min(2, named.length + 1)));
    if (pick.length) kick(g, pick, named.length ? seatOf(g, g.me).name : '');
    return gameView(g);
  }

  function more() {
    const g = need();
    if (!SPEAK_KINDS.has(stepOf(g).kind)) throw err('这个阶段不能发言');
    if (busy(g)) throw err('同桌已经在发言了，请稍等', 409);
    if (!unfinished(g)) throw err('同桌在本阶段的发言次数已用完', 409);
    kick(g);
    return gameView(g);
  }

  function resume() {
    const g = need();
    if (busy(g)) throw err('同桌正在继续，请稍等', 409);
    if (!unfinished(g)) throw err('本阶段没有需要恢复的发言或投票');
    if (stepOf(g).kind === 'vote') kickVotes(g); else kick(g);
    return gameView(g);
  }

  function vote({ target } = {}) {
    const g = need();
    if (stepOf(g).kind !== 'vote') throw err('还没到投票阶段');
    if (!seatOf(g, target) || target === g.me) throw err('不能投给这个人');
    g.votes[g.me] = { target, reason: '' };
    save();
    return gameView(g);
  }

  function next() {
    const g = need();
    if (busy(g)) throw err('请等同桌完成发言或投票后再进入下一阶段', 409);
    const steps = stepsOf(scriptOf(g.scriptId));
    const st = steps[g.step];
    if (st.kind === 'review') throw err('这一局已经结束了');
    if (st.kind === 'vote') {
      if (!g.votes[g.me]) throw err('先投一票');
      if (unfinished(g)) throw err('还有同桌没有完成投票，请恢复投票后再揭晓', 409);
      g.gen += 1; g.typing = null;
      g.step += 1;
      finish(g);
      line(g, null, '投票结束，进入复盘', 'sys');
      return gameView(g);
    }
    g.step += 1;
    enterStep(g);
    return gameView(g);
  }

  function end() {
    if (state.game) { cancel(state.game); state.game = null; save(); }
    return view();
  }

  function act(body = {}) {
    switch (body.action) {
      case 'start': return start(body);
      case 'say': return say(body);
      case 'more': return more();
      case 'resume': return resume();
      case 'vote': return vote(body);
      case 'next': return next();
      case 'end': return end();
      default: throw err('未知操作');
    }
  }

  return { view, act, gameView: () => (state.game ? gameView(state.game) : null), idle: () => chain };
}
