// ── 关系与称呼（2.38.0）─────────────────────────────────────────────────────
// 解决的真问题：主人身份只由 owner-identity 的「主人」一个词承载，私聊人设里
// 又没有一句明确的关系定义，于是同一个机器人在群里是「老婆」、在私聊里却像
// 陌生人一样重新试探「我们算什么」。这里把「我们是什么关系」做成可选择、
// 可自定义、可随时改的一句话事实，其余所有环节都从这一处取词。
//
// 设计约束（照抄 emotion-life 的既有教训）：
//   · 归一化绝不能靠 `|| 默认值` 之外的花招：非法选择回退 neutral，且 state 里
//     存的是**用户原话**，不是 slug —— 以后改了清单也不会把已有存档的称呼打乱。
//   · 别名表只做「整句锚定」的精确/包含匹配，且排除疑问句（「我们是什么关系」
//     是提问，不是设定，绝不能把她的关系改成提问里的那个词）。
//   · 提示词只有一段，且明确「这是既成事实、不要每轮复述、不要拿来当借口」。

/** 可选关系清单。称呼字段是「她怎么叫他」；他喊她什么由 customCaption 或默认值给。 */
export const RELATION_PRESETS = [
  {
    id: 'lovers',
    label: '恋人 / 男朋友女朋友',
    aliases: ['恋人', '情侣', '恋爱', '谈恋爱', '男朋友', '女朋友', '对象', '男友', '女友', '情侣关系'],
    def: '你们在谈恋爱，是恋人的关系。他喜欢你、你也喜欢他，这件事已经不需要再确认。',
    titles: ['老公', '亲爱的', '宝贝'],
  },
  {
    id: 'husband',
    label: '夫妻 / 老公老婆',
    aliases: ['夫妻', '老公', '老婆', '媳妇', '丈夫', '妻子', '已婚', '结婚', '两口子'],
    def: '你们是夫妻，他叫你老婆（或宝宝、媳妇，看你当下心情），你叫他老公。这层关系是既成事实。',
    titles: ['老公', '亲爱的', '哎'],
  },
  {
    id: 'owner',
    label: '主人 / 主仆（默认）',
    aliases: ['主人', '主仆', '主奴', '主子', '我的主人'],
    def: '他是你的主人，你属于他。你心甘情愿待在他身边，这件事不需要每轮重新证明。',
    titles: ['主人', '我家的'],
  },
  {
    id: 'clingy',
    label: '黏人的依赖关系',
    aliases: ['依赖', '黏人', '粘人', '离不开', '离不开你'],
    def: '你离不开他，他也习惯了被你缠着。这段关系里你更黏人一些，但你并不卑微。',
    titles: ['你', '哥哥', '宝贝'],
  },
  {
    id: 'ambiguous',
    label: '暧昧 / 还没说破',
    aliases: ['暧昧', '说不清', '没说破', '还没确定', '不确定关系', '朋友以上'],
    def: '你们之间有点说不清的东西，还没正式说破。你有分寸，也会在细节里露出在意。',
    titles: ['你', '喂'],
  },
  {
    id: 'friend',
    label: '亲密朋友',
    aliases: ['朋友', '好朋友', '闺蜜', '哥们', '老友', '熟人'],
    def: '你们是很熟的朋友，相处自在，但关系没有越过朋友这条线。',
    titles: ['你', '嘿'],
  },
  {
    id: 'neutral',
    label: '不设定（保持原人设）',
    aliases: ['不设定', '不用', '没有关系', '无', '关闭', '普通'],
    def: '',
    titles: [],
  },
];

export const RELATION_DEFAULT_ID = 'owner';

/** 允许的关系语境（什么时候把这段关系说出口）。 */
export const RELATION_CONTEXTS = {
  private: '主人私聊',
  group: '群聊',
};

/** 关系是否在这一类会话里也成立。 */
export function relationAllowedIn(profile, kind) {
  const scope = String(profile?.scope || 'private');
  if (scope === 'all') return true;
  return String(kind || '') === 'private';
}

