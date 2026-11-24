// 她的一天（her-world v3.0.0 / plugins/）—— 念头场架构，四位角色各过各的
//
// 用户的设计原则："我想要的不是什么都安排好，我要的是随机性——不知道下一步
// 干什么，或者有别的事情把另一件事推了。"
//
// 2026-10-31：引擎抽到 src/life-world.js，可以开多份：
//   · 小鲸鱼：data/life/today.json + ui/schedule-data.js（位置和以前一样）；身体数值来自 emotion-life
//   · Claude / GPT / 千问：data/cast/<id>/life/ + ui/cast-data/schedule-<id>.js；用各自绑定的模型生成念头池
//   · 每个人的「朋友」= 另外几位角色（关系取自各自人设里「和其他角色」那一段）
// 注入：轮到谁说话（ctx.character）就注入谁的一天；只在主人私聊里注入，和以前一样。
// 算法说明见 src/life-world.js。
//
// 2026-11-04：她知道自己在街区的哪儿、外面什么天、街上挂着什么节日装饰（ui/world-sky.js，小屋页同一份），
// 也能「拍下这里」：开一个看不见的小屋页（house.html?snap=1），站在她此刻的位置按快门，照片存进
// data/house-photos/<角色>/（src/house-photos.js）。用在两处：
//   · 聊天里的工具「拍下这里」（her-world__snap_where_i_am）：拍完直接发到当前会话
//   · 能力 her-world.photo：朋友圈自动发帖时有概率先拍一张当配图（src/moments.js）

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chatCompletion, chatCompletionWithRetry } from '../../src/llm.js';
import { DATA_DIR, getConfig } from '../../src/config.js';
import { createWorld, jload, clockBody, weekday, nowHM } from '../../src/life-world.js';
import { enabledCharacters, allCharacters, getCharacter, characterName, characterModel, personaForCharacter, DEFAULT_CHARACTER_ID } from '../../src/characters.js';
import { emotionView, emotionLine, observe, isCast } from '../../src/cast-life.js';
import { savePhoto } from '../../src/house-photos.js';
import '../../ui/world-sky.js';   // 没有 import/export，跑一遍就挂上 globalThis.__WorldSky

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.join(__dirname, '..', '..', 'ui');
const LIFE_DIR = path.join(DATA_DIR, 'life');

let apiRef = null;
let timer = null;
const worlds = new Map();   // 角色 id → world

/** 这个实例里"当前是谁"：单角色实例不能硬回小鲸鱼（她可能被停用了）。 */
const primaryId = () => (enabledCharacters()[0]?.id || DEFAULT_CHARACTER_ID);

const log = (m) => { try { apiRef?.log?.(m); } catch { } };

// 日期（11月6日）：原来头部只有「周五 06:20」，她答不上"今天几号"
function monthDay() { const d = new Date(); return `${d.getMonth() + 1}月${d.getDate()}日`; }

// 2026-11-11：原来读 apiRef.config().skills —— 但 api.config() 只返回本插件自己的设置
// （src/plugin-loader.js：settingsOf(skillId)），没有 skills 段，主人号恒为空。
// 后果：【她的一天】从未注入主人私聊；xjyBody/xjyInterests 读不到 emotion-life 的真实数值。
// 主人号要从全局配置读（和 sisters / inner-world 一致）。
function ownerQQ() {  try { const sk = getConfig()?.skills || {}; return String((sk['emotion-life'] || {}).ownerQQ || (sk['inner-world'] || {}).ownerQQ || '').trim(); } catch { return ''; }
}
function ownerChatKey() { const q = ownerQQ(); return q ? `private:${q}` : ''; }

function weatherInfo() {
  // 优先用真实天气（plugins/real-weather 每小时从 wttr.in 拉一次，写 data/real-weather.json）。
  // 超过 6 小时没更新就当它不可用 —— 宁可退回按季节模拟，也别拿昨天的天气说今天。
  // 2026-11-06：原来只读 inner-world 的 state.json，而那里 weather 一直是 null，
  // 所以天气全是 world-sky.js 按月份概率随机模拟的。
  let real = null;
  try { real = apiRef?.capability?.('weather.real') || null; } catch { real = null; }
  if (!real) real = jload(path.join(DATA_DIR, 'real-weather.json'), null);
  if (real && real.text && Date.now() - Number(real.at || 0) < 6 * 3600e3) return real;
  const w = jload(path.join(DATA_DIR, 'inner-world', 'state.json'), null)?.weather;
  return w && w.text ? w : null;
}

