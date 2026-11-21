// 离线生成「手机遥控」的选项清单 → data/emotion-life/remote-meta.json
//
// 为什么离线生成：运行时在宿主进程里 import 插件会触发 ESM 循环依赖，
// await 永久挂起；用 execFileSync 取数据又会同步阻塞整个事件循环。
// 所以：改完插件数据后跑一次本脚本，服务端启动时只读那个 JSON。
//
// 用法：node gen-remote-meta.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.join(HERE, 'index.js');
// emotion-life → plugins → app → resources → QQ Agent（上 4 级），data 在安装目录根下
const OUT = path.join(HERE, '..', '..', '..', '..', 'data', 'emotion-life', 'remote-meta.json');

const mod = await import('file:///' + PLUGIN);
const I = mod.internals || {};

/** 插件清单：开关的名称/说明、默认值都以它为准（唯一权威）。 */
const MANIFEST = JSON.parse(fs.readFileSync(path.join(HERE, 'plugin.json'), 'utf8'));

const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** 分类表 { id: {label, icon} } 转成前端好用的数组，保持原始顺序。 */
function catList(map) {
  return Object.entries(map || {}).map(([id, v]) => ({
    id,
    label: String(v?.label || id),
    icon: String(v?.icon || '')
  }));
}

/* ── 用户配置：档位阈值可以改，必须按"实际生效"的那份反推 ──
 * zoneLevelThresholds / zoneExpMax 都能在电脑端设置里改。只按 plugin.json 的
 * 默认值反推，一旦用户改过，App 显示「档2」而插件内部判「档1」——两边不一致。
 */
const CFG_FILE = path.join(HERE, '..', '..', '..', '..', 'data', 'config.json');
let USER_CFG = {};
try {
  USER_CFG = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'))?.skills?.['emotion-life'] || {};
} catch { USER_CFG = {}; }
const SETTINGS = { ...(MANIFEST.settings || {}), ...USER_CFG };

/**
 * 反推档位阈值：从 0 往上逐个喂给 levelOf()，记录等级发生变化的位置。
 *
 * 为什么不直接抄常量：poseThresholds / hiddenThresholds 没有导出到 internals，
 * 硬编码一份副本以后插件改了就对不上。反推则永远跟插件同步。
 */
function deriveThresholds(levelOf, max = 1000) {
  if (typeof levelOf !== 'function') return [];
  const out = [];
  let prev = levelOf(0);
  for (let n = 1; n <= max; n += 1) {
    const l = levelOf(n);
    if (l !== prev) { out.push(n); prev = l; }
    if (out.length >= 10) break;
  }
  return out;
}

/**
 * 反推称号表。
 *
 * ⚠️ titleOf 吃的是**计量值**（经验/次数），不是等级下标 ——
 * 内部就是 `TITLES[levelOf(count)]`。传 0,1,2… 会全部落在档 0，
 * 得到一串「未开发」「未开封」。正确做法是每个档位取它的**门槛值**。
 */
function deriveTitles(titleOf, thresholds) {
  if (typeof titleOf !== 'function') return [];
  return [titleOf(0), ...thresholds.map((t) => titleOf(t))].map((x) => String(x == null ? '' : x));
}

function levelTable(levelOf, titleOf, unit) {
  const thresholds = deriveThresholds(levelOf);
  return { thresholds, titles: deriveTitles(titleOf, thresholds), unit };
}

/** 各系统的档位表：阈值与称号都从插件反推，插件改了自动跟随。 */
const LEVELS = {
  zones: levelTable((n) => I.zoneLevelOf(n, SETTINGS), (n) => I.zoneTitleOf(n, SETTINGS), '经验'),
  toys: levelTable(I.toyLevelOf, I.toyTitleOf, '次'),
  poses: levelTable(I.poseLevelOf, I.poseTitleOf, '次'),
  plays: levelTable(I.playLevelOf, I.playTitleOf, '次'),
  hidden: levelTable(I.hiddenLevelOf, I.hiddenTitleOf, '次')
};

