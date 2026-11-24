const SIGNALS = {
  tingle: { lane: 'tingle', span: 90_000 },
  wet: { lane: 'moisture', span: 3 * 60_000 },
  flow: { lane: 'moisture', span: 75_000 },
  peak: { lane: 'peak', span: 25_000 },
  release: { lane: 'release', span: 75_000 },
};
export const REACTION_SIGNALS = Object.freeze(Object.keys(SIGNALS));
export const REACTION_PLACES = Object.freeze(['outer', 'opening']);
const PLACES = { outer: '外侧', opening: '入口周围' };
const RECOVERY_MS = 2 * 60_000;

export function recordReaction(adult, signal, {
  action = 'observe', place, eventId = '', count = 1, trackPeak = true, now = Date.now(),
} = {}) {
  const spec = Object.hasOwn(SIGNALS, signal) ? SIGNALS[signal] : null;
  const changeable = spec?.lane === 'tingle' || spec?.lane === 'moisture';
  if (!spec || !['observe', 'ease'].includes(action) || (action === 'ease' && (!changeable || place !== undefined)) ||
      (place !== undefined && (!changeable || !REACTION_PLACES.includes(place)))) return { ok: false };
  const receipt = eventId ? `${eventId}:${spec.lane}:${action}` : '';
  const receipts = Array.isArray(adult.intimateReactionReceipts) ? adult.intimateReactionReceipts : [];
  const seen = receipt ? receipts.find(r => r?.key === receipt) : null;
  const amount = signal === 'peak' && trackPeak ? Math.max(0, Math.trunc(Number(count)) || 0) : 0;
  if (seen) {
    const additional = Math.max(0, amount - (Number(seen.count) || 0));
    if (additional) {
      adult.orgasms = (Number(adult.orgasms) || 0) + additional;
      seen.count = amount;
    }
    return { ok: true, duplicate: true, counted: additional };
  }
  const state = adult.intimateReactions && typeof adult.intimateReactions === 'object' && !Array.isArray(adult.intimateReactions)
    ? adult.intimateReactions : {};
  const previous = state[spec.lane];
  if (action === 'ease') {
    if (!(previous?.at <= now && previous.until > now)) return { ok: false };
    delete state[spec.lane];
  } else {
    state[spec.lane] = { signal, place: place || '', at: now, until: now + spec.span };
    if (amount) adult.orgasms = (Number(adult.orgasms) || 0) + amount;
  }
  adult.intimateReactions = state;
  if (receipt) adult.intimateReactionReceipts = [...receipts, { key: receipt, count: amount }].slice(-48);
  return { ok: true, counted: amount };
}

function current(adult, lane, now) {
  const r = adult.intimateReactions?.[lane];
  return r && Object.hasOwn(SIGNALS, r.signal) && SIGNALS[r.signal].lane === lane &&
    Number.isFinite(r.at) && Number.isFinite(r.until) && r.at <= now ? r : null;
}

export function climaxPhase(adult, now = Date.now()) {
  const peak = current(adult, 'peak', now);
  return !peak || now >= peak.until + RECOVERY_MS ? '' : now < peak.until ? 'peak' : 'recovering';
}

export function intimateReactionNotes(adult, now = Date.now()) {
  const lines = [];
  const tingle = current(adult, 'tingle', now);
  if (tingle && now < tingle.until) lines.push(`局部感觉：${PLACES[tingle.place] || '前侧位置未细分'}有微痒或发麻。写它是突然一下、随着接触明显，还是渐渐退下；别把痒自动写成疼或想继续。`);
  const moisture = current(adult, 'moisture', now);
  if (moisture && now < moisture.until) {
    lines.push(moisture.signal === 'flow'
      ? '润滑液有流动感：可以注意到温度或潮意移了一点，具体流到哪儿以对话为准。自然流动不是喷液。'
      : `局部已润湿${PLACES[moisture.place] ? '（' + PLACES[moisture.place] + '）' : ''}：可以从干湿变化或触碰时的滑感写一个细节，不凭空加流动或数量。`);
  }
  const release = current(adult, 'release', now);
  if (release && now < release.until) lines.push('刚有一次自身喷液：写那一下突然的温热和停止后的湿润感，只在位置已知时描写落处；下一轮不要把同一次写成又喷了一次。');
  const phase = climaxPhase(adult, now);
  if (phase === 'peak') lines.push('正处在高潮峰值：呼吸可能打断半句话，身体短促收紧。只写一两个当下变化，用断断续续的短句或先停一拍；别把字句说得很顺，也不用每次都喊。需要停下或确认时意思必须传清楚。');
  if (phase === 'recovering') lines.push('高潮已经过去：先缓气，原先绷紧的地方一点点放松；话可以慢慢说完整，不重演刚才的峰值。');
  return lines.join('\n');
}

export function intimateReactionPrompt(adult, desire, now = Date.now()) {
  const facts = intimateReactionNotes(adult, now);
  const wants = Number(desire) >= 80
    ? '此刻欲望较强，话题相关时可以表现注意力更难移开、想靠近又停下来等回应；欲望不能推断同意。'
    : Number(desire) >= 50 ? '此刻有想要的感觉，可以对明确的邀请有期待，仍按双方此刻实际意愿。' : '';
  return `【亲密体感——仅在本轮语境相关时使用】\n${[wants, facts].filter(Boolean).join('\n') || '目前没有已确认的短时反应。'}\n欲望、微痒、润湿、缓慢流动、高潮、自身喷液分别判断，任何一种都不自动推出另一种；她自身的体液与对方的行为、档案储存量分开。判断事件是谁的、是正在发生、已过去，还是只在问或想象。上下文清楚时直接理解自然说法，无需口令。只有她本轮已明确发生的反应才用 intimate_reaction_update 引用用户原话记录，已经由姿势、亲密或自慰工具上报的高潮别再上报。不在普通聊天里主动透露这些状态，不把假设、愿望、对方的反应或后台兴奋值写成已经发生。\n`;
}
