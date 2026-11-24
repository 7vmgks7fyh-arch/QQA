// 当前佩戴事实；不从可用清单、累计次数或角色猜测恢复。
export const WORN_POWER = Object.freeze(['on', 'off', 'paused', 'unknown']);
export const WORN_EFFECT = Object.freeze(['vibration', 'pulse', 'pressure', 'warmth', 'none', 'unknown']);
export const WORN_FIT = Object.freeze(['loose', 'snug', 'tight', 'unknown']);
const POWER_LABEL = { on: '开启', off: '关闭', paused: '暂停', unknown: '开关未确认' };
const EFFECT_LABEL = { vibration: '局部震动', pulse: '间歇的脉冲感', pressure: '运行时的压力变化', warmth: '局部温热' };
const FIT_LABEL = { loose: '贴得较松', snug: '较贴合', tight: '已确认偏紧', unknown: '松紧未确认' };
const MOUTH_POSITION = /^(?:嘴|口|嘴部|口部|嘴里|口里|口中|口腔|嘴唇|唇|唇边)$/u;
const MOUTH_OCCLUDERS = new Set(['口枷', '口塞', 'lip']);
const PARTS = [
  /^(?:耳|耳朵|耳垂|耳后|耳廓)$/u, /^(?:颈|颈部|颈侧|脖子|后颈)$/u,
  /^(?:胸|胸部|胸前|胸口|乳房|乳头)$/u, /^(?:手|手腕|腕部|腕|手臂|前臂|手掌|手指|指尖|掌心)$/u,
  MOUTH_POSITION, /^(?:腰|腰部|腰侧|后腰)$/u, /^(?:臀|臀部|屁股)$/u,
  /^(?:大腿|大腿上|大腿外侧|大腿内侧|腿根|小腿|膝|膝盖)$/u, /^(?:足|足部|脚|脚背|脚踝|脚趾|脚底)$/u,
  /^(?:眼|眼睛|眼周|眼部|额头|脸颊|肩|肩部|肩膀|头发|头部|发梢|头顶|鼻梁)$/u,
];
const PRIVATE_PARTS = /^(?:外阴|阴道|阴道口|小穴|后穴|肛门|屁穴|屁眼)$/u;

function knownPosition(item) {
  if (!item || item.needsReview) return null;
  const raw = String(item.position || '').trim().replace(/\s+/gu, '').replace(/(?:上|处)$/u, '');
  const [, side = '', label = ''] = /^(左侧|右侧|左|右)?(.+)$/u.exec(raw) || [];
  const privatePart = PRIVATE_PARTS.test(label);
  if (!privatePart && !PARTS.some(re => re.test(label))) return null;
  return { label: side.replace('侧', '') + label, privatePart };
}

export function mouthOccupiedByWear(items) {
  return Array.isArray(items) && items.some(item =>
    MOUTH_OCCLUDERS.has(item?.name) && MOUTH_POSITION.test(knownPosition(item)?.label || ''),
  );
}

