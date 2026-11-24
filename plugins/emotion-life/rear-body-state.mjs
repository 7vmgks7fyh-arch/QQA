const POSE_MS = 20 * 60_000;
const RECOVERY_MS = 2 * 60_000;
const CHANGE_MS = 45_000;

export const REAR_ACTIONS = Object.freeze(['faster', 'slower', 'normal', 'pause', 'resume', 'stop']);

export function rearState(adult, now = Date.now()) {
  const s = adult?.rearBody;
  if (!Number.isFinite(s?.until) || !['active', 'paused', 'recovery'].includes(s.phase)) return null;
  if (now < s.until) return s;
  if (s.phase !== 'recovery' && now < s.until + RECOVERY_MS) {
    return { ...s, phase: 'recovery', change: 'expired', at: s.until, until: s.until + RECOVERY_MS };
  }
  return null;
}

export function updateRearBody(adult, action, { source, id, minutes, now = Date.now() } = {}) {
  const prev = rearState(adult, now);
  const running = prev?.phase === 'active' || prev?.phase === 'paused';
  if (action === 'start') {
    const until = now + (source === 'toy' ? Math.min(120, Math.max(1, Number(minutes) || 10)) * 60_000 : POSE_MS);
    const same = running && prev.source === source && prev.id === id;
    adult.rearBody = same ? { ...prev, until } : { phase: 'active', source, id, pace: 'normal', change: 'start', at: now, until };
  } else if (action === 'record') {
    if (running || prev?.phase === 'recovery') return false;
    adult.rearBody = { phase: 'recovery', source: 'report', change: 'record', at: now, until: now + RECOVERY_MS };
  } else {
    if (!running || (source && prev.source !== source)) return false;
    if (action === 'stop') {
      adult.rearBody = { ...prev, phase: 'recovery', change: 'stop', at: now, until: now + RECOVERY_MS };
    } else if (action === 'pause' && prev.phase === 'active') {
      adult.rearBody = { ...prev, phase: 'paused', change: 'pause', at: now };
    } else if (action === 'resume' && prev.phase === 'paused') {
      adult.rearBody = { ...prev, phase: 'active', change: 'resume', at: now };
    } else if (prev.phase === 'active' && ['slower', 'normal', 'faster'].includes(action) && prev.pace !== action) {
      adult.rearBody = { ...prev, pace: action, change: action, at: now };
    } else return false;
  }
  return true;
}

export function rearBodyPrompt(adult, { sensitivity = 1, now = Date.now() } = {}) {
  const s = rearState(adult, now);
  if (!s) return '';
  const phase = { active: '进行中', paused: '暂停中', recovery: '恢复中' }[s.phase];
  const pace = { slower: '慢', normal: '中', faster: '快' }[s.pace] || '中';
  const recent = now >= s.at && now - s.at < CHANGE_MS;
  const changes = {
    start: s.source === 'toy'
      ? '刚开始：可以写原本不明显的局部压力，在换姿势时一下变得清楚；不要替道具编造没发生的动作。'
      : '刚开始：可以写局部压力刚有变化时那一下绷紧，以及她什么时候才重新吐气。',
    faster: '刚加快：写原有节奏在哪儿被打断，例如先停顿换气，再开口。',
    slower: '刚放慢：写她重新找回节奏后的一个变化，例如把半句话说完。',
    normal: '刚恢复匀速：写呼吸逐渐跟上时的一个小变化。',
    pause: '刚暂停：写动作停住那一拍，局部的紧绷还没完全散；保持暂停，别写成仍在继续。',
    resume: '刚继续：从暂停时的状态接下去，写一个新的过渡细节。',
    stop: '刚停止：可以写压力先退去，紧绷过了两次呼吸才松开；不补写没有记录的结束动作。',
    expired: '互动已过时，只保留逐渐平复的余感，不编造结束动作。',
    record: '只有已完成的记录，可以写平复的余感，不回放具体动作。',
  };
  const detail = (recent && changes[s.change]) || '状态未变时，不重复上一轮反应，也不虚构新动作。';
  const body = sensitivity >= 1.15 ? '当前身体对变化更容易察觉，可以写得更清楚。' : '';
  const paceText = s.phase === 'active' && s.pace !== 'normal' ? `，当前节奏${pace}` : '';
  return `【后穴体感——仅主人私聊】${phase}${paceText}。${detail}${body}仅在对话相关时写出一个具体变化，别照抄示例。出现疼痛或对方要求停下时先停，不把不适当作继续的信号。\n`;
}
