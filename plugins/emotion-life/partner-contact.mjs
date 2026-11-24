const SITES = {
  unknown: { label: '落点未明', span: 45_000, actions: [],
    note: '只确认对方已经结束。手部动作、现场位置都不能替代落点信息；不补写她哪里沾到了，也不增加储存。' },
  mouth: { label: '口中', span: 90_000, actions: ['swallow_some', 'swallow_all', 'spill', 'spit', 'clear'],
    note: '区分口中刚感觉到的温度、此刻是否还含着，以及分开后的余感。量较多时可以写需要先停一下或松开；吞咽、吐出、从嘴角流出须有各自确认。' },
  front: { label: '前侧内部', span: 3 * 60_000, actions: ['leak', 'clear'],
    note: '只写她实际察觉的局部温热或随后改变的湿润感。前侧内部不等于进入子宫，不从量或档案数值自动推出已经流出。' },
  rear: { label: '后侧内部', span: 3 * 60_000, actions: ['leak', 'clear'],
    note: '描写留在后侧实际接触的位置和局部余感，不套用前侧部位或档案。后方只是方向，只有明确是后侧内部才选择此项。' },
  face: { label: '脸上', span: 2 * 60_000, actions: ['drip', 'clear'], points: ['cheek', 'chin', 'lip_edge'],
    note: '按已经确认的落点区分脸颊、下巴或其它位置。刚接触与过一会儿的温度不同，不默认进嘴、进眼或吞下。' },
  hand: { label: '手上', span: 2 * 60_000, actions: ['drip', 'clear'], points: ['palm', 'fingers', 'hand_back'],
    note: '按实际落点写掌心、指腹或手背，区分手上温度和原来握持的压力。手上接触不等于射进嘴里。' },
};
const DETAILS = {
  swallow_some: '已吞下部分；不能写成口里已清空。',
  swallow_all: '已确认吞完；可以恢复开口，如果仍有其它已记录的嘴部接触，就按那个状态。',
  spill: '有一部分从嘴角流出。流过的位置、是否擦掉和口中是否还有残留要分开，不能因此说已经吞完。',
  spit: '已吐出口中剩余部分，不再当成仍含着；是否清理了嘴边另看后续。',
  leak: '已确认有一部分从这一处流出；可以写体位改变时局部湿意的变化，不假定全部流尽或猜流出的量。',
  drip: '有局部流动；只描述已经确认的方向或落处，不自动转到另一部位。',
  clear: '已确认这处余留被清理或不再有；不要再描写此处仍有残留。',
};
export const PARTNER_SITES = Object.freeze(Object.keys(SITES));
export const PARTNER_STEPS = Object.freeze(['arrive', ...Object.keys(DETAILS)]);
export const PARTNER_AMOUNTS = Object.freeze(['small', 'large']);
const POINTS = { cheek: '脸颊', chin: '下巴', lip_edge: '唇边外侧', palm: '掌心', fingers: '手指', hand_back: '手背' };
export const PARTNER_POINTS = Object.freeze(Object.keys(POINTS));
const HOLD_MS = 25_000;

function liveAt(adult, site, now) {
  const row = adult?.partnerContact?.[site];
  return row && Number.isFinite(row.at) && Number.isFinite(row.until) &&
    row.at <= now && row.until > now && Array.isArray(row.steps) ? row : null;
}

export function partnerMouthHeld(adult, now = Date.now()) {
  return (liveAt(adult, 'mouth', now)?.heldUntil || 0) > now;
}