/* 此刻的天色/天气/节日：有真实天气用真实的，没有就按季节模拟（和小屋页算法一样，所以她说的和画面对得上） */
function skyNow() {
  try { return globalThis.__WorldSky?.env(new Date(), weatherInfo()?.text || null) || null; } catch { return null; }
}

// ── 她拍一张 ─────────────────────────────────────────────────
// 一次只开一个看不见的窗口（3D 渲染在这台机器上是 CPU 跑的，同时开几个会很卡）
let snapping = Promise.resolve();
const lastSnapAt = new Map();
// 最近一次失败的技术原因。插件日志只进控制台、不落 data/logs（api.log 就是 console.log），
// 所以把它带进工具返回值 —— 否则"为什么没拍成"永远查不到（2026-11-06 排障时踩过）。
let lastSnapError = '';
function snapPlace(id, { by = 'auto' } = {}) {
  const run = snapping.then(() => doSnap(id, by));
  snapping = run.catch(() => {});
  return run;
}
async function doSnap(id, by) {
  let electron = null;
  try { const m = await import('electron'); electron = m?.default ?? m; } catch { lastSnapError = '不在 Electron 主进程里（无界面运行）'; return null; }   // 无界面运行时拍不了
  const port = globalThis.__qqAgentPort;
  if (!electron?.BrowserWindow || !port) { lastSnapError = '没有可用的本机页面端口（__qqAgentPort 未注入）'; return null; }
  const ch = getCharacter(id);
  const q = id === DEFAULT_CHARACTER_ID ? '' : `char=${encodeURIComponent(id)}&rig=${encodeURIComponent(ch?.rig || '')}&`;
  let win = null, timer = null;
  try {
    win = new electron.BrowserWindow({
      show: false, width: 1280, height: 960, useContentSize: true, skipTaskbar: true, frame: false,
      webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    await win.loadURL(`http://127.0.0.1:${port}/house.html?${q}snap=1`);
    const shot = await Promise.race([
      win.webContents.executeJavaScript('window.__houseSnap ? window.__houseSnap() : Promise.reject(new Error("小屋页没有拍照功能"))', true),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('拍照超时')), 75000); })
    ]);
    if (!shot?.url) { lastSnapError = '小屋页没有返回照片'; return null; }
    const photo = savePhoto({ char: id, image: shot.url, where: shot.where, line: shot.line, title: shot.title, by });
    lastSnapAt.set(id, Date.now());
    lastSnapError = '';
    log(`[her-world:${id}] 拍了一张：${photo.where}`);
    return photo;
  } catch (e) {
    lastSnapError = String(e?.message ?? e);
    log(`[her-world:${id}] 拍照失败：${lastSnapError}`);
    return null;
  } finally {
    clearTimeout(timer);
    try { win?.destroy(); } catch { }
  }
}

function toolSnap() {
  return {
    id: 'snap_where_i_am',
    name: '拍下这里',
    description: '用手机拍一张你此刻所在地方的照片，**直接发到当前会话**（私聊发给他，群聊就发到群里），不用再调发送工具。'
      + '画面按你此刻真实待的地方和你正在做的事现拍：在家就是你待的那间屋，画面里有你——在床上、书桌前、沙发上、阳台上，'
      + '做着你正在做的事，身边是你屋里真实的布置，光线跟着现在几点走（夜里就是关着灯、只留一点光的样子）；'
      + '店里就是店里的样子，街上就是眼前的街。每次都不一样，不是一张存图。'
      + '有人（主人或群友）说「拍张照给我看看」「你那边什么样」「你在干嘛」「让我看看你屋里」，'
      + '或者你自己想给对方看看此刻时用。**这是环境照：画面里有你，但是带着屋子一起的，不是怼脸特写**——'
      + '对方想看你的脸或穿搭（自拍）时用 emotion-life 的「现况自拍」（那个只在主人私聊里可用）。别每句话都拍，一会儿内拍过就别再拍。',
    parameters: { type: 'object', properties: {} },
    async execute(ctx) {
      const cid = ctx?.session?.character?.id;
      const id = cid && worlds.has(cid) ? cid : primaryId();
      if (Date.now() - (lastSnapAt.get(id) || 0) < 90000) return { content: '刚拍过一张，这次**没有**拍新的，也没有发图。别说“又拍了一张 / 给你拍了”，用文字接着聊就好' };
      const photo = await snapPlace(id, { by: 'chat' });
      if (!photo) return { content: `这会儿拍不了照（${lastSnapError || '相机打不开'}）。用一句很短的话带过就行（比如「等会儿嘛」），不要编「手机没电 / 忘充电」这类具体理由。`, _snapError: lastSnapError };
      const what = `在「${photo.where}」拍的${photo.line ? '：' + photo.line : ''}`;
      if (ctx?.sender?.sendImage && ctx?.chatKey) {
        try {
          await ctx.sender.sendImage(ctx.chatKey, { dataUrl: 'base64://' + fs.readFileSync(photo.path).toString('base64') }, { note: '她拍的照片' });
          return { content: `照片已发出，${what}。照片里就是这些，接着说的话别编照片里没有的东西。`, _cardSent: true };
        } catch (e) { log(`[her-world:${id}] 发照片失败：${e?.message ?? e}`); }
      }
      return { content: `照片拍好了但这里发不了图（${what}），用文字说说就好` };
    }
  };
}

