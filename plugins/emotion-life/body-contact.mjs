import { ADULT_ZONES } from './adult-integration.mjs';
import { mouthOccupiedByWear } from './worn-items.mjs';

const MIN = 60_000;
const FADE_MS = MIN;
const LABELS = { 屁股: '臀部', 颈: '颈部', 口: '嘴唇或口腔', 肩: '肩膀', 背: '背部', 膝: '膝盖' };
const FEEL = {
  耳: '分清耳边的声音和耳廓皮肤上的接触。',
  颈: '可写颈侧的温度或颈部肌肉的紧松，别把肩上的感觉挪到脖子。',
  胸: '可写接触位置的轻重与呼吸起伏，不替别的部位反应。',
  手: '可分指尖、手背和掌心；牵握松开前后，指尖的压力会变。',
  口: '唇边的轻触和口腔里的温度是不同感觉。',
  腰: '可写腰侧或后腰的承托、压力，或肌肉慢慢放松。',
  背: '区分衣料上的触碰、背部贴合的面积和身体受到的支撑。',
  屁股: '可写外侧皮肤或隔着衣料的感觉，不等同于后穴。',
  大腿: '可分皮肤上的接触和腿部肌肉的紧松，也不要默认是内侧。',
  足部: '脚背的接触、脚踝的支撑、脚底的承重有区别。',
  额头: '可留意接触处的温度。', 眼睛: '可留意眼周感觉，不把眼周当眼球。',
  脸颊: '可写皮肤碰到的一瞬，或温度的不同。', 肩: '可写肩上的压力和肌肉是否放松。',
  膝: '可分皮肤的触感和弯曲时的关节感觉。', 头发: '可分发梢被碰到和头皮受力。',
};
export const CONTACT_ZONES = Object.freeze([...ADULT_ZONES.filter(z => z !== '小穴' && z !== '后穴'), '额头', '眼睛', '脸颊', '肩', '背', '膝', '头发']);
export const CONTACT_ACTIONS = Object.freeze(['touch', 'hold', 'adjust', 'pause', 'resume', 'stop']);
export const CONTACT_CUES = Object.freeze(['light', 'firm', 'warm', 'cool', 'lighter', 'firmer', 'slower', 'faster']);
const CUE_LABEL = { light: '轻触', firm: '有压力', warm: '偏暖', cool: '偏凉', lighter: '力度放轻', firmer: '力度变重', slower: '节奏放慢', faster: '节奏加快' };
const SOURCES = ['chat', 'pose', 'toy', 'ui', 'report'];
const PERSONAL_SOURCES = ['chat', 'ui'];
const MOUTH_POSES = new Set(['kiss-deep', 'blowjob', 'deepthroat', 'ball-suck', 'sixty-nine', 'sixty-nine-stand']);
const POSE_FEEL = {
  'kiss-deep': '贴合时写唇边的压力或呼气；要把一句话说完整，先分开。不要把亲吻写成另一种动作。',
  blowjob: '这是她嘴里的接触：唇边的压力、舌面的温度和下颌的用力可以各有变化。保持接触时，用含混短音或动作回应；需要问话、喘息或不舒服时先松开。',
  deepthroat: '主要变化在下颌、呼吸和是否还能发声。觉得呛或不适就松开停下；不要同时写接触继续和清楚说话。',
  'ball-suck': '区分嘴唇贴合的压力、舌面的触感和嘴部是否仍被占用；手是否参与以本轮动作或记录为准。',
  'sixty-nine': '两人的动作分别理解；她自己嘴部的接触会影响说话，对方的动作不会替她解除这个限制。',
  'sixty-nine-stand': '分清她嘴部的接触和身体被托住的受力；没有明确支撑时不要凭空写她双手都能自由做别的事。',
  handjob: '这是她在主动握持。掌心感到温度和接触面，指腹感到压力和滑动，手腕负责维持节奏。根据实际轻重、快慢选一个变化；持续较久才可能手腕发酸，别把感受写成她的手被牵住。',
  footjob: '脚掌接触面能分出温度、压力和滑动，脚踝是调整角度时的受力点；别套用手的触感。',
  titfuck: '接触的压力在胸前，呼吸时贴合会改变；先写实际受力的位置，不凭空补别处的触碰。',
  'thigh-fuck': '分清腿内侧皮肤的摩擦和收腿时肌肉用力，松开后压力先消失，局部余温可以晚一点散。',
};