/* ── 一键卡片：这些短语会被插件的钩子直接认领并发图片 ── */
const CARDS = [
  { key: 'status', icon: '🩺', name: '今日状态卡', sub: '全部 43 项数值图', say: '查看今日情绪' },
  { key: 'lewd', icon: '🌸', name: '淫乱度卡', sub: '敏感带开发进度图', say: '查看淫乱度' },
  { key: 'toy', icon: '🎁', name: '玩具盒', sub: '玩具清单图', say: '玩具盒' },
  { key: 'pose', icon: '🔥', name: '姿势索引卡', sub: '51 种姿势图', say: '姿势卡' },
  { key: 'play', icon: '🎬', name: '今日玩法卡', sub: '73 种玩法图', say: '今日玩法' },
  { key: 'hidden', icon: '💊', name: '隐藏道具卡', sub: '65 种道具图', say: '隐藏卡片' },
  { key: 'story', icon: '📖', name: '剧情存档卡', sub: '当前互动状态图', say: '剧情图' },
  { key: 'random', icon: '🎲', name: '让她自己选', sub: '随机挑一个', say: '随机' }
];

/* ══════════════════════════════════════════════
 *  运行期开关目录
 * ══════════════════════════════════════════════
 *  label / description 优先从 plugin.json 的 configSchema 抄 —— 那边是唯一权威，
 *  抄一份副本必然有一天对不上。只有 schema 里没有的（cycleEnabled /
 *  cycleInjectContext 是插件内部直接读的隐藏字段）才走兜底表。
 *
 *  group / danger 是手机端排版要用的，schema 里没有，手写。
 */
const SCHEMA = MANIFEST.configSchema || {};

const SWITCH_GROUPS = [
  { group: '总开关', danger: true, keys: ['adultStateEnabled', 'lewdEnabled'] },
  { group: '亲密系统', keys: ['toysEnabled', 'posesEnabled', 'playsEnabled', 'hiddenEnabled', 'masturbEnabled', 'voiceEnabled', 'galleryEnabled', 'nsfwImageEnabled'] },
  { group: '互动反馈', keys: ['orgasmTracking', 'lewdEmotionFeedback', 'hiddenTipInReply', 'playTipInReply'] },
  { group: '生理期', keys: ['cycleEnabled', 'cycleInjectContext'] },
  { group: '其他', keys: ['privateAdultState', 'thresholdAlerts', 'injectContext'] }
];

const SWITCH_FALLBACK = {
  cycleEnabled: { label: '生理期系统', desc: '按现实时间推算经期，影响情绪与身体状态' },
  cycleInjectContext: { label: '生理期注入上下文', desc: '把当前经期阶段告诉模型，让她知道自己在经期' }
};

/** 与 remote-api.js 的 SWITCH_DEFAULTS 保持一致（未配置时的显示值）。 */
const SWITCH_DEFAULTS = {
  adultStateEnabled: false, lewdEnabled: false,
  toysEnabled: true, posesEnabled: true, playsEnabled: true, hiddenEnabled: true,
  masturbEnabled: true, voiceEnabled: true, galleryEnabled: true, nsfwImageEnabled: true,
  orgasmTracking: true, lewdEmotionFeedback: true, hiddenTipInReply: true, playTipInReply: true,
  cycleEnabled: true, cycleInjectContext: true,
  privateAdultState: true, thresholdAlerts: true, injectContext: true
};

function switchCatalog() {
  const out = [];
  for (const g of SWITCH_GROUPS) {
    for (const key of g.keys) {
      const sc = SCHEMA[key] || {};
      const fb = SWITCH_FALLBACK[key] || {};
      out.push({
        key,
        group: g.group,
        danger: Boolean(g.danger) || Boolean(sc.danger),
        label: String(sc.label || fb.label || key),
        desc: cut(sc.description || fb.desc || '', 46),
        def: SWITCH_DEFAULTS[key] !== undefined ? SWITCH_DEFAULTS[key] : true
      });
    }
  }
  return out;
}

/* ── 生理期：阶段档案表 ──
 * 直接抄插件的 CYCLE_PROFILE，不另写一份。
 * 这份文本同时喂给模型（cyclePromptLine）和手机界面，
 * 分成两份写必然有一天变成"App 说需要热水袋、模型演成无所谓"。
 */