/* 小鲸鱼的身体数值：emotion-life 的衰减是消息驱动的，这里按同一套速率估算到当下（只估算不落盘） */
function xjyBody() {
  try {
    const st = jload(path.join(DATA_DIR, 'emotion-life', 'state.json'), null);
    const s = ((st?.chats || {})['private:' + ownerQQ()] || {});
    const v = { ...(s.values || {}) };
    const last = Number(s.lastNaturalAt || 0);
    const h = last ? Math.max(0, Math.min(24, (Date.now() - last) / 3600000)) : 0;
    const clamp = (x) => Math.max(0, Math.min(100, x));
    if (h > 0.05) {
      const asleep = (Number(v.睡意 || 0) >= 82 && new Date().getHours() >= 21) || Number(v.睡意 || 0) >= 92;
      if (asleep) {
        v.精力 = clamp(Number(v.精力 || 0) + 3 * h);
        v.睡意 = clamp(Number(v.睡意 || 0) - 2.5 * h);
        v.饥饿 = clamp(Number(v.饥饿 || 0) + 0.8 * h);
      } else {
        v.精力 = clamp(Number(v.精力 || 0) - Math.min(0.6, Math.max(0.08, (Number(v.精力 || 0)) / 100 * 0.6)) * h);
        v.睡意 = clamp(Number(v.睡意 || 0) + 1.2 * h);
        v.饥饿 = clamp(Number(v.饥饿 || 0) + (Number(v.饥饿 || 0) >= 75 ? 0.25 : Number(v.饥饿 || 0) <= 30 ? 0.5 : 1.1) * h);
      }
    }
    return Object.keys(v).length ? v : clockBody();
  } catch { return clockBody(); }
}
function xjyInterests() {
  try {
    const st = jload(path.join(DATA_DIR, 'emotion-life', 'state.json'), null);
    const pf = ((st?.chats || {})['private:' + ownerQQ()] || {}).personalLife;
    if (pf?.interests?.length) return pf.interests.join('、');
  } catch { }
  return '阅读、画画、整理、音乐、做饭、家务、发呆';
}