const GESTURES = {
  hug: { name: '拥抱', places: { front: '正面', behind: '身后', side: '侧边' },
    active: '按方向写贴合和松紧。身后的抱法可以感到背上的温度或腰侧的环抱，不当成别的亲密动作。',
    end: '手臂的围拢和贴合松开，原处可能还留着一点温度。' },
  lift: { name: '抱起与承托', places: { arms: '臂弯', waist: '腰侧', back: '背部', thighs: '腿弯' },
    active: '区分承重的一方和被托起的一方：被抱起时足底失去原支撑，重心改由托住的地方承担；抱人时才写手臂承重和站稳的调整。只写已经说清的承托位置，别默认在走或旋转。',
    end: '放下后重量回到落脚处或座面。没有说清放在哪里时，写重新有了支撑即可；被抱起和拥抱可以分别结束。' },
  kiss: { name: '亲吻', places: { lips: '嘴唇', cheek: '脸颊', forehead: '额头', hand: '手背', neck: '颈侧' },
    active: '按已经确认的位置写短暂的温度、贴合或分开的一刻。脸颊和额头的吻不会占住她的嘴。未说明位置时不猜嘴唇，也不擅自加深。',
    end: '接触已经分开；只留短暂余温，不继续描写正在接吻。' },
  lean: { name: '依靠', places: { shoulder: '肩上', chest: '胸前', back: '背上', side: '身侧' },
    active: '分清是谁靠过来：借力的一方能放下一点重量，承托的一方感到相应位置轻微受压。贴得近不等于在拥抱。',
    end: '重量已经移开，落在肩或身侧的压力不再继续。' },
  handhold: { name: '牵手', places: { left: '她的左手', right: '她的右手' },
    active: '接触在掌心和手指；握紧或放轻才改变压力，只有明确说到时才写十指相扣或牵着走。',
    end: '手指分开、掌心不再受力；可留一点余温。' },
};
export const GESTURE_KINDS = Object.freeze(Object.keys(GESTURES));
export const GESTURE_ACTIONS = Object.freeze(['touch', 'hold', 'adjust', 'stop']);
export const GESTURE_ROLES = Object.freeze(['receive', 'give', 'mutual']);
export const GESTURE_PLACES = Object.freeze([...new Set(Object.values(GESTURES).flatMap(g => Object.keys(g.places)))]);
export const GESTURE_CUES = Object.freeze([...CONTACT_CUES, 'steadier']);
const KISS_TONGUE = {
  none: '只保留嘴唇的贴合，没有仍在继续的舌尖接触。',
  tip: '舌尖有接触：软热的舌尖和唇边的压力不同。可写它轻触、挪开或再次碰到的那一瞬，不擅自加深。',
  deep: '已确认舌头继续接触：可写唇的贴合、舌面的位置和她在哪个间隙换气。贴合没变时不要每一轮都重写刚开始。',
};
const KISS_SALIVA = {
  own: '口中的湿意来自她自己；可写唇边湿润或舌面更滑，不说已经交换。',
  partner: '已察觉对方带来的湿意，可写嘴里温度和滑感的变化；沾到或交换不等于已经吞咽。',
  mutual: '双方的唾液已有接触。可写舌面和唇边湿度的变化，分开时残留一点湿意；不知道吞下没有就不补写。',
  none: '已确认先前的湿意不再明显，不延续口水交换的描述。',
};
const KISS_SWALLOW = {
  self: '她已吞咽。可以写喉咙轻轻动了一下，再换气；这是刚发生的一次，不重复。',
  partner: '对方已吞咽；不写成她的喉咙在动。',
  mutual: '双方都已吞咽。她只直接感到自己喉咙的动作，对方的反应按已经知道的事实写。',
};
const kissDetail = (details, key) => Object.hasOwn(details, key) ? details[key] : '';
export const GESTURE_KISS_FIELDS = Object.freeze({
  tongue: Object.freeze(Object.keys(KISS_TONGUE)),
  saliva: Object.freeze(Object.keys(KISS_SALIVA)),
  swallow: Object.freeze(Object.keys(KISS_SWALLOW)),
});

