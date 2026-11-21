// 熵核回廊 · 横版动作肉鸽（2026-11-01）：玩法照「苍翼：混沌效应」那一类 —— 房间制战斗、三选一祝福、Boss、局外成长。
// 战斗全在前端（ui/chaos/），后端只做一件事：房间之间 / 打倒 Boss / 倒下时，让同队的另一位角色
// 用她自己绑定的模型（characters.js 的 characterModel）说一句话。
//
// · 每次请求最多一次模型调用；失败 / 拒答 / 额度用完时返回预置台词（fallback: true），游戏不受影响。
// · 省钱闸门：每天最多 chaos.dailyBudget 次模型调用（默认 120）。
// · 存 data/chaos.json：只存当天的调用计数。战绩和局外成长存在前端 localStorage。
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getConfig } from './config.js';
import { chatCompletionWithRetry } from './llm.js';
import { enabledCharacters, characterName, characterModel } from './characters.js';

const FILE = path.join(DATA_DIR, 'chaos.json');
const MAX_TEXT = 60;
const SKETCH = {
  deepseek: '嘴硬又能干的鲸鱼女仆，爱逞强，说话带点小傲娇',
  claude: '温柔安静的橙发学者，说话慢条斯理，偶尔冒一句很准的话',
  gpt: '外向元气的白龙少女，爱开玩笑，说话快',
  qwen: '嘴硬心软的蓝发汉服少女，说话短、冲、直'
};
const HERO = { deepseek: '小鲸鱼', claude: 'Claude', gpt: 'GPT', qwen: '千问' };
const EVENTS = {
  start: '刚刚踏进回廊第一层，准备出发',
  clear: '刚清完一个房间，正在挑下一扇门',
  elite: '刚打倒一只精英怪',
  boss: '刚刚打倒了这一层的 Boss',
  floor: '走进了新的一层',
  hurt: '血量很低了，还在硬撑',
  death: '倒下了，这一局结束',
  win: '打穿了整座回廊，通关了'
};
const FALLBACK = {
  deepseek: { start: '走吧，我在后面看着。', clear: '收拾干净了。下一间。', elite: '哼，就这？', boss: '……还行，算你厉害。', floor: '这层的味道不太对，小心。', hurt: '别逞强！退一步！', death: '……我把你捞回来。下次再来。', win: '我就知道你行。' },
  claude: { start: '慢慢来，我们一间一间走。', clear: '做得很好。左边那扇门看起来更安全。', elite: '它的破绽在出招之后。', boss: '……漂亮。休息一下再走。', floor: '空气变了，注意节奏。', hurt: '先拉开距离，好吗？', death: '没关系，这次我们学到了很多。', win: '谢谢你一路走到这里。' },
  gpt: { start: '冲冲冲！今天必通关！', clear: '下一间！我赌有好东西！', elite: '精英？精英也就那样嘛！', boss: '耶——！Boss 倒啦！', floor: '新地图！好耶！', hurt: '哇哇哇血条！快闪开！', death: '呜……下把我请你吃好吃的！', win: '我们是最强的！' },
  qwen: { start: '……跟紧。', clear: '下一个。', elite: '碍事。', boss: '……还算像样。', floor: '别分心。', hurt: '笨蛋，躲啊！', death: '……下次别死。', win: '哼。……还不错。' }
};
const REFUSAL = /I cannot|I can't|I'm sorry|I am sorry|as an AI|safety polic|I won't|cannot comply|无法协助|不能协助|无法扮演/i;
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function cleanLine(raw, name) {
  let s = String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!s || REFUSAL.test(s)) return '';
  s = s.split('\n').map((x) => x.trim()).filter(Boolean)[0] || '';
  if (name) s = s.replace(new RegExp(`^\\**${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\**\\s*(（[^）]*）)?\\s*[:：]\\s*`), '');
  s = s.replace(/^[「“"'](.*)[」”"']$/s, '$1').trim();
  if (!/[\u4e00-\u9fff]/.test(s)) return '';
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
}

export function createChaos({ log = console.log, chat = chatCompletionWithRetry } = {}) {
  let usage = { day: dayKey(), calls: 0 };
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw?.usage?.day) usage = { day: String(raw.usage.day), calls: Math.max(0, Number(raw.usage.calls) || 0) };
  } catch { /* 第一次用 */ }
  const save = () => {
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE + '.tmp', JSON.stringify({ version: 1, usage }));
      fs.renameSync(FILE + '.tmp', FILE);
    } catch (e) { log(`[熵核回廊] 保存失败：${e.message}`); }
  };
  const budget = () => { const n = Number(getConfig().chaos?.dailyBudget); return Number.isFinite(n) ? Math.min(2000, Math.max(0, Math.round(n))) : 120; };
  const budgetLeft = () => { if (usage.day !== dayKey()) usage = { day: dayKey(), calls: 0 }; return budget() - usage.calls; };
  const roster = () => enabledCharacters().map((c) => ({ id: c.id, rig: c.rig, name: characterName(c) }));

  function view() {
    budgetLeft();
    return { roster: roster(), usage: { calls: usage.calls, budget: budget() } };
  }

  /** body: { hero: rig, speaker?: rig, event, floor, room, boss, hp, blessings: [名字] } */
  async function line(body = {}) {
    const event = EVENTS[body.event] ? body.event : 'clear';
    const hero = HERO[body.hero] ? body.hero : 'deepseek';
    const chars = enabledCharacters();
    let sp = body.speaker && body.speaker !== hero ? chars.find((c) => c.rig === body.speaker) : null;
    if (!sp) sp = pick(chars.filter((c) => c.rig !== hero).length ? chars.filter((c) => c.rig !== hero) : chars);
    const rig = sp?.rig || pick(Object.keys(FALLBACK).filter((r) => r !== hero));
    const who = sp ? { id: sp.id, rig, name: characterName(sp) } : { id: rig, rig, name: HERO[rig] };
    const fallback = () => ({ who, text: FALLBACK[rig]?.[event] || '……', fallback: true, usage: { calls: usage.calls, budget: budget() } });
    if (!sp || budgetLeft() <= 0) return fallback();

    const heroName = chars.find((c) => c.rig === hero) ? characterName(chars.find((c) => c.rig === hero)) : HERO[hero];
    const system = `你是${who.name}，${SKETCH[rig] || '一个可爱的伙伴'}。你和${heroName}组队闯一个叫「熵核回廊」的动作游戏地牢（共三层，每层尽头有 Boss）。这是轻松的游戏陪玩，不涉及现实。
只说一句话，15～40 个字，口语、像在队伍语音里随口说的；不要加引号、名字前缀、动作描写或表情符号。`;
    const facts = [
      `现在：${heroName}${EVENTS[event]}。`,
      `位置：第 ${Math.max(1, Number(body.floor) || 1)} 层第 ${Math.max(1, Number(body.room) || 1)} 间。`,
      body.boss ? `对手：${clip(body.boss, 20)}。` : '',
      Number.isFinite(Number(body.hp)) ? `${heroName}剩余血量约 ${Math.round(Math.max(0, Math.min(100, Number(body.hp))))}%。` : '',
      Array.isArray(body.blessings) && body.blessings.length ? `已拿到的祝福：${body.blessings.slice(-5).map((x) => clip(x, 12)).join('、')}。` : ''
    ].filter(Boolean).join('\n');
    usage.calls += 1;
    save();
    try {
      const r = await chat({
        messages: [{ role: 'system', content: system }, { role: 'user', content: `${facts}\n用${who.name}的口吻对${heroName}说一句。` }],
        temperature: 0.95,
        maxTokens: 120,
        skillContext: { thinkingMode: 'off', character: sp.id, purpose: 'chaos' },
        primaryModel: characterModel(sp)
      }, 1);
      const c = r?.message?.content;
      const text = cleanLine(typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x?.text || '').join('') : '', who.name);
      if (!text) return fallback();
      return { who, text, fallback: false, usage: { calls: usage.calls, budget: budget() } };
    } catch (e) {
      log(`[熵核回廊] ${who.name} 没说出话：${e.message}`);
      return fallback();
    }
  }

  return { view, line };
}