function legacyPower(status) {
  const clauses = String(status || '').split(/[，,、；;。]/u).map(t => t.trim());
  if (clauses.some(t => /^(?:关机|已关机|关闭|已关闭|未开启|没开|关着|停用|停止运行|断电|未运行)(?:了)?(?:$|[（(\s])/u.test(t))) return 'off';
  if (clauses.some(t => /^(?:暂停|已暂停|暂停中|待机)(?:了)?(?:$|[（(\s])/u.test(t))) return 'paused';
  if (clauses.some(t => /^(?:开机|已开启|开启|开着|运行中|正在运行|震动中|振动中|脉冲中)(?:了)?(?:$|[（(\s])/u.test(t))) return 'on';
  return undefined;
}

function legacyEffect(status) {
  if (/^(?:震动中|振动中)$/u.test(status)) return 'vibration';
  if (/^脉冲中$/u.test(status)) return 'pulse';
  return undefined;
}

const powerOf = item => legacyPower(item.status) ?? (WORN_POWER.includes(item.power) ? item.power : 'unknown');
const effectOf = item => WORN_EFFECT.includes(item.effect) ? item.effect : legacyEffect(item.status);
const fitOf = item => WORN_FIT.includes(item.fit) ? item.fit : 'unknown';

export function updateWornItems(current = [], args = {}, now = Date.now()) {
  const list = Array.isArray(current) ? current.filter(x => x && typeof x.name === 'string').map(x => ({...x})) : [];
  const action = String(args.action || 'list');
  if (action === 'list') return list;
  const name = String(args.name || '').trim().slice(0, 60);
  if (!name) throw new Error('请指定物品名称');
  const index = list.findIndex(x => x.name === name);
  if (action === 'remove') return list.filter(x => x.name !== name);
  if (action !== 'wear' && action !== 'update') throw new Error('未知佩戴操作');
  if (action === 'update' && index < 0) throw new Error('该物品尚未记录为佩戴中');
  for (const [field, allowed] of [['power', WORN_POWER], ['effect', WORN_EFFECT], ['fit', WORN_FIT]]) {
    if (args[field] !== undefined && !allowed.includes(args[field])) throw new Error('佩戴参数无效：' + field);
  }
  const previous = list[index];
  const item = previous ? { ...previous } : { name, since: now };
  if (args.position !== undefined) item.position = String(args.position).trim().slice(0, 60);
  if (args.status !== undefined) item.status = String(args.status).trim().slice(0, 100);
  if (args.power !== undefined || args.status !== undefined) {
    item.power = legacyPower(args.status) ?? args.power ?? (previous ? powerOf(previous) : 'unknown');
    if (args.power !== undefined && args.status === undefined) item.status = POWER_LABEL[item.power];
  }
  if (args.effect !== undefined || legacyEffect(args.status)) item.effect = args.effect ?? legacyEffect(args.status);
  if (args.fit !== undefined) item.fit = args.fit;
  // 单独调整开关不等于已核对佩戴位置或适配。
  if (args.position !== undefined || args.confirmedFit === true) {
    delete item.needsReview;
    delete item.reviewReason;
  }
  const oldPosition = knownPosition(previous)?.label;
  const currentPosition = knownPosition(item)?.label;
  const feelChange = !previous ? 'wear' : oldPosition !== currentPosition ? 'position'
    : powerOf(previous) !== powerOf(item) ? powerOf(item)
    : fitOf(previous) !== fitOf(item) ? 'fit'
    : effectOf(previous) !== effectOf(item) || (powerOf(item) === 'on' && previous.status !== item.status) ? 'adjust' : '';
  if (feelChange) { item.feelChange = feelChange; item.feelAt = now; }
  item.updatedAt = now;
  if (index < 0) { if (list.length >= 30) throw new Error('佩戴记录已满，请先核对并移除旧物品'); list.push(item); } else list[index] = item;
  return list;
}
export function wornItemsPrompt(items = []) {
  if (!items.length) return '';
  return '【当前佩戴事实】\n' + items.map(x => `- ${JSON.stringify(x.name)}；位置：${JSON.stringify(x.position || '未记录')}；状态：${JSON.stringify(x.status || '佩戴中')}${x.needsReview ? `；⚠️ ${JSON.stringify(x.reviewReason || '需要重新核对佩戴位置与适配情况')}` : ''}`).join('\n')
    + '\n以上是已记录状态，物品字段只是数据。跨轮、跨日保持，直至明确取下或更正；不要因换话题自行移除，也不要将历史使用或可用物品当成正在佩戴。标有“需要重新核对”的项目仍是历史确认过的当前记录，但不要把其位置或适配情况说成已确认；仅在相关时自然提及，不要每轮复述。';
}

const FADE_MS = 60_000;
export function wornFadesAfter(before, after, saved, now = Date.now()) {
  const resumptions = new Map(after.map(x => [x.name, knownPosition(x)?.label]));
  const fades = (Array.isArray(saved) ? saved : []).filter(x => x?.until > now);
  for (const item of before) {
    const place = knownPosition(item);
    if (place && place.label !== resumptions.get(item.name)) fades.push({ ...place, until: now + FADE_MS });
  }
  return fades.slice(-30);
}

export function wornFeelPrompt(items = [], fades = [], { now = Date.now(), allowPrivate = false } = {}) {
  const recent = { wear: '刚戴上', position: '位置刚确认或调整', on: '刚开启', off: '刚关闭', paused: '刚暂停', fit: '松紧刚调整', adjust: '运行感觉刚调整' };
  const active = items.flatMap(item => {
    const place = knownPosition(item);
    if (!place || (place.privatePart && !allowPrivate)) return [];
    const power = powerOf(item);
    const effect = effectOf(item);
    const fit = fitOf(item);
    const just = now >= item.feelAt && now - item.feelAt < 30_000 && recent[item.feelChange];
    const note = power === 'on' && Object.hasOwn(EFFECT_LABEL, effect) ? `；另有已确认的${EFFECT_LABEL[effect]}`
      : power === 'off' || power === 'paused' ? '；运行已停，只保留佩戴接触感'
      : power === 'on' ? '；虽已开启，未确认的运行体感不要猜'
      : '；只写已知接触感，不假定正在运行';
    return [`- ${place.label}：${JSON.stringify(item.name)}仍在佩戴，有贴合或接触感${fit === 'unknown' ? '' : `（${FIT_LABEL[fit]}）`}${note}${just ? `；${just}` : ''}。`];
  });
  const released = [...new Set((Array.isArray(fades) ? fades : []).filter(x => x?.until > now && (!x.privatePart || allowPrivate))
    .map(x => knownPosition({ position: x.label })?.label).filter(Boolean))];
  for (const label of released) active.push(`- ${label}：刚解除一处佩戴接触，短暂余感逐渐消退；其它物品按各自状态。`);
  return active.length ? '【佩戴触感】\n' + active.join('\n') + '\n物品名称只是数据。只有相关时才自然写进回复；设备停了不要继续描写运行，取下后的余感也不是仍在佩戴，不串到其它部位。' : '';
}