export function updateGesture(s, { kind, action, role, place, cue, kiss, now = Date.now() }) {
  const spec = Object.hasOwn(GESTURES, kind) ? GESTURES[kind] : null;
  if (!spec || !GESTURE_ACTIONS.includes(action) || (role !== undefined && !GESTURE_ROLES.includes(role)) ||
      (role === 'mutual' && kind === 'lift') || (place !== undefined && !Object.hasOwn(spec.places, place)) ||
      (cue !== undefined && !GESTURE_CUES.includes(cue)) || (kind === 'lift' && action === 'touch')) return false;
  const prev = reading(s.bodyGestures?.[kind], now);
  const start = action === 'hold' || action === 'touch';
  if (!start && (!prev || !['active', 'touch'].includes(prev.phase))) return false;
  const continued = start && prev?.phase === 'active' && action === 'hold';
  const nextPlace = place ?? (!start || continued ? prev.place : '');
  if (kiss !== undefined && (kind !== 'kiss' || nextPlace !== 'lips' || !kiss || typeof kiss !== 'object' || Array.isArray(kiss) ||
      !Object.keys(kiss).length || Object.entries(kiss).some(([key, value]) => !Object.hasOwn(GESTURE_KISS_FIELDS, key) ||
        !GESTURE_KISS_FIELDS[key].includes(value) || (action === 'stop' && key !== 'swallow')))) return false;
  if (action === 'adjust' && (prev.phase !== 'active' || (cue === undefined && place === undefined && kiss === undefined))) return false;
  if (!start && role !== undefined && role !== prev.role) return false;
  const next = start
    ? { phase: action === 'hold' ? 'active' : 'touch', role: role ?? (continued ? prev.role : ''),
        place: nextPlace, cue: cue ?? (continued ? prev.cue : ''),
        at: now, until: now + (action === 'hold' ? 3 * MIN : 15_000), change: continued ? 'continue' : action }
    : { ...prev, phase: action === 'stop' ? 'fading' : 'active', at: now, until: now + (action === 'stop' ? FADE_MS : 3 * MIN),
        change: action, place: nextPlace, cue: cue ?? prev.cue };
  if (kind === 'kiss') {
    if (nextPlace === 'lips') {
      const prior = (!start || continued) && prev.place === 'lips' ? prev.kiss : undefined;
      if (kiss || prior) next.kiss = { ...prior, ...kiss, ...(kiss?.swallow ? { swallowAt: now } : {}) };
    } else {
      delete next.kiss;
    }
  }
  if (!s.bodyGestures || typeof s.bodyGestures !== 'object' || Array.isArray(s.bodyGestures)) s.bodyGestures = {};
  s.bodyGestures[kind] = next;
  return true;
}

export function gestureNote(s, kind, now = Date.now()) {
  const r = reading(s.bodyGestures?.[kind], now);
  if (!r || !Object.hasOwn(GESTURES, kind)) return '';
  const spec = GESTURES[kind];
  const role = { receive: '对方对她', give: '她对对方', mutual: '彼此' }[r.role];
  const where = spec.places[r.place];
  const swallow = kind === 'kiss' && r.place === 'lips' && now >= r.kiss?.swallowAt && now - r.kiss.swallowAt < 20_000
    ? kissDetail(KISS_SWALLOW, r.kiss.swallow) : '';
  if (r.phase === 'fading') {
    const ended = r.change === 'stop' ? spec.end : '不凭旧记录说动作仍在继续。';
    const damp = kind === 'kiss' && r.place === 'lips' && r.change === 'stop' && ['own', 'partner', 'mutual'].includes(r.kiss?.saliva)
      ? '已知的湿意可以短暂留在唇边；不再写接触继续。' : '';
    return `${spec.name}：${r.change === 'stop' ? '已结束' : '较早的记录，只作余感'}。${ended}${damp}${swallow}`;
  }
  const phase = r.phase === 'touch' ? '刚发生一次' : r.change === 'adjust' && now - r.at < 30_000 ? '仍在持续，刚有调整' : '仍在持续';
  const cue = r.cue === 'steadier' ? '承托更稳' : CUE_LABEL[r.cue];
  const kissFeel = kind === 'kiss' && r.place === 'lips'
    ? `${kissDetail(KISS_TONGUE, r.kiss?.tongue)}${kissDetail(KISS_SALIVA, r.kiss?.saliva)}${swallow}` : '';
  return `${spec.name}：${phase}${[role, where, cue].filter(Boolean).map(v => ' · ' + v).join('')}。${spec.active}${kissFeel}`;
}