export function recordPartnerContact(adult, site, { steps, amount, point, eventId = '', now = Date.now() } = {}) {
  const spec = Object.hasOwn(SITES, site) ? SITES[site] : null;
  if (!spec || !Array.isArray(steps) || !steps.length || steps.length > 4 ||
      new Set(steps).size !== steps.length || steps.some(step => step !== 'arrive' && !spec.actions.includes(step)) ||
      steps.indexOf('arrive') > 0 || (steps.includes('clear') && steps.at(-1) !== 'clear') ||
      (amount !== undefined && (!PARTNER_AMOUNTS.includes(amount) || steps[0] !== 'arrive')) ||
      (point !== undefined && (!spec.points?.includes(point) || !steps.some(step => step === 'arrive' || step === 'drip')))) return { ok: false };

  const receipts = Array.isArray(adult.partnerContactReceipts) ? adult.partnerContactReceipts : [];
  const token = step => eventId ? `${eventId}:${site}:${step}` : '';
  const fresh = steps.filter(step => !eventId || !receipts.includes(token(step)));
  const previous = liveAt(adult, site, now);
  let state = previous && { ...previous, steps: [...previous.steps] };
  if (steps[0] === 'arrive' && !fresh.includes('arrive') && fresh.length && state?.arrivalId !== eventId) return { ok: false };
  const hasNewAmount = steps[0] === 'arrive' && !fresh.includes('arrive') && amount &&
    state?.arrivalId === eventId && !state.amount;
  if (!fresh.length && !hasNewAmount) return { ok: true, duplicate: true };
  if (hasNewAmount) state.amount = amount;
  for (const step of fresh) {
    if (step === 'arrive') {
      state = { at: now, until: now + spec.span, arrivalId: eventId, amount: amount || '', point: point || '', steps: ['arrive'], heldUntil: site === 'mouth' ? now + HOLD_MS : 0 };
      continue;
    }
    if (!state || state.steps.includes('clear')) return { ok: false };
    if (['swallow_some', 'swallow_all', 'spit'].includes(step) && state.steps.some(p => p === 'swallow_all' || p === 'spit')) return { ok: false };
    state.steps = [...state.steps.filter(p => p !== step), step];
    if (step === 'drip' && point) state.point = point;
    state.until = now + (step === 'clear' ? 30_000 : spec.span);
    if (step === 'swallow_all' || step === 'spit' || step === 'clear') state.heldUntil = 0;
  }
  if (!adult.partnerContact || typeof adult.partnerContact !== 'object' || Array.isArray(adult.partnerContact)) adult.partnerContact = {};
  adult.partnerContact[site] = state;
  if (eventId) adult.partnerContactReceipts = [...receipts, ...fresh.map(token)].slice(-64);
  return { ok: true };
}

export function partnerContactNote(adult, site, now = Date.now()) {
  if (!Object.hasOwn(SITES, site)) return '';
  const row = liveAt(adult, site, now);
  if (!row) return '';
  const spec = SITES[site];
  if (row.steps.includes('clear')) return `对方的体液 · ${spec.label}：${DETAILS.clear}`;
  const amount = { small: '（明确是少量）', large: '（明确是较多）' }[row.amount] || '';
  const point = Object.hasOwn(POINTS, row.point) ? ` · ${POINTS[row.point]}` : '';
  const details = row.steps.map(step => DETAILS[step]).filter(Boolean).join('');
  const speech = site === 'mouth' && partnerMouthHeld(adult, now)
    ? '口中暂有留存：可以停顿或用动作回应，未清空前不发完整语音；不强行吞咽。' : '';
  return `对方的体液 · ${spec.label}${point}${amount}：${details || (site === 'unknown' ? '' : '已确认这一次到达。')}${spec.note}${speech}`;
}

export function partnerContactPrompt(adult, now = Date.now()) {
  const notes = PARTNER_SITES.map(site => partnerContactNote(adult, site, now)).filter(Boolean);
  return `【对方的体液与结束后的变化】\n${notes.length ? notes.join('\n') + '\n' : ''}从本轮原话和最近确切动作分清是谁、是否已经发生、以及到了哪一处；只说快到了、想换方式、问或假设都不登记。手换到口是动作切换，先用姿势或接触工具更新确实发生的切换，不能因为换了动作就补写对方已经射精。口中、脸上、手上、前侧内部和后侧内部都独立处理；已发生但不知落点用 unknown。用 intimate_partner_contact（可能带插件前缀）记录到达或已发生的后续。她在当下自行选择吞咽、吐出或先松开缓口气，可把本轮确定做出的口部处理与到达一起记录；未决定的动作不假定完成。不舒服、呛到或难以呼吸时先分开，不强行吞咽。较多是感受线索，不能单凭它决定吞完、流出或流到哪儿。不同部位的记录不互相清除；同一次结束后的变化用后续，不重新上报到达。仅在相关时写一两个与实际阶段相符的细节，别回放旧动作。只有确认对方留在前侧内部才入账；动画只在需要同步时调用，其它位置不动动画、不加储存。自己的高潮、润湿、喷液另看她自身体感。\n`;
}