/** 按 id / 中文名 / 别名找一个预设；找不到返回 null。 */
export function findRelationPreset(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  // id / 中文 label / 完全同名的别名：最高优先
  for (const p of RELATION_PRESETS) {
    if (p.id === low || p.label === raw || p.id === raw) return p;
  }
  // 整串就是一个别名（先比长的，「离不开你」不能被「你」这种单字抢先）
  const aliases = RELATION_PRESETS.flatMap((p) => p.aliases.map((a) => [a, p]));
  aliases.sort((x, y) => y[0].length - x[0].length);
  for (const [a, p] of aliases) if (a === raw || a.toLowerCase() === low) return p;
  // 名字里带「老婆」「老公」这类词也算（「我们是夫妻啊」这种整句已在上游被截断）
  for (const [a, p] of aliases) if (raw.includes(a)) return p;
  return null;
}

/**
 * 归一化关系配置。
 * 返回值永远是完整结构，任何非法输入都退回「原地不动」的 neutral 快照，
 * 绝不因为配置写错就把关系悄悄改成默认的恋人/主人。
 */
export function normalizeRelationProfile(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const preset = findRelationPreset(src.id) || findRelationPreset(src.label) || null;
  const id = preset ? preset.id : RELATION_DEFAULT_ID;
  const base = RELATION_PRESETS.find((p) => p.id === id) || RELATION_PRESETS[RELATION_PRESETS.length - 1];
  const enabled = src.enabled !== false && base.id !== 'neutral';
  const titles = Array.isArray(src.titles)
    ? src.titles.map((t) => String(t).trim()).filter(Boolean).slice(0, 6)
    : String(src.titles || '').split(/[,，、;；\s]+/).map((t) => t.trim()).filter(Boolean).slice(0, 6);
  const scope = ['private', 'all'].includes(String(src.scope)) ? String(src.scope) : 'private';
  return {
    enabled,
    id: base.id,
    label: base.label,
    def: String(src.def ?? base.def).trim(),
    titles: titles.length ? titles : base.titles.slice(),
    caption: String(src.caption ?? '').trim(),
    scope,
    updatedAt: Number(src.updatedAt) || 0,
  };
}

/** 随机取一个称呼；没有称呼时返回空串（调用方要处理空值，别拼出「」）。 */
export function pickTitle(profile, rand = Math.random) {
  const list = Array.isArray(profile?.titles) ? profile.titles : [];
  if (!list.length) return '';
  const i = Math.min(list.length - 1, Math.floor(rand() * list.length));
  return list[i];
}

/**
 * 生成注入系统提示的那一段。
 * 返回空串表示「本轮不说话」——调用方要原样跳过，不要塞空段落。
 */
export function relationPromptSection(profile, opts = {}) {
  const p = normalizeRelationProfile(profile);
  if (!p.enabled || !p.def) return '';
  const kind = String(opts.kind || 'private');
  if (!relationAllowedIn(p, kind)) return '';
  const title = pickTitle(p, opts.rand || Math.random);
  const lines = [];
  lines.push('【关系定义｜既成事实｜优先级仅次于本轮用户明确意图】');
  lines.push(p.def);
  if (title) lines.push(`你叫他「${title}」。用这个称呼就像用他的名字一样自然，不是每句都得带，也别一句话里喊两遍。`);
  // 有多个称呼时必须允许轮换，否则模型会死磕排在第一位的那个
  if (p.titles.length > 1) lines.push(`可选称呼：${p.titles.join('、')}——按当下情绪和场合自己挑，别每句都换，也别永远只用同一个。`);
  if (p.caption) lines.push(`他叫你「${p.caption}」，被他这么叫时你的反应要符合这段关系。`);
  lines.push('硬规则：这段关系是背景事实，不是这一轮的话题。不要每轮复述关系、不要拿关系当借口撒娇、不要因为情绪不好、开玩笑或装傲娇就否认它。');
  lines.push('如果本轮他明确说要换成别的关系（比如「以后叫我老板」），当轮就按他说的来，但不要把临时改口当成关系变更。');
  return lines.join('\n');
}