export function lipKissActive(s, now = Date.now()) {
  const kiss = reading(s.bodyGestures?.kiss, now);
  return kiss?.phase === 'active' && kiss.place === 'lips';
}

const POSE_POSTURE = {
  doggy: '重心更多落在膝盖和上身的支撑处。因身后的动作而晃动时，可写腰背怎么重新稳住；从身后来是方向。',
  'doggy-hair': '区分膝腿的支撑、上身角度和头皮的牵引；头发受力不会自动等于被抱起来。',
  'standing-rear': '仍在站立时，区分哪条腿在承重、脚底的压力和身体靠到的地方。只在有明确支撑时描写借力。',
  'side-entry': '侧卧让下侧肩或髋承重，上侧腿改变角度时才改变拉伸和贴合；别描写成跪姿。',
  spoon: '两人侧卧贴合，可分别感到一侧身体压在床面、身后的体温和环抱。背贴着不等于后穴接触。',
  'prone-bone': '腹侧贴着支撑面，重心低；别沿用跪姿时上半身能自由抬起的写法。',
  'lean-over': '上半身靠在支撑面，腿脚是否继续承重取决于姿势；按实际受力点写肩、前臂或腰的变化。',
  'standing-carry': '被托起后脚底失去原来的支撑，身体重量转到托住她的地方；放下后先写重心回到支撑面，再按实际动作继续。',
  suspended: '脚没有支撑，承重靠对方的托扶。只写已确认的支撑点，明确落下后不再写悬空。',
  lotus: '抱坐时重心落在座面或腿上，环住腰和上身贴合是各自的感觉；不要写成站立或悬空。',
};

export function posePostureNote(s, pose, now = Date.now()) {
  if (!pose || !Object.hasOwn(POSE_POSTURE, pose.id) || pose.id !== s.adult?.currentPose ||
      !(s.adult.lastPoseAt > 0) || now - s.adult.lastPoseAt >= 20 * MIN) return '';
  const contact = poseContactState(s, pose, now);
  if (contact && contact.phase !== 'active') return '';
  return `【姿势与受力】${pose.name}：${POSE_POSTURE[pose.id]}方向、支撑和私密接触位置分别判断；不因从背后接近而改写为后穴。`;
}

export function poseContactZone(pose) {
  if (!pose || ['body-kiss', 'armpit-fuck'].includes(pose.id)) return '';
  return pose.id === 'doggy-hair' ? '头发' : pose.target;
}

export function toyContact(toy) {
  if (['soundtoy', 'feather', 'ice'].includes(toy.id)) return null; // Sound or no unambiguous contact site.
  if (['blindfold', 'softmask'].includes(toy.id)) return { zone: '眼睛', action: 'hold' };
  const oneOff = ['paddle', 'candle'].includes(toy.id);
  return { zone: toy.target, action: oneOff ? 'touch' : 'hold' };
}

export function clearToyContact(s, toyId) {
  if (!toyId) return;
  for (const zone of CONTACT_ZONES) {
    const bucket = s.bodyContacts?.[zone];
    if (bucket?.toy?.id === toyId) delete bucket.toy;
  }
  if (s.adult?.rearBody?.source === 'toy' && s.adult.rearBody.id === toyId) delete s.adult.rearBody;
}

export function hotspotContact(label) {
  const t = String(label || '');
  const side = t.startsWith('左') ? 'left' : t.startsWith('右') ? 'right' : '';
  const part = side ? t.slice(1) : t;
  const zone = ({ 额头: '额头', 眼: '眼睛', 脸颊: '脸颊', 颈部: '颈', 腰部: '腰', 膝: '膝', 脚: '足部',
    肩: '肩', 肩膀: '肩', 背: '背', 背部: '背', 后背: '背', 手: '手', 头顶或头发: '头发', 发梢: '头发' })[part];
  return CONTACT_ZONES.includes(zone) ? { zone, side } : null;
}