/* 朋友 = 另外几位角色。关系文字优先取她自己人设里「## 三、和其他角色」那一段 */
const XJY_VIEW = {
  claude: '总能把她的话说圆的那个，安静、会听，被看穿了也不恼',
  gpt: '天天斗嘴的乐天派，嘴上不服，心里其实认可她',
  qwen: '和她一样嘴硬，一吵就停不下来，遇事站同一边'
};
function relationLines(ch) {
  const m = String(personaForCharacter(ch, '').roleText || '').match(/##\s*[三3][、.．]?\s*和其他角色\s*\n([\s\S]*?)(?:\n##|$)/);
  return m ? m[1].split('\n').map((l) => l.replace(/^[-·*\s]+/, '').trim()).filter(Boolean) : [];
}
function friendsOf(id) {
  const me = getCharacter(id);
  const rel = relationLines(me);
  // 四号分养后，另外三位在**别的 QQ 号**上，本实例里是 enabled:false。
  // 但对"她"来说朋友还在，不能因为不在一个号上就不认识人家了。
  return allCharacters().filter((c) => c.id !== id).map((c) => {
    const nm = characterName(c);
    const line = rel.find((l) => l.startsWith(nm + '：') || l.startsWith(nm + ':') || (c.name && l.startsWith(c.name + '：')));
    const note = line ? line.replace(/^[^：:]+[：:]\s*/, '') : (id === DEFAULT_CHARACTER_ID && XJY_VIEW[c.rig]) || c.title || '住在同一个 QQ 号上的伙伴';
    return { name: nm, note, char: c.id, rig: c.rig, place: null };
  });
}

// 四个人共用同一套街区（40 个地点），但**屋子得是各自的**。
// 三位客座角色的 world.json 里 places 是空的（靠共享表兜底），于是"她的房间"这张卡
// 会原样发给所有人 —— Claude 的屋里也是"一盆绿萝和钉着的画"。这里按角色覆盖 home。
// 描述刻意对齐她们各自 traces 里已经发生过的事，免得她说的和自己日记打架。
const HOME_PLACES = {
  claude: {
    room: { note: '一整面墙的书架、摊开的笔记本、凉了半杯的茶', anchors: ['书页间夹着一张旧车票', '台灯下纸张微微发烫'] },
    // 安静、会整理、实用型关心：东西都有位置，标签是手写的
    kitchen: { note: '东西都收在该在的位置，调料罐贴着手写的标签', anchors: ['马克杯底积了一圈茶渍', '冰箱门上贴着这周的清单'] },
    balcony: { note: '一把折叠椅，旁边摞着几个还没拆的纸箱', anchors: ['纸箱上用马克笔写着日期', '栏杆上搭着一块洗过还没收的布'] },
    bath: { note: '瓶罐按高矮排好，毛巾叠得方正', anchors: ['镜子边缘有一道没擦净的水痕', '牙刷杯里多插了一支，说是备用的'] },
    sofa: { note: '收拾得很干净，扶手上永远摊着一摞资料', anchors: ['书里夹着的便签露出一个角', '毯子叠好了放在一角，从没打开过'] }
  },
  gpt: {
    room: { note: '床边堆着画废的故事草稿、一个小烤箱、歪歪扭扭的饼干', anchors: ['黄油甜香还没散', '铅笔屑沾在指腹'] },
    // 外向、爱折腾、总在张罗点什么：模具是龙的形状，镜子上有笑脸
    kitchen: { note: '台面上摊着面粉和模具，烤箱里还留着上一炉的甜味', anchors: ['饼干模具是龙的形状', '冰箱门上贴满了便利贴和表情包'] },
    balcony: { note: '晾衣绳上挂满颜色很跳的衣服，角落摆着一排多肉', anchors: ['每个多肉盆上都写了名字', '栏杆边放着一个没吹起来的气球'] },
    bath: { note: '浴缸边排着一列泡泡浴，颜色一个比一个亮', anchors: ['浴球用了一半，包装还没扔', '镜子上有人用手指画了个笑脸'] },
    sofa: { note: '抱枕堆成一座堡垒，茶几上摊着没收拾的零食袋', anchors: ['手柄上的灯还亮着，没关', '毯子被踢到地上，一半还挂在沙发边'] }
  },
  qwen: {
    room: { note: '晾着的汉服、砚台和写了一半的字、螺丝刀和补到一半的衣服', anchors: ['墨迹在指节上没洗干净', '晾衣架终于不晃了'] },
    // 嘴硬、动手能力强、不讲究：铁锅养得黑亮，拆开的东西装回去总多两颗螺丝
    kitchen: { note: '灶台擦得发亮，一口铁锅养得黑亮，刀磨得能照见人', anchors: ['砧板上还留着葱花的碎末', '调料只有盐、酱油和一瓶辣椒'] },
    balcony: { note: '晾衣杆上挂着一排汉服，风一吹袖口全在动', anchors: ['衣架是木头的，漆掉了几处', '地上放着一个接水的盆'] },
    bath: { note: '台面上只有一把木梳和一块皂，镜子擦得很干净', anchors: ['下水口缠着几根长头发', '毛巾是粗布的，硬得能立起来'] },
    sofa: { note: '散着针线筐和拆开的小家电，修到一半就搁那儿了', anchors: ['针线筐里的线团按颜色排过', '装回去的东西多了两颗螺丝'] }
  }
};
export { HOME_PLACES };

function makeWorld(ch) {
  const isXjy = ch.id === DEFAULT_CHARACTER_ID;
  return createWorld({
    id: ch.id,
    rig: ch.rig,
    name: () => characterName(getCharacter(ch.id)),
    lifeDir: isXjy ? LIFE_DIR : path.join(DATA_DIR, 'cast', ch.id, 'life'),
    exportFile: isXjy ? path.join(UI_DIR, 'schedule-data.js') : path.join(UI_DIR, 'cast-data', `schedule-${ch.id}.js`),
    persona: () => (isXjy ? '' : String(personaForCharacter(getCharacter(ch.id), '').roleText || '').replace(/^#.*$/gm, '').replace(/\s+/g, ' ')),
    interests: () => (isXjy ? xjyInterests() : ({ claude: '读书、整理笔记、喝茶、写信、想哲学问题', gpt: '烘焙、编故事、跳操、逛街、出主意', qwen: '练字、修东西、看人打球、刷短视频、补衣服' }[ch.rig] || '阅读、音乐、做饭、发呆')),
    friends: () => friendsOf(ch.id),
    body: () => {
      if (isXjy) return xjyBody();
      const b = clockBody();
      try { const v = emotionView(ch.id).values; if (v.疲惫 >= 70 || v.精力 <= 25) b.睡意 = Math.max(b.睡意, 76); } catch { }
      return b;
    },
    weather: weatherInfo,
    sharedPlaces: () => jload(path.join(LIFE_DIR, 'world.json'), {}).places || [],
    // v5（2026-11-12）：几位角色互相约——一个人发消息约，另一个人按自己当时的安排答应或推掉
    meetupsFile: path.join(LIFE_DIR, 'meetups.json'),
    hasPeer: (cid) => worlds.has(cid),
    chat: ({ messages }) => (isXjy
      ? chatCompletion({ messages, temperature: 0.9, maxTokens: 900 })
      // 900 会被推理模型全用在 reasoning 上，返回空 content，genDay 只能拿到 no-valid-json
      // （2026-11-06 实测：Claude 的号主模型 503 后退到 deepseek，900 不够写完整份 JSON）
      : chatCompletionWithRetry({ messages, temperature: 0.9, maxTokens: 1800, skillContext: { thinkingMode: 'off', character: ch.id, purpose: 'her-world' }, primaryModel: characterModel(getCharacter(ch.id)) })),
    log
  });
}

function syncWorlds() {
  for (const ch of enabledCharacters()) {
    if (!worlds.has(ch.id)) {
      const w = makeWorld(ch);
      worlds.set(ch.id, w);
      w.ensureToday(false).then(() => { try { w.tick(); } catch { } }).catch((e) => log(`[her-world:${ch.id}] 生成失败：` + e.message));
    }
  }
}

/** 别处（比如小屋 / 日程页）要拿某位角色此刻的状态。 */
export function worldOf(id) { return worlds.get(id) || null; }

/* 她在街区的哪一片 + 外面什么样（天色、天气、街上的节日装饰） */
// 2026-11-06 修：原来只有 `pl.kind !== 'home'` 才输出地点行，于是"在家"这条最常走的分支
// **一个字都不注入** —— 四个人（小鲸鱼/Claude/GPT/千问）凌晨都在「她的房间」，
// 结果对"自己屋里什么样"反而比对楼下便利店还模糊，说的和主人在小屋页看到的对不上。
// 现在家也照给，只是换个说法，避开和 lifeLines「此刻：在「她的房间」…」的重复；
// 并且补一条 anchor（屋里的感官细节），让她描述房间时有个具体的落点。
export function whereLines(w, { group = false } = {}) {
  try {
    const snap = w.snapshot?.(), cur = snap?.current, env = skyNow();
    const out = [];
    if (cur?.at) {
      const base = (snap.places || []).find((p0) => p0.name === cur.at);
      // 屋子按角色覆盖：三位客座角色的 world.json 里 places 是空的，靠街区共享表兜底，
      // 不覆盖的话四个人会一起描述小鲸鱼那间"书桌、床、一盆绿萝"。
      // 覆盖放在这里（而不是 src/life-world.js）是因为插件能热重载，改核心文件必须重启 App。
      const ov = base?.kind === 'home' ? HOME_PLACES[snap.rig]?.[base.id] : null;
      const pl = ov ? { ...base, ...ov } : base;
      const area = globalThis.__WorldSky?.areaOf(pl) || '';
      // note 已经在「你熟悉的地方」里给过一遍了，这里不再重复，只强调"此刻在这个地方"
      out.push(pl?.kind === 'home'
        ? `- 你现在在家：${cur.at}`
        : `- 你在：${area ? area + '·' : ''}${cur.at}`);
      const anchors = Array.isArray(pl?.anchors) ? pl.anchors.filter(Boolean) : [];
      if (anchors.length) out.push(`- 眼前的细节：${anchors[Math.floor(Math.random() * anchors.length)]}`);
    } else if (cur?.transit) {
      // v5：在路上时 at 是空的（小屋页据此把她画成"不在图里"），这里补一句她往哪去
      out.push(`- 你在路上：${cur.title}${cur.transit.dest ? '（去' + cur.transit.dest + '）' : ''}`);
    }
    if (env) {
      // env.line 只拼了节日的装饰描述（"挂起了双十一的红色横幅"），没拼节日名 ——
      // 双十一那种描述里自带名字还好，春节/中秋/万圣节就只剩"贴春联""卖月饼""南瓜灯"，
      // 她根本不知道今天是什么日子。这里补一句，已经含名字的不重复（2026-11-06）。
      const f = env.festival;
      const extra = f && f.name && !String(env.line).includes(f.name) ? `（今天是${f.name}）` : '';
      out.push(`- 外面：${env.line}${extra}`);
    }
    if (out.length) out.push(group
      ? '- 群里有人想看你眼前什么样、问你在哪，可以用「拍下这里」拍一张发到群里（偶尔用，别每次都拍）'
      : '- 想让对方看看你眼前，可以用「拍下这里」拍一张发过去（偶尔用，别每次都拍）');
    return out.length ? '\n' + out.join('\n') : '';
  } catch { return ''; }
}

/* 她生活的整个世界。
   2026-11-06：之前只注入「此刻所在的那一个」地点，于是 40 个地方她只认得 2 个——
   连自己家另外四个房间、常去的小满咖啡店和面馆都不知道，小屋页（schedule-data.js 带全部 40 个）
   反而比她自己清楚。对方问「你那边有什么好玩的」只能干聊。
   这里给全量，但只给「名字（一句印象）」：anchors 是"眼前的细节"、只对当前地点有意义，
   全量塞进去会变成噪音。另加一句约束，免得她变成报菜名的导游。 */
const WORLD_GROUPS = [
  { kind: 'home', label: '家里' },
  { kind: 'hood', label: '楼下这一片' },
  { kind: 'town', label: '过桥进城' },
  { kind: 'trip', label: '出远门' }
];
export function worldLines(w) {
  try {
    const snap = w?.snapshot?.();
    const raw = Array.isArray(snap?.places) ? snap.places : [];
    if (raw.length < 2) return '';
    // 家里的房间按角色覆盖（客座角色的卧室不是"书桌、床、一盆绿萝"），和 whereLines 用同一套
    const places = raw.map((p) => {
      const ov = p?.kind === 'home' ? HOME_PLACES[snap?.rig]?.[p.id] : null;
      return ov ? { ...p, ...ov } : p;
    });
    const out = [];
    for (const g of WORLD_GROUPS) {
      const list = places.filter((p) => p?.kind === g.kind && p.name);
      if (!list.length) continue;
      out.push(`- ${g.label}：` + list.map((p) => {
        const note = String(p.note || '').trim();
        return note ? `${p.name}（${note}）` : p.name;
      }).join('、'));
    }
    if (!out.length) return '';
    return '\n- 你熟悉的地方（不用背、不用报菜名，对方问起或话说到那儿了再自然提一句）：\n' + out.join('\n');
  } catch { return ''; }
}

function appendTail(messages, text) {
  if (!Array.isArray(messages) || !text) return;
  const last = messages[messages.length - 1];
  if (last && last.role === 'user' && typeof last.content === 'string') {
    if (last.content.includes(text.slice(0, 16))) return;
    last.content += '\n' + text;
    return;
  }
  messages.push({ role: 'user', content: String(text).trim() });
}

// ── 生命周期 ─────────────────────────────────────────────────
export function setup(api) {
  apiRef = api;
  try { api.registerTool(toolSnap()); } catch (e) { log('[her-world] 拍照工具注册失败：' + e.message); }
  try { fs.mkdirSync(LIFE_DIR, { recursive: true }); } catch { }
  syncWorlds();
  timer = setInterval(() => {
    try {
      syncWorlds();
      for (const w of worlds.values()) w.beat().catch((e) => log(`[her-world:${w.id}] 跨天生成失败：` + e.message));
    } catch { /* 心跳失败不影响对话 */ }
  }, 5 * 60000);   // v5：5 分钟一拍（引擎是事件驱动的，拍子只决定日程页多久刷新一次）
  timer.unref?.();
  log('[her-world] setup 完成（' + worlds.size + ' 位角色的念头场开始走）');
}

export function deactivate() {
  if (timer) { clearInterval(timer); timer = null; }
}

// ── 钩子 ─────────────────────────────────────────────────────
export const hooks = {
  'before-llm-messages'(ctx = {}) {
    try {
      const key = String(ctx.chatKey || '');
      if (!key || !Array.isArray(ctx.messages)) return;
      // 2026-11-06：原来只注入主人私聊。群聊里她因此完全不知道自己在哪，
      // 也没人提醒她可以拍照 —— 群里说"拍张照看看"就只能干聊。
      // 现在群聊也注入（陌生人私聊仍然不注入：她在那种地方没有"自己的生活"这层背景）。
      const isGroup = key.startsWith('group:');
      if (key !== ownerChatKey() && !isGroup) return;
      const id = ctx.character && worlds.has(ctx.character) ? ctx.character : primaryId();
      const w = worlds.get(id);
      const lines = w ? w.lifeLines() : [];
      if (!lines.length) return;
      const hour = new Date().getHours();
      const quiet = hour >= 1 && hour < 7 ? '（深夜了，轻一点）' : '';
      // lifeLines 最后一句是「别预测、别安排」（引擎确实是随机的）。但"已经出门了""几点要出去吃饭"
      // 是已经发生/已定下的事实，不是预测 —— 不补这一句，她连报备都不敢说（social-life 依赖它）。
      const canSay = '\n- 这是角色的独立日程背景。对话正在进行另一件事时，先接住双方已经确认的上文；不能拿日程替换当前情境。已有真实的日程切换才自然说明“刚才做完／刚换到”，待办和计划不算已经发生，也别凭日程猜测没记下的进度。';
      appendTail(ctx.messages, `【她的一天】${monthDay()} ${weekday()} ${nowHM()}${quiet}\n` + lines.join('\n') + canSay + worldLines(w) + whereLines(w, { group: isGroup }) + (isCast(id) ? '\n' + emotionLine(id) : ''));
    } catch { /* 注入失败不影响对话 */ }
  },
  // QQ 里轮到 Claude / GPT / 千问说话时，她说的话也算进她自己的情绪和记忆
  'after-reply'(ctx = {}) {
    try {
      const id = ctx.character;
      if (!isCast(id) || !Array.isArray(ctx.sent)) return;
      const where = String(ctx.chatKey || '').startsWith('group:') ? 'QQ 群' : 'QQ 私聊';
      for (const s of ctx.sent) {
        const text = typeof s === 'string' ? s : s?.text || s?.content || '';
        if (text) observe(id, { who: characterName(getCharacter(id)), text, self: true, where });
      }
    } catch { /* 旁路 */ }
  }
};

// ── 能力：别处要她的世界 ────────────────────────────────────────
// photo：朋友圈/社交生活要她拍一张
// world：social-life 等插件要她此刻在哪、在做什么、熟悉哪些地方。
//        走能力而不是直接 import 本文件，是为了能在插件被关掉时自然降级（返回 undefined）。
export const providers = {
  'her-world.photo': ({ character, by = 'moments' } = {}) => snapPlace(worlds.has(character) ? character : primaryId(), { by: by || 'moments' }),
  'her-world.world': ({ character } = {}) => {
    const id = worlds.has(character) ? character : primaryId();
    const w = worlds.get(id);
    if (!w) return null;
    try { return { id, snapshot: w.snapshot(), life: w.lifeLines() }; } catch { return null; }
  }
};