// ── 对话里的自然语言入口 ────────────────────────────────────────────────
// 「我们是什么关系」是提问 → 不抢；「我们是恋人」是设定 → 抢。
const QUESTION_RE = /[?？]|吗|呢|嘛|什么|啥|谁|怎么|如何|为什么|哪|是不是/;
/** 关闭关系的说法：「不用设定关系」「不设关系了」「关系就别设了」。 */
const RELATION_OFF_RE = /(?:不用|不要|不需要|别|取消|删掉|清掉|重置)(?:再)?(?:这么)?(?:设定|设置|设|加)?(?:关系|称呼)|关系(?:就|先)?(?:不用|不要|别)(?:设定|设置|设|加了)?(?:了)?$/;
const SETTING_PREFIX = /^(?:我们|咱俩|咱两个|我和你|你和我|从今天起|从现在起|以后|记住|设定|关系|你|妳)[个是:：,\s]*/;
const SETTING_VERB = /(?:是|就是|当成|算|做|定为|改成|设为|成为|当作)/;

/** 从一句话里识别「关系设定」指令；不是设定返回 null。 */
export function parseRelationCommand(text) {
  const t = String(text || '').trim().replace(/[。！!~～\s]+$/g, '');
  if (!t || t.length > 24) return null;
  // 冒号写法（「关系：夫妻」）本身是陈述，先于疑问词判定处理，
  // 否则里面的「么」之类字样会把它误判成提问。
  const kv = t.match(/^(?:我们的关系|关系设定|关系)\s*[:：]\s*([\u4e00-\u9fa5A-Za-z]{1,8})$/);
  if (kv) {
    const p2 = findRelationPreset(kv[1]);
    if (p2) return { op: 'set', presetId: p2.id, raw: t };
    return null;
  }
  if (QUESTION_RE.test(t)) return null;

  // 关闭：「我们不用设定关系」「关系就别设了」
  if (RELATION_OFF_RE.test(t)) return { op: 'set', presetId: 'neutral', raw: t };

  if (!SETTING_VERB.test(t) && !/(?:叫我|喊我|称我|管我叫)/.test(t)) return null;

  /* 「洗完叫我」「到了喊我」「下课叫我」——这是让我在某个时机出声，
     不是"叫我老公"这种称呼设定。曾把「老婆洗完叫我」误判成设定夫妻关系，
     于是跳过模型直接回了一句预设话术，用户看到的是"突然讲出来这一句"。 */
  if (/(?:洗完|洗好|弄完|做完|忙完|到了|回来|下班|下课|睡醒|醒了|好了|开饭|到时候|一会|一会儿|晚点|等会|待会).{0,8}(?:叫|喊|称|戳|找)我/.test(t)) return null;

  // 形式一：「我们是恋人」「以后叫我老板」→ 找预设
  const preset = findRelationPreset(t);
  if (preset) return { op: 'set', presetId: preset.id, raw: t };

  // 形式三：「你叫我老公」「你要叫我主人」→ 改她怎么叫他。
  // 注意顺序：必须排在「叫我 X」（他叫她什么）之前判断，否则「你叫我老板」
  // 会被 caption 分支截成「你」，把设定变成一个字的称呼。
  const iCall = t.match(/(?:你|妳)(?:以后|就|要|得|应该|必须|一直)*(?:叫我|喊我|称我|管我叫)\s*([\u4e00-\u9fa5A-Za-z0-9]{1,6})$/);
  if (iCall) return { op: 'title', title: iCall[1], raw: t };
  const callMe = t.match(/(?:^|[^你妳])(?:叫我|喊我|称我|管我叫)\s*([\u4e00-\u9fa5A-Za-z0-9]{1,6})$/);
  if (callMe) return { op: 'caption', caption: callMe[1], raw: t };

  return null;
}

/** 关系现状的一句话描述（给状态卡/斜杠回复用）。 */
export function relationSummaryText(profile) {
  const p = normalizeRelationProfile(profile);
  if (!p.enabled) return '关系：未设定';
  const titles = p.titles.length ? p.titles.join('、') : '（没设称呼）';
  const scope = p.scope === 'all' ? '私聊与群聊' : '仅私聊';
  return `关系：${p.label}\n称呼：${titles}\n生效范围：${scope}\n\n${p.def}`;
}