function reading(record, now) {
  if (!record || !['touch', 'active', 'paused', 'fading'].includes(record.phase) ||
      !Number.isFinite(record.at) || !Number.isFinite(record.until) || record.at > now) return null;
  if (now < record.until) return record;
  if (record.phase !== 'fading' && now < record.until + FADE_MS) {
    return { ...record, phase: 'fading', change: 'expire', at: record.until, until: record.until + FADE_MS };
  }
  return null;
}

export function poseContactState(s, pose, now = Date.now()) {
  const row = s.bodyContacts?.[poseContactZone(pose)]?.pose;
  if (!row || row.id !== pose?.id) return null;
  return reading(row, now) || { phase: 'expired' };
}

export function mouthSpeechLimited(s, now = Date.now(), includeModeled = true) {
  if (lipKissActive(s, now)) return true;
  if (!includeModeled) return false;
  const bucket = s.bodyContacts?.['口'];
  const stillTouching = row => {
    const r = reading(row, now);
    return r?.phase === 'active' || (r?.phase === 'paused' && !r.released);
  };
  return mouthOccupiedByWear(s.wornItems)
    || (bucket?.toy?.id === 'lip' && stillTouching(bucket.toy))
    || (bucket?.pose?.id === s.adult?.currentPose && MOUTH_POSES.has(bucket?.pose?.id) && stillTouching(bucket.pose));
}

export function mouthSpeechPrompt(s, now = Date.now(), includeModeled = true) {
  return mouthSpeechLimited(s, now, includeModeled)
    ? '【说话受限】嘴仍被占用，优先用动作、手势或含混短音回应，不写清楚的长句，也不发清晰语音。需要说话时先松开；轻重与节奏变化本身不会解除限制。'
    : '';
}

export function updateContact(s, zone, { action, source = 'chat', id = '', side, cue, releaseContact = false, minutes, includeModeled = true, now = Date.now() } = {}) {
  if (!CONTACT_ZONES.includes(zone) || !SOURCES.includes(source)) return false;
  const existing = s.bodyContacts?.[zone];
  // For updates, resolve an already recorded contact; a chat instruction cannot create an active contact by pausing it.
  const control = ['adjust', 'pause', 'resume', 'stop'].includes(action);
  const choices = (includeModeled ? SOURCES : PERSONAL_SOURCES).map(origin => ({ origin, row: reading(existing?.[origin], now) }))
    .filter(({ row }) => row && (row.phase === 'active' || row.phase === 'paused' || (action === 'stop' && row.phase === 'touch')) && (!side || row.side === side));
  let origin = source;
  if (control && source === 'chat' && !choices.some(c => c.origin === 'chat')) {
    if (choices.length !== 1) return false;
    origin = choices[0].origin;
  }
  const prev = reading(existing?.[origin], now);
  const cleanSide = side === 'left' || side === 'right' ? side : '';
  const cleanCue = CONTACT_CUES.includes(cue) ? cue : '';
  let next;
  if (action === 'touch' || action === 'hold' || action === 'record') {
    const span = source === 'pose' ? 20 * MIN : source === 'toy' ? Math.max(1, Math.min(120, Number(minutes) || 10)) * MIN : 3 * MIN;
    const same = action === 'hold' && prev?.phase === 'active' && prev.id === id && prev.side === cleanSide && prev.cue === cleanCue;
    next = same ? { ...prev, until: now + span } : {
      phase: action === 'hold' ? 'active' : action === 'record' ? 'fading' : 'touch',
      change: action, id, side: cleanSide, cue: cleanCue, at: now,
      until: now + (action === 'hold' ? span : action === 'record' ? FADE_MS : 15_000),
    };
  } else {
    if (!prev || (id && prev.id !== id) || (cleanSide && prev.side !== cleanSide)) return false;
    if (action === 'stop' && prev.phase !== 'fading') next = { ...prev, phase: 'fading', change: action, at: now, until: now + FADE_MS };
    if (action === 'adjust' && prev.phase === 'active' && cleanCue) next = { ...prev, cue: cleanCue, change: action, at: now };
    if (action === 'pause' && (prev.phase === 'active' || (prev.phase === 'paused' && releaseContact && !prev.released))) {
      next = { ...prev, phase: 'paused', released: releaseContact, change: action, at: now };
    }
    if (action === 'resume' && prev.phase === 'paused') next = { ...prev, phase: 'active', released: false, change: action, at: now };
    if (!next) return false;
  }
  if (!s.bodyContacts || typeof s.bodyContacts !== 'object' || Array.isArray(s.bodyContacts)) s.bodyContacts = {};
  s.bodyContacts[zone] = { ...existing, [origin]: next };
  return true;
}