const CYCLE_PHASES = ['period', 'pms', 'ovulation', 'normal'];
const CYCLE = {
  phases: CYCLE_PHASES,
  labels: I.CYCLE_PHASE_LABEL || {},
  profile: Object.fromEntries(
    CYCLE_PHASES.map((p) => [p, (I.CYCLE_PROFILE || {})[p] || null])
  ),
  // 同意判定的权重表：手机端不能 import 插件，靠这张表复算「她现在愿不愿意」
  consent: I.CYCLE_CONSENT || null
};

const meta = {
  generatedAt: new Date().toISOString(),
  // 卡片：点了直接发图片（走插件钩子，不经过模型）
  cards: CARDS,
  // 分类标签：前端用来分区显示
  catLabels: {
    poses: catList(I.POSE_CATEGORIES),
    plays: catList(I.PLAY_CATEGORIES),
    hidden: catList(I.HIDDEN_CATEGORIES)
  },
  // 档位表：前端画进度条用（阈值 + 称号 + 计量单位）
  levels: LEVELS,
  // 开关目录：前端画开关行用（名称 / 说明 / 分组 / 危险标记）
  switches: switchCatalog(),
  // 生理期阶段档案：身体 / 情绪 / 需要 / 想干 / 能做 / 禁忌
  cycle: CYCLE,
  // 成就表（静态部分）。goal 是函数、不能 JSON 化，剥掉 ——
  // 进度值由插件写进 state.achievementProgress，服务端只读，不重算。
  achievements: {
    cats: I.ACHIEVEMENT_CATS || [],
    list: (I.ACHIEVEMENTS || []).map(({ goal, ...rest }) => rest)
  },
  // id 必须带上：state.json 里的熟练度是按 id 存的（玩具 vibrator、姿势 doggy…），
  // 只有 name 会对不上号。
  zones: (I.ZONES || []).slice(),
  toys: (I.TOYS || []).map((t) => ({
    id: t.id,
    name: t.name,
    icon: t.icon,
    desc: cut(t.desc, 40),
    target: t.target || '',
    say: '我拿起' + t.name + '，' + cut(t.desc, 24)
  })),
  poses: (I.POSES || []).map((p) => ({
    id: p.id,
    name: p.name,
    icon: p.icon,
    cat: p.cat || '',
    desc: cut(p.desc, 40),
    intensity: p.intensity,
    minLibido: p.minLibido,
    say: '换成' + p.name + '，' + cut(p.desc, 24)
  })),
  plays: (I.PLAYS || []).map((p) => ({
    id: p.id,
    name: p.name,
    icon: p.icon,
    cat: p.cat || '',
    desc: cut(p.desc, 40),
    intensity: p.intensity,
    risk: p.risk || '',
    minLibido: p.minLibido,
    say: '今天想试试「' + p.name + '」：' + cut(p.desc, 24)
  })),
  hidden: (I.HIDDEN_ITEMS || []).map((x) => ({
    id: x.id,
    name: x.name,
    icon: x.icon,
    cat: x.cat || '',
    desc: cut(x.effect || x.desc, 40),
    intensity: x.intensity,
    minLibido: x.minLibido,
    say: '我拿出了「' + x.name + '」（' + cut(x.effect || x.desc, 24) + '）'
  }))
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(meta, null, 2), 'utf8');

console.log('已生成:', OUT);
console.log('  敏感带', meta.zones.length,
  '| 玩具', meta.toys.length,
  '| 姿势', meta.poses.length,
  '| 玩法', meta.plays.length,
  '| 道具', meta.hidden.length,
  '| 卡片', meta.cards.length);
console.log('  大小:', fs.statSync(OUT).size, '字节');
console.log('  开关', meta.switches.length, '个 · 分组', [...new Set(meta.switches.map((s) => s.group))].join('/'));
console.log('  生理期阶段', CYCLE_PHASES.length, '个 ·',
  CYCLE_PHASES.map((p) => `${(CYCLE.labels[p] || p)}(${CYCLE.profile[p] ? CYCLE.profile[p].needs.length + '需求' : '缺失'})`).join(' '));
console.log('  成就', meta.achievements.list.length, '个 · 分类',
  meta.achievements.cats.map((c) => `${c.label}(${meta.achievements.list.filter((a) => a.cat === c.id).length})`).join(' '));
for (const [k, v] of Object.entries(LEVELS)) {
  console.log('  档位 ' + k.padEnd(7), '阈值', JSON.stringify(v.thresholds), '称号', v.titles.length);
}