export function contactNote(s, zone, now = Date.now(), includeModeled = true) {
  const bucket = s.bodyContacts?.[zone];
  if (!bucket || !CONTACT_ZONES.includes(zone)) return '';
  const rows = (includeModeled ? SOURCES : PERSONAL_SOURCES).map(origin => reading(bucket[origin], now)).filter(Boolean);
  // Keep active contacts and a separate recent touch; they can coexist at the same body part.
  const running = rows.filter(r => r.phase === 'active' || r.phase === 'paused');
  const newest = rows.filter(r => !running.includes(r)).sort((a, b) => b.at - a.at)[0];
  if (newest) running.push(newest);
  return running.map(r => {
    const name = `${({ left: '左侧', right: '右侧' })[r.side] || ''}${LABELS[zone] || zone}`;
    const phase = r.phase === 'active' ? '仍有接触' : r.phase === 'paused' ? (r.released ? '已暂时松开' : '动作暂停，仍有接触') : r.phase === 'touch' ? '刚有一次接触' : r.change === 'stop' ? '接触已停止，只剩余感' : '暂只有逐渐消退的余感';
    const change = now - r.at < 30_000 && r.phase === 'active'
      ? ({ hold: '，刚开始', resume: '，刚恢复', adjust: '，刚有变化' })[r.change] || '' : '';
    const cue = CUE_LABEL[r.cue] && (r.phase === 'active' || r.phase === 'touch') ? `（${CUE_LABEL[r.cue]}）` : '';
    const posed = r.id === s.adult?.currentPose && POSE_FEEL[r.id];
    const detail = posed && r.phase === 'active' ? posed
      : posed && r.phase === 'paused' && !r.released ? '只写还在的压力或贴合，停下的节奏不要继续。'
      : r.id === 'handjob' && r.phase === 'fading' ? '可以留一点掌心余温，握力已经放掉。' : '';
    return `${name}：${phase}${change}${cue}。${detail}`;
  }).join('') + (running.length && !running.some(r => r.phase === 'active' && r.id === s.adult?.currentPose && POSE_FEEL[r.id]) ? FEEL[zone] : '');
}

export function bodyContactPrompt(s, now = Date.now(), includeModeled = true) {
  const active = CONTACT_ZONES.map(zone => contactNote(s, zone, now, includeModeled)).filter(Boolean);
  const gestures = GESTURE_KINDS.map(kind => gestureNote(s, kind, now)).filter(Boolean);
  const speech = mouthSpeechPrompt(s, now, includeModeled);
  return `【实时触感——只在对话相关时使用】\n${[...active, ...gestures, speech].filter(Boolean).join('\n') || '没有已记录的短时接触。'}\n先分清谁对谁做了什么、具体部位、方向和是否还在继续。拥抱、抱起或放下、亲吻、靠着和牵手用 body_gesture_update；单个部位的直接触碰用 body_touch_update。都只在当前动作已明确或正在调整已有状态时引用本轮原话记录。意愿、假设、远程安慰用的「抱抱」、转述和普通提问不记成已经发生；自然说法足够时不用重复动作名。只暂缓局部动作可用 pause，暂时松开才带 releaseContact，明确继续才恢复。已经由姿势、玩具或界面记录的同一动作不要重记。\n普通亲吻按唇、脸颊等位置回应，不默认用了舌头或交换唾液；亲嘴的舌头、湿意、吞咽只写本轮或前文明示的内容，三者不互相推断。亲吻能和其它已确认的动作同时存在。一起时用 body_gesture_update 记录亲吻，不拿深吻姿势替换正在进行的动作。只说舌尖退开、唇仍贴着，可以继续接吻；明确嘴唇分开才结束当前亲吻，不能带停另一处。只在相关时选一两个感受，少用固定拟声和重复句。\n`;
}
